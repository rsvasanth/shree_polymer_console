import { Badge } from '@/components/ui/badge'
import { Package, Construction, Barcode, Layers, Warehouse } from 'lucide-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

export function PackingEntry({ onCancel }: ProcessComponentProps) {
    const today = format(new Date(), 'yyyy-MM-dd')
    const now = format(new Date(), 'HH:mm')

    return (
        <ProcessScreen
            icon={Package}
            title="Finished Goods Packing"
            subtitle="Packaging & Labelling — Warehouse Exit"
            date={today}
            time={now}
            onCancel={onCancel}
        >
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6">
                <div className="relative">
                    <div className="absolute inset-0 bg-blue-500/10 blur-3xl rounded-full scale-150 animate-pulse" />
                    <div className="relative h-40 w-40 rounded-3xl bg-card border shadow-xl flex items-center justify-center">
                        <Construction className="h-20 w-20 text-muted-foreground/30" />
                        <Badge className="absolute -top-3 -right-3 bg-blue-600 text-white font-black px-4 py-1 rounded-lg shadow-md uppercase tracking-widest text-mini">
                            Design Mapped
                        </Badge>
                    </div>
                </div>

                <div className="max-w-md space-y-4">
                    <h3 className="text-3xl font-black uppercase tracking-tighter text-foreground leading-none">
                        Packing System <span className="text-blue-600">Pending</span>
                    </h3>
                    <p className="text-sm font-medium text-muted-foreground leading-relaxed">
                        This module will handle final item batching and labels. Design is mapped to legacy <span className="text-blue-600 font-bold">packing</span>.
                    </p>

                    <div className="grid grid-cols-2 gap-2 text-mini font-bold uppercase text-left mt-6">
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Unit Verification</span>
                            <span className="text-blue-600">Nos vs Kgs Calculation</span>
                        </div>
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Serialization</span>
                            <span className="text-blue-600">Packing Serial (Box ID)</span>
                        </div>
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Secondary Flow</span>
                            <span className="text-blue-600">Balance Lot Scan & Merge</span>
                        </div>
                        <div className="p-3 bg-muted/40 border rounded-md flex flex-col gap-1">
                            <span className="text-muted-foreground">Identity</span>
                            <span className="text-blue-600">Customer Item Mapping</span>
                        </div>
                    </div>

                    <div className="pt-6 flex flex-wrap justify-center gap-2">
                        <Badge variant="secondary" className="font-bold px-3 py-1 rounded-md text-tiny uppercase tracking-widest">
                            <Barcode className="h-3 w-3 mr-1.5" /> Tag Generator
                        </Badge>
                        <Badge variant="secondary" className="font-bold px-3 py-1 rounded-md text-tiny uppercase tracking-widest">
                            <Layers className="h-3 w-3 mr-1.5" /> Box Batching
                        </Badge>
                        <Badge variant="secondary" className="font-bold px-3 py-1 rounded-md text-tiny uppercase tracking-widest">
                            <Warehouse className="h-3 w-3 mr-1.5" /> FG Stock Move
                        </Badge>
                    </div>
                </div>
            </div>
        </ProcessScreen>
    )
}
