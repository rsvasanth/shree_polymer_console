import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    TextInput,
    TextArea,
    InlineNotification,
    Tag,
    Tile,
    InlineLoading,
    Stack,
    StructuredListWrapper,
    StructuredListHead,
    StructuredListRow,
    StructuredListCell,
    StructuredListBody,
} from '@carbon/react'
import { CheckmarkFilled, WarningFilled, Barcode, Security, Misuse, Task, Search } from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface OpRow {
    operation: string
    qc_template?: string | null
    already_inspected?: string | null
    already_result?: string | null
    gate_cleared: number
}
interface CustomerCtx {
    lot_number: string
    batch_no: string
    item: string
    mould: string
    operations: OpRow[]
}

export function CustomerInspectionEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [lotScan, setLotScan] = useState<string>('')
    const [ctx, setCtx] = useState<CustomerCtx | null>(null)
    const [selectedOp, setSelectedOp] = useState<string>('')
    const [employee, setEmployee] = useState<string>('')
    const [notes, setNotes] = useState<string>('')

    const [isValidating, setIsValidating] = useState(false)
    const [error, setError] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [recap, setRecap] = useState<{ operation: string; result: string; name: string } | null>(null)

    const [now, setNow] = useState<Date>(new Date())
    useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t) }, [])
    const lotInputRef = useRef<HTMLInputElement>(null)

    const { call: getContext } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_customer_inspection_context')
    const { call: recordInspection } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.record_customer_inspection')

    useEffect(() => { setTimeout(() => lotInputRef.current?.focus(), 50) }, [])

    const refreshContext = async (lot: string) => {
        const result = await getContext({ scan: lot }) as any
        return (result?.message || result) as { ok?: boolean; error?: string } & CustomerCtx
    }

    const handleLotScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        if (!lotScan.trim()) { setError('Scan a lot/batch'); return }
        setIsValidating(true); setError('')
        try {
            const msg = await refreshContext(lotScan.trim())
            if (!msg?.ok) { setError(msg?.error || 'Lot not recognized'); setCtx(null); return }
            setCtx(msg as CustomerCtx)
            const firstPending = msg.operations?.find(o => !o.gate_cleared)
            setSelectedOp(firstPending?.operation || msg.operations?.[0]?.operation || '')
        } catch (err: any) { setError(err.message || 'Failed to resolve lot') }
        finally { setIsValidating(false) }
    }

    const reset = () => {
        setLotScan(''); setCtx(null); setSelectedOp(''); setEmployee(''); setNotes('')
        setError(''); setRecap(null)
        setTimeout(() => lotInputRef.current?.focus(), 50)
    }

    const submit = async (result: 'Pass' | 'Fail') => {
        if (!ctx || !selectedOp) { setError('Pick an operation first'); return }
        if (result === 'Fail' && !notes.trim()) { setError('Enter the failure details'); return }
        setIsSubmitting(true); setError('')
        try {
            const opRow = ctx.operations.find(o => o.operation === selectedOp)
            const res = await recordInspection({
                lot_number: ctx.lot_number, operation: selectedOp, result, notes: notes.trim(),
                operator_id: employee.trim(), batch_no: ctx.batch_no, item: ctx.item,
                mould: ctx.mould, qc_template: opRow?.qc_template || null,
            }) as any
            const msg = res?.message || res
            if (!msg?.ok) { setError(msg?.error || 'Failed to record inspection'); return }
            setRecap({ operation: selectedOp, result: msg.result, name: msg.name })
            // Refresh the per-op context so the row shows as cleared.
            const fresh = await refreshContext(ctx.lot_number)
            if (fresh?.ok) {
                setCtx(fresh as CustomerCtx)
                // Auto-advance selection to the next pending op (if any)
                const nextPending = (fresh as CustomerCtx).operations.find(o => !o.gate_cleared)
                setSelectedOp(nextPending?.operation || '')
                setNotes('')
            }
        } catch (err: any) { setError(err.message || String(err)) }
        finally { setIsSubmitting(false) }
    }

    const today = format(now, 'yyyy-MM-dd')
    const timeStr = format(now, 'HH:mm')
    const allDone = ctx && ctx.operations.every(o => o.gate_cleared)

    return (
        <ProcessScreen
            icon={Security}
            title="Customer Inspection"
            subtitle="Per-operation gate"
            date={today}
            time={timeStr}
            onCancel={onCancel}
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
                {recap && (
                    <InlineNotification
                        kind="success"
                        lowContrast
                        hideCloseButton
                        title="Recorded"
                        subtitle={`${recap.result} for ${recap.operation} · ${recap.name}`}
                    />
                )}

                {/* Lot scan form */}
                <Tile>
                    <Stack gap={4}>
                        <form onSubmit={handleLotScan}>
                            <Stack gap={4}>
                                <div className="spp-row">
                                    <div className="spp-fill-column">
                                        <TextInput
                                            id="lot-scan-input"
                                            ref={lotInputRef}
                                            labelText="Scan Lot / Batch"
                                            value={lotScan}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLotScan(e.target.value)}
                                            placeholder="Scan P-lot…"
                                            disabled={!!ctx}
                                        />
                                    </div>
                                    {!ctx && (
                                        <Button type="submit" kind="primary" renderIcon={Search} disabled={isValidating}>
                                            {isValidating ? 'Resolving…' : 'Resolve'}
                                        </Button>
                                    )}
                                    {ctx && (
                                        <Button type="button" kind="ghost" onClick={reset}>
                                            Reset
                                        </Button>
                                    )}
                                </div>
                            </Stack>
                        </form>
                    </Stack>
                </Tile>

                {ctx && (
                    <Stack gap={5}>
                        {/* Lot context summary */}
                        <Tile>
                            <Stack gap={4}>
                                <div className="spp-field-row">
                                    <span className="spp-kv">
                                        <span className="spp-kv__label">Lot</span>
                                        <span className="spp-kv__value">{ctx.lot_number}</span>
                                    </span>
                                    <span className="spp-kv">
                                        <span className="spp-kv__label">Item</span>
                                        <span className="spp-kv__value">{ctx.item}</span>
                                    </span>
                                    <span className="spp-kv">
                                        <span className="spp-kv__label">Mould</span>
                                        <span className="spp-kv__value">{ctx.mould}</span>
                                    </span>
                                </div>

                                {/* Per-op status list */}
                                <Stack gap={2}>
                                    <h3 className="spp-section-title">
                                        <Task size={16} /> Operations Requiring Customer Inspection
                                    </h3>
                                    <StructuredListWrapper>
                                        <StructuredListBody>
                                            {ctx.operations.map(op => (
                                                <StructuredListRow
                                                    key={op.operation}
                                                    onClick={() => !op.gate_cleared && setSelectedOp(op.operation)}
                                                    className={op.gate_cleared ? '' : (selectedOp === op.operation ? 'cds--tile--is-selected' : '')}
                                                >
                                                    <StructuredListCell>
                                                        <div className="spp-row">
                                                            {op.gate_cleared
                                                                ? <CheckmarkFilled size={16} />
                                                                : <Security size={16} />
                                                            }
                                                            <span className="spp-kv__value">{op.operation}</span>
                                                            {op.qc_template && (
                                                                <span className="spp-text-secondary">({op.qc_template})</span>
                                                            )}
                                                        </div>
                                                    </StructuredListCell>
                                                    <StructuredListCell>
                                                        {op.gate_cleared
                                                            ? <Tag type="green">PASS</Tag>
                                                            : op.already_result === 'Fail'
                                                                ? <Tag type="red">Fail — redo</Tag>
                                                                : <Tag type="warm-gray">PENDING</Tag>
                                                        }
                                                    </StructuredListCell>
                                                </StructuredListRow>
                                            ))}
                                        </StructuredListBody>
                                    </StructuredListWrapper>
                                </Stack>
                            </Stack>
                        </Tile>

                        {allDone ? (
                            <Stack gap={4}>
                                <InlineNotification
                                    kind="success"
                                    lowContrast
                                    hideCloseButton
                                    title="All inspections complete"
                                    subtitle="All required customer inspections are Pass. Pickups can proceed."
                                />
                                <div className="spp-actions-end">
                                    <Button kind="primary" onClick={() => { reset(); onComplete?.() }}>
                                        Next Lot
                                    </Button>
                                </div>
                            </Stack>
                        ) : (
                            <Tile>
                                <Stack gap={5}>
                                    <TextInput
                                        id="employee-input"
                                        labelText="Inspector (optional)"
                                        value={employee}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmployee(e.target.value)}
                                        placeholder="Scan inspector ID…"
                                    />
                                    <TextArea
                                        id="notes-input"
                                        labelText="Notes / Defects"
                                        value={notes}
                                        onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setNotes(e.target.value)}
                                        placeholder="Inspection notes…"
                                        rows={3}
                                    />
                                    <div className="spp-field-row">
                                        <Button
                                            kind="primary"
                                            onClick={() => submit('Pass')}
                                            disabled={isSubmitting || !selectedOp}
                                            renderIcon={CheckmarkFilled}
                                        >
                                            {isSubmitting ? <InlineLoading description="Saving…" /> : `Pass for ${selectedOp || '—'}`}
                                        </Button>
                                        <Button
                                            kind="danger"
                                            onClick={() => submit('Fail')}
                                            disabled={isSubmitting || !selectedOp}
                                            renderIcon={Misuse}
                                        >
                                            Fail
                                        </Button>
                                    </div>
                                </Stack>
                            </Tile>
                        )}
                    </Stack>
                )}
            </Stack>
        </ProcessScreen>
    )
}
