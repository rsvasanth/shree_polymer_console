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
    Tag,
    Stack,
} from '@carbon/react'
import {
    TrashCan,
    Package,
    ArrowRight,
    AddFilled,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { ScanSequence } from '@/components/carbon/process/ScanSequence'
import { PayloadTable } from '@/components/carbon/process/PayloadTable'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface BBIDraftItem {
    id: string;
    lot_number: string;
    scan_bin: string;
    job_card: string;
    production_item: string;
    qty_to_manufacture: number;
    press: string;
    mould: string;
    bin: string;
    bin_weight: number;
    compound: string;
    spp_batch_number: string;
    qty: number;
}

export function BlankBinIssueEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [draftItems, setDraftItems] = useState<BBIDraftItem[]>([])

    // Scan states
    const [productionLotBarcode, setProductionLotBarcode] = useState<string>('')
    const [binBarcode, setBinBarcode] = useState<string>('')

    // Active scan resolution
    const [activeJobCard, setActiveJobCard] = useState<any>(null)
    const [activeBinData, setActiveBinData] = useState<any>(null)

    const [isValidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    // Live clock — updates every minute
    const [now, setNow] = useState<Date>(new Date())
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 60_000)
        return () => clearInterval(timer)
    }, [])

    const lotInputRef = useRef<HTMLInputElement>(null)
    const binInputRef = useRef<HTMLInputElement>(null)
    const referenceIdRef = useRef<string | null>(null)

    // API Hooks
    const { call: initializeSubmission } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.initialize_submission'
    )
    const { call: executeSubmissionStep } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.execute_submission_step'
    )
    const { call: validateBBI } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_blank_issue_barcode'
    )

    const handleLotScan = async () => {
        if (!productionLotBarcode.trim()) return

        setIsValidating(true)
        setError('')

        try {
            const result = await validateBBI({
                barcode: productionLotBarcode,
                scan_type: 'scan_lot_number',
                docname: '',
                production_item: null
            })

            const resp = result?.message || result

            if (resp?.ok === true) {
                setActiveJobCard(resp.message)
                setProductionLotBarcode('')
                setTimeout(() => binInputRef.current?.focus(), 100)
            } else {
                setError(resp?.error || 'Lot lookup failed')
                setActiveJobCard(null)
            }
        } catch (e: any) {
            setError(e.message || 'Failed to validate lot number')
            setActiveJobCard(null)
        } finally {
            setIsValidating(false)
        }
    }

    const handleBinScan = async () => {
        if (!binBarcode.trim() || !activeJobCard) return

        setIsValidating(true)
        setError('')

        try {
            const result = await validateBBI({
                barcode: binBarcode,
                scan_type: 'scan_bin',
                docname: '',
                production_item: activeJobCard.production_item
            })

            const resp = result?.message || result

            if (resp?.ok === true) {
                setActiveBinData(resp.message)
                setBinBarcode('')
            } else {
                setError(resp?.error || 'Bin validation failed')
                setActiveBinData(null)
            }
        } catch (e: any) {
            setError(e.message || 'Failed to validate bin')
            setActiveBinData(null)
        } finally {
            setIsValidating(false)
        }
    }

    const handleAddDraft = () => {
        if (!activeJobCard || !activeBinData) return
        if (draftItems.length > 0) {
            setError('Submit the current bin issue before adding another bin.')
            return
        }

        const newItem: BBIDraftItem = {
            id: `BBI-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            lot_number: activeJobCard.lot_number || productionLotBarcode,
            scan_bin: activeBinData.barcode_text || activeBinData.name,
            job_card: activeJobCard.name,
            production_item: activeJobCard.production_item,
            qty_to_manufacture: activeJobCard.for_quantity,
            press: activeJobCard.workstation,
            mould: activeJobCard.mould_reference,
            bin: activeBinData.name || binBarcode,
            bin_weight: activeBinData.bin_weight,
            compound: activeBinData.compound,
            spp_batch_number: activeBinData.spp_batch_number,
            qty: activeBinData.qty,
        }

        setDraftItems(prev => [...prev, newItem])
        setActiveJobCard(null)
        setActiveBinData(null)
        setTimeout(() => lotInputRef.current?.focus(), 100)
    }

    const handleRemoveAsset = (id: string) => {
        setDraftItems(prev => prev.filter(item => item.id !== id))
    }

    const handleSubmit = async () => {
        if (draftItems.length === 0) return

        setIsSubmitting(true)
        setError('')

        try {
            if (!referenceIdRef.current) referenceIdRef.current = `BBI-${Date.now()}`
            const referenceId = referenceIdRef.current

            const payload = {
                metadata: {
                    process_code: 'BLANK_BIN_ISSUE',
                    reference_id: referenceId,
                    // run_as is stamped server-side with the logged-in user.
                },
                context: {
                    scan_production_lot: draftItems[0]?.lot_number,
                    scan_bin: draftItems[0]?.scan_bin,
                    job_card: draftItems[0]?.job_card,
                    production_item: draftItems[0]?.production_item,
                    qty_to_manufacture: draftItems[0]?.qty_to_manufacture,
                    press: draftItems[0]?.press,
                    mould: draftItems[0]?.mould,
                    bin: draftItems[0]?.bin,
                    asset_name: draftItems[0]?.bin,
                    bin_weight: draftItems[0]?.bin_weight,
                    compound: draftItems[0]?.compound,
                    spp_batch_number: draftItems[0]?.spp_batch_number,
                    qty: draftItems[0]?.qty,
                    items: draftItems.map(d => ({
                        job_card: d.job_card,
                        production_item: d.production_item,
                        qty_to_manufacture: d.qty_to_manufacture,
                        press: d.press,
                        mould: d.mould,
                        bin: d.bin,
                        asset_name: d.bin,
                        bin_weight: d.bin_weight,
                        compound: d.compound,
                        spp_batch_number: d.spp_batch_number,
                        qty: d.qty,
                        is_completed: 0,
                    })),
                },
            }

            const initRes = await initializeSubmission({ payload })
            const initResult = initRes?.message || initRes
            if (initResult?.status !== 'Success') {
                throw new Error(initResult?.message || 'Initialization failed')
            }

            const { target_logs, reference_id } = initResult
            setSubmissionResult({
                status: 'Processing',
                reference_id,
                results: target_logs.map((tl: any) => ({ target: tl.target, status: 'Pending' })),
            })
            setShowSuccessModal(true)

            await Promise.all(
                target_logs.map(async (logInfo: any) => {
                    const stepRes = await executeSubmissionStep({
                        log_name: logInfo.log_name,
                        target_info: logInfo,
                    })
                    const stepResult = stepRes?.message || stepRes
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) =>
                            r.target === logInfo.target
                                ? { ...r, status: stepResult?.status || 'Failed' }
                                : r
                        ),
                    }))
                })
            )
        } catch (e: any) {
            setError(e.message || 'Submission failed')
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleSuccessClose = () => {
        setShowSuccessModal(false)
        setDraftItems([])
        setSubmissionResult(null)
        referenceIdRef.current = null
        if (onComplete) onComplete(submissionResult)
    }

    const totalBinWeight = draftItems.reduce((sum, item) => sum + (item.bin_weight || 0), 0)

    // Scan step: 0 = scan lot, 1 = scan bin, 2 = ready to add
    const step = activeBinData ? 2 : activeJobCard ? 1 : 0

    return (
        <ProcessScreen
            icon={Package}
            title="Blank Bin Issue"
            subtitle="Issue Compound Bins to Moulding"
            date={format(now, 'yyyy-MM-dd')}
            time={format(now, 'HH:mm')}
            onCancel={onCancel}
            bodyScrollable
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
                        disabled={draftItems.length === 0 || isSubmitting}
                    >
                        {isSubmitting ? 'Processing…' : 'Commit issue'}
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
                                        label: 'Production lot',
                                        secondaryLabel: activeJobCard
                                            ? `${activeJobCard.name} · ${activeJobCard.production_item}`
                                            : undefined,
                                    },
                                    {
                                        label: 'Compound bin',
                                        secondaryLabel: activeBinData
                                            ? `${activeBinData.name} · ${activeBinData.compound}`
                                            : undefined,
                                    },
                                    { label: 'Add to issue list' },
                                ]}
                            />

                            {step === 0 && (
                                <Layer>
                                    <Stack gap={4}>
                                        <TextInput
                                            id="bbi-lot-barcode"
                                            ref={lotInputRef}
                                            size="lg"
                                            labelText="Production lot barcode"
                                            placeholder="Scan production lot barcode"
                                            value={productionLotBarcode}
                                            onChange={e => setProductionLotBarcode(e.target.value)}
                                            onKeyDown={e => { if (e.key === 'Enter') handleLotScan() }}
                                            disabled={!!activeJobCard}
                                        />
                                        <Button
                                            kind="primary"
                                            size="lg"
                                            onClick={handleLotScan}
                                            disabled={!productionLotBarcode || isValidating || !!activeJobCard}
                                        >
                                            {isValidating ? 'Validating…' : 'Lookup lot'}
                                        </Button>
                                    </Stack>
                                </Layer>
                            )}

                            {step === 1 && activeJobCard && (
                                <Layer>
                                    <Stack gap={4}>
                                        <Stack gap={3}>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Job Card</span>
                                                <span className="spp-kv__value">{activeJobCard.name}</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Item</span>
                                                <span className="spp-kv__value">{activeJobCard.production_item}</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Target Qty</span>
                                                <span className="spp-kv__value">{activeJobCard.for_quantity} Nos</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Press</span>
                                                <span className="spp-kv__value">{activeJobCard.workstation}</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Mould</span>
                                                <span className="spp-kv__value">{activeJobCard.mould_reference || 'N/A'}</span>
                                            </div>
                                        </Stack>

                                        <TextInput
                                            id="bbi-bin-barcode"
                                            ref={binInputRef}
                                            size="lg"
                                            labelText="Compound bin barcode"
                                            placeholder="Scan compound bin barcode"
                                            value={binBarcode}
                                            onChange={e => setBinBarcode(e.target.value)}
                                            onKeyDown={e => { if (e.key === 'Enter') handleBinScan() }}
                                            disabled={!activeJobCard || !!activeBinData}
                                        />
                                        <div className="spp-row">
                                            <Button
                                                kind="primary"
                                                size="lg"
                                                onClick={handleBinScan}
                                                disabled={!binBarcode || isValidating || !activeJobCard || !!activeBinData}
                                            >
                                                {isValidating ? 'Validating…' : 'Validate bin'}
                                            </Button>
                                            <Button
                                                kind="ghost"
                                                size="lg"
                                                renderIcon={TrashCan}
                                                onClick={() => { setActiveJobCard(null); setActiveBinData(null) }}
                                            >
                                                Rescan lot
                                            </Button>
                                        </div>
                                    </Stack>
                                </Layer>
                            )}

                            {step === 2 && activeJobCard && activeBinData && (
                                <Layer>
                                    <Stack gap={4}>
                                        <Stack gap={3}>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Bin</span>
                                                <span className="spp-kv__value">{activeBinData.name}</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Compound</span>
                                                <span className="spp-kv__value">{activeBinData.compound}</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">SPP Batch</span>
                                                <span className="spp-kv__value">{activeBinData.spp_batch_number}</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Net Weight</span>
                                                <span className="spp-kv__value">{activeBinData.bin_weight} kg</span>
                                            </div>
                                            <div className="spp-kv">
                                                <span className="spp-kv__label">Qty</span>
                                                <span className="spp-kv__value">{activeBinData.qty}</span>
                                            </div>
                                        </Stack>
                                        <div className="spp-row">
                                            <Button
                                                kind="primary"
                                                size="lg"
                                                renderIcon={AddFilled}
                                                onClick={handleAddDraft}
                                                disabled={!activeJobCard || !activeBinData}
                                            >
                                                Add bin to issue list
                                            </Button>
                                            <Button
                                                kind="ghost"
                                                size="lg"
                                                renderIcon={TrashCan}
                                                onClick={() => setActiveBinData(null)}
                                            >
                                                Rescan bin
                                            </Button>
                                        </div>
                                    </Stack>
                                </Layer>
                            )}
                        </Stack>
                    </div>
                </Tile>

                {/* Draft payload */}
                <div className="spp-fill-column">
                    <PayloadTable
                        title="Draft issue"
                        meta={`Total bin weight ${totalBinWeight.toFixed(2)} kg`}
                        columns={[
                            { key: 'seq', header: '#' },
                            { key: 'bin', header: 'Bin' },
                            { key: 'compound', header: 'Compound' },
                            { key: 'batch', header: 'Batch' },
                            { key: 'weight', header: 'Weight (kg)' },
                            { key: 'qty', header: 'Qty' },
                        ]}
                        rows={draftItems.map((item, index) => ({
                            id: item.id,
                            cells: {
                                seq: draftItems.length - index,
                                bin: item.bin,
                                compound: item.compound,
                                batch: item.spp_batch_number,
                                weight: item.bin_weight.toFixed(2),
                                qty: item.qty,
                            },
                        }))}
                        onRemove={handleRemoveAsset}
                        removeLabel="Remove draft row"
                        emptyTitle="No bins issued"
                        emptyDescription="Scan a production lot and compound bin to build the issue manifest."
                    />
                </div>
            </div>

            {/* Success Modal */}
            <Modal
                open={showSuccessModal}
                onRequestClose={handleSuccessClose}
                primaryButtonText="Return to Desk"
                onRequestSubmit={handleSuccessClose}
                modalHeading="Bin Issue Committed"
            >
                <Stack gap={5}>
                    <InlineNotification
                        kind="success"
                        lowContrast
                        hideCloseButton
                        title="Bin issue committed"
                        subtitle={`Reference ${submissionResult?.reference_id ?? ''} — bin reservation queued for synchronization.`}
                    />
                    {submissionResult?.results && (
                        <Stack gap={3}>
                            {submissionResult.results.map((r: any) => (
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
                    )}
                </Stack>
            </Modal>
        </ProcessScreen>
    )
}
