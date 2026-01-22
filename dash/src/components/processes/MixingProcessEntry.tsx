import { useState, useEffect } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { BOMPanel } from '@/components/shared/BOMPanel'
import { Calendar, Clock, User, Package, Weight, CheckCircle2, AlertCircle, Search } from 'lucide-react'
import { format } from 'date-fns'

import { SearchableSelect } from '@/components/ui/searchable-select'

import type { MixingProcessEntryProps } from './types'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'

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

    // Validate operator role
    const { call: validateOperator } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_operator_role'
    )

    // Fetch BOM
    const { call: fetchBOM } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.get_bom_for_produced_item'
    )

    // Validate barcode
    const { call: validateBarcode } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_rm_barcode'
    )

    // Submit process
    const { call: submitProcess } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.submit_mixing_process'
    )

    // Handle operator scan
    const handleOperatorScan = async () => {
        if (!operator) return
        try {
            const requiredRole = getStepValidations('Operator')?.required_role || 'Mixing Operator'
            const apiResult = await validateOperator({
                employee_id: operator,
                required_role: requiredRole
            })
            const result = apiResult?.message || apiResult

            if (result?.status === 'Success') {
                setOperatorName(result.employee_name)
                setError('')
            } else {
                setOperatorName('')
                setError(result?.message || `Employee ${operator} is not assigned as ${requiredRole}`)
            }
        } catch (err: any) {
            setError(err.message || String(err))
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

                // Set default workstation and operation from config or BOM
                const configWorkstation = processConfig?.workstation_mappings?.[0]?.workstation ||
                    getStepSetting('Workstation', 'default') ||
                    'Mixing Station'
                const configOperation = processConfig?.workstation_mappings?.[0]?.operation ||
                    getStepSetting('Operation', 'default') ||
                    'Mixing'

                setWorkstation(configWorkstation)
                setOperation(configOperation)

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
    const handleBarcodeScan = async () => {
        if (!barcode || !bomInfo) return

        try {
            const validations = getStepValidations('Scan Consumption Mix Barcode')
            const apiResult = await validateBarcode({
                barcode,
                bom_items: bomInfo.bom_items,
                validations: JSON.stringify(validations)
            })
            const result = apiResult?.message || apiResult

            if (result?.status === 'Success') {
                setScannedItems(prev => [...prev, result.stock])
                setBarcode('')
                setError('')

                // Auto-calculate produced qty as sum of scanned items
                const totalQty = [...scannedItems, result.stock].reduce((sum, item) => sum + (item.qty || 0), 0)
                setProducedQty(totalQty.toFixed(3))
            } else {
                setError(result?.message || 'Invalid barcode')
            }
        } catch (err: any) {
            setError(err.message || String(err))
        }
    }

    // Handle "Mixing Complete" trigger
    const handleMixingComplete = () => {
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

        if (start < minDate) {
            setError('Date can be -1 day or today only')
            return
        }

        setEndDate(format(now, 'yyyy-MM-dd'))
        setEndTime(format(now, 'HH:mm'))
        setCurrentStep('complete')

        // Calculate duration in minutes
        const durationMins = Math.round((now.getTime() - start.getTime()) / (1000 * 60))
        setDuration(durationMins)
    }

    // Handle final submission
    const handleSubmit = async () => {
        if (!bomInfo || !operator || !producedItem || !producedQty) {
            setError('Please complete all required fields')
            return
        }

        // Reference ID: timestamp in milliseconds as unique transaction reference
        const referenceID = Date.now().toString()

        const payload = {
            reference_id: referenceID,
            metadata: {
                process_type: template?.template_name || "Mixing",
                process_code: processCode,
                entry_role: getStepValidations('Operator')?.required_role || "Mixing Operator",
                produced_item: producedItem,
            },
            // Data structured for the 'ops' app processor
            work_order_data: {
                item_to_manufacture: producedItem,
                qty_to_manufacture: parseFloat(producedQty),
                bom_no: bomInfo.bom.name,
                planned_start_date: `${startDate} ${startTime}`,
                reference_id: referenceID, // Used as referenceID in WO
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
                    qty: item.qty, // This should be the actual scanned qty
                    batch_no: item.batch_no,
                    spp_batch_no: item.spp_batch_no,
                    barcode: item.barcode
                }))
            }
        }

        try {
            const result = await submitProcess({ payload })

            if (result?.status === 'Success') {
                onComplete?.(result)
            } else {
                setError(result?.message || 'Submission failed')
            }
        } catch (err: any) {
            setError(err.message || String(err))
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
                <Alert variant="destructive" className="mb-4">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>Failed to load process template for {processCode}</AlertDescription>
                </Alert>
                <Button onClick={onCancel} variant="outline">Back to Dashboard</Button>
            </div>
        )
    }

    return (
        <div className="h-full flex flex-col p-4 gap-4">
            {error && (
                <Alert variant="destructive" className="py-2">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription className="text-xs">
                        {typeof error === 'string' ? error : JSON.stringify(error)}
                    </AlertDescription>
                </Alert>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1">
                {/* Main Input Area */}
                <div className="lg:col-span-2 space-y-6">
                    {/* Date & Time */}
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-lg flex items-center gap-2">
                                <Calendar className="h-5 w-5" />
                                Date & Time
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="grid grid-cols-2 gap-4">
                            <div>
                                <Label>Date</Label>
                                <Input
                                    type="date"
                                    value={startDate}
                                    onChange={(e) => setStartDate(e.target.value)}
                                    // Constraint: today or yesterday only
                                    min={format(new Date(Date.now() - 86400000), 'yyyy-MM-dd')}
                                    max={format(new Date(), 'yyyy-MM-dd')}
                                    disabled={currentStep !== 'initial'}
                                />
                            </div>
                            <div>
                                <Label>Time</Label>
                                <Input
                                    type="time"
                                    value={startTime}
                                    onChange={(e) => setStartTime(e.target.value)}
                                    disabled={currentStep !== 'initial'}
                                />
                            </div>
                            {currentStep === 'complete' && (
                                <>
                                    <div>
                                        <Label>End Date</Label>
                                        <Input type="date" value={endDate} disabled />
                                    </div>
                                    <div>
                                        <Label>End Time</Label>
                                        <Input type="time" value={endTime} disabled />
                                    </div>
                                    <div className="col-span-2">
                                        <Label>Duration</Label>
                                        <div className="flex items-center gap-2 p-3 bg-muted rounded-md">
                                            <Clock className="h-4 w-4" />
                                            <span className="font-medium">{duration} minutes</span>
                                        </div>
                                    </div>
                                </>
                            )}
                        </CardContent>
                    </Card>

                    {/* Operator */}
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-lg flex items-center gap-2">
                                <User className="h-5 w-5" />
                                Operator
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="flex gap-2">
                                <Input
                                    placeholder="Scan or enter Employee ID"
                                    value={operator}
                                    onChange={(e) => setOperator(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && handleOperatorScan()}
                                />
                                <Button onClick={handleOperatorScan}>Verify</Button>
                            </div>
                            {operatorName && (
                                <div className="flex items-center gap-2 text-sm text-green-600">
                                    <CheckCircle2 className="h-4 w-4" />
                                    {operatorName}
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    {/* Produced Item */}
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-lg flex items-center gap-2">
                                <Package className="h-5 w-5" />
                                Produced Item
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <SearchableSelect
                                label="Select Produced Item"
                                placeholder="Search by name or code..."
                                options={(() => {
                                    const items = Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message;
                                    return Array.isArray(items) ? items.map((item: any) => ({
                                        value: item.name,
                                        label: `${item.item_name} (${item.item_code})`
                                    })) : [];
                                })()}
                                value={producedItem}
                                onChange={handleProducedItemSelect}
                                disabled={currentStep !== 'initial'}
                            />
                        </CardContent>
                    </Card>

                    {/* Workstation & Operation */}
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-lg">Process Details</CardTitle>
                        </CardHeader>
                        <CardContent className="grid grid-cols-2 gap-4">
                            <div className="space-y-1">
                                <label className="text-xs font-medium text-muted-foreground uppercase">Workstation</label>
                                <Input
                                    value={workstation}
                                    onChange={(e) => setWorkstation(e.target.value)}
                                    placeholder="Enter workstation"
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-xs font-medium text-muted-foreground uppercase">Operation</label>
                                <Input
                                    value={operation}
                                    onChange={(e) => setOperation(e.target.value)}
                                    placeholder="Enter operation"
                                />
                            </div>
                        </CardContent>
                    </Card>

                    {/* Consumption Barcode Scan */}
                    {currentStep === 'scanning' && (
                        <Card>
                            <CardHeader>
                                <CardTitle className="text-lg">Scan Consumption Items</CardTitle>
                                <CardDescription>Scan raw material barcodes from the BOM</CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="flex gap-2">
                                    <Input
                                        placeholder="Scan barcode..."
                                        value={barcode}
                                        onChange={(e) => setBarcode(e.target.value)}
                                        onKeyDown={(e) => e.key === 'Enter' && handleBarcodeScan()}
                                        autoFocus
                                    />
                                    <Button onClick={handleBarcodeScan}>Add</Button>
                                </div>

                                <div className="text-sm text-muted-foreground">
                                    Scanned: {scannedItems.length} / {bomInfo?.bom_items.length || 0} items
                                </div>

                                {scannedItems.length > 0 && (
                                    <div className="border rounded-md overflow-hidden">
                                        <table className="w-full text-sm">
                                            <thead className="bg-muted">
                                                <tr>
                                                    <th className="p-2 text-left">Item</th>
                                                    <th className="p-2 text-left">Batch No</th>
                                                    <th className="p-2 text-left">Barcode</th>
                                                    <th className="p-2 text-right">Qty</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y">
                                                {scannedItems.map((item, idx) => (
                                                    <tr key={idx}>
                                                        <td className="p-2">{item.item_code}</td>
                                                        <td className="p-2 font-mono text-xs">{item.batch_no}</td>
                                                        <td className="p-2 font-mono text-xs">{item.barcode}</td>
                                                        <td className="p-2 text-right font-medium">{item.qty || item.actual_qty}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    )}

                    {/* Produced Qty */}
                    {currentStep === 'scanning' && (
                        <Card>
                            <CardHeader>
                                <CardTitle className="text-lg flex items-center gap-2">
                                    <Weight className="h-5 w-5" />
                                    Produced Quantity
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <Input
                                    type="number"
                                    step="0.001"
                                    value={producedQty}
                                    onChange={(e) => setProducedQty(e.target.value)}
                                    placeholder="Enter produced quantity (Kg)"
                                />
                            </CardContent>
                        </Card>
                    )}

                    {/* Actions */}
                    <div className="flex gap-4">
                        {currentStep === 'scanning' && (
                            <Button
                                onClick={handleMixingComplete}
                                size="lg"
                                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white shadow-lg transition-all"
                            >
                                <CheckCircle2 className="mr-2 h-5 w-5" />
                                Mixing Complete
                            </Button>
                        )}
                        {currentStep === 'complete' && (
                            <Button
                                onClick={handleSubmit}
                                size="lg"
                                className="flex-1 bg-green-600 hover:bg-green-700 text-white shadow-lg transition-all"
                            >
                                <CheckCircle2 className="mr-2 h-5 w-5" />
                                Submit to ERPNext
                            </Button>
                        )}
                        <Button onClick={onCancel} variant="outline" size="lg">
                            Cancel
                        </Button>
                    </div>
                </div>

                {/* BOM Info Sidebar */}
                <div className="lg:col-span-1">
                    <BOMPanel bomInfo={bomInfo} scannedItems={scannedItems} />
                </div>
            </div>
        </div>
    )
}
