import { useState, useRef } from 'react'
import { useFrappePostCall, useFrappeGetCall } from 'frappe-react-sdk'
import { format } from 'date-fns'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Separator } from '@/components/ui/separator'
import {
    Dialog, DialogContent, DialogHeader, DialogTitle,
    DialogFooter
} from '@/components/ui/dialog'
import {
    Activity, User, Package, CheckCircle2, AlertCircle,
    Search, ScanBarcode, Plus, Trash2, Clock, ShieldCheck
} from 'lucide-react'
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
    // Total inspected quantity (Nos) — the inspection base count entered by the operator
    const [inspectedQtyNos, setInspectedQtyNos] = useState('')

    // Defect catalog for this (inspection_type, item) — drives the Defect Type
    // dropdown on the defects step. Falls back to the type's default template
    // when no item-specific template exists.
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
            // Auto-calculate kg from nos using one_no_qty_equal_kgs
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
        // Legacy parity: one Submit, no Accept/Reject choice. Status is derived
        // from whether anything was rejected (Accepted when clean).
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

        // Aggregates the Ops rejection Stock Entry needs (numbers, so template
        // conditions like `total_rejected_qty_kg > 0` evaluate correctly).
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
            // Step 1: Initialize submission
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

            // Step 2: Live Feedback — Promise.all on all target logs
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
                        <CheckCircle2 className="w-8 h-8 text-green-600" />
                    </div>
                    <h2 className="text-2xl font-bold text-green-700">Inspection Submitted</h2>
                    <p className="text-muted-foreground">
                        Reference ID: <span className="font-mono text-sm">{successData?.reference_id}</span>
                    </p>
                </div>
                <div className="flex gap-3">
                    <Button onClick={() => {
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
                    <Button variant="outline" onClick={onCancel}>Close</Button>
                </div>
            </div>
        )
    }

    if (step === 'submitting') {
        return (
            <div className="flex flex-col items-center justify-center h-full gap-4">
                <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
                <p className="text-muted-foreground">Syncing to Legacy & Ops...</p>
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
                <Card className="border-slate-200 shadow-sm overflow-hidden h-fit">
                    <CardHeader className="bg-slate-900 text-white py-4">
                        <CardTitle className="text-sm flex items-center justify-between">
                            <span className="flex items-center gap-2">
                                <Search className="w-4 h-4 text-blue-300" />
                                Scan Sequence
                            </span>
                            <span className="text-[10px] font-semibold text-slate-400 tracking-[0.18em]">
                                STEP {step === 'operator' ? '1' : step === 'lot' ? '2' : step === 'type' ? '3' : step === 'defects' ? '4' : '5'} / 5
                            </span>
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 space-y-3">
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
                                    {item.done && <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />}
                                </div>
                            </div>
                        ))}
                    </CardContent>
                </Card>

                <div className="min-w-0 flex flex-col gap-4">
                    {lotContext && (
                        <div className="flex items-center gap-2 text-sm text-muted-foreground flex-wrap">
                            <Badge variant="outline" className="font-mono">{lotContext.lot_no}</Badge>
                            <span>{lotContext.production_item || lotContext.item_code || 'Item pending'}</span>
                            <span>•</span>
                            <span>{lotContext.workstation || lotContext.operation || 'Moulding'}</span>
                        </div>
                    )}

            {/* Step: Operator Scan */}
            {step === 'operator' && (
                <div className="flex flex-col gap-4 flex-1">
                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="text-base flex items-center gap-2">
                                <User className="w-4 h-4" /> Scan Employee ID
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="flex gap-2">
                                <Input
                                    placeholder="Scan or enter employee ID..."
                                    value={operatorId}
                                    onChange={e => setOperatorId(e.target.value)}
                                    onKeyDown={handleOperatorScan}
                                    className="flex-1"
                                    autoFocus
                                />
                            </div>
                            {operatorError && (
                                <Alert variant="destructive">
                                    <AlertCircle className="h-4 w-4" />
                                    <AlertDescription>{operatorError}</AlertDescription>
                                </Alert>
                            )}
                            <p className="text-xs text-muted-foreground">
                                Press Enter after scanning your employee ID card.
                            </p>
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Step: Lot Scan */}
            {step === 'lot' && (
                <div className="flex flex-col gap-4 flex-1">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <CheckCircle2 className="w-4 h-4 text-green-500" />
                        <span>Operator: <strong>{operatorName}</strong></span>
                        <Button variant="ghost" size="sm" onClick={() => setStep('operator')}>Change</Button>
                    </div>
                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="text-base flex items-center gap-2">
                                <ScanBarcode className="w-4 h-4" /> Scan Lot Number
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <Input
                                placeholder="Scan or enter lot number..."
                                value={lotInput}
                                onChange={e => setLotInput(e.target.value)}
                                onKeyDown={handleLotScan}
                                className="flex-1"
                                autoFocus
                            />
                            {lotError && (
                                <Alert variant="destructive">
                                    <AlertCircle className="h-4 w-4" />
                                    <AlertDescription>{lotError}</AlertDescription>
                                </Alert>
                            )}
                            <p className="text-xs text-muted-foreground">
                                Lot number is printed on the job card or moulding label.
                            </p>
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Step: Inspection Type */}
            {step === 'type' && (
                <div className="flex flex-col gap-4 flex-1">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <CheckCircle2 className="w-4 h-4 text-green-500" />
                        <span>Lot: <strong>{lotContext?.lot_no}</strong></span>
                        <Button variant="ghost" size="sm" onClick={() => setStep('lot')}>Change</Button>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                        {([
                            { value: 'LINE_INSPECTION', label: 'Line\nInspection', icon: Activity, desc: 'During production run' },
                            { value: 'PATROL_INSPECTION', label: 'Patrol\nInspection', icon: Clock, desc: 'Periodic sampling' },
                            { value: 'LOT_INSPECTION', label: 'Lot\nInspection', icon: Package, desc: 'Final lot acceptance' },
                            { value: 'INCOMING_INSPECTION', label: 'Incoming\nInspection', icon: ShieldCheck, desc: 'Returned deflashed material' },
                        ] as const)
                            // When the operator opened a specific inspection process,
                            // filter the picker to that single type. Falls back to
                            // showing all 4 when the host process is generic.
                            .filter(opt => !processCode || !['LINE_INSPECTION','PATROL_INSPECTION','LOT_INSPECTION','INCOMING_INSPECTION'].includes(processCode) || opt.value === processCode)
                            .map(({ value, label, icon: Icon, desc }) => (
                            <Card
                                key={value}
                                className="cursor-pointer hover:border-primary hover:bg-primary/5 transition-colors"
                                onClick={() => handleTypeSelect(value)}
                            >
                                <CardContent className="pt-4 flex flex-col items-center gap-2 text-center">
                                    <Icon className="w-8 h-8 text-primary" />
                                    <span className="text-sm font-medium whitespace-pre-line">{label}</span>
                                    <span className="text-xs text-muted-foreground">{desc}</span>
                                </CardContent>
                            </Card>
                        ))}
                    </div>
                </div>
            )}

            {/* Step: Defect Entry */}
            {step === 'defects' && (
                <div className="flex flex-col gap-4 flex-1">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground flex-wrap">
                        <CheckCircle2 className="w-4 h-4 text-green-500" />
                        <span>{operatorName}</span>
                        <span>•</span>
                        <span>Lot <strong>{lotContext?.lot_no}</strong></span>
                        <span>•</span>
                        <Badge variant="outline" className="text-xs">
                            {inspectionType === 'LINE_INSPECTION' ? 'Line' : inspectionType === 'PATROL_INSPECTION' ? 'Patrol' : inspectionType === 'INCOMING_INSPECTION' ? 'Incoming' : 'Lot'}
                        </Badge>
                        {lotContext?.one_no_qty_equal_kgs && (
                            <>
                                <span>•</span>
                                <span className="text-xs">1 pc = {lotContext.one_no_qty_equal_kgs} kg</span>
                            </>
                        )}
                    </div>

                    <Card>
                        <CardContent className="pt-4">
                            <Label className="text-xs">Total Inspected Qty (Nos)</Label>
                            <Input
                                type="number"
                                min="0"
                                placeholder="e.g. 250"
                                value={inspectedQtyNos}
                                onChange={e => setInspectedQtyNos(e.target.value)}
                            />
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="text-base flex items-center justify-between">
                                <span>Defect Entries</span>
                                <Button size="sm" variant="outline" onClick={addDefectRow}>
                                    <Plus className="w-4 h-4 mr-1" /> Add
                                </Button>
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            {defects.length === 0 && (
                                <p className="text-sm text-muted-foreground text-center py-4">
                                    No defects added yet. Click "Add" to enter defect rows.
                                </p>
                            )}
                            {defects.map((row, idx) => (
                                <div key={row.id} className="flex gap-2 items-end">
                                    <div className="flex-1">
                                        <Label className="text-xs">Defect Type</Label>
                                        {defectCatalog.length > 0 ? (
                                            <Select
                                                value={row.defect_type}
                                                onValueChange={v => updateDefectRow(row.id, 'defect_type', v)}
                                            >
                                                <SelectTrigger>
                                                    <SelectValue placeholder="Select defect type..." />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {defectCatalog.map(d => (
                                                        <SelectItem key={d.defect_type} value={d.defect_type}>
                                                            {d.defect_label || d.defect_type}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        ) : (
                                            <Input
                                                placeholder="No defect template configured — type to enter"
                                                value={row.defect_type}
                                                onChange={e => updateDefectRow(row.id, 'defect_type', e.target.value)}
                                            />
                                        )}
                                    </div>
                                    <div className="w-24">
                                        <Label className="text-xs">Rejected Nos</Label>
                                        <Input
                                            type="number"
                                            min="0"
                                            placeholder="0"
                                            value={row.rejected_nos}
                                            onChange={e => updateDefectRow(row.id, 'rejected_nos', e.target.value)}
                                        />
                                    </div>
                                    <div className="w-24">
                                        <Label className="text-xs">Rejected Kg</Label>
                                        <Input
                                            type="number"
                                            step="0.001"
                                            min="0"
                                            placeholder="0.000"
                                            value={row.rejected_kg}
                                            onChange={e => updateDefectRow(row.id, 'rejected_kg', e.target.value)}
                                        />
                                    </div>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => removeDefectRow(row.id)}
                                        className="text-destructive"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </Button>
                                </div>
                            ))}
                            {defectError && (
                                <Alert variant="destructive">
                                    <AlertCircle className="h-4 w-4" />
                                    <AlertDescription>{defectError}</AlertDescription>
                                </Alert>
                            )}
                        </CardContent>
                    </Card>

                    {lotContext && (
                        <Card>
                            <CardContent className="pt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                                <div><span className="text-muted-foreground">Job Card:</span> <span className="font-mono">{lotContext.job_card}</span></div>
                                <div><span className="text-muted-foreground">Work Order:</span> <span className="font-mono">{lotContext.work_order || '—'}</span></div>
                                <div><span className="text-muted-foreground">Item:</span> <span>{lotContext.production_item || lotContext.item_code || '—'}</span></div>
                                <div><span className="text-muted-foreground">Mould:</span> <span>{lotContext.mould || '—'}</span></div>
                                <div><span className="text-muted-foreground">Workstation:</span> <span>{lotContext.workstation || '—'}</span></div>
                            </CardContent>
                        </Card>
                    )}

                    <Button onClick={handleReview} className="w-full" size="lg">
                        Review & Submit
                    </Button>
                </div>
            )}

            {/* Step: Review */}
            {step === 'review' && (
                <div className="flex flex-col gap-4 flex-1">
                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="text-base">Review Inspection</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="grid grid-cols-2 gap-2 text-sm">
                                <div><span className="text-muted-foreground">Operator:</span> {operatorName}</div>
                                <div><span className="text-muted-foreground">Lot:</span> <span className="font-mono">{lotContext?.lot_no}</span></div>
                                <div><span className="text-muted-foreground">Job Card:</span> <span className="font-mono">{lotContext?.job_card}</span></div>
                                <div><span className="text-muted-foreground">Type:</span> {inspectionType}</div>
                                <div><span className="text-muted-foreground">Mould:</span> {lotContext?.mould || '—'}</div>
                                <div><span className="text-muted-foreground">Item:</span> {lotContext?.production_item || '—'}</div>
                            </div>

                            <Separator />

                            <div>
                                <Label className="text-xs text-muted-foreground mb-1 block">Defects</Label>
                                {defects.map((d, i) => (
                                    <div key={d.id} className="flex gap-4 text-sm py-1">
                                        <span>{i + 1}.</span>
                                        <span className="flex-1">{d.defect_type}</span>
                                        <span>{d.rejected_nos} pcs</span>
                                        <span>{d.rejected_kg} kg</span>
                                    </div>
                                ))}
                            </div>

                            <Separator />

                            {/* Legacy parity: no Accept/Reject choice — a single
                                Submit. Outcome is derived from the defect entry
                                (Rejected when any qty was rejected, else Accepted)
                                and shown read-only here. */}
                            <div className="flex items-center gap-2 text-sm">
                                <span className="text-muted-foreground">Outcome:</span>
                                {status === 'Rejected' ? (
                                    <span className="inline-flex items-center font-medium text-destructive">
                                        <AlertCircle className="w-4 h-4 mr-1" /> Rejected
                                    </span>
                                ) : (
                                    <span className="inline-flex items-center font-medium text-green-600">
                                        <CheckCircle2 className="w-4 h-4 mr-1" /> Accepted
                                    </span>
                                )}
                            </div>

                            <div>
                                <Label className="text-xs mb-1">Remarks (optional)</Label>
                                <Input
                                    placeholder="Any notes..."
                                    value={remarks}
                                    onChange={e => setRemarks(e.target.value)}
                                />
                            </div>

                            {submitError && (
                                <Alert variant="destructive">
                                    <AlertCircle className="h-4 w-4" />
                                    <AlertDescription>{submitError}</AlertDescription>
                                </Alert>
                            )}
                        </CardContent>
                    </Card>

                    <div className="flex gap-3">
                        <Button variant="outline" onClick={() => setStep('defects')} className="flex-1">
                            Back
                        </Button>
                        <Button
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
