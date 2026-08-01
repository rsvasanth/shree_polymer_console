import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { format } from 'date-fns'
import {
    ArrowRight,
    CheckmarkFilled,
    Layers,
    Package,
    Printer,
    Search,
    Split,
} from '@carbon/icons-react'
import {
    Button,
    TextInput,
    InlineNotification,
    Tag,
    Tile,
    Layer,
    ComboBox,
    Stack,
    Modal,
    Checkbox,
    InlineLoading,
} from '@carbon/react'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { ScanSequence } from '@/components/carbon/process/ScanSequence'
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
    // Step advance must be an explicit action: deriving it from subLotQty being
    // non-empty unmounted the qty input on the FIRST keystroke (step flipped
    // 1 -> 2 mid-typing), so only single-digit quantities could ever be entered.
    const [qtyConfirmed, setQtyConfirmed] = useState(false)
    const [operationOptions, setOperationOptions] = useState<OperationOption[]>([])
    const [selectedOperations, setSelectedOperations] = useState<string[]>([])
    const [error, setError] = useState('')
    const [isValidating, setIsValidating] = useState(false)
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [submitResult, setSubmitResult] = useState<any>(null)
    const [showResultModal, setShowResultModal] = useState(false)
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

    // Operators enter the sub-lot quantity in Kg (they weigh it on a scale).
    // For finished P-items (uom "Nos") the downstream Ops + Legacy legs expect
    // Nos, so we convert: nos = round(enteredKg / piece_kgs).
    // For T-items (uom "Kg") or when piece_kgs is absent/zero, the entered
    // value is used as-is (backward-compatible).
    const enteredKg = Number(subLotQty) || 0
    const pieceKgs = sourceLot?.piece_kgs ?? 0
    const isNosItem = sourceLot?.uom === 'Nos' && pieceKgs > 0
    const nosConverted = isNosItem ? Math.round(enteredKg / pieceKgs) : null
    const totalQty = nosConverted !== null ? nosConverted : enteredKg
    const canSubmit = Boolean(operator && sourceLot && totalQty > 0 && totalQty <= (sourceLot?.available_qty || 0) && selectedOperations.length)

    const employeeOptions = useMemo(() => employees.map(emp => ({
        label: `${emp.employee_name || emp.name || emp.employee_id} (${emp.employee_id || emp.name})`,
        value: emp.employee_id || emp.name || '',
    })).filter(option => option.value), [employees])

    // Step index for ScanSequence: 0=lot, 1=qty, 2=operations
    const currentStep = !sourceLot ? 0 : !qtyConfirmed ? 1 : 2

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
            setQtyConfirmed(false)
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
            const resultData = { reference_id: init.reference_id, results }
            setSubmitResult(resultData)
            setShowResultModal(true)

            if (failed) {
                setError(`${failed.target} failed: ${failed.message || failed.status}`)
                return
            }

            // Capture the label payload so the operator can print the sub-lot tag.
            // Use the MINTED sub-lot from the backend (e.g. 26G19X02-22), not the
            // pre-submit source batch (P26G19X02) — the "-N" is assigned server-side.
            setPrintedLabel({
                sub_lot_number: init.print_label || payload.sub_lot_number,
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
            // NB: do NOT call onComplete() here — it redirects to the dashboard
            // and unmounts this screen, destroying the result modal + "Print Sub
            // Lot Label" button before the operator can print. Mirror PackingEntry:
            // return to the dashboard only when the operator closes the modal.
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
            setError('Network error while generating label.')
            printWindow.close()
        }
    }

    const handleResultClose = () => {
        setShowResultModal(false)
        // Return to the dashboard only after a successful commit (printedLabel is
        // set), so the operator has had the chance to print. On failure, stay put
        // so they can retry without losing the scanned context.
        if (printedLabel && submitResult) {
            onComplete?.(submitResult)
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
                icon: CheckmarkFilled,
            }}
            bodyScrollable
        >
            <div className="spp-columns">
                {/* Left: Operator + Scan sequence */}
                <Tile className="spp-side-panel spp-panel">
                    <div className="spp-panel-header">
                        <h3 className="spp-panel-header__title">Setup</h3>
                    </div>
                    <div className="spp-panel-body spp-panel-body--scroll">
                        <Stack gap={6}>
                            <Layer>
                                <ComboBox
                                    id="sublot-operator"
                                    size="lg"
                                    titleText="Finishing Operator"
                                    placeholder="Select operator"
                                    items={employeeOptions}
                                    itemToString={(item) => item?.label || ''}
                                    selectedItem={employeeOptions.find(o => o.value === operator) || null}
                                    onChange={({ selectedItem }) => {
                                        if (selectedItem) handleOperatorSelect(selectedItem.value)
                                    }}
                                />
                            </Layer>

                            <ScanSequence
                                currentIndex={currentStep}
                                steps={[
                                    {
                                        label: 'Source Lot',
                                        secondaryLabel: sourceLot
                                            ? `${sourceLot.item_code} · ${sourceLot.available_qty.toFixed(3)} ${sourceLot.uom || ''}`
                                            : undefined,
                                    },
                                    {
                                        label: 'Sub Lot Qty',
                                        secondaryLabel: subLotQty
                                            ? isNosItem
                                                ? `${enteredKg} Kg → ${totalQty} Nos`
                                                : `${totalQty.toFixed(3)} ${sourceLot?.uom || ''}`
                                            : undefined,
                                    },
                                    {
                                        label: 'Operations',
                                        secondaryLabel: selectedOperations.length
                                            ? `${selectedOperations.length} selected`
                                            : undefined,
                                    },
                                ]}
                            />

                            {/* Step 0: scan source lot */}
                            {currentStep === 0 && (
                                <Layer>
                                    <form onSubmit={handleLotScan}>
                                        <Stack gap={4}>
                                            <TextInput
                                                id="sublot-source-barcode"
                                                size="lg"
                                                labelText="Source lot barcode"
                                                value={sourceBarcode}
                                                onChange={(event) => setSourceBarcode(event.target.value)}
                                                placeholder="Scan moulded lot barcode"
                                                disabled={isValidating}
                                            />
                                            <Button
                                                type="submit"
                                                kind="primary"
                                                size="lg"
                                                renderIcon={Search}
                                                disabled={!sourceBarcode || isValidating}
                                            >
                                                {isValidating ? 'Validating…' : 'Validate lot'}
                                            </Button>
                                        </Stack>
                                    </form>
                                </Layer>
                            )}

                            {/* Step 1: sub lot qty */}
                            {currentStep === 1 && (
                                <Layer>
                                    <form onSubmit={(event) => {
                                        event.preventDefault()
                                        if (totalQty > 0 && totalQty <= (sourceLot?.available_qty || 0)) {
                                            setError('')
                                            setQtyConfirmed(true)
                                        } else {
                                            setError(totalQty > 0
                                                ? `Sub lot qty exceeds available ${sourceLot?.available_qty.toFixed(3)} ${sourceLot?.uom || ''}`
                                                : 'Enter a sub-lot quantity greater than zero.')
                                        }
                                    }}>
                                        <Stack gap={4}>
                                            <TextInput
                                                id="sublot-qty"
                                                size="lg"
                                                labelText="Sub Lot Qty (Kg)"
                                                type="number"
                                                min="0"
                                                step="0.001"
                                                value={subLotQty}
                                                onChange={(event) => setSubLotQty(event.target.value)}
                                                placeholder="Enter weight in Kg"
                                                helperText={sourceLot ? `Available: ${sourceLot.available_qty.toFixed(3)} ${sourceLot.uom || ''}` : undefined}
                                            />
                                            {isNosItem && enteredKg > 0 && (
                                                <p className="spp-text-secondary" style={{ margin: 0 }}>
                                                    = <strong>{totalQty} Nos</strong>
                                                    {' '}({pieceKgs} Kg/pc)
                                                </p>
                                            )}
                                            <div className="spp-row">
                                                <Button type="submit" size="lg" disabled={!totalQty}>
                                                    Continue
                                                </Button>
                                                <Button
                                                    kind="ghost"
                                                    size="lg"
                                                    onClick={() => { setSourceLot(null); setSourceBarcode(''); setSubLotQty(''); setQtyConfirmed(false) }}
                                                >
                                                    Rescan lot
                                                </Button>
                                            </div>
                                        </Stack>
                                    </form>
                                </Layer>
                            )}

                            {/* Step 2: operations */}
                            {currentStep === 2 && (
                                <Stack gap={4}>
                                    <h4 className="spp-section-title">Operations</h4>
                                    {operationOptions.map(operation => (
                                        <Checkbox
                                            key={operation.value}
                                            id={`op-${operation.value.replace(/\s+/g, '-')}`}
                                            labelText={operation.label}
                                            checked={selectedOperations.includes(operation.value)}
                                            onChange={() => toggleOperation(operation.value)}
                                            disabled={!sourceLot}
                                        />
                                    ))}
                                    <div className="spp-row">
                                        <Button
                                            kind="ghost"
                                            size="lg"
                                            onClick={() => { setQtyConfirmed(false) }}
                                        >
                                            Back to qty
                                        </Button>
                                    </div>
                                </Stack>
                            )}
                        </Stack>
                    </div>
                </Tile>

                {/* Right: Payload summary */}
                <div className="spp-fill-column">
                    <Tile className="spp-panel spp-panel--flex">
                        <div className="spp-panel-header">
                            <h3 className="spp-panel-header__title">Draft Payload</h3>
                            <Tag type="gray">
                                {sourceLot
                                    ? isNosItem
                                        ? `${enteredKg} Kg → ${totalQty} Nos`
                                        : `${totalQty.toFixed(3)} ${sourceLot.uom || ''}`
                                    : 'No lot'}
                            </Tag>
                        </div>
                        <div className="spp-panel-body spp-panel-body--scroll">
                            <Stack gap={5}>
                                {error && (
                                    <InlineNotification
                                        kind="error"
                                        lowContrast
                                        hideCloseButton
                                        title="Cannot continue"
                                        subtitle={error}
                                    />
                                )}

                                {!sourceLot ? (
                                    <div className="spp-empty-state">
                                        <Package size={48} />
                                        <h4 className="spp-section-title">No Source Lot Loaded</h4>
                                        <p className="spp-text-secondary">
                                            Scan an available moulded lot to prepare the Smart Screen Sub Lot Process payload.
                                        </p>
                                    </div>
                                ) : (
                                    <div className="spp-field-row">
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Item</span>
                                            <span className="spp-kv__value">{sourceLot.item_code} {sourceLot.item_name || ''}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Warehouse</span>
                                            <span className="spp-kv__value">{sourceLot.warehouse}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Batch</span>
                                            <span className="spp-kv__value">{sourceLot.batch_no || sourceLot.spp_batch_no || sourceLot.mix_barcode || '—'}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Available</span>
                                            <span className="spp-kv__value">{sourceLot.available_qty.toFixed(3)} {sourceLot.uom || ''}</span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Sub Lot Qty</span>
                                            <span className="spp-kv__value">
                                                {totalQty
                                                    ? isNosItem
                                                        ? `${totalQty} Nos (${enteredKg} Kg entered)`
                                                        : `${totalQty.toFixed(3)} Kg`
                                                    : 'Pending'}
                                            </span>
                                        </div>
                                        <div className="spp-kv">
                                            <span className="spp-kv__label">Operations</span>
                                            <span className="spp-kv__value">{selectedOperations.length}</span>
                                        </div>
                                    </div>
                                )}

                                {sourceLot && (
                                    <div className="spp-row">
                                        <span className="spp-text-secondary">{sourceLot.warehouse}</span>
                                        <ArrowRight size={16} />
                                        <span className="spp-text-secondary">Sub Lot Process</span>
                                        <ArrowRight size={16} />
                                        <span className="spp-text-secondary">Smart Screen Hook</span>
                                    </div>
                                )}
                            </Stack>
                        </div>
                    </Tile>
                </div>
            </div>

            {/* Result modal */}
            <Modal
                open={showResultModal}
                onRequestClose={handleResultClose}
                primaryButtonText="Close"
                onRequestSubmit={handleResultClose}
                modalHeading="Sub Lot Committed"
            >
                <Stack gap={5}>
                    {submitResult && (
                        <>
                            <InlineNotification
                                kind="success"
                                lowContrast
                                hideCloseButton
                                title="Sub lot committed"
                                subtitle={`Reference ${submitResult.reference_id}`}
                            />
                            <Stack gap={3}>
                                {(submitResult.results || []).map((result: any) => (
                                    <div key={result.target} className="spp-row spp-row--between">
                                        <span>{result.target}</span>
                                        {result.status === 'Pending' || result.status === 'Processing' ? (
                                            <InlineLoading description={result.status} />
                                        ) : (
                                            <Tag type={result.status === 'Success' ? 'green' : 'red'}>
                                                {result.status}
                                            </Tag>
                                        )}
                                    </div>
                                ))}
                            </Stack>
                            {printedLabel && (
                                <Button kind="tertiary" renderIcon={Printer} onClick={handlePrint}>
                                    Print Sub Lot Label
                                </Button>
                            )}
                        </>
                    )}
                </Stack>
            </Modal>

            {/* Hidden printable label — its innerHTML is copied into the print window. */}
            <div style={{ position: 'absolute', left: '-9999px', top: 0 }}>
                <div ref={labelRef}>
                    {printedLabel && (
                        <SubLotLabel data={{ ...printedLabel, barcode_image: barcodeImageUrl }} />
                    )}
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
        <div style={{ width: '75mm', height: '75mm', background: 'white', color: 'black', padding: '4mm', border: '2px solid black', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', overflow: 'hidden' }}>
            <div style={{ borderBottom: '2px solid black', paddingBottom: '1mm', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '8px', fontWeight: 600 }}>
                <span>SUB LOT</span>
                <span>{data.date || format(new Date(), 'dd-MM-yyyy')}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '2mm 0', flex: 1 }}>
                {data.barcode_image ? (
                    <img
                        src={data.barcode_image.startsWith('http') ? data.barcode_image : `${window.location.origin}${data.barcode_image}`}
                        alt="Barcode"
                        style={{ width: '100%', height: 'auto', objectFit: 'contain', maxHeight: '25mm' }}
                    />
                ) : (
                    <div style={{ width: '100%', border: '2px solid black', padding: '2mm', textAlign: 'center', fontSize: '16px', fontWeight: 600, fontFamily: 'monospace' }}>{data.sub_lot_number}</div>
                )}
                <div style={{ textAlign: 'center', fontSize: '14px', fontWeight: 700, fontFamily: 'monospace', marginTop: '1mm' }}>{data.sub_lot_number}</div>
            </div>
            <div style={{ paddingTop: '2mm', borderTop: '2px solid black' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', lineHeight: 1, marginBottom: '1mm' }}><span style={{ width: '16mm', fontWeight: 600, fontSize: '7px', textTransform: 'uppercase' }}>Item</span><span style={{ fontSize: '11px', fontWeight: 700 }}>: {data.item_code} {data.item_name || ''}</span></div>
                <div style={{ display: 'flex', alignItems: 'baseline', lineHeight: 1, marginBottom: '1mm' }}>
                    <span style={{ width: '16mm', fontWeight: 600, fontSize: '7px', textTransform: 'uppercase' }}>Qty</span>
                    <span style={{ fontSize: '11px', fontWeight: 700 }}>
                        : {data.qty ?? ''} {uom}
                        {totalKg !== null && (
                            <span style={{ marginLeft: '1mm', fontFamily: 'monospace', opacity: 0.8 }}>({totalKg} Kg)</span>
                        )}
                    </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', lineHeight: 1, marginBottom: '1mm' }}><span style={{ width: '16mm', fontWeight: 600, fontSize: '7px', textTransform: 'uppercase' }}>Store</span><span style={{ fontSize: '11px', fontWeight: 700 }}>: {data.warehouse || ''}</span></div>
                <div style={{ display: 'flex', alignItems: 'baseline', lineHeight: 1 }}><span style={{ width: '16mm', fontWeight: 600, fontSize: '7px', textTransform: 'uppercase' }}>Ref</span><span style={{ fontSize: '10px', fontFamily: 'monospace' }}>: {data.reference_id || ''}</span></div>
            </div>
        </div>
    )
}
