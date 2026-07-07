import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    TextInput,
    InlineNotification,
    Tile,
} from '@carbon/react'
import {
    Barcode,
    CheckmarkFilled,
    Package,
    ArrowRight,
    Close,
    InProgress,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface U1ReceiveItem {
    ok: boolean
    error?: string
    item_code: string
    batch_no: string
    spp_batch_no: string
    lot_no: string
    warehouse: string
    available_qty: number | string
    receive_qty: string
}

interface TargetLog {
    target: string
    log_name: string
    [key: string]: unknown
}

interface InitResponse {
    status?: string
    message?: string
    target_logs?: TargetLog[]
}

interface StepResult {
    target: string
    status?: string
    message?: string
    [key: string]: unknown
}

interface DoneState {
    ref: string
    results: StepResult[]
}

function unwrapMessage<T>(value: unknown): T {
    if (value && typeof value === 'object' && 'message' in value) {
        return (value as { message: T }).message
    }
    return value as T
}

function getErrorMessage(error: unknown, fallback: string) {
    return error instanceof Error ? error.message : fallback
}

export function U1ReceiveEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const today = format(new Date(), 'yyyy-MM-dd')
    const now = format(new Date(), 'HH:mm')
    const [scan, setScan] = useState('')
    const [items, setItems] = useState<U1ReceiveItem[]>([])
    const [error, setError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const [done, setDone] = useState<DoneState | null>(null)
    const scanRef = useRef<HTMLInputElement>(null)
    const isSubmittingRef = useRef(false)

    const { call: getCtx, loading: fetching } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_lot_stock_context')
    const { call: initSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: execStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')

    useEffect(() => { setTimeout(() => scanRef.current?.focus(), 50) }, [])

    const totalQty = items.reduce((sum, item) => sum + (parseFloat(item.receive_qty) || 0), 0)

    const handleScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        if (!scan.trim() || fetching) return
        setError(null)

        // Prevent duplicate scans
        if (items.some(i => i.lot_no === scan.trim() || i.batch_no === scan.trim())) {
            setError('Lot already scanned')
            setScan('')
            return
        }

        try {
            const res = await getCtx({ scan: scan.trim(), process_code: 'U1_RECEIVE' })
            const m = unwrapMessage<Omit<U1ReceiveItem, 'receive_qty'>>(res)
            if (!m?.ok) { setError(m?.error || 'Lookup failed'); return }

            setItems(prev => [...prev, { ...m, receive_qty: String(m.available_qty || '') }])
            setScan('')
            setTimeout(() => scanRef.current?.focus(), 50)
        } catch (err: unknown) { setError(getErrorMessage(err, 'Lookup failed')) }
    }

    const removeItem = (idx: number) => {
        setItems(prev => prev.filter((_, i) => i !== idx))
    }

    const updateQty = (idx: number, qty: string) => {
        setItems(prev => prev.map((item, i) => i === idx ? { ...item, receive_qty: qty } : item))
    }

    const submit = async () => {
        if (!items.length || isSubmittingRef.current) return

        for (const item of items) {
            const n = parseFloat(item.receive_qty) || 0
            if (n <= 0) { setError(`Receive qty must be greater than zero for ${item.item_code}`); return }
            if (n > parseFloat(item.available_qty)) { setError(`Receive qty exceeds in-transit stock for ${item.item_code}`); return }
        }

        isSubmittingRef.current = true
        setSubmitting(true); setError(null)
        const ref = `U1R-${format(new Date(), 'yyyyMMddHHmmss')}`

        const payload = {
            reference_id: ref,
            metadata: { process_code: 'U1_RECEIVE', process_type: 'U1 Receive', entry_role: 'U1 Supervisor' },
            config: { company: 'Shree Polymer Products' },
            items: items.map(ctx => ({
                item_code: ctx.item_code,
                batch_no: ctx.batch_no,
                spp_batch_no: ctx.spp_batch_no,
                lot_no: ctx.lot_no,
                transit_warehouse: ctx.warehouse,
                qty_nos: parseFloat(ctx.receive_qty) || 0
            }))
        }

        try {
            const initRes = await initSubmission({ payload })
            const init = unwrapMessage<InitResponse>(initRes)
            if (init?.status !== 'Success') throw new Error(init?.message || 'Submission init failed')
            const results = await Promise.all((init?.target_logs || []).map((t: TargetLog) =>
                execStep({ log_name: t.log_name, target_info: t })
                    .then((r: unknown) => ({ target: t.target, ...unwrapMessage<Partial<StepResult>>(r) }))
                    .catch((e: unknown) => ({ target: t.target, status: 'Failed', message: getErrorMessage(e, 'Step failed') }))))
            setDone({ ref, results })
        } catch (err: unknown) { setError(getErrorMessage(err, 'Submit failed')) }
        finally { setSubmitting(false); isSubmittingRef.current = false }
    }

    const reset = () => { setScan(''); setItems([]); setDone(null); setError(null); setTimeout(() => scanRef.current?.focus(), 50) }

    return (
        <ProcessScreen icon={Package} title="U1 Receive" subtitle="Receive at Unit-1 (Complete Transit)" date={today} time={now} onCancel={onCancel}>
            <div className="p-4 space-y-4">
                {error && (
                    <InlineNotification
                        kind="error"
                        lowContrast
                        title="Error"
                        subtitle={error}
                        onCloseButtonClick={() => setError(null)}
                    />
                )}

                {!done && (
                    <>
                        <form onSubmit={handleScan} className="space-y-3">
                            <div className="flex gap-2 items-end">
                                <div className="flex-1">
                                    <TextInput
                                        id="u1r-scan"
                                        ref={scanRef}
                                        labelText="Scan In-Transit Lot"
                                        value={scan}
                                        onChange={e => setScan(e.target.value)}
                                        placeholder="Scan the lot to receive…"
                                        disabled={fetching}
                                    />
                                </div>
                                <Button type="submit" disabled={fetching} renderIcon={fetching ? InProgress : Barcode} size="md">Add</Button>
                            </div>
                        </form>

                        <div className="space-y-3 mt-6">
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-medium">Items to Receive ({items.length})</span>
                                <span className="text-xs text-muted-foreground">Scan lot, Add row, then receive all rows</span>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="rounded-sm border border-border bg-card p-3">
                                    <span className="text-xs text-muted-foreground">Total Lots</span>
                                    <div className="text-lg font-semibold tabular-nums">{items.length}</div>
                                </div>
                                <div className="rounded-sm border border-border bg-card p-3">
                                    <span className="text-xs text-muted-foreground">Total Qty (Nos)</span>
                                    <div className="text-lg font-semibold tabular-nums">{totalQty}</div>
                                </div>
                            </div>
                            {items.length === 0 ? (
                                <div className="rounded-sm border border-dashed border-border bg-muted/40 p-6 text-center text-sm text-muted-foreground">
                                    No items added yet. Scan an in-transit lot, then choose Add.
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {items.map((ctx, idx) => (
                                        <Tile key={idx} className="relative overflow-hidden">
                                            <div className="absolute top-2 right-2">
                                                <Button type="button" kind="ghost" size="sm" hasIconOnly renderIcon={Close} iconDescription={`Remove ${ctx.lot_no || ctx.batch_no || 'item'}`} onClick={() => removeItem(idx)} />
                                            </div>
                                            <div className="text-sm pt-3">
                                                <div className="grid grid-cols-2 gap-3 mb-3">
                                                    <div><span className="text-muted-foreground text-xs">Item</span><div className="font-semibold">{ctx.item_code}</div></div>
                                                    <div><span className="text-muted-foreground text-xs">Batch</span><div className="font-semibold">{ctx.batch_no}</div></div>
                                                    <div><span className="text-muted-foreground text-xs">In Transit At</span><div className="font-semibold">{ctx.warehouse}</div></div>
                                                    <div>
                                                        <span className="text-muted-foreground text-xs">Available</span>
                                                        <div className="font-semibold">
                                                            {ctx.available_qty} Nos
                                                        </div>
                                                    </div>
                                                </div>
                                                <TextInput
                                                    id={`u1r-qty-${idx}`}
                                                    labelText="Receive Qty (Nos)"
                                                    value={ctx.receive_qty}
                                                    onChange={e => updateQty(idx, e.target.value)}
                                                    size="sm"
                                                />
                                            </div>
                                        </Tile>
                                    ))}
                                </div>
                            )}
                            <Button type="button" kind="primary" className="w-full mt-4" disabled={submitting || items.length === 0} renderIcon={submitting ? InProgress : Package} onClick={submit}>
                                Receive All Items
                            </Button>
                        </div>
                    </>
                )}

                {done && (
                    <div className="space-y-3 text-center p-6">
                        <CheckmarkFilled size={48} className="text-emerald-500 mx-auto" />
                        <h3 className="text-xl font-semibold">Received at Unit-1</h3>
                        <div className="text-sm text-muted-foreground">{done.ref}</div>
                        <div className="text-left text-xs space-y-1 max-w-sm mx-auto">
                            {done.results.map((r, i: number) => (
                                <div key={i}>{r.target}: <span className={r.status === 'Success' ? 'text-emerald-600' : 'text-red-600'}>{r.status}</span>{r.message && r.status !== 'Success' ? ` — ${String(r.message).slice(0, 80)}` : ''}</div>
                            ))}
                        </div>
                        <div className="flex gap-2 justify-center">
                            <Button type="button" kind="primary" renderIcon={ArrowRight} onClick={() => { reset(); onComplete?.() }}>Done</Button>
                            <Button type="button" kind="tertiary" onClick={reset}>Another</Button>
                        </div>
                    </div>
                )}
            </div>
        </ProcessScreen>
    )
}
