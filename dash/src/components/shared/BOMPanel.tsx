import * as React from 'react'
import { Tag, Tile } from '@carbon/react'
import { CheckmarkFilled, Package, CircleOutline } from '@carbon/icons-react'

interface BOMPanelProps {
    bomInfo: {
        bom: {
            name: string
            item: string
            item_name: string
        }
        bom_items: Array<{
            item_code: string
            item_name: string
            qty: number
            uom: string
            available_qty?: number
        }>
    } | null
    scannedItems: Array<{
        item_code: string
        qty: number
        batch_no?: string
    }>
}

export function BOMPanel({ bomInfo, scannedItems, children }: BOMPanelProps & { children?: React.ReactNode }) {
    if (!bomInfo) {
        return (
            <Tile className="h-full border-none shadow-none bg-transparent">
                <div className="px-0">
                    <div className="text-lg flex items-center gap-2 font-semibold">
                        <Package size={20} className="text-muted-foreground" />
                        BOM Requirements
                    </div>
                </div>
                <div className="px-0">
                    <div className="text-sm text-muted-foreground py-8 border-2 border-dashed rounded-lg flex flex-col items-center justify-center gap-2">
                        <CircleOutline size={32} className="opacity-20" />
                        Select a produced item
                    </div>
                </div>
            </Tile>
        )
    }

    // Calculate total scanned qty for each item
    const scannedQtyMap = scannedItems.reduce((acc, item) => {
        acc[item.item_code] = (acc[item.item_code] || 0) + item.qty
        return acc
    }, {} as Record<string, number>)

    return (
        <div className="flex flex-col gap-4 h-full">
            {children}

            <div className="flex-1 flex flex-col min-h-0 overflow-hidden border border-border rounded-sm">
                {/* Header band */}
                <div className="flex flex-col gap-1 bg-primary p-3">
                    <div className="flex items-center justify-between">
                        <div className="text-xs font-bold uppercase tracking-wider flex items-center gap-2 text-white">
                            <Package size={14} />
                            BOM Requirements
                        </div>
                        <Tag type="gray" className="text-tiny h-5 px-2 bg-white/20 text-white border-0">
                            {bomInfo.bom?.name}
                        </Tag>
                    </div>
                    <div className="text-sm font-semibold text-white truncate">
                        {bomInfo.bom?.item_name || bomInfo.bom?.item}
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-2 bg-slate-50">
                    {bomInfo.bom_items?.map((item) => {
                        const scannedQty = scannedQtyMap[item.item_code] || 0
                        const itemQty = item.qty || 0
                        const isComplete = scannedQty > 0
                        const progress = itemQty > 0 ? Math.min((scannedQty / itemQty) * 100, 100) : 0

                        return (
                            <div
                                key={item.item_code}
                                className={`p-3 border rounded-md space-y-2 transition-all ${isComplete ? 'bg-emerald-50 border-emerald-500' : 'bg-card border-border'}`}
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex-1 min-w-0">
                                        <div className="font-bold text-sm text-slate-900 truncate leading-tight">
                                            {item.item_name || item.item_code}
                                        </div>
                                        <div className="text-xs text-slate-700 font-mono font-bold">
                                            {item.item_code}
                                        </div>
                                    </div>
                                    {isComplete ? (
                                        <Tag type="green" className="h-5 px-1.5 py-0 text-tiny flex items-center gap-1 shrink-0">
                                            <CheckmarkFilled size={10} />
                                            COMPLETE
                                        </Tag>
                                    ) : (
                                        <div className="flex flex-col items-end gap-1 shrink-0">
                                            <Tag
                                                type={item.available_qty && item.available_qty >= item.qty ? 'blue' : 'red'}
                                                className="h-5 px-1.5 py-0 text-tiny flex items-center gap-1"
                                            >
                                                <Package size={10} />
                                                Stock: {item.available_qty?.toFixed(2) || '0.00'}
                                            </Tag>
                                            {(!item.available_qty || item.available_qty < item.qty) && (
                                                <span className="text-[8px] font-bold text-red-600 uppercase tracking-tighter animate-pulse">Insufficient</span>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-1.5">
                                    <div className="flex justify-between text-xs items-baseline font-medium">
                                        <span className="text-slate-700">Target: <span className="text-slate-900 font-semibold">{itemQty.toFixed(3)} {item.uom}</span></span>
                                        <span className={isComplete ? 'text-emerald-700 font-semibold text-base' : 'text-blue-700 font-semibold text-base'}>
                                            {scannedQty.toFixed(3)}
                                        </span>
                                    </div>
                                    <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                                        <div
                                            className={`h-full rounded-full transition-all duration-700 ${isComplete ? 'bg-emerald-500' : 'bg-blue-500'}`}
                                            style={{ width: `${progress}%` }}
                                        />
                                    </div>
                                </div>
                            </div>
                        )
                    })}
                </div>

                <div className="p-4 border-t bg-primary">
                    <div className="w-full flex items-center justify-between text-xs px-1">
                        <span className="text-white font-semibold uppercase tracking-tight text-sm">Total Items</span>
                        <div className="flex items-center gap-2">
                            <span className="text-white font-semibold text-xl">
                                {(bomInfo.bom_items || []).filter(item => (scannedQtyMap[item.item_code] || 0) > 0).length} / {(bomInfo.bom_items || []).length}
                            </span>
                            <div className={`h-5 w-5 rounded-sm border-2 border-white/40 ${(bomInfo.bom_items || []).every(item => (scannedQtyMap[item.item_code] || 0) > 0) ? 'bg-emerald-500' : 'bg-white/20'}`} />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}
