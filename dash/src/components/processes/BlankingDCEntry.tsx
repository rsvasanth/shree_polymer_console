import { useState, useRef, useEffect, useMemo } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'
import {
    Button,
    ButtonSet,
    TextInput,
    InlineNotification,
    Modal,
    Tile,
    Layer,
    InlineLoading,
    ComboBox,
    Tag,
    Stack,
} from '@carbon/react'
import {
    TrashCan,
    ArrowRight,
    Search,
    AddFilled,
    Layers,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { ScanSequence } from '@/components/carbon/process/ScanSequence'
import { PayloadTable } from '@/components/carbon/process/PayloadTable'
import type { ProcessComponentProps } from '../../lib/processRegistry'
import { comboBoxContainsFilter } from '../../lib/utils'

interface BlankingDraftItem {
    id: string; // Unique UI ID
    sheeting_clip: string;
    compound: string;
    spp_batch_number: string;
    batch_no?: string;
    bin_code: string;
    bin_weight: number;
    gross_weight: number;
    net_weight: number;
    item_to_produce: string;
}

function getFrappeErrorMessage(err: any, fallback: string) {
    const responseData = err?.response?.data || err?.data || {}
    const serverMessages = responseData?._server_messages || err?._server_messages
    if (serverMessages) {
        try {
            const parsed = JSON.parse(serverMessages)
            const first = Array.isArray(parsed) ? parsed[0] : parsed
            const message = typeof first === 'string' ? JSON.parse(first)?.message : first?.message
            if (message) return message
        } catch {
            if (typeof serverMessages === 'string') return serverMessages
        }
    }

    return (
        responseData?.message?.error ||
        responseData?.message?.message ||
        responseData?.exception ||
        err?.message ||
        fallback
    )
}

export function BlankingDCEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {
    const { template } = useProcessTemplate(processCode)
    const processConfig = useMemo(() => {
        try {
            return template?.custom_config ? JSON.parse(template.custom_config) : {}
        } catch {
            return {}
        }
    }, [template])
    const itemGroups: string[] = processConfig.item_groups || ['Mat']

    const [draftItems, setDraftItems] = useState<BlankingDraftItem[]>([])
    const [operator, setOperator] = useState<string>('')
    const [itemToProduce, setItemToProduce] = useState<string>('')

    // Scan states
    const [clipBarcode, setClipBarcode] = useState<string>('')
    const [binBarcode, setBinBarcode] = useState<string>('')
    const [grossWeight, setGrossWeight] = useState<string>('')

    // Active scan resolution
    const [activeClipData, setActiveClipData] = useState<any>(null)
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

    const clipInputRef = useRef<HTMLInputElement>(null)
    const binInputRef = useRef<HTMLInputElement>(null)
    const weightInputRef = useRef<HTMLInputElement>(null)
    const referenceIdRef = useRef<string | null>(null)

    // API Hooks
    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        { required_role: 'Blanker', fallback_to_active: 1 }
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []

    const { data: availableItems } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_items',
        { item_groups: JSON.stringify(itemGroups) },
        `items_${processCode}_${JSON.stringify(itemGroups)}`,
        { revalidateOnFocus: false, revalidateOnMount: true }
    )
    const itemsList = Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message || []

    const { call: validateClip } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_blanking_clip_barcode')
    const { call: validateBin } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_blanking_bin_barcode')
    const { call: initializeSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: executeSubmissionStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')

    const handleClipScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        const barcode = clipBarcode.trim()
        if (!barcode || isValidating) return

        if (!operator || !itemToProduce) {
            setError('Please select operator and item before scanning.')
            return
        }

        if (draftItems.find(d => d.sheeting_clip === barcode)) {
            setError(`Clip ${barcode} has already been scanned.`)
            setClipBarcode('')
            return
        }

        setIsValidating(true)
        setError('')

        try {
            const res = await validateClip({ barcode, item_to_produce: itemToProduce })
            const result = res?.message || res

            if (result?.ok) {
                setActiveClipData(result)
                setTimeout(() => binInputRef.current?.focus(), 100)
            } else {
                setError(result?.error || 'Invalid clip')
            }
        } catch (err: any) {
            setError(getFrappeErrorMessage(err, 'Clip validation failed'))
        } finally {
            setIsValidating(false)
        }
    }

    const handleBinScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        const barcode = binBarcode.trim()
        if (!barcode || isValidating) return

        setIsValidating(true)
        setError('')

        try {
            const res = await validateBin({ barcode })
            const result = res?.message || res

            if (result?.ok) {
                // FIX: Dedup against resolved bin_code (not raw scan barcode)
                // Handles cases where "BLB 1" and "BLB -00001" resolve to the same bin
                if (draftItems.find(d => d.bin_code === result.bin_code)) {
                    setError(`Bin ${result.bin_code} is already in the draft list.`)
                    setBinBarcode('')
                    return
                }
                setActiveBinData(result)
                setTimeout(() => weightInputRef.current?.focus(), 100)
            } else {
                setError(result?.error || 'Invalid bin')
            }
        } catch (err: any) {
            setError(getFrappeErrorMessage(err, 'Bin validation failed'))
        } finally {
            setIsValidating(false)
        }
    }

    const handleAddDraft = () => {
        if (!activeClipData || !activeBinData) {
            setError('Scan a valid clip and blanking bin before adding weight.')
            return
        }

        const gw = parseFloat(grossWeight)
        if (isNaN(gw) || gw <= 0) {
            setError('Please enter a valid Gross Weight')
            return
        }

        if (gw <= activeBinData.bin_weight) {
            setError(`Gross Weight must be greater than Bin Tare Weight (${activeBinData.bin_weight} Kgs)`)
            return
        }

        const nw = gw - activeBinData.bin_weight

        if (nw > activeClipData.qty) {
            setError(`Net weight (${nw.toFixed(2)} Kgs) exceeds available clip quantity (${activeClipData.qty} Kgs)`)
            return
        }

        const draft: BlankingDraftItem = {
            id: Math.random().toString(36).substring(2, 15) + Date.now().toString(36),
            sheeting_clip: activeClipData.sheeting_clip,
            compound: activeClipData.compound,
            spp_batch_number: activeClipData.spp_batch_number,
            bin_code: activeBinData.bin_code,
            bin_weight: activeBinData.bin_weight,
            gross_weight: gw,
            net_weight: nw,
            item_to_produce: itemToProduce
        }

        setDraftItems(prev => [draft, ...prev])

        setActiveClipData(null)
        setActiveBinData(null)
        setClipBarcode('')
        setBinBarcode('')
        setGrossWeight('')
        setError('')

        setTimeout(() => clipInputRef.current?.focus(), 100)
    }

    const handleRemoveAsset = (id: string) => {
        setDraftItems(prev => prev.filter(a => a.id !== id))
    }

    const clearActiveScan = () => {
        setActiveClipData(null)
        setActiveBinData(null)
        setClipBarcode('')
        setBinBarcode('')
        setGrossWeight('')
        setTimeout(() => clipInputRef.current?.focus(), 100)
    }

    const handleSubmit = async () => {
        if (draftItems.length === 0 || !operator || !itemToProduce) return

        setIsSubmitting(true)
        setError('')

        try {
            if (!referenceIdRef.current) referenceIdRef.current = `BDC-${Date.now()}`
            const referenceId = referenceIdRef.current

            const payload = {
                metadata: {
                    process_code: 'BLANKING_DC_ENTRY',
                    reference_id: referenceId,
                    run_as: operator,
                    produced_item: itemToProduce,
                },
                item_to_produce: itemToProduce,
                items: draftItems.map(d => ({
                    sheeting_clip: d.sheeting_clip,
                    compound: d.compound,
                    spp_batch_number: d.spp_batch_number,
                    bin_code: d.bin_code,
                    bin_weight: d.bin_weight,
                    gross_weight: d.gross_weight,
                    net_weight: d.net_weight,
                    item_to_produce: d.item_to_produce,
                })),
            }

            // Step 1: Initialize — creates Console audit record + pending sync logs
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

            // Step 2: Execute each sync target (Bridge + Ops) concurrently
            await Promise.all(
                target_logs.map(async (logInfo: any) => {
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) =>
                            r.target === logInfo.target ? { ...r, status: 'Processing' } : r
                        ),
                    }))
                    try {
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
                    } catch (e: any) {
                        setSubmissionResult((prev: any) => ({
                            ...prev,
                            results: prev.results.map((r: any) =>
                                r.target === logInfo.target ? { ...r, status: 'Failed' } : r
                            ),
                        }))
                    }
                })
            )

            setSubmissionResult((prev: any) => ({ ...prev, status: 'Completed' }))
        } catch (err: any) {
            setError(err.message || 'Submission failed')
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleSuccessClose = () => {
        referenceIdRef.current = null
        setShowSuccessModal(false)
        onComplete?.()
    }

    const totalNetWeight = draftItems.reduce((acc, curr) => acc + curr.net_weight, 0)

    const employeeItems = employeesList.map((e: any) => ({ id: e.name, label: e.employee_name || e.name }))
    const itemItems = itemsList.map((e: any) => ({ id: e.name, label: e.item_code || e.name }))

    const step = activeBinData ? 2 : activeClipData ? 1 : 0
    const itemLocked = draftItems.length > 0

    return (
        <ProcessScreen
            icon={Layers}
            title="Blanking DC Entry"
            subtitle="Consolidate Clips into Blanking Bins"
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
                        disabled={draftItems.length === 0 || isSubmitting}
                    >
                        {isSubmitting ? 'Processing…' : 'Commit transaction'}
                    </Button>
                </ButtonSet>
            }
        >
            <Tile>
                <Layer>
                    <div className="spp-field-row">
                        <ComboBox
                            id="bdc-operator"
                            size="lg"
                            titleText="Operator"
                            items={employeeItems}
                            itemToString={(item: any) => item?.label ?? ''}
                            shouldFilterItem={comboBoxContainsFilter}
                            selectedItem={operator ? employeeItems.find((i: any) => i.id === operator) ?? null : null}
                            onChange={({ selectedItem }: any) => {
                                if (selectedItem) setOperator(selectedItem.id)
                            }}
                            placeholder="Select operator"
                        />
                        <ComboBox
                            id="bdc-item"
                            size="lg"
                            titleText="Item to produce"
                            helperText={itemLocked ? 'Locked while draft rows exist' : undefined}
                            items={itemItems}
                            itemToString={(item: any) => item?.label ?? ''}
                            shouldFilterItem={comboBoxContainsFilter}
                            selectedItem={itemToProduce ? itemItems.find((i: any) => i.id === itemToProduce) ?? null : null}
                            onChange={({ selectedItem }: any) => {
                                if (selectedItem) setItemToProduce(selectedItem.id)
                            }}
                            placeholder="Select item"
                            disabled={itemLocked}
                        />
                    </div>
                </Layer>
            </Tile>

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
                {/* Scan sequence */}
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
                                        label: 'Sheeting clip',
                                        secondaryLabel: activeClipData
                                            ? `${activeClipData.sheeting_clip} · ${activeClipData.compound} · ${activeClipData.qty} kg`
                                            : undefined,
                                    },
                                    {
                                        label: 'Blanking bin',
                                        secondaryLabel: activeBinData
                                            ? `${activeBinData.bin_code} · tare ${activeBinData.bin_weight} kg`
                                            : undefined,
                                    },
                                    { label: 'Gross weight' },
                                ]}
                            />

                            {step === 0 && (
                                <Layer>
                                    <form onSubmit={handleClipScan}>
                                        <Stack gap={4}>
                                            <TextInput
                                                id="bdc-clip-barcode"
                                                ref={clipInputRef}
                                                size="lg"
                                                labelText="Clip barcode"
                                                placeholder="Scan clip barcode"
                                                value={clipBarcode}
                                                onChange={e => setClipBarcode(e.target.value)}
                                                disabled={isValidating || !operator || !itemToProduce}
                                                helperText={!operator || !itemToProduce ? 'Select operator and item first' : undefined}
                                            />
                                            <Button
                                                type="submit"
                                                kind="primary"
                                                size="lg"
                                                renderIcon={Search}
                                                disabled={!clipBarcode || isValidating || !operator || !itemToProduce}
                                            >
                                                {isValidating ? 'Validating…' : 'Validate clip'}
                                            </Button>
                                        </Stack>
                                    </form>
                                </Layer>
                            )}

                            {step === 1 && (
                                <Layer>
                                    <form onSubmit={handleBinScan}>
                                        <Stack gap={4}>
                                            <TextInput
                                                id="bdc-bin-barcode"
                                                ref={binInputRef}
                                                size="lg"
                                                labelText="Bin barcode"
                                                placeholder="Scan bin barcode"
                                                value={binBarcode}
                                                onChange={e => setBinBarcode(e.target.value)}
                                                disabled={isValidating}
                                            />
                                            <div className="spp-row">
                                                <Button
                                                    type="submit"
                                                    kind="primary"
                                                    size="lg"
                                                    renderIcon={Search}
                                                    disabled={!binBarcode || isValidating}
                                                >
                                                    {isValidating ? 'Validating…' : 'Validate bin'}
                                                </Button>
                                                <Button kind="ghost" size="lg" renderIcon={TrashCan} onClick={clearActiveScan}>
                                                    Rescan clip
                                                </Button>
                                            </div>
                                        </Stack>
                                    </form>
                                </Layer>
                            )}

                            {step === 2 && (
                                <Layer>
                                    <Stack gap={4}>
                                        <TextInput
                                            id="bdc-gross-weight"
                                            ref={weightInputRef}
                                            size="lg"
                                            type="number"
                                            labelText="Gross weight (kg)"
                                            placeholder="0.00"
                                            value={grossWeight}
                                            onChange={e => setGrossWeight(e.target.value)}
                                            onKeyDown={e => { if (e.key === 'Enter') handleAddDraft() }}
                                            helperText={
                                                grossWeight && !isNaN(parseFloat(grossWeight))
                                                    ? `Net transfer ${(parseFloat(grossWeight) - activeBinData.bin_weight).toFixed(2)} kg`
                                                    : `Tare weight ${activeBinData.bin_weight} kg`
                                            }
                                        />
                                        <div className="spp-row">
                                            <Button
                                                kind="primary"
                                                size="lg"
                                                renderIcon={AddFilled}
                                                onClick={handleAddDraft}
                                                disabled={!grossWeight}
                                            >
                                                Add to draft
                                            </Button>
                                            <Button
                                                kind="ghost"
                                                size="lg"
                                                renderIcon={TrashCan}
                                                onClick={() => { setActiveBinData(null); setTimeout(() => binInputRef.current?.focus(), 100) }}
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
                        title="Draft payload"
                        meta={`Total net weight ${totalNetWeight.toFixed(2)} kg`}
                        columns={[
                            { key: 'seq', header: '#' },
                            { key: 'bin', header: 'Bin' },
                            { key: 'clip', header: 'Clip' },
                            { key: 'compound', header: 'Compound' },
                            { key: 'batch', header: 'Batch' },
                            { key: 'gross', header: 'Gross (kg)' },
                            { key: 'tare', header: 'Tare (kg)' },
                            { key: 'net', header: 'Net (kg)' },
                        ]}
                        rows={draftItems.map((asset, index) => ({
                            id: asset.id,
                            cells: {
                                seq: draftItems.length - index,
                                bin: asset.bin_code,
                                clip: asset.sheeting_clip,
                                compound: asset.compound,
                                batch: asset.spp_batch_number,
                                gross: asset.gross_weight.toFixed(2),
                                tare: asset.bin_weight.toFixed(2),
                                net: asset.net_weight.toFixed(2),
                            },
                        }))}
                        onRemove={handleRemoveAsset}
                        removeLabel="Remove draft row"
                        emptyTitle="No bins mapped"
                        emptyDescription="Complete the scan sequence on the left to build the transfer manifest."
                    />
                </div>
            </div>

            {/* Submission result */}
            <Modal
                open={showSuccessModal}
                onRequestClose={handleSuccessClose}
                primaryButtonText="Return to Desk"
                onRequestSubmit={handleSuccessClose}
                modalHeading="Manifest Committed"
            >
                <Stack gap={5}>
                    <InlineNotification
                        kind="success"
                        lowContrast
                        hideCloseButton
                        title="Manifest committed"
                        subtitle={`Reference ${submissionResult?.reference_id ?? ''} — material transfer queued for synchronization.`}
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
