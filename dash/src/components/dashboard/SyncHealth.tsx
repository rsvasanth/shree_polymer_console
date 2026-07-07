import { useFrappeGetDoc } from "frappe-react-sdk"
import { Chip } from "@carbon/icons-react"
import { Tile, Tag, Stack } from "@carbon/react"
import { formatDistanceToNow } from "date-fns"

// Guard: a malformed last_health_check (e.g. "0000-00-00 00:00:00" from MySQL,
// or an unset/invalid value) would throw `RangeError: Invalid time value`
// inside date-fns and crash the page that mounts this card.
const safeFormatRelative = (value?: string | null) => {
    if (!value) return 'N/A'
    const d = new Date(value)
    if (isNaN(d.getTime())) return 'N/A'
    return formatDistanceToNow(d, { addSuffix: true })
}

export function SyncHealth() {
    const { data, isLoading } = useFrappeGetDoc('Console Device Settings', 'Console Device Settings')

    const settings = data || {}
    const isOnline = settings.connection_status === 'Online'

    return (
        <Tile>
            <Stack gap={5}>
                <div className="spp-row spp-row--between">
                    <div className="spp-row">
                        <Chip size={16} />
                        <span className="spp-section-title">System Health</span>
                    </div>
                    <Tag type={isOnline ? 'green' : 'red'}>
                        {settings.connection_status || 'Unknown'}
                    </Tag>
                </div>

                <Stack gap={3}>
                    <div className="spp-row spp-row--between">
                        <span className="spp-kv__label">Connection</span>
                        <span className="spp-kv__value">
                            {settings.connection_status || 'Unknown'}
                        </span>
                    </div>

                    <div className="spp-row spp-row--between">
                        <span className="spp-kv__label">Last Pulse</span>
                        <span className="spp-kv__value">
                            {safeFormatRelative(settings.last_health_check)}
                        </span>
                    </div>

                    <div className="spp-row spp-row--between">
                        <span className="spp-kv__label">Engine Status</span>
                        <Tag type={settings.auto_sync_enabled ? 'green' : 'gray'}>
                            {settings.background_sync_status || 'IDLE'}
                        </Tag>
                    </div>
                </Stack>
            </Stack>
        </Tile>
    )
}
