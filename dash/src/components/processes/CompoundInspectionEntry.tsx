import { useState, useCallback, useRef } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
    User, Calendar, Package, Weight, Hash, CheckCircle2,
    AlertCircle, AlertTriangle, FlaskConical, ShieldCheck, Loader2
} from 'lucide-react'
import { format } from 'date-fns'
import type { ProcessComponentProps } from '@/lib/processRegistry'

// ─── Types ───────────────────────────────────────────────────────────────────

interface QCParameter {
    specification: string
    min_value: number
    max_value: number
    idx: number
}

interface CompoundInfo {
    scan_compound: string
    compound_ref: string
    item_name: string
    batch_no: string
    qty: number
    stock_id: string
    dc_receipt_id: string
    warehouse: string
    item_aging: number
    min_hardness: number; max_hardness: number
    sg_min: number; sg_max: number
    ts2_min: number; ts2_max: number
    tc_90_min: number; tc_90_max: number
    qc_template: string
    parameters: QCParameter[]
}

interface ObservedValues {
    hardness_observed: string
    sg_observed: string
    ts2_observed: string
    tc_90_observed: string
}

interface QAOverrideValues {
    q_hardness_observed: string
    q_sg_observed: string
    q_ts2_observed: string
    q_tc_90_observed: string
}

interface OutOfRangeFlags {
    no_enough_hardness: boolean
    no_enough_sg: boolean
    no_enough_ts2: boolean
    no_enough_tc90: boolean
}

type SubmissionStepStatus = 'pending' | 'running' | 'success' | 'failed' | 'skipped'

interface TargetStep {
    target: 'Legacy' | 'Ops'
    log_name: string
    url: string
    method: string
    req_params: any
    status: SubmissionStepStatus
    message?: string
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isInRange(value: string, min: number, max: number): boolean {
    const v = parseFloat(value)
    if (isNaN(v)) return false
    return v >= min && v <= max
}

function computeOutOfRange(observed: ObservedValues, info: CompoundInfo): OutOfRangeFlags {
    return {
        no_enough_hardness: !isInRange(observed.hardness_observed, info.min_hardness, info.max_hardness),
        no_enough_sg: !isInRange(observed.sg_observed, info.sg_min, info.sg_max),
        no_enough_ts2: !isInRange(observed.ts2_observed, info.ts2_min, info.ts2_max),
        no_enough_tc90: !isInRange(observed.tc_90_observed, info.tc_90_min, info.tc_90_max),
    }
}

function computeStatus(flags: OutOfRangeFlags): 'Accepted' | 'Rejected' {
    return (flags.no_enough_hardness || flags.no_enough_sg || flags.no_enough_ts2 || flags.no_enough_tc90)
        ? 'Rejected'
        : 'Accepted'
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function CompoundInspectionEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {

    // ── Form State ──
    const [postingDate, setPostingDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'))
    const [operatorScan, setOperatorScan] = useState<string>('')
    const [operatorId, setOperatorId] = useState<string>('')
    const [operatorName, setOperatorName] = useState<string>('')
    const [barcode, setBarcode] = useState<string>('')
    const [compoundInfo, setCompoundInfo] = useState<CompoundInfo | null>(null)
    const [sampleWeight, setSampleWeight] = useState<string>('')
    const [cavityNo, setCavityNo] = useState<string>('')
    const [observed, setObserved] = useState<ObservedValues>({
        hardness_observed: '', sg_observed: '', ts2_observed: '', tc_90_observed: ''
    })
    const [outOfRange, setOutOfRange] = useState<OutOfRangeFlags>({
        no_enough_hardness: false, no_enough_sg: false, no_enough_ts2: false, no_enough_tc90: false
    })
    const [inspectionStatus, setInspectionStatus] = useState<'Accepted' | 'Rejected' | null>(null)

    // Maturation approver (only if no_enough_aging)
    const [noEnoughAging, setNoEnoughAging] = useState<boolean>(false)
    const [approverScan, setApproverScan] = useState<string>('')
    const [approverId, setApproverId] = useState<string>('')
    const [approverName, setApproverName] = useState<string>('')

    // Quality approver (only if any reading out-of-range)
    const [qaApproverScan, setQaApproverScan] = useState<string>('')
    const [qaApproverId, setQaApproverId] = useState<string>('')
    const [qaApproverName, setQaApproverName] = useState<string>('')
    const [qaOverride, setQaOverride] = useState<QAOverrideValues>({
        q_hardness_observed: '', q_sg_observed: '', q_ts2_observed: '', q_tc_90_observed: ''
    })

    // UI State
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [targetSteps, setTargetSteps] = useState<TargetStep[]>([])
    const [isComplete, setIsComplete] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    const barcodeInputRef = useRef<HTMLInputElement>(null)

    // ── API Calls ──
    const { call: validateOperator } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_operator_role'
    )
    const { call: validateBarcode } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_compound_barcode'
    )
    const { call: checkAging } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.check_compound_aging'
    )
    const { call: initializeSubmission } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.initialize_submission'
    )
    const { call: executeSubmissionStep } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.execute_submission_step'
    )

    // ── Handlers ──

    const handleOperatorScan = useCallback(async (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key !== 'Enter') return
        const scan = operatorScan.trim()
        if (!scan) return
        setError('')
        try {
            const res: any = await validateOperator({ employee_scan: scan, process_code: processCode })
            if (res?.message?.status === 'Success' || res?.message?.operator_id) {
                setOperatorId(res.message.operator_id || scan)
                setOperatorName(res.message.operator_name || '')
            } else {
                setError(res?.message?.message || 'Employee validation failed')
                setOperatorId(''); setOperatorName('')
            }
        } catch {
            setError('Failed to validate employee')
        }
    }, [operatorScan, validateOperator, processCode])

    const handleBarcodeScan = useCallback(async (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key !== 'Enter') return
        const scan = barcode.trim()
        if (!scan) return
        setError('')
        setCompoundInfo(null)
        setSampleWeight('')
        setCavityNo('')
        setObserved({ hardness_observed: '', sg_observed: '', ts2_observed: '', tc_90_observed: '' })
        setOutOfRange({ no_enough_hardness: false, no_enough_sg: false, no_enough_ts2: false, no_enough_tc90: false })
        setInspectionStatus(null)

        try {
            const res: any = await validateBarcode({ barcode: scan })
            const data = res?.message
            if (data?.status === 'Success' && data?.compound) {
                const ci: CompoundInfo = data.compound
                setCompoundInfo(ci)

                // Check aging
                try {
                    const agingRes: any = await checkAging({
                        barcode: scan,
                        stock_id: ci.stock_id,
                        dc_receipt_id: ci.dc_receipt_id,
                        compound_ref: ci.compound_ref
                    })
                    const agingStatus = agingRes?.message?.status
                    setNoEnoughAging(agingStatus === 'Insufficient')
                } catch {
                    setNoEnoughAging(false)
                }
            } else {
                setError(data?.message || `No compound found for barcode ${scan}`)
            }
        } catch {
            setError('Failed to validate compound barcode')
        }
    }, [barcode, validateBarcode, checkAging])

    const handleApproverScan = useCallback(async (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key !== 'Enter') return
        const scan = approverScan.trim()
        if (!scan) return
        setError('')
        try {
            const res: any = await validateOperator({ employee_scan: scan, process_code: processCode })
            if (res?.message?.operator_id) {
                setApproverId(res.message.operator_id)
                setApproverName(res.message.operator_name || '')
            } else {
                setError(res?.message?.message || 'Approver validation failed')
            }
        } catch { setError('Failed to validate approver') }
    }, [approverScan, validateOperator, processCode])

    const handleQaApproverScan = useCallback(async (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key !== 'Enter') return
        const scan = qaApproverScan.trim()
        if (!scan) return
        setError('')
        try {
            const res: any = await validateOperator({ employee_scan: scan, process_code: processCode })
            if (res?.message?.operator_id) {
                setQaApproverId(res.message.operator_id)
                setQaApproverName(res.message.operator_name || '')
            } else {
                setError(res?.message?.message || 'QA Approver validation failed')
            }
        } catch { setError('Failed to validate QA approver') }
    }, [qaApproverScan, validateOperator, processCode])

    // Recompute flags + status whenever observed values change
    const handleObservedChange = useCallback((field: keyof ObservedValues, value: string) => {
        const newObs = { ...observed, [field]: value }
        setObserved(newObs)
        if (compoundInfo && allReadingsEntered(newObs)) {
            const flags = computeOutOfRange(newObs, compoundInfo)
            setOutOfRange(flags)
            setInspectionStatus(computeStatus(flags))
        }
    }, [observed, compoundInfo])

    // ── Validation ──

    const allReadingsEntered = (obs: ObservedValues = observed) => {
        return obs.hardness_observed !== '' && obs.sg_observed !== '' &&
            obs.ts2_observed !== '' && obs.tc_90_observed !== ''
    }

    const anyOutOfRange = outOfRange.no_enough_hardness || outOfRange.no_enough_sg ||
        outOfRange.no_enough_ts2 || outOfRange.no_enough_tc90

    const allQaReadingsEntered = () => {
        if (!anyOutOfRange) return true
        return qaApproverId !== '' &&
            qaOverride.q_hardness_observed !== '' && qaOverride.q_sg_observed !== '' &&
            qaOverride.q_ts2_observed !== '' && qaOverride.q_tc_90_observed !== ''
    }

    const canSubmit = () => {
        if (!operatorId || !compoundInfo) return false
        if (!sampleWeight || parseFloat(sampleWeight) <= 0 || parseFloat(sampleWeight) > 100) return false
        if (!cavityNo || parseInt(cavityNo) <= 0) return false
        if (noEnoughAging && !approverId) return false
        if (!allReadingsEntered()) return false
        if (!allQaReadingsEntered()) return false
        return true
    }

    // ── Generate Payload ──

    const generatePayload = (): Record<string, any> => {
        if (!compoundInfo) return {}

        const sampleWt = parseFloat(sampleWeight) || 0
        const transferQty = Math.max(0, compoundInfo.qty - sampleWt)

        // Build parameter_readings for QI Readings child table on Ops
        const parameterReadings = [
            { specification: 'Hardness', reading_1: observed.hardness_observed, min_value: compoundInfo.min_hardness, max_value: compoundInfo.max_hardness, status: outOfRange.no_enough_hardness ? 'Rejected' : 'Accepted' },
            { specification: 'SG', reading_1: observed.sg_observed, min_value: compoundInfo.sg_min, max_value: compoundInfo.sg_max, status: outOfRange.no_enough_sg ? 'Rejected' : 'Accepted' },
            { specification: 'TS2', reading_1: observed.ts2_observed, min_value: compoundInfo.ts2_min, max_value: compoundInfo.ts2_max, status: outOfRange.no_enough_ts2 ? 'Rejected' : 'Accepted' },
            { specification: 'TC 90', reading_1: observed.tc_90_observed, min_value: compoundInfo.tc_90_min, max_value: compoundInfo.tc_90_max, status: outOfRange.no_enough_tc90 ? 'Rejected' : 'Accepted' },
        ]

        return {
            process_code: processCode,
            // Core fields
            operator_id: operatorId,
            operator_name: operatorName,
            posting_date: postingDate,
            // Compound info
            scan_compound: compoundInfo.scan_compound,
            compound_ref: compoundInfo.compound_ref,
            item_name: compoundInfo.item_name,
            batch_no: compoundInfo.batch_no,
            qty: compoundInfo.qty,
            stock_id: compoundInfo.stock_id,
            dc_receipt_id: compoundInfo.dc_receipt_id,
            sample_weight: sampleWt,
            transfer_qty: transferQty,
            cavity_no: parseInt(cavityNo),
            // QI template
            qc_template: compoundInfo.qc_template,
            // QC Ranges (for legacy mapping)
            min_hardness: compoundInfo.min_hardness, max_hardness: compoundInfo.max_hardness,
            sg_min: compoundInfo.sg_min, sg_max: compoundInfo.sg_max,
            ts2_min: compoundInfo.ts2_min, ts2_max: compoundInfo.ts2_max,
            tc_90_min: compoundInfo.tc_90_min, tc_90_max: compoundInfo.tc_90_max,
            // Inspector readings
            hardness_observed: parseFloat(observed.hardness_observed),
            sg_observed: parseFloat(observed.sg_observed),
            ts2_observed: parseFloat(observed.ts2_observed),
            tc_90_observed: parseFloat(observed.tc_90_observed),
            // Out-of-range flags (for legacy)
            no_enough_hardness: outOfRange.no_enough_hardness ? 1 : 0,
            no_enough_sg: outOfRange.no_enough_sg ? 1 : 0,
            no_enough_ts2: outOfRange.no_enough_ts2 ? 1 : 0,
            no_enough_tc90: outOfRange.no_enough_tc90 ? 1 : 0,
            // Computed status
            status: inspectionStatus || 'Rejected',
            // Maturation approver
            no_enough_aging: noEnoughAging ? 1 : 0,
            approver_id: approverId,
            approver_name: approverName,
            // Quality approver overrides
            quality_approver_id: qaApproverId,
            quality_approver_name: qaApproverName,
            q_hardness_observed: parseFloat(qaOverride.q_hardness_observed) || 0,
            q_sg_observed: parseFloat(qaOverride.q_sg_observed) || 0,
            q_ts2_observed: parseFloat(qaOverride.q_ts2_observed) || 0,
            q_tc_90_observed: parseFloat(qaOverride.q_tc_90_observed) || 0,
            // QI ref written back after submission
            qc_inspection_ref: '',
            // Ops payload helpers
            parameter_readings: parameterReadings,
        }
    }

    // ── Live Feedback Submission ──

    const handleSubmit = useCallback(async () => {
        if (!canSubmit()) return
        setError('')
        setIsSubmitting(true)
        setTargetSteps([])

        try {
            const payload = generatePayload()
            const initRes: any = await initializeSubmission({ payload })
            const msg = initRes?.message
            if (msg?.status !== 'Success') {
                setError(msg?.message || 'Failed to initialize submission')
                setIsSubmitting(false)
                return
            }

            const steps: TargetStep[] = (msg.target_logs || []).map((tl: any) => ({
                target: tl.target,
                log_name: tl.log_name,
                url: tl.url,
                method: tl.method,
                req_params: tl.req_params,
                status: 'pending' as SubmissionStepStatus
            }))
            setTargetSteps([...steps])

            // Execute each step in sequence
            let allSuccess = true
            for (let i = 0; i < steps.length; i++) {
                const step = steps[i]
                steps[i] = { ...step, status: 'running' }
                setTargetSteps([...steps])

                try {
                    const stepRes: any = await executeSubmissionStep({
                        log_name: step.log_name,
                        target_info: { target: step.target, url: step.url, method: step.method, req_params: step.req_params }
                    })
                    const stepMsg = stepRes?.message
                    const status = (stepMsg?.status || 'failed').toLowerCase() as SubmissionStepStatus
                    steps[i] = { ...steps[i], status: status === 'success' ? 'success' : 'failed', message: stepMsg?.message }
                    setTargetSteps([...steps])
                    if (status !== 'success') allSuccess = false
                } catch (e: any) {
                    steps[i] = { ...steps[i], status: 'failed', message: String(e) }
                    setTargetSteps([...steps])
                    allSuccess = false
                }
            }

            setIsComplete(true)
            setSubmissionResult({ success: allSuccess, steps })
        } catch (e: any) {
            setError(String(e))
        } finally {
            setIsSubmitting(false)
        }
    }, [canSubmit, generatePayload, initializeSubmission, executeSubmissionStep])

    const handleReset = useCallback(() => {
        setOperatorScan(''); setOperatorId(''); setOperatorName('')
        setBarcode(''); setCompoundInfo(null)
        setSampleWeight(''); setCavityNo('')
        setObserved({ hardness_observed: '', sg_observed: '', ts2_observed: '', tc_90_observed: '' })
        setOutOfRange({ no_enough_hardness: false, no_enough_sg: false, no_enough_ts2: false, no_enough_tc90: false })
        setInspectionStatus(null)
        setNoEnoughAging(false); setApproverScan(''); setApproverId(''); setApproverName('')
        setQaApproverScan(''); setQaApproverId(''); setQaApproverName('')
        setQaOverride({ q_hardness_observed: '', q_sg_observed: '', q_ts2_observed: '', q_tc_90_observed: '' })
        setError(''); setIsSubmitting(false); setTargetSteps([]); setIsComplete(false); setSubmissionResult(null)
        setPostingDate(format(new Date(), 'yyyy-MM-dd'))
    }, [])

    // ─── Render ────────────────────────────────────────────────────────────────

    if (isComplete && submissionResult) {
        return <SuccessView result={submissionResult} onReset={handleReset} compoundInfo={compoundInfo} inspectionStatus={inspectionStatus} />
    }

    return (
        <div className="flex flex-col gap-4 p-4 max-w-2xl mx-auto">

            {/* ── Header ── */}
            <Card>
                <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-lg">
                        <FlaskConical className="w-5 h-5 text-blue-600" />
                        Compound Inspection
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="flex items-center gap-3">
                        <Calendar className="w-4 h-4 text-muted-foreground" />
                        <Label htmlFor="posting_date" className="w-32 shrink-0">Posting Date</Label>
                        <Input
                            id="posting_date"
                            type="date"
                            value={postingDate}
                            onChange={e => setPostingDate(e.target.value)}
                            className="max-w-[180px]"
                        />
                    </div>
                </CardContent>
            </Card>

            {/* ── Step 1: Employee ID ── */}
            <Card>
                <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-base">
                        <User className="w-4 h-4" />
                        Scan Employee ID
                        {operatorId && <Badge variant="outline" className="ml-auto text-green-700 border-green-300 bg-green-50">✓ {operatorName}</Badge>}
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <Input
                        id="operator_scan"
                        placeholder="Scan or enter Employee ID..."
                        value={operatorScan}
                        onChange={e => setOperatorScan(e.target.value)}
                        onKeyDown={handleOperatorScan}
                        disabled={!!operatorId}
                    />
                    {operatorId && (
                        <button onClick={() => { setOperatorScan(''); setOperatorId(''); setOperatorName('') }}
                            className="text-xs text-muted-foreground underline mt-1">Change operator</button>
                    )}
                </CardContent>
            </Card>

            {/* ── Step 2: Compound Barcode ── */}
            {operatorId && (
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Package className="w-4 h-4" />
                            Scan Compound Barcode
                            {compoundInfo && <Badge variant="outline" className="ml-auto text-green-700 border-green-300 bg-green-50">✓ {compoundInfo.compound_ref}</Badge>}
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3">
                        <Input
                            ref={barcodeInputRef}
                            id="compound_barcode"
                            placeholder="Scan compound barcode..."
                            value={barcode}
                            onChange={e => setBarcode(e.target.value)}
                            onKeyDown={handleBarcodeScan}
                            disabled={!!compoundInfo}
                        />
                        {compoundInfo && (
                            <div className="rounded-lg border bg-muted/40 p-3 text-sm space-y-1">
                                <div className="font-medium">{compoundInfo.item_name}</div>
                                <div className="text-muted-foreground">Batch: {compoundInfo.batch_no} · Qty: {compoundInfo.qty} kg · Warehouse: {compoundInfo.warehouse}</div>
                                <div className="text-muted-foreground">QC Template: {compoundInfo.qc_template || '—'}</div>
                                <button onClick={() => { setBarcode(''); setCompoundInfo(null); setSampleWeight(''); setCavityNo('') }}
                                    className="text-xs text-muted-foreground underline mt-1">Change compound</button>
                            </div>
                        )}
                    </CardContent>
                </Card>
            )}

            {/* ── Maturation Approver (if no_enough_aging) ── */}
            {compoundInfo && noEnoughAging && (
                <Card className="border-orange-300 bg-orange-50">
                    <CardHeader className="pb-3">
                        <CardTitle className="flex items-center gap-2 text-base text-orange-800">
                            <AlertTriangle className="w-4 h-4" />
                            Maturation Approver Required
                            {approverId && <Badge className="ml-auto bg-orange-100 text-orange-800 border-orange-300">✓ {approverName}</Badge>}
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <p className="text-sm text-orange-700 mb-2">This compound has insufficient aging. Scan a Compound Maturation Approver to proceed.</p>
                        <Input
                            id="approver_scan"
                            placeholder="Scan Approver ID..."
                            value={approverScan}
                            onChange={e => setApproverScan(e.target.value)}
                            onKeyDown={handleApproverScan}
                            disabled={!!approverId}
                        />
                    </CardContent>
                </Card>
            )}

            {/* ── Step 3a: Sample Weight + Cavity No ── */}
            {compoundInfo && (!noEnoughAging || approverId) && (
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base">Sample & Cavity Details</CardTitle>
                    </CardHeader>
                    <CardContent className="grid grid-cols-2 gap-4">
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="sample_weight" className="flex items-center gap-1">
                                <Weight className="w-3.5 h-3.5" /> Sample Weight (gms)
                            </Label>
                            <Input
                                id="sample_weight"
                                type="number"
                                placeholder="Max 100g"
                                value={sampleWeight}
                                onChange={e => setSampleWeight(e.target.value)}
                                min={0.1} max={100} step={0.01}
                            />
                            {sampleWeight && parseFloat(sampleWeight) > 100 && (
                                <p className="text-xs text-red-600">Max 100g allowed</p>
                            )}
                            {sampleWeight && compoundInfo && (
                                <p className="text-xs text-muted-foreground">
                                    Transfer qty: {Math.max(0, compoundInfo.qty - parseFloat(sampleWeight)).toFixed(3)} kg
                                </p>
                            )}
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="cavity_no" className="flex items-center gap-1">
                                <Hash className="w-3.5 h-3.5" /> Cavity No.
                            </Label>
                            <Input
                                id="cavity_no"
                                type="number"
                                placeholder="Enter cavity number"
                                value={cavityNo}
                                onChange={e => setCavityNo(e.target.value)}
                                min={1} step={1}
                            />
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* ── Step 4: QC Readings ── */}
            {compoundInfo && sampleWeight && cavityNo && (!noEnoughAging || approverId) && (
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="flex items-center gap-2 text-base">
                            Inspector Readings
                            {inspectionStatus && (
                                <Badge className={`ml-auto ${inspectionStatus === 'Accepted' ? 'bg-green-100 text-green-800 border-green-300' : 'bg-red-100 text-red-800 border-red-300'}`}>
                                    {inspectionStatus === 'Accepted' ? <CheckCircle2 className="w-3 h-3 mr-1 inline" /> : <AlertCircle className="w-3 h-3 mr-1 inline" />}
                                    {inspectionStatus}
                                </Badge>
                            )}
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="grid grid-cols-2 gap-4">
                        {[
                            { key: 'hardness_observed' as const, label: 'Hardness', min: compoundInfo.min_hardness, max: compoundInfo.max_hardness, flag: outOfRange.no_enough_hardness },
                            { key: 'sg_observed' as const, label: 'SG', min: compoundInfo.sg_min, max: compoundInfo.sg_max, flag: outOfRange.no_enough_sg },
                            { key: 'ts2_observed' as const, label: 'TS2', min: compoundInfo.ts2_min, max: compoundInfo.ts2_max, flag: outOfRange.no_enough_ts2 },
                            { key: 'tc_90_observed' as const, label: 'TC 90', min: compoundInfo.tc_90_min, max: compoundInfo.tc_90_max, flag: outOfRange.no_enough_tc90 },
                        ].map(({ key, label, min, max, flag }) => (
                            <div key={key} className="flex flex-col gap-1">
                                <Label htmlFor={key} className={`flex items-center justify-between text-sm ${flag && observed[key] ? 'text-red-600' : ''}`}>
                                    {label}
                                    <span className="text-xs text-muted-foreground font-normal">({min} – {max})</span>
                                </Label>
                                <Input
                                    id={key}
                                    type="number"
                                    placeholder={`${min} – ${max}`}
                                    value={observed[key]}
                                    onChange={e => handleObservedChange(key, e.target.value)}
                                    className={flag && observed[key] ? 'border-red-400 focus:ring-red-400' : ''}
                                    step={0.01}
                                />
                                {observed[key] && (
                                    <span className={`text-xs ${flag ? 'text-red-600' : 'text-green-600'}`}>
                                        {flag ? '✗ Out of range' : '✓ In range'}
                                    </span>
                                )}
                            </div>
                        ))}
                    </CardContent>
                </Card>
            )}

            {/* ── Quality Approver (if any reading out-of-range) ── */}
            {anyOutOfRange && allReadingsEntered() && (
                <Card className="border-red-300 bg-red-50">
                    <CardHeader className="pb-3">
                        <CardTitle className="flex items-center gap-2 text-base text-red-800">
                            <ShieldCheck className="w-4 h-4" />
                            Quality Approver Required
                            {qaApproverId && <Badge className="ml-auto bg-red-100 text-red-800 border-red-300">✓ {qaApproverName}</Badge>}
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3">
                        <p className="text-sm text-red-700">One or more readings are out of range. Scan a Quality Approver to override.</p>
                        <Input
                            id="qa_approver_scan"
                            placeholder="Scan Quality Approver ID..."
                            value={qaApproverScan}
                            onChange={e => setQaApproverScan(e.target.value)}
                            onKeyDown={handleQaApproverScan}
                            disabled={!!qaApproverId}
                        />
                        {qaApproverId && (
                            <div className="grid grid-cols-2 gap-4">
                                {[
                                    { key: 'q_hardness_observed' as const, label: 'Hardness (QA)', min: compoundInfo!.min_hardness, max: compoundInfo!.max_hardness },
                                    { key: 'q_sg_observed' as const, label: 'SG (QA)', min: compoundInfo!.sg_min, max: compoundInfo!.sg_max },
                                    { key: 'q_ts2_observed' as const, label: 'TS2 (QA)', min: compoundInfo!.ts2_min, max: compoundInfo!.ts2_max },
                                    { key: 'q_tc_90_observed' as const, label: 'TC 90 (QA)', min: compoundInfo!.tc_90_min, max: compoundInfo!.tc_90_max },
                                ].map(({ key, label, min, max }) => (
                                    <div key={key} className="flex flex-col gap-1">
                                        <Label htmlFor={key} className="text-sm">{label} <span className="text-xs text-muted-foreground">({min}–{max})</span></Label>
                                        <Input id={key} type="number" placeholder={`${min} – ${max}`} value={qaOverride[key]}
                                            onChange={e => setQaOverride(q => ({ ...q, [key]: e.target.value }))} step={0.01} />
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>
            )}

            {/* ── Error ── */}
            {error && (
                <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription dangerouslySetInnerHTML={{ __html: error }} />
                </Alert>
            )}

            {/* ── Submission Progress ── */}
            {isSubmitting && targetSteps.length > 0 && (
                <Card>
                    <CardHeader className="pb-3"><CardTitle className="text-base">Submission in Progress</CardTitle></CardHeader>
                    <CardContent className="space-y-2">
                        {targetSteps.map((step, i) => (
                            <div key={i} className="flex items-center gap-3 text-sm p-2 rounded-lg border">
                                {step.status === 'running' && <Loader2 className="w-4 h-4 animate-spin text-blue-600" />}
                                {step.status === 'success' && <CheckCircle2 className="w-4 h-4 text-green-600" />}
                                {step.status === 'failed' && <AlertCircle className="w-4 h-4 text-red-600" />}
                                {step.status === 'pending' && <div className="w-4 h-4 rounded-full border-2 border-gray-300" />}
                                <span className="font-medium">{step.target}</span>
                                <span className="text-muted-foreground text-xs ml-auto">{step.status}</span>
                            </div>
                        ))}
                    </CardContent>
                </Card>
            )}

            {/* ── Footer Actions ── */}
            <Card>
                <CardFooter className="flex gap-3 pt-4">
                    <Button variant="outline" onClick={handleReset} className="w-1/3">Reset</Button>
                    <Button
                        onClick={handleSubmit}
                        disabled={!canSubmit() || isSubmitting}
                        className="flex-1 bg-blue-600 hover:bg-blue-700 text-white"
                    >
                        {isSubmitting ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Submitting...</> : 'Submit Inspection'}
                    </Button>
                </CardFooter>
            </Card>
        </div>
    )
}

// ─── Success View ─────────────────────────────────────────────────────────────

function SuccessView({ result, onReset, compoundInfo, inspectionStatus }: {
    result: any, onReset: () => void
    compoundInfo: CompoundInfo | null, inspectionStatus: 'Accepted' | 'Rejected' | null
}) {
    const accepted = inspectionStatus === 'Accepted'
    return (
        <div className="flex flex-col gap-4 p-4 max-w-2xl mx-auto">
            <Card className={accepted ? 'border-green-300 bg-green-50' : 'border-orange-300 bg-orange-50'}>
                <CardHeader>
                    <CardTitle className={`flex items-center gap-2 ${accepted ? 'text-green-800' : 'text-orange-800'}`}>
                        {accepted ? <CheckCircle2 className="w-6 h-6" /> : <AlertTriangle className="w-6 h-6" />}
                        Inspection {inspectionStatus}
                    </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                    {compoundInfo && (
                        <>
                            <p><span className="font-medium">Compound:</span> {compoundInfo.compound_ref} — {compoundInfo.item_name}</p>
                            <p><span className="font-medium">Batch:</span> {compoundInfo.batch_no}</p>
                        </>
                    )}
                    {accepted ? (
                        <p className="text-green-700 font-medium">✓ Batch transferred to U3-Store</p>
                    ) : (
                        <p className="text-orange-700 font-medium">⚠ Batch remains in Compound Testing warehouse</p>
                    )}
                </CardContent>
                <CardFooter>
                    <div className="w-full space-y-1">
                        {result.steps?.map((s: any, i: number) => (
                            <div key={i} className={`flex items-center gap-2 text-xs p-1.5 rounded ${s.status === 'success' ? 'text-green-700' : 'text-red-700'}`}>
                                {s.status === 'success' ? <CheckCircle2 className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
                                {s.target}: {s.status}
                            </div>
                        ))}
                        <Button onClick={onReset} className="w-full mt-3">New Inspection</Button>
                    </div>
                </CardFooter>
            </Card>
        </div>
    )
}
