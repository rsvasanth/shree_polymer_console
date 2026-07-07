import { useFrappeGetCall } from "frappe-react-sdk"
import { Activity, Notification } from "@carbon/icons-react"
import {
    Tile,
    Tag,
    Stack,
    InlineLoading,
    StructuredListWrapper,
    StructuredListBody,
    StructuredListRow,
    StructuredListCell,
} from "@carbon/react"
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

    const statusTagType = (status: string): "green" | "red" | "warm-gray" => {
        if (status === 'Success') return 'green'
        if (status === 'Failed') return 'red'
        return 'warm-gray'
    }

    return (
        <Tile>
            <Stack gap={4}>
                <div className="spp-row">
                    <Activity size={16} />
                    <span className="spp-section-title">Live Activity Pulse</span>
                </div>

                {isLoading && !logs.length ? (
                    <InlineLoading description="Syncing pulse..." />
                ) : error ? (
                    <EmptyState
                        icon={Notification}
                        title="Activity feed unavailable"
                        description="The transaction log could not be queried. Check console for details."
                    />
                ) : logs.length === 0 ? (
                    <EmptyState icon={Notification} title="No recent activities" />
                ) : (
                    <StructuredListWrapper>
                        <StructuredListBody>
                            {logs.map((log: any) => (
                                <StructuredListRow key={log.name}>
                                    <StructuredListCell>
                                        <Tag type={statusTagType(log.status)} size="sm">
                                            {log.status}
                                        </Tag>
                                    </StructuredListCell>
                                    <StructuredListCell>
                                        <Stack gap={1}>
                                            <span className="spp-kv__value">
                                                {(log.process_code || '').replace(/_/g, ' ')}
                                            </span>
                                            <span className="spp-text-secondary">
                                                REF: {log.reference_id}
                                            </span>
                                        </Stack>
                                    </StructuredListCell>
                                    <StructuredListCell>
                                        <span className="spp-text-secondary">
                                            {safeFormatRelative(log.submission_time)}
                                        </span>
                                    </StructuredListCell>
                                </StructuredListRow>
                            ))}
                        </StructuredListBody>
                    </StructuredListWrapper>
                )}
            </Stack>
        </Tile>
    )
}
