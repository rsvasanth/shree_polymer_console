import React, { useState, useMemo } from 'react';
import { useFrappeGetDocList, useFrappePostCall } from 'frappe-react-sdk';
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
    AlertTriangle,
    Search,
    AlertCircle,
    CheckCircle2,
    Clock,
    XCircle,
    Filter,
    AlertTriangleIcon,
    Check,
    X,
    ArrowRight,
    ExternalLink,
    Scale,
    Hash,
} from 'lucide-react';
import { format } from 'date-fns';
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
    SheetDescription,
    SheetFooter,
} from "@/components/ui/sheet";
import {
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
} from "@/components/ui/tabs";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from "@/components/ui/dialog";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";

// ─── Status Badge ──────────────────────────────────────────────────────────────

function WMTStatusBadge({ status }: { status: string }) {
    const map: Record<string, { label: string; cls: string }> = {
        Open: { label: 'Open', cls: 'bg-warning-soft text-warning border-warning/30' },
        'Pending Approval': { label: 'Pending Approval', cls: 'bg-info-soft text-info border-info/30' },
        Resolved: { label: 'Resolved', cls: 'bg-success-soft text-success border-success/30' },
        Rejected: { label: 'Rejected', cls: 'bg-slate-100 text-slate-500 border-slate-200' },
    };
    const cfg = map[status] || { label: status, cls: 'bg-slate-100 text-slate-500' };
    return (
        <Badge variant="outline" className={`text-[9px] px-1.5 h-4 font-bold uppercase tracking-tight border ${cfg.cls}`}>
            {cfg.label}
        </Badge>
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
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Scale className="h-5 w-5 text-amber-600" />
                        Resolve Weight Mismatch
                    </DialogTitle>
                    <DialogDescription>
                        Choose how to resolve this mismatch. Stock Reconciliation adjusts inventory to the approved weight. Stock Transfer routes the variance to a sink warehouse. Rejection marks it as operator error without stock action.
                    </DialogDescription>
                </DialogHeader>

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
                <div className="space-y-1.5">
                    <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Reason Code</Label>
                    <Select value={reasonCode} onValueChange={setReasonCode}>
                        <SelectTrigger className="h-10">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {reasonOptions.map(o => (
                                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                {/* Approved weight (for reconciliation) */}
                <div className="space-y-1.5">
                    <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">
                        Approved Weight (Kg)
                    </Label>
                    <Input
                        type="number"
                        step="0.001"
                        value={approvedWeight}
                        onChange={e => setApprovedWeight(e.target.value)}
                        placeholder={record.observed_weight?.toFixed(3) || '0.000'}
                        className="h-10 font-mono"
                    />
                </div>

                {/* Notes */}
                <div className="space-y-1.5">
                    <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Notes</Label>
                    <Input
                        value={notes}
                        onChange={e => setNotes(e.target.value)}
                        placeholder="Optional notes..."
                        className="h-10"
                    />
                </div>

                {error && (
                    <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-sm px-3 py-2">
                        {error}
                    </div>
                )}

                <DialogFooter className="flex-col gap-2 sm:flex-col">
                    <div className="flex gap-2">
                        <Button
                            variant="outline"
                            onClick={() => handleResolve('reject')}
                            disabled={isResolving}
                            className="flex-1 h-10 font-bold uppercase text-[10px] tracking-wider"
                        >
                            <X className="h-3.5 w-3.5 mr-1.5" /> Reject
                        </Button>
                        <Button
                            variant="outline"
                            onClick={() => handleResolve('transfer')}
                            disabled={isResolving}
                            className="flex-1 h-10 font-bold uppercase text-[10px] tracking-wider border-amber-200 text-amber-700 hover:bg-amber-50"
                        >
                            <ArrowRight className="h-3.5 w-3.5 mr-1.5" /> Transfer
                        </Button>
                        <Button
                            onClick={() => handleResolve('reconciliation')}
                            disabled={isResolving}
                            className="flex-1 h-10 font-bold uppercase text-[10px] tracking-wider bg-success hover:bg-success/90"
                        >
                            <Check className="h-3.5 w-3.5 mr-1.5" /> Reconcile
                        </Button>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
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
            // leave sheet open, user can retry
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
                        <Scale className="w-5 h-5" />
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
                    variant="outline"
                    size="sm"
                    onClick={() => refresh()}
                    className="h-8 gap-2 font-bold uppercase text-[10px] tracking-wider"
                >
                    <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                    Refresh
                </Button>
            </div>

            {/* Body */}
            <div className="flex-1 flex flex-col p-4 gap-4 min-h-0 overflow-hidden">

                {/* Filter Bar */}
                <div className="grid grid-cols-1 md:grid-cols-5 gap-4 bg-white p-5 rounded-sm border border-slate-200/60 shadow-sm shrink-0">
                    <div className="flex flex-col gap-1.5 md:col-span-2">
                        <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">Search Lot</label>
                        <div className="relative">
                            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                            <Input
                                placeholder="Search lot number..."
                                value={search}
                                onChange={e => { setSearch(e.target.value); setPage(1); }}
                                className="pl-9 h-10 rounded-sm border-slate-200 bg-slate-50/50 focus:bg-white text-xs font-semibold"
                            />
                        </div>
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
                                <Input
                                    type="date"
                                    value={dateFilter}
                                    onChange={e => { setDateFilter(e.target.value); setPage(1); }}
                                    className="h-10 rounded-sm border-slate-200 bg-slate-50/50 text-xs font-bold"
                                />
                            </div>
                            {hasActiveFilters && (
                                <Button
                                    onClick={handleResetFilters}
                                    variant="outline"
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
                        <StatPill icon={Clock} label="Open" count={stats.open} colorClass="bg-warning-soft text-warning border-warning/20" />
                        <StatPill icon={AlertTriangleIcon} label="Pending" count={stats.pending} colorClass="bg-info-soft text-info border-info/20" />
                        <StatPill icon={CheckCircle2} label="Resolved" count={stats.resolved} colorClass="bg-success-soft text-success border-success/20" />
                        <StatPill icon={XCircle} label="Rejected" count={stats.rejected} colorClass="bg-slate-100 text-slate-500 border-slate-200" />
                    </div>
                )}

                {/* Table */}
                <Card className="border border-border overflow-hidden rounded-sm bg-card flex-1 flex flex-col min-h-0">
                    <CardContent className="p-0 flex-1 overflow-auto">
                        <Table>
                            <TableHeader className="bg-slate-50 sticky top-0 z-10 shadow-sm">
                                <TableRow className="hover:bg-transparent h-9 border-b border-slate-200">
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 w-[140px]">Date / ID</TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Lot / Batch</TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Process</TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 text-right">System Wt</TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 text-right">Observed Wt</TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 text-right">Diff</TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Status</TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 text-right">Actions</TableHead>
                                </TableRow>
                            </TableHeader>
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
                                                            <Check className="h-3.5 w-3.5" />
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
                                                icon={AlertTriangle}
                                                title="No mismatch records"
                                                description={
                                                    hasActiveFilters
                                                        ? 'Try clearing filters.'
                                                        : 'Weight mismatches will appear here when observed weight differs from system weight by more than tolerance.'
                                                }
                                                action={
                                                    hasActiveFilters ? (
                                                        <Button variant="outline" size="sm" className="h-8 text-[10px] uppercase font-bold tracking-wider" onClick={handleResetFilters}>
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

            {/* Footer */}
            <div className="px-4 py-1.5 bg-card border-t border-border flex items-center justify-between text-mini text-muted-foreground shrink-0">
                <div className="flex gap-4 items-center">
                    <span>Weight Mismatch Tracker v1.0</span>
                    <span>Page {page}</span>
                    {hasActiveFilters && <span className="text-warning font-semibold">• Filters active</span>}
                </div>
                <div className="flex items-center gap-3">
                    <Button variant="ghost" size="sm" onClick={() => setPage(Math.max(1, page - 1))} disabled={page === 1}
                        className="h-7 px-3 text-[10px] uppercase font-semibold tracking-widest">
                        Previous
                    </Button>
                    <div className="w-px h-4 bg-border" />
                    <Button variant="ghost" size="sm" onClick={() => setPage(page + 1)} disabled={!records || records.length < pageSize}
                        className="h-7 px-3 text-[10px] uppercase font-semibold tracking-widest">
                        Next
                    </Button>
                </div>
            </div>

            {/* Detail Sheet */}
            <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
                <SheetContent side="right" className="w-[85%] sm:max-w-[700px] p-0 flex flex-col h-full bg-background border-l border-slate-200">
                    {selectedRecord && (
                        <>
                            <SheetHeader className="p-6 border-b border-slate-200 bg-slate-50/50 shrink-0">
                                <div className="flex items-center justify-between mb-3">
                                    <WMTStatusBadge status={selectedRecord.status} />
                                    <span className="text-[10px] font-mono font-medium text-slate-400">{selectedRecord.name}</span>
                                </div>
                                <SheetTitle className="text-xl font-semibold uppercase tracking-tight flex items-center gap-2 text-slate-800">
                                    <Scale className="h-5 w-5 text-amber-600" />
                                    Weight Mismatch
                                </SheetTitle>
                                <SheetDescription className="text-[10px] font-mono font-medium uppercase tracking-tighter text-slate-400 mt-1">
                                    {(selectedRecord.process_code || '').replace(/_/g, ' ')} • {format(new Date(selectedRecord.creation), 'PPpp')}
                                </SheetDescription>

                                <div className="mt-4 flex flex-wrap gap-3">
                                    <div className="flex items-center gap-2 px-3 py-2 bg-white rounded-sm border border-slate-200 shadow-sm">
                                        <Hash className="h-3 w-3 text-slate-400" />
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
                            </SheetHeader>

                            <div className="flex-1 min-h-0 overflow-auto p-4">
                                <Tabs defaultValue="weights" className="flex-1 flex flex-col gap-4">
                                    <TabsList className="grid w-full grid-cols-2 h-10 bg-slate-100 p-1 rounded-sm">
                                        <TabsTrigger value="weights" className="font-bold uppercase text-[10px] tracking-widest gap-2">
                                            <Scale className="h-3 w-3" /> Weights
                                        </TabsTrigger>
                                        <TabsTrigger value="resolution" className="font-bold uppercase text-[10px] tracking-widest gap-2">
                                            <CheckCircle2 className="h-3 w-3" /> Resolution
                                        </TabsTrigger>
                                    </TabsList>

                                    <TabsContent value="weights" className="flex-1 overflow-auto mt-0">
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
                                            <div className="flex justify-between border-b border-dashed border-slate-200 pb-2">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Item</span>
                                                <span className="text-xs font-semibold">{selectedRecord.item_code || '—'}</span>
                                            </div>
                                            <div className="flex justify-between border-b border-dashed border-slate-200 pb-2">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Source WH</span>
                                                <span className="text-xs font-semibold">{selectedRecord.source_warehouse || '—'}</span>
                                            </div>
                                            <div className="flex justify-between border-b border-dashed border-slate-200 pb-2">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Target WH</span>
                                                <span className="text-xs font-semibold">{selectedRecord.target_warehouse || '—'}</span>
                                            </div>
                                            <div className="flex justify-between border-b border-dashed border-slate-200 pb-2">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Observed By</span>
                                                <span className="text-xs font-semibold">{selectedRecord.observed_by || '—'}</span>
                                            </div>
                                        </div>
                                    </TabsContent>

                                    <TabsContent value="resolution" className="flex-1 overflow-auto mt-0">
                                        <div className="space-y-4">
                                            <div className="flex justify-between border-b border-dashed border-slate-200 pb-2">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Status</span>
                                                <WMTStatusBadge status={selectedRecord.status} />
                                            </div>
                                            <div className="flex justify-between border-b border-dashed border-slate-200 pb-2">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Reason Code</span>
                                                <span className="text-xs font-semibold">{selectedRecord.reason_code || '—'}</span>
                                            </div>
                                            <div className="flex justify-between border-b border-dashed border-slate-200 pb-2">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Approved Weight</span>
                                                <span className="text-xs font-mono font-bold">{(selectedRecord.approved_weight || 0).toFixed(3)} Kg</span>
                                            </div>
                                            <div className="flex justify-between border-b border-dashed border-slate-200 pb-2">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Resolution Type</span>
                                                <span className="text-xs font-semibold">{selectedRecord.resolution_type || '—'}</span>
                                            </div>
                                            <div className="flex justify-between border-b border-dashed border-slate-200 pb-2">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Resolution Ref</span>
                                                <span className="text-xs font-mono text-primary">{selectedRecord.resolution_reference || '—'}</span>
                                            </div>
                                            {selectedRecord.resolution_notes && (
                                                <div className="p-3 bg-muted/30 rounded-sm border border-slate-200">
                                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Notes</p>
                                                    <p className="text-xs text-slate-600">{selectedRecord.resolution_notes}</p>
                                                </div>
                                            )}
                                        </div>
                                    </TabsContent>
                                </Tabs>
                            </div>

                            <SheetFooter className="p-4 border-t border-slate-200 bg-slate-50/50 flex justify-between shrink-0">
                                <span className="text-[10px] font-semibold text-slate-300 flex items-center gap-1.5">
                                    <AlertCircle className="h-3 w-3" />
                                    Console Weight Mismatch Tracker
                                </span>
                                {selectedRecord.status === 'Open' && (
                                    <Button
                                        onClick={handleSubmitForApproval}
                                        disabled={isSubmittingApproval}
                                        className="h-9 px-6 font-bold uppercase text-[10px] tracking-wider bg-blue-500 hover:bg-blue-600 text-white gap-2"
                                    >
                                        <ArrowRight className="h-3.5 w-3.5" />
                                        {isSubmittingApproval ? 'Submitting…' : 'Submit for Approval'}
                                    </Button>
                                )}
                                {selectedRecord.status === 'Pending Approval' && (
                                    <Button
                                        onClick={handleResolve}
                                        className="h-9 px-6 font-bold uppercase text-[10px] tracking-wider bg-success hover:bg-success/90 gap-2"
                                    >
                                        <Check className="h-3.5 w-3.5" />
                                        Resolve
                                    </Button>
                                )}
                            </SheetFooter>
                        </>
                    )}
                </SheetContent>
            </Sheet>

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
