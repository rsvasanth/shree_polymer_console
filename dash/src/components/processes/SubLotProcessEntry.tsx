import { useEffect, useMemo, useState } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { format } from 'date-fns'
import {
    AlertCircle,
    ArrowRight,
    CheckCircle2,
    Layers3,
    Loader2,
    Package,
    ScanBarcode,
    Split,
    User,
} from 'lucide-react'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchableSelect } from '@/components/ui/searchable-select'
import type { ProcessComponentProps } from '@/lib/processRegistry'

interface SourceLot {
    item_code: string
    item_name?: string
    item_group?: string
    warehouse: string
    batch_no?: string
    spp_batch_no?: string
    mix_barcode?: string
    available_qty: number
    uom?: string
}

interface OperationOption {
    value: string
    label: string
}

interface EmployeeOption {
    name?: string
    employee_id?: string
    employee_name?: string
}

export function SubLotProcessEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [operator, setOperator] = useState('')
    const [operatorName, setOperatorName] = useState('')
    const [employees, setEmployees] = useState<EmployeeOption[]>([])
    const [sourceBarcode, setSourceBarcode] = useState('')
    const [sourceLot, setSourceLot] = useState<SourceLot | null>(null)
    const [subLotQty, setSubLotQty] = useState('')
    const [operationOptions, setOperationOptions] = useState<OperationOption[]>([])
    const [selectedOperations, setSelectedOperations] = useState<string[]>([])
    const [error, setError] = useState('')
    const [isValidating, setIsValidating] = useState(false)
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [submitResult, setSubmitResult] = useState<any>(null)

    const { call: validateLot } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_sub_lot_source_lot')
    const { call: getOperations } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_finishing_operations')
    const { call: initializeSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: executeSubmissionStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')

    useEffect(() => {
        fetch('/api/method/shree_polymer_console.shree_polymer_console.api.get_available_employees?required_role=Finishing%20Operator&fallback_to_active=1')
            .then(res => res.json())
            .then(data => {
                const list = data.message || data || []
                setEmployees(Array.isArray(list) ? list : [])
            })
            .catch(() => setEmployees([]))
    }, [])

    const totalQty = Number(subLotQty) || 0
    const canSubmit = Boolean(operator && sourceLot && totalQty > 0 && totalQty <= (sourceLot?.available_qty || 0) && selectedOperations.length)

    const employeeOptions = useMemo(() => employees.map(emp => ({
        label: `${emp.employee_name || emp.name || emp.employee_id} (${emp.employee_id || emp.name})`,
        value: emp.employee_id || emp.name || '',
    })).filter(option => option.value), [employees])

    const currentStep = !sourceLot ? 1 : !subLotQty ? 2 : 3

    const handleOperatorSelect = (value: string) => {
        setOperator(value)
        const emp = employees.find(item => item.employee_id === value || item.name === value)
        setOperatorName(emp?.employee_name || emp?.name || value)
        setError('')
    }

    const handleLotScan = async (event?: React.FormEvent) => {
        event?.preventDefault()
        const barcode = sourceBarcode.trim()
        if (!barcode) {
            setError('Scan a moulded lot or finished lot barcode first.')
            return
        }

        setIsValidating(true)
        setError('')
        setSourceLot(null)

        try {
            const response = await validateLot({ barcode }) as any
            const result = response?.message || response
            if (result?.status !== 'Success') {
                setError(result?.message || `No available stock found for ${barcode}`)
                return
            }

            const lot = result.lot as SourceLot
            setSourceLot(lot)
            setSubLotQty('')
            const opsResponse = await getOperations({ item_code: lot.item_code }) as any
            const opsResult = opsResponse?.message || opsResponse
            const ops = opsResult?.operations || []
            setOperationOptions(ops)
            setSelectedOperations(ops.map((op: OperationOption) => op.value))
        } catch (err: any) {
            setError(err?.message || 'Failed to validate lot.')
        } finally {
            setIsValidating(false)
        }
    }

    const toggleOperation = (operation: string) => {
        setSelectedOperations(prev => (
            prev.includes(operation)
                ? prev.filter(item => item !== operation)
                : [...prev, operation]
        ))
    }

    const buildPayload = () => {
        if (!sourceLot) return null
        const now = new Date()
        const barcode = sourceLot.mix_barcode || sourceLot.spp_batch_no || sourceLot.batch_no || sourceBarcode.trim()
        const referenceId = `SLP-${barcode}-${Date.now()}`

        return {
            reference_id: referenceId,
            metadata: {
                process_code: 'SUB_LOT_PROCESS',
                process_name: 'Sub Lot Process',
                reference_id: referenceId,
                produced_item: sourceLot.item_code,
                item_group: sourceLot.item_group,
            },
            posting_date: format(now, 'yyyy-MM-dd'),
            posting_time: format(now, 'HH:mm:ss'),
            operator_id: operator,
            operator_name: operatorName || operator,
            spp_batch_number: sourceLot.spp_batch_no || barcode,
            batch_no: sourceLot.batch_no || barcode,
            sub_lot_number: barcode,
            barcode,
            item_code: sourceLot.item_code,
            item_name: sourceLot.item_name,
            warehouse: sourceLot.warehouse,
            target_warehouse: sourceLot.warehouse,
            available_quantity: sourceLot.available_qty,
            sublot_qty: totalQty,
            operations: selectedOperations.map((operation, index) => ({
                idx: index + 1,
                operation,
                qty: totalQty,
            })),
        }
    }

    const handleSubmit = async () => {
        if (!canSubmit) {
            setError('Complete operator, source lot, quantity, and at least one finishing operation.')
            return
        }

        const payload = buildPayload()
        if (!payload) return

        setIsSubmitting(true)
        setError('')
        setSubmitResult(null)

        try {
            const initResponse = await initializeSubmission({ payload }) as any
            const init = initResponse?.message || initResponse
            if (init?.status !== 'Success') {
                throw new Error(init?.message || 'Failed to initialize Sub Lot Process submission.')
            }

            const targetLogs = init.target_logs || []
            if (!targetLogs.length) {
                throw new Error('No sync target configured for Sub Lot Process.')
            }

            const results = await Promise.all(targetLogs.map(async (log: any) => {
                const stepResponse = await executeSubmissionStep({ log_name: log.log_name, target_info: log }) as any
                const step = stepResponse?.message || stepResponse
                return {
                    target: log.target,
                    status: step?.status || 'Unknown',
                    message: step?.message || '',
                }
            }))

            const failed = results.find(result => result.status !== 'Success')
            setSubmitResult({ reference_id: init.reference_id, results })

            if (failed) {
                setError(`${failed.target} failed: ${failed.message || failed.status}`)
                return
            }

            onComplete?.({ reference_id: init.reference_id, results })
        } catch (err: any) {
            setError(err?.message || 'Sub Lot Process submission failed.')
        } finally {
            setIsSubmitting(false)
        }
    }

    return (
        <ProcessScreen
            icon={Split}
            title="Sub Lot Process"
            subtitle="Finishing lot split — Smart Screen business logic"
            date={format(new Date(), 'yyyy-MM-dd')}
            time={format(new Date(), 'HH:mm')}
            onCancel={onCancel}
            primaryAction={{
                label: 'Commit Sub Lot',
                onClick: handleSubmit,
                disabled: !canSubmit || isSubmitting,
                loading: isSubmitting,
                icon: CheckCircle2,
            }}
            bodyScrollable
        >
            <div className="grid grid-cols-1 xl:grid-cols-[420px_1fr] gap-4 min-h-0">
                <Card className="rounded-sm shadow-none">
                    <CardHeader className="border-b py-3">
                        <CardTitle className="text-sm font-semibold flex items-center justify-between">
                            <span className="flex items-center gap-2">
                                <ScanBarcode className="h-4 w-4 text-primary" />
                                Scan Sequence
                            </span>
                            <Badge variant="secondary" className="rounded-sm">Step {currentStep} / 3</Badge>
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 space-y-4">
                        <div className="space-y-2">
                            <Label className="text-mini uppercase tracking-widest text-muted-foreground flex items-center gap-1">
                                <User className="h-3.5 w-3.5" /> Finishing Operator
                            </Label>
                            <SearchableSelect
                                options={employeeOptions}
                                value={operator}
                                onChange={handleOperatorSelect}
                                placeholder="Select operator"
                            />
                        </div>

                        <form onSubmit={handleLotScan} className="space-y-2">
                            <Label className="text-mini uppercase tracking-widest text-muted-foreground flex items-center gap-1">
                                <Package className="h-3.5 w-3.5" /> 01. Source Lot
                            </Label>
                            <div className="flex gap-2">
                                <Input
                                    value={sourceBarcode}
                                    onChange={(event) => setSourceBarcode(event.target.value)}
                                    placeholder="Scan moulded lot barcode"
                                    className="h-10"
                                />
                                <Button type="submit" size="icon" disabled={isValidating}>
                                    {isValidating ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanBarcode className="h-4 w-4" />}
                                </Button>
                            </div>
                        </form>

                        <div className="space-y-2">
                            <Label className="text-mini uppercase tracking-widest text-muted-foreground">02. Sub Lot Qty</Label>
                            <Input
                                type="number"
                                min="0"
                                step="0.001"
                                value={subLotQty}
                                onChange={(event) => setSubLotQty(event.target.value)}
                                placeholder="Enter sub-lot quantity"
                                disabled={!sourceLot}
                            />
                        </div>

                        <div className="space-y-2">
                            <Label className="text-mini uppercase tracking-widest text-muted-foreground">03. Operations</Label>
                            <div className="grid grid-cols-1 gap-2">
                                {operationOptions.map(operation => {
                                    const active = selectedOperations.includes(operation.value)
                                    return (
                                        <Button
                                            key={operation.value}
                                            type="button"
                                            variant={active ? 'default' : 'outline'}
                                            className="justify-start rounded-sm"
                                            onClick={() => toggleOperation(operation.value)}
                                            disabled={!sourceLot}
                                        >
                                            <Layers3 className="h-4 w-4" />
                                            {operation.label}
                                        </Button>
                                    )
                                })}
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="rounded-sm shadow-none min-h-[420px]">
                    <CardHeader className="border-b py-3">
                        <CardTitle className="text-sm font-semibold flex items-center justify-between">
                            <span className="flex items-center gap-2">
                                <Layers3 className="h-4 w-4 text-primary" />
                                Draft Payload
                            </span>
                            <Badge variant="secondary" className="rounded-sm">
                                {sourceLot ? `${totalQty.toFixed(3)} ${sourceLot.uom || ''}` : 'No lot'}
                            </Badge>
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 space-y-4">
                        {error && (
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription>{error}</AlertDescription>
                            </Alert>
                        )}

                        {!sourceLot ? (
                            <div className="h-72 flex flex-col items-center justify-center text-center text-muted-foreground gap-3">
                                <Package className="h-12 w-12 opacity-30" />
                                <div className="font-semibold text-foreground">No Source Lot Loaded</div>
                                <div className="text-xs uppercase tracking-widest max-w-sm">
                                    Scan an available moulded lot to prepare the Smart Screen Sub Lot Process payload.
                                </div>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                <Info label="Item" value={`${sourceLot.item_code} ${sourceLot.item_name || ''}`} />
                                <Info label="Warehouse" value={sourceLot.warehouse} />
                                <Info label="Batch" value={sourceLot.batch_no || sourceLot.spp_batch_no || sourceLot.mix_barcode || '—'} />
                                <Info label="Available" value={`${sourceLot.available_qty.toFixed(3)} ${sourceLot.uom || ''}`} />
                                <Info label="Sub Lot Qty" value={totalQty ? totalQty.toFixed(3) : 'Pending'} />
                                <Info label="Operations" value={`${selectedOperations.length}`} />
                            </div>
                        )}

                        {submitResult && (
                            <div className="border rounded-sm p-3 space-y-2">
                                <div className="text-sm font-semibold">Reference {submitResult.reference_id}</div>
                                {(submitResult.results || []).map((result: any) => (
                                    <div key={result.target} className="flex items-center justify-between text-sm">
                                        <span>{result.target}</span>
                                        <Badge variant={result.status === 'Success' ? 'default' : 'destructive'}>
                                            {result.status}
                                        </Badge>
                                    </div>
                                ))}
                            </div>
                        )}

                        {sourceLot && (
                            <div className="flex items-center gap-3 text-xs uppercase tracking-widest text-muted-foreground pt-3 border-t">
                                <span>{sourceLot.warehouse}</span>
                                <ArrowRight className="h-4 w-4" />
                                <span>Sub Lot Process</span>
                                <ArrowRight className="h-4 w-4" />
                                <span>Smart Screen Hook</span>
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>
        </ProcessScreen>
    )
}

function Info({ label, value }: { label: string; value: string }) {
    return (
        <div className="rounded-sm border bg-muted/20 p-3">
            <div className="text-mini uppercase tracking-widest text-muted-foreground">{label}</div>
            <div className="text-sm font-semibold text-foreground mt-1 break-words">{value}</div>
        </div>
    )
}
