
import { useState } from 'react';
import { useFrappeGetDocList, useFrappePostCall } from 'frappe-react-sdk';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
    CheckCircle2,
    Clock,
    Wifi,
    WifiOff,
    Eye,
    Terminal,
    Info,
    Code,
    ArrowRight,
    Copy,
    Check
} from 'lucide-react';
import { format } from 'date-fns';
import { Input } from "@/components/ui/input";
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

function JSONViewer({ data, title }: { data: any, title: string }) {
    const [copied, setCopied] = useState(false);

    if (!data) return (
        <div className="flex flex-col items-center justify-center h-48 text-muted-foreground/40 bg-muted/5 rounded-lg border border-dashed m-4">
            <Code className="h-8 w-8 mb-2 opacity-20" />
            <span className="text-xs uppercase font-bold tracking-widest">No {title} available</span>
        </div>
    );

    let parsed = data;
    if (typeof data === 'string') {
        try {
            parsed = JSON.parse(data);
        } catch {
            parsed = data;
        }
    }

    const copyToClipboard = () => {
        navigator.clipboard.writeText(JSON.stringify(parsed, null, 2));
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden border rounded-lg m-4 bg-muted/5">
            <div className="flex items-center justify-between px-3 py-2 bg-muted/30 border-b">
                <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">{title}</span>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-[9px] uppercase font-bold gap-1.5 hover:bg-primary/10 hover:text-primary transition-colors" onClick={copyToClipboard}>
                    {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copied ? 'Copied' : 'Copy JSON'}
                </Button>
            </div>
            <pre className="flex-1 p-4 text-[11px] font-mono overflow-auto bg-black/5 dark:bg-white/5 scrollbar-thin selection:bg-primary/30">
                {JSON.stringify(parsed, null, 2)}
            </pre>
        </div>
    );
}

export default function HistoryPage() {
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState('');
    const [selectedLog, setSelectedLog] = useState<any>(null);
    const [isSheetOpen, setIsSheetOpen] = useState(false);
    const pageSize = 20;

    const { data: transactionLogs, isLoading, mutate: refresh } = useFrappeGetDocList('Console Transaction Log', {
        fields: ['*'],
        filters: search ? [['reference_id', 'like', `%${search}%`]] : undefined,
        orderBy: { field: 'submission_time', order: 'desc' },
        limit: pageSize,
        limit_start: (page - 1) * pageSize
    });

    const { call: retryTransaction, loading: isRetrying } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.retry_transaction');

    const handleOpenDetails = (log: any) => {
        setSelectedLog(log);
        setIsSheetOpen(true);
    };

    const handleRetry = async (logName: string) => {
        try {
            await retryTransaction({ log_name: logName });
            refresh();
            // Update selected log if it's the one being retried
            if (selectedLog?.name === logName) {
                // We'd ideally fetch the updated doc here, but for now we close or refresh later
                setIsSheetOpen(false);
            }
        } catch (err) {
            console.error("Retry failed", err);
        }
    };

    const handleOpenRemote = (siteUrl: string, doctype: string, name: string) => {
        if (!siteUrl || !doctype || !name) return;
        const slug = doctype.toLowerCase().replace(/ /g, "-");
        const url = `${siteUrl}/app/${slug}/${name}`;
        window.open(url, "_blank");
    };

    return (
        <div className="flex flex-col h-full bg-background text-foreground overflow-hidden p-6 gap-6 relative">
            <header className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <div className="p-2 bg-primary/10 rounded-lg">
                        <History className="h-5 w-5 text-primary" />
                    </div>
                    <div>
                        <h1 className="text-xl font-bold tracking-tight">Transaction History</h1>
                        <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium opacity-70">
                            Audit trail of all shopfloor submissions
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-3">
                    <div className="relative w-64">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            placeholder="Search Ref ID..."
                            className="pl-9 h-9 text-sm bg-muted/30 border-none shadow-none focus-visible:ring-1"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </div>
                    <Button variant="outline" size="sm" onClick={() => refresh()} className="h-9 gap-2 font-bold uppercase text-[10px]">
                        <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                        Refresh
                    </Button>
                </div>
            </header>

            <Card className="flex-1 flex flex-col min-h-0 overflow-hidden bg-background">
                <CardHeader className="py-3 px-4 border-b bg-muted/10">
                    <CardTitle className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground flex items-center justify-between w-full">
                        <span>Recent Submissions</span>
                        <div className="flex items-center gap-4">
                            <div className="flex items-center gap-1.5 opacity-60">
                                <div className="w-1.5 h-1.5 rounded-full bg-green-500" />
                                <span>Success</span>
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
                <CardContent className="p-0 flex-1 overflow-auto">
                    <Table className="text-xs">
                        <TableHeader className="bg-muted/30 sticky top-0 z-20">
                            <TableRow className="hover:bg-transparent border-b">
                                <TableHead className="w-[180px] font-bold uppercase tracking-tighter text-[10px]">Time / ID</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px]">Process / Reference</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px]">Submission</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px]">Status</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px]">ERP Document</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px] text-right">Actions</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {transactionLogs && transactionLogs.length > 0 ? (
                                transactionLogs.map((log: any) => (
                                    <TableRow
                                        key={log.name}
                                        className="group hover:bg-primary/5 transition-all cursor-pointer border-b border-muted/20"
                                        onClick={() => handleOpenDetails(log)}
                                    >
                                        <TableCell className="py-3">
                                            <div className="flex flex-col gap-0.5">
                                                <span className="font-semibold text-foreground/80">{format(new Date(log.submission_time), 'MMM dd, HH:mm:ss')}</span>
                                                <span className="text-[10px] text-muted-foreground/60 font-mono tracking-tighter">{log.name}</span>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col gap-0.5">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-bold uppercase tracking-tight text-primary/70">{log.process_type}</span>
                                                    {log.target_system && (
                                                        <Badge variant="outline" className={`text-[8px] px-1.5 h-3.5 font-black uppercase tracking-tighter border-none ${log.target_system === 'Legacy' ? 'bg-amber-500/10 text-amber-600' : 'bg-indigo-500/10 text-indigo-600'
                                                            }`}>
                                                            {log.target_system}
                                                        </Badge>
                                                    )}
                                                </div>
                                                <span className="font-mono text-[10px] text-muted-foreground/80">{log.reference_id}</span>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant="outline" className={`text-[9px] py-0 h-4 flex items-center gap-1 w-fit font-bold border-none ${log.submission_mode === 'Queued' ? 'text-orange-600 bg-orange-500/10' : 'text-blue-600 bg-blue-500/10'}`}>
                                                {log.submission_mode === 'Queued' ? <WifiOff className="h-2 w-2" /> : <Wifi className="h-2 w-2" />}
                                                {log.submission_mode || 'Direct'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col gap-1">
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-2 h-2 rounded-full ${log.status === 'Success' ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.4)]' :
                                                        log.status === 'Pending' ? 'bg-orange-400 animate-pulse' :
                                                            'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.4)]'
                                                        }`} />
                                                    <span className={`font-black uppercase tracking-tighter text-[10px] ${log.status === 'Success' ? 'text-green-600' :
                                                        log.status === 'Pending' ? 'text-orange-500' : 'text-red-500'
                                                        }`}>
                                                        {log.status}
                                                    </span>
                                                </div>
                                                {log.detailed_error && log.status === 'Failed' && (
                                                    <p className="text-[9px] text-red-400 font-medium max-w-[150px] truncate opacity-80" title={log.detailed_error}>
                                                        {log.detailed_error}
                                                    </p>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            {log.remote_reference_name ? (
                                                <div className="flex flex-col gap-0.5">
                                                    <span className="text-[9px] font-bold text-muted-foreground/50 uppercase tracking-widest">{log.remote_reference_doctype}</span>
                                                    <span className="font-mono text-[11px] text-primary/60 font-medium flex items-center gap-1">
                                                        {log.remote_reference_name}
                                                        <ExternalLink className="h-2.5 w-2.5" />
                                                    </span>
                                                </div>
                                            ) : (
                                                <span className="text-[10px] text-muted-foreground/30 italic">Unprocessed</span>
                                            )}
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <div className="flex justify-end gap-1 opacity-40 group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
                                                <IconButton
                                                    aria-label="View full details"
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    className="hover:bg-primary/20 hover:text-primary transition-colors"
                                                    onClick={() => handleOpenDetails(log)}
                                                    title="View Full Details"
                                                >
                                                    <Eye className="h-4 w-4" />
                                                </IconButton>
                                                {log.remote_reference_name && (
                                                    <IconButton
                                                        aria-label="Open in Ops ERP"
                                                        variant="ghost"
                                                        size="icon-sm"
                                                        className="hover:bg-blue-500/20 hover:text-blue-600 transition-colors"
                                                        onClick={() => handleOpenRemote(log.site_url, log.remote_reference_doctype, log.remote_reference_name)}
                                                        title="Open in Ops ERP"
                                                    >
                                                        <ExternalLink className="h-4 w-4" />
                                                    </IconButton>
                                                )}
                                                {log.status !== 'Success' && (
                                                    <IconButton
                                                        aria-label="Retry submission"
                                                        variant="ghost"
                                                        size="icon-sm"
                                                        className={`hover:bg-orange-500/20 hover:text-orange-600 transition-colors ${isRetrying ? 'animate-spin' : ''}`}
                                                        onClick={() => handleRetry(log.name)}
                                                        disabled={isRetrying}
                                                        title="Retry Submission"
                                                    >
                                                        <RefreshCw className="h-4 w-4" />
                                                    </IconButton>
                                                )}
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))
                            ) : isLoading ? (
                                Array.from({ length: 5 }).map((_, i) => (
                                    <TableRow key={i}>
                                        <TableCell colSpan={6} className="py-8 text-center bg-muted/5">
                                            <div className="h-4 bg-muted/40 rounded animate-pulse w-3/4 mx-auto" />
                                        </TableCell>
                                    </TableRow>
                                ))
                            ) : (
                                <TableRow>
                                    <TableCell colSpan={6} className="h-48 bg-muted/5">
                                        <EmptyState
                                            icon={AlertCircle}
                                            title="No transaction logs found"
                                            description={search ? "Try a different search term." : undefined}
                                        />
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                </CardContent>
            </Card>

            <footer className="flex items-center justify-between px-2 py-4 border-t">
                <div className="text-[10px] text-muted-foreground font-black uppercase tracking-[0.2em] opacity-40">
                    Audit Log v1.0 • Page {page}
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
                        disabled={!transactionLogs || transactionLogs.length < pageSize}
                        className="h-9 px-4 text-[10px] uppercase font-black tracking-widest gap-2"
                    >
                        Next
                    </Button>
                </div>
            </footer>

            {/* Transaction Detail Sheet */}
            <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
                <SheetContent side="right" className="w-[85%] sm:max-w-[700px] p-0 flex flex-col h-full bg-background border-l-2">
                    {selectedLog && (
                        <>
                            <SheetHeader className="p-6 border-b bg-muted/5">
                                <div className="flex items-center justify-between mb-2">
                                    <Badge className={`uppercase text-[10px] font-black px-3 py-1 ${selectedLog.status === 'Success' ? 'bg-green-500/10 text-green-600 border-green-500/20' :
                                        selectedLog.status === 'Pending' ? 'bg-orange-500/10 text-orange-600 border-orange-500/20 animate-pulse' :
                                            'bg-red-500/10 text-red-600 border-red-500/20'
                                        }`}>
                                        {selectedLog.status}
                                    </Badge>
                                    <span className="text-[10px] font-mono font-medium text-muted-foreground/60">{selectedLog.name}</span>
                                </div>
                                <SheetTitle className="text-2xl font-black uppercase tracking-tight flex items-center gap-2">
                                    {selectedLog.process_type}
                                    <ArrowRight className="h-5 w-5 text-muted-foreground/30" />
                                </SheetTitle>
                                <SheetDescription className="text-xs font-mono font-medium uppercase tracking-tighter opacity-70">
                                    Ref ID: {selectedLog.reference_id} • {format(new Date(selectedLog.submission_time), 'PPpp')}
                                </SheetDescription>

                                <div className="mt-6 flex flex-wrap gap-3">
                                    <div className="flex items-center gap-2 px-3 py-2 bg-muted/20 rounded-lg border border-border/50">
                                        <div className="p-1 px-1.5 bg-background rounded text-[10px] font-black text-muted-foreground/70 tracking-widest">USER</div>
                                        <span className="text-xs font-bold uppercase tracking-tight">{selectedLog.submitted_by || 'Unknown'}</span>
                                    </div>
                                    <div className="flex items-center gap-2 px-3 py-2 bg-muted/20 rounded-lg border border-border/50">
                                        <div className="p-1 px-1.5 bg-background rounded text-[10px] font-black text-muted-foreground/70 tracking-widest">MODE</div>
                                        <span className="text-xs font-bold uppercase tracking-tight flex items-center gap-1.5">
                                            {selectedLog.submission_mode === 'Queued' ? <WifiOff className="h-3 w-3 text-orange-500" /> : <Wifi className="h-3 w-3 text-blue-500" />}
                                            {selectedLog.submission_mode || 'Direct'}
                                        </span>
                                    </div>
                                    {selectedLog.remote_reference_name && (
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            className="h-10 px-4 font-bold uppercase text-[10px] gap-2 border-2 border-primary/40 hover:bg-primary/10 hover:border-primary/60 transition-all shadow-none"
                                            onClick={() => handleOpenRemote(selectedLog.site_url, selectedLog.remote_reference_doctype, selectedLog.remote_reference_name)}
                                        >
                                            <ExternalLink className="h-3.5 w-3.5" />
                                            View in {selectedLog.remote_reference_doctype}
                                        </Button>
                                    )}
                                </div>
                            </SheetHeader>

                            <div className="flex-1 min-h-0 flex flex-col p-4">
                                <Tabs defaultValue="summary" className="flex-1 flex flex-col gap-4 min-h-0">
                                    <TabsList className="grid w-full grid-cols-3 h-10 bg-muted/20 p-1 border-none shadow-none">
                                        <TabsTrigger value="summary" className="font-bold uppercase text-[9px] tracking-widest gap-2 transition-all">
                                            <Info className="h-3 w-3" /> Summary
                                        </TabsTrigger>
                                        <TabsTrigger value="payload" className="font-bold uppercase text-[9px] tracking-widest gap-2 transition-all">
                                            <Terminal className="h-3 w-3" /> Payload
                                        </TabsTrigger>
                                        <TabsTrigger value="response" className="font-bold uppercase text-[9px] tracking-widest gap-2 transition-all">
                                            <ArrowRight className="h-3 w-3" /> Response
                                        </TabsTrigger>
                                    </TabsList>

                                    <TabsContent value="summary" className="flex-1 overflow-auto mt-0 data-[state=inactive]:hidden outline-none">
                                        <div className="space-y-6 animate-in fade-in duration-500 p-2">
                                            {selectedLog.detailed_error && (
                                                <div className="p-4 bg-red-500/5 border-2 border-red-500/10 rounded-xl">
                                                    <div className="flex items-center gap-2 mb-2">
                                                        <AlertCircle className="h-4 w-4 text-red-500" />
                                                        <span className="text-[10px] font-black uppercase tracking-widest text-red-600">Traceback Details</span>
                                                    </div>
                                                    <pre className="text-xs text-red-600/80 font-mono whitespace-pre-wrap leading-relaxed bg-red-50 rounded-lg p-3">
                                                        {selectedLog.detailed_error}
                                                    </pre>
                                                </div>
                                            )}

                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                <div className="p-4 bg-muted/10 rounded-xl border border-border/50">
                                                    <span className="text-[10px] font-black text-muted-foreground/50 uppercase tracking-[0.2em] mb-3 block">Operation Details</span>
                                                    <div className="space-y-4">
                                                        <div className="flex justify-between items-end border-b pb-2 border-dashed border-border/70">
                                                            <span className="text-[10px] font-bold text-muted-foreground uppercase">Process</span>
                                                            <span className="text-sm font-black text-foreground">{selectedLog.process_type}</span>
                                                        </div>
                                                        <div className="flex justify-between items-end border-b pb-2 border-dashed border-border/70">
                                                            <span className="text-[10px] font-bold text-muted-foreground uppercase">Target System</span>
                                                            <Badge variant="outline" className={`text-[9px] font-black h-4 px-2 tracking-widest border-none ${selectedLog.target_system === 'Legacy' ? 'bg-amber-500/10 text-amber-600' : 'bg-indigo-500/10 text-indigo-600'
                                                                }`}>
                                                                {selectedLog.target_system || 'Unspecified'}
                                                            </Badge>
                                                        </div>
                                                        <div className="flex justify-between items-end border-b pb-2 border-dashed border-border/70">
                                                            <span className="text-[10px] font-bold text-muted-foreground uppercase">Remote Site</span>
                                                            <span className="text-[10px] font-mono bg-muted/60 px-2 py-0.5 rounded text-muted-foreground/80">{selectedLog.site_url}</span>
                                                        </div>
                                                        <div className="flex justify-between items-end border-b pb-2 border-dashed border-border/70">
                                                            <span className="text-[10px] font-bold text-muted-foreground uppercase">Log Reference</span>
                                                            <span className="text-[10px] font-mono font-bold text-primary/60 tracking-tighter">{selectedLog.name}</span>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="p-4 bg-muted/10 rounded-xl border border-border/50">
                                                    <span className="text-[10px] font-black text-muted-foreground/50 uppercase tracking-[0.2em] mb-3 block">Process Status</span>
                                                    <div className="space-y-4">
                                                        <div className="p-3 bg-background rounded-lg border border-border/70">
                                                            <div className="flex justify-between items-center mb-1">
                                                                <span className="text-[9px] font-black text-muted-foreground/40 uppercase">Sync State</span>
                                                                <div className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${selectedLog.submission_mode === 'Queued' ? 'bg-orange-100 text-orange-700' : 'bg-blue-100 text-blue-700'}`}>
                                                                    {selectedLog.submission_mode || 'Direct'}
                                                                </div>
                                                            </div>
                                                            <p className="text-[10px] text-muted-foreground/70 leading-relaxed font-medium">
                                                                {selectedLog.submission_mode === 'Queued' ?
                                                                    "This transaction was queued during offline period and recovered later." :
                                                                    "This transaction was sent directly to the server in real-time."
                                                                }
                                                            </p>
                                                        </div>
                                                        {selectedLog.status !== 'Success' && (
                                                            <Button
                                                                className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold uppercase text-[10px] tracking-widest gap-2 py-5"
                                                                onClick={() => handleRetry(selectedLog.name)}
                                                                disabled={isRetrying}
                                                            >
                                                                <RefreshCw className={`h-3.5 w-3.5 ${isRetrying ? 'animate-spin' : ''}`} />
                                                                Retry This Submission
                                                            </Button>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </TabsContent>

                                    <TabsContent value="payload" className="flex-1 flex flex-col mt-0 data-[state=inactive]:hidden outline-none min-h-0">
                                        <JSONViewer data={selectedLog.request_payload} title="Transaction Context" />
                                    </TabsContent>

                                    <TabsContent value="response" className="flex-1 flex flex-col mt-0 data-[state=inactive]:hidden outline-none min-h-0">
                                        <JSONViewer data={selectedLog.response_payload} title="ERPNext Response" />
                                    </TabsContent>
                                </Tabs>
                            </div>

                            <div className="p-4 border-t bg-muted/5 flex justify-end items-center gap-4">
                                <span className="text-[9px] font-black text-muted-foreground/30 flex items-center gap-1.5 grayscale opacity-50">
                                    <AlertCircle className="h-3 w-3" /> MISSION CRITICAL AUDIT LOG
                                </span>
                                <Button variant="outline" size="sm" className="h-9 px-6 font-bold uppercase text-[10px]" onClick={() => setIsSheetOpen(false)}>
                                    Close Details
                                </Button>
                            </div>
                        </>
                    )}
                </SheetContent>
            </Sheet>
        </div>
    );
}
