
import React, { useState, useMemo } from 'react';
import { useFrappeGetDocList, useFrappePostCall } from 'frappe-react-sdk';
import {
    Button,
    Tag,
    TextInput,
    Table,
    TableHead,
    TableRow,
    TableHeader,
    TableBody,
    TableCell,
    Tile,
    Modal,
    Tabs,
    TabList,
    Tab,
    TabPanels,
    TabPanel,
} from '@carbon/react';
import {
    Renew,
    History,
    Launch,
    Search,
    Warning,
    Terminal,
    Information,
    Code,
    ArrowRight,
    Copy,
    Checkmark,
    CheckmarkFilled,
    Time,
    Close as CloseIcon,
    Filter,
} from '@carbon/icons-react';
import { IconButton } from "@/components/shared/IconButton";
import { EmptyState } from "@/components/shared/EmptyState";
import { StatusBadge, type TransactionStatus } from '@/components/shared/StatusBadge';
import { ModeBadge, type SubmissionMode } from '@/components/shared/ModeBadge';
import { format } from 'date-fns';

// ─── JSON Viewer ──────────────────────────────────────────────────────────────

function JSONViewer({ data, title }: { data: any; title: string }) {
    const [copied, setCopied] = useState(false);

    if (!data) {
        return (
            <div className="flex flex-col items-center justify-center h-40 text-muted-foreground bg-slate-50 rounded-sm border border-dashed border-slate-200 m-4">
                <Code className="h-7 w-7 mb-2 opacity-20" />
                <span className="text-[10px] uppercase font-bold tracking-widest text-slate-400">
                    No {title} available
                </span>
            </div>
        );
    }

    let parsed = data;
    if (typeof data === 'string') {
        try { parsed = JSON.parse(data); } catch { parsed = data; }
    }

    const copyToClipboard = () => {
        navigator.clipboard.writeText(JSON.stringify(parsed, null, 2));
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden border border-slate-200 rounded-sm m-4 bg-slate-50/50">
            <div className="flex items-center justify-between px-3 py-2 bg-slate-100 border-b border-slate-200">
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">{title}</span>
                <Button
                    kind="ghost"
                    size="sm"
                    renderIcon={copied ? Checkmark : Copy}
                    className="h-7 px-2 text-[10px] uppercase font-bold gap-1.5 hover:bg-primary/10 hover:text-primary transition-colors"
                    onClick={copyToClipboard}
                >
                    {copied ? 'Copied' : 'Copy JSON'}
                </Button>
            </div>
            <pre className="flex-1 p-4 text-[11px] font-mono overflow-auto bg-white scrollbar-thin selection:bg-primary/30 leading-relaxed">
                {JSON.stringify(parsed, null, 2)}
            </pre>
        </div>
    );
}

// ─── Summary Stat Card ────────────────────────────────────────────────────────

function StatPill({
    icon: Icon,
    label,
    count,
    colorClass,
}: {
    icon: React.ElementType;
    label: string;
    count: number;
    colorClass: string;
}) {
    return (
        <div className={`flex items-center gap-2 px-4 py-2 rounded-sm border ${colorClass}`}>
            <Icon className="h-3.5 w-3.5" />
            <span className="text-xs font-bold tabular-nums">{count}</span>
            <span className="text-[10px] font-semibold uppercase tracking-wider opacity-80">{label}</span>
        </div>
    );
}

// ─── Target System Badge (semantic, no raw Tailwind colors) ──────────────────

function TargetBadge({ system }: { system: string | undefined }) {
    if (!system) return null;
    const isLegacy = system === 'Legacy';
    return (
        <Tag
            type={isLegacy ? 'warm-gray' : 'blue'}
            className={`text-[8px] px-1.5 h-3.5 font-semibold uppercase tracking-tighter`}
        >
            {system}
        </Tag>
    );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function HistoryPage() {
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [processFilter, setProcessFilter] = useState('all');
    const [dateFilter, setDateFilter] = useState('');
    const [selectedLog, setSelectedLog] = useState<any>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const pageSize = 20;

    // Build filters array for Frappe
    const baseFilters: any[] = search
        ? [['reference_id', 'like', `%${search}%`]]
        : [];

    if (statusFilter !== 'all') baseFilters.push(['status', '=', statusFilter]);

    const { data: transactionLogs, isLoading, mutate: refresh } = useFrappeGetDocList(
        'Console Transaction Log',
        {
            fields: ['*'],
            filters: baseFilters.length ? baseFilters : undefined,
            orderBy: { field: 'submission_time', order: 'desc' },
            limit: pageSize,
            limit_start: (page - 1) * pageSize,
        }
    );

    const { call: retryTransaction, loading: isRetrying } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.retry_transaction'
    );

    // ─── Derived counts for stat pills ────────────────────────────────────────
    const logs = transactionLogs ?? [];

    const stats = useMemo(() => ({
        success: logs.filter((l: any) => l.status === 'Success').length,
        pending: logs.filter((l: any) => l.status === 'Pending').length,
        failed: logs.filter((l: any) => l.status === 'Failed').length,
    }), [logs]);

    // ─── Process codes for filter ─────────────────────────────────────────────
    const processTypes = useMemo(() => {
        const types = new Set<string>();
        logs.forEach((l: any) => { if (l.process_code) types.add(l.process_code); });
        return Array.from(types).sort();
    }, [logs]);

    // ─── Client-side process code filter (after Frappe fetch) ────────────────
    const filteredLogs = useMemo(() => {
        if (processFilter === 'all' && !dateFilter) return logs;
        return logs.filter((l: any) => {
            if (processFilter !== 'all' && l.process_code !== processFilter) return false;
            if (dateFilter) {
                const logDate = l.submission_time?.slice(0, 10);
                if (logDate !== dateFilter) return false;
            }
            return true;
        });
    }, [logs, processFilter, dateFilter]);

    const hasActiveFilters = search || statusFilter !== 'all' || processFilter !== 'all' || dateFilter;

    // ─── Handlers ─────────────────────────────────────────────────────────────

    const handleOpenDetails = (log: any) => {
        setSelectedLog(log);
        setIsModalOpen(true);
    };

    const handleRetry = async (logName: string) => {
        try {
            await retryTransaction({ log_name: logName });
            refresh();
            if (selectedLog?.name === logName) setIsModalOpen(false);
        } catch (err) {
            // eslint-disable-next-line no-console
        }
    };

    const handleOpenRemote = (siteUrl: string, doctype: string, name: string) => {
        if (!siteUrl || !doctype || !name) return;
        const slug = doctype.toLowerCase().replace(/ /g, '-');
        window.open(`${siteUrl}/app/${slug}/${name}`, '_blank');
    };

    const handleResetFilters = () => {
        setSearch('');
        setStatusFilter('all');
        setProcessFilter('all');
        setDateFilter('');
        setPage(1);
    };

    // ─── Skeleton rows ────────────────────────────────────────────────────────

    const SkeletonRow = () => (
        <TableRow className="h-12">
            {Array.from({ length: 6 }).map((_, i) => (
                <TableCell key={i} className="py-2">
                    <div className="h-3.5 bg-slate-100 rounded animate-pulse" style={{ width: `${60 + (i % 3) * 20}%` }} />
                </TableCell>
            ))}
        </TableRow>
    );

    // ─── Render ───────────────────────────────────────────────────────────────

    return (
        <div className="h-full flex flex-col overflow-hidden relative bg-background">

            {/* ── Header Strip (matches ProcessScreen pattern) ── */}
            <div className="bg-card border-b border-border px-4 py-2.5 flex items-center justify-between gap-4 z-10 shrink-0">
                {/* Left: Icon + Title */}
                <div className="flex items-center gap-3">
                    <div className="bg-primary text-primary-foreground p-1.5 rounded-sm shrink-0">
                        <History className="w-5 h-5" />
                    </div>
                    <div>
                        <h1 className="text-sm font-semibold leading-tight text-foreground">
                            Transaction History
                        </h1>
                        <p className="text-mini text-muted-foreground mt-0.5">
                            Audit trail of all shopfloor submissions
                        </p>
                    </div>
                </div>

                {/* Right: Refresh */}
                <div className="flex items-center gap-2">
                    <Button
                        kind="ghost"
                        size="sm"
                        onClick={() => refresh()}
                        renderIcon={Renew}
                        className="h-8 gap-2 font-bold uppercase text-[10px] tracking-wider"
                    >
                        Refresh
                    </Button>
                </div>
            </div>

            {/* ── Body ── */}
            <div className="flex-1 flex flex-col p-4 gap-4 min-h-0 overflow-hidden">

                {/* ── Premium Filter Bar (WorkPlanning style) ── */}
                <div className="grid grid-cols-1 md:grid-cols-5 gap-4 bg-white p-5 rounded-sm border border-slate-200/60 shadow-sm shrink-0 transition-all duration-300">

                    {/* Search */}
                    <div className="flex flex-col gap-1.5 md:col-span-2">
                        <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">
                            Search Reference ID
                        </label>
                        <TextInput
                            id="history-search"
                            labelText=""
                            placeholder="Search ref ID..."
                            value={search}
                            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                        />
                    </div>

                    {/* Status */}
                    <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">
                            Status
                        </label>
                        <select
                            value={statusFilter}
                            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                            className="h-10 px-3 rounded-sm border border-slate-200 bg-slate-50/50 hover:bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
                        >
                            <option value="all">All Statuses</option>
                            <option value="Success">Success</option>
                            <option value="Pending">Pending</option>
                            <option value="Failed">Failed</option>
                        </select>
                    </div>

                    {/* Process Type */}
                    <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">
                            Process Type
                        </label>
                        <select
                            value={processFilter}
                            onChange={(e) => { setProcessFilter(e.target.value); setPage(1); }}
                            className="h-10 px-3 rounded-sm border border-slate-200 bg-slate-50/50 hover:bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
                        >
                            <option value="all">All Processes</option>
                            {processTypes.map((pt) => (
                                <option key={pt} value={pt}>{pt}</option>
                            ))}
                        </select>
                    </div>

                    {/* Date + Reset */}
                    <div className="flex flex-col gap-1.5">
                        <div className="flex gap-2">
                            <div className="flex-1 flex flex-col gap-1.5">
                                <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">
                                    Date
                                </label>
                                <input
                                    type="date"
                                    value={dateFilter}
                                    onChange={(e) => { setDateFilter(e.target.value); setPage(1); }}
                                    className="h-10 px-3 rounded-sm border border-slate-200 bg-slate-50/50 text-xs font-bold text-slate-700 focus:border-primary transition-all"
                                />
                            </div>
                            {hasActiveFilters && (
                                <Button
                                    onClick={handleResetFilters}
                                    kind="ghost"
                                    className="h-10 px-3 rounded-sm text-slate-500 hover:text-slate-900 border border-slate-200 hover:bg-slate-50 mt-auto text-xs font-semibold uppercase tracking-wider transition-all"
                                >
                                    Reset
                                </Button>
                            )}
                        </div>
                    </div>
                </div>

                {/* ── Status Summary Pills ── */}
                {!isLoading && logs.length > 0 && (
                    <div className="flex items-center gap-3 shrink-0">
                        <span className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider flex items-center gap-1.5">
                            <Filter className="h-3 w-3" />
                            Showing {filteredLogs.length} records
                        </span>
                        <div className="h-4 w-px bg-slate-200" />
                        <StatPill
                            icon={CheckmarkFilled}
                            label="Success"
                            count={stats.success}
                            colorClass="bg-success-soft text-success border-success/20"
                        />
                        <StatPill
                            icon={Time}
                            label="Pending"
                            count={stats.pending}
                            colorClass="bg-warning-soft text-warning border-warning/20"
                        />
                        <StatPill
                            icon={CloseIcon}
                            label="Failed"
                            count={stats.failed}
                            colorClass="bg-danger-soft text-danger border-danger/20"
                        />
                    </div>
                )}

                {/* ── Data Table (WorkPlanning style) ── */}
                <Tile className="border border-border overflow-hidden rounded-sm bg-card flex-1 flex flex-col min-h-0 p-0">
                    <div className="p-0 flex-1 overflow-auto">
                        <Table>
                            <TableHead>
                                <TableRow className="hover:bg-transparent h-9 border-b border-slate-200 bg-slate-50 sticky top-0 z-10 shadow-sm">
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 w-[180px]">
                                        Time / ID
                                    </TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">
                                        Process / Reference
                                    </TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">
                                        Submission
                                    </TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">
                                        Status
                                    </TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">
                                        ERP Document
                                    </TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 text-right">
                                        Actions
                                    </TableHeader>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {isLoading ? (
                                    Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} />)
                                ) : filteredLogs.length > 0 ? (
                                    filteredLogs.map((log: any) => (
                                        <TableRow
                                            key={log.name}
                                            className="group hover:bg-slate-50 transition-colors cursor-pointer h-12 border-b border-slate-100"
                                            onClick={() => handleOpenDetails(log)}
                                        >
                                            {/* Time + ID */}
                                            <TableCell className="py-1 h-12">
                                                <div className="flex flex-col gap-0.5">
                                                    <span className="text-xs font-bold text-slate-700 tabular">
                                                        {format(new Date(log.submission_time), 'MMM dd, HH:mm:ss')}
                                                    </span>
                                                    <span className="text-[10px] text-slate-400 font-mono tracking-tighter leading-none">
                                                        {log.name}
                                                    </span>
                                                </div>
                                            </TableCell>

                                            {/* Process + Reference */}
                                            <TableCell className="py-1 h-12">
                                                <div className="flex flex-col gap-0.5">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs font-bold uppercase tracking-tight text-slate-700">
                                                            {(log.process_code || '').replace(/_/g, ' ')}
                                                        </span>
                                                        <TargetBadge system={log.target_system} />
                                                    </div>
                                                    <span className="font-mono text-[10px] text-slate-400 leading-none">
                                                        {log.reference_id}
                                                    </span>
                                                </div>
                                            </TableCell>

                                            {/* Submission Mode */}
                                            <TableCell className="py-1 h-12">
                                                <ModeBadge mode={log.submission_mode as SubmissionMode | null} size="sm" />
                                            </TableCell>

                                            {/* Status */}
                                            <TableCell className="py-1 h-12">
                                                <div className="flex flex-col gap-1">
                                                    <StatusBadge status={log.status as TransactionStatus} size="sm" />
                                                    {log.detailed_error && log.status === 'Failed' && (
                                                        <p
                                                            className="text-[10px] text-danger font-medium max-w-[150px] truncate"
                                                            title={log.detailed_error}
                                                        >
                                                            {log.detailed_error}
                                                        </p>
                                                    )}
                                                </div>
                                            </TableCell>

                                            {/* ERP Document */}
                                            <TableCell className="py-1 h-12">
                                                {log.remote_reference_name ? (
                                                    <div className="flex flex-col gap-0.5">
                                                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                                                            {log.remote_reference_doctype}
                                                        </span>
                                                        <span className="font-mono text-[11px] text-primary font-semibold flex items-center gap-1">
                                                            {log.remote_reference_name}
                                                            <Launch className="h-2.5 w-2.5 opacity-60" />
                                                        </span>
                                                    </div>
                                                ) : (
                                                    <span className="text-[10px] text-slate-300 font-bold uppercase tracking-tight">
                                                        Unprocessed
                                                    </span>
                                                )}
                                            </TableCell>

                                            {/* Actions */}
                                            <TableCell className="py-1 h-12 text-right">
                                                <div
                                                    className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    {log.remote_reference_name && (
                                                        <IconButton
                                                            aria-label="Open in Ops ERP"
                                                            variant="ghost"
                                                            size="icon-sm"
                                                            className="hover:bg-info-soft hover:text-info transition-colors"
                                                            onClick={() => handleOpenRemote(log.site_url, log.remote_reference_doctype, log.remote_reference_name)}
                                                            title="Open in Ops ERP"
                                                        >
                                                            <Launch className="h-3.5 w-3.5" />
                                                        </IconButton>
                                                    )}
                                                    {log.status !== 'Success' && (
                                                        <IconButton
                                                            aria-label="Retry submission"
                                                            variant="ghost"
                                                            size="icon-sm"
                                                            className={`hover:bg-warning-soft hover:text-warning transition-colors ${isRetrying ? 'animate-spin' : ''}`}
                                                            onClick={() => handleRetry(log.name)}
                                                            disabled={isRetrying}
                                                            title="Retry Submission"
                                                        >
                                                            <Renew className="h-3.5 w-3.5" />
                                                        </IconButton>
                                                    )}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))
                                ) : (
                                    <TableRow>
                                        <TableCell colSpan={6} className="h-48">
                                            <EmptyState
                                                icon={Warning}
                                                title="No transaction logs found"
                                                description={
                                                    hasActiveFilters
                                                        ? 'Try clearing filters or using a different search term.'
                                                        : 'Shopfloor submissions will appear here once recorded.'
                                                }
                                                action={
                                                    hasActiveFilters ? (
                                                        <Button
                                                            kind="ghost"
                                                            size="sm"
                                                            className="h-8 text-[10px] uppercase font-bold tracking-wider"
                                                            onClick={handleResetFilters}
                                                        >
                                                            Clear Filters
                                                        </Button>
                                                    ) : undefined
                                                }
                                            />
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </div>
                </Tile>
            </div>

            {/* ── Footer Status Strip (matches ProcessScreen footer) ── */}
            <div className="px-4 py-1.5 bg-card border-t border-border flex items-center justify-between text-mini text-muted-foreground shrink-0">
                <div className="flex gap-4 items-center">
                    <span>Audit Log v1.0</span>
                    <span>Page {page}</span>
                    {hasActiveFilters && (
                        <span className="text-warning font-semibold">• Filters active</span>
                    )}
                </div>
                <div className="flex items-center gap-3">
                    <Button
                        kind="ghost"
                        size="sm"
                        onClick={() => setPage(Math.max(1, page - 1))}
                        disabled={page === 1}
                        className="h-7 px-3 text-[10px] uppercase font-semibold tracking-widest"
                    >
                        Previous
                    </Button>
                    <div className="w-px h-4 bg-border" />
                    <Button
                        kind="ghost"
                        size="sm"
                        onClick={() => setPage(page + 1)}
                        disabled={!transactionLogs || transactionLogs.length < pageSize}
                        className="h-7 px-3 text-[10px] uppercase font-semibold tracking-widest"
                    >
                        Next
                    </Button>
                </div>
            </div>

            {/* ── Transaction Detail Modal ── */}
            {selectedLog && (
                <Modal
                    open={isModalOpen}
                    onRequestClose={() => setIsModalOpen(false)}
                    modalHeading={(selectedLog.process_code || '').replace(/_/g, ' ')}
                    modalLabel={`Ref: ${selectedLog.reference_id}`}
                    passiveModal
                    size="lg"
                >
                    <div className="flex flex-col gap-4 min-h-0">
                        {/* Header meta */}
                        <div className="flex items-center justify-between">
                            <StatusBadge status={selectedLog.status as TransactionStatus} />
                            <span className="text-[10px] font-mono font-medium text-slate-400">
                                {selectedLog.name}
                            </span>
                        </div>
                        <p className="text-[10px] font-mono font-medium uppercase tracking-tighter text-slate-400">
                            {format(new Date(selectedLog.submission_time), 'PPpp')}
                        </p>

                        {/* Metadata chips */}
                        <div className="flex flex-wrap gap-3">
                            <div className="flex items-center gap-2 px-3 py-2 bg-white rounded-sm border border-slate-200 shadow-sm">
                                <div className="px-1.5 py-0.5 bg-slate-100 rounded text-[9px] font-bold text-slate-500 tracking-widest uppercase">User</div>
                                <span className="text-xs font-bold uppercase tracking-tight text-slate-700">
                                    {selectedLog.submitted_by || 'Unknown'}
                                </span>
                            </div>
                            <div className="flex items-center gap-2 px-3 py-2 bg-white rounded-sm border border-slate-200 shadow-sm">
                                <div className="px-1.5 py-0.5 bg-slate-100 rounded text-[9px] font-bold text-slate-500 tracking-widest uppercase">Mode</div>
                                <ModeBadge mode={selectedLog.submission_mode as SubmissionMode | null} />
                            </div>
                            {selectedLog.remote_reference_name && (
                                <Button
                                    kind="ghost"
                                    size="sm"
                                    renderIcon={Launch}
                                    className="h-10 px-4 font-bold uppercase text-[10px] gap-2 border-2 border-primary/30 hover:bg-primary/10 hover:border-primary/60 transition-all shadow-none text-primary"
                                    onClick={() => handleOpenRemote(
                                        selectedLog.site_url,
                                        selectedLog.remote_reference_doctype,
                                        selectedLog.remote_reference_name
                                    )}
                                >
                                    View in {selectedLog.remote_reference_doctype}
                                </Button>
                            )}
                        </div>

                        {/* Body Tabs */}
                        <Tabs>
                            <TabList aria-label="Transaction detail tabs">
                                <Tab renderIcon={Information}>Summary</Tab>
                                <Tab renderIcon={Terminal}>Payload</Tab>
                                <Tab renderIcon={ArrowRight}>Response</Tab>
                            </TabList>
                            <TabPanels>
                                {/* Summary Tab */}
                                <TabPanel>
                                    <div className="space-y-4 p-2">
                                        {/* Error Traceback */}
                                        {selectedLog.detailed_error && (
                                            <div className="p-4 bg-danger-soft border border-danger/20 rounded-sm">
                                                <div className="flex items-center gap-2 mb-2">
                                                    <Warning className="h-4 w-4 text-danger" />
                                                    <span className="text-sm font-semibold text-danger">Traceback Details</span>
                                                </div>
                                                <pre className="text-xs text-danger/90 font-mono whitespace-pre-wrap leading-relaxed bg-white/60 rounded-sm p-3 border border-danger/10">
                                                    {selectedLog.detailed_error}
                                                </pre>
                                            </div>
                                        )}

                                        {/* Detail Grid */}
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            {/* Operation Details */}
                                            <div className="p-4 bg-slate-50 rounded-sm border border-slate-200">
                                                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-[0.2em] mb-3 block">
                                                    Operation Details
                                                </span>
                                                <div className="space-y-3">
                                                    {[
                                                        { label: 'Process', value: <span className="text-sm font-semibold text-slate-800">{(selectedLog.process_code || '').replace(/_/g, ' ')}</span> },
                                                        { label: 'Target System', value: <TargetBadge system={selectedLog.target_system || 'Unspecified'} /> },
                                                        {
                                                            label: 'Remote Site',
                                                            value: <span className="text-[10px] font-mono bg-slate-200 px-2 py-0.5 rounded text-slate-600">{selectedLog.site_url}</span>
                                                        },
                                                        {
                                                            label: 'Log Reference',
                                                            value: <span className="text-[10px] font-mono font-bold text-primary/70 tracking-tighter">{selectedLog.name}</span>
                                                        },
                                                    ].map(({ label, value }) => (
                                                        <div key={label} className="flex justify-between items-center border-b border-dashed border-slate-200 pb-2">
                                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{label}</span>
                                                            {value}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>

                                            {/* Process Status */}
                                            <div className="p-4 bg-slate-50 rounded-sm border border-slate-200">
                                                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-[0.2em] mb-3 block">
                                                    Process Status
                                                </span>
                                                <div className="space-y-3">
                                                    <div className="p-3 bg-white rounded-sm border border-slate-200">
                                                        <div className="flex justify-between items-center mb-2">
                                                            <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                                                                Sync State
                                                            </span>
                                                            <ModeBadge mode={selectedLog.submission_mode as SubmissionMode | null} size="sm" />
                                                        </div>
                                                        <p className="text-[11px] text-slate-500 leading-relaxed font-medium">
                                                            {selectedLog.submission_mode === 'Queued'
                                                                ? 'This transaction was queued during an offline period and recovered later.'
                                                                : 'This transaction was sent directly to the server in real-time.'
                                                            }
                                                        </p>
                                                    </div>

                                                    {selectedLog.status !== 'Success' && (
                                                        <Button
                                                            kind="secondary"
                                                            renderIcon={Renew}
                                                            className="w-full bg-warning text-warning-foreground hover:bg-warning/90 font-bold gap-2 h-10 text-xs uppercase tracking-wider"
                                                            onClick={() => handleRetry(selectedLog.name)}
                                                            disabled={isRetrying}
                                                        >
                                                            Retry This Submission
                                                        </Button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </TabPanel>

                                {/* Payload Tab */}
                                <TabPanel>
                                    <JSONViewer data={selectedLog.request_payload} title="Transaction Context" />
                                </TabPanel>

                                {/* Response Tab */}
                                <TabPanel>
                                    <JSONViewer data={selectedLog.response_payload} title="ERPNext Response" />
                                </TabPanel>
                            </TabPanels>
                        </Tabs>
                    </div>
                </Modal>
            )}
        </div>
    );
}
