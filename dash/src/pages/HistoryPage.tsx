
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
    CodeSnippet,
} from '@carbon/react';
import {
    Renew,
    History,
    Launch,
    Warning,
    Information,
    Terminal,
    ArrowRight,
} from '@carbon/icons-react';
import { format } from 'date-fns';

// ─── JSON Viewer (Carbon CodeSnippet) ────────────────────────────────────────

function JSONViewer({ data, title }: { data: any; title: string }) {
    if (!data) {
        return (
            <div className="spp-empty-state">
                <p className="spp-text-secondary">No {title} available</p>
            </div>
        );
    }

    let parsed = data;
    if (typeof data === 'string') {
        try { parsed = JSON.parse(data); } catch { parsed = data; }
    }

    return (
        <Stack gap={3}>
            <p className="spp-section-title">{title}</p>
            <CodeSnippet type="multi" feedback="Copied to clipboard">
                {JSON.stringify(parsed, null, 2)}
            </CodeSnippet>
        </Stack>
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

    // ─── Status tag type helper ───────────────────────────────────────────────

    function statusTagType(status: string) {
        if (status === 'Success') return 'green';
        if (status === 'Pending') return 'cyan';
        if (status === 'Failed') return 'red';
        return 'gray';
    }

    // ─── Render ───────────────────────────────────────────────────────────────

    return (
        <div className="spp-process-screen">

            {/* ── Header ── */}
            <div className="spp-process-header">
                <div className="spp-process-header__title-block">
                    <div className="spp-process-header__icon">
                        <History size={20} />
                    </div>
                    <div>
                        <p className="spp-process-header__title">Transaction History</p>
                        <p className="spp-process-header__subtitle">Audit trail of all shopfloor submissions</p>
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
                                id="history-search"
                                labelText="Search Reference ID"
                                placeholder="Search ref ID..."
                                value={search}
                                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                            />
                            <Select
                                id="history-status"
                                labelText="Status"
                                value={statusFilter}
                                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                            >
                                <SelectItem value="all" text="All Statuses" />
                                <SelectItem value="Success" text="Success" />
                                <SelectItem value="Pending" text="Pending" />
                                <SelectItem value="Failed" text="Failed" />
                            </Select>
                        </div>
                        <div className="spp-field-row">
                            <Select
                                id="history-process"
                                labelText="Process Type"
                                value={processFilter}
                                onChange={(e) => { setProcessFilter(e.target.value); setPage(1); }}
                            >
                                <SelectItem value="all" text="All Processes" />
                                {processTypes.map((pt) => (
                                    <SelectItem key={pt} value={pt} text={pt} />
                                ))}
                            </Select>
                            <TextInput
                                id="history-date"
                                labelText="Date"
                                type="date"
                                value={dateFilter}
                                onChange={(e) => { setDateFilter(e.target.value); setPage(1); }}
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
                        <span className="spp-text-secondary">
                            Showing {filteredLogs.length} records
                        </span>
                        <Tag type="green">Success: {stats.success}</Tag>
                        <Tag type="cyan">Pending: {stats.pending}</Tag>
                        <Tag type="red">Failed: {stats.failed}</Tag>
                    </div>
                )}

                {/* ── Data Table ── */}
                <div className="spp-fill-column">
                    {isLoading ? (
                        <DataTableSkeleton columnCount={6} rowCount={6} showHeader={false} showToolbar={false} />
                    ) : (
                        <div className="spp-scroll">
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableHeader>Time / ID</TableHeader>
                                        <TableHeader>Process / Reference</TableHeader>
                                        <TableHeader>Submission</TableHeader>
                                        <TableHeader>Status</TableHeader>
                                        <TableHeader>ERP Document</TableHeader>
                                        <TableHeader className="spp-col-fit">Actions</TableHeader>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {filteredLogs.length > 0 ? (
                                        filteredLogs.map((log: any) => (
                                            <TableRow
                                                key={log.name}
                                                onClick={() => handleOpenDetails(log)}
                                            >
                                                {/* Time + ID */}
                                                <TableCell>
                                                    <Stack gap={1}>
                                                        <span>{format(new Date(log.submission_time), 'MMM dd, HH:mm:ss')}</span>
                                                        <span className="spp-text-secondary">{log.name}</span>
                                                    </Stack>
                                                </TableCell>

                                                {/* Process + Reference */}
                                                <TableCell>
                                                    <Stack gap={1}>
                                                        <div className="spp-row">
                                                            <span>{(log.process_code || '').replace(/_/g, ' ')}</span>
                                                            {log.target_system && (
                                                                <Tag type={log.target_system === 'Legacy' ? 'warm-gray' : 'blue'} size="sm">
                                                                    {log.target_system}
                                                                </Tag>
                                                            )}
                                                        </div>
                                                        <span className="spp-text-secondary">{log.reference_id}</span>
                                                    </Stack>
                                                </TableCell>

                                                {/* Submission Mode */}
                                                <TableCell>
                                                    <Tag type={log.submission_mode === 'Queued' ? 'warm-gray' : 'blue'} size="sm">
                                                        {log.submission_mode ?? 'Direct'}
                                                    </Tag>
                                                </TableCell>

                                                {/* Status */}
                                                <TableCell>
                                                    <Stack gap={1}>
                                                        <Tag type={statusTagType(log.status) as any} size="sm">
                                                            {log.status}
                                                        </Tag>
                                                        {log.detailed_error && log.status === 'Failed' && (
                                                            <span className="spp-text-secondary">{log.detailed_error}</span>
                                                        )}
                                                    </Stack>
                                                </TableCell>

                                                {/* ERP Document */}
                                                <TableCell>
                                                    {log.remote_reference_name ? (
                                                        <Stack gap={1}>
                                                            <span className="spp-text-secondary">{log.remote_reference_doctype}</span>
                                                            <div className="spp-row">
                                                                <span>{log.remote_reference_name}</span>
                                                                <Launch size={12} />
                                                            </div>
                                                        </Stack>
                                                    ) : (
                                                        <Tag type="gray" size="sm">Unprocessed</Tag>
                                                    )}
                                                </TableCell>

                                                {/* Actions */}
                                                <TableCell onClick={(e) => e.stopPropagation()}>
                                                    <div className="spp-row">
                                                        {log.remote_reference_name && (
                                                            <Button
                                                                kind="ghost"
                                                                size="sm"
                                                                hasIconOnly
                                                                renderIcon={Launch}
                                                                iconDescription="Open in Ops ERP"
                                                                onClick={() => handleOpenRemote(log.site_url, log.remote_reference_doctype, log.remote_reference_name)}
                                                            />
                                                        )}
                                                        {log.status !== 'Success' && (
                                                            <Button
                                                                kind="ghost"
                                                                size="sm"
                                                                hasIconOnly
                                                                renderIcon={Renew}
                                                                iconDescription="Retry submission"
                                                                onClick={() => handleRetry(log.name)}
                                                                disabled={isRetrying}
                                                            />
                                                        )}
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        ))
                                    ) : (
                                        <TableRow>
                                            <TableCell colSpan={6}>
                                                <div className="spp-empty-state">
                                                    <Warning size={32} />
                                                    <p className="spp-section-title">No transaction logs found</p>
                                                    <p className="spp-text-secondary">
                                                        {hasActiveFilters
                                                            ? 'Try clearing filters or using a different search term.'
                                                            : 'Shopfloor submissions will appear here once recorded.'}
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
                    <span>Audit Log v1.0</span>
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
                        disabled={!transactionLogs || transactionLogs.length < pageSize}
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
                    <Stack gap={5}>
                        {/* Header meta */}
                        <div className="spp-row spp-row--between">
                            <Tag type={statusTagType(selectedLog.status) as any}>
                                {selectedLog.status}
                            </Tag>
                            <span className="spp-text-secondary">{selectedLog.name}</span>
                        </div>
                        <p className="spp-text-secondary">
                            {format(new Date(selectedLog.submission_time), 'PPpp')}
                        </p>

                        {/* Metadata chips */}
                        <div className="spp-row">
                            <Tag type="gray">User: {selectedLog.submitted_by || 'Unknown'}</Tag>
                            <Tag type={selectedLog.submission_mode === 'Queued' ? 'warm-gray' : 'blue'}>
                                Mode: {selectedLog.submission_mode ?? 'Direct'}
                            </Tag>
                            {selectedLog.remote_reference_name && (
                                <Button
                                    kind="ghost"
                                    size="sm"
                                    renderIcon={Launch}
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
                                    <Stack gap={4}>
                                        {selectedLog.detailed_error && (
                                            <InlineNotification
                                                kind="error"
                                                lowContrast
                                                hideCloseButton
                                                title="Traceback"
                                                subtitle={selectedLog.detailed_error}
                                            />
                                        )}
                                        <div className="spp-field-row">
                                            <Tile>
                                                <Stack gap={3}>
                                                    <p className="spp-section-title">Operation Details</p>
                                                    <StructuredListWrapper>
                                                        <StructuredListBody>
                                                            <StructuredListRow>
                                                                <StructuredListCell head>Process</StructuredListCell>
                                                                <StructuredListCell>
                                                                    {(selectedLog.process_code || '').replace(/_/g, ' ')}
                                                                </StructuredListCell>
                                                            </StructuredListRow>
                                                            <StructuredListRow>
                                                                <StructuredListCell head>Target System</StructuredListCell>
                                                                <StructuredListCell>
                                                                    <Tag
                                                                        type={selectedLog.target_system === 'Legacy' ? 'warm-gray' : 'blue'}
                                                                        size="sm"
                                                                    >
                                                                        {selectedLog.target_system || 'Unspecified'}
                                                                    </Tag>
                                                                </StructuredListCell>
                                                            </StructuredListRow>
                                                            <StructuredListRow>
                                                                <StructuredListCell head>Remote Site</StructuredListCell>
                                                                <StructuredListCell>{selectedLog.site_url}</StructuredListCell>
                                                            </StructuredListRow>
                                                            <StructuredListRow>
                                                                <StructuredListCell head>Log Reference</StructuredListCell>
                                                                <StructuredListCell>{selectedLog.name}</StructuredListCell>
                                                            </StructuredListRow>
                                                        </StructuredListBody>
                                                    </StructuredListWrapper>
                                                </Stack>
                                            </Tile>
                                            <Tile>
                                                <Stack gap={4}>
                                                    <p className="spp-section-title">Process Status</p>
                                                    <StructuredListWrapper>
                                                        <StructuredListBody>
                                                            <StructuredListRow>
                                                                <StructuredListCell head>Sync State</StructuredListCell>
                                                                <StructuredListCell>
                                                                    <Tag
                                                                        type={selectedLog.submission_mode === 'Queued' ? 'warm-gray' : 'blue'}
                                                                        size="sm"
                                                                    >
                                                                        {selectedLog.submission_mode ?? 'Direct'}
                                                                    </Tag>
                                                                </StructuredListCell>
                                                            </StructuredListRow>
                                                        </StructuredListBody>
                                                    </StructuredListWrapper>
                                                    <p className="spp-text-secondary">
                                                        {selectedLog.submission_mode === 'Queued'
                                                            ? 'This transaction was queued during an offline period and recovered later.'
                                                            : 'This transaction was sent directly to the server in real-time.'}
                                                    </p>
                                                    {selectedLog.status !== 'Success' && (
                                                        <Button
                                                            kind="secondary"
                                                            renderIcon={Renew}
                                                            onClick={() => handleRetry(selectedLog.name)}
                                                            disabled={isRetrying}
                                                        >
                                                            Retry This Submission
                                                        </Button>
                                                    )}
                                                </Stack>
                                            </Tile>
                                        </div>
                                    </Stack>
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
                    </Stack>
                </Modal>
            )}
        </div>
    );
}
