import { useState, useRef, useEffect } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Separator } from '@/components/ui/separator'
import { 
    CheckCircle2, 
    AlertCircle, 
    Barcode, 
    Trash2, 
    Database,
    Package,
    ArrowRight,
    Search,
    Loader2,
    LayoutGrid,
    User,
    Calendar,
    Clock,
    PlusCircle,
    SearchCheck
} from 'lucide-react'
import { format } from 'date-fns'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog"
import { SearchableSelect } from '@/components/ui/searchable-select'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface ScannedClip {
    clip_name: string;
    compound: string;
    spp_batch_number: string;
    native_batch_no: string;
    qty: number;
    available_qty: number;
    warehouse: string;
}

export function CutBitTransferEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [scannedClips, setScannedClips] = useState<ScannedClip[]>([])
    const [barcodeInput, setBarcodeInput] = useState<string>('')
    const [operator, setOperator] = useState<string>('')
    const [isvalidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    const inputRef = useRef<HTMLInputElement>(null)

    // API Hooks
    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        { required_role: 'Blanker' }
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []

    const { call: validateClip } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_clip_for_cut_bit')
    const { call: submitTransfer } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.submit_cut_bit_transfer')

    const handleScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        const barcode = barcodeInput.trim()
        if (!barcode || isvalidating) return

        if (scannedClips.find(c => c.clip_name === barcode)) {
            setError(`Clip ${barcode} is already in the list.`)
            setBarcodeInput('')
            return
        }

        setIsValidating(true)
        setError('')

        try {
            const res = await validateClip({ barcode })
            const result = res?.message || res

            if (result?.status === 'Success') {
                const newClip: ScannedClip = {
                    clip_name: result.clip_name,
                    compound: result.item_code,
                    spp_batch_number: result.spp_batch_number,
                    native_batch_no: result.native_batch_no,
                    qty: result.available_qty,
                    available_qty: result.available_qty,
                    warehouse: result.warehouse
                }
                setScannedClips(prev => [newClip, ...prev])
                setBarcodeInput('')
                inputRef.current?.focus()
            } else {
                setError(result?.message || 'Invalid clip or already transferred')
            }
        } catch (err: any) {
            setError(err.message || 'Validation failed')
        } finally {
            setIsValidating(false)
        }
    }

    const updateClipQty = (clipName: string, newQty: string) => {
        const val = parseFloat(newQty)
        setScannedClips(prev => prev.map(c => 
            c.clip_name === clipName ? { ...c, qty: isNaN(val) ? 0 : val } : c
        ))
    }

    const removeClip = (clipName: string) => {
        setScannedClips(prev => prev.filter(c => c.clip_name !== clipName))
    }

    const handleSubmit = async () => {
        // Validate all clops have valid qty
        const invalidClips = scannedClips.filter(c => c.qty <= 0 || c.qty > c.available_qty)
        if (invalidClips.length > 0) {
            setError(`Invalid quantity for clip ${invalidClips[0].clip_name}. Must be between 0 and ${invalidClips[0].available_qty}.`)
            return
        }

        setIsSubmitting(true)
        setError('')

        try {
            const payload = {
                metadata: {
                    reference_id: `CBT-${Date.now()}`,
                    run_as: operator
                },
                items: scannedClips.map(c => ({
                    item_code: c.compound,
                    batch_no: c.native_batch_no,
                    spp_batch_number: c.spp_batch_number,
                    qty: c.qty,
                    clip_name: c.clip_name,
                    from_warehouse: 'Sheeting - SPP',
                    to_warehouse: 'Cutbit - SPP'
                }))
            }

            const res = await submitTransfer({ payload })
            const result = res?.message || res

            if (result?.status === 'Success' || result?.status === 'Partial Success') {
                setSubmissionResult(result)
                setShowSuccessModal(true)
            } else {
                setError(result?.message || 'Transfer orchestration failed')
            }
        } catch (err: any) {
            setError(err.message || 'Network error')
        } finally {
            setIsSubmitting(false)
        }
    }

    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative">
            {/* Standardized Industrial Header */}
            <header className="p-6 rounded-2xl bg-[#2b81b7] shadow-xl border-b-4 border-blue-900/30 space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                        <div className="flex items-center gap-3">
                             <div className="p-3 bg-blue-600 rounded-xl shadow-lg shadow-blue-900/20 text-white">
                                <LayoutGrid className="h-6 w-6" />
                            </div>
                            <h2 className="text-2xl font-black uppercase tracking-tight text-white italic">Cut Bit Transfer</h2>
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest pl-14">
                            Material Consolidation — Maturation Flow
                        </div>
                    </div>
                    
                    <div className="flex items-center gap-3">
                        <div className="flex flex-col items-end gap-1">
                            <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                                <Calendar className="h-3 w-3" /> Date
                            </Label>
                            <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg border-0">
                                {format(new Date(), 'dd-MM-yyyy')}
                            </Badge>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                            <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                                <Clock className="h-3 w-3" /> Time
                            </Label>
                            <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg border-0">
                                {format(new Date(), 'HH:mm')}
                            </Badge>
                        </div>
                    </div>
                </div>

                <Separator className="bg-slate-800" />

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                            <User className="h-3 w-3" /> Process Operator
                        </Label>
                        <SearchableSelect
                            placeholder="SELECT OPERATOR..."
                            options={employeesList.map((emp: any) => ({
                                value: emp.employee_id,
                                label: `${emp.employee_name} (${emp.employee_id})`
                            }))}
                            value={operator}
                            onSelect={(val) => setOperator(val)}
                            className="h-12 bg-slate-800 text-white font-bold border-slate-700 focus:border-blue-500 rounded-xl shadow-none placeholder:text-slate-500"
                        />
                    </div>
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                            <Barcode className="h-3 w-3" /> Scan Asset Barcode
                        </Label>
                        <form onSubmit={handleScan} className="flex gap-2">
                            <div className="relative flex-1">
                                <Input
                                    ref={inputRef}
                                    placeholder={!operator ? 'SELECT OPERATOR FIRST...' : 'SCAN CLIP BARCODE...'}
                                    value={barcodeInput}
                                    onChange={(e) => setBarcodeInput(e.target.value)}
                                    disabled={!operator || isvalidating}
                                    className="h-12 bg-slate-800 text-white font-bold border-slate-700 focus:border-blue-500 rounded-xl shadow-none placeholder:text-slate-500 px-4"
                                    autoFocus
                                />
                            </div>
                            <Button type="submit" size="lg" disabled={isvalidating || !operator} className="bg-blue-600 hover:bg-blue-700 font-black px-6 shadow-lg shadow-blue-900/20">
                                {isvalidating ? 'CHECKING...' : 'ADD ASSET'}
                            </Button>
                        </form>
                    </div>
                </div>
            </header>

            {error && (
                <Alert className="py-2 px-4 bg-red-600 border-2 border-red-900 shadow-2xl font-black animate-in zoom-in-95 duration-200">
                    <AlertCircle className="h-5 w-5 text-white" />
                    <AlertDescription className="text-sm text-white ml-2 uppercase tracking-wide">
                        {error}
                    </AlertDescription>
                </Alert>
            )}

            <div className="flex-1 overflow-hidden flex flex-col gap-4">
                <div className="flex justify-between items-center px-2">
                    <Label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">
                        Assets Ready for Transfer ({scannedClips.length})
                    </Label>
                    {scannedClips.length > 0 && (
                        <button 
                            onClick={() => setScannedClips([])} 
                            className="text-[10px] text-destructive hover:underline font-black uppercase tracking-tighter"
                        >
                            Clear Entire Batch
                        </button>
                    )}
                </div>

                <div className="flex-1 border rounded-2xl overflow-hidden bg-white shadow-sm flex flex-col border-slate-200">
                    <div className="overflow-auto flex-1">
                        <table className="w-full text-xs">
                            <thead className="bg-[#f8fafc] border-b-2 border-slate-100 sticky top-0 z-10">
                                <tr>
                                    <th className="text-left p-4 font-black uppercase text-[10px] text-slate-400 tracking-[0.1em]">Asset Name</th>
                                    <th className="text-left p-4 font-black uppercase text-[10px] text-slate-400 tracking-[0.1em]">Material / Batch</th>
                                    <th className="text-left p-4 font-black uppercase text-[10px] text-slate-400 tracking-[0.1em]">Current WH</th>
                                    <th className="text-right p-4 font-black uppercase text-[10px] text-slate-400 tracking-[0.1em]">Transfer Qty (Kg)</th>
                                    <th className="w-10"></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50">
                                {scannedClips.length === 0 ? (
                                    <tr>
                                        <td colSpan={5} className="p-24 text-center">
                                            <div className="flex flex-col items-center opacity-30">
                                                <SearchCheck className="h-16 w-16 mb-4 text-slate-400" />
                                                <p className="font-black uppercase tracking-widest text-xs italic">Awaiting Asset Scan</p>
                                            </div>
                                        </td>
                                    </tr>
                                ) : (
                                    scannedClips.map((clip) => (
                                        <tr key={clip.clip_name} className="hover:bg-blue-50/30 transition-colors group">
                                            <td className="p-4 font-black text-sm text-slate-900 italic tracking-tight">{clip.clip_name}</td>
                                            <td className="p-4">
                                                <div className="flex flex-col">
                                                    <span className="font-bold text-slate-700">{clip.compound}</span>
                                                    <span className="text-[9px] font-mono text-slate-400 uppercase font-black">{clip.spp_batch_number}</span>
                                                </div>
                                            </td>
                                            <td className="p-4">
                                                <Badge variant="outline" className="text-[9px] h-5 font-black uppercase border-slate-200 text-slate-500 bg-slate-50 px-2">{clip.warehouse}</Badge>
                                            </td>
                                            <td className="p-4 text-right">
                                                <div className="flex items-center justify-end gap-2">
                                                    <Input
                                                        type="number"
                                                        value={clip.qty}
                                                        onChange={(e) => updateClipQty(clip.clip_name, e.target.value)}
                                                        className="h-8 w-24 text-right font-black text-blue-600 border-blue-200 bg-blue-50 focus:border-blue-500 rounded-lg"
                                                    />
                                                    <span className="text-[10px] text-slate-400 font-bold">/ {clip.available_qty}</span>
                                                </div>
                                            </td>
                                            <td className="p-4">
                                                <Button 
                                                    variant="ghost" 
                                                    size="icon" 
                                                    onClick={() => removeClip(clip.clip_name)}
                                                    className="h-8 w-8 text-slate-300 hover:text-red-500 hover:bg-red-50 transition-colors"
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                <div className="pt-2 flex gap-4">
                    <Button variant="outline" size="lg" className="flex-1 h-16 text-lg font-black uppercase tracking-widest border-2" onClick={() => onCancel?.()}>
                        Exit
                    </Button>
                    <Button 
                        size="lg" 
                        className="flex-[2] h-16 text-xl font-black bg-primary hover:bg-primary/90 shadow-2xl shadow-blue-500/20 uppercase tracking-[0.2em]" 
                        disabled={scannedClips.length === 0 || isSubmitting}
                        onClick={handleSubmit}
                    >
                        {isSubmitting ? 'ORCHESTRATING...' : 'Consolidate & Transfer'}
                    </Button>
                </div>
            </div>

            {/* Orchestration Status Modal */}
            <Dialog open={showSuccessModal} onOpenChange={(open) => {
                if (!open) {
                    setShowSuccessModal(false)
                    setScannedClips([])
                    onComplete?.(submissionResult)
                }
            }}>
                <DialogContent className="max-w-md bg-background border-2 border-green-500/20">
                    <DialogHeader>
                        <div className="flex justify-center mb-4">
                            <div className="h-20 w-20 bg-green-500/10 rounded-full flex items-center justify-center border-4 border-green-500/20">
                                <CheckCircle2 className="h-12 w-12 text-green-500" />
                            </div>
                        </div>
                        <DialogTitle className="text-center text-3xl font-black uppercase italic tracking-tighter">Consolidation Successful</DialogTitle>
                        <DialogDescription className="text-center font-bold text-slate-500 mt-2">
                            Assets have been successfully moved to the consolidated warehouse.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4 py-4 px-2">
                        {/* Summary Metrics */}
                        <div className="bg-[#f8fafc] p-6 rounded-2xl border border-slate-100 flex items-center justify-between italic">
                            <div className="space-y-1">
                                <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1">Transfer Metric</Label>
                                <p className="font-black text-2xl text-blue-600 leading-none">{scannedClips.length} <span className="text-xs text-slate-400 uppercase tracking-tighter ml-1">Assets Moved</span></p>
                            </div>
                            <div className="h-12 w-12 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-600 border border-blue-500/20">
                                <Package className="h-6 w-6" />
                            </div>
                        </div>

                        {/* Orchestration Status */}
                        <div className="space-y-3 pt-2">
                             <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground px-1 flex items-center gap-2">
                                <Search className="h-3 w-3" />
                                Orchestration Status
                            </Label>
                            <div className="space-y-1.5">
                                {(submissionResult?.results || []).map((res: any, idx: number) => (
                                    <div key={idx} className={`flex items-center justify-between p-4 rounded-2xl border-2 transition-all duration-500 ${res.status === 'Success' ? 'bg-green-500/5 border-green-500/10' :
                                        res.status === 'Processing' ? 'bg-orange-500/5 border-orange-500/20 animate-pulse' : 
                                        res.status === 'Pending' ? 'bg-slate-500/5 border-slate-500/10' : 'bg-red-500/5 border-red-500/20'
                                        }`}>
                                        <div className="flex items-center gap-4">
                                            <div className={`h-10 w-10 rounded-xl flex items-center justify-center border shadow-sm ${res.status === 'Success' ? 'bg-green-500/10 border-green-500/20 text-green-600' :
                                                res.status === 'Processing' ? 'bg-orange-500/10 border-orange-500/20 text-orange-600' :
                                                res.status === 'Pending' ? 'bg-slate-500/10 border-slate-500/20 text-slate-400' : 'bg-red-500/10 border-red-500/20 text-red-600'
                                                }`}>
                                                {res.target === 'Legacy' ? <Database className="h-5 w-5" /> : <Package className="h-5 w-5" />}
                                            </div>
                                            <div>
                                                <div className="text-xs font-black uppercase tracking-tight italic">{res.target} System</div>
                                                <div className="text-[10px] text-muted-foreground font-black uppercase tracking-tighter opacity-60">
                                                    {res.status === 'Success' ? 'Transaction persisted' : 'Post-back failed'}
                                                </div>
                                            </div>
                                        </div>
                                        <Badge variant="secondary" className={`font-black uppercase tracking-tighter text-[9px] h-6 px-3 rounded-full border-0 ${res.status === 'Success' ? 'bg-green-500 text-white' : 'bg-red-500 text-white'}`}>
                                            {res.status}
                                        </Badge>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                    
                    <Button 
                        className="w-full h-14 text-lg font-black uppercase tracking-widest shadow-lg bg-slate-900 hover:bg-slate-800" 
                        onClick={() => {
                            setShowSuccessModal(false)
                            setScannedClips([])
                            inputRef.current?.focus()
                        }}
                    >
                        Start Next Batch
                    </Button>
                </DialogContent>
            </Dialog>
        </div>
    )
}

