import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { CheckCircle2, AlertCircle, Barcode, Loader2, PackageCheck, ArrowRight } from 'lucide-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

// U1 Receive — completes the in-transit transfer (Unit-1 Transit Store ->
// Unit-1 Store). Scan the in-transit lot -> receive N pieces at Unit-1.
export function U1ReceiveEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const today = format(new Date(), 'yyyy-MM-dd')
    const now = format(new Date(), 'HH:mm')
    const [phase, setPhase] = useState<'scan' | 'entry'>('scan')
    const [scan, setScan] = useState('')
    const [ctx, setCtx] = useState<any>(null)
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
            const res = await getCtx({ scan: scan.trim(), process_code: 'U1_RECEIVE' }) as any
            const m = res?.message || res
            if (!m?.ok) { setError(m?.error || 'Lookup failed'); return }
            setCtx(m)
            setQty(String(m.available_qty || ''))
            setPhase('entry')
        } catch (err: any) { setError(err?.message || 'Lookup failed') }
    }

    const submit = async () => {
        if (!ctx) return
        const n = parseFloat(qty) || 0
        if (n <= 0) { setError('Receive qty must be greater than zero'); return }
        if (n > parseFloat(ctx.available_qty)) { setError('Receive qty exceeds in-transit stock'); return }
        setSubmitting(true); setError(null)
        const ref = `U1R-${format(new Date(), 'yyyyMMddHHmmss')}`
        const payload = {
            reference_id: ref,
            metadata: { process_code: 'U1_RECEIVE', process_type: 'U1 Receive', entry_role: 'U1 Supervisor' },
            config: { company: 'Shree Polymer Products' },
            item_code: ctx.item_code, batch_no: ctx.batch_no,
            spp_batch_no: ctx.spp_batch_no, lot_no: ctx.lot_no,
            transit_warehouse: ctx.warehouse,
            qty_nos: n,
        }
        try {
            const initRes = await initSubmission({ payload }) as any
            const init = initRes?.message || initRes
            if (init?.status !== 'Success') throw new Error(init?.message || 'Submission init failed')
            const results = await Promise.all((init?.target_logs || []).map((t: any) =>
                execStep({ log_name: t.log_name, target_info: t })
                    .then((r: any) => ({ target: t.target, ...(r?.message || r) }))
                    .catch((e: any) => ({ target: t.target, status: 'Failed', message: e?.message }))))
            setDone({ ref, results })
        } catch (err: any) { setError(err?.message || 'Submit failed') }
        finally { setSubmitting(false) }
    }

    const reset = () => { setPhase('scan'); setScan(''); setCtx(null); setQty(''); setDone(null); setError(null) }

    return (
        <ProcessScreen icon={PackageCheck} title="U1 Receive" subtitle="Receive at Unit-1 (Complete Transit)" date={today} time={now} onCancel={onCancel}>
            <div className="p-4 space-y-4">
                {error && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription dangerouslySetInnerHTML={{ __html: error }} /></Alert>}

                {phase === 'scan' && (
                    <form onSubmit={handleScan} className="space-y-3">
                        <Label>Scan In-Transit Lot</Label>
                        <div className="flex gap-2">
                            <Input ref={scanRef} value={scan} onChange={e => setScan(e.target.value)} placeholder="Scan the lot to receive…" />
                            <Button type="submit"><Barcode className="h-4 w-4 mr-1.5" /> Fetch</Button>
                        </div>
                    </form>
                )}

                {phase === 'entry' && ctx && !done && (
                    <div className="space-y-4">
                        <Card><CardContent className="p-3 text-sm grid grid-cols-2 gap-3">
                            <div><span className="text-muted-foreground text-xs">Item</span><div className="font-semibold">{ctx.item_code}</div></div>
                            <div><span className="text-muted-foreground text-xs">Batch</span><div className="font-semibold">{ctx.batch_no}</div></div>
                            <div><span className="text-muted-foreground text-xs">In Transit At</span><div className="font-semibold">{ctx.warehouse}</div></div>
                            <div>
                                <span className="text-muted-foreground text-xs">Available</span>
                                <div className="font-semibold">
                                    {ctx.available_qty} Nos
                                    {ctx.product_weight > 0 && <span className="ml-2 text-xs opacity-70">({ctx.product_weight} Kg)</span>}
                                </div>
                            </div>
                        </CardContent></Card>
                        <div><Label>Receive Qty (Nos)</Label><Input value={qty} onChange={e => setQty(e.target.value)} /></div>
                        <Button className="w-full" disabled={submitting} onClick={submit}>
                            {submitting ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <PackageCheck className="h-4 w-4 mr-1.5" />}
                            Receive at Unit-1
                        </Button>
                    </div>
                )}

                {done && (
                    <div className="space-y-3 text-center p-6">
                        <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto" />
                        <h3 className="text-xl font-semibold">Received at Unit-1</h3>
                        <div className="text-sm text-muted-foreground">{done.ref}</div>
                        <div className="text-left text-xs space-y-1 max-w-sm mx-auto">
                            {done.results.map((r: any, i: number) => (
                                <div key={i}>{r.target}: <span className={r.status === 'Success' ? 'text-emerald-600' : 'text-red-600'}>{r.status}</span>{r.message && r.status !== 'Success' ? ` — ${String(r.message).slice(0, 80)}` : ''}</div>
                            ))}
                        </div>
                        <div className="flex gap-2 justify-center">
                            <Button onClick={() => { reset(); onComplete?.() }}>Done <ArrowRight className="h-4 w-4 ml-1" /></Button>
                            <Button variant="outline" onClick={reset}>Another</Button>
                        </div>
                    </div>
                )}
            </div>
        </ProcessScreen>
    )
}
