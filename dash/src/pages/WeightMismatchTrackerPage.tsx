import React, { useState, useMemo } from 'react';
import { useFrappeGetDocList, useFrappePostCall } from 'frappe-react-sdk';
import {
    Button,
    Tag,
    TextInput,
    Select,
    SelectItem,
    Table,
    TableHead,
    TableRow,
    TableHeader,
    TableBody,
    TableCell,
    DataTableSkeleton,
    Tile,
    Modal,
    Tabs,
    TabList,
    Tab,
    TabPanels,
    TabPanel,
    Stack,
    StructuredListWrapper,
    StructuredListBody,
    StructuredListRow,
    StructuredListCell,
    InlineNotification,
} from '@carbon/react';
import {
    Renew,
    Warning,
    CheckmarkFilled,
    ArrowRight,
    Checkmark,
    Scales,
    Hashtag,
} from '@carbon/icons-react';
import { format } from 'date-fns';

// ─── Status tag type helper ────────────────────────────────────────────────────

function wmtTagType(status: string): string {
    if (status === 'Open') return 'warm-gray';
    if (status === 'Pending Approval') return 'blue';
    if (status === 'Resolved') return 'green';
    if (status === 'Rejected') return 'gray';
    return 'gray';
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
            <Stack gap={5}>
                {/* Record summary */}
                <StructuredListWrapper>
                    <StructuredListBody>
                        <StructuredListRow>
                            <StructuredListCell head>Lot</StructuredListCell>
                            <StructuredListCell>{record.lot_number}</StructuredListCell>
                        </StructuredListRow>
                        <StructuredListRow>
                            <StructuredListCell head>System Wt</StructuredListCell>
                            <StructuredListCell>{record.system_weight?.toFixed(3)} Kg</StructuredListCell>
                        </StructuredListRow>
                        <StructuredListRow>
                            <StructuredListCell head>Observed Wt</StructuredListCell>
                            <StructuredListCell>{record.observed_weight?.toFixed(3)} Kg</StructuredListCell>
                        </StructuredListRow>
                        <StructuredListRow>
                            <StructuredListCell head>Difference</StructuredListCell>
                            <StructuredListCell>
                                <Tag type={(record.difference_in_weight || 0) < 0 ? 'red' : 'warm-gray'} size="sm">
                                    {(record.difference_in_weight || 0) >= 0 ? '+' : ''}
                                    {(record.difference_in_weight || 0).toFixed(3)} Kg
                                </Tag>
                            </StructuredListCell>
                        </StructuredListRow>
                    </StructuredListBody>
                </StructuredListWrapper>

                {/* Reason code */}
                <Select
                    id="reason-code"
                    labelText="Reason Code"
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
                    labelText="Approved Weight (Kg)"
                    type="number"
                    value={approvedWeight}
                    onChange={e => setApprovedWeight(e.target.value)}
                    placeholder={record.observed_weight?.toFixed(3) || '0.000'}
                />

                {/* Notes */}
                <TextInput
                    id="resolution-notes"
                    labelText="Notes"
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    placeholder="Optional notes..."
                />

                {error && (
                    <InlineNotification
                        kind="error"
                        lowContrast
                        hideCloseButton
                        title="Cannot continue"
                        subtitle={error}
                    />
                )}

                {/* Extra action buttons (reject + transfer) */}
                <div className="spp-row">
                    <Button
                        kind="danger--ghost"
                        size="sm"
                        onClick={() => handleResolve('reject')}
                        disabled={isResolving}
                        renderIcon={Warning}
                    >
                        Reject
                    </Button>
                    <Button
                        kind="tertiary"
                        size="sm"
                        onClick={() => handleResolve('transfer')}
                        disabled={isResolving}
                        renderIcon={ArrowRight}
                    >
                        Transfer
                    </Button>
                </div>
            </Stack>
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

    // ─── Render ───────────────────────────────────────────────────────────────

    return (
        <div className="spp-process-screen">

            {/* ── Header ── */}
            <div className="spp-process-header">
                <div className="spp-process-header__title-block">
                    <div className="spp-process-header__icon">
                        <Scales size={20} />
                    </div>
                    <div>
                        <p className="spp-process-header__title">Weight Mismatch Tracker</p>
                        <p className="spp-process-header__subtitle">Audit trail of weight discrepancies across all processes</p>
                    </div>
                </div>
                <div className="spp-process-header__actions">
                    <Button
                        kind="ghost"
                        size="sm"
                        renderIcon={Renew}
                        onClick={() => refresh()}
                    >
                        Refresh
                    </Button>
                </div>
            </div>

            {/* ── Body ── */}
            <div className="spp-process-body">

                {/* ── Filter Bar ── */}
                <Tile>
                    <Stack gap={5}>
                        <div className="spp-field-row">
                            <TextInput
                                id="wmt-search"
                                labelText="Search Lot"
                                placeholder="Search lot number..."
                                value={search}
                                onChange={e => { setSearch(e.target.value); setPage(1); }}
                            />
                            <Select
                                id="wmt-status"
                                labelText="Status"
                                value={statusFilter}
                                onChange={e => { setStatusFilter(e.target.value); setPage(1); }}
                            >
                                <SelectItem value="all" text="All Statuses" />
                                <SelectItem value="Open" text="Open" />
                                <SelectItem value="Pending Approval" text="Pending Approval" />
                                <SelectItem value="Resolved" text="Resolved" />
                                <SelectItem value="Rejected" text="Rejected" />
                            </Select>
                        </div>
                        <div className="spp-field-row">
                            <Select
                                id="wmt-process"
                                labelText="Process"
                                value={processFilter}
                                onChange={e => { setProcessFilter(e.target.value); setPage(1); }}
                            >
                                <SelectItem value="all" text="All Processes" />
                                {processTypes.map(pt => (
                                    <SelectItem key={pt} value={pt} text={pt} />
                                ))}
                            </Select>
                            <TextInput
                                id="wmt-date"
                                labelText="Date"
                                type="date"
                                value={dateFilter}
                                onChange={e => { setDateFilter(e.target.value); setPage(1); }}
                            />
                        </div>
                        {hasActiveFilters && (
                            <div className="spp-actions-end">
                                <Button kind="ghost" size="sm" onClick={handleResetFilters}>
                                    Reset filters
                                </Button>
                            </div>
                        )}
                    </Stack>
                </Tile>

                {/* ── Stats Summary ── */}
                {!isLoading && logs.length > 0 && (
                    <div className="spp-row">
                        <span className="spp-text-secondary">{logs.length} records</span>
                        <Tag type="warm-gray">Open: {stats.open}</Tag>
                        <Tag type="blue">Pending: {stats.pending}</Tag>
                        <Tag type="green">Resolved: {stats.resolved}</Tag>
                        <Tag type="gray">Rejected: {stats.rejected}</Tag>
                    </div>
                )}

                {/* ── Data Table ── */}
                <div className="spp-fill-column">
                    {isLoading ? (
                        <DataTableSkeleton columnCount={8} rowCount={6} showHeader={false} showToolbar={false} />
                    ) : (
                        <div className="spp-scroll">
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableHeader>Date / ID</TableHeader>
                                        <TableHeader>Lot / Batch</TableHeader>
                                        <TableHeader>Process</TableHeader>
                                        <TableHeader>System Wt</TableHeader>
                                        <TableHeader>Observed Wt</TableHeader>
                                        <TableHeader>Diff</TableHeader>
                                        <TableHeader>Status</TableHeader>
                                        <TableHeader className="spp-col-fit">Actions</TableHeader>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {logs.length > 0 ? (
                                        logs.map((record: any) => (
                                            <TableRow
                                                key={record.name}
                                                onClick={() => handleOpenDetails(record)}
                                            >
                                                <TableCell>
                                                    <Stack gap={1}>
                                                        <span>{format(new Date(record.creation), 'MMM dd, HH:mm')}</span>
                                                        <span className="spp-text-secondary">{record.name}</span>
                                                    </Stack>
                                                </TableCell>

                                                <TableCell>
                                                    <Stack gap={1}>
                                                        <span>{record.lot_number}</span>
                                                        <span className="spp-text-secondary">{record.batch_number || '—'}</span>
                                                    </Stack>
                                                </TableCell>

                                                <TableCell>
                                                    <span>{(record.process_code || '').replace(/_/g, ' ')}</span>
                                                </TableCell>

                                                <TableCell>
                                                    <span>{(record.system_weight || 0).toFixed(3)} Kg</span>
                                                </TableCell>

                                                <TableCell>
                                                    <span>{(record.observed_weight || 0).toFixed(3)} Kg</span>
                                                </TableCell>

                                                <TableCell>
                                                    <Tag
                                                        type={(record.difference_in_weight || 0) < 0 ? 'red' : 'warm-gray'}
                                                        size="sm"
                                                    >
                                                        {(record.difference_in_weight || 0) >= 0 ? '+' : ''}
                                                        {(record.difference_in_weight || 0).toFixed(3)} Kg
                                                    </Tag>
                                                </TableCell>

                                                <TableCell>
                                                    <Tag type={wmtTagType(record.status || 'Open') as any} size="sm">
                                                        {record.status || 'Open'}
                                                    </Tag>
                                                </TableCell>

                                                <TableCell onClick={e => e.stopPropagation()}>
                                                    {record.status !== 'Resolved' && record.status !== 'Rejected' && (
                                                        <Button
                                                            kind="ghost"
                                                            size="sm"
                                                            hasIconOnly
                                                            renderIcon={Checkmark}
                                                            iconDescription="Resolve"
                                                            onClick={() => { setSelectedRecord(record); setShowResolutionDialog(true); }}
                                                        />
                                                    )}
                                                </TableCell>
                                            </TableRow>
                                        ))
                                    ) : (
                                        <TableRow>
                                            <TableCell colSpan={8}>
                                                <div className="spp-empty-state">
                                                    <Warning size={32} />
                                                    <p className="spp-section-title">No mismatch records</p>
                                                    <p className="spp-text-secondary">
                                                        {hasActiveFilters
                                                            ? 'Try clearing filters.'
                                                            : 'Weight mismatches will appear here when observed weight differs from system weight by more than tolerance.'}
                                                    </p>
                                                    {hasActiveFilters && (
                                                        <Button kind="ghost" size="sm" onClick={handleResetFilters}>
                                                            Clear Filters
                                                        </Button>
                                                    )}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    )}
                                </TableBody>
                            </Table>
                        </div>
                    )}
                </div>
            </div>

            {/* ── Footer / Pagination ── */}
            <div className="spp-process-footer">
                <div className="spp-row">
                    <span>Weight Mismatch Tracker v1.0</span>
                    <span>Page {page}</span>
                    {hasActiveFilters && <span>Filters active</span>}
                </div>
                <div className="spp-row">
                    <Button
                        kind="ghost"
                        size="sm"
                        onClick={() => setPage(Math.max(1, page - 1))}
                        disabled={page === 1}
                    >
                        Previous
                    </Button>
                    <Button
                        kind="ghost"
                        size="sm"
                        onClick={() => setPage(page + 1)}
                        disabled={!records || records.length < pageSize}
                    >
                        Next
                    </Button>
                </div>
            </div>

            {/* ── Detail Modal ── */}
            {selectedRecord && (
                <Modal
                    open={isSheetOpen}
                    onRequestClose={() => setIsSheetOpen(false)}
                    modalHeading="Weight Mismatch"
                    modalLabel={selectedRecord.lot_number}
                    passiveModal
                    size="lg"
                >
                    <Stack gap={5}>
                        {/* Header */}
                        <div className="spp-row spp-row--between">
                            <Tag type={wmtTagType(selectedRecord.status) as any}>
                                {selectedRecord.status}
                            </Tag>
                            <span className="spp-text-secondary">{selectedRecord.name}</span>
                        </div>
                        <p className="spp-text-secondary">
                            {(selectedRecord.process_code || '').replace(/_/g, ' ')} &bull;{' '}
                            {format(new Date(selectedRecord.creation), 'PPpp')}
                        </p>

                        {/* Metadata chips */}
                        <div className="spp-row">
                            <Tag type="gray">
                                <Hashtag size={10} />
                                {selectedRecord.lot_number}
                            </Tag>
                            {selectedRecord.batch_number && (
                                <Tag type="gray">Batch: {selectedRecord.batch_number}</Tag>
                            )}
                            {selectedRecord.deflashing_vendor && (
                                <Tag type="gray">Vendor: {selectedRecord.deflashing_vendor}</Tag>
                            )}
                        </div>

                        {/* Tabs */}
                        <Tabs>
                            <TabList aria-label="Weight mismatch tabs">
                                <Tab renderIcon={Scales}>Weights</Tab>
                                <Tab renderIcon={CheckmarkFilled}>Resolution</Tab>
                            </TabList>
                            <TabPanels>
                                {/* Weights Tab */}
                                <TabPanel>
                                    <Stack gap={5}>
                                        <div className="spp-field-row">
                                            <Tile>
                                                <Stack gap={2}>
                                                    <p className="spp-text-secondary">System Weight</p>
                                                    <p className="spp-section-title">
                                                        {(selectedRecord.system_weight || 0).toFixed(3)} Kg
                                                    </p>
                                                </Stack>
                                            </Tile>
                                            <Tile>
                                                <Stack gap={2}>
                                                    <p className="spp-text-secondary">Observed Weight</p>
                                                    <p className="spp-section-title">
                                                        {(selectedRecord.observed_weight || 0).toFixed(3)} Kg
                                                    </p>
                                                </Stack>
                                            </Tile>
                                            <Tile>
                                                <Stack gap={2}>
                                                    <p className="spp-text-secondary">Difference</p>
                                                    <Tag type={(selectedRecord.difference_in_weight || 0) < 0 ? 'red' : 'warm-gray'}>
                                                        {(selectedRecord.difference_in_weight || 0) >= 0 ? '+' : ''}
                                                        {(selectedRecord.difference_in_weight || 0).toFixed(3)} Kg
                                                    </Tag>
                                                </Stack>
                                            </Tile>
                                            <Tile>
                                                <Stack gap={2}>
                                                    <p className="spp-text-secondary">Tolerance</p>
                                                    <p className="spp-section-title">
                                                        {(selectedRecord.tolerance_kg || 0.05).toFixed(3)} Kg
                                                    </p>
                                                </Stack>
                                            </Tile>
                                        </div>

                                        <StructuredListWrapper>
                                            <StructuredListBody>
                                                <StructuredListRow>
                                                    <StructuredListCell head>Item</StructuredListCell>
                                                    <StructuredListCell>{selectedRecord.item_code || '—'}</StructuredListCell>
                                                </StructuredListRow>
                                                <StructuredListRow>
                                                    <StructuredListCell head>Source WH</StructuredListCell>
                                                    <StructuredListCell>{selectedRecord.source_warehouse || '—'}</StructuredListCell>
                                                </StructuredListRow>
                                                <StructuredListRow>
                                                    <StructuredListCell head>Target WH</StructuredListCell>
                                                    <StructuredListCell>{selectedRecord.target_warehouse || '—'}</StructuredListCell>
                                                </StructuredListRow>
                                                <StructuredListRow>
                                                    <StructuredListCell head>Observed By</StructuredListCell>
                                                    <StructuredListCell>{selectedRecord.observed_by || '—'}</StructuredListCell>
                                                </StructuredListRow>
                                            </StructuredListBody>
                                        </StructuredListWrapper>
                                    </Stack>
                                </TabPanel>

                                {/* Resolution Tab */}
                                <TabPanel>
                                    <Stack gap={4}>
                                        <StructuredListWrapper>
                                            <StructuredListBody>
                                                <StructuredListRow>
                                                    <StructuredListCell head>Status</StructuredListCell>
                                                    <StructuredListCell>
                                                        <Tag type={wmtTagType(selectedRecord.status) as any} size="sm">
                                                            {selectedRecord.status}
                                                        </Tag>
                                                    </StructuredListCell>
                                                </StructuredListRow>
                                                <StructuredListRow>
                                                    <StructuredListCell head>Reason Code</StructuredListCell>
                                                    <StructuredListCell>{selectedRecord.reason_code || '—'}</StructuredListCell>
                                                </StructuredListRow>
                                                <StructuredListRow>
                                                    <StructuredListCell head>Approved Weight</StructuredListCell>
                                                    <StructuredListCell>
                                                        {(selectedRecord.approved_weight || 0).toFixed(3)} Kg
                                                    </StructuredListCell>
                                                </StructuredListRow>
                                                <StructuredListRow>
                                                    <StructuredListCell head>Resolution Type</StructuredListCell>
                                                    <StructuredListCell>{selectedRecord.resolution_type || '—'}</StructuredListCell>
                                                </StructuredListRow>
                                                <StructuredListRow>
                                                    <StructuredListCell head>Resolution Ref</StructuredListCell>
                                                    <StructuredListCell>{selectedRecord.resolution_reference || '—'}</StructuredListCell>
                                                </StructuredListRow>
                                            </StructuredListBody>
                                        </StructuredListWrapper>
                                        {selectedRecord.resolution_notes && (
                                            <Tile>
                                                <Stack gap={2}>
                                                    <p className="spp-text-secondary">Notes</p>
                                                    <p>{selectedRecord.resolution_notes}</p>
                                                </Stack>
                                            </Tile>
                                        )}
                                    </Stack>
                                </TabPanel>
                            </TabPanels>
                        </Tabs>

                        {/* Footer actions */}
                        <div className="spp-row spp-row--between">
                            <span className="spp-text-secondary">Console Weight Mismatch Tracker</span>
                            <div className="spp-row">
                                {selectedRecord.status === 'Open' && (
                                    <Button
                                        kind="primary"
                                        size="sm"
                                        renderIcon={ArrowRight}
                                        onClick={handleSubmitForApproval}
                                        disabled={isSubmittingApproval}
                                    >
                                        {isSubmittingApproval ? 'Submitting…' : 'Submit for Approval'}
                                    </Button>
                                )}
                                {selectedRecord.status === 'Pending Approval' && (
                                    <Button
                                        kind="primary"
                                        size="sm"
                                        renderIcon={Checkmark}
                                        onClick={handleResolve}
                                    >
                                        Resolve
                                    </Button>
                                )}
                            </div>
                        </div>
                    </Stack>
                </Modal>
            )}

            {/* ── Resolution Dialog ── */}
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
