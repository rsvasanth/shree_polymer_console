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

export function BOMPanel({ bomInfo, scannedItems }: BOMPanelProps) {
    if (!bomInfo) {
        return (
            <Card className="h-full">
                <CardHeader>
                    <CardTitle className="text-lg flex items-center gap-2">
                        <Package className="h-5 w-5" />
                        BOM Requirements
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="text-sm text-muted-foreground text-center py-8">
                        Select a produced item to view BOM requirements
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
        <Card className="h-full">
            <CardHeader className="py-2 px-4 border-b">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                    <Package className="h-4 w-4 text-blue-500" />
                    BOM Requirements
                </CardTitle>
                <div className="text-[10px] text-muted-foreground truncate">
                    {bomInfo.bom?.item_name || bomInfo.bom?.name || 'Loading...'}
                </div>
            </CardHeader>
            <CardContent className="space-y-2 p-3 overflow-y-auto max-h-[calc(100vh-200px)]">
                {bomInfo.bom_items?.map((item) => {
                    const scannedQty = scannedQtyMap[item.item_code] || 0
                    const itemQty = item.qty || 0
                    const isComplete = scannedQty >= itemQty
                    const progress = itemQty > 0 ? Math.min((scannedQty / itemQty) * 100, 100) : 0

                    return (
                        <div
                            key={item.item_code}
                            className="p-2 border rounded-md space-y-1 bg-muted/20"
                        >
                            <div className="flex items-start justify-between gap-1">
                                <div className="flex-1 min-w-0">
                                    <div className="font-semibold text-[11px] truncate leading-tight">
                                        {item.item_name || item.item_code}
                                    </div>
                                    <div className="text-[9px] text-muted-foreground truncate">
                                        {item.item_code}
                                    </div>
                                </div>
                                {isComplete ? (
                                    <CheckCircle2 className="h-4 w-4 text-green-500 flex-shrink-0" />
                                ) : (
                                    <Circle className="h-4 w-4 text-muted-foreground/50 flex-shrink-0" />
                                )}
                            </div>

                            <div className="space-y-1">
                                <div className="flex justify-between text-[10px]">
                                    <span className="text-muted-foreground">Req: {itemQty.toFixed(3)}</span>
                                    <span className={isComplete ? 'text-green-500 font-bold' : 'text-blue-400 font-medium'}>
                                        Scan: {scannedQty.toFixed(3)}
                                    </span>
                                </div>
                                <div className="w-full bg-muted rounded-full h-1">
                                    <div
                                        className={`h-1 rounded-full transition-all duration-500 ${isComplete ? 'bg-green-500' : 'bg-blue-500'}`}
                                        style={{ width: `${progress}%` }}
                                    />
                                </div>
                            </div>
                        </div>
                    )
                })}

                <div className="pt-2 border-t mt-1">
                    <div className="flex items-center justify-between text-[11px]">
                        <span className="text-muted-foreground font-medium">Progress</span>
                        <Badge variant={(bomInfo.bom_items || []).every(item => (scannedQtyMap[item.item_code] || 0) >= (item.qty || 0)) ? 'default' : 'outline'} className="h-4 text-[9px] px-1">
                            {(bomInfo.bom_items || []).filter(item => (scannedQtyMap[item.item_code] || 0) >= (item.qty || 0)).length} / {(bomInfo.bom_items || []).length}
                        </Badge>
                    </div>
                </div>
            </CardContent>
        </Card>
    )
}
