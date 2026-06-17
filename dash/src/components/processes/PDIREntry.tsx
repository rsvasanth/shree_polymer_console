import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { CheckCircle2, AlertCircle, Barcode, Loader2, BadgeCheck, ArrowRight } from 'lucide-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface PdirContext {
    lot_number: string
    batch_no: string
    fg_batch: string
    item: string
    mould: string
}

export function PDIREntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [lotScan, setLotScan] = useState<string>('')
    const [ctx, setCtx] = useState<PdirContext | null>(null)
    const [inspectedWeight, setInspectedWeight] = useState<string>('')
    const [rejectedWeight, setRejectedWeight] = useState<string>('')
    const [rejectionReason, setRejectionReason] = useState<string>('')

    const [isValidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showResultModal, setShowResultModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)
    const [currentReferenceID, setCurrentReferenceID] = useState<string>('')

    const [now, setNow] = useState<Date>(new Date())
    useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t) }, [])

    const lotInputRef = useRef<HTMLInputElement>(null)

    const { call: initializeSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: executeSubmissionStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')
    const { call: getContext } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_pdir_context')

    useEffect(() => { setTimeout(() => lotInputRef.current?.focus(), 50) }, [])

    const handleLotScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        if (!lotScan.trim()) { setError('Scan a lot/batch'); return }
        setIsValidating(true); setError('')
        try {
            const result = await getContext({ scan: lotScan.trim() }) as any
            const msg = result?.message || result
            if (!msg?.ok) { setError(msg?.error || 'Lot not recognized'); setCtx(null); return }
            setCtx(msg as PdirContext)
        } catch (err: any) {
            setError(err.message || 'Failed to resolve lot')
        } finally { setIsValidating(false) }
    }

    const reset = () => {
        setLotScan(''); setCtx(null); setInspectedWeight(''); setRejectedWeight('')
        setRejectionReason(''); setError(''); setCurrentReferenceID('')
        setTimeout(() => lotInputRef.current?.focus(), 50)
    }

    const generatePayload = () => {
        if (!ctx) return null
        const referenceID = currentReferenceID || `PDIR-${ctx.lot_number}-${Date.now()}`
        return {
            reference_id: referenceID,
            metadata: { process_code: 'PDIR_ENTRY', entry_role: 'Quality Inspector' },
            config: { company: 'Shree Polymer Products' },
            entry_date: format(now, 'yyyy-MM-dd'),
            scan_lot_number: ctx.lot_number,
            lot_number: ctx.lot_number,
            batch_no: ctx.batch_no,
            item: ctx.item,
            mould: ctx.mould,
            inspected_weight: parseFloat(inspectedWeight) || 0,
            rejected_weight: parseFloat(rejectedWeight) || 0,
            rejection_reason: rejectionReason.trim(),
        }
    }

    const handleSubmit = async () => {
        if (!ctx) { setError('Scan a lot first'); return }
        const insp = parseFloat(inspectedWeight) || 0
        const rej = parseFloat(rejectedWeight) || 0
        if (insp <= 0) { setError('Enter the inspected weight (Kg)'); return }
        if (rej > insp) { setError('Rejected cannot exceed inspected weight'); return }
        if (rej > 0 && !rejectionReason.trim()) { setError('Enter rejection details'); return }

        const payload = generatePayload()
        if (!payload) return
        setIsSubmitting(true); setError('')
        try {
            const initResult = await initializeSubmission({ payload }) as any
            const initMsg = initResult?.message || initResult
            if (initMsg?.status !== 'Success') throw new Error(initMsg?.message || 'Failed to initialize submission')
            const { target_logs, reference_id } = initMsg
            if (!currentReferenceID) setCurrentReferenceID(reference_id)
            setSubmissionResult({ status: 'Processing', reference_id, results: target_logs.map((tl: any) => ({ target: tl.target, status: 'Pending' })) })
            setShowResultModal(true)
            const promises = target_logs.map(async (logInfo: any) => {
                try {
                    const stepResult = await executeSubmissionStep({ log_name: logInfo.log_name, target_info: logInfo }) as any
                    const stepMsg = stepResult?.message || stepResult
                    const ir = { target: logInfo.target, status: stepMsg.status, result: stepMsg.result }
                    setSubmissionResult((prev: any) => ({ ...prev, results: prev.results.map((r: any) => r.target === logInfo.target ? ir : r) }))
                    return ir
                } catch (stepErr: any) {
                    return { target: logInfo.target, status: 'Failed', result: { message: { message: String(stepErr) } } }
                }
            })
            const final = await Promise.all(promises)
            const finalStatus = final.every(r => r.status === 'Success') ? 'Success'
                : final.some(r => r.status === 'Success') ? 'Partial Success' : 'Failed'
            setSubmissionResult((prev: any) => ({ ...prev, status: finalStatus, results: final }))
        } catch (err: any) {
            setError(err.message || String(err)); setShowResultModal(false)
        } finally { setIsSubmitting(false) }
    }

    const today = format(now, 'EEE, dd MMM yyyy')
    const timeStr = format(now, 'HH:mm')
    const good = (parseFloat(inspectedWeight) || 0) - (parseFloat(rejectedWeight) || 0)

    return (
        <ProcessScreen icon={BadgeCheck} title="PDIR" subtitle="Pre-Dispatch Inspection — P → F" date={today} time={timeStr} onCancel={onCancel}>
            <div className="flex flex-col gap-4 max-w-2xl">
                {error && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>}

                <form onSubmit={handleLotScan} className="flex gap-2 items-end">
                    <div className="flex-1">
                        <Label className="text-xs uppercase tracking-wide opacity-70">Scan Lot / Batch</Label>
                        <div className="relative">
                            <Barcode className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 opacity-50" />
                            <Input ref={lotInputRef} value={lotScan} onChange={e => setLotScan(e.target.value)} placeholder="Scan P-lot…" className="pl-8 font-mono" disabled={!!ctx} />
                        </div>
                    </div>
                    {!ctx && <Button type="submit" disabled={isValidating}>{isValidating ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Resolve'}</Button>}
                    {ctx && <Button type="button" variant="outline" onClick={reset}>Reset</Button>}
                </form>

                {ctx && (
                    <Card>
                        <CardContent className="pt-6 flex flex-col gap-4">
                            <div className="grid grid-cols-2 gap-3 text-sm">
                                <div><span className="opacity-60">Item</span><p className="font-mono font-semibold">{ctx.item}</p></div>
                                <div><span className="opacity-60">Mould</span><p className="font-mono font-semibold">{ctx.mould}</p></div>
                            </div>
                            <div className="flex items-center gap-2 text-sm font-mono bg-muted/50 rounded px-3 py-2">
                                <span>{ctx.batch_no}</span><ArrowRight className="h-3 w-3 opacity-50" /><span className="font-semibold text-green-700">{ctx.fg_batch}</span>
                                <span className="opacity-50 text-xs ml-auto">P → F manufacture</span>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <Label className="text-xs uppercase tracking-wide opacity-70">Inspected Weight (Kg)</Label>
                                    <Input value={inspectedWeight} onChange={e => setInspectedWeight(e.target.value)} placeholder="0.000" type="number" step="0.001" className="font-mono" />
                                </div>
                                <div>
                                    <Label className="text-xs uppercase tracking-wide opacity-70">Rejected Weight (Kg)</Label>
                                    <Input value={rejectedWeight} onChange={e => setRejectedWeight(e.target.value)} placeholder="0.000" type="number" step="0.001" className="font-mono" />
                                </div>
                            </div>
                            {parseFloat(rejectedWeight) > 0 && (
                                <div>
                                    <Label className="text-xs uppercase tracking-wide opacity-70">Rejection Details</Label>
                                    <Textarea value={rejectionReason} onChange={e => setRejectionReason(e.target.value)} placeholder="Defect details…" rows={2} />
                                </div>
                            )}
                            {good > 0 && (
                                <p className="text-xs opacity-70">Good <b>{good.toFixed(3)} Kg</b> → {ctx.fg_batch} in F1-Store · Rejected → F1-Rejection</p>
                            )}
                            <Button onClick={handleSubmit} disabled={isSubmitting} className="mt-1">
                                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <BadgeCheck className="h-4 w-4 mr-2" />}
                                Complete PDIR (P → F)
                            </Button>
                        </CardContent>
                    </Card>
                )}

                {showResultModal && submissionResult && (
                    <Card>
                        <CardContent className="pt-6">
                            <div className="flex items-center gap-2 mb-3">
                                {submissionResult.status === 'Success' ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Loader2 className="h-5 w-5 animate-spin" />}
                                <span className="font-semibold">{submissionResult.status}</span>
                                <span className="font-mono text-xs opacity-60">{submissionResult.reference_id}</span>
                            </div>
                            {submissionResult.results.map((r: any) => (
                                <div key={r.target} className="flex items-center justify-between text-sm py-1">
                                    <span>{r.target}</span>
                                    <span className={r.status === 'Success' ? 'text-green-600' : r.status === 'Failed' ? 'text-red-600' : 'opacity-60'}>{r.status}</span>
                                </div>
                            ))}
                            {submissionResult.status === 'Success' && <Button className="mt-3 w-full" onClick={() => { setShowResultModal(false); reset(); onComplete?.() }}>Next</Button>}
                        </CardContent>
                    </Card>
                )}
            </div>
        </ProcessScreen>
    )
}
