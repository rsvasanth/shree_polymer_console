import { useState, useEffect, useRef } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import { Tile } from '@carbon/react'
import { Button } from '@carbon/react'
import { TextInput } from '@carbon/react'
import { Tag } from '@carbon/react'
import { InlineNotification } from '@carbon/react'
import { Modal } from '@carbon/react'
import { BOMPanel } from '@/components/shared/BOMPanel'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { Time, User, Package, Scale, CheckmarkFilled, WarningFilled, Warning, Search, DataBase, Printer, Industry, Document, Settings } from '@carbon/icons-react'
import { format } from 'date-fns'
import { StockCacheTable } from '../shared/StockCacheTable'

import { ComboBox } from '@carbon/react'
import { PayloadPreview } from '../shared/PayloadPreview'

import type { MasterBatchMixingEntryProps } from './types'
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

export function MasterBatchMixingEntry({ processCode, onComplete, onCancel }: MasterBatchMixingEntryProps) {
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
    const [currentReferenceID, setCurrentReferenceID] = useState<string>('')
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
    const allowedItemGroups = getStepValidations('Produced Item')?.item_groups || ['Master Batch']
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
                    'Master Batch Mixing'

                setWorkstation(finalWorkstation)
                setOperation(finalOperation)

                setCurrentStep('scanning')
                setCurrentReferenceID(Date.now().toString())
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
        setCurrentReferenceID('')
        referenceIdRef.current = null
        setMixBarcode('')
    }

    const generatePayload = (overrideMixBarcode?: string) => {
        if (!bomInfo || !operator || !producedItem || !producedQty) return null
        const activeMixBarcode = overrideMixBarcode ?? mixBarcode
        if (!referenceIdRef.current) referenceIdRef.current = currentReferenceID || Date.now().toString()
        const referenceID = referenceIdRef.current

        const primaryStep = template?.steps?.find(s => s.is_primary_input);
        let primaryItem = null;
        if (primaryStep) {
            primaryItem = scannedItems[0];
        } else {
            primaryItem = scannedItems[0];
        }

        const itemsList = Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message
        const selectedItemData = Array.isArray(itemsList) ? itemsList.find((i: any) => i.name === producedItem) : null
        const itemGroup = selectedItemData?.item_group || ''

        return {
            reference_id: referenceID,
            metadata: {
                process_type: template?.template_name || "Master Batch Mixing",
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

    const referenceIdRef = useRef<string | null>(null)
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
                           submissionResult?.impacted_balances ||
                           (submissionResult as any)?.message?.impacted_balances ||
                           opsResult?.results?.create_stock_entry?.impacted_balances ||
                           opsResult?.results?.ops_stock_entry?.impacted_balances ||
                           opsResult?.results?.create_work_order?.impacted_balances || []

        const targetBalance = rawBalances.find(
            (b: ImpactedBalance) => b.item_code === producedItem && b.batch_no && b.batch_expiry
        ) || rawBalances.find(
            (b: ImpactedBalance) => b.item_code === producedItem && b.batch_no
        )

        const labelData = {
            reference_id: submissionResult.reference_id,
            batch_no: nativeFgBatch || primaryItem?.mix_barcode || currentReferenceID || Date.now().toString(),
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
            if (!generatedBarcode && scannedItems.length > 0) {
                const primary = scannedItems[0]
                generatedBarcode = primary.mix_barcode || primary.barcode || primary.spp_batch_no || ""
                setMixBarcode(generatedBarcode)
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
                return {
                    ...prev,
                    status: finalStatus,
                    results: finalResults,
                    impacted_balances: opsStepResult?.result?.impacted_balances || []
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
            <div className="flex items-center justify-center h-full">
                <div className="flex flex-col items-center gap-4">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
                    <p className="text-gray-500">Loading production template...</p>
                </div>
            </div>
        )
    }

    if (!template) {
        return (
            <div className="p-6 text-center">
                <InlineNotification kind="error" title="Error" subtitle={`Failed to load process template for ${processCode}`} className="mb-4" />
                <Button kind="secondary" onClick={onCancel}>Back to Dashboard</Button>
            </div>
        )
    }

    const primaryStep = template.steps?.find((s: any) => s.is_primary_input)
    const primaryItem = (primaryStep || operation === 'Master Batch Mixing')
        ? (scannedItems[0] ?? null)
        : null

    const resultsArray = Array.isArray(submissionResult?.results)
        ? submissionResult.results
        : Object.values(submissionResult?.results || {})

    const opsResult = (submissionResult as any)?.message ||
                      (resultsArray as any[])?.find?.((r: any) => r.target === 'Ops')?.result ||
                      submissionResult

    const rawBalances: ImpactedBalance[] = opsResult?.impacted_balances ||
                       submissionResult?.impacted_balances ||
                       (submissionResult as any)?.message?.impacted_balances ||
                       opsResult?.results?.create_stock_entry?.impacted_balances ||
                       opsResult?.results?.ops_stock_entry?.impacted_balances ||
                       opsResult?.results?.create_work_order?.impacted_balances || []

    const nativeFgBatch = rawBalances.find(
        (b: ImpactedBalance) => b.item_code === producedItem && b.batch_no && b.batch_expiry
    )?.batch_no || rawBalances.find(
        (b: ImpactedBalance) => b.item_code === producedItem && b.batch_no
    )?.batch_no || ""

    const finalMixBarcode = opsResult?.generated_barcodes?.find(
        (gb: any) => gb.item_code === producedItem
    )?.mix_barcode || mixBarcode

    const isMasterBatch = true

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

    const opsTargetWarehouse = targetConfig?.ops_warehouse || template.target_warehouse || ""
    const opsSourceWarehouse = sourceConfig?.ops_warehouse || template.ops_default_source_warehouse || template.source_warehouse || ""
    const opsWipWarehouse = wipConfig?.ops_warehouse || template.ops_wip_warehouse || template.wip_warehouse || ""

    const legacyTargetWarehouse = targetConfig?.legacy_warehouse || template.target_warehouse || ""
    const legacySourceWarehouse = sourceConfig?.legacy_warehouse || template.source_warehouse || ""
    const legacyWipWarehouse = wipConfig?.legacy_warehouse || template.wip_warehouse || ""

    return (
        <ProcessScreen
            icon={Time}
            title="Master Batch Mixing"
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
                        <Tag
                            type={currentStep === 'complete' ? 'green' : currentStep === 'scanning' ? 'blue' : 'gray'}
                            className="text-[10px] font-semibold"
                        >
                            {currentStep === 'complete' ? 'Mixing Complete' : currentStep === 'scanning' ? 'Scanning' : 'Awaiting Setup'}
                        </Tag>
                        {operator && <span>Operator: {operator}</span>}
                        {producedItem && <span>Producing: {producedItem}</span>}
                        {scannedItems.length > 0 && <span>{scannedItems.length} Materials Scanned</span>}
                        {producedQty && <span>Yield: {producedQty} Kg</span>}
                    </>
                ),
                right: (operator || producedItem || scannedItems.length > 0)
                    ? { label: 'Reset Process', onClick: handleReset, disabled: isSubmitting }
                    : undefined,
            }}
        >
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
                size="lg"
            >
                <div className="space-y-6 py-4">
                    <div className="flex items-center gap-3 mb-2">
                        <div className={`h-10 w-10 rounded-full flex items-center justify-center ${submissionResult?.status?.toLowerCase() === 'failed' ? 'bg-orange-500/10' : 'bg-green-500/10'}`}>
                            {submissionResult?.status?.toLowerCase() === 'failed'
                                ? <WarningFilled size={24} className="text-orange-600" />
                                : <CheckmarkFilled size={24} className="text-green-600" />}
                        </div>
                        <div className="text-sm text-gray-500">Reference ID: <span className="font-mono font-bold text-primary">{submissionResult?.reference_id}</span></div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="p-4 rounded-sm bg-gray-100 border">
                            <div className="text-xs uppercase tracking-widest text-gray-500 font-bold mb-1">Produced</div>
                            <div className="flex items-baseline gap-2">
                                <span className="text-2xl font-semibold">{producedQty}</span>
                                <span className="text-sm font-bold text-gray-500 uppercase">{bomInfo?.bom.uom || 'Kg'}</span>
                            </div>
                            <div className="text-xs font-medium mt-1 truncate">{producedItem}</div>
                        </div>
                        <div className="p-4 rounded-sm bg-gray-100 border">
                            <div className="text-xs uppercase tracking-widest text-gray-500 font-bold mb-1">Consumed</div>
                            <div className="flex items-baseline gap-2">
                                <span className="text-2xl font-semibold text-orange-600">{scannedItems.length}</span>
                                <span className="text-sm font-bold text-gray-500 uppercase">Items</span>
                            </div>
                            <div className="text-xs font-medium mt-1">Total Input: {scannedItems.reduce((sum, item) => sum + (item.qty || 0), 0).toFixed(3)} Kg</div>
                        </div>
                    </div>
                    <div className="space-y-3">
                        <div className="text-xs font-semibold uppercase tracking-[0.2em] text-gray-500 px-1 flex items-center gap-2"><Search size={12} />Orchestration Status</div>
                        <div className="grid grid-cols-1 gap-2">
                            {(submissionResult?.results || []).map((res: SubmissionStepResult, idx: number) => (
                                <div key={idx} className={`flex items-center justify-between p-4 rounded-sm border-2 transition-all duration-500 ${res.status === 'Success' ? 'bg-green-500/5 border-green-500/10' : res.status === 'Processing' ? 'bg-orange-500/5 border-orange-500/20 animate-pulse' : res.status === 'Pending' ? 'bg-slate-500/5 border-slate-500/10' : 'bg-red-500/5 border-red-500/20'}`}>
                                    <div className="flex items-center gap-4">
                                        <div className={`h-10 w-10 rounded-sm flex items-center justify-center border shadow-sm ${res.status === 'Success' ? 'bg-green-500/10 border-green-500/20 text-green-600' : res.status === 'Processing' ? 'bg-orange-500/10 border-orange-500/20 text-orange-600' : res.status === 'Pending' ? 'bg-slate-500/10 border-slate-500/20 text-slate-400' : 'bg-red-500/10 border-red-500/20 text-red-600'}`}>
                                            {res.target === 'Legacy' ? <DataBase size={20} /> : <Package size={20} />}
                                        </div>
                                        <div>
                                            <div className="text-xs font-semibold uppercase tracking-tight">{res.target} System</div>
                                            <div className="text-xs text-gray-500 font-semibold uppercase tracking-tighter opacity-60">
                                                {res.status === 'Processing' ? 'Synchronizing payload...' : res.status === 'Pending' ? 'Queued for delivery' : res.status === 'Success' ? 'Transaction persisted' : 'Post-back failed'}
                                            </div>
                                        </div>
                                    </div>
                                    <Tag
                                        type={res.status === 'Success' ? 'green' : res.status === 'Processing' ? 'warm-gray' : res.status === 'Pending' ? 'gray' : 'red'}
                                        className="font-semibold uppercase tracking-tighter text-xs"
                                    >
                                        {res.status}
                                    </Tag>
                                </div>
                            ))}
                        </div>
                    </div>
                    <div className="space-y-3">
                        <div className="text-xs uppercase tracking-widest text-gray-500 font-bold flex items-center gap-2"><DataBase size={12} />Updated Local Stock Balances</div>
                        <div className="border rounded-sm overflow-hidden">
                            <table className="w-full text-xs">
                                <thead className="bg-gray-100 border-b"><tr><th className="p-3 text-left font-bold uppercase tracking-tighter text-xs">Item / Warehouse</th><th className="p-3 text-left font-bold uppercase tracking-tighter text-xs">Batch</th><th className="p-3 text-right font-bold uppercase tracking-tighter text-xs">New Balance</th></tr></thead>
                                <tbody className="divide-y">
                                    {(submissionResult?.impacted_balances || []).map((balance: ImpactedBalance, idx: number) => (
                                        <tr key={idx} className="hover:bg-gray-50">
                                            <td className="p-3"><div className="font-bold">{balance.item_code}</div><div className="text-xs text-gray-500 uppercase">{balance.warehouse}</div></td>
                                            <td className="p-3"><div className="font-mono text-xs">{balance.batch_no || 'No Batch'}</div></td>
                                            <td className="p-3 text-right"><div className="font-semibold text-primary text-sm">{(balance.actual_qty || 0).toFixed(3)}</div><div className="text-xs text-gray-500 uppercase font-medium">{balance.stock_uom}</div></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </Modal>

            {isSubmitting && (
                <div className="absolute inset-0 z-50 bg-white/80 backdrop-blur-md flex flex-col items-center justify-center animate-in fade-in duration-300">
                    <div className="flex flex-col items-center gap-6 p-8 rounded-sm bg-white border">
                        <div className="relative"><div className="h-16 w-16 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div><Package size={24} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-primary animate-pulse" /></div>
                        <div className="text-center space-y-2"><h3 className="text-lg font-bold tracking-tight">Syncing with ERP</h3><p className="text-sm text-gray-500 max-w-[200px]">Creating documents and updating inventory...</p></div>
                    </div>
                </div>
            )}

            {showPreview && fullPayload && (
                <PayloadPreview
                    payload={fullPayload}
                    onClose={() => {
                        setShowPreview(false)
                        setFullPayload(null)
                    }}
                />
            )}

            {/* ─── Body ─── */}
            <>

                {/* Operator + Produced Item Selectors */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                        <div className="text-xs uppercase tracking-widest text-gray-500 font-bold flex items-center gap-1">
                            <User size={12} /> Operator
                        </div>
                        <ComboBox
                            id="operator-select"
                            titleText=""
                            placeholder="Select operator..."
                            items={employeesList.map((emp: any) => ({ value: emp.employee_id, label: `${emp.employee_name} (${emp.employee_id})` }))}
                            itemToString={(item) => item?.label ?? ''}
                            selectedItem={employeesList.map((emp: any) => ({ value: emp.employee_id, label: `${emp.employee_name} (${emp.employee_id})` })).find((o: any) => o.value === operator) ?? null}
                            onChange={({ selectedItem }) => handleOperatorSelect(selectedItem?.value ?? '')}
                            disabled={currentStep !== 'initial'}
                            className="h-10"
                        />
                    </div>
                    <div className="space-y-1.5">
                        <div className="text-xs uppercase tracking-widest text-gray-500 font-bold flex items-center gap-1">
                            <Package size={12} /> Produced Item
                        </div>
                        <ComboBox
                            id="produced-item-select"
                            titleText=""
                            placeholder="Select produced item..."
                            items={(Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message || []).map((i: any) => ({ value: i.name, label: `${i.item_name} (${i.name})` }))}
                            itemToString={(item) => item?.label ?? ''}
                            selectedItem={(Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message || []).map((i: any) => ({ value: i.name, label: `${i.item_name} (${i.name})` })).find((o: any) => o.value === producedItem) ?? null}
                            onChange={({ selectedItem }) => handleProducedItemSelect(selectedItem?.value ?? '')}
                            disabled={currentStep !== 'initial'}
                            className="h-10"
                        />
                    </div>
                </div>

                {error && <InlineNotification kind="error" title="" subtitle={error} lowContrast hideCloseButton />}

                <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0 overflow-hidden">
                <div className="lg:col-span-8 flex flex-col gap-6 overflow-hidden">
                    {currentStep === 'initial' && !bomInfo && (
                        <Tile className="flex-1 flex flex-col items-center justify-center p-12 text-center opacity-60">
                            <div className="h-max p-4 rounded-full bg-gray-100 mb-4"><Package size={48} className="text-gray-400" /></div>
                            <h3 className="text-xl font-semibold mb-2">Ready to Start Mixing?</h3>
                            <p className="max-w-[300px] text-sm text-gray-500">Select a produced item and operator to begin.</p>
                        </Tile>
                    )}
                    {bomInfo && (
                        <Tile className="flex-1 flex flex-col min-h-0 overflow-hidden p-0">
                            <div className="flex flex-col flex-1 overflow-hidden">
                                <div>
                                    <div className="px-4 py-2 bg-primary">
                                        <h3 className="text-sm font-semibold text-white uppercase tracking-widest">Material Scanning</h3>
                                    </div>
                                    <div className="px-4 py-3 border-b bg-gray-50">
                                        <div className="flex items-center gap-4">
                                            <div className="flex-1 relative">
                                                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                                                <TextInput
                                                    id="barcode-scan"
                                                    placeholder={isScanning ? "Scanning..." : "Scan material barcode..."}
                                                    value={barcode}
                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setBarcode(e.target.value)}
                                                    onKeyDown={(e) => e.key === 'Enter' && handleBarcodeScan()}
                                                    labelText=""
                                                    autoFocus
                                                    disabled={isScanning}
                                                    className="h-11 pl-10 font-mono tracking-wide"
                                                />
                                            </div>
                                            <Button
                                                kind="primary"
                                                onClick={handleBarcodeScan}
                                                disabled={isScanning || !barcode}
                                                className="h-11 px-5 font-bold"
                                            >
                                                {isScanning ? "Adding..." : "Add Raw"}
                                            </Button>
                                            <div className="w-px h-8 bg-gray-200" />
                                            <div className="flex flex-col">
                                                <div className="text-[10px] uppercase font-bold text-gray-500 tracking-wider mb-1">Produced Qty</div>
                                                <div className="flex items-center gap-1.5">
                                                    <TextInput
                                                        id="produced-qty"
                                                        type="number"
                                                        placeholder="0.000"
                                                        value={producedQty}
                                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setProducedQty(e.target.value)}
                                                        labelText=""
                                                        className="h-9 w-24 text-right font-bold tabular-nums"
                                                    />
                                                    <span className="text-xs font-bold text-gray-500">Kg</span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                <div className="flex-1 overflow-y-auto">
                                    {scannedItems.length > 0 ? (
                                        <table className="w-full text-sm">
                                            <thead className="bg-gray-100 sticky top-0"><tr className="border-b"><th className="p-4 text-left font-bold uppercase tracking-tighter text-xs">Material</th><th className="p-4 text-left font-bold uppercase tracking-tighter text-xs">Batch Info</th><th className="p-4 text-right font-bold uppercase tracking-tighter text-xs">Quantity</th></tr></thead>
                                            <tbody className="divide-y">{scannedItems.map((item, idx) => (
                                                <tr key={idx} className="hover:bg-gray-50 transition-colors">
                                                    <td className="p-4"><div className="font-bold text-lg text-slate-900">{item.item_code}</div><div className="text-sm text-slate-700 max-w-[300px] truncate">{item.item_name}</div></td>
                                                    <td className="p-4"><div className="font-mono text-base font-bold text-slate-800">{item.batch_no}</div></td>
                                                    <td className="p-4 text-right"><div className="flex flex-col items-end gap-1"><TextInput id={`item-qty-${idx}`} type="number" labelText="" value={item.qty} onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateScannedItemQty(idx, e.target.value)} disabled={!item.isEditingQty} className="h-10 w-32 text-right font-semibold text-2xl" /><div className="flex items-center gap-2 justify-end w-full mt-1"><label className="flex items-center gap-1 cursor-pointer group"><input type="checkbox" checked={item.isEditingQty || false} onChange={(e) => toggleEditQty(idx, e.target.checked)} className="h-3 w-3 cursor-pointer" /><span className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">Change Weight</span></label><span className="text-[11px] text-slate-700 uppercase font-bold tracking-wider">{item.uom || 'Kg'}</span></div></div></td>
                                                </tr>
                                            ))}</tbody>
                                        </table>
                                    ) : <div className="flex flex-col items-center justify-center p-12 text-gray-400"><div className="h-12 w-12 mb-2 opacity-20 text-4xl">○</div><p className="text-sm font-medium">No items scanned yet</p></div>}
                                </div>
                                {(() => {
                                    const totalRequired = (bomInfo?.bom_items || []).reduce((s, bi) => s + (bi.qty || 0), 0)
                                    const totalConsumed = scannedItems.reduce((s, it) => s + (it.qty || 0), 0)
                                    const devPct = totalRequired > 0 ? Math.abs(totalConsumed - totalRequired) / totalRequired * 100 : 0
                                    if (scannedItems.length === 0 || devPct <= 10) return null
                                    return (
                                        <InlineNotification
                                            kind="warning"
                                            title="Weight Deviation"
                                            subtitle={`Batching weight off by ${devPct.toFixed(1)}%: consumed ${totalConsumed.toFixed(3)} Kg vs required ${totalRequired.toFixed(3)} Kg (>10%). Verify the batch before completing.`}
                                            lowContrast
                                            className="m-4"
                                        />
                                    )
                                })()}
                            </div>
                            <div className="p-4 border-t-2 border-secondary bg-primary flex flex-col gap-4">
                                <div className="w-full flex justify-between items-center">
                                    <Button kind="ghost" onClick={handleReset} className="text-white font-bold hover:text-red-200 hover:bg-white/10 text-sm">Reset Process</Button>
                                    <div className="flex gap-3">
                                        {(currentStep === 'scanning' || currentStep === 'complete') && (
                                            <Button kind="tertiary" onClick={async () => {
                                                if (!showPreview) {
                                                    setShowPreview(true); setIsPreviewLoading(true);
                                                    try {
                                                        const context = generatePayload();
                                                        if (context) { const result = await fetchFinalPayload({ payload: context }); setFullPayload(result?.message || result); }
                                                    } catch (err) { } finally { setIsPreviewLoading(false); }
                                                } else { setShowPreview(false); setFullPayload(null); }
                                            }} size="lg" className="font-bold border-white/20 bg-slate-800/40 text-white" disabled={isPreviewLoading}>{isPreviewLoading ? 'GENERATING...' : 'PREVIEW PAYLOAD'}</Button>
                                        )}
                                        {currentStep === 'scanning' && (
                                            <Button kind="primary" onClick={handleMixingComplete} size="lg" className="px-8 bg-white text-primary hover:bg-white/90 font-semibold" disabled={!isBOMSatisfied()} renderIcon={CheckmarkFilled}>
                                                COMPLETE MIXING
                                            </Button>
                                        )}
                                        {currentStep === 'complete' && (
                                            <Button kind="primary" onClick={handleSubmit} size="lg" className="px-8 bg-green-600 hover:bg-green-700 font-bold" renderIcon={CheckmarkFilled}>
                                                SUBMIT TO ERP
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </Tile>
                    )}
                </div>
                <div className="lg:col-span-4 flex flex-col gap-4 overflow-hidden">
                    {currentStep === 'complete' && (
                        <div className="p-4 rounded-lg bg-completion text-white flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <Time size={20} className="text-completion-accent" />
                                <span className="text-sm font-bold uppercase tracking-wide">Total Duration</span>
                            </div>
                            <span className="text-2xl font-semibold text-completion-accent">{duration} min</span>
                        </div>
                    )}
                    <BOMPanel bomInfo={bomInfo} scannedItems={scannedItems} />
                </div>
                </div>
            </>

            <div style={{ display: 'none' }}>
                <div ref={labelRef}>
                    <PrintableLabel data={{
                        batch_no: primaryItem?.mix_barcode || currentReferenceID || Date.now().toString(),
                        mix_barcode: mixBarcode,
                        fg_item_batch_no: rawBalances.find((b: ImpactedBalance) => b.item_code === producedItem && b.batch_no && b.batch_expiry)?.batch_no ||
                                          rawBalances.find((b: ImpactedBalance) => b.item_code === producedItem && b.batch_no)?.batch_no || "",
                        item_code: producedItem,
                        item_name: bomInfo?.bom.item_name || '',
                        qty: parseFloat(producedQty),
                        uom: bomInfo?.bom.uom || 'Kg',
                        mix_center: workstation,
                        expiry_date: rawBalances.find((b: ImpactedBalance) => b.item_code === producedItem && b.batch_no && b.batch_expiry)?.batch_expiry ||
                                     rawBalances.find((b: ImpactedBalance) => b.item_code === producedItem && b.batch_no)?.batch_expiry || endDate,
                        barcode_image: barcodeImageUrl
                    }} />
                </div>
            </div>
        </ProcessScreen>
    )
}

interface PrintableLabelProps { data: { batch_no: string; mix_barcode?: string; fg_item_batch_no?: string; item_code: string; item_name: string; qty: number; uom: string; mix_center: string; expiry_date?: string; barcode_image?: string; } }

const PrintableLabel = ({ data }: PrintableLabelProps) => {
    return (
        <div className="w-[75mm] h-[75mm] bg-white text-black p-4 border-2 border-black flex flex-col justify-between overflow-hidden">
            <div className="border-b-2 border-black pb-1 flex justify-between items-center text-xs font-semibold tracking-tighter"><span>MASTER BATCH AGGREGATION</span><span>{format(new Date(), 'dd-MM-yyyy')}</span></div>
            <div className="flex flex-col items-center justify-center py-2 flex-1">
                {data.barcode_image ? <img src={data.barcode_image.startsWith('http') ? data.barcode_image : `${window.location.origin}${data.barcode_image}`} alt="Barcode" className="w-full h-auto object-contain max-h-[25mm]" /> : <div className="w-full border-2 border-black p-2 text-center text-xl font-semibold font-mono">{data.batch_no}</div>}
            </div>
            <div className="space-y-1 py-2 border-t-2 border-black">
                <div className="flex items-baseline leading-none"><span className="w-20 font-semibold text-xs uppercase tracking-tight">Mix Formula</span><span className="text-[11px] font-bold">: {data.item_code}</span></div>
                <div className="flex items-baseline leading-none"><span className="w-20 font-semibold text-xs uppercase tracking-tight">Mix Center</span><span className="text-xs font-bold truncate">: {data.mix_center}</span></div>
                <div className="flex items-center bg-gray-100 p-1 rounded"><span className="w-20 font-semibold text-[12px] uppercase tracking-tighter">Cum WT</span><span className="text-[18px] font-semibold">: {data.qty.toFixed(3)} <span className="text-xs">{data.uom}</span></span></div>
                <div className="flex items-baseline leading-none"><span className="w-20 font-semibold text-xs uppercase tracking-tight">Mix Barcode</span><span className="text-xs font-mono font-semibold">: {data.mix_barcode || data.batch_no}</span></div>
                <div className="flex justify-between items-end pt-2">
                    <div className="flex flex-col">
                        <span className="text-[7px] font-semibold tracking-widest text-gray-600">EXPIRY DATE</span>
                        <span className="text-xs font-semibold">{data.expiry_date ? (data.expiry_date.split(' ')[0].split('-').length === 3 && data.expiry_date.split(' ')[0].split('-')[0].length === 4 ? data.expiry_date.split(' ')[0].split('-').reverse().join('-') : data.expiry_date) : format(new Date(), 'dd-MM-yyyy')}</span>
                    </div>
                    <div className="flex flex-col text-right">
                        <span className="text-[7px] font-semibold tracking-widest text-gray-600">PRINTED AT</span>
                        <span className="text-xs font-semibold">{format(new Date(), 'HH:mm:ss')}</span>
                    </div>
                </div>
            </div>
            <div className="border-t border-black pt-1 text-center font-semibold text-xs uppercase tracking-[0.1em] bg-black text-white py-0.5">SHREE POLYMER PRODUCTS</div>
        </div>
    )
}
