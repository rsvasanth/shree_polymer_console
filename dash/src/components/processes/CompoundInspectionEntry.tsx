import { useState, useEffect } from 'react'
import { useFrappePostCall, useFrappeAuth } from 'frappe-react-sdk'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'
import { useUserInfo } from '@/hooks/useUserInfo'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Separator } from '@/components/ui/separator'
import {
    Dialog, DialogContent, DialogHeader, DialogTitle,
    DialogDescription, DialogFooter, DialogClose
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import {
    Calendar, User, FlaskConical, Weight, CheckCircle2,
    AlertCircle, Search, Package, Database, Clock, 
    AlertTriangle, History, Printer, ArrowRight, FileText, ChevronRight, ShieldCheck, UserCheck
} from 'lucide-react'
import {
    Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger,
} from '@/components/ui/sheet'
import { format } from 'date-fns'
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { AttachmentSection } from '@/components/shared/AttachmentSection'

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
    compound_ref: string
    batch_no: string
    qty: number
    stock_id: string
    dc_receipt_id: string
    stock_entry_ref?: string
    warehouse: string
    qc_template: string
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

    const [qualityApproverId, setQualityApproverId] = useState('')
    const [qualityApproverName, setQualityApproverName] = useState('')
    const [attachments, setAttachments] = useState<string[]>([])

    const [retestReason, setRetestReason] = useState('')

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
            console.error('Failed to fetch inspection history:', e)
        }
    }

    // ── Derived values ────────────────────────────────────────────────────────
    const transferQty = compoundInfo
        ? Math.max(0, compoundInfo.qty - (parseFloat(sampleWeight) || 0) / 1000)
        : 0

    const anyOOR = readings.some(r => isOOR(r.observed, r.min_value, r.max_value, r.numeric))
    const needsQualityApprover = anyOOR

    const status: 'Accepted' | 'Rejected' | '' = readings.length > 0 && readings.every(r => r.observed !== '')
        ? (anyOOR && !qualityApproverName ? '' : anyOOR ? 'Rejected' : 'Accepted')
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
                handleCheckAging(compound.compound_ref || compound.item_code)
            } else {
                setError(result?.message || 'Invalid compound barcode')
            }
        } catch (e: any) { setError(e.message || String(e)) }
    }

    const handleCheckAging = async (compoundRef: string) => {
        try {
            const res = await checkAging({ compound_ref: compoundRef })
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

    const handleQualityApproverScan = async () => {
        if (!qualityApproverId.trim()) return
        setError('')
        try {
            const res = await validateOperator({ employee_id: qualityApproverId, required_role: 'Quality Manager' })
            const result = res?.message || res
            if (result?.status === 'Success') setQualityApproverName(result.employee_name || qualityApproverId)
            else { setQualityApproverName(''); setError(result?.message || 'Quality approver not authorized') }
        } catch (e: any) { setError(e.message || String(e)) }
    }

    const updateReading = (idx: number, value: string) => {
        setReadings(prev => prev.map((r, i) => i === idx ? { ...r, observed: value } : r))
    }

    // ── Payload builder ───────────────────────────────────────────────────────

    const buildPayload = () => {
        if (!compoundInfo || !operatorName) return null
        const referenceId = Date.now().toString()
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
                scan_compound: compoundInfo.scan_compound || compoundInfo.spp_batch_no,
                mix_barcode: compoundInfo.mix_barcode || compoundInfo.compound_ref,
                spp_batch_no: compoundInfo.spp_batch_no || compoundInfo.mix_barcode,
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
                quality_approver_id: needsQualityApprover ? qualityApproverId : '',
                quality_approver_name: needsQualityApprover ? qualityApproverName : '',
                scan_quality_approver: needsQualityApprover ? qualityApproverId : '',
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
        if (needsQualityApprover && !qualityApproverName) return setError('Quality approver scan required (readings out of range)')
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
                } catch (labelErr) {
                    console.error("Failed to persist inspection label:", labelErr)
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
        setOperatorId(''); setOperatorName('')
        setBarcodeInput(''); setCompoundInfo(null)
        setSampleWeight(''); setCavityNo('')
        setNoEnoughAging(false); setAgingChecked(false); setApproverId(''); setApproverName('')
        setQualityApproverId(''); setQualityApproverName('')
        setAttachments([])
        setError(''); setIsSubmitting(false)
        setError('')
        setPostingDate(format(new Date(), 'yyyy-MM-dd'))
        setPostingTime(format(new Date(), 'HH:mm'))
        setIsSubmitting(false); setShowResultModal(false); setSubmissionResult(null)
    }

    if (isLoading) {
        return (
            <div className="flex items-center justify-center h-full">
                <p className="text-muted-foreground animate-pulse">Loading process template...</p>
            </div>
        )
    }

    if (!template) {
        return (
            <div className="p-6 text-center">
                <Alert className="mb-4 bg-red-50 border-red-600 font-bold">
                    <AlertCircle className="h-5 w-5 text-red-600" />
                    <AlertDescription>Failed to load process template for {processCode}</AlertDescription>
                </Alert>
                <Button onClick={onCancel} variant="outline">Back to Dashboard</Button>
            </div>
        )
    }

    // ─── Render ────────────────────────────────────────────────────────────────

    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative">

            {/* ── Submission Result Modal (same design as MixingProcessEntry) ── */}
            <Dialog open={showResultModal} onOpenChange={(open) => { if (!open) { setShowResultModal(false); onComplete?.(submissionResult) } }}>
                <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <div className="flex items-center gap-3 mb-2">
                            <div className={`h-10 w-10 rounded-full flex items-center justify-center ${submissionResult?.status === 'Failed' ? 'bg-orange-500/10' : 'bg-green-500/10'}`}>
                                {submissionResult?.status === 'Failed'
                                    ? <AlertCircle className="h-6 w-6 text-orange-600" />
                                    : <CheckCircle2 className="h-6 w-6 text-green-600" />}
                            </div>
                            <div>
                                <DialogTitle className="text-xl font-bold">
                                    {submissionResult?.status === 'Success' ? 'Inspection Recorded' :
                                        submissionResult?.status === 'Processing' ? 'Synchronizing Systems...' :
                                            submissionResult?.status === 'Partial Success' ? 'Partial Sync Success' : 'Submission Failed'}
                                </DialogTitle>
                                <DialogDescription>
                                    Reference ID: <span className="font-mono font-bold text-primary">{submissionResult?.reference_id}</span>
                                </DialogDescription>
                            </div>
                        </div>
                    </DialogHeader>

                    <div className="space-y-6 py-4">
                        {/* Summary grid */}
                        <div className="grid grid-cols-3 gap-4">
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Item</Label>
                                <div className="font-black text-sm truncate">{compoundInfo?.item_code}</div>
                                <div className="text-[10px] text-muted-foreground mt-1">{compoundInfo?.batch_no}</div>
                            </div>
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Sample Wt.</Label>
                                <div className="text-2xl font-black">{sampleWeight}<span className="text-sm font-bold text-muted-foreground ml-1">g</span></div>
                            </div>
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Result</Label>
                                <Badge className={`text-sm font-black ${status === 'Accepted' ? 'bg-green-600' : 'bg-red-600'}`}>{status || '–'}</Badge>
                                {status === 'Accepted' && <div className="text-[10px] text-muted-foreground mt-1">→ {opsTargetWarehouse}</div>}
                            </div>
                        </div>

                        {submissionResult?.name && (
                            <div className="flex flex-col items-center justify-center p-8 bg-blue-50/50 rounded-2xl border-2 border-dashed border-blue-200">
                                <div className="text-[10px] font-black text-blue-600 uppercase tracking-widest mb-1">Unique Reference ID</div>
                                <div className="text-2xl font-black text-blue-900 font-mono tracking-tighter">
                                    {submissionResult.name}
                                </div>
                            </div>
                        )}

                        {/* Per-target sync status */}
                        <div className="space-y-3">
                            <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground px-1 flex items-center gap-2">
                                <Search className="h-3 w-3" />
                                Orchestration Status
                            </Label>
                            {(submissionResult?.results || []).map((res: any, idx: number) => (
                                <div key={idx} className={`flex items-center justify-between p-4 rounded-2xl border-2 transition-all duration-500 ${res.status === 'Success' ? 'bg-green-500/5 border-green-500/10' :
                                    res.status === 'Processing' ? 'bg-orange-500/5 border-orange-500/20 animate-pulse' : 
                                    res.status === 'Pending' ? 'bg-slate-500/5 border-slate-500/10' : 'bg-red-500/5 border-red-500/20'
                                    }`}>
                                    <div className="flex items-center gap-4">
                                        <div className={`h-10 w-10 rounded-xl flex items-center justify-center border shadow-sm ${res.status === 'Success' ? 'bg-green-500/10 border-green-500/20 text-green-600' :
                                            res.status === 'Processing' ? 'bg-orange-500/10 border-orange-500/20 text-orange-600' :
                                            res.status === 'Pending' ? 'bg-slate-500/10 border-slate-500/20 text-slate-400' : 'bg-red-500/10 border-red-500/20 text-red-600'
                                            }`}>
                                            {res.target === 'Legacy' ? <Database className="h-5 w-5" /> : <Package className="h-5 w-5" />}
                                        </div>
                                        <div>
                                            <div className="text-xs font-black uppercase tracking-tight italic">{res.target} System</div>
                                            <div className="text-[10px] font-black text-muted-foreground uppercase opacity-60 tracking-tighter">
                                                {res.status === 'Processing' ? 'Synchronizing payload...' :
                                                    res.status === 'Pending' ? 'Queued for delivery' : 
                                                    res.status === 'Success' ? 'Transaction persisted' : 'Post-back failed'}
                                            </div>
                                        </div>
                                    </div>
                                    <Badge variant="secondary" className={`font-black uppercase tracking-tighter text-[9px] h-6 px-3 rounded-full border-0 ${res.status === 'Success' ? 'bg-green-500 text-white' :
                                        res.status === 'Processing' ? 'bg-orange-500 text-white animate-pulse' :
                                            res.status === 'Pending' ? 'bg-slate-500 text-white' : 'bg-red-500 text-white'
                                        }`}>
                                        {res.status}
                                    </Badge>
                                </div>
                            ))}
                        </div>
                    </div>

                    <DialogFooter className="gap-2 sm:justify-between">
                        <DialogClose asChild>
                            <Button variant="ghost" className="font-bold border-2" onClick={() => { setShowResultModal(false); onComplete?.(submissionResult) }}>
                                Close
                            </Button>
                        </DialogClose>
                        <div className="flex gap-2">
                            {submissionResult?.status === 'Success' && (
                                <Button className="bg-blue-600 hover:bg-blue-700 font-bold uppercase tracking-wide gap-2"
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
                                    <Printer className="h-4 w-4" /> Reprint Label
                                </Button>
                            )}
                            <Button className="bg-green-600 hover:bg-green-700 font-bold uppercase tracking-wide px-8"
                                onClick={() => { setShowResultModal(false); onComplete?.(submissionResult) }}>
                                Continue
                            </Button>
                        </div>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* ── Submitting overlay ── */}
            {isSubmitting && (
                <div className="absolute inset-0 z-50 bg-background/80 backdrop-blur-md flex flex-col items-center justify-center animate-in fade-in duration-300">
                    <div className="flex flex-col items-center gap-6 p-8 rounded-2xl bg-card border shadow-2xl">
                        <div className="relative">
                            <div className="h-16 w-16 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
                            <FlaskConical className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-6 w-6 text-primary animate-pulse" />
                        </div>
                        <div className="text-center space-y-2">
                            <h3 className="text-lg font-bold tracking-tight">Recording Inspection</h3>
                            <p className="text-sm text-muted-foreground max-w-[200px]">Syncing with Legacy and Ops ERP...</p>
                        </div>
                    </div>
                </div>
            )}

            {/* ── Industrial Header — identical style to MixingProcessEntry ── */}
            <header className="p-6 rounded-2xl bg-[#2b81b7] shadow-xl border-b-4 border-blue-900/30 space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                        <div className="flex items-center gap-3">
                            <div className="p-3 bg-blue-600 rounded-xl shadow-lg shadow-blue-900/20">
                                <FlaskConical className="h-6 w-6 text-white" />
                            </div>
                            <h2 className="text-2xl font-black uppercase tracking-tight text-white italic">Compound Inspection</h2>
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest pl-14">
                            QC Entry — Lab Testing Station
                        </div>
                    </div>
                    
                    <div className="flex items-center gap-3">
                        <Sheet open={isHistoryOpen} onOpenChange={setIsHistoryOpen}>
                            <SheetTrigger asChild>
                                <Button variant="ghost" className="bg-slate-800 hover:bg-slate-700 text-blue-400 font-black uppercase tracking-widest text-[10px] gap-2 h-10 border border-slate-700 px-4 rounded-xl shadow-sm transition-all">
                                    <History className="h-4 w-4" /> View History
                                </Button>
                            </SheetTrigger>
                            <SheetContent side="right" className="w-[450px] sm:w-[540px] bg-slate-50 p-0 border-l-4 border-blue-600">
                                <SheetHeader className="p-6 bg-blue-600 text-white">
                                    <SheetTitle className="text-white font-black uppercase tracking-tighter flex items-center gap-2">
                                        <History className="h-5 w-5" /> Recent Inspections
                                    </SheetTitle>
                                </SheetHeader>
                                <div className="p-4 space-y-3 overflow-y-auto max-h-[calc(100vh-100px)]">
                                    {history.length === 0 ? (
                                        <div className="text-center py-20 text-slate-400">
                                            <FileText className="h-12 w-12 mx-auto mb-4 opacity-20" />
                                            <p className="font-bold">No recent inspections found</p>
                                        </div>
                                    ) : (
                                        history.map((entry, idx) => (
                                            <div key={idx} className="bg-white p-4 rounded-xl border-2 border-slate-200 shadow-sm hover:border-blue-600 transition-all group">
                                                <div className="flex justify-between items-start mb-3">
                                                    <div>
                                                        <div className="text-[10px] font-black text-blue-600 uppercase tracking-widest mb-0.5">{entry.name}</div>
                                                        <div className="text-sm font-black text-slate-800 leading-tight">{entry.item_name}</div>
                                                        <div className="text-[9px] font-bold text-slate-400 uppercase">{entry.item_code}</div>
                                                    </div>
                                                    <Badge className={entry.status === 'Accepted' ? 'bg-green-600' : 'bg-red-600'}>
                                                        {entry.status}
                                                    </Badge>
                                                </div>
                                                <Separator className="my-2 opacity-50" />
                                                <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-500 font-bold mb-3">
                                                    <div className="flex items-center gap-1"><Clock className="h-3 w-3" /> {format(new Date(entry.inspected_at), 'dd MMM, HH:mm')}</div>
                                                    <div className="flex items-center gap-1 justify-end"><User className="h-3 w-3" /> {entry.operator_id}</div>
                                                    <div className="flex items-center gap-1"><Package className="h-3 w-3" /> {entry.spp_batch_no}</div>
                                                    <div className="flex items-center gap-1 justify-end"><Weight className="h-3 w-3" /> {entry.transfer_qty?.toFixed(3)} Kg</div>
                                                </div>
                                                <Button 
                                                    variant="outline" 
                                                    className="w-full font-black uppercase text-[10px] h-8 gap-2 border-2 hover:bg-slate-50 rounded-lg"
                                                    onClick={() => handleReprint(entry)}
                                                >
                                                    <Printer className="h-3.5 w-3.5" /> Reprint Barcode
                                                </Button>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </SheetContent>
                        </Sheet>
                        <div className="flex items-center gap-3">
                            <div className="flex flex-col items-end gap-1">
                                <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1"><Calendar className="h-3 w-3" /> Posting Date</Label>
                                {isSystemManager || isAdministrator ? (
                                    <Input 
                                        type="date" 
                                        value={postingDate} 
                                        onChange={(e) => setPostingDate(e.target.value)} 
                                        className="h-10 w-40 bg-slate-800 text-blue-400 border-slate-700 font-black text-xs rounded-lg focus:border-blue-500" 
                                    />
                                ) : (
                                    <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg">
                                        {format(new Date(`${postingDate}T00:00:00`), 'dd-MM-yyyy')}
                                    </Badge>
                                )}
                            </div>
                            <div className="flex flex-col items-end gap-1">
                                <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1"><Clock className="h-3 w-3" /> Posting Time</Label>
                                {isSystemManager || isAdministrator ? (
                                    <Input 
                                        type="time" 
                                        value={postingTime} 
                                        onChange={(e) => setPostingTime(e.target.value)} 
                                        className="h-10 w-28 bg-slate-800 text-blue-400 border-slate-700 font-black text-xs rounded-lg focus:border-blue-500" 
                                    />
                                ) : (
                                    <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg">
                                        {postingTime}
                                    </Badge>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                <Separator className="bg-slate-800" />

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Operator */}
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase tracking-widest text-slate-400 font-black flex items-center gap-1">
                            <User className="h-3 w-3" /> Compound Inspector
                        </Label>
                        <div className="flex flex-col sm:flex-row gap-2">
                            <div className="flex-1 flex gap-2">
                                <Input
                                    id="operator-input"
                                    placeholder="Scan Inspector ID..."
                                    value={operatorId}
                                    onChange={e => setOperatorId(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleOperatorScan()}
                                    disabled={!!operatorName}
                                    className="h-12 font-bold bg-slate-800 border-slate-700 focus:border-blue-500 text-white placeholder:text-slate-500 rounded-xl shadow-none transition-all"
                                />
                                <Button 
                                    onClick={handleOperatorScan} 
                                    disabled={!!operatorName}
                                    className="h-12 w-12 bg-slate-800 hover:bg-slate-700 text-slate-400 border border-slate-700 rounded-xl transition-all"
                                >
                                    {operatorName ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Search className="h-5 w-5" />}
                                </Button>
                            </div>
                            {operatorName && (
                                <Badge className="h-12 px-4 text-sm font-bold bg-green-500 text-white border-0 rounded-xl flex items-center gap-2 shadow-green-100 shadow-lg shrink-0 max-w-[240px]">
                                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                                    <span className="truncate">{operatorName}</span>
                                </Badge>
                            )}
                        </div>
                    </div>

                    {/* Compound Barcode */}
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase tracking-widest text-slate-400 font-black flex items-center gap-1">
                            <FlaskConical className="h-3 w-3" /> Compound Barcode
                        </Label>
                        <div className="flex flex-col sm:flex-row gap-2">
                            <div className="flex-1 flex gap-2">
                                <Input
                                    id="barcode-input"
                                    placeholder="Scan barcode..."
                                    value={barcodeInput}
                                    onChange={e => setBarcodeInput(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleBarcodeScan()}
                                    disabled={!!compoundInfo || !operatorName}
                                    className="h-12 font-bold bg-slate-800 border-slate-700 focus:border-blue-500 text-white placeholder:text-slate-500 rounded-xl shadow-none transition-all"
                                />
                                <Button 
                                    onClick={handleBarcodeScan} 
                                    disabled={!!compoundInfo || !operatorName}
                                    className="h-12 w-12 bg-slate-800 hover:bg-slate-700 text-slate-400 border border-slate-700 rounded-xl transition-all"
                                >
                                    {compoundInfo ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Search className="h-5 w-5" />}
                                </Button>
                            </div>
                            {compoundInfo && (
                                <Badge className="h-12 px-6 text-base font-black bg-blue-600 text-white border-0 rounded-xl flex items-center gap-3 shadow-blue-100 shadow-xl shrink-0 max-w-[400px] animate-in slide-in-from-right-2 duration-300">
                                    <div className="p-1 bg-white/20 rounded-lg">
                                        <CheckCircle2 className="h-5 w-5 text-white" />
                                    </div>
                                    <span className="truncate tracking-tight">{compoundInfo.batch_no}</span>
                                </Badge>
                            )}
                        </div>
                    </div>
                </div>
            </header>

            {/* ── Error banner ── */}
            {error && (
                <Alert className="py-2 px-4 bg-red-600 border-2 border-red-900 shadow-2xl font-black animate-in zoom-in-95 duration-200">
                    <AlertCircle className="h-5 w-5 text-white" />
                    <AlertDescription className="text-sm text-white ml-2 uppercase tracking-wide">
                        {error}
                    </AlertDescription>
                </Alert>
            )}

            {/* ── Body ── */}
            {!compoundInfo ? (
                <Card className="flex-1 border-dashed flex flex-col items-center justify-center p-12 text-center opacity-60">
                    <div className="h-max p-4 rounded-full bg-muted mb-4">
                        <FlaskConical className="h-12 w-12 text-muted-foreground" />
                    </div>
                    <h3 className="text-xl font-semibold mb-2">Ready for Compound Inspection</h3>
                    <p className="max-w-[300px] text-sm text-muted-foreground">
                        Scan your Employee ID then scan the compound barcode to begin QC entry.
                    </p>
                </Card>
            ) : (
                <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0 overflow-y-auto">

                    {/* ── Left column ── */}
                    <div className="lg:col-span-7 space-y-4">

                        {/* Compound details */}
                        <Card>
                            <CardHeader className="pb-3">
                                <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center gap-2">
                                    <FlaskConical className="h-4 w-4 text-primary" />
                                    Compound Details
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="grid grid-cols-2 gap-4 text-sm">
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Item Code</Label><div className="font-black mt-0.5">{compoundInfo.item_code}</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Batch No.</Label><div className="font-mono font-bold mt-0.5">{compoundInfo.batch_no}</div></div>
                                    
                                    <div className="col-span-2 my-2 p-4 bg-slate-50 border-2 border-blue-100 rounded-2xl shadow-inner relative overflow-hidden group">
                                        <div className="absolute top-0 right-0 p-2 opacity-10 group-hover:opacity-20 transition-opacity">
                                            <FlaskConical className="h-12 w-12 text-blue-900" />
                                        </div>
                                        <Label className="text-[10px] uppercase tracking-[0.3em] text-blue-600 font-black flex items-center gap-2">
                                            <div className="h-1.5 w-1.5 rounded-full bg-blue-600 animate-pulse" />
                                            SPP Batch No. / Mix Barcode
                                        </Label>
                                        <div className="font-mono text-3xl tracking-tighter text-blue-900 font-black mt-2 break-all leading-none selection:bg-blue-200">
                                            {compoundInfo.spp_batch_no || compoundInfo.mix_barcode || '—'}
                                        </div>
                                    </div>

                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Batch Qty</Label><div className="font-black mt-0.5">{compoundInfo.qty} Kg</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Warehouse</Label><div className="font-medium text-xs mt-0.5 truncate">{compoundInfo.warehouse}</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">DC Receipt</Label><div className="font-mono text-xs mt-0.5">{compoundInfo.dc_receipt_id || '—'}</div></div>
                                    <div><Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">QC Template</Label><div className="font-mono text-xs mt-0.5">{compoundInfo.qc_template || '—'}</div></div>
                                </div>

                                {/* Aging alert */}
                                {agingChecked && noEnoughAging && (
                                    <Alert className="mt-4 bg-orange-50 border-l-4 border-orange-500">
                                        <AlertTriangle className="h-4 w-4 text-orange-600" />
                                        <AlertDescription className="text-orange-900 text-xs font-bold ml-2">
                                            Aging insufficient — Maturation Approver required
                                        </AlertDescription>
                                    </Alert>
                                )}
                            </CardContent>
                        </Card>

                        {/* Sample Weight + Cavity + Transfer Qty */}
                        <Card>
                            <CardHeader className="pb-3">
                                <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center gap-2">
                                    <Weight className="h-4 w-4 text-primary" />
                                    Sample &amp; Cavity
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="grid grid-cols-3 gap-4">
                                    <div className="space-y-1.5">
                                        <Label className="text-[10px] uppercase tracking-widest font-bold text-muted-foreground">
                                            Sample Weight (g) <span className="text-red-500">*</span>
                                        </Label>
                                        <Input
                                            id="sample-weight-input"
                                            type="number" min="0" max="100" step="0.1"
                                            placeholder="0.0"
                                            value={sampleWeight}
                                            onChange={e => {
                                                const val = e.target.value;
                                                if (parseFloat(val) > 100) {
                                                    setSampleWeight('100');
                                                } else {
                                                    setSampleWeight(val);
                                                }
                                            }}
                                            className="h-10 font-bold"
                                        />
                                        {parseFloat(sampleWeight) > 100 && (
                                            <p className="text-xs text-red-500 font-semibold">Max 100g allowed</p>
                                        )}
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label className="text-[10px] uppercase tracking-widest font-bold text-muted-foreground">
                                            Cavity No. <span className="text-red-500">*</span>
                                        </Label>
                                        <Input
                                            id="cavity-no-input"
                                            type="number" min="1" step="1"
                                            placeholder="1"
                                            value={cavityNo}
                                            onChange={e => setCavityNo(e.target.value)}
                                            className="h-10 font-bold"
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label className="text-[10px] uppercase tracking-widest font-bold text-muted-foreground">Transfer Qty</Label>
                                        <div className="h-10 flex items-center px-3 bg-muted/50 rounded-md border">
                                            <span className="font-black text-primary">{transferQty.toFixed(3)}</span>
                                            <span className="text-xs text-muted-foreground ml-1">Kg</span>
                                        </div>
                                        <p className="text-[10px] text-muted-foreground">Batch − Sample</p>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>

                        {/* Maturation Approver (conditional) */}
                        {agingChecked && noEnoughAging && (
                            <Card className="border-2 border-orange-200 bg-orange-50/20 backdrop-blur-sm shadow-sm rounded-xl overflow-hidden">
                                <CardHeader className="pb-3 bg-orange-50 border-b-2 border-orange-100">
                                    <CardTitle className="text-sm font-black uppercase tracking-widest text-orange-700 flex items-center gap-2">
                                        <AlertTriangle className="h-4 w-4" />
                                        Maturation Approver
                                    </CardTitle>
                                </CardHeader>
                                <CardContent className="pt-4 space-y-4">
                                    <p className="text-xs text-orange-800 font-bold leading-relaxed">
                                        This batch has not completed its required maturation period. A Quality Manager must approve this use.
                                    </p>
                                    <div className="flex flex-col gap-2">
                                        <div className="flex gap-2">
                                            <Input
                                                id="approver-input"
                                                placeholder="Scan Approver ID..."
                                                value={approverId}
                                                onChange={e => setApproverId(e.target.value)}
                                                onKeyDown={e => e.key === 'Enter' && handleApproverScan()}
                                                disabled={!!approverName}
                                                className="h-12 font-bold bg-white border-2 border-orange-200 focus:border-orange-500 text-slate-900 placeholder:text-slate-300 rounded-xl shadow-none transition-all"
                                            />
                                            <Button 
                                                onClick={handleApproverScan} 
                                                disabled={!!approverName}
                                                className="h-12 w-12 bg-white hover:bg-orange-50 text-orange-400 border-2 border-orange-200 rounded-xl transition-all"
                                            >
                                                {approverName ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Search className="h-5 w-5" />}
                                            </Button>
                                        </div>
                                        {approverName && (
                                            <Badge className="h-12 px-4 text-sm font-bold bg-green-500 text-white border-0 rounded-xl flex items-center gap-2 shadow-green-100 shadow-lg shrink-0 w-full overflow-hidden">
                                                <CheckCircle2 className="h-4 w-4 shrink-0" />
                                                <span className="truncate">{approverName}</span>
                                            </Badge>
                                        )}
                                    </div>
                                </CardContent>
                            </Card>
                        )}
                    </div>

                    {/* ── Right column: QC Readings + Actions ── */}
                    <div className="lg:col-span-5 space-y-4">
                        {/* ── Retest Reason Section ── */}
                        {compoundInfo.is_retest && (
                            <Card className="border-2 border-dashed border-orange-200 bg-orange-50/30 overflow-hidden shadow-sm">
                                <CardHeader className="pb-2 bg-orange-100/50 border-b border-orange-200">
                                    <CardTitle className="text-[10px] uppercase tracking-widest text-orange-700 font-black flex items-center gap-2">
                                        <AlertTriangle className="h-4 w-4" />
                                        Mandatory Retest Reason
                                    </CardTitle>
                                </CardHeader>
                                <CardContent className="space-y-3 pt-3">
                                    <div className="text-[11px] text-orange-900 font-bold leading-relaxed p-2 bg-white/50 rounded-lg">
                                        Previously REJECTED on {format(new Date(compoundInfo.previous_rejection_date!), 'dd MMM, HH:mm')}.
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label className="text-[9px] uppercase tracking-widest text-orange-700 font-black ml-1">Rationale</Label>
                                        <Input
                                            placeholder="Why is this being re-tested?"
                                            value={retestReason}
                                            onChange={e => setRetestReason(e.target.value)}
                                            className="bg-white border-orange-200 focus:border-orange-500 font-bold h-10 shadow-none text-slate-900"
                                        />
                                    </div>
                                </CardContent>
                            </Card>
                        )}

                        {/* QC Readings */}
                        <Card>
                            <CardHeader className="pb-3">
                                <div className="flex items-center justify-between">
                                    <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center gap-2">
                                        <Clock className="h-4 w-4 text-primary" />
                                        QC Readings
                                    </CardTitle>
                                    {status && (
                                        <Badge className={`font-black text-sm px-3 ${status === 'Accepted' ? 'bg-green-600' : 'bg-red-600'}`}>
                                            {status}
                                        </Badge>
                                    )}
                                </div>
                            </CardHeader>
                            <CardContent className="space-y-3">
                                {readings.length === 0 && (
                                    <p className="text-sm text-muted-foreground text-center py-4">No QC parameters configured for this compound.</p>
                                )}
                                {readings.map((r, idx) => {
                                    const oor = isOOR(r.observed, r.min_value, r.max_value)
                                    return (
                                        <div key={idx} className={`p-3 rounded-lg border ${oor ? 'border-red-300 bg-red-50/30' : r.observed ? 'border-green-300 bg-green-50/30' : 'border-border bg-muted/10'}`}>
                                            <div className="flex items-center justify-between mb-2">
                                                <Label className="text-xs font-black uppercase tracking-tight">{r.specification}</Label>
                                                <div className="flex items-center gap-2">
                                                    {r.numeric === 1 && (
                                                        <span className="text-[10px] text-muted-foreground font-mono">
                                                            [{r.min_value}–{r.max_value}{r.unit ? ' ' + r.unit : ''}]
                                                        </span>
                                                    )}
                                                    {r.observed && (
                                                        r.numeric === 1 ? (
                                                            oor
                                                                ? <Badge className="bg-red-600 text-white text-[9px] px-1.5 py-0">OUT</Badge>
                                                                : <Badge className="bg-green-600 text-white text-[9px] px-1.5 py-0">OK</Badge>
                                                        ) : (
                                                            <Badge className="bg-blue-600 text-white text-[9px] px-1.5 py-0">TEXT</Badge>
                                                        )
                                                    )}
                                                </div>
                                            </div>
                                            <Input
                                                id={`qc-reading-${idx}`}
                                                type={r.numeric === 1 ? "number" : "text"}
                                                step={r.numeric === 1 ? "0.01" : undefined}
                                                placeholder={r.numeric === 1 ? "Enter observed value..." : "Enter text observation..."}
                                                value={r.observed}
                                                onChange={e => updateReading(idx, e.target.value)}
                                                className={`h-9 font-bold ${oor ? 'border-red-400 focus-visible:ring-red-400' : ''}`}
                                            />
                                        </div>
                                    )
                                })}
                            </CardContent>
                        </Card>
                        
                        {/* Attachments Section */}
                        <Card className="border-2 border-dashed border-muted/50 bg-muted/5 shadow-none hover:border-primary/30 transition-colors duration-300">
                            <CardContent className="pt-4">
                                <AttachmentSection 
                                    urls={attachments}
                                    onAdd={(url) => setAttachments(prev => [...prev, url])}
                                    onRemove={(url) => setAttachments(prev => prev.filter(u => u !== url))}
                                    disabled={isSubmitting}
                                />
                            </CardContent>
                        </Card>

                        {/* Quality Approver (conditional — only if any reading OOR) */}
                        {needsQualityApprover && (
                            <Card className="border-2 border-red-200 bg-red-50/20 backdrop-blur-sm shadow-sm rounded-xl overflow-hidden">
                                <CardHeader className="pb-3 bg-red-50 border-b-2 border-red-100">
                                    <CardTitle className="text-sm font-black uppercase tracking-widest text-red-700 flex items-center gap-2">
                                        <ShieldCheck className="h-4 w-4" />
                                        Quality Approver Required
                                    </CardTitle>
                                </CardHeader>
                                <CardContent className="pt-4 space-y-4">
                                    <p className="text-xs text-red-700 font-bold leading-relaxed">
                                        One or more readings are out of spec. A Quality Manager must approve this inspection.
                                    </p>
                                    <div className="flex flex-col gap-2">
                                        <div className="flex gap-2">
                                            <Input
                                                id="quality-approver-input"
                                                placeholder="Scan Quality Manager ID..."
                                                value={qualityApproverId}
                                                onChange={e => setQualityApproverId(e.target.value)}
                                                onKeyDown={e => e.key === 'Enter' && handleQualityApproverScan()}
                                                disabled={!!qualityApproverName}
                                                className="h-12 font-bold bg-white border-2 border-red-200 focus:border-red-500 text-slate-900 placeholder:text-slate-300 rounded-xl shadow-none transition-all"
                                            />
                                            <Button 
                                                onClick={handleQualityApproverScan} 
                                                disabled={!!qualityApproverName}
                                                className="h-12 w-12 bg-white hover:bg-red-50 text-red-400 border-2 border-red-200 rounded-xl transition-all"
                                            >
                                                {qualityApproverName ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Search className="h-5 w-5" />}
                                            </Button>
                                        </div>
                                        {qualityApproverName && (
                                            <Badge className="h-12 px-4 text-sm font-bold bg-green-500 text-white border-0 rounded-xl flex items-center gap-2 shadow-green-100 shadow-lg shrink-0 w-full overflow-hidden">
                                                <CheckCircle2 className="h-4 w-4 shrink-0" />
                                                <span className="truncate">{qualityApproverName}</span>
                                            </Badge>
                                        )}
                                    </div>
                                </CardContent>
                            </Card>
                        )}

                        {/* Additional Remarks Section */}
                        <Card className="border-2 border-primary/10 bg-primary/5 shadow-sm rounded-xl overflow-hidden">
                            <CardHeader className="pb-2 bg-primary/5 border-b border-primary/10">
                                <CardTitle className="text-[10px] font-black uppercase tracking-widest text-primary/70 flex items-center gap-2">
                                    <FileText className="h-4 w-4" />
                                    Additional Remarks
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="pt-3">
                                <Textarea 
                                    placeholder="Enter any additional observations or notes..."
                                    value={remarks}
                                    onChange={(e) => setRemarks(e.target.value)}
                                    className="bg-white border-primary/20 focus:border-primary font-bold min-h-[80px] shadow-none resize-none placeholder:text-muted-foreground/30"
                                />
                            </CardContent>
                        </Card>

                        {/* Action Buttons */}
                        <div className="flex flex-col gap-2">
                            <Button
                                id="submit-button"
                                onClick={handleSubmit}
                                disabled={isSubmitting || !compoundInfo || !operatorName || (compoundInfo.is_retest && !retestReason)}
                                className="w-full h-12 text-base font-black uppercase tracking-wide bg-primary hover:bg-primary/90"
                            >
                                {isSubmitting ? 'Submitting...' : 'Submit Inspection'}
                            </Button>
                            <Button
                                id="reset-button"
                                onClick={handleReset}
                                variant="outline"
                                disabled={isSubmitting}
                                className="w-full h-10 font-bold uppercase tracking-wide text-muted-foreground"
                            >
                                Reset Form
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
