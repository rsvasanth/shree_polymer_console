import { Scissors } from 'lucide-react'
import { Tag } from '@carbon/react'
import { Scale, Timer, Checkmark, Construction } from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

// Scissors is not in @carbon/icons-react; use Construction as the screen icon
// (already the placeholder icon on this stub screen)

export function DeflashingEntry({ onCancel }: ProcessComponentProps) {
    const today = format(new Date(), 'yyyy-MM-dd')
    const now = format(new Date(), 'HH:mm')

    return (
        <ProcessScreen
            icon={Scissors}
            title="Deflashing Workflow"
            subtitle="Flash Removal — Finishing Stage"
            date={today}
            time={now}
            onCancel={onCancel}
        >
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6">
                <div className="relative">
                    <div className="absolute inset-0 bg-blue-500/10 blur-3xl rounded-full scale-150 animate-pulse" />
                    <div className="relative h-40 w-40 rounded-sm bg-card border flex items-center justify-center">
                        <Construction size={80} className="text-muted-foreground/30" />
                        <Tag type="blue" className="absolute -bottom-3 -left-3 font-semibold uppercase tracking-widest">
                            Under Construction
                        </Tag>
                    </div>
                </div>

                <div className="max-w-md space-y-4">
                    <h3 className="text-3xl font-semibold uppercase tracking-tighter text-foreground leading-none">
                        Deflashing Ops <span className="text-blue-600">Pending</span>
                    </h3>
                    <p className="text-sm font-medium text-muted-foreground leading-relaxed">
                        This module orchestrates finished part flash removal. Design is mapped to legacy <span className="text-blue-600 font-bold">receive_deflashing_entry</span>.
                    </p>

                    <div className="grid grid-cols-2 gap-2 text-mini font-bold uppercase text-left mt-6">
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Entry Reference</span>
                            <span className="text-blue-600">Deflash Despatch No. (DD)</span>
                        </div>
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Inventory Sync</span>
                            <span className="text-blue-600">Multi-Lot Receipt Scan</span>
                        </div>
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Reporting</span>
                            <span className="text-blue-600">Total Lots / Product Kg's</span>
                        </div>
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Storage</span>
                            <span className="text-blue-600">U1 Receiving Warehouse</span>
                        </div>
                    </div>

                    <div className="pt-6 flex flex-wrap justify-center gap-2">
                        <Tag type="gray" className="font-bold px-3 py-1 uppercase tracking-widest">
                            <Scale size={12} className="mr-1.5" /> Yield Logic
                        </Tag>
                        <Tag type="gray" className="font-bold px-3 py-1 uppercase tracking-widest">
                            <Timer size={12} className="mr-1.5" /> Worker Timer
                        </Tag>
                        <Tag type="gray" className="font-bold px-3 py-1 uppercase tracking-widest">
                            <Checkmark size={12} className="mr-1.5" /> Receipt Lock
                        </Tag>
                    </div>
                </div>
            </div>
        </ProcessScreen>
    )
}
