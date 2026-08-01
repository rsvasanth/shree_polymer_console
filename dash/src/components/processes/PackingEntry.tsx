import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    ButtonSet,
    TextInput,
    InlineNotification,
    Tile,
    Layer,
    InlineLoading,
    Modal,
    Tag,
    Stack,
} from '@carbon/react'
import { CheckmarkFilled, Package, ArrowRight, Printer, Barcode } from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

// Packing — Repack the scanned finished lot into a packed carton (customer
// item) with a generated carton barcode. Ops moves stock; Console owns the label.
export function PackingEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const today = format(new Date(), 'yyyy-MM-dd')
    const now = format(new Date(), 'HH:mm')
    const [phase, setPhase] = useState<'scan' | 'entry'>('scan')
    const [scan, setScan] = useState('')
    const [ctx, setCtx] = useState<any>(null)
    const [packedItem, setPackedItem] = useState('')
    const [qty, setQty] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const [done, setDone] = useState<any>(null)
    const scanRef = useRef<HTMLInputElement>(null)

    const { call: getCtx } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_lot_stock_context')
    const { call: initSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: execStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')
    const { call: renderPackingLabel } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.render_packing_label')

    useEffect(() => { if (phase === 'scan') setTimeout(() => scanRef.current?.focus(), 50) }, [phase])

    const handleScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        if (!scan.trim()) return
        setError(null)
        try {
            const res = await getCtx({ scan: scan.trim(), process_code: 'PACKING' }) as any
            const m = res?.message || res
            if (!m?.ok) { setError(m?.error || 'Lookup failed'); return }
            setCtx(m)
            setPackedItem(m.customer_item || m.item_code || '')
            setQty(String(m.available_qty || ''))
            setPhase('entry')
        } catch (err: any) { setError(err?.message || 'Lookup failed') }
    }

    const submit = async () => {
        if (!ctx) return
        const n = parseFloat(qty) || 0
        if (n <= 0) { setError('Pack qty must be greater than zero'); return }
        if (n > parseFloat(ctx.available_qty)) { setError('Pack qty exceeds available stock'); return }
        if (!packedItem.trim()) { setError('Enter the packed (customer) item'); return }
        setSubmitting(true); setError(null)
        const stamp = format(new Date(), 'yyyyMMddHHmmss')
        const ref = `PK-${stamp}`
        const barcode = `PK-${stamp}`
        const payload = {
            reference_id: ref,
            metadata: { process_code: 'PACKING', process_type: 'Packing', entry_role: 'Packing Operator' },
            config: { company: 'Shree Polymer Products' },
            warehouse: ctx.warehouse,
            packed_item: packedItem.trim(),
            barcode_text: barcode,
            items: [{ item_code: ctx.item_code, qty: n, batch_no: ctx.batch_no }],
        }
        try {
            const initRes = await initSubmission({ payload }) as any
            const init = initRes?.message || initRes
            if (init?.status !== 'Success') throw new Error(init?.message || 'Submission init failed')
            const results = await Promise.all((init?.target_logs || []).map((t: any) =>
                execStep({ log_name: t.log_name, target_info: t })
                    .then((r: any) => ({ target: t.target, ...(r?.message || r) }))
                    .catch((e: any) => ({ target: t.target, status: 'Failed', message: e?.message }))))
            setDone({ ref, barcode, results })
        } catch (err: any) { setError(err?.message || 'Submit failed') }
        finally { setSubmitting(false) }
    }

    const reset = () => { setPhase('scan'); setScan(''); setCtx(null); setPackedItem(''); setQty(''); setDone(null); setError(null) }

    return (
        <ProcessScreen
            icon={Package}
            title="Finished Goods Packing"
            subtitle="Pack Carton & Label"
            date={today}
            time={now}
            onCancel={onCancel}
            footerActions={
                <ButtonSet>
                    <Button
                        kind="secondary"
                        size="lg"
                        onClick={reset}
                        disabled={phase !== 'entry' || submitting}
                    >
                        Rescan lot
                    </Button>
                    <Button
                        kind="primary"
                        size="lg"
                        renderIcon={Package}
                        onClick={submit}
                        disabled={phase !== 'entry' || !ctx || submitting}
                    >
                        {submitting ? 'Packing…' : 'Pack & Print Label'}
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

                {phase === 'scan' && (
                    <Tile className="spp-panel">
                        <div className="spp-panel-header">
                            <h3 className="spp-panel-header__title">Scan Finished Lot</h3>
                        </div>
                        <div className="spp-panel-body spp-panel-body--scroll">
                            <Layer>
                                <form onSubmit={handleScan}>
                                    <Stack gap={4}>
                                        <TextInput
                                            id="scan-lot"
                                            ref={scanRef}
                                            size="lg"
                                            value={scan}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setScan(e.target.value)}
                                            labelText="Finished lot barcode"
                                            placeholder="Scan the finished lot to pack…"
                                        />
                                        <Button type="submit" kind="primary" size="lg" renderIcon={Barcode}>
                                            Fetch
                                        </Button>
                                    </Stack>
                                </form>
                            </Layer>
                        </div>
                    </Tile>
                )}

                {phase === 'entry' && ctx && !done && (
                    <Stack gap={5}>
                        <Tile>
                            <div className="spp-field-row">
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Lot Item</span>
                                    <span className="spp-kv__value">{ctx.item_code}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Batch</span>
                                    <span className="spp-kv__value">{ctx.batch_no}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Warehouse</span>
                                    <span className="spp-kv__value">{ctx.warehouse}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Available</span>
                                    <span className="spp-kv__value">{ctx.available_qty}</span>
                                </div>
                            </div>
                        </Tile>
                        <Layer>
                            <Stack gap={4}>
                                <TextInput
                                    id="packed-item"
                                    size="lg"
                                    value={packedItem}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPackedItem(e.target.value)}
                                    placeholder="Customer item code"
                                    labelText="Packed (Customer) Item"
                                />
                                <TextInput
                                    id="pack-qty"
                                    size="lg"
                                    value={qty}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQty(e.target.value)}
                                    labelText="Pack Qty (Nos)"
                                />
                            </Stack>
                        </Layer>
                    </Stack>
                )}

                {done && (
                    <Modal
                        open
                        onRequestClose={() => { reset(); onComplete?.() }}
                        primaryButtonText="Done"
                        secondaryButtonText="Pack Another"
                        onRequestSubmit={() => { reset(); onComplete?.() }}
                        onSecondarySubmit={reset}
                        modalHeading="Carton Packed"
                    >
                        <Stack gap={5}>
                            <InlineNotification
                                kind="success"
                                lowContrast
                                hideCloseButton
                                title="Carton packed"
                                subtitle={`Carton: ${done.barcode}`}
                            />
                            <Stack gap={3}>
                                {done.results.map((r: any, i: number) => (
                                    <div key={i} className="spp-row spp-row--between">
                                        <span>{r.target}</span>
                                        <Tag type={r.status === 'Success' ? 'green' : 'red'}>
                                            {r.status}
                                        </Tag>
                                    </div>
                                ))}
                            </Stack>
                            <div className="spp-row">
                                <Button
                                    kind="secondary"
                                    onClick={async () => {
                                        try {
                                            const res = await renderPackingLabel({ reference_id: done.ref }) as any
                                            const html = res?.message ?? res
                                            if (!html || typeof html !== 'string') { setError('Could not render the packing label'); return }
                                            const w = window.open('', '_blank', 'width=440,height=520')
                                            if (!w) { setError('Popup blocked — allow popups to print the label'); return }
                                            w.document.write(html); w.document.close(); w.focus()
                                            setTimeout(() => w.print(), 300)
                                        } catch (e: any) {
                                            setError(e?.message || 'Failed to render the packing label')
                                        }
                                    }}
                                    renderIcon={Printer}
                                >
                                    Print Label
                                </Button>
                            </div>
                        </Stack>
                    </Modal>
                )}
            </Stack>
        </ProcessScreen>
    )
}
