import { useState } from 'react'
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
    AlertCircle, Search, Package, Database, AlertTriangle, ArrowRight, XCircle, ShieldCheck, UserCheck
} from 'lucide-react'
import { format } from 'date-fns'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'
import { useUserInfo } from '@/hooks/useUserInfo'
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { Clock } from 'lucide-react'

// ─── Types ────────────────────────────────────────────────────────────────────

interface CompoundInfo {
    item_code: string
    compound_ref: string
    batch_no: string
    qty: number
    stock_id: string
    dc_receipt_id: string
    warehouse: string
}

type DeviationStatus = 'Accepted' | 'Rejected'

export function CompoundDeviationEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {

    const { template, isLoading } = useProcessTemplate(processCode)
    const { isSystemManager, isAdministrator } = useUserInfo()

    const [postingDate, setPostingDate] = useState(format(new Date(), 'yyyy-MM-dd'))
    const [postingTime, setPostingTime] = useState(format(new Date(), 'HH:mm'))


    // ── State ─────────────────────────────────────────────────────────────────
    const [operatorId, setOperatorId] = useState('')
    const [operatorName, setOperatorName] = useState('')
    const [operatorEmail, setOperatorEmail] = useState('')

    const [barcodeInput, setBarcodeInput] = useState('')
    const [compoundInfo, setCompoundInfo] = useState<CompoundInfo | null>(null)

    const [reason, setReason] = useState('')

    const [approverId, setApproverId] = useState('')
    const [approverName, setApproverName] = useState('')
    const [approverEmail, setApproverEmail] = useState('')

    const [error, setError] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [showResultModal, setShowResultModal] = useState(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)
    const [submittedStatus, setSubmittedStatus] = useState<DeviationStatus | null>(null)

    // ── API hooks ─────────────────────────────────────────────────────────────
    const { call: validateOperator } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_operator_role'
    )
    const { call: validateCompoundBarcode } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_compound_barcode'
    )
    const { call: initializeSubmission } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.initialize_submission'
    )
    const { call: executeSubmissionStep } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.execute_submission_step'
    )

    // ── Handlers ──────────────────────────────────────────────────────────────

    const handleOperatorScan = async () => {
        if (!operatorId.trim()) return
        setError('')
        try {
            // R&D Assistant or Lab Assistant
            const res = await validateOperator({ employee_id: operatorId, required_role: 'Lab Assistant' })
            const result = res?.message || res
            if (result?.status === 'Success') {
                setOperatorName(result.employee_name || operatorId)
                setOperatorEmail(result.user_id || '')
            }
            else { setOperatorName(''); setOperatorEmail(''); setError(result?.message || 'Operator not authorized') }
        } catch (e: any) { setError(e.message || String(e)) }
    }

    const handleBarcodeScan = async () => {
        if (!barcodeInput.trim()) return
        setError('')
        try {
            const res = await validateCompoundBarcode({ barcode: barcodeInput })
            const result = res?.message || res
            if (result?.status === 'Success') {
                setCompoundInfo(result.compound)
                setBarcodeInput('')
            } else {
                setError(result?.message || 'Invalid compound barcode')
            }
        } catch (e: any) { setError(e.message || String(e)) }
    }

    const handleApproverScan = async () => {
        if (!approverId.trim()) return
        setError('')
        try {
            // Quality Manager / Quality Inspector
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
        if (!compoundInfo || !operatorName || !reason || !approverName) return null
        const referenceId = Date.now().toString()
        return {
            reference_id: referenceId,
            metadata: {
                process_type: 'COMPOUND_DEVIATION',
                process_code: processCode,
                entry_role: 'Lab Assistant',
                inspection_date: postingDate,
                inspection_time: postingTime,
            },
            // Critical for placeholder resolution in templates
            ...(compoundInfo || {}),
            operator_id: operatorEmail || operatorId,
            status: status,
            deviation_reason: reason,
            config: {
                source_warehouse: opsSourceWarehouse,
                target_warehouse: status === 'Accepted' ? opsTargetWarehouse : opsScrapWarehouse,
                legacy_source_warehouse: legacySourceWarehouse,
                legacy_target_warehouse: legacyTargetWarehouse,
                operation: 'Compound Deviation',
            },
            compound_deviation_data: {
                posting_date: postingDate,
                scan_compound: compoundInfo.stock_id,
                item_code: compoundInfo.item_code,
                compound_ref: compoundInfo.compound_ref,
                batch_no: compoundInfo.batch_no,
                qty: compoundInfo.available_qty || compoundInfo.qty,
                stock_id: compoundInfo.stock_id,
                dc_receipt_id: compoundInfo.dc_receipt_id || '',
                operator_id: operatorId,
                operator_email: operatorEmail,
                operator_name: operatorName,
                deviation_reason: reason,
                approver_id: approverId,
                approver_email: approverEmail,
                approver_name: approverName,
                status: status,
                inspection_date: postingDate,
                inspection_time: postingTime,
                destination_warehouse: status === 'Accepted' ? opsTargetWarehouse : opsScrapWarehouse,
                allow_zero_valuation_rate: 1,
            },
            // ── Ops Quality Inspection record ──
            quality_inspection_data: {
                report_date: postingDate,
                report_time: postingTime,
                item_code: compoundInfo.item_code,
                batch_no: compoundInfo.batch_no,
                deviation_reason: reason,
                status,
            },
            // For stock entries triggered by TransactionEngine
            from_warehouse: opsSourceWarehouse,
            to_warehouse: status === 'Accepted' ? opsTargetWarehouse : opsScrapWarehouse,
            allow_zero_valuation_rate: 1,
        }
    }

    const handleSubmit = async (status: DeviationStatus) => {
        setError('')
        if (!operatorName) return setError('Scan a valid operator ID first')
        if (!compoundInfo) return setError('Scan a compound barcode first')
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
        setOperatorId(''); setOperatorName('')
        setBarcodeInput(''); setCompoundInfo(null)
        setReason('')
        setApproverId(''); setApproverName('')
        setPostingDate(format(new Date(), 'yyyy-MM-dd'))
        setPostingTime(format(new Date(), 'HH:mm'))
        setError(''); setIsSubmitting(false)
        setShowResultModal(false); setSubmissionResult(null)
        setSubmittedStatus(null)
    }

    // ─── Render ───────────────────────────────────────────────────────────────

    if (isLoading) {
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
    const sourceConfig = warehouses.find((w: any) => w.purpose === 'Source')
    const targetConfig = warehouses.find((w: any) => w.purpose === 'Target')
    const scrapConfig = warehouses.find((w: any) => w.purpose === 'Scrap')

    const opsSourceWarehouse = sourceConfig?.ops_warehouse || template.ops_default_source_warehouse || template.source_warehouse || ""
    const opsTargetWarehouse = targetConfig?.ops_warehouse || template.final_batch_target_warehouse || template.target_warehouse || ""
    const opsScrapWarehouse = scrapConfig?.ops_warehouse || ""

    const legacySourceWarehouse = sourceConfig?.legacy_warehouse || template.source_warehouse || ""
    const legacyTargetWarehouse = targetConfig?.legacy_warehouse || template.target_warehouse || ""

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

                    <div className="space-y-6 py-4">
                        {/* Summary */}
                        <div className="grid grid-cols-2 gap-4">
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Item</Label>
                                <div className="font-black text-sm truncate">{compoundInfo?.item_code}</div>
                                <div className="text-[10px] text-muted-foreground mt-1">{compoundInfo?.batch_no}</div>
                            </div>
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Evaluation</Label>
                                <div className="font-black mt-1 flex items-center gap-2">
                                    <Badge className={`${submittedStatus === 'Accepted' ? 'bg-green-600' : 'bg-red-600'}`}>{submittedStatus}</Badge>
                                    <span className="text-xs text-muted-foreground truncate italic">→ {submittedStatus === 'Accepted' ? opsTargetWarehouse : opsScrapWarehouse}</span>
                                </div>
                            </div>
                        </div>

                        {/* Per-target sync status */}
                        <div className="space-y-2">
                            <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold flex items-center gap-2">
                                <Search className="h-3 w-3" /> Sync Status
                            </Label>
                            {(submissionResult?.results || []).map((res: any, idx: number) => (
                                <div key={idx} className={`flex items-center justify-between p-3 rounded-xl border-2 ${res.status === 'Success' ? 'bg-green-50 border-green-200' : res.status === 'Processing' ? 'bg-orange-50 border-orange-200' : 'bg-red-50 border-red-200'}`}>
                                    <div className="flex items-center gap-3">
                                        <div className={`h-8 w-8 rounded-full flex items-center justify-center ${res.status === 'Success' ? 'bg-green-500/20' : 'bg-red-500/20'}`}>
                                            {res.target === 'Legacy' ? <Database className={`h-4 w-4 ${res.status === 'Success' ? 'text-green-600' : 'text-red-600'}`} /> : <Package className={`h-4 w-4 ${res.status === 'Success' ? 'text-green-600' : 'text-red-600'}`} />}
                                        </div>
                                        <div>
                                            <div className="text-xs font-black uppercase">{res.target} System</div>
                                            <div className="text-[10px] text-muted-foreground">{res.status === 'Processing' ? 'Syncing...' : res.status}</div>
                                        </div>
                                    </div>
                                    <Badge className={`font-bold ${res.status === 'Success' ? 'bg-green-600' : res.status === 'Processing' ? 'bg-orange-600 animate-pulse' : 'bg-red-600'}`}>{res.status}</Badge>
                                </div>
                            ))}
                        </div>
                    </div>

                    <DialogFooter>
                        <Button className="bg-green-600 hover:bg-green-700 font-bold uppercase tracking-wide px-8"
                            onClick={() => { setShowResultModal(false); onComplete?.(submissionResult) }}>
                            Confirm &amp; Continue
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            
            {isLoading && (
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
                    
                    <div className="flex items-center gap-3">
                        <div className="flex flex-col items-end gap-1">
                            <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1"><Calendar className="h-3 w-3" /> Posting Date</Label>
                            {isSystemManager || isAdministrator ? (
                                <Input 
                                    type="date" 
                                    value={postingDate} 
                                    onChange={(e) => setPostingDate(e.target.value)} 
                                    className="h-10 w-40 bg-slate-800 text-blue-400 border-slate-700 font-black text-xs rounded-lg focus:border-blue-500" 
                                />
                            ) : (
                                <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg">
                                    {format(new Date(`${postingDate}T00:00:00`), 'dd-MM-yyyy')}
                                </Badge>
                            )}
                        </div>
                        <div className="flex flex-col items-end gap-1">
                            <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1"><Clock className="h-3 w-3" /> Posting Time</Label>
                            {isSystemManager || isAdministrator ? (
                                <Input 
                                    type="time" 
                                    value={postingTime} 
                                    onChange={(e) => setPostingTime(e.target.value)} 
                                    className="h-10 w-28 bg-slate-800 text-blue-400 border-slate-700 font-black text-xs rounded-lg focus:border-blue-500" 
                                />
                            ) : (
                                <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg">
                                    {postingTime}
                                </Badge>
                            )}
                        </div>
                    </div>
                </div>

                <Separator className="bg-slate-800" />

                {/* Header row 2: Operator + Barcode */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Operator */}
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase tracking-widest text-slate-400 font-black flex items-center gap-1">
                            <User className="h-3 w-3" /> Operator
                        </Label>
                        <div className="flex flex-col sm:flex-row gap-2">
                            <div className="flex-1 flex gap-2">
                                <Input
                                    id="operator-input"
                                    placeholder="Scan Employee ID..."
                                    value={operatorId}
                                    onChange={e => setOperatorId(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleOperatorScan()}
                                    disabled={!!operatorName}
                                    className="h-12 font-bold bg-slate-800 border-slate-700 focus:border-blue-500 text-white placeholder:text-slate-500 rounded-xl shadow-none transition-all"
                                />
                                <Button 
                                    onClick={handleOperatorScan} 
                                    disabled={!!operatorName}
                                    className="h-12 w-12 bg-slate-800 hover:bg-slate-700 text-slate-400 border border-slate-700 rounded-xl transition-all"
                                >
                                    {operatorName ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Search className="h-5 w-5" />}
                                </Button>
                            </div>
                            {operatorName && (
                                <Badge className="h-12 px-4 text-sm font-bold bg-green-500 text-white border-0 rounded-xl flex items-center gap-2 shadow-green-100 shadow-lg shrink-0 max-w-[240px]">
                                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                                    <span className="truncate">{operatorName}</span>
                                </Badge>
                            )}
                        </div>
                    </div>

                    {/* Compound Barcode */}
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase tracking-widest text-slate-400 font-black flex items-center gap-1">
                            <FlaskConical className="h-3 w-3" /> Compound Barcode
                        </Label>
                        <div className="flex flex-col sm:flex-row gap-2">
                            <div className="flex-1 flex gap-2">
                                <Input
                                    id="barcode-input"
                                    placeholder="Scan barcode..."
                                    value={barcodeInput}
                                    onChange={e => setBarcodeInput(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleBarcodeScan()}
                                    disabled={!!compoundInfo || !operatorName}
                                    className="h-12 font-bold bg-slate-800 border-slate-700 focus:border-blue-500 text-white placeholder:text-slate-500 rounded-xl shadow-none transition-all"
                                />
                                <Button 
                                    onClick={handleBarcodeScan} 
                                    disabled={!!compoundInfo || !operatorName}
                                    className="h-12 w-12 bg-slate-800 hover:bg-slate-700 text-slate-400 border border-slate-700 rounded-xl transition-all"
                                >
                                    {compoundInfo ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Search className="h-5 w-5" />}
                                </Button>
                            </div>
                            {compoundInfo && (
                                <Badge className="h-12 px-4 text-sm font-bold bg-blue-600 text-white border-0 rounded-xl flex items-center gap-2 shadow-blue-100 shadow-lg shrink-0 max-w-[240px]">
                                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                                    <span className="truncate">{compoundInfo.batch_no}</span>
                                </Badge>
                            )}
                        </div>
                    </div>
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
            {!compoundInfo ? (
                <Card className="flex-1 border-dashed flex flex-col items-center justify-center p-12 text-center opacity-60">
                    <div className="h-max p-4 rounded-full bg-muted mb-4">
                        <AlertTriangle className="h-12 w-12 text-muted-foreground" />
                    </div>
                    <h3 className="text-xl font-semibold mb-2">Compound Deviation Entry</h3>
                    <p className="max-w-[300px] text-sm text-muted-foreground">
                        Scan your Employee ID then scan the compound barcode to raise a deviation.
                    </p>
                </Card>
            ) : (
                <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0 overflow-y-auto">

                    {/* ── Left col: Compound info + Reason ── */}
                    <div className="lg:col-span-7 space-y-4">
                        {/* Compound Details */}
                        <Card>
                            <CardHeader className="pb-3">
                                <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center gap-2">
                                    <FlaskConical className="h-4 w-4 text-primary" /> Compound Details
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="grid grid-cols-2 lg:grid-cols-3 gap-6 text-sm">
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Item Code</Label><div className="font-black mt-0.5 text-base">{compoundInfo.item_code}</div></div>
                                    <div className="lg:col-span-2"><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Batch No.</Label><div className="font-mono font-bold mt-0.5 text-base tracking-tight">{compoundInfo.batch_no}</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Qty</Label><div className="font-black mt-0.5 bg-muted/50 p-2 rounded-lg text-center">{compoundInfo.qty} Kg</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Warehouse</Label><div className="font-medium text-xs mt-0.5 truncate bg-muted/50 p-2 rounded-lg">{compoundInfo.warehouse}</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">DC Receipt</Label><div className="font-mono text-xs mt-0.5 bg-muted/50 p-2 rounded-lg truncate">{compoundInfo.dc_receipt_id || '—'}</div></div>
                                </div>
                            </CardContent>
                        </Card>

                        {/* Reason */}
                        <Card className="flex-1">
                            <CardHeader className="pb-3">
                                <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center gap-2">
                                    <AlertCircle className="h-4 w-4 text-primary" /> Reason for Deviation <span className="text-red-500">*</span>
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <Textarea
                                    id="reason-input"
                                    placeholder="Enter detailed reason for this deviation before Quality Manager approval..."
                                    value={reason}
                                    onChange={e => setReason(e.target.value)}
                                    rows={5}
                                    className="font-medium resize-none border-2 focus-visible:ring-primary text-base"
                                />
                                <p className="text-[10px] text-muted-foreground mt-1.5 flex justify-end">
                                    {reason.length}/500 characters
                                </p>
                            </CardContent>
                        </Card>
                    </div>

                    {/* ── Right col: Quality Manager Verification + Actions ── */}
                    <div className="lg:col-span-5 space-y-4">
                        <Card className="border-2 border-slate-200 bg-white/50 backdrop-blur-sm shadow-sm h-full flex flex-col rounded-xl overflow-hidden">
                            <CardHeader className="pb-3 bg-slate-50 border-b-2 border-slate-200">
                                <CardTitle className="text-sm font-black uppercase tracking-widest text-slate-900 flex items-center gap-2">
                                    <ShieldCheck className="h-4 w-4 text-blue-600" />
                                    Quality Manager Verification
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="pt-6 flex-1 flex flex-col space-y-6">
                                <div className="p-3 bg-blue-50 border-l-4 border-blue-600 rounded-r-lg">
                                    <p className="text-xs text-blue-800 font-bold leading-relaxed">
                                        A Quality Manager must review the reason and either accept or reject this deviation request.
                                    </p>
                                </div>

                                <div className="space-y-2">
                                    <Label className="text-[10px] uppercase tracking-widest text-slate-400 font-black flex items-center gap-1">
                                        <UserCheck className="h-3 w-3" /> Scan Quality Manager ID
                                    </Label>
                                    <div className="flex flex-col gap-2">
                                        <div className="flex gap-2">
                                            <Input
                                                id="approver-input"
                                                placeholder="Scan QM ID..."
                                                value={approverId}
                                                onChange={e => setApproverId(e.target.value)}
                                                onKeyDown={e => e.key === 'Enter' && handleApproverScan()}
                                                disabled={!!approverName}
                                                className="h-12 font-bold bg-white border-2 border-slate-200 focus:border-blue-500 text-slate-900 placeholder:text-slate-300 rounded-xl shadow-none transition-all"
                                            />
                                            <Button 
                                                onClick={handleApproverScan} 
                                                disabled={!!approverName}
                                                className="h-12 w-12 bg-white hover:bg-slate-50 text-slate-400 border-2 border-slate-200 rounded-xl transition-all"
                                            >
                                                {approverName ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Search className="h-5 w-5" />}
                                            </Button>
                                        </div>
                                        {approverName && (
                                            <Badge className="h-12 px-4 text-sm font-bold bg-green-500 text-white border-0 rounded-xl flex items-center gap-2 shadow-green-100 shadow-lg shrink-0 w-full overflow-hidden">
                                                <CheckCircle2 className="h-4 w-4 shrink-0" />
                                                <span className="truncate">{approverName}</span>
                                            </Badge>
                                        )}
                                    </div>
                                </div>

                                <div className="mt-auto space-y-3">
                                    <Button
                                        onClick={() => handleSubmit('Accepted')}
                                        disabled={isSubmitting || !compoundInfo || !operatorName || !approverName || !reason}
                                        className="w-full h-14 text-xs font-black uppercase tracking-widest bg-green-600 hover:bg-green-700 text-white shadow-xl flex gap-2"
                                    >
                                        <CheckCircle2 className="h-5 w-5" />
                                        Accept & Move to {opsTargetWarehouse || 'Store'}
                                    </Button>
                                    <Button
                                        onClick={() => handleSubmit('Rejected')}
                                        disabled={isSubmitting || !compoundInfo || !operatorName || !approverName || !reason}
                                        className="w-full h-14 text-xs font-black uppercase tracking-widest bg-red-600 hover:bg-red-700 text-white shadow-xl flex gap-2"
                                    >
                                        <XCircle className="h-5 w-5" />
                                        Reject & Move to {opsScrapWarehouse || 'Scrap'}
                                    </Button>

                                    <div className="pt-4 mt-4 border-t border-border/50">
                                        <Button
                                            onClick={handleReset}
                                            variant="ghost"
                                            disabled={isSubmitting}
                                            className="w-full h-10 font-bold uppercase tracking-wide text-muted-foreground hover:bg-muted"
                                        >
                                            Reset Entire Form
                                        </Button>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    </div>
                </div>
            )}
        </div>
    )
}
