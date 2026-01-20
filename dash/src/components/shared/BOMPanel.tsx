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
            <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                    <Package className="h-5 w-5" />
                    BOM Requirements
                </CardTitle>
                <div className="text-sm text-muted-foreground">
                    {bomInfo.bom.item_name}
                </div>
            </CardHeader>
            <CardContent className="space-y-3">
                {bomInfo.bom_items.map((item) => {
                    const scannedQty = scannedQtyMap[item.item_code] || 0
                    const isComplete = scannedQty >= item.qty
                    const progress = Math.min((scannedQty / item.qty) * 100, 100)

                    return (
                        <div
                            key={item.item_code}
                            className="p-3 border rounded-lg space-y-2"
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex-1 min-w-0">
                                    <div className="font-medium text-sm truncate">
                                        {item.item_name}
                                    </div>
                                    <div className="text-xs text-muted-foreground">
                                        {item.item_code}
                                    </div>
                                </div>
                                {isComplete ? (
                                    <CheckCircle2 className="h-5 w-5 text-green-600 flex-shrink-0" />
                                ) : (
                                    <Circle className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                                )}
                            </div>

                            <div className="space-y-1">
                                <div className="flex justify-between text-xs">
                                    <span>Required: {item.qty.toFixed(3)} {item.uom}</span>
                                    <span className={isComplete ? 'text-green-600 font-medium' : 'text-muted-foreground'}>
                                        Scanned: {scannedQty.toFixed(3)} {item.uom}
                                    </span>
                                </div>
                                <div className="w-full bg-muted rounded-full h-1.5">
                                    <div
                                        className={`h-1.5 rounded-full transition-all ${isComplete ? 'bg-green-600' : 'bg-blue-600'
                                            }`}
                                        style={{ width: `${progress}%` }}
                                    />
                                </div>
                            </div>

                            {item.available_qty !== undefined && (
                                <div className="text-xs text-muted-foreground">
                                    Available: {item.available_qty.toFixed(3)} {item.uom}
                                </div>
                            )}
                        </div>
                    )
                })}

                <div className="pt-3 border-t">
                    <div className="flex items-center justify-between text-sm">
                        <span className="text-muted-foreground">Progress</span>
                        <Badge variant={bomInfo.bom_items.every(item => (scannedQtyMap[item.item_code] || 0) >= item.qty) ? 'default' : 'outline'}>
                            {bomInfo.bom_items.filter(item => (scannedQtyMap[item.item_code] || 0) >= item.qty).length} / {bomInfo.bom_items.length}
                        </Badge>
                    </div>
                </div>
            </CardContent>
        </Card>
    )
}
