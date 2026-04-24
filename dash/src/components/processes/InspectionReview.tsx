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
    Filter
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

export default function InspectionReview() {
    const [page, setPage] = useState(1)
    const [pageSize] = useState(10)
    const [searchItem, setSearchItem] = useState('')
    const [searchBatch, setSearchBatch] = useState('')
    const [statusFilter, setStatusFilter] = useState('all')

    const filters: any = {}
    if (searchItem) filters.item_code = ['like', `%${searchItem}%`]
    if (searchBatch) filters.batch_no = ['like', `%${searchBatch}%`]
    if (statusFilter !== 'all') filters.sync_status = statusFilter

    const { data, mutate, isLoading } = useFrappeGetCall(
        'frappe.client.get_list',
        {
            doctype: 'Console Compound Inspection',
            fields: ['name', 'item_code', 'batch_no', 'spp_batch_no', 'mix_barcode', 'qty', 'status', 'sync_status', 'inspected_by', 'inspector_name', 'creation', 'ops_reference', 'sync_error'],
            filters: JSON.stringify(filters),
            order_by: 'creation desc',
            start: (page - 1) * pageSize,
            page_length: pageSize
        }
    )

    const inspections = data?.message || []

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
            
            {/* Header section - Same as Compound Entry */}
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
                    <div className="hidden md:flex items-center gap-4 px-4 py-2 bg-slate-900/50 border border-slate-800 rounded-sm">
                        <div className="flex items-center gap-2">
                            <div className="h-2 w-2 rounded-full bg-emerald-500" />
                            <span className="text-[9px] font-black uppercase text-slate-500 tracking-widest">Synced</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="h-2 w-2 rounded-full bg-amber-500" />
                            <span className="text-[9px] font-black uppercase text-slate-500 tracking-widest">Pending</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="h-2 w-2 rounded-full bg-rose-500" />
                            <span className="text-[9px] font-black uppercase text-slate-500 tracking-widest">Failed</span>
                        </div>
                    </div>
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
                        <div className="relative">
                            <Search className="absolute left-3 top-3.5 h-4 w-4 text-slate-600" />
                            <Input 
                                placeholder="ENTER ITEM CODE..." 
                                className="pl-9 h-11 font-black text-xs rounded-sm border-slate-800 bg-slate-950/50 text-slate-100 placeholder:text-slate-700 focus:border-blue-500 transition-all uppercase"
                                value={searchItem}
                                onChange={e => setSearchItem(e.target.value)}
                            />
                        </div>
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-widest text-slate-500 ml-1">Filter by Batch</label>
                        <div className="relative">
                            <Search className="absolute left-3 top-3.5 h-4 w-4 text-slate-600" />
                            <Input 
                                placeholder="ENTER BATCH NO..." 
                                className="pl-9 h-11 font-black text-xs rounded-sm border-slate-800 bg-slate-950/50 text-slate-100 placeholder:text-slate-700 focus:border-blue-500 transition-all uppercase"
                                value={searchBatch}
                                onChange={e => setSearchBatch(e.target.value)}
                            />
                        </div>
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-widest text-slate-500 ml-1">Sync Status</label>
                        <Select value={statusFilter} onValueChange={setStatusFilter}>
                            <SelectTrigger className="h-11 font-black text-xs rounded-sm border-slate-800 bg-slate-950/50 text-slate-100 focus:border-blue-500 transition-all uppercase">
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
                        className="h-11 text-[9px] font-black uppercase tracking-[0.2em] text-slate-500 hover:text-slate-100 hover:bg-slate-800/50"
                    >
                        RESET FILTERS
                    </Button>
                </div>
            </section>

            {/* Industrial Table Container */}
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
                            {inspections.length === 0 ? (
                                <TableRow className="hover:bg-transparent border-none">
                                    <TableCell colSpan={6} className="h-[400px] text-center">
                                        <div className="flex flex-col items-center justify-center space-y-4 opacity-10">
                                            <div className="p-8 border-4 border-slate-700 rounded-full">
                                                <Search className="h-16 w-16 text-slate-500" />
                                            </div>
                                            <p className="font-black uppercase tracking-[0.5em] text-[10px] text-slate-400">Zero Entries Detected</p>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ) : (
                                inspections.map((qi: any) => (
                                    <TableRow key={qi.name} className="group hover:bg-blue-600/5 transition-colors border-slate-800/30">
                                        <TableCell className="py-5 pl-6">
                                            <div className="flex items-center gap-3">
                                                <div className="h-9 w-9 rounded-sm bg-slate-950 flex items-center justify-center shrink-0 border border-slate-800">
                                                    <Clock className="h-4 w-4 text-slate-600" />
                                                </div>
                                                <div>
                                                    <div className="font-black text-sm text-slate-100 tracking-tighter">{format(new Date(qi.creation), 'dd MMM, HH:mm:ss')}</div>
                                                    <div className="text-[9px] font-black text-slate-600 uppercase tracking-widest truncate max-w-[120px]">{qi.name}</div>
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
                                                {qi.sync_status === 'Failed' && qi.sync_error && (
                                                    <div className="text-[9px] font-black text-rose-500/80 uppercase truncate max-w-[200px] ml-1 flex items-center gap-1 tracking-tighter" title={qi.sync_error}>
                                                        <XCircle className="h-2 w-2" /> {qi.sync_error}
                                                    </div>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-right pr-6">
                                            <Button variant="outline" size="sm" className="h-8 w-8 p-0 rounded-sm bg-slate-950 border-slate-800 hover:bg-blue-600 hover:text-white hover:border-blue-500 transition-all group-hover:border-blue-500">
                                                <ArrowUpRight className="h-4 w-4" />
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>

                {/* Industrial Dark Pagination */}
                <div className="p-4 border-t border-slate-800 flex items-center justify-between bg-slate-950/50">
                    <div className="text-[9px] font-black text-slate-600 uppercase tracking-[0.3em] flex items-center gap-2">
                        <div className="h-2 w-2 rounded-full bg-blue-500" />
                        Command Center • Sync Logs
                    </div>
                    <div className="flex items-center gap-3">
                        <Button 
                            variant="outline" 
                            size="sm" 
                            disabled={page === 1 || isLoading}
                            onClick={() => setPage(page - 1)}
                            className="h-9 gap-2 font-black text-[9px] uppercase tracking-widest rounded-sm border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-500"
                        >
                            <ChevronLeft className="h-3 w-3" /> PREV
                        </Button>
                        <div className="h-9 min-w-[36px] px-2 flex items-center justify-center bg-blue-600 rounded-sm font-black text-xs text-white">
                            {page}
                        </div>
                        <Button 
                            variant="outline" 
                            size="sm"
                            disabled={inspections.length < pageSize || isLoading}
                            onClick={() => setPage(page + 1)}
                            className="h-9 gap-2 font-black text-[9px] uppercase tracking-widest rounded-sm border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-500"
                        >
                            NEXT <ChevronRight className="h-3 w-3" />
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    )
}
