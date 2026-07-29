import { useState, useEffect, useRef } from 'react'
import { useFrappePostCall, useFrappeAuth } from 'frappe-react-sdk'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'
import { useUserInfo } from '@/hooks/useUserInfo'
import {
    Button,
    Tag,
    InlineNotification,
    TextInput,
    TextArea,
    Tile,
    Modal,
    InlineLoading,
    Stack,
    Layer,
    StructuredListWrapper,
    StructuredListHead,
    StructuredListRow,
    StructuredListCell,
    StructuredListBody,
} from '@carbon/react'
import {
    User, Chemistry, Scales, CheckmarkFilled,
    Search, Package, Time,
    WarningAlt, RecentlyViewed, Printer, Document,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { AttachmentSection } from '@/components/shared/AttachmentSection'
import { ProcessScreen } from '@/components/shared/ProcessScreen'

// ─── Types ────────────────────────────────────────────────────────────────────

interface QCReading {
    specification: string
    observed: string
    min_value: number
    max_value: number
    unit: string
    legacy_key: string   // e.g. 'hardness_observed'
    oor_key: string      // e.g. 'no_enough_hardness'
    min_key: string      // e.g. 'min_hardness'
    max_key: string      // e.g. 'max_hardness'
    numeric: number      // 1 for numeric, 0 for text
}

interface CompoundInfo {
    item_code: string
    item_name?: string
    compound_ref: string
    batch_no: string
    qty: number
    stock_id: string
    dc_receipt_id: string
    stock_entry_ref?: string
    warehouse: string
    qc_template: string
    // Legacy / Bridge identifiers — populated from validate_compound_barcode response
    scan_compound?: string
    mix_barcode?: string
    spp_batch_no?: string
    min_hardness: number; max_hardness: number
    sg_min: number; sg_max: number
    ts2_min: number; ts2_max: number
    tc_90_min: number; tc_90_max: number
    parameters: Array<{ specification: string; min_value: number; max_value: number; unit: string }>
    is_retest?: boolean
    previous_rejection_date?: string
    previous_rejection_name?: string
}

// ─── QC Out-of-range helper ───────────────────────────────────────────────────

function isOOR(observed: string, min: number, max: number, numeric: number = 1): boolean {
    if (numeric === 0) return false
    const v = parseFloat(observed)
    if (isNaN(v) || observed === '') return false
    return v < min || v > max
}

// ─── Component ────────────────────────────────────────────────────────────────

export function CompoundInspectionEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {

    const { template, isLoading, getStepValidations } = useProcessTemplate(processCode)
    const { isSystemManager, isAdministrator } = useUserInfo()
    const { currentUser } = useFrappeAuth()

    const [postingDate, setPostingDate] = useState(format(new Date(), 'yyyy-MM-dd'))
    const [postingTime, setPostingTime] = useState(format(new Date(), 'HH:mm'))

    // ── Form state ────────────────────────────────────────────────────────────
    const [operatorId, setOperatorId] = useState('')
    const [operatorName, setOperatorName] = useState('')

    const [barcodeInput, setBarcodeInput] = useState('')
    const [compoundInfo, setCompoundInfo] = useState<CompoundInfo | null>(null)

    const [sampleWeight, setSampleWeight] = useState('')
    const [cavityNo, setCavityNo] = useState('')

    const [noEnoughAging, setNoEnoughAging] = useState(false)
    const [agingChecked, setAgingChecked] = useState(false)

    const [approverId, setApproverId] = useState('')
    const [approverName, setApproverName] = useState('')

    // QC readings — built dynamically from compoundInfo.parameters
    const [readings, setReadings] = useState<QCReading[]>([])
    const [remarks, setRemarks] = useState('')

    const [attachments, setAttachments] = useState<string[]>([])

    const [retestReason, setRetestReason] = useState('')

    // Idempotency — minted once per logical entry; cleared on reset so a new entry gets a fresh key
    const referenceIdRef = useRef<string | null>(null)

    // UI state
    const [error, setError] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [showResultModal, setShowResultModal] = useState(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    // ── API hooks (same pattern as MixingProcessEntry) ────────────────────────
    const { call: validateOperator } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_operator_role'
    )
    const { call: validateCompoundBarcode } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_compound_barcode'
    )
    const { call: saveLabel } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.save_compound_inspection_label'
    )
    const { call: getHistory } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.get_compound_inspection_history'
    )
    const { call: checkAging } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.check_compound_aging'
    )
    const { call: initializeSubmission } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.initialize_submission'
    )
    const { call: executeSubmissionStep } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.execute_submission_step'
    )

    // History state
    const [history, setHistory] = useState<any[]>([])
    const [isHistoryOpen, setIsHistoryOpen] = useState(false)

    useEffect(() => {
        if (isHistoryOpen) {
            fetchHistory()
        }
    }, [isHistoryOpen])

    const fetchHistory = async () => {
        try {
            const res = await getHistory({})
            if (res?.message) setHistory(res.message)
        } catch (e) {
            // suppress — history is non-critical
        }
    }

    // ── Derived values ────────────────────────────────────────────────────────
    const transferQty = compoundInfo
        ? Math.max(0, compoundInfo.qty - (parseFloat(sampleWeight) || 0) / 1000)
        : 0

    const anyOOR = readings.some(r => isOOR(r.observed, r.min_value, r.max_value, r.numeric))

    const status: 'Accepted' | 'Rejected' | '' = readings.length > 0 && readings.every(r => r.observed !== '')
        ? (anyOOR || noEnoughAging ? 'Rejected' : 'Accepted')
        : ''

    const warehouses = template?.warehouses || []
    const sourceConfig = warehouses.find((w: any) => w.purpose === 'Source')
    const wipConfig = warehouses.find((w: any) => w.purpose === 'WIP')
    const targetConfig = warehouses.find((w: any) => {
        if (w.purpose !== 'Target') return false
        if (!w.condition) return true
        if (w.condition === 'status == \'Accepted\'' && status === 'Accepted') return true
        if (w.condition === 'status == \'Rejected\'' && status === 'Rejected') return true
        return false
    }) || warehouses.find((w: any) => w.purpose === 'Target')

    // Ops Warehouses
    const opsSourceWarehouse = sourceConfig?.ops_warehouse || template?.ops_default_source_warehouse || template?.source_warehouse || ""
    const opsTargetWarehouse = targetConfig?.ops_warehouse || template?.final_batch_target_warehouse || template?.target_warehouse || ""
    const opsWipWarehouse = wipConfig?.ops_warehouse || template?.ops_wip_warehouse || template?.wip_warehouse || ""

    // Legacy Warehouses
    const legacySourceWarehouse = sourceConfig?.legacy_warehouse || template?.source_warehouse || ""
    const legacyTargetWarehouse = targetConfig?.legacy_warehouse || template?.target_warehouse || ""
    const legacyWipWarehouse = wipConfig?.legacy_warehouse || template?.wip_warehouse || ""

    // ── Event handlers ────────────────────────────────────────────────────────

    const handleOperatorScan = async () => {
        if (!operatorId.trim()) return
        setError('')
        try {
            const res = await validateOperator({ employee_id: operatorId, required_role: 'Compound Inspector' })
            const result = res?.message || res
            if (result?.status === 'Success') {
                setOperatorName(result.employee_name || operatorId)
            } else {
                setOperatorName('')
                setError(result?.message || `Mixing Operator ${operatorId} not authorized`)
            }
        } catch (e: any) { setError(e.message || String(e)) }
    }

    const handleBarcodeScan = async () => {
        if (!barcodeInput.trim()) return
        setError('')
        try {
            const res = await validateCompoundBarcode({ barcode: barcodeInput })
            const result = res?.message || res
            if (result?.status === 'Success' && result.compound) {
                const compound = result.compound
                setCompoundInfo(compound)
                // Build QC readings array from parameters
                const spec_map: Record<string, { legacy_key: string; oor_key: string; min_key: string; max_key: string }> = {
                    'hardness': { legacy_key: 'hardness_observed', oor_key: 'no_enough_hardness', min_key: 'min_hardness', max_key: 'max_hardness' },
                    'specific gravity': { legacy_key: 'sg_observed', oor_key: 'no_enough_sg', min_key: 'sg_min', max_key: 'sg_max' },
                    'ts2': { legacy_key: 'ts2_observed', oor_key: 'no_enough_ts2', min_key: 'ts2_min', max_key: 'ts2_max' },
                    'tc 90': { legacy_key: 'tc_90_observed', oor_key: 'no_enough_tc90', min_key: 'tc_90_min', max_key: 'tc_90_max' },
                }
                const builtReadings: QCReading[] = (compound.parameters || []).map((p: any) => {
                    const key = (p.specification || '').toLowerCase().trim()
                    const mapped = spec_map[key] || { legacy_key: key + '_observed', oor_key: 'oor_' + key, min_key: 'min_' + key, max_key: 'max_' + key }
                    return {
                        specification: p.specification,
                        observed: '',
                        min_value: p.min_value ?? 0,
                        max_value: p.max_value ?? 0,
                        unit: p.unit || '',
                        legacy_key: mapped.legacy_key,
                        oor_key: mapped.oor_key,
                        min_key: mapped.min_key,
                        max_key: mapped.max_key,
                        numeric: p.numeric ?? 1,
                    }
                })
                setReadings(builtReadings)
                setBarcodeInput('')
                // Immediately check aging
                handleCheckAging(compound)
            } else {
                setError(result?.message || 'Invalid compound barcode')
            }
        } catch (e: any) { setError(e.message || String(e)) }
    }

    const handleCheckAging = async (compound: any) => {
        try {
            // Forward every mix-time anchor the scan resolved. Without these the
            // server can't find the compound's mix time and fails safe, blocking
            // maturation forever even for long-matured batches. `barcode` lets
            // Ops resolve the producing Stock Entry; `stock_id` short-circuits it
            // when the real SE name is known.
            const res = await checkAging({
                compound_ref: compound.compound_ref || compound.item_code,
                barcode: compound.scan_compound || compound.spp_batch_no || '',
                stock_id: compound.stock_entry_ref || compound.stock_id || '',
                dc_receipt_id: compound.dc_receipt_id || '',
            })
            const result = res?.message || res
            setNoEnoughAging(result?.no_enough_aging === 1 || result?.no_enough_aging === true)
            setAgingChecked(true)
        } catch { setAgingChecked(true) }
    }

    const handleApproverScan = async () => {
        if (!approverId.trim()) return
        setError('')
        try {
            const res = await validateOperator({ employee_id: approverId, required_role: 'Quality Executive' })
            const result = res?.message || res
            if (result?.status === 'Success') setApproverName(result.employee_name || approverId)
            else { setApproverName(''); setError(result?.message || 'Approver not authorized') }
        } catch (e: any) { setError(e.message || String(e)) }
    }


    const updateReading = (idx: number, value: string) => {
        setReadings(prev => prev.map((r, i) => i === idx ? { ...r, observed: value } : r))
    }

    // ── Payload builder ───────────────────────────────────────────────────────

    const buildPayload = () => {
        if (!compoundInfo || !operatorName) return null
        if (!referenceIdRef.current) referenceIdRef.current = Date.now().toString()
        const referenceId = referenceIdRef.current
        const readingsMap: Record<string, any> = {}
        readings.forEach(r => {
            const val = r.numeric === 1 ? (parseFloat(r.observed) || 0) : r.observed
            readingsMap[r.legacy_key] = val
            readingsMap[r.oor_key] = isOOR(r.observed, r.min_value, r.max_value, r.numeric) ? 1 : 0
            readingsMap[r.min_key] = r.min_value   // e.g. min_hardness, sg_min ...
            readingsMap[r.max_key] = r.max_value   // e.g. max_hardness, sg_max ...
        })

        return {
            reference_id: referenceId,
            metadata: {
                process_type: 'COMPOUND_INSPECTION',
                process_code: processCode,
                entry_role: 'Quality Executive',
                inspection_date: postingDate,
                inspection_time: postingTime,
            },
            config: {
                source_warehouse: opsSourceWarehouse,
                target_warehouse: opsTargetWarehouse,
                legacy_source_warehouse: legacySourceWarehouse,
                legacy_target_warehouse: legacyTargetWarehouse,
                operation: 'Compound Testing',
            },
            // ── Flat context keys for Ops TransactionEngine {{placeholder}} resolution ──
            compound_ref: compoundInfo.compound_ref,
            item_code: compoundInfo.item_code,
            batch_no: compoundInfo.batch_no,
            sample_weight: parseFloat(sampleWeight) || 0,
            transfer_qty: transferQty,
            // Sample consumed in testing — moved to scrap (gms -> Kg). transfer_qty
            // already excludes this, so it's a separate scrap leg on the SE.
            sample_scrap_qty: (parseFloat(sampleWeight) || 0) / 1000,
            from_warehouse: opsSourceWarehouse,
            to_warehouse: opsTargetWarehouse,
            allow_zero_valuation_rate: 1,
            status,
            run_as: currentUser as string,                      // ERP user — TransactionEngine run_as
            inspected_by: currentUser as string,                // QI inspected_by field
            attachments,
            // ── Legacy / Bridge fields ──
            compound_inspection_data: {
                posting_date: postingDate,
                posting_time: postingTime,
                scan_compound: compoundInfo.scan_compound,
                mix_barcode: compoundInfo.mix_barcode,
                spp_batch_no: compoundInfo.spp_batch_no,
                stock_id: compoundInfo.stock_id,
                stock_entry_ref: compoundInfo.stock_entry_ref || '',
                item_code: compoundInfo.item_code,
                compound_ref: compoundInfo.compound_ref,
                batch_no: compoundInfo.batch_no,
                dc_receipt_id: compoundInfo.dc_receipt_id,
                sample_weight: parseFloat(sampleWeight) || 0,
                cavity_no: parseInt(cavityNo) || 0,
                batch_qty: compoundInfo.qty,
                transfer_qty: transferQty,
                qc_template: compoundInfo.qc_template,
                operator_id: operatorId,
                operator_name: operatorName,
                source_warehouse: legacySourceWarehouse,
                from_warehouse: legacySourceWarehouse,
                to_warehouse: legacyTargetWarehouse,
                no_enough_aging: noEnoughAging ? 1 : 0,
                approver_id: noEnoughAging ? approverId : '',
                approver_name: noEnoughAging ? approverName : '',
                scan_approver: noEnoughAging ? approverId : '',
                quality_approver_id: '',
                quality_approver_name: '',
                scan_quality_approver: '',
                retest_reason: compoundInfo.is_retest ? retestReason : '',
                status,
                remarks,
                __attachments: attachments,
                ...readingsMap,
            },
            // ── Ops Quality Inspection record ──
            quality_inspection_data: {
                report_date: postingDate,
                report_time: postingTime,
                item_code: compoundInfo.item_code,
                batch_no: compoundInfo.batch_no,
                stock_entry_ref: compoundInfo.stock_entry_ref || '',
                retest_reason: compoundInfo.is_retest ? retestReason : '',
                status,
                custom_additional_remarks: remarks,
                __attachments: attachments,
                readings: readings.map(r => ({
                    specification: r.specification,
                    reading_1: r.numeric === 1 ? String(parseFloat(r.observed) || 0) : r.observed,
                    min_value: r.min_value,
                    max_value: r.max_value,
                    numeric: r.numeric,
                    status: isOOR(r.observed, r.min_value, r.max_value, r.numeric) ? 'Rejected' : 'Accepted',
                })),
            },
            stock_entry_data: status === 'Accepted' ? {
                posting_date: postingDate,
                posting_time: postingTime,
                purpose: 'Material Transfer',
                allow_zero_valuation_rate: 1,
                items: [{
                    item_code: compoundInfo.item_code,
                    qty: transferQty,
                    batch_no: compoundInfo.batch_no,
                    s_warehouse: opsSourceWarehouse,
                    t_warehouse: opsTargetWarehouse,
                }],
            } : null,
        }
    }

    // ── Submit (same concurrent Promise.all pattern as MixingProcessEntry) ────

    const handleSubmit = async () => {
        setError('')
        // Validate required fields
        if (!operatorName) return setError('Please scan a valid Mixing Operator ID first')
        if (!compoundInfo) return setError('Please scan a compound barcode first')
        if (!sampleWeight || parseFloat(sampleWeight) <= 0 || parseFloat(sampleWeight) > 100)
            return setError('Sample weight must be between 1 and 100 grams')
        if (!cavityNo || parseInt(cavityNo) <= 0) return setError('Cavity No. must be a positive number')
        if (noEnoughAging && !approverName) return setError('Maturation approver scan required (aging insufficient)')
        if (readings.some(r => r.observed === '')) return setError('All QC readings must be entered')
        if (compoundInfo.is_retest && !retestReason.trim()) return setError('Retest reason is mandatory for previously rejected batches')

        const payload = buildPayload()
        if (!payload) return setError('Failed to build payload — please check all fields')

        setIsSubmitting(true)
        try {
            // 1. Initialize — creates Pending logs
            const initRes = await initializeSubmission({ payload })
            const initResult = initRes?.message || initRes
            if (initResult?.status !== 'Success')
                throw new Error(initResult?.message || 'Failed to initialize submission')

            const { target_logs, reference_id } = initResult

            // Show modal immediately with Pending state
            setSubmissionResult({
                status: 'Processing',
                reference_id,
                results: target_logs.map((tl: any) => ({ target: tl.target, status: 'Pending' })),
            })
            setShowResultModal(true)

            // 2. Execute each target concurrently — update UI as each completes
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

            // 3. Finalize overall status
            const finalStatus = allResults.every(r => r.status === 'Success') ? 'Success'
                : allResults.some(r => r.status === 'Success') ? 'Partial Success' : 'Failed'

            const updatedResult = { ...submissionResult, status: finalStatus, results: allResults }
            setSubmissionResult(updatedResult)

            // 4. If success, persist as label for history/reprint
            if (finalStatus === 'Success') {
                try {
                    const labelRes = await saveLabel({
                        label_data: JSON.stringify({
                            native_batch_no: compoundInfo.batch_no,
                            spp_batch_no: compoundInfo.spp_batch_no,
                            item_code: compoundInfo.item_code,
                            item_name: compoundInfo.item_name,
                            sample_weight: parseFloat(sampleWeight),
                            transfer_qty: transferQty,
                            status: status,
                            inspected_by: operatorName,
                            operator_id: operatorId,
                            readings: readings,
                        })
                    })
                    if (labelRes?.message?.barcode_image) {
                        setSubmissionResult((prev: any) => ({
                            ...prev,
                            barcode_image: labelRes.message.barcode_image,
                            name: labelRes.message.name
                        }))
                    }
                } catch {
                    // suppress — label persist is non-critical
                }
            }
        } catch (e: any) {
            setError(e.message || String(e))
            // Only hide modal if we haven't reached the "Processing" state yet
            if (!submissionResult) setShowResultModal(false)
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleReprint = async (inspectedDoc: any) => {
        const barcodeUrl = inspectedDoc.barcode_image;
        if (!barcodeUrl) return alert("Barcode image not found for this entry.");

        const printFrame = document.createElement('iframe');
        printFrame.style.position = 'fixed';
        printFrame.style.right = '0';
        printFrame.style.bottom = '0';
        printFrame.style.width = '0';
        printFrame.style.height = '0';
        printFrame.style.border = '0';
        document.body.appendChild(printFrame);

        const labelHtml = `
            <html>
                <head>
                    <style>
                    <style>
                        @page { size: 150mm 150mm; margin: 0; }
                        body {
                            margin: 0; padding: 10mm;
                            font-family: 'Inter', sans-serif;
                            display: flex; flex-direction: column; align-items: center; justify-content: center;
                            text-align: center;
                            background: white;
                        }
                        .header { font-size: 24pt; font-weight: 900; margin-bottom: 5mm; text-transform: uppercase; border-bottom: 5px solid black; width: 100%; padding-bottom: 2mm; }
                        .ref-id { font-size: 14pt; font-weight: 800; color: #444; margin-bottom: 2mm; font-family: monospace; }
                        .item { font-size: 28pt; font-weight: 900; margin: 2mm 0; line-height: 1.1; }
                        .batch { font-size: 18pt; font-weight: 700; background: #eee; padding: 1mm 4mm; border-radius: 2mm; margin-bottom: 4mm; }
                        .details { margin: 4mm 0; font-size: 16pt; font-weight: 700; width: 100%; display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
                        .detail-item { border: 2px solid #ddd; padding: 3mm; border-radius: 2mm; }
                        .barcode { width: 100mm; height: auto; margin-top: 5mm; }
                        .result { font-size: 24pt; font-weight: 900; color: ${inspectedDoc.status === 'Accepted' ? 'green' : 'red'}; margin-top: 5mm; border-top: 2px dashed #ccc; width: 100%; pt: 2mm; }
                    </style>
                </head>
                <body>
                    <div class="header">QC Inspection Label</div>
                    <div class="ref-id">${inspectedDoc.name || 'NEW ENTRY'}</div>
                    <div class="item">${inspectedDoc.item_name || inspectedDoc.item_code}</div>
                    <div class="batch">${inspectedDoc.spp_batch_no || inspectedDoc.native_batch_no}</div>
                    <div class="details">
                        <div class="detail-item">Wt: ${parseFloat(inspectedDoc.transfer_qty || 0).toFixed(3)} Kg</div>
                        <div class="detail-item">Smpl: ${inspectedDoc.sample_weight || '0'}g</div>
                    </div>
                    <div class="result">${inspectedDoc.status?.toUpperCase() || 'PASSED'}</div>
                    <img class="barcode" src="${window.location.origin}${barcodeUrl}" onload="window.print(); setTimeout(() => { window.parent.document.body.removeChild(window.frameElement); }, 500);" />
                </body>
            </html>
        `;

        printFrame.contentWindow?.document.open();
        printFrame.contentWindow?.document.write(labelHtml);
        printFrame.contentWindow?.document.close();
    }

    // ── Reset ─────────────────────────────────────────────────────────────────

    const handleReset = () => {
        referenceIdRef.current = null
        setOperatorId(''); setOperatorName('')
        setBarcodeInput(''); setCompoundInfo(null)
        setSampleWeight(''); setCavityNo('')
        setNoEnoughAging(false); setAgingChecked(false); setApproverId(''); setApproverName('')
        setAttachments([])
        setError(''); setIsSubmitting(false)
        setError('')
        setPostingDate(format(new Date(), 'yyyy-MM-dd'))
        setPostingTime(format(new Date(), 'HH:mm'))
        setIsSubmitting(false); setShowResultModal(false); setSubmissionResult(null)
    }

    if (isLoading) {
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

    // ─── History panel ────────────────────────────────────────────────────────
    // Gap report: no spp-* helper exists for a fixed-position side drawer.
    // Approximated as an inline tile section that appears in the body when open.
    const historyPanel = isHistoryOpen && (
        <Tile className="spp-panel">
            <div className="spp-panel-header">
                <h3 className="spp-panel-header__title">
                    <RecentlyViewed size={20} /> Recent Inspections
                </h3>
                <Button kind="ghost" size="sm" onClick={() => setIsHistoryOpen(false)}>
                    Close
                </Button>
            </div>
            <div className="spp-panel-body spp-panel-body--scroll">
                <div className="spp-scroll">
                    <Stack gap={3}>
                        {history.length === 0 ? (
                            <div className="spp-empty-state">
                                <Document size={48} />
                                <p className="spp-text-secondary">No recent inspections found</p>
                            </div>
                        ) : (
                            history.map((entry, idx) => (
                                <Tile key={idx}>
                                    <Stack gap={3}>
                                        <div className="spp-row spp-row--between">
                                            <span className="spp-section-title">{entry.name}</span>
                                            <Tag type={entry.status === 'Accepted' ? 'green' : 'red'}>{entry.status}</Tag>
                                        </div>
                                        <span className="spp-text-secondary">{entry.item_name}</span>
                                        <div className="spp-row">
                                            <span className="spp-kv">
                                                <span className="spp-kv__label">Inspector</span>
                                                <span className="spp-kv__value">{entry.operator_id}</span>
                                            </span>
                                            <span className="spp-kv">
                                                <span className="spp-kv__label">Transfer</span>
                                                <span className="spp-kv__value">{entry.transfer_qty?.toFixed(3)} Kg</span>
                                            </span>
                                        </div>
                                        <Button kind="ghost" size="sm" renderIcon={Printer} onClick={() => handleReprint(entry)}>
                                            Reprint Barcode
                                        </Button>
                                    </Stack>
                                </Tile>
                            ))
                        )}
                    </Stack>
                </div>
            </div>
        </Tile>
    )

    // ─── Render ────────────────────────────────────────────────────────────────

    return (
        <ProcessScreen
            icon={Chemistry}
            title="Compound Inspection"
            subtitle="QC Entry — Lab Testing Station"
            date={postingDate}
            onDateChange={setPostingDate}
            time={postingTime}
            onTimeChange={setPostingTime}
            canEditDateTime={isSystemManager || isAdministrator}
            headerActions={
                <Button
                    size="sm"
                    kind="ghost"
                    onClick={() => setIsHistoryOpen(true)}
                    renderIcon={RecentlyViewed}
                >
                    History
                </Button>
            }
            onCancel={onCancel}
            primaryAction={{
                label: isSubmitting ? 'Processing…' : 'Submit',
                onClick: handleSubmit,
                disabled: isSubmitting || !compoundInfo || !operatorName || readings.some(r => r.observed === '') || (compoundInfo?.is_retest && !retestReason.trim()) || (noEnoughAging && !approverName),
                loading: isSubmitting,
            }}
            footer={compoundInfo ? {
                left: (
                    <>
                        <span>{readings.filter(r => r.observed !== '').length}/{readings.length} Readings</span>
                        <span>Sample {sampleWeight || '—'}g</span>
                        <span>Transfer {transferQty.toFixed(3)} Kg</span>
                        {status && (
                            <Tag type={status === 'Accepted' ? 'green' : 'red'}>{status}</Tag>
                        )}
                    </>
                ),
                right: { label: 'Reset Form', onClick: handleReset, disabled: isSubmitting },
            } : undefined}
            bodyScrollable
        >
            {/* History panel */}
            {historyPanel}

            {/* ── Submission Result Modal ── */}
            <Modal
                open={showResultModal}
                onRequestClose={() => { setShowResultModal(false); onComplete?.(submissionResult) }}
                modalHeading={
                    submissionResult?.status === 'Success' ? 'Inspection Recorded' :
                        submissionResult?.status === 'Processing' ? 'Synchronizing Systems...' :
                            submissionResult?.status === 'Partial Success' ? 'Partial Sync Success' : 'Submission Failed'
                }
                size="lg"
                passiveModal
            >
                <Stack gap={5}>
                    <InlineNotification
                        kind={submissionResult?.status === 'Failed' ? 'warning' : 'success'}
                        lowContrast
                        hideCloseButton
                        title={submissionResult?.status === 'Failed' ? 'Submission failed' : 'Inspection submitted'}
                        subtitle={`Reference ID: ${submissionResult?.reference_id ?? ''}`}
                    />

                    {/* Summary */}
                    <div className="spp-field-row">
                        <Tile>
                            <Stack gap={2}>
                                <span className="spp-kv__label">Item</span>
                                <span className="spp-kv__value">{compoundInfo?.item_code}</span>
                                <span className="spp-text-secondary">{compoundInfo?.batch_no}</span>
                            </Stack>
                        </Tile>
                        <Tile>
                            <Stack gap={2}>
                                <span className="spp-kv__label">Sample Weight</span>
                                <span className="spp-kv__value">{sampleWeight} g</span>
                            </Stack>
                        </Tile>
                        <Tile>
                            <Stack gap={2}>
                                <span className="spp-kv__label">Result</span>
                                {status && <Tag type={status === 'Accepted' ? 'green' : 'red'}>{status}</Tag>}
                                {status === 'Accepted' && <span className="spp-text-secondary">→ {opsTargetWarehouse}</span>}
                            </Stack>
                        </Tile>
                    </div>

                    {submissionResult?.name && (
                        <Tile>
                            <Stack gap={2}>
                                <span className="spp-kv__label">Unique Reference ID</span>
                                <span className="spp-section-title">{submissionResult.name}</span>
                            </Stack>
                        </Tile>
                    )}

                    {/* Per-target sync status */}
                    <Stack gap={3}>
                        <span className="spp-kv__label">Orchestration Status</span>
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

                    <div className="spp-row spp-row--between">
                        <Button kind="ghost" onClick={() => { setShowResultModal(false); onComplete?.(submissionResult) }}>
                            Close
                        </Button>
                        <div className="spp-row">
                            {submissionResult?.status === 'Success' && (
                                <Button kind="secondary" renderIcon={Printer}
                                    onClick={() => handleReprint({
                                        item_name: compoundInfo?.item_name,
                                        item_code: compoundInfo?.item_code,
                                        spp_batch_no: compoundInfo?.spp_batch_no,
                                        native_batch_no: compoundInfo?.batch_no,
                                        transfer_qty: transferQty,
                                        sample_weight: sampleWeight,
                                        status: status,
                                        barcode_image: submissionResult?.barcode_image
                                    })}>
                                    Reprint Label
                                </Button>
                            )}
                            <Button kind="primary" onClick={() => { setShowResultModal(false); onComplete?.(submissionResult) }}>
                                Continue
                            </Button>
                        </div>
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

            {/* ── Scan Zone: Inspector + Barcode ── */}
            <Tile>
                <Layer>
                    <div className="spp-field-row">
                        {/* Operator */}
                        <Stack gap={3}>
                            <span className="spp-kv__label">
                                <User size={12} /> Compound Inspector
                            </span>
                            <div className="spp-row">
                                <div className="spp-fill-column">
                                    <TextInput
                                        id="operator-input"
                                        size="lg"
                                        labelText="Inspector ID"
                                        placeholder="Scan Inspector ID..."
                                        value={operatorId}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setOperatorId(e.target.value)}
                                        onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && handleOperatorScan()}
                                        disabled={!!operatorName}
                                    />
                                </div>
                                <Button
                                    kind="ghost"
                                    size="lg"
                                    onClick={handleOperatorScan}
                                    disabled={!!operatorName}
                                    renderIcon={operatorName ? CheckmarkFilled : Search}
                                    iconDescription="Scan operator"
                                    hasIconOnly
                                />
                            </div>
                            {operatorName && (
                                <Tag type="green">
                                    <CheckmarkFilled size={16} /> {operatorName}
                                </Tag>
                            )}
                        </Stack>

                        {/* Compound Barcode */}
                        <Stack gap={3}>
                            <span className="spp-kv__label">
                                <Chemistry size={12} /> Compound Barcode
                            </span>
                            <div className="spp-row">
                                <div className="spp-fill-column">
                                    <TextInput
                                        id="barcode-input"
                                        size="lg"
                                        labelText="Compound barcode"
                                        placeholder="Scan barcode..."
                                        value={barcodeInput}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setBarcodeInput(e.target.value)}
                                        onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && handleBarcodeScan()}
                                        disabled={!!compoundInfo || !operatorName}
                                    />
                                </div>
                                <Button
                                    kind="ghost"
                                    size="lg"
                                    onClick={handleBarcodeScan}
                                    disabled={!!compoundInfo || !operatorName}
                                    renderIcon={compoundInfo ? CheckmarkFilled : Search}
                                    iconDescription="Scan barcode"
                                    hasIconOnly
                                />
                            </div>
                            {compoundInfo && (
                                <Tag type="blue">
                                    <CheckmarkFilled size={16} /> {compoundInfo.batch_no}
                                </Tag>
                            )}
                        </Stack>
                    </div>
                </Layer>
            </Tile>

            {/* ── Body ── */}
            {!compoundInfo ? (
                <Tile>
                    <div className="spp-empty-state">
                        <Chemistry size={48} />
                        <h3 className="spp-section-title">Ready for Compound Inspection</h3>
                        <p className="spp-text-secondary">
                            Scan your Employee ID then scan the compound barcode to begin QC entry.
                        </p>
                    </div>
                </Tile>
            ) : (
                <div className="spp-columns">

                    {/* ── Left column ── */}
                    <div className="spp-fill-column">

                        {/* Compound details */}
                        <Tile className="spp-panel">
                            <div className="spp-panel-header">
                                <h3 className="spp-panel-header__title">
                                    <Chemistry size={16} /> Compound Details
                                </h3>
                            </div>
                            <div className="spp-panel-body spp-panel-body--scroll">
                                <Stack gap={4}>
                                    <div className="spp-field-row">
                                        <span className="spp-kv">
                                            <span className="spp-kv__label">Item Code</span>
                                            <span className="spp-kv__value">{compoundInfo.item_code}</span>
                                        </span>
                                        <span className="spp-kv">
                                            <span className="spp-kv__label">Batch No.</span>
                                            <span className="spp-kv__value">{compoundInfo.batch_no}</span>
                                        </span>
                                    </div>

                                    <Tile>
                                        <Stack gap={2}>
                                            <span className="spp-kv__label">SPP Batch No. / Mix Barcode</span>
                                            <span className="spp-section-title">{compoundInfo.spp_batch_no || compoundInfo.mix_barcode || '—'}</span>
                                        </Stack>
                                    </Tile>

                                    <div className="spp-field-row">
                                        <span className="spp-kv">
                                            <span className="spp-kv__label">Batch Qty</span>
                                            <span className="spp-kv__value">{compoundInfo.qty} Kg</span>
                                        </span>
                                        <span className="spp-kv">
                                            <span className="spp-kv__label">Warehouse</span>
                                            <span className="spp-kv__value">{compoundInfo.warehouse}</span>
                                        </span>
                                        <span className="spp-kv">
                                            <span className="spp-kv__label">DC Receipt</span>
                                            <span className="spp-kv__value">{compoundInfo.dc_receipt_id || '—'}</span>
                                        </span>
                                        <span className="spp-kv">
                                            <span className="spp-kv__label">QC Template</span>
                                            <span className="spp-kv__value">{compoundInfo.qc_template || '—'}</span>
                                        </span>
                                    </div>

                                    {/* Aging alert */}
                                    {agingChecked && noEnoughAging && (
                                        <InlineNotification
                                            kind="warning"
                                            lowContrast
                                            hideCloseButton
                                            title="Aging insufficient"
                                            subtitle="Maturation Approver required"
                                        />
                                    )}
                                </Stack>
                            </div>
                        </Tile>

                        {/* Sample Weight + Cavity + Transfer Qty */}
                        <Tile className="spp-panel">
                            <div className="spp-panel-header">
                                <h3 className="spp-panel-header__title">
                                    <Scales size={16} /> Sample &amp; Cavity
                                </h3>
                            </div>
                            <div className="spp-panel-body spp-panel-body--scroll">
                                <Layer>
                                    <div className="spp-field-row">
                                        <TextInput
                                            id="sample-weight-input"
                                            size="lg"
                                            labelText="Sample Weight (g)"
                                            type="number"
                                            min="0"
                                            max="100"
                                            step="0.1"
                                            placeholder="0.0"
                                            value={sampleWeight}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                                const val = e.target.value;
                                                if (parseFloat(val) > 100) {
                                                    setSampleWeight('100');
                                                } else {
                                                    setSampleWeight(val);
                                                }
                                            }}
                                            invalid={parseFloat(sampleWeight) > 100}
                                            invalidText="Max 100g allowed"
                                        />
                                        <TextInput
                                            id="cavity-no-input"
                                            size="lg"
                                            labelText="Cavity No."
                                            type="number"
                                            min="1"
                                            step="1"
                                            placeholder="1"
                                            value={cavityNo}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCavityNo(e.target.value)}
                                        />
                                        <div>
                                            <span className="spp-kv__label">Transfer Qty</span>
                                            <p className="spp-kv__value">{transferQty.toFixed(3)} Kg</p>
                                            <span className="spp-text-secondary">Batch − Sample</span>
                                        </div>
                                    </div>
                                </Layer>
                            </div>
                        </Tile>

                        {/* Maturation Approver (conditional) */}
                        {agingChecked && noEnoughAging && (
                            <Tile className="spp-panel">
                                <div className="spp-panel-header">
                                    <h3 className="spp-panel-header__title">
                                        <WarningAlt size={16} /> Maturation Approver
                                    </h3>
                                </div>
                                <div className="spp-panel-body spp-panel-body--scroll">
                                    <Stack gap={4}>
                                        <InlineNotification
                                            kind="warning"
                                            lowContrast
                                            hideCloseButton
                                            title="Maturation required"
                                            subtitle="This batch has not completed its required maturation period. A Quality Manager must approve this use."
                                        />
                                        <Layer>
                                            <div className="spp-row">
                                                <div className="spp-fill-column">
                                                    <TextInput
                                                        id="approver-input"
                                                        size="lg"
                                                        labelText="Approver ID"
                                                        placeholder="Scan Approver ID..."
                                                        value={approverId}
                                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setApproverId(e.target.value)}
                                                        onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && handleApproverScan()}
                                                        disabled={!!approverName}
                                                    />
                                                </div>
                                                <Button
                                                    kind="ghost"
                                                    size="lg"
                                                    onClick={handleApproverScan}
                                                    disabled={!!approverName}
                                                    renderIcon={approverName ? CheckmarkFilled : Search}
                                                    iconDescription="Scan approver"
                                                    hasIconOnly
                                                />
                                            </div>
                                        </Layer>
                                        {approverName && (
                                            <Tag type="green">
                                                <CheckmarkFilled size={16} /> {approverName}
                                            </Tag>
                                        )}
                                    </Stack>
                                </div>
                            </Tile>
                        )}
                    </div>

                    {/* ── Right column: QC Readings + Actions ── */}
                    <div className="spp-fill-column">

                        {/* Retest Reason Section */}
                        {compoundInfo.is_retest && (
                            <Tile className="spp-panel">
                                <div className="spp-panel-header">
                                    <h3 className="spp-panel-header__title">
                                        <WarningAlt size={16} /> Mandatory Retest Reason
                                    </h3>
                                </div>
                                <div className="spp-panel-body spp-panel-body--scroll">
                                    <Stack gap={3}>
                                        <InlineNotification
                                            kind="warning"
                                            lowContrast
                                            hideCloseButton
                                            title="Previously rejected"
                                            subtitle={`Rejected on ${format(new Date(compoundInfo.previous_rejection_date!), 'dd MMM, HH:mm')}`}
                                        />
                                        <Layer>
                                            <TextInput
                                                id="retest-reason-input"
                                                size="lg"
                                                labelText="Rationale"
                                                placeholder="Why is this being re-tested?"
                                                value={retestReason}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRetestReason(e.target.value)}
                                            />
                                        </Layer>
                                    </Stack>
                                </div>
                            </Tile>
                        )}

                        {/* QC Readings */}
                        <Tile className="spp-panel">
                            <div className="spp-panel-header">
                                <h3 className="spp-panel-header__title">
                                    <Time size={16} /> QC Readings
                                </h3>
                                {status && (
                                    <Tag type={status === 'Accepted' ? 'green' : 'red'}>{status}</Tag>
                                )}
                            </div>
                            <div className="spp-panel-body spp-panel-body--scroll">
                                <Layer>
                                    <Stack gap={4}>
                                        {readings.length === 0 && (
                                            <p className="spp-text-secondary">No QC parameters configured for this compound.</p>
                                        )}
                                        <Stack gap={4}>
                                            {readings.map((r, idx) => {
                                                const oor = isOOR(r.observed, r.min_value, r.max_value)
                                                return (
                                                    <div key={idx}>
                                                        <div className="spp-row spp-row--between">
                                                            <span className="spp-kv__label">{r.specification}</span>
                                                            <div className="spp-row">
                                                                {r.numeric === 1 && (
                                                                    <span className="spp-text-secondary">
                                                                        [{r.min_value}–{r.max_value}{r.unit ? ' ' + r.unit : ''}]
                                                                    </span>
                                                                )}
                                                                {r.observed && (
                                                                    r.numeric === 1 ? (
                                                                        oor
                                                                            ? <Tag type="red">OUT</Tag>
                                                                            : <Tag type="green">OK</Tag>
                                                                    ) : (
                                                                        <Tag type="blue">TEXT</Tag>
                                                                    )
                                                                )}
                                                            </div>
                                                        </div>
                                                        <TextInput
                                                            id={`qc-reading-${idx}`}
                                                            size="lg"
                                                            labelText=""
                                                            type={r.numeric === 1 ? "number" : "text"}
                                                            step={r.numeric === 1 ? "0.01" : undefined}
                                                            placeholder={r.numeric === 1 ? "Enter observed value..." : "Enter text observation..."}
                                                            value={r.observed}
                                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateReading(idx, e.target.value)}
                                                            invalid={oor}
                                                            invalidText="Out of range"
                                                        />
                                                    </div>
                                                )
                                            })}
                                        </Stack>
                                    </Stack>
                                </Layer>
                            </div>
                        </Tile>

                        {/* Attachments Section */}
                        <Tile className="spp-panel">
                            <div className="spp-panel-header">
                                <h3 className="spp-panel-header__title">
                                    <Package size={16} /> Attachments
                                </h3>
                            </div>
                            <div className="spp-panel-body spp-panel-body--scroll">
                                <Layer>
                                    <AttachmentSection
                                        urls={attachments}
                                        onAdd={(url) => setAttachments(prev => [...prev, url])}
                                        onRemove={(url) => setAttachments(prev => prev.filter(u => u !== url))}
                                        disabled={isSubmitting}
                                    />
                                </Layer>
                            </div>
                        </Tile>

                        {/* Additional Remarks Section */}
                        <Tile className="spp-panel">
                            <div className="spp-panel-header">
                                <h3 className="spp-panel-header__title">
                                    <Document size={16} /> Additional Remarks
                                </h3>
                            </div>
                            <div className="spp-panel-body spp-panel-body--scroll">
                                <Layer>
                                    <TextArea
                                        id="remarks-input"
                                        size="lg"
                                        labelText="Remarks"
                                        placeholder="Enter any additional observations or notes..."
                                        value={remarks}
                                        onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setRemarks(e.target.value)}
                                    />
                                </Layer>
                            </div>
                        </Tile>

                    </div>
                </div>
            )}
        </ProcessScreen>
    )
}
