import { useState, useRef } from 'react'
import { useFrappePostCall, useFrappeGetCall } from 'frappe-react-sdk'
import { format } from 'date-fns'
import {
    Button,
    TextInput,
    Select,
    SelectItem,
    Tag,
    InlineNotification,
    Tile,
    Stack,
    Modal,
    InlineLoading,
    StructuredListWrapper,
    StructuredListHead,
    StructuredListRow,
    StructuredListCell,
    StructuredListBody,
} from '@carbon/react'
import {
    Activity,
    CheckmarkFilled,
    Search,
    Add,
    TrashCan,
    Time,
    Security,
    ArrowRight,
    Renew,
} from '@carbon/icons-react'
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { ScanSequence } from '@/components/carbon/process/ScanSequence'

// ─── Types ────────────────────────────────────────────────────────────────────

interface LotContext {
    lot_no: string
    job_card: string
    work_order: string
    production_item: string
    item_code: string
    operation: string
    workstation: string
    mould: string
    one_no_qty_equal_kgs: number | null
}

interface DefectRow {
    id: string
    defect_type: string
    rejected_nos: string
    rejected_kg: string
}

interface InspectionSubmitPayload {
    metadata: {
        process_code: string
        reference_id: string
        inspection_family: string
    }
    reference_id: string
    posting_date: string
    posting_time: string
    operator_id: string
    operator_name: string
    inspection_type: string
    lot_no: string
    job_card: string
    production_item: string
    item_code: string
    mould: string
    press: string
    workstation: string
    total_inspected_qty: string
    total_inspected_qty_nos: string
    one_no_qty_equal_kgs: number
    total_rejected_qty: number
    total_rejected_qty_kg: number
    items: Array<{
        defect_type: string
        rejected_nos: string
        rejected_kg: string
    }>
    status: string
    remarks: string
}

const INSPECTION_TYPE_LABELS: Record<string, string> = {
    LINE_INSPECTION: 'Line Inspection',
    PATROL_INSPECTION: 'Patrol Inspection',
    LOT_INSPECTION: 'Lot Inspection',
    INCOMING_INSPECTION: 'Incoming Inspection',
}

// ─── Component ────────────────────────────────────────────────────────────────

export function InspectionEntryEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {

    const { call: submitCall } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: executeCall } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')
    const { call: validateLotCall } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_lot_number')
    const { call: validateOperatorCall } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_operator_role')

    const [step, setStep] = useState<'operator' | 'lot' | 'type' | 'defects' | 'review' | 'submitting' | 'done'>('operator')
    const isSubmittingRef = useRef(false)
    const referenceIdRef = useRef<string | null>(null)

    // Operator state
    const [operatorId, setOperatorId] = useState('')
    const [operatorName, setOperatorName] = useState('')
    const [operatorError, setOperatorError] = useState('')

    // Lot state
    const [lotInput, setLotInput] = useState('')
    const [lotContext, setLotContext] = useState<LotContext | null>(null)
    const [lotError, setLotError] = useState('')

    // Inspection type state
    const [inspectionType, setInspectionType] = useState<'LINE_INSPECTION' | 'PATROL_INSPECTION' | 'LOT_INSPECTION' | 'INCOMING_INSPECTION' | ''>('')

    // Defect rows state
    const [defects, setDefects] = useState<DefectRow[]>([])
    const [defectError, setDefectError] = useState('')
    const [inspectedQtyNos, setInspectedQtyNos] = useState('')

    const defectCatalogParams =
        inspectionType && lotContext?.item_code
            ? { inspection_type: inspectionType, item_code: lotContext.item_code }
            : undefined
    const { data: defectCatalogRes } = useFrappeGetCall<{
        message: Array<{ defect_type: string; defect_label: string; display_order: number }>
    }>(
        'shree_polymer_console.shree_polymer_console.api.get_inspection_defects',
        defectCatalogParams,
        defectCatalogParams ? undefined : null,
    )
    const defectCatalog = defectCatalogRes?.message ?? []

    // Review / submit state
    const [status, setStatus] = useState<'Accepted' | 'Rejected'>('Accepted')
    const [remarks, setRemarks] = useState('')
    const [submitError, setSubmitError] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [successData, setSuccessData] = useState<any>(null)

    // ── Operator scan ────────────────────────────────────────────────────────

    async function handleOperatorScan(e: React.KeyboardEvent<HTMLInputElement>) {
        if (e.key !== 'Enter') return
        const empId = operatorId.trim()
        if (!empId) return

        setOperatorError('')
        const apiRes = await validateOperatorCall({ employee_id: empId, required_role: 'Quality Inspector,Quality Manager' }) as any
        const res = apiRes?.message || apiRes
        if (res?.status === 'Failed') {
            setOperatorError(res.message || 'Operator validation failed')
            return
        }
        setOperatorName(res.employee_name || empId)
        setStep('lot')
    }

    // ── Lot scan ──────────────────────────────────────────────────────────────

    async function handleLotScan(e: React.KeyboardEvent<HTMLInputElement>) {
        if (e.key !== 'Enter') return
        const lot = lotInput.trim()
        if (!lot) return

        setLotError('')
        const apiRes = await validateLotCall({ lot_no: lot, process_code: processCode }) as any
        let res = apiRes?.message || apiRes
        if (res && !res.ok && res.status === 'NeedsConfirmation' && res.is_mr_stock) {
            if (!window.confirm(res.message || 'This lot came from Material Receipt with no Work Plan. Accept it?')) {
                return
            }
            const cres = await validateLotCall({ lot_no: lot, process_code: processCode, accept_mr: true }) as any
            res = cres?.message || cres
        }
        if (!res || res.status === 'Failed' || !res.ok) {
            setLotError(res?.error || `Lot ${lot} not found`)
            return
        }
        setLotContext({
            lot_no: res.lot_no,
            job_card: res.job_card,
            work_order: res.work_order || '',
            production_item: res.production_item || '',
            item_code: res.item_code || '',
            operation: res.operation || '',
            workstation: res.workstation || '',
            mould: res.mould || '',
            one_no_qty_equal_kgs: res.one_no_qty_equal_kgs ?? null,
        })
        setStep('type')
    }

    // ── Inspection type select ────────────────────────────────────────────────

    function handleTypeSelect(type: 'LINE_INSPECTION' | 'PATROL_INSPECTION' | 'LOT_INSPECTION' | 'INCOMING_INSPECTION') {
        setInspectionType(type)
        setStep('defects')
    }

    // ── Defect row management ──────────────────────────────────────────────────

    function addDefectRow() {
        setDefects(prev => [
            ...prev,
            { id: Math.random().toString(36).substring(2, 15) + Date.now().toString(36), defect_type: '', rejected_nos: '', rejected_kg: '' }
        ])
    }

    function removeDefectRow(id: string) {
        setDefects(prev => prev.filter(r => r.id !== id))
    }

    function updateDefectRow(id: string, field: keyof DefectRow, value: string) {
        setDefects(prev => prev.map(r => {
            if (r.id !== id) return r
            const updated = { ...r, [field]: value }
            if (field === 'rejected_nos' && lotContext?.one_no_qty_equal_kgs) {
                const nos = parseFloat(value) || 0
                updated.rejected_kg = (nos * lotContext.one_no_qty_equal_kgs).toFixed(3)
            }
            return updated
        }))
    }

    // ── Review → Submit ───────────────────────────────────────────────────────

    function handleReview() {
        if (defects.length === 0) {
            setDefectError('At least one defect entry is required')
            return
        }
        const inspected = parseFloat(inspectedQtyNos) || 0
        if (inspected <= 0) {
            setDefectError('Total Inspected Qty (Nos) is required')
            return
        }
        const totalRejected = defects.reduce((sum, d) => sum + (parseFloat(d.rejected_nos) || 0), 0)
        if (totalRejected > inspected) {
            setDefectError(`Total rejected (${totalRejected}) cannot exceed total inspected (${inspected}).`)
            return
        }
        setStatus(totalRejected > 0 ? 'Rejected' : 'Accepted')
        setDefectError('')
        setStep('review')
    }

    async function handleSubmit() {
        if (!operatorId || !lotContext || !inspectionType) return
        if (isSubmittingRef.current) return

        isSubmittingRef.current = true
        setIsSubmitting(true)
        setSubmitError('')

        if (!referenceIdRef.current) referenceIdRef.current = `IE-${lotContext.lot_no}-${Date.now()}`
        const referenceId = referenceIdRef.current
        const now = new Date()
        const postingDate = format(now, 'yyyy-MM-dd')
        const postingTime = format(now, 'HH:mm:ss')

        const totalRejectedNos = defects.reduce((s, d) => s + (parseFloat(d.rejected_nos) || 0), 0)
        const totalRejectedKg = defects.reduce((s, d) => s + (parseFloat(d.rejected_kg) || 0), 0)

        const payload: InspectionSubmitPayload = {
            metadata: {
                process_code: inspectionType,
                reference_id: referenceId,
                inspection_family: 'Production',
            },
            reference_id: referenceId,
            posting_date: postingDate,
            posting_time: postingTime,
            operator_id: operatorId,
            operator_name: operatorName,
            inspection_type: inspectionType,
            lot_no: lotContext.lot_no,
            job_card: lotContext.job_card,
            production_item: lotContext.production_item,
            item_code: lotContext.item_code,
            mould: lotContext.mould,
            press: lotContext.workstation || '',
            workstation: lotContext.workstation || '',
            total_inspected_qty: inspectedQtyNos,
            total_inspected_qty_nos: inspectedQtyNos,
            one_no_qty_equal_kgs: lotContext.one_no_qty_equal_kgs || 0,
            total_rejected_qty: totalRejectedNos,
            total_rejected_qty_kg: totalRejectedKg,
            items: defects
                .filter(d => d.defect_type && (parseFloat(d.rejected_nos) || 0) > 0)
                .map(d => ({
                    defect_type: d.defect_type,
                    rejected_nos: d.rejected_nos,
                    rejected_kg: d.rejected_kg || '',
                })),
            status,
            remarks,
        }

        try {
            const initRes = await submitCall({ payload }) as any
            const initData = initRes?.message || initRes
            if (initData?.status !== 'Success') {
                setSubmitError(initData?.message || 'Submission initialization failed')
                setIsSubmitting(false)
                return
            }

            const targetLogs = initData?.target_logs || []
            if (!targetLogs.length) {
                setSubmitError('No sync targets configured')
                setIsSubmitting(false)
                return
            }

            const results = await Promise.all(
                targetLogs.map((log: any) =>
                    executeCall({ log_name: log.log_name, target_info: log }).then(r => {
                        const result = (r as any)?.message || r
                        return {
                            target: log.target,
                            result,
                        }
                    })
                )
            )

            const allSuccess = results.every((r: any) => r.result?.status === 'Success')
            const anyFailed = results.some((r: any) => r.result?.status !== 'Success')

            if (allSuccess) {
                setSuccessData({ reference_id: referenceId, results })
                setStep('done')
                onComplete?.({ reference_id: referenceId })
            } else if (anyFailed) {
                const failedTargets = results.filter((r: any) => r.result?.status === 'Failed')
                    .map((r: any) => r.target).join(', ')
                setSubmitError(`Sync failed for: ${failedTargets}`)
            }
        } catch (err: any) {
            setSubmitError(err?.message || 'Submission failed')
        } finally {
            isSubmittingRef.current = false
            setIsSubmitting(false)
        }
    }

    // ─── Derived values ───────────────────────────────────────────────────────

    // Map wizard step name → numeric index for ScanSequence
    const stepIndex = { operator: 0, lot: 1, type: 2, defects: 3, review: 4, submitting: 4, done: 4 }[step] ?? 0

    const typeOptions = ([
        { value: 'LINE_INSPECTION', label: 'Line Inspection', icon: Activity, desc: 'During production run' },
        { value: 'PATROL_INSPECTION', label: 'Patrol Inspection', icon: Time, desc: 'Periodic sampling' },
        { value: 'LOT_INSPECTION', label: 'Lot Inspection', icon: Search, desc: 'Final lot acceptance' },
        { value: 'INCOMING_INSPECTION', label: 'Incoming Inspection', icon: Security, desc: 'Returned deflashed material' },
    ] as const)
        .filter(opt => !processCode || !['LINE_INSPECTION', 'PATROL_INSPECTION', 'LOT_INSPECTION', 'INCOMING_INSPECTION'].includes(processCode) || opt.value === processCode)

    // ─── Done screen ──────────────────────────────────────────────────────────

    if (step === 'done') {
        return (
            <ProcessScreen
                icon={Activity}
                title="Production Inspection Entry"
                subtitle={inspectionType ? INSPECTION_TYPE_LABELS[inspectionType] : 'Line, patrol, lot, and incoming inspection'}
                onCancel={onCancel}
                bodyScrollable
            >
                <div className="spp-empty-state">
                    <Stack gap={5}>
                        <InlineNotification
                            kind="success"
                            lowContrast
                            hideCloseButton
                            title="Inspection submitted"
                            subtitle={`Reference ID: ${successData?.reference_id}`}
                        />
                        <div className="spp-actions-end">
                            <Button kind="secondary" onClick={onCancel}>Close</Button>
                            <Button
                                kind="primary"
                                renderIcon={Renew}
                                onClick={() => {
                                    referenceIdRef.current = null
                                    setStep('operator')
                                    setOperatorId('')
                                    setOperatorName('')
                                    setLotInput('')
                                    setLotContext(null)
                                    setInspectionType('')
                                    setDefects([])
                                    setInspectedQtyNos('')
                                    setStatus('Accepted')
                                    setRemarks('')
                                    setSuccessData(null)
                                }}
                            >
                                New Inspection
                            </Button>
                        </div>
                    </Stack>
                </div>
            </ProcessScreen>
        )
    }

    // ─── Main render ──────────────────────────────────────────────────────────

    return (
        <ProcessScreen
            icon={Activity}
            title="Production Inspection Entry"
            subtitle={
                inspectionType
                    ? INSPECTION_TYPE_LABELS[inspectionType]
                    : 'Line, patrol, lot, and incoming inspection'
            }
            onCancel={onCancel}
            bodyScrollable
        >
            <div className="spp-columns">
                {/* ── Left: scan sequence wizard ── */}
                <Tile className="spp-side-panel">
                    <Stack gap={6}>
                        <h3 className="spp-section-title">Scan sequence</h3>

                        <ScanSequence
                            currentIndex={stepIndex}
                            steps={[
                                {
                                    label: 'Operator',
                                    secondaryLabel: operatorName || undefined,
                                },
                                {
                                    label: 'Production lot',
                                    secondaryLabel: lotContext?.lot_no || undefined,
                                },
                                {
                                    label: 'Inspection type',
                                    secondaryLabel: inspectionType ? INSPECTION_TYPE_LABELS[inspectionType] : undefined,
                                },
                                {
                                    label: 'Defect entry',
                                    secondaryLabel: defects.length > 0 ? `${defects.length} row(s)` : undefined,
                                },
                                {
                                    label: 'Review & submit',
                                    secondaryLabel: step === 'review' ? status : undefined,
                                },
                            ]}
                        />

                        {lotContext && (
                            <Stack gap={2}>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Lot</span>
                                    <Tag type="blue" size="sm">{lotContext.lot_no}</Tag>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Item</span>
                                    <span className="spp-kv__value">{lotContext.production_item || lotContext.item_code || '—'}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Workstation</span>
                                    <span className="spp-kv__value">{lotContext.workstation || lotContext.operation || '—'}</span>
                                </div>
                            </Stack>
                        )}
                    </Stack>
                </Tile>

                {/* ── Right: active step content ── */}
                <div className="spp-fill-column">

                    {/* Step: Operator */}
                    {step === 'operator' && (
                        <Tile>
                            <Stack gap={5}>
                                <h4 className="spp-section-title">Scan employee ID</h4>
                                <TextInput
                                    id="operator-scan"
                                    labelText="Employee ID"
                                    placeholder="Scan or enter employee ID…"
                                    value={operatorId}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setOperatorId(e.target.value)}
                                    onKeyDown={handleOperatorScan}
                                    autoFocus
                                    helperText="Press Enter after scanning your employee ID card."
                                />
                                {operatorError && (
                                    <InlineNotification
                                        kind="error"
                                        lowContrast
                                        hideCloseButton
                                        title="Cannot continue"
                                        subtitle={operatorError}
                                    />
                                )}
                            </Stack>
                        </Tile>
                    )}

                    {/* Step: Lot */}
                    {step === 'lot' && (
                        <Stack gap={5}>
                            <div className="spp-row">
                                <CheckmarkFilled size={16} />
                                <span className="spp-text-secondary">Operator: <strong>{operatorName}</strong></span>
                                <Button kind="ghost" size="sm" onClick={() => setStep('operator')}>Change</Button>
                            </div>
                            <Tile>
                                <Stack gap={5}>
                                    <h4 className="spp-section-title">Scan lot number</h4>
                                    <TextInput
                                        id="lot-input"
                                        labelText="Lot number"
                                        placeholder="Scan or enter lot number…"
                                        value={lotInput}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLotInput(e.target.value)}
                                        onKeyDown={handleLotScan}
                                        autoFocus
                                        helperText="Lot number is printed on the job card or moulding label."
                                    />
                                    {lotError && (
                                        <InlineNotification
                                            kind="error"
                                            lowContrast
                                            hideCloseButton
                                            title="Cannot continue"
                                            subtitle={lotError}
                                        />
                                    )}
                                </Stack>
                            </Tile>
                        </Stack>
                    )}

                    {/* Step: Inspection type */}
                    {step === 'type' && (
                        <Stack gap={5}>
                            <div className="spp-row">
                                <CheckmarkFilled size={16} />
                                <span className="spp-text-secondary">Lot: <strong>{lotContext?.lot_no}</strong></span>
                                <Button kind="ghost" size="sm" onClick={() => setStep('lot')}>Change</Button>
                            </div>
                            <div className="spp-field-row">
                                {typeOptions.map(({ value, label, icon: Icon, desc }) => (
                                    <Tile
                                        key={value}
                                        onClick={() => handleTypeSelect(value)}
                                    >
                                        <Stack gap={4}>
                                            <Icon size={28} />
                                            <div>
                                                <p className="spp-section-title">{label}</p>
                                                <p className="spp-text-secondary">{desc}</p>
                                            </div>
                                        </Stack>
                                    </Tile>
                                ))}
                            </div>
                        </Stack>
                    )}

                    {/* Step: Defect entry */}
                    {step === 'defects' && (
                        <Stack gap={5}>
                            <div className="spp-row">
                                <Tag type="blue" size="sm">
                                    {inspectionType === 'LINE_INSPECTION' ? 'Line' :
                                        inspectionType === 'PATROL_INSPECTION' ? 'Patrol' :
                                            inspectionType === 'INCOMING_INSPECTION' ? 'Incoming' : 'Lot'}
                                </Tag>
                                <span className="spp-text-secondary">Lot <strong>{lotContext?.lot_no}</strong></span>
                                {lotContext?.one_no_qty_equal_kgs && (
                                    <span className="spp-text-secondary">1 pc = {lotContext.one_no_qty_equal_kgs} kg</span>
                                )}
                            </div>

                            <Tile>
                                <TextInput
                                    id="inspected-qty-nos"
                                    type="number"
                                    min="0"
                                    placeholder="e.g. 250"
                                    value={inspectedQtyNos}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setInspectedQtyNos(e.target.value)}
                                    labelText="Total Inspected Qty (Nos)"
                                />
                            </Tile>

                            <Tile>
                                <Stack gap={5}>
                                    <div className="spp-row spp-row--between">
                                        <h4 className="spp-section-title">Defect entries</h4>
                                        <Button kind="secondary" size="sm" onClick={addDefectRow} renderIcon={Add}>Add</Button>
                                    </div>

                                    {defects.length === 0 && (
                                        <p className="spp-text-secondary">No defects added yet. Click "Add" to enter defect rows.</p>
                                    )}

                                    {defects.map((row) => (
                                        <div key={row.id} className="spp-row">
                                            <div className="spp-fill-column">
                                                {defectCatalog.length > 0 ? (
                                                    <Select
                                                        id={`defect-type-${row.id}`}
                                                        labelText="Defect type"
                                                        value={row.defect_type}
                                                        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => updateDefectRow(row.id, 'defect_type', e.target.value)}
                                                    >
                                                        <SelectItem value="" text="Select defect type…" />
                                                        {defectCatalog.map(d => (
                                                            <SelectItem key={d.defect_type} value={d.defect_type} text={d.defect_label || d.defect_type} />
                                                        ))}
                                                    </Select>
                                                ) : (
                                                    <TextInput
                                                        id={`defect-type-input-${row.id}`}
                                                        labelText="Defect type"
                                                        placeholder="No defect template configured — type to enter"
                                                        value={row.defect_type}
                                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateDefectRow(row.id, 'defect_type', e.target.value)}
                                                    />
                                                )}
                                            </div>
                                            <TextInput
                                                id={`rejected-nos-${row.id}`}
                                                type="number"
                                                min="0"
                                                placeholder="0"
                                                value={row.rejected_nos}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateDefectRow(row.id, 'rejected_nos', e.target.value)}
                                                labelText="Nos"
                                            />
                                            <TextInput
                                                id={`rejected-kg-${row.id}`}
                                                type="number"
                                                min="0"
                                                placeholder="0.000"
                                                value={row.rejected_kg}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateDefectRow(row.id, 'rejected_kg', e.target.value)}
                                                labelText="Kg"
                                            />
                                            <Button
                                                kind="ghost"
                                                size="sm"
                                                hasIconOnly
                                                iconDescription="Remove"
                                                onClick={() => removeDefectRow(row.id)}
                                                renderIcon={TrashCan}
                                            />
                                        </div>
                                    ))}

                                    {defectError && (
                                        <InlineNotification
                                            kind="error"
                                            lowContrast
                                            hideCloseButton
                                            title="Cannot continue"
                                            subtitle={defectError}
                                        />
                                    )}
                                </Stack>
                            </Tile>

                            {lotContext && (
                                <Tile>
                                    <Stack gap={3}>
                                        <h4 className="spp-section-title">Lot context</h4>
                                        <div className="spp-field-row">
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Job card</span>
                                                <span className="spp-kv__value">{lotContext.job_card}</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Work order</span>
                                                <span className="spp-kv__value">{lotContext.work_order || '—'}</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Item</span>
                                                <span className="spp-kv__value">{lotContext.production_item || lotContext.item_code || '—'}</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Mould</span>
                                                <span className="spp-kv__value">{lotContext.mould || '—'}</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Workstation</span>
                                                <span className="spp-kv__value">{lotContext.workstation || '—'}</span>
                                            </div>
                                        </div>
                                    </Stack>
                                </Tile>
                            )}

                            <div className="spp-actions-end">
                                <Button kind="primary" onClick={handleReview} renderIcon={ArrowRight} size="lg">
                                    Review &amp; Submit
                                </Button>
                            </div>
                        </Stack>
                    )}

                    {/* Step: Review */}
                    {step === 'review' && (
                        <Stack gap={5}>
                            <Tile>
                                <Stack gap={5}>
                                    <h4 className="spp-section-title">Review inspection</h4>

                                    <div className="spp-field-row">
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Operator</span>
                                            <span className="spp-kv__value">{operatorName}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Lot</span>
                                            <span className="spp-kv__value">{lotContext?.lot_no}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Job card</span>
                                            <span className="spp-kv__value">{lotContext?.job_card}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Type</span>
                                            <span className="spp-kv__value">{inspectionType ? INSPECTION_TYPE_LABELS[inspectionType] : inspectionType}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Mould</span>
                                            <span className="spp-kv__value">{lotContext?.mould || '—'}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Item</span>
                                            <span className="spp-kv__value">{lotContext?.production_item || '—'}</span>
                                        </div>
                                    </div>

                                    <Stack gap={2}>
                                        <h5 className="spp-section-title">Defects</h5>
                                        {defects.map((d, i) => (
                                            <div key={d.id} className="spp-row">
                                                <span className="spp-text-secondary">{i + 1}.</span>
                                                <span className="spp-kv__value">{d.defect_type}</span>
                                                <span className="spp-text-secondary">{d.rejected_nos} pcs</span>
                                                <span className="spp-text-secondary">{d.rejected_kg} kg</span>
                                            </div>
                                        ))}
                                    </Stack>

                                    <div className="spp-row">
                                        <span className="spp-kv__label">Outcome</span>
                                        <Tag type={status === 'Rejected' ? 'red' : 'green'}>{status}</Tag>
                                    </div>

                                    <TextInput
                                        id="remarks"
                                        labelText="Remarks (optional)"
                                        placeholder="Any notes…"
                                        value={remarks}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRemarks(e.target.value)}
                                    />

                                    {submitError && (
                                        <InlineNotification
                                            kind="error"
                                            lowContrast
                                            hideCloseButton
                                            title="Cannot continue"
                                            subtitle={submitError}
                                        />
                                    )}
                                </Stack>
                            </Tile>

                            <div className="spp-actions-end">
                                <Button kind="secondary" onClick={() => setStep('defects')}>
                                    Back
                                </Button>
                                <Button
                                    kind="primary"
                                    onClick={handleSubmit}
                                    disabled={isSubmitting}
                                    renderIcon={isSubmitting ? undefined : CheckmarkFilled}
                                    size="lg"
                                >
                                    {isSubmitting ? <InlineLoading description="Syncing…" /> : 'Submit Inspection'}
                                </Button>
                            </div>
                        </Stack>
                    )}
                </div>
            </div>
        </ProcessScreen>
    )
}
