import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { CheckCircle2, AlertCircle, Barcode, Loader2, ShieldCheck, ArrowRight } from 'lucide-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface OpRow { operation_type: string; operator_id: string; qty: string }

export function QualityControlEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const today = format(new Date(), 'yyyy-MM-dd')
    const now = format(new Date(), 'HH:mm')
    const [phase, setPhase] = useState<'scan' | 'entry'>('scan')
    const [scan, setScan] = useState('')
    const [ctx, setCtx] = useState<any>(null)
    const [ops, setOps] = useState<OpRow[]>([])
    const [inspectedQty, setInspectedQty] = useState('')
    const [rejectedQty, setRejectedQty] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const [done, setDone] = useState<any>(null)
    const scanRef = useRef<HTMLInputElement>(null)

    const { call: getOps } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_final_visual_operations')
    const { call: initSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: execStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')

    useEffect(() => { if (phase === 'scan') setTimeout(() => scanRef.current?.focus(), 50) }, [phase])

    const handleScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        if (!scan.trim()) return
        setError(null)
        try {
            const res = await getOps({ scan: scan.trim() }) as any
            const m = res?.message || res
            if (!m?.ok) { setError(m?.error || 'Lookup failed'); return }
            setCtx(m)
            setOps((m.operations || []).map((o: string) => ({ operation_type: o, operator_id: '', qty: String(m.available_qty || '') })))
            setInspectedQty(String(m.available_qty || ''))
            setRejectedQty('0')
            setPhase('entry')
        } catch (err: any) { setError(err?.message || 'Lookup failed') }
    }

    const setOp = (i: number, k: keyof OpRow, v: string) =>
        setOps(prev => prev.map((o, idx) => idx === i ? { ...o, [k]: v } : o))

    const submit = async () => {
        if (!ctx) return
        const inspected = parseFloat(inspectedQty) || 0
        const rejected = parseFloat(rejectedQty) || 0
        if (inspected <= 0) { setError('Inspected qty must be greater than zero'); return }
        if (rejected > inspected) { setError('Rejected cannot exceed inspected'); return }
        const tagged = ops.filter(o => o.operator_id.trim())
        if (!tagged.length) { setError('Scan an operator for at least one operation'); return }
        setSubmitting(true); setError(null)
        const ref = `FV-${format(new Date(), 'yyyyMMddHHmmss')}`
        const payload = {
            reference_id: ref,
            metadata: { process_code: 'QUALITY_CONTROL', process_type: 'Final Visual Inspection', entry_role: 'Quality Inspector' },
            config: { company: 'Shree Polymer Products' },
            inspection_type: 'Final Visual Inspection',
            lot_no: ctx.lot_no, scan_lot_number: ctx.lot_no,
            product_ref_no: ctx.item_code, item_code: ctx.item_code,
            batch_no: ctx.batch_no, spp_batch_no: ctx.spp_batch_no,
            warehouse: ctx.warehouse,
            total_inspected_qty: inspected, total_inspected_qty_nos: inspected,
            total_rejected_qty: rejected,
            operations: tagged.map(o => ({ operation_type: o.operation_type, operator_id: o.operator_id.trim(), qty: parseFloat(o.qty) || inspected })),
        }
        try {
            const initRes = await initSubmission({ payload }) as any
            const init = initRes?.message || initRes
            if (init?.status !== 'Success') throw new Error(init?.message || 'Submission init failed')
            const targets = init?.target_logs || []
            const results = await Promise.all(targets.map((t: any) =>
                execStep({ log_name: t.log_name, target_info: t })
                    .then((r: any) => ({ target: t.target, ...(r?.message || r) }))
                    .catch((e: any) => ({ target: t.target, status: 'Failed', message: e?.message }))))
            setDone({ ref, results })
        } catch (err: any) { setError(err?.message || 'Submit failed') }
        finally { setSubmitting(false) }
    }

    const reset = () => { setPhase('scan'); setScan(''); setCtx(null); setOps([]); setInspectedQty(''); setRejectedQty(''); setDone(null); setError(null) }

    return (
        <ProcessScreen icon={ShieldCheck} title="Final Visual Inspection" subtitle="QC + Finishing Operations" date={today} time={now} onCancel={onCancel}>
            <div className="p-4 space-y-4">
                {error && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription dangerouslySetInnerHTML={{ __html: error }} /></Alert>}

                {phase === 'scan' && (
                    <form onSubmit={handleScan} className="space-y-3">
                        <Label>Scan Lot / Batch</Label>
                        <div className="flex gap-2">
                            <Input ref={scanRef} value={scan} onChange={e => setScan(e.target.value)} placeholder="Scan the final batch…" />
                            <Button type="submit"><Barcode className="h-4 w-4 mr-1.5" /> Fetch</Button>
                        </div>
                    </form>
                )}

                {phase === 'entry' && ctx && !done && (
                    <div className="space-y-4">
                        <Card><CardContent className="p-3 text-sm grid grid-cols-2 gap-3">
                            <div><span className="text-muted-foreground text-xs">Item</span><div className="font-semibold">{ctx.item_code}</div></div>
                            <div><span className="text-muted-foreground text-xs">Batch</span><div className="font-semibold">{ctx.batch_no}</div></div>
                            <div><span className="text-muted-foreground text-xs">Warehouse</span><div className="font-semibold">{ctx.warehouse}</div></div>
                            <div><span className="text-muted-foreground text-xs">Available</span><div className="font-semibold">{ctx.available_qty}</div></div>
                        </CardContent></Card>

                        <div className="space-y-2">
                            <Label>Finishing Operations — scan operator per op</Label>
                            {ops.map((o, i) => (
                                <div key={o.operation_type} className="flex items-center gap-2">
                                    <div className="w-44 text-sm font-medium">{o.operation_type}</div>
                                    <Input className="flex-1" value={o.operator_id} onChange={e => setOp(i, 'operator_id', e.target.value)} placeholder="Scan operator badge…" />
                                    <Input className="w-24" value={o.qty} onChange={e => setOp(i, 'qty', e.target.value)} placeholder="Qty" />
                                </div>
                            ))}
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div><Label>Inspected Qty (Nos)</Label><Input value={inspectedQty} onChange={e => setInspectedQty(e.target.value)} /></div>
                            <div><Label>Rejected Qty (Nos)</Label><Input value={rejectedQty} onChange={e => setRejectedQty(e.target.value)} /></div>
                        </div>

                        <Button className="w-full" disabled={submitting} onClick={submit}>
                            {submitting ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-1.5" />}
                            Submit Final Visual
                        </Button>
                    </div>
                )}

                {done && (
                    <div className="space-y-3 text-center p-6">
                        <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto" />
                        <h3 className="text-xl font-semibold">Final Visual Submitted</h3>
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
