import { useState, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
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
    Calendar, User, FlaskConical, CheckCircle2,
    AlertCircle, Search, Package, Database, AlertTriangle, ArrowRight, XCircle, ShieldCheck, UserCheck, RefreshCw
} from 'lucide-react'
import { format } from 'date-fns'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'
import { useUserInfo } from '@/hooks/useUserInfo'
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { Clock } from 'lucide-react'
import { AttachmentSection } from '@/components/shared/AttachmentSection'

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
}

type DeviationStatus = 'Accepted' | 'Rejected' | 'Rework'

export function CompoundDeviationEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {

    const { template, isLoading: isTemplateLoading } = useProcessTemplate(processCode)
    const { isSystemManager, isAdministrator } = useUserInfo()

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
            const res = await getRejectedInspections()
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
        const referenceId = Date.now().toString()
        
        const warehouses = template?.warehouses || []
        const targetConfig = warehouses.find((w: any) => w.purpose === 'Target')
        const opsTargetWarehouse = targetConfig?.ops_warehouse || ""
        const opsScrapWarehouse = warehouses.find((w: any) => w.purpose === 'Scrap')?.ops_warehouse || ""
        
        return {
            reference_id: referenceId,
            metadata: {
                process_type: 'COMPOUND_DEVIATION',
                process_code: processCode,
                entry_role: 'Lab Assistant',
                inspection_date: postingDate,
                inspection_time: postingTime,
            },
            ...(compoundInfo || {}),
            operator_id: approverEmail || approverId,
            status: status,
            deviation_reason: reason,
            config: {
                company: template?.company || "Shree Polymer Products",
                source_warehouse: compoundInfo.warehouse,
                target_warehouse: status === 'Accepted' ? opsTargetWarehouse : opsScrapWarehouse,
                ops_source_warehouse: compoundInfo.warehouse,
                ops_target_warehouse: status === 'Accepted' ? opsTargetWarehouse : opsScrapWarehouse,
                operation: 'Compound Deviation',
            },
            attachments,
            compound_deviation_data: {
                posting_date: postingDate,
                // stock_id is the Ops batch ID — Bridge will use mix_barcode for Legacy scan_compound
                scan_compound: compoundInfo.stock_id,
                item_code: compoundInfo.item_code,
                compound_ref: compoundInfo.compound_ref,
                batch_no: compoundInfo.batch_no,
                qty: compoundInfo.available_qty,
                stock_id: compoundInfo.stock_id,
                // Legacy resolution fields — Bridge uses these to populate Legacy Compound Inspection
                mix_barcode: compoundInfo.mix_barcode || '',
                spp_batch_no: compoundInfo.spp_batch_no || '',
                dc_receipt_id: compoundInfo.dc_receipt_id || '',
                operator_id: approverId,
                operator_email: approverEmail,
                operator_name: approverName,
                deviation_reason: reason,
                approver_id: approverId,
                approver_email: approverEmail,
                approver_name: approverName,
                status: status,
                inspection_date: postingDate,
                inspection_time: postingTime,
                destination_warehouse: status === 'Accepted' ? opsTargetWarehouse : (status === 'Rejected' ? opsScrapWarehouse : compoundInfo.warehouse),
                allow_zero_valuation_rate: 1,
            },
            quality_inspection_data: {
                report_date: postingDate,
                report_time: postingTime,
                item_code: compoundInfo.item_code,
                batch_no: compoundInfo.batch_no,
                deviation_reason: reason,
                status,
                reference_type: compoundInfo.reference_type,
                reference_name: compoundInfo.reference_name,
                readings: compoundInfo.readings, // Added to preserve trace
                __attachments: attachments
            },
            from_warehouse: compoundInfo.warehouse,
            to_warehouse: status === 'Accepted' ? opsTargetWarehouse : opsScrapWarehouse,
            allow_zero_valuation_rate: 1,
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
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative">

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
                     <p className="text-muted-foreground animate-pulse font-black uppercase tracking-widest text-[10px]">Loading template...</p>
                 </div>
            )}

            {/* ── Submitting overlay ── */}
            {isSubmitting && (
                <div className="absolute inset-0 z-50 bg-background/80 backdrop-blur-md flex flex-col items-center justify-center animate-in fade-in duration-300">
                    <div className="flex flex-col items-center gap-6 p-8 rounded-2xl bg-card border shadow-2xl">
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

            {/* ── Industrial Header ── */}
            <header className="p-6 rounded-2xl bg-[#2b81b7] shadow-xl border-b-4 border-blue-900/30 space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                        <div className="flex items-center gap-3">
                            <div className="p-3 bg-blue-600 rounded-xl shadow-lg shadow-blue-900/20">
                                <AlertTriangle className="h-6 w-6 text-white" />
                            </div>
                            <h2 className="text-2xl font-black uppercase tracking-tight text-white italic">Compound Deviation</h2>
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest pl-14">
                            QA Override — Exception Handling Station
                        </div>
                    </div>
                    
                    {/* Date/Time displays */}

                </div>
            </header>

            {/* ── Error banner ── */}
            {error && (
                <Alert className="py-3 px-4 bg-red-50 border-l-4 border-red-600 shadow-xl font-bold animate-in">
                    <AlertCircle className="h-5 w-5 text-red-600" />
                    <AlertDescription className="text-sm text-red-900 ml-2">{error}</AlertDescription>
                </Alert>
            )}

            {/* ── Body ── */}
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0 overflow-hidden">
                
                {/* ── Left col: Queue List ── */}
                <div className="lg:col-span-4 flex flex-col gap-2 overflow-hidden border bg-slate-50 rounded-xl p-2 shadow-inner">
                    <div className="flex items-center justify-between p-2">
                        <Label className="text-xs uppercase font-black text-slate-500 flex items-center gap-2">
                            <FlaskConical className="h-4 w-4 text-primary" /> Pending Deviations
                        </Label>
                        <Button variant="ghost" size="sm" onClick={fetchPendingInspections} disabled={isFetching}>
                            <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin text-primary' : 'text-slate-400'}`} />
                        </Button>
                    </div>
                    <Separator className="bg-slate-200" />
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
                                    className={`w-full text-left p-3 rounded-lg border flex flex-col gap-1 transition-all ${compoundInfo?.qi_name === ci.qi_name ? 'bg-primary border-primary shadow-md text-primary-foreground' : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'}`}
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="font-black text-sm">{ci.batch_no}</span>
                                        <div className="flex flex-col items-end">
                                            <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-black/10">{ci.qty} kg</span>
                                            {ci.available_qty < ci.qty && (
                                                <span className="text-[8px] font-black text-red-600 uppercase mt-0.5 animate-pulse">Available: {ci.available_qty}</span>
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex flex-col gap-0.5 mt-1">
                                        <div className="text-[9px] font-mono font-bold text-blue-600 truncate flex items-center gap-1">
                                            <span className="opacity-50 uppercase text-[8px]">Mix:</span> {ci.mix_barcode}
                                        </div>
                                        {ci.spp_batch_no && (
                                            <div className="text-[9px] font-black text-emerald-600 truncate flex items-center gap-1">
                                                <span className="opacity-50 uppercase text-[8px]">SPP:</span> {ci.spp_batch_no}
                                            </div>
                                        )}
                                    </div>
                                    <div className="text-xs opacity-80 font-medium truncate mt-1">{ci.item_code}</div>
                                    <div className="text-[10px] opacity-60 mt-2 border-t border-black/5 pt-1">{ci.creation ? format(new Date(ci.creation), 'dd MMM, HH:mm') : ci.qi_name}</div>
                                </button>
                            ))
                        )}
                    </div>
                </div>

                {/* ── Right col: Detail View & Actions ── */}
                <div className="lg:col-span-8 overflow-y-auto">
                    {!compoundInfo ? (
                        <div className="h-full border-2 border-dashed flex flex-col items-center justify-center p-12 text-center opacity-60 rounded-xl bg-slate-50">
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
                                <Alert className="bg-amber-50 border-amber-500 shadow-md animate-in slide-in-from-top-4">
                                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                                    <AlertDescription className="text-xs text-amber-900 font-bold ml-2">
                                        <span className="uppercase text-[10px] block mb-1">Stock Availability Alert</span>
                                        Only <span className="text-rose-600 font-black">{compoundInfo.available_qty} KG</span> is currently available in the inspection warehouse. 
                                        The remaining <span className="font-black">{(compoundInfo.qty - compoundInfo.available_qty).toFixed(3)} KG</span> may be locked in other transactions. 
                                        The deviation will only process the <span className="underlineDecoration">available</span> quantity.
                                    </AlertDescription>
                                </Alert>
                            )}

                            {/* Detailed Readings Grid */}
                            <Card className="shadow-lg border-rose-100">
                                <CardHeader className="pb-3 bg-rose-50/50">
                                    <div className="flex justify-between items-start">
                                        <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center gap-2 text-rose-900">
                                            <AlertCircle className="h-4 w-4 text-rose-600" /> Quality Specifications
                                        </CardTitle>
                                        <div className="flex flex-col items-end gap-1">
                                            <Badge variant="outline" className="bg-white border-rose-200 text-rose-700 font-black">{compoundInfo.batch_no}</Badge>
                                            <div className="flex flex-col gap-0.5 items-end">
                                                <div className="text-[10px] font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-100 italic">
                                                    {compoundInfo.mix_barcode}
                                                </div>
                                                {compoundInfo.spp_batch_no && (
                                                    <div className="text-[10px] font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-100 uppercase tracking-tighter">
                                                        {compoundInfo.spp_batch_no}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </CardHeader>
                                <CardContent className="p-0">
                                    <table className="w-full text-sm">
                                        <thead className="bg-slate-50 border-b">
                                            <tr>
                                                <th className="px-4 py-2 text-left text-xs font-bold text-slate-500 uppercase tracking-wider">Parameter</th>
                                                <th className="px-4 py-2 text-center text-xs font-bold text-slate-500 uppercase tracking-wider">Range (Min - Max)</th>
                                                <th className="px-4 py-2 text-right text-xs font-bold text-slate-500 uppercase tracking-wider">Observed Value</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {compoundInfo.readings?.map((r, i) => {
                                                const min = parseFloat(r.min_value); const max = parseFloat(r.max_value); const val = parseFloat(r.reading_1);
                                                const isOut = !isNaN(min) && !isNaN(max) && !isNaN(val) && (val < min || val > max);
                                                return (
                                                    <tr key={i} className={isOut ? 'bg-red-50/50' : 'bg-white'}>
                                                        <td className="px-4 py-3 font-semibold text-slate-800">{r.specification}</td>
                                                        <td className="px-4 py-3 text-center text-slate-500">{r.min_value} - {r.max_value}</td>
                                                        <td className={`px-4 py-3 text-right font-black ${isOut ? 'text-red-600 text-base' : 'text-slate-800'}`}>
                                                            {r.reading_1 || '—'}
                                                            {isOut && <AlertTriangle className="inline-block ml-2 h-4 w-4 text-red-500" />}
                                                        </td>
                                                    </tr>
                                                )
                                            })}
                                        </tbody>
                                    </table>
                                </CardContent>
                            </Card>

                            {/* Reason Input */}
                            <Card className="border shadow-md">
                                <CardHeader className="pb-3">
                                    <CardTitle className="text-sm font-black uppercase tracking-widest text-slate-700">Justification / Action Note</CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <Textarea
                                        value={reason}
                                        onChange={e => setReason(e.target.value)}
                                        placeholder="Enter reason for deviation / rework..."
                                        rows={3}
                                        className="font-medium text-base resize-none border-2 focus-visible:ring-primary shadow-inner"
                                    />
                                    <p className="text-[10px] text-muted-foreground mt-1 text-right">{reason.length}/500 chars</p>
                                    <Separator className="my-3 opacity-50" />
                                    <AttachmentSection 
                                        urls={attachments}
                                        onAdd={(url) => setAttachments(prev => [...prev, url])}
                                        onRemove={(url) => setAttachments(prev => prev.filter(u => u !== url))}
                                        disabled={isSubmitting}
                                    />
                                </CardContent>
                            </Card>

                            {/* Verification & Actions */}
                            <Card className="border shadow-md bg-slate-50">
                                <CardContent className="p-4 grid grid-cols-1 md:grid-cols-2 gap-6">
                                    {/* Scan Approver */}
                                    <div className="space-y-2">
                                        <Label className="text-[10px] uppercase font-black text-slate-500 flex items-center gap-1"><ShieldCheck className="h-3 w-3 text-blue-600"/> Quality Manager Verification</Label>
                                        <div className="flex gap-2">
                                            <Input
                                                placeholder="Scan QM ID..."
                                                value={approverId}
                                                onChange={e => setApproverId(e.target.value)}
                                                onKeyDown={e => e.key === 'Enter' && handleApproverScan()}
                                                disabled={!!approverName}
                                                className="bg-white"
                                            />
                                            <Button onClick={handleApproverScan} disabled={!!approverName} className="bg-white text-slate-500 border hover:bg-slate-100">
                                                {approverName ? <CheckCircle2 className="text-green-600" /> : <Search />}
                                            </Button>
                                        </div>
                                        {approverName && <Badge className="bg-green-100 text-green-800 w-full"><CheckCircle2 className="h-3 w-3 mr-1"/> {approverName}</Badge>}
                                    </div>

                                    {/* Action Buttons */}
                                    <div className="flex flex-col gap-2 justify-end">
                                        <div className="flex gap-2">
                                            <Button
                                                onClick={() => handleSubmit('Accepted')}
                                                disabled={isSubmitting || !approverName || !reason}
                                                className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                                            >Accept</Button>
                                            <Button
                                                onClick={() => handleSubmit('Rework')}
                                                disabled={isSubmitting || !approverName || !reason}
                                                className="flex-1 bg-amber-500 hover:bg-amber-600 text-white font-bold"
                                            >Rework</Button>
                                            <Button
                                                onClick={() => handleSubmit('Rejected')}
                                                disabled={isSubmitting || !approverName || !reason}
                                                className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-bold"
                                            >Scrap</Button>
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>

                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
