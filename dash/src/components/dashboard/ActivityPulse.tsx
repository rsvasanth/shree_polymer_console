import { useFrappeGetCall } from "frappe-react-sdk"
import { CheckCircle2, XCircle, Clock, Activity } from "lucide-react"
import { formatDistanceToNow } from "date-fns"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"

export function ActivityPulse() {
    const { data, isLoading } = useFrappeGetCall(
        'frappe.client.get_list',
        {
            doctype: 'Console Transaction Log',
            fields: JSON.stringify(['name', 'process_type', 'reference_id', 'status', 'submission_time']),
            order_by: 'submission_time desc',
            limit: 10
        },
        'activity-pulse',
        { revalidateOnFocus: true, refreshInterval: 15000 }
    )

    const logs = data?.message || []

    return (
        <Card className="flex-1 flex flex-col border-4 border-primary/20 bg-background/50 rounded-none shadow-none">
            <CardHeader className="border-b-2 border-primary/10 py-3">
                <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center gap-2">
                    <Activity className="h-4 w-4 text-emerald-500" />
                    Live Activity Pulse
                </CardTitle>
            </CardHeader>
            <CardContent className="p-0 flex-1 overflow-auto custom-scrollbar">
                {isLoading && !logs.length ? (
                    <div className="p-4 text-xs animate-pulse">Syncing pulse...</div>
                ) : logs.length === 0 ? (
                    <div className="p-8 text-center text-xs text-muted-foreground uppercase font-bold">No recent activities</div>
                ) : (
                    <div className="flex flex-col">
                        {logs.map((log: any, idx: number) => (
                            <div
                                key={log.name}
                                className={`p-3 border-b border-primary/5 flex items-start gap-3 transition-colors hover:bg-primary/5 ${idx === 0 ? 'bg-primary/5' : ''}`}
                            >
                                <div className="mt-1">
                                    {log.status === 'Success' ? (
                                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                                    ) : log.status === 'Failed' ? (
                                        <XCircle className="h-4 w-4 text-rose-500" />
                                    ) : (
                                        <Clock className="h-4 w-4 text-amber-500" />
                                    )}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex justify-between items-start">
                                        <span className="text-xs font-black uppercase truncate">{log.process_type.replace('_', ' ')}</span>
                                        <span className="text-[10px] font-bold opacity-60 tabular-nums whitespace-nowrap ml-2">
                                            {formatDistanceToNow(new Date(log.submission_time), { addSuffix: true })}
                                        </span>
                                    </div>
                                    <div className="text-[10px] font-bold opacity-80 truncate uppercase tracking-tight">
                                        REF: {log.reference_id}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </CardContent>
        </Card>
    )
}
