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
    RotateCcw,
    Database,
    Package,
    ArrowRight,
    Search,
    Loader2,
    LayoutGrid,
    Clock,
    Calendar,
    User,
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
    qty: number;
}

export function BulkClipReleaseEntry({ onComplete, onCancel }: ProcessComponentProps) {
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
        { required_role: 'Sheeting Operator' } // Using same role for release
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []

    const { call: validateClip } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_clip_for_release')
    const { call: initializeSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: executeSubmissionStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')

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
                    compound: result.material.compound,
                    spp_batch_number: result.material.spp_batch_no,
                    qty: result.material.qty
                }
                setScannedClips(prev => [newClip, ...prev])
                setBarcodeInput('')
                inputRef.current?.focus()
            } else {
                setError(result?.message || 'Invalid clip or already available')
            }
        } catch (err: any) {
            setError(err.message || 'Validation failed')
        } finally {
            setIsValidating(false)
        }
    }

    const removeClip = (clipName: string) => {
        setScannedClips(prev => prev.filter(c => c.clip_name !== clipName))
    }

    const handleRelease = async () => {
        if (scannedClips.length === 0 || isSubmitting || !operator) return

        setIsSubmitting(true)
        setError('')

        try {
            const payload = {
                metadata: {
                    process_type: 'BULK_CLIP_RELEASE',
                    reference_id: `BCR-${Date.now()}`,
                    run_as: operator
                },
                release_data: {
                    clips: scannedClips.map(c => c.clip_name)
                }
            }

            // 1. Initialize
            const initRes = await initializeSubmission({ payload })
            const initResult = initRes?.message || initRes
            if (initResult?.status !== 'Success') throw new Error(initResult?.message || 'Init failed')

            const { target_logs, reference_id } = initResult
            setSubmissionResult({
                status: 'Processing',
                reference_id,
                results: target_logs.map((tl: any) => ({ target: tl.target, status: 'Pending' }))
            })
            setShowSuccessModal(true)

            // 2. Execute concurrently
            const allResults = await Promise.all(
                target_logs.map(async (logInfo: any) => {
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) => r.target === logInfo.target ? { ...r, status: 'Processing' } : r)
                    }))
                    try {
                        const stepRes = await executeSubmissionStep({ log_name: logInfo.log_name, target_info: logInfo })
                        const stepResult = stepRes?.message || stepRes
                        const outcome = { target: logInfo.target, status: stepResult.status, result: stepResult.result }
                        setSubmissionResult((prev: any) => ({
                            ...prev,
                            results: prev.results.map((r: any) => r.target === logInfo.target ? { ...r, status: outcome.status } : r)
                        }))
                        return outcome
                    } catch (e: any) {
                        const outcome = { target: logInfo.target, status: 'Failed', result: { message: e.message } }
                        setSubmissionResult((prev: any) => ({
                            ...prev,
                            results: prev.results.map((r: any) => r.target === logInfo.target ? { ...r, status: 'Failed' } : r)
                        }))
                        return outcome
                    }
                })
            )

            // 3. Finalize Status
            const finalStatus = allResults.every(r => r.status === 'Success') ? 'Success'
                : allResults.some(r => r.status === 'Success') ? 'Partial Success' : 'Failed'
            
            setSubmissionResult(prev => ({ ...prev, status: finalStatus, released_count: scannedClips.length }))

        } catch (err: any) {
            setError(err.message || 'Release orchestrator failed')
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
                                <RotateCcw className="h-6 w-6" />
                            </div>
                            <h2 className="text-2xl font-black uppercase tracking-tight text-white italic">Bulk Clip Release</h2>
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest pl-14">
                            Inventory Recovery — Resource Cycle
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
                                    placeholder={!operator ? 'SELECT OPERATOR FIRST...' : 'SCAN CLIP TO RELEASE...'}
                                    value={barcodeInput}
                                    onChange={(e) => setBarcodeInput(e.target.value)}
                                    disabled={!operator || isvalidating}
                                    className="h-12 bg-slate-800 text-white font-bold border-slate-700 focus:border-blue-500 rounded-xl shadow-none placeholder:text-slate-500 px-4"
                                    autoFocus
                                />
                            </div>
                            <Button type="submit" size="lg" disabled={isvalidating || !operator} className="bg-blue-600 hover:bg-blue-700 font-black px-6 shadow-lg shadow-blue-900/20">
                                {isvalidating ? 'CHECKING...' : 'TAG ASSET'}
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
                        Assets Queued for Release ({scannedClips.length})
                    </Label>
                    {scannedClips.length > 0 && (
                        <button 
                            onClick={() => setScannedClips([])} 
                            className="text-[10px] text-destructive hover:underline font-black uppercase tracking-tighter"
                        >
                            Reset Entire Queue
                        </button>
                    )}
                </div>

                <div className="flex-1 border rounded-2xl overflow-hidden bg-white shadow-sm flex flex-col border-slate-200">
                    <div className="overflow-auto flex-1">
                        <table className="w-full text-xs">
                             <thead className="bg-[#f8fafc] border-b-2 border-slate-100 sticky top-0 z-10">
                                <tr>
                                    <th className="text-left p-4 font-black uppercase text-[10px] text-slate-400 tracking-[0.1em]">Asset Name</th>
                                    <th className="text-left p-4 font-black uppercase text-[10px] text-slate-400 tracking-[0.1em]">Compound / Batch</th>
                                    <th className="text-right p-4 font-black uppercase text-[10px] text-slate-400 tracking-[0.1em]">Available Wt</th>
                                    <th className="w-10"></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50">
                                {scannedClips.length === 0 ? (
                                    <tr>
                                        <td colSpan={4} className="p-24 text-center">
                                            <div className="flex flex-col items-center opacity-30">
                                                <SearchCheck className="h-16 w-16 mb-4 text-slate-400" />
                                                <p className="font-black uppercase tracking-widest text-xs italic text-slate-400">Queue Empty</p>
                                            </div>
                                        </td>
                                    </tr>
                                ) : (
                                    scannedClips.map((clip) => (
                                        <tr key={clip.clip_name} className="hover:bg-blue-50/30 transition-colors group">
                                             <td className="p-4 font-black text-sm text-slate-900 italic tracking-tight">{clip.clip_name}</td>
                                             <td className="p-4">
                                                <div className="flex flex-col font-black italic">
                                                    <span className="text-slate-700">{clip.compound}</span>
                                                    <span className="text-[9px] font-mono text-slate-400 uppercase tracking-widest">{clip.spp_batch_number}</span>
                                                </div>
                                            </td>
                                            <td className="p-4 text-right font-black text-blue-600 text-base italic">{clip.qty} Kg</td>
                                            <td className="p-4">
                                                <Button 
                                                    variant="ghost" 
                                                    size="icon" 
                                                    onClick={() => removeClip(clip.clip_name)}
                                                    className="h-8 w-8 text-slate-300 hover:text-red-500 hover:bg-red-50 transition-all font-black px-2 shadow-none"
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
                        Back to Dashboard
                    </Button>
                    <Button 
                        size="lg" 
                        className="flex-[2] h-16 text-xl font-black bg-primary hover:bg-primary/90 shadow-2xl shadow-blue-500/20 uppercase tracking-[0.2em]" 
                        disabled={scannedClips.length === 0 || isSubmitting}
                        onClick={handleRelease}
                    >
                        {isSubmitting ? 'ORCHESTRATING...' : 'Unlock & Return to Inventory'}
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
                <DialogContent className="max-w-md bg-background border-2 border-green-500/20 shadow-2xl">
                    <DialogHeader>
                        <div className="flex justify-center mb-4">
                            <div className={`h-20 w-20 rounded-full flex items-center justify-center border-4 ${submissionResult?.status === 'Success' ? 'bg-green-500/10 border-green-500/20 text-green-600' : 'bg-orange-500/10 border-orange-500/20 text-orange-600'}`}>
                                {submissionResult?.status === 'Processing' ? <Loader2 className="h-10 w-10 animate-spin" /> : <CheckCircle2 className="h-10 w-10" />}
                            </div>
                        </div>
                        <DialogTitle className="text-center text-3xl font-black uppercase tracking-tighter italic">
                            {submissionResult?.status === 'Success' ? 'Batch Released' :
                             submissionResult?.status === 'Processing' ? 'Synchronizing...' : 'Sync Finished'}
                        </DialogTitle>
                        <DialogDescription className="text-center text-lg font-bold text-slate-500 mt-2">
                            {submissionResult?.status === 'Processing' ? 'Propagating asset updates...' : 'Assets are now marked "Available" in the grid.'}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4 py-4 px-2">
                        {/* Process Metrics */}
                        <div className="bg-[#f8fafc] p-6 rounded-2xl border border-slate-100 flex items-center justify-between italic">
                            <div className="space-y-1">
                                <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1">Assets Recovered</Label>
                                <p className="font-black text-2xl text-blue-600 leading-none">{scannedClips.length} <span className="text-xs text-slate-400 uppercase tracking-tighter ml-1 italic font-black">Clips</span></p>
                            </div>
                            <div className="h-12 w-12 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-600 border border-blue-500/20">
                                <RotateCcw className="h-6 w-6" />
                            </div>
                        </div>

                         {/* Status Breakdown */}
                         <div className="space-y-3 pt-2">
                            <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground px-1 flex items-center gap-2 italic font-black">
                                <Search className="h-3 w-3" />
                                Orchestration Status
                            </Label>
                            <div className="space-y-1.5 font-black italic">
                                {(submissionResult?.results || []).map((res: any, idx: number) => (
                                    <div key={idx} className={`flex items-center justify-between p-4 rounded-2xl border-2 transition-all duration-500 ${res.status === 'Success' ? 'bg-green-500/5 border-green-500/10' : res.status === 'Processing' ? 'bg-orange-500/5 border-orange-500/20 animate-pulse' : 'bg-muted border-border'}`}>
                                        <div className="flex items-center gap-4">
                                            <div className={`h-10 w-10 rounded-xl flex items-center justify-center border shadow-sm ${res.status === 'Success' ? 'bg-green-500/10 border-green-500/20 text-green-600' : 'bg-slate-500/10 border-slate-500/20 text-slate-400'}`}>
                                                {res.target === 'Legacy' ? <Database className="h-5 w-5" /> : <Package className="h-5 w-5" />}
                                            </div>
                                            <div>
                                                <div className="text-xs font-black uppercase tracking-tight italic">{res.target} System</div>
                                                <div className="text-[10px] text-muted-foreground font-black uppercase tracking-tighter opacity-60">
                                                    {res.status === 'Success' ? 'Transaction persisted' : 'Post-back failed'}
                                                </div>
                                            </div>
                                        </div>
                                        <Badge variant="secondary" className={`font-black uppercase tracking-tighter text-[9px] h-6 px-3 rounded-full border-0 ${res.status === 'Success' ? 'bg-green-500 text-white' : 'bg-slate-500 text-white'}`}>{res.status}</Badge>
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
                        Start Next Release Batch
                    </Button>
                </DialogContent>
            </Dialog>
        </div>
    )
}

function SearchCheck(props: any) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m8 11 2 2 4-4" />
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  )
}
