import { useState, useEffect, useRef } from 'react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import {
    Tile,
    Button,
    ButtonSet,
    TextInput,
    InlineNotification,
    Modal,
    ComboBox,
    Layer,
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
    Save,
    Document,
    Printer,
} from '@carbon/icons-react'
import { frappe } from '@/lib/frappe'
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { ScanSequence } from '@/components/carbon/process/ScanSequence'
import { useProcessDraft, type ProcessDraft } from '@/lib/useProcessDraft'
import { ProcessDrafts } from '@/components/shared/ProcessDrafts'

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
    error?: string
    ok?: boolean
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

    // ── Save-draft (reusable) ──────────────────────────────────────────────
    const { saveDraft, listDrafts, loadDraft, findByScan, deleteDraft } =
        useProcessDraft('MOULDING_PRODUCTION_ENTRY')
    const [drafts, setDrafts] = useState<ProcessDraft[]>([])
    const [currentDraftName, setCurrentDraftName] = useState<string | null>(null)
    const [isSavingDraft, setIsSavingDraft] = useState(false)
    const [draftBusyName, setDraftBusyName] = useState<string | null>(null)
    const [draftNotice, setDraftNotice] = useState<string | null>(null)

    const refreshDrafts = async () => {
        try { setDrafts(await listDrafts()) } catch { /* non-blocking */ }
    }
    useEffect(() => { refreshDrafts() }, [])

    // The full entry state, minus transient UI (loading/errors/employee list).
    const serializeDraft = () => ({
        reference_id: referenceIdRef.current,
        formPhase, scanLotNumber, jobCard, mouldReference, compound, compoundName,
        sppBatchNumber, compoundAvailable, weight, numberOfLifts, noOfRunningCavities,
        curingTime, mouldingDate, isInjectionMoulding, purgedCompound, compoundLeakage,
        operator, operatorName, supervisor, supervisorName, noBalanceBin,
        balanceBins, batchDetails,
    })

    // Replay a saved draft back into the screen for correction.
    const applyDraft = (p: any, draftName: string | null) => {
        referenceIdRef.current = p.reference_id ?? null
        setScanLotNumber(p.scanLotNumber ?? '')
        setJobCard(p.jobCard ?? '')
        setMouldReference(p.mouldReference ?? '')
        setCompound(p.compound ?? '')
        setCompoundName(p.compoundName ?? '')
        setSppBatchNumber(p.sppBatchNumber ?? '')
        setCompoundAvailable(Number(p.compoundAvailable) || 0)
        setWeight(p.weight ?? '')
        setNumberOfLifts(p.numberOfLifts ?? '')
        setNoOfRunningCavities(p.noOfRunningCavities ?? '')
        setCuringTime(p.curingTime ?? '')
        setMouldingDate(p.mouldingDate ?? format(new Date(), 'yyyy-MM-dd'))
        setIsInjectionMoulding(!!p.isInjectionMoulding)
        setPurgedCompound(p.purgedCompound ?? '')
        setCompoundLeakage(p.compoundLeakage ?? '')
        setOperator(p.operator ?? '')
        setOperatorName(p.operatorName ?? '')
        setSupervisor(p.supervisor ?? '')
        setSupervisorName(p.supervisorName ?? '')
        setNoBalanceBin(!!p.noBalanceBin)
        setBalanceBins(Array.isArray(p.balanceBins) ? p.balanceBins : [])
        setBatchDetails(Array.isArray(p.batchDetails) ? p.batchDetails : [])
        setError(null)
        setCurrentDraftName(draftName)
        setFormPhase(p.formPhase === 'lot_scan' ? 'lot_scan' : 'production')
    }

    const handleSaveDraft = async () => {
        if (!scanLotNumber.trim()) {
            setError('Scan a lot before saving a draft.')
            return
        }
        setIsSavingDraft(true)
        setError(null)
        try {
            const label = `Lot ${scanLotNumber}${weight ? ` · ${weight} kg` : ''}`
            const res = await saveDraft(serializeDraft(), {
                scanKey: scanLotNumber, label, name: currentDraftName || undefined,
            })
            setCurrentDraftName(res.name)
            setDraftNotice(`Draft saved — ${label}`)
            await refreshDrafts()
        } catch (err: any) {
            setError(err?.message || 'Failed to save draft.')
        } finally {
            setIsSavingDraft(false)
        }
    }

    const handleResumeDraft = async (d: ProcessDraft) => {
        setDraftBusyName(d.name)
        try {
            const loaded = await loadDraft(d.name)
            applyDraft(loaded.payload || {}, d.name)
            setDraftNotice(`Resumed draft — ${d.draft_label || d.scan_key || d.name}`)
        } catch (err: any) {
            setError(err?.message || 'Failed to load draft.')
        } finally {
            setDraftBusyName(null)
        }
    }

    const handleDeleteDraft = async (d: ProcessDraft) => {
        setDraftBusyName(d.name)
        try {
            await deleteDraft(d.name)
            if (currentDraftName === d.name) setCurrentDraftName(null)
            await refreshDrafts()
        } catch (err: any) {
            setError(err?.message || 'Failed to discard draft.')
        } finally {
            setDraftBusyName(null)
        }
    }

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
                process_code: 'MOULDING_PRODUCTION_ENTRY',
            }) as any

            const result: LotValidationResult = res?.message || res

            // Block at SCAN: already-moulded lot, or a lot with no compound issued
            // (both returned as status 'Failed' by validate_lot_number). Don't let
            // the operator into the production form for a bad lot.
            if (result.status === 'Error' || result.status === 'Failed' || result.ok === false) {
                setError(result.error || result.message || 'Lot validation failed')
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

            // Auto-resume: if this operator has a saved draft for this lot, load
            // it (replaying their entered values) instead of a blank production form.
            try {
                const existing = await findByScan(scanLotNumber.trim())
                if (existing) {
                    const loaded = await loadDraft(existing.name)
                    applyDraft(loaded.payload || {}, existing.name)
                    setDraftNotice(`Resumed saved draft for lot ${scanLotNumber.trim()}`)
                    return
                }
            } catch { /* draft lookup is best-effort — fall through to a fresh form */ }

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

            // A fully successful submit consumes the draft (if this entry came
            // from one) — it's now a real transaction, not a pending draft.
            if (overallStatus === 'Success' && currentDraftName) {
                try { await deleteDraft(currentDraftName) } catch { /* non-blocking */ }
                setCurrentDraftName(null)
                refreshDrafts()
            }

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

    // Print the moulding (Job Card For Moulding) label — same label/template as
    // the Work Planning print, rendered by the backend from this lot's Job Card.
    const handlePrintMouldingLabel = async () => {
        if (!jobCard) {
            setError('No Job Card available to print the label')
            return
        }
        try {
            const res = await frappe.call(
                'shree_polymer_console.shree_polymer_console.api.render_moulding_label',
                { job_card: jobCard }
            ) as any
            const html = res?.message ?? res
            if (!html || typeof html !== 'string') {
                setError('Could not render the moulding label')
                return
            }
            const w = window.open('', '_blank', 'width=420,height=620')
            if (!w) {
                setError('Popup blocked — allow popups to print the label')
                return
            }
            w.document.write(html)
            w.document.close()
            w.focus()
            setTimeout(() => w.print(), 300)
        } catch (e: any) {
            setError(e?.message || 'Failed to render the moulding label')
        }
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
        setCurrentDraftName(null)
        setDraftNotice(null)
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
            footerActions={
                formPhase === 'production' ? (
                    <ButtonSet>
                        <Button kind="secondary" size="lg" onClick={onCancel} disabled={isSubmitting}>
                            Abort process
                        </Button>
                        <Button
                            kind="tertiary"
                            size="lg"
                            renderIcon={Save}
                            onClick={handleSaveDraft}
                            disabled={isSavingDraft || isSubmitting || !scanLotNumber}
                        >
                            {isSavingDraft ? 'Saving…' : currentDraftName ? 'Update draft' : 'Save draft'}
                        </Button>
                        <Button
                            kind="primary"
                            size="lg"
                            renderIcon={ArrowRight}
                            onClick={handleSubmit}
                            disabled={isSubmitting || !operator || !weight}
                        >
                            {isSubmitting ? 'Submitting…' : 'Submit Production Entry'}
                        </Button>
                    </ButtonSet>
                ) : undefined
            }
        >
            {draftNotice && (
                <InlineNotification
                    kind="success"
                    lowContrast
                    title="Draft"
                    subtitle={draftNotice}
                    onCloseButtonClick={() => setDraftNotice(null)}
                />
            )}

            {/* Phase 1: Lot Scan */}
            {formPhase === 'lot_scan' && (
                <div className="spp-columns">
                    <Tile className="spp-side-panel spp-panel">
                        <div className="spp-panel-header">
                            <h3 className="spp-panel-header__title">Scan sequence</h3>
                        </div>
                        <div className="spp-panel-body spp-panel-body--scroll">
                            <Stack gap={6}>
                                <ScanSequence
                                    currentIndex={0}
                                    steps={[
                                        { label: 'Production Lot' },
                                        { label: 'Production Entry', secondaryLabel: 'Waiting for valid lot' },
                                    ]}
                                />
                                <Layer>
                                    <form onSubmit={handleLotScan}>
                                        <Stack gap={4}>
                                            <TextInput
                                                id="lot-scan"
                                                ref={lotInputRef}
                                                size="lg"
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
                                                size="lg"
                                                renderIcon={ArrowRight}
                                                disabled={!scanLotNumber.trim() || isLoading}
                                            >
                                                {isLoading ? 'Validating…' : 'Validate Lot'}
                                            </Button>
                                        </Stack>
                                    </form>
                                </Layer>
                            </Stack>
                        </div>
                    </Tile>

                    <div className="spp-fill-column">
                        <Tile className="spp-panel">
                            <div className="spp-panel-header">
                                <h3 className="spp-panel-header__title">
                                    <Document size={16} /> Saved drafts
                                </h3>
                                {drafts.length > 0 && <Tag type="cool-gray">{drafts.length}</Tag>}
                            </div>
                            <div className="spp-panel-body spp-panel-body--scroll">
                                {drafts.length === 0 ? (
                                    <div className="spp-empty-state">
                                        <Industry size={40} />
                                        <h4 className="spp-section-title">No Lot Loaded</h4>
                                        <p className="spp-text-secondary">
                                            Scan a lot to build a production entry, or resume a saved draft here.
                                        </p>
                                    </div>
                                ) : (
                                    <ProcessDrafts
                                        drafts={drafts}
                                        onResume={handleResumeDraft}
                                        onDelete={handleDeleteDraft}
                                        busyName={draftBusyName}
                                    />
                                )}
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
                            <Tile className="spp-panel">
                                <div className="spp-panel-header">
                                    <h3 className="spp-panel-header__title">Lot information</h3>
                                </div>
                                <div className="spp-panel-body spp-panel-body--scroll">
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
                                </div>
                            </Tile>

                            {/* Production Details */}
                            <Tile className="spp-panel">
                                <div className="spp-panel-header">
                                    <h3 className="spp-panel-header__title">Production entry</h3>
                                </div>
                                <div className="spp-panel-body spp-panel-body--scroll">
                                    <Layer>
                                        <Stack gap={4}>
                                            <TextInput
                                                id="moulding-date"
                                                type="date"
                                                size="lg"
                                                value={mouldingDate}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setMouldingDate(e.target.value)}
                                                max={format(new Date(), 'yyyy-MM-dd')}
                                                labelText="Moulding date"
                                            />
                                            <TextInput
                                                id="produced-weight"
                                                type="number"
                                                step="0.001"
                                                size="lg"
                                                value={weight}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setWeight(e.target.value)}
                                                placeholder="0.000"
                                                labelText="Produced weight (Kg)"
                                            />
                                            <div className="spp-field-row">
                                                <TextInput
                                                    id="number-of-lifts"
                                                    type="number"
                                                    size="lg"
                                                    value={numberOfLifts}
                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNumberOfLifts(e.target.value)}
                                                    placeholder="0"
                                                    labelText="Lifts"
                                                />
                                                <TextInput
                                                    id="no-of-running-cavities"
                                                    type="number"
                                                    size="lg"
                                                    value={noOfRunningCavities}
                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNoOfRunningCavities(e.target.value)}
                                                    placeholder="0"
                                                    labelText="Cavities"
                                                />
                                                <TextInput
                                                    id="curing-time"
                                                    type="number"
                                                    size="lg"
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
                                                        size="lg"
                                                        value={purgedCompound}
                                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPurgedCompound(e.target.value)}
                                                        placeholder="0.000"
                                                        labelText="Purged (Kg)"
                                                    />
                                                    <TextInput
                                                        id="compound-leakage"
                                                        type="number"
                                                        step="0.001"
                                                        size="lg"
                                                        value={compoundLeakage}
                                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCompoundLeakage(e.target.value)}
                                                        placeholder="0.000"
                                                        labelText="Leakage (Kg)"
                                                    />
                                                </div>
                                            )}
                                        </Stack>
                                    </Layer>
                                </div>
                            </Tile>

                            {/* Operator & Supervisor */}
                            <Tile className="spp-panel">
                                <div className="spp-panel-header">
                                    <h3 className="spp-panel-header__title">Operator &amp; Supervisor</h3>
                                </div>
                                <div className="spp-panel-body spp-panel-body--scroll">
                                    <Layer>
                                        <Stack gap={4}>
                                            {operatorListEmpty ? (
                                                <TextInput
                                                    id="operator-scan"
                                                    size="lg"
                                                    value={operator}
                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setOperator(e.target.value.toUpperCase())}
                                                    placeholder="Scan operator badge"
                                                    labelText="Operator"
                                                />
                                            ) : (
                                                <ComboBox
                                                    id="operator-select"
                                                    size="lg"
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
                                                size="lg"
                                                titleText="Supervisor (optional)"
                                                placeholder="Select supervisor"
                                                items={employeeComboItems}
                                                itemToString={(item: any) => item?.label ?? ''}
                                                selectedItem={employeeComboItems.find((o: any) => o.id === supervisor) ?? null}
                                                onChange={({ selectedItem }: any) => handleSupervisorSelect(selectedItem?.id ?? '')}
                                                helperText={supervisorName || undefined}
                                            />
                                        </Stack>
                                    </Layer>
                                </div>
                            </Tile>

                            {/* Balance Bins */}
                            <Tile className="spp-panel">
                                <div className="spp-panel-header">
                                    <h3 className="spp-panel-header__title">Balance bins</h3>
                                    <Checkbox
                                        id="no-balance-bin"
                                        labelText="No balance bin"
                                        checked={noBalanceBin}
                                        onChange={(_: any, { checked }: any) => setNoBalanceBin(checked)}
                                    />
                                </div>
                                <div className="spp-panel-body spp-panel-body--scroll">
                                    {!noBalanceBin && (
                                        <Layer>
                                            <Stack gap={3}>
                                                <TextInput
                                                    id="bin-code"
                                                    ref={binInputRef}
                                                    size="lg"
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
                                                        size="lg"
                                                        value={activeGrossWeight}
                                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setActiveGrossWeight(e.target.value)}
                                                        placeholder="0.000"
                                                        labelText="Gross (Kg)"
                                                    />
                                                    <TextInput
                                                        id="tare-weight"
                                                        type="number"
                                                        step="0.001"
                                                        size="lg"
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
                                        </Layer>
                                    )}
                                    {noBalanceBin && (
                                        <p className="spp-text-secondary">No balance bin will be recorded for this production entry</p>
                                    )}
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
                        </Stack>
                    </div>

                    {/* Right panel – summary */}
                    <div className="spp-fill-column spp-scroll">
                        <Tile className="spp-panel spp-panel--flex">
                            <div className="spp-panel-header">
                                <h3 className="spp-panel-header__title">Draft payload</h3>
                            </div>
                            <div className="spp-panel-body spp-panel-body--scroll">
                                <Stack gap={5}>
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
                            </div>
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
                    <Button
                        kind="tertiary"
                        size="sm"
                        renderIcon={Printer}
                        onClick={handlePrintMouldingLabel}
                        disabled={!jobCard}
                    >
                        Print moulding label
                    </Button>
                </Stack>
            </Modal>
        </ProcessScreen>
    )
}
