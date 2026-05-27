
import React, { useState, useMemo } from 'react';
import { useFrappeGetDocList, useFrappePostCall } from 'frappe-react-sdk';
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { IconButton } from "@/components/shared/IconButton";
import { EmptyState } from "@/components/shared/EmptyState";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import {
    RefreshCw,
    History,
    ExternalLink,
    Search,
    AlertCircle,
    Terminal,
    Info,
    Code,
    ArrowRight,
    Copy,
    Check,
    CheckCircle2,
    Clock,
    XCircle,
    Filter,
} from 'lucide-react';
import { StatusBadge, type TransactionStatus } from '@/components/shared/StatusBadge';
import { ModeBadge, type SubmissionMode } from '@/components/shared/ModeBadge';
import { format } from 'date-fns';
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
    SheetDescription,
} from "@/components/ui/sheet";
import {
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
} from "@/components/ui/tabs";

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
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-[10px] uppercase font-bold gap-1.5 hover:bg-primary/10 hover:text-primary transition-colors"
                    onClick={copyToClipboard}
                >
                    {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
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
        <Badge
            variant="outline"
            className={`text-[8px] px-1.5 h-3.5 font-semibold uppercase tracking-tighter border-none ${
                isLegacy
                    ? 'bg-warning-soft text-warning'
                    : 'bg-info-soft text-info'
            }`}
        >
            {system}
        </Badge>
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
    const [isSheetOpen, setIsSheetOpen] = useState(false);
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
        setIsSheetOpen(true);
    };

    const handleRetry = async (logName: string) => {
        try {
            await retryTransaction({ log_name: logName });
            refresh();
            if (selectedLog?.name === logName) setIsSheetOpen(false);
        } catch (err) {
            console.error('Retry failed', err);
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
                        variant="outline"
                        size="sm"
                        onClick={() => refresh()}
                        className="h-8 gap-2 font-bold uppercase text-[10px] tracking-wider"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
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
                        <div className="relative">
                            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                            <Input
                                placeholder="Search ref ID..."
                                value={search}
                                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                                className="pl-9 h-10 rounded-sm border-slate-200 bg-slate-50/50 focus:bg-white text-xs font-semibold text-slate-700 transition-all focus:border-primary"
                            />
                        </div>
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
                                <Input
                                    type="date"
                                    value={dateFilter}
                                    onChange={(e) => { setDateFilter(e.target.value); setPage(1); }}
                                    className="h-10 rounded-sm border-slate-200 bg-slate-50/50 text-xs font-bold text-slate-700 focus:border-primary transition-all"
                                />
                            </div>
                            {hasActiveFilters && (
                                <Button
                                    onClick={handleResetFilters}
                                    variant="outline"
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
                            icon={CheckCircle2}
                            label="Success"
                            count={stats.success}
                            colorClass="bg-success-soft text-success border-success/20"
                        />
                        <StatPill
                            icon={Clock}
                            label="Pending"
                            count={stats.pending}
                            colorClass="bg-warning-soft text-warning border-warning/20"
                        />
                        <StatPill
                            icon={XCircle}
                            label="Failed"
                            count={stats.failed}
                            colorClass="bg-danger-soft text-danger border-danger/20"
                        />
                    </div>
                )}

                {/* ── Data Table (WorkPlanning style) ── */}
                <Card className="border border-border overflow-hidden rounded-sm bg-card flex-1 flex flex-col min-h-0">
                    <CardContent className="p-0 flex-1 overflow-auto">
                        <Table>
                            <TableHeader className="bg-slate-50 sticky top-0 z-10 shadow-sm">
                                <TableRow className="hover:bg-transparent h-9 border-b border-slate-200">
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 w-[180px]">
                                        Time / ID
                                    </TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">
                                        Process / Reference
                                    </TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">
                                        Submission
                                    </TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">
                                        Status
                                    </TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">
                                        ERP Document
                                    </TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 text-right">
                                        Actions
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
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
                                                            <ExternalLink className="h-2.5 w-2.5 opacity-60" />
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
                                                            <ExternalLink className="h-3.5 w-3.5" />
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
                                                            <RefreshCw className="h-3.5 w-3.5" />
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
                                                icon={AlertCircle}
                                                title="No transaction logs found"
                                                description={
                                                    hasActiveFilters
                                                        ? 'Try clearing filters or using a different search term.'
                                                        : 'Shopfloor submissions will appear here once recorded.'
                                                }
                                                action={
                                                    hasActiveFilters ? (
                                                        <Button
                                                            variant="outline"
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
                    </CardContent>
                </Card>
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
                        variant="ghost"
                        size="sm"
                        onClick={() => setPage(Math.max(1, page - 1))}
                        disabled={page === 1}
                        className="h-7 px-3 text-[10px] uppercase font-semibold tracking-widest"
                    >
                        Previous
                    </Button>
                    <div className="w-px h-4 bg-border" />
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setPage(page + 1)}
                        disabled={!transactionLogs || transactionLogs.length < pageSize}
                        className="h-7 px-3 text-[10px] uppercase font-semibold tracking-widest"
                    >
                        Next
                    </Button>
                </div>
            </div>

            {/* ── Transaction Detail Sheet ── */}
            <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
                <SheetContent
                    side="right"
                    className="w-[85%] sm:max-w-[700px] p-0 flex flex-col h-full bg-background border-l border-slate-200"
                >
                    {selectedLog && (
                        <>
                            {/* Sheet Header */}
                            <SheetHeader className="p-6 border-b border-slate-200 bg-slate-50/50 shrink-0">
                                <div className="flex items-center justify-between mb-3">
                                    <StatusBadge status={selectedLog.status as TransactionStatus} />
                                    <span className="text-[10px] font-mono font-medium text-slate-400">
                                        {selectedLog.name}
                                    </span>
                                </div>
                                <SheetTitle className="text-xl font-semibold uppercase tracking-tight flex items-center gap-2 text-slate-800">
                                    {(selectedLog.process_code || '').replace(/_/g, ' ')}
                                    <ArrowRight className="h-5 w-5 text-slate-300" />
                                    <TargetBadge system={selectedLog.target_system} />
                                </SheetTitle>
                                <SheetDescription className="text-[10px] font-mono font-medium uppercase tracking-tighter text-slate-400 mt-1">
                                    Ref: {selectedLog.reference_id} • {format(new Date(selectedLog.submission_time), 'PPpp')}
                                </SheetDescription>

                                {/* Metadata chips */}
                                <div className="mt-4 flex flex-wrap gap-3">
                                    <div className="flex items-center gap-2 px-3 py-2 bg-white rounded-sm border border-slate-200 shadow-sm">
                                        <div className="px-1.5 py-0.5 bg-slate-100 rounded text-[9px] font-bold text-slate-500 tracking-widest uppercase">
                                            User
                                        </div>
                                        <span className="text-xs font-bold uppercase tracking-tight text-slate-700">
                                            {selectedLog.submitted_by || 'Unknown'}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2 px-3 py-2 bg-white rounded-sm border border-slate-200 shadow-sm">
                                        <div className="px-1.5 py-0.5 bg-slate-100 rounded text-[9px] font-bold text-slate-500 tracking-widest uppercase">
                                            Mode
                                        </div>
                                        <ModeBadge mode={selectedLog.submission_mode as SubmissionMode | null} />
                                    </div>
                                    {selectedLog.remote_reference_name && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="h-10 px-4 font-bold uppercase text-[10px] gap-2 border-2 border-primary/30 hover:bg-primary/10 hover:border-primary/60 transition-all shadow-none text-primary"
                                            onClick={() => handleOpenRemote(
                                                selectedLog.site_url,
                                                selectedLog.remote_reference_doctype,
                                                selectedLog.remote_reference_name
                                            )}
                                        >
                                            <ExternalLink className="h-3.5 w-3.5" />
                                            View in {selectedLog.remote_reference_doctype}
                                        </Button>
                                    )}
                                </div>
                            </SheetHeader>

                            {/* Sheet Body Tabs */}
                            <div className="flex-1 min-h-0 flex flex-col p-4">
                                <Tabs defaultValue="summary" className="flex-1 flex flex-col gap-4 min-h-0">
                                    <TabsList className="grid w-full grid-cols-3 h-10 bg-slate-100 p-1 rounded-sm border-none shadow-none">
                                        <TabsTrigger
                                            value="summary"
                                            className="font-bold uppercase text-[10px] tracking-widest gap-2 transition-all rounded-sm"
                                        >
                                            <Info className="h-3 w-3" /> Summary
                                        </TabsTrigger>
                                        <TabsTrigger
                                            value="payload"
                                            className="font-bold uppercase text-[10px] tracking-widest gap-2 transition-all rounded-sm"
                                        >
                                            <Terminal className="h-3 w-3" /> Payload
                                        </TabsTrigger>
                                        <TabsTrigger
                                            value="response"
                                            className="font-bold uppercase text-[10px] tracking-widest gap-2 transition-all rounded-sm"
                                        >
                                            <ArrowRight className="h-3 w-3" /> Response
                                        </TabsTrigger>
                                    </TabsList>

                                    {/* Summary Tab */}
                                    <TabsContent
                                        value="summary"
                                        className="flex-1 overflow-auto mt-0 data-[state=inactive]:hidden outline-none"
                                    >
                                        <div className="space-y-4 p-2">
                                            {/* Error Traceback */}
                                            {selectedLog.detailed_error && (
                                                <div className="p-4 bg-danger-soft border border-danger/20 rounded-sm">
                                                    <div className="flex items-center gap-2 mb-2">
                                                        <AlertCircle className="h-4 w-4 text-danger" />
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
                                                                className="w-full bg-warning text-warning-foreground hover:bg-warning/90 font-bold gap-2 h-10 text-xs uppercase tracking-wider"
                                                                onClick={() => handleRetry(selectedLog.name)}
                                                                disabled={isRetrying}
                                                            >
                                                                <RefreshCw className={`h-4 w-4 ${isRetrying ? 'animate-spin' : ''}`} />
                                                                Retry This Submission
                                                            </Button>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </TabsContent>

                                    {/* Payload Tab */}
                                    <TabsContent
                                        value="payload"
                                        className="flex-1 flex flex-col mt-0 data-[state=inactive]:hidden outline-none min-h-0"
                                    >
                                        <JSONViewer data={selectedLog.request_payload} title="Transaction Context" />
                                    </TabsContent>

                                    {/* Response Tab */}
                                    <TabsContent
                                        value="response"
                                        className="flex-1 flex flex-col mt-0 data-[state=inactive]:hidden outline-none min-h-0"
                                    >
                                        <JSONViewer data={selectedLog.response_payload} title="ERPNext Response" />
                                    </TabsContent>
                                </Tabs>
                            </div>

                            {/* Sheet Footer */}
                            <div className="p-4 border-t border-slate-200 bg-slate-50/50 flex justify-between items-center shrink-0">
                                <span className="text-[10px] font-semibold text-slate-300 flex items-center gap-1.5">
                                    <AlertCircle className="h-3 w-3" />
                                    Mission Critical Audit Log
                                </span>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 px-6 font-bold uppercase text-[10px] tracking-wider border-slate-200 text-slate-600 hover:bg-slate-100"
                                    onClick={() => setIsSheetOpen(false)}
                                >
                                    Close
                                </Button>
                            </div>
                        </>
                    )}
                </SheetContent>
            </Sheet>
        </div>
    );
}
