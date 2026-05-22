import { useFrappeGetCall } from "frappe-react-sdk"
import { AlertTriangle, Package2 } from "lucide-react"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"

export function MaterialWatch() {
    const { data, isLoading } = useFrappeGetCall(
        'frappe.client.get_list',
        {
            doctype: 'Console Stock Cache',
            filters: JSON.stringify([['available_qty', '<', 10]]),
            fields: JSON.stringify(['item_code', 'item_name', 'available_qty', 'stock_uom']),
            limit: 5,
            order_by: 'available_qty asc'
        },
        'material-watch',
        { refreshInterval: 60000 }
    )

    const items = data?.message || []

    return (
        <Card className="border-4 border-rose-900/20 bg-background/50 rounded-none shadow-none">
            <CardHeader className="border-b-2 border-rose-900/10 py-3">
                <CardTitle className="text-sm font-semibold uppercase tracking-widest flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-rose-500" />
                    Material Watch
                </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
                {isLoading && !items.length ? (
                    <div className="p-4 text-xs animate-pulse">Checking inventory...</div>
                ) : items.length === 0 ? (
                    <div className="p-8 text-center text-xs text-muted-foreground uppercase font-bold">Stock levels optimal</div>
                ) : (
                    <div className="flex flex-col">
                        {items.map((item: any) => (
                            <div key={item.item_code} className="p-3 border-b border-rose-900/5 flex items-center justify-between">
                                <div className="flex items-center gap-3 truncate mr-2">
                                    <Package2 className="h-3.5 w-3.5 opacity-40 shrink-0" />
                                    <div className="flex flex-col truncate">
                                        <span className="text-mini font-semibold uppercase truncate">{item.item_name || item.item_code}</span>
                                        <span className="text-tiny font-bold opacity-50 uppercase">{item.item_code}</span>
                                    </div>
                                </div>
                                <div className="flex flex-col items-end shrink-0">
                                    <span className="text-sm font-semibold text-rose-500 tabular-nums">{item.available_qty}</span>
                                    <span className="text-[8px] font-bold uppercase opacity-60">{item.stock_uom}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </CardContent>
        </Card>
    )
}
