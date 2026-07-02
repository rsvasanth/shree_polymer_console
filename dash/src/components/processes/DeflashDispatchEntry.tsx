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
    PackageX,
    Truck,
    ArrowRight,
    Hash,
    AlertTriangle,
    Printer,
} from 'lucide-react'
import { printLabel } from '@/lib/printLabel'
import { format } from 'date-fns'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from '@/components/ui/dialog'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

const DEFAULT_TOLERANCE_KG = 0.05  // 50g — legacy convention


interface VendorInfo {
    vendor_warehouse_id: string
    vendor_warehouse: string
}

interface LotInfo {
    lot_no: string
    job_card: string
    item_code: string
    production_item: string
    spp_batch_number: string
    batch_no: string
    source_warehouse: string
    qty: number
    qty_nos: number
    product_weight: number
}


export function DeflashDispatchEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [vendorScan, setVendorScan] = useState<string>('')
    const [vendor, setVendor] = useState<VendorInfo | null>(null)

    const [lotScan, setLotScan] = useState<string>('')
    const [lot, setLot] = useState<LotInfo | null>(null)

    const [qtyOverride, setQtyOverride] = useState<string>('')
    const [productWeight, setProductWeight] = useState<string>('')

    const [isValidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showResultModal, setShowResultModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    const [now, setNow] = useState<Date>(new Date())
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 60_000)
        return () => clearInterval(timer)
    }, [])

    const vendorInputRef = useRef<HTMLInputElement>(null)
    const lotInputRef = useRef<HTMLInputElement>(null)
    const referenceIdRef = useRef<string | null>(null)

    const { call: initializeSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: executeSubmissionStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')
    const { call: validateVendor } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_deflashing_vendor_code')
    const { call: validateLot } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_deflash_dispatch_lot')
    const { call: createWeightMismatch } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.create_weight_mismatch')

    // Weight mismatch dialog state
    const [showMismatchDialog, setShowMismatchDialog] = useState<boolean>(false)
    const [mismatchInfo, setMismatchInfo] = useState<{
        systemWeight: number
        observedWeight: number
        difference: number
        tolerance: number
    } | null>(null)

    useEffect(() => {
        // Vendor is the first field now — focus it on mount.
        setTimeout(() => vendorInputRef.current?.focus(), 50)
    }, [])

    const handleVendorScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        if (!vendorScan.trim()) {
            setError('Scan a vendor code')
            return
        }
        setIsValidating(true)
        setError('')
        try {
            const result = await validateVendor({ vendor_code: vendorScan.trim() }) as any
            const msg = result?.message || result
            if (!msg?.ok) {
                setError(msg?.error || 'Vendor code not recognized')
                return
            }
            setVendor({
                vendor_warehouse_id: msg.vendor_warehouse_id,
                vendor_warehouse: msg.vendor_warehouse,
            })
            setTimeout(() => lotInputRef.current?.focus(), 50)
        } catch (err: any) {
            setError(err.message || 'Failed to validate vendor')
        } finally {
            setIsValidating(false)
        }
    }

    const handleLotScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        if (!lotScan.trim()) {
            setError('Scan a lot number')
            return
        }
        if (!vendor) {
            setError('Scan vendor first')
            return
        }
        setIsValidating(true)
        setError('')
        try {
            const result = await validateLot({ lot_no: lotScan.trim() }) as any
            let msg = result?.message || result
            // Received via Material Receipt (no Work Plan) — confirm with the operator,
            // then re-validate with accept_mr so the received stock is accepted.
            if (!msg?.ok && msg?.status === 'NeedsConfirmation' && msg?.is_mr_stock) {
                if (!window.confirm(msg.message || 'This lot came from Material Receipt with no Work Plan. Accept it?')) {
                    setLotScan('')
                    return
                }
                const cres = await validateLot({ lot_no: lotScan.trim(), accept_mr: true }) as any
                msg = cres?.message || cres
            }
            if (!msg?.ok) {
                setError(msg?.error || 'Lot not found')
                return
            }
            const systemWeightKg = parseFloat(msg.product_weight) || 0
            setLot({
                lot_no: msg.lot_no || lotScan.trim(),
                job_card: msg.job_card || '',
                item_code: msg.item_code || '',
                production_item: msg.production_item || '',
                spp_batch_number: msg.spp_batch_number || '',
                batch_no: msg.batch_no || '',
                source_warehouse: msg.source_warehouse || 'U2-Store - SPP',
                qty: parseFloat(msg.qty) || 0,
                qty_nos: parseInt(msg.qty_nos) || 0,
                product_weight: systemWeightKg,
            })
            const sysNos = parseInt(msg.qty_nos) || 0
            if (sysNos > 0) setQtyOverride(String(sysNos))
            // Product Weight (Kg) — pre-fill with the system-computed Kg weight
            // (Nos * one_no_qty_equal_kgs from the mould spec). Operator can
            // override with the observed scale weight if it differs.
            setProductWeight(systemWeightKg > 0 ? systemWeightKg.toFixed(3) : '')
        } catch (err: any) {
            setError(err.message || 'Failed to validate lot')
        } finally {
            setIsValidating(false)
        }
    }

    const generatePayload = () => {
        if (!lot || !vendor) return null
        if (!referenceIdRef.current) referenceIdRef.current = Date.now().toString()
        const referenceID = referenceIdRef.current
        const qty = parseFloat(qtyOverride) || lot.qty
        const weight = parseFloat(productWeight) || 0

        return {
            reference_id: referenceID,
            metadata: {
                process_code: 'DEFLASH_DISPATCH',
                entry_role: 'Deflashing Operator',
            },
            config: {
                company: 'Shree Polymer Products',
                ops_source_warehouse: 'U2-Store - SPP',
            },
            entry_date: format(now, 'yyyy-MM-dd'),
            scan_deflashing_vendor: vendor.vendor_warehouse_id,
            scan_lot_number: lot.lot_no,
            vendor_warehouse: vendor.vendor_warehouse,
            vendor_warehouse_id: vendor.vendor_warehouse_id,
            lot_number: lot.lot_no,
            batch_no: lot.batch_no,
            spp_batch_no: lot.spp_batch_number,
            job_card: lot.job_card,
            item: lot.item_code,
            qty,
            product_weight: weight,
            source_warehouse: lot.source_warehouse,
        }
    }

    const handleSubmit = async () => {
        if (!lot || !vendor) {
            setError('Missing vendor or lot')
            return
        }

        // Weight mismatch check: compare observed productWeight against system weight
        const observedWeight = parseFloat(productWeight)
        if (observedWeight > 0) {
            // System weight is always the stock-cache Kg qty — NOT qtyOverride (which is Nos)
            const systemWeight = lot.qty
            const diff = Math.abs(observedWeight - systemWeight)
            if (diff > DEFAULT_TOLERANCE_KG) {
                setMismatchInfo({
                    systemWeight,
                    observedWeight,
                    difference: observedWeight - systemWeight,
                    tolerance: DEFAULT_TOLERANCE_KG,
                })
                setShowMismatchDialog(true)
                return
            }
        }

        await doSubmit()
    }

    const doSubmit = async () => {
        const payload = generatePayload()
        if (!payload) return
        setIsSubmitting(true)
        setError('')
        try {
            const initResult = await initializeSubmission({ payload }) as any
            const initMsg = initResult?.message || initResult
            if (initMsg?.status !== 'Success') {
                throw new Error(initMsg?.message || 'Failed to initialize submission')
            }
            const { target_logs, reference_id } = initMsg
            setSubmissionResult({
                status: 'Processing',
                reference_id,
                results: target_logs.map((tl: any) => ({ target: tl.target, status: 'Pending' })),
            })
            setShowResultModal(true)

            const submissionPromises = target_logs.map(async (logInfo: any) => {
                try {
                    const stepResult = await executeSubmissionStep({
                        log_name: logInfo.log_name,
                        target_info: logInfo,
                    }) as any
                    const stepMsg = stepResult?.message || stepResult
                    const ir = { target: logInfo.target, status: stepMsg.status, result: stepMsg.result }
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) => r.target === logInfo.target ? ir : r),
                    }))
                    return ir
                } catch (stepErr: any) {
                    return { target: logInfo.target, status: 'Failed', result: { message: { message: String(stepErr) } } }
                }
            })
            const final = await Promise.all(submissionPromises)
            const finalStatus = final.every(r => r.status === 'Success') ? 'Success'
                : final.some(r => r.status === 'Success') ? 'Partial Success' : 'Failed'
            setSubmissionResult((prev: any) => ({ ...prev, status: finalStatus, results: final }))
        } catch (err: any) {
            setError(err.message || String(err))
            setShowResultModal(false)
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleMismatchConfirm = async () => {
        // Create the weight mismatch record on the backend
        if (mismatchInfo && lot && vendor) {
            try {
                await createWeightMismatch({
                    process_code: 'DEFLASH_DISPATCH',
                    source_doctype: 'Console Deflash Dispatch Entry',
                    source_docname: referenceIdRef.current || 'pending',
                    lot_number: lot.lot_no,
                    item_code: lot.item_code,
                    system_weight: mismatchInfo.systemWeight,
                    observed_weight: mismatchInfo.observedWeight,
                    batch_number: lot.batch_no,
                    deflashing_vendor: vendor.vendor_warehouse_id,
                    source_warehouse: lot.source_warehouse,
                    target_warehouse: vendor.vendor_warehouse,
                    tolerance_kg: DEFAULT_TOLERANCE_KG,
                })
            } catch (e) {
                // Log but don't block — mismatch will be flagged in the UI regardless
                console.warn('Weight mismatch record creation failed:', e)
            }
        }
        setShowMismatchDialog(false)
        setMismatchInfo(null)
        await doSubmit()
    }

    const reset = () => {
        referenceIdRef.current = null
        setVendorScan('')
        setVendor(null)
        setLotScan('')
        setLot(null)
        setQtyOverride('')
        setProductWeight('')
        setError('')
        setTimeout(() => vendorInputRef.current?.focus(), 50)
    }

    return (
        <ProcessScreen
            icon={PackageX}
            title="Deflash Dispatch Entry"
            subtitle="Send lots to deflashing vendor — U2-Store → Vendor"
            date={format(now, 'yyyy-MM-dd')}
            time={format(now, 'HH:mm')}
            onCancel={onCancel}
        >
            {error && (
                <Alert className="mx-4 mt-4 py-2 px-4 bg-red-600 border-2 border-red-900 font-semibold animate-in zoom-in-95 duration-200">
                    <AlertCircle className="h-4 w-4 mr-2" />
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            )}

            <div className="flex-1 overflow-auto p-4 space-y-4">
                {/* Vendor scan */}
                <Card className={`border-2 ${vendor ? 'border-emerald-300 bg-emerald-50/30' : 'border-slate-200'} shadow-sm`}>
                    <CardContent className="p-4 space-y-3">
                        <Label className="text-mini uppercase font-semibold text-slate-400 tracking-widest flex items-center gap-1.5 opacity-80">
                            <Truck className="w-3.5 h-3.5" /> Scan Deflashing Vendor
                        </Label>
                        {vendor ? (
                            <div className="flex items-center justify-between">
                                <div>
                                    <p className="font-mono font-bold text-base flex items-center gap-2">
                                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                        {vendor.vendor_warehouse_id}
                                    </p>
                                    <p className="text-xs text-muted-foreground">{vendor.vendor_warehouse}</p>
                                </div>
                                <Button variant="ghost" size="sm" onClick={reset}>Clear & Rescan</Button>
                            </div>
                        ) : (
                            <form onSubmit={handleVendorScan} className="flex gap-2">
                                <div className="relative flex-1">
                                    <Input
                                        ref={vendorInputRef}
                                        value={vendorScan}
                                        onChange={(e) => setVendorScan(e.target.value)}
                                        placeholder="Scan vendor code (e.g. DF039)..."
                                        className="pl-10 font-mono text-lg h-12"
                                        disabled={isValidating}
                                    />
                                    <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                                </div>
                                <Button type="submit" disabled={isValidating || !vendorScan.trim()} className="h-12 px-6">
                                    {isValidating ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Lookup'}
                                </Button>
                            </form>
                        )}
                    </CardContent>
                </Card>

                {/* Lot scan — only shown after vendor is set */}
                {vendor && (
                    <Card className={`border-2 ${lot ? 'border-emerald-300 bg-emerald-50/30' : 'border-slate-200'} shadow-sm`}>
                        <CardContent className="p-4 space-y-3">
                            <Label className="text-mini uppercase font-semibold text-slate-400 tracking-widest flex items-center gap-1.5 opacity-80">
                                <Barcode className="w-3.5 h-3.5" /> Scan Lot Number
                            </Label>
                            {lot ? (
                                <div className="grid grid-cols-2 gap-3 text-sm">
                                    <div>
                                        <span className="text-muted-foreground text-xs">Lot</span>
                                        <p className="font-mono font-bold text-base">{lot.lot_no}</p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground text-xs">Item</span>
                                        <p className="font-semibold">{lot.production_item || lot.item_code}</p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground text-xs">SPP Batch</span>
                                        <p className="font-mono font-bold">{lot.spp_batch_number}</p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground text-xs">Source Warehouse</span>
                                        <p className="font-semibold text-xs">{lot.source_warehouse}</p>
                                    </div>
                                </div>
                            ) : (
                                <form onSubmit={handleLotScan} className="flex gap-2">
                                    <div className="relative flex-1">
                                        <Input
                                            ref={lotInputRef}
                                            value={lotScan}
                                            onChange={(e) => setLotScan(e.target.value)}
                                            placeholder="Scan lot barcode..."
                                            className="pl-10 font-mono text-lg h-12"
                                            disabled={isValidating}
                                        />
                                        <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                                    </div>
                                    <Button type="submit" disabled={isValidating || !lotScan.trim()} className="h-12 px-6">
                                        {isValidating ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Lookup'}
                                    </Button>
                                </form>
                            )}
                        </CardContent>
                    </Card>
                )}

                {/* Qty + weight confirmation */}
                {lot && (
                    <Card className="border-2 border-blue-200 bg-blue-50/30">
                        <CardContent className="p-4 space-y-4">
                            <Label className="text-mini uppercase font-semibold text-slate-600 tracking-widest flex items-center gap-1.5">
                                <Hash className="w-3.5 h-3.5" /> Dispatch Quantity
                            </Label>
                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                    <Label className="text-xs">Qty (Nos)</Label>
                                    <Input
                                        type="number"
                                        min="0"
                                        value={qtyOverride}
                                        onChange={(e) => setQtyOverride(e.target.value)}
                                        className="font-mono text-lg h-12"
                                    />
                                    <p className="text-xs text-muted-foreground">
                                        From lot: {lot.qty_nos > 0 ? `${lot.qty_nos} Nos` : lot.qty}
                                    </p>
                                </div>
                                <div className="space-y-1.5">
                                    <Label className="text-xs">Product Weight (Kg)</Label>
                                    <Input
                                        type="number"
                                        min="0"
                                        step="0.001"
                                        value={productWeight}
                                        onChange={(e) => setProductWeight(e.target.value)}
                                        className="font-mono text-lg h-12"
                                        placeholder="0.000"
                                    />
                                </div>
                            </div>
                            <div className="bg-blue-100 border border-blue-300 rounded-lg p-3">
                                <p className="text-blue-800 font-semibold text-sm flex items-center gap-2">
                                    <ArrowRight className="h-4 w-4" />
                                    {lot.source_warehouse} → {vendor!.vendor_warehouse_id}
                                </p>
                            </div>
                            <Button
                                onClick={handleSubmit}
                                disabled={!parseFloat(qtyOverride) || isSubmitting}
                                className="w-full h-14 text-base font-semibold"
                            >
                                {isSubmitting ? (
                                    <><Loader2 className="h-5 w-5 animate-spin mr-2" /> Dispatching...</>
                                ) : (
                                    <>Confirm & Dispatch</>
                                )}
                            </Button>
                        </CardContent>
                    </Card>
                )}
            </div>

            {/* Submission result modal */}
            <Dialog open={showResultModal} onOpenChange={setShowResultModal}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            {submissionResult?.status === 'Success' ? (
                                <><CheckCircle2 className="h-5 w-5 text-emerald-600" /> Dispatched</>
                            ) : submissionResult?.status === 'Failed' ? (
                                <><AlertCircle className="h-5 w-5 text-red-600" /> Failed</>
                            ) : submissionResult?.status === 'Partial Success' ? (
                                <><AlertCircle className="h-5 w-5 text-amber-600" /> Partial</>
                            ) : (
                                <><Loader2 className="h-5 w-5 animate-spin" /> Processing...</>
                            )}
                        </DialogTitle>
                    </DialogHeader>
                    <div className="space-y-2 text-sm">
                        {submissionResult?.reference_id && (
                            <p className="font-mono text-xs text-muted-foreground">Ref: {submissionResult.reference_id}</p>
                        )}
                        {submissionResult?.results?.map((r: any) => (
                            <div key={r.target} className="flex items-center justify-between p-2 bg-muted/30 rounded">
                                <span className="font-semibold">{r.target}</span>
                                <span className={
                                    r.status === 'Success' ? 'text-emerald-600 font-bold' :
                                        r.status === 'Failed' ? 'text-red-600 font-bold' :
                                            'text-amber-600 font-semibold'
                                }>{r.status}</span>
                            </div>
                        ))}
                        {(submissionResult?.status === 'Success' || submissionResult?.status === 'Partial Success') && (
                            <Button
                                variant="secondary"
                                className="w-full mt-2"
                                onClick={() => printLabel({
                                    title: 'DEFLASH DESPATCH',
                                    barcode: lot?.lot_no || submissionResult?.reference_id || '',
                                    lines: [
                                        { label: 'Item', value: lot?.item_code },
                                        { label: 'Batch', value: lot?.spp_batch_number },
                                        { label: 'Vendor', value: vendor?.vendor_warehouse_id },
                                        { label: 'Qty (Nos)', value: qtyOverride },
                                        { label: 'Weight (Kg)', value: productWeight },
                                    ],
                                    footer: submissionResult?.reference_id,
                                })}
                            >
                                <Printer className="h-4 w-4 mr-1.5" /> Print Despatch Slip
                            </Button>
                        )}
                        <Button
                            onClick={() => {
                                setShowResultModal(false)
                                if (submissionResult?.status === 'Success') {
                                    onComplete?.(submissionResult)
                                    reset()
                                }
                            }}
                            className="w-full mt-3"
                        >
                            {submissionResult?.status === 'Success' ? 'Done' : 'Close'}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Weight mismatch warning dialog */}
            <Dialog open={showMismatchDialog} onOpenChange={setShowMismatchDialog}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-amber-600">
                            <AlertTriangle className="h-5 w-5" />
                            Weight Mismatch Detected
                        </DialogTitle>
                        <DialogDescription>
                            The observed weight differs from the system weight by more than the tolerance ({DEFAULT_TOLERANCE_KG * 1000}g).
                            A Weight Mismatch Tracker entry will be created for audit.
                        </DialogDescription>
                    </DialogHeader>
                    {mismatchInfo && (
                        <div className="space-y-3 my-2">
                            <div className="grid grid-cols-2 gap-3 text-sm">
                                <div className="bg-muted/30 rounded p-2">
                                    <p className="text-xs text-muted-foreground">System Weight (Kg)</p>
                                    <p className="font-mono font-bold">{mismatchInfo.systemWeight.toFixed(3)}</p>
                                </div>
                                <div className="bg-muted/30 rounded p-2">
                                    <p className="text-xs text-muted-foreground">Observed Weight (Kg)</p>
                                    <p className="font-mono font-bold">{mismatchInfo.observedWeight.toFixed(3)}</p>
                                </div>
                                <div className="bg-muted/30 rounded p-2">
                                    <p className="text-xs text-muted-foreground">Difference (Kg)</p>
                                    <p className={`font-mono font-bold ${mismatchInfo.difference < 0 ? 'text-red-600' : 'text-amber-600'}`}>
                                        {mismatchInfo.difference >= 0 ? '+' : ''}{mismatchInfo.difference.toFixed(3)}
                                    </p>
                                </div>
                                <div className="bg-muted/30 rounded p-2">
                                    <p className="text-xs text-muted-foreground">Tolerance (Kg)</p>
                                    <p className="font-mono font-bold">{DEFAULT_TOLERANCE_KG.toFixed(3)}</p>
                                </div>
                            </div>
                        </div>
                    )}
                    <DialogFooter className="flex-row gap-2">
                        <Button
                            variant="outline"
                            onClick={() => {
                                setShowMismatchDialog(false)
                                setMismatchInfo(null)
                            }}
                            className="flex-1"
                        >
                            Cancel Dispatch
                        </Button>
                        <Button
                            onClick={handleMismatchConfirm}
                            className="flex-1 bg-amber-600 hover:bg-amber-700"
                        >
                            Proceed & Log Mismatch
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </ProcessScreen>
    )
}
