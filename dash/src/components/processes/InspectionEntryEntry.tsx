import { useState, useRef } from 'react'
import { useFrappePostCall, useFrappeGetCall } from 'frappe-react-sdk'
import { format } from 'date-fns'
import { Tile } from '@carbon/react'
import { Button } from '@carbon/react'
import { TextInput } from '@carbon/react'
import { Select, SelectItem } from '@carbon/react'
import { Tag } from '@carbon/react'
import { InlineNotification } from '@carbon/react'
import {
    Activity, User, Package, CheckmarkFilled, WarningFilled,
    Search, Barcode, Add, TrashCan, Time, Security
} from '@carbon/icons-react'
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { ProcessScreen } from '@/components/shared/ProcessScreen'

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

    // ─── Render ───────────────────────────────────────────────────────────────

    if (step === 'done') {
        return (
            <div className="flex flex-col items-center justify-center h-full gap-6 p-8">
                <div className="flex flex-col items-center gap-3 text-center">
                    <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center">
                        <CheckmarkFilled size={32} className="text-green-600" />
                    </div>
                    <h2 className="text-2xl font-bold text-green-700">Inspection Submitted</h2>
                    <p className="text-gray-500">
                        Reference ID: <span className="font-mono text-sm">{successData?.reference_id}</span>
                    </p>
                </div>
                <div className="flex gap-3">
                    <Button kind="primary" onClick={() => {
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
                    }}>New Inspection</Button>
                    <Button kind="secondary" onClick={onCancel}>Close</Button>
                </div>
            </div>
        )
    }

    if (step === 'submitting') {
        return (
            <div className="flex flex-col items-center justify-center h-full gap-4">
                <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
                <p className="text-gray-500">Syncing to Legacy & Ops...</p>
            </div>
        )
    }

    return (
        <ProcessScreen
            icon={Activity}
            title="Production Inspection Entry"
            subtitle={
                inspectionType
                    ? { LINE_INSPECTION: 'Line Inspection', PATROL_INSPECTION: 'Patrol Inspection', LOT_INSPECTION: 'Lot Inspection', INCOMING_INSPECTION: 'Incoming Inspection' }[inspectionType]
                    : 'Line, patrol, lot, and incoming inspection'
            }
            onCancel={onCancel}
            bodyScrollable
        >
            <div className="grid grid-cols-1 xl:grid-cols-[360px_minmax(0,1fr)] gap-4 min-h-full">
                <Tile className="border-slate-200 shadow-sm overflow-hidden h-fit p-0">
                    <div className="bg-slate-900 text-white py-4 px-4">
                        <div className="text-sm flex items-center justify-between">
                            <span className="flex items-center gap-2">
                                <Search size={16} className="text-blue-300" />
                                Scan Sequence
                            </span>
                            <span className="text-[10px] font-semibold text-slate-400 tracking-[0.18em]">
                                STEP {step === 'operator' ? '1' : step === 'lot' ? '2' : step === 'type' ? '3' : step === 'defects' ? '4' : '5'} / 5
                            </span>
                        </div>
                    </div>
                    <div className="p-4 space-y-3">
                        {[
                            { label: 'Operator', value: operatorName || operatorId, done: Boolean(operatorName), active: step === 'operator' },
                            { label: 'Production Lot', value: lotContext?.lot_no || lotInput, done: Boolean(lotContext), active: step === 'lot' },
                            {
                                label: 'Inspection Type',
                                value: inspectionType ? { LINE_INSPECTION: 'Line Inspection', PATROL_INSPECTION: 'Patrol Inspection', LOT_INSPECTION: 'Lot Inspection', INCOMING_INSPECTION: 'Incoming Inspection' }[inspectionType] : '',
                                done: Boolean(inspectionType),
                                active: step === 'type',
                            },
                            { label: 'Defect Entry', value: defects.length ? `${defects.length} row(s)` : '', done: defects.length > 0, active: step === 'defects' },
                            { label: 'Review & Submit', value: status, done: step === 'review', active: step === 'review' },
                        ].map((item, index) => (
                            <div
                                key={item.label}
                                className={`border rounded-sm p-3 ${item.active ? 'border-blue-300 bg-blue-50' : item.done ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white'}`}
                            >
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                                            {String(index + 1).padStart(2, '0')}. {item.label}
                                        </div>
                                        <div className="mt-1 min-h-5 text-sm font-semibold text-slate-900 truncate">
                                            {item.value || 'Pending'}
                                        </div>
                                    </div>
                                    {item.done && <CheckmarkFilled size={16} className="shrink-0 text-emerald-600" />}
                                </div>
                            </div>
                        ))}
                    </div>
                </Tile>

                <div className="min-w-0 flex flex-col gap-4">
                    {lotContext && (
                        <div className="flex items-center gap-2 text-sm text-gray-500 flex-wrap">
                            <Tag type="outline" className="font-mono">{lotContext.lot_no}</Tag>
                            <span>{lotContext.production_item || lotContext.item_code || 'Item pending'}</span>
                            <span>•</span>
                            <span>{lotContext.workstation || lotContext.operation || 'Moulding'}</span>
                        </div>
                    )}

            {/* Step: Operator Scan */}
            {step === 'operator' && (
                <div className="flex flex-col gap-4 flex-1">
                    <Tile>
                        <div className="pb-3 font-medium text-base flex items-center gap-2">
                            <User size={16} /> Scan Employee ID
                        </div>
                        <div className="space-y-4">
                            <div className="flex gap-2">
                                <TextInput
                                    id="operator-scan"
                                    placeholder="Scan or enter employee ID..."
                                    value={operatorId}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setOperatorId(e.target.value)}
                                    onKeyDown={handleOperatorScan}
                                    labelText=""
                                    className="flex-1"
                                    autoFocus
                                />
                            </div>
                            {operatorError && (
                                <InlineNotification kind="error" title="" subtitle={operatorError} lowContrast hideCloseButton />
                            )}
                            <p className="text-xs text-gray-500">
                                Press Enter after scanning your employee ID card.
                            </p>
                        </div>
                    </Tile>
                </div>
            )}

            {/* Step: Lot Scan */}
            {step === 'lot' && (
                <div className="flex flex-col gap-4 flex-1">
                    <div className="flex items-center gap-2 text-sm text-gray-500">
                        <CheckmarkFilled size={16} className="text-green-500" />
                        <span>Operator: <strong>{operatorName}</strong></span>
                        <Button kind="ghost" size="sm" onClick={() => setStep('operator')}>Change</Button>
                    </div>
                    <Tile>
                        <div className="pb-3 font-medium text-base flex items-center gap-2">
                            <Barcode size={16} /> Scan Lot Number
                        </div>
                        <div className="space-y-4">
                            <TextInput
                                id="lot-input"
                                placeholder="Scan or enter lot number..."
                                value={lotInput}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLotInput(e.target.value)}
                                onKeyDown={handleLotScan}
                                labelText=""
                                className="flex-1"
                                autoFocus
                            />
                            {lotError && (
                                <InlineNotification kind="error" title="" subtitle={lotError} lowContrast hideCloseButton />
                            )}
                            <p className="text-xs text-gray-500">
                                Lot number is printed on the job card or moulding label.
                            </p>
                        </div>
                    </Tile>
                </div>
            )}

            {/* Step: Inspection Type */}
            {step === 'type' && (
                <div className="flex flex-col gap-4 flex-1">
                    <div className="flex items-center gap-2 text-sm text-gray-500">
                        <CheckmarkFilled size={16} className="text-green-500" />
                        <span>Lot: <strong>{lotContext?.lot_no}</strong></span>
                        <Button kind="ghost" size="sm" onClick={() => setStep('lot')}>Change</Button>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                        {([
                            { value: 'LINE_INSPECTION', label: 'Line\nInspection', icon: Activity, desc: 'During production run' },
                            { value: 'PATROL_INSPECTION', label: 'Patrol\nInspection', icon: Time, desc: 'Periodic sampling' },
                            { value: 'LOT_INSPECTION', label: 'Lot\nInspection', icon: Package, desc: 'Final lot acceptance' },
                            { value: 'INCOMING_INSPECTION', label: 'Incoming\nInspection', icon: Security, desc: 'Returned deflashed material' },
                        ] as const)
                            .filter(opt => !processCode || !['LINE_INSPECTION','PATROL_INSPECTION','LOT_INSPECTION','INCOMING_INSPECTION'].includes(processCode) || opt.value === processCode)
                            .map(({ value, label, icon: Icon, desc }) => (
                            <Tile
                                key={value}
                                className="cursor-pointer hover:border-primary transition-colors"
                                onClick={() => handleTypeSelect(value)}
                            >
                                <div className="pt-4 flex flex-col items-center gap-2 text-center">
                                    <Icon size={32} className="text-primary" />
                                    <span className="text-sm font-medium whitespace-pre-line">{label}</span>
                                    <span className="text-xs text-gray-500">{desc}</span>
                                </div>
                            </Tile>
                        ))}
                    </div>
                </div>
            )}

            {/* Step: Defect Entry */}
            {step === 'defects' && (
                <div className="flex flex-col gap-4 flex-1">
                    <div className="flex items-center gap-2 text-sm text-gray-500 flex-wrap">
                        <CheckmarkFilled size={16} className="text-green-500" />
                        <span>{operatorName}</span>
                        <span>•</span>
                        <span>Lot <strong>{lotContext?.lot_no}</strong></span>
                        <span>•</span>
                        <Tag type="outline" className="text-xs">
                            {inspectionType === 'LINE_INSPECTION' ? 'Line' : inspectionType === 'PATROL_INSPECTION' ? 'Patrol' : inspectionType === 'INCOMING_INSPECTION' ? 'Incoming' : 'Lot'}
                        </Tag>
                        {lotContext?.one_no_qty_equal_kgs && (
                            <>
                                <span>•</span>
                                <span className="text-xs">1 pc = {lotContext.one_no_qty_equal_kgs} kg</span>
                            </>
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
                        <div className="pb-3 font-medium text-base flex items-center justify-between">
                            <span>Defect Entries</span>
                            <Button kind="secondary" size="sm" onClick={addDefectRow} renderIcon={Add}>Add</Button>
                        </div>
                        <div className="space-y-3">
                            {defects.length === 0 && (
                                <p className="text-sm text-gray-500 text-center py-4">
                                    No defects added yet. Click "Add" to enter defect rows.
                                </p>
                            )}
                            {defects.map((row, idx) => (
                                <div key={row.id} className="flex gap-2 items-end">
                                    <div className="flex-1">
                                        <div className="text-xs mb-1">Defect Type</div>
                                        {defectCatalog.length > 0 ? (
                                            <Select
                                                id={`defect-type-${row.id}`}
                                                labelText=""
                                                value={row.defect_type}
                                                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => updateDefectRow(row.id, 'defect_type', e.target.value)}
                                            >
                                                <SelectItem value="" text="Select defect type..." />
                                                {defectCatalog.map(d => (
                                                    <SelectItem key={d.defect_type} value={d.defect_type} text={d.defect_label || d.defect_type} />
                                                ))}
                                            </Select>
                                        ) : (
                                            <TextInput
                                                id={`defect-type-input-${row.id}`}
                                                placeholder="No defect template configured — type to enter"
                                                value={row.defect_type}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateDefectRow(row.id, 'defect_type', e.target.value)}
                                                labelText=""
                                            />
                                        )}
                                    </div>
                                    <div className="w-24">
                                        <TextInput
                                            id={`rejected-nos-${row.id}`}
                                            type="number"
                                            min="0"
                                            placeholder="0"
                                            value={row.rejected_nos}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateDefectRow(row.id, 'rejected_nos', e.target.value)}
                                            labelText="Nos"
                                        />
                                    </div>
                                    <div className="w-24">
                                        <TextInput
                                            id={`rejected-kg-${row.id}`}
                                            type="number"
                                            min="0"
                                            placeholder="0.000"
                                            value={row.rejected_kg}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateDefectRow(row.id, 'rejected_kg', e.target.value)}
                                            labelText="Kg"
                                        />
                                    </div>
                                    <Button
                                        kind="ghost"
                                        size="sm"
                                        hasIconOnly
                                        iconDescription="Remove"
                                        onClick={() => removeDefectRow(row.id)}
                                        renderIcon={TrashCan}
                                        className="text-red-600"
                                    />
                                </div>
                            ))}
                            {defectError && (
                                <InlineNotification kind="error" title="" subtitle={defectError} lowContrast hideCloseButton />
                            )}
                        </div>
                    </Tile>

                    {lotContext && (
                        <Tile>
                            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                                <div><span className="text-gray-500">Job Card:</span> <span className="font-mono">{lotContext.job_card}</span></div>
                                <div><span className="text-gray-500">Work Order:</span> <span className="font-mono">{lotContext.work_order || '—'}</span></div>
                                <div><span className="text-gray-500">Item:</span> <span>{lotContext.production_item || lotContext.item_code || '—'}</span></div>
                                <div><span className="text-gray-500">Mould:</span> <span>{lotContext.mould || '—'}</span></div>
                                <div><span className="text-gray-500">Workstation:</span> <span>{lotContext.workstation || '—'}</span></div>
                            </div>
                        </Tile>
                    )}

                    <Button kind="primary" onClick={handleReview} className="w-full" size="lg">
                        Review & Submit
                    </Button>
                </div>
            )}

            {/* Step: Review */}
            {step === 'review' && (
                <div className="flex flex-col gap-4 flex-1">
                    <Tile>
                        <div className="pb-3 font-medium text-base">Review Inspection</div>
                        <div className="space-y-4">
                            <div className="grid grid-cols-2 gap-2 text-sm">
                                <div><span className="text-gray-500">Operator:</span> {operatorName}</div>
                                <div><span className="text-gray-500">Lot:</span> <span className="font-mono">{lotContext?.lot_no}</span></div>
                                <div><span className="text-gray-500">Job Card:</span> <span className="font-mono">{lotContext?.job_card}</span></div>
                                <div><span className="text-gray-500">Type:</span> {inspectionType}</div>
                                <div><span className="text-gray-500">Mould:</span> {lotContext?.mould || '—'}</div>
                                <div><span className="text-gray-500">Item:</span> {lotContext?.production_item || '—'}</div>
                            </div>

                            <hr className="border-gray-200" />

                            <div>
                                <div className="text-xs text-gray-500 mb-1">Defects</div>
                                {defects.map((d, i) => (
                                    <div key={d.id} className="flex gap-4 text-sm py-1">
                                        <span>{i + 1}.</span>
                                        <span className="flex-1">{d.defect_type}</span>
                                        <span>{d.rejected_nos} pcs</span>
                                        <span>{d.rejected_kg} kg</span>
                                    </div>
                                ))}
                            </div>

                            <hr className="border-gray-200" />

                            <div className="flex items-center gap-2 text-sm">
                                <span className="text-gray-500">Outcome:</span>
                                {status === 'Rejected' ? (
                                    <span className="inline-flex items-center font-medium text-red-600">
                                        <WarningFilled size={16} className="mr-1" /> Rejected
                                    </span>
                                ) : (
                                    <span className="inline-flex items-center font-medium text-green-600">
                                        <CheckmarkFilled size={16} className="mr-1" /> Accepted
                                    </span>
                                )}
                            </div>

                            <TextInput
                                id="remarks"
                                placeholder="Any notes..."
                                value={remarks}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRemarks(e.target.value)}
                                labelText="Remarks (optional)"
                            />

                            {submitError && (
                                <InlineNotification kind="error" title="" subtitle={submitError} lowContrast hideCloseButton />
                            )}
                        </div>
                    </Tile>

                    <div className="flex gap-3">
                        <Button kind="secondary" onClick={() => setStep('defects')} className="flex-1">
                            Back
                        </Button>
                        <Button
                            kind="primary"
                            onClick={handleSubmit}
                            disabled={isSubmitting}
                            className="flex-1"
                            size="lg"
                        >
                            {isSubmitting ? 'Syncing...' : 'Submit Inspection'}
                        </Button>
                    </div>
                </div>
            )}
                </div>
            </div>
        </ProcessScreen>
    )
}
