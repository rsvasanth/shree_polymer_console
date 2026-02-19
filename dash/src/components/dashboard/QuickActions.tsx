import { Play, ClipboardCheck, Search, LogOut } from "lucide-react"
import { Button } from "@/components/ui/button"

interface QuickActionsProps {
    onNavigate: (page: any, processCode?: string) => void
}

export function QuickActions({ onNavigate }: QuickActionsProps) {
    const actions = [
        {
            label: "Start Mixing",
            icon: Play,
            color: "bg-emerald-600 hover:bg-emerald-700",
            onClick: () => onNavigate('process', 'MIXING_PROCESS')
        },
        {
            label: "Inspect Batch",
            icon: ClipboardCheck,
            color: "bg-blue-600 hover:bg-blue-700",
            onClick: () => onNavigate('process', 'COMPOUND_INSPECTION')
        },
        {
            label: "Stock Inquiry",
            icon: Search,
            color: "bg-purple-600 hover:bg-purple-700",
            onClick: () => onNavigate('settings') // For now, cache is in settings
        },
        {
            label: "Exit Console",
            icon: LogOut,
            color: "bg-slate-700 hover:bg-slate-800",
            onClick: () => window.location.href = '/'
        }
    ]

    return (
        <div className="grid grid-cols-2 gap-4">
            {actions.map((action) => (
                <Button
                    key={action.label}
                    onClick={action.onClick}
                    className={`${action.color} h-24 flex flex-col items-center justify-center gap-2 rounded-none border-4 border-white/10 text-white transition-all hover:scale-[1.02] shadow-none`}
                >
                    <action.icon className="h-6 w-6" />
                    <span className="font-black uppercase tracking-tighter text-xs">{action.label}</span>
                </Button>
            ))}
        </div>
    )
}
