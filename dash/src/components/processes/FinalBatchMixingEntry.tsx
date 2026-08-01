import { useState, useEffect, useRef } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    ButtonSet,
    TextInput,
    Tag,
    InlineNotification,
    InlineLoading,
    Layer,
    Modal,
    Tile,
    ComboBox,
    Stack,
    Checkbox,
    StructuredListWrapper,
    StructuredListHead,
    StructuredListRow,
    StructuredListCell,
    StructuredListBody,
} from '@carbon/react'
import {
    CheckmarkFilled,
    Search,
    DataBase,
    Package,
    User,
    Time,
    ArrowRight,
} from '@carbon/icons-react'
import { BOMPanel } from '@/components/shared/BOMPanel'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { format } from 'date-fns'
import { PayloadPreview } from '../shared/PayloadPreview'
import type { FinalBatchMixingEntryProps } from './types'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'
import { useUserInfo } from '@/hooks/useUserInfo'

interface BOMInfo {
    bom: {
        name: string
        item: string
        item_name: string
        uom: string
        workstation?: string
        operation?: string
    }
    bom_items: Array<{
        item_code: string
        item_name: string
        qty: number
        uom: string
        available_qty?: number
    }>
}

interface ImpactedBalance {
    item_code: string
    warehouse: string
    batch_no: string | null
    spp_batch_no: string | null
    barcode: string | null
    batch_expiry: string | null
    batch_manufacturing_date: string | null
    actual_qty: number
    available_qty: number
    item_name: string
    item_group: string
    stock_uom: string
}

interface OpsResult {
    status: string
    impacted_balances: ImpactedBalance[]
    generated_barcodes: Array<{
        item_code: string
        mix_barcode: string
        spp_batch_number: string
    }>
}

interface SubmissionStepResult {
    target: 'Ops' | 'Legacy'
    status: 'Pending' | 'Processing' | 'Success' | 'Partial Success' | 'Failed'
    result?: {
        impacted_balances?: ImpactedBalance[]
        results?: Record<string, any>
        [key: string]: any
    }
}

interface SubmissionResult {
    status: 'Processing' | 'Success' | 'Partial Success' | 'Failed'
    reference_id: string
    results: SubmissionStepResult[]
    impacted_balances?: ImpactedBalance[]
}

export function FinalBatchMixingEntry({ processCode, onComplete, onCancel }: FinalBatchMixingEntryProps) {
    const { template, isLoading, getStepSetting, getStepValidations } = useProcessTemplate(processCode)
    const { isSystemManager, isAdministrator } = useUserInfo()

    // Process State
    const [currentStep, setCurrentStep] = useState<'initial' | 'scanning' | 'complete'>('initial')

    // Form Data
    const [startDate, setStartDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'))
    const [startTime, setStartTime] = useState<string>(format(new Date(), 'HH:mm'))
    const [endDate, setEndDate] = useState<string>('')
    const [endTime, setEndTime] = useState<string>('')
    const [operator, setOperator] = useState<string>('')
    const [operatorName, setOperatorName] = useState<string>('')
    const [producedItem, setProducedItem] = useState<string>('')
    const [producedQty, setProducedQty] = useState<string>('')
    const [barcode, setBarcode] = useState<string>('')

    // State
    const [bomInfo, setBomInfo] = useState<BOMInfo | null>(null)
    const [scannedItems, setScannedItems] = useState<any[]>([])
    const [error, setError] = useState<string>('')
    const [duration, setDuration] = useState<number>(0)
    const [workstation, setWorkstation] = useState<string>('')
    const [operation, setOperation] = useState<string>('')
    const [showPreview, setShowPreview] = useState<boolean>(false)
    const [fullPayload, setFullPayload] = useState<any>(null)
    const [isPreviewLoading, setIsPreviewLoading] = useState<boolean>(false)
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<SubmissionResult | null>(null)
    const [isScanning, setIsScanning] = useState<boolean>(false)
    const referenceIdRef = useRef<string | null>(null)
    const [mixBarcode, setMixBarcode] = useState<string>('')
    const [barcodeImageUrl, setBarcodeImageUrl] = useState<string>('')

    // Validate operator role
    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        {
            required_role: getStepValidations('Operator')?.required_role || 'Mixing Operator'
        },
        undefined,
        {
            revalidateOnFocus: false
        }
    )

    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []

    // Fetch BOM
    const { call: fetchBOM } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.get_bom_for_produced_item'
    )

    // Validate barcode
    const { call: validateBarcode } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_rm_barcode'
    )

    // Live Feedback Submission APIs
    const { call: initializeSubmission } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.initialize_submission'
    )
    const { call: executeSubmissionStep } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.execute_submission_step'
    )

    // Generate compound mix barcode
    const { call: generateCompoundMixBarcode } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.generate_compound_mix_barcode'
    )

    // Get final payload for preview
    const { call: fetchFinalPayload } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.get_final_payload'
    )

    // Save mixing label
    const { call: saveMixingLabel } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.save_mixing_label'
    )

    // Fetch available items for selection
    const allowedItemGroups = getStepValidations('Produced Item')?.item_groups || ['Compound']
    const { data: availableItems } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_items',
        {
            item_groups: JSON.stringify(allowedItemGroups)
        },
        undefined,
        {
            revalidateOnFocus: false
        }
    )

    // Handle operator selection
    const handleOperatorSelect = (employeeId: string) => {
        setOperator(employeeId)
        const emp = employeesList.find((e: any) => e.employee_id === employeeId)
        if (emp) {
            setOperatorName(emp.employee_name)
            setTimeout(() => {
                const producedItemSelect = document.getElementById('produced-item-select')
                if (producedItemSelect) {
                    producedItemSelect.focus()
                    producedItemSelect.click()
                }
            }, 100)
            setError('')
        } else {
            setOperatorName('')
        }
    }

    // Handle produced item selection
    const handleProducedItemSelect = async (itemCode: string) => {
        setProducedItem(itemCode)

        try {
            const apiResult = await fetchBOM({ item_code: itemCode })
            const result = apiResult?.message || apiResult

            if (result?.status === 'Success') {
                setBomInfo({
                    bom: result.bom,
                    bom_items: result.bom_items
                })

                const finalWorkstation = result.bom.workstation ||
                    getStepSetting('Workstation', 'default') ||
                    'Mixing Station'

                const finalOperation = result.bom.operation ||
                    getStepSetting('Operation', 'default') ||
                    'Final Batch Mixing'

                setWorkstation(finalWorkstation)
                setOperation(finalOperation)

                setCurrentStep('scanning')
                setError('')
            } else {
                setError(result?.message || 'Failed to fetch BOM')
            }
        } catch (err: any) {
            setError(err.message || String(err))
        }
    }

    // Handle barcode scan
    const updateScannedItemQty = (index: number, newQty: string) => {
        const val = parseFloat(newQty) || 0
        const item = scannedItems[index]

        if (val > (item.available_qty || 0)) {
            setError(`OVER-CONSUMPTION: Max available for batch ${item.batch_no} is ${(item.available_qty || 0).toFixed(3)}${item.uom || 'Kg'}.`)
            const updatedItems = [...scannedItems]
            updatedItems[index].qty = item.available_qty
            setScannedItems(updatedItems)
            return
        }

        const updatedItems = [...scannedItems]
        updatedItems[index].qty = val
        setScannedItems(updatedItems)
        setError('')
    }

    const toggleEditQty = (index: number, checked: boolean) => {
        const updatedItems = [...scannedItems]
        updatedItems[index].isEditingQty = checked
        setScannedItems(updatedItems)
    }

    const handleBarcodeScan = async () => {
        if (!barcode || !bomInfo || isScanning) return
        setIsScanning(true)
        const scannedBarcode = barcode
        setBarcode('')

        const isDuplicate = scannedItems.some(item =>
            item.mix_barcode === scannedBarcode || item.batch_no === scannedBarcode
        )
        if (isDuplicate) {
            setError(`Barcode ${scannedBarcode} has already been scanned in this session.`)
            setIsScanning(false)
            return
        }

        try {
            const validations = getStepValidations('Scan Consumption Mix Barcode')
            const apiResult = await validateBarcode({
                barcode: scannedBarcode,
                bom_items: JSON.stringify(bomInfo.bom_items),
                validations: JSON.stringify(validations)
            })
            const result = apiResult?.message || apiResult

            if (result?.status === 'Success') {
                const stockItem = result.stock;
                const matchingBOMItem = bomInfo.bom_items.find(bi => bi.item_code === stockItem.item_code);
                if (matchingBOMItem) {
                    const alreadyScannedQty = scannedItems
                        .filter(si => si.item_code === stockItem.item_code)
                        .reduce((sum, si) => sum + (si.qty || 0), 0);

                    if (alreadyScannedQty >= matchingBOMItem.qty) {
                        setError(`Requirement for ${stockItem.item_code} is already fulfilled (${alreadyScannedQty.toFixed(3)} / ${matchingBOMItem.qty.toFixed(3)}).`)
                        setIsScanning(false)
                        return;
                    }
                }

                const scannedItem = {
                    ...stockItem,
                    qty: stockItem.available_qty || 0,
                    isEditingQty: false
                }

                setScannedItems(prev => [...prev, scannedItem])
                setError('')
            } else {
                setError(result?.message || 'Invalid barcode')
            }
        } catch (err: any) {
            setError(err.message || String(err))
        } finally {
            setIsScanning(false)
        }
    }

    const isBOMSatisfied = () => {
        if (!bomInfo?.bom_items) return false;
        return bomInfo.bom_items.every(requiredItem =>
            scannedItems.some(scanned => scanned.item_code === requiredItem.item_code)
        );
    };

    const handleMixingComplete = () => {
        if (!isBOMSatisfied()) {
            const missingItems = bomInfo?.bom_items
                .filter(req => !scannedItems.some(scanned => scanned.item_code === req.item_code))
                .map(req => req.item_code)
                .join(', ');
            setError(`MANDATORY ITEMS MISSING: Please scan ${missingItems} before completing.`);
            return;
        }

        if (!producedQty || isNaN(parseFloat(producedQty)) || parseFloat(producedQty) <= 0) {
            setError("MANDATORY FIELD: Please enter the final Produced Qty manually before completing mixing.");
            return;
        }

        const start = new Date(`${startDate}T${startTime}`)
        const now = new Date()
        const minDate = new Date()
        minDate.setDate(now.getDate() - 1)
        minDate.setHours(0, 0, 0, 0)

        if (start > now) {
            setError('Start date/time cannot be in the future')
            return
        }

        if (start < minDate && !isSystemManager && !isAdministrator) {
            setError('Date can be -1 day or today only')
            return
        }

        const isBackDated = start < new Date(now.getTime() - 1000 * 60 * 60)

        if (isBackDated && (isSystemManager || isAdministrator)) {
            setEndDate(startDate)
            setEndTime(startTime)
            setDuration(30)
        } else {
            const completionDate = format(now, 'yyyy-MM-dd')
            const completionTime = format(now, 'HH:mm')
            setEndDate(completionDate)
            setEndTime(completionTime)

            const durationMins = Math.round((now.getTime() - start.getTime()) / (1000 * 60))
            setDuration(durationMins > 0 ? durationMins : 30)
        }

        setCurrentStep('complete')
    }

    const handleReset = () => {
        setCurrentStep('initial')
        setStartDate(format(new Date(), 'yyyy-MM-dd'))
        setStartTime(format(new Date(), 'HH:mm'))
        setEndDate('')
        setEndTime('')
        setOperator('')
        setOperatorName('')
        setProducedItem('')
        setProducedQty('')
        setBarcode('')
        setBomInfo(null)
        setScannedItems([])
        setError('')
        setDuration(0)
        setWorkstation('')
        setOperation('')
        setShowPreview(false)
        setFullPayload(null)
        setIsPreviewLoading(false)
        setIsSubmitting(false)
        setShowSuccessModal(false)
        setSubmissionResult(null)
        setIsScanning(false)
        referenceIdRef.current = null
        setMixBarcode('')
    }

    const generatePayload = (overrideMixBarcode?: string) => {
        if (!bomInfo || !operator || !producedItem || !producedQty) return null
        const activeMixBarcode = overrideMixBarcode ?? mixBarcode
        if (!referenceIdRef.current) referenceIdRef.current = `${Date.now()}`
        const referenceID = referenceIdRef.current

        const primaryStep = template?.steps?.find(s => s.is_primary_input);
        let primaryItem = null;
        if (primaryStep) {
            primaryItem = scannedItems[0];
        }

        const itemsList = Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message
        const selectedItemData = Array.isArray(itemsList) ? itemsList.find((i: any) => i.name === producedItem) : null
        const itemGroup = selectedItemData?.item_group || ''

        return {
            reference_id: referenceID,
            metadata: {
                process_type: template?.template_name || "Final Batch Mixing",
                process_code: processCode,
                entry_role: getStepValidations('Operator')?.required_role || "Mixing Operator",
                produced_item: producedItem,
                item_group: itemGroup,
            },
            config: {
                source_warehouse: opsSourceWarehouse,
                target_warehouse: opsTargetWarehouse,
                wip_warehouse: opsWipWarehouse,
                legacy_source_warehouse: legacySourceWarehouse,
                legacy_target_warehouse: legacyTargetWarehouse,
                legacy_wip_warehouse: legacyWipWarehouse,
                operation: operation,
                scan_barcode: primaryItem?.mix_barcode || referenceID,
            },
            work_order_data: {
                item_to_manufacture: producedItem,
                qty_to_manufacture: parseFloat(producedQty),
                bom_no: bomInfo.bom.name,
                planned_start_date: `${startDate} ${startTime}`,
                reference_id: referenceID,
                referenceid: referenceID,
                duration: duration,
                workstation: workstation,
                operation: operation,
            },
            job_card_data: {
                employee_code: operator,
                completed_qty: parseFloat(producedQty),
                start_time: `${startDate} ${startTime}`,
                end_time: `${endDate} ${endTime}`,
                workstation: workstation,
                operation: operation,
            },
            stock_entry_data: {
                posting_date: endDate,
                posting_time: endTime,
                fg_item: producedItem,
                fg_qty: parseFloat(producedQty),
                consumption_items: scannedItems.map(item => ({
                    item_code: item.item_code,
                    qty: item.qty,
                    batch_no: item.batch_no,
                    spp_batch_number: item.spp_batch_no,
                    mix_barcode: item.mix_barcode || item.barcode,
                    s_warehouse: item.warehouse,
                    is_finished_item: 0
                })),
                items: [
                    ...scannedItems.map(item => ({
                        item_code: item.item_code,
                        qty: item.qty,
                        batch_no: item.batch_no,
                        spp_batch_number: item.spp_batch_no,
                        mix_barcode: item.mix_barcode,
                        s_warehouse: item.warehouse,
                        is_finished_item: 0,
                        allow_zero_valuation_rate: 1
                    })),
                    {
                        item_code: producedItem,
                        qty: parseFloat(producedQty),
                        t_warehouse: opsTargetWarehouse,
                        is_finished_item: 1,
                        spp_batch_number: activeMixBarcode,
                        mix_barcode: activeMixBarcode,
                        barcode_attach: activeMixBarcode,
                        barcode_text: activeMixBarcode,
                        allow_zero_valuation_rate: 1
                    }
                ]
            },
            mix_barcode: activeMixBarcode,
        }
    }

    const labelRef = useRef<HTMLDivElement>(null)

    const triggerActualPrint = (printWindow: Window, imageUrl?: string) => {
        const printContent = labelRef.current
        if (!printContent || !printWindow) return
        const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
            .map(s => s.outerHTML)
            .join('\n')

        printWindow.document.open()
        printWindow.document.write(`
      <html>
        <head>
          <title>Print Label</title>
          ${styles}
          <style>
            @page { size: 75mm 75mm; margin: 0; }
            body { margin: 0; padding: 0; background: white; font-family: 'Inter', sans-serif; }
            * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; box-sizing: border-box; }
            img { max-width: 100%; height: auto; display: block; margin: 0 auto; }
          </style>
        </head>
        <body>
          ${printContent.innerHTML}
          <script>
            window.onload = function() {
              const images = document.getElementsByTagName('img');
              if (images.length > 0) {
                let loadedCount = 0;
                const onImageLoad = () => {
                  loadedCount++;
                  if (loadedCount === images.length) {
                    window.focus();
                    window.print();
                    setTimeout(() => window.close(), 500);
                  }
                };
                for (let i = 0; i < images.length; i++) {
                  if (images[i].complete) {
                    onImageLoad();
                  } else {
                    images[i].onload = onImageLoad;
                    images[i].onerror = onImageLoad;
                  }
                }
              } else {
                window.focus();
                window.print();
                setTimeout(() => window.close(), 500);
              }
            };
          </script>
        </body>
      </html>
    `)
        printWindow.document.close()
    }

    const handlePrint = async () => {
        if (!submissionResult || submissionResult.status === 'Failed') {
            setError("Cannot print label: Transaction failed or not found.")
            return
        }

        const printWindow = window.open('', '_blank', 'width=800,height=900,toolbar=0,scrollbars=0,status=0')
        if (!printWindow) {
            alert("Popup blocked! Please allow popups for this site to print labels.")
            return
        }
        printWindow.document.write('<html><head><title>Preparing Label...</title></head><body style="display:flex;justify-content:center;align-items:center;height:100vh;font-family:sans-serif;"><h3>Generating Label...</h3></body></html>');

        const resultsArray = Array.isArray(submissionResult?.results)
            ? submissionResult.results
            : Object.values(submissionResult?.results || {})

        const opsResult = (submissionResult as any)?.message ||
            (resultsArray as any[])?.find?.((r: any) => r.target === 'Ops')?.result ||
            submissionResult

        const rawBalances: ImpactedBalance[] = opsResult?.impacted_balances ||
            opsResult?.message?.impacted_balances ||
            submissionResult?.impacted_balances ||
            (submissionResult as any)?.message?.impacted_balances ||
            opsResult?.results?.create_stock_entry?.impacted_balances ||
            opsResult?.results?.ops_stock_entry?.impacted_balances ||
            opsResult?.results?.create_work_order?.impacted_balances || []

        const targetBalance = rawBalances
            .filter((b: ImpactedBalance) => b.item_code === producedItem)
            .sort((a, b) => {
                const scoreA = (a.batch_no ? 2 : 0) + (a.batch_expiry ? 5 : 0) + (a.actual_qty > 0 ? 1 : 0);
                const scoreB = (b.batch_no ? 2 : 0) + (b.batch_expiry ? 5 : 0) + (b.actual_qty > 0 ? 1 : 0);
                return scoreB - scoreA;
            })[0]

        const labelData = {
            reference_id: submissionResult.reference_id,
            batch_no: nativeFgBatch || primaryItem?.mix_barcode || referenceIdRef.current || Date.now().toString(),
            mix_barcode: finalMixBarcode,
            fg_item_batch_no: nativeFgBatch,
            item_code: producedItem,
            item_name: bomInfo?.bom.item_name,
            qty: parseFloat(producedQty),
            uom: bomInfo?.bom.uom || 'Kg',
            warehouse: opsTargetWarehouse,
            expiry_date: targetBalance?.batch_expiry || endDate,
            operator: operator,
            mix_formula: bomInfo?.bom.name,
            mix_center: workstation,
        }

        try {
            const result = await saveMixingLabel({ label_data: JSON.stringify(labelData) })
            const saveResult = result?.message || result
            if (saveResult?.status === 'Success' && saveResult.barcode_image) {
                setBarcodeImageUrl(saveResult.barcode_image)
                setTimeout(() => {
                    triggerActualPrint(printWindow, saveResult.barcode_image)
                }, 200)
            } else {
                setError("Failed to generate barcode image from server.")
                printWindow.close()
            }
        } catch (err) {
            setError("Network error while generating label.")
            printWindow.close()
        }
    }

    const handleSubmit = async () => {
        setIsSubmitting(true)
        setError('')

        try {
            let generatedBarcode = mixBarcode
            if (!generatedBarcode) {
                const barcodeResult = await generateCompoundMixBarcode({
                    posting_date: endDate || startDate
                })
                const barcodeData = barcodeResult?.message || barcodeResult
                if (barcodeData?.status === 'Success' && barcodeData.mix_barcode) {
                    generatedBarcode = barcodeData.mix_barcode
                    setMixBarcode(generatedBarcode)
                } else {
                    throw new Error(barcodeData?.message || 'Failed to generate compound mix barcode')
                }
            }

            const payload = generatePayload(generatedBarcode)
            if (!payload) throw new Error('Failed to build payload')

            const initApiResult = await initializeSubmission({ payload })
            const initResult = initApiResult?.message || initApiResult
            if (initResult?.status !== 'Success') throw new Error(initResult?.message || 'Failed to initialize submission')

            const { target_logs, reference_id } = initResult
            setSubmissionResult({
                status: 'Processing',
                reference_id,
                results: target_logs.map((tl: any): SubmissionStepResult => ({ target: tl.target, status: 'Pending' }))
            })
            setShowSuccessModal(true)

            const submissionPromises = target_logs.map(async (logInfo: any) => {
                try {
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) =>
                            r.target === logInfo.target ? { ...r, status: 'Processing' } : r
                        )
                    }))
                    const stepApiResult = await executeSubmissionStep({ log_name: logInfo.log_name, target_info: logInfo })
                    const stepResult = stepApiResult?.message || stepApiResult
                    const individualResult: SubmissionStepResult = { target: logInfo.target, status: stepResult.status, result: stepResult.result }
                    setSubmissionResult((prev: SubmissionResult | null) => {
                        if (!prev) return null
                        return {
                            ...prev,
                            results: prev.results.map((r: SubmissionStepResult) =>
                                r.target === logInfo.target ? individualResult : r
                            )
                        }
                    })
                    return individualResult
                } catch (stepErr: any) {
                    const errorResult = { target: logInfo.target, status: 'Failed', result: { message: { status: 'Failed', message: stepErr.message || String(stepErr) } } }
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) =>
                            r.target === logInfo.target ? { ...r, status: 'Failed' } : r
                        )
                    }))
                    return errorResult
                }
            })

            const finalResults = await Promise.all(submissionPromises)
            const finalStatus = finalResults.every(r => r.status === 'Success') ? 'Success' :
                finalResults.some(r => r.status === 'Success') ? 'Partial Success' : 'Failed'

            const opsStepResult = finalResults.find(r => r.target === 'Ops' || r.target === 'Legacy')

            setSubmissionResult((prev: SubmissionResult | null) => {
                if (!prev) return null
                const rawResult = opsStepResult?.result
                const impacted = rawResult?.impacted_balances || rawResult?.message?.impacted_balances || []
                return {
                    ...prev,
                    status: finalStatus,
                    results: finalResults,
                    impacted_balances: impacted
                }
            })
        } catch (err: any) {
            setError(err.message || String(err))
            setIsSubmitting(false)
            setShowSuccessModal(false)
        } finally {
            setIsSubmitting(false)
        }
    }

    if (isLoading) {
        return (
            <div className="spp-empty-state">
                <InlineLoading description="Loading production template..." />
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
                    title="Error"
                    subtitle={`Failed to load process template for ${processCode}`}
                />
                <div className="spp-actions-end">
                    <Button kind="secondary" onClick={onCancel}>Back to Dashboard</Button>
                </div>
            </Stack>
        )
    }

    // Derive primaryItem at component scope so it's accessible in JSX render (e.g. PrintableLabel).
    const primaryStep = template.steps?.find((s: any) => s.is_primary_input)
    const primaryItem = primaryStep ? (scannedItems[0] ?? null) : null

    // Derived values for the summary/label after submission
    const resultsArray = Array.isArray(submissionResult?.results)
        ? submissionResult.results
        : Object.values(submissionResult?.results || {})

    const opsResult = (submissionResult as any)?.message ||
        (resultsArray as any[])?.find?.((r: any) => r.target === 'Ops')?.result ||
        submissionResult

    const rawBalances: ImpactedBalance[] = opsResult?.impacted_balances ||
        opsResult?.message?.impacted_balances ||
        submissionResult?.impacted_balances ||
        (submissionResult as any)?.message?.impacted_balances ||
        opsResult?.results?.create_stock_entry?.impacted_balances ||
        opsResult?.results?.ops_stock_entry?.impacted_balances ||
        opsResult?.results?.create_work_order?.impacted_balances || []

    const targetBalanceForBatch = rawBalances
        .filter((b: ImpactedBalance) => b.item_code === producedItem)
        .sort((a, b) => {
            const scoreA = (a.batch_no ? 2 : 0) + (a.batch_expiry ? 5 : 0) + (a.actual_qty > 0 ? 1 : 0);
            const scoreB = (b.batch_no ? 2 : 0) + (b.batch_expiry ? 5 : 0) + (b.actual_qty > 0 ? 1 : 0);
            return scoreB - scoreA;
        })[0]

    const nativeFgBatch = targetBalanceForBatch?.batch_no || ""

    const finalMixBarcode = opsResult?.generated_barcodes?.find(
        (gb: any) => gb.item_code === producedItem
    )?.mix_barcode || mixBarcode

    // Specialized Logic for Final Batch
    const isMasterBatch = false

    const warehouses = template.warehouses || []
    const sourceConfig = warehouses.find((w: any) => w.purpose === 'Source')
    const wipConfig = warehouses.find((w: any) => w.purpose === 'WIP')
    const targetConfig = warehouses.find((w: any) => {
        if (w.purpose !== 'Target') return false
        if (!w.condition) return true
        if (w.condition === 'is_master_batch' && isMasterBatch) return true
        if (w.condition === 'not is_master_batch' && !isMasterBatch) return true
        return false
    }) || warehouses.find((w: any) => w.purpose === 'Target')

    // Ops Warehouses
    const opsTargetWarehouse = targetConfig?.ops_warehouse || template.target_warehouse || ""
    const opsSourceWarehouse = sourceConfig?.ops_warehouse || template.ops_default_source_warehouse || template.source_warehouse || ""
    const opsWipWarehouse = wipConfig?.ops_warehouse || template.ops_wip_warehouse || template.wip_warehouse || ""

    // Legacy Warehouses (Defaults from template)
    const legacyTargetWarehouse = targetConfig?.legacy_warehouse || template.target_warehouse || ""
    const legacySourceWarehouse = sourceConfig?.legacy_warehouse || template.source_warehouse || ""
    const legacyWipWarehouse = wipConfig?.legacy_warehouse || template.wip_warehouse || ""

    const totalDeviation = (() => {
        const totalRequired = (bomInfo?.bom_items || []).reduce((s, bi) => s + (bi.qty || 0), 0)
        const totalConsumed = scannedItems.reduce((s, it) => s + (it.qty || 0), 0)
        return totalRequired > 0 ? Math.abs(totalConsumed - totalRequired) / totalRequired * 100 : 0
    })()
    const totalConsumed = scannedItems.reduce((s, it) => s + (it.qty || 0), 0)
    const totalRequired = (bomInfo?.bom_items || []).reduce((s, bi) => s + (bi.qty || 0), 0)

    return (
        <ProcessScreen
            icon={Time}
            title="Final Batch Mixing"
            subtitle="Compound Prep — Factory Floor"
            date={startDate}
            onDateChange={setStartDate}
            time={startTime}
            onTimeChange={setStartTime}
            canEditDateTime={isSystemManager || isAdministrator}
            onCancel={onCancel}
            footer={{
                left: (
                    <>
                        <Tag type={currentStep === 'complete' ? 'green' : currentStep === 'scanning' ? 'blue' : 'gray'}>
                            {currentStep === 'complete' ? 'Mixing Complete' : currentStep === 'scanning' ? 'Scanning' : 'Awaiting Setup'}
                        </Tag>
                        {operator && <span>{operator}</span>}
                        {producedItem && <span>{producedItem}</span>}
                        {scannedItems.length > 0 && <span>{scannedItems.length} scanned</span>}
                        {producedQty && <span>Yield: {producedQty} Kg</span>}
                    </>
                ),
            }}
            footerActions={
                <ButtonSet>
                    <Button
                        kind="secondary"
                        size="lg"
                        onClick={handleReset}
                        disabled={isSubmitting || !(operator || producedItem || scannedItems.length > 0)}
                    >
                        Reset Process
                    </Button>
                    {bomInfo && currentStep === 'scanning' && (
                        <Button
                            kind="primary"
                            size="lg"
                            renderIcon={CheckmarkFilled}
                            onClick={handleMixingComplete}
                            disabled={!isBOMSatisfied()}
                        >
                            Complete Mixing
                        </Button>
                    )}
                    {bomInfo && currentStep === 'complete' && (
                        <Button
                            kind="primary"
                            size="lg"
                            renderIcon={ArrowRight}
                            onClick={handleSubmit}
                            disabled={isSubmitting}
                        >
                            {isSubmitting ? 'Processing…' : 'Submit to ERP'}
                        </Button>
                    )}
                </ButtonSet>
            }
        >
            {/* Submission result modal */}
            <Modal
                open={showSuccessModal}
                onRequestClose={() => {
                    setShowSuccessModal(false)
                    onComplete?.(submissionResult)
                }}
                modalHeading={
                    submissionResult?.status === 'Success' ? 'Transaction Successful' :
                    submissionResult?.status === 'Processing' ? 'Synchronizing Systems...' :
                    submissionResult?.status === 'Partial Success' ? 'Partial Sync Success' : 'Transaction Failed'
                }
                primaryButtonText="Confirm & Continue"
                secondaryButtonText="Print Label"
                onRequestSubmit={() => { setShowSuccessModal(false); onComplete?.(submissionResult); }}
                onSecondarySubmit={handlePrint}
                primaryButtonDisabled={submissionResult?.status === 'Processing'}
                size="lg"
            >
                <Stack gap={5}>
                    <InlineNotification
                        kind={submissionResult?.status === 'Failed' ? 'error' : 'success'}
                        lowContrast
                        hideCloseButton
                        title={submissionResult?.status === 'Failed' ? 'Transaction failed' : 'Transaction submitted'}
                        subtitle={`Reference ID: ${submissionResult?.reference_id ?? ''}`}
                    />
                    <div className="spp-field-row">
                        <Tile>
                            <p className="spp-text-secondary">Produced</p>
                            <p className="spp-section-title">{producedQty} {bomInfo?.bom.uom || 'Kg'}</p>
                            <p className="spp-text-secondary">{producedItem}</p>
                        </Tile>
                        <Tile>
                            <p className="spp-text-secondary">Consumed</p>
                            <p className="spp-section-title">{scannedItems.length} items · {totalConsumed.toFixed(3)} Kg</p>
                        </Tile>
                    </div>
                    <Stack gap={3}>
                        <p className="spp-section-title">Orchestration Status</p>
                        {(submissionResult?.results || []).map((res: SubmissionStepResult, idx: number) => (
                            <div key={idx} className="spp-row spp-row--between">
                                <span className="spp-text-secondary">{res.target} System</span>
                                {res.status === 'Pending' || res.status === 'Processing' ? (
                                    <InlineLoading description={res.status} />
                                ) : (
                                    <Tag type={res.status === 'Success' ? 'green' : res.status === 'Partial Success' ? 'teal' : 'red'}>
                                        {res.status}
                                    </Tag>
                                )}
                            </div>
                        ))}
                    </Stack>
                    {(submissionResult?.impacted_balances || []).length > 0 && (
                        <Stack gap={3}>
                            <p className="spp-section-title">Updated Stock Balances</p>
                            <StructuredListWrapper>
                                <StructuredListHead>
                                    <StructuredListRow head>
                                        <StructuredListCell head>Item / Warehouse</StructuredListCell>
                                        <StructuredListCell head>Batch</StructuredListCell>
                                        <StructuredListCell head>New Balance</StructuredListCell>
                                    </StructuredListRow>
                                </StructuredListHead>
                                <StructuredListBody>
                                    {(submissionResult?.impacted_balances || []).map((balance: ImpactedBalance, idx: number) => (
                                        <StructuredListRow key={idx}>
                                            <StructuredListCell>
                                                <div>{balance.item_code}</div>
                                                <div className="spp-text-secondary">{balance.warehouse}</div>
                                            </StructuredListCell>
                                            <StructuredListCell>{balance.batch_no || 'No Batch'}</StructuredListCell>
                                            <StructuredListCell>{(balance.actual_qty || 0).toFixed(3)} {balance.stock_uom}</StructuredListCell>
                                        </StructuredListRow>
                                    ))}
                                </StructuredListBody>
                            </StructuredListWrapper>
                        </Stack>
                    )}
                </Stack>
            </Modal>

            {/* Submitting overlay */}
            {isSubmitting && (
                <div className="spp-empty-state">
                    <InlineLoading description="Syncing with ERP…" />
                </div>
            )}

            {/* Payload preview */}
            {showPreview && fullPayload && (
                <PayloadPreview
                    payload={fullPayload}
                    onClose={() => {
                        setShowPreview(false)
                        setFullPayload(null)
                    }}
                />
            )}

            {/* Context fields */}
            <Tile>
                <Layer>
                    <div className="spp-field-row">
                        <ComboBox
                            id="operator-select"
                            size="lg"
                            titleText="Operator"
                            placeholder="Select operator..."
                            items={employeesList.map((emp: any) => ({ value: emp.employee_id, label: `${emp.employee_name} (${emp.employee_id})` }))}
                            itemToString={(item) => item?.label ?? ''}
                            selectedItem={employeesList.map((emp: any) => ({ value: emp.employee_id, label: `${emp.employee_name} (${emp.employee_id})` })).find((o: any) => o.value === operator) ?? null}
                            onChange={({ selectedItem }) => handleOperatorSelect(selectedItem?.value ?? '')}
                            disabled={currentStep !== 'initial'}
                        />
                        <ComboBox
                            id="produced-item-select"
                            size="lg"
                            titleText="Produced Item"
                            placeholder="Select produced item..."
                            items={(Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message || []).map((i: any) => ({ value: i.name, label: `${i.item_name} (${i.name})` }))}
                            itemToString={(item) => item?.label ?? ''}
                            selectedItem={(Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message || []).map((i: any) => ({ value: i.name, label: `${i.item_name} (${i.name})` })).find((o: any) => o.value === producedItem) ?? null}
                            onChange={({ selectedItem }) => handleProducedItemSelect(selectedItem?.value ?? '')}
                            disabled={currentStep !== 'initial'}
                        />
                    </div>
                    {currentStep !== 'initial' && (
                        <p className="spp-field-lock-note">
                            Operator and produced item are locked while the process is active.
                        </p>
                    )}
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

            {/* Body */}
            {currentStep === 'initial' && !bomInfo && (
                <div className="spp-empty-state">
                    <Package size={48} />
                    <p className="spp-section-title">Ready to Start Mixing?</p>
                    <p className="spp-text-secondary">Select a produced item and operator to begin.</p>
                </div>
            )}

            {bomInfo && (
                <div className="spp-columns">
                    {/* Scanning panel */}
                    <Tile className="spp-side-panel spp-panel">
                        <div className="spp-panel-header">
                            <h3 className="spp-panel-header__title">Material Scanning</h3>
                        </div>
                        <div className="spp-panel-body spp-panel-body--scroll">
                            <Stack gap={5}>
                                <Layer>
                                    <Stack gap={4}>
                                        <div className="spp-row">
                                            <TextInput
                                                id="barcode-scan"
                                                size="lg"
                                                labelText="Material barcode"
                                                placeholder={isScanning ? 'Scanning...' : 'Scan material barcode...'}
                                                value={barcode}
                                                onChange={(e) => setBarcode(e.target.value)}
                                                onKeyDown={(e) => e.key === 'Enter' && handleBarcodeScan()}
                                                autoFocus
                                                disabled={isScanning}
                                            />
                                            <Button
                                                kind="primary"
                                                size="lg"
                                                renderIcon={Search}
                                                onClick={handleBarcodeScan}
                                                disabled={isScanning || !barcode}
                                            >
                                                {isScanning ? 'Adding...' : 'Add'}
                                            </Button>
                                        </div>
                                        <TextInput
                                            id="produced-qty"
                                            size="lg"
                                            labelText="Produced Qty (Kg)"
                                            type="number"
                                            step="0.001"
                                            placeholder="0.000"
                                            value={producedQty}
                                            onChange={(e) => setProducedQty(e.target.value)}
                                        />
                                    </Stack>
                                </Layer>
                                {currentStep === 'complete' && (
                                    <div className="spp-kv">
                                        <span className="spp-kv__label">Duration</span>
                                        <span className="spp-kv__value">{duration} min</span>
                                    </div>
                                )}
                                {scannedItems.length > 0 && totalDeviation > 10 && (
                                    <InlineNotification
                                        kind="warning"
                                        lowContrast
                                        hideCloseButton
                                        title="Weight Deviation"
                                        subtitle={`Batching weight off by ${totalDeviation.toFixed(1)}%: consumed ${totalConsumed.toFixed(3)} Kg vs required ${totalRequired.toFixed(3)} Kg (>10%). Verify the batch before completing.`}
                                    />
                                )}
                                {(currentStep === 'scanning' || currentStep === 'complete') && (
                                    <Button
                                        kind="ghost"
                                        size="sm"
                                        onClick={async () => {
                                            if (!showPreview) {
                                                setShowPreview(true); setIsPreviewLoading(true);
                                                try {
                                                    const context = generatePayload();
                                                    if (context) { const result = await fetchFinalPayload({ payload: context }); setFullPayload(result?.message || result); }
                                                } catch (err) { } finally { setIsPreviewLoading(false); }
                                            } else { setShowPreview(false); setFullPayload(null); }
                                        }}
                                        disabled={isPreviewLoading}
                                    >
                                        {isPreviewLoading ? 'Generating...' : 'Preview payload'}
                                    </Button>
                                )}
                            </Stack>
                        </div>
                    </Tile>

                    {/* Scanned items + BOM */}
                    <div className="spp-fill-column">
                        {scannedItems.length > 0 ? (
                            <Tile className="spp-panel">
                                <div className="spp-panel-header">
                                    <h3 className="spp-panel-header__title">Scanned Materials</h3>
                                    <Tag type="blue" size="sm">{scannedItems.length}</Tag>
                                </div>
                                <div className="spp-panel-body spp-panel-body--scroll">
                                    <StructuredListWrapper>
                                        <StructuredListHead>
                                            <StructuredListRow head>
                                                <StructuredListCell head>Item</StructuredListCell>
                                                <StructuredListCell head>Batch</StructuredListCell>
                                                <StructuredListCell head>Qty (Kg)</StructuredListCell>
                                                <StructuredListCell head>Edit</StructuredListCell>
                                            </StructuredListRow>
                                        </StructuredListHead>
                                        <StructuredListBody>
                                            {scannedItems.map((item, idx) => (
                                                <StructuredListRow key={idx}>
                                                    <StructuredListCell>
                                                        <div>{item.item_code}</div>
                                                        <div className="spp-text-secondary">{item.item_name}</div>
                                                    </StructuredListCell>
                                                    <StructuredListCell>{item.batch_no}</StructuredListCell>
                                                    <StructuredListCell>
                                                        <TextInput
                                                            id={`item-qty-${idx}`}
                                                            labelText=""
                                                            type="number"
                                                            step="0.001"
                                                            value={String(item.qty)}
                                                            onChange={(e) => updateScannedItemQty(idx, e.target.value)}
                                                            disabled={!item.isEditingQty}
                                                            size="sm"
                                                        />
                                                    </StructuredListCell>
                                                    <StructuredListCell>
                                                        <Checkbox
                                                            id={`edit-qty-${idx}`}
                                                            labelText="Edit"
                                                            checked={item.isEditingQty || false}
                                                            onChange={(_: any, { checked }: any) => toggleEditQty(idx, checked)}
                                                        />
                                                    </StructuredListCell>
                                                </StructuredListRow>
                                            ))}
                                        </StructuredListBody>
                                    </StructuredListWrapper>
                                </div>
                            </Tile>
                        ) : (
                            <div className="spp-empty-state spp-empty-state--compact">
                                <p className="spp-text-secondary">No items scanned yet</p>
                            </div>
                        )}
                        <BOMPanel bomInfo={bomInfo} scannedItems={scannedItems} />
                    </div>
                </div>
            )}

            <div style={{ display: 'none' }}>
                <div ref={labelRef}>
                    <PrintableLabel data={{
                        batch_no: primaryItem?.mix_barcode || referenceIdRef.current || Date.now().toString(),
                        mix_barcode: mixBarcode,
                        fg_item_batch_no: targetBalanceForBatch?.batch_no || "",
                        item_code: producedItem,
                        item_name: bomInfo?.bom.item_name || '',
                        qty: parseFloat(producedQty),
                        uom: bomInfo?.bom.uom || 'Kg',
                        mix_center: workstation,
                        expiry_date: targetBalanceForBatch?.batch_expiry || endDate,
                        barcode_image: barcodeImageUrl
                    }} />
                </div>
            </div>
        </ProcessScreen>
    )
}

interface PrintableLabelProps { data: { batch_no: string; mix_barcode?: string; fg_item_batch_no?: string; item_code: string; item_name: string; qty: number; uom: string; mix_center: string; expiry_date?: string; barcode_image?: string; } }

const PrintableLabel = ({ data }: PrintableLabelProps) => {
    // Print-only label: styled with inline styles because Carbon Design System
    // has no components for a 75mm thermal label. This component is hidden from
    // the interactive UI (display:none wrapper) and exists solely as a print
    // capture target. Gap reported per spec.
    return (
        <div style={{ width: '75mm', height: '75mm', backgroundColor: 'white', color: 'black', padding: '1rem', border: '2px solid black', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', overflow: 'hidden', fontFamily: 'Inter, sans-serif', boxSizing: 'border-box' }}>
            <div style={{ borderBottom: '2px solid black', paddingBottom: '0.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', fontWeight: 600, letterSpacing: '-0.05em' }}>
                <span>COMPOUND AGGREGATION</span>
                <span>{format(new Date(), 'dd-MM-yyyy')}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', paddingTop: '0.5rem', paddingBottom: '0.5rem', flex: 1 }}>
                {data.barcode_image
                    ? <img src={data.barcode_image.startsWith('http') ? data.barcode_image : `${window.location.origin}${data.barcode_image}`} alt="Barcode" style={{ width: '100%', height: 'auto', objectFit: 'contain', maxHeight: '25mm' }} />
                    : <div style={{ width: '100%', border: '2px solid black', padding: '0.5rem', textAlign: 'center', fontSize: '1.25rem', fontWeight: 600, fontFamily: 'monospace' }}>{data.batch_no}</div>
                }
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', paddingTop: '0.5rem', paddingBottom: '0.5rem', borderTop: '2px solid black' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', lineHeight: 1 }}>
                    <span style={{ width: '5rem', fontWeight: 600, fontSize: '0.625rem', textTransform: 'uppercase', letterSpacing: '-0.025em' }}>Mix Formula</span>
                    <span style={{ fontSize: '11px', fontWeight: 700 }}>: {data.item_code}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', lineHeight: 1 }}>
                    <span style={{ width: '5rem', fontWeight: 600, fontSize: '0.625rem', textTransform: 'uppercase', letterSpacing: '-0.025em' }}>Mix Center</span>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>: {data.mix_center}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', backgroundColor: '#f3f4f6', padding: '0.25rem', borderRadius: '0.25rem' }}>
                    <span style={{ width: '5rem', fontWeight: 600, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '-0.05em' }}>Cum WT</span>
                    <span style={{ fontSize: '18px', fontWeight: 600 }}>: {data.qty.toFixed(3)} <span style={{ fontSize: '0.625rem' }}>{data.uom}</span></span>
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', lineHeight: 1 }}>
                    <span style={{ width: '5rem', fontWeight: 600, fontSize: '0.625rem', textTransform: 'uppercase', letterSpacing: '-0.025em' }}>Mix Barcode</span>
                    <span style={{ fontSize: '0.75rem', fontFamily: 'monospace', fontWeight: 600 }}>: {data.mix_barcode || data.batch_no}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', paddingTop: '0.5rem' }}>
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <span style={{ fontSize: '7px', fontWeight: 600, letterSpacing: '0.1em', color: '#4b5563' }}>EXPIRY DATE</span>
                        <span style={{ fontSize: '0.625rem', fontWeight: 600 }}>{data.expiry_date ? (data.expiry_date.split(' ')[0].split('-').length === 3 && data.expiry_date.split(' ')[0].split('-')[0].length === 4 ? data.expiry_date.split(' ')[0].split('-').reverse().join('-') : data.expiry_date) : format(new Date(), 'dd-MM-yyyy')}</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', textAlign: 'right' }}>
                        <span style={{ fontSize: '7px', fontWeight: 600, letterSpacing: '0.1em', color: '#4b5563' }}>PRINTED AT</span>
                        <span style={{ fontSize: '0.625rem', fontWeight: 600 }}>{format(new Date(), 'HH:mm:ss')}</span>
                    </div>
                </div>
            </div>
            <div style={{ borderTop: '1px solid black', paddingTop: '0.125rem', paddingBottom: '0.125rem', textAlign: 'center', fontWeight: 600, fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.1em', backgroundColor: 'black', color: 'white' }}>SHREE POLYMER PRODUCTS</div>
        </div>
    )
}
