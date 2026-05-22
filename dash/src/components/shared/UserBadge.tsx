import { useFrappeAuth, useFrappeGetDoc } from "frappe-react-sdk"
import { User, ShieldCheck, ShieldAlert } from "lucide-react"

export function UserBadge() {
    const { currentUser } = useFrappeAuth()
    const { data: settings } = useFrappeGetDoc('Console Device Settings', 'Console Device Settings')

    if (!currentUser) return null

    const user = typeof currentUser === 'string'
        ? { email: currentUser, full_name: currentUser }
        : currentUser as any

    const userName = user.full_name || user.email || 'Operator'
    const isOnline = settings?.connection_status === 'Online'

    return (
        <div className="flex items-center gap-3 pl-4 border-l-2 border-primary/10">
            <div className="flex flex-col items-end">
                <span className="text-mini font-semibold uppercase tracking-tighter opacity-60">Session Active</span>
                <span className="text-xs font-semibold uppercase tracking-tight truncate max-w-[120px]">
                    {userName}
                </span>
            </div>

            <div className={`flex items-center gap-1.5 px-2 py-1 border-2 ${isOnline ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-rose-500/50 bg-rose-500/10'} rounded-none`}>
                {isOnline ? (
                    <ShieldCheck className="h-3 w-3 text-emerald-500" />
                ) : (
                    <ShieldAlert className="h-3 w-3 text-rose-500" />
                )}
                <span className={`text-mini font-semibold uppercase ${isOnline ? 'text-emerald-500' : 'text-rose-500'}`}>
                    ERP
                </span>
            </div>
        </div>
    )
}
