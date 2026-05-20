import { Badge } from '@/components/ui/badge'
import { Truck, Construction, Navigation, ListChecks, History } from 'lucide-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

export function DespatchEntry({ onCancel }: ProcessComponentProps) {
    const today = format(new Date(), 'yyyy-MM-dd')
    const now = format(new Date(), 'HH:mm')

    return (
        <ProcessScreen
            icon={Truck}
            title="Dispatch Core"
            subtitle="Logistics Gate — Unit 1 Transfer"
            date={today}
            time={now}
            onCancel={onCancel}
        >
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6">
                <div className="relative">
                    <div className="absolute inset-0 bg-blue-500/10 blur-3xl rounded-full scale-150 animate-pulse" />
                    <div className="relative h-40 w-40 rounded-3xl bg-card border shadow-xl flex items-center justify-center">
                        <Construction className="h-20 w-20 text-muted-foreground/30" />
                        <Badge className="absolute -bottom-3 -left-3 bg-blue-600 text-white font-black px-4 py-1 rounded-lg shadow-md uppercase tracking-widest text-mini">
                            Logic Standby
                        </Badge>
                    </div>
                </div>

                <div className="max-w-md space-y-4">
                    <h3 className="text-3xl font-black uppercase tracking-tighter text-foreground leading-none">
                        Dispatch Gate <span className="text-blue-600">Pending</span>
                    </h3>
                    <p className="text-sm font-medium text-muted-foreground leading-relaxed">
                        This module will manage the final transfer of goods to Unit 1. Design is mapped to legacy <span className="text-blue-600 font-bold">despatch_to_u1_entry</span>.
                    </p>

                    <div className="grid grid-cols-2 gap-2 text-mini font-bold uppercase text-left mt-6">
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Transport</span>
                            <span className="text-blue-600">Vehicle No / Driver Scan</span>
                        </div>
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Inventory Handover</span>
                            <span className="text-blue-600">Multi-Lot Manifest Scan</span>
                        </div>
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Verification</span>
                            <span className="text-blue-600">Weight vs Count Check</span>
                        </div>
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">System Sync</span>
                            <span className="text-blue-600">U1 Receipt Bridge Link</span>
                        </div>
                    </div>

                    <div className="pt-6 flex flex-wrap justify-center gap-2">
                        <Badge variant="secondary" className="font-bold px-3 py-1 rounded-md text-tiny uppercase tracking-widest">
                            <Navigation className="h-3 w-3 mr-1.5" /> Route Tracking
                        </Badge>
                        <Badge variant="secondary" className="font-bold px-3 py-1 rounded-md text-tiny uppercase tracking-widest">
                            <ListChecks className="h-3 w-3 mr-1.5" /> Manifest Print
                        </Badge>
                        <Badge variant="secondary" className="font-bold px-3 py-1 rounded-md text-tiny uppercase tracking-widest">
                            <History className="h-3 w-3 mr-1.5" /> Transfer Audit
                        </Badge>
                    </div>
                </div>
            </div>
        </ProcessScreen>
    )
}
