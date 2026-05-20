import { Badge } from '@/components/ui/badge'
import { ShieldCheck, Construction, ClipboardList, Search, ThumbsUp } from 'lucide-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

export function QualityControlEntry({ onCancel }: ProcessComponentProps) {
    const today = format(new Date(), 'yyyy-MM-dd')
    const now = format(new Date(), 'HH:mm')

    return (
        <ProcessScreen
            icon={ShieldCheck}
            title="Final Quality Control"
            subtitle="Product Verification — Compliance Gate"
            date={today}
            time={now}
            onCancel={onCancel}
        >
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6">
                <div className="relative">
                    <div className="absolute inset-0 bg-blue-500/10 blur-3xl rounded-full scale-150 animate-pulse" />
                    <div className="relative h-40 w-40 rounded-3xl bg-card border shadow-xl flex items-center justify-center">
                        <Construction className="h-20 w-20 text-muted-foreground/30" />
                        <Badge className="absolute -top-3 -left-3 bg-blue-600 text-white font-black px-4 py-1 rounded-lg shadow-md uppercase tracking-widest text-mini">
                            Awaiting Logic
                        </Badge>
                    </div>
                </div>

                <div className="max-w-md space-y-4">
                    <h3 className="text-3xl font-black uppercase tracking-tighter text-foreground leading-none">
                        Final QC Station <span className="text-blue-600">Pending</span>
                    </h3>
                    <p className="text-sm font-medium text-muted-foreground leading-relaxed">
                        This module hosts final inspection protocols. Design is mapped to legacy <span className="text-blue-600 font-bold">lot_inspection_entry / inspection_entry</span>.
                    </p>

                    <div className="grid grid-cols-2 gap-2 text-mini font-bold uppercase text-left mt-6">
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Credentials</span>
                            <span className="text-blue-600">Inspector ID Check</span>
                        </div>
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Targeting</span>
                            <span className="text-blue-600">Multi-Lot Sampling</span>
                        </div>
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Analytics</span>
                            <span className="text-blue-600">Defect Distribution</span>
                        </div>
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Compliance</span>
                            <span className="text-blue-600">AQL Thresholds</span>
                        </div>
                    </div>

                    <div className="pt-6 flex flex-wrap justify-center gap-2">
                        <Badge variant="secondary" className="font-bold px-3 py-1 rounded-md text-tiny uppercase tracking-widest">
                            <ClipboardList className="h-3 w-3 mr-1.5" /> Acceptance Matrix
                        </Badge>
                        <Badge variant="secondary" className="font-bold px-3 py-1 rounded-md text-tiny uppercase tracking-widest">
                            <Search className="h-3 w-3 mr-1.5" /> Visual Check
                        </Badge>
                        <Badge variant="secondary" className="font-bold px-3 py-1 rounded-md text-tiny uppercase tracking-widest">
                            <ThumbsUp className="h-3 w-3 mr-1.5" /> Release Lock
                        </Badge>
                    </div>
                </div>
            </div>
        </ProcessScreen>
    )
}
