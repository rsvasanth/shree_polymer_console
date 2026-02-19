import { useFrappeGetCall } from "frappe-react-sdk"
import { Package, Layers, Activity, ClipboardCheck } from "lucide-react"

export function DashboardStats() {
    const today = new Date().toISOString().split('T')[0]

    // 1. Mixing Today
    const { data: mixingData } = useFrappeGetCall(
        'frappe.client.get_count',
        {
            doctype: 'Console Transaction Log',
            filters: JSON.stringify([
                ['process_type', '=', 'MIXING_PROCESS'],
                ['submission_time', '>=', `${today} 00:00:00`],
                ['status', '=', 'Success']
            ])
        },
        'count-mixing-today',
        { refreshInterval: 30000 }
    )

    // 2. Inspection Today
    const { data: inspectData } = useFrappeGetCall(
        'frappe.client.get_count',
        {
            doctype: 'Console Transaction Log',
            filters: JSON.stringify([
                ['process_type', '=', 'COMPOUND_INSPECTION'],
                ['submission_time', '>=', `${today} 00:00:00`],
                ['status', '=', 'Success']
            ])
        },
        'count-inspect-today',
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
        'frappe.client.get_count',
        {
            doctype: 'Console Stock Cache',
            filters: JSON.stringify([]),
            distinct: true,
            fieldname: 'item_code'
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
            value: itemData?.message || 0,
            icon: Package,
            color: "text-purple-500",
            borderColor: "border-purple-900/30",
            bgColor: "bg-purple-900/10"
        },
        {
            label: "Inspections (Shift)",
            value: inspectData?.message || 0,
            icon: ClipboardCheck,
            color: "text-orange-500",
            borderColor: "border-orange-900/30",
            bgColor: "bg-orange-900/10"
        }
    ]

    return (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {stats.map((stat) => (
                <div
                    key={stat.label}
                    className={`${stat.bgColor} border-4 ${stat.borderColor} p-4 transition-all hover:bg-opacity-20 flex flex-col justify-center relative overflow-hidden`}
                >
                    <stat.icon className={`absolute -right-2 -bottom-2 h-16 w-16 opacity-10 ${stat.color} rotate-12`} />
                    <div className={`text-3xl font-black tabular-nums ${stat.color}`}>
                        {stat.value}
                    </div>
                    <div className="text-[10px] uppercase font-black tracking-tighter opacity-70 mt-1">
                        {stat.label}
                    </div>
                </div>
            ))}
        </div>
    )
}
