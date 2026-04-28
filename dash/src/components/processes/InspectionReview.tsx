import { useState, useEffect } from 'react'
import { useFrappeGetCall, useFrappeGetDocList } from 'frappe-react-sdk'
import { format } from 'date-fns'
import { 
    Search, 
    RefreshCw, 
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
    AlertCircle,
    Info,
    Terminal,
    ArrowRight,
    ExternalLink
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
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
import {
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
} from "@/components/ui/tabs"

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
        <div className="flex flex-col h-full bg-background text-foreground overflow-hidden p-6 gap-6 relative">
            
            <header className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <div className="p-2 bg-primary/10 rounded-lg text-primary">
                        <FileText className="h-5 w-5" />
                    </div>
                    <div>
                        <h1 className="text-xl font-bold tracking-tight">Inspection Review</h1>
                        <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium opacity-70">
                            Quality Control Audit & Sync Verification Desk
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-3">
                    <div className="relative w-64">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            placeholder="Search Item..."
                            className="pl-9 h-9 text-sm bg-muted/30 border-none shadow-none focus-visible:ring-1 uppercase font-black"
                            value={searchItem}
                            onChange={(e) => {
                                setSearchItem(e.target.value)
                                setPage(1)
                            }}
                        />
                    </div>
                    <Button variant="outline" size="sm" onClick={() => refresh()} className="h-9 gap-2 font-bold uppercase text-[10px]">
                        <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                        Refresh
                    </Button>
                </div>
            </header>

            <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
                 <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground opacity-50" />
                    <Input 
                        placeholder="FILTER BY BATCH..." 
                        className="pl-9 h-10 font-black text-[10px] rounded-lg border-2 border-primary/5 bg-muted/10 text-foreground placeholder:text-muted-foreground/30 focus:border-primary/30 transition-all uppercase"
                        value={searchBatch}
                        onChange={e => {
                            setSearchBatch(e.target.value)
                            setPage(1)
                        }}
                    />
                </div>
                <div>
                    <Select value={statusFilter} onValueChange={(v) => {
                        setStatusFilter(v)
                        setPage(1)
                    }}>
                        <SelectTrigger className="h-10 font-black text-[10px] rounded-lg border-2 border-primary/5 bg-muted/10 text-foreground focus:border-primary/30 transition-all uppercase">
                            <SelectValue placeholder="ALL SYNC STATUS" />
                        </SelectTrigger>
                        <SelectContent className="bg-background border-2 border-primary/10">
                            <SelectItem value="all" className="font-black text-[10px] uppercase">All Entries</SelectItem>
                            <SelectItem value="Synced" className="font-black text-[10px] uppercase text-green-600">Synced</SelectItem>
                            <SelectItem value="Pending" className="font-black text-[10px] uppercase text-orange-500">Pending</SelectItem>
                            <SelectItem value="Failed" className="font-black text-[10px] uppercase text-red-500">Failed</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <Button 
                    variant="ghost" 
                    onClick={() => {
                        setSearchItem('')
                        setSearchBatch('')
                        setStatusFilter('all')
                        setPage(1)
                    }}
                    className="h-10 text-[10px] font-black uppercase tracking-widest text-muted-foreground hover:text-primary"
                >
                    RESET FILTERS
                </Button>
            </section>

            <Card className="flex-1 flex flex-col min-h-0 border-4 border-primary/20 shadow-none overflow-hidden bg-background">
                <CardHeader className="py-3 px-4 border-b bg-muted/10">
                    <CardTitle className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground flex items-center justify-between w-full">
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
                    </CardTitle>
                </CardHeader>
                <CardContent className="p-0 flex-1 overflow-auto custom-scrollbar">
                    <Table className="text-xs">
                        <TableHeader className="bg-muted/30 sticky top-0 z-20">
                            <TableRow className="hover:bg-transparent border-b">
                                <TableHead className="w-[180px] font-bold uppercase tracking-tighter text-[10px] py-4 pl-6">Time / ID</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px]">Batch Traceability</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px]">Material Info</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px]">Operator</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px]">Sync State</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px] text-right pr-6">Action</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {inspections.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="h-64 text-center bg-muted/5">
                                        <div className="flex flex-col items-center justify-center text-muted-foreground opacity-30">
                                            <AlertCircle className="h-10 w-10 mb-2" />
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
                                                <span className="font-semibold text-foreground/80">{format(new Date(qi.creation), 'MMM dd, HH:mm:ss')}</span>
                                                <span className="text-[10px] text-muted-foreground/60 font-mono tracking-tighter">{qi.name}</span>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col gap-1">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-[8px] font-black text-muted-foreground/50 uppercase tracking-widest w-12">Native:</span>
                                                    <span className="font-mono text-[10px] text-foreground/80">{qi.batch_no}</span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <span className="text-[8px] font-black text-primary/50 uppercase tracking-widest w-12">SPP:</span>
                                                    <span className="font-black text-primary/80 text-[10px] tracking-tight">{qi.spp_batch_no || qi.mix_barcode || '—'}</span>
                                                </div>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col gap-0.5">
                                                <span className="font-black text-[11px] uppercase tracking-tight text-foreground/90">{qi.item_code}</span>
                                                <span className="text-[9px] font-bold text-muted-foreground/60 uppercase">{qi.qty} KG INSP</span>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex items-center gap-2">
                                                <div className="h-7 w-7 rounded bg-primary/10 flex items-center justify-center font-black text-[9px] text-primary border border-primary/20 uppercase">
                                                    {qi.inspected_by?.substring(0, 2).toUpperCase() || '??'}
                                                </div>
                                                <span className="font-bold text-[10px] text-foreground/70 uppercase tracking-tight truncate max-w-[100px]">{qi.inspector_name || qi.inspected_by}</span>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col gap-1">
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-2 h-2 rounded-full ${qi.sync_status === 'Synced' ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.4)]' :
                                                        qi.sync_status === 'Pending' ? 'bg-orange-400 animate-pulse' :
                                                            'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.4)]'
                                                        }`} />
                                                    <span className={`font-black uppercase tracking-tighter text-[10px] ${qi.sync_status === 'Synced' ? 'text-green-600' :
                                                        qi.sync_status === 'Pending' ? 'text-orange-500' : 'text-red-500'
                                                        }`}>
                                                        {qi.sync_status}
                                                    </span>
                                                </div>
                                                {qi.ops_reference && qi.sync_status === 'Synced' && (
                                                    <span className="text-[9px] font-bold text-muted-foreground/40 flex items-center gap-1 uppercase">
                                                        <ArrowUpRight className="h-2 w-2" /> {qi.ops_reference}
                                                    </span>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-right pr-6">
                                            <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-primary/20 hover:text-primary opacity-30 group-hover:opacity-100 transition-all">
                                                <ArrowUpRight className="h-4 w-4" />
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </CardContent>
            </Card>

            <footer className="flex items-center justify-between px-2 py-4 border-t">
                <div className="text-[10px] text-muted-foreground font-black uppercase tracking-[0.2em] opacity-40">
                    Audit Log v2.0 • Page {page}
                </div>
                <div className="flex gap-4">
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setPage(Math.max(1, page - 1))}
                        disabled={page === 1}
                        className="h-9 px-4 text-[10px] uppercase font-black tracking-widest gap-2"
                    >
                        Previous
                    </Button>
                    <div className="w-[1px] h-9 bg-muted/30" />
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setPage(page + 1)}
                        disabled={inspections.length < pageSize}
                        className="h-9 px-4 text-[10px] uppercase font-black tracking-widest gap-2"
                    >
                        Next
                    </Button>
                </div>
            </footer>

            {/* DETAIL VIEW SHEET - MATCHING HISTORY PAGE */}
            <Sheet open={!!selectedName} onOpenChange={(open) => !open && setSelectedName(null)}>
                <SheetContent side="right" className="w-[85%] sm:max-w-[700px] p-0 flex flex-col h-full bg-background border-l-2">
                    {isDetailLoading ? (
                        <div className="h-full flex items-center justify-center opacity-30 bg-muted/5 animate-pulse">
                            <RefreshCw className="h-8 w-8 animate-spin text-primary" />
                        </div>
                    ) : selectedRecord ? (
                        <>
                            <SheetHeader className="p-6 border-b bg-muted/5">
                                <div className="flex items-center justify-between mb-2">
                                    <Badge className={`uppercase text-[10px] font-black px-3 py-1 border-none ${selectedRecord.sync_status === 'Synced' ? 'bg-green-500/10 text-green-600' :
                                        selectedRecord.sync_status === 'Pending' ? 'bg-orange-500/10 text-orange-600 animate-pulse' :
                                            'bg-red-500/10 text-red-600'
                                        }`}>
                                        {selectedRecord.sync_status}
                                    </Badge>
                                    <span className="text-[10px] font-mono font-medium text-muted-foreground/60">{selectedRecord.name}</span>
                                </div>
                                <SheetTitle className="text-2xl font-black uppercase tracking-tight flex items-center gap-3">
                                    <FlaskConical className="h-6 w-6 text-primary" />
                                    {selectedRecord.item_code}
                                    <ArrowRight className="h-5 w-5 text-muted-foreground/30" />
                                </SheetTitle>
                                <SheetDescription className="text-xs font-mono font-medium uppercase tracking-tighter opacity-70">
                                    Batch: {selectedRecord.batch_no} • {format(new Date(selectedRecord.creation), 'PPpp')}
                                </SheetDescription>

                                <div className="mt-6 flex flex-wrap gap-3">
                                    <div className="flex items-center gap-2 px-3 py-2 bg-muted/20 rounded-lg border border-border/50">
                                        <div className="p-1 px-1.5 bg-background rounded text-[10px] font-black text-muted-foreground/70 tracking-widest uppercase">Inspector</div>
                                        <span className="text-xs font-bold uppercase tracking-tight">{selectedRecord.inspector_name || selectedRecord.inspected_by}</span>
                                    </div>
                                    <div className="flex items-center gap-2 px-3 py-2 bg-muted/20 rounded-lg border border-border/50">
                                        <div className="p-1 px-1.5 bg-background rounded text-[10px] font-black text-muted-foreground/70 tracking-widest uppercase">Qty</div>
                                        <span className="text-xs font-bold uppercase tracking-tight">{selectedRecord.qty} KG</span>
                                    </div>
                                    {selectedRecord.ops_reference && (
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            className="h-10 px-4 font-bold uppercase text-[10px] gap-2 border-2 border-primary/40 hover:bg-primary/10 hover:border-primary/60 transition-all shadow-none"
                                            onClick={() => window.open(`http://25spp.local:8000/app/quality-inspection/${selectedRecord.ops_reference}`, '_blank')}
                                        >
                                            <ExternalLink className="h-3.5 w-3.5" />
                                            View in Ops ERP
                                        </Button>
                                    )}
                                </div>
                            </SheetHeader>

                            <div className="flex-1 min-h-0 flex flex-col p-4">
                                <Tabs defaultValue="readings" className="flex-1 flex flex-col gap-4 min-h-0">
                                    <TabsList className="grid w-full grid-cols-2 h-10 bg-muted/20 p-1 border-none shadow-none">
                                        <TabsTrigger value="readings" className="font-bold uppercase text-[9px] tracking-widest gap-2 transition-all">
                                            <Info className="h-3 w-3" /> Readings
                                        </TabsTrigger>
                                        <TabsTrigger value="trace" className="font-bold uppercase text-[9px] tracking-widest gap-2 transition-all">
                                            <Terminal className="h-3 w-3" /> Traceability
                                        </TabsTrigger>
                                    </TabsList>

                                    <TabsContent value="readings" className="flex-1 overflow-auto mt-0 data-[state=inactive]:hidden outline-none">
                                        <div className="space-y-4 p-2 animate-in fade-in duration-500">
                                            {selectedRecord.remarks && (
                                                <div className="p-4 bg-primary/5 border-2 border-primary/10 rounded-xl mb-4">
                                                    <div className="flex items-center gap-2 mb-2 text-primary/70">
                                                        <FileText className="h-4 w-4" />
                                                        <span className="text-[10px] font-black uppercase tracking-widest">Additional Remarks</span>
                                                    </div>
                                                    <p className="text-xs font-medium text-foreground/80 italic p-3 bg-white/50 rounded-lg border border-primary/5">
                                                        {selectedRecord.remarks}
                                                    </p>
                                                </div>
                                            )}

                                            <div className="border rounded-xl overflow-hidden shadow-sm">
                                                <Table className="text-xs">
                                                    <TableHeader className="bg-muted/30">
                                                        <TableRow className="border-b">
                                                            <TableHead className="font-bold uppercase text-[9px] py-3">Specification</TableHead>
                                                            <TableHead className="font-bold uppercase text-[9px] text-center">Target</TableHead>
                                                            <TableHead className="font-bold uppercase text-[9px] text-right pr-4">Result</TableHead>
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        {selectedRecord.readings?.map((r: any, i: number) => (
                                                            <TableRow key={i} className="border-b border-muted/10 hover:bg-primary/5">
                                                                <TableCell className="font-bold text-[11px] uppercase tracking-tight py-4">{r.specification}</TableCell>
                                                                <TableCell className="text-center text-[10px] font-medium text-muted-foreground italic">
                                                                    {r.min_value} - {r.max_value}
                                                                </TableCell>
                                                                <TableCell className="text-right pr-4">
                                                                    <Badge variant="outline" className={`font-black text-[11px] h-6 px-3 border-none ${
                                                                        r.status === 'Accepted' ? 'bg-green-500/10 text-green-600' : 'bg-red-500/10 text-red-600'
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
                                    </TabsContent>

                                    <TabsContent value="trace" className="flex-1 overflow-auto mt-0 data-[state=inactive]:hidden outline-none">
                                        <div className="space-y-6 p-2 animate-in fade-in duration-500">
                                            {selectedRecord.sync_error && (
                                                <div className="p-4 bg-red-500/5 border-2 border-red-500/10 rounded-xl">
                                                    <div className="flex items-center gap-2 mb-2 text-red-600">
                                                        <AlertCircle className="h-4 w-4" />
                                                        <span className="text-[10px] font-black uppercase tracking-widest">Sync Failure Details</span>
                                                    </div>
                                                    <p className="text-xs font-medium text-red-500/80 font-mono italic p-3 bg-red-50/50 rounded-lg">
                                                        {selectedRecord.sync_error}
                                                    </p>
                                                </div>
                                            )}

                                            <div className="grid grid-cols-1 gap-4">
                                                <TraceCard label="SPP Batch" value={selectedRecord.spp_batch_no} icon={Clock} />
                                                <TraceCard label="Mix Barcode" value={selectedRecord.mix_barcode} icon={Search} />
                                                <TraceCard label="Source Warehouse" value={selectedRecord.warehouse} icon={Database} />
                                                <TraceCard label="Ops Reference" value={selectedRecord.ops_reference} icon={ExternalLink} subValue={selectedRecord.ops_stock_entry} />
                                            </div>
                                        </div>
                                    </TabsContent>
                                </Tabs>
                            </div>

                            <div className="p-4 border-t bg-muted/5 flex justify-end items-center gap-4">
                                <span className="text-[9px] font-black text-muted-foreground/30 flex items-center gap-1.5 opacity-40 uppercase tracking-widest">
                                    <ShieldCheck className="h-3 w-3" /> Audit Record Locked
                                </span>
                                <Button variant="outline" size="sm" className="h-9 px-6 font-bold uppercase text-[10px]" onClick={() => setSelectedName(null)}>
                                    Dismiss
                                </Button>
                            </div>
                        </>
                    ) : null}
                </SheetContent>
            </Sheet>
        </div>
    )
}

function TraceCard({ label, value, icon: Icon, subValue }: { label: string, value: string, icon: any, subValue?: string }) {
    return (
        <div className="flex items-start gap-4 p-4 bg-muted/10 border border-border/50 rounded-xl group hover:border-primary/20 transition-all">
            <div className="h-10 w-10 bg-background rounded-lg flex items-center justify-center shrink-0 border border-border/50 shadow-sm group-hover:text-primary transition-colors">
                <Icon className="h-5 w-5 opacity-60" />
            </div>
            <div className="space-y-0.5">
                <div className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/50">{label}</div>
                <div className="text-[13px] font-black text-foreground/90 uppercase tracking-tight">{value || 'UNAVAILABLE'}</div>
                {subValue && <div className="text-[10px] font-bold text-primary/60 uppercase tracking-tighter">{subValue}</div>}
            </div>
        </div>
    )
}
