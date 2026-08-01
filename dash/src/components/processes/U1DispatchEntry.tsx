import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    ButtonSet,
    TextInput,
    InlineNotification,
    InlineLoading,
    Layer,
    Tile,
    Tag,
    Stack,
} from '@carbon/react'
import {
    Barcode,
    DeliveryTruck,
    ArrowRight,
    Close,
    Printer,
    InProgress,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface U1DispatchItem {
    ok: boolean
    error?: string
    item_code: string
    batch_no: string
    spp_batch_no: string
    lot_no: string
    warehouse: string
    available_qty: number | string
    dispatch_qty: string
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

export function U1DispatchEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const today = format(new Date(), 'yyyy-MM-dd')
    const now = format(new Date(), 'HH:mm')
    const [scan, setScan] = useState('')
    const [vehicle, setVehicle] = useState('')
    const [items, setItems] = useState<U1DispatchItem[]>([])
    const [error, setError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const [done, setDone] = useState<DoneState | null>(null)
    const scanRef = useRef<HTMLInputElement>(null)
    const isSubmittingRef = useRef(false)

    const { call: getCtx, loading: fetching } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_lot_stock_context')
    const { call: initSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: execStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')
    const { call: renderU1Challan } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.render_u1_challan')

    useEffect(() => { setTimeout(() => scanRef.current?.focus(), 50) }, [])

    const totalQty = items.reduce((sum, item) => sum + (parseFloat(item.dispatch_qty) || 0), 0)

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
            const res = await getCtx({ scan: scan.trim(), process_code: 'U1_DISPATCH' })
            const m = unwrapMessage<Omit<U1DispatchItem, 'dispatch_qty'>>(res)
            if (!m?.ok) { setError(m?.error || 'Lookup failed'); return }

            setItems(prev => [...prev, { ...m, dispatch_qty: String(m.available_qty || '') }])
            setScan('')
            setTimeout(() => scanRef.current?.focus(), 50)
        } catch (err: unknown) { setError(getErrorMessage(err, 'Lookup failed')) }
    }

    const removeItem = (idx: number) => {
        setItems(prev => prev.filter((_, i) => i !== idx))
    }

    const updateQty = (idx: number, qty: string) => {
        setItems(prev => prev.map((item, i) => i === idx ? { ...item, dispatch_qty: qty } : item))
    }

    const submit = async () => {
        if (!items.length || isSubmittingRef.current) return

        // Validate quantities
        for (const item of items) {
            const n = parseFloat(item.dispatch_qty) || 0
            if (n <= 0) { setError(`Dispatch qty must be greater than zero for ${item.item_code}`); return }
            if (n > parseFloat(item.available_qty)) { setError(`Dispatch qty exceeds available stock for ${item.item_code}`); return }
        }

        isSubmittingRef.current = true
        setSubmitting(true); setError(null)
        const ref = `U1D-${format(new Date(), 'yyyyMMddHHmmss')}`

        const payload = {
            reference_id: ref,
            metadata: { process_code: 'U1_DISPATCH', process_type: 'U1 Dispatch', entry_role: 'Despatch Operator' },
            config: { company: 'Shree Polymer Products' },
            vehicle_no: vehicle.trim(),
            items: items.map(ctx => ({
                item_code: ctx.item_code,
                batch_no: ctx.batch_no,
                spp_batch_no: ctx.spp_batch_no,
                lot_no: ctx.lot_no,
                source_warehouse: ctx.warehouse,
                qty_nos: parseFloat(ctx.dispatch_qty) || 0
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
        <ProcessScreen
            icon={DeliveryTruck}
            title="U1 Dispatch"
            subtitle="Dispatch to Unit-1 (In Transit)"
            date={today}
            time={now}
            onCancel={onCancel}
            footerActions={
                done ? (
                    <ButtonSet>
                        <Button
                            kind="secondary"
                            size="lg"
                            renderIcon={Printer}
                            onClick={async () => {
                                try {
                                    const res = await renderU1Challan({ reference_id: done.ref }) as any
                                    const html = res?.message ?? res
                                    if (!html || typeof html !== 'string') { setError('Could not render the delivery challan'); return }
                                    const w = window.open('', '_blank', 'width=980,height=720')
                                    if (!w) { setError('Popup blocked — allow popups to print the challan'); return }
                                    w.document.write(html); w.document.close(); w.focus()
                                    setTimeout(() => w.print(), 300)
                                } catch (e: any) {
                                    setError(e?.message || 'Failed to render the delivery challan')
                                }
                            }}
                        >
                            Print challan
                        </Button>
                        <Button kind="tertiary" size="lg" onClick={reset}>Another</Button>
                        <Button kind="primary" size="lg" renderIcon={ArrowRight} onClick={() => { reset(); onComplete?.() }}>
                            Done
                        </Button>
                    </ButtonSet>
                ) : (
                    <ButtonSet>
                        <Button kind="secondary" size="lg" onClick={onCancel} disabled={submitting}>Abort process</Button>
                        <Button
                            type="button"
                            kind="primary"
                            size="lg"
                            disabled={submitting || items.length === 0}
                            renderIcon={submitting ? InProgress : DeliveryTruck}
                            onClick={submit}
                        >
                            {submitting ? 'Processing…' : 'Dispatch All Items'}
                        </Button>
                    </ButtonSet>
                )
            }
        >

            {!done && (
                <div className="spp-process-body--scrollable">
                    {error && (
                        <InlineNotification
                            kind="error"
                            lowContrast
                            title="Cannot continue"
                            subtitle={error}
                            onCloseButtonClick={() => setError(null)}
                        />
                    )}

                    <form onSubmit={handleScan}>
                        <TextInput
                            id="u1d-vehicle"
                            size="lg"
                            labelText="Vehicle No"
                            value={vehicle}
                            onChange={e => setVehicle(e.target.value)}
                            placeholder="Vehicle number (optional)"
                        />
                        <div className="spp-row">
                            <div className="spp-fill-column">
                                <TextInput
                                    id="u1d-scan"
                                    ref={scanRef}
                                    size="lg"
                                    labelText="Scan Lot / Batch"
                                    value={scan}
                                    onChange={e => setScan(e.target.value)}
                                    placeholder="Scan the lot to dispatch…"
                                    disabled={fetching}
                                />
                            </div>
                            <Button type="submit" disabled={fetching} renderIcon={fetching ? InProgress : Barcode} size="lg">Add</Button>
                        </div>
                    </form>

                    <div className="spp-row spp-row--between">
                        <span className="spp-section-title">Items to Dispatch ({items.length})</span>
                        <div className="spp-kv">
                            <span className="spp-kv__label">Total Qty (Nos)</span>
                            <span className="spp-kv__value">{totalQty}</span>
                        </div>
                    </div>

                    {items.length === 0 ? (
                        <div className="spp-empty-state">
                            <p className="spp-text-secondary">No items added yet. Scan a lot or batch, then choose Add.</p>
                        </div>
                    ) : (
                        <div>
                            {items.map((ctx, idx) => (
                                <Tile key={idx}>
                                    <div className="spp-row spp-row--between">
                                        <div>
                                            <div className="spp-kv"><span className="spp-kv__label">Item</span><span className="spp-kv__value">{ctx.item_code}</span></div>
                                            <div className="spp-kv"><span className="spp-kv__label">Batch</span><span className="spp-kv__value">{ctx.batch_no}</span></div>
                                            <div className="spp-kv"><span className="spp-kv__label">From</span><span className="spp-kv__value">{ctx.warehouse}</span></div>
                                            <div className="spp-kv"><span className="spp-kv__label">Available</span><span className="spp-kv__value">{ctx.available_qty} Nos</span></div>
                                        </div>
                                        <Button type="button" kind="ghost" size="sm" hasIconOnly renderIcon={Close} iconDescription={`Remove ${ctx.lot_no || ctx.batch_no || 'item'}`} onClick={() => removeItem(idx)} />
                                    </div>
                                    <Layer>
                                        <TextInput id={`u1d-qty-${idx}`} labelText="Dispatch Qty (Nos)" value={ctx.dispatch_qty} onChange={e => updateQty(idx, e.target.value)} size="lg" />
                                    </Layer>
                                </Tile>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {done && (
                <Stack gap={5}>
                    <InlineNotification
                        kind="success"
                        lowContrast
                        hideCloseButton
                        title="Dispatched to Transit"
                        subtitle={`Reference ${done.ref} — items sent to Unit-1 transit.`}
                    />
                    {done.results.length > 0 && (
                        <Stack gap={3}>
                            {done.results.map((r, i: number) => (
                                <div key={i} className="spp-row spp-row--between">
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
            )}
        </ProcessScreen>
    )
}
