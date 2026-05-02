
import { useState } from 'react';
import { useFrappeGetCall } from 'frappe-react-sdk';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { IconButton } from "@/components/shared/IconButton";
import { EmptyState } from "@/components/shared/EmptyState";
import { Search, ChevronLeft, ChevronRight, Package, Database, RefreshCw, Barcode } from 'lucide-react';
import { format } from 'date-fns';

export function StockCacheTable() {
    const [page, setPage] = useState(0);
    const [pageSize] = useState(20);
    const [search, setSearch] = useState('');

    const { data: cacheData, isLoading, mutate: refresh } = useFrappeGetCall(
        'shree_polymer_console.shree_polymer_console.api.get_stock_cache_data',
        {
            start: page * pageSize,
            page_length: pageSize,
            filters: search ? JSON.stringify({ item_code: ['like', `%${search}%`] }) : undefined
        }
    );

    const data = cacheData?.message?.data || [];
    const total = cacheData?.message?.total || 0;
    const totalPages = Math.ceil(total / pageSize);

    return (
        <div className="flex flex-col h-full space-y-4 pt-4">
            <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-4 flex-1 max-w-sm">
                    <div className="relative w-full">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            placeholder="Search item code..."
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setPage(0);
                            }}
                            className="pl-9 h-9"
                        />
                    </div>
                    <IconButton
                        aria-label="Refresh stock cache"
                        variant="outline"
                        onClick={() => refresh()}
                    >
                        <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
                    </IconButton>
                </div>
                <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground font-medium">
                        Showing {page * pageSize + 1} - {Math.min((page + 1) * pageSize, total)} of {total} records
                    </span>
                    <div className="flex items-center gap-1">
                        <IconButton
                            aria-label="Previous page"
                            variant="outline"
                            size="icon-sm"
                            onClick={() => setPage(p => Math.max(0, p - 1))}
                            disabled={page === 0}
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </IconButton>
                        <IconButton
                            aria-label="Next page"
                            variant="outline"
                            size="icon-sm"
                            onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
                            disabled={page >= totalPages - 1}
                        >
                            <ChevronRight className="h-4 w-4" />
                        </IconButton>
                    </div>
                </div>
            </div>

            <div className="border-4 border-primary/20 rounded-none overflow-hidden flex-1 bg-background">
                <Table>
                    <TableHeader className="bg-muted/50">
                        <TableRow>
                            <TableHead className="text-[10px] font-bold uppercase tracking-wider">Item Details</TableHead>
                            <TableHead className="text-[10px] font-bold uppercase tracking-wider">Warehouse</TableHead>
                            <TableHead className="text-[10px] font-bold uppercase tracking-wider w-[150px]">Batch Info</TableHead>
                            <TableHead className="text-[10px] font-bold uppercase tracking-wider">Expiry</TableHead>
                            <TableHead className="text-[10px] font-bold uppercase tracking-wider text-right">Available Qty</TableHead>
                            <TableHead className="text-[10px] font-bold uppercase tracking-wider text-right">Last Sync</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {isLoading && !data.length ? (
                            <TableRow>
                                <TableCell colSpan={6} className="h-24 text-center">
                                    <div className="flex flex-col items-center justify-center gap-2 opacity-50">
                                        <RefreshCw className="h-5 w-5 animate-spin" />
                                        <p className="text-xs">Fetching cache data...</p>
                                    </div>
                                </TableCell>
                            </TableRow>
                        ) : data.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={6} className="h-24">
                                    <EmptyState
                                        icon={Package}
                                        title="No records found in stock cache"
                                        description={search ? "Try a different item code." : undefined}
                                    />
                                </TableCell>
                            </TableRow>
                        ) : (
                            data.map((record: any) => (
                                <TableRow key={record.name} className="hover:bg-muted/30">
                                    <TableCell>
                                        <div className="flex flex-col">
                                            <span className="font-bold text-sm tracking-tight">{record.item_code}</span>
                                            <span className="text-[10px] text-muted-foreground truncate max-w-[200px]">{record.item_name}</span>
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <Badge variant="secondary" className="text-[10px] py-0 h-5 font-medium whitespace-nowrap">
                                            {record.warehouse}
                                        </Badge>
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex flex-col gap-1">
                                            {record.batch_no ? (
                                                <div className="font-mono text-[10px] bg-muted/50 px-1.5 py-0.5 rounded w-fit border text-blue-600 dark:text-blue-400 font-medium">
                                                    {record.batch_no}
                                                </div>
                                            ) : (
                                                <span className="text-xs text-muted-foreground italic">No Batch</span>
                                            )}
                                            {record.spp_batch_no && (
                                                <div className="text-[9px] text-primary font-bold flex items-center gap-1">
                                                    <span className="text-muted-foreground opacity-50 font-medium">SPP:</span>
                                                    {record.spp_batch_no}
                                                </div>
                                            )}
                                            {record.barcode && (
                                                <div className="text-[9px] text-muted-foreground flex items-center gap-1">
                                                    <Barcode className="h-2.5 w-2.5 opacity-50" />
                                                    {record.barcode}
                                                </div>
                                            )}
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex flex-col">
                                            {record.batch_expiry ? (
                                                <span className={`text-[11px] font-bold ${new Date(record.batch_expiry) < new Date() ? 'text-red-500' : 'text-blue-600 dark:text-blue-400'}`}>
                                                    {format(new Date(record.batch_expiry), 'MMM d, yyyy')}
                                                </span>
                                            ) : (
                                                <span className="text-[10px] text-muted-foreground italic">N/A</span>
                                            )}
                                        </div>
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <div className="flex flex-col items-end">
                                            <span className={`font-bold text-sm ${record.available_qty > 0 ? 'text-green-600' : 'text-red-500'}`}>
                                                {record.available_qty.toFixed(3)}
                                            </span>
                                            <span className="text-[10px] text-muted-foreground uppercase font-medium">{record.stock_uom || 'Kg'}</span>
                                        </div>
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <div className="flex flex-col items-end">
                                            <span className="text-xs">{format(new Date(record.modified), 'MMM d, HH:mm')}</span>
                                            <span className="text-[9px] text-muted-foreground opacity-70">
                                                {format(new Date(record.modified), 'yyyy')}
                                            </span>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ))
                        )}
                    </TableBody>
                </Table>
            </div>
        </div>
    );
}
