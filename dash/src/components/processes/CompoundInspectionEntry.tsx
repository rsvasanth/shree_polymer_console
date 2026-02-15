import { useState, useEffect, useRef } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent, CardFooter } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
    Calendar, Clock, User, Package, CheckCircle2, AlertCircle,
    AlertTriangle, Search, Shield, FlaskConical, FileText, Beaker
} from 'lucide-react'
import { format } from 'date-fns'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from "@/components/ui/dialog"

import type { CompoundInspectionEntryProps } from './types'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'

// ── Types ────────────────────────────────────────────────────────────────────

interface CompoundData {
    compound_ref: string
    batch_no: string
    qty: number
    stock_id: string
    dc_receipt_id: string
    min_hardness: number
    max_hardness: number
    sg_min: number
    sg_max: number
    ts2_min: number
    ts2_max: number
    tc_90_min: number
    tc_90_max: number
}

interface AgingData {
    no_enough_aging: 0 | 1
    aging_remaining: string
    aging_status: string
}

// ── Component ────────────────────────────────────────────────────────────────

export function CompoundInspectionEntry({ processCode, onComplete, onCancel }: CompoundInspectionEntryProps) {
    const { template, isLoading, getStepValidations } = useProcessTemplate(processCode)

    // ── Form Data ─────────────────────────────────────────────────────────
    const [postingDate, setPostingDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'))
    const [postingTime, setPostingTime] = useState<string>(format(new Date(), 'HH:mm'))
    const [operator, setOperator] = useState<string>('')
    const [operatorName, setOperatorName] = useState<string>('')

    // Compound barcode
    const [scanCompound, setScanCompound] = useState<string>('')
    const [compoundData, setCompoundData] = useState<CompoundData | null>(null)

    // Aging
    const [agingData, setAgingData] = useState<AgingData | null>(null)
    const [maturationApprover, setMaturationApprover] = useState<string>('')
    const [maturationApproverName, setMaturationApproverName] = useState<string>('')

    // QC Measurements
    const [hardness, setHardness] = useState<string>('')
    const [sg, setSg] = useState<string>('')
    const [ts2, setTs2] = useState<string>('')
    const [tc90, setTc90] = useState<string>('')

    // Quality Approver
    const [qualityApprover, setQualityApprover] = useState<string>('')
    const [qualityApproverName, setQualityApproverName] = useState<string>('')

    // Quality Approver Readings
    const [qHardness, setQHardness] = useState<string>('')
    const [qSg, setQSg] = useState<string>('')
    const [qTs2, setQTs2] = useState<string>('')
    const [qTc90, setQTc90] = useState<string>('')

    // Remarks
    const [remarks, setRemarks] = useState<string>('')

    // UI state
    const [error, setError] = useState<string>('')
    const [showPreview, setShowPreview] = useState<boolean>(false)
    const [fullPayload, setFullPayload] = useState<any>(null)
    const [isPreviewLoading, setIsPreviewLoading] = useState<boolean>(false)
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)
    const [currentReferenceID, setCurrentReferenceID] = useState<string>('')

    // Refs for auto-focus
    const compoundInputRef = useRef<HTMLInputElement>(null)

    // ── API Calls ─────────────────────────────────────────────────────────

    const { call: validateOperator } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_operator_role'
    )

    const { call: validateCompoundBarcode } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_compound_barcode'
    )

    const { call: checkCompoundAging } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.check_compound_aging'
    )

    const { call: submitInspection } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.submit_compound_inspection'
    )

    const { call: fetchInspectionPayload } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.get_inspection_payload'
    )

    // ── Derived state ─────────────────────────────────────────────────────

    const noEnoughHardness: 0 | 1 = compoundData && hardness !== ''
        ? (parseFloat(hardness) < compoundData.min_hardness || parseFloat(hardness) > compoundData.max_hardness ? 1 : 0)
        : 0

    const noEnoughSg: 0 | 1 = compoundData && sg !== ''
        ? (parseFloat(sg) < compoundData.sg_min || parseFloat(sg) > compoundData.sg_max ? 1 : 0)
        : 0

    const noEnoughTs2: 0 | 1 = compoundData && ts2 !== ''
        ? (parseFloat(ts2) < compoundData.ts2_min || parseFloat(ts2) > compoundData.ts2_max ? 1 : 0)
        : 0

    const noEnoughTc90: 0 | 1 = compoundData && tc90 !== ''
        ? (parseFloat(tc90) < compoundData.tc_90_min || parseFloat(tc90) > compoundData.tc_90_max ? 1 : 0)
        : 0

    const anyQcFailed = noEnoughHardness === 1 || noEnoughSg === 1 || noEnoughTs2 === 1 || noEnoughTc90 === 1

    const needsMaturationApprover = agingData?.no_enough_aging === 1
    const needsQualityApprover = anyQcFailed
    const qualityApproverScanned = qualityApproverName !== ''

    const allMeasurementsEntered = hardness !== '' && sg !== '' && ts2 !== '' && tc90 !== ''

    // ── Handlers ──────────────────────────────────────────────────────────

    const handleOperatorScan = async () => {
        if (!operator) return
        try {
            const requiredRole = getStepValidations('Operator')?.required_role || 'Inspection Operator'
            const apiResult = await validateOperator({
                employee_id: operator,
                required_role: requiredRole
            })
            const result = apiResult?.message || apiResult

            if (result?.status === 'Success') {
                setOperatorName(result.employee_name)
                setError('')
                // Auto-focus compound barcode input
                setTimeout(() => compoundInputRef.current?.focus(), 100)
            } else {
                setOperatorName('')
                setError(result?.message || `Employee ${operator} is not assigned as ${requiredRole}`)
            }
        } catch (err: any) {
            setError(err.message || String(err))
        }
    }

    const handleCompoundScan = async () => {
        if (!scanCompound) return
        setError('')

        try {
            const apiResult = await validateCompoundBarcode({
                barcode: scanCompound
            })
            const result = apiResult?.message || apiResult

            if (result?.status === 'Success') {
                const data: CompoundData = {
                    compound_ref: result.compound_ref || result.item_code,
                    batch_no: result.batch_no,
                    qty: result.qty,
                    stock_id: result.stock_id,
                    dc_receipt_id: result.dc_receipt_id,
                    min_hardness: result.min_hardness ?? 0,
                    max_hardness: result.max_hardness ?? 0,
                    sg_min: result.sg_min ?? 0,
                    sg_max: result.sg_max ?? 0,
                    ts2_min: result.ts2_min ?? 0,
                    ts2_max: result.ts2_max ?? 0,
                    tc_90_min: result.tc_90_min ?? 0,
                    tc_90_max: result.tc_90_max ?? 0,
                }
                setCompoundData(data)
                setCurrentReferenceID(Date.now().toString())

                // Auto-trigger aging check
                await handleAgingCheck(scanCompound, data)
            } else {
                setError(result?.message || 'Invalid compound barcode')
            }
        } catch (err: any) {
            setError(err.message || String(err))
        }
    }

    const handleAgingCheck = async (barcode: string, data: CompoundData) => {
        try {
            const apiResult = await checkCompoundAging({
                barcode,
                compound_ref: data.compound_ref,
                batch_no: data.batch_no
            })
            const result = apiResult?.message || apiResult

            setAgingData({
                no_enough_aging: result?.no_enough_aging ?? 0,
                aging_remaining: result?.aging_remaining || '',
                aging_status: result?.aging_status || 'OK',
            })
        } catch (err: any) {
            // Aging check failure is non-blocking — default to OK
            setAgingData({
                no_enough_aging: 0,
                aging_remaining: '',
                aging_status: 'OK',
            })
            console.error('Aging check failed:', err)
        }
    }

    const handleMaturationApproverScan = async () => {
        if (!maturationApprover) return
        try {
            const requiredRole = getStepValidations('Maturation Approver')?.required_role || 'Maturation Approver'
            const apiResult = await validateOperator({
                employee_id: maturationApprover,
                required_role: requiredRole
            })
            const result = apiResult?.message || apiResult

            if (result?.status === 'Success') {
                setMaturationApproverName(result.employee_name)
                setError('')
            } else {
                setMaturationApproverName('')
                setError(result?.message || `Employee ${maturationApprover} is not assigned as ${requiredRole}`)
            }
        } catch (err: any) {
            setError(err.message || String(err))
        }
    }

    const handleQualityApproverScan = async () => {
        if (!qualityApprover) return
        try {
            const requiredRole = getStepValidations('Quality Approver')?.required_role || 'Quality Approver'
            const apiResult = await validateOperator({
                employee_id: qualityApprover,
                required_role: requiredRole
            })
            const result = apiResult?.message || apiResult

            if (result?.status === 'Success') {
                setQualityApproverName(result.employee_name)
                setError('')
            } else {
                setQualityApproverName('')
                setError(result?.message || `Employee ${qualityApprover} is not assigned as ${requiredRole}`)
            }
        } catch (err: any) {
            setError(err.message || String(err))
        }
    }

    const handleReset = () => {
        setPostingDate(format(new Date(), 'yyyy-MM-dd'))
        setPostingTime(format(new Date(), 'HH:mm'))
        setOperator('')
        setOperatorName('')
        setScanCompound('')
        setCompoundData(null)
        setAgingData(null)
        setMaturationApprover('')
        setMaturationApproverName('')
        setHardness('')
        setSg('')
        setTs2('')
        setTc90('')
        setQualityApprover('')
        setQualityApproverName('')
        setQHardness('')
        setQSg('')
        setQTs2('')
        setQTc90('')
        setRemarks('')
        setError('')
        setShowPreview(false)
        setFullPayload(null)
        setIsPreviewLoading(false)
        setIsSubmitting(false)
        setShowSuccessModal(false)
        setSubmissionResult(null)
        setCurrentReferenceID('')
    }

    // ── Payload ───────────────────────────────────────────────────────────

    const generatePayload = () => {
        if (!compoundData || !operatorName) return null

        const referenceID = currentReferenceID || Date.now().toString()

        const payload: any = {
            reference_id: referenceID,
            metadata: {
                process_type: 'Compound Inspection',
                process_code: 'COMPOUND_INSPECTION',
            },
            compound_inspection_data: {
                scan_compound: scanCompound,
                compound_ref: compoundData.compound_ref,
                batch_no: compoundData.batch_no,
                qty: compoundData.qty,
                stock_id: compoundData.stock_id,
                dc_receipt_id: compoundData.dc_receipt_id,
                posting_date: postingDate,
                posting_time: postingTime,
                operator_id: operator,
                operator_name: operatorName,
                hardness_observed: parseFloat(hardness) || 0,
                sg_observed: parseFloat(sg) || 0,
                ts2_observed: parseFloat(ts2) || 0,
                tc_90_observed: parseFloat(tc90) || 0,
                min_hardness: compoundData.min_hardness,
                max_hardness: compoundData.max_hardness,
                sg_min: compoundData.sg_min,
                sg_max: compoundData.sg_max,
                ts2_min: compoundData.ts2_min,
                ts2_max: compoundData.ts2_max,
                tc_90_min: compoundData.tc_90_min,
                tc_90_max: compoundData.tc_90_max,
                no_enough_aging: agingData?.no_enough_aging ?? 0,
                no_enough_hardness: noEnoughHardness,
                no_enough_sg: noEnoughSg,
                no_enough_ts2: noEnoughTs2,
                no_enough_tc90: noEnoughTc90,
                m_remarks: remarks || undefined,
            }
        }

        // Maturation approver (conditional)
        if (needsMaturationApprover && maturationApproverName) {
            payload.compound_inspection_data.scan_approver = maturationApprover
            payload.compound_inspection_data.approver_id = maturationApprover
            payload.compound_inspection_data.approver_name = maturationApproverName
        }

        // Quality approver (conditional)
        if (needsQualityApprover && qualityApproverName) {
            payload.compound_inspection_data.scan_quality_approver = qualityApprover
            payload.compound_inspection_data.quality_approver_id = qualityApprover
            payload.compound_inspection_data.quality_approver_name = qualityApproverName
            payload.compound_inspection_data.q_hardness_observed = parseFloat(qHardness) || 0
            payload.compound_inspection_data.q_sg_observed = parseFloat(qSg) || 0
            payload.compound_inspection_data.q_ts2_observed = parseFloat(qTs2) || 0
            payload.compound_inspection_data.q_tc_90_observed = parseFloat(qTc90) || 0
        }

        return payload
    }

    // ── Submit ────────────────────────────────────────────────────────────

    const canSubmit = (): boolean => {
        if (!compoundData || !operatorName || !allMeasurementsEntered) return false
        if (needsMaturationApprover && !maturationApproverName) return false
        if (needsQualityApprover && !qualityApproverName) return false
        return true
    }

    const handleSubmit = async () => {
        const payload = generatePayload()
        if (!payload) {
            setError('Please complete all required fields')
            return
        }

        // Date validation
        const start = new Date(`${postingDate}T${postingTime}`)
        const now = new Date()
        const minDate = new Date()
        minDate.setDate(now.getDate() - 1)
        minDate.setHours(0, 0, 0, 0)

        if (start > now) {
            setError('Posting date/time cannot be in the future')
            return
        }
        if (start < minDate) {
            setError('Date can be -1 day or today only')
            return
        }

        setIsSubmitting(true)
        setError('')
        try {
            const apiResult = await submitInspection({ payload })
            const result = apiResult?.message || apiResult

            if (result?.status?.toLowerCase() === 'success' || result?.status?.toLowerCase() === 'pending') {
                setSubmissionResult(result)
                setShowSuccessModal(true)
            } else {
                setError(result?.message || 'Submission failed')
                setCurrentReferenceID('')
            }
        } catch (err: any) {
            setError(err.message || String(err))
        } finally {
            setIsSubmitting(false)
        }
    }

    // ── Helpers ───────────────────────────────────────────────────────────

    const renderParamBadge = (value: string, min: number, max: number, label: string) => {
        if (value === '') return null
        const v = parseFloat(value)
        const inRange = v >= min && v <= max
        return (
            <Badge className={`text-xs font-bold px-2 py-0.5 ${inRange
                ? 'bg-green-100 text-green-800 border-green-300'
                : 'bg-red-100 text-red-800 border-red-300'
                }`}>
                {inRange ? '✓ PASS' : '✗ FAIL'}
            </Badge>
        )
    }

    // ── Loading / Error states ────────────────────────────────────────────

    if (isLoading) {
        return (
            <div className="flex items-center justify-center h-full">
                <div className="flex flex-col items-center gap-4">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
                    <p className="text-muted-foreground">Loading process template...</p>
                </div>
            </div>
        )
    }

    if (!template) {
        return (
            <div className="p-6 text-center">
                <Alert className="mb-4 bg-red-50 border-l-4 border-red-600 shadow-lg font-bold">
                    <AlertCircle className="h-5 w-5 text-red-600" />
                    <AlertDescription className="text-red-900 ml-2">Failed to load process template for {processCode}</AlertDescription>
                </Alert>
                <Button onClick={onCancel} variant="outline">Back to Dashboard</Button>
            </div>
        )
    }

    // ── Render ────────────────────────────────────────────────────────────

    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-[#e8eaed] overflow-hidden relative">
            {/* ── Success Modal ──────────────────────────────────────────── */}
            <Dialog open={showSuccessModal} onOpenChange={(open) => {
                if (!open) {
                    setShowSuccessModal(false)
                    onComplete?.(submissionResult)
                }
            }}>
                <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <div className="flex items-center gap-3 mb-2">
                            <div className={`h-10 w-10 rounded-full flex items-center justify-center ${submissionResult?.status?.toLowerCase() === 'failed' ? 'bg-orange-500/10' : 'bg-green-500/10'}`}>
                                {submissionResult?.status?.toLowerCase() === 'failed' ? (
                                    <AlertCircle className="h-6 w-6 text-orange-600" />
                                ) : (
                                    <CheckCircle2 className="h-6 w-6 text-green-600" />
                                )}
                            </div>
                            <div>
                                <DialogTitle className="text-xl font-bold">
                                    {submissionResult?.status?.toLowerCase() === 'failed' ? 'Partial Success / Warning' : 'Inspection Submitted'}
                                </DialogTitle>
                                <DialogDescription>
                                    Reference ID: <span className="font-mono font-bold text-primary">{submissionResult?.reference_id || currentReferenceID}</span>
                                </DialogDescription>
                            </div>
                        </div>
                    </DialogHeader>

                    <div className="space-y-6 py-4">
                        {/* Summary */}
                        <div className="grid grid-cols-2 gap-4">
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Compound</Label>
                                <div className="text-lg font-black truncate">{compoundData?.compound_ref}</div>
                                <div className="text-xs font-medium mt-1">Batch: {compoundData?.batch_no}</div>
                            </div>
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">QC Result</Label>
                                <div className="flex items-center gap-2 mt-1">
                                    {anyQcFailed ? (
                                        <Badge className="bg-orange-500 text-white text-sm font-bold px-3 py-1">DEVIATION</Badge>
                                    ) : (
                                        <Badge className="bg-green-600 text-white text-sm font-bold px-3 py-1">ALL PASS</Badge>
                                    )}
                                </div>
                                {agingData?.no_enough_aging === 1 && (
                                    <div className="text-xs mt-1 text-orange-600 font-bold">Aging deviation noted</div>
                                )}
                            </div>
                        </div>

                        {/* Warnings */}
                        {submissionResult?.warnings && submissionResult.warnings.length > 0 && (
                            <div className="space-y-2">
                                <Label className="text-[10px] uppercase tracking-widest text-orange-600 font-bold flex items-center gap-2">
                                    <AlertTriangle className="h-3 w-3" />
                                    Warnings
                                </Label>
                                {submissionResult.warnings.map((warn: string, i: number) => (
                                    <Alert key={i} variant="outline" className="py-2 bg-orange-50 border-orange-200">
                                        <AlertDescription className="text-xs text-orange-800 leading-tight">{warn}</AlertDescription>
                                    </Alert>
                                ))}
                            </div>
                        )}

                        {submissionResult?.status?.toLowerCase() === 'failed' && submissionResult?.message && (
                            <div className="p-3 rounded-lg bg-destructive/5 border border-destructive/20">
                                <Label className="text-[9px] uppercase font-bold text-destructive mb-1 block">Error</Label>
                                <div className="text-xs text-destructive/90 italic line-clamp-2">{submissionResult.message}</div>
                            </div>
                        )}
                    </div>

                    <DialogFooter className="sm:justify-start gap-3">
                        <Button
                            type="button"
                            className="bg-green-600 hover:bg-green-700 font-bold uppercase tracking-wide px-8"
                            onClick={() => {
                                setShowSuccessModal(false)
                                onComplete?.(submissionResult)
                            }}
                        >
                            Confirm & Continue
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* ── Loading Overlay ─────────────────────────────────────────── */}
            {isSubmitting && (
                <div className="absolute inset-0 z-50 bg-background/80 backdrop-blur-md flex flex-col items-center justify-center animate-in fade-in duration-300">
                    <div className="flex flex-col items-center gap-6 p-8 rounded-2xl bg-card border shadow-2xl scale-in-95 animate-in">
                        <div className="relative">
                            <div className="h-16 w-16 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div>
                            <FlaskConical className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-6 w-6 text-primary animate-pulse" />
                        </div>
                        <div className="text-center space-y-2">
                            <h3 className="text-lg font-bold tracking-tight">Submitting Inspection</h3>
                            <p className="text-sm text-muted-foreground max-w-[200px]">Recording QC results and updating records...</p>
                        </div>
                    </div>
                </div>
            )}

            {/* ── Header ─────────────────────────────────────────────────── */}
            <header className="p-4 rounded-xl border-2 border-[#1a6699] bg-[#2184c7] shadow-xl space-y-3">
                <div className="grid grid-cols-12 gap-4 items-end">
                    {/* Date */}
                    <div className="col-span-3 space-y-1.5">
                        <Label className="text-xs uppercase tracking-widest text-white/80 font-bold flex items-center gap-1">
                            <Calendar className="h-3 w-3" /> Date
                        </Label>
                        <Input
                            type="date"
                            value={postingDate}
                            onChange={(e) => setPostingDate(e.target.value)}
                            min={format(new Date(Date.now() - 86400000), 'yyyy-MM-dd')}
                            max={format(new Date(), 'yyyy-MM-dd')}
                            className="h-10 font-bold bg-white border-2 border-white/30 text-slate-900 disabled:bg-white disabled:opacity-100 disabled:text-slate-900 rounded-lg shadow-sm"
                        />
                    </div>
                    {/* Time */}
                    <div className="col-span-2 space-y-1.5">
                        <Label className="text-xs uppercase tracking-widest text-white/80 font-bold flex items-center gap-1">
                            <Clock className="h-3 w-3" /> Time
                        </Label>
                        <Input
                            type="time"
                            value={postingTime}
                            onChange={(e) => setPostingTime(e.target.value)}
                            className="h-10 font-bold bg-white border-2 border-white/30 text-slate-900 disabled:bg-white disabled:opacity-100 disabled:text-slate-900 rounded-lg shadow-sm"
                        />
                    </div>
                    {/* Operator */}
                    <div className="col-span-4 space-y-1.5">
                        <Label className="text-xs uppercase tracking-widest text-white/80 font-bold flex items-center gap-1">
                            <User className="h-3 w-3" /> Operator
                        </Label>
                        <div className="flex gap-2">
                            <Input
                                placeholder="Scan Employee ID..."
                                value={operator}
                                onChange={(e) => setOperator(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handleOperatorScan()}
                                className="h-10 font-bold bg-white border-2 border-white/30 text-slate-900 placeholder:text-gray-400 rounded-lg shadow-sm"
                            />
                            <Button
                                onClick={handleOperatorScan}
                                className="h-10 px-4 bg-white/20 hover:bg-white/30 text-white border-0 rounded-lg"
                            >
                                {operatorName ? <CheckCircle2 className="h-5 w-5" /> : <Search className="h-5 w-5" />}
                            </Button>
                        </div>
                    </div>
                    <div className="col-span-3 flex items-center justify-end gap-2">
                        {operatorName && (
                            <Badge className="h-9 px-3 text-sm font-bold bg-green-500 text-white border-0">
                                {operatorName}
                            </Badge>
                        )}
                        <Badge className="h-9 px-4 text-sm font-black bg-white text-[#2184c7] shadow-xl border-0 rounded-lg ring-2 ring-[#1a6699]/20">
                            QC INSPECTION
                        </Badge>
                    </div>
                </div>
            </header>

            {/* ── Error Alert ────────────────────────────────────────────── */}
            {error && (
                <Alert className="py-3 px-4 bg-red-50 border-l-4 border-red-600 shadow-xl animate-in font-bold">
                    <AlertCircle className="h-5 w-5 text-red-600" />
                    <AlertDescription className="text-sm text-red-900 ml-2">
                        {typeof error === 'string' ? error : JSON.stringify(error)}
                    </AlertDescription>
                </Alert>
            )}

            {/* ── Main Content ───────────────────────────────────────────── */}
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-0 overflow-hidden">
                {/* Main area */}
                <div className="lg:col-span-8 flex flex-col gap-4 overflow-y-auto">
                    {/* Barcode Scan Section */}
                    {!compoundData && (
                        <Card className="border-2 border-slate-200 shadow-lg bg-white py-0 gap-0">
                            <div className="px-4 pt-3 pb-2 bg-[#2184c7] rounded-t-xl border-b border-[#1a6699]">
                                <h3 className="text-base font-bold text-white uppercase tracking-tight flex items-center gap-2">
                                    <Beaker className="h-4 w-4" /> Scan Compound Barcode
                                </h3>
                                <p className="text-[10px] text-white/80 uppercase tracking-widest font-bold">Scan the compound label to begin inspection</p>
                            </div>
                            <CardContent className="p-4">
                                <div className="flex items-center gap-4">
                                    <div className="flex-1 relative">
                                        <Label className="absolute left-4 top-1/2 -translate-y-1/2 flex items-center gap-2 text-slate-400 pointer-events-none">
                                            <Search className="h-5 w-5" />
                                        </Label>
                                        <Input
                                            ref={compoundInputRef}
                                            placeholder="SCAN COMPOUND BARCODE..."
                                            value={scanCompound}
                                            onChange={(e) => setScanCompound(e.target.value)}
                                            onKeyDown={(e) => e.key === 'Enter' && handleCompoundScan()}
                                            autoFocus
                                            disabled={!operatorName}
                                            className="h-14 pl-12 text-xl font-mono tracking-widest bg-white border-2 border-slate-300 focus:border-blue-500 text-slate-800 disabled:opacity-50"
                                        />
                                    </div>
                                    <Button
                                        onClick={handleCompoundScan}
                                        disabled={!operatorName || !scanCompound}
                                        className="h-14 px-6 font-bold bg-[#2184c7] hover:bg-[#1a6699] text-white"
                                    >
                                        VALIDATE
                                    </Button>
                                </div>
                                {!operatorName && (
                                    <p className="text-xs text-muted-foreground mt-2 italic">Scan operator ID first to enable compound scanning</p>
                                )}
                            </CardContent>
                        </Card>
                    )}

                    {/* QC Measurement Form — shown after barcode scan */}
                    {compoundData && (
                        <Card className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white border-2 border-slate-200 shadow-lg py-0 gap-0">
                            <CardContent className="flex-1 overflow-y-auto p-0 flex flex-col">
                                {/* Title */}
                                <div className="px-4 pt-3 pb-2 bg-[#2184c7] border-b border-[#1a6699]">
                                    <h3 className="text-base font-bold text-white uppercase tracking-tight flex items-center gap-2">
                                        <FlaskConical className="h-4 w-4" /> QC Measurements
                                    </h3>
                                    <p className="text-[10px] text-white/80 uppercase tracking-widest font-bold">Enter observed values — validated against specification ranges</p>
                                </div>

                                {/* Aging Alert */}
                                {agingData?.no_enough_aging === 1 && (
                                    <div className="mx-4 mt-4">
                                        <Alert className="bg-amber-50 border-l-4 border-amber-500 shadow-md">
                                            <AlertTriangle className="h-5 w-5 text-amber-600" />
                                            <AlertDescription className="ml-2">
                                                <span className="font-bold text-amber-900">AGING NOT MET</span>
                                                <span className="text-sm text-amber-800 ml-2">
                                                    Remaining: {agingData.aging_remaining || 'N/A'}
                                                </span>
                                            </AlertDescription>
                                        </Alert>
                                    </div>
                                )}

                                {/* Maturation Approver — conditional */}
                                {needsMaturationApprover && (
                                    <div className="mx-4 mt-4 p-4 rounded-lg bg-amber-50 border-2 border-amber-300 animate-in slide-in-from-top duration-300">
                                        <Label className="text-xs uppercase tracking-widest text-amber-800 font-bold flex items-center gap-1 mb-2">
                                            <Shield className="h-3 w-3" /> Maturation Approver Required
                                        </Label>
                                        <div className="flex gap-2">
                                            <Input
                                                placeholder="Scan Approver Employee ID..."
                                                value={maturationApprover}
                                                onChange={(e) => setMaturationApprover(e.target.value)}
                                                onKeyDown={(e) => e.key === 'Enter' && handleMaturationApproverScan()}
                                                className="h-10 font-bold border-2 border-amber-400 focus:border-amber-600 bg-white text-slate-900 placeholder:text-gray-400"
                                            />
                                            <Button
                                                onClick={handleMaturationApproverScan}
                                                className="h-10 px-4 bg-amber-600 hover:bg-amber-700 text-white"
                                            >
                                                {maturationApproverName ? <CheckCircle2 className="h-5 w-5" /> : <Search className="h-5 w-5" />}
                                            </Button>
                                        </div>
                                        {maturationApproverName && (
                                            <Badge className="mt-2 bg-green-500 text-white font-bold">{maturationApproverName}</Badge>
                                        )}
                                    </div>
                                )}

                                {/* QC Parameters Table */}
                                <div className="mx-4 mt-4">
                                    <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold flex items-center gap-2 mb-2">
                                        <FileText className="h-3 w-3" /> Specification Ranges
                                    </Label>
                                    <div className="border rounded-lg overflow-hidden">
                                        <table className="w-full text-sm">
                                            <thead className="bg-slate-100 border-b">
                                                <tr>
                                                    <th className="p-3 text-left font-bold uppercase tracking-tighter text-[10px]">Parameter</th>
                                                    <th className="p-3 text-center font-bold uppercase tracking-tighter text-[10px]">Min</th>
                                                    <th className="p-3 text-center font-bold uppercase tracking-tighter text-[10px]">Max</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y">
                                                <tr>
                                                    <td className="p-3 font-bold">Hardness</td>
                                                    <td className="p-3 text-center font-mono">{compoundData.min_hardness}</td>
                                                    <td className="p-3 text-center font-mono">{compoundData.max_hardness}</td>
                                                </tr>
                                                <tr>
                                                    <td className="p-3 font-bold">Specific Gravity</td>
                                                    <td className="p-3 text-center font-mono">{compoundData.sg_min}</td>
                                                    <td className="p-3 text-center font-mono">{compoundData.sg_max}</td>
                                                </tr>
                                                <tr>
                                                    <td className="p-3 font-bold">TS2</td>
                                                    <td className="p-3 text-center font-mono">{compoundData.ts2_min}</td>
                                                    <td className="p-3 text-center font-mono">{compoundData.ts2_max}</td>
                                                </tr>
                                                <tr>
                                                    <td className="p-3 font-bold">TC90</td>
                                                    <td className="p-3 text-center font-mono">{compoundData.tc_90_min}</td>
                                                    <td className="p-3 text-center font-mono">{compoundData.tc_90_max}</td>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>
                                </div>

                                <Separator className="mx-4 my-4" />

                                {/* QC Measurement Inputs */}
                                <div className="mx-4 space-y-4 pb-4">
                                    {/* Hardness */}
                                    <div className="flex items-end gap-4">
                                        <div className="flex-1 space-y-1.5">
                                            <Label className="text-xs uppercase tracking-widest text-slate-600 font-bold">
                                                Hardness <span className="text-muted-foreground">({compoundData.min_hardness} – {compoundData.max_hardness})</span>
                                            </Label>
                                            <Input
                                                type="number"
                                                step="0.01"
                                                placeholder="Enter observed value..."
                                                value={hardness}
                                                onChange={(e) => setHardness(e.target.value)}
                                                className="h-12 text-lg font-bold border-2 border-slate-300 focus:border-blue-500 bg-white text-slate-900"
                                            />
                                        </div>
                                        <div className="pb-2">
                                            {renderParamBadge(hardness, compoundData.min_hardness, compoundData.max_hardness, 'Hardness')}
                                        </div>
                                    </div>

                                    {/* Specific Gravity */}
                                    <div className="flex items-end gap-4">
                                        <div className="flex-1 space-y-1.5">
                                            <Label className="text-xs uppercase tracking-widest text-slate-600 font-bold">
                                                Specific Gravity <span className="text-muted-foreground">({compoundData.sg_min} – {compoundData.sg_max})</span>
                                            </Label>
                                            <Input
                                                type="number"
                                                step="0.001"
                                                placeholder="Enter observed value..."
                                                value={sg}
                                                onChange={(e) => setSg(e.target.value)}
                                                className="h-12 text-lg font-bold border-2 border-slate-300 focus:border-blue-500 bg-white text-slate-900"
                                            />
                                        </div>
                                        <div className="pb-2">
                                            {renderParamBadge(sg, compoundData.sg_min, compoundData.sg_max, 'SG')}
                                        </div>
                                    </div>

                                    {/* TS2 */}
                                    <div className="flex items-end gap-4">
                                        <div className="flex-1 space-y-1.5">
                                            <Label className="text-xs uppercase tracking-widest text-slate-600 font-bold">
                                                TS2 <span className="text-muted-foreground">({compoundData.ts2_min} – {compoundData.ts2_max})</span>
                                            </Label>
                                            <Input
                                                type="number"
                                                step="0.01"
                                                placeholder="Enter observed value..."
                                                value={ts2}
                                                onChange={(e) => setTs2(e.target.value)}
                                                className="h-12 text-lg font-bold border-2 border-slate-300 focus:border-blue-500 bg-white text-slate-900"
                                            />
                                        </div>
                                        <div className="pb-2">
                                            {renderParamBadge(ts2, compoundData.ts2_min, compoundData.ts2_max, 'TS2')}
                                        </div>
                                    </div>

                                    {/* TC90 */}
                                    <div className="flex items-end gap-4">
                                        <div className="flex-1 space-y-1.5">
                                            <Label className="text-xs uppercase tracking-widest text-slate-600 font-bold">
                                                TC90 <span className="text-muted-foreground">({compoundData.tc_90_min} – {compoundData.tc_90_max})</span>
                                            </Label>
                                            <Input
                                                type="number"
                                                step="0.01"
                                                placeholder="Enter observed value..."
                                                value={tc90}
                                                onChange={(e) => setTc90(e.target.value)}
                                                className="h-12 text-lg font-bold border-2 border-slate-300 focus:border-blue-500 bg-white text-slate-900"
                                            />
                                        </div>
                                        <div className="pb-2">
                                            {renderParamBadge(tc90, compoundData.tc_90_min, compoundData.tc_90_max, 'TC90')}
                                        </div>
                                    </div>

                                    {/* Quality Approver — conditional */}
                                    {needsQualityApprover && allMeasurementsEntered && (
                                        <>
                                            <Separator />
                                            <div className="p-4 rounded-lg bg-red-50 border-2 border-red-300 animate-in slide-in-from-top duration-300">
                                                <Label className="text-xs uppercase tracking-widest text-red-800 font-bold flex items-center gap-1 mb-2">
                                                    <Shield className="h-3 w-3" /> Quality Approver Required — Parameter Deviation Detected
                                                </Label>
                                                <div className="flex gap-2">
                                                    <Input
                                                        placeholder="Scan Quality Approver Employee ID..."
                                                        value={qualityApprover}
                                                        onChange={(e) => setQualityApprover(e.target.value)}
                                                        onKeyDown={(e) => e.key === 'Enter' && handleQualityApproverScan()}
                                                        className="h-10 font-bold border-2 border-red-400 focus:border-red-600 bg-white text-slate-900 placeholder:text-gray-400"
                                                    />
                                                    <Button
                                                        onClick={handleQualityApproverScan}
                                                        className="h-10 px-4 bg-red-600 hover:bg-red-700 text-white"
                                                    >
                                                        {qualityApproverName ? <CheckCircle2 className="h-5 w-5" /> : <Search className="h-5 w-5" />}
                                                    </Button>
                                                </div>
                                                {qualityApproverName && (
                                                    <Badge className="mt-2 bg-green-500 text-white font-bold">{qualityApproverName}</Badge>
                                                )}
                                            </div>
                                        </>
                                    )}

                                    {/* Quality Approver Readings — conditional */}
                                    {qualityApproverScanned && (
                                        <div className="p-4 rounded-lg bg-slate-50 border-2 border-slate-300 space-y-3 animate-in slide-in-from-top duration-300">
                                            <Label className="text-xs uppercase tracking-widest text-slate-700 font-bold flex items-center gap-1">
                                                <FlaskConical className="h-3 w-3" /> Quality Approver Readings
                                            </Label>
                                            <div className="grid grid-cols-2 gap-3">
                                                <div className="space-y-1">
                                                    <Label className="text-[10px] uppercase text-muted-foreground font-bold">Hardness</Label>
                                                    <Input
                                                        type="number"
                                                        step="0.01"
                                                        placeholder="Q. Hardness"
                                                        value={qHardness}
                                                        onChange={(e) => setQHardness(e.target.value)}
                                                        className="h-10 font-bold border-2 border-slate-300 focus:border-blue-500"
                                                    />
                                                </div>
                                                <div className="space-y-1">
                                                    <Label className="text-[10px] uppercase text-muted-foreground font-bold">Specific Gravity</Label>
                                                    <Input
                                                        type="number"
                                                        step="0.001"
                                                        placeholder="Q. SG"
                                                        value={qSg}
                                                        onChange={(e) => setQSg(e.target.value)}
                                                        className="h-10 font-bold border-2 border-slate-300 focus:border-blue-500"
                                                    />
                                                </div>
                                                <div className="space-y-1">
                                                    <Label className="text-[10px] uppercase text-muted-foreground font-bold">TS2</Label>
                                                    <Input
                                                        type="number"
                                                        step="0.01"
                                                        placeholder="Q. TS2"
                                                        value={qTs2}
                                                        onChange={(e) => setQTs2(e.target.value)}
                                                        className="h-10 font-bold border-2 border-slate-300 focus:border-blue-500"
                                                    />
                                                </div>
                                                <div className="space-y-1">
                                                    <Label className="text-[10px] uppercase text-muted-foreground font-bold">TC90</Label>
                                                    <Input
                                                        type="number"
                                                        step="0.01"
                                                        placeholder="Q. TC90"
                                                        value={qTc90}
                                                        onChange={(e) => setQTc90(e.target.value)}
                                                        className="h-10 font-bold border-2 border-slate-300 focus:border-blue-500"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* Remarks */}
                                    <div className="space-y-1.5">
                                        <Label className="text-xs uppercase tracking-widest text-slate-600 font-bold">Remarks (Optional)</Label>
                                        <textarea
                                            placeholder="Enter any observations or remarks..."
                                            value={remarks}
                                            onChange={(e) => setRemarks(e.target.value)}
                                            rows={3}
                                            className="w-full rounded-lg border-2 border-slate-300 focus:border-blue-500 focus:outline-none p-3 text-sm font-medium bg-white text-slate-900 placeholder:text-gray-400 resize-none"
                                        />
                                    </div>
                                </div>
                            </CardContent>

                            {/* Footer */}
                            <CardFooter className="p-4 border-t-2 border-[#1a6699] bg-[#2184c7] flex flex-col gap-4">
                                {showPreview && (
                                    <div className="w-full bg-black/90 rounded-lg p-4 font-mono text-[10px] text-green-400 overflow-x-auto max-h-[300px]">
                                        <div className="flex justify-between items-center mb-2 border-b border-green-400/30 pb-1">
                                            <span className="font-bold">INSPECTION_PAYLOAD.JSON</span>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-6 text-[10px] text-green-400 hover:text-green-300 hover:bg-green-400/10"
                                                onClick={() => {
                                                    setShowPreview(false)
                                                    setFullPayload(null)
                                                }}
                                            >
                                                CLOSE
                                            </Button>
                                        </div>
                                        {isPreviewLoading ? (
                                            <div className="flex items-center gap-2 animate-pulse">
                                                <div className="h-2 w-2 bg-green-400 rounded-full"></div>
                                                <span>GENERATING PAYLOAD...</span>
                                            </div>
                                        ) : (
                                            <pre>{JSON.stringify(fullPayload || generatePayload(), null, 2)}</pre>
                                        )}
                                    </div>
                                )}
                                <div className="w-full flex justify-between items-center">
                                    <Button onClick={handleReset} variant="ghost" className="text-white font-bold hover:text-red-200 hover:bg-white/10 text-sm">
                                        Reset Process
                                    </Button>
                                    <div className="flex gap-3">
                                        <Button
                                            onClick={async () => {
                                                if (!showPreview) {
                                                    setShowPreview(true)
                                                    setIsPreviewLoading(true)
                                                    try {
                                                        const context = generatePayload()
                                                        if (context) {
                                                            const result = await fetchInspectionPayload({ payload: context })
                                                            setFullPayload(result?.message || result)
                                                        }
                                                    } catch (_err) {
                                                        // Fallback to local payload
                                                        setFullPayload(generatePayload())
                                                    } finally {
                                                        setIsPreviewLoading(false)
                                                    }
                                                } else {
                                                    setShowPreview(false)
                                                    setFullPayload(null)
                                                }
                                            }}
                                            variant="outline"
                                            size="lg"
                                            className="font-bold border-white/20 bg-slate-800/40 text-white hover:bg-slate-800/60 hover:text-white"
                                            disabled={isPreviewLoading}
                                        >
                                            <Search className="mr-2 h-4 w-4" />
                                            {isPreviewLoading ? 'GENERATING...' : 'PREVIEW PAYLOAD'}
                                        </Button>
                                        <Button
                                            onClick={handleSubmit}
                                            size="lg"
                                            className="px-8 bg-green-600 hover:bg-green-700 shadow-green-200 shadow-lg font-bold disabled:opacity-50 disabled:bg-slate-100 disabled:text-slate-400"
                                            disabled={!canSubmit()}
                                        >
                                            <CheckCircle2 className="mr-2 h-5 w-5" />
                                            SUBMIT INSPECTION
                                        </Button>
                                    </div>
                                </div>
                            </CardFooter>
                        </Card>
                    )}

                    {/* Empty state — before barcode scan with operator validated */}
                    {!compoundData && operatorName && (
                        <Card className="flex-1 border-dashed flex flex-col items-center justify-center p-12 text-center opacity-60">
                            <div className="h-max p-4 rounded-full bg-muted mb-4">
                                <Beaker className="h-12 w-12 text-muted-foreground" />
                            </div>
                            <h3 className="text-xl font-semibold mb-2">Ready to Inspect</h3>
                            <p className="max-w-[300px] text-sm text-muted-foreground">
                                Scan a compound barcode above to begin QC inspection.
                            </p>
                        </Card>
                    )}
                </div>

                {/* ── Sidebar ────────────────────────────────────────────── */}
                <div className="lg:col-span-4 flex flex-col gap-4 overflow-y-auto">
                    {/* Compound Info Card */}
                    {compoundData && (
                        <Card className="border-2 border-slate-200 shadow-lg bg-white py-0 gap-0">
                            <div className="px-4 pt-3 pb-2 bg-[#1e3a5f] rounded-t-xl">
                                <h3 className="text-sm font-bold text-white uppercase tracking-tight flex items-center gap-2">
                                    <Package className="h-4 w-4" /> Compound Details
                                </h3>
                            </div>
                            <CardContent className="p-4 space-y-3">
                                <div>
                                    <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Compound Ref</Label>
                                    <div className="text-lg font-black text-slate-900 truncate">{compoundData.compound_ref}</div>
                                </div>
                                <Separator />
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Batch No</Label>
                                        <div className="text-sm font-mono font-bold text-slate-800">{compoundData.batch_no}</div>
                                    </div>
                                    <div>
                                        <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Quantity</Label>
                                        <div className="text-sm font-bold text-slate-800">{compoundData.qty} Kg</div>
                                    </div>
                                </div>
                                <Separator />
                                <div>
                                    <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Stock Entry</Label>
                                    <div className="text-sm font-mono font-bold text-blue-700">{compoundData.stock_id}</div>
                                </div>
                                <div>
                                    <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">DC Receipt</Label>
                                    <div className="text-sm font-mono font-bold text-blue-700">{compoundData.dc_receipt_id}</div>
                                </div>
                                <div>
                                    <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Barcode</Label>
                                    <div className="text-xs font-mono text-slate-600 break-all">{scanCompound}</div>
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {/* Aging Status Card */}
                    {agingData && (
                        <Card className={`border-2 shadow-lg py-0 gap-0 ${agingData.no_enough_aging === 1
                                ? 'border-amber-400 bg-amber-50'
                                : 'border-green-400 bg-green-50'
                            }`}>
                            <div className={`px-4 pt-3 pb-2 rounded-t-xl ${agingData.no_enough_aging === 1 ? 'bg-amber-600' : 'bg-green-600'
                                }`}>
                                <h3 className="text-sm font-bold text-white uppercase tracking-tight flex items-center gap-2">
                                    <Clock className="h-4 w-4" /> Aging Status
                                </h3>
                            </div>
                            <CardContent className="p-4">
                                <div className="flex items-center justify-between">
                                    <span className="font-bold text-sm">
                                        {agingData.no_enough_aging === 1 ? 'Aging Not Sufficient' : 'Aging OK'}
                                    </span>
                                    <Badge className={`font-bold ${agingData.no_enough_aging === 1
                                            ? 'bg-amber-500 text-white'
                                            : 'bg-green-600 text-white'
                                        }`}>
                                        {agingData.aging_status || (agingData.no_enough_aging === 1 ? 'PENDING' : 'PASSED')}
                                    </Badge>
                                </div>
                                {agingData.aging_remaining && (
                                    <div className="text-xs text-muted-foreground mt-2">
                                        Remaining: <span className="font-bold">{agingData.aging_remaining}</span>
                                    </div>
                                )}
                                {needsMaturationApprover && maturationApproverName && (
                                    <div className="mt-2 flex items-center gap-2">
                                        <Badge className="bg-green-500 text-white text-[10px]">Approved by: {maturationApproverName}</Badge>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    )}

                    {/* QC Summary Card — shown when measurements entered */}
                    {compoundData && allMeasurementsEntered && (
                        <Card className="border-2 border-slate-200 shadow-lg bg-white py-0 gap-0">
                            <div className={`px-4 pt-3 pb-2 rounded-t-xl ${anyQcFailed ? 'bg-orange-600' : 'bg-green-600'}`}>
                                <h3 className="text-sm font-bold text-white uppercase tracking-tight flex items-center gap-2">
                                    <FlaskConical className="h-4 w-4" /> QC Summary
                                </h3>
                            </div>
                            <CardContent className="p-4 space-y-2">
                                {[
                                    { label: 'Hardness', value: hardness, min: compoundData.min_hardness, max: compoundData.max_hardness, flag: noEnoughHardness },
                                    { label: 'Specific Gravity', value: sg, min: compoundData.sg_min, max: compoundData.sg_max, flag: noEnoughSg },
                                    { label: 'TS2', value: ts2, min: compoundData.ts2_min, max: compoundData.ts2_max, flag: noEnoughTs2 },
                                    { label: 'TC90', value: tc90, min: compoundData.tc_90_min, max: compoundData.tc_90_max, flag: noEnoughTc90 },
                                ].map((param) => (
                                    <div key={param.label} className="flex items-center justify-between py-1">
                                        <span className="text-xs font-bold uppercase tracking-wider text-slate-600">{param.label}</span>
                                        <div className="flex items-center gap-2">
                                            <span className="text-sm font-mono font-bold">{param.value}</span>
                                            <Badge className={`text-[10px] px-1.5 ${param.flag === 0
                                                    ? 'bg-green-100 text-green-800'
                                                    : 'bg-red-100 text-red-800'
                                                }`}>
                                                {param.flag === 0 ? '✓' : '✗'}
                                            </Badge>
                                        </div>
                                    </div>
                                ))}

                                {needsQualityApprover && qualityApproverName && (
                                    <>
                                        <Separator />
                                        <div className="flex items-center gap-2">
                                            <Badge className="bg-green-500 text-white text-[10px]">QA: {qualityApproverName}</Badge>
                                        </div>
                                    </>
                                )}
                            </CardContent>
                        </Card>
                    )}

                    {/* No compound yet placeholder */}
                    {!compoundData && (
                        <Card className="border-dashed flex flex-col items-center justify-center p-8 text-center opacity-40">
                            <Package className="h-8 w-8 text-muted-foreground mb-2" />
                            <p className="text-sm text-muted-foreground font-medium">Compound details will appear here after scanning</p>
                        </Card>
                    )}
                </div>
            </div>
        </div>
    )
}
