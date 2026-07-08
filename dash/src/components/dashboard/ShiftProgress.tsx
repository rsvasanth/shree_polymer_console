import { useFrappeGetCall } from "frappe-react-sdk"
import { Tile, ProgressBar, Stack, Tag } from "@carbon/react"
import { Target } from "@carbon/icons-react"

export function ShiftProgress() {
    const today = new Date().toISOString().split('T')[0]

    const { data } = useFrappeGetCall(
        'frappe.client.get_count',
        {
            doctype: 'Console Transaction Log',
            filters: JSON.stringify([
                ['submission_time', '>=', `${today} 00:00:00`],
                ['status', '=', 'Success']
            ])
        }
    )

    const count = data?.message || 0
    const target = 100 // Demo target
    const percentage = Math.min(Math.round((count / target) * 100), 100)

    return (
        <Tile>
            <Stack gap={5}>
                <div className="spp-row spp-row--between">
                    <div className="spp-row">
                        <Target size={16} />
                        <span className="spp-section-title">Shift Progress</span>
                    </div>
                    <Tag type="blue">{percentage}%</Tag>
                </div>

                <div className="spp-row spp-row--between">
                    <Stack gap={1}>
                        <span className="spp-section-title">{count}</span>
                        <span className="spp-kv__label">Actual Batches</span>
                    </Stack>
                    <Stack gap={1}>
                        <span className="spp-section-title">{target}</span>
                        <span className="spp-kv__label">Daily Target</span>
                    </Stack>
                </div>

                <ProgressBar
                    value={percentage}
                    label="Shift progress"
                    hideLabel
                />
            </Stack>
        </Tile>
    )
}
