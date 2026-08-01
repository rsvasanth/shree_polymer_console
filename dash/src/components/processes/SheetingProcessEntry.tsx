import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall, useFrappeGetCall } from 'frappe-react-sdk'
import {
    Button,
    ButtonSet,
    TextInput,
    InlineNotification,
    InlineLoading,
    Layer,
    Tag,
    Tile,
    ComboBox,
    Modal,
    Stack,
    Checkbox,
} from '@carbon/react'
import {
    CheckmarkFilled,
    Barcode,
    DataBase,
    Package,
    ArrowRight,
    Search,
    Layers,
    Grid,
    Add,
    TrashCan,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { IconButton } from '@/components/shared/IconButton'
import { ScanSequence } from '@/components/carbon/process/ScanSequence'
import { PayloadTable } from '@/components/carbon/process/PayloadTable'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface TaggedClip {
    sheeting_clip: string;
    clip_no: string;
    qty: number;
}

interface ScannedItem {
    barcode: string;
    item_code: string;
    batch_no: string;
    qty: number;
    available_qty: number;
    is_cut_bit: boolean;
    warehouse: string;
}

import { useProcessTemplate } from '@/hooks/useProcessTemplate'

export function SheetingProcessEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {
    const { template, isLoading } = useProcessTemplate(processCode)
    const [currentStep, setCurrentStep] = useState<'operator' | 'mix_batch' | 'cut_bit' | 'clip_tagging' | 'submitting'>('operator')
    const [operator, setOperator] = useState<string>('')
    const [operatorName, setOperatorName] = useState<string>('')
    const [mixBatchBarcode, setMixBatchBarcode] = useState<string>('')
    const [mixBatchInfo, setMixBatchInfo] = useState<any>(null)
    const [scannedItems, setScannedItems] = useState<ScannedItem[]>([])
    const [taggedClips, setTaggedClips] = useState<TaggedClip[]>([])
    const [totalQty, setTotalQty] = useState<string>('')
    const [availableQty, setAvailableQty] = useState<number>(0)
    const [barcodeInput, setBarcodeInput] = useState<string>('')
    const [isScanning, setIsScanning] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)
    // Full-cut consumption: some batches are consumed entirely as cut-bit, so the
    // cut-bit qty legitimately exceeds the compound qty. Off by default (the
    // cut-bit <= compound guard stays on); operator opts in per entry.
    const [allowCutBitExceed, setAllowCutBitExceed] = useState<boolean>(false)

    // API Hooks
    // fallback_to_active=1: keep the dropdown populated when role-data drift
    // (Console User.roles missing the literal "Mill Operator" string OR
    // Console Employee.user_id unpopulated) would otherwise leave it empty.
    // Function logs a server-side warning when the fallback fires, so the
    // data gap is diagnosable. See Obsidian: Wave 1 / 02 Sheeting Process / S0.
    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        { required_role: 'Mill Operator', fallback_to_active: 1 }
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []
    const operatorListEmpty = availableEmployees !== undefined && employeesList.length === 0

    const { call: validateStock } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_mix_batch_for_sheeting')
    const { call: validateClip } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_sheeting_clip')
    const { call: submitProcess } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.submit_sheeting_process')

    const inputRef = useRef<HTMLInputElement>(null)

    const employeeOptions = employeesList.map((emp: any) => ({
        value: emp.employee_id,
        label: `${emp.employee_name} (${emp.employee_id})`,
    }))

    const handleOperatorSelect = (employeeId: string) => {
        setOperator(employeeId)
        const emp = employeesList.find((e: any) => e.employee_id === employeeId)
        if (emp) {
            setOperatorName(emp.employee_name)
            setCurrentStep('mix_batch')
            setError('')
        }
    }

    const handleMixBatchScan = async (barcode: string) => {
        setIsScanning(true)
        setError('')
        try {
            const res = await validateStock({ barcode })
            const result = res?.message || res
            if (result?.status === 'Success') {
                const stockQty = Number(result.stock.available_qty || result.stock.actual_qty || 0)
                const isCutBit = barcode.toUpperCase().startsWith('CB_')

                if (isCutBit) {
                    // Cut bit item: add to scanned items, update total
                    if (scannedItems.some(i => i.is_cut_bit)) {
                        setError('A cut bit item has already been scanned.')
                        setBarcodeInput('')
                        return
                    }
                    if (!mixBatchInfo) {
                        setError('Please scan the primary compound batch first.')
                        setBarcodeInput('')
                        return
                    }
                    if (result.stock.item_code !== mixBatchInfo.item_code) {
                        setError(`Cut bit item (${result.stock.item_code}) must match compound item (${mixBatchInfo.item_code}).`)
                        setBarcodeInput('')
                        return
                    }
                    const newItem: ScannedItem = {
                        barcode,
                        item_code: result.stock.item_code,
                        batch_no: result.stock.batch_no || barcode,
                        qty: stockQty,
                        available_qty: stockQty,
                        is_cut_bit: true,
                        warehouse: 'Cutbit - SPP'
                    }
                    setScannedItems(prev => [...prev, newItem])
                    const newTotal = scannedItems.reduce((sum, i) => sum + i.qty, 0) + stockQty
                    setAvailableQty(newTotal)
                    setTotalQty(newTotal.toString())
                    // Automatically proceed to tagging after adding cut bit
                    setCurrentStep('clip_tagging')
                } else {
                    // Primary compound batch
                    setMixBatchInfo(result.stock)
                    setMixBatchBarcode(barcode)
                    const newItem: ScannedItem = {
                        barcode,
                        item_code: result.stock.item_code,
                        batch_no: result.stock.batch_no || barcode,
                        qty: stockQty,
                        available_qty: stockQty,
                        is_cut_bit: false,
                        warehouse: 'Compound - SPP'
                    }
                    setScannedItems([newItem])  // Reset items with primary
                    setAvailableQty(stockQty)
                    setTotalQty(stockQty.toString())
                    setCurrentStep('cut_bit')
                }
                setBarcodeInput('')
            } else {
                setError(result?.message || 'Stock validation failed')
            }
        } catch (err: any) {
            setError(err.message || 'Network error')
        } finally {
            setIsScanning(false)
        }
    }

    const handleClipScan = async (barcode: string) => {
        if (isScanning) return
        setIsScanning(true)
        setError('')
        try {
            const res = await validateClip({ barcode })
            const result = res?.message || res
            if (result?.status === 'Success') {
                const clipName = result.clip.name
                if (taggedClips.some(c => c.sheeting_clip === clipName)) {
                    setError(`Clip ${result.clip.clip_name} is already in the tagging table.`)
                    setBarcodeInput('')
                    return
                }
                setTaggedClips(prev => [...prev, {
                    sheeting_clip: clipName,
                    clip_no: result.clip.clip_name,
                    qty: 0  // Clips are tags, qty is shared
                }])
                setBarcodeInput('')
            } else {
                setError(result?.message || 'Invalid clip barcode')
            }
        } catch (err: any) {
            setError(err.message || 'Validation failed')
        } finally {
            setIsScanning(false)
        }
    }

    const handleItemQtyChange = (barcode: string, newQty: string) => {
        const val = parseFloat(newQty)
        const updated = scannedItems.map(i => i.barcode === barcode ? { ...i, qty: isNaN(val) ? 0 : val } : i)

        // GAP-2 Validation: cut bit qty should not exceed compound qty
        const compoundQty = updated.find(i => !i.is_cut_bit)?.qty || 0
        const cutBitQty = updated.filter(i => i.is_cut_bit).reduce((sum, i) => sum + i.qty, 0)

        if (!allowCutBitExceed && cutBitQty > compoundQty) {
            setError(`Cut bit quantity (${cutBitQty} Kg) cannot exceed primary compound quantity (${compoundQty} Kg). Enable "Full-cut consumption" to override.`)
            return
        } else {
            setError('')
        }

        setScannedItems(updated)
        // Recalculate total
        const newTotal = updated.reduce((sum, i) => sum + i.qty, 0)
        setTotalQty(newTotal.toString())
    }

    const removeItem = (barcode: string) => {
        setScannedItems(prev => {
            const updated = prev.filter(i => i.barcode !== barcode)
            const newTotal = updated.reduce((sum, i) => sum + i.qty, 0)
            setAvailableQty(newTotal)
            setTotalQty(newTotal.toString())
            return updated
        })
    }

    const handleGlobalScan = (e: React.FormEvent) => {
        e.preventDefault()
        const code = barcodeInput.trim()
        if (!code) return

        if (currentStep === 'mix_batch') {
            if (code.toUpperCase().startsWith('CB_')) {
                setError("Please scan the primary compound batch first.")
                setBarcodeInput('')
            } else {
                handleMixBatchScan(code)
            }
        } else if (currentStep === 'cut_bit') {
            if (code.toUpperCase().startsWith('CB_')) {
                handleMixBatchScan(code)
            } else {
                setError("Please scan a cut bit (CB_...) or click Skip.")
                setBarcodeInput('')
            }
        } else if (currentStep === 'clip_tagging') {
            if (code.toUpperCase().startsWith('CB_')) {
                setError("Cut bit can only be added in the previous step.")
                setBarcodeInput('')
            } else {
                handleClipScan(code)
            }
        }
    }


    const handleSubmit = async () => {
        if (!operator || !mixBatchBarcode || taggedClips.length === 0 || !totalQty) {
            setError('Please complete all fields and tag at least one clip.')
            return
        }
        const qtyVal = parseFloat(totalQty)
        if (isNaN(qtyVal) || qtyVal <= 0) {
            setError('Qty to process must be greater than zero.')
            return
        }
        if (qtyVal > availableQty) {
            setError(`Qty to process (${qtyVal}) exceeds available stock (${availableQty}).`)
            return
        }

        // GAP-2 Validation before submit
        const compoundQty = scannedItems.find(i => !i.is_cut_bit)?.qty || 0
        const cutBitQty = scannedItems.filter(i => i.is_cut_bit).reduce((sum, i) => sum + i.qty, 0)
        if (!allowCutBitExceed && cutBitQty > compoundQty) {
            setError(`Cut bit quantity (${cutBitQty} Kg) cannot exceed primary compound quantity (${compoundQty} Kg). Enable "Full-cut consumption" to override.`)
            return
        }

        setCurrentStep('submitting')
        setError('')
        try {
            const payload = {
                metadata: {
                    process_code: processCode,
                    reference_id: `SHT-${format(new Date(), 'yyyyMMdd')}-${mixBatchBarcode.slice(-4)}`,
                    run_as: operator
                },
                config: {
                    source_warehouse: opsSourceWarehouse,
                    target_warehouse: opsTargetWarehouse,
                    legacy_source_warehouse: legacySourceWarehouse,
                    legacy_target_warehouse: legacyTargetWarehouse,
                },
                stock_entry_data: {
                    posting_date: format(new Date(), 'yyyy-MM-dd'),
                    posting_time: format(new Date(), 'HH:mm:ss'),
                    item_code: mixBatchInfo.item_code,
                    qty: parseFloat(totalQty),
                    batch_no: mixBatchInfo.batch_no || mixBatchBarcode,
                    spp_batch_number: mixBatchBarcode,
                    from_warehouse: opsSourceWarehouse,
                    to_warehouse: opsTargetWarehouse,
                },
                items: scannedItems.map(i => ({
                    item_code: i.item_code,
                    batch_no: i.batch_no,
                    qty: i.qty,
                    spp_batch_number: i.barcode,
                    // GAP-1: persist the mix_barcode in the child row so bridge never reconstructs
                    // Legacy format: item_code + "_" + spp_batch_no (strips sheeting suffix if any)
                    mix_barcode: `${i.item_code}_${i.barcode}`,
                    is_cut_bit_item: i.is_cut_bit ? 1 : 0,
                    s_warehouse: i.warehouse
                })),
                tagged_clips: taggedClips.map(c => ({
                    sheeting_clip: c.sheeting_clip,
                    clip_no: c.clip_no,
                    qty: parseFloat(totalQty)
                })),
                legacy_payload: {
                    operator,
                    mix_barcode: mixBatchBarcode,
                    clips: taggedClips.map(c => c.sheeting_clip),
                    qty: parseFloat(totalQty),
                    items: scannedItems.map(i => ({
                        // GAP-1: legacy mix_barcode format = item_code + "_" + spp_batch_no
                        mix_barcode: `${i.item_code}_${i.barcode}`,
                        item_code: i.item_code,
                        qty: i.qty,
                        spp_batch_number: i.barcode,
                        is_cut_bit_item: i.is_cut_bit ? 1 : 0
                    }))
                }
            }
            const res = await submitProcess({ payload })
            const result = res?.message || res
            if (result?.status === 'Success' || result?.status === 'Partial Success') {
                setSubmissionResult(result)
                setShowSuccessModal(true)
            } else {
                setError(result?.message || 'Submission failed')
                setCurrentStep('clip_tagging')
            }
        } catch (err: any) {
            setError(err.message || 'Network error')
            setCurrentStep('clip_tagging')
        }
    }

    if (isLoading) {
        return (
            <div className="spp-empty-state">
                <InlineLoading description="Loading template..." />
            </div>
        )
    }

    if (!template) {
        return (
            <Stack gap={5} className="spp-process-body">
                <InlineNotification
                    kind="error"
                    lowContrast
                    hideCloseButton
                    title="Template Error"
                    subtitle={`Failed to load process template for ${processCode}`}
                />
                <div className="spp-actions-end">
                    <Button kind="secondary" onClick={onCancel}>Back to Dashboard</Button>
                </div>
            </Stack>
        )
    }

    const warehouses = template.warehouses || []
    const sourceConfig = warehouses.find((w: any) => w.purpose === 'Source')
    const targetConfig = warehouses.find((w: any) => w.purpose === 'Target')

    const opsSourceWarehouse = sourceConfig?.ops_warehouse || template.ops_default_source_warehouse || template.source_warehouse || ""
    const opsTargetWarehouse = targetConfig?.ops_warehouse || template.target_warehouse || ""

    const legacySourceWarehouse = sourceConfig?.legacy_warehouse || template.source_warehouse || ""
    const legacyTargetWarehouse = targetConfig?.legacy_warehouse || template.target_warehouse || ""

    const removeClip = (clipId: string) => {
        setTaggedClips(prev => prev.filter(c => c.sheeting_clip !== clipId))
    }

    const reset = () => {
        setCurrentStep('operator')
        setOperator('')
        setOperatorName('')
        setMixBatchBarcode('')
        setMixBatchInfo(null)
        setScannedItems([])
        setTaggedClips([])
        setBarcodeInput('')
        setError('')
    }

    // Derive wizard step index for ScanSequence
    const wizardStepIndex =
        currentStep === 'operator' ? 0
        : currentStep === 'mix_batch' ? 1
        : currentStep === 'cut_bit' ? 2
        : 3  // clip_tagging or submitting

    return (
        <ProcessScreen
            icon={Grid}
            title="Sheeting Process"
            subtitle="Maturation Prep — Conversion Station"
            date={format(new Date(), 'yyyy-MM-dd')}
            time={format(new Date(), 'HH:mm')}
            onCancel={onCancel}
            footerActions={
                <ButtonSet>
                    <Button
                        kind="secondary"
                        size="lg"
                        onClick={reset}
                        disabled={currentStep !== 'clip_tagging'}
                    >
                        Reset Process
                    </Button>
                    <Button
                        kind="primary"
                        size="lg"
                        renderIcon={ArrowRight}
                        onClick={handleSubmit}
                        disabled={taggedClips.length === 0 || !totalQty || currentStep !== 'clip_tagging'}
                    >
                        {currentStep === 'submitting' ? 'Orchestrating Systems...' : 'Confirm Sheeting & Transfer'}
                    </Button>
                </ButtonSet>
            }
        >
            {/* Context: operator + batch */}
            <Tile>
                <div className="spp-field-row">
                    <Layer>
                        <ComboBox
                            id="sheeting-operator"
                            size="lg"
                            titleText="System Operator"
                            placeholder="Select operator..."
                            items={employeeOptions}
                            itemToString={(item) => item?.label || ''}
                            selectedItem={employeeOptions.find((o: any) => o.value === operator) || null}
                            onChange={({ selectedItem }: any) => {
                                if (selectedItem) handleOperatorSelect(selectedItem.value)
                            }}
                            disabled={currentStep !== 'operator'}
                            helperText={
                                operatorListEmpty
                                    ? 'No operators found. Console Employee rows may be missing user_id, or Console User.roles missing "Mill Operator".'
                                    : currentStep !== 'operator' ? 'Locked once operator is selected' : undefined
                            }
                        />
                    </Layer>
                    <Stack gap={3}>
                        <Layer>
                            <TextInput
                                id="sheeting-barcode"
                                size="lg"
                                labelText="Compound Batch Barcode"
                                placeholder={currentStep === 'operator' ? 'Select operator first...' : 'Scan batch barcode...'}
                                value={mixBatchBarcode || (currentStep === 'mix_batch' ? barcodeInput : '')}
                                onChange={(e) => setBarcodeInput(e.target.value)}
                                disabled={currentStep !== 'mix_batch' && currentStep !== 'operator'}
                                helperText={mixBatchBarcode && currentStep !== 'mix_batch' ? 'Batch locked' : undefined}
                                onKeyDown={(e) => { if (e.key === 'Enter' && currentStep === 'mix_batch') { e.preventDefault(); handleGlobalScan(e as any) } }}
                            />
                        </Layer>
                        {currentStep === 'mix_batch' && (
                            <div className="spp-actions-end">
                                <Button
                                    kind="primary"
                                    size="sm"
                                    renderIcon={Search}
                                    onClick={() => handleMixBatchScan(barcodeInput.trim())}
                                    disabled={isScanning || !barcodeInput.trim()}
                                >
                                    {isScanning ? 'Checking...' : 'Validate'}
                                </Button>
                            </div>
                        )}
                        {mixBatchBarcode && currentStep !== 'mix_batch' && (
                            <div className="spp-row">
                                <Tag type="green"><CheckmarkFilled size={12} /> Validated</Tag>
                            </div>
                        )}
                    </Stack>
                </div>
            </Tile>

            {error && (
                <InlineNotification
                    kind="error"
                    lowContrast
                    hideCloseButton
                    title="Cannot continue"
                    subtitle={error}
                    onCloseButtonClick={() => setError('')}
                />
            )}

            {/* Wizard flow */}
            <div className="spp-columns">
                {/* Left: progress indicator */}
                <Tile className="spp-side-panel spp-panel">
                    <div className="spp-panel-header">
                        <h3 className="spp-panel-header__title">Process steps</h3>
                    </div>
                    <div className="spp-panel-body spp-panel-body--scroll">
                        <Stack gap={6}>
                            <ScanSequence
                                currentIndex={wizardStepIndex}
                                steps={[
                                    {
                                        label: 'Operator',
                                        secondaryLabel: operator ? operatorName || operator : undefined,
                                    },
                                    {
                                        label: 'Compound batch',
                                        secondaryLabel: mixBatchBarcode || undefined,
                                    },
                                    {
                                        label: 'Cut bit (optional)',
                                        secondaryLabel: scannedItems.some(i => i.is_cut_bit)
                                            ? `${scannedItems.find(i => i.is_cut_bit)?.barcode}`
                                            : undefined,
                                    },
                                    {
                                        label: 'Clip tagging',
                                        secondaryLabel: taggedClips.length > 0 ? `${taggedClips.length} clip(s)` : undefined,
                                    },
                                ]}
                            />

                            {/* Cut bit step inline input */}
                            {currentStep === 'cut_bit' && (
                                <Stack gap={4}>
                                    <p className="spp-text-secondary">If reusing a cut bit for this batch, scan its barcode (CB_...) now. Otherwise, skip.</p>
                                    <Layer>
                                        <form onSubmit={handleGlobalScan}>
                                            <Stack gap={3}>
                                                <TextInput
                                                    id="sheeting-cutbit"
                                                    size="lg"
                                                    labelText="Cut bit barcode"
                                                    placeholder="Scan cut bit (CB_...)..."
                                                    value={barcodeInput}
                                                    onChange={(e) => setBarcodeInput(e.target.value)}
                                                    autoFocus
                                                />
                                                <div className="spp-row">
                                                    <Button
                                                        type="submit"
                                                        kind="primary"
                                                        size="sm"
                                                        disabled={isScanning || !barcodeInput}
                                                    >
                                                        {isScanning ? 'Adding...' : 'Add cut bit'}
                                                    </Button>
                                                    <Button
                                                        kind="ghost"
                                                        size="sm"
                                                        renderIcon={ArrowRight}
                                                        onClick={() => { setCurrentStep('clip_tagging'); setBarcodeInput(''); setError(''); }}
                                                    >
                                                        Skip cut bit
                                                    </Button>
                                                </div>
                                            </Stack>
                                        </form>
                                    </Layer>
                                </Stack>
                            )}

                            {/* Clip tagging scan input */}
                            {(currentStep === 'clip_tagging' || currentStep === 'submitting') && (
                                <Stack gap={4}>
                                    <Layer>
                                        <form onSubmit={handleGlobalScan}>
                                            <Stack gap={3}>
                                                <TextInput
                                                    id="sheeting-clip-scan"
                                                    size="lg"
                                                    labelText="Clip barcode"
                                                    placeholder="Scan clip barcode..."
                                                    value={barcodeInput}
                                                    onChange={(e) => setBarcodeInput(e.target.value)}
                                                    autoFocus
                                                />
                                                <Button
                                                    type="submit"
                                                    kind="primary"
                                                    size="sm"
                                                    renderIcon={Add}
                                                    disabled={isScanning || !barcodeInput}
                                                    iconDescription="Add clip"
                                                >
                                                    {isScanning ? 'Adding...' : 'Add clip'}
                                                </Button>
                                            </Stack>
                                        </form>
                                    </Layer>
                                </Stack>
                            )}
                        </Stack>
                    </div>
                </Tile>

                {/* Right: content panel */}
                <div className="spp-fill-column">

                    {/* Waiting for operator */}
                    {currentStep === 'operator' && (
                        <div className="spp-empty-state">
                            <Package size={48} />
                            <p className="spp-section-title">Operator Identification Required</p>
                            <p className="spp-text-secondary">Select your operator identity above to unlock the sheeting process.</p>
                        </div>
                    )}

                    {/* Waiting for batch */}
                    {currentStep === 'mix_batch' && (
                        <div className="spp-empty-state">
                            <Barcode size={48} />
                            <p className="spp-section-title">Scan Compound Batch</p>
                            <p className="spp-text-secondary">Ensure the batch is currently located in the [U3-Store] before scanning.</p>
                        </div>
                    )}

                    {/* Cut bit step empty */}
                    {currentStep === 'cut_bit' && (
                        <div className="spp-empty-state">
                            <Layers size={48} />
                            <p className="spp-section-title">Add Cut Bit (Optional)</p>
                            <p className="spp-text-secondary">Scan a cut bit barcode (CB_...) on the left, or skip to proceed to clip tagging.</p>
                        </div>
                    )}

                    {/* Clip tagging active: scanned items + clips table */}
                    {(currentStep === 'clip_tagging' || currentStep === 'submitting') && (
                        <Stack gap={5}>
                            {/* Full-cut override — only relevant once a cut bit is scanned */}
                            {scannedItems.some(i => i.is_cut_bit) && (
                                <Checkbox
                                    id="sheeting-allow-full-cut"
                                    labelText="Full-cut consumption — allow cut-bit qty to exceed the compound qty"
                                    checked={allowCutBitExceed}
                                    onChange={(_evt: any, { checked }: { checked: boolean }) => {
                                        setAllowCutBitExceed(checked)
                                        if (checked) setError('')
                                    }}
                                />
                            )}
                            {/* Scanned items */}
                            <PayloadTable
                                title="Scanned items"
                                meta={`Total: ${totalQty} Kg`}
                                columns={[
                                    { key: 'type', header: 'Type' },
                                    { key: 'item', header: 'Item' },
                                    { key: 'barcode', header: 'Barcode' },
                                    { key: 'qty', header: 'Qty (Kg)' },
                                    { key: 'avail', header: 'Available' },
                                ]}
                                rows={scannedItems.map(item => ({
                                    id: item.barcode,
                                    cells: {
                                        type: (
                                            <Tag type={item.is_cut_bit ? 'warm-gray' : 'blue'} size="sm">
                                                {item.is_cut_bit ? 'Cut Bit' : 'Compound'}
                                            </Tag>
                                        ),
                                        item: item.item_code,
                                        barcode: item.barcode,
                                        qty: (
                                            <TextInput
                                                id={`sheeting-item-qty-${item.barcode}`}
                                                labelText=""
                                                type="number"
                                                step="0.001"
                                                min="0.001"
                                                max={item.available_qty}
                                                value={item.qty}
                                                onChange={(e) => handleItemQtyChange(item.barcode, e.target.value)}
                                                size="sm"
                                            />
                                        ),
                                        avail: `${item.available_qty} Kg`,
                                    },
                                }))}
                                onRemove={(id) => {
                                    const item = scannedItems.find(i => i.barcode === id)
                                    if (item?.is_cut_bit) removeItem(id)
                                }}
                                removeLabel="Remove cut bit"
                                emptyTitle="No items scanned"
                                emptyDescription="Scan a compound batch to begin."
                            />

                            {/* Tagged clips */}
                            <PayloadTable
                                title="Tagged clips"
                                meta={`${taggedClips.length} clip(s) linked to batch ${mixBatchBarcode}`}
                                columns={[
                                    { key: 'clip', header: 'Clip Name' },
                                    { key: 'batch', header: 'Parent Batch' },
                                ]}
                                rows={taggedClips.map(clip => ({
                                    id: clip.sheeting_clip,
                                    cells: {
                                        clip: clip.clip_no,
                                        batch: mixBatchBarcode,
                                    },
                                }))}
                                onRemove={(id) => removeClip(id)}
                                removeLabel="Remove clip"
                                emptyTitle="Scan clips to tag"
                                emptyDescription="Use the scan input on the left to tag sheeting clips to this batch."
                            />
                        </Stack>
                    )}
                </div>
            </div>

            {/* Success Orchestration Modal */}
            <Modal
                open={showSuccessModal}
                onRequestClose={() => {
                    setShowSuccessModal(false)
                    onComplete?.(submissionResult)
                }}
                modalHeading="Sheeting Execution Success"
                primaryButtonText="New Sheeting Cycle"
                onRequestSubmit={() => {
                    setShowSuccessModal(false)
                    setMixBatchBarcode('')
                    setMixBatchInfo(null)
                    setTaggedClips([])
                    setCurrentStep('mix_batch')
                    setError('')
                }}
                size="sm"
            >
                <Stack gap={5}>
                    <InlineNotification
                        kind="success"
                        lowContrast
                        hideCloseButton
                        title="Transfer complete"
                        subtitle="The material has been securely moved to maturation and systems are in sync."
                    />

                    {/* Batch transfer summary */}
                    <Tile className="spp-panel">
                        <div className="spp-panel-header">
                            <h3 className="spp-panel-header__title">Batch Transfer</h3>
                        </div>
                        <div className="spp-panel-body">
                            <div className="spp-field-row">
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Source batch</span>
                                    <span className="spp-kv__value">{mixBatchInfo?.batch_no || mixBatchBarcode}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Warming batch</span>
                                    <span className="spp-kv__value">{mixBatchBarcode}-N</span>
                                </div>
                            </div>
                        </div>
                    </Tile>

                    {/* Summary counts */}
                    <div className="spp-field-row">
                        <div className="spp-kv">
                            <span className="spp-kv__label">Clips linked</span>
                            <span className="spp-kv__value">{taggedClips.length}</span>
                        </div>
                        <div className="spp-kv">
                            <span className="spp-kv__label">Consolidated weight</span>
                            <span className="spp-kv__value">{totalQty} Kg</span>
                        </div>
                    </div>

                    {/* Orchestration status */}
                    <Stack gap={3}>
                        <p className="spp-section-title">Orchestration Status</p>
                        {(submissionResult?.results || []).map((res: any, idx: number) => (
                            <div key={idx} className="spp-row spp-row--between">
                                <span className="spp-text-secondary">{res.target} System</span>
                                {res.status === 'Pending' || res.status === 'Processing' ? (
                                    <InlineLoading description={res.status} />
                                ) : (
                                    <Tag type={res.status === 'Success' ? 'green' : 'red'}>{res.status}</Tag>
                                )}
                            </div>
                        ))}
                    </Stack>
                </Stack>
            </Modal>
        </ProcessScreen>
    )
}
