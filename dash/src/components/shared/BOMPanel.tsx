import * as React from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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

            <Card className="flex-1 flex flex-col min-h-0 bg-muted/30 border-none shadow-none">
                <CardHeader className="py-3 px-4 flex flex-col gap-1 border-b bg-background/50 rounded-t-lg">
                    <div className="flex items-center justify-between">
                        <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2">
                            <Package className="h-3.5 w-3.5 text-blue-500" />
                            BOM Requirements
                        </CardTitle>
                        <Badge variant="secondary" className="text-[9px] h-4">
                            {bomInfo.bom?.name}
                        </Badge>
                    </div>
                    <div className="text-sm font-semibold text-primary truncate">
                        {bomInfo.bom?.item_name || bomInfo.bom?.item}
                    </div>
                </CardHeader>
                <CardContent className="flex-1 overflow-y-auto p-3 space-y-2">
                    {bomInfo.bom_items?.map((item) => {
                        const scannedQty = scannedQtyMap[item.item_code] || 0
                        const itemQty = item.qty || 0
                        const isComplete = scannedQty >= itemQty
                        const progress = itemQty > 0 ? Math.min((scannedQty / itemQty) * 100, 100) : 0

                        return (
                            <div
                                key={item.item_code}
                                className={`p-2.5 border rounded-lg space-y-2 transition-all ${isComplete ? 'bg-green-500/5 border-green-500/20' : 'bg-background border-border/50 shadow-sm'}`}
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex-1 min-w-0">
                                        <div className="font-bold text-[11px] truncate leading-tight">
                                            {item.item_name || item.item_code}
                                        </div>
                                        <div className="text-[10px] text-muted-foreground font-mono">
                                            {item.item_code}
                                        </div>
                                    </div>
                                    {isComplete ? (
                                        <Badge variant="outline" className="h-5 px-1.5 py-0 text-[9px] border-green-500 text-green-600 bg-green-50 flex items-center gap-1 shrink-0">
                                            <CheckCircle2 className="h-2.5 w-2.5" />
                                            COMPLETE
                                        </Badge>
                                    ) : (
                                        <div className="flex flex-col items-end gap-1 shrink-0">
                                            <Badge
                                                variant={item.available_qty && item.available_qty >= item.qty ? "outline" : "destructive"}
                                                className={`h-5 px-1.5 py-0 text-[9px] flex items-center gap-1 ${item.available_qty && item.available_qty >= item.qty ? 'border-blue-500 text-blue-600 bg-blue-50' : ''}`}
                                            >
                                                <Package className="h-2.5 w-2.5" />
                                                Stock: {item.available_qty?.toFixed(2) || '0.00'}
                                            </Badge>
                                            {(!item.available_qty || item.available_qty < item.qty) && (
                                                <span className="text-[8px] font-bold text-destructive uppercase tracking-tighter animate-pulse">Insufficient</span>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-1.5">
                                    <div className="flex justify-between text-[10px] items-baseline">
                                        <span className="text-muted-foreground">Target: <span className="text-foreground font-medium">{itemQty.toFixed(3)} {item.uom}</span></span>
                                        <span className={isComplete ? 'text-green-600 font-bold' : 'text-primary font-bold'}>
                                            {scannedQty.toFixed(3)}
                                        </span>
                                    </div>
                                    <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                                        <div
                                            className={`h-full rounded-full transition-all duration-700 ${isComplete ? 'bg-green-500' : 'bg-blue-500'}`}
                                            style={{ width: `${progress}%` }}
                                        />
                                    </div>
                                </div>
                            </div>
                        )
                    })}

                    <div className="pt-2 sticky bottom-0 bg-transparent">
                        <div className="flex items-center justify-between text-[11px] p-2 bg-background border rounded-lg shadow-sm">
                            <span className="text-muted-foreground font-semibold uppercase tracking-tighter">Total Items</span>
                            <div className="flex items-center gap-2">
                                <span className="text-primary font-bold">
                                    {(bomInfo.bom_items || []).filter(item => (scannedQtyMap[item.item_code] || 0) >= (item.qty || 0)).length} / {(bomInfo.bom_items || []).length}
                                </span>
                                <Badge variant={(bomInfo.bom_items || []).every(item => (scannedQtyMap[item.item_code] || 0) >= (item.qty || 0)) ? 'default' : 'secondary'} className="h-2 w-2 rounded-full p-0" />
                            </div>
                        </div>
                    </div>
                </CardContent>
            </Card>
        </div>
    )
}
