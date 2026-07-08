import { useFrappeGetCall } from "frappe-react-sdk"
import { Package, Layers, Activity } from "@carbon/icons-react"
import { Grid, Column, Tile, Stack } from "@carbon/react"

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
            Icon: Activity,
        },
        {
            label: "Batches in Cache",
            value: batchData?.message || 0,
            Icon: Layers,
        },
        {
            label: "Active Items",
            value: Array.isArray(itemData?.message) ? itemData.message.length : 0,
            Icon: Package,
        },
    ]

    return (
        <Grid>
            {stats.map((stat) => (
                <Column key={stat.label} sm={4} md={3} lg={5}>
                    <Tile>
                        <Stack gap={3}>
                            <span className="spp-section-title">{stat.value}</span>
                            <div className="spp-kv">
                                <stat.Icon size={16} />
                                <span className="spp-kv__label">{stat.label}</span>
                            </div>
                        </Stack>
                    </Tile>
                </Column>
            ))}
        </Grid>
    )
}
