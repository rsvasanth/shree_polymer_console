import { useFrappeGetDoc } from "frappe-react-sdk"
import { Activity, ShieldCheck, ShieldAlert, Cpu } from "lucide-react"
import { formatDistanceToNow } from "date-fns"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"

export function SyncHealth() {
    const { data, isLoading } = useFrappeGetDoc('Console Device Settings', 'Console Device Settings')

    const settings = data || {}
    const isOnline = settings.connection_status === 'Online'

    return (
        <Card className="border-4 border-primary/20 bg-background/50 rounded-none shadow-none">
            <CardHeader className="border-b-2 border-primary/10 py-3">
                <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center justify-between">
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
                    <span className="text-[10px] font-bold uppercase opacity-60">Connection</span>
                    <span className={`text-xs font-black uppercase ${isOnline ? 'text-emerald-500' : 'text-rose-500'}`}>
                        {settings.connection_status || 'Unknown'}
                    </span>
                </div>
                <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase opacity-60">Last Pulse</span>
                    <span className="text-xs font-black uppercase tabular-nums">
                        {settings.last_health_check ? formatDistanceToNow(new Date(settings.last_health_check), { addSuffix: true }) : 'N/A'}
                    </span>
                </div>
                <div className="flex flex-col gap-1 border-t border-primary/5 pt-3">
                    <span className="text-[10px] font-bold uppercase opacity-60">Engine Status</span>
                    <div className="flex items-center gap-2">
                        <div className={`h-2 w-2 rounded-full ${settings.auto_sync_enabled ? 'bg-emerald-500 animate-pulse' : 'bg-slate-500'}`} />
                        <span className="text-[10px] font-black uppercase truncate">{settings.background_sync_status || 'IDLE'}</span>
                    </div>
                </div>
            </CardContent>
        </Card>
    )
}
