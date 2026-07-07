import { useState } from 'react';
import { useFrappeGetCall } from 'frappe-react-sdk';
import {
    Table,
    TableHead,
    TableRow,
    TableHeader,
    TableBody,
    TableCell,
    TableContainer,
    TableToolbar,
    TableToolbarContent,
    Tag,
    Button,
    SkeletonText,
    Select,
    SelectItem,
    Search,
    Modal,
    Stack,
    Tile,
    Grid,
    Column,
    Pagination,
    StructuredListWrapper,
    StructuredListBody,
    StructuredListRow,
    StructuredListCell,
} from '@carbon/react';
import { EmptyState } from '@/components/shared/EmptyState';
import {
    Package,
    Renew,
    Barcode,
    Scale,
    Layers,
    Calendar,
    DataBase,
    Tag as TagIcon,
    Information,
    Close,
} from '@carbon/icons-react';
import { format, isPast } from 'date-fns';

// ─── Skeleton Row ─────────────────────────────────────────────────────────────

function SkeletonRow() {
    return (
        <TableRow>
            {[70, 50, 55, 35, 40, 40].map((w, i) => (
                <TableCell key={i}>
                    <SkeletonText width={`${w}%`} />
                    {i === 0 && <SkeletonText width="50%" />}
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
        <div className="spp-fill-column">

            <TableContainer className="spp-fill-column">

                {/* ── Filter Toolbar ── */}
                <TableToolbar>
                    <TableToolbarContent>
                        <Search
                            id="stock-search"
                            labelText="Search item code"
                            placeholder="Search by item code..."
                            value={search}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
                            onClear={() => { setSearch(''); setCommittedSearch(''); setPage(0); }}
                            onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                                if (e.key === 'Enter') handleSearch();
                            }}
                            size="sm"
                        />
                        <Button
                            kind="primary"
                            size="sm"
                            onClick={handleSearch}
                        >
                            Search
                        </Button>

                        <Select
                            id="warehouse-filter"
                            labelText="Warehouse"
                            hideLabel
                            value={warehouseFilter}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                                setWarehouseFilter(e.target.value);
                                setPage(0);
                            }}
                            size="sm"
                        >
                            <SelectItem value="all" text="All Warehouses" />
                            {warehouses.map((wh) => (
                                <SelectItem key={wh} value={wh} text={wh} />
                            ))}
                        </Select>

                        <Select
                            id="item-group-filter"
                            labelText="Item Group"
                            hideLabel
                            value={itemGroupFilter}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                                setItemGroupFilter(e.target.value);
                                setPage(0);
                            }}
                            size="sm"
                        >
                            <SelectItem value="all" text="All Item Groups" />
                            {itemGroups.map((group) => (
                                <SelectItem key={group} value={group} text={group} />
                            ))}
                        </Select>

                        <Select
                            id="status-filter"
                            labelText="Stock Status"
                            hideLabel
                            value={statusFilter}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                                setStatusFilter(e.target.value);
                                setPage(0);
                            }}
                            size="sm"
                        >
                            <SelectItem value="all" text="All Stock Statuses" />
                            <SelectItem value="in_stock" text="In Stock (Qty > 0)" />
                            <SelectItem value="out_of_stock" text="Out of Stock (Qty = 0)" />
                        </Select>

                        {hasActiveFilters && (
                            <Button
                                kind="ghost"
                                size="sm"
                                hasIconOnly
                                renderIcon={Close}
                                iconDescription="Clear all filters"
                                onClick={handleClearAll}
                            />
                        )}

                        <Button
                            kind="ghost"
                            size="sm"
                            hasIconOnly
                            renderIcon={Renew}
                            iconDescription="Reload"
                            onClick={() => refresh()}
                            disabled={isLoading}
                        />
                    </TableToolbarContent>
                </TableToolbar>

                {/* ── Table ── */}
                <div className="spp-scroll">
                    <Table size="sm">
                        <TableHead>
                            <TableRow>
                                <TableHeader>Item</TableHeader>
                                <TableHeader>Warehouse</TableHeader>
                                <TableHeader>Batch / SPP</TableHeader>
                                <TableHeader>Expiry</TableHeader>
                                <TableHeader>Qty Available</TableHeader>
                                <TableHeader>Last Sync</TableHeader>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {isLoading ? (
                                Array.from({ length: 8 }).map((_, i) => <SkeletonRow key={i} />)
                            ) : data.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6}>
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
                                                        kind="tertiary"
                                                        size="sm"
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
                                        >
                                            {/* Item */}
                                            <TableCell>
                                                <p className="spp-kv__value">{record.item_code}</p>
                                                <p className="spp-kv__label">{record.item_name}</p>
                                            </TableCell>

                                            {/* Warehouse */}
                                            <TableCell>
                                                <Tag type="gray">{record.warehouse}</Tag>
                                            </TableCell>

                                            {/* Batch / SPP */}
                                            <TableCell>
                                                {record.batch_no ? (
                                                    <Tag type="blue">{record.batch_no}</Tag>
                                                ) : (
                                                    <span className="spp-kv__label">No Batch</span>
                                                )}
                                                {record.spp_batch_no && (
                                                    <p className="spp-kv__label">
                                                        SPP: <span className="spp-kv__value">{record.spp_batch_no}</span>
                                                    </p>
                                                )}
                                                {record.barcode && (
                                                    <p className="spp-kv__label">
                                                        <Barcode size={10} /> {record.barcode}
                                                    </p>
                                                )}
                                            </TableCell>

                                            {/* Expiry */}
                                            <TableCell>
                                                {record.batch_expiry ? (
                                                    <Tag type={isExpired ? 'red' : 'blue'}>
                                                        {format(new Date(record.batch_expiry), 'MMM d, yyyy')}
                                                    </Tag>
                                                ) : (
                                                    <span className="spp-kv__label">N/A</span>
                                                )}
                                            </TableCell>

                                            {/* Qty Available */}
                                            <TableCell>
                                                <Tag type={isZero ? 'red' : 'green'}>
                                                    {record.available_qty?.toFixed(3) ?? '—'}
                                                </Tag>
                                                <p className="spp-kv__label">{record.stock_uom || 'Kg'}</p>
                                            </TableCell>

                                            {/* Last Sync */}
                                            <TableCell>
                                                <p className="spp-kv__value">{format(new Date(record.modified), 'MMM d, HH:mm')}</p>
                                                <p className="spp-kv__label">{format(new Date(record.modified), 'yyyy')}</p>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })
                            )}
                        </TableBody>
                    </Table>
                </div>
            </TableContainer>

            {/* ── Pagination ── */}
            {!isLoading && total > 0 && (
                <Pagination
                    page={page + 1}
                    pageSize={pageSize}
                    totalItems={total}
                    pageSizes={[20]}
                    onChange={({ page: newPage }: { page: number }) => setPage(newPage - 1)}
                />
            )}

            {/* ─── Record Details Modal ─── */}
            <Modal
                open={isSheetOpen}
                onRequestClose={() => setIsSheetOpen(false)}
                modalHeading={selectedRecord?.item_code || ''}
                primaryButtonText="Close Details"
                onRequestSubmit={() => setIsSheetOpen(false)}
                secondaryButtonText=""
                size="sm"
            >
                {selectedRecord && (
                    <Stack gap={5}>

                        {/* Tags */}
                        <div className="spp-row">
                            <Tag type="blue">Stock Entry Detail</Tag>
                            <Tag type="gray">{selectedRecord.warehouse}</Tag>
                        </div>

                        {/* Item identity */}
                        <div>
                            <p className="spp-kv__value">{selectedRecord.item_code}</p>
                            <p className="spp-kv__label">{selectedRecord.item_name}</p>
                        </div>

                        {/* ── Section 1: Stock Quantities ── */}
                        <Stack gap={3}>
                            <p className="spp-section-title">
                                <Scale size={14} /> Stock Quantities
                            </p>

                            <Tile>
                                <p className="spp-kv__label">Available Quantity</p>
                                <p className="spp-section-title">
                                    {selectedRecord.available_qty?.toFixed(3)}
                                </p>
                                <Tag type={selectedRecord.available_qty <= 0 ? 'red' : 'green'}>
                                    {selectedRecord.stock_uom || 'Kg'}
                                </Tag>
                            </Tile>

                            <Grid>
                                <Column sm={2} md={4} lg={4}>
                                    <Tile>
                                        <p className="spp-kv__label">Actual Qty</p>
                                        <p className="spp-kv__value">
                                            {selectedRecord.actual_qty?.toFixed(3)} {selectedRecord.stock_uom}
                                        </p>
                                    </Tile>
                                </Column>
                                <Column sm={2} md={4} lg={4}>
                                    <Tile>
                                        <p className="spp-kv__label">Reserved Qty</p>
                                        <p className="spp-kv__value">
                                            {selectedRecord.reserved_qty?.toFixed(3)} {selectedRecord.stock_uom}
                                        </p>
                                    </Tile>
                                </Column>
                            </Grid>
                        </Stack>

                        {/* ── Section 2: Batch & Identity ── */}
                        <Stack gap={3}>
                            <p className="spp-section-title">
                                <Layers size={14} /> Batch &amp; Identity
                            </p>

                            <StructuredListWrapper>
                                <StructuredListBody>
                                    <StructuredListRow>
                                        <StructuredListCell>
                                            <span className="spp-kv__label">
                                                <TagIcon size={12} /> Item Group
                                            </span>
                                        </StructuredListCell>
                                        <StructuredListCell>
                                            <span className="spp-kv__value">{selectedRecord.item_group || '—'}</span>
                                        </StructuredListCell>
                                    </StructuredListRow>
                                    <StructuredListRow>
                                        <StructuredListCell>
                                            <span className="spp-kv__label">
                                                <Layers size={12} /> Batch Number
                                            </span>
                                        </StructuredListCell>
                                        <StructuredListCell>
                                            {selectedRecord.batch_no ? (
                                                <Tag type="blue">{selectedRecord.batch_no}</Tag>
                                            ) : (
                                                <span className="spp-kv__label">No Batch</span>
                                            )}
                                        </StructuredListCell>
                                    </StructuredListRow>
                                    <StructuredListRow>
                                        <StructuredListCell>
                                            <span className="spp-kv__label">
                                                <Information size={12} /> SPP Batch No
                                            </span>
                                        </StructuredListCell>
                                        <StructuredListCell>
                                            {selectedRecord.spp_batch_no ? (
                                                <Tag type="teal">{selectedRecord.spp_batch_no}</Tag>
                                            ) : (
                                                <span className="spp-kv__label">—</span>
                                            )}
                                        </StructuredListCell>
                                    </StructuredListRow>
                                    <StructuredListRow>
                                        <StructuredListCell>
                                            <span className="spp-kv__label">
                                                <Barcode size={12} /> Mix Barcode
                                            </span>
                                        </StructuredListCell>
                                        <StructuredListCell>
                                            {selectedRecord.barcode ? (
                                                <span className="spp-kv__value">{selectedRecord.barcode}</span>
                                            ) : (
                                                <span className="spp-kv__label">—</span>
                                            )}
                                        </StructuredListCell>
                                    </StructuredListRow>
                                </StructuredListBody>
                            </StructuredListWrapper>
                        </Stack>

                        {/* ── Section 3: Timeline & Expiry ── */}
                        <Stack gap={3}>
                            <p className="spp-section-title">
                                <Calendar size={14} /> Timeline &amp; Expiry
                            </p>

                            <StructuredListWrapper>
                                <StructuredListBody>
                                    <StructuredListRow>
                                        <StructuredListCell>
                                            <span className="spp-kv__label">Batch Expiry</span>
                                        </StructuredListCell>
                                        <StructuredListCell>
                                            {selectedRecord.batch_expiry ? (
                                                <Tag type={isPast(new Date(selectedRecord.batch_expiry)) ? 'red' : 'blue'}>
                                                    {format(new Date(selectedRecord.batch_expiry), 'MMM d, yyyy')}
                                                </Tag>
                                            ) : (
                                                <span className="spp-kv__label">N/A</span>
                                            )}
                                        </StructuredListCell>
                                    </StructuredListRow>
                                    <StructuredListRow>
                                        <StructuredListCell>
                                            <span className="spp-kv__label">Last Synced at</span>
                                        </StructuredListCell>
                                        <StructuredListCell>
                                            <span className="spp-kv__value">
                                                {format(new Date(selectedRecord.modified), 'yyyy-MM-dd HH:mm:ss')}
                                            </span>
                                        </StructuredListCell>
                                    </StructuredListRow>
                                </StructuredListBody>
                            </StructuredListWrapper>
                        </Stack>

                        {/* ── Section 4: System ID Reference ── */}
                        <Stack gap={2}>
                            <p className="spp-kv__label">
                                <DataBase size={12} /> System ID Reference
                            </p>
                            <p className="spp-kv__value">{selectedRecord.name}</p>
                        </Stack>

                    </Stack>
                )}
            </Modal>
        </div>
    );
}
