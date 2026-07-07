import { Play, Search, Logout } from "@carbon/icons-react"
import { ClickableTile, Stack } from "@carbon/react"

interface QuickActionsProps {
    onNavigate: (page: any, processCode?: string) => void
}

export function QuickActions({ onNavigate }: QuickActionsProps) {
    const actions = [
        {
            label: "Start Mixing",
            Icon: Play,
            onClick: () => onNavigate('process', 'MIXING_PROCESS')
        },
        {
            label: "Stock Inquiry",
            Icon: Search,
            onClick: () => onNavigate('stock')
        },
        {
            label: "Exit Console",
            Icon: Logout,
            onClick: () => window.location.href = '/'
        }
    ]

    return (
        <div className="spp-field-row spp-field-row--3">
            {actions.map((action) => (
                <ClickableTile key={action.label} onClick={action.onClick}>
                    <Stack gap={3}>
                        <action.Icon size={20} />
                        <span className="spp-kv__value">{action.label}</span>
                    </Stack>
                </ClickableTile>
            ))}
        </div>
    )
}
