import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Button } from '@carbon/react'
import { TextInput } from '@carbon/react'
import { InlineNotification } from '@carbon/react'
import { Tile } from '@carbon/react'
import { InlineLoading } from '@carbon/react'
import { CheckmarkFilled, Package, ArrowRight, Printer, Barcode } from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'
import { printLabel } from '@/lib/printLabel'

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
        <ProcessScreen icon={Package} title="Finished Goods Packing" subtitle="Pack Carton & Label" date={today} time={now} onCancel={onCancel}>
            <div className="p-4 space-y-4">
                {error && <InlineNotification kind="error" title="" subtitle={error} lowContrast hideCloseButton />}

                {phase === 'scan' && (
                    <form onSubmit={handleScan} className="space-y-3">
                        <div className="text-sm font-medium mb-1">Scan Finished Lot</div>
                        <div className="flex gap-2">
                            <TextInput
                                id="scan-lot"
                                ref={scanRef}
                                value={scan}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setScan(e.target.value)}
                                placeholder="Scan the finished lot to pack…"
                                labelText=""
                            />
                            <Button type="submit" kind="primary" renderIcon={Barcode}>Fetch</Button>
                        </div>
                    </form>
                )}

                {phase === 'entry' && ctx && !done && (
                    <div className="space-y-4">
                        <Tile>
                            <div className="text-sm grid grid-cols-2 gap-3">
                                <div><span className="text-gray-500 text-xs">Lot Item</span><div className="font-semibold">{ctx.item_code}</div></div>
                                <div><span className="text-gray-500 text-xs">Batch</span><div className="font-semibold">{ctx.batch_no}</div></div>
                                <div><span className="text-gray-500 text-xs">Warehouse</span><div className="font-semibold">{ctx.warehouse}</div></div>
                                <div><span className="text-gray-500 text-xs">Available</span><div className="font-semibold">{ctx.available_qty}</div></div>
                            </div>
                        </Tile>
                        <TextInput
                            id="packed-item"
                            value={packedItem}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPackedItem(e.target.value)}
                            placeholder="Customer item code"
                            labelText="Packed (Customer) Item"
                        />
                        <TextInput
                            id="pack-qty"
                            value={qty}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQty(e.target.value)}
                            labelText="Pack Qty (Nos)"
                        />
                        <Button kind="primary" className="w-full" disabled={submitting} onClick={submit} renderIcon={Package}>
                            {submitting ? 'Packing…' : 'Pack & Print Label'}
                        </Button>
                    </div>
                )}

                {done && (
                    <div className="space-y-3 text-center p-6">
                        <CheckmarkFilled size={48} className="text-emerald-500 mx-auto" />
                        <h3 className="text-xl font-semibold">Carton Packed</h3>
                        <div className="text-sm text-gray-500">Carton: {done.barcode}</div>
                        <div className="text-left text-xs space-y-1 max-w-sm mx-auto">
                            {done.results.map((r: any, i: number) => (
                                <div key={i}>{r.target}: <span className={r.status === 'Success' ? 'text-emerald-600' : 'text-red-600'}>{r.status}</span>{r.message && r.status !== 'Success' ? ` — ${String(r.message).slice(0, 80)}` : ''}</div>
                            ))}
                        </div>
                        <div className="flex gap-2 justify-center flex-wrap">
                            <Button kind="secondary" onClick={() => printLabel({
                                title: 'PACKING CARTON',
                                barcode: done.barcode,
                                lines: [
                                    { label: 'Lot Item', value: ctx?.item_code },
                                    { label: 'Batch', value: ctx?.batch_no },
                                    { label: 'Packed Item', value: packedItem },
                                    { label: 'Qty (Nos)', value: qty },
                                ],
                                footer: done.ref,
                            })} renderIcon={Printer}>
                                Print Label
                            </Button>
                            <Button kind="primary" onClick={() => { reset(); onComplete?.() }} renderIcon={ArrowRight}>Done</Button>
                            <Button kind="ghost" onClick={reset}>Another</Button>
                        </div>
                    </div>
                )}
            </div>
        </ProcessScreen>
    )
}
