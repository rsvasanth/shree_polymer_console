import { useState, useEffect, useRef } from 'react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert } from '@/components/ui/alert'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { IconButton } from '@/components/shared/IconButton'
import {
    Dialog,
    DialogContent,
    DialogHeader,
} from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import {
    Package,
    Plus,
    Trash2,
    CheckCircle,
    AlertTriangle,
    X,
    Scan,
    Factory,
} from 'lucide-react'
import { frappe } from '@/lib/frappe'
import type { ProcessComponentProps } from '@/lib/processRegistry'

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

    // Resolve the operator's name when the badge is SCANNED (the select path
    // already sets it via handleOperatorSelect). Without this, a scanned
    // operator shows a blank name. Factory feedback (item 4).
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

            // Pre-fill form
            if (result.job_card) setJobCard(result.job_card)
            if (result.compound) {
                setCompound(result.compound)
                // Resolve compound name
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
                // Server reads payload.reference_id (it does not generate one);
                // every sibling component sends one. Without it initialize_submission
                // returns Success but no reference_id and the submit aborts.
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
                // Top-level: the Ops normaliser and the legacy bridge mapping read
                // these from the payload root (not metadata). batch_details drives
                // the compound consume rows; mould_reference drives shell + line
                // rejection. Nesting them under metadata silently empties the SE.
                mould_reference: mouldReference,
                batch_details: batchDetails,
                // Legacy MPE validate() requires a balance bin unless no_balance_bin
                // is set; propagate the operator's "No Balance Bin" choice.
                no_balance_bin: noBalanceBin ? 1 : 0,
                metadata: {
                    // Server reads metadata.process_code (api.py initialize_submission);
                    // every other process component puts it here. Top-level is ignored.
                    process_code: 'MOULDING_PRODUCTION_ENTRY',
                    run_as: operator,
                    balance_bins: balanceBins,
                },
            }

            // Step 1: initialize_submission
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

            // Step 2: execute_submission_step for both Legacy and Ops in parallel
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
        // Reset all state — including the idempotency key so the next entry mints fresh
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

    return (
        <ProcessScreen
            icon={Factory}
            title="Moulding Production Entry"
            subtitle="Terminal production booking — closes the moulding chain"
            onCancel={onCancel}
        >

            {/* Phase 1: Lot Scan */}
            {formPhase === 'lot_scan' && (
                <div className="grid grid-cols-1 xl:grid-cols-[420px_minmax(0,1fr)] gap-4 min-h-full">
                    <Card className="border-slate-200 shadow-sm overflow-hidden h-fit">
                        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
                            <div className="flex items-center gap-2 text-sm font-semibold">
                                <Scan className="w-4 h-4 text-blue-300" />
                                Scan Sequence
                            </div>
                            <span className="text-[10px] font-semibold text-slate-400 tracking-[0.18em]">STEP 1 / 2</span>
                        </div>
                        <CardContent className="p-5 space-y-4">
                            <div className="border border-blue-300 bg-blue-50 rounded-sm p-4">
                                <Label className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                                    01. Production Lot
                                </Label>
                                <form onSubmit={handleLotScan} className="mt-3 space-y-3">
                                    <Input
                                        ref={lotInputRef}
                                        value={scanLotNumber}
                                        onChange={(e) => setScanLotNumber(e.target.value.toUpperCase())}
                                        placeholder="Scan or enter lot barcode..."
                                        className="h-12 font-mono text-base font-semibold"
                                        autoFocus
                                    />

                                    {error && (
                                        <Alert variant="destructive" className="bg-red-50 border-red-200 rounded-sm">
                                            <AlertTriangle className="w-4 h-4 mr-2" />
                                            {error}
                                        </Alert>
                                    )}

                                    <Button
                                        type="submit"
                                        className="w-full h-11 text-sm font-bold"
                                        disabled={!scanLotNumber.trim() || isLoading}
                                    >
                                        {isLoading ? 'Validating...' : 'Validate Lot'}
                                    </Button>
                                </form>
                            </div>

                            <div className="border border-slate-200 bg-white rounded-sm p-4 opacity-70">
                                <Label className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                                    02. Production Entry
                                </Label>
                                <div className="mt-2 text-sm font-semibold text-slate-500">Waiting for valid lot</div>
                            </div>
                        </CardContent>
                    </Card>

                    <Card className="border-slate-200 shadow-sm overflow-hidden min-h-[360px]">
                        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
                            <div className="flex items-center gap-2 text-sm font-semibold">
                                <Package className="w-4 h-4 text-blue-300" />
                                Draft Payload
                            </div>
                            <span className="text-[10px] font-semibold text-slate-400 tracking-[0.18em]">MPE</span>
                        </div>
                        <CardContent className="h-[300px] flex flex-col items-center justify-center text-center">
                            <Package className="w-10 h-10 text-slate-300 mb-4" />
                            <div className="text-sm font-bold text-slate-900">No Lot Loaded</div>
                            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400 mt-2">
                                Scan a lot to build production entry
                            </div>
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Phase 2: Production Entry */}
            {formPhase === 'production' && (
                <div className="flex-1 flex flex-col xl:flex-row gap-4 min-h-0 overflow-hidden">
                    {/* Left Panel - Form */}
                    <div className="w-full xl:w-[430px] flex flex-col gap-4 overflow-auto shrink-0">
                        {/* Lot Info Card */}
                        <Card className="border-slate-200 shadow-sm">
                            <CardContent className="p-4 space-y-3">
                                <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                    Lot Information
                                </Label>
                                <div className="grid grid-cols-2 gap-3 text-sm">
                                    <div>
                                        <span className="text-slate-500">Lot:</span>
                                        <span className="ml-2 font-mono font-bold text-slate-900">{scanLotNumber}</span>
                                    </div>
                                    <div>
                                        <span className="text-slate-500">JC:</span>
                                        <span className="ml-2 font-mono font-bold text-slate-900">{jobCard}</span>
                                    </div>
                                    <div className="col-span-2">
                                        <span className="text-slate-500">Compound:</span>
                                        <span className="ml-2 font-bold text-slate-900">{compoundName || compound}</span>
                                    </div>
                                    <div className="col-span-2">
                                        <span className="text-slate-500">Mould:</span>
                                        <span className="ml-2 font-bold text-slate-900">{mouldReference || '-'}</span>
                                    </div>
                                    <div>
                                        <span className="text-slate-500">SPP Batch:</span>
                                        <span className="ml-2 font-mono font-bold text-slate-900">{sppBatchNumber || '-'}</span>
                                    </div>
                                    <div>
                                        <span className="text-slate-500">Compound Avail:</span>
                                        <span className="ml-2 font-bold text-slate-900">{compoundAvailable ? `${compoundAvailable.toFixed(3)} Kg` : '-'}</span>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>

                        {/* Production Details */}
                        <Card className="border-slate-200 shadow-sm">
                            <CardContent className="p-4 space-y-4">
                                <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                    Production Entry
                                </Label>

                                {/* Moulding Date */}
                                <div className="space-y-1.5">
                                    <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                        Moulding Date
                                    </Label>
                                    <Input
                                        type="date"
                                        value={mouldingDate}
                                        onChange={(e) => setMouldingDate(e.target.value)}
                                        max={format(new Date(), 'yyyy-MM-dd')}
                                    />
                                </div>

                                {/* Weight */}
                                <div className="space-y-1.5">
                                    <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                        Produced Weight (Kg)
                                    </Label>
                                    <Input
                                        type="number"
                                        step="0.001"
                                        value={weight}
                                        onChange={(e) => setWeight(e.target.value)}
                                        placeholder="0.000"
                                        className="text-center font-mono"
                                    />
                                </div>

                                {/* Production Parameters */}
                                <div className="grid grid-cols-3 gap-2">
                                    <div className="space-y-1.5">
                                        <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                            Lifts
                                        </Label>
                                        <Input
                                            type="number"
                                            value={numberOfLifts}
                                            onChange={(e) => setNumberOfLifts(e.target.value)}
                                            placeholder="0"
                                            className="text-center"
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                            Cavities
                                        </Label>
                                        <Input
                                            type="number"
                                            value={noOfRunningCavities}
                                            onChange={(e) => setNoOfRunningCavities(e.target.value)}
                                            placeholder="0"
                                            className="text-center"
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                            Curing (min)
                                        </Label>
                                        <Input
                                            type="number"
                                            value={curingTime}
                                            onChange={(e) => setCuringTime(e.target.value)}
                                            placeholder="0"
                                            className="text-center"
                                        />
                                    </div>
                                </div>

                                {/* Injection Moulding Toggle */}
                                <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                                    <div>
                                        <span className="text-sm font-bold text-slate-700">Injection Moulding</span>
                                        <p className="text-xs text-slate-500">Enable for injection presses</p>
                                    </div>
                                    <input
                                        type="checkbox"
                                        checked={isInjectionMoulding}
                                        onChange={(e) => setIsInjectionMoulding(e.target.checked)}
                                        className="w-5 h-5"
                                    />
                                </div>

                                {/* Injection-specific fields */}
                                {isInjectionMoulding && (
                                    <div className="grid grid-cols-2 gap-2">
                                        <div className="space-y-1.5">
                                            <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                                Purged (Kg)
                                            </Label>
                                            <Input
                                                type="number"
                                                step="0.001"
                                                value={purgedCompound}
                                                onChange={(e) => setPurgedCompound(e.target.value)}
                                                placeholder="0.000"
                                                className="text-center font-mono"
                                            />
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                                Leakage (Kg)
                                            </Label>
                                            <Input
                                                type="number"
                                                step="0.001"
                                                value={compoundLeakage}
                                                onChange={(e) => setCompoundLeakage(e.target.value)}
                                                placeholder="0.000"
                                                className="text-center font-mono"
                                            />
                                        </div>
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        {/* Operator Details */}
                        <Card className="border-slate-200 shadow-sm">
                            <CardContent className="p-4 space-y-4">
                                <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                    Operator & Supervisor
                                </Label>

                                <div className="space-y-1.5">
                                    <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                        Operator
                                    </Label>
                                    {operatorListEmpty ? (
                                        <Input
                                            value={operator}
                                            onChange={(e) => setOperator(e.target.value.toUpperCase())}
                                            placeholder="Scan operator badge..."
                                            className="font-mono"
                                        />
                                    ) : (
                                        <SearchableSelect
                                            value={operator}
                                            onChange={handleOperatorSelect}
                                            options={employeesList.map((emp: any) => ({
                                                value: emp.name,
                                                label: `${emp.employee_name || emp.name} (${emp.designation || 'Employee'})`,
                                            }))}
                                            placeholder="Select operator..."
                                        />
                                    )}
                                    {operatorName && (
                                        <p className="text-xs text-emerald-600 font-medium">{operatorName}</p>
                                    )}
                                </div>

                                <div className="space-y-1.5">
                                    <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                        Supervisor (Optional)
                                    </Label>
                                    <SearchableSelect
                                        value={supervisor}
                                        onChange={handleSupervisorSelect}
                                        options={employeesList.map((emp: any) => ({
                                            value: emp.name,
                                            label: `${emp.employee_name || emp.name} (${emp.designation || 'Employee'})`,
                                        }))}
                                        placeholder="Select supervisor..."
                                    />
                                    {supervisorName && (
                                        <p className="text-xs text-emerald-600 font-medium">{supervisorName}</p>
                                    )}
                                </div>
                            </CardContent>
                        </Card>

                        {/* Balance Bin Section */}
                        <Card className="border-slate-200 shadow-sm">
                            <CardContent className="p-4 space-y-4">
                                <div className="flex items-center justify-between">
                                    <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                        Balance Bins
                                    </Label>
                                    <div className="flex items-center space-x-2">
                                        <span className="text-xs text-slate-500">No Balance Bin</span>
                                        <input
                                            type="checkbox"
                                            checked={noBalanceBin}
                                            onChange={(e) => setNoBalanceBin(e.target.checked)}
                                            className="w-4 h-4"
                                        />
                                    </div>
                                </div>

                                {!noBalanceBin && (
                                    <>
                                        <div className="space-y-2">
                                            <Input
                                                ref={binInputRef}
                                                value={activeBinCode}
                                                onChange={(e) => setActiveBinCode(e.target.value.toUpperCase())}
                                                placeholder="Scan bin barcode..."
                                                className="font-mono"
                                            />
                                            <div className="grid grid-cols-2 gap-2">
                                                <Input
                                                    type="number"
                                                    step="0.001"
                                                    value={activeGrossWeight}
                                                    onChange={(e) => setActiveGrossWeight(e.target.value)}
                                                    placeholder="Gross (Kg)"
                                                    className="text-center font-mono text-sm"
                                                />
                                                <Input
                                                    type="number"
                                                    step="0.001"
                                                    value={activeBinWeight}
                                                    onChange={(e) => setActiveBinWeight(e.target.value)}
                                                    placeholder="Tare (Kg)"
                                                    className="text-center font-mono text-sm"
                                                />
                                            </div>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={handleAddBalanceBin}
                                                disabled={!activeBinCode.trim()}
                                                className="w-full"
                                            >
                                                <Plus className="w-4 h-4 mr-1" />
                                                Add Bin
                                            </Button>
                                        </div>

                                        {balanceBins.length > 0 && (
                                            <div className="space-y-2">
                                                {balanceBins.map((bin) => (
                                                    <div
                                                        key={bin.bin_code}
                                                        className="flex items-center justify-between p-2 bg-slate-50 rounded-lg border border-slate-100"
                                                    >
                                                        <div className="text-sm">
                                                            <span className="font-mono font-bold text-slate-700">{bin.bin_code}</span>
                                                            <span className="ml-3 text-slate-500">
                                                                {bin.net_weight?.toFixed(3)} Kg
                                                            </span>
                                                        </div>
                                                        <IconButton
                                                            aria-label="Remove bin"
                                                            variant="ghost"
                                                            size="icon-sm"
                                                            onClick={() => handleRemoveBin(bin.bin_code)}
                                                        >
                                                            <Trash2 className="w-4 h-4 text-danger" />
                                                        </IconButton>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </>
                                )}

                                {noBalanceBin && (
                                    <p className="text-xs text-slate-500">
                                        No balance bin will be recorded for this production entry
                                    </p>
                                )}
                            </CardContent>
                        </Card>

                        {error && (
                            <Alert variant="destructive" className="bg-red-50 border-red-200 rounded-sm py-2">
                                <AlertTriangle className="w-4 h-4 mr-2" />
                                <span className="text-sm">{error}</span>
                            </Alert>
                        )}

                        <Button
                            onClick={handleSubmit}
                            disabled={isSubmitting || !operator || !weight}
                            className="w-full h-12 text-base font-bold bg-emerald-600 hover:bg-emerald-700"
                        >
                            {isSubmitting ? 'Submitting...' : 'Submit Production Entry'}
                        </Button>
                    </div>

                    {/* Right Panel - Batch Details Summary */}
                    <Card className="flex-1 border-slate-200 shadow-sm flex flex-col overflow-hidden bg-white">
                        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
                            <div className="flex items-center gap-2 text-sm font-semibold">
                                <Package className="w-4 h-4 text-blue-300" />
                                Draft Payload
                            </div>
                            <span className="text-[10px] font-semibold text-slate-400 tracking-[0.18em]">
                                {batchDetails.length} BATCHES
                            </span>
                        </div>
                        <CardContent className="p-4 space-y-3 flex-1 overflow-auto">

                            <div className="space-y-3">
                                <div className="p-3 bg-slate-900 rounded-lg text-white">
                                    <div className="text-xs text-slate-400 uppercase tracking-wider">Lot Number</div>
                                    <div className="text-xl font-mono font-semibold">{scanLotNumber}</div>
                                </div>

                                <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-100">
                                    <div className="text-xs text-emerald-600 uppercase tracking-wider font-semibold">Produced Weight</div>
                                    <div className="text-3xl font-semibold text-emerald-700">
                                        {weight || '0.000'} <span className="text-lg">Kg</span>
                                    </div>
                                </div>

                                <div className="grid grid-cols-3 gap-2">
                                    <div className="p-2 bg-slate-50 rounded-lg text-center">
                                        <div className="text-xs text-slate-500">Lifts</div>
                                        <div className="text-lg font-semibold text-slate-700">{numberOfLifts || '-'}</div>
                                    </div>
                                    <div className="p-2 bg-slate-50 rounded-lg text-center">
                                        <div className="text-xs text-slate-500">Cavities</div>
                                        <div className="text-lg font-semibold text-slate-700">{noOfRunningCavities || '-'}</div>
                                    </div>
                                    <div className="p-2 bg-slate-50 rounded-lg text-center">
                                        <div className="text-xs text-slate-500">Curing</div>
                                        <div className="text-lg font-semibold text-slate-700">{curingTime || '-'}m</div>
                                    </div>
                                </div>

                                {isInjectionMoulding && (
                                    <div className="grid grid-cols-2 gap-2">
                                        <div className="p-2 bg-amber-50 rounded-lg text-center border border-amber-100">
                                            <div className="text-xs text-amber-600">Purged</div>
                                            <div className="text-lg font-semibold text-amber-700">{purgedCompound || '0.000'} Kg</div>
                                        </div>
                                        <div className="p-2 bg-amber-50 rounded-lg text-center border border-amber-100">
                                            <div className="text-xs text-amber-600">Leakage</div>
                                            <div className="text-lg font-semibold text-amber-700">{compoundLeakage || '0.000'} Kg</div>
                                        </div>
                                    </div>
                                )}

                                <Separator />

                                <div>
                                    <div className="text-xs text-slate-500 uppercase tracking-wider mb-2">Balance Bins ({balanceBins.length})</div>
                                    {balanceBins.length === 0 ? (
                                        <p className="text-sm text-slate-400">
                                            {noBalanceBin ? 'No balance bin (disabled)' : 'No bins added yet'}
                                        </p>
                                    ) : (
                                        <div className="space-y-1">
                                            {balanceBins.map((bin) => (
                                                <div key={bin.bin_code} className="flex justify-between text-sm p-2 bg-slate-50 rounded">
                                                    <span className="font-mono font-bold">{bin.bin_code}</span>
                                                    <span className="text-slate-600">{bin.net_weight?.toFixed(3)} Kg</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Success Modal */}
            <Dialog open={showSuccessModal} onOpenChange={handleSuccessClose}>
                <DialogContent className="sm:max-w-md bg-slate-900 border-slate-800 text-white">
                    <DialogHeader>
                        <div className="flex items-center space-x-3">
                            <CheckCircle className="w-8 h-8 text-emerald-400" />
                            <div>
                                <h3 className="text-lg font-bold">Production Entry Submitted</h3>
                                <p className="text-sm text-slate-400">Reference: {scanLotNumber}</p>
                            </div>
                        </div>
                    </DialogHeader>

                    {submissionResult?.results && (
                        <div className="space-y-3 pt-2">
                            <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                Sync Results
                            </Label>
                            {submissionResult.results.map((res, idx) => (
                                <div
                                    key={idx}
                                    className={`p-3 rounded-lg border ${res.status === 'Success'
                                            ? 'bg-emerald-900/30 border-emerald-700'
                                            : 'bg-red-900/30 border-red-700'
                                        }`}
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="font-bold">{res.target}</span>
                                        <span className={res.status === 'Success' ? 'text-emerald-400' : 'text-red-400'}>
                                            {res.status}
                                        </span>
                                    </div>
                                    {res.error && (
                                        <p className="text-xs text-red-300 mt-1">{res.error}</p>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}

                    <div className="flex gap-3 pt-2">
                        <Button
                            variant="outline"
                            className="flex-1 border-slate-700 text-white hover:bg-slate-800"
                            onClick={handleSuccessClose}
                        >
                            Close
                        </Button>
                        <Button
                            className="flex-1 bg-emerald-600 hover:bg-emerald-700"
                            onClick={handleStartNext}
                        >
                            <Plus className="w-4 h-4 mr-1" />
                            Next Entry
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </ProcessScreen>
    )
}
