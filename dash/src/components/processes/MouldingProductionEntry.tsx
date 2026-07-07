import { useState, useEffect, useRef } from 'react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import {
    Tile,
    Button,
    TextInput,
    InlineNotification,
    Modal,
    ComboBox,
    Stack,
    Tag,
    Checkbox,
    InlineLoading,
    StructuredListWrapper,
    StructuredListHead,
    StructuredListRow,
    StructuredListCell,
    StructuredListBody,
} from '@carbon/react'
import {
    Add,
    TrashCan,
    CheckmarkFilled,
    Industry,
    ArrowRight,
} from '@carbon/icons-react'
import { frappe } from '@/lib/frappe'
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { ScanSequence } from '@/components/carbon/process/ScanSequence'

interface BalanceBin {
    bin_code: string
    bin_name?: string
    gross_weight: number
    bin_weight: number
    net_weight: number
    balance_qty: number
}

interface LotValidationResult {
    status: string
    message?: string
    job_card?: string
    compound?: string
    mould_reference?: string
    batch_details?: any[]
    bin_objects?: BalanceBin[]
    is_injection_moulding?: boolean
}

interface SubmissionResult {
    status: string
    results?: Array<{
        target: string
        status: string
        remote_name?: string
        error?: string
    }>
}

export function MouldingProductionEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [formPhase, setFormPhase] = useState<'lot_scan' | 'production'>('lot_scan')
    const [scanLotNumber, setScanLotNumber] = useState('')
    const [jobCard, setJobCard] = useState('')
    const [mouldReference, setMouldReference] = useState('')
    const [compound, setCompound] = useState('')
    const [compoundName, setCompoundName] = useState('')
    const [sppBatchNumber, setSppBatchNumber] = useState('')
    const [compoundAvailable, setCompoundAvailable] = useState(0)
    const [weight, setWeight] = useState('')
    const [numberOfLifts, setNumberOfLifts] = useState('')
    const [noOfRunningCavities, setNoOfRunningCavities] = useState('')
    const [curingTime, setCuringTime] = useState('')
    const [mouldingDate, setMouldingDate] = useState(format(new Date(), 'yyyy-MM-dd'))
    const [isInjectionMoulding, setIsInjectionMoulding] = useState(false)
    const [purgedCompound, setPurgedCompound] = useState('')
    const [compoundLeakage, setCompoundLeakage] = useState('')
    const [operator, setOperator] = useState('')
    const [operatorName, setOperatorName] = useState('')
    const [supervisor, setSupervisor] = useState('')
    const [supervisorName, setSupervisorName] = useState('')
    const [noBalanceBin, setNoBalanceBin] = useState(false)
    const [balanceBins, setBalanceBins] = useState<BalanceBin[]>([])
    const [activeBinCode, setActiveBinCode] = useState('')
    const [activeBinWeight, setActiveBinWeight] = useState('')
    const [activeGrossWeight, setActiveGrossWeight] = useState('')
    const [batchDetails, setBatchDetails] = useState<any[]>([])
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [isLoading, setIsLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [showSuccessModal, setShowSuccessModal] = useState(false)
    const [submissionResult, setSubmissionResult] = useState<SubmissionResult | null>(null)
    const [employeesList, setEmployeesList] = useState<any[]>([])
    const [operatorListEmpty, setOperatorListEmpty] = useState(false)

    const lotInputRef = useRef<HTMLInputElement>(null)
    const binInputRef = useRef<HTMLInputElement>(null)
    const referenceIdRef = useRef<string | null>(null)

    useEffect(() => {
        if (formPhase === 'lot_scan' && lotInputRef.current) {
            lotInputRef.current.focus()
        }
        if (formPhase === 'production' && !noBalanceBin && binInputRef.current) {
            binInputRef.current.focus()
        }
    }, [formPhase, noBalanceBin])

    const loadEmployees = async () => {
        try {
            const res = await frappe.db.get_value('Console Employee', { status: 'Active' }, ['name', 'employee_name', 'designation'])
            if (res && res.message) {
                const emp = Array.isArray(res.message) ? res.message : [res.message]
                setEmployeesList(emp)
            } else {
                setOperatorListEmpty(true)
            }
        } catch (e) {
            setOperatorListEmpty(true)
        }
    }

    useEffect(() => {
        loadEmployees()
    }, [])

    useEffect(() => {
        if (!operator) { setOperatorName(''); return }
        const emp = employeesList.find((e: any) => e.name === operator)
        if (emp) setOperatorName(emp.employee_name || operator)
    }, [operator, employeesList])

    const handleLotScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        if (!scanLotNumber.trim()) return

        setIsLoading(true)
        setError(null)

        try {
            const res = await frappe.call('shree_polymer_console.shree_polymer_console.api.validate_lot_number', {
                lot_no: scanLotNumber,
            }) as any

            const result: LotValidationResult = res?.message || res

            if (result.status === 'Error') {
                setError(result.message || 'Lot validation failed')
                return
            }

            if (result.job_card) setJobCard(result.job_card)
            if (result.compound) {
                setCompound(result.compound)
                try {
                    const compoundRes = await frappe.db.get_value('Console Item', result.compound, 'item_name')
                    setCompoundName(compoundRes?.message?.item_name || result.compound)
                } catch {
                    setCompoundName(result.compound)
                }
            }
            if (result.mould_reference) setMouldReference(result.mould_reference)
            if (result.spp_batch_number) setSppBatchNumber(result.spp_batch_number)
            if (result.available_qty !== undefined) setCompoundAvailable(Number(result.available_qty) || 0)
            if (result.batch_details) setBatchDetails(result.batch_details)
            if (result.bin_objects) setBalanceBins(result.bin_objects)
            if (result.is_injection_moulding !== undefined) {
                setIsInjectionMoulding(!!result.is_injection_moulding)
            }

            setFormPhase('production')
        } catch (err: any) {
            setError(err?.message || 'Failed to validate lot number')
        } finally {
            setIsLoading(false)
        }
    }

    const handleAddBalanceBin = () => {
        if (!activeBinCode.trim()) return

        const gross = parseFloat(activeGrossWeight) || 0
        const tare = parseFloat(activeBinWeight) || 0
        const net = gross - tare

        const newBin: BalanceBin = {
            bin_code: activeBinCode,
            bin_name: activeBinCode,
            gross_weight: gross,
            bin_weight: tare,
            net_weight: net,
            balance_qty: net,
        }

        setBalanceBins(prev => [...prev, newBin])
        setActiveBinCode('')
        setActiveBinWeight('')
        setActiveGrossWeight('')

        if (binInputRef.current) {
            binInputRef.current.focus()
        }
    }

    const handleRemoveBin = (binCode: string) => {
        setBalanceBins(prev => prev.filter(b => b.bin_code !== binCode))
    }

    const handleOperatorSelect = (val: string) => {
        setOperator(val)
        const emp = employeesList.find((e: any) => e.name === val)
        if (emp) setOperatorName(emp.employee_name || val)
    }

    const handleSupervisorSelect = (val: string) => {
        setSupervisor(val)
        const emp = employeesList.find((e: any) => e.name === val)
        if (emp) setSupervisorName(emp.employee_name || val)
    }

    const handleSubmit = async () => {
        if (!weight || parseFloat(weight) <= 0) {
            setError('Produced weight must be greater than zero')
            return
        }

        if (!operator) {
            setError('Operator is required')
            return
        }

        if (!compound) {
            setError('No issued compound found for this lot. Complete Blank Bin Issue before MPE.')
            return
        }

        if (!noBalanceBin && balanceBins.length === 0) {
            setError('At least one balance bin is required, or enable "No Balance Bin"')
            return
        }

        setIsSubmitting(true)
        setError(null)

        try {
            if (!referenceIdRef.current) referenceIdRef.current = `MPE-${scanLotNumber}-${Date.now()}`
            const referenceId = referenceIdRef.current

            const payload = {
                reference_id: referenceId,
                scan_lot_number: scanLotNumber,
                job_card: jobCard,
                moulding_date: mouldingDate,
                weight: parseFloat(weight),
                compound: compound,
                number_of_lifts: parseInt(numberOfLifts) || 0,
                no_of_running_cavities: parseInt(noOfRunningCavities) || 0,
                curing_time: parseInt(curingTime) || 0,
                is_injection_moulding: isInjectionMoulding ? 1 : 0,
                purged_compound: parseFloat(purgedCompound) || 0,
                compound_leakage: parseFloat(compoundLeakage) || 0,
                operator: operator,
                supervisor_id: supervisor || undefined,
                special_instructions: '',
                mould_reference: mouldReference,
                batch_details: batchDetails,
                no_balance_bin: noBalanceBin ? 1 : 0,
                metadata: {
                    process_code: 'MOULDING_PRODUCTION_ENTRY',
                    run_as: operator,
                    balance_bins: balanceBins,
                },
            }

            const initRes = await frappe.call(
                'shree_polymer_console.shree_polymer_console.api.initialize_submission',
                { payload }
            ) as any

            const initData = initRes?.message || initRes
            const serverReferenceId = initData?.context?.reference_id || initData?.reference_id

            if (initData?.status !== 'Success') {
                throw new Error(initData?.message || 'Submission initialization failed')
            }

            if (!serverReferenceId) {
                throw new Error('No reference_id returned from initialize_submission')
            }

            const targets = initData?.target_logs || []
            if (!targets.length) {
                throw new Error('No sync targets configured')
            }

            const stepPromises = targets.map(async (target: any) => {
                try {
                    const stepRes = await frappe.call(
                        'shree_polymer_console.shree_polymer_console.api.execute_submission_step',
                        {
                            log_name: target.log_name,
                            target_info: target,
                        }
                    ) as any
                    const stepData = stepRes?.message || stepRes
                    return {
                        target: target.type || target.url,
                        status: stepData?.status === 'Success' ? 'Success' : 'Failed',
                        remote_name: stepData?.remote_name || serverReferenceId,
                        error: stepData?.status === 'Success' ? undefined : stepData?.message,
                    }
                } catch (err: any) {
                    return {
                        target: target.type || target.url,
                        status: 'Failed',
                        error: err?.message || 'Submission failed',
                    }
                }
            })

            const results = await Promise.all(stepPromises)

            const overallStatus = results.every((r) => r.status === 'Success')
                ? 'Success'
                : results.some((r) => r.status === 'Success')
                    ? 'Partial'
                    : 'Failed'

            setSubmissionResult({ status: overallStatus, results })
            setShowSuccessModal(true)
        } catch (err: any) {
            setError(err?.message || 'Submission failed')
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleSuccessClose = () => {
        setShowSuccessModal(false)
        onComplete()
    }

    const handleStartNext = () => {
        referenceIdRef.current = null
        setFormPhase('lot_scan')
        setScanLotNumber('')
        setJobCard('')
        setMouldReference('')
        setCompound('')
        setCompoundName('')
        setWeight('')
        setNumberOfLifts('')
        setNoOfRunningCavities('')
        setCuringTime('')
        setMouldingDate(format(new Date(), 'yyyy-MM-dd'))
        setIsInjectionMoulding(false)
        setPurgedCompound('')
        setCompoundLeakage('')
        setSppBatchNumber('')
        setCompoundAvailable(0)
        setOperator('')
        setOperatorName('')
        setSupervisor('')
        setSupervisorName('')
        setNoBalanceBin(false)
        setBalanceBins([])
        setActiveBinCode('')
        setActiveBinWeight('')
        setActiveGrossWeight('')
        setBatchDetails([])
        setError(null)
        setSubmissionResult(null)
        setShowSuccessModal(false)
    }

    const employeeComboItems = employeesList.map((emp: any) => ({
        id: emp.name,
        label: `${emp.employee_name || emp.name} (${emp.designation || 'Employee'})`,
    }))

    return (
        <ProcessScreen
            icon={Industry}
            title="Moulding Production Entry"
            subtitle="Terminal production booking — closes the moulding chain"
            onCancel={onCancel}
        >
            {/* Phase 1: Lot Scan */}
            {formPhase === 'lot_scan' && (
                <div className="spp-columns">
                    <Tile className="spp-side-panel">
                        <Stack gap={6}>
                            <h3 className="spp-section-title">Scan sequence</h3>
                            <ScanSequence
                                currentIndex={0}
                                steps={[
                                    { label: 'Production Lot' },
                                    { label: 'Production Entry', secondaryLabel: 'Waiting for valid lot' },
                                ]}
                            />
                            <form onSubmit={handleLotScan}>
                                <Stack gap={4}>
                                    <TextInput
                                        id="lot-scan"
                                        ref={lotInputRef}
                                        value={scanLotNumber}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setScanLotNumber(e.target.value.toUpperCase())}
                                        placeholder="Scan or enter lot barcode"
                                        labelText="Production lot barcode"
                                        autoFocus
                                    />
                                    {error && (
                                        <InlineNotification
                                            kind="error"
                                            lowContrast
                                            hideCloseButton
                                            title="Cannot continue"
                                            subtitle={error}
                                        />
                                    )}
                                    <Button
                                        type="submit"
                                        kind="primary"
                                        size="md"
                                        renderIcon={ArrowRight}
                                        disabled={!scanLotNumber.trim() || isLoading}
                                    >
                                        {isLoading ? 'Validating…' : 'Validate Lot'}
                                    </Button>
                                </Stack>
                            </form>
                        </Stack>
                    </Tile>

                    <div className="spp-fill-column">
                        <Tile>
                            <div className="spp-empty-state">
                                <Industry size={40} />
                                <h4 className="spp-section-title">No Lot Loaded</h4>
                                <p className="spp-text-secondary">Scan a lot to build production entry</p>
                            </div>
                        </Tile>
                    </div>
                </div>
            )}

            {/* Phase 2: Production Entry */}
            {formPhase === 'production' && (
                <div className="spp-columns">
                    {/* Left panel */}
                    <div className="spp-side-panel spp-scroll">
                        <Stack gap={5}>
                            {/* Lot Info */}
                            <Tile>
                                <Stack gap={4}>
                                    <h3 className="spp-section-title">Lot information</h3>
                                    <div className="spp-field-row">
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Lot</span>
                                            <span className="spp-kv__value">{scanLotNumber}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">JC</span>
                                            <span className="spp-kv__value">{jobCard}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Compound</span>
                                            <span className="spp-kv__value">{compoundName || compound}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Mould</span>
                                            <span className="spp-kv__value">{mouldReference || '—'}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">SPP Batch</span>
                                            <span className="spp-kv__value">{sppBatchNumber || '—'}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Compound Avail</span>
                                            <span className="spp-kv__value">{compoundAvailable ? `${compoundAvailable.toFixed(3)} Kg` : '—'}</span>
                                        </div>
                                    </div>
                                </Stack>
                            </Tile>

                            {/* Production Details */}
                            <Tile>
                                <Stack gap={4}>
                                    <h3 className="spp-section-title">Production entry</h3>
                                    <TextInput
                                        id="moulding-date"
                                        type="date"
                                        value={mouldingDate}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setMouldingDate(e.target.value)}
                                        max={format(new Date(), 'yyyy-MM-dd')}
                                        labelText="Moulding date"
                                    />
                                    <TextInput
                                        id="produced-weight"
                                        type="number"
                                        step="0.001"
                                        value={weight}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setWeight(e.target.value)}
                                        placeholder="0.000"
                                        labelText="Produced weight (Kg)"
                                    />
                                    <div className="spp-field-row">
                                        <TextInput
                                            id="number-of-lifts"
                                            type="number"
                                            value={numberOfLifts}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNumberOfLifts(e.target.value)}
                                            placeholder="0"
                                            labelText="Lifts"
                                        />
                                        <TextInput
                                            id="no-of-running-cavities"
                                            type="number"
                                            value={noOfRunningCavities}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNoOfRunningCavities(e.target.value)}
                                            placeholder="0"
                                            labelText="Cavities"
                                        />
                                        <TextInput
                                            id="curing-time"
                                            type="number"
                                            value={curingTime}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCuringTime(e.target.value)}
                                            placeholder="0"
                                            labelText="Curing (min)"
                                        />
                                    </div>
                                    <Checkbox
                                        id="injection-moulding"
                                        labelText="Injection moulding"
                                        checked={isInjectionMoulding}
                                        onChange={(_: any, { checked }: any) => setIsInjectionMoulding(checked)}
                                    />
                                    {isInjectionMoulding && (
                                        <div className="spp-field-row">
                                            <TextInput
                                                id="purged-compound"
                                                type="number"
                                                step="0.001"
                                                value={purgedCompound}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPurgedCompound(e.target.value)}
                                                placeholder="0.000"
                                                labelText="Purged (Kg)"
                                            />
                                            <TextInput
                                                id="compound-leakage"
                                                type="number"
                                                step="0.001"
                                                value={compoundLeakage}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCompoundLeakage(e.target.value)}
                                                placeholder="0.000"
                                                labelText="Leakage (Kg)"
                                            />
                                        </div>
                                    )}
                                </Stack>
                            </Tile>

                            {/* Operator & Supervisor */}
                            <Tile>
                                <Stack gap={4}>
                                    <h3 className="spp-section-title">Operator &amp; Supervisor</h3>
                                    {operatorListEmpty ? (
                                        <TextInput
                                            id="operator-scan"
                                            value={operator}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setOperator(e.target.value.toUpperCase())}
                                            placeholder="Scan operator badge"
                                            labelText="Operator"
                                        />
                                    ) : (
                                        <ComboBox
                                            id="operator-select"
                                            titleText="Operator"
                                            placeholder="Select operator"
                                            items={employeeComboItems}
                                            itemToString={(item: any) => item?.label ?? ''}
                                            selectedItem={employeeComboItems.find((o: any) => o.id === operator) ?? null}
                                            onChange={({ selectedItem }: any) => handleOperatorSelect(selectedItem?.id ?? '')}
                                            helperText={operatorName || undefined}
                                        />
                                    )}
                                    <ComboBox
                                        id="supervisor-select"
                                        titleText="Supervisor (optional)"
                                        placeholder="Select supervisor"
                                        items={employeeComboItems}
                                        itemToString={(item: any) => item?.label ?? ''}
                                        selectedItem={employeeComboItems.find((o: any) => o.id === supervisor) ?? null}
                                        onChange={({ selectedItem }: any) => handleSupervisorSelect(selectedItem?.id ?? '')}
                                        helperText={supervisorName || undefined}
                                    />
                                </Stack>
                            </Tile>

                            {/* Balance Bins */}
                            <Tile>
                                <Stack gap={4}>
                                    <div className="spp-row spp-row--between">
                                        <h3 className="spp-section-title">Balance bins</h3>
                                        <Checkbox
                                            id="no-balance-bin"
                                            labelText="No balance bin"
                                            checked={noBalanceBin}
                                            onChange={(_: any, { checked }: any) => setNoBalanceBin(checked)}
                                        />
                                    </div>
                                    {!noBalanceBin && (
                                        <Stack gap={3}>
                                            <TextInput
                                                id="bin-code"
                                                ref={binInputRef}
                                                value={activeBinCode}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setActiveBinCode(e.target.value.toUpperCase())}
                                                placeholder="Scan bin barcode"
                                                labelText="Bin barcode"
                                            />
                                            <div className="spp-field-row">
                                                <TextInput
                                                    id="gross-weight"
                                                    type="number"
                                                    step="0.001"
                                                    value={activeGrossWeight}
                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setActiveGrossWeight(e.target.value)}
                                                    placeholder="0.000"
                                                    labelText="Gross (Kg)"
                                                />
                                                <TextInput
                                                    id="tare-weight"
                                                    type="number"
                                                    step="0.001"
                                                    value={activeBinWeight}
                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setActiveBinWeight(e.target.value)}
                                                    placeholder="0.000"
                                                    labelText="Tare (Kg)"
                                                />
                                            </div>
                                            <Button
                                                kind="secondary"
                                                size="sm"
                                                onClick={handleAddBalanceBin}
                                                disabled={!activeBinCode.trim()}
                                                renderIcon={Add}
                                            >
                                                Add bin
                                            </Button>
                                            {balanceBins.length > 0 && (
                                                <StructuredListWrapper>
                                                    <StructuredListBody>
                                                        {balanceBins.map((bin) => (
                                                            <StructuredListRow key={bin.bin_code}>
                                                                <StructuredListCell>{bin.bin_code}</StructuredListCell>
                                                                <StructuredListCell>{bin.net_weight?.toFixed(3)} Kg</StructuredListCell>
                                                                <StructuredListCell>
                                                                    <Button
                                                                        kind="ghost"
                                                                        size="sm"
                                                                        hasIconOnly
                                                                        renderIcon={TrashCan}
                                                                        iconDescription="Remove bin"
                                                                        onClick={() => handleRemoveBin(bin.bin_code)}
                                                                    />
                                                                </StructuredListCell>
                                                            </StructuredListRow>
                                                        ))}
                                                    </StructuredListBody>
                                                </StructuredListWrapper>
                                            )}
                                        </Stack>
                                    )}
                                    {noBalanceBin && (
                                        <p className="spp-text-secondary">No balance bin will be recorded for this production entry</p>
                                    )}
                                </Stack>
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

                            <div className="spp-actions-end">
                                <Button kind="secondary" onClick={onCancel} disabled={isSubmitting}>
                                    Abort process
                                </Button>
                                <Button
                                    kind="primary"
                                    renderIcon={ArrowRight}
                                    onClick={handleSubmit}
                                    disabled={isSubmitting || !operator || !weight}
                                >
                                    {isSubmitting ? 'Submitting…' : 'Submit Production Entry'}
                                </Button>
                            </div>
                        </Stack>
                    </div>

                    {/* Right panel – summary */}
                    <div className="spp-fill-column spp-scroll">
                        <Tile>
                            <Stack gap={5}>
                                <h3 className="spp-section-title">Draft payload</h3>

                                <div className="spp-kv">
                                    <span className="spp-kv__label">Lot number</span>
                                    <span className="spp-kv__value">{scanLotNumber}</span>
                                </div>

                                <div className="spp-kv">
                                    <span className="spp-kv__label">Produced weight</span>
                                    <span className="spp-kv__value">{weight || '0.000'} Kg</span>
                                </div>

                                <div className="spp-field-row">
                                    <div className="spp-kv">
                                        <span className="spp-kv__label">Lifts</span>
                                        <span className="spp-kv__value">{numberOfLifts || '—'}</span>
                                    </div>
                                    <div className="spp-kv">
                                        <span className="spp-kv__label">Cavities</span>
                                        <span className="spp-kv__value">{noOfRunningCavities || '—'}</span>
                                    </div>
                                    <div className="spp-kv">
                                        <span className="spp-kv__label">Curing</span>
                                        <span className="spp-kv__value">{curingTime ? `${curingTime}m` : '—'}</span>
                                    </div>
                                </div>

                                {isInjectionMoulding && (
                                    <div className="spp-field-row">
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Purged</span>
                                            <span className="spp-kv__value">{purgedCompound || '0.000'} Kg</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Leakage</span>
                                            <span className="spp-kv__value">{compoundLeakage || '0.000'} Kg</span>
                                        </div>
                                    </div>
                                )}

                                <div className="spp-kv">
                                    <span className="spp-kv__label">Balance bins</span>
                                    <Tag type="blue" size="sm">{balanceBins.length}</Tag>
                                </div>

                                {balanceBins.length > 0 && (
                                    <Stack gap={2}>
                                        {balanceBins.map((bin) => (
                                            <div key={bin.bin_code} className="spp-row spp-row--between">
                                                <span className="spp-kv__value">{bin.bin_code}</span>
                                                <span className="spp-text-secondary">{bin.net_weight?.toFixed(3)} Kg</span>
                                            </div>
                                        ))}
                                    </Stack>
                                )}

                                {noBalanceBin && (
                                    <Tag type="gray" size="sm">No balance bin</Tag>
                                )}

                                <div className="spp-kv">
                                    <span className="spp-kv__label">Batches</span>
                                    <Tag type="blue" size="sm">{batchDetails.length}</Tag>
                                </div>
                            </Stack>
                        </Tile>
                    </div>
                </div>
            )}

            {/* Success Modal */}
            <Modal
                open={showSuccessModal}
                onRequestClose={handleSuccessClose}
                modalHeading="Production Entry Submitted"
                primaryButtonText="Next Entry"
                secondaryButtonText="Close"
                onRequestSubmit={handleStartNext}
            >
                <Stack gap={5}>
                    <InlineNotification
                        kind="success"
                        lowContrast
                        hideCloseButton
                        title="Production entry submitted"
                        subtitle={`Reference: ${scanLotNumber}`}
                    />
                    {submissionResult?.results && (
                        <Stack gap={3}>
                            {submissionResult.results.map((res, idx) => (
                                <div key={idx} className="spp-row spp-row--between">
                                    <span>{res.target}</span>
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
