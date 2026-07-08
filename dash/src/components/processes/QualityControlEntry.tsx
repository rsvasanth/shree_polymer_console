import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    ButtonSet,
    TextInput,
    InlineNotification,
    Select,
    SelectItem,
    Tag,
    Tile,
    Layer,
    Stack,
    InlineLoading,
} from '@carbon/react'
import {
    Barcode,
    CheckmarkFilled,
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
        <ProcessScreen
            icon={Security}
            title="Final Visual Inspection"
            subtitle="QC + Finishing Operations"
            date={today}
            time={now}
            onCancel={onCancel}
            footerActions={
                phase === 'entry' && ctx && !done ? (
                    <ButtonSet>
                        <Button kind="secondary" size="lg" onClick={reset} disabled={submitting}>
                            Reset
                        </Button>
                        <Button
                            kind="primary"
                            size="lg"
                            renderIcon={submitting ? undefined : CheckmarkFilled}
                            onClick={submit}
                            disabled={submitting}
                        >
                            {submitting ? <InlineLoading description="Submitting…" /> : 'Submit Final Visual'}
                        </Button>
                    </ButtonSet>
                ) : undefined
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
                            <h3 className="spp-panel-header__title">Scan lot / batch</h3>
                        </div>
                        <div className="spp-panel-body spp-panel-body--scroll">
                            <form onSubmit={handleScan}>
                                <Stack gap={5}>
                                    <Layer>
                                        <TextInput
                                            id="qc-scan"
                                            ref={scanRef}
                                            size="lg"
                                            labelText="Lot or batch barcode"
                                            value={scan}
                                            onChange={e => setScan(e.target.value)}
                                            placeholder="Scan the final batch…"
                                        />
                                    </Layer>
                                    <div className="spp-actions-end">
                                        <Button type="submit" renderIcon={Barcode} kind="primary" size="lg">Fetch</Button>
                                    </div>
                                </Stack>
                            </form>
                        </div>
                    </Tile>
                )}

                {phase === 'entry' && ctx && !done && (
                    <Stack gap={5}>
                        {/* Lot context summary */}
                        <Tile className="spp-panel">
                            <div className="spp-panel-header">
                                <h3 className="spp-panel-header__title">Lot context</h3>
                            </div>
                            <div className="spp-panel-body spp-panel-body--scroll">
                                <div className="spp-field-row">
                                    <div className="spp-kv">
                                        <span className="spp-kv__label">Item</span>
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
                            </div>
                        </Tile>

                        {/* Final Visual Operator */}
                        <Tile>
                            <Stack gap={4}>
                                <Layer>
                                    <TextInput
                                        id="qc-fv-operator"
                                        size="lg"
                                        labelText="Final Visual Operator"
                                        value={finalVisualOperator}
                                        onChange={e => setFinalVisualOperator(e.target.value)}
                                        placeholder="Scan the Final Visual operator badge…"
                                    />
                                </Layer>
                                {ops.length > 0 && (
                                    <Stack gap={2}>
                                        <span className="spp-text-secondary">
                                            Applies to {ops.length} finishing {ops.length === 1 ? 'operation' : 'operations'}:
                                        </span>
                                        <div className="spp-row">
                                            {ops.map(o => (
                                                <Tag key={o.operation_type} type="blue" size="sm">{o.operation_type}</Tag>
                                            ))}
                                        </div>
                                    </Stack>
                                )}
                            </Stack>
                        </Tile>

                        {/* Defects */}
                        <Tile className="spp-panel">
                            <div className="spp-panel-header">
                                <h3 className="spp-panel-header__title">Defects / Rejection</h3>
                                <Button type="button" kind="ghost" size="sm" renderIcon={Add} onClick={addDefect}>
                                    Add defect
                                </Button>
                            </div>
                            <div className="spp-panel-body spp-panel-body--scroll">
                                <Stack gap={4}>
                                    {defects.length === 0 && (
                                        <p className="spp-text-secondary">No defects — leave empty if accepted clean.</p>
                                    )}
                                    <Layer>
                                        {defects.map(row => (
                                            <div key={row.id} className="spp-row">
                                                <div className="spp-fill-column">
                                                    {defectCatalog.length > 0 ? (
                                                        <Select
                                                            id={`defect-type-${row.id}`}
                                                            size="lg"
                                                            labelText="Defect type"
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
                                                            size="lg"
                                                            labelText="Defect type"
                                                            value={row.defect_type}
                                                            onChange={e => updateDefect(row.id, 'defect_type', e.target.value)}
                                                            placeholder="No defect template — type to enter"
                                                        />
                                                    )}
                                                </div>
                                                <TextInput
                                                    id={`defect-nos-${row.id}`}
                                                    size="lg"
                                                    labelText="Nos"
                                                    value={row.rejected_nos}
                                                    onChange={e => updateDefect(row.id, 'rejected_nos', e.target.value)}
                                                    placeholder="Nos"
                                                />
                                                <TextInput
                                                    id={`defect-kg-${row.id}`}
                                                    size="lg"
                                                    labelText="Kg"
                                                    value={row.rejected_kg}
                                                    onChange={e => updateDefect(row.id, 'rejected_kg', e.target.value)}
                                                    placeholder="Kg"
                                                />
                                                <Button
                                                    type="button"
                                                    kind="ghost"
                                                    size="sm"
                                                    hasIconOnly
                                                    renderIcon={TrashCan}
                                                    iconDescription="Remove defect"
                                                    onClick={() => removeDefect(row.id)}
                                                />
                                            </div>
                                        ))}
                                    </Layer>
                                </Stack>
                            </div>
                        </Tile>

                        {/* Qty summary */}
                        <Tile>
                            <Layer>
                                <div className="spp-field-row">
                                    <TextInput
                                        id="qc-inspected-qty"
                                        size="lg"
                                        labelText="Inspected qty (Nos)"
                                        value={inspectedQty}
                                        onChange={e => setInspectedQty(e.target.value)}
                                    />
                                    <TextInput
                                        id="qc-rejected-qty"
                                        size="lg"
                                        labelText="Rejected qty (Nos)"
                                        value={String(rejectedTotal)}
                                        readOnly
                                        helperText="Auto-calculated from defect rows"
                                    />
                                </div>
                            </Layer>
                        </Tile>
                    </Stack>
                )}

                {done && (
                    <div className="spp-empty-state">
                        <Stack gap={5}>
                            <InlineNotification
                                kind="success"
                                lowContrast
                                hideCloseButton
                                title="Final Visual Submitted"
                                subtitle={done.ref}
                            />

                            <Stack gap={2}>
                                {done.results.map((r: any, i: number) => (
                                    <div key={i} className="spp-row spp-row--between">
                                        <span className="spp-kv__value">{r.target}</span>
                                        <Tag type={r.status === 'Success' ? 'green' : 'red'}>
                                            {r.status}
                                        </Tag>
                                    </div>
                                ))}
                            </Stack>

                            <div className="spp-actions-end">
                                <Button
                                    kind="secondary"
                                    renderIcon={Printer}
                                    onClick={() => printLabel({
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
                                    })}
                                >
                                    Print Label
                                </Button>
                                <Button kind="tertiary" onClick={reset}>Another</Button>
                                <Button kind="primary" renderIcon={ArrowRight} onClick={() => { reset(); onComplete?.() }}>
                                    Done
                                </Button>
                            </div>
                        </Stack>
                    </div>
                )}
            </Stack>
        </ProcessScreen>
    )
}
