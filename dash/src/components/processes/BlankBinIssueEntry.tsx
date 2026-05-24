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
            <div className="flex-1 space-y-4">
                {/* Employee Selection */}
                <Card className="border-slate-200 shadow-sm">
                    <CardContent className="p-4 space-y-3">
                        <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                            01. Employee
                        </Label>
                        <div className="flex gap-2">
                            <div className="relative flex-1">
                                <User className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                                <SearchableSelect
                                    placeholder="Select Operator..."
                                    options={employeesList.map((emp: any) => ({ value: emp.name, label: emp.employee_name || emp.name }))}
                                    value={operator}
                                    onChange={setOperator}
                                    className="pl-9 h-10 font-semibold text-slate-700 border-slate-200 focus:border-blue-500"
                                />
                            </div>
                        </div>
                    </CardContent>
                </Card>

                {/* Scan Area */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Left: Scan Sequence */}
                    <Card className="border-slate-200 shadow-sm">
                        <CardContent className="p-4 space-y-4">
                            {/* Step 2: Lot Scan */}
                            <div className={`space-y-2 p-3 rounded-sm border-2 transition-all ${activeJobCard ? 'border-emerald-500/30 bg-emerald-50/20' : 'border-slate-100'}`}>
                                <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                    02. Scan Production Lot
                                </Label>
                                <div className="flex gap-2">
                                    <div className="relative flex-1">
                                        <Barcode className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                                        <Input
                                            ref={lotInputRef}
                                            value={productionLotBarcode}
                                            onChange={e => setProductionLotBarcode(e.target.value)}
                                            placeholder="Scan lot barcode"
                                            className="pl-9 h-10 font-semibold text-lg text-blue-600 border-slate-200 focus:border-blue-500"
                                            onKeyDown={e => { if (e.key === 'Enter') handleLotScan() }}
                                            disabled={!!activeJobCard}
                                        />
                                    </div>
                                    <Button
                                        onClick={handleLotScan}
                                        disabled={!productionLotBarcode || isValidating || !!activeJobCard}
                                        className="h-10 px-6 bg-blue-600 hover:bg-blue-700 font-semibold uppercase tracking-widest text-[10px]"
                                    >
                                        {isValidating ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Lookup'}
                                    </Button>
                                </div>

                                {activeJobCard && (
                                    <div className="bg-slate-900 rounded-lg p-3 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <Badge className="bg-emerald-600 text-[10px] font-semibold uppercase">JC: {activeJobCard.name}</Badge>
                                            <span className="text-[10px] font-semibold uppercase text-emerald-400">Valid</span>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2 text-[10px] font-bold">
                                            <div className="text-slate-400 uppercase">Item</div>
                                            <div className="text-white uppercase">{activeJobCard.production_item}</div>
                                            <div className="text-slate-400 uppercase">Qty</div>
                                            <div className="text-blue-400 uppercase">{activeJobCard.for_quantity}</div>
                                            <div className="text-slate-400 uppercase">Press</div>
                                            <div className="text-white uppercase">{activeJobCard.workstation}</div>
                                            <div className="text-slate-400 uppercase">Mould</div>
                                            <div className="text-white uppercase">{activeJobCard.mould_reference}</div>
                                        </div>
                                        <IconButton
                                            aria-label="Clear job card"
                                            variant="ghost"
                                            onClick={() => { setActiveJobCard(null); setActiveBinData(null); }}
                                            className="h-8 w-8 text-slate-300 hover:text-red-500 absolute top-2 right-2"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </IconButton>
                                    </div>
                                )}
                            </div>

                            {/* Step 3: Bin Scan */}
                            <div className={`space-y-2 p-3 rounded-sm border-2 transition-all ${activeBinData ? 'border-emerald-500/30 bg-emerald-50/20' : 'border-slate-100 opacity-40'}`}>
                                <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                    03. Scan Bin
                                </Label>
                                <div className="flex gap-2">
                                    <div className="relative flex-1">
                                        <Box className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                                        <Input
                                            ref={binInputRef}
                                            value={binBarcode}
                                            onChange={e => setBinBarcode(e.target.value)}
                                            placeholder="Scan bin barcode"
                                            className="pl-9 h-10 font-semibold text-lg text-blue-600 border-slate-200 focus:border-blue-500"
                                            onKeyDown={e => { if (e.key === 'Enter') handleBinScan() }}
                                            disabled={!activeJobCard || !!activeBinData}
                                        />
                                    </div>
                                    <Button
                                        onClick={handleBinScan}
                                        disabled={!binBarcode || isValidating || !activeJobCard || !!activeBinData}
                                        className="h-10 px-6 bg-blue-600 hover:bg-blue-700 font-semibold uppercase tracking-widest text-[10px]"
                                    >
                                        {isValidating ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Validate'}
                                    </Button>
                                </div>

                                {activeBinData && (
                                    <div className="bg-slate-900 rounded-lg p-3 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <Badge className="bg-emerald-600 text-[10px] font-semibold uppercase">Bin: {activeBinData.name}</Badge>
                                            <span className="text-[10px] font-semibold uppercase text-emerald-400">Valid</span>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2 text-[10px] font-bold">
                                            <div className="text-slate-400 uppercase">Compound</div>
                                            <div className="text-white uppercase">{activeBinData.compound}</div>
                                            <div className="text-slate-400 uppercase">Batch</div>
                                            <div className="text-blue-400 uppercase">{activeBinData.spp_batch_number}</div>
                                            <div className="text-slate-400 uppercase">Bin Wt</div>
                                            <div className="text-white uppercase">{activeBinData.bin_weight} KG</div>
                                        </div>
                                        <IconButton
                                            aria-label="Clear bin"
                                            variant="ghost"
                                            onClick={() => setActiveBinData(null)}
                                            className="h-8 w-8 text-slate-300 hover:text-red-500 absolute top-2 right-2"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </IconButton>
                                    </div>
                                )}
                            </div>

                            {/* Add Button */}
                            <Button
                                onClick={handleAddDraft}
                                disabled={!activeJobCard || !activeBinData}
                                className="w-full h-12 bg-blue-600 hover:bg-blue-700 font-semibold uppercase tracking-widest text-[11px]"
                            >
                                <PlusCircle className="w-4 h-4 mr-2" />
                                Add Bin to Issue List
                            </Button>
                        </CardContent>
                    </Card>

                    {/* Right: Draft Table */}
                    <Card className="border-slate-200 shadow-sm flex flex-col overflow-hidden bg-white">
                        <div className="p-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
                            <div className="flex items-center gap-2">
                                <LayoutGrid className="w-4 h-4 text-blue-400" />
                                <span className="font-semibold uppercase tracking-tighter text-sm">Draft Issue</span>
                                <Badge className="bg-blue-600 text-[10px] font-semibold ml-2 rounded-md">{draftItems.length}</Badge>
                            </div>
                            <div className="flex items-center gap-3">
                                <span className="text-[10px] font-semibold uppercase text-slate-400 tracking-widest">Total Bin Weight</span>
                                <div className="bg-slate-800 px-3 py-1 rounded-lg text-emerald-400 font-semibold font-mono text-sm border border-slate-700">
                                    {totalBinWeight.toFixed(2)} Kgs
                                </div>
                            </div>
                        </div>

                        <div className="flex-1 overflow-auto bg-slate-50/30">
                            {draftItems.length === 0 ? (
                                <div className="h-full flex flex-col items-center justify-center p-12 text-center space-y-6">
                                    <div className="relative">
                                        <div className="absolute inset-0 bg-blue-500/10 blur-3xl rounded-full scale-150 animate-pulse" />
                                        <div className="relative h-24 w-24 rounded-sm bg-white border border-slate-100 flex items-center justify-center transform -rotate-6">
                                            <Box className="h-10 w-10 text-slate-200" />
                                        </div>
                                    </div>
                                    <div className="space-y-2 max-w-xs">
                                        <h4 className="text-sm font-semibold uppercase tracking-tight text-slate-900">No Bins Issued</h4>
                                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest leading-relaxed">
                                            Scan production lot and bin to build your issue manifest.
                                        </p>
                                    </div>
                                </div>
                            ) : (
                                <div className="divide-y divide-slate-100">
                                    {draftItems.map((asset, index) => (
                                        <div key={asset.id} className="p-4 hover:bg-white transition-all group flex items-center justify-between gap-6">
                                            <div className="flex items-center gap-4">
                                                <div className="h-10 w-10 rounded-sm bg-slate-900 text-white flex items-center justify-center font-semibold text-xs border-b-2 border-blue-600 shrink-0">
                                                    #{draftItems.length - index}
                                                </div>
                                                <div className="space-y-1">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-semibold text-slate-900 uppercase tracking-tighter text-lg">{asset.bin}</span>
                                                    </div>
                                                    <Badge variant="outline" className="text-[9px] font-semibold uppercase bg-white border-slate-200 text-slate-500 rounded-sm">
                                                        {asset.compound}
                                                    </Badge>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-8">
                                                <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-right">
                                                    <span className="text-[9px] font-semibold uppercase tracking-widest text-slate-300">Batch</span>
                                                    <span className="text-xs font-semibold text-slate-600 tracking-tighter">{asset.spp_batch_number}</span>
                                                    <span className="text-[9px] font-semibold uppercase tracking-widest text-slate-300">Weight</span>
                                                    <span className="text-xs font-semibold text-slate-600 tracking-tighter">{asset.bin_weight} KG</span>
                                                </div>
                                                <IconButton
                                                    aria-label="Remove item"
                                                    variant="destructive"
                                                    onClick={() => handleRemoveAsset(asset.id)}
                                                    className="opacity-0 group-hover:opacity-100 transition-all rounded-sm h-10 w-10 bg-red-500/10 text-red-500 border-0 hover:bg-red-500 hover:text-white"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </IconButton>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="p-4 bg-white border-t border-slate-100 flex items-center justify-between gap-4 shrink-0">
                            <Button
                                variant="ghost"
                                onClick={onCancel}
                                disabled={isSubmitting}
                                className="font-semibold uppercase tracking-widest text-[10px] text-slate-400 hover:text-slate-600 h-12 px-6"
                            >
                                Abort Process
                            </Button>

                            <Button
                                className="h-12 px-8 bg-slate-900 hover:bg-slate-800 text-white font-semibold uppercase tracking-widest text-[11px] rounded-sm/10 flex items-center gap-3 transition-all active:scale-95"
                                onClick={handleSubmit}
                                disabled={draftItems.length === 0 || isSubmitting}
                            >
                                {isSubmitting ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                                        Processing...
                                    </>
                                ) : (
                                    <>
                                        Commit Issue
                                        <div className="p-1.5 bg-blue-600 rounded-lg">
                                            <ArrowRight className="w-3 h-3 text-white" />
                                        </div>
                                    </>
                                )}
                            </Button>
                        </div>
                    </Card>
                </div>

                {error && (
                    <Alert variant="destructive" className="bg-red-50 border-red-200 rounded-sm">
                        <AlertCircle className="h-4 w-4 text-red-600" />
                        <AlertDescription className="text-xs font-bold text-red-700 uppercase tracking-tight leading-none pl-2">
                            {error}
                        </AlertDescription>
                    </Alert>
                )}
            </div>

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
