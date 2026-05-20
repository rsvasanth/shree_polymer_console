import { useState, useEffect, useRef } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { BOMPanel } from '@/components/shared/BOMPanel'
import { Clock, User, Package, Weight, CheckCircle2, AlertCircle, AlertTriangle, Search, Circle, Database, Printer, Factory, FileText, Settings2 } from 'lucide-react'
import { format } from 'date-fns'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from "@/components/ui/dialog"
import { StockCacheTable } from '../shared/StockCacheTable' // For balance comparison

import { SearchableSelect } from '@/components/ui/searchable-select'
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
    const [currentReferenceID, setCurrentReferenceID] = useState<string>('')
    // Console-generated compound mix barcode (e.g. C_26C03X1)
    // Generated just before submission and sent to both Ops and Legacy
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

                // Set default workstation and operation
                const finalWorkstation = result.bom.workstation ||
                    getStepSetting('Workstation', 'default') ||
                    'Mixing Station'

                const finalOperation = result.bom.operation ||
                    getStepSetting('Operation', 'default') ||
                    'Final Batch Mixing'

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
            // Respect the manually selected start date/time as the posting time too
            setEndDate(startDate)
            setEndTime(startTime)
            setDuration(30)
        } else {
            // Normal flow: End time is "now"
            const completionDate = format(now, 'yyyy-MM-dd')
            const completionTime = format(now, 'HH:mm')
            setEndDate(completionDate)
            setEndTime(completionTime)

            // Recalculate duration based on actual start vs now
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
        setMixBarcode('')
    }

    const generatePayload = (overrideMixBarcode?: string) => {
        if (!bomInfo || !operator || !producedItem || !producedQty) return null
        const activeMixBarcode = overrideMixBarcode ?? mixBarcode
        const referenceID = currentReferenceID || Date.now().toString()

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

        // DEBUG: Log expiry date sources
        console.log('[DEBUG Print Label] rawBalances count:', rawBalances.length)
        rawBalances.forEach((b, i) => {
            console.log(`[DEBUG Print Label] Balance[${i}]: item=${b.item_code}, batch_no=${b.batch_no}, batch_expiry=${b.batch_expiry}, isTargetItem=${b.item_code === producedItem}`)
        })

        const targetBalance = rawBalances
            .filter((b: ImpactedBalance) => b.item_code === producedItem)
            .sort((a, b) => {
                const scoreA = (a.batch_no ? 2 : 0) + (a.batch_expiry ? 5 : 0) + (a.actual_qty > 0 ? 1 : 0);
                const scoreB = (b.batch_no ? 2 : 0) + (b.batch_expiry ? 5 : 0) + (b.actual_qty > 0 ? 1 : 0);
                return scoreB - scoreA;
            })[0]

        // DEBUG: Log fallback chain for expiry_date
        console.log('[DEBUG Print Label] targetBalance?.batch_expiry:', targetBalance?.batch_expiry)
        console.log('[DEBUG Print Label] endDate (fallback):', endDate)
        console.log('[DEBUG Print Label] Final expiry_date will be:', targetBalance?.batch_expiry || endDate)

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
            console.error('Failed to save or print label:', err)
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
            <div className="flex items-center justify-center h-full">
                <div className="flex flex-col items-center gap-4">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
                    <p className="text-muted-foreground">Loading production template...</p>
                </div>
            </div>
        )
    }

    if (!template) {
        return (
            <div className="p-6 text-center">
                <Alert className="mb-4 bg-red-50 border-l-4 border-red-600 shadow-lg font-bold">
                    <AlertCircle className="h-5 w-5 text-red-600" />
                    <AlertDescription className="text-red-900 ml-2">Failed to load process template for {processCode}</AlertDescription>
                </Alert>
                <Button onClick={onCancel} variant="outline">Back to Dashboard</Button>
            </div>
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

    return (
        <div className="h-full flex flex-col overflow-hidden relative">
            <Dialog open={showSuccessModal} onOpenChange={(open) => {
                if (!open) {
                    setShowSuccessModal(false)
                    onComplete?.(submissionResult)
                }
            }}>
                <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <div className="flex items-center gap-3 mb-2">
                            <div className={`h-10 w-10 rounded-full flex items-center justify-center ${submissionResult?.status?.toLowerCase() === 'failed' ? 'bg-orange-500/10' : 'bg-green-500/10'}`}>
                                {submissionResult?.status?.toLowerCase() === 'failed' ? <AlertCircle className="h-6 w-6 text-orange-600" /> : <CheckCircle2 className="h-6 w-6 text-green-600" />}
                            </div>
                            <div>
                                <DialogTitle className="text-xl font-bold">
                                    {submissionResult?.status === 'Success' ? 'Transaction Successful' :
                                        submissionResult?.status === 'Processing' ? 'Synchronizing Systems...' :
                                            submissionResult?.status === 'Partial Success' ? 'Partial Sync Success' : 'Transaction Failed'}
                                </DialogTitle>
                                <DialogDescription>Reference ID: <span className="font-mono font-bold text-primary">{submissionResult?.reference_id}</span></DialogDescription>
                            </div>
                        </div>
                    </DialogHeader>
                    <div className="space-y-6 py-4">
                        <div className="grid grid-cols-2 gap-4">
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-mini uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Produced</Label>
                                <div className="flex items-baseline gap-2">
                                    <span className="text-2xl font-black">{producedQty}</span>
                                    <span className="text-sm font-bold text-muted-foreground uppercase">{bomInfo?.bom.uom || 'Kg'}</span>
                                </div>
                                <div className="text-xs font-medium mt-1 truncate">{producedItem}</div>
                            </div>
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-mini uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Consumed</Label>
                                <div className="flex items-baseline gap-2">
                                    <span className="text-2xl font-black text-orange-600">{scannedItems.length}</span>
                                    <span className="text-sm font-bold text-muted-foreground uppercase">Items</span>
                                </div>
                                <div className="text-xs font-medium mt-1">Total Input: {scannedItems.reduce((sum, item) => sum + (item.qty || 0), 0).toFixed(3)} Kg</div>
                            </div>
                        </div>
                        <div className="space-y-3">
                            <Label className="text-mini font-black uppercase tracking-[0.2em] text-muted-foreground px-1 flex items-center gap-2"><Search className="h-3 w-3" />Orchestration Status</Label>
                            <div className="grid grid-cols-1 gap-2">
                                {(submissionResult?.results || []).map((res: SubmissionStepResult, idx: number) => (
                                    <div key={idx} className={`flex items-center justify-between p-4 rounded-2xl border-2 transition-all duration-500 ${res.status === 'Success' ? 'bg-green-500/5 border-green-500/10' : res.status === 'Processing' ? 'bg-orange-500/5 border-orange-500/20 animate-pulse' : res.status === 'Pending' ? 'bg-slate-500/5 border-slate-500/10' : 'bg-red-500/5 border-red-500/20'}`}>
                                        <div className="flex items-center gap-4">
                                            <div className={`h-10 w-10 rounded-xl flex items-center justify-center border shadow-sm ${res.status === 'Success' ? 'bg-green-500/10 border-green-500/20 text-green-600' : res.status === 'Processing' ? 'bg-orange-500/10 border-orange-500/20 text-orange-600' : res.status === 'Pending' ? 'bg-slate-500/10 border-slate-500/20 text-slate-400' : 'bg-red-500/10 border-red-500/20 text-red-600'}`}>{res.target === 'Legacy' ? <Database className="h-5 w-5" /> : <Package className="h-5 w-5" />}</div>
                                            <div>
                                                <div className="text-xs font-black uppercase tracking-tight italic">{res.target} System</div>
                                                <div className="text-mini text-muted-foreground font-black uppercase tracking-tighter opacity-60">{res.status === 'Processing' ? 'Synchronizing payload...' : res.status === 'Pending' ? 'Queued for delivery' : res.status === 'Success' ? 'Transaction persisted' : 'Post-back failed'}</div>
                                            </div>
                                        </div>
                                        <Badge variant="secondary" className={`font-black uppercase tracking-tighter text-tiny h-6 px-3 rounded-full border-0 ${res.status === 'Success' ? 'bg-green-500 text-white' : res.status === 'Processing' ? 'bg-orange-500 text-white animate-pulse' : res.status === 'Pending' ? 'bg-slate-500 text-white' : 'bg-red-500 text-white'}`}>{res.status}</Badge>
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div className="space-y-3">
                            <Label className="text-mini uppercase tracking-widest text-muted-foreground font-bold flex items-center gap-2"><Database className="h-3 w-3" />Updated Local Stock Balances</Label>
                            <div className="border rounded-xl overflow-hidden">
                                <table className="w-full text-xs">
                                    <thead className="bg-muted/50 border-b"><tr><th className="p-3 text-left font-bold uppercase tracking-tighter text-tiny">Item / Warehouse</th><th className="p-3 text-left font-bold uppercase tracking-tighter text-tiny">Batch</th><th className="p-3 text-right font-bold uppercase tracking-tighter text-tiny">New Balance</th></tr></thead>
                                    <tbody className="divide-y">
                                        {(submissionResult?.impacted_balances || []).map((balance: ImpactedBalance, idx: number) => (
                                            <tr key={idx} className="hover:bg-muted/30">
                                                <td className="p-3"><div className="font-bold">{balance.item_code}</div><div className="text-tiny text-muted-foreground opacity-70 uppercase">{balance.warehouse}</div></td>
                                                <td className="p-3"><div className="font-mono text-mini">{balance.batch_no || 'No Batch'}</div></td>
                                                <td className="p-3 text-right"><div className="font-black text-primary text-sm">{(balance.actual_qty || 0).toFixed(3)}</div><div className="text-tiny text-muted-foreground uppercase font-medium">{balance.stock_uom}</div></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                    <DialogFooter className="sm:justify-start gap-3">
                        <Button type="button" variant="outline" className="font-bold uppercase tracking-wide px-6 flex items-center gap-2" onClick={handlePrint} disabled={submissionResult?.status === 'Processing' || submissionResult?.status === 'Failed'}><Printer className="h-4 w-4" />Print Label</Button>
                        <Button type="button" className="bg-green-600 hover:bg-green-700 font-bold uppercase tracking-wide px-8" onClick={() => { setShowSuccessModal(false); onComplete?.(submissionResult); }}>Confirm & Continue</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {isSubmitting && (
                <div className="absolute inset-0 z-50 bg-background/80 backdrop-blur-md flex flex-col items-center justify-center animate-in fade-in duration-300">
                    <div className="flex flex-col items-center gap-6 p-8 rounded-2xl bg-card border shadow-2xl scale-in-95 animate-in">
                        <div className="relative"><div className="h-16 w-16 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div><Package className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-6 w-6 text-primary animate-pulse" /></div>
                        <div className="text-center space-y-2"><h3 className="text-lg font-bold tracking-tight">Syncing with ERP</h3><p className="text-sm text-muted-foreground max-w-[200px]">Creating documents and updating inventory...</p></div>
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

            {/* ─── Dark Header Strip (WP-style) ─── */}
            <div className="bg-slate-900 border-b border-slate-800 px-4 py-3 flex items-center justify-between gap-4 shadow-lg z-10">
                <div className="flex items-center gap-3">
                    <div className="bg-primary p-2 rounded-lg shadow-inner">
                        <Clock className="w-5 h-5 text-white" />
                    </div>
                    <div>
                        <h1 className="text-sm font-black leading-none text-white tracking-tight">FINAL BATCH MIXING</h1>
                        <p className="text-[10px] text-slate-400 mt-0.5 font-bold uppercase tracking-widest">Compound Prep — Factory Floor</p>
                    </div>
                </div>

                <div className="flex items-center gap-6">
                    <div className="flex items-center gap-2">
                        <Label className="text-[10px] font-black uppercase text-slate-400 tracking-tighter">Date</Label>
                        {isSystemManager || isAdministrator ? (
                            <Input
                                type="date"
                                value={startDate}
                                onChange={(e) => setStartDate(e.target.value)}
                                className="h-8 py-0 text-xs w-36 bg-slate-800 border-slate-700 text-white font-bold focus:ring-primary/50"
                            />
                        ) : (
                            <Badge variant="outline" className="h-8 px-3 text-xs font-bold bg-slate-800 text-white border-slate-700">
                                {format(new Date(`${startDate}T00:00:00`), 'dd-MM-yyyy')}
                            </Badge>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <Label className="text-[10px] font-black uppercase text-slate-400 tracking-tighter">Time</Label>
                        {isSystemManager || isAdministrator ? (
                            <Input
                                type="time"
                                value={startTime}
                                onChange={(e) => setStartTime(e.target.value)}
                                className="h-8 py-0 text-xs w-28 bg-slate-800 border-slate-700 text-white font-bold focus:ring-primary/50"
                            />
                        ) : (
                            <Badge variant="outline" className="h-8 px-3 text-xs font-bold bg-slate-800 text-white border-slate-700">
                                {startTime}
                            </Badge>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    {onCancel && (
                        <Button
                            size="sm"
                            variant="outline"
                            className="h-9 px-4 bg-transparent text-white border-slate-600 hover:bg-slate-800 hover:text-white"
                            onClick={onCancel}
                        >
                            Cancel
                        </Button>
                    )}
                </div>
            </div>

            {/* ─── Body Container ─── */}
            <div className="flex-1 flex flex-col p-4 gap-4 overflow-hidden min-h-0">

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                        <Label className="text-mini uppercase tracking-widest text-muted-foreground font-bold flex items-center gap-1">
                            <User className="h-3 w-3" /> Operator
                        </Label>
                        <SearchableSelect
                            placeholder="Select operator..."
                            options={employeesList.map((emp: any) => ({ value: emp.employee_id, label: `${emp.employee_name} (${emp.employee_id})` }))}
                            value={operator}
                            onChange={handleOperatorSelect}
                            disabled={currentStep !== 'initial'}
                            className="h-10"
                        />
                    </div>
                    <div className="space-y-1.5">
                        <Label className="text-mini uppercase tracking-widest text-muted-foreground font-bold flex items-center gap-1">
                            <Package className="h-3 w-3" /> Produced Item
                        </Label>
                        <SearchableSelect
                            id="produced-item-select"
                            placeholder="Select produced item..."
                            options={(Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message || []).map((i: any) => ({ value: i.name, label: `${i.item_name} (${i.name})` }))}
                            value={producedItem}
                            onChange={handleProducedItemSelect}
                            disabled={currentStep !== 'initial'}
                            className="h-10"
                        />
                    </div>
                </div>

                {error && <Alert className="py-2 px-4 bg-red-600 border-2 border-red-900 shadow-xl font-black animate-in zoom-in-95 duration-200"><AlertCircle className="h-5 w-5 text-white" /><AlertDescription className="text-sm text-white ml-2 uppercase tracking-wide">{error}</AlertDescription></Alert>}

                <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0 overflow-hidden">
                <div className="lg:col-span-8 flex flex-col gap-6 overflow-hidden">
                    {currentStep === 'initial' && !bomInfo && (
                        <Card className="flex-1 border-dashed flex flex-col items-center justify-center p-12 text-center opacity-60">
                            <div className="h-max p-4 rounded-full bg-muted mb-4"><Package className="h-12 w-12 text-muted-foreground" /></div>
                            <h3 className="text-xl font-semibold mb-2">Ready to Start Mixing?</h3>
                            <p className="max-w-[300px] text-sm text-muted-foreground">Select a produced item and operator to begin.</p>
                        </Card>
                    )}
                    {bomInfo && (
                        <Card className="flex-1 flex flex-col min-h-0 overflow-hidden py-0 gap-0">
                            <CardContent className="flex-1 overflow-hidden p-0 flex flex-col">
                                <div>
                                    <div className="px-4 py-2 bg-primary">
                                        <h3 className="text-sm font-black text-white uppercase tracking-widest">Material Scanning</h3>
                                    </div>
                                    <div className="px-4 py-3 border-b bg-muted/40">
                                        <div className="flex items-center gap-4">
                                            <div className="flex-1 relative">
                                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                                                <Input
                                                    placeholder={isScanning ? "Scanning..." : "Scan material barcode..."}
                                                    value={barcode}
                                                    onChange={(e) => setBarcode(e.target.value)}
                                                    onKeyDown={(e) => e.key === 'Enter' && handleBarcodeScan()}
                                                    autoFocus
                                                    disabled={isScanning}
                                                    className="h-11 pl-10 font-mono tracking-wide"
                                                />
                                            </div>
                                            <Button
                                                onClick={handleBarcodeScan}
                                                disabled={isScanning || !barcode}
                                                className="h-11 px-5 font-bold"
                                            >
                                                {isScanning ? "Adding..." : "Add Raw"}
                                            </Button>
                                            <Separator orientation="vertical" className="h-8" />
                                            <div className="flex flex-col">
                                                <Label className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider mb-1">Produced Qty</Label>
                                                <div className="flex items-center gap-1.5">
                                                    <Input
                                                        type="number"
                                                        step="0.001"
                                                        placeholder="0.000"
                                                        value={producedQty}
                                                        onChange={(e) => setProducedQty(e.target.value)}
                                                        className="h-9 w-24 text-right font-bold tabular-nums"
                                                    />
                                                    <span className="text-xs font-bold text-muted-foreground">Kg</span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                <div className="flex-1 overflow-y-auto">
                                    {scannedItems.length > 0 ? (
                                        <table className="w-full text-sm">
                                            <thead className="bg-muted/50 sticky top-0 backdrop-blur-sm"><tr className="border-b"><th className="p-4 text-left font-bold uppercase tracking-tighter text-mini">Material</th><th className="p-4 text-left font-bold uppercase tracking-tighter text-mini">Batch Info</th><th className="p-4 text-right font-bold uppercase tracking-tighter text-mini">Quantity</th></tr></thead>
                                            <tbody className="divide-y">{scannedItems.map((item, idx) => (
                                                <tr key={idx} className="hover:bg-muted/30 transition-colors">
                                                    <td className="p-4"><div className="font-bold text-lg text-slate-900">{item.item_code}</div><div className="text-sm text-slate-700 max-w-[300px] truncate">{item.item_name}</div></td>
                                                    <td className="p-4"><div className="font-mono text-base font-bold text-slate-800">{item.batch_no}</div></td>
                                                    <td className="p-4 text-right"><div className="flex flex-col items-end gap-1"><Input type="number" step="0.001" value={item.qty} onChange={(e) => updateScannedItemQty(idx, e.target.value)} disabled={!item.isEditingQty} className="h-10 w-32 text-right font-black text-2xl border-2 border-blue-500/30 focus:border-blue-700 bg-blue-50/50 text-blue-700 disabled:opacity-70 disabled:bg-slate-100 disabled:text-slate-600 disabled:border-slate-300" /><div className="flex items-center gap-2 justify-end w-full mt-1"><label className="flex items-center gap-1 cursor-pointer group"><input type="checkbox" checked={item.isEditingQty || false} onChange={(e) => toggleEditQty(idx, e.target.checked)} className="h-3 w-3 accent-blue-600 cursor-pointer" /><span className="text-[10px] text-slate-500 uppercase font-bold tracking-wider group-hover:text-blue-600">Change Weight</span></label><span className="text-[10px] text-slate-400">|</span><span className="text-[11px] text-slate-700 uppercase font-bold tracking-wider">{item.uom || 'Kg'}</span></div></div></td>
                                                </tr>
                                            ))}</tbody>
                                        </table>
                                    ) : (
                                        <div className="flex flex-col items-center justify-center p-12 text-muted-foreground/40">
                                            <Circle className="h-12 w-12 mb-2 opacity-20" />
                                            <p className="text-sm font-medium">No items scanned yet</p>
                                        </div>
                                    )}
                                </div>
                            </CardContent>
                            <CardFooter className="p-4 border-t-2 border-secondary bg-primary flex flex-col gap-4">
                                <div className="w-full flex justify-between items-center">
                                    <Button onClick={handleReset} variant="ghost" className="text-white font-bold hover:text-red-200 hover:bg-white/10 text-sm">Reset Process</Button>
                                    <div className="flex gap-3">
                                        {(currentStep === 'scanning' || currentStep === 'complete') && (
                                            <Button onClick={async () => {
                                                if (!showPreview) {
                                                    setShowPreview(true); setIsPreviewLoading(true);
                                                    try {
                                                        const context = generatePayload();
                                                        if (context) { const result = await fetchFinalPayload({ payload: context }); setFullPayload(result?.message || result); }
                                                    } catch (err) { console.error(err); } finally { setIsPreviewLoading(false); }
                                                } else { setShowPreview(false); setFullPayload(null); }
                                            }} variant="outline" size="lg" className="font-bold border-white/20 bg-slate-800/40 text-white hover:bg-slate-800/60" disabled={isPreviewLoading}>{isPreviewLoading ? 'GENERATING...' : 'PREVIEW PAYLOAD'}</Button>
                                        )}
                                        {currentStep === 'scanning' && <Button onClick={handleMixingComplete} size="lg" className="px-8 bg-white text-primary hover:bg-white/90 shadow-lg font-black" disabled={!isBOMSatisfied()}><CheckCircle2 className="mr-2 h-5 w-5" />COMPLETE MIXING</Button>}
                                        {currentStep === 'complete' && <Button onClick={handleSubmit} size="lg" className="px-8 bg-green-600 hover:bg-green-700 shadow-green-200 shadow-lg font-bold"><CheckCircle2 className="mr-2 h-5 w-5" />SUBMIT TO ERP</Button>}
                                    </div>
                                </div>
                            </CardFooter>
                        </Card>
                    )}
                </div>
                <div className="lg:col-span-4 flex flex-col gap-4 overflow-hidden">
                    {currentStep === 'complete' && <div className="p-4 rounded-lg bg-completion text-white shadow-lg flex items-center justify-between"><div className="flex items-center gap-2"><Clock className="h-5 w-5 text-completion-accent" /><span className="text-sm font-bold uppercase tracking-wide">Total Duration</span></div><span className="text-2xl font-black text-completion-accent">{duration} min</span></div>}
                    <BOMPanel bomInfo={bomInfo} scannedItems={scannedItems} />
                </div>
                </div>
            </div>

            {/* ─── Footer Status Strip ─── */}
            <div className="px-4 py-1.5 bg-card border-t flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-muted-foreground shrink-0">
                <div className="flex gap-4 items-center">
                    <Badge className={`text-[10px] font-black px-2 py-0 h-4 ${currentStep === 'complete' ? 'bg-emerald-600' : currentStep === 'scanning' ? 'bg-blue-600' : 'bg-slate-500'} text-white`}>
                        {currentStep === 'complete' ? 'Mixing Complete' : currentStep === 'scanning' ? 'Scanning' : 'Awaiting Setup'}
                    </Badge>
                    {operator && <span>Operator: {operator}</span>}
                    {producedItem && <span>Producing: {producedItem}</span>}
                    {scannedItems.length > 0 && <span>{scannedItems.length} Materials Scanned</span>}
                    {producedQty && <span>Yield: {producedQty} Kg</span>}
                </div>
                {(operator || producedItem || scannedItems.length > 0) && (
                    <button
                        type="button"
                        onClick={handleReset}
                        disabled={isSubmitting}
                        className="hover:text-foreground transition-colors disabled:opacity-50"
                    >
                        Reset Process
                    </button>
                )}
            </div>

            <div style={{ display: 'none' }}>
                <div ref={labelRef}>
                    <PrintableLabel data={{
                        batch_no: primaryItem?.mix_barcode || currentReferenceID || Date.now().toString(),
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
        </div>
    )
}

interface PrintableLabelProps { data: { batch_no: string; mix_barcode?: string; fg_item_batch_no?: string; item_code: string; item_name: string; qty: number; uom: string; mix_center: string; expiry_date?: string; barcode_image?: string; } }

const PrintableLabel = ({ data }: PrintableLabelProps) => {
    return (
        <div className="w-[75mm] h-[75mm] bg-white text-black p-4 border-2 border-black flex flex-col justify-between overflow-hidden">
            <div className="border-b-2 border-black pb-1 flex justify-between items-center text-mini font-black tracking-tighter"><span>COMPOUND AGGREGATION</span><span>{format(new Date(), 'dd-MM-yyyy')}</span></div>
            <div className="flex flex-col items-center justify-center py-2 flex-1">
                {data.barcode_image ? <img src={data.barcode_image.startsWith('http') ? data.barcode_image : `${window.location.origin}${data.barcode_image}`} alt="Barcode" className="w-full h-auto object-contain max-h-[25mm]" /> : <div className="w-full border-2 border-black p-2 text-center text-xl font-black font-mono">{data.batch_no}</div>}
            </div>
            <div className="space-y-1 py-2 border-t-2 border-black">
                <div className="flex items-baseline leading-none"><span className="w-20 font-black text-tiny uppercase tracking-tight">Mix Formula</span><span className="text-[11px] font-bold">: {data.item_code}</span></div>
                <div className="flex items-baseline leading-none"><span className="w-20 font-black text-tiny uppercase tracking-tight">Mix Center</span><span className="text-mini font-bold truncate">: {data.mix_center}</span></div>
                <div className="flex items-center bg-gray-100 p-1 rounded"><span className="w-20 font-black text-[12px] uppercase tracking-tighter">Cum WT</span><span className="text-[18px] font-black">: {data.qty.toFixed(3)} <span className="text-mini">{data.uom}</span></span></div>
                <div className="flex items-baseline leading-none"><span className="w-20 font-black text-tiny uppercase tracking-tight">Mix Barcode</span><span className="text-mini font-mono font-black">: {data.mix_barcode || data.batch_no}</span></div>
                <div className="flex justify-between items-end pt-2">
                    <div className="flex flex-col">
                        <span className="text-[7px] font-black tracking-widest text-gray-600">EXPIRY DATE</span>
                        <span className="text-tiny font-black">{data.expiry_date ? (data.expiry_date.split(' ')[0].split('-').length === 3 && data.expiry_date.split(' ')[0].split('-')[0].length === 4 ? data.expiry_date.split(' ')[0].split('-').reverse().join('-') : data.expiry_date) : format(new Date(), 'dd-MM-yyyy')}</span>
                    </div>
                    <div className="flex flex-col text-right">
                        <span className="text-[7px] font-black tracking-widest text-gray-600">PRINTED AT</span>
                        <span className="text-tiny font-black">{format(new Date(), 'HH:mm:ss')}</span>
                    </div>
                </div>
            </div>
            <div className="border-t border-black pt-1 text-center font-black text-mini uppercase tracking-[0.1em] bg-black text-white py-0.5">SHREE POLYMER PRODUCTS</div>
        </div>
    )
}
