import { useState, useEffect } from 'react'
import { useFrappeGetCall, useFrappeGetDocList } from 'frappe-react-sdk'
import { format } from 'date-fns'
import {
    Search,
    Renew,
    CheckmarkFilled,
    MisuseOutline,
    ChevronLeft,
    ChevronRight,
    Time,
    Document,
    ArrowUpRight,
    Chemistry,
    User,
    DataBase,
    Security,
    WarningFilled,
    Information,
    Terminal,
    ArrowRight,
    Launch
} from '@carbon/icons-react'
import { Tile } from '@carbon/react'
import { TextInput } from '@carbon/react'
import { Button } from '@carbon/react'
import { IconButton } from '@/components/shared/IconButton'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { Tag } from '@carbon/react'
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow
} from '@carbon/react'
import { Select, SelectItem } from '@carbon/react'
import { Modal } from '@carbon/react'
import { SkeletonText } from '@carbon/react'
import { Tabs, TabList, Tab, TabPanels, TabPanel } from '@carbon/react'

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
                <div className="relative w-56">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50" size={16} />
                    <TextInput
                        id="search-item-header"
                        placeholder="Search item..."
                        labelText=""
                        className="pl-9 text-xs"
                        value={searchItem}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                            setSearchItem(e.target.value)
                            setPage(1)
                        }}
                    />
                </div>
            )}
            headerActions={(
                <Button
                    size="sm"
                    kind="ghost"
                    onClick={() => refresh()}
                    renderIcon={Renew}
                    className="h-9 px-4 text-white border-slate-600 gap-2"
                >
                    <span className="text-xs font-semibold uppercase tracking-widest">Refresh</span>
                </Button>
            )}
            bodyScrollable
        >
            <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 opacity-50" size={16} />
                    <TextInput
                        id="search-batch"
                        placeholder="FILTER BY BATCH..."
                        labelText=""
                        className="pl-9 h-10 font-semibold uppercase"
                        value={searchBatch}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                            setSearchBatch(e.target.value)
                            setPage(1)
                        }}
                    />
                </div>
                <div>
                    <Select
                        id="status-filter"
                        labelText=""
                        value={statusFilter}
                        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                            setStatusFilter(e.target.value)
                            setPage(1)
                        }}
                    >
                        <SelectItem value="all" text="All Entries" />
                        <SelectItem value="Synced" text="Synced" />
                        <SelectItem value="Pending" text="Pending" />
                        <SelectItem value="Failed" text="Failed" />
                    </Select>
                </div>
                <Button
                    kind="ghost"
                    onClick={() => {
                        setSearchItem('')
                        setSearchBatch('')
                        setStatusFilter('all')
                        setPage(1)
                    }}
                    className="h-10 text-sm font-semibold uppercase tracking-widest"
                >
                    RESET FILTERS
                </Button>
            </section>

            <Tile className="flex-1 flex flex-col min-h-0 overflow-hidden p-0">
                <div className="py-3 px-4 border-b">
                    <div className="text-sm font-bold uppercase tracking-widest text-gray-500 flex items-center justify-between w-full">
                        <span>Recent Inspections</span>
                        <div className="flex items-center gap-4">
                            <div className="flex items-center gap-1.5 opacity-60">
                                <div className="w-1.5 h-1.5 rounded-full bg-green-500" />
                                <span>Synced</span>
                            </div>
                            <div className="flex items-center gap-1.5 opacity-60">
                                <div className="w-1.5 h-1.5 rounded-full bg-orange-500" />
                                <span>Pending</span>
                            </div>
                            <div className="flex items-center gap-1.5 opacity-60">
                                <div className="w-1.5 h-1.5 rounded-full bg-red-500" />
                                <span>Failed</span>
                            </div>
                        </div>
                    </div>
                </div>
                <div className="p-0 flex-1 overflow-auto">
                    <Table size="sm" className="text-xs">
                        <TableHead className="sticky top-0 z-20">
                            <TableRow>
                                <TableHeader className="w-[180px] font-bold uppercase tracking-tighter text-xs py-4 pl-6">Time / ID</TableHeader>
                                <TableHeader className="font-bold uppercase tracking-tighter text-xs">Batch Traceability</TableHeader>
                                <TableHeader className="font-bold uppercase tracking-tighter text-xs">Material Info</TableHeader>
                                <TableHeader className="font-bold uppercase tracking-tighter text-xs">Operator</TableHeader>
                                <TableHeader className="font-bold uppercase tracking-tighter text-xs">Sync State</TableHeader>
                                <TableHeader className="font-bold uppercase tracking-tighter text-xs text-right pr-6">Action</TableHeader>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {inspections.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="h-64 text-center">
                                        <div className="flex flex-col items-center justify-center text-gray-400 opacity-30">
                                            <WarningFilled size={40} className="mb-2" />
                                            <span className="font-bold uppercase tracking-widest text-sm">No inspections found</span>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ) : (
                                inspections.map((qi: any) => (
                                    <TableRow
                                        key={qi.name}
                                        className="group hover:bg-primary/5 transition-all cursor-pointer border-b border-muted/20"
                                        onClick={() => setSelectedName(qi.name)}
                                    >
                                        <TableCell className="py-4 pl-6">
                                            <div className="flex flex-col gap-0.5">
                                                <span className="font-semibold">{format(new Date(qi.creation), 'MMM dd, HH:mm:ss')}</span>
                                                <span className="text-xs text-gray-500 font-mono tracking-tighter">{qi.name}</span>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col gap-1">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-[8px] font-semibold text-gray-400 uppercase tracking-widest w-12">Native:</span>
                                                    <span className="font-mono text-xs">{qi.batch_no}</span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <span className="text-[8px] font-semibold text-primary/50 uppercase tracking-widest w-12">SPP:</span>
                                                    <span className="font-semibold text-primary/80 text-xs tracking-tight">{qi.spp_batch_no || qi.mix_barcode || '—'}</span>
                                                </div>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col gap-0.5">
                                                <span className="font-semibold text-[11px] uppercase tracking-tight">{qi.item_code}</span>
                                                <span className="text-xs font-bold text-gray-500 uppercase">{qi.qty} KG INSP</span>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex items-center gap-2">
                                                <div className="h-7 w-7 rounded bg-primary/10 flex items-center justify-center font-semibold text-xs text-primary border border-primary/20 uppercase">
                                                    {qi.inspected_by?.substring(0, 2).toUpperCase() || '??'}
                                                </div>
                                                <span className="font-bold text-xs uppercase tracking-tight truncate max-w-[100px]">{qi.inspector_name || qi.inspected_by}</span>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col gap-1">
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-2 h-2 rounded-full ${qi.sync_status === 'Synced' ? 'bg-green-500' :
                                                        qi.sync_status === 'Pending' ? 'bg-orange-400 animate-pulse' :
                                                            'bg-red-500'
                                                        }`} />
                                                    <span className={`font-semibold uppercase tracking-tighter text-xs ${qi.sync_status === 'Synced' ? 'text-green-600' :
                                                        qi.sync_status === 'Pending' ? 'text-orange-500' : 'text-red-500'
                                                        }`}>
                                                        {qi.sync_status}
                                                    </span>
                                                </div>
                                                {qi.ops_reference && qi.sync_status === 'Synced' && (
                                                    <span className="text-xs font-bold text-gray-400 flex items-center gap-1 uppercase">
                                                        <ArrowUpRight size={8} /> {qi.ops_reference}
                                                    </span>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-right pr-6">
                                            <IconButton aria-label="Open inspection details" variant="ghost" size="icon-sm" className="opacity-30 group-hover:opacity-100 transition-all">
                                                <ArrowUpRight size={16} />
                                            </IconButton>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>
            </Tile>

            <footer className="flex items-center justify-between px-2 py-4 border-t">
                <div className="text-xs text-gray-500 font-semibold uppercase tracking-[0.2em] opacity-40">
                    Audit Log v2.0 • Page {page}
                </div>
                <div className="flex gap-4">
                    <Button
                        kind="ghost"
                        size="sm"
                        onClick={() => setPage(Math.max(1, page - 1))}
                        disabled={page === 1}
                        renderIcon={ChevronLeft}
                        className="h-9 px-4 text-xs uppercase font-semibold tracking-widest gap-2"
                    >
                        Previous
                    </Button>
                    <div className="w-[1px] h-9 bg-gray-200" />
                    <Button
                        kind="ghost"
                        size="sm"
                        onClick={() => setPage(page + 1)}
                        disabled={inspections.length < pageSize}
                        renderIcon={ChevronRight}
                        className="h-9 px-4 text-xs uppercase font-semibold tracking-widest gap-2"
                    >
                        Next
                    </Button>
                </div>
            </footer>

            {/* DETAIL VIEW MODAL */}
            <Modal
                open={!!selectedName}
                onRequestClose={() => setSelectedName(null)}
                passiveModal
                modalHeading=""
                size="lg"
            >
                {isDetailLoading ? (
                    <div className="h-full flex items-center justify-center">
                        <SkeletonText />
                    </div>
                ) : selectedRecord ? (
                    <>
                        <div className="p-6 border-b">
                            <div className="flex items-center justify-between mb-2">
                                <Tag
                                    type={selectedRecord.sync_status === 'Synced' ? 'green' : selectedRecord.sync_status === 'Pending' ? 'warm-gray' : 'red'}
                                    className="uppercase text-xs font-semibold"
                                >
                                    {selectedRecord.sync_status}
                                </Tag>
                                <span className="text-xs font-mono text-gray-500">{selectedRecord.name}</span>
                            </div>
                            <div className="text-2xl font-semibold uppercase tracking-tight flex items-center gap-3">
                                <Chemistry size={24} className="text-primary" />
                                {selectedRecord.item_code}
                                <ArrowRight size={20} className="text-gray-300" />
                            </div>
                            <div className="text-xs font-mono uppercase tracking-tighter opacity-70 mt-1">
                                Batch: {selectedRecord.batch_no} • {format(new Date(selectedRecord.creation), 'PPpp')}
                            </div>

                            <div className="mt-6 flex flex-wrap gap-3">
                                <div className="flex items-center gap-2 px-3 py-2 bg-gray-100 rounded-lg border">
                                    <div className="p-1 px-1.5 bg-white rounded text-xs font-semibold text-gray-500 tracking-widest uppercase">Inspector</div>
                                    <span className="text-xs font-bold uppercase tracking-tight">{selectedRecord.inspector_name || selectedRecord.inspected_by}</span>
                                </div>
                                <div className="flex items-center gap-2 px-3 py-2 bg-gray-100 rounded-lg border">
                                    <div className="p-1 px-1.5 bg-white rounded text-xs font-semibold text-gray-500 tracking-widest uppercase">Qty</div>
                                    <span className="text-xs font-bold uppercase tracking-tight">{selectedRecord.qty} KG</span>
                                </div>
                                {selectedRecord.ops_reference && (
                                    <Button
                                        kind="secondary"
                                        size="sm"
                                        renderIcon={Launch}
                                        className="h-10 px-4 font-bold uppercase text-xs gap-2"
                                        onClick={() => window.open(`http://25spp.local:8000/app/quality-inspection/${selectedRecord.ops_reference}`, '_blank')}
                                    >
                                        View in Ops ERP
                                    </Button>
                                )}
                            </div>
                        </div>

                        <div className="flex-1 min-h-0 flex flex-col p-4">
                            <Tabs>
                                <TabList aria-label="Inspection tabs">
                                    <Tab><span className="flex items-center gap-2"><Information size={12} /> Readings</span></Tab>
                                    <Tab><span className="flex items-center gap-2"><Terminal size={12} /> Traceability</span></Tab>
                                </TabList>
                                <TabPanels>
                                    <TabPanel>
                                        <div className="space-y-4 p-2">
                                            {selectedRecord.remarks && (
                                                <div className="p-4 bg-primary/5 border-2 border-primary/10 rounded-sm mb-4">
                                                    <div className="flex items-center gap-2 mb-2 text-primary/70">
                                                        <Document size={16} />
                                                        <span className="text-xs font-semibold uppercase tracking-widest">Additional Remarks</span>
                                                    </div>
                                                    <p className="text-xs font-medium p-3 bg-white/50 rounded-lg border border-primary/5">
                                                        {selectedRecord.remarks}
                                                    </p>
                                                </div>
                                            )}

                                            <div className="border rounded-sm overflow-hidden shadow-sm">
                                                <Table size="sm" className="text-xs">
                                                    <TableHead>
                                                        <TableRow>
                                                            <TableHeader className="font-bold uppercase text-xs py-3">Specification</TableHeader>
                                                            <TableHeader className="font-bold uppercase text-xs text-center">Target</TableHeader>
                                                            <TableHeader className="font-bold uppercase text-xs text-right pr-4">Result</TableHeader>
                                                        </TableRow>
                                                    </TableHead>
                                                    <TableBody>
                                                        {selectedRecord.readings?.map((r: any, i: number) => (
                                                            <TableRow key={i} className="border-b">
                                                                <TableCell className="font-bold text-[11px] uppercase tracking-tight py-4">{r.specification}</TableCell>
                                                                <TableCell className="text-center text-xs font-medium text-gray-500">
                                                                    {r.min_value} - {r.max_value}
                                                                </TableCell>
                                                                <TableCell className="text-right pr-4">
                                                                    <Tag
                                                                        type={r.status === 'Accepted' ? 'green' : 'red'}
                                                                        className="font-semibold text-[11px]"
                                                                    >
                                                                        {r.reading_1}
                                                                    </Tag>
                                                                </TableCell>
                                                            </TableRow>
                                                        ))}
                                                    </TableBody>
                                                </Table>
                                            </div>
                                        </div>
                                    </TabPanel>
                                    <TabPanel>
                                        <div className="space-y-6 p-2">
                                            {selectedRecord.sync_error && (
                                                <div className="p-4 bg-red-500/5 border-2 border-red-500/10 rounded-sm">
                                                    <div className="flex items-center gap-2 mb-2 text-red-600">
                                                        <WarningFilled size={16} />
                                                        <span className="text-xs font-semibold uppercase tracking-widest">Sync Failure Details</span>
                                                    </div>
                                                    <p className="text-xs font-medium text-red-500/80 font-mono p-3 bg-red-50/50 rounded-lg">
                                                        {selectedRecord.sync_error}
                                                    </p>
                                                </div>
                                            )}

                                            <div className="grid grid-cols-1 gap-4">
                                                <TraceCard label="SPP Batch" value={selectedRecord.spp_batch_no} icon={Time} />
                                                <TraceCard label="Mix Barcode" value={selectedRecord.mix_barcode} icon={Search} />
                                                <TraceCard label="Source Warehouse" value={selectedRecord.warehouse} icon={DataBase} />
                                                <TraceCard label="Ops Reference" value={selectedRecord.ops_reference} icon={Launch} subValue={selectedRecord.ops_stock_entry} />
                                            </div>
                                        </div>
                                    </TabPanel>
                                </TabPanels>
                            </Tabs>
                        </div>

                        <div className="p-4 border-t flex justify-end items-center gap-4">
                            <span className="text-xs font-semibold text-gray-400 flex items-center gap-1.5 uppercase tracking-widest">
                                <Security size={12} /> Audit Record Locked
                            </span>
                            <Button kind="secondary" size="sm" className="h-9 px-6 font-bold uppercase text-xs" onClick={() => setSelectedName(null)}>
                                Dismiss
                            </Button>
                        </div>
                    </>
                ) : null}
            </Modal>
        </ProcessScreen>
    )
}

function TraceCard({ label, value, icon: Icon, subValue }: { label: string, value: string, icon: any, subValue?: string }) {
    return (
        <div className="flex items-start gap-4 p-4 bg-gray-50 border rounded-sm group hover:border-primary/20 transition-all">
            <div className="h-10 w-10 bg-white rounded-lg flex items-center justify-center shrink-0 border shadow-sm">
                <Icon size={20} className="opacity-60" />
            </div>
            <div className="space-y-0.5">
                <div className="text-xs font-semibold uppercase tracking-widest text-gray-400">{label}</div>
                <div className="text-[13px] font-semibold uppercase tracking-tight">{value || 'UNAVAILABLE'}</div>
                {subValue && <div className="text-xs font-bold text-primary/60 uppercase tracking-tighter">{subValue}</div>}
            </div>
        </div>
    )
}
