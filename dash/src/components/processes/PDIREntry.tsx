import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    ButtonSet,
    TextInput,
    TextArea,
    InlineNotification,
    Tile,
    Layer,
    InlineLoading,
    Modal,
    Stack,
    Tag,
} from '@carbon/react'
import { Certificate, ArrowRight, Search, Reset } from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { ScanSequence } from '@/components/carbon/process/ScanSequence'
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
    const referenceIdRef = useRef<string | null>(null)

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
        setRejectionReason(''); setError(''); referenceIdRef.current = null
        setTimeout(() => lotInputRef.current?.focus(), 50)
    }

    const generatePayload = () => {
        if (!ctx) return null
        if (!referenceIdRef.current) referenceIdRef.current = `PDIR-${ctx.lot_number}-${Date.now()}`
        return {
            reference_id: referenceIdRef.current,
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

    const today = format(now, 'yyyy-MM-dd')
    const timeStr = format(now, 'HH:mm')
    const good = (parseFloat(inspectedWeight) || 0) - (parseFloat(rejectedWeight) || 0)
    const step = ctx ? 1 : 0

    return (
        <ProcessScreen
            icon={Certificate}
            title="PDIR"
            subtitle="Pre-Dispatch Inspection — P → F"
            date={today}
            time={timeStr}
            onCancel={onCancel}
            footerActions={
                <ButtonSet>
                    <Button kind="secondary" size="lg" onClick={reset} disabled={isSubmitting || !ctx}>
                        Reset
                    </Button>
                    <Button
                        kind="primary"
                        size="lg"
                        renderIcon={Certificate}
                        onClick={handleSubmit}
                        disabled={isSubmitting}
                    >
                        {isSubmitting ? 'Submitting…' : 'Complete PDIR (P → F)'}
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
                                        secondaryLabel: ctx ? `${ctx.lot_number} · ${ctx.item}` : undefined,
                                    },
                                    { label: 'Inspection weights' },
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
                                <Certificate size={40} />
                                <h4 className="spp-section-title">No lot loaded</h4>
                                <p className="spp-text-secondary">Scan a lot to begin pre-dispatch inspection</p>
                            </div>
                        </Tile>
                    )}

                    {ctx && (
                        <Tile>
                            <Stack gap={5}>
                                {/* Context info */}
                                <div className="spp-field-row">
                                    <div className="spp-kv">
                                        <span className="spp-kv__label">Item</span>
                                        <span className="spp-kv__value">{ctx.item}</span>
                                    </div>
                                    <div className="spp-kv">
                                        <span className="spp-kv__label">Mould</span>
                                        <span className="spp-kv__value">{ctx.mould}</span>
                                    </div>
                                </div>

                                <div className="spp-row">
                                    <span className="spp-kv__label">{ctx.batch_no}</span>
                                    <ArrowRight size={12} />
                                    <Tag type="green" size="sm">{ctx.fg_batch}</Tag>
                                    <span className="spp-text-secondary">P → F manufacture</span>
                                </div>

                                {/* Weights */}
                                <Layer>
                                    <div className="spp-field-row">
                                        <TextInput
                                            id="inspected-weight"
                                            size="lg"
                                            value={inspectedWeight}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setInspectedWeight(e.target.value)}
                                            placeholder="0.000"
                                            type="number"
                                            labelText="Inspected weight (Kg)"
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
                                            size="lg"
                                            value={rejectionReason}
                                            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setRejectionReason(e.target.value)}
                                            placeholder="Defect details…"
                                            rows={2}
                                            labelText="Rejection details"
                                        />
                                    )}
                                </Layer>

                                {good > 0 && (
                                    <p className="spp-text-secondary">
                                        Good <strong>{good.toFixed(3)} Kg</strong> → {ctx.fg_batch} in F1-Store · Rejected → F1-Rejection
                                    </p>
                                )}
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
                modalHeading="PDIR Complete"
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
                </Stack>
            </Modal>
        </ProcessScreen>
    )
}
