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
    AlertCircle, Search, Package, Database, AlertTriangle, Trash2, ArrowRight,
} from 'lucide-react'
import { format } from 'date-fns'
import type { ProcessComponentProps } from '@/lib/processRegistry'

// ─── Types ────────────────────────────────────────────────────────────────────

type DeviationMode = 'BYPASS' | 'OVERRIDE' | 'SCRAP' | null

interface CompoundInfo {
    item_code: string
    compound_ref: string
    batch_no: string
    qty: number
    stock_id: string
    dc_receipt_id: string
    warehouse: string
}

// ─── Mode config ──────────────────────────────────────────────────────────────

const MODES: Array<{
    id: DeviationMode
    label: string
    description: string
    icon: React.ReactNode
    color: string
    requires_approver: boolean
    destination: string
}> = [
        {
            id: 'BYPASS',
            label: 'Bypass',
            description: 'Item used for production BEFORE inspection. Logs an exception report.',
            icon: <ArrowRight className="h-5 w-5" />,
            color: 'border-orange-400 bg-orange-50',
            requires_approver: true,
            destination: 'U3-Store',
        },
        {
            id: 'OVERRIDE',
            label: 'Override',
            description: 'Quality Inspection failed — batch approved for use with reason.',
            icon: <AlertTriangle className="h-5 w-5" />,
            color: 'border-yellow-400 bg-yellow-50',
            requires_approver: true,
            destination: 'U3-Store',
        },
        {
            id: 'SCRAP',
            label: 'Scrap',
            description: 'Batch rejected and scrapped. Transferred to Scrap warehouse.',
            icon: <Trash2 className="h-5 w-5" />,
            color: 'border-red-400 bg-red-50',
            requires_approver: false,
            destination: 'Scrap',
        },
    ]

// ─── Component ────────────────────────────────────────────────────────────────

export function CompoundDeviationEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {

    const postingDate = format(new Date(), 'yyyy-MM-dd')

    // ── State ─────────────────────────────────────────────────────────────────
    const [operatorId, setOperatorId] = useState('')
    const [operatorName, setOperatorName] = useState('')

    const [barcodeInput, setBarcodeInput] = useState('')
    const [compoundInfo, setCompoundInfo] = useState<CompoundInfo | null>(null)

    const [deviationMode, setDeviationMode] = useState<DeviationMode>(null)
    const [reason, setReason] = useState('')

    const [approverId, setApproverId] = useState('')
    const [approverName, setApproverName] = useState('')

    const [error, setError] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [showResultModal, setShowResultModal] = useState(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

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

    // ── Derived ───────────────────────────────────────────────────────────────
    const selectedModeConfig = MODES.find(m => m.id === deviationMode)
    const requiresApprover = selectedModeConfig?.requires_approver ?? false

    // ── Handlers ──────────────────────────────────────────────────────────────

    const handleOperatorScan = async () => {
        if (!operatorId.trim()) return
        setError('')
        try {
            const res = await validateOperator({ employee_id: operatorId, required_role: 'Lab Assistant' })
            const result = res?.message || res
            if (result?.status === 'Success') setOperatorName(result.employee_name || operatorId)
            else { setOperatorName(''); setError(result?.message || 'Operator not authorized') }
        } catch (e: any) { setError(e.message || String(e)) }
    }

    const handleBarcodeScan = async () => {
        if (!barcodeInput.trim()) return
        setError('')
        try {
            const res = await validateCompoundBarcode({ barcode: barcodeInput })
            const result = res?.message || res
            if (result?.status === 'Success') {
                setCompoundInfo(result)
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
            const res = await validateOperator({ employee_id: approverId, required_role: 'Quality Inspector' })
            const result = res?.message || res
            if (result?.status === 'Success') setApproverName(result.employee_name || approverId)
            else { setApproverName(''); setError(result?.message || 'Approver not authorized') }
        } catch (e: any) { setError(e.message || String(e)) }
    }

    const buildPayload = () => {
        if (!compoundInfo || !operatorName || !deviationMode || !reason) return null
        const referenceId = Date.now().toString()
        return {
            reference_id: referenceId,
            metadata: {
                process_type: 'COMPOUND_DEVIATION',
                process_code: processCode,
                entry_role: 'Lab Assistant',
            },
            config: {
                source_warehouse: compoundInfo.warehouse,
                operation: 'Compound Deviation',
            },
            compound_deviation_data: {
                posting_date: postingDate,
                scan_compound: compoundInfo.stock_id,
                item_code: compoundInfo.item_code,
                compound_ref: compoundInfo.compound_ref,
                batch_no: compoundInfo.batch_no,
                qty: compoundInfo.qty,
                stock_id: compoundInfo.stock_id,
                dc_receipt_id: compoundInfo.dc_receipt_id,
                operator_id: operatorId,
                operator_name: operatorName,
                deviation_mode: deviationMode,
                deviation_reason: reason,
                approver_id: requiresApprover ? approverId : '',
                approver_name: requiresApprover ? approverName : '',
                status: deviationMode === 'SCRAP' ? 'Scrapped' : 'Approved',
                destination_warehouse: deviationMode === 'SCRAP' ? 'Scrap - SPP INDIA' : 'U3-Store - SPP INDIA',
            },
        }
    }

    const handleSubmit = async () => {
        setError('')
        if (!operatorName) return setError('Scan a valid operator ID first')
        if (!compoundInfo) return setError('Scan a compound barcode first')
        if (!deviationMode) return setError('Select a deviation mode')
        if (!reason.trim()) return setError('Enter a reason for the deviation')
        if (requiresApprover && !approverName) return setError('Approver scan required for this deviation mode')

        const payload = buildPayload()
        if (!payload) return setError('Failed to build payload')

        setIsSubmitting(true)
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
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleReset = () => {
        setOperatorId(''); setOperatorName('')
        setBarcodeInput(''); setCompoundInfo(null)
        setDeviationMode(null); setReason('')
        setApproverId(''); setApproverName('')
        setError(''); setIsSubmitting(false)
        setShowResultModal(false); setSubmissionResult(null)
    }

    // ─── Render ───────────────────────────────────────────────────────────────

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
                                    {submissionResult?.status === 'Success' ? 'Deviation Recorded' :
                                        submissionResult?.status === 'Processing' ? 'Synchronizing Systems...' :
                                            submissionResult?.status === 'Partial Success' ? 'Partial Sync Success' : 'Submission Failed'}
                                </DialogTitle>
                                <DialogDescription>Reference ID: <span className="font-mono font-bold text-primary">{submissionResult?.reference_id}</span></DialogDescription>
                            </div>
                        </div>
                    </DialogHeader>

                    <div className="space-y-6 py-4">
                        {/* Summary */}
                        <div className="grid grid-cols-3 gap-4">
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Item</Label>
                                <div className="font-black text-sm truncate">{compoundInfo?.item_code}</div>
                                <div className="text-[10px] text-muted-foreground mt-1">{compoundInfo?.batch_no}</div>
                            </div>
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Mode</Label>
                                <Badge className={`mt-1 font-black ${deviationMode === 'SCRAP' ? 'bg-red-600' : deviationMode === 'OVERRIDE' ? 'bg-yellow-600' : 'bg-orange-600'}`}>{deviationMode}</Badge>
                            </div>
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Destination</Label>
                                <div className="font-black text-sm">{selectedModeConfig?.destination}</div>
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
            <header className="p-4 rounded-xl border-2 border-secondary bg-primary shadow-xl space-y-3">
                <div className="grid grid-cols-12 gap-4 items-end">
                    <div className="col-span-8 space-y-1">
                        <div className="flex items-center gap-2">
                            <AlertTriangle className="h-5 w-5 text-white" />
                            <span className="text-lg font-black uppercase tracking-tighter text-white">Compound Deviation</span>
                        </div>
                        <div className="text-xs text-white/60 font-medium uppercase tracking-widest">
                            Bypass / Override / Scrap Entry
                        </div>
                    </div>
                    <div className="col-span-4 flex flex-col items-end space-y-1.5">
                        <Label className="text-sm uppercase tracking-widest text-white font-bold flex items-center gap-1">
                            <Calendar className="h-3 w-3" /> Posting Date
                        </Label>
                        <Badge className="h-9 px-4 text-sm font-black bg-white text-primary shadow-xl border-0 rounded-lg">
                            {postingDate}
                        </Badge>
                    </div>
                </div>

                <Separator className="bg-white/20" />

                {/* Header row 2: Operator + Barcode */}
                <div className="grid grid-cols-12 gap-4 items-end">
                    {/* Operator */}
                    <div className="col-span-5 space-y-1.5">
                        <Label className="text-sm uppercase tracking-widest text-white font-bold flex items-center gap-1">
                            <User className="h-3 w-3" /> Operator
                        </Label>
                        <div className="flex gap-2">
                            <Input
                                id="operator-input"
                                placeholder="Scan Employee ID..."
                                value={operatorId}
                                onChange={e => setOperatorId(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && handleOperatorScan()}
                                disabled={!!operatorName}
                                className="h-10 font-bold bg-white border-2 border-primary/40 text-slate-900 placeholder:text-gray-400 rounded-none shadow-none"
                            />
                            <Button onClick={handleOperatorScan} disabled={!!operatorName}
                                className="h-10 px-4 bg-white/20 hover:bg-white/30 text-white border-0 rounded-lg">
                                {operatorName ? <CheckCircle2 className="h-5 w-5" /> : <Search className="h-5 w-5" />}
                            </Button>
                        </div>
                    </div>
                    <div className="col-span-2 flex items-end pb-0.5">
                        {operatorName && <Badge className="h-9 px-3 text-sm font-bold bg-green-500 text-white border-0">✓ {operatorName}</Badge>}
                    </div>

                    {/* Compound barcode */}
                    <div className="col-span-5 space-y-1.5">
                        <Label className="text-sm uppercase tracking-widest text-white font-bold flex items-center gap-1">
                            <FlaskConical className="h-3 w-3" /> Compound Barcode
                        </Label>
                        <div className="flex gap-2">
                            <Input
                                id="barcode-input"
                                placeholder="Scan barcode..."
                                value={barcodeInput}
                                onChange={e => setBarcodeInput(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && handleBarcodeScan()}
                                disabled={!!compoundInfo || !operatorName}
                                className="h-10 font-bold bg-white border-2 border-primary/40 text-slate-900 placeholder:text-gray-400 rounded-none shadow-none"
                            />
                            <Button onClick={handleBarcodeScan} disabled={!!compoundInfo || !operatorName}
                                className="h-10 px-4 bg-white/20 hover:bg-white/30 text-white border-0 rounded-lg">
                                {compoundInfo ? <CheckCircle2 className="h-5 w-5" /> : <Search className="h-5 w-5" />}
                            </Button>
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

                    {/* ── Left: Compound info + Mode selector ── */}
                    <div className="lg:col-span-6 space-y-4">

                        {/* Compound Details */}
                        <Card>
                            <CardHeader className="pb-3">
                                <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center gap-2">
                                    <FlaskConical className="h-4 w-4 text-primary" /> Compound Details
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="grid grid-cols-2 gap-4 text-sm">
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Item Code</Label><div className="font-black mt-0.5">{compoundInfo.item_code}</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Batch No.</Label><div className="font-mono font-bold mt-0.5">{compoundInfo.batch_no}</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Qty</Label><div className="font-black mt-0.5">{compoundInfo.qty} Kg</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Warehouse</Label><div className="font-medium text-xs mt-0.5 truncate">{compoundInfo.warehouse}</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">DC Receipt</Label><div className="font-mono text-xs mt-0.5">{compoundInfo.dc_receipt_id || '—'}</div></div>
                                </div>
                            </CardContent>
                        </Card>

                        {/* Deviation Mode selector */}
                        <Card>
                            <CardHeader className="pb-3">
                                <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center gap-2">
                                    <AlertTriangle className="h-4 w-4 text-primary" /> Deviation Mode <span className="text-red-500">*</span>
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-2">
                                {MODES.map(mode => (
                                    <button
                                        key={mode.id}
                                        id={`mode-${mode.id}`}
                                        type="button"
                                        onClick={() => { setDeviationMode(mode.id); setApproverId(''); setApproverName('') }}
                                        className={`w-full text-left p-4 rounded-lg border-2 transition-all ${deviationMode === mode.id
                                            ? mode.color + ' ring-2 ring-offset-1 ring-primary'
                                            : 'border-border hover:border-primary/40 bg-card'}`}
                                    >
                                        <div className="flex items-center gap-3">
                                            <div className={`flex-shrink-0 ${deviationMode === mode.id ? 'text-primary' : 'text-muted-foreground'}`}>
                                                {mode.icon}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="font-black text-sm flex items-center gap-2">
                                                    {mode.label}
                                                    <Badge variant="outline" className="text-[9px] font-bold">→ {mode.destination}</Badge>
                                                </div>
                                                <div className="text-xs text-muted-foreground mt-0.5 leading-tight">{mode.description}</div>
                                            </div>
                                            {deviationMode === mode.id && <CheckCircle2 className="h-5 w-5 text-primary flex-shrink-0" />}
                                        </div>
                                    </button>
                                ))}
                            </CardContent>
                        </Card>
                    </div>

                    {/* ── Right: Reason + Approver + Submit ── */}
                    <div className="lg:col-span-6 space-y-4">

                        {/* Reason */}
                        <Card>
                            <CardHeader className="pb-3">
                                <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center gap-2">
                                    <AlertCircle className="h-4 w-4 text-primary" /> Reason <span className="text-red-500">*</span>
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <Textarea
                                    id="reason-input"
                                    placeholder="Enter detailed reason for this deviation..."
                                    value={reason}
                                    onChange={e => setReason(e.target.value)}
                                    rows={4}
                                    className="font-medium resize-none"
                                />
                                <p className="text-[10px] text-muted-foreground mt-1.5">
                                    {reason.length}/500 characters
                                </p>
                            </CardContent>
                        </Card>

                        {/* Approver (BYPASS or OVERRIDE only) */}
                        {requiresApprover && (
                            <Card className="border-orange-200 bg-orange-50/20">
                                <CardHeader className="pb-3">
                                    <CardTitle className="text-sm font-black uppercase tracking-widest text-orange-700 flex items-center gap-2">
                                        <User className="h-4 w-4" />
                                        {deviationMode === 'BYPASS' ? 'Management Approver' : 'Quality Inspector Approval'}
                                    </CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <p className="text-xs text-orange-700 font-semibold mb-3">
                                        {deviationMode === 'BYPASS'
                                            ? 'A management approver must authorise bypassing inspection.'
                                            : 'A Quality Inspector must sign off on this override.'}
                                    </p>
                                    <div className="flex gap-2">
                                        <Input
                                            id="approver-input"
                                            placeholder="Scan Approver Employee ID..."
                                            value={approverId}
                                            onChange={e => setApproverId(e.target.value)}
                                            onKeyDown={e => e.key === 'Enter' && handleApproverScan()}
                                            disabled={!!approverName}
                                            className="h-10 font-bold"
                                        />
                                        <Button onClick={handleApproverScan} disabled={!!approverName}
                                            variant="outline" className="h-10 px-4">
                                            {approverName ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Search className="h-5 w-5" />}
                                        </Button>
                                    </div>
                                    {approverName && (
                                        <Badge className="mt-2 bg-green-600 text-white font-bold">✓ {approverName}</Badge>
                                    )}
                                </CardContent>
                            </Card>
                        )}

                        {/* Destination preview */}
                        {deviationMode && (
                            <div className={`p-4 rounded-lg border-2 ${deviationMode === 'SCRAP' ? 'border-red-300 bg-red-50/30' : 'border-green-300 bg-green-50/30'}`}>
                                <Label className="text-[10px] uppercase tracking-widest font-bold text-muted-foreground">Material Movement Preview</Label>
                                <div className="mt-2 flex items-center gap-2 text-sm font-bold">
                                    <span className="text-muted-foreground">Compound Inspection WH</span>
                                    <ArrowRight className="h-4 w-4 text-primary" />
                                    <span className={deviationMode === 'SCRAP' ? 'text-red-700' : 'text-green-700'}>
                                        {deviationMode === 'SCRAP' ? 'Scrap - SPP INDIA' : 'U3-Store - SPP INDIA'}
                                    </span>
                                </div>
                                <div className="text-xs text-muted-foreground mt-1">{compoundInfo.qty} Kg of {compoundInfo.item_code}</div>
                            </div>
                        )}

                        {/* Action buttons */}
                        <div className="flex flex-col gap-2">
                            <Button
                                id="submit-button"
                                onClick={handleSubmit}
                                disabled={isSubmitting || !compoundInfo || !operatorName}
                                className="w-full h-12 text-base font-black uppercase tracking-wide bg-primary hover:bg-primary/90"
                            >
                                {isSubmitting ? 'Processing...' : 'Submit Deviation'}
                            </Button>
                            <Button
                                id="reset-button"
                                onClick={handleReset}
                                variant="outline"
                                disabled={isSubmitting}
                                className="w-full h-10 font-bold uppercase tracking-wide text-muted-foreground"
                            >
                                Reset Form
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
