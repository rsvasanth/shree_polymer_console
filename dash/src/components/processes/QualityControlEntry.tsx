import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CheckCircle2, AlertCircle, Barcode, Loader2, ShieldCheck, ArrowRight, Plus, Trash2, Printer } from 'lucide-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'
import { printLabel } from '@/lib/printLabel'

interface OpRow { operation_type: string; operator_id: string; qty: string }
interface DefectRow { id: string; defect_type: string; rejected_nos: string; rejected_kg: string }
interface DefectCatalogRow { defect_type: string; defect_label: string }

export function QualityControlEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const today = format(new Date(), 'yyyy-MM-dd')
    const now = format(new Date(), 'HH:mm')
    const [phase, setPhase] = useState<'scan' | 'entry'>('scan')
    const [scan, setScan] = useState('')
    const [ctx, setCtx] = useState<any>(null)
    const [ops, setOps] = useState<OpRow[]>([])
    // Factory feedback (2026-07-02, QA matrix #25): don't scan an operator per
    // op (ID Trim / OD Trim / OVEN…) — one single "Final Visual Operator" scan
    // applies to all operations. The ops list is kept for display + traceability.
    const [finalVisualOperator, setFinalVisualOperator] = useState('')
    const [inspectedQty, setInspectedQty] = useState('')
    const [defects, setDefects] = useState<DefectRow[]>([])
    const [defectCatalog, setDefectCatalog] = useState<DefectCatalogRow[]>([])
    const [error, setError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const [done, setDone] = useState<any>(null)
    const scanRef = useRef<HTMLInputElement>(null)
    const referenceIdRef = useRef<string | null>(null)

    const { call: getOps } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_final_visual_operations')
    const { call: getDefects } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_inspection_defects')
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
            setDefects([])
            // Defect catalog for FINAL_VISUAL_INSPECTION + this item — drives the
            // Defect Type dropdown (same source the Line/Patrol/Lot screens use).
            try {
                const dres = await getDefects({ inspection_type: 'FINAL_VISUAL_INSPECTION', item_code: m.item_code }) as any
                setDefectCatalog((dres?.message || dres || []) as DefectCatalogRow[])
            } catch { setDefectCatalog([]) }
            setPhase('entry')
        } catch (err: any) { setError(err?.message || 'Lookup failed') }
    }

    const addDefect = () => setDefects(prev => [...prev, { id: Math.random().toString(36).slice(2) + Date.now().toString(36), defect_type: '', rejected_nos: '', rejected_kg: '' }])
    const removeDefect = (id: string) => setDefects(prev => prev.filter(r => r.id !== id))
    const updateDefect = (id: string, k: keyof DefectRow, v: string) => setDefects(prev => prev.map(r => r.id === id ? { ...r, [k]: v } : r))

    const rejectedTotal = defects.reduce((s, d) => s + (parseFloat(d.rejected_nos) || 0), 0)

    const submit = async () => {
        if (!ctx) return
        const inspected = parseFloat(inspectedQty) || 0
        if (inspected <= 0) { setError('Inspected qty must be greater than zero'); return }
        if (rejectedTotal > inspected) { setError('Total rejected cannot exceed inspected'); return }
        const operator = finalVisualOperator.trim()
        if (!operator) { setError('Scan the Final Visual Operator'); return }
        // Apply the single operator to every operation row.
        const tagged = ops.map(o => ({ ...o, operator_id: operator }))
        const defectItems = defects.filter(d => d.defect_type && (parseFloat(d.rejected_nos) || 0) > 0)
        if (rejectedTotal > 0 && !defectItems.length) { setError('Pick a defect type for each rejected quantity'); return }
        setSubmitting(true); setError(null)
        if (!referenceIdRef.current) referenceIdRef.current = `FV-${format(new Date(), 'yyyyMMddHHmmss')}`
        const ref = referenceIdRef.current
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
            total_rejected_qty: rejectedTotal,
            status: rejectedTotal > 0 ? 'Rejected' : 'Accepted',
            // Defect breakdown -> Console SPP QC Inspection items (the rejection SE
            // is driven by total_rejected_qty on the backend).
            items: defectItems.map(d => ({ defect_type: d.defect_type, rejected_nos: d.rejected_nos, rejected_kg: d.rejected_kg || '' })),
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

    const reset = () => { referenceIdRef.current = null; setPhase('scan'); setScan(''); setCtx(null); setOps([]); setFinalVisualOperator(''); setInspectedQty(''); setDefects([]); setDefectCatalog([]); setDone(null); setError(null) }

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
                            <Label>Final Visual Operator</Label>
                            <Input
                                value={finalVisualOperator}
                                onChange={e => setFinalVisualOperator(e.target.value)}
                                placeholder="Scan the Final Visual operator badge…"
                            />
                            {ops.length > 0 && (
                                <div className="rounded border border-muted-foreground/20 bg-muted/40 p-2 text-xs">
                                    <div className="opacity-70 mb-1">Applies to {ops.length} finishing {ops.length === 1 ? 'operation' : 'operations'}:</div>
                                    <div className="flex flex-wrap gap-1">
                                        {ops.map(o => (
                                            <span key={o.operation_type} className="rounded bg-background px-2 py-0.5 font-medium">{o.operation_type}</span>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <Label>Defects / Rejection</Label>
                                <Button type="button" variant="outline" size="sm" onClick={addDefect}><Plus className="h-3.5 w-3.5 mr-1" /> Add Defect</Button>
                            </div>
                            {defects.map(row => (
                                <div key={row.id} className="flex gap-2 items-end">
                                    <div className="flex-1">
                                        {defectCatalog.length > 0 ? (
                                            <Select value={row.defect_type} onValueChange={v => updateDefect(row.id, 'defect_type', v)}>
                                                <SelectTrigger><SelectValue placeholder="Select defect type…" /></SelectTrigger>
                                                <SelectContent>
                                                    {defectCatalog.map(d => <SelectItem key={d.defect_type} value={d.defect_type}>{d.defect_label || d.defect_type}</SelectItem>)}
                                                </SelectContent>
                                            </Select>
                                        ) : (
                                            <Input value={row.defect_type} onChange={e => updateDefect(row.id, 'defect_type', e.target.value)} placeholder="No defect template — type to enter" />
                                        )}
                                    </div>
                                    <Input className="w-20" value={row.rejected_nos} onChange={e => updateDefect(row.id, 'rejected_nos', e.target.value)} placeholder="Nos" />
                                    <Input className="w-20" value={row.rejected_kg} onChange={e => updateDefect(row.id, 'rejected_kg', e.target.value)} placeholder="Kg" />
                                    <Button type="button" variant="ghost" size="icon" onClick={() => removeDefect(row.id)}><Trash2 className="h-4 w-4" /></Button>
                                </div>
                            ))}
                            {defects.length === 0 && <div className="text-xs text-muted-foreground">No defects — leave empty if accepted clean.</div>}
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div><Label>Inspected Qty (Nos)</Label><Input value={inspectedQty} onChange={e => setInspectedQty(e.target.value)} /></div>
                            <div><Label>Rejected Qty (Nos)</Label><Input value={String(rejectedTotal)} readOnly className="bg-muted" /></div>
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
                        <div className="flex gap-2 justify-center flex-wrap">
                            <Button variant="secondary" onClick={() => printLabel({
                                title: 'FINAL VISUAL',
                                barcode: ctx?.batch_no || ctx?.lot_no || done.ref,
                                lines: [
                                    { label: 'Item', value: ctx?.item_code },
                                    { label: 'Lot', value: ctx?.lot_no },
                                    { label: 'Operator', value: finalVisualOperator },
                                    { label: 'Inspected (Nos)', value: inspectedQty },
                                    { label: 'Rejected (Nos)', value: String(rejectedTotal) },
                                    { label: 'Result', value: rejectedTotal > 0 ? 'Rejected' : 'Accepted' },
                                ],
                                footer: done.ref,
                            })}>
                                <Printer className="h-4 w-4 mr-1.5" /> Print Label
                            </Button>
                            <Button onClick={() => { reset(); onComplete?.() }}>Done <ArrowRight className="h-4 w-4 ml-1" /></Button>
                            <Button variant="outline" onClick={reset}>Another</Button>
                        </div>
                    </div>
                )}
            </div>
        </ProcessScreen>
    )
}
