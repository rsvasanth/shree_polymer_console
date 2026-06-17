import { useFrappeGetDoc } from "frappe-react-sdk"
import { Activity, ShieldCheck, ShieldAlert, Cpu } from "lucide-react"
import { formatDistanceToNow } from "date-fns"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"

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
        <Card className="bg-background/50">
            <CardHeader className="border-b-2 border-primary/10 py-3">
                <CardTitle className="text-sm font-semibold uppercase tracking-widest flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <Cpu className="h-4 w-4 text-blue-500" />
                        System Health
                    </div>
                    {isOnline ? (
                        <ShieldCheck className="h-4 w-4 text-emerald-500" />
                    ) : (
                        <ShieldAlert className="h-4 w-4 text-rose-500" />
                    )}
                </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-4">
                <div className="flex items-center justify-between">
                    <span className="text-mini font-bold uppercase opacity-60">Connection</span>
                    <span className={`text-xs font-semibold uppercase ${isOnline ? 'text-emerald-500' : 'text-rose-500'}`}>
                        {settings.connection_status || 'Unknown'}
                    </span>
                </div>
                <div className="flex items-center justify-between">
                    <span className="text-mini font-bold uppercase opacity-60">Last Pulse</span>
                    <span className="text-xs font-semibold uppercase tabular-nums">
                        {safeFormatRelative(settings.last_health_check)}
                    </span>
                </div>
                <div className="flex flex-col gap-1 border-t border-primary/5 pt-3">
                    <span className="text-mini font-bold uppercase opacity-60">Engine Status</span>
                    <div className="flex items-center gap-2">
                        <div className={`h-2 w-2 rounded-full ${settings.auto_sync_enabled ? 'bg-emerald-500 animate-pulse' : 'bg-slate-500'}`} />
                        <span className="text-mini font-semibold uppercase truncate">{settings.background_sync_status || 'IDLE'}</span>
                    </div>
                </div>
            </CardContent>
        </Card>
    )
}
