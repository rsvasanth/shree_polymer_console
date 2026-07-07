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
    ComboBox,
    Toggle,
    Stack,
    Tag,
} from '@carbon/react'
import {
    ArrowRight,
    Layers,
    Package,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { ScanSequence } from '@/components/carbon/process/ScanSequence'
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
    const referenceIdRef = useRef<string | null>(null)
    const [employeesList, setEmployeesList] = useState<any[]>([])
    const [operatorListEmpty, setOperatorListEmpty] = useState<boolean>(false)

    // Live clock
    const [now, setNow] = useState<Date>(new Date())
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 60_000)
        return () => clearInterval(timer)
    }, [])

    const binInputRef = useRef<HTMLInputElement>(null)

    const { call: initializeSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: executeSubmissionStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')
    const { call: validateBinBarcode } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_blank_bin_inward_barcode')

    // Load Material Handler employees on mount
    useEffect(() => {
        fetchEmployees()
    }, [])

    const fetchEmployees = async () => {
        try {
            const res = await fetch('/api/method/shree_polymer_console.shree_polymer_console.api.get_available_employees?required_role=Material%20Handler')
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

        if (!referenceIdRef.current) referenceIdRef.current = Date.now().toString()
        const referenceID = referenceIdRef.current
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
        referenceIdRef.current = null
        binInputRef.current?.focus()
    }

    const employeeItems = employeesList.map((e: any) => ({
        id: e.employee_id || e.name,
        label: `${e.employee_name || e.name} (${e.employee_id || e.name})`,
    }))

    // Scan step: 0 = scan bin, 1 = configure path + weight
    const step = scannedBin ? 1 : 0

    // Weight drift % from the BDE record (for the tolerance status chip)
    const driftPct =
        scannedBin && reConfirmedNetWeight && scannedBin.net_weight_from_bde > 0
            ? ((parseFloat(reConfirmedNetWeight) - scannedBin.net_weight_from_bde) /
                  scannedBin.net_weight_from_bde) *
              100
            : 0

    return (
        <ProcessScreen
            icon={Layers}
            title="Blank Bin Inward Entry"
            subtitle="Receive filled bins at Moulding or Cut-Bit"
            date={format(now, 'yyyy-MM-dd')}
            time={format(now, 'HH:mm')}
            onCancel={onCancel}
            footerActions={
                <ButtonSet>
                    <Button kind="secondary" size="lg" onClick={reset} disabled={isSubmitting || !scannedBin}>
                        Reset
                    </Button>
                    <Button
                        kind="primary"
                        size="lg"
                        renderIcon={isSubmitting ? undefined : Package}
                        onClick={handleSubmit}
                        disabled={!scannedBin || !operator || isSubmitting}
                    >
                        {isSubmitting ? 'Processing…' : 'Submit Inward'}
                    </Button>
                </ButtonSet>
            }
        >
            <Tile>
                <div className="spp-field-row">
                    <Layer>
                        <ComboBox
                            id="bbia-operator"
                            size="lg"
                            titleText="Material Handler"
                            items={employeeItems}
                            itemToString={(item: any) => item?.label ?? ''}
                            selectedItem={operator ? employeeItems.find((i: any) => i.id === operator) ?? null : null}
                            onChange={({ selectedItem }: any) => {
                                if (selectedItem) handleOperatorSelect(selectedItem.id)
                            }}
                            placeholder="Scan or select badge"
                            helperText={operatorListEmpty ? 'No Material Handlers found. Please assign the role to employees.' : undefined}
                        />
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
                                    label: 'Filled bin',
                                    secondaryLabel: scannedBin
                                        ? `${scannedBin.bin_code} · ${scannedBin.spp_batch_number} · ${scannedBin.net_weight_from_bde.toFixed(3)} kg`
                                        : undefined,
                                },
                                { label: 'Movement path + weight confirmation' },
                            ]}
                        />

                        {step === 0 && (
                            <Layer>
                                <form onSubmit={handleBinScan}>
                                    <Stack gap={4}>
                                        <TextInput
                                            id="bbia-bin-barcode"
                                            ref={binInputRef}
                                            size="lg"
                                            labelText="Bin barcode"
                                            placeholder="Scan bin barcode"
                                            value={binBarcode}
                                            onChange={(e) => setBinBarcode(e.target.value)}
                                            disabled={!operator || isValidating}
                                            helperText={!operator ? 'Select Material Handler first' : undefined}
                                        />
                                        <Button
                                            type="submit"
                                            kind="primary"
                                            size="lg"
                                            disabled={!operator || isValidating || !binBarcode.trim()}
                                        >
                                            {isValidating ? 'Validating…' : 'Lookup bin'}
                                        </Button>
                                    </Stack>
                                </form>
                            </Layer>
                        )}

                        {step === 1 && scannedBin && (
                            <Layer>
                                <Stack gap={5}>
                                    <Toggle
                                        id="bbia-path-toggle"
                                        size="sm"
                                        labelText="Movement path"
                                        labelA="Bin Movement"
                                        labelB="Cut-Bit Repack"
                                        toggled={moveToCutBit}
                                        onToggle={handleTogglePath}
                                    />

                                    {moveToCutBit && (
                                        <TextInput
                                            id="bbia-cutbit-batch"
                                            size="lg"
                                            labelText="Cut-bit batch"
                                            value={cutBitBatch || `Cutbit_${scannedBin.item_code}`}
                                            onChange={(e) => setCutBitBatch(e.target.value)}
                                            placeholder="Enter cut-bit batch"
                                            helperText="Compound moves to Cut-Bit Warehouse"
                                        />
                                    )}

                                    <TextInput
                                        id="bbia-net-weight"
                                        type="number"
                                        size="lg"
                                        labelText="Net weight (kg)"
                                        value={reConfirmedNetWeight}
                                        onChange={(e) => handleWeightChange(e.target.value)}
                                        placeholder={scannedBin.net_weight_from_bde.toFixed(3)}
                                        helperText={
                                            reConfirmedNetWeight
                                                ? undefined
                                                : `Using BDE weight: ${scannedBin.net_weight_from_bde.toFixed(3)} kg`
                                        }
                                    />

                                    {weightDriftWarning && (
                                        <InlineNotification
                                            kind="warning"
                                            lowContrast
                                            hideCloseButton
                                            title="Weight drift"
                                            subtitle="Weight drift >5% from BDE record. Please verify."
                                        />
                                    )}

                                    <Button kind="ghost" size="lg" onClick={reset}>
                                        Clear &amp; rescan
                                    </Button>
                                </Stack>
                            </Layer>
                        )}
                    </Stack>
                    </div>
                </Tile>

                {/* Inward preview */}
                <Tile className="spp-panel spp-panel--flex">
                    <div className="spp-panel-header">
                        <h3 className="spp-panel-header__title">Inward preview</h3>
                    </div>
                    <div className="spp-panel-body spp-panel-body--scroll">
                    {scannedBin ? (
                        <Stack gap={6}>
                            <div className="spp-row spp-row--between">
                                <div className="spp-kv">
                                    <span className="spp-kv__label">From</span>
                                    <span className="spp-kv__value">{scannedBin.source_warehouse}</span>
                                </div>
                                <ArrowRight size={20} />
                                <Tag type={moveToCutBit ? 'magenta' : 'green'}>
                                    {moveToCutBit ? 'Cut-Bit Warehouse' : 'Moulding Unit Warehouse'}
                                </Tag>
                            </div>

                            <Stack gap={3}>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Bin</span>
                                    <span className="spp-kv__value">{scannedBin.bin_code}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Item</span>
                                    <span className="spp-kv__value">{scannedBin.item_name || scannedBin.item_code}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">SPP Batch</span>
                                    <span className="spp-kv__value">{scannedBin.spp_batch_number}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Compound</span>
                                    <span className="spp-kv__value">{scannedBin.compound_item || 'N/A'}</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Operator</span>
                                    <span className="spp-kv__value">{operatorName || operator}</span>
                                </div>
                            </Stack>

                            <Stack gap={3}>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Net weight (BDE)</span>
                                    <span className="spp-kv__value">{scannedBin.net_weight_from_bde.toFixed(3)} kg</span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Confirmed weight</span>
                                    <span className="spp-kv__value">
                                        {reConfirmedNetWeight
                                            ? `${parseFloat(reConfirmedNetWeight).toFixed(3)} kg`
                                            : `${scannedBin.net_weight_from_bde.toFixed(3)} kg (BDE)`}
                                    </span>
                                </div>
                                <div className="spp-kv">
                                    <span className="spp-kv__label">Tolerance</span>
                                    <Tag type={weightDriftWarning ? 'red' : 'green'}>
                                        {weightDriftWarning
                                            ? `Drift ${Math.abs(driftPct).toFixed(1)}%`
                                            : 'Within tolerance'}
                                    </Tag>
                                </div>
                            </Stack>
                        </Stack>
                    ) : (
                        <div className="spp-empty-state">
                            <h4 className="spp-section-title">No bin scanned</h4>
                            <p className="spp-text-secondary">
                                Scan a filled bin to preview its inward route, weight, and tolerance.
                            </p>
                        </div>
                    )}
                    </div>
                </Tile>
            </div>

            {/* Success Modal */}
            <Modal
                open={showSuccessModal}
                onRequestClose={() => {
                    setShowSuccessModal(false)
                    if (submissionResult?.status !== 'Processing') {
                        reset()
                    }
                }}
                primaryButtonText="Done"
                onRequestSubmit={() => {
                    setShowSuccessModal(false)
                    reset()
                    onComplete?.({ reference_id: submissionResult?.reference_id })
                }}
                modalHeading={`Blank Bin Inward — ${submissionResult?.status || 'Processing'}`}
                primaryButtonDisabled={submissionResult?.status === 'Processing'}
            >
                <Stack gap={5}>
                    <InlineNotification
                        kind="success"
                        lowContrast
                        hideCloseButton
                        title="Inward submitted"
                        subtitle={`Reference ${submissionResult?.reference_id ?? ''} — queued for synchronization.`}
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
