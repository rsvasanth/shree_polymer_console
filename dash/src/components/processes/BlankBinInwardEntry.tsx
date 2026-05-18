import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
    CheckCircle2,
    AlertCircle,
    Barcode,
    Loader2,
    Box,
    User,
    ArrowRight,
    Package,
    Scale,
    ToggleLeft,
    ToggleRight,
    Layers,
    Calendar,
    Clock,
} from 'lucide-react'
import { format } from 'date-fns'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { SearchableSelect } from '@/components/ui/searchable-select'
import { ProcessHeader, ProcessHeaderTimestamp } from '@/components/shared/ProcessHeader'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface BinInfo {
    bin_code: string
    item_code: string
    item_name: string
    spp_batch_number: string
    net_weight_from_bde: number
    source_warehouse: string
    compound_item: string
    dc_entry_ref: string
}

export function BlankBinInwardEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [operator, setOperator] = useState<string>('')
    const [operatorName, setOperatorName] = useState<string>('')

    // Bin scan state
    const [binBarcode, setBinBarcode] = useState<string>('')
    const [scannedBin, setScannedBin] = useState<BinInfo | null>(null)

    // Path toggle
    const [moveToCutBit, setMoveToCutBit] = useState<boolean>(false)
    const [cutBitBatch, setCutBitBatch] = useState<string>('')

    // Weight confirmation
    const [reConfirmedNetWeight, setReConfirmedNetWeight] = useState<string>('')
    const [weightDriftWarning, setWeightDriftWarning] = useState<boolean>(false)

    const [isValidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)
    const [currentReferenceID, setCurrentReferenceID] = useState<string>('')
    const [employeesList, setEmployeesList] = useState<any[]>([])
    const [operatorListEmpty, setOperatorListEmpty] = useState<boolean>(false)

    // Live clock
    const [now, setNow] = useState<Date>(new Date())
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 60_000)
        return () => clearInterval(timer)
    }, [])

    const binInputRef = useRef<HTMLInputElement>(null)

    const { call: initializeSubmission } = useFrappePostCall('shree_polymer_console.api.initialize_submission')
    const { call: executeSubmissionStep } = useFrappePostCall('shree_polymer_console.api.execute_submission_step')
    const { call: validateBinBarcode } = useFrappePostCall('shree_polymer_console.api.validate_blank_bin_inward_barcode')

    // Load Material Handler employees on mount
    useEffect(() => {
        fetchEmployees()
    }, [])

    const fetchEmployees = async () => {
        try {
            const res = await fetch('/api/method/shree_polymer_console.api.get_available_employees?required_role=Material%20Handler')
            const data = await res.json()
            const list = data.message || data || []
            setEmployeesList(Array.isArray(list) ? list : [])
            setOperatorListEmpty(list.length === 0)
        } catch {
            setEmployeesList([])
            setOperatorListEmpty(true)
        }
    }

    const handleOperatorSelect = (val: string) => {
        setOperator(val)
        const emp = employeesList.find((e: any) => e.employee_id === val || e.name === val)
        if (emp) {
            setOperatorName(emp.employee_name || emp.name || val)
        }
        setError('')
    }

    const handleBinScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        if (!binBarcode.trim()) {
            setError('Please scan a bin barcode')
            return
        }
        if (!operator) {
            setError('Please select Material Handler first')
            return
        }

        setIsValidating(true)
        setError('')
        setScannedBin(null)

        try {
            const result = await validateBinBarcode({ barcode: binBarcode.trim() }) as any
            const msg = result?.message || result

            if (!msg || msg.error) {
                setError(msg?.error || 'Bin not found or not eligible for inward')
                return
            }

            setScannedBin({
                bin_code: msg.bin_code || binBarcode.trim(),
                item_code: msg.item_code || '',
                item_name: msg.item_name || '',
                spp_batch_number: msg.spp_batch_number || '',
                net_weight_from_bde: parseFloat(msg.net_weight_from_bde) || 0,
                source_warehouse: msg.source_warehouse || '',
                compound_item: msg.compound_item || '',
                dc_entry_ref: msg.dc_entry_ref || '',
            })

            // Pre-fill cut-bit batch when toggled
            if (moveToCutBit && msg.item_code) {
                setCutBitBatch(`Cutbit_${msg.item_code}`)
            }
        } catch (err: any) {
            setError(err.message || 'Failed to validate bin')
        } finally {
            setIsValidating(false)
        }
    }

    const handleTogglePath = (checked: boolean) => {
        setMoveToCutBit(checked)
        if (checked && scannedBin?.item_code) {
            setCutBitBatch(`Cutbit_${scannedBin.item_code}`)
        } else {
            setCutBitBatch('')
        }
    }

    const handleWeightChange = (val: string) => {
        setReConfirmedNetWeight(val)
        if (scannedBin && val) {
            const entered = parseFloat(val)
            const original = scannedBin.net_weight_from_bde
            if (original > 0 && Math.abs(entered - original) / original > 0.05) {
                setWeightDriftWarning(true)
            } else {
                setWeightDriftWarning(false)
            }
        }
    }

    const generatePayload = () => {
        if (!scannedBin || !operator) return null

        const referenceID = currentReferenceID || Date.now().toString()
        const netWeight = parseFloat(reConfirmedNetWeight) || scannedBin.net_weight_from_bde
        const grossWeight = netWeight // BBIE doesn't have separate gross

        return {
            reference_id: referenceID,
            metadata: {
                process_code: "BLANK_BIN_INWARD",
                entry_role: "Material Handler",
                produced_item: scannedBin.item_code,
            },
            config: {
                legacy_source_warehouse: scannedBin.source_warehouse,
                legacy_target_warehouse: moveToCutBit
                    ? "Cut-Bit Warehouse - SPP INDIA"
                    : "Moulding Unit Warehouse - SPP INDIA",
                ops_target_warehouse: moveToCutBit
                    ? "Cut-Bit - SPP"
                    : "Moulding Unit - SPP",
                operation: "Blank Bin Inward",
            },
            bin_code: scannedBin.bin_code,
            move_to_cut_bit_warehouse: moveToCutBit ? 1 : 0,
            cut_bit_batch: moveToCutBit ? cutBitBatch : null,
            gross_weight_kgs: grossWeight,
            net_weight_kgs: netWeight,
            spp_batch_number: scannedBin.spp_batch_number,
            item: scannedBin.item_code,
        }
    }

    const handleSubmit = async () => {
        if (!scannedBin || !operator) {
            setError('Missing required data')
            return
        }

        const payload = generatePayload()
        if (!payload) {
            setError('Failed to build payload')
            return
        }

        setIsSubmitting(true)
        setError('')

        try {
            // Step 1: Initialize
            const initResult = await initializeSubmission({ payload }) as any
            const initMsg = initResult?.message || initResult

            if (initMsg?.status !== 'Success') {
                throw new Error(initMsg?.message || 'Failed to initialize submission')
            }

            const { target_logs, reference_id } = initMsg
            if (!currentReferenceID) setCurrentReferenceID(reference_id)

            setSubmissionResult({
                status: 'Processing',
                reference_id,
                results: target_logs.map((tl: any) => ({
                    target: tl.target,
                    status: 'Pending'
                }))
            })
            setShowSuccessModal(true)

            // Step 2: Execute all targets in parallel
            const submissionPromises = target_logs.map(async (logInfo: any) => {
                try {
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) =>
                            r.target === logInfo.target ? { ...r, status: 'Processing' } : r
                        )
                    }))

                    const stepResult = await executeSubmissionStep({
                        log_name: logInfo.log_name,
                        target_info: logInfo
                    }) as any
                    const stepMsg = stepResult?.message || stepResult
                    const individualResult = {
                        target: logInfo.target,
                        status: stepMsg.status,
                        result: stepMsg.result
                    }

                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) =>
                            r.target === logInfo.target ? individualResult : r
                        )
                    }))

                    return individualResult
                } catch (stepErr: any) {
                    return {
                        target: logInfo.target,
                        status: 'Failed',
                        result: { message: { status: 'Failed', message: stepErr.message || String(stepErr) } }
                    }
                }
            })

            const finalResults = await Promise.all(submissionPromises)
            const finalStatus = finalResults.every(r => r.status === 'Success') ? 'Success' :
                finalResults.some(r => r.status === 'Success') ? 'Partial Success' : 'Failed'

            setSubmissionResult((prev: any) => ({
                ...prev,
                status: finalStatus,
                results: finalResults
            }))
        } catch (err: any) {
            setError(err.message || String(err))
            setShowSuccessModal(false)
        } finally {
            setIsSubmitting(false)
        }
    }

    const reset = () => {
        setBinBarcode('')
        setScannedBin(null)
        setMoveToCutBit(false)
        setCutBitBatch('')
        setReConfirmedNetWeight('')
        setWeightDriftWarning(false)
        setError('')
        binInputRef.current?.focus()
    }

    return (
        <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
            <ProcessHeader
                icon={Layers}
                title="Blank Bin Inward Entry"
                subtitle="Receive filled bins at Moulding or Cut-Bit"
                className="shrink-0"
                actions={
                    <div className="flex gap-4">
                        <ProcessHeaderTimestamp icon={Calendar} label="Date" value={format(now, 'dd-MM-yyyy')} />
                        <ProcessHeaderTimestamp icon={Clock} label="Time" value={format(now, 'HH:mm')} />
                    </div>
                }
            >
                {/* Operator Selection */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2">
                    <div className="space-y-1.5">
                        <Label className="text-mini uppercase font-black text-slate-400 tracking-widest flex items-center gap-1.5 opacity-80">
                            <User className="w-3.5 h-3.5" /> Material Handler
                        </Label>
                        <SearchableSelect
                            options={employeesList.map((e: any) => ({
                                value: e.employee_id || e.name,
                                label: `${e.employee_name || e.name} (${e.employee_id || e.name})`
                            }))}
                            value={operator}
                            onChange={handleOperatorSelect}
                            placeholder="Scan or select badge..."
                            className="bg-slate-900 border-slate-700 text-white"
                        />
                        {operatorListEmpty && (
                            <p className="text-xs text-amber-600 font-medium">
                                No Material Handlers found. Please assign the role to employees.
                            </p>
                        )}
                    </div>
                </div>
            </ProcessHeader>

            {/* Error banner */}
            {error && (
                <Alert className="mx-4 mt-4 py-2 px-4 bg-red-600 border-2 border-red-900 shadow-2xl font-black animate-in zoom-in-95 duration-200">
                    <AlertCircle className="h-4 w-4 mr-2" />
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            )}

            <div className="flex-1 overflow-auto p-4 space-y-4">
                {/* Bin Scan */}
                <Card className="border-slate-200 shadow-sm">
                    <CardContent className="p-4 space-y-3">
                        <Label className="text-mini uppercase font-black text-slate-400 tracking-widest flex items-center gap-1.5 opacity-80">
                            <Barcode className="w-3.5 h-3.5" /> Scan Filled Bin
                        </Label>
                        <form onSubmit={handleBinScan} className="flex gap-2">
                            <div className="relative flex-1">
                                <Input
                                    ref={binInputRef}
                                    value={binBarcode}
                                    onChange={(e) => setBinBarcode(e.target.value)}
                                    placeholder="Scan bin barcode..."
                                    className="pl-10 font-mono text-lg h-12"
                                    disabled={!operator || isValidating}
                                />
                                <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                            </div>
                            <Button
                                type="submit"
                                disabled={!operator || isValidating || !binBarcode.trim()}
                                className="h-12 px-6"
                            >
                                {isValidating ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <>
                                        <Box className="h-4 w-4 mr-2" />
                                        Lookup
                                    </>
                                )}
                            </Button>
                        </form>
                    </CardContent>
                </Card>

                {/* Scanned Bin Info */}
                {scannedBin && (
                    <Card className="border-emerald-300 bg-emerald-50/30 shadow-md">
                        <CardContent className="p-4 space-y-3">
                            <div className="flex items-center justify-between">
                                <Label className="text-mini uppercase font-black text-emerald-700 tracking-widest flex items-center gap-1.5">
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Bin Verified
                                </Label>
                                <Button variant="ghost" size="sm" onClick={reset} className="text-xs">
                                    Clear & Rescan
                                </Button>
                            </div>

                            <div className="grid grid-cols-2 gap-3 text-sm">
                                <div>
                                    <span className="text-muted-foreground text-xs">Bin Code</span>
                                    <p className="font-mono font-bold text-base">{scannedBin.bin_code}</p>
                                </div>
                                <div>
                                    <span className="text-muted-foreground text-xs">Item</span>
                                    <p className="font-semibold">{scannedBin.item_name || scannedBin.item_code}</p>
                                </div>
                                <div>
                                    <span className="text-muted-foreground text-xs">SPP Batch</span>
                                    <p className="font-mono font-bold">{scannedBin.spp_batch_number}</p>
                                </div>
                                <div>
                                    <span className="text-muted-foreground text-xs">Compound</span>
                                    <p className="font-semibold text-xs">{scannedBin.compound_item || 'N/A'}</p>
                                </div>
                                <div>
                                    <span className="text-muted-foreground text-xs">Source</span>
                                    <p className="font-semibold text-xs">{scannedBin.source_warehouse}</p>
                                </div>
                                <div>
                                    <span className="text-muted-foreground text-xs">Net Weight (from BDE)</span>
                                    <p className="font-bold text-lg flex items-center gap-1">
                                        <Scale className="h-3 w-3" />
                                        {scannedBin.net_weight_from_bde.toFixed(3)} kg
                                    </p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                )}

                {/* Path Toggle */}
                {scannedBin && (
                    <Card className={`border-2 shadow-md transition-colors ${moveToCutBit
                        ? 'border-amber-400 bg-amber-50/30'
                        : 'border-emerald-300 bg-emerald-50/20'
                        }`}>
                        <CardContent className="p-4 space-y-4">
                            <div className="flex items-center justify-between">
                                <Label className="text-mini uppercase font-black text-slate-600 tracking-widest flex items-center gap-1.5">
                                    <Layers className="w-3.5 h-3.5" /> Movement Path
                                </Label>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleTogglePath(!moveToCutBit)}
                                    className={`gap-2 ${moveToCutBit ? 'border-amber-500 text-amber-700' : 'border-emerald-500 text-emerald-700'}`}
                                >
                                    {moveToCutBit ? (
                                        <><ToggleRight className="h-5 w-5" /> Cut-Bit Repack</>
                                    ) : (
                                        <><ToggleLeft className="h-5 w-5" /> Bin Movement</>
                                    )}
                                </Button>
                            </div>

                            {!moveToCutBit ? (
                                <div className="bg-emerald-100 border border-emerald-300 rounded-lg p-3">
                                    <p className="text-emerald-800 font-semibold text-sm flex items-center gap-2">
                                        <ArrowRight className="h-4 w-4" />
                                        This bin will arrive at Moulding Unit warehouse
                                    </p>
                                    <p className="text-emerald-600 text-xs mt-1">Bin remains Filled status.</p>
                                </div>
                            ) : (
                                <div className="bg-amber-100 border border-amber-300 rounded-lg p-3 space-y-2">
                                    <p className="text-amber-800 font-semibold text-sm flex items-center gap-2">
                                        <ArrowRight className="h-4 w-4" />
                                        This bin will be REPACKED
                                    </p>
                                    <p className="text-amber-700 text-xs">
                                        Compound moves to Cut-Bit Warehouse with batch: <span className="font-mono font-bold">{cutBitBatch || `Cutbit_${scannedBin.item_code}`}</span>
                                    </p>
                                    <p className="text-amber-600 text-xs">Bin will return to Available status.</p>

                                    <div className="pt-2">
                                        <Input
                                            value={cutBitBatch || `Cutbit_${scannedBin.item_code}`}
                                            onChange={(e) => setCutBitBatch(e.target.value)}
                                            placeholder="Enter cut-bit batch..."
                                            className="font-mono text-sm h-9"
                                        />
                                    </div>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                )}

                {/* Weight Re-confirmation */}
                {scannedBin && (
                    <Card className="border-slate-200 shadow-sm">
                        <CardContent className="p-4 space-y-3">
                            <Label className="text-mini uppercase font-black text-slate-400 tracking-widest flex items-center gap-1.5 opacity-80">
                                <Scale className="w-3.5 h-3.5" /> Net Weight Confirmation
                            </Label>
                            <Input
                                type="number"
                                step="0.001"
                                value={reConfirmedNetWeight}
                                onChange={(e) => handleWeightChange(e.target.value)}
                                placeholder={scannedBin.net_weight_from_bde.toFixed(3)}
                                className="font-mono text-lg h-12"
                            />
                            {weightDriftWarning && (
                                <Alert className="bg-amber-50 border-amber-300 py-2">
                                    <AlertCircle className="h-4 w-4 text-amber-600" />
                                    <AlertDescription className="text-amber-700 text-sm">
                                        Weight drift &gt;5% from BDE record. Please verify.
                                    </AlertDescription>
                                </Alert>
                            )}
                            {!reConfirmedNetWeight && (
                                <p className="text-xs text-muted-foreground">
                                    Using BDE weight: {scannedBin.net_weight_from_bde.toFixed(3)} kg
                                </p>
                            )}
                        </CardContent>
                    </Card>
                )}
            </div>

            {/* Submit Footer */}
            {scannedBin && (
                <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-between gap-4 shrink-0">
                    <div className="text-sm text-muted-foreground">
                        <span className="font-semibold">{operatorName || operator}</span>
                        {' · '}
                        <span className="font-mono">{scannedBin.bin_code}</span>
                    </div>
                    <div className="flex gap-3">
                        <Button variant="outline" onClick={reset}>
                            Reset
                        </Button>
                        <Button
                            onClick={handleSubmit}
                            disabled={isSubmitting}
                            className="bg-slate-900 hover:bg-slate-800 font-black uppercase tracking-wider"
                        >
                            {isSubmitting ? (
                                <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Processing...</>
                            ) : (
                                <>
                                    <Package className="h-4 w-4 mr-2" />
                                    Submit Inward
                                </>
                            )}
                        </Button>
                    </div>
                </div>
            )}

            {/* Success Modal */}
            <Dialog open={showSuccessModal} onOpenChange={(open) => {
                if (!open) {
                    setShowSuccessModal(false)
                    if (submissionResult?.status !== 'Processing') {
                        reset()
                    }
                }
            }}>
                <DialogContent className="sm:max-w-md bg-slate-900 border-slate-800 text-white">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            {submissionResult?.status === 'Success' ? (
                                <CheckCircle2 className="h-5 w-5 text-green-400" />
                            ) : (
                                <AlertCircle className="h-5 w-5 text-amber-400" />
                            )}
                            Blank Bin Inward - {submissionResult?.status || 'Processing'}
                        </DialogTitle>
                    </DialogHeader>

                    <div className="flex flex-col items-center justify-center p-8 text-center space-y-6">
                        {submissionResult?.status === 'Processing' ? (
                            <div className="space-y-4 w-full">
                                <Loader2 className="h-12 w-12 animate-spin mx-auto text-white" />
                                <p className="text-slate-400 font-medium">Processing submission...</p>
                                <div className="space-y-2">
                                    {(submissionResult?.results || []).map((res: any, idx: number) => (
                                        <div key={idx} className="flex items-center justify-between bg-slate-800 rounded-lg px-4 py-2">
                                            <span className="font-semibold">{res.target}</span>
                                            <span className={`font-bold uppercase text-sm ${res.status === 'Success' ? 'text-green-400' :
                                                res.status === 'Processing' ? 'text-yellow-400' : 'text-red-400'
                                                }`}>
                                                {res.status}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-4 w-full">
                                <div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto ${submissionResult?.status === 'Success' ? 'bg-green-500/20' : 'bg-amber-500/20'
                                    }`}>
                                    {submissionResult?.status === 'Success' ? (
                                        <CheckCircle2 className="h-8 w-8 text-green-400" />
                                    ) : (
                                        <AlertCircle className="h-8 w-8 text-amber-400" />
                                    )}
                                </div>

                                <div className="space-y-2">
                                    {(submissionResult?.results || []).map((res: any, idx: number) => (
                                        <div key={idx} className="flex items-center justify-between bg-slate-800 rounded-lg px-4 py-2">
                                            <span className="font-semibold">{res.target}</span>
                                            <span className={`font-bold uppercase text-sm ${res.status === 'Success' ? 'text-green-400' : 'text-red-400'
                                                }`}>
                                                {res.status}
                                            </span>
                                        </div>
                                    ))}
                                </div>

                                <Button
                                    className="w-full h-14 font-black uppercase tracking-widest bg-white text-slate-900 hover:bg-slate-100"
                                    onClick={() => {
                                        setShowSuccessModal(false)
                                        reset()
                                        onComplete?.({ reference_id: submissionResult?.reference_id })
                                    }}
                                >
                                    Done
                                </Button>
                            </div>
                        )}
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    )
}