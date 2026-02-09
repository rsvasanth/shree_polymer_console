import * as React from 'react'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CheckCircle2, Circle, Package } from 'lucide-react'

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
            <Card className="h-full border-none shadow-none bg-transparent">
                <CardHeader className="px-0">
                    <CardTitle className="text-lg flex items-center gap-2">
                        <Package className="h-5 w-5 text-muted-foreground" />
                        BOM Requirements
                    </CardTitle>
                </CardHeader>
                <CardContent className="px-0">
                    <div className="text-sm text-muted-foreground py-8 border-2 border-dashed rounded-lg flex flex-col items-center justify-center gap-2">
                        <Circle className="h-8 w-8 opacity-20" />
                        Select a produced item
                    </div>
                </CardContent>
            </Card>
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

            <Card className="flex-1 flex flex-col min-h-0 bg-white border-2 border-slate-200 shadow-md py-0 gap-0 rounded-xl overflow-hidden">
                {/* Zero Padding Header - Flat Custom Sky Blue */}
                <div className="flex flex-col gap-1 bg-[#2184c7] border-b border-[#1a6699] p-3">
                    <div className="flex items-center justify-between">
                        <div className="text-xs font-bold uppercase tracking-wider flex items-center gap-2 text-white">
                            <Package className="h-3.5 w-3.5" />
                            BOM Requirements
                        </div>
                        <Badge className="text-[9px] h-5 px-2 bg-white/20 text-white border-0 hover:bg-white/30">
                            {bomInfo.bom?.name}
                        </Badge>
                    </div>
                    <div className="text-sm font-bold text-white truncate text-shadow-sm">
                        {bomInfo.bom?.item_name || bomInfo.bom?.item}
                    </div>
                </div>

                <CardContent className="flex-1 overflow-y-auto p-3 space-y-2 bg-slate-50">
                    {bomInfo.bom_items?.map((item) => {
                        const scannedQty = scannedQtyMap[item.item_code] || 0
                        const itemQty = item.qty || 0
                        const isComplete = scannedQty >= itemQty
                        const progress = itemQty > 0 ? Math.min((scannedQty / itemQty) * 100, 100) : 0

                        return (
                            <div
                                key={item.item_code}
                                className={`p-3 border-2 rounded-lg space-y-2 transition-all ${isComplete ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-slate-200 shadow-sm'}`}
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
                                        <Badge className="h-5 px-1.5 py-0 text-[9px] bg-emerald-500 text-white border-0 flex items-center gap-1 shrink-0">
                                            <CheckCircle2 className="h-2.5 w-2.5" />
                                            COMPLETE
                                        </Badge>
                                    ) : (
                                        <div className="flex flex-col items-end gap-1 shrink-0">
                                            <Badge
                                                className={`h-5 px-1.5 py-0 text-[9px] flex items-center gap-1 border-0 ${item.available_qty && item.available_qty >= item.qty ? 'bg-blue-500 text-white' : 'bg-red-500 text-white'}`}
                                            >
                                                <Package className="h-2.5 w-2.5" />
                                                Stock: {item.available_qty?.toFixed(2) || '0.00'}
                                            </Badge>
                                            {(!item.available_qty || item.available_qty < item.qty) && (
                                                <span className="text-[8px] font-bold text-red-600 uppercase tracking-tighter animate-pulse">Insufficient</span>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-1.5">
                                    <div className="flex justify-between text-xs items-baseline font-medium">
                                        <span className="text-slate-700">Target: <span className="text-slate-900 font-black">{itemQty.toFixed(3)} {item.uom}</span></span>
                                        <span className={isComplete ? 'text-emerald-700 font-black text-base' : 'text-blue-700 font-black text-base'}>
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

                </CardContent>
                <CardFooter className="p-4 border-t-2 border-[#1a6699] bg-[#2184c7]">
                    <div className="w-full flex items-center justify-between text-xs px-1">
                        <span className="text-white font-black uppercase tracking-tight text-sm">Total Items</span>
                        <div className="flex items-center gap-2">
                            <span className="text-white font-black text-xl">
                                {(bomInfo.bom_items || []).filter(item => (scannedQtyMap[item.item_code] || 0) >= (item.qty || 0)).length} / {(bomInfo.bom_items || []).length}
                            </span>
                            <div className={`h-5 w-5 rounded-full ${(bomInfo.bom_items || []).every(item => (scannedQtyMap[item.item_code] || 0) >= (item.qty || 0)) ? 'bg-emerald-500 shadow-sm' : 'bg-white/20 shadow-inner'}`} />
                        </div>
                    </div>
                </CardFooter>
            </Card>
        </div>
    )
}
