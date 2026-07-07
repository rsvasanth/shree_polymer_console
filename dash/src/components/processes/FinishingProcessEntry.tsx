import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Button } from '@carbon/react'
import { TextInput } from '@carbon/react'
import { TextArea } from '@carbon/react'
import { InlineNotification } from '@carbon/react'
import { Tile } from '@carbon/react'
import { InlineLoading } from '@carbon/react'
import {
    CheckmarkFilled,
    WarningFilled,
    Barcode,
    Cut,
    Reset,
    Printer,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface ProcessContext {
    pickup_reference: string
    lot_number: string
    batch_no: string
    item: string
    mould: string
    operation: string
    previous_operation: string
    operator_id: string
    operator_name?: string
    issued_weight: number
}

export function FinishingProcessEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [lotScan, setLotScan] = useState<string>('')
    const [ctx, setCtx] = useState<ProcessContext | null>(null)

    const [employee, setEmployee] = useState<string>('')
    const [processedWeight, setProcessedWeight] = useState<string>('')
    const [rejectedWeight, setRejectedWeight] = useState<string>('')
    const [rejectionReason, setRejectionReason] = useState<string>('')
    const [returnedWeight, setReturnedWeight] = useState<string>('')

    const [isValidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showResultModal, setShowResultModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)
    const [currentReferenceID, setCurrentReferenceID] = useState<string>('')
    const referenceIdRef = useRef<string | null>(null)

    const [now, setNow] = useState<Date>(new Date())
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 60_000)
        return () => clearInterval(timer)
    }, [])

    const lotInputRef = useRef<HTMLInputElement>(null)
    const empInputRef = useRef<HTMLInputElement>(null)

    const { call: initializeSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: executeSubmissionStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')
    const { call: getContext } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_finishing_process_context')

    useEffect(() => {
        setTimeout(() => lotInputRef.current?.focus(), 50)
    }, [])

    const handleLotScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        if (!lotScan.trim()) { setError('Scan a lot/batch'); return }
        setIsValidating(true)
        setError('')
        try {
            const result = await getContext({ scan: lotScan.trim() }) as any
            const msg = result?.message || result
            if (!msg?.ok) { setError(msg?.error || 'Lot not recognized'); setCtx(null); return }
            setCtx(msg as ProcessContext)
            setTimeout(() => empInputRef.current?.focus(), 50)
        } catch (err: any) {
            setError(err.message || 'Failed to resolve lot')
        } finally {
            setIsValidating(false)
        }
    }

    const reset = () => {
        setLotScan(''); setCtx(null); setEmployee(''); setProcessedWeight('')
        setRejectedWeight(''); setRejectionReason(''); setReturnedWeight('')
        setError(''); setCurrentReferenceID(''); referenceIdRef.current = null
        setTimeout(() => lotInputRef.current?.focus(), 50)
    }

    const generatePayload = () => {
        if (!ctx) return null
        if (!referenceIdRef.current) referenceIdRef.current = `FPR-${ctx.lot_number}-${Date.now()}`
        const referenceID = referenceIdRef.current
        return {
            reference_id: referenceID,
            metadata: { process_code: 'FINISHING_PROCESS', entry_role: 'Finishing Operator' },
            config: { company: 'Shree Polymer Products' },
            entry_date: format(now, 'yyyy-MM-dd'),
            pickup_reference: ctx.pickup_reference,
            scan_lot_number: ctx.lot_number,
            lot_number: ctx.lot_number,
            batch_no: ctx.batch_no,
            spp_batch_no: ctx.lot_number,
            mould: ctx.mould,
            item: ctx.item,
            operation: ctx.operation,
            previous_operation: ctx.previous_operation,
            operator_id: employee.trim(),
            issued_weight: ctx.issued_weight,
            processed_weight: parseFloat(processedWeight) || 0,
            rejected_weight: parseFloat(rejectedWeight) || 0,
            rejection_reason: rejectionReason.trim(),
            returned_weight: parseFloat(returnedWeight) || 0,
        }
    }

    const handleSubmit = async () => {
        if (!ctx) { setError('Scan a lot first'); return }
        if (!employee.trim()) { setError('Scan the employee'); return }
        if (ctx.operator_id && employee.trim() !== ctx.operator_id) {
            setError(`This lot was issued to ${ctx.operator_id}, not ${employee.trim()}.`)
            return
        }
        const proc = parseFloat(processedWeight) || 0
        const rej = parseFloat(rejectedWeight) || 0
        const ret = parseFloat(returnedWeight) || 0
        if (proc <= 0 && ret <= 0) { setError('Enter the processed (or returned) weight'); return }
        if (rej > 0 && !rejectionReason.trim()) { setError('Enter rejection details'); return }

        const payload = generatePayload()
        if (!payload) return
        setIsSubmitting(true)
        setError('')
        try {
            const initResult = await initializeSubmission({ payload }) as any
            const initMsg = initResult?.message || initResult
            if (initMsg?.status !== 'Success') {
                throw new Error(initMsg?.message || 'Failed to initialize submission')
            }
            const { target_logs, reference_id } = initMsg
            if (!currentReferenceID) setCurrentReferenceID(reference_id)
            setSubmissionResult({
                status: 'Processing',
                reference_id,
                results: target_logs.map((tl: any) => ({ target: tl.target, status: 'Pending' })),
            })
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
            setError(err.message || String(err))
            setShowResultModal(false)
        } finally {
            setIsSubmitting(false)
        }
    }

    const today = format(now, 'yyyy-MM-dd')
    const timeStr = format(now, 'HH:mm')
    const empMismatch = !!(ctx?.operator_id && employee.trim() && employee.trim() !== ctx.operator_id)

    return (
        <ProcessScreen icon={Cut} title="Material Processing" subtitle="Record finishing operation completion" date={today} time={timeStr} onCancel={onCancel}>
            <div className="flex flex-col gap-4 max-w-2xl">
                {error && (
                    <InlineNotification kind="error" title="" subtitle={error} lowContrast hideCloseButton />
                )}

                <form onSubmit={handleLotScan} className="flex gap-2 items-end">
                    <div className="flex-1">
                        <div className="text-xs uppercase tracking-wide opacity-70 mb-1">Scan Lot / Batch</div>
                        <div className="relative flex items-center">
                            <Barcode className="absolute left-2 z-10 opacity-50" size={16} />
                            <TextInput
                                id="lot-scan"
                                ref={lotInputRef}
                                value={lotScan}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLotScan(e.target.value)}
                                placeholder="Scan P-lot…"
                                labelText=""
                                className="pl-8 font-mono"
                                disabled={!!ctx}
                            />
                        </div>
                    </div>
                    {!ctx && (
                        <Button type="submit" kind="primary" disabled={isValidating} size="md">
                            {isValidating ? <InlineLoading description="Resolving..." /> : 'Resolve'}
                        </Button>
                    )}
                    {ctx && (
                        <Button type="button" kind="secondary" onClick={reset} size="md" renderIcon={Reset}>
                            Reset
                        </Button>
                    )}
                </form>

                {ctx && (
                    <Tile>
                        <div className="flex flex-col gap-4">
                            <div className="grid grid-cols-2 gap-3 text-sm">
                                <div><span className="opacity-60">Item</span><p className="font-mono font-semibold">{ctx.item}</p></div>
                                <div><span className="opacity-60">Operation</span><p className="font-semibold">{ctx.operation}</p></div>
                                <div><span className="opacity-60">Issued To</span><p className="font-mono font-semibold">{ctx.operator_id}</p></div>
                                <div><span className="opacity-60">Issued Weight</span><p className="font-mono font-semibold">{ctx.issued_weight?.toFixed(3)} Kg</p></div>
                            </div>

                            <div>
                                <div className="text-xs uppercase tracking-wide opacity-70 mb-1">Scan Employee (must match)</div>
                                <TextInput
                                    id="employee-scan"
                                    ref={empInputRef}
                                    value={employee}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmployee(e.target.value)}
                                    placeholder="Scan employee ID…"
                                    labelText=""
                                    invalid={empMismatch}
                                    invalidText={`Issued to ${ctx.operator_id}.`}
                                    className="font-mono"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <TextInput
                                    id="processed-weight"
                                    value={processedWeight}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setProcessedWeight(e.target.value)}
                                    placeholder="0.000"
                                    type="number"
                                    labelText="Processed Weight (Kg)"
                                    className="font-mono"
                                />
                                <TextInput
                                    id="rejected-weight"
                                    value={rejectedWeight}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRejectedWeight(e.target.value)}
                                    placeholder="0.000"
                                    type="number"
                                    labelText="Rejected Weight (Kg)"
                                    className="font-mono"
                                />
                            </div>
                            {parseFloat(rejectedWeight) > 0 && (
                                <TextArea
                                    id="rejection-reason"
                                    value={rejectionReason}
                                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setRejectionReason(e.target.value)}
                                    placeholder="Defect details…"
                                    rows={2}
                                    labelText="Rejection Details"
                                />
                            )}

                            <div className="border-t pt-3">
                                <div className="text-xs uppercase tracking-wide opacity-70 mb-1 flex items-center gap-1">
                                    <Reset size={12} /> Returned Without Processing (Kg)
                                </div>
                                <TextInput
                                    id="returned-weight"
                                    value={returnedWeight}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setReturnedWeight(e.target.value)}
                                    placeholder="0.000"
                                    type="number"
                                    labelText=""
                                    className="font-mono"
                                />
                                {parseFloat(returnedWeight) > 0 && (
                                    <p className="text-xs opacity-60 mt-1">
                                        → new sub-lot, back to {ctx.previous_operation || 'F1-Store'}
                                    </p>
                                )}
                            </div>

                            <Button
                                kind="primary"
                                onClick={handleSubmit}
                                disabled={isSubmitting || empMismatch}
                                className="mt-2"
                                renderIcon={CheckmarkFilled}
                            >
                                {isSubmitting ? 'Submitting…' : 'Complete Operation'}
                            </Button>
                        </div>
                    </Tile>
                )}

                {showResultModal && submissionResult && (
                    <Tile>
                        <div className="flex items-center gap-2 mb-3">
                            {submissionResult.status === 'Success'
                                ? <CheckmarkFilled size={20} className="text-green-600" />
                                : <InlineLoading />}
                            <span className="font-semibold">{submissionResult.status}</span>
                            <span className="font-mono text-xs opacity-60">{submissionResult.reference_id}</span>
                        </div>
                        {submissionResult.results.map((r: any) => (
                            <div key={r.target} className="flex items-center justify-between text-sm py-1">
                                <span>{r.target}</span>
                                <span className={r.status === 'Success' ? 'text-green-600' : r.status === 'Failed' ? 'text-red-600' : 'opacity-60'}>{r.status}</span>
                            </div>
                        ))}
                        {submissionResult.status === 'Success' && parseFloat(returnedWeight) > 0 && ctx && (
                            <div className="mt-3 rounded border border-emerald-300 bg-emerald-50 p-3">
                                <div className="text-xs uppercase tracking-wide text-emerald-700 mb-1">Return Sub-Lot Created</div>
                                <div className="font-mono text-lg font-bold">{ctx.batch_no}-R1</div>
                                <div className="text-xs text-emerald-700 mt-0.5">
                                    {parseFloat(returnedWeight).toFixed(3)} Kg → {ctx.previous_operation || 'F1-Store'}
                                </div>
                                <Button
                                    kind="secondary"
                                    size="sm"
                                    className="mt-2 w-full"
                                    renderIcon={Printer}
                                    onClick={() => {
                                        const barcode = `${ctx.batch_no}-R1`
                                        const target = ctx.previous_operation || 'F1-Store'
                                        const w = window.open('', '_blank', 'width=380,height=260')
                                        if (!w) return
                                        w.document.write(`<html><head><title>${barcode}</title>
                                            <style>body{font-family:monospace;padding:12px;text-align:center}
                                            .b{font-size:26px;font-weight:700;letter-spacing:1px;margin:8px 0}
                                            .m{font-size:12px;color:#444;margin:4px 0}</style>
                                            </head><body>
                                            <div class="m">RETURN SUB-LOT</div>
                                            <div class="b">${barcode}</div>
                                            <div class="m">${parseFloat(returnedWeight).toFixed(3)} Kg</div>
                                            <div class="m">→ ${target}</div>
                                            <div class="m">${format(new Date(), 'yyyy-MM-dd HH:mm')}</div>
                                            <script>window.onload=()=>{window.print();setTimeout(()=>window.close(),300)}</script>
                                            </body></html>`)
                                        w.document.close()
                                    }}
                                >
                                    Print Return Label
                                </Button>
                            </div>
                        )}
                        {submissionResult.status === 'Success' && (
                            <Button kind="primary" className="mt-3 w-full" onClick={() => { setShowResultModal(false); reset(); onComplete?.() }}>Next</Button>
                        )}
                    </Tile>
                )}
            </div>
        </ProcessScreen>
    )
}
