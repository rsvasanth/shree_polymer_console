import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    ButtonSet,
    TextInput,
    TextArea,
    InlineNotification,
    Layer,
    Tile,
    InlineLoading,
    Modal,
    Stack,
    Tag,
} from '@carbon/react'
import {
    CheckmarkFilled,
    Cut,
    Search,
    Reset,
    Printer,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { ScanSequence } from '@/components/carbon/process/ScanSequence'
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
    const step = ctx ? 1 : 0

    return (
        <ProcessScreen
            icon={Cut}
            title="Material Processing"
            subtitle="Record finishing operation completion"
            date={today}
            time={timeStr}
            onCancel={onCancel}
            footerActions={
                <ButtonSet>
                    <Button kind="secondary" size="lg" onClick={reset} disabled={isSubmitting}>
                        Reset
                    </Button>
                    <Button
                        kind="primary"
                        size="lg"
                        renderIcon={CheckmarkFilled}
                        onClick={handleSubmit}
                        disabled={isSubmitting || empMismatch}
                    >
                        {isSubmitting ? 'Submitting…' : 'Complete Operation'}
                    </Button>
                </ButtonSet>
            }
        >
            <div className="spp-columns">
                {/* Scan panel */}
                <Tile className="spp-side-panel spp-panel">
                    <div className="spp-panel-header">
                        <h3 className="spp-panel-header__title">Scan sequence</h3>
                    </div>
                    <div className="spp-panel-body spp-panel-body--scroll">
                        <Stack gap={6}>
                            <ScanSequence
                                currentIndex={step}
                                steps={[
                                    {
                                        label: 'Lot / Batch',
                                        secondaryLabel: ctx ? `${ctx.lot_number} · ${ctx.operation}` : undefined,
                                    },
                                    { label: 'Operation weights' },
                                ]}
                            />

                            {!ctx && (
                                <Layer>
                                    <form onSubmit={handleLotScan}>
                                        <Stack gap={4}>
                                            <TextInput
                                                id="lot-scan"
                                                ref={lotInputRef}
                                                size="lg"
                                                value={lotScan}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLotScan(e.target.value)}
                                                placeholder="Scan P-lot…"
                                                labelText="Lot / batch barcode"
                                            />
                                            <Button
                                                type="submit"
                                                kind="primary"
                                                size="lg"
                                                renderIcon={Search}
                                                disabled={isValidating || !lotScan.trim()}
                                            >
                                                {isValidating ? 'Resolving…' : 'Resolve'}
                                            </Button>
                                        </Stack>
                                    </form>
                                </Layer>
                            )}

                            {ctx && (
                                <Button kind="ghost" size="lg" renderIcon={Reset} onClick={reset}>
                                    Rescan lot
                                </Button>
                            )}
                        </Stack>
                    </div>
                </Tile>

                {/* Entry panel */}
                <div className="spp-fill-column">
                    {error && (
                        <InlineNotification
                            kind="error"
                            lowContrast
                            hideCloseButton
                            title="Cannot continue"
                            subtitle={error}
                        />
                    )}

                    {!ctx && (
                        <Tile>
                            <div className="spp-empty-state">
                                <Cut size={40} />
                                <h4 className="spp-section-title">No lot loaded</h4>
                                <p className="spp-text-secondary">Scan a lot to begin the finishing operation</p>
                            </div>
                        </Tile>
                    )}

                    {ctx && (
                        <Tile>
                            <Stack gap={5}>
                                {/* Context */}
                                <div className="spp-field-row">
                                    <div className="spp-kv">
                                        <span className="spp-kv__label">Item</span>
                                        <span className="spp-kv__value">{ctx.item}</span>
                                    </div>
                                    <div className="spp-kv">
                                        <span className="spp-kv__label">Operation</span>
                                        <span className="spp-kv__value">{ctx.operation}</span>
                                    </div>
                                    <div className="spp-kv">
                                        <span className="spp-kv__label">Issued to</span>
                                        <span className="spp-kv__value">{ctx.operator_id}</span>
                                    </div>
                                    <div className="spp-kv">
                                        <span className="spp-kv__label">Issued weight</span>
                                        <span className="spp-kv__value">{ctx.issued_weight?.toFixed(3)} Kg</span>
                                    </div>
                                </div>

                                <Layer>
                                    <Stack gap={5}>
                                        {/* Employee scan */}
                                        <TextInput
                                            id="employee-scan"
                                            ref={empInputRef}
                                            size="lg"
                                            value={employee}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmployee(e.target.value)}
                                            placeholder="Scan employee ID…"
                                            labelText="Employee (must match)"
                                            invalid={empMismatch}
                                            invalidText={`Issued to ${ctx.operator_id}.`}
                                        />

                                        {/* Weights */}
                                        <div className="spp-field-row">
                                            <TextInput
                                                id="processed-weight"
                                                size="lg"
                                                value={processedWeight}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setProcessedWeight(e.target.value)}
                                                placeholder="0.000"
                                                type="number"
                                                labelText="Processed weight (Kg)"
                                            />
                                            <TextInput
                                                id="rejected-weight"
                                                size="lg"
                                                value={rejectedWeight}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRejectedWeight(e.target.value)}
                                                placeholder="0.000"
                                                type="number"
                                                labelText="Rejected weight (Kg)"
                                            />
                                        </div>

                                        {parseFloat(rejectedWeight) > 0 && (
                                            <TextArea
                                                id="rejection-reason"
                                                value={rejectionReason}
                                                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setRejectionReason(e.target.value)}
                                                placeholder="Defect details…"
                                                rows={2}
                                                labelText="Rejection details"
                                            />
                                        )}

                                        {/* Returned weight */}
                                        <TextInput
                                            id="returned-weight"
                                            size="lg"
                                            value={returnedWeight}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setReturnedWeight(e.target.value)}
                                            placeholder="0.000"
                                            type="number"
                                            labelText="Returned without processing (Kg)"
                                            helperText={
                                                parseFloat(returnedWeight) > 0
                                                    ? `→ new sub-lot, back to ${ctx.previous_operation || 'F1-Store'}`
                                                    : undefined
                                            }
                                        />
                                    </Stack>
                                </Layer>
                            </Stack>
                        </Tile>
                    )}
                </div>
            </div>

            {/* Result modal */}
            <Modal
                open={showResultModal}
                onRequestClose={() => { setShowResultModal(false); reset(); onComplete?.() }}
                primaryButtonText="Next"
                onRequestSubmit={() => { setShowResultModal(false); reset(); onComplete?.() }}
                modalHeading="Operation Complete"
            >
                <Stack gap={5}>
                    <InlineNotification
                        kind={submissionResult?.status === 'Success' ? 'success' : submissionResult?.status === 'Failed' ? 'error' : 'info'}
                        lowContrast
                        hideCloseButton
                        title={submissionResult?.status || 'Processing'}
                        subtitle={`Reference ${submissionResult?.reference_id ?? ''}`}
                    />
                    {submissionResult?.results && (
                        <Stack gap={3}>
                            {submissionResult.results.map((r: any) => (
                                <div key={r.target} className="spp-row spp-row--between">
                                    <span>{r.target}</span>
                                    {r.status === 'Pending' || r.status === 'Processing' ? (
                                        <InlineLoading description={r.status} />
                                    ) : (
                                        <Tag type={r.status === 'Success' ? 'green' : 'red'}>{r.status}</Tag>
                                    )}
                                </div>
                            ))}
                        </Stack>
                    )}
                    {submissionResult?.status === 'Success' && parseFloat(returnedWeight) > 0 && ctx && (
                        <Stack gap={3}>
                            <InlineNotification
                                kind="success"
                                lowContrast
                                hideCloseButton
                                title="Return sub-lot created"
                                subtitle={`${ctx.batch_no}-R1 · ${parseFloat(returnedWeight).toFixed(3)} Kg → ${ctx.previous_operation || 'F1-Store'}`}
                            />
                            <Button
                                kind="secondary"
                                size="sm"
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
                        </Stack>
                    )}
                </Stack>
            </Modal>
        </ProcessScreen>
    )
}
