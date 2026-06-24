import { useFrappeGetCall } from "frappe-react-sdk"
import { Package, Layers, Activity, ClipboardCheck } from "lucide-react"

export function DashboardStats() {
    const today = new Date().toISOString().split('T')[0]

    // 1. Mixing Today
    const { data: mixingData } = useFrappeGetCall(
        'frappe.client.get_count',
        {
            doctype: 'Console Transaction Log',
            // NOTE: filter column is `process_code` on Console Transaction Log
            // (not `process_type`). Wrong column → frappe.DataError → HTTP 417.
            filters: JSON.stringify([
                ['process_code', '=', 'MIXING_PROCESS'],
                ['submission_time', '>=', `${today} 00:00:00`],
                ['status', '=', 'Success']
            ])
        },
        'count-mixing-today',
        { refreshInterval: 30000 }
    )


    // 3. Unique Batches (Cache)
    const { data: batchData } = useFrappeGetCall(
        'frappe.client.get_count',
        {
            doctype: 'Console Stock Cache',
            filters: JSON.stringify([])
        },
        'count-total-batches',
        { refreshInterval: 60000 }
    )

    // 4. Unique Items (Cache)
    const { data: itemData } = useFrappeGetCall(
        'frappe.client.get_list',
        {
            doctype: 'Console Stock Cache',
            filters: JSON.stringify([]),
            fields: JSON.stringify(['item_code']),
            distinct: 1,
            limit: 10000
        },
        'count-unique-items',
        { refreshInterval: 60000 }
    )

    const stats = [
        {
            label: "Today's Mixing",
            value: mixingData?.message || 0,
            icon: Activity,
            color: "text-emerald-500",
            borderColor: "border-emerald-900/30",
            bgColor: "bg-emerald-900/10"
        },
        {
            label: "Batches in Cache",
            value: batchData?.message || 0,
            icon: Layers,
            color: "text-blue-500",
            borderColor: "border-blue-900/30",
            bgColor: "bg-blue-900/10"
        },
        {
            label: "Active Items",
            value: Array.isArray(itemData?.message) ? itemData.message.length : 0,
            icon: Package,
            color: "text-purple-500",
            borderColor: "border-purple-900/30",
            bgColor: "bg-purple-900/10"
        },
    ]

    return (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {stats.map((stat) => (
                <div
                    key={stat.label}
                    className={`${stat.bgColor} border-4 ${stat.borderColor} p-4 transition-all hover:bg-opacity-20 flex flex-col justify-center relative overflow-hidden`}
                >
                    <stat.icon className={`absolute -right-2 -bottom-2 h-16 w-16 opacity-10 ${stat.color} rotate-12`} />
                    <div className={`text-3xl font-semibold tabular-nums ${stat.color}`}>
                        {stat.value}
                    </div>
                    <div className="text-mini uppercase font-semibold tracking-tighter opacity-70 mt-1">
                        {stat.label}
                    </div>
                </div>
            ))}
        </div>
    )
}
