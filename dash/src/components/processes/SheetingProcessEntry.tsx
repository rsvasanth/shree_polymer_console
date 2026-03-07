import { useState, useEffect } from 'react'
import { useFrappePostCall, useFrappeAuth } from 'frappe-react-sdk'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Separator } from '@/components/ui/separator'
import {
    Dialog, DialogContent, DialogHeader, DialogTitle,
    DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
    Calendar, User, FlaskConical, Weight, CheckCircle2,
    AlertCircle, Search, Package, Database, Clock, AlertTriangle,
} from 'lucide-react'
import { format } from 'date-fns'
import type { ProcessComponentProps } from '@/lib/processRegistry'

// ─── Types ────────────────────────────────────────────────────────────────────

interface QCReading {
    specification: string
    observed: string
    min_value: number
    max_value: number
    unit: string
    legacy_key: string   // e.g. 'hardness_observed'
    oor_key: string      // e.g. 'no_enough_hardness'
    min_key: string      // e.g. 'min_hardness'
    max_key: string      // e.g. 'max_hardness'
}

interface CompoundInfo {
    item_code: string
    compound_ref: string
    batch_no: string
    qty: number
    stock_id: string
    dc_receipt_id: string
    warehouse: string
    qc_template: string
    min_hardness: number; max_hardness: number
    sg_min: number; sg_max: number
    ts2_min: number; ts2_max: number
    tc_90_min: number; tc_90_max: number
    parameters: Array<{ specification: string; min_value: number; max_value: number; unit: string }>
}

// ─── QC Out-of-range helper ───────────────────────────────────────────────────

function isOOR(observed: string, min: number, max: number): boolean {
    const v = parseFloat(observed)
    if (isNaN(v) || observed === '') return false
    return v < min || v > max
}

// ─── Component ────────────────────────────────────────────────────────────────

export function SheetingProcessEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {

    const { template, isLoading, getStepValidations } = useProcessTemplate(processCode)
    const postingDate = format(new Date(), 'yyyy-MM-dd')
    const { currentUser } = useFrappeAuth()

    // ── Form state ────────────────────────────────────────────────────────────
    const [operatorId, setOperatorId] = useState('')
    const [operatorName, setOperatorName] = useState('')

    const [barcodeInput, setBarcodeInput] = useState('')
    const [compoundInfo, setCompoundInfo] = useState<CompoundInfo | null>(null)

    

    const [sampleWeight, setSampleWeight] = useState('')
    const [cavityNo, setCavityNo] = useState('')

    const [noEnoughAging, setNoEnoughAging] = useState(false)
    const [agingChecked, setAgingChecked] = useState(false)

    const [approverId, setApproverId] = useState('')
    const [approverName, setApproverName] = useState('')

    // QC readings — built dynamically from compoundInfo.parameters
    const [readings, setReadings] = useState<QCReading[]>([])

    const [qualityApproverId, setQualityApproverId] = useState('')
    const [qualityApproverName, setQualityApproverName] = useState('')

    //sheeting
    const [sheetingQty, setSheetingQty] = useState("")
    const [clipInput, setClipInput] = useState("")
    const [clips, setClips] = useState<string[]>([])

    // UI state
    const [error, setError] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [showResultModal, setShowResultModal] = useState(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    // ── API hooks (same pattern as MixingProcessEntry) ────────────────────────
    const { call: validateOperator } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_operator_role'
    )
    const { call: validateCompoundBarcode } = useFrappePostCall(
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
    const { call: validateSheetingBarcode } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.validate_sheeting_barcode"
    )
    const { call: validateSheetingClip } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.validate_sheeting_clip"
    )

    // ── Derived values ────────────────────────────────────────────────────────
    const transferQty = compoundInfo
        ? Math.max(0, compoundInfo.qty - (parseFloat(sampleWeight) || 0))
        : 0

    const anyOOR = readings.some(r => isOOR(r.observed, r.min_value, r.max_value))
    const needsQualityApprover = anyOOR

    const status: 'Accepted' | 'Rejected' | '' = readings.length > 0 && readings.every(r => r.observed !== '')
        ? (anyOOR && !qualityApproverName ? '' : anyOOR ? 'Rejected' : 'Accepted')
        : ''

    // ── Event handlers ────────────────────────────────────────────────────────

    const handleOperatorScan = async () => {
        if (!operatorId.trim()) return
        setError('')
        try {
            const res = await validateOperator({ employee_id: operatorId, required_role: 'Mixing Operator' })
            const result = res?.message || res
            if (result?.status === 'Success') {
                setOperatorName(result.employee_name || operatorId)
            } else {
                setOperatorName('')
                setError(result?.message || `Mixing Operator ${operatorId} not authorized`)
            }
        } catch (e: any) { setError(e.message || String(e)) }
    }

    const handleBarcodeScan = async () => {

        if (!barcodeInput.trim()) return

        setError("")

        try {

            const res = await validateSheetingBarcode({
                barcode: barcodeInput
            })

            const result = res?.message || res

            if (result?.status === "Success" && result.compound) {

                const compound = result.compound

                setCompoundInfo(compound)

                setBarcodeInput("")

            } else {

                setError(result?.message || "Invalid barcode")

            }

        } catch (e: any) {

            setError(e.message || String(e))

        }

    }

    const validateSheetingQty = () => {

        if (!compoundInfo) return true

        const batchQty = compoundInfo.qty
        const enteredQty = parseFloat(sheetingQty)

        if (enteredQty > batchQty) {
            setError(`Sheeting quantity cannot exceed batch quantity (${batchQty} Kg)`)
            return false
        }

        setError('')
        return true
    }

    const handleClipScan = async () => {

        if (!clipInput.trim()) return

        if (!compoundInfo) {
            setError("Please scan compound barcode first")
            return
        }

        try {

            const res = await validateSheetingClip({
                clip_barcode: clipInput,
                item_code: compoundInfo.item_code
            })

            const result = res?.message || res

            if (result?.status === "Success") {

                // prevent duplicate clip
                if (clips.includes(clipInput)) {
                    setError("Clip already scanned")
                    return
                }

                setClips(prev => [...prev, clipInput])
                setClipInput('')
                setError('')

            } else {
                setError(result?.message || "Invalid clip")
            }

        } catch (e:any) {
            setError(e.message || String(e))
        }
    }
    const handleCheckAging = async (compoundRef: string) => {
        try {
            const res = await checkAging({ compound_ref: compoundRef })
            const result = res?.message || res
            setNoEnoughAging(result?.no_enough_aging === 1 || result?.no_enough_aging === true)
            setAgingChecked(true)
        } catch { setAgingChecked(true) }
    }

    const handleApproverScan = async () => {
        if (!approverId.trim()) return
        setError('')
        try {
            const res = await validateOperator({ employee_id: approverId, required_role: 'Lab Assistant' })
            const result = res?.message || res
            if (result?.status === 'Success') setApproverName(result.employee_name || approverId)
            else { setApproverName(''); setError(result?.message || 'Approver not authorized') }
        } catch (e: any) { setError(e.message || String(e)) }
    }

    const handleQualityApproverScan = async () => {
        if (!qualityApproverId.trim()) return
        setError('')
        try {
            const res = await validateOperator({ employee_id: qualityApproverId, required_role: 'Quality Inspector' })
            const result = res?.message || res
            if (result?.status === 'Success') setQualityApproverName(result.employee_name || qualityApproverId)
            else { setQualityApproverName(''); setError(result?.message || 'Quality approver not authorized') }
        } catch (e: any) { setError(e.message || String(e)) }
    }

    const updateReading = (idx: number, value: string) => {
        setReadings(prev => prev.map((r, i) => i === idx ? { ...r, observed: value } : r))
    }

    const buildPayload = () => {

        if (!compoundInfo || !operatorName) return null

        const referenceId = Date.now().toString()

        return {
            reference_id: referenceId,

            metadata: {
            process_type: "SHEETING_PROCESS",
            process_code: processCode,
            entry_role: "Mixing Operator"
            },

            config: {
            source_warehouse: compoundInfo.warehouse,
            operation: "Sheeting Process"
            },

            // ── Context keys for TransactionEngine ──
            item_code: compoundInfo.item_code,
            batch_no: compoundInfo.batch_no,
            transfer_qty: parseFloat(sheetingQty),
            sheeting_clips: clips,

            from_warehouse: compoundInfo.warehouse,
            to_warehouse: "Sheeting Warehouse - SPP INDIA",

            operator_id: operatorId,
            operator_name: operatorName,

            run_as: currentUser as string,

            // ── Stock Entry creation ──
            stock_entry_data: {
            posting_date: postingDate,
            purpose: "Material Transfer",

            items: [
                {
                item_code: compoundInfo.item_code,
                qty: parseFloat(sheetingQty),
                batch_no: compoundInfo.batch_no,
                s_warehouse: compoundInfo.warehouse,
                t_warehouse: "Sheeting Warehouse - SPP INDIA"
                //sheeting_clips: clips,
                }
            ]
            }
        }
    }

    // ── Submit (same concurrent Promise.all pattern as MixingProcessEntry) ────

    const handleSubmit = async () => {
        setError('')
        // Validate required fields
        if (!operatorName) return setError('Please scan a valid Mixing Operator ID first')
        if (!compoundInfo) return setError('Please scan a compound barcode first')
        if (!operatorName)
    return setError('Please scan a valid Operator ID first')

        if (!compoundInfo)
            return setError('Please scan a compound barcode first')

        if (!sheetingQty || parseFloat(sheetingQty) <= 0)
            return setError('Please enter a valid Sheeting Quantity')

        if (parseFloat(sheetingQty) > compoundInfo.qty)
            return setError(`Sheeting quantity cannot exceed batch quantity (${compoundInfo.qty} Kg)`)
        const payload = buildPayload()
        if (!payload) return setError('Failed to build payload — please check all fields')

        setIsSubmitting(true)
        try {
            // 1. Initialize — creates Pending logs
            const initRes = await initializeSubmission({ payload })
            const initResult = initRes?.message || initRes
            if (initResult?.status !== 'Success')
                throw new Error(initResult?.message || 'Failed to initialize submission')

            const { target_logs, reference_id } = initResult

            // Show modal immediately with Pending state
            setSubmissionResult({
                status: 'Processing',
                reference_id,
                results: target_logs.map((tl: any) => ({ target: tl.target, status: 'Pending' })),
            })
            setShowResultModal(true)

            // 2. Execute each target concurrently — update UI as each completes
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

            // 3. Finalize overall status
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

    // ── Reset ─────────────────────────────────────────────────────────────────

    const handleReset = () => {

        setOperatorId('')
        setOperatorName('')

        setBarcodeInput('')
        setCompoundInfo(null)

        setSheetingQty('')

        setError('')
        setIsSubmitting(false)
        setShowResultModal(false)
        setSubmissionResult(null)
    }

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

    // ─── Render ────────────────────────────────────────────────────────────────

    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative">

            {/* ── Submission Result Modal (same design as MixingProcessEntry) ── */}
            <Dialog open={showResultModal} onOpenChange={(open) => { if (!open) { setShowResultModal(false); onComplete?.(submissionResult) } }}>
                <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <div className="flex items-center gap-3 mb-2">
                            <div className={`h-10 w-10 rounded-full flex items-center justify-center ${submissionResult?.status === 'Failed' ? 'bg-orange-500/10' : 'bg-green-500/10'}`}>
                                {submissionResult?.status === 'Failed'
                                    ? <AlertCircle className="h-6 w-6 text-orange-600" />
                                    : <CheckCircle2 className="h-6 w-6 text-green-600" />}
                            </div>
                            <div>
                                <DialogTitle className="text-xl font-bold">
                                    {submissionResult?.status === 'Success' ? 'Inspection Recorded' :
                                        submissionResult?.status === 'Processing' ? 'Synchronizing Systems...' :
                                            submissionResult?.status === 'Partial Success' ? 'Partial Sync Success' : 'Submission Failed'}
                                </DialogTitle>
                                <DialogDescription>
                                    Reference ID: <span className="font-mono font-bold text-primary">{submissionResult?.reference_id}</span>
                                </DialogDescription>
                            </div>
                        </div>
                    </DialogHeader>

                    <div className="space-y-6 py-4">
                        {/* Summary grid */}
                        <div className="grid grid-cols-3 gap-4">
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Item</Label>
                                <div className="font-black text-sm truncate">{compoundInfo?.item_code}</div>
                                <div className="text-[10px] text-muted-foreground mt-1">{compoundInfo?.batch_no}</div>
                            </div>
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Sample Wt.</Label>
                                <div className="text-2xl font-black">{sampleWeight}<span className="text-sm font-bold text-muted-foreground ml-1">g</span></div>
                            </div>
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Result</Label>
                                <Badge className={`text-sm font-black ${status === 'Accepted' ? 'bg-green-600' : 'bg-red-600'}`}>{status || '–'}</Badge>
                                {status === 'Accepted' && <div className="text-[10px] text-muted-foreground mt-1">→ U3-Store</div>}
                            </div>
                        </div>

                        {/* Per-target sync status */}
                        <div className="space-y-2">
                            <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold flex items-center gap-2">
                                <Search className="h-3 w-3" /> Sync Status by Target System
                            </Label>
                            {(submissionResult?.results || []).map((res: any, idx: number) => (
                                <div key={idx} className={`flex items-center justify-between p-3 rounded-xl border-2 ${res.status === 'Success' ? 'bg-green-50 border-green-200' : res.status === 'Pending' ? 'bg-blue-50 border-blue-200' : res.status === 'Processing' ? 'bg-orange-50 border-orange-200' : 'bg-red-50 border-red-200'}`}>
                                    <div className="flex items-center gap-3">
                                        <div className={`h-8 w-8 rounded-full flex items-center justify-center ${res.status === 'Success' ? 'bg-green-500/20' : res.status === 'Processing' ? 'bg-orange-500/20' : 'bg-red-500/20'}`}>
                                            {res.target === 'Legacy' ? <Database className={`h-4 w-4 ${res.status === 'Success' ? 'text-green-600' : 'text-red-600'}`} /> : <Package className={`h-4 w-4 ${res.status === 'Success' ? 'text-green-600' : 'text-red-600'}`} />}
                                        </div>
                                        <div>
                                            <div className="text-xs font-black uppercase tracking-tight">{res.target} System</div>
                                            <div className="text-[10px] text-muted-foreground">{res.status === 'Processing' ? 'Syncing now...' : res.status === 'Pending' ? 'In queue' : res.status}</div>
                                        </div>
                                    </div>
                                    <Badge className={`font-bold ${res.status === 'Success' ? 'bg-green-600' : res.status === 'Processing' ? 'bg-orange-600 animate-pulse' : res.status === 'Pending' ? 'bg-blue-600' : 'bg-red-600'}`}>{res.status}</Badge>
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
                            <FlaskConical className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-6 w-6 text-primary animate-pulse" />
                        </div>
                        <div className="text-center space-y-2">
                            <h3 className="text-lg font-bold tracking-tight">Recording Inspection</h3>
                            <p className="text-sm text-muted-foreground max-w-[200px]">Syncing with Legacy and Ops ERP...</p>
                        </div>
                    </div>
                </div>
            )}

            {/* ── Industrial Header — identical style to MixingProcessEntry ── */}
            <header className="p-4 rounded-xl border-2 border-secondary bg-primary shadow-xl space-y-3">
                {/* Row 1: Title, Date */}
                <div className="grid grid-cols-12 gap-4 items-end">
                    <div className="col-span-8 space-y-1">
                        <div className="flex items-center gap-2">
                            <FlaskConical className="h-5 w-5 text-white" />
                            <span className="text-lg font-black uppercase tracking-tighter text-white">Sheeting Process</span>
                        </div>
                        <div className="text-xs text-white/60 font-medium uppercase tracking-widest">
                            SHEETING STATION
                        </div>
                    </div>
                    <div className="col-span-4 space-y-1.5 flex flex-col items-end">
                        <Label className="text-sm uppercase tracking-widest text-white font-bold flex items-center gap-1">
                            <Calendar className="h-3 w-3" /> Posting Date
                        </Label>
                        <Badge className="h-9 px-4 text-sm font-black bg-white text-primary shadow-xl border-0 rounded-lg">
                            {postingDate}
                        </Badge>
                    </div>
                </div>

                <Separator className="bg-white/20" />

                {/* Row 2: Operator scan */}
                <div className="grid grid-cols-12 gap-4 items-end">
                    <div className="col-span-5 space-y-1.5">
                        <Label className="text-sm uppercase tracking-widest text-white font-bold flex items-center gap-1">
                            <User className="h-3 w-3" /> OPERATOR
                        </Label>
                        <div className="flex gap-2">
                            <Input
                                id="operator-input"
                                placeholder="SCAN EMPLOYEE ID..."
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
                    <div className="col-span-3 flex items-end pb-0.5">
                        {operatorName && (
                            <Badge className="h-9 px-3 text-sm font-bold bg-green-500 text-white border-0">
                                ✓ {operatorName}
                            </Badge>
                        )}
                    </div>

                    {/* Compound barcode */}
                    <div className="col-span-4 space-y-1.5">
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
                    

                    <div className="col-span-2 space-y-1.5">
                        <Label className="text-sm uppercase tracking-widest text-white font-bold">
                            Scan Clip
                        </Label>

                        <Input
                            placeholder="Scan clip barcode..."
                            value={clipInput}
                            onChange={(e) => setClipInput(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleClipScan()}
                            disabled={!sheetingQty}
                            className="h-10 font-bold"
                        />
                        {clips.length > 0 && (
                            <div className="flex flex-wrap gap-2 mt-2">

                            {clips.map((clip, index) => (
                            <Badge key={index} className="bg-green-600 text-white">
                            {clip}
                            </Badge>
                            ))}

                            </div>
                        )}
                        <div className="mt-3 space-y-1">
                            {clips.map((clip, index) => (
                                <div key={index} className="text-sm font-mono bg-muted px-2 py-1 rounded">
                                {clip}
                                </div>
                            ))}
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
                        <FlaskConical className="h-12 w-12 text-muted-foreground" />
                    </div>
                    <h3 className="text-xl font-semibold mb-2">READY FOR SHEETING PROCESS</h3>
                    <p className="max-w-[300px] text-sm text-muted-foreground">
                        Scan employee ID then scan the batch barcode to begin sheeting process.
                    </p>
                </Card>
            ) : (
                <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0 overflow-y-auto">

                    {/* ── Left column ── */}
                    <div className="lg:col-span-7 space-y-4">

                        {/* Compound details */}
                        <Card>
                            <CardHeader className="pb-3">
                                <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center gap-2">
                                    <FlaskConical className="h-4 w-4 text-primary" />
                                    Compound Details
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="grid grid-cols-2 gap-4 text-sm">
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Item Code</Label><div className="font-black mt-0.5">{compoundInfo.item_code}</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Batch No.</Label><div className="font-mono font-bold mt-0.5">{compoundInfo.batch_no}</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Batch Qty</Label><div className="font-black mt-0.5">{compoundInfo.qty} Kg</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Warehouse</Label><div className="font-medium text-xs mt-0.5 truncate">{compoundInfo.warehouse}</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">DC Receipt</Label><div className="font-mono text-xs mt-0.5">{compoundInfo.dc_receipt_id || '—'}</div></div>
                                    
                                </div>

                                {/* Aging alert */}
                                {agingChecked && noEnoughAging && (
                                    <Alert className="mt-4 bg-orange-50 border-l-4 border-orange-500">
                                        <AlertTriangle className="h-4 w-4 text-orange-600" />
                                        <AlertDescription className="text-orange-900 text-xs font-bold ml-2">
                                            Aging insufficient — Maturation Approver required
                                        </AlertDescription>
                                    </Alert>
                                )}
                            </CardContent>
                        </Card>

                                        <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center gap-2">
                            <Weight className="h-4 w-4 text-primary" />
                            Sheeting Details
                        </CardTitle>
                    </CardHeader>

                    <CardContent>
                        <div className="space-y-2">
                            <Label className="text-[10px] uppercase tracking-widest font-bold text-muted-foreground">
                                Sheeting Quantity <span className="text-red-500">*</span>
                            </Label>

                            <Input
                                type="number"
                                placeholder="Enter sheeting quantity"
                                value={sheetingQty}
                                onChange={(e) => setSheetingQty(e.target.value)}

                                onWheel={(e) => (e.target as HTMLInputElement).blur()}

                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {

                                    const enteredQty = parseFloat(sheetingQty)

                                    if (!compoundInfo) return

                                    if (enteredQty > compoundInfo.qty) {
                                        setError(`Sheeting quantity cannot exceed batch quantity (${compoundInfo.qty} Kg)`)
                                        return
                                    }

                                    if (enteredQty <= 0) {
                                        setError("Sheeting quantity must be greater than 0")
                                        return
                                    }

                                    setError('')
                                    }
                                }}

                                className="h-10 font-bold no-spinner"
                            />
                            {error && (
                                <p className="text-red-500 text-xs mt-1">{error}</p>
                            )}
                        </div>
                        <Button
                                onClick={handleSubmit}
                                className="w-full h-11 font-bold bg-primary text-white mt-4"
                            >
                                SAVE & SUBMIT
                        </Button>
                        
                    </CardContent>
                </Card>

                        
                        
                    </div>

                    {/* ── Right column: QC Readings + Actions */}
                    <div className="lg:col-span-5 space-y-4">

                        
                        
                        {/* Quality Approver (conditional — only if any reading OOR) */}
                        {needsQualityApprover && (
                            <Card className="border-red-200 bg-red-50/20">
                                <CardHeader className="pb-3">
                                    <CardTitle className="text-sm font-black uppercase tracking-widest text-red-700 flex items-center gap-2">
                                        <AlertCircle className="h-4 w-4" />
                                        Quality Approver Required
                                    </CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <p className="text-xs text-red-700 font-semibold mb-3">
                                        One or more readings are out of spec. A Quality Inspector must approve.
                                    </p>
                                    <div className="flex gap-2">
                                        <Input
                                            id="quality-approver-input"
                                            placeholder="Scan Quality Inspector ID..."
                                            value={qualityApproverId}
                                            onChange={e => setQualityApproverId(e.target.value)}
                                            onKeyDown={e => e.key === 'Enter' && handleQualityApproverScan()}
                                            disabled={!!qualityApproverName}
                                            className="h-10 font-bold"
                                        />
                                        <Button onClick={handleQualityApproverScan} disabled={!!qualityApproverName}
                                            variant="outline" className="h-10 px-4">
                                            {qualityApproverName ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Search className="h-5 w-5" />}
                                        </Button>
                                    </div>
                                    {qualityApproverName && (
                                        <Badge className="mt-2 bg-green-600 text-white font-bold">✓ {qualityApproverName}</Badge>
                                    )}
                                </CardContent>
                            </Card>
                        )}

                        
                        
                    </div> 
                </div>
            )}
        </div>
    )
}
