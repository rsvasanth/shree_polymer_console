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
import { Calendar, Clock, User, Package, Weight, CheckCircle2, AlertCircle, AlertTriangle, Search, Circle, Database, Printer, Factory, FileText, Settings2 } from 'lucide-react'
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

import type { MixingProcessEntryProps } from './types'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'
import { useUserInfo } from '@/hooks/useUserInfo'

interface BOMInfo {
    bom: {
        name: string
        item: string
        item_name: string
    }
    bom_items: Array<{
        item_code: string
        item_name: string
        qty: number
        uom: string
        available_qty?: number
    }>
}

export function MixingProcessEntry({ processCode, onComplete, onCancel }: MixingProcessEntryProps) {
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
    const [submissionResult, setSubmissionResult] = useState<any>(null)
    const [isScanning, setIsScanning] = useState<boolean>(false)
    const [currentReferenceID, setCurrentReferenceID] = useState<string>('')
    // Console-generated compound mix barcode (e.g. C_26C03X1)
    // Generated just before submission and sent to both Ops and Legacy
    const [mixBarcode, setMixBarcode] = useState<string>('')
    const [barcodeImageUrl, setBarcodeImageUrl] = useState<string>('')

    // Derive primaryItem at component scope so it's accessible in JSX render (e.g. PrintableLabel).
    // Same logic as buildPayload — check for a marked primary step, fallback to Master Batch Mixing.
    const primaryStep = template?.steps?.find((s: any) => s.is_primary_input)
    const primaryItem = (primaryStep || operation === 'Master Batch Mixing')
        ? (scannedItems[0] ?? null)
        : null

    // Fetch available items for selection
    const allowedItemGroups = getStepValidations('Produced Item')?.item_groups || ['Master Batch', 'Compound']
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

    // Fetch Process Config for default workstation/operation
    const { data: processConfig } = useFrappeGetCall<any>(
        'shree_polymer_console.shree_polymer_console.api.get_process_config',
        {
            process_template: processCode
        }
    )

    // Derived values for the summary/label after submission
    const nativeFgBatch = submissionResult?.impacted_balances?.find(
        (b: any) => b.item_code === producedItem && b.batch_no
    )?.batch_no || ""

    const finalMixBarcode = submissionResult?.generated_barcodes?.find(
        (gb: any) => gb.item_code === producedItem
    )?.mix_barcode || mixBarcode

    // Dynamic target warehouse based on process type
    const itemsListForGroup = Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message
    const selectedItemData = Array.isArray(itemsListForGroup) ? itemsListForGroup.find((i: any) => i.name === producedItem) : null
    const producedItemGroup = selectedItemData?.item_group || ''
    
    const isMasterBatch = operation === 'Master Batch Mixing' || producedItemGroup === 'Master Batch'
    
    // Ops Warehouses
    const opsTargetWarehouse = (isMasterBatch 
        ? template?.master_batch_target_warehouse 
        : template?.final_batch_target_warehouse) || template?.target_warehouse || 'Compound Inspection - SPP INDIA'
    
    const opsSourceWarehouse = template?.ops_default_source_warehouse || template?.source_warehouse || ""
    const opsWipWarehouse = template?.ops_wip_warehouse || template?.wip_warehouse || ""

    // Legacy Warehouses (Defaults from template)
    const legacyTargetWarehouse = template?.target_warehouse || 'U3-Store - SPP INDIA'
    const legacySourceWarehouse = template?.source_warehouse || ""
    const legacyWipWarehouse = template?.wip_warehouse || ""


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

    // Generate compound mix barcode (Console-owned, same algorithm as Legacy get_spp_batch_date)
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

    // Handle operator selection
    const handleOperatorSelect = (employeeId: string) => {
        setOperator(employeeId)
        const emp = employeesList.find((e: any) => e.employee_id === employeeId)
        if (emp) {
            setOperatorName(emp.employee_name)
            // Auto-focus the produced item selection after operator is selected
            setTimeout(() => {
                const producedItemSelect = document.getElementById('produced-item-select')
                if (producedItemSelect) {
                    producedItemSelect.focus()
                    // If it's a SearchableSelect (Button), clicking it might be better to open the dropdown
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

                // Set default workstation and operation (Prioritize BOM -> Template Default -> Config Fallback)
                const finalWorkstation = result.bom.workstation ||
                    getStepSetting('Workstation', 'default') ||
                    processConfig?.workstation_mappings?.[0]?.workstation ||
                    'Mixing Station'

                const finalOperation = result.bom.operation ||
                    getStepSetting('Operation', 'default') ||
                    processConfig?.workstation_mappings?.[0]?.operation ||
                    'Mixing'

                setWorkstation(finalWorkstation)
                setOperation(finalOperation)

                setCurrentStep('scanning')
                setCurrentReferenceID(Date.now().toString()) // Initialize reference ID once
                setError('')
            } else {
                setError(result?.message || 'Failed to fetch BOM')
            }
        } catch (err: any) {
            setError(err.message || String(err))
        }
    }

    // Handle barcode scan
    // Handle individual item quantity updates and auto-sync production total
    const updateScannedItemQty = (index: number, newQty: string) => {
        const val = parseFloat(newQty) || 0
        const item = scannedItems[index]

        // Validation: Prevent over-consumption
        if (val > (item.available_qty || 0)) {
            setError(`OVER-CONSUMPTION: Max available for batch ${item.batch_no} is ${(item.available_qty || 0).toFixed(3)}${item.uom || 'Kg'}.`)

            // Revert value in the UI state to available_qty
            const updatedItems = [...scannedItems]
            updatedItems[index].qty = item.available_qty
            setScannedItems(updatedItems)

            const total = updatedItems.reduce((sum, si) => sum + (si.qty || 0), 0)
            setProducedQty(total.toFixed(3))
            return
        }

        const updatedItems = [...scannedItems]
        updatedItems[index].qty = val
        setScannedItems(updatedItems)
        setError('')

        // Sync total produced quantity
        const total = updatedItems.reduce((sum, si) => sum + (si.qty || 0), 0)
        setProducedQty(total.toFixed(3))
    }

    const handleBarcodeScan = async () => {
        if (!barcode || !bomInfo || isScanning) return
        setIsScanning(true)
        const scannedBarcode = barcode
        setBarcode('')

        // 1. Check for duplicate scan in the current session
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

                // 2. BOM Fulfillment check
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

                // Transform stock data to include qty field (copy from available_qty)
                const scannedItem = {
                    ...stockItem,
                    qty: stockItem.available_qty || 0
                }

                setScannedItems(prev => [...prev, scannedItem])
                setError('')

                // Auto-calculate produced qty as sum of scanned items
                const totalQty = [...scannedItems, scannedItem].reduce((sum, item) => sum + (item.qty || 0), 0)
                setProducedQty(totalQty.toFixed(3))
            } else {
                setError(result?.message || 'Invalid barcode')
            }
        } catch (err: any) {
            setError(err.message || String(err))
        } finally {
            setIsScanning(false)
        }
    }

    // Helper to check if all required BOM items are present in scanned list
    const isBOMSatisfied = () => {
        if (!bomInfo?.bom_items) return false;
        return bomInfo.bom_items.every(requiredItem =>
            scannedItems.some(scanned => scanned.item_code === requiredItem.item_code)
        );
    };

    // Handle "Mixing Complete" trigger
    const handleMixingComplete = () => {
        // Final guard: Ensure all required items are present
        if (!isBOMSatisfied()) {
            const missingItems = bomInfo?.bom_items
                .filter(req => !scannedItems.some(scanned => scanned.item_code === req.item_code))
                .map(req => req.item_code)
                .join(', ');
            setError(`MANDATORY ITEMS MISSING: Please scan ${missingItems} before completing.`);
            return;
        }

        // Validate date/time before proceeding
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

        // For back-dated entries by System Manager, if the date is in the past, 
        // we should not use 'new Date()' (Now) for the end date/time
        const isBackDated = start < new Date(now.getTime() - 1000 * 60 * 60) // more than 1 hour ago
        
        if (isBackDated && (isSystemManager || isAdministrator)) {
            // Use the same date as start
            setEndDate(startDate)
            setEndTime(startTime)
            setDuration(30) // Default 30 mins for back-dated entries or custom calculation
        } else {
            setEndDate(format(now, 'yyyy-MM-dd'))
            setEndTime(format(now, 'HH:mm'))
            const durationMins = Math.round((now.getTime() - start.getTime()) / (1000 * 60))
            setDuration(durationMins)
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

        // Use persisted ID if available, otherwise generate (though it should be set by now)
        const referenceID = currentReferenceID || Date.now().toString()

        // Identify primary input for batch/barcode inheritance
        // Logic: 
        // 1. Check if any step is explicitly marked as 'is_primary_input'
        // 2. Fallback: If operation is "Master Batch Mixing", use the first scanned item
        const primaryStep = template?.steps?.find(s => s.is_primary_input);

        let primaryItem = null;
        if (primaryStep) {
            // For now, since we have a single scanning area, we assume the first item is primary if a primary step exists
            primaryItem = scannedItems[0];
        } else if (operation === "Master Batch Mixing") {
            primaryItem = scannedItems[0];
        }

        // Determine item group from available items list
        const itemsList = Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message
        const selectedItemData = Array.isArray(itemsList) ? itemsList.find((i: any) => i.name === producedItem) : null
        const itemGroup = selectedItemData?.item_group || ''

        return {
            reference_id: referenceID,
            metadata: {
                process_type: template?.template_name || "Mixing",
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
                    batch_no: item.batch_no,              // Native batch tracking for Legacy
                    spp_batch_number: item.spp_batch_no, // Custom batch tracking
                    mix_barcode: item.mix_barcode || item.barcode, // Use new mix_barcode field, fallback to old barcode
                    s_warehouse: item.warehouse,
                    is_finished_item: 0
                })),
                items: [
                    // Consumption Items (Raw Materials)
                    ...scannedItems.map(item => ({
                        item_code: item.item_code,
                        qty: item.qty,
                        batch_no: item.batch_no,              // Native batch tracking for Legacy
                        spp_batch_number: item.spp_batch_no, // Custom batch tracking
                        mix_barcode: item.mix_barcode,
                        s_warehouse: item.warehouse,
                        is_finished_item: 0,
                        allow_zero_valuation_rate: 1
                    })),
                    // Finished Good Item (Produced)
                    {
                        item_code: producedItem,
                        qty: parseFloat(producedQty),
                        t_warehouse: opsTargetWarehouse,
                        is_finished_item: 1,
                        // Console-generated compound barcode — same barcode sent to Legacy via bridge_mix_barcode
                        spp_batch_number: activeMixBarcode || (primaryItem ? primaryItem.spp_batch_no : undefined),
                        mix_barcode: activeMixBarcode || (primaryItem ? primaryItem.mix_barcode : undefined),
                        barcode_attach: activeMixBarcode || (primaryItem ? primaryItem.mix_barcode : undefined),
                        barcode_text: activeMixBarcode,
                        allow_zero_valuation_rate: 1
                    }
                ]
            },
            // Top-level mix_barcode so Legacy Bridge mapping picks it up for bridge_mix_barcode field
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

        // Open window immediately to avoid popup blockers
        const printWindow = window.open('', '_blank', 'width=800,height=900,toolbar=0,scrollbars=0,status=0')
        if (!printWindow) {
            alert("Popup blocked! Please allow popups for this site to print labels.")
            return
        }
        printWindow.document.write('<html><head><title>Preparing Label...</title></head><body style="display:flex;justify-content:center;align-items:center;height:100vh;font-family:sans-serif;"><h3>Generating Label...</h3></body></html>');

        const labelData = {
            reference_id: submissionResult.reference_id,
            // Use ERP Batch if available, fallback to primary item barcode (Master Batch), then Ref ID
            batch_no: nativeFgBatch || primaryItem?.mix_barcode || currentReferenceID || Date.now().toString(),
            mix_barcode: finalMixBarcode,
            fg_item_batch_no: nativeFgBatch,
            item_code: producedItem,
            item_name: bomInfo?.bom.item_name,
            qty: parseFloat(producedQty),
            uom: bomInfo?.bom.uom || 'Kg',
            warehouse: opsTargetWarehouse,
            expiry_date: endDate,
            operator: operator,
            mix_formula: bomInfo?.bom.name,
            mix_center: workstation,
        }

        try {
            // Fetch/Create via API
            const result = await saveMixingLabel({ label_data: JSON.stringify(labelData) })
            const saveResult = result?.message || result

            if (saveResult?.status === 'Success' && saveResult.barcode_image) {
                setBarcodeImageUrl(saveResult.barcode_image)
                // Small defer to ensure components re-renders with the new barcode URL
                // before we capture its innerHTML for printing.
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

    // Handle final submission with Live Feedback
    const handleSubmit = async () => {
        setIsSubmitting(true)
        setError('')


        try {
            // 0. Generate the compound mix barcode before building payload
            // This barcode is the Console-owned equivalent of Legacy's get_spp_batch_date().
            // It will be embedded in the payload as mix_barcode (Ops) and bridge_mix_barcode (Legacy DCR).
            let generatedBarcode = mixBarcode
            if (!generatedBarcode) {
                // Determine item group to skip generation for Master Batches
                const itemsList = Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message
                const selectedItemData = Array.isArray(itemsList) ? itemsList.find((i: any) => i.name === producedItem) : null
                const itemGroup = selectedItemData?.item_group || ''

                if (itemGroup === "Master Batch" && scannedItems.length > 0) {
                    const primary = scannedItems[0]
                    generatedBarcode = primary.mix_barcode || primary.barcode || primary.spp_batch_no || ""
                    setMixBarcode(generatedBarcode)
                } else {
                    const barcodeResult = await generateCompoundMixBarcode({})
                    const barcodeData = barcodeResult?.message || barcodeResult
                    if (barcodeData?.status === 'Success' && barcodeData.mix_barcode) {
                        generatedBarcode = barcodeData.mix_barcode
                        setMixBarcode(generatedBarcode)
                    } else {
                        throw new Error(barcodeData?.message || 'Failed to generate compound mix barcode')
                    }
                }
            }

            // 1. Initialize Submission (Creates 'Pending' logs)
            // IMPORTANT: pass generatedBarcode directly to avoid React state async delay
            const payload = generatePayload(generatedBarcode)
            if (!payload) {
                throw new Error('Failed to build payload — please ensure all fields are filled')
            }
            const initApiResult = await initializeSubmission({ payload })
            const initResult = initApiResult?.message || initApiResult

            if (initResult?.status !== 'Success') {
                throw new Error(initResult?.message || 'Failed to initialize submission')
            }

            const { target_logs, reference_id } = initResult
            const individualResults: any[] = []

            // Initial state for overlay (handled via submissionResult update)
            setSubmissionResult({
                status: 'Processing',
                reference_id,
                results: target_logs.map((tl: any) => ({ target: tl.target, status: 'Pending' }))
            })
            setShowSuccessModal(true) // Show the modal immediately as an overlay

            // 2. Execute steps concurrently for real-time feedback
            const submissionPromises = target_logs.map(async (logInfo: any) => {
                try {
                    // Update specific target to 'Processing' status in UI
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) =>
                            r.target === logInfo.target ? { ...r, status: 'Processing' } : r
                        )
                    }))

                    const stepApiResult = await executeSubmissionStep({
                        log_name: logInfo.log_name,
                        target_info: logInfo
                    })
                    const stepResult = stepApiResult?.message || stepApiResult

                    const individualResult = {
                        target: logInfo.target,
                        status: stepResult.status,
                        result: stepResult.result
                    }

                    // Update UI with final status for this target immediately
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) =>
                            r.target === logInfo.target ? { ...r, status: individualResult.status } : r
                        )
                    }))

                    return individualResult

                } catch (stepErr: any) {
                    console.error(`Submission step failed for ${logInfo.target}:`, stepErr)
                    const errorResult = {
                        target: logInfo.target,
                        status: 'Failed',
                        result: { message: { status: 'Failed', message: stepErr.message || String(stepErr) } }
                    }

                    // Update UI with failed status immediately
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) =>
                            r.target === logInfo.target ? { ...r, status: 'Failed' } : r
                        )
                    }))

                    return errorResult
                }
            })

            // Wait for all concurrent submissions to finish
            const finalResults = await Promise.all(submissionPromises)

            // 3. Finalize Status
            const finalStatus = finalResults.every(r => r.status === 'Success') ? 'Success' :
                finalResults.some(r => r.status === 'Success') ? 'Partial Success' : 'Failed'

            setSubmissionResult((prev: any) => ({
                ...prev,
                status: finalStatus,
                results: finalResults,
                impacted_balances: finalResults.find(r => r.target === 'Ops' || r.target === 'Legacy')?.result?.impacted_balances || []
            }))

        } catch (err: any) {
            setError(err.message || String(err))
            setIsSubmitting(false)
            setShowSuccessModal(false) // Hide if initialization fails completely
        } finally {
            setIsSubmitting(false)
        }
    }

    if (isLoading) {
        return (
            <div className="flex items-center justify-center h-full">
                <div className="flex flex-col items-center gap-4">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
                    <p className="text-muted-foreground">Loading process template...</p>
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

    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative">
            {/* Success Summary Modal */}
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
                                {submissionResult?.status?.toLowerCase() === 'failed' ? (
                                    <AlertCircle className="h-6 w-6 text-orange-600" />
                                ) : (
                                    <CheckCircle2 className="h-6 w-6 text-green-600" />
                                )}
                            </div>
                            <div>
                                <DialogTitle className="text-xl font-bold">
                                    {submissionResult?.status === 'Success' ? 'Transaction Successful' :
                                        submissionResult?.status === 'Processing' ? 'Synchronizing Systems...' :
                                            submissionResult?.status === 'Partial Success' ? 'Partial Sync Success' : 'Transaction Failed'}
                                </DialogTitle>
                                <DialogDescription>
                                    Reference ID: <span className="font-mono font-bold text-primary">{submissionResult?.reference_id}</span>
                                </DialogDescription>
                            </div>
                        </div>
                    </DialogHeader>

                    <div className="space-y-6 py-4">
                        {/* Summary Grid */}
                        <div className="grid grid-cols-2 gap-4">
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Produced</Label>
                                <div className="flex items-baseline gap-2">
                                    <span className="text-2xl font-black">{producedQty}</span>
                                    <span className="text-sm font-bold text-muted-foreground uppercase">{bomInfo?.bom.uom || 'Kg'}</span>
                                </div>
                                <div className="text-xs font-medium mt-1 truncate">{producedItem}</div>
                            </div>
                            <div className="p-4 rounded-xl bg-muted/30 border">
                                <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold mb-1 block">Consumed</Label>
                                <div className="flex items-baseline gap-2">
                                    <span className="text-2xl font-black text-orange-600">{scannedItems.length}</span>
                                    <span className="text-sm font-bold text-muted-foreground uppercase">Items</span>
                                </div>
                                <div className="text-xs font-medium mt-1">Total Input: {scannedItems.reduce((sum, item) => sum + (item.qty || 0), 0).toFixed(3)} Kg</div>
                            </div>
                        </div>

                        {/* System Status Breakdown */}
                        <div className="space-y-3">
                            <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground px-1 flex items-center gap-2">
                                <Search className="h-3 w-3" />
                                Orchestration Status
                            </Label>
                            <div className="grid grid-cols-1 gap-2">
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
                                                {res.target === 'Legacy' ? <Database className="h-5 w-5" /> :
                                                    <Package className="h-5 w-5" />}
                                            </div>
                                            <div>
                                                <div className="text-xs font-black uppercase tracking-tight italic">{res.target} System</div>
                                                <div className="text-[10px] text-muted-foreground font-black uppercase tracking-tighter opacity-60">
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

                        {/* Live Stock Balances */}
                        <div className="space-y-3">
                            <Label className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold flex items-center gap-2">
                                <Database className="h-3 w-3" />
                                Updated Local Stock Balances
                            </Label>
                            <div className="border rounded-xl overflow-hidden">
                                <table className="w-full text-xs">
                                    <thead className="bg-muted/50 border-b">
                                        <tr>
                                            <th className="p-3 text-left font-bold uppercase tracking-tighter text-[9px]">Item / Warehouse</th>
                                            <th className="p-3 text-left font-bold uppercase tracking-tighter text-[9px]">Batch</th>
                                            <th className="p-3 text-right font-bold uppercase tracking-tighter text-[9px]">New Balance</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {(submissionResult?.impacted_balances || []).map((balance: any, idx: number) => (
                                            <tr key={idx} className="hover:bg-muted/30">
                                                <td className="p-3">
                                                    <div className="font-bold">{balance.item_code}</div>
                                                    <div className="text-[9px] text-muted-foreground opacity-70 uppercase">{balance.warehouse}</div>
                                                </td>
                                                <td className="p-3">
                                                    <div className="font-mono text-[10px]">{balance.batch_no || 'No Batch'}</div>
                                                </td>
                                                <td className="p-3 text-right">
                                                    <div className="font-black text-primary text-sm">{(balance.actual_qty || 0).toFixed(3)}</div>
                                                    <div className="text-[9px] text-muted-foreground uppercase font-medium">{balance.stock_uom}</div>
                                                </td>
                                            </tr>
                                        ))}
                                        {(!submissionResult?.impacted_balances || submissionResult.impacted_balances.length === 0) && (
                                            <tr>
                                                <td colSpan={3} className="p-8 text-center text-muted-foreground italic">
                                                    No direct balance updates reported. Check Sync Logs for details.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                            {/* Warnings Section */}
                            {submissionResult?.warnings && submissionResult.warnings.length > 0 && (
                                <div className="space-y-2">
                                    <Label className="text-[10px] uppercase tracking-widest text-orange-600 font-bold flex items-center gap-2">
                                        <AlertTriangle className="h-3 w-3" />
                                        ERP Warnings / Critical Alerts
                                    </Label>
                                    <div className="space-y-1">
                                        {submissionResult.warnings.map((warn: string, i: number) => (
                                            <Alert key={i} variant="outline" className="py-2 bg-orange-50 border-orange-200">
                                                <AlertDescription className="text-xs text-orange-800 leading-tight">
                                                    {warn}
                                                </AlertDescription>
                                            </Alert>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Error Message (if partial success) */}
                            {submissionResult?.status?.toLowerCase() === 'failed' && submissionResult?.message && (
                                <div className="p-3 rounded-lg bg-destructive/5 border border-destructive/20">
                                    <Label className="text-[9px] uppercase font-bold text-destructive mb-1 block">Termination Error</Label>
                                    <div className="text-xs text-destructive/90 italic line-clamp-2">{submissionResult.message}</div>
                                </div>
                            )}
                        </div>
                    </div>

                    <DialogFooter className="sm:justify-start gap-3">
                        <Button
                            type="button"
                            variant="outline"
                            className="font-bold uppercase tracking-wide px-6 flex items-center gap-2"
                            onClick={handlePrint}
                            disabled={submissionResult?.status === 'Processing' || submissionResult?.status === 'Failed'}
                        >
                            <Printer className="h-4 w-4" />
                            Print Label
                        </Button>
                        <Button
                            type="button"
                            className="bg-green-600 hover:bg-green-700 font-bold uppercase tracking-wide px-8"
                            onClick={() => {
                                setShowSuccessModal(false)
                                onComplete?.(submissionResult)
                            }}
                        >
                            Confirm & Continue
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Global Loading Overlay */}
            {isSubmitting && (
                <div className="absolute inset-0 z-50 bg-background/80 backdrop-blur-md flex flex-col items-center justify-center animate-in fade-in duration-300">
                    <div className="flex flex-col items-center gap-6 p-8 rounded-2xl bg-card border shadow-2xl scale-in-95 animate-in">
                        <div className="relative">
                            <div className="h-16 w-16 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div>
                            <Package className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-6 w-6 text-primary animate-pulse" />
                        </div>
                        <div className="text-center space-y-2">
                            <h3 className="text-lg font-bold tracking-tight">Syncing with ERP</h3>
                            <p className="text-sm text-muted-foreground max-w-[200px]">Creating documents and updating inventory...</p>
                        </div>
                    </div>
                </div>
            )}

            <header className="p-6 rounded-2xl bg-[#2b81b7] shadow-xl border-b-4 border-blue-900/30 space-y-6">
                {/* Row 1: Title + Info */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                        <div className="flex items-center gap-3">
                             <div className="p-3 bg-blue-600 rounded-xl shadow-lg shadow-blue-900/20">
                                <Clock className="h-6 w-6 text-white" />
                            </div>
                            <h2 className="text-2xl font-black uppercase tracking-tight text-white italic">Mixing Process</h2>
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest pl-14">
                            Compound Prep — Factory Floor
                        </div>
                    </div>
                    
                    <div className="flex items-center gap-3">
                        <div className="flex flex-col items-end gap-1">
                            <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                                <Calendar className="h-3 w-3" /> Production Date
                            </Label>
                            {isSystemManager || isAdministrator ? (
                                <Input
                                    type="date"
                                    value={startDate}
                                    onChange={(e) => setStartDate(e.target.value)}
                                    className="h-10 w-40 bg-slate-800 text-blue-400 border-slate-700 font-black text-xs rounded-lg focus:border-blue-500"
                                />
                            ) : (
                                <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg">
                                    {format(new Date(`${startDate}T00:00:00`), 'dd-MM-yyyy')}
                                </Badge>
                            )}
                        </div>
                        <div className="flex flex-col items-end gap-1">
                            <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                                <Clock className="h-3 w-3" /> Shift Time
                            </Label>
                            <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg">
                                {format(new Date(`${startDate}T${startTime}`), 'HH:mm')}
                            </Badge>
                        </div>
                    </div>
                </div>

                <Separator className="bg-slate-800" />

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                            <User className="h-3 w-3" /> Operator
                        </Label>
                        <SearchableSelect
                            placeholder="SELECT OPERATOR..."
                            options={employeesList.map((emp: any) => ({
                                value: emp.employee_id,
                                label: `${emp.employee_name} (${emp.employee_id})`
                            }))}
                            value={operator}
                            onChange={handleOperatorSelect}
                            disabled={currentStep !== 'initial'}
                            className="h-12 bg-slate-800 text-white font-bold border-slate-700 focus:border-blue-500 rounded-xl shadow-none placeholder:text-slate-500"
                        />
                    </div>
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                            <Package className="h-3 w-3" /> Produced Item
                        </Label>
                        <SearchableSelect
                            id="produced-item-select"
                            placeholder="SELECT PRODUCED ITEM..."
                            options={(Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message || []).map((i: any) => ({
                                value: i.name,
                                label: `${i.item_name} (${i.name})`
                            }))}
                            value={producedItem}
                            onChange={handleProducedItemSelect}
                            disabled={currentStep !== 'initial'}
                            className="h-12 bg-slate-800 text-white font-bold border-slate-700 focus:border-blue-500 rounded-xl shadow-none placeholder:text-slate-500"
                        />
                    </div>
                </div>

                {/* Row 3: Config & BOM */}
                <div className="grid grid-cols-12 gap-3 items-end bg-slate-800/50 p-3 rounded-xl border border-slate-700">
                    <div className="col-span-4 space-y-1.5">
                        <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                            <Factory className="h-3 w-3" /> Workstation
                        </Label>
                        <Input
                            value={workstation}
                            onChange={(e) => setWorkstation(e.target.value)}
                            className="h-9 bg-slate-800 border-slate-700 text-white placeholder:text-slate-500 text-xs font-bold rounded-lg focus:border-blue-500 transition-all"
                        />
                    </div>
                    <div className="col-span-4 space-y-1.5">
                        <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                            <Settings2 className="h-3 w-3" /> Operation
                        </Label>
                        <Input
                            value={operation}
                            onChange={(e) => setOperation(e.target.value)}
                            className="h-9 bg-slate-800 border-slate-700 text-white placeholder:text-slate-500 text-xs font-bold rounded-lg focus:border-blue-500 transition-all"
                        />
                    </div>
                    <div className="col-span-4 flex justify-end pb-0.5">
                        {bomInfo && (
                            <Badge className="h-9 bg-blue-600 text-white font-black border-0 shadow-lg shadow-blue-100 px-4 uppercase text-[10px] rounded-lg flex items-center gap-2">
                                <FileText className="h-3.5 w-3.5" /> BOM: {bomInfo.bom.name}
                            </Badge>
                        )}
                    </div>
                </div>
            </header>

            {error && (
                <Alert className="py-2 px-4 bg-red-600 border-2 border-red-900 shadow-2xl font-black animate-in zoom-in-95 duration-200">
                    <AlertCircle className="h-5 w-5 text-white" />
                    <AlertDescription className="text-sm text-white ml-2 uppercase tracking-wide">
                        {error}
                    </AlertDescription>
                </Alert>
            )}

            <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-0 overflow-hidden">
                {/* Main Scanning Area */}
                <div className="lg:col-span-8 flex flex-col gap-6 overflow-hidden">
                    {currentStep === 'initial' && !bomInfo && (
                        <Card className="flex-1 border-dashed flex flex-col items-center justify-center p-12 text-center opacity-60">
                            <div className="h-max p-4 rounded-full bg-muted mb-4">
                                <Package className="h-12 w-12 text-muted-foreground" />
                            </div>
                            <h3 className="text-xl font-semibold mb-2">Ready to Start Mixing?</h3>
                            <p className="max-w-[300px] text-sm text-muted-foreground">
                                Please select a produced item and verify the operator to begin scanning materials.
                            </p>
                        </Card>
                    )}

                    {bomInfo && (
                        <Card className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white border-2 border-slate-200 shadow-lg py-0 gap-0">
                            <CardContent className="flex-1 overflow-hidden p-0 flex flex-col">
                                {/* Combined Header + Barcode Input Area */}
                                <div className="p-0 border-b-2 border-slate-200">
                                    {/* Title Row - Brand Blue */}
                                    <div className="px-4 pt-2 pb-2 bg-primary border-b border-secondary">
                                        <h3 className="text-lg font-bold text-white uppercase tracking-tight">Material Scanning</h3>
                                        <p className="text-xs text-white uppercase tracking-widest font-bold">Scan raw labels to confirm consumption</p>
                                    </div>
                                    {/* Scanning Controls Row */}
                                    <div className="px-4 pt-3 pb-3 bg-slate-50">
                                        <div className="flex items-center gap-4">
                                            {/* Barcode Scanner Input */}
                                            <div className="flex-1 relative">
                                                <Label className="absolute left-4 top-1/2 -translate-y-1/2 flex items-center gap-2 text-slate-400 pointer-events-none">
                                                    <Search className="h-5 w-5" />
                                                </Label>
                                                <Input
                                                    placeholder={isScanning ? "SCANNING..." : "SCAN MATERIAL BARCODE..."}
                                                    value={barcode}
                                                    onChange={(e) => setBarcode(e.target.value)}
                                                    onKeyDown={(e) => e.key === 'Enter' && handleBarcodeScan()}
                                                    autoFocus
                                                    disabled={isScanning}
                                                    className="h-14 pl-12 text-xl font-mono tracking-widest bg-white border-2 border-slate-300 focus:border-blue-500 text-slate-800 disabled:bg-slate-100 disabled:opacity-50"
                                                />
                                            </div>
                                            {/* ADD RAW Button */}
                                            <Button
                                                onClick={handleBarcodeScan}
                                                disabled={isScanning || !barcode}
                                                className="h-14 px-6 font-bold bg-gray-500 hover:bg-gray-600 text-white disabled:bg-slate-300"
                                            >
                                                {isScanning ? (
                                                    <div className="flex items-center gap-2">
                                                        <div className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                        ADDING...
                                                    </div>
                                                ) : "ADD RAW"}
                                            </Button>
                                            {/* Divider */}
                                            <Separator orientation="vertical" className="h-10 bg-slate-300" />
                                            {/* Produced Qty */}
                                            <div className="text-center">
                                                <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider mb-1">Produced Qty</div>
                                                <div className="flex items-center gap-1">
                                                    <Input
                                                        type="number"
                                                        step="0.001"
                                                        placeholder="0.000"
                                                        value={producedQty}
                                                        onChange={(e) => setProducedQty(e.target.value)}
                                                        className="h-10 w-28 text-center font-bold text-lg border-2 border-blue-500 focus:border-blue-600 bg-white text-slate-800"
                                                    />
                                                    <span className="text-sm font-bold text-slate-600">Kg</span>
                                                </div>
                                            </div>
                                            {/* Satisfied Items */}
                                            <div className="text-center px-4 py-2 bg-white rounded-lg border-2 border-slate-200">
                                                <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider mb-1">Satisfied Items</div>
                                                <div className="text-xl font-black">
                                                    <span className="text-emerald-600">
                                                        {bomInfo.bom_items.filter(item => {
                                                            return scannedItems.some(s => s.item_code === item.item_code && (s.qty || 0) > 0);
                                                        }).length}
                                                    </span>
                                                    <span className="text-slate-400 mx-1">/</span>
                                                    <span className="text-slate-700">{bomInfo.bom_items.length}</span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* Scanned List */}
                                <div className="flex-1 overflow-y-auto">
                                    {scannedItems.length > 0 ? (
                                        <table className="w-full text-sm">
                                            <thead className="bg-muted/50 sticky top-0 backdrop-blur-sm">
                                                <tr className="border-b">
                                                    <th className="p-4 text-left font-bold uppercase tracking-tighter text-[10px]">Material</th>
                                                    <th className="p-4 text-left font-bold uppercase tracking-tighter text-[10px]">Batch Info</th>
                                                    <th className="p-4 text-left font-bold uppercase tracking-tighter text-[10px]">Barcode Info</th>
                                                    <th className="p-4 text-right font-bold uppercase tracking-tighter text-[10px]">Quantity</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y">
                                                {scannedItems.map((item, idx) => (
                                                    <tr key={idx} className="hover:bg-muted/30 transition-colors">
                                                        <td className="p-4">
                                                            <div className="font-bold text-lg text-slate-900">{item.item_code}</div>
                                                            <div className="text-sm text-slate-700 max-w-[300px] truncate">{item.item_name}</div>
                                                        </td>
                                                        <td className="p-4">
                                                            <div className="font-mono text-base font-bold text-slate-800">{item.batch_no}</div>
                                                        </td>
                                                        <td className="p-4">
                                                            <div className="text-xs text-slate-600 italic font-medium">{item.mix_barcode}</div>
                                                        </td>
                                                        <td className="p-4 text-right">
                                                            <div className="flex flex-col items-end gap-1">
                                                                <div className="flex items-center gap-1">
                                                                    <Input
                                                                        type="number"
                                                                        step="0.001"
                                                                        value={item.qty}
                                                                        onChange={(e) => updateScannedItemQty(idx, e.target.value)}
                                                                        className="h-10 w-32 text-right font-black text-2xl border-2 border-blue-500/30 focus:border-blue-700 bg-blue-50/50 text-blue-700"
                                                                    />
                                                                </div>
                                                                <div className="text-xs text-slate-700 uppercase font-bold tracking-wider">{item.uom || 'Kg'}</div>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    ) : (
                                        <div className="flex flex-col items-center justify-center p-12 text-muted-foreground/40">
                                            <Circle className="h-12 w-12 mb-2 opacity-20" />
                                            <p className="text-sm font-medium">No items scanned yet</p>
                                            {error && (
                                                <div className="p-3 bg-red-600 border-2 border-red-900 rounded-lg flex items-center gap-2 shadow-lg animate-pulse">
                                                    <AlertCircle className="h-4 w-4 text-white" />
                                                    <span className="text-xs font-black text-white uppercase">{error}</span>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </CardContent>
                            <CardFooter className="p-4 border-t-2 border-[#1a6699] bg-[#2184c7] flex flex-col gap-4">
                                {showPreview && (
                                    <div className="w-full bg-black/90 rounded-lg p-4 font-mono text-[10px] text-green-400 overflow-x-auto max-h-[300px]">
                                        <div className="flex justify-between items-center mb-2 border-b border-green-400/30 pb-1">
                                            <span className="font-bold">FINAL_TRANSACTION_PAYLOAD.JSON</span>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-6 text-[10px] text-green-400 hover:text-green-300 hover:bg-green-400/10"
                                                onClick={() => {
                                                    setShowPreview(false)
                                                    setFullPayload(null)
                                                }}
                                            >
                                                CLOSE
                                            </Button>
                                        </div>
                                        {isPreviewLoading ? (
                                            <div className="flex items-center gap-2 animate-pulse">
                                                <div className="h-2 w-2 bg-green-400 rounded-full"></div>
                                                <span>GENERATING FULL PAYLOAD...</span>
                                            </div>
                                        ) : (
                                            <pre>{JSON.stringify(fullPayload || generatePayload(), null, 2)}</pre>
                                        )}
                                    </div>
                                )}
                                <div className="w-full flex justify-between items-center">
                                    <Button onClick={handleReset} variant="ghost" className="text-white font-bold hover:text-red-200 hover:bg-white/10 text-sm">
                                        Reset Process
                                    </Button>
                                    <div className="flex gap-3">
                                        {(currentStep === 'scanning' || currentStep === 'complete') && (
                                            <Button
                                                onClick={async () => {
                                                    if (!showPreview) {
                                                        setShowPreview(true)
                                                        setIsPreviewLoading(true)
                                                        try {
                                                            const context = generatePayload()
                                                            if (context) {
                                                                const result = await fetchFinalPayload({ payload: context })
                                                                setFullPayload(result?.message || result)
                                                            }
                                                        } catch (err) {
                                                            console.error("Failed to fetch final payload", err)
                                                        } finally {
                                                            setIsPreviewLoading(false)
                                                        }
                                                    } else {
                                                        setShowPreview(false)
                                                        setFullPayload(null)
                                                    }
                                                }}
                                                variant="outline"
                                                size="lg"
                                                className="font-bold border-white/20 bg-slate-800/40 text-white hover:bg-slate-800/60 hover:text-white"
                                                disabled={isPreviewLoading}
                                            >
                                                <Search className="mr-2 h-4 w-4" />
                                                {isPreviewLoading ? 'GENERATING...' : 'PREVIEW PAYLOAD'}
                                            </Button>
                                        )}
                                        {currentStep === 'scanning' && (
                                            <Button
                                                onClick={handleMixingComplete}
                                                size="lg"
                                                className="px-8 bg-white text-[#2184c7] hover:bg-white/90 shadow-lg font-black disabled:opacity-50 disabled:bg-slate-100 disabled:text-slate-400"
                                                disabled={!isBOMSatisfied()}
                                            >
                                                <CheckCircle2 className="mr-2 h-5 w-5" />
                                                COMPLETE MIXING
                                            </Button>
                                        )}
                                        {currentStep === 'complete' && (
                                            <Button
                                                onClick={handleSubmit}
                                                size="lg"
                                                className="px-8 bg-green-600 hover:bg-green-700 shadow-green-200 shadow-lg font-bold"
                                            >
                                                <CheckCircle2 className="mr-2 h-5 w-5" />
                                                SUBMIT TO ERP
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            </CardFooter>
                        </Card>
                    )}
                </div>

                {/* Context Sidebar - BOM Panel First */}
                <div className="lg:col-span-4 flex flex-col gap-4 overflow-hidden">
                    {/* Duration Indicator (shown when complete) */}
                    {currentStep === 'complete' && (
                        <div className="p-4 rounded-lg bg-[#1e3a5f] text-white shadow-lg flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <Clock className="h-5 w-5 text-[#00a0b0]" />
                                <span className="text-sm font-bold uppercase tracking-wide">Total Duration</span>
                            </div>
                            <span className="text-2xl font-black text-[#00a0b0]">{duration} min</span>
                        </div>
                    )}

                    {/* BOM Panel - Now at top of sidebar */}
                    <BOMPanel bomInfo={bomInfo} scannedItems={scannedItems} />
                </div>
            </div>
            {/* Hidden Printing Container */}
            <div style={{ display: 'none' }}>
                <div ref={labelRef}>
                    <PrintableLabel
                        data={{
                            batch_no: primaryItem?.mix_barcode || currentReferenceID || Date.now().toString(),
                            mix_barcode: mixBarcode,
                            fg_item_batch_no: submissionResult?.impacted_balances?.find(
                                (b: any) => b.item_code === producedItem && b.batch_no
                            )?.batch_no || "",
                            item_code: producedItem,
                            item_name: bomInfo?.bom.item_name || '',
                            qty: parseFloat(producedQty),
                            uom: bomInfo?.bom.uom || 'Kg',
                            mix_formula: bomInfo?.bom.name || '',
                            mix_center: workstation,
                            expiry_date: endDate,
                            barcode_image: barcodeImageUrl
                        }}
                    />
                </div>
            </div>
        </div >
    )
}


interface PrintableLabelProps {
    data: {
        batch_no: string
        mix_barcode?: string
        fg_item_batch_no?: string
        item_code: string
        item_name: string
        qty: number
        uom: string
        mix_center: string
        expiry_date?: string
        barcode_image?: string
    }
}

const PrintableLabel = ({ data }: PrintableLabelProps) => {
    return (
        <div className="w-[75mm] h-[75mm] bg-white text-black p-4 border-2 border-black flex flex-col justify-between overflow-hidden">
            <div className="border-b-2 border-black pb-1 flex justify-between items-center text-[10px] font-black tracking-tighter">
                <span>COMPOUND AGGREGATION</span>
                <span>{format(new Date(), 'dd-MM-yyyy')}</span>
            </div>

            <div className="flex flex-col items-center justify-center py-2 flex-1">
                {data.barcode_image ? (
                    <div className="w-full space-y-1">
                        <img
                            src={data.barcode_image.startsWith('http') ? data.barcode_image : `${window.location.origin}${data.barcode_image}`}
                            alt="Barcode"
                            className="w-full h-auto object-contain max-h-[25mm]"
                            onError={(e) => {
                                const target = e.target as HTMLImageElement;
                                target.style.display = 'none';
                            }}
                        />
                    </div>
                ) : (
                    <div className="w-full border-2 border-black p-2 text-center space-y-2">
                        <div className="text-xl font-black tracking-widest font-mono">{data.batch_no}</div>
                        <div className="text-[10px] font-bold uppercase tracking-widest border-t border-black pt-1">
                            * {data.batch_no} *
                        </div>
                    </div>
                )}
            </div>

            <div className="space-y-1 py-2 border-t-2 border-black">
                <div className="flex items-baseline leading-none">
                    <span className="w-20 font-black text-[9px] uppercase tracking-tight">Mix Formula</span>
                    <span className="text-[11px] font-bold">: {data.item_code}</span>
                </div>
                <div className="flex items-baseline leading-none">
                    <span className="w-20 font-black text-[9px] uppercase tracking-tight">Mix Center</span>
                    <span className="text-[10px] font-bold truncate">: {data.mix_center}</span>
                </div>
                <div className="flex items-center bg-gray-100 p-1 rounded">
                    <span className="w-20 font-black text-[12px] uppercase tracking-tighter">Cum WT</span>
                    <span className="text-[18px] font-black">: {data.qty.toFixed(3)} <span className="text-[10px]">{data.uom}</span></span>
                </div>
                <div className="flex items-baseline leading-none">
                    <span className="w-20 font-black text-[9px] uppercase tracking-tight">Mix Barcode</span>
                    <span className="text-[10px] font-mono font-black">: {data.mix_barcode || data.batch_no}</span>
                </div>
                {data.fg_item_batch_no && (
                    <div className="flex items-baseline leading-none">
                        <span className="w-20 font-black text-[9px] uppercase tracking-tight">FG Batch</span>
                        <span className="text-[10px] font-mono font-black bg-yellow-100 px-1">: {data.fg_item_batch_no}</span>
                    </div>
                )}
                <div className="flex justify-between items-end mt-1">
                    <div className="flex flex-col">
                        <span className="text-[7px] uppercase font-black text-gray-500">Expiry Date</span>
                        <span className="text-[9px] font-bold">{data.expiry_date ? format(new Date(data.expiry_date), 'dd-MM-yyyy') : '-'}</span>
                    </div>
                    <div className="flex flex-col items-end">
                        <span className="text-[7px] uppercase font-black text-gray-400">Printed At</span>
                        <span className="text-[7px] font-bold">{format(new Date(), 'HH:mm:ss')}</span>
                    </div>
                </div>
            </div>

            <div className="border-t border-black pt-1 text-center font-black text-[10px] uppercase tracking-[0.1em] bg-black text-white py-0.5">
                SHREE POLYMER PRODUCTS
            </div>
        </div>
    )
}
