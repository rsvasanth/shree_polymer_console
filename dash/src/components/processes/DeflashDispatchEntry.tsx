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
    Box,
    Search,
    Printer,
    TrashCan,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { ScanSequence } from '@/components/carbon/process/ScanSequence'
import { DeflashVendorPanel, stripRedundantCodePrefix } from '@/components/shared/DeflashVendorPanel'
import type { ProcessComponentProps } from '../../lib/processRegistry'

const DEFAULT_TOLERANCE_KG = 0.05  // 50g — legacy convention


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
    source_warehouse: string
    qty: number
    qty_nos: number
    product_weight: number
    piece_kgs: number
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
    const { call: renderGatePass } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.render_deflash_gatepass')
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
                piece_kgs: parseFloat(msg.one_no_qty_equal_kgs) || 0,
            })
            const sysNos = parseInt(msg.qty_nos) || 0
            if (sysNos > 0) setQtyOverride(String(sysNos))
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

        const observedWeight = parseFloat(productWeight)
        if (observedWeight > 0) {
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

    // Determine scan step: 0=vendor, 1=lot, 2=confirm
    const step = lot ? 2 : vendor ? 1 : 0

    return (
        <ProcessScreen
            icon={Box}
            title="Deflash Dispatch Entry"
            subtitle="Send lots to deflashing vendor — U2-Store → Vendor"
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
                        disabled={!lot || !vendor || !parseFloat(qtyOverride) || isSubmitting}
                    >
                        {isSubmitting ? 'Processing…' : 'Confirm & Dispatch'}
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
                                    { label: 'Confirm & dispatch' },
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
                                                placeholder="Scan vendor code (e.g. DF039)"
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
                                                <Button kind="ghost" size="md" renderIcon={TrashCan} onClick={reset}>
                                                    Rescan vendor
                                                </Button>
                                            </div>
                                        </Stack>
                                    </form>
                                </Layer>
                            )}

                            {step === 2 && lot && vendor && (
                                <Layer>
                                    <Stack gap={4}>
                                        <div className="spp-row spp-row--between">
                                            <span className="spp-kv__label">Route</span>
                                            <span className="spp-kv__value">
                                                {lot.source_warehouse} <ArrowRight size={14} /> {vendor.vendor_warehouse_id}
                                            </span>
                                        </div>
                                        <Button kind="ghost" size="md" renderIcon={TrashCan} onClick={reset}>
                                            Rescan all
                                        </Button>
                                    </Stack>
                                </Layer>
                            )}
                        </Stack>
                    </div>
                </Tile>

                {/* Details + confirmation panel */}
                <div className="spp-fill-column">
                    {lot && vendor && (
                        <Stack gap={5}>
                            <DeflashVendorPanel
                                vendorCode={vendor.vendor_code || vendor.vendor_warehouse_id}
                                vendorName={vendor.vendor_name}
                                fromLabel={lot.source_warehouse}
                                toLabel={vendor.vendor_code || vendor.vendor_warehouse_id}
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
                                                <StructuredListCell head>Source</StructuredListCell>
                                                <StructuredListCell>{lot.source_warehouse}</StructuredListCell>
                                            </StructuredListRow>
                                        </StructuredListBody>
                                    </StructuredListWrapper>
                                </div>
                            </Tile>

                            {/* Dispatch quantity */}
                            <Tile className="spp-panel">
                                <div className="spp-panel-header">
                                    <h3 className="spp-panel-header__title">Dispatch quantity</h3>
                                </div>
                                <div className="spp-panel-body spp-panel-body--scroll">
                                    <Layer>
                                        <div className="spp-field-row">
                                            <TextInput
                                                id="qty-override"
                                                size="lg"
                                                labelText="Qty (Nos)"
                                                type="number"
                                                min="0"
                                                value={qtyOverride}
                                                onChange={(e) => setQtyOverride(e.target.value)}
                                                helperText={`From lot: ${lot.qty_nos > 0 ? `${lot.qty_nos} Nos` : lot.qty}`}
                                            />
                                            <TextInput
                                                id="product-weight"
                                                size="lg"
                                                labelText="Product weight (kg)"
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
                                                        setQtyOverride(String(Math.round(w / pk)))
                                                    }
                                                }}
                                                placeholder="0.000"
                                            />
                                        </div>
                                    </Layer>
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
                    submissionResult?.status === 'Success' ? 'Dispatched' :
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
                            title="Dispatch committed"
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
                    {(submissionResult?.status === 'Success' || submissionResult?.status === 'Partial Success') && (
                        <Button
                            kind="secondary"
                            renderIcon={Printer}
                            onClick={async () => {
                                try {
                                    const res = await renderGatePass({ reference_id: submissionResult?.reference_id }) as any
                                    const html = res?.message ?? res
                                    if (!html || typeof html !== 'string') { setError('Could not render the gate pass'); return }
                                    const w = window.open('', '_blank', 'width=980,height=720')
                                    if (!w) { setError('Popup blocked — allow popups to print the gate pass'); return }
                                    w.document.write(html); w.document.close(); w.focus()
                                    setTimeout(() => w.print(), 300)
                                } catch (e: any) {
                                    setError(e?.message || 'Failed to render the gate pass')
                                }
                            }}
                        >
                            Print gate pass
                        </Button>
                    )}
                </Stack>
            </Modal>

            {/* Weight mismatch warning dialog */}
            <Modal
                open={showMismatchDialog}
                onRequestClose={() => { setShowMismatchDialog(false); setMismatchInfo(null) }}
                modalHeading="Weight Mismatch Detected"
                primaryButtonText="Proceed & Log Mismatch"
                secondaryButtonText="Cancel Dispatch"
                onRequestSubmit={handleMismatchConfirm}
                onSecondarySubmit={() => { setShowMismatchDialog(false); setMismatchInfo(null) }}
                size="sm"
                danger
            >
                <Stack gap={4}>
                    <InlineNotification
                        kind="warning"
                        lowContrast
                        hideCloseButton
                        title="Tolerance exceeded"
                        subtitle={`The observed weight differs from the system weight by more than ${DEFAULT_TOLERANCE_KG * 1000}g. A Weight Mismatch Tracker entry will be created for audit.`}
                    />
                    {mismatchInfo && (
                        <div className="spp-field-row">
                            <div className="spp-kv">
                                <span className="spp-kv__label">System weight (kg)</span>
                                <span className="spp-kv__value">{mismatchInfo.systemWeight.toFixed(3)}</span>
                            </div>
                            <div className="spp-kv">
                                <span className="spp-kv__label">Observed weight (kg)</span>
                                <span className="spp-kv__value">{mismatchInfo.observedWeight.toFixed(3)}</span>
                            </div>
                            <div className="spp-kv">
                                <span className="spp-kv__label">Difference (kg)</span>
                                <span className="spp-kv__value">
                                    {mismatchInfo.difference >= 0 ? '+' : ''}{mismatchInfo.difference.toFixed(3)}
                                </span>
                            </div>
                            <div className="spp-kv">
                                <span className="spp-kv__label">Tolerance (kg)</span>
                                <span className="spp-kv__value">{mismatchInfo.tolerance.toFixed(3)}</span>
                            </div>
                        </div>
                    )}
                </Stack>
            </Modal>
        </ProcessScreen>
    )
}
