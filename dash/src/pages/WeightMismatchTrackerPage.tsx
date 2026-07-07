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
    Select,
    SelectItem,
    Toggle,
} from '@carbon/react';
import {
    Renew,
    Warning,
    Search,
    CheckmarkFilled,
    Time,
    Close as CloseIcon,
    Filter,
    Checkmark,
    ArrowRight,
    Launch,
    Scales,
    Hashtag,
} from '@carbon/icons-react';
import { IconButton } from "@/components/shared/IconButton";
import { EmptyState } from "@/components/shared/EmptyState";
import { format } from 'date-fns';

// ─── Status Badge ──────────────────────────────────────────────────────────────

function WMTStatusBadge({ status }: { status: string }) {
    const map: Record<string, { label: string; type: string }> = {
        Open: { label: 'Open', type: 'warm-gray' },
        'Pending Approval': { label: 'Pending Approval', type: 'blue' },
        Resolved: { label: 'Resolved', type: 'green' },
        Rejected: { label: 'Rejected', type: 'gray' },
    };
    const cfg = map[status] || { label: status, type: 'gray' };
    return (
        <Tag type={cfg.type as any} className="text-[9px] px-1.5 h-4 font-bold uppercase tracking-tight">
            {cfg.label}
        </Tag>
    );
}

// ─── Stat Pill ───────────────────────────────────────────────────────────────────

function StatPill({ icon: Icon, label, count, colorClass }: {
    icon: React.ElementType; label: string; count: number; colorClass: string;
}) {
    return (
        <div className={`flex items-center gap-2 px-4 py-2 rounded-sm border ${colorClass}`}>
            <Icon className="h-3.5 w-3.5" />
            <span className="text-xs font-bold tabular-nums">{count}</span>
            <span className="text-[10px] font-semibold uppercase tracking-wider opacity-80">{label}</span>
        </div>
    );
}

// ─── Resolution Dialog ─────────────────────────────────────────────────────────

interface ResolutionDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    record: any;
    onResolved: () => void;
    call: (args: any) => Promise<any>;
}

function ResolutionDialog({ open, onOpenChange, record, onResolved, call }: ResolutionDialogProps) {
    const [reasonCode, setReasonCode] = useState<string>('Stock Reconcile');
    const [notes, setNotes] = useState<string>('');
    const [approvedWeight, setApprovedWeight] = useState<string>('');
    const [isResolving, setIsResolving] = useState(false);
    const [error, setError] = useState<string>('');

    if (!record) return null;

    const reasonOptions = [
        { value: 'Stock Reconcile', label: 'Stock Reconcile' },
        { value: 'Production Entry Wrong', label: 'Production Entry Wrong' },
        { value: 'Spillage', label: 'Spillage' },
        { value: 'Inspection Entry Wrong', label: 'Inspection Entry Wrong' },
        { value: 'Others', label: 'Others' },
    ];

    const handleResolve = async (type: 'reconciliation' | 'transfer' | 'reject') => {
        setIsResolving(true);
        setError('');
        try {
            let result;
            if (type === 'reconciliation') {
                result = await call({
                    dt: 'Console Weight Mismatch Tracker',
                    dn: record.name,
                    method: 'resolve_with_reconciliation',
                    kwargs: JSON.stringify({
                        approved_weight: parseFloat(approvedWeight) || record.observed_weight,
                        reason_code: reasonCode,
                        notes,
                    }),
                });
            } else if (type === 'transfer') {
                result = await call({
                    dt: 'Console Weight Mismatch Tracker',
                    dn: record.name,
                    method: 'resolve_with_transfer',
                    kwargs: JSON.stringify({ reason_code: reasonCode, notes }),
                });
            } else {
                result = await call({
                    dt: 'Console Weight Mismatch Tracker',
                    dn: record.name,
                    method: 'reject_mismatch',
                    kwargs: JSON.stringify({ reason_code: reasonCode, notes }),
                });
            }
            const msg = result?.message || result;
            if (msg?.ok) {
                onOpenChange(false);
                onResolved();
            } else {
                setError(msg?.error || 'Resolution failed');
            }
        } catch (e: any) {
            setError(e.message || 'Resolution failed');
        } finally {
            setIsResolving(false);
        }
    };

    return (
        <Modal
            open={open}
            onRequestClose={() => onOpenChange(false)}
            modalHeading="Resolve Weight Mismatch"
            modalLabel={record.lot_number}
            primaryButtonText="Reconcile"
            secondaryButtonText="Cancel"
            onRequestSubmit={() => handleResolve('reconciliation')}
            size="sm"
        >
            <div className="space-y-4">
                {/* Record summary */}
                <div className="grid grid-cols-2 gap-3 bg-muted/30 rounded-sm p-3">
                    <div className="text-[10px] text-muted-foreground uppercase tracking-wider">Lot</div>
                    <div className="text-xs font-mono font-bold">{record.lot_number}</div>
                    <div className="text-[10px] text-muted-foreground uppercase tracking-wider">System Wt</div>
                    <div className="text-xs font-mono font-bold">{record.system_weight?.toFixed(3)} Kg</div>
                    <div className="text-[10px] text-muted-foreground uppercase tracking-wider">Observed Wt</div>
                    <div className="text-xs font-mono font-bold">{record.observed_weight?.toFixed(3)} Kg</div>
                    <div className="text-[10px] text-muted-foreground uppercase tracking-wider">Difference</div>
                    <div className={`text-xs font-mono font-bold ${(record.difference_in_weight || 0) < 0 ? 'text-red-600' : 'text-amber-600'}`}>
                        {(record.difference_in_weight || 0) >= 0 ? '+' : ''}{(record.difference_in_weight || 0).toFixed(3)} Kg
                    </div>
                </div>

                {/* Reason code */}
                <Select
                    id="reason-code"
                    labelText={<span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Reason Code</span>}
                    value={reasonCode}
                    onChange={(e) => setReasonCode(e.target.value)}
                >
                    {reasonOptions.map(o => (
                        <SelectItem key={o.value} value={o.value} text={o.label} />
                    ))}
                </Select>

                {/* Approved weight */}
                <TextInput
                    id="approved-weight"
                    labelText={<span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Approved Weight (Kg)</span>}
                    type="number"
                    value={approvedWeight}
                    onChange={e => setApprovedWeight(e.target.value)}
                    placeholder={record.observed_weight?.toFixed(3) || '0.000'}
                />

                {/* Notes */}
                <TextInput
                    id="resolution-notes"
                    labelText={<span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Notes</span>}
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    placeholder="Optional notes..."
                />

                {error && (
                    <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-sm px-3 py-2">
                        {error}
                    </div>
                )}

                {/* Extra action buttons (reject + transfer) */}
                <div className="flex gap-2 pt-2">
                    <Button
                        kind="danger--ghost"
                        size="sm"
                        onClick={() => handleResolve('reject')}
                        disabled={isResolving}
                        renderIcon={CloseIcon}
                        className="flex-1 h-10 font-bold uppercase text-[10px] tracking-wider"
                    >
                        Reject
                    </Button>
                    <Button
                        kind="tertiary"
                        size="sm"
                        onClick={() => handleResolve('transfer')}
                        disabled={isResolving}
                        renderIcon={ArrowRight}
                        className="flex-1 h-10 font-bold uppercase text-[10px] tracking-wider"
                    >
                        Transfer
                    </Button>
                </div>
            </div>
        </Modal>
    );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function WeightMismatchTrackerPage() {
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [processFilter, setProcessFilter] = useState('all');
    const [dateFilter, setDateFilter] = useState('');
    const [selectedRecord, setSelectedRecord] = useState<any>(null);
    const [isSheetOpen, setIsSheetOpen] = useState(false);
    const [showResolutionDialog, setShowResolutionDialog] = useState(false);
    const [isSubmittingApproval, setIsSubmittingApproval] = useState(false);
    const pageSize = 20;

    const baseFilters: any[] = [];
    if (search) baseFilters.push(['lot_number', 'like', `%${search}%`]);
    if (statusFilter !== 'all') baseFilters.push(['status', '=', statusFilter]);
    if (processFilter !== 'all') baseFilters.push(['process_code', '=', processFilter]);
    if (dateFilter) baseFilters.push(['creation', 'like', `${dateFilter}%`]);

    const { data: records, isLoading, mutate: refresh } = useFrappeGetDocList(
        'Console Weight Mismatch Tracker',
        {
            fields: ['*'],
            filters: baseFilters.length ? baseFilters : undefined,
            orderBy: { field: 'creation', order: 'desc' },
            limit: pageSize,
            limit_start: (page - 1) * pageSize,
        }
    );

    const { call: resolveDoc } = useFrappePostCall(
        'frappe.client.run_doc_method'
    );

    const logs = records ?? [];

    const stats = useMemo(() => ({
        open: logs.filter((l: any) => l.status === 'Open').length,
        pending: logs.filter((l: any) => l.status === 'Pending Approval').length,
        resolved: logs.filter((l: any) => l.status === 'Resolved').length,
        rejected: logs.filter((l: any) => l.status === 'Rejected').length,
    }), [logs]);

    const processTypes = useMemo(() => {
        const types = new Set<string>();
        logs.forEach((l: any) => { if (l.process_code) types.add(l.process_code); });
        return Array.from(types).sort();
    }, [logs]);

    const hasActiveFilters = search || statusFilter !== 'all' || processFilter !== 'all' || dateFilter;

    const handleOpenDetails = (record: any) => {
        setSelectedRecord(record);
        setIsSheetOpen(true);
    };

    const handleResolve = () => {
        setShowResolutionDialog(true);
    };

    const handleSubmitForApproval = async () => {
        if (!selectedRecord) return;
        setIsSubmittingApproval(true);
        try {
            const result = await resolveDoc({
                dt: 'Console Weight Mismatch Tracker',
                dn: selectedRecord.name,
                method: 'submit_for_approval',
                kwargs: '{}',
            }) as any;
            const msg = result?.message || result;
            if (msg?.ok) {
                refresh();
                setSelectedRecord((prev: any) => ({ ...prev, status: 'Pending Approval' }));
            }
        } catch {
            // leave modal open, user can retry
        } finally {
            setIsSubmittingApproval(false);
        }
    };

    const handleResetFilters = () => {
        setSearch('');
        setStatusFilter('all');
        setProcessFilter('all');
        setDateFilter('');
        setPage(1);
    };

    const SkeletonRow = () => (
        <TableRow className="h-12">
            {Array.from({ length: 7 }).map((_, i) => (
                <TableCell key={i} className="py-2">
                    <div className="h-3.5 bg-slate-100 rounded animate-pulse" style={{ width: `${60 + (i % 3) * 20}%` }} />
                </TableCell>
            ))}
        </TableRow>
    );

    return (
        <div className="h-full flex flex-col overflow-hidden relative bg-background">

            {/* Header */}
            <div className="bg-card border-b border-border px-4 py-2.5 flex items-center justify-between gap-4 z-10 shrink-0">
                <div className="flex items-center gap-3">
                    <div className="bg-amber-100 text-amber-700 p-1.5 rounded-sm shrink-0">
                        <Scales className="w-5 h-5" />
                    </div>
                    <div>
                        <h1 className="text-sm font-semibold leading-tight text-foreground">
                            Weight Mismatch Tracker
                        </h1>
                        <p className="text-mini text-muted-foreground mt-0.5">
                            Audit trail of weight discrepancies across all processes
                        </p>
                    </div>
                </div>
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

            {/* Body */}
            <div className="flex-1 flex flex-col p-4 gap-4 min-h-0 overflow-hidden">

                {/* Filter Bar */}
                <div className="grid grid-cols-1 md:grid-cols-5 gap-4 bg-white p-5 rounded-sm border border-slate-200/60 shadow-sm shrink-0">
                    <div className="flex flex-col gap-1.5 md:col-span-2">
                        <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">Search Lot</label>
                        <TextInput
                            id="wmt-search"
                            labelText=""
                            placeholder="Search lot number..."
                            value={search}
                            onChange={e => { setSearch(e.target.value); setPage(1); }}
                        />
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">Status</label>
                        <select
                            value={statusFilter}
                            onChange={e => { setStatusFilter(e.target.value); setPage(1); }}
                            className="h-10 px-3 rounded-sm border border-slate-200 bg-slate-50/50 text-xs font-bold"
                        >
                            <option value="all">All Statuses</option>
                            <option value="Open">Open</option>
                            <option value="Pending Approval">Pending Approval</option>
                            <option value="Resolved">Resolved</option>
                            <option value="Rejected">Rejected</option>
                        </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">Process</label>
                        <select
                            value={processFilter}
                            onChange={e => { setProcessFilter(e.target.value); setPage(1); }}
                            className="h-10 px-3 rounded-sm border border-slate-200 bg-slate-50/50 text-xs font-bold"
                        >
                            <option value="all">All Processes</option>
                            {processTypes.map(pt => (
                                <option key={pt} value={pt}>{pt}</option>
                            ))}
                        </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <div className="flex gap-2">
                            <div className="flex-1 flex flex-col gap-1.5">
                                <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">Date</label>
                                <input
                                    type="date"
                                    value={dateFilter}
                                    onChange={e => { setDateFilter(e.target.value); setPage(1); }}
                                    className="h-10 px-3 rounded-sm border border-slate-200 bg-slate-50/50 text-xs font-bold"
                                />
                            </div>
                            {hasActiveFilters && (
                                <Button
                                    onClick={handleResetFilters}
                                    kind="ghost"
                                    className="h-10 px-3 rounded-sm text-slate-500 mt-auto text-xs font-semibold uppercase tracking-wider"
                                >
                                    Reset
                                </Button>
                            )}
                        </div>
                    </div>
                </div>

                {/* Stats Pills */}
                {!isLoading && logs.length > 0 && (
                    <div className="flex items-center gap-3 shrink-0">
                        <span className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider flex items-center gap-1.5">
                            <Filter className="h-3 w-3" />
                            {logs.length} records
                        </span>
                        <div className="h-4 w-px bg-slate-200" />
                        <StatPill icon={Time} label="Open" count={stats.open} colorClass="bg-warning-soft text-warning border-warning/20" />
                        <StatPill icon={Warning} label="Pending" count={stats.pending} colorClass="bg-info-soft text-info border-info/20" />
                        <StatPill icon={CheckmarkFilled} label="Resolved" count={stats.resolved} colorClass="bg-success-soft text-success border-success/20" />
                        <StatPill icon={CloseIcon} label="Rejected" count={stats.rejected} colorClass="bg-slate-100 text-slate-500 border-slate-200" />
                    </div>
                )}

                {/* Table */}
                <Tile className="border border-border overflow-hidden rounded-sm bg-card flex-1 flex flex-col min-h-0 p-0">
                    <div className="p-0 flex-1 overflow-auto">
                        <Table>
                            <TableHead>
                                <TableRow className="hover:bg-transparent h-9 border-b border-slate-200 bg-slate-50 sticky top-0 z-10 shadow-sm">
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 w-[140px]">Date / ID</TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Lot / Batch</TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Process</TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 text-right">System Wt</TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 text-right">Observed Wt</TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 text-right">Diff</TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Status</TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 text-right">Actions</TableHeader>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {isLoading ? (
                                    Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} />)
                                ) : logs.length > 0 ? (
                                    logs.map((record: any) => (
                                        <TableRow
                                            key={record.name}
                                            className="group hover:bg-slate-50 transition-colors cursor-pointer h-12 border-b border-slate-100"
                                            onClick={() => handleOpenDetails(record)}
                                        >
                                            <TableCell className="py-1 h-12">
                                                <div className="flex flex-col gap-0.5">
                                                    <span className="text-xs font-bold text-slate-700 tabular">
                                                        {format(new Date(record.creation), 'MMM dd, HH:mm')}
                                                    </span>
                                                    <span className="text-[10px] text-slate-400 font-mono tracking-tighter">
                                                        {record.name}
                                                    </span>
                                                </div>
                                            </TableCell>

                                            <TableCell className="py-1 h-12">
                                                <div className="flex flex-col gap-0.5">
                                                    <span className="text-xs font-mono font-bold text-slate-700">{record.lot_number}</span>
                                                    <span className="text-[10px] text-slate-400 font-mono">{record.batch_number || '—'}</span>
                                                </div>
                                            </TableCell>

                                            <TableCell className="py-1 h-12">
                                                <span className="text-xs font-bold uppercase tracking-tight text-slate-700">
                                                    {(record.process_code || '').replace(/_/g, ' ')}
                                                </span>
                                            </TableCell>

                                            <TableCell className="py-1 h-12 text-right">
                                                <span className="text-xs font-mono font-bold text-slate-700">
                                                    {(record.system_weight || 0).toFixed(3)} Kg
                                                </span>
                                            </TableCell>

                                            <TableCell className="py-1 h-12 text-right">
                                                <span className="text-xs font-mono font-bold text-slate-700">
                                                    {(record.observed_weight || 0).toFixed(3)} Kg
                                                </span>
                                            </TableCell>

                                            <TableCell className="py-1 h-12 text-right">
                                                <span className={`text-xs font-mono font-bold ${
                                                    (record.difference_in_weight || 0) < 0 ? 'text-red-600' : 'text-amber-600'
                                                }`}>
                                                    {(record.difference_in_weight || 0) >= 0 ? '+' : ''}
                                                    {(record.difference_in_weight || 0).toFixed(3)} Kg
                                                </span>
                                            </TableCell>

                                            <TableCell className="py-1 h-12">
                                                <WMTStatusBadge status={record.status || 'Open'} />
                                            </TableCell>

                                            <TableCell className="py-1 h-12 text-right">
                                                <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity" onClick={e => e.stopPropagation()}>
                                                    {record.status !== 'Resolved' && record.status !== 'Rejected' && (
                                                        <IconButton
                                                            aria-label="Resolve"
                                                            variant="ghost"
                                                            size="icon-sm"
                                                            className="hover:bg-success hover:text-success-foreground transition-colors"
                                                            onClick={() => { setSelectedRecord(record); setShowResolutionDialog(true); }}
                                                            title="Resolve"
                                                        >
                                                            <Checkmark className="h-3.5 w-3.5" />
                                                        </IconButton>
                                                    )}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))
                                ) : (
                                    <TableRow>
                                        <TableCell colSpan={8} className="h-48">
                                            <EmptyState
                                                icon={Warning}
                                                title="No mismatch records"
                                                description={
                                                    hasActiveFilters
                                                        ? 'Try clearing filters.'
                                                        : 'Weight mismatches will appear here when observed weight differs from system weight by more than tolerance.'
                                                }
                                                action={
                                                    hasActiveFilters ? (
                                                        <Button kind="ghost" size="sm" className="h-8 text-[10px] uppercase font-bold tracking-wider" onClick={handleResetFilters}>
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

            {/* Footer */}
            <div className="px-4 py-1.5 bg-card border-t border-border flex items-center justify-between text-mini text-muted-foreground shrink-0">
                <div className="flex gap-4 items-center">
                    <span>Weight Mismatch Tracker v1.0</span>
                    <span>Page {page}</span>
                    {hasActiveFilters && <span className="text-warning font-semibold">• Filters active</span>}
                </div>
                <div className="flex items-center gap-3">
                    <Button kind="ghost" size="sm" onClick={() => setPage(Math.max(1, page - 1))} disabled={page === 1}
                        className="h-7 px-3 text-[10px] uppercase font-semibold tracking-widest">
                        Previous
                    </Button>
                    <div className="w-px h-4 bg-border" />
                    <Button kind="ghost" size="sm" onClick={() => setPage(page + 1)} disabled={!records || records.length < pageSize}
                        className="h-7 px-3 text-[10px] uppercase font-semibold tracking-widest">
                        Next
                    </Button>
                </div>
            </div>

            {/* Detail Modal */}
            {selectedRecord && (
                <Modal
                    open={isSheetOpen}
                    onRequestClose={() => setIsSheetOpen(false)}
                    modalHeading="Weight Mismatch"
                    modalLabel={selectedRecord.lot_number}
                    passiveModal
                    size="lg"
                >
                    <div className="flex flex-col gap-4">
                        {/* Header */}
                        <div className="flex items-center justify-between">
                            <WMTStatusBadge status={selectedRecord.status} />
                            <span className="text-[10px] font-mono font-medium text-slate-400">{selectedRecord.name}</span>
                        </div>
                        <p className="text-[10px] font-mono font-medium uppercase tracking-tighter text-slate-400">
                            {(selectedRecord.process_code || '').replace(/_/g, ' ')} • {format(new Date(selectedRecord.creation), 'PPpp')}
                        </p>

                        <div className="flex flex-wrap gap-3">
                            <div className="flex items-center gap-2 px-3 py-2 bg-white rounded-sm border border-slate-200 shadow-sm">
                                <Hashtag className="h-3 w-3 text-slate-400" />
                                <span className="text-xs font-mono font-bold">{selectedRecord.lot_number}</span>
                            </div>
                            {selectedRecord.batch_number && (
                                <div className="flex items-center gap-2 px-3 py-2 bg-white rounded-sm border border-slate-200 shadow-sm">
                                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Batch</span>
                                    <span className="text-xs font-mono">{selectedRecord.batch_number}</span>
                                </div>
                            )}
                            {selectedRecord.deflashing_vendor && (
                                <div className="flex items-center gap-2 px-3 py-2 bg-white rounded-sm border border-slate-200 shadow-sm">
                                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Vendor</span>
                                    <span className="text-xs font-mono">{selectedRecord.deflashing_vendor}</span>
                                </div>
                            )}
                        </div>

                        <Tabs>
                            <TabList aria-label="Weight mismatch tabs">
                                <Tab renderIcon={Scales}>Weights</Tab>
                                <Tab renderIcon={CheckmarkFilled}>Resolution</Tab>
                            </TabList>
                            <TabPanels>
                                <TabPanel>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div className="p-4 bg-slate-50 rounded-sm border border-slate-200">
                                            <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-3">System Weight</p>
                                            <p className="text-2xl font-mono font-bold text-slate-700">{(selectedRecord.system_weight || 0).toFixed(3)} <span className="text-sm font-normal text-slate-400">Kg</span></p>
                                        </div>
                                        <div className="p-4 bg-slate-50 rounded-sm border border-slate-200">
                                            <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-3">Observed Weight</p>
                                            <p className="text-2xl font-mono font-bold text-slate-700">{(selectedRecord.observed_weight || 0).toFixed(3)} <span className="text-sm font-normal text-slate-400">Kg</span></p>
                                        </div>
                                        <div className="p-4 bg-amber-50 rounded-sm border border-amber-200">
                                            <p className="text-[10px] font-semibold text-amber-400 uppercase tracking-wider mb-3">Difference</p>
                                            <p className={`text-2xl font-mono font-bold ${(selectedRecord.difference_in_weight || 0) < 0 ? 'text-red-600' : 'text-amber-600'}`}>
                                                {(selectedRecord.difference_in_weight || 0) >= 0 ? '+' : ''}{(selectedRecord.difference_in_weight || 0).toFixed(3)}
                                                <span className="text-sm font-normal text-amber-400"> Kg</span>
                                            </p>
                                        </div>
                                        <div className="p-4 bg-slate-50 rounded-sm border border-slate-200">
                                            <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-3">Tolerance</p>
                                            <p className="text-2xl font-mono font-bold text-slate-700">{(selectedRecord.tolerance_kg || 0.05).toFixed(3)} <span className="text-sm font-normal text-slate-400">Kg</span></p>
                                        </div>
                                    </div>

                                    <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
                                        {[
                                            { label: 'Item', value: selectedRecord.item_code || '—' },
                                            { label: 'Source WH', value: selectedRecord.source_warehouse || '—' },
                                            { label: 'Target WH', value: selectedRecord.target_warehouse || '—' },
                                            { label: 'Observed By', value: selectedRecord.observed_by || '—' },
                                        ].map(({ label, value }) => (
                                            <div key={label} className="flex justify-between border-b border-dashed border-slate-200 pb-2">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{label}</span>
                                                <span className="text-xs font-semibold">{value}</span>
                                            </div>
                                        ))}
                                    </div>
                                </TabPanel>

                                <TabPanel>
                                    <div className="space-y-4">
                                        {[
                                            { label: 'Status', value: <WMTStatusBadge status={selectedRecord.status} /> },
                                            { label: 'Reason Code', value: <span className="text-xs font-semibold">{selectedRecord.reason_code || '—'}</span> },
                                            { label: 'Approved Weight', value: <span className="text-xs font-mono font-bold">{(selectedRecord.approved_weight || 0).toFixed(3)} Kg</span> },
                                            { label: 'Resolution Type', value: <span className="text-xs font-semibold">{selectedRecord.resolution_type || '—'}</span> },
                                            { label: 'Resolution Ref', value: <span className="text-xs font-mono text-primary">{selectedRecord.resolution_reference || '—'}</span> },
                                        ].map(({ label, value }) => (
                                            <div key={label} className="flex justify-between border-b border-dashed border-slate-200 pb-2">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{label}</span>
                                                {value}
                                            </div>
                                        ))}
                                        {selectedRecord.resolution_notes && (
                                            <div className="p-3 bg-muted/30 rounded-sm border border-slate-200">
                                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Notes</p>
                                                <p className="text-xs text-slate-600">{selectedRecord.resolution_notes}</p>
                                            </div>
                                        )}
                                    </div>
                                </TabPanel>
                            </TabPanels>
                        </Tabs>

                        {/* Footer actions */}
                        <div className="flex justify-between items-center pt-4 border-t border-slate-200">
                            <span className="text-[10px] font-semibold text-slate-300">
                                Console Weight Mismatch Tracker
                            </span>
                            <div className="flex gap-2">
                                {selectedRecord.status === 'Open' && (
                                    <Button
                                        kind="primary"
                                        size="sm"
                                        onClick={handleSubmitForApproval}
                                        disabled={isSubmittingApproval}
                                        renderIcon={ArrowRight}
                                        className="h-9 px-6 font-bold uppercase text-[10px] tracking-wider"
                                    >
                                        {isSubmittingApproval ? 'Submitting…' : 'Submit for Approval'}
                                    </Button>
                                )}
                                {selectedRecord.status === 'Pending Approval' && (
                                    <Button
                                        kind="primary"
                                        size="sm"
                                        onClick={handleResolve}
                                        renderIcon={Checkmark}
                                        className="h-9 px-6 font-bold uppercase text-[10px] tracking-wider bg-success hover:bg-success/90"
                                    >
                                        Resolve
                                    </Button>
                                )}
                            </div>
                        </div>
                    </div>
                </Modal>
            )}

            {/* Resolution Dialog */}
            <ResolutionDialog
                open={showResolutionDialog}
                onOpenChange={setShowResolutionDialog}
                record={selectedRecord}
                onResolved={() => { refresh(); setIsSheetOpen(false); }}
                call={resolveDoc}
            />
        </div>
    );
}
