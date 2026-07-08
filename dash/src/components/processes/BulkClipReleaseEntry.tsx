import { useState, useRef } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    ButtonSet,
    TextInput,
    InlineNotification,
    Modal,
    Tile,
    Layer,
    InlineLoading,
    ComboBox,
    Tag,
    Stack,
} from '@carbon/react'
import {
    DataBase,
    Package,
    ArrowRight,
    Search,
    Renew,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { PayloadTable } from '@/components/carbon/process/PayloadTable'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface ScannedClip {
    clip_name: string;
    compound: string;
    spp_batch_number: string;
    qty: number;
}

export function BulkClipReleaseEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [scannedClips, setScannedClips] = useState<ScannedClip[]>([])
    const [barcodeInput, setBarcodeInput] = useState<string>('')
    const [operator, setOperator] = useState<string>('')
    const [isvalidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    const inputRef = useRef<HTMLInputElement>(null)
    const referenceIdRef = useRef<string | null>(null)

    // API Hooks
    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        { required_role: 'Mill Operator' } // Using same role for release
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []

    const { call: validateClip } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_clip_barcode')
    const { call: initializeSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: executeSubmissionStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')

    const handleScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        const barcode = barcodeInput.trim()
        if (!barcode || isvalidating) return

        if (scannedClips.find(c => c.clip_name === barcode)) {
            setError(`Clip ${barcode} is already in the list.`)
            setBarcodeInput('')
            return
        }

        setIsValidating(true)
        setError('')

        try {
            // Pass the current scanned barcodes to avoid duplicates in the same batch
            const res = await validateClip({
                barcode,
                draft_barcodes: JSON.stringify(scannedClips.map(c => c.clip_name))
            })
            const result = res?.message || res

            if (result?.ok) {
                const newClip: ScannedClip = {
                    clip_name: barcode,
                    compound: result.item_code,
                    spp_batch_number: result.spp_batch_no,
                    qty: result.qty
                }
                setScannedClips(prev => [newClip, ...prev])
                setBarcodeInput('')
                inputRef.current?.focus()
            } else {
                setError(result?.error || 'Invalid clip or already released')
            }
        } catch (err: any) {
            setError(err.message || 'Validation failed')
        } finally {
            setIsValidating(false)
        }
    }


    const removeClip = (clipName: string) => {
        setScannedClips(prev => prev.filter(c => c.clip_name !== clipName))
    }

    const handleRelease = async () => {
        if (scannedClips.length === 0 || isSubmitting || !operator) return

        setIsSubmitting(true)
        setError('')

        try {
            if (!referenceIdRef.current) referenceIdRef.current = `BCR-${Date.now()}`
            const referenceId = referenceIdRef.current

            const payload = {
                metadata: {
                    process_code: 'BULK_CLIP_RELEASE',
                    reference_id: referenceId,
                    run_as: operator
                },
                release_data: {
                    clips: scannedClips.map(c => c.clip_name)
                }
            }

            // 1. Initialize
            const initRes = await initializeSubmission({ payload })
            const initResult = initRes?.message || initRes
            if (initResult?.status !== 'Success') throw new Error(initResult?.message || 'Init failed')

            const { target_logs, reference_id } = initResult
            setSubmissionResult({
                status: 'Processing',
                reference_id,
                results: target_logs.map((tl: any) => ({ target: tl.target, status: 'Pending' }))
            })
            setShowSuccessModal(true)

            // 2. Execute concurrently
            const allResults = await Promise.all(
                target_logs.map(async (logInfo: any) => {
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) => r.target === logInfo.target ? { ...r, status: 'Processing' } : r)
                    }))
                    try {
                        const stepRes = await executeSubmissionStep({ log_name: logInfo.log_name, target_info: logInfo })
                        const stepResult = stepRes?.message || stepRes
                        const outcome = { target: logInfo.target, status: stepResult.status, result: stepResult.result }
                        setSubmissionResult((prev: any) => ({
                            ...prev,
                            results: prev.results.map((r: any) => r.target === logInfo.target ? { ...r, status: outcome.status } : r)
                        }))
                        return outcome
                    } catch (e: any) {
                        const outcome = { target: logInfo.target, status: 'Failed', result: { message: e.message } }
                        setSubmissionResult((prev: any) => ({
                            ...prev,
                            results: prev.results.map((r: any) => r.target === logInfo.target ? { ...r, status: 'Failed' } : r)
                        }))
                        return outcome
                    }
                })
            )

            // 3. Finalize Status
            const finalStatus = allResults.every(r => r.status === 'Success') ? 'Success'
                : allResults.some(r => r.status === 'Success') ? 'Partial Success' : 'Failed'

            setSubmissionResult(prev => ({ ...prev, status: finalStatus, released_count: scannedClips.length }))

        } catch (err: any) {
            setError(err.message || 'Release orchestrator failed')
        } finally {
            setIsSubmitting(false)
        }
    }

    const employeeItems = employeesList.map((emp: any) => ({
        id: emp.employee_id,
        label: `${emp.employee_name} (${emp.employee_id})`
    }))

    return (
        <ProcessScreen
            icon={Renew}
            title="Bulk Clip Release"
            subtitle="Inventory Recovery — Resource Cycle"
            date={format(new Date(), 'yyyy-MM-dd')}
            time={format(new Date(), 'HH:mm')}
            onCancel={onCancel}
            footerActions={
                <ButtonSet>
                    <Button kind="secondary" size="lg" onClick={() => onCancel?.()} disabled={isSubmitting}>
                        Back to dashboard
                    </Button>
                    <Button
                        kind="primary"
                        size="lg"
                        renderIcon={ArrowRight}
                        onClick={handleRelease}
                        disabled={scannedClips.length === 0 || isSubmitting || !operator}
                    >
                        {isSubmitting ? 'Processing…' : 'Unlock & return to inventory'}
                    </Button>
                </ButtonSet>
            }
        >
            <Tile>
                <div className="spp-field-row">
                    <Layer>
                        <ComboBox
                            id="bcr-operator"
                            size="lg"
                            titleText="Process operator"
                            items={employeeItems}
                            itemToString={(item: any) => item?.label ?? ''}
                            selectedItem={operator ? employeeItems.find((i: any) => i.id === operator) ?? null : null}
                            onChange={({ selectedItem }: any) => {
                                if (selectedItem) setOperator(selectedItem.id)
                            }}
                            placeholder="Select operator"
                        />
                    </Layer>
                    <Layer>
                        <form onSubmit={handleScan}>
                            <Stack gap={3}>
                                <TextInput
                                    id="bcr-barcode"
                                    ref={inputRef}
                                    size="lg"
                                    labelText="Scan asset barcode"
                                    placeholder={!operator ? 'Select operator first' : 'Scan clip to release'}
                                    value={barcodeInput}
                                    onChange={(e) => setBarcodeInput(e.target.value)}
                                    disabled={!operator || isvalidating}
                                    autoFocus
                                />
                                <Button
                                    kind="primary"
                                    type="submit"
                                    size="lg"
                                    renderIcon={Search}
                                    disabled={isvalidating || !operator || !barcodeInput}
                                >
                                    {isvalidating ? 'Checking…' : 'Tag asset'}
                                </Button>
                            </Stack>
                        </form>
                    </Layer>
                </div>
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

            <PayloadTable
                title="Assets queued for release"
                meta={`${scannedClips.length} clip${scannedClips.length !== 1 ? 's' : ''} queued`}
                columns={[
                    { key: 'seq', header: '#' },
                    { key: 'asset', header: 'Asset name' },
                    { key: 'compound', header: 'Compound' },
                    { key: 'batch', header: 'Batch' },
                    { key: 'qty', header: 'Available wt (kg)' },
                ]}
                rows={scannedClips.map((clip, index) => ({
                    id: clip.clip_name,
                    cells: {
                        seq: scannedClips.length - index,
                        asset: clip.clip_name,
                        compound: clip.compound,
                        batch: clip.spp_batch_number,
                        qty: clip.qty.toFixed(2),
                    },
                }))}
                onRemove={(id) => removeClip(id)}
                removeLabel="Remove clip"
                emptyTitle="Queue empty"
                emptyDescription="Scan a clip barcode above to add it to the release queue."
            />

            {/* Orchestration Status Modal */}
            <Modal
                open={showSuccessModal}
                onRequestClose={() => {
                    setShowSuccessModal(false)
                    setScannedClips([])
                    referenceIdRef.current = null
                    onComplete?.(submissionResult)
                }}
                primaryButtonText="Start next release batch"
                onRequestSubmit={() => {
                    setShowSuccessModal(false)
                    setScannedClips([])
                    referenceIdRef.current = null
                    inputRef.current?.focus()
                }}
                modalHeading={
                    submissionResult?.status === 'Success' ? 'Batch released' :
                    submissionResult?.status === 'Processing' ? 'Synchronising…' : 'Sync finished'
                }
                modalLabel="Orchestration status"
            >
                <Stack gap={5}>
                    <InlineNotification
                        kind={submissionResult?.status === 'Failed' ? 'error' : 'success'}
                        lowContrast
                        hideCloseButton
                        title={
                            submissionResult?.status === 'Processing'
                                ? 'Propagating asset updates…'
                                : submissionResult?.status === 'Success'
                                ? 'Assets marked available'
                                : 'Sync finished'
                        }
                        subtitle={`${scannedClips.length} clip${scannedClips.length !== 1 ? 's' : ''} processed · Reference ${submissionResult?.reference_id ?? ''}`}
                    />
                    {submissionResult?.results && (
                        <Stack gap={3}>
                            {submissionResult.results.map((res: any, idx: number) => (
                                <div key={idx} className="spp-row spp-row--between">
                                    <span>
                                        {res.target === 'Legacy'
                                            ? <DataBase size={16} />
                                            : <Package size={16} />}
                                        {' '}{res.target} system
                                    </span>
                                    {res.status === 'Pending' || res.status === 'Processing' ? (
                                        <InlineLoading description={res.status} />
                                    ) : (
                                        <Tag type={res.status === 'Success' ? 'green' : 'red'}>{res.status}</Tag>
                                    )}
                                </div>
                            ))}
                        </Stack>
                    )}
                </Stack>
            </Modal>
        </ProcessScreen>
    )
}
