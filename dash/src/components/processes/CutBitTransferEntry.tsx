import { useState, useRef, useEffect } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    ButtonSet,
    TextInput,
    Tag,
    InlineNotification,
    Modal,
    ComboBox,
    Stack,
    Tile,
    Layer,
    InlineLoading,
} from '@carbon/react'
import {
    TrashCan,
    DataBase,
    Package,
    ArrowRight,
    Search,
    Grid,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { PayloadTable } from '@/components/carbon/process/PayloadTable'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface ScannedAsset {
    asset_id: string;
    asset_type: 'Clip' | 'Bin';
    mapping_name: string;
    item_code: string;
    item_name: string;
    spp_batch_number: string;
    native_batch_no: string;
    qty: number;
    available_qty: number;
    source_warehouse: string;
}

export function CutBitTransferEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [scannedAssets, setScannedAssets] = useState<ScannedAsset[]>([])
    const [barcodeInput, setBarcodeInput] = useState<string>('')
    const [operator, setOperator] = useState<string>('')
    const [isValidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)
    const [completedAssetCount, setCompletedAssetCount] = useState<number>(0)

    // Live clock — updates every minute
    const [now, setNow] = useState<Date>(new Date())
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 60_000)
        return () => clearInterval(timer)
    }, [])

    const inputRef = useRef<HTMLInputElement>(null)
    const referenceIdRef = useRef<string | null>(null)

    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        { required_role: 'Blanker', fallback_to_active: 1 }
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []
    const operatorListEmpty = availableEmployees !== undefined && employeesList.length === 0

    const { call: validateAsset } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_cut_bit_asset')
    const { call: submitTransfer } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.submit_cut_bit_transfer')

    const handleOperatorSelect = (val: string) => {
        setOperator(val)
        setError('')
        setTimeout(() => inputRef.current?.focus(), 100)
    }

    const handleScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        const barcode = barcodeInput.trim()
        if (!barcode || isValidating) return

        if (!operator) {
            setError('Please select an operator before scanning.')
            return
        }

        if (scannedAssets.find(a => a.asset_id === barcode)) {
            setError(`Asset ${barcode} is already in the list.`)
            setBarcodeInput('')
            return
        }

        setIsValidating(true)
        setError('')

        try {
            const res = await validateAsset({ barcode })
            const result = res?.message || res

            if (result?.status === 'Success') {
                const newAsset: ScannedAsset = {
                    asset_id: result.asset_id,
                    asset_type: result.asset_type,
                    mapping_name: result.mapping_name,
                    item_code: result.item_code,
                    item_name: result.item_name || result.item_code,
                    spp_batch_number: result.spp_batch_number,
                    native_batch_no: result.native_batch_no,
                    qty: result.available_qty,
                    available_qty: result.available_qty,
                    source_warehouse: result.source_warehouse
                }
                setScannedAssets(prev => [newAsset, ...prev])
                setBarcodeInput('')
                inputRef.current?.focus()
            } else {
                setError(result?.message || 'Invalid asset or already transferred')
            }
        } catch (err: any) {
            setError(err.message || 'Validation failed')
        } finally {
            setIsValidating(false)
        }
    }

    const updateAssetQty = (assetId: string, newQty: string) => {
        const val = parseFloat(newQty)
        setScannedAssets(prev => prev.map(a =>
            a.asset_id === assetId ? { ...a, qty: isNaN(val) ? 0 : val } : a
        ))
    }

    const removeAsset = (assetId: string) => {
        setScannedAssets(prev => prev.filter(a => a.asset_id !== assetId))
    }

    const handleSubmit = async () => {
        if (!operator) {
            setError('Please select an operator before submitting.')
            return
        }

        if (scannedAssets.length === 0) {
            setError('No assets scanned. Scan at least one clip or bin.')
            return
        }

        const invalidAssets = scannedAssets.filter(a => a.qty <= 0 || a.qty > a.available_qty)
        if (invalidAssets.length > 0) {
            setError(`Invalid quantity for ${invalidAssets[0].asset_type} ${invalidAssets[0].asset_id}. Must be between 0.001 and ${invalidAssets[0].available_qty} Kg.`)
            return
        }

        setIsSubmitting(true)
        setError('')

        try {
            if (!referenceIdRef.current) referenceIdRef.current = `CBT-${Date.now()}`
            const referenceId = referenceIdRef.current

            const payload = {
                metadata: {
                    reference_id: referenceId,
                    run_as: operator
                },
                items: scannedAssets.map(a => ({
                    item_code: a.item_code,
                    batch_no: a.native_batch_no,
                    native_batch_no: a.native_batch_no,
                    spp_batch_number: a.spp_batch_number,
                    qty: a.qty,
                    asset_id: a.asset_id,
                    asset_type: a.asset_type,
                    mapping_name: a.mapping_name,
                    source_warehouse: a.source_warehouse,
                    clip_name: a.asset_id,
                }))
            }

            const res = await submitTransfer({ payload })
            const result = res?.message || res

            if (result?.status === 'Success' || result?.status === 'Partial Success') {
                setCompletedAssetCount(scannedAssets.length)
                setSubmissionResult(result)
                setShowSuccessModal(true)
            } else {
                setError(result?.message || 'Transfer orchestration failed')
            }
        } catch (err: any) {
            setError(err.message || 'Network error')
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleCloseSuccessModal = () => {
        setShowSuccessModal(false)
        setScannedAssets([])
        referenceIdRef.current = null
        onComplete?.(submissionResult)
    }

    const handleStartNextBatch = () => {
        setShowSuccessModal(false)
        setScannedAssets([])
        setBarcodeInput('')
        setSubmissionResult(null)
        referenceIdRef.current = null
        setTimeout(() => inputRef.current?.focus(), 100)
    }

    const employeeItems = employeesList.map((emp: any) => ({
        id: emp.employee_id,
        label: `${emp.employee_name} (${emp.employee_id})`,
    }))

    // Build rows with editable qty cell
    const tableRows = scannedAssets.map(asset => ({
        id: asset.asset_id,
        cells: {
            asset: (
                <Stack gap={1}>
                    <span>{asset.asset_id}</span>
                    <Tag type="blue" size="sm">{asset.asset_type}</Tag>
                </Stack>
            ),
            material: (
                <Stack gap={1}>
                    <span>{asset.item_name}</span>
                    <span className="spp-text-secondary">{asset.spp_batch_number}</span>
                </Stack>
            ),
            source: <Tag type="outline">{asset.source_warehouse}</Tag>,
            qty: (
                <div className="spp-row">
                    <TextInput
                        id={`qty-${asset.asset_id}`}
                        labelText=""
                        type="number"
                        min={0.001}
                        max={asset.available_qty}
                        step="any"
                        value={String(asset.qty)}
                        onChange={(e) => updateAssetQty(asset.asset_id, e.target.value)}
                        size="sm"
                    />
                    <span className="spp-text-secondary">/ {asset.available_qty}</span>
                </div>
            ),
        },
    }))

    return (
        <ProcessScreen
            icon={Grid}
            title="Cut Bit Transfer"
            subtitle="Material Consolidation — Maturation Flow"
            date={format(now, 'yyyy-MM-dd')}
            time={format(now, 'HH:mm')}
            onCancel={onCancel}
            footerActions={
                <ButtonSet>
                    <Button kind="secondary" size="lg" onClick={() => onCancel?.()} disabled={isSubmitting}>
                        Exit
                    </Button>
                    <Button
                        kind="primary"
                        size="lg"
                        renderIcon={ArrowRight}
                        disabled={scannedAssets.length === 0 || isSubmitting || !operator}
                        onClick={handleSubmit}
                    >
                        {isSubmitting ? 'Processing…' : 'Consolidate & transfer'}
                    </Button>
                </ButtonSet>
            }
        >
            <Tile>
                <div className="spp-field-row">
                    <Layer>
                        <ComboBox
                            id="operator-select"
                            size="lg"
                            titleText="Process Operator"
                            placeholder="Select operator"
                            items={employeeItems}
                            itemToString={(item) => item?.label ?? ''}
                            selectedItem={employeeItems.find((o: any) => o.id === operator) ?? null}
                            onChange={({ selectedItem }) => handleOperatorSelect(selectedItem?.id ?? '')}
                            helperText={
                                operatorListEmpty
                                    ? 'No operators found. Ensure Console Employee rows have user_id set and the "Blanker" role is assigned.'
                                    : undefined
                            }
                        />
                    </Layer>

                    <Layer>
                        <form onSubmit={handleScan}>
                            <Stack gap={4}>
                                <TextInput
                                    id="barcode-input"
                                    ref={inputRef}
                                    size="lg"
                                    labelText="Scan asset barcode"
                                    placeholder={!operator ? 'Select operator first' : 'Scan clip / bin barcode'}
                                    value={barcodeInput}
                                    onChange={(e) => {
                                        setBarcodeInput(e.target.value)
                                        if (error) setError('')
                                    }}
                                    disabled={!operator || isValidating}
                                    autoFocus
                                />
                                <Button
                                    type="submit"
                                    kind="primary"
                                    size="lg"
                                    renderIcon={Search}
                                    disabled={isValidating || !operator || !barcodeInput.trim()}
                                >
                                    {isValidating ? 'Checking…' : 'Add asset'}
                                </Button>
                            </Stack>
                        </form>
                    </Layer>
                </div>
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

            <div className="spp-fill-column">
                <PayloadTable
                    title={`Assets ready for transfer`}
                    meta={`${scannedAssets.length} asset${scannedAssets.length !== 1 ? 's' : ''} queued`}
                    columns={[
                        { key: 'asset', header: 'Asset / Type' },
                        { key: 'material', header: 'Material / Batch' },
                        { key: 'source', header: 'Source WH' },
                        { key: 'qty', header: 'Transfer Qty (kg)' },
                    ]}
                    rows={tableRows}
                    onRemove={removeAsset}
                    removeLabel="Remove asset"
                    emptyTitle="Awaiting asset scan"
                    emptyDescription="Select an operator, then scan clip or bin barcodes to build the transfer batch."
                />

                {scannedAssets.length > 0 && (
                    <Button
                        kind="ghost"
                        size="lg"
                        onClick={() => setScannedAssets([])}
                        disabled={isSubmitting}
                    >
                        Clear batch
                    </Button>
                )}
            </div>

            {/* Orchestration result modal */}
            <Modal
                open={showSuccessModal}
                onRequestClose={handleCloseSuccessModal}
                modalHeading="Consolidation Successful"
                primaryButtonText="Start next batch"
                secondaryButtonText="Done"
                onRequestSubmit={handleStartNextBatch}
                onSecondarySubmit={handleCloseSuccessModal}
                size="sm"
            >
                <Stack gap={5}>
                    <InlineNotification
                        kind="success"
                        lowContrast
                        hideCloseButton
                        title="Transfer complete"
                        subtitle={`${completedAssetCount} asset${completedAssetCount !== 1 ? 's' : ''} moved to the consolidated warehouse.`}
                    />

                    {(submissionResult?.results || []).length > 0 && (
                        <Stack gap={3}>
                            {(submissionResult.results).map((res: any) => (
                                <div key={res.target} className="spp-row spp-row--between">
                                    <div className="spp-row">
                                        {res.target === 'Legacy' ? <DataBase size={16} /> : <Package size={16} />}
                                        <span>{res.target} System</span>
                                    </div>
                                    {res.status === 'Pending' || res.status === 'Processing' ? (
                                        <InlineLoading description={res.status} />
                                    ) : (
                                        <Tag type={res.status === 'Success' ? 'green' : 'red'}>{res.status}</Tag>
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
