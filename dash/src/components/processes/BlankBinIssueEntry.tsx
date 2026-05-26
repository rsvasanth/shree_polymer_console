import { useState, useRef, useEffect } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/shared/IconButton'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Separator } from '@/components/ui/separator'
import {
    CheckCircle2,
    AlertCircle,
    Barcode,
    Trash2,
    Package,
    ArrowRight,
    Loader2,
    Box,
    User,
    Calendar,
    Clock,
    PlusCircle,
    LayoutGrid,
    Scale,
    MapPin
} from 'lucide-react'
import { format } from 'date-fns'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import { SearchableSelect } from '@/components/ui/searchable-select'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface BBIDraftItem {
    id: string;
    lot_number: string;
    scan_bin: string;
    job_card: string;
    production_item: string;
    qty_to_manufacture: number;
    press: string;
    mould: string;
    bin: string;
    bin_weight: number;
    compound: string;
    spp_batch_number: string;
    qty: number;
}

export function BlankBinIssueEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [draftItems, setDraftItems] = useState<BBIDraftItem[]>([])
    const [operator, setOperator] = useState<string>('')

    // Scan states
    const [productionLotBarcode, setProductionLotBarcode] = useState<string>('')
    const [binBarcode, setBinBarcode] = useState<string>('')

    // Active scan resolution
    const [activeJobCard, setActiveJobCard] = useState<any>(null)
    const [activeBinData, setActiveBinData] = useState<any>(null)

    const [isValidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    // Live clock — updates every minute
    const [now, setNow] = useState<Date>(new Date())
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 60_000)
        return () => clearInterval(timer)
    }, [])

    const lotInputRef = useRef<HTMLInputElement>(null)
    const binInputRef = useRef<HTMLInputElement>(null)

    // API Hooks
    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        { required_role: 'Blanker', fallback_to_active: 1 }
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []

    const { call: initializeSubmission } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.initialize_submission'
    )
    const { call: executeSubmissionStep } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.execute_submission_step'
    )
    const { call: validateBBI } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_blank_issue_barcode'
    )

    const handleLotScan = async () => {
        if (!productionLotBarcode.trim()) return

        setIsValidating(true)
        setError('')

        try {
            const result = await validateBBI({
                barcode: productionLotBarcode,
                scan_type: 'scan_lot_number',
                docname: '',
                production_item: null
            })

            const resp = result?.message || result

            if (resp?.ok === true) {
                setActiveJobCard(resp.message)
                setProductionLotBarcode('')
                setTimeout(() => binInputRef.current?.focus(), 100)
            } else {
                setError(resp?.error || 'Lot lookup failed')
                setActiveJobCard(null)
            }
        } catch (e: any) {
            setError(e.message || 'Failed to validate lot number')
            setActiveJobCard(null)
        } finally {
            setIsValidating(false)
        }
    }

    const handleBinScan = async () => {
        if (!binBarcode.trim() || !activeJobCard) return

        setIsValidating(true)
        setError('')

        try {
            const result = await validateBBI({
                barcode: binBarcode,
                scan_type: 'scan_bin',
                docname: '',
                production_item: activeJobCard.production_item
            })

            const resp = result?.message || result

            if (resp?.ok === true) {
                setActiveBinData(resp.message)
                setBinBarcode('')
            } else {
                setError(resp?.error || 'Bin validation failed')
                setActiveBinData(null)
            }
        } catch (e: any) {
            setError(e.message || 'Failed to validate bin')
            setActiveBinData(null)
        } finally {
            setIsValidating(false)
        }
    }

    const handleAddDraft = () => {
        if (!activeJobCard || !activeBinData) return
        if (draftItems.length > 0) {
            setError('Submit the current bin issue before adding another bin.')
            return
        }

        const newItem: BBIDraftItem = {
            id: `BBI-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            lot_number: activeJobCard.lot_number || productionLotBarcode,
            scan_bin: activeBinData.barcode_text || activeBinData.name,
            job_card: activeJobCard.name,
            production_item: activeJobCard.production_item,
            qty_to_manufacture: activeJobCard.for_quantity,
            press: activeJobCard.workstation,
            mould: activeJobCard.mould_reference,
            bin: activeBinData.name || binBarcode,
            bin_weight: activeBinData.bin_weight,
            compound: activeBinData.compound,
            spp_batch_number: activeBinData.spp_batch_number,
            qty: activeBinData.qty,
        }

        setDraftItems(prev => [...prev, newItem])
        setActiveJobCard(null)
        setActiveBinData(null)
        setTimeout(() => lotInputRef.current?.focus(), 100)
    }

    const handleRemoveAsset = (id: string) => {
        setDraftItems(prev => prev.filter(item => item.id !== id))
    }

    const handleSubmit = async () => {
        if (draftItems.length === 0 || !operator) return

        setIsSubmitting(true)
        setError('')

        try {
            const payload = {
                metadata: {
                    process_code: 'BLANK_BIN_ISSUE',
                    reference_id: `BBI-${Date.now()}`,
                    run_as: operator,
                },
                context: {
                    operator_id: operator,
                    scan_production_lot: draftItems[0]?.lot_number,
                    scan_bin: draftItems[0]?.scan_bin,
                    job_card: draftItems[0]?.job_card,
                    production_item: draftItems[0]?.production_item,
                    qty_to_manufacture: draftItems[0]?.qty_to_manufacture,
                    press: draftItems[0]?.press,
                    mould: draftItems[0]?.mould,
                    bin: draftItems[0]?.bin,
                    asset_name: draftItems[0]?.bin,
                    bin_weight: draftItems[0]?.bin_weight,
                    compound: draftItems[0]?.compound,
                    spp_batch_number: draftItems[0]?.spp_batch_number,
                    qty: draftItems[0]?.qty,
                    items: draftItems.map(d => ({
                        job_card: d.job_card,
                        production_item: d.production_item,
                        qty_to_manufacture: d.qty_to_manufacture,
                        press: d.press,
                        mould: d.mould,
                        bin: d.bin,
                        asset_name: d.bin,
                        bin_weight: d.bin_weight,
                        compound: d.compound,
                        spp_batch_number: d.spp_batch_number,
                        qty: d.qty,
                        is_completed: 0,
                    })),
                },
            }

            const initRes = await initializeSubmission({ payload })
            const initResult = initRes?.message || initRes
            if (initResult?.status !== 'Success') {
                throw new Error(initResult?.message || 'Initialization failed')
            }

            const { target_logs, reference_id } = initResult
            setSubmissionResult({
                status: 'Processing',
                reference_id,
                results: target_logs.map((tl: any) => ({ target: tl.target, status: 'Pending' })),
            })
            setShowSuccessModal(true)

            await Promise.all(
                target_logs.map(async (logInfo: any) => {
                    const stepRes = await executeSubmissionStep({
                        log_name: logInfo.log_name,
                        target_info: logInfo,
                    })
                    const stepResult = stepRes?.message || stepRes
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) =>
                            r.target === logInfo.target
                                ? { ...r, status: stepResult?.status || 'Failed' }
                                : r
                        ),
                    }))
                })
            )
        } catch (e: any) {
            setError(e.message || 'Submission failed')
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleSuccessClose = () => {
        setShowSuccessModal(false)
        setDraftItems([])
        setSubmissionResult(null)
        if (onComplete) onComplete(submissionResult)
    }

    const totalBinWeight = draftItems.reduce((sum, item) => sum + (item.bin_weight || 0), 0)
    return (
        <ProcessScreen
            icon={Package}
            title="Blank Bin Issue"
            subtitle="Issue Compound Bins to Moulding"
            date={format(now, 'yyyy-MM-dd')}
            time={format(now, 'HH:mm')}
            onCancel={onCancel}
            bodyScrollable
        >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-full min-h-0 items-stretch flex-1">
                {/* Left Column: Form & Scans (takes 7 cols) */}
                <div className="lg:col-span-7 flex flex-col gap-5 bg-white p-6 border border-slate-200/60 rounded-sm shadow-sm">
                    {/* Header */}
                    <div className="flex flex-col gap-1">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest leading-none">Process Sequence</span>
                        <h2 className="text-base font-extrabold text-slate-900 leading-tight">Operator & Bin Scanning</h2>
                    </div>
                    
                    <Separator className="bg-slate-100" />

                    {/* Step 1: Employee Selection */}
                    <div className="space-y-2">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            01. Select Employee / Operator
                        </label>
                        <div className="relative">
                            <User className="absolute left-3 top-3 h-4 w-4 text-slate-400 z-10" />
                            <SearchableSelect
                                placeholder="Select Operator..."
                                options={employeesList.map((emp: any) => ({ value: emp.name, label: emp.employee_name || emp.name }))}
                                value={operator}
                                onChange={setOperator}
                                className="pl-10 h-11 font-semibold text-slate-700 border-slate-200 focus:border-primary bg-slate-50/50 hover:bg-slate-50 transition-all rounded-sm"
                            />
                        </div>
                    </div>

                    {/* Step 2: Lot Scan */}
                    <div className={`space-y-3 transition-all duration-200 ${operator ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            02. Scan Production Lot Barcode
                        </label>
                        <div className="flex gap-2">
                            <div className="relative flex-1">
                                <Barcode className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                                <Input
                                    ref={lotInputRef}
                                    value={productionLotBarcode}
                                    onChange={e => setProductionLotBarcode(e.target.value)}
                                    placeholder="Enter or scan production lot lot..."
                                    className="pl-10 h-11 font-mono text-sm font-bold text-primary border-slate-200 focus:border-primary bg-slate-50/50 hover:bg-slate-50 transition-all rounded-sm uppercase"
                                    onKeyDown={e => { if (e.key === 'Enter') handleLotScan() }}
                                    disabled={!!activeJobCard}
                                />
                            </div>
                            <Button
                                onClick={handleLotScan}
                                disabled={!productionLotBarcode || isValidating || !!activeJobCard}
                                className="h-11 px-6 bg-primary hover:bg-primary/90 text-primary-foreground font-bold uppercase tracking-wider text-[10px] rounded-sm transition-all"
                            >
                                {isValidating ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Lookup'}
                            </Button>
                        </div>

                        {activeJobCard && (
                            <div className="bg-success-soft/30 border border-success/20 rounded-sm p-4 space-y-3 relative animate-in fade-in duration-200">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className="h-2 w-2 rounded-full bg-success animate-pulse" />
                                        <span className="font-mono text-xs font-bold text-success select-all">Job Card: {activeJobCard.name}</span>
                                    </div>
                                    <Badge className="bg-success text-white text-[9px] font-bold uppercase border-none py-0 h-4 rounded-sm">Valid</Badge>
                                </div>
                                <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-[11px] font-semibold text-slate-600">
                                    <div>
                                        <span className="text-[9px] font-bold text-slate-400 uppercase block tracking-wider leading-none mb-1">Item to Manufacture</span>
                                        <span className="text-slate-800 font-bold select-all uppercase">{activeJobCard.production_item}</span>
                                    </div>
                                    <div>
                                        <span className="text-[9px] font-bold text-slate-400 uppercase block tracking-wider leading-none mb-1">Target Qty</span>
                                        <span className="text-slate-800 font-bold select-all">{activeJobCard.for_quantity} <span className="text-slate-400 font-medium">Nos</span></span>
                                    </div>
                                    <div className="col-span-2 border-t border-slate-100 pt-2 grid grid-cols-2 gap-2 mt-1">
                                        <div>
                                            <span className="text-[9px] font-bold text-slate-400 uppercase block tracking-wider leading-none mb-1">Press / Workstation</span>
                                            <span className="text-slate-700 select-all font-semibold uppercase">{activeJobCard.workstation}</span>
                                        </div>
                                        <div>
                                            <span className="text-[9px] font-bold text-slate-400 uppercase block tracking-wider leading-none mb-1">Mould Reference</span>
                                            <span className="text-slate-700 select-all font-semibold uppercase">{activeJobCard.mould_reference || 'N/A'}</span>
                                        </div>
                                    </div>
                                </div>
                                <IconButton
                                    aria-label="Clear job card"
                                    variant="ghost"
                                    onClick={() => { setActiveJobCard(null); setActiveBinData(null); }}
                                    className="h-8 w-8 text-slate-400 hover:text-danger hover:bg-danger-soft/20 absolute top-2 right-2 rounded-sm"
                                >
                                    <Trash2 className="w-4 h-4" />
                                </IconButton>
                            </div>
                        )}
                    </div>

                    {/* Step 3: Bin Scan */}
                    <div className={`space-y-3 transition-all duration-200 ${activeJobCard ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            03. Scan Compound Bin Barcode
                        </label>
                        <div className="flex gap-2">
                            <div className="relative flex-1">
                                <Box className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                                <Input
                                    ref={binInputRef}
                                    value={binBarcode}
                                    onChange={e => setBinBarcode(e.target.value)}
                                    placeholder="Enter or scan compound bin barcode..."
                                    className="pl-10 h-11 font-mono text-sm font-bold text-primary border-slate-200 focus:border-primary bg-slate-50/50 hover:bg-slate-50 transition-all rounded-sm uppercase"
                                    onKeyDown={e => { if (e.key === 'Enter') handleBinScan() }}
                                    disabled={!activeJobCard || !!activeBinData}
                                />
                            </div>
                            <Button
                                onClick={handleBinScan}
                                disabled={!binBarcode || isValidating || !activeJobCard || !!activeBinData}
                                className="h-11 px-6 bg-primary hover:bg-primary/90 text-primary-foreground font-bold uppercase tracking-wider text-[10px] rounded-sm transition-all"
                            >
                                {isValidating ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Validate'}
                            </Button>
                        </div>

                        {activeBinData && (
                            <div className="bg-success-soft/30 border border-success/20 rounded-sm p-4 space-y-3 relative animate-in fade-in duration-200">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className="h-2 w-2 rounded-full bg-success animate-pulse" />
                                        <span className="font-mono text-xs font-bold text-success select-all">Bin: {activeBinData.name}</span>
                                    </div>
                                    <Badge className="bg-success text-white text-[9px] font-bold uppercase border-none py-0 h-4 rounded-sm">Valid</Badge>
                                </div>
                                <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-[11px] font-semibold text-slate-600">
                                    <div>
                                        <span className="text-[9px] font-bold text-slate-400 uppercase block tracking-wider leading-none mb-1">Compound Code</span>
                                        <span className="text-slate-800 font-bold select-all uppercase">{activeBinData.compound}</span>
                                    </div>
                                    <div>
                                        <span className="text-[9px] font-bold text-slate-400 uppercase block tracking-wider leading-none mb-1">SPP Batch Number</span>
                                        <span className="text-primary font-mono font-bold select-all">{activeBinData.spp_batch_number}</span>
                                    </div>
                                    <div className="col-span-2 border-t border-slate-100 pt-2 grid grid-cols-2 gap-2 mt-1">
                                        <div>
                                            <span className="text-[9px] font-bold text-slate-400 uppercase block tracking-wider leading-none mb-1">Bin Net Weight</span>
                                            <span className="text-slate-800 font-black tabular-nums">{activeBinData.bin_weight} <span className="text-slate-400 font-medium">Kg</span></span>
                                        </div>
                                        <div>
                                            <span className="text-[9px] font-bold text-slate-400 uppercase block tracking-wider leading-none mb-1">Bin Qty</span>
                                            <span className="text-slate-700 font-semibold">{activeBinData.qty}</span>
                                        </div>
                                    </div>
                                </div>
                                <IconButton
                                    aria-label="Clear bin"
                                    variant="ghost"
                                    onClick={() => setActiveBinData(null)}
                                    className="h-8 w-8 text-slate-400 hover:text-danger hover:bg-danger-soft/20 absolute top-2 right-2 rounded-sm"
                                >
                                    <Trash2 className="w-4 h-4" />
                                </IconButton>
                            </div>
                        )}
                    </div>

                    <Separator className="bg-slate-100 my-1" />

                    {/* Add to Issue List Button */}
                    <Button
                        onClick={handleAddDraft}
                        disabled={!activeJobCard || !activeBinData}
                        className="w-full h-12 bg-primary hover:bg-primary/90 text-primary-foreground font-extrabold uppercase tracking-widest text-[11px] rounded-sm transition-all"
                    >
                        <PlusCircle className="w-4 h-4 mr-2" />
                        Add Bin to Issue List
                    </Button>
                </div>

                {/* Right Column: Draft Table & Actions (takes 5 cols) */}
                <div className="lg:col-span-5 flex flex-col bg-white border border-slate-200/60 rounded-sm shadow-sm overflow-hidden">
                    {/* Header */}
                    <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0">
                        <div className="flex items-center gap-2">
                            <LayoutGrid className="w-4 h-4 text-primary" />
                            <span className="font-extrabold uppercase tracking-wider text-xs text-slate-700">Draft Issue</span>
                            <Badge className="bg-primary/10 text-primary border-none text-[10px] font-bold ml-1 rounded-sm px-2 py-0.5">{draftItems.length}</Badge>
                        </div>
                        <div className="flex items-center gap-3">
                            <span className="text-[9px] font-bold uppercase text-slate-400 tracking-wider">Total Weight</span>
                            <div className="bg-success-soft px-2.5 py-1 rounded-sm text-success font-bold font-mono text-xs border border-success/15">
                                {totalBinWeight.toFixed(2)} Kgs
                            </div>
                        </div>
                    </div>

                    {/* Content List Area */}
                    <div className="flex-1 overflow-auto bg-slate-50/30">
                        {draftItems.length === 0 ? (
                            <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-4">
                                <div className="relative">
                                    <div className="absolute inset-0 bg-primary/5 blur-3xl rounded-full scale-150 animate-pulse" />
                                    <div className="relative h-20 w-20 rounded-sm bg-white border border-slate-200/60 flex items-center justify-center transform -rotate-3 shadow-sm">
                                        <Box className="h-8 w-8 text-slate-300" />
                                    </div>
                                </div>
                                <div className="space-y-1.5 max-w-xs">
                                    <h4 className="text-xs font-bold uppercase text-slate-800">No Bins Issued</h4>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest leading-relaxed">
                                        Scan production lot and bin to build your issue manifest.
                                    </p>
                                </div>
                            </div>
                        ) : (
                            <div className="divide-y divide-slate-100">
                                {draftItems.map((asset, index) => (
                                    <div key={asset.id} className="p-4 hover:bg-white transition-all group flex items-center justify-between gap-4">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="h-8 w-8 rounded-sm bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-xs shrink-0 border border-slate-200">
                                                #{draftItems.length - index}
                                            </div>
                                            <div className="space-y-1 min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-extrabold text-slate-800 uppercase tracking-tight text-sm truncate">{asset.bin}</span>
                                                </div>
                                                <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400 truncate max-w-[160px]">
                                                    {asset.compound}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-4 shrink-0">
                                            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-right font-semibold">
                                                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Batch</span>
                                                <span className="text-[11px] font-mono text-slate-700 font-bold">{asset.spp_batch_number}</span>
                                                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Weight</span>
                                                <span className="text-[11px] text-slate-700 font-extrabold tabular">{asset.bin_weight} Kg</span>
                                            </div>
                                            <IconButton
                                                aria-label="Remove item"
                                                variant="destructive"
                                                onClick={() => handleRemoveAsset(asset.id)}
                                                className="opacity-0 group-hover:opacity-100 transition-all rounded-sm h-8 w-8 bg-danger-soft text-danger border-none hover:bg-danger hover:text-white"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </IconButton>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Footer Actions */}
                    <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-between gap-4 shrink-0">
                        <Button
                            variant="ghost"
                            onClick={onCancel}
                            disabled={isSubmitting}
                            className="font-bold uppercase tracking-wider text-[10px] text-slate-400 hover:text-slate-700 hover:bg-slate-50 h-11 px-4 rounded-sm"
                        >
                            Abort Process
                        </Button>

                        <Button
                            className="h-11 px-6 bg-primary hover:bg-primary/90 text-primary-foreground font-extrabold uppercase tracking-widest text-[11px] rounded-sm flex items-center gap-2 transition-all active:scale-[0.98]"
                            onClick={handleSubmit}
                            disabled={draftItems.length === 0 || isSubmitting}
                        >
                            {isSubmitting ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin text-primary-foreground" />
                                    Processing...
                                </>
                            ) : (
                                <>
                                    Commit Issue
                                    <div className="p-1 bg-white/20 rounded-sm">
                                        <ArrowRight className="w-3.5 h-3.5 text-white" />
                                    </div>
                                </>
                            )}
                        </Button>
                    </div>
                </div>
            </div>

            {error && (
                <Alert variant="destructive" className="bg-red-50 border-red-200 rounded-sm shrink-0">
                    <AlertCircle className="h-4 w-4 text-red-600" />
                    <AlertDescription className="text-xs font-bold text-red-700 uppercase tracking-tight pl-2">
                        {error}
                    </AlertDescription>
                </Alert>
            )}

            {/* Success Modal */}
            <Dialog open={showSuccessModal} onOpenChange={handleSuccessClose}>
                <DialogContent className="sm:max-w-md bg-slate-900 border-slate-800 text-white">
                    <div className="flex flex-col items-center justify-center p-8 text-center space-y-6">
                        <div className="relative">
                            <div className="absolute inset-0 bg-emerald-500/20 blur-3xl rounded-full scale-150 animate-pulse" />
                            <div className="relative h-20 w-20 rounded-full bg-emerald-500 flex items-center justify-center/20">
                                <CheckCircle2 className="w-10 h-10 text-white" />
                            </div>
                        </div>
                        <div className="space-y-2">
                            <h3 className="text-2xl font-semibold uppercase tracking-tighter leading-none">Bin Issue Committed</h3>
                            <p className="text-xs font-bold text-slate-400 uppercase tracking-widest opacity-70 leading-relaxed max-w-[200px]">
                                Bin reservation queued for Ops synchronization.
                            </p>
                        </div>
                        <Button
                            onClick={handleSuccessClose}
                            className="w-full h-12 bg-white text-slate-900 hover:bg-slate-100 font-semibold uppercase tracking-widest rounded-sm"
                        >
                            Return to Desk
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </ProcessScreen>
    )
}
