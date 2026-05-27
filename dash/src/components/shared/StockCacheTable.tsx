import { useState } from 'react';
import { useFrappeGetCall } from 'frappe-react-sdk';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/shared/EmptyState';
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
    SheetDescription,
} from '@/components/ui/sheet';
import {
    Search,
    ChevronLeft,
    ChevronRight,
    Package,
    RefreshCw,
    Barcode,
    AlertTriangle,
    Info,
    Calendar,
    Layers,
    Scale,
    DollarSign,
    Database,
    Tag,
    AlertCircle,
} from 'lucide-react';
import { format, isPast } from 'date-fns';

// ─── Skeleton Row ─────────────────────────────────────────────────────────────

function SkeletonRow() {
    return (
        <TableRow className="h-12 animate-pulse">
            {[70, 50, 55, 35, 40, 40].map((w, i) => (
                <TableCell key={i} className="py-2 px-4">
                    <div
                        className="h-3 bg-slate-100 rounded"
                        style={{ width: `${w}%` }}
                    />
                    {i === 0 && (
                        <div className="h-2.5 bg-slate-100 rounded mt-1.5 w-1/2" />
                    )}
                </TableCell>
            ))}
        </TableRow>
    );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function StockCacheTable() {
    const [page, setPage] = useState(0);
    const pageSize = 20;
    
    // Core Filters State
    const [search, setSearch] = useState('');
    const [committedSearch, setCommittedSearch] = useState('');
    const [warehouseFilter, setWarehouseFilter] = useState('all');
    const [itemGroupFilter, setItemGroupFilter] = useState('all');
    const [statusFilter, setStatusFilter] = useState('all');
    
    // Record Details Sheet State
    const [selectedRecord, setSelectedRecord] = useState<any>(null);
    const [isSheetOpen, setIsSheetOpen] = useState(false);

    // ─── 1. Fetch Dynamic Filters (Unique Warehouses & Groups from Cache) ───
    const { data: filterOptionsData } = useFrappeGetCall(
        'shree_polymer_console.shree_polymer_console.api.get_stock_cache_filters'
    );
    const warehouses: string[] = filterOptionsData?.message?.warehouses || [];
    const itemGroups: string[] = filterOptionsData?.message?.item_groups || [];

    // ─── 2. Construct Filters Object ───
    const activeFilters = (() => {
        const filters: any = {};
        if (committedSearch) {
            filters.item_code = ['like', `%${committedSearch}%`];
        }
        if (warehouseFilter !== 'all') {
            filters.warehouse = warehouseFilter;
        }
        if (itemGroupFilter !== 'all') {
            filters.item_group = itemGroupFilter;
        }
        if (statusFilter === 'in_stock') {
            filters.available_qty = ['>', 0];
        } else if (statusFilter === 'out_of_stock') {
            filters.available_qty = ['<=', 0];
        }
        return Object.keys(filters).length > 0 ? JSON.stringify(filters) : undefined;
    })();

    // ─── 3. Fetch Stock Data ───
    const { data: cacheData, isLoading, mutate: refresh } = useFrappeGetCall(
        'shree_polymer_console.shree_polymer_console.api.get_stock_cache_data',
        {
            start: page * pageSize,
            page_length: pageSize,
            filters: activeFilters,
        }
    );

    const data: any[] = cacheData?.message?.data || [];
    const total: number = cacheData?.message?.total || 0;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const rangeStart = total === 0 ? 0 : page * pageSize + 1;
    const rangeEnd = Math.min((page + 1) * pageSize, total);

    const hasActiveFilters = committedSearch || warehouseFilter !== 'all' || itemGroupFilter !== 'all' || statusFilter !== 'all';

    const handleSearch = () => {
        setCommittedSearch(search);
        setPage(0);
    };

    const handleClearAll = () => {
        setSearch('');
        setCommittedSearch('');
        setWarehouseFilter('all');
        setItemGroupFilter('all');
        setStatusFilter('all');
        setPage(0);
    };

    const handleRowClick = (record: any) => {
        setSelectedRecord(record);
        setIsSheetOpen(true);
    };

    // ─── Render ───────────────────────────────────────────────────────────────

    return (
        <div className="flex flex-col gap-4 h-full min-h-0">

            {/* ── Filter Bar (Premium WorkPlanning style) ── */}
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4 bg-white p-4 rounded-sm border border-slate-200/60 shadow-sm shrink-0">
                {/* Search (takes 2 columns on wider viewports) */}
                <div className="flex flex-col gap-1.5 md:col-span-2">
                    <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">
                        Search Item Code
                    </label>
                    <div className="flex gap-2">
                        <div className="relative flex-1">
                            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                            <Input
                                placeholder="Search by item code..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                                className="pl-9 h-10 rounded-sm border-slate-200 bg-slate-50/50 focus:bg-white text-xs font-semibold text-slate-700 transition-all focus:border-primary"
                            />
                        </div>
                        <Button
                            size="sm"
                            onClick={handleSearch}
                            className="h-10 px-4 rounded-sm bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-bold uppercase tracking-wider shrink-0"
                        >
                            Search
                        </Button>
                    </div>
                </div>

                {/* Warehouse Dropdown */}
                <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">
                        Warehouse
                    </label>
                    <select
                        value={warehouseFilter}
                        onChange={(e) => {
                            setWarehouseFilter(e.target.value);
                            setPage(0);
                        }}
                        className="h-10 px-3 rounded-sm border border-slate-200 bg-slate-50/50 hover:bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
                    >
                        <option value="all">All Warehouses</option>
                        {warehouses.map((wh) => (
                            <option key={wh} value={wh}>
                                {wh}
                            </option>
                        ))}
                    </select>
                </div>

                {/* Item Group Dropdown */}
                <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">
                        Item Group
                    </label>
                    <select
                        value={itemGroupFilter}
                        onChange={(e) => {
                            setItemGroupFilter(e.target.value);
                            setPage(0);
                        }}
                        className="h-10 px-3 rounded-sm border border-slate-200 bg-slate-50/50 hover:bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
                    >
                        <option value="all">All Item Groups</option>
                        {itemGroups.map((group) => (
                            <option key={group} value={group}>
                                {group}
                            </option>
                        ))}
                    </select>
                </div>

                {/* Stock Status Dropdown + Clear All */}
                <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider flex justify-between">
                        <span>Stock Status</span>
                        {hasActiveFilters && (
                            <button
                                onClick={handleClearAll}
                                className="text-primary hover:text-primary/80 font-bold lowercase normal-case tracking-normal"
                            >
                                Clear filters
                            </button>
                        )}
                    </label>
                    <select
                        value={statusFilter}
                        onChange={(e) => {
                            setStatusFilter(e.target.value);
                            setPage(0);
                        }}
                        className="h-10 px-3 rounded-sm border border-slate-200 bg-slate-50/50 hover:bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
                    >
                        <option value="all">All Stock Statuses</option>
                        <option value="in_stock">In Stock (Qty &gt; 0)</option>
                        <option value="out_of_stock">Out of Stock (Qty = 0)</option>
                    </select>
                </div>
            </div>

            {/* ── Table (self-contained scroll with click support) ── */}
            <div className="flex-1 min-h-0 border border-slate-200 rounded-sm overflow-hidden bg-white flex flex-col">
                {/* Sticky Header */}
                <div className="overflow-auto flex-1 min-h-0">
                    <Table>
                        <TableHeader className="bg-slate-50 sticky top-0 z-10 shadow-sm">
                            <TableRow className="h-9 hover:bg-transparent border-b border-slate-200">
                                <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4 w-[220px]">
                                    Item
                                </TableHead>
                                <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4">
                                    Warehouse
                                </TableHead>
                                <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4 w-[180px]">
                                    Batch / SPP
                                </TableHead>
                                <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4">
                                    Expiry
                                </TableHead>
                                <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4 text-right">
                                    Qty Available
                                </TableHead>
                                <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4 text-right">
                                    Last Sync
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {isLoading ? (
                                Array.from({ length: 8 }).map((_, i) => <SkeletonRow key={i} />)
                            ) : data.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="h-48">
                                        <EmptyState
                                            icon={Package}
                                            title={
                                                hasActiveFilters
                                                    ? 'No stock found matching filters'
                                                    : 'No records in stock cache'
                                            }
                                            description={
                                                hasActiveFilters
                                                    ? 'Try adjusting your search criteria or resetting filters.'
                                                    : 'Run a Force Stock Sync to populate the local cache.'
                                            }
                                            action={
                                                hasActiveFilters ? (
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        className="h-8 text-[10px] uppercase font-bold tracking-wider mt-2"
                                                        onClick={handleClearAll}
                                                    >
                                                        Reset All Filters
                                                    </Button>
                                                ) : undefined
                                            }
                                        />
                                    </TableCell>
                                </TableRow>
                            ) : (
                                data.map((record: any) => {
                                    const isZero = record.available_qty <= 0;
                                    const isExpired = record.batch_expiry
                                        ? isPast(new Date(record.batch_expiry))
                                        : false;

                                    return (
                                        <TableRow
                                            key={record.name}
                                            onClick={() => handleRowClick(record)}
                                            className={`h-12 cursor-pointer transition-colors border-b border-slate-100 ${
                                                isZero
                                                    ? 'bg-danger-soft/20 hover:bg-danger-soft/40'
                                                    : 'hover:bg-slate-50'
                                            }`}
                                        >
                                            {/* Item */}
                                            <TableCell className="py-1 h-12 px-4">
                                                <div className="flex flex-col">
                                                    <span className="text-xs font-bold text-slate-800 tracking-tight">
                                                        {record.item_code}
                                                    </span>
                                                    <span className="text-[10px] text-slate-400 font-medium truncate max-w-[200px] leading-none mt-0.5">
                                                        {record.item_name}
                                                    </span>
                                                </div>
                                            </TableCell>

                                            {/* Warehouse */}
                                            <TableCell className="py-1 h-12 px-4">
                                                <Badge
                                                    variant="secondary"
                                                    className="text-[9px] py-0 h-4 font-semibold bg-slate-100 text-slate-600 border-none whitespace-nowrap"
                                                >
                                                    {record.warehouse}
                                                </Badge>
                                            </TableCell>

                                            {/* Batch / SPP */}
                                            <TableCell className="py-1 h-12 px-4">
                                                <div className="flex flex-col gap-0.5">
                                                    {record.batch_no ? (
                                                        <div className="font-mono text-[10px] bg-info-soft px-1.5 py-0.5 rounded-sm w-fit text-info font-semibold">
                                                            {record.batch_no}
                                                        </div>
                                                    ) : (
                                                        <span className="text-[10px] text-slate-300 font-bold uppercase tracking-tight">
                                                            No Batch
                                                        </span>
                                                    )}
                                                    {record.spp_batch_no && (
                                                        <div className="text-[9px] text-primary font-bold flex items-center gap-1">
                                                            <span className="text-slate-400 font-medium">SPP:</span>
                                                            {record.spp_batch_no}
                                                        </div>
                                                    )}
                                                    {record.barcode && (
                                                        <div className="text-[9px] text-slate-400 flex items-center gap-1">
                                                            <Barcode className="h-2.5 w-2.5" />
                                                            {record.barcode}
                                                        </div>
                                                    )}
                                                </div>
                                            </TableCell>

                                            {/* Expiry */}
                                            <TableCell className="py-1 h-12 px-4">
                                                {record.batch_expiry ? (
                                                    <div className="flex items-center gap-1.5">
                                                        {isExpired && (
                                                            <AlertTriangle className="h-3 w-3 text-danger shrink-0" />
                                                        )}
                                                        <span
                                                            className={`text-[11px] font-bold ${
                                                                isExpired ? 'text-danger' : 'text-info'
                                                            }`}
                                                        >
                                                            {format(new Date(record.batch_expiry), 'MMM d, yyyy')}
                                                        </span>
                                                    </div>
                                                ) : (
                                                    <span className="text-[10px] text-slate-300 font-bold uppercase tracking-tight">
                                                        N/A
                                                    </span>
                                                )}
                                            </TableCell>

                                            {/* Qty Available */}
                                            <TableCell className="py-1 h-12 px-4 text-right">
                                                <div className="flex flex-col items-end">
                                                    <span
                                                        className={`text-sm font-bold tabular ${
                                                            isZero ? 'text-danger' : 'text-success'
                                                        }`}
                                                    >
                                                        {record.available_qty?.toFixed(3) ?? '—'}
                                                    </span>
                                                    <span className="text-[9px] text-slate-400 uppercase font-semibold leading-none">
                                                        {record.stock_uom || 'Kg'}
                                                    </span>
                                                </div>
                                            </TableCell>

                                            {/* Last Sync */}
                                            <TableCell className="py-1 h-12 px-4 text-right">
                                                <div className="flex flex-col items-end">
                                                    <span className="text-[11px] font-semibold text-slate-600 tabular">
                                                        {format(new Date(record.modified), 'MMM d, HH:mm')}
                                                    </span>
                                                    <span className="text-[9px] text-slate-400 leading-none tabular">
                                                        {format(new Date(record.modified), 'yyyy')}
                                                    </span>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })
                            )}
                        </TableBody>
                    </Table>
                </div>

                {/* ── Table Footer Status Strip ── */}
                {!isLoading && total > 0 && (
                    <div className="shrink-0 px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                            {hasActiveFilters && (
                                <span className="text-warning font-bold">
                                    [Filtered]
                                </span>
                            )}
                            <span>{total} records found in cache</span>
                        </span>
                        <div className="flex items-center gap-4">
                            {/* Pagination text controls */}
                            <div className="flex items-center gap-2">
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setPage(p => Math.max(0, p - 1))}
                                    disabled={page === 0 || isLoading}
                                    className="h-7 px-2 text-[10px] uppercase font-bold tracking-widest text-slate-500 hover:text-slate-900"
                                >
                                    Previous
                                </Button>
                                <span className="text-[10px] font-bold text-slate-400 tabular">
                                    Page {page + 1} of {totalPages}
                                </span>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
                                    disabled={page >= totalPages - 1 || isLoading}
                                    className="h-7 px-2 text-[10px] uppercase font-bold tracking-widest text-slate-500 hover:text-slate-900"
                                >
                                    Next
                                </Button>
                            </div>
                            <div className="w-px h-4 bg-slate-200" />
                            {/* Force reload trigger */}
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => refresh()}
                                disabled={isLoading}
                                className="h-7 px-3 text-[10px] uppercase font-bold tracking-wider gap-1.5 border-slate-200 text-slate-600 hover:bg-slate-50"
                            >
                                <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
                                Reload
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            {/* ─── Record Details Drawer (Sheet) ─── */}
            <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
                <SheetContent className="sm:max-w-md flex flex-col h-full p-0 bg-white border-l border-slate-200 shadow-xl overflow-hidden">
                    {selectedRecord && (
                        <>
                            {/* Sheet Header */}
                            <div className="p-5 border-b border-slate-200 bg-slate-50 shrink-0">
                                <div className="flex items-center gap-2 mb-2">
                                    <Badge
                                        variant="outline"
                                        className="text-[8px] px-1.5 h-4 font-bold uppercase tracking-wider bg-primary-soft text-primary border-none"
                                    >
                                        Stock Entry Detail
                                    </Badge>
                                    <Badge
                                        variant="secondary"
                                        className="text-[9px] px-2 h-4 font-semibold bg-slate-200 text-slate-700 border-none"
                                    >
                                        {selectedRecord.warehouse}
                                    </Badge>
                                </div>
                                <SheetHeader className="text-left">
                                    <SheetTitle className="text-sm font-black text-slate-900 leading-tight select-all">
                                        {selectedRecord.item_code}
                                    </SheetTitle>
                                    <SheetDescription className="text-[11px] text-slate-400 font-semibold truncate leading-none mt-1 select-all">
                                        {selectedRecord.item_name}
                                    </SheetDescription>
                                </SheetHeader>
                            </div>

                            {/* Sheet Content Body */}
                            <div className="flex-1 overflow-auto p-5 space-y-6">
                                
                                {/* Section 1: Stock Quantities */}
                                <div className="space-y-3">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5 leading-none">
                                        <Scale className="h-3.5 w-3.5 text-primary" />
                                        Stock Quantities
                                    </span>
                                    
                                    <div className="bg-slate-50 rounded-sm border border-slate-200 p-4 flex flex-col items-center justify-center gap-1 relative overflow-hidden select-all">
                                        <div className="absolute top-0 left-0 h-1 w-full bg-primary" />
                                        <span className="text-[9px] font-bold uppercase text-slate-400 tracking-wider">
                                            Available Quantity
                                        </span>
                                        <span className={`text-3xl font-black tracking-tight tabular-nums ${selectedRecord.available_qty <= 0 ? 'text-danger' : 'text-success'}`}>
                                            {selectedRecord.available_qty?.toFixed(3)}
                                        </span>
                                        <span className="text-[10px] font-bold text-slate-400 uppercase leading-none">
                                            {selectedRecord.stock_uom || 'Kg'}
                                        </span>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="bg-slate-50 rounded-sm border border-slate-200 p-3 flex flex-col select-all">
                                            <span className="text-[8px] font-bold uppercase text-slate-400 tracking-wider leading-none mb-1">
                                                Actual Qty
                                            </span>
                                            <span className="text-xs font-bold text-slate-700 tabular-nums">
                                                {selectedRecord.actual_qty?.toFixed(3)} <span className="text-[9px] text-slate-400">{selectedRecord.stock_uom}</span>
                                            </span>
                                        </div>
                                        <div className="bg-slate-50 rounded-sm border border-slate-200 p-3 flex flex-col select-all">
                                            <span className="text-[8px] font-bold uppercase text-slate-400 tracking-wider leading-none mb-1">
                                                Reserved Qty
                                            </span>
                                            <span className="text-xs font-bold text-slate-700 tabular-nums">
                                                {selectedRecord.reserved_qty?.toFixed(3)} <span className="text-[9px] text-slate-400">{selectedRecord.stock_uom}</span>
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Section 2: Batch & Identity */}
                                <div className="space-y-3">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5 leading-none">
                                        <Layers className="h-3.5 w-3.5 text-primary" />
                                        Batch & Identity
                                    </span>
                                    
                                    <div className="bg-slate-50 rounded-sm border border-slate-200/80 divide-y divide-slate-100 p-1">
                                        {[
                                            {
                                                label: 'Item Group',
                                                icon: Tag,
                                                value: (
                                                    <span className="text-[11px] font-bold text-slate-700">
                                                        {selectedRecord.item_group || '—'}
                                                    </span>
                                                )
                                            },
                                            {
                                                label: 'Batch Number',
                                                icon: Layers,
                                                value: selectedRecord.batch_no ? (
                                                    <span className="font-mono text-[10px] bg-info-soft px-1.5 py-0.5 rounded-sm text-info font-bold select-all">
                                                        {selectedRecord.batch_no}
                                                    </span>
                                                ) : (
                                                    <span className="text-[10px] text-slate-300 font-bold uppercase">No Batch</span>
                                                )
                                            },
                                            {
                                                label: 'SPP Batch No',
                                                icon: Info,
                                                value: selectedRecord.spp_batch_no ? (
                                                    <span className="font-mono text-[10px] bg-primary-soft px-1.5 py-0.5 rounded-sm text-primary font-bold select-all">
                                                        {selectedRecord.spp_batch_no}
                                                    </span>
                                                ) : (
                                                    <span className="text-[10px] text-slate-300 font-bold uppercase">—</span>
                                                )
                                            },
                                            {
                                                label: 'Mix Barcode',
                                                icon: Barcode,
                                                value: selectedRecord.barcode ? (
                                                    <span className="font-mono text-[10px] text-slate-600 font-bold select-all">
                                                        {selectedRecord.barcode}
                                                    </span>
                                                ) : (
                                                    <span className="text-[10px] text-slate-300 font-bold uppercase">—</span>
                                                )
                                            }
                                        ].map(({ label, icon: Icon, value }) => (
                                            <div key={label} className="flex justify-between items-center py-2.5 px-3">
                                                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                                                    <Icon className="h-3 w-3 text-slate-400" />
                                                    {label}
                                                </span>
                                                {value}
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* Section 3: Timeline & Expiry */}
                                <div className="space-y-3">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5 leading-none">
                                        <Calendar className="h-3.5 w-3.5 text-primary" />
                                        Timeline & Expiry
                                    </span>
                                    
                                    <div className="bg-slate-50 rounded-sm border border-slate-200/80 divide-y divide-slate-100 p-1">
                                        {[
                                            {
                                                label: 'Batch Expiry',
                                                value: selectedRecord.batch_expiry ? (
                                                    <div className="flex items-center gap-1.5 select-all">
                                                        {isPast(new Date(selectedRecord.batch_expiry)) && (
                                                            <AlertTriangle className="h-3 w-3 text-danger shrink-0 animate-bounce" />
                                                        )}
                                                        <span className={`text-[11px] font-bold ${isPast(new Date(selectedRecord.batch_expiry)) ? 'text-danger' : 'text-info'}`}>
                                                            {format(new Date(selectedRecord.batch_expiry), 'MMM d, yyyy')}
                                                        </span>
                                                    </div>
                                                ) : (
                                                    <span className="text-[10px] text-slate-300 font-bold uppercase">N/A</span>
                                                )
                                            },
                                            {
                                                label: 'Last Synced at',
                                                value: (
                                                    <span className="text-[11px] font-semibold text-slate-600 tabular select-all">
                                                        {format(new Date(selectedRecord.modified), 'yyyy-MM-dd HH:mm:ss')}
                                                    </span>
                                                )
                                            }
                                        ].map(({ label, value }) => (
                                            <div key={label} className="flex justify-between items-center py-2.5 px-3">
                                                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">
                                                    {label}
                                                </span>
                                                {value}
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* Section 4: System ID Reference */}
                                <div className="space-y-2 select-all">
                                    <span className="text-[8px] font-bold uppercase text-slate-400 tracking-widest leading-none">
                                        System ID Reference
                                    </span>
                                    <div className="font-mono text-[9px] p-2 bg-slate-100 border border-slate-200 rounded-sm text-slate-500 break-all select-all leading-normal">
                                        {selectedRecord.name}
                                    </div>
                                </div>

                            </div>

                            {/* Sheet Footer */}
                            <div className="p-4 border-t border-slate-200 bg-slate-50/50 flex justify-between items-center shrink-0">
                                <span className="text-[10px] font-semibold text-slate-300 flex items-center gap-1.5">
                                    <Database className="h-3 w-3" />
                                    Local Cache Inspector
                                </span>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 px-6 font-bold uppercase text-[10px] tracking-wider border-slate-200 text-slate-600 hover:bg-slate-100"
                                    onClick={() => setIsSheetOpen(false)}
                                >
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
