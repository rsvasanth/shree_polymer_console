import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Label } from '@/components/ui/label'
import { 
    ShieldCheck, 
    Clock, 
    Calendar, 
    Construction,
    ClipboardList,
    ThumbsUp,
    Search
} from 'lucide-react'
import { format } from 'date-fns'
import type { ProcessComponentProps } from '../../lib/processRegistry'

export function QualityControlEntry({ onCancel }: ProcessComponentProps) {
    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative font-black italic">
            {/* Standardized Industrial Header */}
            <header className="p-6 rounded-2xl bg-process-header shadow-xl border-b-4 border-blue-900/30 space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                        <div className="flex items-center gap-3">
                             <div className="p-3 bg-blue-600 rounded-xl shadow-lg shadow-blue-900/20 text-white">
                                <ShieldCheck className="h-6 w-6" />
                            </div>
                            <h2 className="text-2xl font-black uppercase tracking-tight text-white italic">Final Quality Control</h2>
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-[0.2em] pl-14">
                            Product Verification — Compliance Gate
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
                            Inspector Credentials
                        </Label>
                        <div className="h-12 bg-slate-800/50 rounded-xl border border-slate-700/50 flex items-center px-4 text-slate-500 font-bold text-xs uppercase tracking-tighter italic">
                            Scan Inspector ID...
                        </div>
                    </div>
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1 opacity-70">
                            Component Reference
                        </Label>
                        <div className="h-12 bg-slate-800/50 rounded-xl border border-slate-700/50 flex items-center px-4 text-slate-500 font-bold text-xs uppercase tracking-tighter italic">
                            Scan Part / Lot Number...
                        </div>
                    </div>
                </div>
            </header>

            {/* Placeholder Content */}
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6">
                <div className="relative">
                    <div className="absolute inset-0 bg-blue-500/10 blur-3xl rounded-full scale-150 animate-pulse" />
                    <div className="relative h-40 w-40 rounded-3xl bg-white border shadow-2xl flex items-center justify-center transform -rotate-6 transition-transform hover:rotate-0 duration-500">
                        <Construction className="h-20 w-20 text-slate-200" />
                        <Badge className="absolute -top-3 -left-3 bg-blue-600 text-white font-black px-4 py-1 rounded-lg shadow-xl shadow-blue-500/20 uppercase tracking-widest italic text-[10px]">
                            Awaiting Logic
                        </Badge>
                    </div>
                </div>

                <div className="max-w-md space-y-4">
                    <h3 className="text-3xl font-black uppercase tracking-tighter italic text-slate-900 leading-none">
                        Final QC Station <span className="text-blue-600 italic">PENDING</span>
                    </h3>
                    <p className="text-sm font-bold text-slate-500 leading-relaxed uppercase tracking-tight italic opacity-70">
                        This module hosts final inspection protocols. Design is mapped to legacy <span className="text-blue-600 font-black">lot_inspection_entry / inspection_entry</span>.
                    </p>
                    
                    {/* Legacy-Derived Field Map (TODO) */}
                    <div className="grid grid-cols-2 gap-2 text-[10px] font-black uppercase text-left mt-6">
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-1">
                            <span className="text-slate-400">Credentials</span>
                            <span className="text-blue-600 italic font-black text-shadow-sm">Inspector ID / Certification Check</span>
                        </div>
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-1">
                            <span className="text-slate-400">Targeting</span>
                            <span className="text-blue-600 italic font-black text-shadow-sm">Multi-Lot Quality Sampling</span>
                        </div>
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-1">
                            <span className="text-slate-400">Analytics</span>
                            <span className="text-blue-600 italic font-black text-shadow-sm">Defect Distribution Matrix</span>
                        </div>
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-1">
                            <span className="text-slate-400">Compliance</span>
                            <span className="text-blue-600 italic font-black text-shadow-sm">AQL Acceptance Thresholds</span>
                        </div>
                    </div>

                    <div className="pt-8 flex flex-wrap justify-center gap-3">
                        <Badge variant="secondary" className="bg-slate-100 text-slate-500 font-black italic px-4 py-2 rounded-xl text-[9px] uppercase tracking-widest border-0">
                            <ClipboardList className="h-3 w-3 mr-2" /> Acceptance Matrix
                        </Badge>
                        <Badge variant="secondary" className="bg-slate-100 text-slate-500 font-black italic px-4 py-2 rounded-xl text-[9px] uppercase tracking-widest border-0">
                            <Search className="h-3 w-3 mr-2" /> Visual Check
                        </Badge>
                        <Badge variant="secondary" className="bg-slate-100 text-slate-500 font-black italic px-4 py-2 rounded-xl text-[9px] uppercase tracking-widest border-0">
                            <ThumbsUp className="h-3 w-3 mr-2" /> Release Lock
                        </Badge>
                    </div>
                </div>

                <div className="pt-12 w-full max-w-sm">
                    <button 
                        onClick={() => onCancel?.()}
                        className="w-full h-14 bg-slate-900 text-white font-black uppercase tracking-widest rounded-2xl shadow-2xl shadow-slate-900/20 hover:bg-slate-800 transition-all transform active:scale-95"
                    >
                        Exit to Dashboard
                    </button>
                </div>
            </div>
        </div>
    )
}
