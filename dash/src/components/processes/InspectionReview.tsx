import { useState } from 'react'
import { useFrappeGetCall, useFrappeGetDocList } from 'frappe-react-sdk'
import { format } from 'date-fns'
import {
    Search,
    Renew,
    ChevronLeft,
    ChevronRight,
    Document,
    ArrowUpRight,
    Chemistry,
    DataBase,
    Security,
    WarningFilled,
    Information,
    Terminal,
    ArrowRight,
    Launch,
    Time,
} from '@carbon/icons-react'
import {
    Tile,
    TextInput,
    Button,
    Tag,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    Select,
    SelectItem,
    Modal,
    SkeletonText,
    Tabs,
    TabList,
    Tab,
    TabPanels,
    TabPanel,
    Stack,
    InlineNotification,
    Layer,
} from '@carbon/react'
import { ProcessScreen } from '@/components/shared/ProcessScreen'

export default function InspectionReview() {
    const [page, setPage] = useState(1)
    const [pageSize] = useState(20)
    const [searchItem, setSearchItem] = useState('')
    const [searchBatch, setSearchBatch] = useState('')
    const [statusFilter, setStatusFilter] = useState('all')

    // Selection state
    const [selectedName, setSelectedName] = useState<string | null>(null)

    // Build filters array
    const filters: any[] = []
    if (searchItem) filters.push(['item_code', 'like', `%${searchItem}%`])
    if (searchBatch) filters.push(['batch_no', 'like', `%${searchBatch}%`])
    if (statusFilter !== 'all') filters.push(['sync_status', '=', statusFilter])

    const { data: inspectionsData, mutate: refresh, isLoading } = useFrappeGetDocList(
        'Console Compound Inspection',
        {
            fields: ['*'],
            filters: filters.length > 0 ? filters : undefined,
            orderBy: { field: 'creation', order: 'desc' },
            limit_start: (page - 1) * pageSize,
            limit: pageSize
        }
    )

    const inspections = inspectionsData || []

    // Fetch details for the selected record
    const { data: detailData, isLoading: isDetailLoading } = useFrappeGetCall(
        'frappe.client.get',
        {
            doctype: 'Console Compound Inspection',
            name: selectedName || ''
        },
        selectedName ? undefined : null
    )

    const selectedRecord = detailData?.message

    return (
        <ProcessScreen
            icon={Document}
            title="Inspection Review"
            subtitle="Quality Control Audit & Sync Verification Desk"
            headerExtra={(
                <TextInput
                    id="search-item-header"
                    labelText=""
                    placeholder="Search item…"
                    value={searchItem}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                        setSearchItem(e.target.value)
                        setPage(1)
                    }}
                    size="sm"
                />
            )}
            headerActions={(
                <Button
                    size="sm"
                    kind="ghost"
                    onClick={() => refresh()}
                    renderIcon={Renew}
                >
                    Refresh
                </Button>
            )}
            bodyScrollable
        >
            {/* ── Filters ── */}
            <Tile>
                <Layer>
                    <div className="spp-field-row">
                        <TextInput
                            id="search-batch"
                            size="lg"
                            labelText="Filter by batch"
                            placeholder="Batch number…"
                            value={searchBatch}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                setSearchBatch(e.target.value)
                                setPage(1)
                            }}
                        />
                        <Select
                            id="status-filter"
                            size="lg"
                            labelText="Sync status"
                            value={statusFilter}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                                setStatusFilter(e.target.value)
                                setPage(1)
                            }}
                        >
                            <SelectItem value="all" text="All entries" />
                            <SelectItem value="Synced" text="Synced" />
                            <SelectItem value="Pending" text="Pending" />
                            <SelectItem value="Failed" text="Failed" />
                        </Select>
                    </div>
                </Layer>
                <div className="spp-actions-end">
                    <Button
                        kind="ghost"
                        size="sm"
                        onClick={() => {
                            setSearchItem('')
                            setSearchBatch('')
                            setStatusFilter('all')
                            setPage(1)
                        }}
                    >
                        Reset filters
                    </Button>
                </div>
            </Tile>

            {/* ── Inspections table ── */}
            <Tile className="spp-panel spp-panel--flex">
                <div className="spp-panel-header">
                    <h3 className="spp-panel-header__title">Recent inspections</h3>
                    <div className="spp-panel-header__meta">
                        <Tag type="green" size="sm">Synced</Tag>
                        <Tag type="warm-gray" size="sm">Pending</Tag>
                        <Tag type="red" size="sm">Failed</Tag>
                    </div>
                </div>
                <div className="spp-panel-body spp-panel-body--scroll">
                        <Table size="sm">
                            <TableHead>
                                <TableRow>
                                    <TableHeader>Time / ID</TableHeader>
                                    <TableHeader>Batch traceability</TableHeader>
                                    <TableHeader>Material info</TableHeader>
                                    <TableHeader>Operator</TableHeader>
                                    <TableHeader>Sync state</TableHeader>
                                    <TableHeader />
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {inspections.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={6}>
                                            <div className="spp-empty-state">
                                                <WarningFilled size={32} />
                                                <p className="spp-text-secondary">No inspections found</p>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    inspections.map((qi: any) => (
                                        <TableRow
                                            key={qi.name}
                                            onClick={() => setSelectedName(qi.name)}
                                        >
                                            <TableCell>
                                                <Stack gap={1}>
                                                    <span className="spp-kv__value">{format(new Date(qi.creation), 'MMM dd, HH:mm:ss')}</span>
                                                    <span className="spp-text-secondary">{qi.name}</span>
                                                </Stack>
                                            </TableCell>
                                            <TableCell>
                                                <Stack gap={1}>
                                                    <div className="spp-kv">
                                                        <span className="spp-kv__label">Native</span>
                                                        <span className="spp-kv__value">{qi.batch_no}</span>
                                                    </div>
                                                    <div className="spp-kv">
                                                        <span className="spp-kv__label">SPP</span>
                                                        <span className="spp-kv__value">{qi.spp_batch_no || qi.mix_barcode || '—'}</span>
                                                    </div>
                                                </Stack>
                                            </TableCell>
                                            <TableCell>
                                                <Stack gap={1}>
                                                    <span className="spp-kv__value">{qi.item_code}</span>
                                                    <span className="spp-text-secondary">{qi.qty} kg insp.</span>
                                                </Stack>
                                            </TableCell>
                                            <TableCell>
                                                <span className="spp-kv__value">{qi.inspector_name || qi.inspected_by}</span>
                                            </TableCell>
                                            <TableCell>
                                                <Stack gap={1}>
                                                    <Tag
                                                        type={
                                                            qi.sync_status === 'Synced' ? 'green' :
                                                                qi.sync_status === 'Pending' ? 'warm-gray' : 'red'
                                                        }
                                                        size="sm"
                                                    >
                                                        {qi.sync_status}
                                                    </Tag>
                                                    {qi.ops_reference && qi.sync_status === 'Synced' && (
                                                        <div className="spp-kv">
                                                            <ArrowUpRight size={10} />
                                                            <span className="spp-text-secondary">{qi.ops_reference}</span>
                                                        </div>
                                                    )}
                                                </Stack>
                                            </TableCell>
                                            <TableCell>
                                                <Button
                                                    kind="ghost"
                                                    size="sm"
                                                    hasIconOnly
                                                    renderIcon={ArrowUpRight}
                                                    iconDescription="Open inspection details"
                                                    onClick={() => setSelectedName(qi.name)}
                                                />
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                </div>
            </Tile>

            {/* ── Pagination ── */}
            <div className="spp-row spp-row--between">
                <span className="spp-text-secondary">Page {page}</span>
                <div className="spp-row">
                    <Button
                        kind="ghost"
                        size="sm"
                        onClick={() => setPage(Math.max(1, page - 1))}
                        disabled={page === 1}
                        renderIcon={ChevronLeft}
                    >
                        Previous
                    </Button>
                    <Button
                        kind="ghost"
                        size="sm"
                        onClick={() => setPage(page + 1)}
                        disabled={inspections.length < pageSize}
                        renderIcon={ChevronRight}
                    >
                        Next
                    </Button>
                </div>
            </div>

            {/* ── Detail modal ── */}
            <Modal
                open={!!selectedName}
                onRequestClose={() => setSelectedName(null)}
                passiveModal
                modalHeading=""
                size="lg"
            >
                {isDetailLoading ? (
                    <SkeletonText />
                ) : selectedRecord ? (
                    <Stack gap={6}>
                        {/* Modal header */}
                        <Stack gap={3}>
                            <div className="spp-row spp-row--between">
                                <Tag
                                    type={selectedRecord.sync_status === 'Synced' ? 'green' : selectedRecord.sync_status === 'Pending' ? 'warm-gray' : 'red'}
                                >
                                    {selectedRecord.sync_status}
                                </Tag>
                                <span className="spp-text-secondary">{selectedRecord.name}</span>
                            </div>
                            <div className="spp-row">
                                <Chemistry size={24} />
                                <h3 className="spp-section-title">{selectedRecord.item_code}</h3>
                                <ArrowRight size={20} />
                            </div>
                            <span className="spp-text-secondary">
                                Batch: {selectedRecord.batch_no} · {format(new Date(selectedRecord.creation), 'PPpp')}
                            </span>
                            <div className="spp-row">
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Inspector</span>
                                    <span className="spp-kv__value">{selectedRecord.inspector_name || selectedRecord.inspected_by}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Qty</span>
                                    <span className="spp-kv__value">{selectedRecord.qty} kg</span>
                                </div>
                                {selectedRecord.ops_reference && (
                                    <Button
                                        kind="secondary"
                                        size="sm"
                                        renderIcon={Launch}
                                        onClick={() => window.open(`http://25spp.local:8000/app/quality-inspection/${selectedRecord.ops_reference}`, '_blank')}
                                    >
                                        View in Ops ERP
                                    </Button>
                                )}
                            </div>
                        </Stack>

                        {/* Tabs */}
                        <Tabs>
                            <TabList aria-label="Inspection tabs">
                                <Tab>
                                    <span className="spp-row"><Information size={12} />Readings</span>
                                </Tab>
                                <Tab>
                                    <span className="spp-row"><Terminal size={12} />Traceability</span>
                                </Tab>
                            </TabList>
                            <TabPanels>
                                <TabPanel>
                                    <Stack gap={4}>
                                        {selectedRecord.remarks && (
                                            <InlineNotification
                                                kind="info"
                                                lowContrast
                                                hideCloseButton
                                                title="Additional remarks"
                                                subtitle={selectedRecord.remarks}
                                            />
                                        )}
                                        <Table size="sm">
                                            <TableHead>
                                                <TableRow>
                                                    <TableHeader>Specification</TableHeader>
                                                    <TableHeader>Target</TableHeader>
                                                    <TableHeader>Result</TableHeader>
                                                </TableRow>
                                            </TableHead>
                                            <TableBody>
                                                {selectedRecord.readings?.map((r: any, i: number) => (
                                                    <TableRow key={i}>
                                                        <TableCell>{r.specification}</TableCell>
                                                        <TableCell>{r.min_value} – {r.max_value}</TableCell>
                                                        <TableCell>
                                                            <Tag type={r.status === 'Accepted' ? 'green' : 'red'}>
                                                                {r.reading_1}
                                                            </Tag>
                                                        </TableCell>
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                        </Table>
                                    </Stack>
                                </TabPanel>
                                <TabPanel>
                                    <Stack gap={4}>
                                        {selectedRecord.sync_error && (
                                            <InlineNotification
                                                kind="error"
                                                lowContrast
                                                hideCloseButton
                                                title="Sync failure details"
                                                subtitle={selectedRecord.sync_error}
                                            />
                                        )}
                                        <TraceCard label="SPP Batch" value={selectedRecord.spp_batch_no} icon={Time} />
                                        <TraceCard label="Mix Barcode" value={selectedRecord.mix_barcode} icon={Search} />
                                        <TraceCard label="Source Warehouse" value={selectedRecord.warehouse} icon={DataBase} />
                                        <TraceCard label="Ops Reference" value={selectedRecord.ops_reference} icon={Launch} subValue={selectedRecord.ops_stock_entry} />
                                    </Stack>
                                </TabPanel>
                            </TabPanels>
                        </Tabs>

                        {/* Modal footer */}
                        <div className="spp-row spp-row--between">
                            <div className="spp-kv">
                                <Security size={12} />
                                <span className="spp-text-secondary">Audit record locked</span>
                            </div>
                            <Button kind="secondary" size="sm" onClick={() => setSelectedName(null)}>
                                Dismiss
                            </Button>
                        </div>
                    </Stack>
                ) : null}
            </Modal>
        </ProcessScreen>
    )
}

function TraceCard({ label, value, icon: Icon, subValue }: { label: string; value: string; icon: any; subValue?: string }) {
    return (
        <Tile>
            <div className="spp-row">
                <Icon size={20} />
                <Stack gap={1}>
                    <span className="spp-kv__label">{label}</span>
                    <span className="spp-kv__value">{value || 'Unavailable'}</span>
                    {subValue && <span className="spp-text-secondary">{subValue}</span>}
                </Stack>
            </div>
        </Tile>
    )
}
