import { useFrappeGetCall } from "frappe-react-sdk"
import { Tile, ProgressBar } from "@carbon/react"
import { Target, ArrowUp } from "@carbon/icons-react"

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
        <Tile className="bg-background/50 p-0">
            <div className="border-b-2 border-primary/10 py-3 px-4">
                <div className="text-sm font-semibold uppercase tracking-widest flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <Target size={16} className="text-purple-500" />
                        Shift Progress
                    </div>
                    <span className="text-xs font-semibold text-purple-500">{percentage}%</span>
                </div>
            </div>
            <div className="p-4">
                <div className="flex items-center justify-between mb-4">
                    <div className="flex flex-col">
                        <span className="text-3xl font-semibold tabular-nums">{count}</span>
                        <span className="text-mini font-bold uppercase opacity-60">Actual Batches</span>
                    </div>
                    <ArrowUp size={32} className="text-primary/20" />
                    <div className="flex flex-col items-end">
                        <span className="text-3xl font-semibold tabular-nums">{target}</span>
                        <span className="text-mini font-bold uppercase opacity-60">Daily Target</span>
                    </div>
                </div>
                <ProgressBar
                    value={percentage}
                    label="Shift progress"
                    hideLabel
                    className="h-6 rounded-none border-2 border-primary/20 bg-primary/5"
                />
            </div>
        </Tile>
    )
}
