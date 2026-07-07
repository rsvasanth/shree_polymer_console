import { useFrappeGetCall } from "frappe-react-sdk"
import { Warning, Package } from "@carbon/icons-react"
import { Tile } from "@carbon/react"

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
        <Tile className="border-4 border-rose-900/20 bg-background/50 rounded-none shadow-none p-0">
            <div className="border-b-2 border-rose-900/10 py-3 px-4">
                <div className="text-sm font-semibold uppercase tracking-widest flex items-center gap-2">
                    <Warning size={16} className="text-rose-500" />
                    Material Watch
                </div>
            </div>
            <div className="p-0">
                {isLoading && !items.length ? (
                    <div className="p-4 text-xs animate-pulse">Checking inventory...</div>
                ) : items.length === 0 ? (
                    <div className="p-8 text-center text-xs text-muted-foreground uppercase font-bold">Stock levels optimal</div>
                ) : (
                    <div className="flex flex-col">
                        {items.map((item: any) => (
                            <div key={item.item_code} className="p-3 border-b border-rose-900/5 flex items-center justify-between">
                                <div className="flex items-center gap-3 truncate mr-2">
                                    <Package size={14} className="opacity-40 shrink-0" />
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
            </div>
        </Tile>
    )
}
