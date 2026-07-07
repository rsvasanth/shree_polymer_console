import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    TextInput,
    InlineNotification,
    Select,
    SelectItem,
    Tag,
    Tile,
} from '@carbon/react'
import {
    Barcode,
    CheckmarkFilled,
    WarningFilled,
    Add,
    TrashCan,
    Printer,
    ArrowRight,
    Security,
} from '@carbon/icons-react'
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
        <ProcessScreen icon={Security} title="Final Visual Inspection" subtitle="QC + Finishing Operations" date={today} time={now} onCancel={onCancel}>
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

                {phase === 'scan' && (
                    <form onSubmit={handleScan} className="space-y-3">
                        <div className="flex gap-2 items-end">
                            <div className="flex-1">
                                <TextInput
                                    id="qc-scan"
                                    ref={scanRef}
                                    labelText="Scan Lot / Batch"
                                    value={scan}
                                    onChange={e => setScan(e.target.value)}
                                    placeholder="Scan the final batch…"
                                />
                            </div>
                            <Button type="submit" renderIcon={Barcode} size="md">Fetch</Button>
                        </div>
                    </form>
                )}

                {phase === 'entry' && ctx && !done && (
                    <div className="space-y-4">
                        <Tile>
                            <div className="text-sm grid grid-cols-2 gap-3">
                                <div><span className="text-muted-foreground text-xs">Item</span><div className="font-semibold">{ctx.item_code}</div></div>
                                <div><span className="text-muted-foreground text-xs">Batch</span><div className="font-semibold">{ctx.batch_no}</div></div>
                                <div><span className="text-muted-foreground text-xs">Warehouse</span><div className="font-semibold">{ctx.warehouse}</div></div>
                                <div><span className="text-muted-foreground text-xs">Available</span><div className="font-semibold">{ctx.available_qty}</div></div>
                            </div>
                        </Tile>

                        <div className="space-y-2">
                            <TextInput
                                id="qc-fv-operator"
                                labelText="Final Visual Operator"
                                value={finalVisualOperator}
                                onChange={e => setFinalVisualOperator(e.target.value)}
                                placeholder="Scan the Final Visual operator badge…"
                            />
                            {ops.length > 0 && (
                                <div className="rounded border border-muted-foreground/20 bg-muted/40 p-2 text-xs">
                                    <div className="opacity-70 mb-1">Applies to {ops.length} finishing {ops.length === 1 ? 'operation' : 'operations'}:</div>
                                    <div className="flex flex-wrap gap-1">
                                        {ops.map(o => (
                                            <Tag key={o.operation_type} type="blue" size="sm">{o.operation_type}</Tag>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-medium">Defects / Rejection</span>
                                <Button type="button" kind="ghost" size="sm" renderIcon={Add} onClick={addDefect}>Add Defect</Button>
                            </div>
                            {defects.map(row => (
                                <div key={row.id} className="flex gap-2 items-end">
                                    <div className="flex-1">
                                        {defectCatalog.length > 0 ? (
                                            <Select
                                                id={`defect-type-${row.id}`}
                                                labelText="Defect Type"
                                                value={row.defect_type}
                                                onChange={e => updateDefect(row.id, 'defect_type', e.target.value)}
                                            >
                                                <SelectItem value="" text="Select defect type…" />
                                                {defectCatalog.map(d => (
                                                    <SelectItem key={d.defect_type} value={d.defect_type} text={d.defect_label || d.defect_type} />
                                                ))}
                                            </Select>
                                        ) : (
                                            <TextInput
                                                id={`defect-type-text-${row.id}`}
                                                labelText="Defect Type"
                                                value={row.defect_type}
                                                onChange={e => updateDefect(row.id, 'defect_type', e.target.value)}
                                                placeholder="No defect template — type to enter"
                                            />
                                        )}
                                    </div>
                                    <TextInput
                                        id={`defect-nos-${row.id}`}
                                        labelText="Nos"
                                        className="w-20"
                                        value={row.rejected_nos}
                                        onChange={e => updateDefect(row.id, 'rejected_nos', e.target.value)}
                                        placeholder="Nos"
                                    />
                                    <TextInput
                                        id={`defect-kg-${row.id}`}
                                        labelText="Kg"
                                        className="w-20"
                                        value={row.rejected_kg}
                                        onChange={e => updateDefect(row.id, 'rejected_kg', e.target.value)}
                                        placeholder="Kg"
                                    />
                                    <Button type="button" kind="ghost" size="sm" hasIconOnly renderIcon={TrashCan} iconDescription="Remove defect" onClick={() => removeDefect(row.id)} />
                                </div>
                            ))}
                            {defects.length === 0 && <div className="text-xs text-muted-foreground">No defects — leave empty if accepted clean.</div>}
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <TextInput
                                id="qc-inspected-qty"
                                labelText="Inspected Qty (Nos)"
                                value={inspectedQty}
                                onChange={e => setInspectedQty(e.target.value)}
                            />
                            <TextInput
                                id="qc-rejected-qty"
                                labelText="Rejected Qty (Nos)"
                                value={String(rejectedTotal)}
                                readOnly
                                className="bg-muted"
                            />
                        </div>

                        <Button className="w-full" kind="primary" disabled={submitting} onClick={submit}>
                            {submitting ? 'Submitting…' : 'Submit Final Visual'}
                        </Button>
                    </div>
                )}

                {done && (
                    <div className="space-y-3 text-center p-6">
                        <CheckmarkFilled size={48} className="text-emerald-500 mx-auto" />
                        <h3 className="text-xl font-semibold">Final Visual Submitted</h3>
                        <div className="text-sm text-muted-foreground">{done.ref}</div>
                        <div className="text-left text-xs space-y-1 max-w-sm mx-auto">
                            {done.results.map((r: any, i: number) => (
                                <div key={i}>{r.target}: <span className={r.status === 'Success' ? 'text-emerald-600' : 'text-red-600'}>{r.status}</span>{r.message && r.status !== 'Success' ? ` — ${String(r.message).slice(0, 80)}` : ''}</div>
                            ))}
                        </div>
                        <div className="flex gap-2 justify-center flex-wrap">
                            <Button kind="secondary" renderIcon={Printer} onClick={() => printLabel({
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
                                Print Label
                            </Button>
                            <Button kind="primary" renderIcon={ArrowRight} onClick={() => { reset(); onComplete?.() }}>Done</Button>
                            <Button kind="tertiary" onClick={reset}>Another</Button>
                        </div>
                    </div>
                )}
            </div>
        </ProcessScreen>
    )
}
