import { useState, useEffect, useRef } from 'react'
import { useFrappePostCall, useFrappeAuth } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Textarea } from '@/components/ui/textarea'
import { Separator } from '@/components/ui/separator'
import {
    Dialog, DialogContent, DialogHeader, DialogTitle,
    DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
    User, FlaskConical, CheckCircle2,
    AlertCircle, Search, Package, Database, AlertTriangle, ArrowRight, XCircle, ShieldCheck, UserCheck, RefreshCw
} from 'lucide-react'
import { format } from 'date-fns'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'
import { useUserInfo } from '@/hooks/useUserInfo'
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { Clock } from 'lucide-react'
import { AttachmentSection } from '@/components/shared/AttachmentSection'
import { ProcessScreen } from '@/components/shared/ProcessScreen'

// ─── Types ────────────────────────────────────────────────────────────────────

interface CompoundReading {
    specification: string
    min_value: string
    max_value: string
    reading_1: string
    status: string
}

interface CompoundInfo {
    item_code: string
    compound_ref: string
    batch_no: string
    qty: number
    available_qty: number
    stock_id: string
    dc_receipt_id?: string
    warehouse: string
    qi_name: string
    creation: string
    readings: CompoundReading[]
    reference_type?: string
    reference_name?: string
    /** Legacy mix barcode — e.g. C_55EC01_C_26D09X3 — required for Legacy scan_compound */
    mix_barcode?: string
    /** SPP batch number — used by Bridge to resolve Legacy batch_no via SE Detail */
    spp_batch_no?: string
    /** Moulding-station cavity captured on the source CI — carried forward verbatim */
    cavity_no?: number
    no_enough_aging?: number
    deviation_name?: string | null
    deviation_sync_status?: string | null
    deviation_ops_sync_status?: string | null
    deviation_legacy_sync_status?: string | null
    deviation_legacy_error?: string | null
    deviation_ops_error?: string | null
    deviation_reason?: string | null
    deviation_status?: string | null
}

// ─── Spec → Legacy field mapping (mirrors CompoundInspectionEntry) ────────────

const SPEC_MAP: Record<string, { legacy_key: string; oor_key: string; min_key: string; max_key: string }> = {
    'hardness': { legacy_key: 'hardness_observed', oor_key: 'no_enough_hardness', min_key: 'min_hardness', max_key: 'max_hardness' },
    'specific gravity': { legacy_key: 'sg_observed', oor_key: 'no_enough_sg', min_key: 'sg_min', max_key: 'sg_max' },
    'ts2': { legacy_key: 'ts2_observed', oor_key: 'no_enough_ts2', min_key: 'ts2_min', max_key: 'ts2_max' },
    'tc 90': { legacy_key: 'tc_90_observed', oor_key: 'no_enough_tc90', min_key: 'tc_90_min', max_key: 'tc_90_max' },
}

function mapSpecKeys(specification: string) {
    const key = (specification || '').toLowerCase().trim()
    return SPEC_MAP[key] || {
        legacy_key: key + '_observed',
        oor_key: 'oor_' + key,
        min_key: 'min_' + key,
        max_key: 'max_' + key,
    }
}

function flattenReadings(readings: CompoundReading[]): Record<string, number> {
    const out: Record<string, number> = {}
    readings.forEach(r => {
        const m = mapSpecKeys(r.specification)
        const min = parseFloat(r.min_value)
        const max = parseFloat(r.max_value)
        const val = parseFloat(r.reading_1)
        const oor = !isNaN(min) && !isNaN(max) && !isNaN(val) && (val < min || val > max)
        out[m.legacy_key] = isNaN(val) ? 0 : val
        out[m.oor_key] = oor ? 1 : 0
        out[m.min_key] = isNaN(min) ? 0 : min
        out[m.max_key] = isNaN(max) ? 0 : max
    })
    return out
}

type DeviationStatus = 'Accepted' | 'Rejected' | 'Rework'

export function CompoundDeviationEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {

    const { template, isLoading: isTemplateLoading } = useProcessTemplate(processCode)
    const { isSystemManager, isAdministrator } = useUserInfo()
    const { currentUser } = useFrappeAuth()

    const [postingDate, setPostingDate] = useState(format(new Date(), 'yyyy-MM-dd'))
    const [postingTime, setPostingTime] = useState(format(new Date(), 'HH:mm'))


    // ── State ─────────────────────────────────────────────────────────────────


    const [pendingInspections, setPendingInspections] = useState<CompoundInfo[]>([])
    const [compoundInfo, setCompoundInfo] = useState<CompoundInfo | null>(null)

    const [reason, setReason] = useState('')

    const [approverId, setApproverId] = useState('')
    const [approverName, setApproverName] = useState('')
    const [approverEmail, setApproverEmail] = useState('')

    const [error, setError] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [isFetching, setIsFetching] = useState(true)
    const [showResultModal, setShowResultModal] = useState(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)
    const [submittedStatus, setSubmittedStatus] = useState<DeviationStatus | null>(null)
    const [attachments, setAttachments] = useState<string[]>([])

    // ── Idempotency ref — minted once per logical entry, cleared on reset ─────
    const referenceIdRef = useRef<string | null>(null)

    // ── API hooks ─────────────────────────────────────────────────────────────
    const { call: validateOperator } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_operator_role'
    )
    const { call: getRejectedInspections } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.get_rejected_compound_inspections'
    )
    const { call: initializeSubmission } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.initialize_submission'
    )
    const { call: executeSubmissionStep } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.execute_submission_step'
    )

    // ── Handlers ──────────────────────────────────────────────────────────────

    const fetchPendingInspections = async () => {
        setIsFetching(true)
        setError('')
        try {
            const res = await getRejectedInspections({})
            const result = res?.message || res
            if (result?.status === 'Success') {
                setPendingInspections(result.data || [])
            } else {
                setError(result?.message || 'Failed to fetch pending deviations')
            }
        } catch (e: any) {
            setError(e.message || String(e))
        } finally {
            setIsFetching(false)
        }
    }

    useEffect(() => {
        fetchPendingInspections()
    }, [])



    const handleApproverScan = async () => {
        if (!approverId.trim()) return
        setError('')
        try {
            const res = await validateOperator({ employee_id: approverId, required_role: 'Quality Inspector' })
            const result = res?.message || res
            if (result?.status === 'Success') {
                setApproverName(result.employee_name || approverId)
                setApproverEmail(result.user_id || '')
            }
            else { setApproverName(''); setApproverEmail(''); setError(result?.message || 'Quality Manager not authorized') }
        } catch (e: any) { setError(e.message || String(e)) }
    }

    const buildPayload = (status: DeviationStatus) => {
        if (!compoundInfo || !reason || !approverName) return null
        if (!referenceIdRef.current) referenceIdRef.current = Date.now().toString()
        const referenceId = referenceIdRef.current

        // ProcessTemplate type definition is incomplete — cast for legacy fallback fields
        const tpl = template as any
        const warehouses = template?.warehouses || []
        const sourceConfig = warehouses.find((w: any) => w.purpose === 'Source')
        const targetConfig = warehouses.find((w: any) => w.purpose === 'Target')
        const scrapConfig = warehouses.find((w: any) => w.purpose === 'Scrap')

        // Ops warehouses — fallback to compoundInfo.warehouse for source (live location)
        const opsSourceWarehouse = compoundInfo.warehouse || sourceConfig?.ops_warehouse || ""
        const opsTargetWarehouse = targetConfig?.ops_warehouse || tpl?.final_batch_target_warehouse || tpl?.target_warehouse || ""
        const opsScrapWarehouse = scrapConfig?.ops_warehouse || ""
        const opsToWarehouse = status === 'Accepted' ? opsTargetWarehouse : (status === 'Rejected' ? opsScrapWarehouse : opsSourceWarehouse)

        // Legacy warehouses — Bridge uses these to insert into the Legacy Stock Entry
        const legacySourceWarehouse = sourceConfig?.legacy_warehouse || tpl?.source_warehouse || ""
        const legacyTargetWarehouse = targetConfig?.legacy_warehouse || tpl?.target_warehouse || ""
        const legacyScrapWarehouse = scrapConfig?.legacy_warehouse || ""
        const legacyToWarehouse = status === 'Accepted' ? legacyTargetWarehouse : (status === 'Rejected' ? legacyScrapWarehouse : legacySourceWarehouse)

        // Legacy resolution: spp_batch_no IS the Legacy mix barcode (e.g. C_26D28X8).
        // mix_barcode field in cache may have been polluted with item_code on legacy CIs that
        // pre-dated the barcode flow — prefer spp_batch_no, fall back to mix_barcode.
        const legacyBarcode = compoundInfo.spp_batch_no || ''

        const readingsMap = flattenReadings(compoundInfo.readings || [])

        return {
            reference_id: referenceId,
            metadata: {
                process_type: 'COMPOUND_DEVIATION',
                process_code: processCode,
                entry_role: 'Quality Manager',
                inspection_date: postingDate,
                inspection_time: postingTime,
            },
            config: {
                company: template?.company || "Shree Polymer Products",
                source_warehouse: opsSourceWarehouse,
                target_warehouse: opsToWarehouse,
                legacy_source_warehouse: legacySourceWarehouse,
                legacy_target_warehouse: legacyToWarehouse,
                operation: 'Compound Deviation',
            },
            // ── Flat context keys for Ops TransactionEngine {{placeholder}} resolution ──
            compound_ref: compoundInfo.compound_ref,
            item_code: compoundInfo.item_code,
            batch_no: compoundInfo.batch_no,
            // Ops sequence templates use both {{qty}} (legacy alias) and {{transfer_qty}}.
            // Provide both so any template variant resolves cleanly.
            qty: compoundInfo.available_qty,
            transfer_qty: compoundInfo.available_qty,
            sample_size: compoundInfo.available_qty,
            from_warehouse: opsSourceWarehouse,
            to_warehouse: opsToWarehouse,
            allow_zero_valuation_rate: 1,
            status,
            // Ops sequence uses {{operator_id}} for inspected_by; surface it at top level.
            operator_id: approverEmail || approverId,
            operator_name: approverName,
            run_as: currentUser as string,
            inspected_by: currentUser as string,
            attachments,
            // ── Legacy CI body — same shape as Accepted CI, with QA approver populated ──
            compound_inspection_data: {
                posting_date: postingDate,
                posting_time: postingTime,
                scan_compound: legacyBarcode,
                mix_barcode: legacyBarcode,
                spp_batch_no: legacyBarcode,
                stock_id: compoundInfo.stock_id,
                stock_entry_ref: '',
                item_code: compoundInfo.item_code,
                compound_ref: compoundInfo.compound_ref,
                batch_no: compoundInfo.batch_no,
                dc_receipt_id: compoundInfo.dc_receipt_id || '',
                batch_qty: compoundInfo.qty,
                transfer_qty: compoundInfo.available_qty,
                cavity_no: compoundInfo.cavity_no || 0,   // carried forward from source CI
                qc_template: '',
                operator_id: approverId,            // QA acts as operator on the deviation entry
                operator_name: approverName,
                source_warehouse: legacySourceWarehouse,
                from_warehouse: legacySourceWarehouse,
                to_warehouse: legacyToWarehouse,
                no_enough_aging: 0,                 // deviation flow does not deal with maturation aging
                approver_id: '',                    // no maturation approver on deviation
                approver_name: '',
                scan_approver: '',
                quality_approver_id: approverId,    // QA approver — populated for deviation
                quality_approver_name: approverName,
                scan_quality_approver: approverId,
                retest_reason: '',
                status,
                remarks: reason,
                __attachments: attachments,
                ...readingsMap,
            },
            // ── Deviation-only extras consumed by the Bridge after CI body is populated ──
            compound_deviation_data: {
                deviation_reason: reason,
                status,
                approver_id: approverId,
                approver_email: approverEmail,
                approver_name: approverName,
                destination_warehouse: opsToWarehouse,
            },
            // ── Ops Quality Inspection record ──
            quality_inspection_data: {
                report_date: postingDate,
                report_time: postingTime,
                item_code: compoundInfo.item_code,
                batch_no: compoundInfo.batch_no,
                deviation_reason: reason,
                status,
                reference_type: compoundInfo.reference_type,
                reference_name: compoundInfo.reference_name,
                custom_additional_remarks: reason,
                readings: (compoundInfo.readings || []).map(r => ({
                    specification: r.specification,
                    reading_1: r.reading_1,
                    min_value: r.min_value,
                    max_value: r.max_value,
                    numeric: 1,
                    status: r.status,
                })),
                __attachments: attachments,
            },
            stock_entry_data: status === 'Accepted' ? {
                posting_date: postingDate,
                posting_time: postingTime,
                purpose: 'Material Transfer',
                allow_zero_valuation_rate: 1,
                items: [{
                    item_code: compoundInfo.item_code,
                    qty: compoundInfo.available_qty,
                    batch_no: compoundInfo.batch_no,
                    s_warehouse: opsSourceWarehouse,
                    t_warehouse: opsTargetWarehouse,
                }],
            } : null,
        }
    }

    const handleSubmit = async (status: DeviationStatus) => {
        setError('')
        if (!compoundInfo) return setError('Select a compound deviation first')
        if (!reason.trim()) return setError('Enter a reason for the deviation')
        if (!approverName) return setError('Quality Manager scan required to Accept/Reject')

        const payload = buildPayload(status)
        if (!payload) return setError('Failed to build payload')

        setIsSubmitting(true)
        setSubmittedStatus(status)
        try {
            const initRes = await initializeSubmission({ payload })
            const initResult = initRes?.message || initRes
            if (initResult?.status !== 'Success')
                throw new Error(initResult?.message || 'Failed to initialize submission')

            const { target_logs, reference_id } = initResult

            setSubmissionResult({
                status: 'Processing',
                reference_id,
                results: target_logs.map((tl: any) => ({ target: tl.target, status: 'Pending' })),
            })
            setShowResultModal(true)

            const allResults = await Promise.all(
                target_logs.map(async (logInfo: any) => {
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) =>
                            r.target === logInfo.target ? { ...r, status: 'Processing' } : r
                        ),
                    }))
                    try {
                        const stepRes = await executeSubmissionStep({ log_name: logInfo.log_name, target_info: logInfo })
                        const stepResult = stepRes?.message || stepRes
                        const outcome = { target: logInfo.target, status: stepResult.status, result: stepResult.result }
                        setSubmissionResult((prev: any) => ({
                            ...prev,
                            results: prev.results.map((r: any) =>
                                r.target === logInfo.target ? { ...r, status: outcome.status } : r
                            ),
                        }))
                        return outcome
                    } catch (stepErr: any) {
                        const outcome = { target: logInfo.target, status: 'Failed', result: { message: stepErr.message } }
                        setSubmissionResult((prev: any) => ({
                            ...prev,
                            results: prev.results.map((r: any) =>
                                r.target === logInfo.target ? { ...r, status: 'Failed' } : r
                            ),
                        }))
                        return outcome
                    }
                })
            )

            const finalStatus = allResults.every(r => r.status === 'Success') ? 'Success'
                : allResults.some(r => r.status === 'Success') ? 'Partial Success' : 'Failed'
            setSubmissionResult((prev: any) => ({ ...prev, status: finalStatus, results: allResults }))
        } catch (e: any) {
            setError(e.message || String(e))
            setShowResultModal(false)
            setSubmittedStatus(null)
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleReset = () => {
        referenceIdRef.current = null
        setCompoundInfo(null)
        setReason('')
        setAttachments([])
        setApproverId(''); setApproverName('')
        setPostingDate(format(new Date(), 'yyyy-MM-dd'))
        setPostingTime(format(new Date(), 'HH:mm'))
        setError(''); setIsSubmitting(false)
        setShowResultModal(false); setSubmissionResult(null)
        setSubmittedStatus(null)
        fetchPendingInspections()
    }

    // ─── Render ───────────────────────────────────────────────────────────────

    if (isTemplateLoading) {
        return (
            <div className="flex items-center justify-center h-full">
                <p className="text-muted-foreground animate-pulse">Loading process template...</p>
            </div>
        )
    }

    if (!template) {
        return (
            <div className="p-6 text-center">
                <Alert className="mb-4 bg-red-50 border-red-600 font-bold">
                    <AlertCircle className="h-5 w-5 text-red-600" />
                    <AlertDescription>Failed to load process template for {processCode}</AlertDescription>
                </Alert>
                <Button onClick={onCancel} variant="outline">Back to Dashboard</Button>
            </div>
        )
    }

    const warehouses = template.warehouses || []
    const targetConfig = warehouses.find((w: any) => w.purpose === 'Target')
    const scrapConfig = warehouses.find((w: any) => w.purpose === 'Scrap')

    const opsTargetWarehouse = targetConfig?.ops_warehouse || template.final_batch_target_warehouse || template.target_warehouse || ""
    const opsScrapWarehouse = scrapConfig?.ops_warehouse || ""

    return (
        <ProcessScreen
            icon={AlertTriangle}
            title="Compound Deviation"
            subtitle="QA Override — Exception Handling Station"
            date={postingDate}
            onDateChange={setPostingDate}
            time={postingTime}
            onTimeChange={setPostingTime}
            canEditDateTime={isSystemManager || isAdministrator}
            headerExtra={(
                <Badge className="h-8 px-3 bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold uppercase tracking-widest text-[10px] gap-1.5">
                    <AlertTriangle className="h-3 w-3" />
                    {pendingInspections.length} Pending
                </Badge>
            )}
            headerActions={(
                <Button
                    size="sm"
                    variant="outline"
                    onClick={fetchPendingInspections}
                    disabled={isFetching}
                    className="h-9 px-4 bg-transparent text-white border-slate-600 hover:bg-slate-800 hover:text-white gap-2"
                >
                    <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
                    <span className="text-xs font-semibold uppercase tracking-widest">Refresh</span>
                </Button>
            )}
            onCancel={onCancel}
            footer={{
                left: (
                    <>
                        <span>{pendingInspections.length} Pending in Queue</span>
                        {compoundInfo && (
                            <>
                                <span>Selected: {compoundInfo.batch_no}</span>
                                <span>{compoundInfo.available_qty} / {compoundInfo.qty} Kg Available</span>
                            </>
                        )}
                        {approverName && (
                            <Badge className="text-[10px] font-semibold px-2 py-0 h-4 bg-blue-600 text-white">
                                QM: {approverName}
                            </Badge>
                        )}
                    </>
                ),
                right: compoundInfo ? { label: 'Clear Selection', onClick: handleReset, disabled: isSubmitting } : undefined,
            }}
        >

            {/* ── Result Modal ── */}
            <Dialog open={showResultModal} onOpenChange={(open) => { if (!open) { setShowResultModal(false); onComplete?.(submissionResult) } }}>
                <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <div className="flex items-center gap-3 mb-2">
                            <div className={`h-10 w-10 rounded-full flex items-center justify-center ${submissionResult?.status === 'Failed' ? 'bg-orange-500/10' : 'bg-green-500/10'}`}>
                                {submissionResult?.status === 'Failed'
                                    ? <AlertCircle className="h-6 w-6 text-orange-600" />
                                    : <CheckCircle2 className="h-6 w-6 text-green-600" />}
                            </div>
                            <div>
                                <DialogTitle className="text-xl font-bold">
                                    {submissionResult?.status === 'Success' ? `Deviation ${submittedStatus}` :
                                        submissionResult?.status === 'Processing' ? 'Synchronizing Systems...' :
                                            submissionResult?.status === 'Partial Success' ? 'Partial Sync Success' : 'Submission Failed'}
                                </DialogTitle>
                                <DialogDescription>Reference ID: <span className="font-mono font-bold text-primary">{submissionResult?.reference_id}</span></DialogDescription>
                            </div>
                        </div>
                    </DialogHeader>

                    {/* ... modal content ... */}

                    <DialogFooter>
                        <Button className="bg-green-600 hover:bg-green-700 font-bold uppercase tracking-wide px-8"
                            onClick={() => { setShowResultModal(false); onComplete?.(submissionResult) }}>
                            Confirm &amp; Continue
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            
            {isTemplateLoading && (
                 <div className="absolute inset-0 z-50 bg-background/80 backdrop-blur-md flex flex-col items-center justify-center animate-in fade-in duration-300">
                     <p className="text-muted-foreground animate-pulse font-semibold uppercase tracking-widest text-mini">Loading template...</p>
                 </div>
            )}

            {/* ── Submitting overlay ── */}
            {isSubmitting && (
                <div className="absolute inset-0 z-50 bg-background/80 backdrop-blur-md flex flex-col items-center justify-center animate-in fade-in duration-300">
                    <div className="flex flex-col items-center gap-6 p-8 rounded-sm bg-card border">
                        <div className="relative">
                            <div className="h-16 w-16 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
                            <AlertTriangle className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-6 w-6 text-primary animate-pulse" />
                        </div>
                        <div className="text-center space-y-2">
                            <h3 className="text-lg font-bold tracking-tight">Processing Deviation</h3>
                            <p className="text-sm text-muted-foreground max-w-[200px]">Syncing with Legacy and Ops ERP...</p>
                        </div>
                    </div>
                </div>
            )}

            {/* ─── Body ─── */}
            <>
                {error && (
                    <Alert className="py-3 px-4 bg-red-50 border-l-4 border-red-600 font-bold animate-in">
                        <AlertCircle className="h-5 w-5 text-red-600" />
                        <AlertDescription className="text-sm text-red-900 ml-2">{error}</AlertDescription>
                    </Alert>
                )}

                {/* Two-column body grid */}
                <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0 overflow-hidden">
                
                {/* ── Left col: Queue List ── */}
                <div className="lg:col-span-4 flex flex-col gap-2 overflow-hidden border bg-card rounded-sm p-2 shadow-sm">
                    <div className="flex items-center justify-between p-2">
                        <Label className="text-xs uppercase font-semibold text-muted-foreground flex items-center gap-2">
                            <FlaskConical className="h-4 w-4 text-primary" /> Pending Deviations
                        </Label>
                        <Badge variant="outline" className="text-[10px] font-semibold tracking-tight">
                            {pendingInspections.length}
                        </Badge>
                    </div>
                    <Separator />
                    <div className="flex-1 overflow-y-auto space-y-2 p-1">
                        {pendingInspections.length === 0 ? (
                            <div className="h-full flex items-center justify-center text-slate-400 text-sm font-bold text-center p-4">
                                No pending rejected compounds found.
                            </div>
                        ) : (
                            pendingInspections.map((ci, idx) => (
                                <button
                                    key={idx}
                                    onClick={() => setCompoundInfo(ci)}
                                    className={`w-full text-left p-3 rounded-lg border flex flex-col gap-1 transition-all ${compoundInfo?.qi_name === ci.qi_name ? 'bg-primary border-primary text-primary-foreground' : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'}`}
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="font-semibold text-sm">{ci.batch_no}</span>
                                        <div className="flex flex-col items-end">
                                            <span className="text-mini uppercase font-bold px-1.5 py-0.5 rounded bg-black/10">{ci.qty} kg</span>
                                            {ci.available_qty < ci.qty && (
                                                <span className="text-[8px] font-semibold text-red-600 uppercase mt-0.5 animate-pulse">Available: {ci.available_qty}</span>
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex flex-col gap-0.5 mt-1">
                                        <div className="text-tiny font-mono font-bold text-blue-600 truncate flex items-center gap-1">
                                            <span className="opacity-50 uppercase text-[8px]">Mix:</span> {ci.mix_barcode}
                                        </div>
                                        {ci.spp_batch_no && (
                                            <div className="text-tiny font-semibold text-emerald-600 truncate flex items-center gap-1">
                                                <span className="opacity-50 uppercase text-[8px]">SPP:</span> {ci.spp_batch_no}
                                            </div>
                                        )}
                                    </div>
                                    <div className="text-xs opacity-80 font-medium truncate mt-1">{ci.item_code}</div>
                                    {ci.deviation_sync_status && (
                                        <div className="mt-1">
                                            <Badge variant="outline" className={`text-[10px] font-semibold tracking-tight ${ci.deviation_sync_status === 'Failed' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                                                <XCircle className="h-3 w-3 mr-1 inline text-rose-600 animate-pulse" />
                                                Sync {ci.deviation_sync_status}
                                            </Badge>
                                        </div>
                                    )}
                                    <div className="text-mini opacity-60 mt-2 border-t border-black/5 pt-1">{ci.creation ? format(new Date(ci.creation), 'dd MMM, HH:mm') : ci.qi_name}</div>
                                </button>
                            ))
                        )}
                    </div>
                </div>

                {/* ── Right col: Detail View & Actions ── */}
                <div className="lg:col-span-8 overflow-y-auto">
                    {!compoundInfo ? (
                        <div className="h-full border-2 border-dashed flex flex-col items-center justify-center p-12 text-center opacity-60 rounded-sm bg-slate-50">
                            <div className="h-max p-4 rounded-full bg-slate-200 mb-4">
                                <Search className="h-10 w-10 text-slate-500" />
                            </div>
                            <h3 className="text-lg font-bold mb-2 text-slate-700">Select a Compound</h3>
                            <p className="max-w-[300px] text-sm text-slate-500">
                                Select a rejected compound batch from the queue on the left to review readings and resolve the deviation.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-4">
                             {/* Availability Warning */}
                            {compoundInfo.available_qty < compoundInfo.qty && (
                                <Alert className="bg-amber-50 border-amber-500 animate-in slide-in-from-top-4">
                                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                                    <AlertDescription className="text-xs text-amber-900 font-bold ml-2">
                                        <span className="uppercase text-mini block mb-1">Stock Availability Alert</span>
                                        Only <span className="text-rose-600 font-semibold">{compoundInfo.available_qty} KG</span> is currently available in the inspection warehouse. 
                                        The remaining <span className="font-semibold">{(compoundInfo.qty - compoundInfo.available_qty).toFixed(3)} KG</span> may be locked in other transactions. 
                                        The deviation will only process the <span className="underlineDecoration">available</span> quantity.
                                    </AlertDescription>
                                </Alert>
                            )}

                            {compoundInfo.no_enough_aging === 1 && (
                                <Alert className="bg-orange-50 border-orange-500 animate-in slide-in-from-top-4">
                                    <AlertTriangle className="h-4 w-4 text-orange-600" />
                                    <AlertDescription className="text-xs text-orange-900 font-bold ml-2">
                                        <span className="uppercase text-mini block mb-1">Maturation Alert</span>
                                        This batch has NOT completed its required maturation period. 
                                        Approval here will authorize its early use.
                                    </AlertDescription>
                                </Alert>
                            )}

                            {compoundInfo.deviation_sync_status && (
                                <Alert className="bg-red-50 border-red-500 animate-in slide-in-from-top-4">
                                    <XCircle className="h-4 w-4 text-red-600 animate-bounce" />
                                    <AlertDescription className="text-xs text-red-955 font-bold ml-2">
                                        <span className="uppercase text-mini text-red-600 font-semibold block mb-1">Deviation Sync {compoundInfo.deviation_sync_status}</span>
                                        A deviation entry was already made for this batch, but sync to ERPNext failed.
                                        {compoundInfo.deviation_legacy_error && (
                                            <div className="mt-1 bg-white/60 p-1.5 rounded border border-red-100 font-mono text-[10px] text-red-900">
                                                <span className="font-bold text-rose-700">Legacy Bridge:</span> {compoundInfo.deviation_legacy_error}
                                            </div>
                                        )}
                                        {compoundInfo.deviation_ops_error && (
                                            <div className="mt-1 bg-white/60 p-1.5 rounded border border-red-100 font-mono text-[10px] text-red-900">
                                                <span className="font-bold text-amber-700">Ops DB:</span> {compoundInfo.deviation_ops_error}
                                            </div>
                                        )}
                                        <div className="mt-2 text-[10px] text-slate-500 font-medium">
                                            Please resolve the data error above and resubmit the deviation below to retry.
                                         </div>
                                     </AlertDescription>
                                 </Alert>
                             )}

                            {/* ─── Two-column split: review (left) + action (right) ─── */}
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">

                                {/* ── Review column ── */}
                                <div className="lg:col-span-7 space-y-4">

                                    {/* Identity Hero */}
                                    <Card>
                                        <CardContent className="py-4">
                                            <div className="flex items-start justify-between gap-4">
                                                <div className="min-w-0">
                                                    <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">Batch No.</div>
                                                    <div className="text-2xl font-semibold font-mono leading-none text-foreground truncate">{compoundInfo.batch_no}</div>
                                                    <div className="text-mini text-muted-foreground mt-1 truncate">{compoundInfo.item_code}</div>
                                                </div>
                                                <div className="text-right shrink-0">
                                                    <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">Qty</div>
                                                    <div className="text-2xl font-semibold tabular-nums text-foreground leading-none">
                                                        {compoundInfo.qty}
                                                        <span className="text-sm font-bold text-muted-foreground ml-1">Kg</span>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-3 border-t">
                                                {compoundInfo.mix_barcode && (
                                                    <Badge variant="outline" className="font-mono text-mini font-bold">
                                                        <span className="text-muted-foreground mr-1.5">Mix</span>{compoundInfo.mix_barcode}
                                                    </Badge>
                                                )}
                                                {compoundInfo.spp_batch_no && (
                                                    <Badge variant="outline" className="font-mono text-mini font-bold">
                                                        <span className="text-muted-foreground mr-1.5">SPP</span>{compoundInfo.spp_batch_no}
                                                    </Badge>
                                                )}
                                                {compoundInfo.cavity_no ? (
                                                    <Badge variant="outline" className="text-mini font-bold">
                                                        <span className="text-muted-foreground mr-1.5">Cavity</span>#{compoundInfo.cavity_no}
                                                    </Badge>
                                                ) : null}
                                            </div>
                                        </CardContent>
                                    </Card>

                                    {/* Quality Specifications */}
                                    <Card>
                                        <CardHeader className="pb-3">
                                            <CardTitle className="text-sm font-semibold uppercase tracking-widest flex items-center gap-2">
                                                <AlertCircle className="h-4 w-4 text-rose-600" /> Why It Failed
                                                <Badge className="ml-auto bg-rose-100 text-rose-700 border-rose-200 font-bold text-mini">
                                                    {compoundInfo.readings?.filter(r => {
                                                        const min = parseFloat(r.min_value); const max = parseFloat(r.max_value); const val = parseFloat(r.reading_1)
                                                        return !isNaN(min) && !isNaN(max) && !isNaN(val) && (val < min || val > max)
                                                    }).length || 0} OOR
                                                </Badge>
                                            </CardTitle>
                                        </CardHeader>
                                        <CardContent className="p-0">
                                            <table className="w-full text-sm">
                                                <thead className="bg-muted/50 border-y">
                                                    <tr>
                                                        <th className="px-4 py-2 text-left text-xs font-bold text-muted-foreground uppercase tracking-wider">Parameter</th>
                                                        <th className="px-4 py-2 text-center text-xs font-bold text-muted-foreground uppercase tracking-wider">Range</th>
                                                        <th className="px-4 py-2 text-right text-xs font-bold text-muted-foreground uppercase tracking-wider">Observed</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y">
                                                    {compoundInfo.readings?.map((r, i) => {
                                                        const min = parseFloat(r.min_value); const max = parseFloat(r.max_value); const val = parseFloat(r.reading_1)
                                                        const isOut = !isNaN(min) && !isNaN(max) && !isNaN(val) && (val < min || val > max)
                                                        return (
                                                            <tr key={i} className={isOut ? 'bg-rose-50' : ''}>
                                                                <td className="px-4 py-2.5">
                                                                    <div className="flex items-center gap-2">
                                                                        {isOut && <span className="h-2 w-2 rounded-full bg-rose-500 shrink-0" />}
                                                                        <span className="font-semibold text-foreground">{r.specification}</span>
                                                                    </div>
                                                                </td>
                                                                <td className="px-4 py-2.5 text-center text-muted-foreground tabular-nums">{r.min_value} – {r.max_value}</td>
                                                                <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${isOut ? 'text-rose-700 text-base' : 'text-foreground'}`}>
                                                                    {r.reading_1 || '—'}
                                                                </td>
                                                            </tr>
                                                        )
                                                    })}
                                                </tbody>
                                            </table>
                                        </CardContent>
                                    </Card>
                                </div>

                                {/* ── Action column ── */}
                                <div className="lg:col-span-5 space-y-4">
                                    <Card className="border-primary/40">
                                        <CardHeader className="pb-3 border-b bg-muted/30">
                                            <CardTitle className="text-sm font-semibold uppercase tracking-widest flex items-center gap-2">
                                                <ShieldCheck className="h-4 w-4 text-primary" /> Resolve Deviation
                                            </CardTitle>
                                        </CardHeader>
                                        <CardContent className="space-y-4 pt-4">

                                            {/* Step 1 — Justification */}
                                            <div className="space-y-1.5">
                                                <Label className="text-mini uppercase font-bold text-muted-foreground tracking-wider flex items-center gap-1.5">
                                                    <span className="h-4 w-4 rounded-full bg-primary text-white text-[9px] font-semibold flex items-center justify-center">1</span>
                                                    Justification
                                                </Label>
                                                <Textarea
                                                    value={reason}
                                                    onChange={e => setReason(e.target.value)}
                                                    placeholder="Why is this batch being resolved this way?"
                                                    rows={3}
                                                    maxLength={500}
                                                    className="font-medium resize-none"
                                                />
                                                <div className="flex justify-between text-mini text-muted-foreground">
                                                    <span>{reason.length === 0 ? 'Required' : 'Saved on submit'}</span>
                                                    <span>{reason.length}/500</span>
                                                </div>
                                            </div>

                                            {/* Step 2 — Attachments (compact) */}
                                            <div className="space-y-1.5">
                                                <Label className="text-mini uppercase font-bold text-muted-foreground tracking-wider flex items-center gap-1.5">
                                                    <span className="h-4 w-4 rounded-full bg-muted text-muted-foreground text-[9px] font-semibold flex items-center justify-center">2</span>
                                                    Attachments
                                                    <span className="text-[10px] font-normal text-muted-foreground/70 normal-case tracking-normal ml-1">(optional)</span>
                                                </Label>
                                                <AttachmentSection
                                                    urls={attachments}
                                                    onAdd={(url) => setAttachments(prev => [...prev, url])}
                                                    onRemove={(url) => setAttachments(prev => prev.filter(u => u !== url))}
                                                    disabled={isSubmitting}
                                                />
                                            </div>

                                            {/* Step 3 — QM scan */}
                                            <div className="space-y-1.5">
                                                <Label className="text-mini uppercase font-bold text-muted-foreground tracking-wider flex items-center gap-1.5">
                                                    <span className={`h-4 w-4 rounded-full text-[9px] font-semibold flex items-center justify-center ${approverName ? 'bg-emerald-600 text-white' : 'bg-primary text-white'}`}>3</span>
                                                    Quality Manager Approval
                                                </Label>
                                                {approverName ? (
                                                    <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-emerald-50 border border-emerald-200">
                                                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                                                        <span className="text-sm font-bold text-emerald-900 truncate">{approverName}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => { setApproverId(''); setApproverName('') }}
                                                            className="ml-auto text-mini font-bold text-emerald-700 hover:text-emerald-900 uppercase tracking-wider"
                                                        >
                                                            Change
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="flex gap-2">
                                                        <Input
                                                            placeholder="Scan QM badge..."
                                                            value={approverId}
                                                            onChange={e => setApproverId(e.target.value)}
                                                            onKeyDown={e => e.key === 'Enter' && handleApproverScan()}
                                                            className="flex-1"
                                                        />
                                                        <Button onClick={handleApproverScan} variant="outline" size="icon" className="h-10 w-10 shrink-0">
                                                            <Search className="h-4 w-4" />
                                                        </Button>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Step 4 — Verdict */}
                                            <div className="pt-2 border-t space-y-2">
                                                <Label className="text-mini uppercase font-bold text-muted-foreground tracking-wider flex items-center gap-1.5">
                                                    <span className="h-4 w-4 rounded-full bg-primary text-white text-[9px] font-semibold flex items-center justify-center">4</span>
                                                    Verdict
                                                </Label>
                                                {(!reason || !approverName) && (
                                                    <p className="text-mini text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2 py-1.5 font-medium">
                                                        Complete steps 1{!reason ? '' : ''} and 3 to enable verdict
                                                    </p>
                                                )}

                                                {/* Primary path: Accept (most common positive outcome) */}
                                                <Button
                                                    onClick={() => handleSubmit('Accepted')}
                                                    disabled={isSubmitting || !approverName || !reason}
                                                    className="w-full h-12 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold uppercase tracking-wider gap-2 disabled:bg-muted disabled:text-muted-foreground"
                                                >
                                                    <CheckCircle2 className="h-5 w-5" />
                                                    Accept — Release for Use
                                                </Button>

                                                {/* Secondary path */}
                                                <Button
                                                    onClick={() => handleSubmit('Rework')}
                                                    disabled={isSubmitting || !approverName || !reason}
                                                    variant="outline"
                                                    className="w-full h-10 border-amber-500 text-amber-700 hover:bg-amber-50 hover:text-amber-800 font-bold uppercase tracking-wider gap-2 disabled:opacity-40"
                                                >
                                                    <RefreshCw className="h-4 w-4" />
                                                    Rework
                                                </Button>

                                                {/* Destructive path — visually demoted, requires deliberation */}
                                                <Button
                                                    onClick={() => handleSubmit('Rejected')}
                                                    disabled={isSubmitting || !approverName || !reason}
                                                    variant="outline"
                                                    className="w-full h-9 border-rose-300 text-rose-700 hover:bg-rose-50 hover:text-rose-800 font-bold uppercase tracking-wider gap-2 disabled:opacity-40"
                                                >
                                                    <XCircle className="h-4 w-4" />
                                                    Scrap
                                                </Button>
                                            </div>

                                        </CardContent>
                                    </Card>
                                </div>
                            </div>

                        </div>
                    )}
                </div>
            </div>
            </>
        </ProcessScreen>
    )
}
