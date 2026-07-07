import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { PackageOpen } from 'lucide-react'
import {
    Button,
    TextInput,
    InlineNotification,
    Tile,
    Select,
    SelectItem,
    InlineLoading,
} from '@carbon/react'
import {
    CheckmarkFilled,
    ErrorFilled,
    Barcode,
    ArrowRight,
    ShieldAlert,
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
        <ProcessScreen icon={PackageOpen} title="Product Pickup" subtitle="Issue P-material into Finishing" date={today} time={timeStr} onCancel={onCancel}>
            <div className="flex flex-col gap-4 max-w-2xl">
                {error && (
                    <InlineNotification
                        kind="error"
                        title={error}
                        lowContrast
                        hideCloseButton
                    />
                )}

                {/* Scan lot */}
                <form onSubmit={handleLotScan} className="flex gap-2 items-end">
                    <div className="flex-1">
                        <label className="text-xs uppercase tracking-wide opacity-70 block mb-1">Scan Lot / Batch</label>
                        <div className="relative">
                            <Barcode size={16} className="absolute left-2 top-1/2 -translate-y-1/2 opacity-50" />
                            <TextInput
                                id="lot-scan"
                                labelText=""
                                ref={lotInputRef}
                                value={lotScan}
                                onChange={e => setLotScan(e.target.value)}
                                placeholder="Scan P-lot…"
                                className="pl-8 font-mono"
                                disabled={!!ctx}
                            />
                        </div>
                    </div>
                    {!ctx && (
                        <Button type="submit" disabled={isValidating} kind="primary">
                            {isValidating ? <InlineLoading /> : 'Resolve'}
                        </Button>
                    )}
                    {ctx && <Button type="button" kind="secondary" onClick={reset}>Reset</Button>}
                </form>

                {ctx && (
                    <Tile>
                        <div className="flex flex-col gap-4 pt-2">
                            {/* Resolved context */}
                            <div className="grid grid-cols-2 gap-3 text-sm">
                                <div><span className="opacity-60">Item</span><p className="font-mono font-semibold">{ctx.item}</p></div>
                                <div><span className="opacity-60">Mould</span><p className="font-mono font-semibold">{ctx.mould}</p></div>
                                <div><span className="opacity-60">Batch</span><p className="font-mono font-semibold">{ctx.batch_no}</p></div>
                                <div><span className="opacity-60">Available</span><p className="font-mono font-semibold">{Number(ctx.available_qty ?? 0).toFixed(3)} {ctx.stock_uom || 'Kg'}</p></div>
                                <div className="col-span-2"><span className="opacity-60">Stage</span><p className="font-semibold">{ctx.is_first_pickup ? 'First pickup (F1-Store → F1-Finishing)' : `Re-tag (after ${ctx.previous_operation})`}</p></div>
                            </div>

                            {/* Operation route progress */}
                            <div className="flex flex-wrap gap-1 items-center text-xs">
                                {ctx.operations.map((op, i) => (
                                    <span key={op} className="flex items-center gap-1">
                                        <span className={`px-2 py-0.5 rounded ${ctx.operations_done.includes(op) ? 'bg-green-100 text-green-700' : op === operation ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>{op}</span>
                                        {i < ctx.operations.length - 1 && <ArrowRight size={12} className="opacity-40" />}
                                    </span>
                                ))}
                            </div>

                            {ctx.has_pending_customer_inspection ? (
                                <InlineNotification
                                    kind="warning"
                                    title="One or more operations on this lot require an SPP QC inspection. Open Customer Inspection to clear the gate before picking those ops."
                                    lowContrast
                                    hideCloseButton
                                />
                            ) : null}
                            <div>
                                <label className="text-xs uppercase tracking-wide opacity-70 block mb-1">Operation</label>
                                <Select
                                    id="operation-select"
                                    labelText=""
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
                            </div>
                            <div>
                                <TextInput
                                    id="employee-input"
                                    labelText="Issued To (Employee)"
                                    ref={empInputRef}
                                    value={employee}
                                    onChange={e => setEmployee(e.target.value)}
                                    placeholder="Scan employee ID…"
                                    className="font-mono"
                                />
                            </div>
                            <div>
                                <TextInput
                                    id="weight-input"
                                    labelText="Issued Weight (Kg)"
                                    value={weight}
                                    onChange={e => setWeight(e.target.value)}
                                    placeholder="0.000"
                                    type="number"
                                    step="0.001"
                                    className="font-mono"
                                />
                            </div>
                            <Button onClick={handleSubmit} disabled={isSubmitting} kind="primary" className="mt-2">
                                {isSubmitting ? <InlineLoading description="Issuing..." /> : 'Issue to Finishing'}
                            </Button>
                        </div>
                    </Tile>
                )}

                {showResultModal && submissionResult && (
                    <Tile>
                        <div>
                            <div className="flex items-center gap-2 mb-3">
                                {submissionResult.status === 'Success' ? <CheckmarkFilled size={20} className="text-green-600" /> : <InlineLoading />}
                                <span className="font-semibold">{submissionResult.status}</span>
                                <span className="font-mono text-xs opacity-60">{submissionResult.reference_id}</span>
                            </div>
                            {submissionResult.results.map((r: any) => (
                                <div key={r.target} className="flex items-center justify-between text-sm py-1">
                                    <span>{r.target}</span>
                                    <span className={r.status === 'Success' ? 'text-green-600' : r.status === 'Failed' ? 'text-red-600' : 'opacity-60'}>{r.status}</span>
                                </div>
                            ))}
                            {submissionResult.status === 'Success' && (
                                <Button kind="primary" className="mt-3 w-full" onClick={() => { setShowResultModal(false); reset(); onComplete?.() }}>Next Lot</Button>
                            )}
                        </div>
                    </Tile>
                )}
            </div>
        </ProcessScreen>
    )
}
