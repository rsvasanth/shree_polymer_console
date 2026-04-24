import { useState } from 'react'
import { useFrappeGetCall } from 'frappe-react-sdk'
import { format } from 'date-fns'
import { 
    Search, 
    RefreshCcw, 
    CheckCircle2, 
    XCircle, 
    ChevronLeft, 
    ChevronRight,
    Clock,
    FileText,
    ArrowUpRight,
    FlaskConical,
    User,
    Database,
    ShieldCheck,
    Paperclip,
    ExternalLink,
    AlertCircle
} from 'lucide-react'
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { 
    Table, 
    TableBody, 
    TableCell, 
    TableHead, 
    TableHeader, 
    TableRow 
} from "@/components/ui/table"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
    SheetDescription,
} from "@/components/ui/sheet"
import { Separator } from "@/components/ui/separator"

export default function InspectionReview() {
    const [page, setPage] = useState(1)
    const [pageSize] = useState(10)
    const [searchItem, setSearchItem] = useState('')
    const [searchBatch, setSearchBatch] = useState('')
    const [statusFilter, setStatusFilter] = useState('all')
    
    // Selection state
    const [selectedName, setSelectedName] = useState<string | null>(null)

    const filters: any = {}
    if (searchItem) filters.item_code = ['like', `%${searchItem}%`]
    if (searchBatch) filters.batch_no = ['like', `%${searchBatch}%`]
    if (statusFilter !== 'all') filters.sync_status = statusFilter

    const { data, mutate, isLoading } = useFrappeGetCall(
        'frappe.client.get_list',
        {
            doctype: 'Console Compound Inspection',
            fields: ['name', 'item_code', 'batch_no', 'spp_batch_no', 'mix_barcode', 'qty', 'status', 'sync_status', 'inspected_by', 'inspector_name', 'creation', 'ops_reference', 'sync_error', 'warehouse', 'ops_stock_entry'],
            filters: JSON.stringify(filters),
            order_by: 'creation desc',
            start: (page - 1) * pageSize,
            page_length: pageSize
        }
    )

    const inspections = data?.message || []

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

    const getStatusBadge = (status: string, sync_status: string) => {
        if (sync_status === 'Synced') {
            return <Badge className="bg-emerald-500/10 text-emerald-400 border-emerald-500/20 gap-1 font-black text-[9px] tracking-tighter uppercase"><CheckCircle2 className="h-3 w-3" /> SYNCED</Badge>
        }
        if (sync_status === 'Failed') {
            return <Badge className="bg-rose-500/10 text-rose-400 border-rose-500/20 gap-1 font-black text-[9px] tracking-tighter uppercase"><XCircle className="h-3 w-3" /> FAILED</Badge>
        }
        return <Badge className="bg-amber-500/10 text-amber-400 border-amber-500/20 gap-1 font-black text-[9px] tracking-tighter animate-pulse uppercase"><Clock className="h-3 w-3" /> PENDING</Badge>
    }

    return (
        <div className="flex flex-col h-full bg-slate-950/20 p-4 lg:p-6 space-y-6 overflow-hidden">
            
            {/* Header section */}
            <div className="flex items-center justify-between border-l-4 border-blue-600 pl-4 py-2">
                <div>
                    <h1 className="text-2xl font-black tracking-tighter flex items-center gap-3 text-slate-100 uppercase">
                        <FileText className="h-6 w-6 text-blue-500" />
                        INSPECTION REVIEW
                    </h1>
                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] mt-0.5">
                        Quality Control Audit & Sync Verification Desk
                    </p>
                </div>

                <div className="flex items-center gap-3">
                    <Button 
                        variant="outline" 
                        size="icon" 
                        onClick={() => mutate()}
                        disabled={isLoading}
                        className="h-10 w-10 bg-blue-600 text-white hover:bg-blue-700 border-0 rounded-sm shadow-lg shadow-blue-900/20"
                    >
                        <RefreshCcw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
                    </Button>
                </div>
            </div>

            {/* Industrial Filter Bar */}
            <section className="bg-slate-900/40 border border-slate-800 rounded-sm overflow-hidden backdrop-blur-sm">
                <div className="p-4 grid grid-cols-1 md:grid-cols-4 gap-6 items-end">
                    <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-widest text-slate-500 ml-1">Filter by Item</label>
                        <Input 
                            placeholder="ENTER ITEM CODE..." 
                            className="h-11 font-black text-xs rounded-sm border-slate-800 bg-slate-950/50 text-slate-100 uppercase"
                            value={searchItem}
                            onChange={e => setSearchItem(e.target.value)}
                        />
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-widest text-slate-500 ml-1">Filter by Batch</label>
                        <Input 
                            placeholder="ENTER BATCH NO..." 
                            className="h-11 font-black text-xs rounded-sm border-slate-800 bg-slate-950/50 text-slate-100 uppercase"
                            value={searchBatch}
                            onChange={e => setSearchBatch(e.target.value)}
                        />
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-widest text-slate-500 ml-1">Sync Status</label>
                        <Select value={statusFilter} onValueChange={setStatusFilter}>
                            <SelectTrigger className="h-11 font-black text-xs rounded-sm border-slate-800 bg-slate-950/50 text-slate-100 uppercase">
                                <SelectValue placeholder="ALL STATUS" />
                            </SelectTrigger>
                            <SelectContent className="bg-slate-900 border-slate-800 text-slate-100">
                                <SelectItem value="all" className="font-black text-xs uppercase">All Entries</SelectItem>
                                <SelectItem value="Synced" className="font-black text-xs uppercase text-emerald-400">Synced</SelectItem>
                                <SelectItem value="Pending" className="font-black text-xs uppercase text-amber-400">Pending</SelectItem>
                                <SelectItem value="Failed" className="font-black text-xs uppercase text-rose-400">Failed</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <Button 
                        variant="ghost" 
                        onClick={() => {
                            setSearchItem('')
                            setSearchBatch('')
                            setStatusFilter('all')
                        }}
                        className="h-11 text-[9px] font-black uppercase tracking-[0.2em] text-slate-500"
                    >
                        RESET FILTERS
                    </Button>
                </div>
            </section>

            {/* Table Container */}
            <div className="flex-1 overflow-hidden flex flex-col bg-slate-900/40 border border-slate-800 rounded-sm backdrop-blur-sm">
                <div className="flex-1 overflow-auto custom-scrollbar">
                    <Table>
                        <TableHeader className="bg-slate-950/50 sticky top-0 z-10 border-b border-slate-800">
                            <TableRow className="hover:bg-transparent border-none">
                                <TableHead className="w-[180px] text-[9px] font-black uppercase tracking-[0.2em] text-slate-500 py-4 pl-6">TIMESTAMP / ID</TableHead>
                                <TableHead className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">BATCH TRACEABILITY</TableHead>
                                <TableHead className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">MATERIAL INFO</TableHead>
                                <TableHead className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">OPERATOR</TableHead>
                                <TableHead className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">SYNC STATE</TableHead>
                                <TableHead className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500 text-right pr-6">ACTION</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {inspections.map((qi: any) => (
                                <TableRow 
                                    key={qi.name} 
                                    className="group hover:bg-blue-600/5 transition-colors border-slate-800/30 cursor-pointer"
                                    onClick={() => setSelectedName(qi.name)}
                                >
                                    <TableCell className="py-5 pl-6">
                                        <div className="flex items-center gap-3">
                                            <div className="h-9 w-9 rounded-sm bg-slate-950 flex items-center justify-center shrink-0 border border-slate-800">
                                                <Clock className="h-4 w-4 text-slate-600" />
                                            </div>
                                            <div>
                                                <div className="font-black text-sm text-slate-100 tracking-tighter">{format(new Date(qi.creation), 'dd MMM, HH:mm:ss')}</div>
                                                <div className="text-[9px] font-black text-slate-600 uppercase tracking-widest">{qi.name}</div>
                                            </div>
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <div className="space-y-1.5">
                                            <div className="flex items-center gap-2">
                                                <span className="text-[8px] font-black text-slate-600 uppercase tracking-widest w-12 shrink-0">Native:</span>
                                                <span className="font-mono font-bold text-xs text-slate-300 bg-slate-950 px-2 py-0.5 rounded-sm border border-slate-800">{qi.batch_no}</span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span className="text-[8px] font-black text-blue-500/60 uppercase tracking-widest w-12 shrink-0">SPP:</span>
                                                <span className="font-mono font-black text-blue-400 text-xs tracking-tighter">{qi.spp_batch_no || qi.mix_barcode || '—'}</span>
                                            </div>
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <div>
                                            <div className="font-black text-sm text-slate-100 tracking-tighter uppercase">{qi.item_code}</div>
                                            <div className="text-[9px] font-black text-slate-500 uppercase tracking-widest mt-0.5">{qi.qty} KG TOTAL QTY</div>
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex items-center gap-2">
                                            <div className="h-8 w-8 rounded-sm bg-slate-950 flex items-center justify-center font-black text-[10px] text-slate-400 border border-slate-800 uppercase shadow-inner">
                                                {qi.inspected_by?.substring(0, 2).toUpperCase() || '??'}
                                            </div>
                                            <div className="font-black text-[11px] text-slate-300 uppercase tracking-tight">{qi.inspector_name || qi.inspected_by}</div>
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex flex-col gap-1.5">
                                            {getStatusBadge(qi.status, qi.sync_status)}
                                            {qi.sync_status === 'Synced' && qi.ops_reference && (
                                                <div className="text-[8px] font-black text-emerald-500/40 uppercase flex items-center gap-1 ml-1 tracking-tighter">
                                                    <ArrowUpRight className="h-2.5 w-2.5" /> {qi.ops_reference}
                                                </div>
                                            )}
                                        </div>
                                    </TableCell>
                                    <TableCell className="text-right pr-6">
                                        <Button variant="outline" size="sm" className="h-8 w-8 p-0 rounded-sm bg-slate-950 border-slate-800 hover:bg-blue-600 hover:text-white transition-all">
                                            <ArrowUpRight className="h-4 w-4" />
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>

                {/* Pagination */}
                <div className="p-4 border-t border-slate-800 flex items-center justify-between bg-slate-950/50">
                    <div className="text-[9px] font-black text-slate-600 uppercase tracking-[0.3em]">Command Center • Sync Logs</div>
                    <div className="flex items-center gap-3">
                        <Button 
                            variant="outline" 
                            size="sm" 
                            disabled={page === 1 || isLoading}
                            onClick={() => setPage(page - 1)}
                            className="h-9 font-black text-[9px] uppercase tracking-widest rounded-sm border-slate-800 bg-slate-900 text-slate-500"
                        >
                            PREV
                        </Button>
                        <div className="h-9 min-w-[36px] flex items-center justify-center bg-blue-600 rounded-sm font-black text-xs text-white">
                            {page}
                        </div>
                        <Button 
                            variant="outline" 
                            size="sm"
                            disabled={inspections.length < pageSize || isLoading}
                            onClick={() => setPage(page + 1)}
                            className="h-9 font-black text-[9px] uppercase tracking-widest rounded-sm border-slate-800 bg-slate-900 text-slate-500"
                        >
                            NEXT
                        </Button>
                    </div>
                </div>
            </div>

            {/* DETAIL VIEW SHEET */}
            <Sheet open={!!selectedName} onOpenChange={(open) => !open && setSelectedName(null)}>
                <SheetContent className="w-full sm:max-w-2xl bg-slate-950 border-slate-800 text-slate-100 p-0 overflow-hidden flex flex-col industrial-theme">
                    <SheetHeader className="p-6 bg-slate-900/50 border-b border-slate-800 shrink-0">
                        <div className="flex items-center justify-between">
                            <div className="space-y-1">
                                <SheetTitle className="text-2xl font-black tracking-tighter uppercase text-slate-100 flex items-center gap-3">
                                    <FlaskConical className="h-6 w-6 text-blue-500" />
                                    INSPECTION DETAILS
                                </SheetTitle>
                                <SheetDescription className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                                    {selectedName} • AUDIT MODE ACTIVE
                                </SheetDescription>
                            </div>
                            {selectedRecord && getStatusBadge(selectedRecord.status, selectedRecord.sync_status)}
                        </div>
                    </SheetHeader>

                    <div className="flex-1 overflow-y-auto custom-scrollbar p-6 space-y-8">
                        {isDetailLoading ? (
                            <div className="h-full flex items-center justify-center opacity-30">
                                <RefreshCcw className="h-8 w-8 animate-spin" />
                            </div>
                        ) : selectedRecord ? (
                            <>
                                {/* Core Metadata Grid */}
                                <div className="grid grid-cols-2 gap-6">
                                    <div className="space-y-4">
                                        <DetailItem label="Item Code" value={selectedRecord.item_code} icon={Database} />
                                        <DetailItem label="Native Batch" value={selectedRecord.batch_no} icon={ShieldCheck} />
                                        <DetailItem label="Warehouse" value={selectedRecord.warehouse} icon={Database} />
                                    </div>
                                    <div className="space-y-4">
                                        <DetailItem label="SPP Batch No" value={selectedRecord.spp_batch_no} icon={Clock} highlight />
                                        <DetailItem label="Mix Barcode" value={selectedRecord.mix_barcode} icon={Search} highlight />
                                        <DetailItem label="Quantity" value={`${selectedRecord.qty} KG`} icon={FlaskConical} />
                                    </div>
                                </div>

                                <Separator className="bg-slate-800/50" />

                                {/* Readings Section */}
                                <div className="space-y-4">
                                    <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 flex items-center gap-2">
                                        <Clock className="h-3 w-3" /> OBSERVED READINGS
                                    </h3>
                                    <div className="border border-slate-800 rounded-sm overflow-hidden">
                                        <Table>
                                            <TableHeader className="bg-slate-900/50">
                                                <TableRow className="border-slate-800 hover:bg-transparent">
                                                    <TableHead className="text-[8px] font-black uppercase tracking-widest text-slate-500 py-3">SPECIFICATION</TableHead>
                                                    <TableHead className="text-[8px] font-black uppercase tracking-widest text-slate-500 text-center">LIMITS</TableHead>
                                                    <TableHead className="text-[8px] font-black uppercase tracking-widest text-slate-500 text-right pr-6">RESULT</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {selectedRecord.readings?.map((r: any, i: number) => (
                                                    <TableRow key={i} className="border-slate-800/30 hover:bg-blue-600/5">
                                                        <TableCell className="text-[11px] font-black text-slate-300 py-4 uppercase tracking-tight">{r.specification}</TableCell>
                                                        <TableCell className="text-center">
                                                            <div className="text-[10px] font-black text-slate-500">
                                                                {r.min_value} - {r.max_value}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="text-right pr-6">
                                                            <Badge className={`font-black text-[11px] tracking-tighter uppercase ${
                                                                r.status === 'Accepted' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                                                            }`}>
                                                                {r.reading_1}
                                                            </Badge>
                                                        </TableCell>
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                        </Table>
                                    </div>
                                </div>

                                <Separator className="bg-slate-800/50" />

                                {/* Sync Info & Logs */}
                                <div className="space-y-4">
                                    <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 flex items-center gap-2">
                                        <RefreshCcw className="h-3 w-3" /> TRANSACTION TRACEABILITY
                                    </h3>
                                    <div className="grid grid-cols-1 gap-3">
                                        <SyncLogItem label="Inspector" value={selectedRecord.inspector_name || selectedRecord.inspected_by} icon={User} />
                                        <SyncLogItem label="Ops Reference" value={selectedRecord.ops_reference} icon={ExternalLink} subValue={selectedRecord.ops_stock_entry ? `Stock Entry: ${selectedRecord.ops_stock_entry}` : undefined} />
                                        
                                        {selectedRecord.sync_status === 'Failed' && (
                                            <div className="p-4 bg-rose-500/5 border border-rose-500/20 rounded-sm space-y-2">
                                                <div className="flex items-center gap-2 text-rose-400">
                                                    <AlertCircle className="h-4 w-4" />
                                                    <span className="text-[10px] font-black uppercase tracking-widest">SYNCHRONIZATION ERROR</span>
                                                </div>
                                                <p className="text-[11px] font-bold text-rose-300/80 leading-relaxed font-mono italic">
                                                    {selectedRecord.sync_error}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </>
                        ) : (
                            <div className="h-full flex items-center justify-center opacity-10 uppercase font-black text-xs tracking-widest">
                                Failed to retrieve record
                            </div>
                        )}
                    </div>
                </SheetContent>
            </Sheet>
        </div>
    )
}

function DetailItem({ label, value, icon: Icon, highlight }: { label: string, value: string, icon: any, highlight?: boolean }) {
    return (
        <div className="space-y-1.5 group">
            <label className="text-[8px] font-black uppercase tracking-[0.2em] text-slate-600 ml-1">{label}</label>
            <div className={`flex items-center gap-3 p-3 border rounded-sm transition-all ${
                highlight ? 'bg-blue-600/5 border-blue-500/30' : 'bg-slate-950 border-slate-800 group-hover:border-slate-700'
            }`}>
                <Icon className={`h-4 w-4 ${highlight ? 'text-blue-400' : 'text-slate-600'}`} />
                <span className={`text-xs font-black uppercase tracking-tight ${highlight ? 'text-blue-300' : 'text-slate-300'}`}>
                    {value || '—'}
                </span>
            </div>
        </div>
    )
}

function SyncLogItem({ label, value, icon: Icon, subValue }: { label: string, value: string, icon: any, subValue?: string }) {
    return (
        <div className="flex items-start gap-4 p-4 bg-slate-950 border border-slate-800 rounded-sm">
            <div className="h-10 w-10 bg-slate-900 rounded-sm flex items-center justify-center shrink-0 border border-slate-800 shadow-inner">
                <Icon className="h-5 w-5 text-slate-600" />
            </div>
            <div className="space-y-1">
                <div className="text-[8px] font-black uppercase tracking-widest text-slate-500">{label}</div>
                <div className="text-[12px] font-black text-slate-200 uppercase tracking-tight">{value || 'NOT REGISTERED'}</div>
                {subValue && <div className="text-[9px] font-bold text-slate-600 uppercase italic">{subValue}</div>}
            </div>
        </div>
    )
}
