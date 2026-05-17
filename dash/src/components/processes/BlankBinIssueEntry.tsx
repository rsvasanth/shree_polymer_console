import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Label } from '@/components/ui/label'
import {
    Package,
    Clock,
    Calendar,
    Construction,
    AlertCircle,
    Boxes
} from 'lucide-react'
import { format } from 'date-fns'
import { ProcessHeader, ProcessHeaderTimestamp } from '@/components/shared/ProcessHeader'
import type { ProcessComponentProps } from '../../lib/processRegistry'

export function BlankBinIssueEntry({ onCancel }: ProcessComponentProps) {
    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative">
            <ProcessHeader
                icon={Package}
                title="Blank Bin Issue"
                subtitle="Issue Compound from Blanking Bins to Press Operations"
                className="font-black italic"
                actions={
                    <>
                        <ProcessHeaderTimestamp icon={Calendar} label="Date" value={format(new Date(), 'dd-MM-yyyy')} />
                        <ProcessHeaderTimestamp icon={Clock} label="Time" value={format(new Date(), 'HH:mm')} />
                    </>
                }
            >
                <Separator className="bg-slate-800/50" />

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <Label className="text-mini uppercase font-black text-slate-400 tracking-widest flex items-center gap-1 opacity-70">
                            Configuration State
                        </Label>
                        <div className="h-12 bg-slate-800/50 rounded-xl border border-slate-700/50 flex items-center px-4 text-slate-500 font-bold text-xs uppercase tracking-tighter italic">
                            Awaiting Bin Assignment...
                        </div>
                    </div>
                    <div className="space-y-2">
                        <Label className="text-mini uppercase font-black text-slate-400 tracking-widest flex items-center gap-1 opacity-70">
                            Asset Identity
                        </Label>
                        <div className="h-12 bg-slate-800/50 rounded-xl border border-slate-700/50 flex items-center px-4 text-slate-500 font-bold text-xs uppercase tracking-tighter italic">
                            Waiting for Production Lot Scan...
                        </div>
                    </div>
                </div>
            </ProcessHeader>

            {/* Placeholder Content */}
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6">
                <div className="relative">
                    <div className="absolute inset-0 bg-blue-500/20 blur-3xl rounded-full scale-150 animate-pulse" />
                    <div className="relative h-40 w-40 rounded-3xl bg-white border shadow-2xl flex items-center justify-center transform -rotate-12 transition-transform hover:rotate-0 duration-500">
                        <Construction className="h-20 w-20 text-slate-200" />
                        <Badge className="absolute -top-3 -right-3 bg-blue-600 text-white font-black px-4 py-1 rounded-lg shadow-xl shadow-blue-500/20 uppercase tracking-widest italic text-mini">
                            Provisioning
                        </Badge>
                    </div>
                </div>

                <div className="max-w-md space-y-4">
                    <h3 className="text-3xl font-black uppercase tracking-tighter italic text-slate-900 leading-none">
                        Blank Bin Station <span className="text-blue-600 italic text-shadow-sm">PENDING</span>
                    </h3>
                    <p className="text-sm font-bold text-slate-500 leading-relaxed uppercase tracking-tight italic opacity-70">
                        This module will orchestrate blank bin issue transactions. Design is mapped to <span className="text-blue-600">Console Blank Bin Issue</span>.
                    </p>

                    {/* Legacy-Derived Field Map (TODO) */}
                    <div className="grid grid-cols-2 gap-2 text-mini font-black uppercase text-left mt-6">
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-1">
                            <span className="text-slate-400">Source Bin</span>
                            <span className="text-blue-600 italic">Scan Bin Barcode</span>
                        </div>
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-1">
                            <span className="text-slate-400">Production Lot</span>
                            <span className="text-blue-600 italic">Scan Production Lot</span>
                        </div>
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-1">
                            <span className="text-slate-400">Compound</span>
                            <span className="text-blue-600 italic">SPP Batch / Compound</span>
                        </div>
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-1">
                            <span className="text-slate-400">Item Rows</span>
                            <span className="text-blue-600 italic">Add Item Rows</span>
                        </div>
                    </div>

                    <div className="pt-8 flex flex-wrap justify-center gap-3">
                        <Badge variant="secondary" className="bg-slate-100 text-slate-500 font-black italic px-4 py-2 rounded-xl text-tiny uppercase tracking-widest border-0">
                            <Boxes className="h-3 w-3 mr-2" /> Bin Mapping
                        </Badge>
                        <Badge variant="secondary" className="bg-slate-100 text-slate-500 font-black italic px-4 py-2 rounded-xl text-tiny uppercase tracking-widest border-0">
                            <Clock className="h-3 w-3 mr-2" /> Compound Scan
                        </Badge>
                        <Badge variant="secondary" className="bg-slate-100 text-slate-500 font-black italic px-4 py-2 rounded-xl text-tiny uppercase tracking-widest border-0">
                            <AlertCircle className="h-3 w-3 mr-2" /> Item Assignment
                        </Badge>
                    </div>
                </div>
            </div>
        </div>
    )
}