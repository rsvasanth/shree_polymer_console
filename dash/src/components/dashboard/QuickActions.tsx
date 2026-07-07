import { Play, Search, Logout } from "@carbon/icons-react"
import { Button } from "@carbon/react"

interface QuickActionsProps {
    onNavigate: (page: any, processCode?: string) => void
}

export function QuickActions({ onNavigate }: QuickActionsProps) {
    const actions = [
        {
            label: "Start Mixing",
            Icon: Play,
            color: "bg-emerald-600 hover:bg-emerald-700",
            onClick: () => onNavigate('process', 'MIXING_PROCESS')
        },
        {
            label: "Stock Inquiry",
            Icon: Search,
            color: "bg-purple-600 hover:bg-purple-700",
            onClick: () => onNavigate('stock')
        },
        {
            label: "Exit Console",
            Icon: Logout,
            color: "bg-slate-700 hover:bg-slate-800",
            onClick: () => window.location.href = '/'
        }
    ]

    return (
        <div className="grid grid-cols-2 gap-4">
            {actions.map((action) => (
                <Button
                    key={action.label}
                    kind="secondary"
                    size="sm"
                    onClick={action.onClick}
                    className={`${action.color} h-24 flex flex-col items-center justify-center gap-2 rounded-none border-4 border-white/10 text-white transition-all hover:scale-[1.02] shadow-none`}
                >
                    <action.Icon size={24} />
                    <span className="font-semibold uppercase tracking-tighter text-xs">{action.label}</span>
                </Button>
            ))}
        </div>
    )
}
