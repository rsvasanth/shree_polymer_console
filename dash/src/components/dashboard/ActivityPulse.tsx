import { useFrappeGetCall } from "frappe-react-sdk"
import { CheckmarkFilled, Misuse, Time, Activity, Notification } from "@carbon/icons-react"
import { Tile } from "@carbon/react"
import { formatDistanceToNow } from "date-fns"
import { EmptyState } from "@/components/shared/EmptyState"

export function ActivityPulse() {
    const { data, isLoading, error } = useFrappeGetCall(
        'frappe.client.get_list',
        {
            doctype: 'Console Transaction Log',
            // NOTE: field is `process_code` on Console Transaction Log (not `process_type`).
            // Querying an unknown field triggers frappe.DataError -> HTTP 417 in Frappe 15.
            fields: JSON.stringify(['name', 'process_code', 'reference_id', 'status', 'submission_time']),
            order_by: 'submission_time desc',
            limit: 10
        },
        'activity-pulse',
        { revalidateOnFocus: true, refreshInterval: 15000 }
    )

    const logs = data?.message || []

    // Guard: a malformed log row (missing submission_time) would throw
    // `RangeError: Invalid time value` inside date-fns and crash the dashboard.
    const safeFormatRelative = (value?: string | null) => {
        if (!value) return ''
        const d = new Date(value)
        if (isNaN(d.getTime())) return ''
        return formatDistanceToNow(d, { addSuffix: true })
    }

    return (
        <Tile className="flex-1 flex flex-col bg-background/50 p-0">
            <div className="border-b-2 border-primary/10 py-3 px-4">
                <div className="text-sm font-semibold uppercase tracking-widest flex items-center gap-2">
                    <Activity size={16} className="text-emerald-500" />
                    Live Activity Pulse
                </div>
            </div>
            <div className="p-0 flex-1 overflow-auto custom-scrollbar">
                {isLoading && !logs.length ? (
                    <div className="p-4 text-xs animate-pulse">Syncing pulse...</div>
                ) : error ? (
                    <EmptyState
                        icon={Notification}
                        title="Activity feed unavailable"
                        description="The transaction log could not be queried. Check console for details."
                    />
                ) : logs.length === 0 ? (
                    <EmptyState icon={Notification} title="No recent activities" />
                ) : (
                    <div className="flex flex-col">
                        {logs.map((log: any, idx: number) => (
                            <div
                                key={log.name}
                                className={`p-3 border-b border-primary/5 flex items-start gap-3 transition-colors hover:bg-primary/5 ${idx === 0 ? 'bg-primary/5' : ''}`}
                            >
                                <div className="mt-1">
                                    {log.status === 'Success' ? (
                                        <CheckmarkFilled size={16} className="text-emerald-500" />
                                    ) : log.status === 'Failed' ? (
                                        <Misuse size={16} className="text-rose-500" />
                                    ) : (
                                        <Time size={16} className="text-amber-500" />
                                    )}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex justify-between items-start">
                                        <span className="text-xs font-semibold uppercase truncate">
                                            {(log.process_code || '').replace(/_/g, ' ')}
                                        </span>
                                        <span className="text-mini font-bold opacity-60 tabular-nums whitespace-nowrap ml-2">
                                            {safeFormatRelative(log.submission_time)}
                                        </span>
                                    </div>
                                    <div className="text-mini font-bold opacity-80 truncate uppercase tracking-tight">
                                        REF: {log.reference_id}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </Tile>
    )
}
