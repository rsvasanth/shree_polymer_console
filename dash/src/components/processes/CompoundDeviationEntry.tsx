import { useState, useEffect, useRef } from 'react'
import { useFrappePostCall, useFrappeAuth } from 'frappe-react-sdk'
import {
    Button,
    Layer,
    Tag,
    InlineNotification,
    TextInput,
    TextArea,
    Tile,
    Modal,
    InlineLoading,
    Stack,
    StructuredListWrapper,
    StructuredListHead,
    StructuredListRow,
    StructuredListCell,
    StructuredListBody,
} from '@carbon/react'
import {
    User, Chemistry, CheckmarkFilled,
    WarningFilled, Search, Package, DataBase, WarningAlt, Misuse, Security, Renew,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'
import { useUserInfo } from '@/hooks/useUserInfo'
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { Time } from '@carbon/icons-react'
import { AttachmentSection } from '@/components/shared/AttachmentSection'
import { ProcessScreen } from '@/components/shared/ProcessScreen'

// ─── Types ────────────────────────────────────────────────────────────────────

interface CompoundReading {
    specification: string
    min_value: string
    max_value: string
    reading_1: string
    status: string
}

interface CompoundInfo {
    item_code: string
    compound_ref: string
    batch_no: string
    qty: number
    available_qty: number
    stock_id: string
    dc_receipt_id?: string
    warehouse: string
    qi_name: string
    creation: string
    readings: CompoundReading[]
    reference_type?: string
    reference_name?: string
    /** Legacy mix barcode — e.g. C_55EC01_C_26D09X3 — required for Legacy scan_compound */
    mix_barcode?: string
    /** SPP batch number — used by Bridge to resolve Legacy batch_no via SE Detail */
    spp_batch_no?: string
    /** Moulding-station cavity captured on the source CI — carried forward verbatim */
    cavity_no?: number
    no_enough_aging?: number
    deviation_name?: string | null
    deviation_sync_status?: string | null
    deviation_ops_sync_status?: string | null
    deviation_legacy_sync_status?: string | null
    deviation_legacy_error?: string | null
    deviation_ops_error?: string | null
    deviation_reason?: string | null
    deviation_status?: string | null
}

// ─── Spec → Legacy field mapping (mirrors CompoundInspectionEntry) ────────────

const SPEC_MAP: Record<string, { legacy_key: string; oor_key: string; min_key: string; max_key: string }> = {
    'hardness': { legacy_key: 'hardness_observed', oor_key: 'no_enough_hardness', min_key: 'min_hardness', max_key: 'max_hardness' },
    'specific gravity': { legacy_key: 'sg_observed', oor_key: 'no_enough_sg', min_key: 'sg_min', max_key: 'sg_max' },
    'ts2': { legacy_key: 'ts2_observed', oor_key: 'no_enough_ts2', min_key: 'ts2_min', max_key: 'ts2_max' },
    'tc 90': { legacy_key: 'tc_90_observed', oor_key: 'no_enough_tc90', min_key: 'tc_90_min', max_key: 'tc_90_max' },
}

function mapSpecKeys(specification: string) {
    const key = (specification || '').toLowerCase().trim()
    return SPEC_MAP[key] || {
        legacy_key: key + '_observed',
        oor_key: 'oor_' + key,
        min_key: 'min_' + key,
        max_key: 'max_' + key,
    }
}

function flattenReadings(readings: CompoundReading[]): Record<string, number> {
    const out: Record<string, number> = {}
    readings.forEach(r => {
        const m = mapSpecKeys(r.specification)
        const min = parseFloat(r.min_value)
        const max = parseFloat(r.max_value)
        const val = parseFloat(r.reading_1)
        const oor = !isNaN(min) && !isNaN(max) && !isNaN(val) && (val < min || val > max)
        out[m.legacy_key] = isNaN(val) ? 0 : val
        out[m.oor_key] = oor ? 1 : 0
        out[m.min_key] = isNaN(min) ? 0 : min
        out[m.max_key] = isNaN(max) ? 0 : max
    })
    return out
}

type DeviationStatus = 'Accepted' | 'Rejected' | 'Rework'

export function CompoundDeviationEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {

    const { template, isLoading: isTemplateLoading } = useProcessTemplate(processCode)
    const { isSystemManager, isAdministrator } = useUserInfo()
    const { currentUser } = useFrappeAuth()

    const [postingDate, setPostingDate] = useState(format(new Date(), 'yyyy-MM-dd'))
    const [postingTime, setPostingTime] = useState(format(new Date(), 'HH:mm'))


    // ── State ─────────────────────────────────────────────────────────────────


    const [pendingInspections, setPendingInspections] = useState<CompoundInfo[]>([])
    const [compoundInfo, setCompoundInfo] = useState<CompoundInfo | null>(null)

    const [reason, setReason] = useState('')

    const [approverId, setApproverId] = useState('')
    const [approverName, setApproverName] = useState('')
    const [approverEmail, setApproverEmail] = useState('')

    const [error, setError] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [isFetching, setIsFetching] = useState(true)
    const [showResultModal, setShowResultModal] = useState(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)
    const [submittedStatus, setSubmittedStatus] = useState<DeviationStatus | null>(null)
    const [attachments, setAttachments] = useState<string[]>([])

    // ── Idempotency ref — minted once per logical entry, cleared on reset ─────
    const referenceIdRef = useRef<string | null>(null)

    // ── API hooks ─────────────────────────────────────────────────────────────
    const { call: validateOperator } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_operator_role'
    )
    const { call: getRejectedInspections } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.get_rejected_compound_inspections'
    )
    const { call: initializeSubmission } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.initialize_submission'
    )
    const { call: executeSubmissionStep } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.execute_submission_step'
    )

    // ── Handlers ──────────────────────────────────────────────────────────────

    const fetchPendingInspections = async () => {
        setIsFetching(true)
        setError('')
        try {
            const res = await getRejectedInspections({})
            const result = res?.message || res
            if (result?.status === 'Success') {
                setPendingInspections(result.data || [])
            } else {
                setError(result?.message || 'Failed to fetch pending deviations')
            }
        } catch (e: any) {
            setError(e.message || String(e))
        } finally {
            setIsFetching(false)
        }
    }

    useEffect(() => {
        fetchPendingInspections()
    }, [])



    const handleApproverScan = async () => {
        if (!approverId.trim()) return
        setError('')
        try {
            const res = await validateOperator({ employee_id: approverId, required_role: 'Quality Inspector' })
            const result = res?.message || res
            if (result?.status === 'Success') {
                setApproverName(result.employee_name || approverId)
                setApproverEmail(result.user_id || '')
            }
            else { setApproverName(''); setApproverEmail(''); setError(result?.message || 'Quality Manager not authorized') }
        } catch (e: any) { setError(e.message || String(e)) }
    }

    const buildPayload = (status: DeviationStatus) => {
        if (!compoundInfo || !reason || !approverName) return null
        if (!referenceIdRef.current) referenceIdRef.current = Date.now().toString()
        const referenceId = referenceIdRef.current

        // ProcessTemplate type definition is incomplete — cast for legacy fallback fields
        const tpl = template as any
        const warehouses = template?.warehouses || []
        const sourceConfig = warehouses.find((w: any) => w.purpose === 'Source')
        const targetConfig = warehouses.find((w: any) => w.purpose === 'Target')
        const scrapConfig = warehouses.find((w: any) => w.purpose === 'Scrap')

        // Ops warehouses — fallback to compoundInfo.warehouse for source (live location)
        const opsSourceWarehouse = compoundInfo.warehouse || sourceConfig?.ops_warehouse || ""
        const opsTargetWarehouse = targetConfig?.ops_warehouse || tpl?.final_batch_target_warehouse || tpl?.target_warehouse || ""
        const opsScrapWarehouse = scrapConfig?.ops_warehouse || ""
        const opsToWarehouse = status === 'Accepted' ? opsTargetWarehouse : (status === 'Rejected' ? opsScrapWarehouse : opsSourceWarehouse)

        // Legacy warehouses — Bridge uses these to insert into the Legacy Stock Entry
        const legacySourceWarehouse = sourceConfig?.legacy_warehouse || tpl?.source_warehouse || ""
        const legacyTargetWarehouse = targetConfig?.legacy_warehouse || tpl?.target_warehouse || ""
        const legacyScrapWarehouse = scrapConfig?.legacy_warehouse || ""
        const legacyToWarehouse = status === 'Accepted' ? legacyTargetWarehouse : (status === 'Rejected' ? legacyScrapWarehouse : legacySourceWarehouse)

        // Legacy resolution: spp_batch_no IS the Legacy mix barcode (e.g. C_26D28X8).
        // mix_barcode field in cache may have been polluted with item_code on legacy CIs that
        // pre-dated the barcode flow — prefer spp_batch_no, fall back to mix_barcode.
        const legacyBarcode = compoundInfo.spp_batch_no || ''

        const readingsMap = flattenReadings(compoundInfo.readings || [])

        return {
            reference_id: referenceId,
            metadata: {
                process_type: 'COMPOUND_DEVIATION',
                process_code: processCode,
                entry_role: 'Quality Manager',
                inspection_date: postingDate,
                inspection_time: postingTime,
            },
            config: {
                company: template?.company || "Shree Polymer Products",
                source_warehouse: opsSourceWarehouse,
                target_warehouse: opsToWarehouse,
                legacy_source_warehouse: legacySourceWarehouse,
                legacy_target_warehouse: legacyToWarehouse,
                operation: 'Compound Deviation',
            },
            // ── Flat context keys for Ops TransactionEngine {{placeholder}} resolution ──
            compound_ref: compoundInfo.compound_ref,
            item_code: compoundInfo.item_code,
            batch_no: compoundInfo.batch_no,
            // Ops sequence templates use both {{qty}} (legacy alias) and {{transfer_qty}}.
            // Provide both so any template variant resolves cleanly.
            qty: compoundInfo.available_qty,
            transfer_qty: compoundInfo.available_qty,
            sample_size: compoundInfo.available_qty,
            from_warehouse: opsSourceWarehouse,
            to_warehouse: opsToWarehouse,
            allow_zero_valuation_rate: 1,
            status,
            // Ops sequence uses {{operator_id}} for inspected_by; surface it at top level.
            operator_id: approverEmail || approverId,
            operator_name: approverName,
            run_as: currentUser as string,
            inspected_by: currentUser as string,
            attachments,
            // ── Legacy CI body — same shape as Accepted CI, with QA approver populated ──
            compound_inspection_data: {
                posting_date: postingDate,
                posting_time: postingTime,
                scan_compound: legacyBarcode,
                mix_barcode: legacyBarcode,
                spp_batch_no: legacyBarcode,
                stock_id: compoundInfo.stock_id,
                stock_entry_ref: '',
                item_code: compoundInfo.item_code,
                compound_ref: compoundInfo.compound_ref,
                batch_no: compoundInfo.batch_no,
                dc_receipt_id: compoundInfo.dc_receipt_id || '',
                batch_qty: compoundInfo.qty,
                transfer_qty: compoundInfo.available_qty,
                cavity_no: compoundInfo.cavity_no || 0,   // carried forward from source CI
                qc_template: '',
                operator_id: approverId,            // QA acts as operator on the deviation entry
                operator_name: approverName,
                source_warehouse: legacySourceWarehouse,
                from_warehouse: legacySourceWarehouse,
                to_warehouse: legacyToWarehouse,
                no_enough_aging: 0,                 // deviation flow does not deal with maturation aging
                approver_id: '',                    // no maturation approver on deviation
                approver_name: '',
                scan_approver: '',
                quality_approver_id: approverId,    // QA approver — populated for deviation
                quality_approver_name: approverName,
                scan_quality_approver: approverId,
                retest_reason: '',
                status,
                remarks: reason,
                __attachments: attachments,
                ...readingsMap,
            },
            // ── Deviation-only extras consumed by the Bridge after CI body is populated ──
            compound_deviation_data: {
                deviation_reason: reason,
                status,
                approver_id: approverId,
                approver_email: approverEmail,
                approver_name: approverName,
                destination_warehouse: opsToWarehouse,
            },
            // ── Ops Quality Inspection record ──
            quality_inspection_data: {
                report_date: postingDate,
                report_time: postingTime,
                item_code: compoundInfo.item_code,
                batch_no: compoundInfo.batch_no,
                deviation_reason: reason,
                status,
                reference_type: compoundInfo.reference_type,
                reference_name: compoundInfo.reference_name,
                custom_additional_remarks: reason,
                readings: (compoundInfo.readings || []).map(r => ({
                    specification: r.specification,
                    reading_1: r.reading_1,
                    min_value: r.min_value,
                    max_value: r.max_value,
                    numeric: 1,
                    status: r.status,
                })),
                __attachments: attachments,
            },
            stock_entry_data: status === 'Accepted' ? {
                posting_date: postingDate,
                posting_time: postingTime,
                purpose: 'Material Transfer',
                allow_zero_valuation_rate: 1,
                items: [{
                    item_code: compoundInfo.item_code,
                    qty: compoundInfo.available_qty,
                    batch_no: compoundInfo.batch_no,
                    s_warehouse: opsSourceWarehouse,
                    t_warehouse: opsTargetWarehouse,
                }],
            } : null,
        }
    }

    const handleSubmit = async (status: DeviationStatus) => {
        setError('')
        if (!compoundInfo) return setError('Select a compound deviation first')
        if (!reason.trim()) return setError('Enter a reason for the deviation')
        if (!approverName) return setError('Quality Manager scan required to Accept/Reject')

        const payload = buildPayload(status)
        if (!payload) return setError('Failed to build payload')

        setIsSubmitting(true)
        setSubmittedStatus(status)
        try {
            const initRes = await initializeSubmission({ payload })
            const initResult = initRes?.message || initRes
            if (initResult?.status !== 'Success')
                throw new Error(initResult?.message || 'Failed to initialize submission')

            const { target_logs, reference_id } = initResult

            setSubmissionResult({
                status: 'Processing',
                reference_id,
                results: target_logs.map((tl: any) => ({ target: tl.target, status: 'Pending' })),
            })
            setShowResultModal(true)

            const allResults = await Promise.all(
                target_logs.map(async (logInfo: any) => {
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) =>
                            r.target === logInfo.target ? { ...r, status: 'Processing' } : r
                        ),
                    }))
                    try {
                        const stepRes = await executeSubmissionStep({ log_name: logInfo.log_name, target_info: logInfo })
                        const stepResult = stepRes?.message || stepRes
                        const outcome = { target: logInfo.target, status: stepResult.status, result: stepResult.result }
                        setSubmissionResult((prev: any) => ({
                            ...prev,
                            results: prev.results.map((r: any) =>
                                r.target === logInfo.target ? { ...r, status: outcome.status } : r
                            ),
                        }))
                        return outcome
                    } catch (stepErr: any) {
                        const outcome = { target: logInfo.target, status: 'Failed', result: { message: stepErr.message } }
                        setSubmissionResult((prev: any) => ({
                            ...prev,
                            results: prev.results.map((r: any) =>
                                r.target === logInfo.target ? { ...r, status: 'Failed' } : r
                            ),
                        }))
                        return outcome
                    }
                })
            )

            const finalStatus = allResults.every(r => r.status === 'Success') ? 'Success'
                : allResults.some(r => r.status === 'Success') ? 'Partial Success' : 'Failed'
            setSubmissionResult((prev: any) => ({ ...prev, status: finalStatus, results: allResults }))
        } catch (e: any) {
            setError(e.message || String(e))
            setShowResultModal(false)
            setSubmittedStatus(null)
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleReset = () => {
        referenceIdRef.current = null
        setCompoundInfo(null)
        setReason('')
        setAttachments([])
        setApproverId(''); setApproverName('')
        setPostingDate(format(new Date(), 'yyyy-MM-dd'))
        setPostingTime(format(new Date(), 'HH:mm'))
        setError(''); setIsSubmitting(false)
        setShowResultModal(false); setSubmissionResult(null)
        setSubmittedStatus(null)
        fetchPendingInspections()
    }

    // ─── Render ───────────────────────────────────────────────────────────────

    if (isTemplateLoading) {
        return (
            <Tile>
                <InlineLoading description="Loading process template..." />
            </Tile>
        )
    }

    if (!template) {
        return (
            <Stack gap={5}>
                <InlineNotification
                    kind="error"
                    lowContrast
                    hideCloseButton
                    title="Error"
                    subtitle={`Failed to load process template for ${processCode}`}
                />
                <Button kind="ghost" onClick={onCancel}>Back to Dashboard</Button>
            </Stack>
        )
    }

    const warehouses = template.warehouses || []
    const targetConfig = warehouses.find((w: any) => w.purpose === 'Target')
    const scrapConfig = warehouses.find((w: any) => w.purpose === 'Scrap')

    const opsTargetWarehouse = targetConfig?.ops_warehouse || template.final_batch_target_warehouse || template.target_warehouse || ""
    const opsScrapWarehouse = scrapConfig?.ops_warehouse || ""

    return (
        <ProcessScreen
            icon={WarningAlt}
            title="Compound Deviation"
            subtitle="QA Override — Exception Handling Station"
            date={postingDate}
            onDateChange={setPostingDate}
            time={postingTime}
            onTimeChange={setPostingTime}
            canEditDateTime={isSystemManager || isAdministrator}
            headerExtra={(
                <Tag type="warm-gray">
                    <WarningAlt size={12} /> {pendingInspections.length} Pending
                </Tag>
            )}
            headerActions={(
                <Button
                    size="sm"
                    kind="ghost"
                    onClick={fetchPendingInspections}
                    disabled={isFetching}
                    renderIcon={Renew}
                >
                    Refresh
                </Button>
            )}
            onCancel={onCancel}
            footer={{
                left: (
                    <>
                        <span>{pendingInspections.length} Pending in Queue</span>
                        {compoundInfo && (
                            <>
                                <span>Selected: {compoundInfo.batch_no}</span>
                                <span>{compoundInfo.available_qty} / {compoundInfo.qty} Kg Available</span>
                            </>
                        )}
                        {approverName && (
                            <Tag type="blue">QM: {approverName}</Tag>
                        )}
                    </>
                ),
                right: compoundInfo ? { label: 'Clear Selection', onClick: handleReset, disabled: isSubmitting } : undefined,
            }}
        >

            {/* ── Result Modal ── */}
            <Modal
                open={showResultModal}
                onRequestClose={() => { setShowResultModal(false); onComplete?.(submissionResult) }}
                modalHeading={
                    submissionResult?.status === 'Success' ? `Deviation ${submittedStatus}` :
                        submissionResult?.status === 'Processing' ? 'Synchronizing Systems...' :
                            submissionResult?.status === 'Partial Success' ? 'Partial Sync Success' : 'Submission Failed'
                }
                passiveModal
                size="md"
            >
                <Stack gap={5}>
                    <InlineNotification
                        kind={submissionResult?.status === 'Failed' ? 'warning' : 'success'}
                        lowContrast
                        hideCloseButton
                        title={submissionResult?.status === 'Failed' ? 'Submission failed' : `Deviation ${submittedStatus}`}
                        subtitle={`Reference ID: ${submissionResult?.reference_id ?? ''}`}
                    />

                    {/* Per-target sync status */}
                    <Stack gap={3}>
                        {(submissionResult?.results || []).map((res: any, idx: number) => (
                            <div key={idx} className="spp-row spp-row--between">
                                <span className="spp-kv__value">{res.target} System</span>
                                {res.status === 'Pending' || res.status === 'Processing' ? (
                                    <InlineLoading description={res.status} />
                                ) : (
                                    <Tag type={res.status === 'Success' ? 'green' : 'red'}>{res.status}</Tag>
                                )}
                            </div>
                        ))}
                    </Stack>

                    <div className="spp-actions-end">
                        <Button kind="primary" onClick={() => { setShowResultModal(false); onComplete?.(submissionResult) }}>
                            Confirm &amp; Continue
                        </Button>
                    </div>
                </Stack>
            </Modal>

            {/* ── Error banner ── */}
            {error && (
                <InlineNotification
                    kind="error"
                    lowContrast
                    hideCloseButton
                    title="Cannot continue"
                    subtitle={error}
                />
            )}

            {/* Two-column body grid */}
            <div className="spp-columns">

                {/* ── Left col: Queue List ── */}
                <Tile className="spp-side-panel spp-panel">
                    <div className="spp-panel-header">
                        <h3 className="spp-panel-header__title">
                            <Chemistry size={16} /> Pending Deviations
                        </h3>
                        <Tag type="outline">{pendingInspections.length}</Tag>
                    </div>
                    <div className="spp-panel-body spp-panel-body--scroll">
                        <Stack gap={3}>
                            {isFetching ? (
                                <InlineLoading description="Loading pending deviations..." />
                            ) : pendingInspections.length === 0 ? (
                                <div className="spp-empty-state">
                                    <p className="spp-text-secondary">No pending rejected compounds found.</p>
                                </div>
                            ) : (
                                pendingInspections.map((ci, idx) => (
                                    <Tile
                                        key={idx}
                                        onClick={() => setCompoundInfo(ci)}
                                        className={compoundInfo?.qi_name === ci.qi_name ? 'cds--tile--is-selected' : ''}
                                    >
                                        <Stack gap={2}>
                                            <div className="spp-row spp-row--between">
                                                <span className="spp-section-title">{ci.batch_no}</span>
                                                <span className="spp-kv__value">{ci.qty} kg</span>
                                            </div>
                                            <span className="spp-text-secondary">{ci.item_code}</span>
                                            <div className="spp-row">
                                                {ci.mix_barcode && (
                                                    <span className="spp-kv">
                                                        <span className="spp-kv__label">Mix</span>
                                                        <span className="spp-kv__value">{ci.mix_barcode}</span>
                                                    </span>
                                                )}
                                                {ci.spp_batch_no && (
                                                    <span className="spp-kv">
                                                        <span className="spp-kv__label">SPP</span>
                                                        <span className="spp-kv__value">{ci.spp_batch_no}</span>
                                                    </span>
                                                )}
                                            </div>
                                            {ci.available_qty < ci.qty && (
                                                <Tag type="red">Available: {ci.available_qty} kg</Tag>
                                            )}
                                            {ci.deviation_sync_status && (
                                                <Tag type="red">
                                                    <Misuse size={12} /> Sync {ci.deviation_sync_status}
                                                </Tag>
                                            )}
                                            <span className="spp-text-secondary">
                                                {ci.creation ? format(new Date(ci.creation), 'dd MMM, HH:mm') : ci.qi_name}
                                            </span>
                                        </Stack>
                                    </Tile>
                                ))
                            )}
                        </Stack>
                    </div>
                </Tile>

                {/* ── Right col: Detail View & Actions ── */}
                <div className="spp-fill-column spp-scroll">
                    {!compoundInfo ? (
                        <div className="spp-empty-state">
                            <Search size={40} />
                            <h3 className="spp-section-title">Select a Compound</h3>
                            <p className="spp-text-secondary">
                                Select a rejected compound batch from the queue on the left to review readings and resolve the deviation.
                            </p>
                        </div>
                    ) : (
                        <Stack gap={4}>
                            {/* Availability Warning */}
                            {compoundInfo.available_qty < compoundInfo.qty && (
                                <InlineNotification
                                    kind="warning"
                                    lowContrast
                                    hideCloseButton
                                    title="Stock Availability Alert"
                                    subtitle={`Only ${compoundInfo.available_qty} KG is currently available in the inspection warehouse. The remaining ${(compoundInfo.qty - compoundInfo.available_qty).toFixed(3)} KG may be locked in other transactions. The deviation will only process the available quantity.`}
                                />
                            )}

                            {compoundInfo.no_enough_aging === 1 && (
                                <InlineNotification
                                    kind="warning"
                                    lowContrast
                                    hideCloseButton
                                    title="Maturation Alert"
                                    subtitle="This batch has NOT completed its required maturation period. Approval here will authorize its early use."
                                />
                            )}

                            {compoundInfo.deviation_sync_status && (
                                <InlineNotification
                                    kind="error"
                                    lowContrast
                                    hideCloseButton
                                    title={`Deviation Sync ${compoundInfo.deviation_sync_status}`}
                                    subtitle={`A deviation entry was already made for this batch, but sync to ERPNext failed.${compoundInfo.deviation_legacy_error ? ` Legacy Bridge: ${compoundInfo.deviation_legacy_error}` : ''}${compoundInfo.deviation_ops_error ? ` Ops DB: ${compoundInfo.deviation_ops_error}` : ''} Please resolve the data error above and resubmit the deviation below to retry.`}
                                />
                            )}

                            {/* Two-column split: review + action */}
                            <div className="spp-columns">

                                {/* ── Review column ── */}
                                <div className="spp-fill-column">

                                    {/* Identity Hero */}
                                    <Tile>
                                        <Stack gap={4}>
                                            <div className="spp-row spp-row--between">
                                                <Stack gap={2}>
                                                    <span className="spp-kv__label">Batch No.</span>
                                                    <span className="spp-section-title">{compoundInfo.batch_no}</span>
                                                    <span className="spp-text-secondary">{compoundInfo.item_code}</span>
                                                </Stack>
                                                <Stack gap={2}>
                                                    <span className="spp-kv__label">Qty</span>
                                                    <span className="spp-section-title">{compoundInfo.qty} Kg</span>
                                                </Stack>
                                            </div>
                                            <div className="spp-row">
                                                {compoundInfo.mix_barcode && (
                                                    <Tag type="outline">Mix: {compoundInfo.mix_barcode}</Tag>
                                                )}
                                                {compoundInfo.spp_batch_no && (
                                                    <Tag type="outline">SPP: {compoundInfo.spp_batch_no}</Tag>
                                                )}
                                                {compoundInfo.cavity_no ? (
                                                    <Tag type="outline">Cavity #{compoundInfo.cavity_no}</Tag>
                                                ) : null}
                                            </div>
                                        </Stack>
                                    </Tile>

                                    {/* Quality Specifications */}
                                    <Tile className="spp-panel">
                                        <div className="spp-panel-header">
                                            <h3 className="spp-panel-header__title">
                                                <WarningFilled size={16} /> Why It Failed
                                            </h3>
                                            <Tag type="red">
                                                {compoundInfo.readings?.filter(r => {
                                                    const min = parseFloat(r.min_value); const max = parseFloat(r.max_value); const val = parseFloat(r.reading_1)
                                                    return !isNaN(min) && !isNaN(max) && !isNaN(val) && (val < min || val > max)
                                                }).length || 0} OOR
                                            </Tag>
                                        </div>
                                        <div className="spp-panel-body spp-panel-body--scroll">
                                            <StructuredListWrapper>
                                                <StructuredListHead>
                                                    <StructuredListRow head>
                                                        <StructuredListCell head>Parameter</StructuredListCell>
                                                        <StructuredListCell head>Range</StructuredListCell>
                                                        <StructuredListCell head>Observed</StructuredListCell>
                                                    </StructuredListRow>
                                                </StructuredListHead>
                                                <StructuredListBody>
                                                    {compoundInfo.readings?.map((r, i) => {
                                                        const min = parseFloat(r.min_value); const max = parseFloat(r.max_value); const val = parseFloat(r.reading_1)
                                                        const isOut = !isNaN(min) && !isNaN(max) && !isNaN(val) && (val < min || val > max)
                                                        return (
                                                            <StructuredListRow key={i}>
                                                                <StructuredListCell>
                                                                    <div className="spp-row">
                                                                        {isOut && <Tag type="red" size="sm">OOR</Tag>}
                                                                        <span className="spp-kv__value">{r.specification}</span>
                                                                    </div>
                                                                </StructuredListCell>
                                                                <StructuredListCell>
                                                                    <span className="spp-text-secondary">{r.min_value} – {r.max_value}</span>
                                                                </StructuredListCell>
                                                                <StructuredListCell>
                                                                    {isOut
                                                                        ? <Tag type="red">{r.reading_1 || '—'}</Tag>
                                                                        : <span className="spp-kv__value">{r.reading_1 || '—'}</span>
                                                                    }
                                                                </StructuredListCell>
                                                            </StructuredListRow>
                                                        )
                                                    })}
                                                </StructuredListBody>
                                            </StructuredListWrapper>
                                        </div>
                                    </Tile>
                                </div>

                                {/* ── Action column ── */}
                                <Tile className="spp-side-panel spp-panel">
                                    <div className="spp-panel-header">
                                        <h3 className="spp-panel-header__title">
                                            <Security size={16} /> Resolve Deviation
                                        </h3>
                                    </div>
                                    <div className="spp-panel-body spp-panel-body--scroll">
                                        <Stack gap={4}>
                                            {/* Step 1 — Justification */}
                                            <Stack gap={2}>
                                                <span className="spp-kv__label">Justification</span>
                                                <Layer>
                                                    <TextArea
                                                        id="deviation-reason"
                                                        size="lg"
                                                        labelText="Justification"
                                                        value={reason}
                                                        onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setReason(e.target.value)}
                                                        placeholder="Why is this batch being resolved this way?"
                                                        rows={3}
                                                        maxCount={500}
                                                    />
                                                </Layer>
                                                <div className="spp-row spp-row--between">
                                                    <span className="spp-text-secondary">{reason.length === 0 ? 'Required' : 'Saved on submit'}</span>
                                                    <span className="spp-text-secondary">{reason.length}/500</span>
                                                </div>
                                            </Stack>

                                            {/* Step 2 — Attachments */}
                                            <Stack gap={2}>
                                                <span className="spp-kv__label">Attachments (optional)</span>
                                                <AttachmentSection
                                                    urls={attachments}
                                                    onAdd={(url) => setAttachments(prev => [...prev, url])}
                                                    onRemove={(url) => setAttachments(prev => prev.filter(u => u !== url))}
                                                    disabled={isSubmitting}
                                                />
                                            </Stack>

                                            {/* Step 3 — QM scan */}
                                            <Stack gap={2}>
                                                <span className="spp-kv__label">Quality Manager Approval</span>
                                                {approverName ? (
                                                    <div className="spp-row spp-row--between">
                                                        <Tag type="green">
                                                            <CheckmarkFilled size={16} /> {approverName}
                                                        </Tag>
                                                        <Button
                                                            kind="ghost"
                                                            size="sm"
                                                            onClick={() => { setApproverId(''); setApproverName('') }}
                                                        >
                                                            Change
                                                        </Button>
                                                    </div>
                                                ) : (
                                                    <Layer>
                                                        <div className="spp-row">
                                                            <div className="spp-fill-column">
                                                                <TextInput
                                                                    id="approver-id-input"
                                                                    size="lg"
                                                                    labelText="QM Badge"
                                                                    placeholder="Scan QM badge..."
                                                                    value={approverId}
                                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setApproverId(e.target.value)}
                                                                    onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && handleApproverScan()}
                                                                />
                                                            </div>
                                                            <Button kind="ghost" size="lg" onClick={handleApproverScan} renderIcon={Search} iconDescription="Scan" hasIconOnly />
                                                        </div>
                                                    </Layer>
                                                )}
                                            </Stack>

                                            {/* Step 4 — Verdict */}
                                            <Stack gap={3}>
                                                <span className="spp-kv__label">Verdict</span>
                                                {(!reason || !approverName) && (
                                                    <InlineNotification
                                                        kind="warning"
                                                        lowContrast
                                                        hideCloseButton
                                                        title="Incomplete"
                                                        subtitle="Complete justification and QM approval to enable verdict"
                                                    />
                                                )}

                                                {/* Primary path: Accept */}
                                                <Button
                                                    kind="primary"
                                                    size="lg"
                                                    onClick={() => handleSubmit('Accepted')}
                                                    disabled={isSubmitting || !approverName || !reason}
                                                    renderIcon={CheckmarkFilled}
                                                >
                                                    Accept — Release for Use
                                                </Button>

                                                {/* Secondary path */}
                                                <Button
                                                    kind="secondary"
                                                    size="lg"
                                                    onClick={() => handleSubmit('Rework')}
                                                    disabled={isSubmitting || !approverName || !reason}
                                                    renderIcon={Renew}
                                                >
                                                    Rework
                                                </Button>

                                                {/* Destructive path */}
                                                <Button
                                                    kind="danger"
                                                    size="lg"
                                                    onClick={() => handleSubmit('Rejected')}
                                                    disabled={isSubmitting || !approverName || !reason}
                                                    renderIcon={Misuse}
                                                >
                                                    Scrap
                                                </Button>
                                            </Stack>
                                        </Stack>
                                    </div>
                                </Tile>
                            </div>

                        </Stack>
                    )}
                </div>
            </div>
        </ProcessScreen>
    )
}
