import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { format } from 'date-fns'
import {
    AlertCircle,
    ArrowRight,
    CheckCircle2,
    Layers3,
    Loader2,
    Package,
    Printer,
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
    // Per-piece weight in Kg (Mould Spec one_no_qty_equal_kgs, via
    // _piece_kgs_for_lot on the backend). Used by the printed Sub Lot label to
    // show a Kg equivalent alongside a Nos qty (QA #22). 0 when unknown.
    piece_kgs?: number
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
    const [printedLabel, setPrintedLabel] = useState<any>(null)
    const [barcodeImageUrl, setBarcodeImageUrl] = useState<string>('')
    const labelRef = useRef<HTMLDivElement>(null)
    const referenceIdRef = useRef<string | null>(null)

    const { call: validateLot } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_sub_lot_source_lot')
    const { call: getOperations } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_finishing_operations')
    const { call: initializeSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: executeSubmissionStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')
    const { call: getBarcodeLabel } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_barcode_label_image')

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
        if (!referenceIdRef.current) referenceIdRef.current = `SLP-${barcode}-${Date.now()}`
        const referenceId = referenceIdRef.current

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

            // Capture the label payload so the operator can print the sub-lot tag.
            setPrintedLabel({
                sub_lot_number: payload.sub_lot_number,
                item_code: payload.item_code,
                item_name: payload.item_name,
                qty: payload.sublot_qty,
                uom: sourceLot?.uom || '',
                // Piece weight forwarded so the printed label can render a Kg
                // equivalent when the qty uom is Nos (QA #22).
                piece_kgs: sourceLot?.piece_kgs || 0,
                warehouse: payload.target_warehouse,
                reference_id: init.reference_id,
                date: payload.posting_date,
            })

            referenceIdRef.current = null
            onComplete?.({ reference_id: init.reference_id, results })
        } catch (err: any) {
            setError(err?.message || 'Sub Lot Process submission failed.')
        } finally {
            setIsSubmitting(false)
        }
    }

    const triggerActualPrint = (printWindow: Window) => {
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
                    window.focus(); window.print(); setTimeout(() => window.close(), 500);
                  }
                };
                for (let i = 0; i < images.length; i++) {
                  if (images[i].complete) { onImageLoad(); }
                  else { images[i].onload = onImageLoad; images[i].onerror = onImageLoad; }
                }
              } else {
                window.focus(); window.print(); setTimeout(() => window.close(), 500);
              }
            };
          </script>
        </body>
      </html>
    `)
        printWindow.document.close()
    }

    const handlePrint = async () => {
        if (!printedLabel) {
            setError('Cannot print: submit the sub lot first.')
            return
        }
        const printWindow = window.open('', '_blank', 'width=800,height=900,toolbar=0,scrollbars=0,status=0')
        if (!printWindow) {
            alert('Popup blocked! Please allow popups for this site to print labels.')
            return
        }
        printWindow.document.write('<html><head><title>Preparing Label...</title></head><body style="display:flex;justify-content:center;align-items:center;height:100vh;font-family:sans-serif;"><h3>Generating Label...</h3></body></html>')
        try {
            const res = await getBarcodeLabel({ barcode_text: printedLabel.sub_lot_number }) as any
            const out = res?.message || res
            if (out?.status === 'Success' && out.barcode_image) {
                setBarcodeImageUrl(out.barcode_image)
                setTimeout(() => triggerActualPrint(printWindow), 200)
            } else {
                setError('Failed to generate barcode image from server.')
                printWindow.close()
            }
        } catch (err) {
            console.error('Failed to generate or print sub lot label:', err)
            setError('Network error while generating label.')
            printWindow.close()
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
                                {printedLabel && (
                                    <Button onClick={handlePrint} variant="outline" className="w-full mt-2 font-bold uppercase tracking-wide">
                                        <Printer className="h-4 w-4 mr-2" /> Print Sub Lot Label
                                    </Button>
                                )}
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

                {/* Hidden printable label — its innerHTML is copied into the print window. */}
                <div style={{ position: 'absolute', left: '-9999px', top: 0 }}>
                    <div ref={labelRef}>
                        {printedLabel && (
                            <SubLotLabel data={{ ...printedLabel, barcode_image: barcodeImageUrl }} />
                        )}
                    </div>
                </div>
            </div>
        </ProcessScreen>
    )
}

interface SubLotLabelData {
    sub_lot_number: string
    item_code?: string
    item_name?: string
    qty?: number
    uom?: string
    /** Per-piece weight in Kg (0 when unknown). Drives the Kg equivalent shown
     *  alongside a Nos qty on the printed label (QA #22). */
    piece_kgs?: number
    warehouse?: string
    reference_id?: string
    date?: string
    barcode_image?: string
}

const SubLotLabel = ({ data }: { data: SubLotLabelData }) => {
    // Kg equivalent for the printed Qty line. QA matrix #22: legacy operators
    // want the Kg weight on the label. Compute the Kg total from qty × the
    // mould's per-piece weight when:
    //  - the qty UOM is anything OTHER than Kg (Nos, blank, or unset — the
    //    Console Stock Cache often has stock_uom = None), AND
    //  - the mould's per-piece weight is known (>0), AND
    //  - a qty is present.
    // For Kg qtys or missing piece weight, render the Qty line unchanged.
    const uom = (data.uom || '').trim()
    const isKg = /^kgs?$/i.test(uom)
    const pieceKg = Number(data.piece_kgs || 0)
    const totalKg = !isKg && pieceKg > 0 && data.qty != null
        ? Number((Number(data.qty) * pieceKg).toFixed(3))
        : null
    return (
        <div className="w-[75mm] h-[75mm] bg-white text-black p-4 border-2 border-black flex flex-col justify-between overflow-hidden">
            <div className="border-b-2 border-black pb-1 flex justify-between items-center text-mini font-semibold tracking-tighter">
                <span>SUB LOT</span>
                <span>{data.date || format(new Date(), 'dd-MM-yyyy')}</span>
            </div>
            <div className="flex flex-col items-center justify-center py-2 flex-1">
                {data.barcode_image ? (
                    <img
                        src={data.barcode_image.startsWith('http') ? data.barcode_image : `${window.location.origin}${data.barcode_image}`}
                        alt="Barcode"
                        className="w-full h-auto object-contain max-h-[25mm]"
                    />
                ) : (
                    <div className="w-full border-2 border-black p-2 text-center text-xl font-semibold font-mono">{data.sub_lot_number}</div>
                )}
                <div className="text-center text-base font-bold font-mono mt-1">{data.sub_lot_number}</div>
            </div>
            <div className="space-y-1 py-2 border-t-2 border-black">
                <div className="flex items-baseline leading-none"><span className="w-16 font-semibold text-tiny uppercase tracking-tight">Item</span><span className="text-[11px] font-bold">: {data.item_code} {data.item_name || ''}</span></div>
                <div className="flex items-baseline leading-none">
                    <span className="w-16 font-semibold text-tiny uppercase tracking-tight">Qty</span>
                    <span className="text-[11px] font-bold">
                        : {data.qty ?? ''} {uom}
                        {totalKg !== null && (
                            <span className="ml-1 font-mono opacity-80">({totalKg} Kg)</span>
                        )}
                    </span>
                </div>
                <div className="flex items-baseline leading-none"><span className="w-16 font-semibold text-tiny uppercase tracking-tight">Store</span><span className="text-[11px] font-bold">: {data.warehouse || ''}</span></div>
                <div className="flex items-baseline leading-none"><span className="w-16 font-semibold text-tiny uppercase tracking-tight">Ref</span><span className="text-[10px] font-mono">: {data.reference_id || ''}</span></div>
            </div>
        </div>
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
