import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Button, TextInput, TextArea, InlineNotification, Tag, Tile, InlineLoading } from '@carbon/react'
import { CheckmarkFilled, WarningFilled, Barcode, Security, Misuse, Task } from '@carbon/icons-react'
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
        <ProcessScreen icon={Security} title="Customer Inspection" subtitle="Per-operation gate" date={today} time={timeStr} onCancel={onCancel}>
            <div className="flex flex-col gap-4 max-w-3xl">
                {error && (
                    <InlineNotification
                        kind="error"
                        lowContrast
                        hideCloseButton
                        title="Error"
                        subtitle={error}
                    />
                )}
                {recap && (
                    <InlineNotification
                        kind="success"
                        lowContrast
                        hideCloseButton
                        title=""
                        subtitle={`Recorded ${recap.result} for ${recap.operation} · ${recap.name}`}
                    />
                )}

                <form onSubmit={handleLotScan} className="flex gap-2 items-end">
                    <div className="flex-1">
                        <span className="text-xs uppercase tracking-wide opacity-70 block mb-1">Scan Lot / Batch</span>
                        <div className="relative">
                            <Barcode className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 opacity-50" />
                            <TextInput
                                id="lot-scan-input"
                                labelText=""
                                ref={lotInputRef}
                                value={lotScan}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLotScan(e.target.value)}
                                placeholder="Scan P-lot…"
                                className="pl-8 font-mono"
                                disabled={!!ctx}
                            />
                        </div>
                    </div>
                    {!ctx && (
                        <Button type="submit" kind="primary" disabled={isValidating}>
                            {isValidating ? <InlineLoading description="Resolving…" /> : 'Resolve'}
                        </Button>
                    )}
                    {ctx && <Button type="button" kind="ghost" onClick={reset}>Reset</Button>}
                </form>

                {ctx && (
                    <Tile>
                        <div className="pt-6 flex flex-col gap-4">
                            <div className="grid grid-cols-3 gap-3 text-sm">
                                <div><span className="opacity-60">Lot</span><p className="font-mono font-semibold">{ctx.lot_number}</p></div>
                                <div><span className="opacity-60">Item</span><p className="font-mono font-semibold">{ctx.item}</p></div>
                                <div><span className="opacity-60">Mould</span><p className="font-mono font-semibold">{ctx.mould}</p></div>
                            </div>

                            {/* Per-op status list */}
                            <div className="border rounded">
                                <div className="px-3 py-2 text-xs uppercase tracking-wide opacity-60 border-b flex items-center gap-2"><Task size={12} /> Operations Requiring Customer Inspection</div>
                                {ctx.operations.map(op => (
                                    <button
                                        key={op.operation}
                                        type="button"
                                        onClick={() => !op.gate_cleared && setSelectedOp(op.operation)}
                                        disabled={!!op.gate_cleared}
                                        className={`w-full flex items-center justify-between px-3 py-2 text-sm border-b last:border-b-0 ${
                                            op.gate_cleared
                                                ? 'bg-green-50 text-green-700 cursor-default'
                                                : selectedOp === op.operation ? 'bg-blue-50' : 'hover:bg-muted/50'
                                        }`}
                                    >
                                        <div className="flex items-center gap-2">
                                            {op.gate_cleared ? <CheckmarkFilled size={16} className="text-green-600" /> : <Security size={16} className="opacity-50" />}
                                            <span className="font-medium">{op.operation}</span>
                                            {op.qc_template && <span className="text-xs opacity-60 font-mono">({op.qc_template})</span>}
                                        </div>
                                        <span className="text-xs font-semibold uppercase">
                                            {op.gate_cleared ? 'PASS' : op.already_result === 'Fail' ? 'Fail — redo' : 'PENDING'}
                                        </span>
                                    </button>
                                ))}
                            </div>

                            {allDone ? (
                                <InlineNotification
                                    kind="success"
                                    lowContrast
                                    hideCloseButton
                                    title=""
                                    subtitle="All required customer inspections are Pass. Pickups can proceed."
                                />
                            ) : (
                                <>
                                    <div>
                                        <span className="text-xs uppercase tracking-wide opacity-70 block mb-1">Inspector (optional)</span>
                                        <TextInput
                                            id="employee-input"
                                            labelText=""
                                            value={employee}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmployee(e.target.value)}
                                            placeholder="Scan inspector ID…"
                                            className="font-mono"
                                        />
                                    </div>
                                    <div>
                                        <span className="text-xs uppercase tracking-wide opacity-70 block mb-1">Notes / Defects</span>
                                        <TextArea
                                            id="notes-input"
                                            labelText=""
                                            value={notes}
                                            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setNotes(e.target.value)}
                                            placeholder="Inspection notes…"
                                            rows={3}
                                        />
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                        <Button kind="primary" onClick={() => submit('Pass')} disabled={isSubmitting || !selectedOp} className="bg-green-600 hover:bg-green-700" renderIcon={CheckmarkFilled}>
                                            {isSubmitting ? <InlineLoading description="Saving…" /> : `Pass for ${selectedOp || '—'}`}
                                        </Button>
                                        <Button kind="danger" onClick={() => submit('Fail')} disabled={isSubmitting || !selectedOp} renderIcon={Misuse}>
                                            Fail
                                        </Button>
                                    </div>
                                </>
                            )}

                            {allDone && (
                                <Button kind="primary" className="mt-1 w-full" onClick={() => { reset(); onComplete?.() }}>Next Lot</Button>
                            )}
                        </div>
                    </Tile>
                )}
            </div>
        </ProcessScreen>
    )
}
