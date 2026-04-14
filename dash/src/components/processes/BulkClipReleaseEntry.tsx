import { useState, useRef, useEffect } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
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
    Loader2
} from 'lucide-react'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog"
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
    const [isvalidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    const inputRef = useRef<HTMLInputElement>(null)

    // API Hooks
    const { call: validateClip } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_clip_for_release')
    const { call: initializeSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: executeSubmissionStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')

    const handleScan = async (e: React.FormEvent) => {
        e.preventDefault()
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
        if (scannedClips.length === 0 || isSubmitting) return

        setIsSubmitting(true)
        setError('')

        try {
            const payload = {
                metadata: {
                    process_type: 'BULK_CLIP_RELEASE',
                    reference_id: `BCR-${Date.now()}`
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
            <div className="flex items-center justify-between px-2">
                <div className="flex items-center gap-2">
                    <RotateCcw className="h-5 w-5 text-primary" />
                    <h2 className="text-xl font-bold uppercase tracking-tight">Bulk Clip Release</h2>
                </div>
                <Badge variant="outline" className="flex gap-1 items-center bg-muted/30">
                    <Database className="h-3 w-3" /> Full System Orchestration
                </Badge>
            </div>

            <Card className="border-primary/20 shadow-lg bg-card/50 backdrop-blur-sm">
                <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2 italic uppercase">
                        <Barcode className="h-4 w-4" /> Scan Clip Barcodes to Release
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <form onSubmit={handleScan} className="flex gap-2">
                        <div className="relative flex-1">
                            <Input
                                ref={inputRef}
                                placeholder="Scan Barcode Text..."
                                value={barcodeInput}
                                onChange={(e) => setBarcodeInput(e.target.value)}
                                className="h-12 text-lg font-bold pl-4 border-primary/30 focus-visible:ring-primary shadow-inner"
                                autoFocus
                            />
                        </div>
                        <Button type="submit" size="lg" disabled={isvalidating} className="px-8 font-black">
                            {isvalidating ? 'Verifying...' : 'Add to List'}
                        </Button>
                    </form>
                </CardContent>
            </Card>

            <div className="flex-1 overflow-hidden flex flex-col gap-2">
                <div className="flex justify-between items-center px-1">
                    <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-[0.2em]">
                        Ready for Release ({scannedClips.length})
                    </Label>
                    {scannedClips.length > 0 && (
                        <button 
                            onClick={() => setScannedClips([])} 
                            className="text-[10px] text-destructive hover:underline font-black uppercase tracking-tighter"
                        >
                            Clear Entire List
                        </button>
                    )}
                </div>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                    {scannedClips.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-muted-foreground opacity-30 border-2 border-dashed rounded-2xl border-muted py-12">
                            <Barcode className="h-16 w-16 mb-2" />
                            <p className="font-black uppercase tracking-widest text-xs">No clips scanned</p>
                        </div>
                    ) : (
                        scannedClips.map((clip) => (
                            <div 
                                key={clip.clip_name}
                                className="flex items-center justify-between p-4 bg-card border rounded-2xl animate-in fade-in slide-in-from-left-4 transition-all hover:border-primary/40 group shadow-sm"
                            >
                                <div className="flex items-center gap-4">
                                    <div className="bg-primary/5 p-2 rounded-lg border border-primary/10">
                                        <Package className="h-5 w-5 text-primary" />
                                    </div>
                                    <div className="flex flex-col">
                                        <span className="font-black text-lg leading-none">{clip.clip_name}</span>
                                        <span className="text-[10px] text-muted-foreground mt-1 font-mono uppercase font-bold">
                                            {clip.compound} <span className="text-muted-foreground/30 mx-1">/</span> {clip.spp_batch_number}
                                        </span>
                                    </div>
                                </div>
                                <div className="flex items-center gap-4">
                                    <div className="text-right">
                                        <span className="font-black text-sm block">{clip.qty} Kg</span>
                                        <Badge variant="outline" className="text-[8px] h-3 px-1 uppercase font-black border-orange-500/20 text-orange-600 bg-orange-500/5">Occupied</Badge>
                                    </div>
                                    <Button 
                                        variant="ghost" 
                                        size="icon" 
                                        onClick={() => removeClip(clip.clip_name)}
                                        className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                    >
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>

            {error && (
                <Alert variant="destructive" className="animate-in bounce-in">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription className="font-bold uppercase text-[10px] tracking-tight">{error}</AlertDescription>
                </Alert>
            )}

            <div className="pt-2 flex gap-2">
                <Button variant="outline" size="lg" className="flex-1 h-16 text-lg font-bold" onClick={() => onCancel?.()}>
                    Back
                </Button>
                <Button 
                    size="lg" 
                    className="flex-[2] h-16 text-xl font-black bg-green-600 hover:bg-green-700 shadow-xl shadow-green-900/10 uppercase tracking-widest" 
                    disabled={scannedClips.length === 0 || isSubmitting}
                    onClick={handleRelease}
                >
                    {isSubmitting ? 'Orchestrating...' : 'Release Clips'}
                </Button>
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
                            <div className={`h-20 w-20 rounded-full flex items-center justify-center border-4 ${submissionResult?.status === 'Success' ? 'bg-green-500/10 border-green-500/20 text-green-600' : 'bg-orange-500/10 border-orange-500/20 text-orange-600'}`}>
                                {submissionResult?.status === 'Processing' ? <Loader2 className="h-10 w-10 animate-spin" /> : <CheckCircle2 className="h-10 w-10" />}
                            </div>
                        </div>
                        <DialogTitle className="text-center text-3xl font-black uppercase tracking-tighter italic">
                            {submissionResult?.status === 'Success' ? 'Release Success' :
                             submissionResult?.status === 'Processing' ? 'Synchronizing...' : 'Sync Finished'}
                        </DialogTitle>
                        <DialogDescription className="text-center text-lg font-medium">
                            {submissionResult?.status === 'Processing' ? 'Updating across all ERP systems.' : 'Clip assets have been returned to inventory.'}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4 py-4">
                        {/* Process Metrics */}
                        <div className="bg-muted/40 p-5 rounded-2xl border flex items-center justify-between">
                            <div className="space-y-1">
                                <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground block">Assets Unlocked</Label>
                                <p className="font-black text-2xl text-primary leading-none">{scannedClips.length} <span className="text-xs uppercase tracking-tighter">Clips</span></p>
                            </div>
                            <div className="h-10 w-10 bg-primary/10 rounded-full flex items-center justify-center text-primary border border-primary/20">
                                <RotateCcw className="h-5 w-5" />
                            </div>
                        </div>

                         {/* Status Breakdown */}
                         <div className="space-y-2">
                            <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground px-1">Sync status</Label>
                            <div className="space-y-1">
                                {(submissionResult?.results || []).map((res: any, idx: number) => (
                                    <div key={idx} className={`flex items-center justify-between p-3 rounded-xl border-2 transition-all ${res.status === 'Success' ? 'bg-green-500/5 border-green-500/20' : res.status === 'Processing' ? 'bg-orange-500/5 border-orange-500/20 animate-pulse' : 'bg-muted border-border'}`}>
                                        <div className="flex items-center gap-3">
                                            <div className={`h-8 w-8 rounded-lg flex items-center justify-center ${res.status === 'Success' ? 'bg-green-500/20 text-green-700' : 'bg-slate-500/20 text-slate-700'}`}>
                                                {res.target === 'Legacy' ? <Database className="h-4 w-4" /> : <Package className="h-4 w-4" />}
                                            </div>
                                            <div>
                                                <div className="text-[11px] font-black uppercase tracking-tight">{res.target} System</div>
                                                <div className="text-[10px] font-bold text-muted-foreground uppercase opacity-70 leading-none mt-0.5">{res.status}</div>
                                            </div>
                                        </div>
                                        <Badge variant="secondary" className="text-[9px] font-black uppercase tracking-tighter px-2 h-5 flex items-center">{res.status}</Badge>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                    
                    <Button 
                        className="w-full h-14 text-lg font-black uppercase tracking-widest shadow-lg shadow-primary/20" 
                        onClick={() => {
                            setShowSuccessModal(false)
                            setScannedClips([])
                            // Focus input for next batch
                            inputRef.current?.focus()
                        }}
                    >
                        Scan More
                    </Button>
                </DialogContent>
            </Dialog>
        </div>
    )
}
