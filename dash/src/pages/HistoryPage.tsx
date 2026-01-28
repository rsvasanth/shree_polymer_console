
import { useState } from 'react';
import { useFrappeGetDocList } from 'frappe-react-sdk';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
    WifiOff
} from 'lucide-react';
import { format } from 'date-fns';
import { Input } from "@/components/ui/input";

export default function HistoryPage() {
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState('');
    const pageSize = 20;

    const { data: transactionLogs, isLoading, mutate: refresh } = useFrappeGetDocList('Console Transaction Log', {
        fields: ['*'],
        filters: search ? [['reference_id', 'like', `%${search}%`]] : undefined,
        orderBy: { field: 'submission_time', order: 'desc' },
        limit: pageSize,
        limit_start: (page - 1) * pageSize
    });

    const handleOpenRemote = (siteUrl: string, doctype: string, name: string) => {
        if (!siteUrl || !doctype || !name) return;
        const slug = doctype.toLowerCase().replace(/ /g, "-");
        const url = `${siteUrl}/app/${slug}/${name}`;
        window.open(url, "_blank");
    };

    return (
        <div className="flex flex-col h-full bg-background text-foreground overflow-hidden p-6 gap-6">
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

            <Card className="flex-1 flex flex-col min-h-0 border-none shadow-sm overflow-hidden">
                <CardHeader className="py-3 px-4 border-b bg-muted/10">
                    <CardTitle className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                        Recent Submissions
                    </CardTitle>
                </CardHeader>
                <CardContent className="p-0 flex-1 overflow-auto">
                    <Table className="text-xs">
                        <TableHeader className="bg-muted/30 sticky top-0 z-10">
                            <TableRow className="hover:bg-transparent border-b">
                                <TableHead className="w-[180px] font-bold uppercase tracking-tighter text-[10px]">Time</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px]">Process / Ref</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px]">Mode</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px]">Status</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px]">Remote Ref</TableHead>
                                <TableHead className="font-bold uppercase tracking-tighter text-[10px] text-right">Actions</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {transactionLogs && transactionLogs.length > 0 ? (
                                transactionLogs.map((log: any) => (
                                    <TableRow key={log.name} className="group hover:bg-muted/20 transition-colors">
                                        <TableCell className="py-3 font-medium">
                                            <div className="flex flex-col gap-0.5">
                                                <span>{format(new Date(log.submission_time), 'MMM dd, HH:mm')}</span>
                                                <span className="text-[10px] text-muted-foreground opacity-60 font-mono">{log.name}</span>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col gap-0.5">
                                                <span className="font-bold uppercase tracking-tight text-primary/80">{log.process_type}</span>
                                                <span className="font-mono text-[10px] text-muted-foreground">{log.reference_id}</span>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant="outline" className={`text-[9px] py-0 h-4 flex items-center gap-1 w-fit ${log.submission_mode === 'Queued' ? 'border-orange-500/30 text-orange-600 bg-orange-500/5' : 'border-blue-500/30 text-blue-600 bg-blue-500/5'}`}>
                                                {log.submission_mode === 'Queued' ? <WifiOff className="h-2 w-2" /> : <Wifi className="h-2 w-2" />}
                                                {log.submission_mode || 'Direct'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col gap-1">
                                                <div className="flex items-center gap-1.5">
                                                    <div className={`w-2 h-2 rounded-full ${log.status === 'Success' ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.4)]' :
                                                            log.status === 'Pending' ? 'bg-orange-500 animate-pulse' :
                                                                'bg-red-500'
                                                        }`} />
                                                    <span className={`font-bold ${log.status === 'Failed' ? 'text-red-500' : ''}`}>
                                                        {log.status}
                                                    </span>
                                                </div>
                                                {log.detailed_error && log.status === 'Failed' && (
                                                    <p className="text-[9px] text-red-400 font-medium max-w-[200px] truncate" title={log.detailed_error}>
                                                        {log.detailed_error}
                                                    </p>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            {log.remote_reference_name ? (
                                                <div className="flex flex-col gap-0.5">
                                                    <span className="text-[10px] font-bold text-muted-foreground/70 uppercase">{log.remote_reference_doctype}</span>
                                                    <span className="font-mono text-[11px] text-primary/60">{log.remote_reference_name}</span>
                                                </div>
                                            ) : (
                                                <span className="text-[10px] text-muted-foreground/30 italic">Not Linked</span>
                                            )}
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <div className="flex justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                {log.remote_reference_name && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-7 w-7"
                                                        onClick={() => handleOpenRemote(log.site_url, log.remote_reference_doctype, log.remote_reference_name)}
                                                    >
                                                        <ExternalLink className="h-3.5 w-3.5 text-primary" />
                                                    </Button>
                                                )}
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))
                            ) : isLoading ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="h-32 text-center">
                                        <RefreshCw className="h-6 w-6 animate-spin mx-auto text-muted-foreground/30" />
                                    </TableCell>
                                </TableRow>
                            ) : (
                                <TableRow>
                                    <TableCell colSpan={6} className="h-32 text-center text-muted-foreground italic">
                                        No transaction logs found.
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                </CardContent>
            </Card>

            <footer className="flex items-center justify-between px-2">
                <div className="text-[10px] text-muted-foreground uppercase font-bold tracking-widest opacity-50">
                    Showing Page {page}
                </div>
                <div className="flex gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setPage(Math.max(1, page - 1))}
                        disabled={page === 1}
                        className="h-8 text-[10px] uppercase font-bold"
                    >
                        Previous
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setPage(page + 1)}
                        disabled={!transactionLogs || transactionLogs.length < pageSize}
                        className="h-8 text-[10px] uppercase font-bold"
                    >
                        Next
                    </Button>
                </div>
            </footer>
        </div>
    );
}
