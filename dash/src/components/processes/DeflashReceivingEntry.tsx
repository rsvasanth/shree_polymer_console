import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    TextInput,
    InlineNotification,
    Modal,
    Tile,
    InlineLoading,
} from '@carbon/react'
import { PackageCheck } from 'lucide-react'
import {
    CheckmarkFilled,
    ErrorFilled,
    Barcode,
    DeliveryTruck,
    ArrowRight,
    Scale,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'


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
    dispatch_reference: string
    qty_despatched_nos: number
    piece_kgs: number
}


export function DeflashReceivingEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [vendorScan, setVendorScan] = useState<string>('')
    const [vendor, setVendor] = useState<VendorInfo | null>(null)

    const [lotScan, setLotScan] = useState<string>('')
    const [lot, setLot] = useState<LotInfo | null>(null)

    const [productWeight, setProductWeight] = useState<string>('')
    const [scrapWeight, setScrapWeight] = useState<string>('')
    const [qtyReceivedNos, setQtyReceivedNos] = useState<string>('')

    const [isValidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showResultModal, setShowResultModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    const referenceIdRef = useRef<string | null>(null)

    const [now, setNow] = useState<Date>(new Date())
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 60_000)
        return () => clearInterval(timer)
    }, [])

    const vendorInputRef = useRef<HTMLInputElement>(null)
    const lotInputRef = useRef<HTMLInputElement>(null)

    const { call: initializeSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: executeSubmissionStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')
    const { call: validateVendor } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_deflashing_vendor_code')
    const { call: validateLot } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_deflash_receiving_lot')

    useEffect(() => {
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
            setLot({
                lot_no: msg.lot_no || lotScan.trim(),
                job_card: msg.job_card || '',
                item_code: msg.item_code || '',
                production_item: msg.production_item || '',
                spp_batch_number: msg.spp_batch_number || '',
                batch_no: msg.batch_no || '',
                dispatch_reference: msg.dispatch_reference || '',
                qty_despatched_nos: parseFloat(msg.qty_despatched_nos) || 0,
                piece_kgs: parseFloat(msg.one_no_qty_equal_kgs) || 0,
            })
            const sysWeight = parseFloat(msg.product_weight) || 0
            if (sysWeight > 0) setProductWeight(sysWeight.toFixed(3))
            const pieceKg = parseFloat(msg.one_no_qty_equal_kgs) || 0
            if (sysWeight > 0 && pieceKg > 0) {
                setQtyReceivedNos(String(Math.round(sysWeight / pieceKg)))
            }
            if (msg.vendor_warehouse_id) {
                setVendor({
                    vendor_warehouse_id: msg.vendor_warehouse_id,
                    vendor_warehouse: msg.vendor_warehouse || msg.vendor_warehouse_id,
                })
            }
        } catch (err: any) {
            setError(err.message || 'Failed to validate lot')
        } finally {
            setIsValidating(false)
        }
    }

    const computeVariance = () => {
        if (!lot) return { differenceNos: 0, differencePct: 0 }
        const received = parseFloat(qtyReceivedNos) || 0
        const dispatched = lot.qty_despatched_nos || 0
        const differenceNos = dispatched - received
        const differencePct = dispatched > 0 ? (differenceNos / dispatched) * 100 : 0
        return { differenceNos, differencePct }
    }

    const generatePayload = () => {
        if (!lot || !vendor) return null
        if (!referenceIdRef.current) referenceIdRef.current = `DR-${lot.lot_no}-${Date.now()}`
        const referenceID = referenceIdRef.current
        const product = parseFloat(productWeight) || 0
        const scrap = parseFloat(scrapWeight) || 0
        const receivedNos = parseFloat(qtyReceivedNos) || 0
        const { differenceNos, differencePct } = computeVariance()

        return {
            reference_id: referenceID,
            metadata: {
                process_code: 'DEFLASH_RECEIVING',
                entry_role: 'Deflashing Operator',
            },
            config: {
                company: 'Shree Polymer Products',
                ops_target_warehouse: 'U2-Store - SPP',
            },
            entry_date: format(now, 'yyyy-MM-dd'),
            scan_deflashing_vendor: vendor.vendor_warehouse_id,
            scan_lot_number: lot.lot_no,
            vendor_warehouse: vendor.vendor_warehouse,
            vendor_warehouse_id: vendor.vendor_warehouse_id,
            dispatch_reference: lot.dispatch_reference,
            lot_number: lot.lot_no,
            batch_no: lot.batch_no,
            spp_batch_no: lot.spp_batch_number,
            item: lot.item_code,
            product_weight: product,
            scrap_weight: scrap,
            qty: receivedNos,
            qty_despatched_nos: lot.qty_despatched_nos,
            qty_received_nos: receivedNos,
            difference_nos: differenceNos,
            difference_nos_percentage: differencePct,
            target_warehouse: 'U2-Store - SPP',
        }
    }

    const handleSubmit = async () => {
        if (!lot || !vendor) {
            setError('Missing vendor or lot')
            return
        }
        if (parseFloat(productWeight) <= 0) {
            setError('Product Weight must be greater than zero')
            return
        }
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

    const reset = () => {
        referenceIdRef.current = null
        setVendorScan('')
        setVendor(null)
        setLotScan('')
        setLot(null)
        setProductWeight('')
        setScrapWeight('')
        setQtyReceivedNos('')
        setError('')
        setTimeout(() => vendorInputRef.current?.focus(), 50)
    }

    const { differenceNos, differencePct } = computeVariance()
    const variancePctAbs = Math.abs(differencePct)
    const varianceWarn = variancePctAbs > 2 && variancePctAbs <= 5
    const varianceFail = variancePctAbs > 5

    return (
        <ProcessScreen
            icon={PackageCheck}
            title="Deflash Receiving Entry"
            subtitle="Receive deflashed lots from vendor — Vendor → U2-Store"
            date={format(now, 'yyyy-MM-dd')}
            time={format(now, 'HH:mm')}
            onCancel={onCancel}
        >
            {error && (
                <InlineNotification
                    kind="error"
                    title={error}
                    lowContrast
                    hideCloseButton
                />
            )}

            <div className="flex-1 overflow-auto p-4 space-y-4">
                {/* Vendor scan */}
                <Tile className={`border-2 ${vendor ? 'border-emerald-300 bg-emerald-50/30' : 'border-slate-200'}`}>
                    <div className="space-y-3">
                        <label className="text-mini uppercase font-semibold text-slate-400 tracking-widest flex items-center gap-1.5 opacity-80">
                            <DeliveryTruck size={14} /> Scan Deflashing Vendor
                        </label>
                        {vendor ? (
                            <div className="flex items-center justify-between">
                                <div>
                                    <p className="font-mono font-bold text-base flex items-center gap-2">
                                        <CheckmarkFilled size={16} className="text-emerald-600" />
                                        {vendor.vendor_warehouse_id}
                                    </p>
                                    <p className="text-xs text-muted-foreground">{vendor.vendor_warehouse}</p>
                                </div>
                                <Button kind="ghost" size="sm" onClick={reset}>Clear & Rescan</Button>
                            </div>
                        ) : (
                            <form onSubmit={handleVendorScan} className="flex gap-2">
                                <div className="relative flex-1">
                                    <TextInput
                                        id="vendor-scan"
                                        ref={vendorInputRef}
                                        labelText=""
                                        value={vendorScan}
                                        onChange={(e) => setVendorScan(e.target.value)}
                                        placeholder="Scan vendor code (e.g. DF400)..."
                                        className="font-mono text-lg"
                                        disabled={isValidating}
                                    />
                                </div>
                                <Button type="submit" disabled={isValidating || !vendorScan.trim()} kind="primary" className="h-12 px-6">
                                    {isValidating ? <InlineLoading /> : 'Lookup'}
                                </Button>
                            </form>
                        )}
                    </div>
                </Tile>

                {/* Lot scan */}
                {vendor && (
                    <Tile className={`border-2 ${lot ? 'border-emerald-300 bg-emerald-50/30' : 'border-slate-200'}`}>
                        <div className="space-y-3">
                            <label className="text-mini uppercase font-semibold text-slate-400 tracking-widest flex items-center gap-1.5 opacity-80">
                                <Barcode size={14} /> Scan Lot Number
                            </label>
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
                                        <span className="text-muted-foreground text-xs">Originating Dispatch</span>
                                        <p className="font-mono text-xs">{lot.dispatch_reference || '— not found —'}</p>
                                    </div>
                                </div>
                            ) : (
                                <form onSubmit={handleLotScan} className="flex gap-2">
                                    <div className="relative flex-1">
                                        <TextInput
                                            id="lot-scan"
                                            ref={lotInputRef}
                                            labelText=""
                                            value={lotScan}
                                            onChange={(e) => setLotScan(e.target.value)}
                                            placeholder="Scan lot barcode..."
                                            className="font-mono text-lg"
                                            disabled={isValidating}
                                        />
                                    </div>
                                    <Button type="submit" disabled={isValidating || !lotScan.trim()} kind="primary" className="h-12 px-6">
                                        {isValidating ? <InlineLoading /> : 'Lookup'}
                                    </Button>
                                </form>
                            )}
                        </div>
                    </Tile>
                )}

                {/* Weights + variance + submit */}
                {lot && (
                    <Tile className="border-2 border-blue-200 bg-blue-50/30">
                        <div className="space-y-4">
                            <label className="text-mini uppercase font-semibold text-slate-600 tracking-widest flex items-center gap-1.5">
                                <Scale size={14} /> Receipt Weights
                            </label>
                            <div className="grid grid-cols-3 gap-3">
                                <TextInput
                                    id="product-weight"
                                    labelText="Product Weight (Kg) *"
                                    type="number"
                                    min="0"
                                    step="0.001"
                                    value={productWeight}
                                    onChange={(e) => {
                                        const v = e.target.value
                                        setProductWeight(v)
                                        const w = parseFloat(v) || 0
                                        const pk = lot?.piece_kgs || 0
                                        if (w > 0 && pk > 0) {
                                            setQtyReceivedNos(String(Math.round(w / pk)))
                                        }
                                    }}
                                    className="font-mono text-lg"
                                    placeholder="0.000"
                                />
                                <TextInput
                                    id="scrap-weight"
                                    labelText="Scrap Weight (Kg) *"
                                    type="number"
                                    min="0"
                                    step="0.001"
                                    value={scrapWeight}
                                    onChange={(e) => setScrapWeight(e.target.value)}
                                    className="font-mono text-lg"
                                    placeholder="0.000"
                                />
                                <TextInput
                                    id="qty-received-nos"
                                    labelText="Qty Received (Nos)"
                                    type="number"
                                    min="0"
                                    value={qtyReceivedNos}
                                    onChange={(e) => setQtyReceivedNos(e.target.value)}
                                    className="font-mono text-lg"
                                    placeholder="0"
                                />
                            </div>

                            {/* Variance section */}
                            <div className={`border-2 rounded-lg p-3 space-y-2 ${
                                varianceFail ? 'border-red-400 bg-red-50' :
                                varianceWarn ? 'border-amber-400 bg-amber-50' :
                                'border-emerald-300 bg-emerald-50/50'
                            }`}>
                                <label className="text-mini uppercase font-semibold flex items-center gap-1.5">
                                    Qty Variance
                                </label>
                                <div className="grid grid-cols-3 gap-3 text-sm">
                                    <div>
                                        <span className="text-muted-foreground text-xs">Despatched</span>
                                        <p className="font-mono font-bold">{lot.qty_despatched_nos.toFixed(0)}</p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground text-xs">Received</span>
                                        <p className="font-mono font-bold">{(parseFloat(qtyReceivedNos) || 0).toFixed(0)}</p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground text-xs">Diff</span>
                                        <p className="font-mono font-bold">
                                            {differenceNos.toFixed(0)} ({differencePct.toFixed(2)}%)
                                        </p>
                                    </div>
                                </div>
                                {varianceFail && (
                                    <p className="text-xs font-semibold text-red-700">
                                        ⚠ Variance {'>'} 5% — confirm with supervisor before submit
                                    </p>
                                )}
                                {varianceWarn && (
                                    <p className="text-xs font-semibold text-amber-700">
                                        Variance 2–5% — within tolerance, double-check counts
                                    </p>
                                )}
                            </div>

                            <div className="bg-blue-100 border border-blue-300 rounded-lg p-3">
                                <p className="text-blue-800 font-semibold text-sm flex items-center gap-2">
                                    <ArrowRight size={16} />
                                    {vendor!.vendor_warehouse_id} → U2-Store - SPP
                                </p>
                            </div>
                            <Button
                                onClick={handleSubmit}
                                disabled={!parseFloat(productWeight) || isSubmitting}
                                kind="primary"
                                size="lg"
                                className="w-full"
                            >
                                {isSubmitting ? (
                                    <InlineLoading description="Receiving..." />
                                ) : (
                                    'Confirm & Receive'
                                )}
                            </Button>
                        </div>
                    </Tile>
                )}
            </div>

            {/* Submission result modal */}
            <Modal
                open={showResultModal}
                onRequestClose={() => setShowResultModal(false)}
                modalHeading={
                    submissionResult?.status === 'Success' ? 'Received' :
                    submissionResult?.status === 'Failed' ? 'Failed' :
                    submissionResult?.status === 'Partial Success' ? 'Partial' :
                    'Processing...'
                }
                primaryButtonText={submissionResult?.status === 'Success' ? 'Done' : 'Close'}
                onRequestSubmit={() => {
                    setShowResultModal(false)
                    if (submissionResult?.status === 'Success') {
                        onComplete?.(submissionResult)
                        reset()
                    }
                }}
                size="sm"
            >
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
                </div>
            </Modal>
        </ProcessScreen>
    )
}
