import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    ButtonSet,
    TextInput,
    InlineNotification,
    Modal,
    Tile,
    Layer,
    InlineLoading,
    Stack,
    Tag,
    StructuredListWrapper,
    StructuredListBody,
    StructuredListRow,
    StructuredListCell,
} from '@carbon/react'
import {
    ArrowRight,
    Package,
    Search,
    TrashCan,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { ScanSequence } from '@/components/carbon/process/ScanSequence'
import { DeflashVendorPanel, stripRedundantCodePrefix } from '@/components/shared/DeflashVendorPanel'
import type { ProcessComponentProps } from '../../lib/processRegistry'


interface VendorInfo {
    vendor_warehouse_id: string
    vendor_warehouse: string
    vendor_code?: string
    vendor_name?: string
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
    dispatched_weight: number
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
                vendor_code: msg.vendor_code,
                vendor_name: msg.vendor_name,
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
                dispatched_weight: parseFloat(msg.product_weight) || 0,
                piece_kgs: parseFloat(msg.one_no_qty_equal_kgs) || 0,
            })
            // Leave the editable Product weight + Qty blank: the operator enters
            // the ACTUAL weighed value here. The dispatched (available) weight is
            // shown read-only in Lot details for reference, so the two are no
            // longer conflated in one field.
            setProductWeight('')
            setQtyReceivedNos('')
            if (msg.vendor_warehouse_id) {
                setVendor({
                    vendor_warehouse_id: msg.vendor_warehouse_id,
                    vendor_warehouse: msg.vendor_warehouse || msg.vendor_warehouse_id,
                    vendor_code: msg.vendor_code,
                    vendor_name: msg.vendor_name,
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
        const received = parseFloat(productWeight) || 0
        if (received <= 0) {
            setError('Received weight must be greater than zero')
            return
        }
        // Deflashing only removes flash (scrap) — the received PRODUCT can never
        // weigh more than what was dispatched to the vendor. Allowing it drives
        // the vendor-warehouse FG batch negative on the Ops leg (live: Batch
        // T26G16X03 negative -0.012 in "Deflashing Vendors - SPP"), failing the
        // whole submission. Block it here with the dispatched figure so the
        // operator can re-check the scale, rather than letting Ops reject it.
        // Tiny float epsilon so an exact-match reading isn't falsely blocked.
        if (lot.dispatched_weight > 0 && received > lot.dispatched_weight + 1e-6) {
            setError(
                `Received weight ${received.toFixed(3)} Kg exceeds the dispatched ${lot.dispatched_weight.toFixed(3)} Kg. ` +
                `Deflashing can only remove material — re-check the scale.`
            )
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

    // Determine scan step: 0=vendor, 1=lot, 2=confirm
    const step = lot ? 2 : vendor ? 1 : 0

    return (
        <ProcessScreen
            icon={Package}
            title="Deflash Receiving Entry"
            subtitle="Receive deflashed lots from vendor — Vendor → U2-Store"
            date={format(now, 'yyyy-MM-dd')}
            time={format(now, 'HH:mm')}
            onCancel={onCancel}
            footerActions={
                <ButtonSet>
                    <Button kind="secondary" size="lg" onClick={onCancel} disabled={isSubmitting}>
                        Abort process
                    </Button>
                    <Button
                        kind="primary"
                        size="lg"
                        renderIcon={ArrowRight}
                        onClick={handleSubmit}
                        disabled={!lot || !vendor || !parseFloat(productWeight) || isSubmitting}
                    >
                        {isSubmitting ? 'Processing…' : 'Confirm & Receive'}
                    </Button>
                </ButtonSet>
            }
        >
            {error && (
                <InlineNotification
                    kind="error"
                    lowContrast
                    hideCloseButton
                    title="Cannot continue"
                    subtitle={error}
                />
            )}

            <div className="spp-columns">
                {/* Scan sequence panel */}
                <Tile className="spp-side-panel spp-panel">
                    <div className="spp-panel-header">
                        <h3 className="spp-panel-header__title">Scan sequence</h3>
                    </div>
                    <div className="spp-panel-body spp-panel-body--scroll">
                        <Stack gap={6}>
                            <ScanSequence
                                currentIndex={step}
                                steps={[
                                    {
                                        label: 'Deflashing vendor',
                                        secondaryLabel: vendor
                                            ? vendor.vendor_name && vendor.vendor_code
                                                ? `${vendor.vendor_code} · ${stripRedundantCodePrefix(vendor.vendor_name, vendor.vendor_code)}`
                                                : vendor.vendor_warehouse_id
                                            : undefined,
                                    },
                                    {
                                        label: 'Lot number',
                                        secondaryLabel: lot
                                            ? `${lot.lot_no} · ${lot.production_item || lot.item_code}`
                                            : undefined,
                                    },
                                    { label: 'Confirm & receive' },
                                ]}
                            />

                            {step === 0 && (
                                <Layer>
                                    <form onSubmit={handleVendorScan}>
                                        <Stack gap={4}>
                                            <TextInput
                                                id="vendor-scan"
                                                ref={vendorInputRef}
                                                size="lg"
                                                labelText="Vendor code"
                                                placeholder="Scan vendor code (e.g. DF400)"
                                                value={vendorScan}
                                                onChange={(e) => setVendorScan(e.target.value)}
                                                disabled={isValidating}
                                            />
                                            <Button
                                                type="submit"
                                                kind="primary"
                                                size="lg"
                                                renderIcon={Search}
                                                disabled={isValidating || !vendorScan.trim()}
                                            >
                                                {isValidating ? 'Validating…' : 'Validate vendor'}
                                            </Button>
                                        </Stack>
                                    </form>
                                </Layer>
                            )}

                            {step === 1 && (
                                <Layer>
                                    <form onSubmit={handleLotScan}>
                                        <Stack gap={4}>
                                            <TextInput
                                                id="lot-scan"
                                                ref={lotInputRef}
                                                size="lg"
                                                labelText="Lot number"
                                                placeholder="Scan lot barcode"
                                                value={lotScan}
                                                onChange={(e) => setLotScan(e.target.value)}
                                                disabled={isValidating}
                                            />
                                            <div className="spp-row">
                                                <Button
                                                    type="submit"
                                                    kind="primary"
                                                    size="lg"
                                                    renderIcon={Search}
                                                    disabled={isValidating || !lotScan.trim()}
                                                >
                                                    {isValidating ? 'Validating…' : 'Validate lot'}
                                                </Button>
                                                <Button kind="ghost" size="lg" renderIcon={TrashCan} onClick={reset}>
                                                    Rescan vendor
                                                </Button>
                                            </div>
                                        </Stack>
                                    </form>
                                </Layer>
                            )}

                            {step === 2 && lot && vendor && (
                                <Stack gap={4}>
                                    <div className="spp-row spp-row--between">
                                        <span className="spp-kv__label">Route</span>
                                        <span className="spp-kv__value">
                                            {vendor.vendor_warehouse_id} <ArrowRight size={14} /> U2-Store - SPP
                                        </span>
                                    </div>
                                    <Button kind="ghost" size="lg" renderIcon={TrashCan} onClick={reset}>
                                        Rescan all
                                    </Button>
                                </Stack>
                            )}
                        </Stack>
                    </div>
                </Tile>

                {/* Details + weights panel */}
                <div className="spp-fill-column">
                    {lot && vendor && (
                        <Stack gap={5}>
                            <DeflashVendorPanel
                                vendorCode={vendor.vendor_code || vendor.vendor_warehouse_id}
                                vendorName={vendor.vendor_name}
                                fromLabel={vendor.vendor_code || vendor.vendor_warehouse_id}
                                toLabel="U2-Store - SPP"
                            />

                            {/* Lot details */}
                            <Tile className="spp-panel">
                                <div className="spp-panel-header">
                                    <h3 className="spp-panel-header__title">Lot details</h3>
                                </div>
                                <div className="spp-panel-body spp-panel-body--scroll">
                                    <StructuredListWrapper>
                                        <StructuredListBody>
                                            <StructuredListRow>
                                                <StructuredListCell head>Lot</StructuredListCell>
                                                <StructuredListCell>{lot.lot_no}</StructuredListCell>
                                                <StructuredListCell head>Item</StructuredListCell>
                                                <StructuredListCell>{lot.production_item || lot.item_code}</StructuredListCell>
                                            </StructuredListRow>
                                            <StructuredListRow>
                                                <StructuredListCell head>SPP Batch</StructuredListCell>
                                                <StructuredListCell>{lot.spp_batch_number}</StructuredListCell>
                                                <StructuredListCell head>Dispatch Ref</StructuredListCell>
                                                <StructuredListCell>{lot.dispatch_reference || '— not found —'}</StructuredListCell>
                                            </StructuredListRow>
                                            <StructuredListRow>
                                                <StructuredListCell head>Dispatched weight</StructuredListCell>
                                                <StructuredListCell>
                                                    {lot.dispatched_weight > 0 ? `${lot.dispatched_weight.toFixed(3)} Kg` : '—'}
                                                </StructuredListCell>
                                                <StructuredListCell head>Dispatched qty</StructuredListCell>
                                                <StructuredListCell>
                                                    {lot.qty_despatched_nos > 0 ? `${lot.qty_despatched_nos} Nos` : '—'}
                                                </StructuredListCell>
                                            </StructuredListRow>
                                        </StructuredListBody>
                                    </StructuredListWrapper>
                                </div>
                            </Tile>

                            {/* Receipt weights */}
                            <Tile className="spp-panel">
                                <div className="spp-panel-header">
                                    <h3 className="spp-panel-header__title">Receipt weights</h3>
                                </div>
                                <div className="spp-panel-body spp-panel-body--scroll">
                                    <Layer>
                                        <div className="spp-field-row">
                                            <TextInput
                                                id="product-weight"
                                                size="lg"
                                                labelText="Received weight (kg) *"
                                                helperText={lot.dispatched_weight > 0 ? `Dispatched: ${lot.dispatched_weight.toFixed(3)} Kg` : undefined}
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
                                                placeholder="0.000"
                                            />
                                            <TextInput
                                                id="scrap-weight"
                                                size="lg"
                                                labelText="Scrap weight (kg) *"
                                                type="number"
                                                min="0"
                                                step="0.001"
                                                value={scrapWeight}
                                                onChange={(e) => setScrapWeight(e.target.value)}
                                                placeholder="0.000"
                                            />
                                            <TextInput
                                                id="qty-received-nos"
                                                size="lg"
                                                labelText="Qty received (Nos)"
                                                type="number"
                                                min="0"
                                                value={qtyReceivedNos}
                                                onChange={(e) => setQtyReceivedNos(e.target.value)}
                                                placeholder="0"
                                            />
                                        </div>
                                    </Layer>
                                </div>
                            </Tile>

                            {/* Qty variance */}
                            <Tile className="spp-panel">
                                <div className="spp-panel-header">
                                    <h3 className="spp-panel-header__title">Qty variance</h3>
                                </div>
                                <div className="spp-panel-body spp-panel-body--scroll">
                                    <Stack gap={4}>
                                        {varianceFail && (
                                            <InlineNotification
                                                kind="error"
                                                lowContrast
                                                hideCloseButton
                                                title="Variance > 5%"
                                                subtitle="Confirm with supervisor before submitting."
                                            />
                                        )}
                                        {varianceWarn && !varianceFail && (
                                            <InlineNotification
                                                kind="warning"
                                                lowContrast
                                                hideCloseButton
                                                title="Variance 2–5%"
                                                subtitle="Within tolerance — double-check counts."
                                            />
                                        )}
                                        <div className="spp-field-row">
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Despatched</span>
                                                <span className="spp-kv__value">{lot.qty_despatched_nos.toFixed(0)} Nos</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Received</span>
                                                <span className="spp-kv__value">{(parseFloat(qtyReceivedNos) || 0).toFixed(0)} Nos</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Difference</span>
                                                <span className="spp-kv__value">
                                                    {differenceNos.toFixed(0)} ({differencePct.toFixed(2)}%)
                                                </span>
                                            </div>
                                        </div>
                                    </Stack>
                                </div>
                            </Tile>
                        </Stack>
                    )}
                </div>
            </div>

            {/* Submission result modal */}
            <Modal
                open={showResultModal}
                onRequestClose={() => setShowResultModal(false)}
                modalHeading={
                    submissionResult?.status === 'Success' ? 'Received' :
                    submissionResult?.status === 'Failed' ? 'Failed' :
                    submissionResult?.status === 'Partial Success' ? 'Partial success' :
                    'Processing…'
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
                <Stack gap={4}>
                    {submissionResult?.reference_id && (
                        <InlineNotification
                            kind="success"
                            lowContrast
                            hideCloseButton
                            title="Receipt committed"
                            subtitle={`Reference ${submissionResult.reference_id}`}
                        />
                    )}
                    {submissionResult?.results?.map((r: any) => (
                        <div key={r.target} className="spp-row spp-row--between">
                            <span>{r.target}</span>
                            {r.status === 'Pending' || r.status === 'Processing' ? (
                                <InlineLoading description={r.status} />
                            ) : (
                                <Tag type={r.status === 'Success' ? 'green' : 'red'}>{r.status}</Tag>
                            )}
                        </div>
                    ))}
                </Stack>
            </Modal>
        </ProcessScreen>
    )
}
