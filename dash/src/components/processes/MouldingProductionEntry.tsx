import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Label } from '@/components/ui/label'
import { 
    Zap, 
    Clock, 
    Calendar, 
    Construction,
    AlertCircle,
    Boxes
} from 'lucide-react'
import { format } from 'date-fns'
import type { ProcessComponentProps } from '../../lib/processRegistry'

export function MouldingProductionEntry({ onCancel }: ProcessComponentProps) {
    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative">
            {/* Standardized Industrial Header */}
            <header className="p-6 rounded-2xl bg-process-header shadow-xl border-b-4 border-blue-900/30 space-y-6 font-black italic">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                        <div className="flex items-center gap-3">
                             <div className="p-3 bg-blue-600 rounded-xl shadow-lg shadow-blue-900/20 text-white">
                                <Zap className="h-6 w-6" />
                            </div>
                            <h2 className="text-2xl font-black uppercase tracking-tight text-white italic text-shadow-sm">Moulding Production</h2>
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-[0.2em] pl-14">
                            Primary Press Operations — Manufacturing Core
                        </div>
                    </div>
                    
                    <div className="flex items-center gap-3">
                        <div className="flex flex-col items-end gap-1 text-slate-400">
                            <Label className="text-[10px] uppercase font-black tracking-widest flex items-center gap-1 opacity-70">
                                <Calendar className="h-3 w-3" /> Date
                            </Label>
                            <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg border-0">
                                {format(new Date(), 'dd-MM-yyyy')}
                            </Badge>
                        </div>
                        <div className="flex flex-col items-end gap-1 text-slate-400">
                            <Label className="text-[10px] uppercase font-black tracking-widest flex items-center gap-1 opacity-70">
                                <Clock className="h-3 w-3" /> Time
                            </Label>
                            <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg border-0">
                                {format(new Date(), 'HH:mm')}
                            </Badge>
                        </div>
                    </div>
                </div>

                <Separator className="bg-slate-800/50" />

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1 opacity-70">
                            Configuration State
                        </Label>
                        <div className="h-12 bg-slate-800/50 rounded-xl border border-slate-700/50 flex items-center px-4 text-slate-500 font-bold text-xs uppercase tracking-tighter italic">
                            Awaiting Press Assignment...
                        </div>
                    </div>
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1 opacity-70">
                            Asset Identity
                        </Label>
                        <div className="h-12 bg-slate-800/50 rounded-xl border border-slate-700/50 flex items-center px-4 text-slate-500 font-bold text-xs uppercase tracking-tighter italic">
                            Waiting for Batch Scan...
                        </div>
                    </div>
                </div>
            </header>

            {/* Placeholder Content */}
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6">
                <div className="relative">
                    <div className="absolute inset-0 bg-blue-500/20 blur-3xl rounded-full scale-150 animate-pulse" />
                    <div className="relative h-40 w-40 rounded-3xl bg-white border shadow-2xl flex items-center justify-center transform -rotate-12 transition-transform hover:rotate-0 duration-500">
                        <Construction className="h-20 w-20 text-slate-200" />
                        <Badge className="absolute -top-3 -right-3 bg-blue-600 text-white font-black px-4 py-1 rounded-lg shadow-xl shadow-blue-500/20 uppercase tracking-widest italic text-[10px]">
                            Provisioning
                        </Badge>
                    </div>
                </div>

                <div className="max-w-md space-y-4">
                    <h3 className="text-3xl font-black uppercase tracking-tighter italic text-slate-900 leading-none">
                        Moulding Station <span className="text-blue-600 italic text-shadow-sm">PENDING</span>
                    </h3>
                    <p className="text-sm font-bold text-slate-500 leading-relaxed uppercase tracking-tight italic opacity-70">
                        This module will orchestrate primary press transactions. Design is mapped to legacy <span className="text-blue-600">moulding_production_entry</span>.
                    </p>
                    
                    {/* Legay-Derived Field Map (TODO) */}
                    <div className="grid grid-cols-2 gap-2 text-[10px] font-black uppercase text-left mt-6">
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-1">
                            <span className="text-slate-400">Parameter Group A</span>
                            <span className="text-blue-600 italic">No. of Lifts / Curing Time</span>
                        </div>
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-1">
                            <span className="text-slate-400">Parameter Group B</span>
                            <span className="text-blue-600 italic">Running / Blocked Cavities</span>
                        </div>
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-1">
                            <span className="text-slate-400">Consumption</span>
                            <span className="text-blue-600 italic">Purged / Leaked Compound</span>
                        </div>
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-1">
                            <span className="text-slate-400">Storage</span>
                            <span className="text-blue-600 italic">Balance Bin Multi-Scan</span>
                        </div>
                    </div>

                    <div className="pt-8 flex flex-wrap justify-center gap-3">
                        <Badge variant="secondary" className="bg-slate-100 text-slate-500 font-black italic px-4 py-2 rounded-xl text-[9px] uppercase tracking-widest border-0">
                            <Boxes className="h-3 w-3 mr-2" /> Press Mapping
                        </Badge>
                        <Badge variant="secondary" className="bg-slate-100 text-slate-500 font-black italic px-4 py-2 rounded-xl text-[9px] uppercase tracking-widest border-0">
                            <Clock className="h-3 w-3 mr-2" /> Cycle Timer
                        </Badge>
                        <Badge variant="secondary" className="bg-slate-100 text-slate-500 font-black italic px-4 py-2 rounded-xl text-[9px] uppercase tracking-widest border-0">
                            <AlertCircle className="h-3 w-3 mr-2" /> Scrap Tracking
                        </Badge>
                    </div>
                </div>

                <div className="pt-12 w-full max-w-sm">
                    <button 
                        onClick={() => onCancel?.()}
                        className="w-full h-14 bg-slate-900 text-white font-black uppercase tracking-widest rounded-2xl shadow-2xl shadow-slate-900/20 hover:bg-slate-800 transition-all transform active:scale-95"
                    >
                        Return to Dashboard
                    </button>
                    <p className="mt-4 text-[9px] font-black uppercase tracking-[0.3em] text-slate-300 italic">
                        Reference: SPR-MOULD-001
                    </p>
                </div>
            </div>
        </div>
    )
}
