import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    ButtonSet,
    TextInput,
    InlineNotification,
    Tile,
    Layer,
    Select,
    SelectItem,
    InlineLoading,
    Stack,
    Tag,
    Modal,
} from '@carbon/react'
import {
    Barcode,
    ArrowRight,
    Box,
    Search,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface OperationState {
    operation: string
    is_mandatory?: number
    requires_customer_inspection: number
    qc_template?: string | null
    gate_cleared: number
    is_done: number
}

interface PickupContext {
    lot_number: string
    batch_no: string
    item: string
    mould: string
    definition: string
    f_item?: string
    operations: string[]
    operation_states: OperationState[]
    operations_done: string[]
    next_operations: string[]
    is_first_pickup: number
    previous_operation: string
    has_pending_customer_inspection: number
    available_qty?: number
    stock_uom?: string
}

export function FinishingPickupEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [lotScan, setLotScan] = useState<string>('')
    const [ctx, setCtx] = useState<PickupContext | null>(null)

    const [operation, setOperation] = useState<string>('')
    const [employee, setEmployee] = useState<string>('')
    const [weight, setWeight] = useState<string>('')

    const [isValidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showResultModal, setShowResultModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)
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
    const { call: getContext } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_finishing_pickup_context')

    useEffect(() => {
        setTimeout(() => lotInputRef.current?.focus(), 50)
    }, [])

    const handleLotScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        if (!lotScan.trim()) {
            setError('Scan a finishing lot/batch')
            return
        }
        setIsValidating(true)
        setError('')
        try {
            const result = await getContext({ scan: lotScan.trim() }) as any
            let msg = result?.message || result
            if (!msg?.ok && msg?.status === 'NeedsConfirmation' && msg?.is_mr_stock) {
                if (!window.confirm(msg.message || 'This lot came from Material Receipt with no Work Plan. Accept it?')) {
                    setLotScan('')
                    return
                }
                const cres = await getContext({ scan: lotScan.trim(), accept_mr: true }) as any
                msg = cres?.message || cres
            }
            if (!msg?.ok) {
                setError(msg?.error || 'Lot not recognized')
                setCtx(null)
                return
            }
            setCtx(msg as PickupContext)
            setOperation((msg.next_operations && msg.next_operations[0]) || '')
            setTimeout(() => empInputRef.current?.focus(), 50)
        } catch (err: any) {
            setError(err.message || 'Failed to resolve lot')
        } finally {
            setIsValidating(false)
        }
    }

    const reset = () => {
        setLotScan('')
        setCtx(null)
        setOperation('')
        setEmployee('')
        setWeight('')
        setError('')
        referenceIdRef.current = null
        setTimeout(() => lotInputRef.current?.focus(), 50)
    }

    const generatePayload = () => {
        if (!ctx || !operation) return null
        if (!referenceIdRef.current) referenceIdRef.current = `FPE-${ctx.lot_number}-${Date.now()}`
        const referenceID = referenceIdRef.current
        return {
            reference_id: referenceID,
            metadata: { process_code: 'FINISHING_PICKUP', entry_role: 'Finishing Operator' },
            config: { company: 'Shree Polymer Products' },
            entry_date: format(now, 'yyyy-MM-dd'),
            scan_lot_number: ctx.lot_number,
            lot_number: ctx.lot_number,
            batch_no: ctx.batch_no,
            spp_batch_no: ctx.lot_number,
            mould: ctx.mould,
            product_mould_definition: ctx.definition,
            item: ctx.item,
            operation,
            is_first_pickup: ctx.is_first_pickup,
            previous_operation: ctx.previous_operation,
            operator_id: employee.trim(),
            product_weight: parseFloat(weight) || 0,
        }
    }

    const handleSubmit = async () => {
        if (!ctx) { setError('Scan a lot first'); return }
        if (!operation) { setError('Select an operation'); return }
        const opState = ctx.operation_states?.find(s => s.operation === operation)
        if (opState?.requires_customer_inspection && !opState.gate_cleared) {
            setError(
                `SPP QC inspection required for "${operation}"`
                + (opState.qc_template ? ` (template ${opState.qc_template})` : '')
                + ' — complete it in Customer Inspection before issuing this pickup.'
            )
            return
        }
        if (!employee.trim()) { setError('Scan the employee this is issued to'); return }
        if (!(parseFloat(weight) > 0)) { setError('Enter the issued weight (Kg)'); return }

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

    return (
        <ProcessScreen
            icon={Box}
            title="Product Pickup"
            subtitle="Issue P-material into Finishing"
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
                        renderIcon={Barcode}
                        onClick={handleSubmit}
                        disabled={isSubmitting || !ctx}
                    >
                        {isSubmitting ? 'Processing…' : 'Issue to Finishing'}
                    </Button>
                </ButtonSet>
            }
        >
            <Stack gap={5}>
                {error && (
                    <InlineNotification
                        kind="error"
                        lowContrast
                        hideCloseButton
                        title="Cannot continue"
                        subtitle={error}
                    />
                )}

                {/* Lot scan */}
                <Tile>
                    <Layer>
                        <form onSubmit={handleLotScan}>
                            <Stack gap={4}>
                                <TextInput
                                    id="lot-scan"
                                    size="lg"
                                    labelText="Scan Lot / Batch"
                                    ref={lotInputRef}
                                    value={lotScan}
                                    onChange={e => setLotScan(e.target.value)}
                                    placeholder="Scan P-lot…"
                                    disabled={!!ctx}
                                />
                                {!ctx && (
                                    <div className="spp-row">
                                        <Button
                                            type="submit"
                                            kind="primary"
                                            size="lg"
                                            renderIcon={isValidating ? undefined : Search}
                                            disabled={isValidating || !lotScan.trim()}
                                        >
                                            {isValidating ? <InlineLoading description="Resolving…" /> : 'Resolve'}
                                        </Button>
                                    </div>
                                )}
                            </Stack>
                        </form>
                    </Layer>
                </Tile>

                {ctx && (
                    <Tile>
                        <Stack gap={5}>
                            {/* Resolved context */}
                            <div className="spp-field-row">
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Item</span>
                                    <span className="spp-kv__value">{ctx.item}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Mould</span>
                                    <span className="spp-kv__value">{ctx.mould}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Batch</span>
                                    <span className="spp-kv__value">{ctx.batch_no}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Available</span>
                                    <span className="spp-kv__value">{Number(ctx.available_qty ?? 0).toFixed(3)} {ctx.stock_uom || 'Kg'}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Stage</span>
                                    <span className="spp-kv__value">{ctx.is_first_pickup ? 'First pickup (F1-Store → F1-Finishing)' : `Re-tag (after ${ctx.previous_operation})`}</span>
                                </div>
                            </div>

                            {/* Operation route progress */}
                            <div className="spp-row">
                                {ctx.operations.map((op, i) => (
                                    <span key={op} className="spp-row">
                                        <Tag
                                            type={
                                                ctx.operations_done.includes(op) ? 'green'
                                                    : op === operation ? 'blue'
                                                        : 'gray'
                                            }
                                        >
                                            {op}
                                        </Tag>
                                        {i < ctx.operations.length - 1 && <ArrowRight size={12} />}
                                    </span>
                                ))}
                            </div>

                            {ctx.has_pending_customer_inspection ? (
                                <InlineNotification
                                    kind="warning"
                                    lowContrast
                                    hideCloseButton
                                    title="Inspection gate"
                                    subtitle="One or more operations on this lot require an SPP QC inspection. Open Customer Inspection to clear the gate before picking those ops."
                                />
                            ) : null}

                            <Layer>
                                <Stack gap={5}>
                                    <Select
                                        id="operation-select"
                                        size="lg"
                                        labelText="Operation"
                                        value={operation}
                                        onChange={e => setOperation(e.target.value)}
                                    >
                                        <SelectItem value="" text="Select operation" />
                                        {ctx.operations.map(op => (
                                            <SelectItem
                                                key={op}
                                                value={op}
                                                text={op}
                                                disabled={ctx.operations_done.includes(op)}
                                            />
                                        ))}
                                    </Select>

                                    <TextInput
                                        id="employee-input"
                                        size="lg"
                                        labelText="Issued To (Employee)"
                                        ref={empInputRef}
                                        value={employee}
                                        onChange={e => setEmployee(e.target.value)}
                                        placeholder="Scan employee ID…"
                                    />

                                    <TextInput
                                        id="weight-input"
                                        size="lg"
                                        labelText="Issued Weight (Kg)"
                                        value={weight}
                                        onChange={e => setWeight(e.target.value)}
                                        placeholder="0.000"
                                        type="number"
                                        step="0.001"
                                    />
                                </Stack>
                            </Layer>
                        </Stack>
                    </Tile>
                )}
            </Stack>

            {/* Submission result modal */}
            <Modal
                open={showResultModal}
                onRequestClose={() => { setShowResultModal(false); reset(); onComplete?.() }}
                primaryButtonText="Next Lot"
                onRequestSubmit={() => { setShowResultModal(false); reset(); onComplete?.() }}
                modalHeading="Pickup Issued"
            >
                <Stack gap={5}>
                    {submissionResult && (
                        <>
                            {submissionResult.status === 'Success' ? (
                                <InlineNotification
                                    kind="success"
                                    lowContrast
                                    hideCloseButton
                                    title="Pickup issued"
                                    subtitle={`Reference ${submissionResult.reference_id}`}
                                />
                            ) : (
                                <InlineNotification
                                    kind="info"
                                    lowContrast
                                    hideCloseButton
                                    title={submissionResult.status}
                                    subtitle={`Reference ${submissionResult.reference_id}`}
                                />
                            )}
                            <Stack gap={3}>
                                {submissionResult.results.map((r: any) => (
                                    <div key={r.target} className="spp-row spp-row--between">
                                        <span>{r.target}</span>
                                        {r.status === 'Pending' || r.status === 'Processing' ? (
                                            <InlineLoading description={r.status} />
                                        ) : (
                                            <Tag type={r.status === 'Success' ? 'green' : r.status === 'Failed' ? 'red' : 'gray'}>
                                                {r.status}
                                            </Tag>
                                        )}
                                    </div>
                                ))}
                            </Stack>
                        </>
                    )}
                </Stack>
            </Modal>
        </ProcessScreen>
    )
}
