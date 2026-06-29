import { useState, useRef, useEffect, useMemo } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'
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
    Database,
    Package,
    ArrowRight,
    Search,
    Loader2,
    Box,
    User,
    Calendar,
    Clock,
    PlusCircle,
    SearchCheck,
    LayoutGrid,
    Backpack,
    Scale,
    Layers
} from 'lucide-react'
import { format } from 'date-fns'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { SearchableSelect } from '@/components/ui/searchable-select'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'
import { flt } from '@/lib/utils'

interface BlankingDraftItem {
    id: string; // Unique UI ID
    sheeting_clip: string;
    compound: string;
    spp_batch_number: string;
    batch_no?: string;
    bin_code: string;
    bin_weight: number;
    gross_weight: number;
    net_weight: number;
    item_to_produce: string;
}

function getFrappeErrorMessage(err: any, fallback: string) {
    const responseData = err?.response?.data || err?.data || {}
    const serverMessages = responseData?._server_messages || err?._server_messages
    if (serverMessages) {
        try {
            const parsed = JSON.parse(serverMessages)
            const first = Array.isArray(parsed) ? parsed[0] : parsed
            const message = typeof first === 'string' ? JSON.parse(first)?.message : first?.message
            if (message) return message
        } catch {
            if (typeof serverMessages === 'string') return serverMessages
        }
    }

    return (
        responseData?.message?.error ||
        responseData?.message?.message ||
        responseData?.exception ||
        err?.message ||
        fallback
    )
}

export function BlankingDCEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {
    const { template } = useProcessTemplate(processCode)
    const processConfig = useMemo(() => {
        try {
            return template?.custom_config ? JSON.parse(template.custom_config) : {}
        } catch {
            return {}
        }
    }, [template])
    const itemGroups: string[] = processConfig.item_groups || ['Mat']

    const [draftItems, setDraftItems] = useState<BlankingDraftItem[]>([])
    const [operator, setOperator] = useState<string>('')
    const [itemToProduce, setItemToProduce] = useState<string>('')
    
    // Scan states
    const [clipBarcode, setClipBarcode] = useState<string>('')
    const [binBarcode, setBinBarcode] = useState<string>('')
    const [grossWeight, setGrossWeight] = useState<string>('')
    
    // Active scan resolution
    const [activeClipData, setActiveClipData] = useState<any>(null)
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

    const clipInputRef = useRef<HTMLInputElement>(null)
    const binInputRef = useRef<HTMLInputElement>(null)
    const weightInputRef = useRef<HTMLInputElement>(null)
    const referenceIdRef = useRef<string | null>(null)

    // API Hooks
    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        { required_role: 'Blanker', fallback_to_active: 1 }
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []
    
    const { data: availableItems } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_items',
        { item_groups: JSON.stringify(itemGroups) },
        `items_${processCode}_${JSON.stringify(itemGroups)}`,
        { revalidateOnFocus: false, revalidateOnMount: true }
    )
    const itemsList = Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message || []

    const { call: validateClip } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_blanking_clip_barcode')
    const { call: validateBin } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_blanking_bin_barcode')
    const { call: initializeSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: executeSubmissionStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')

    const handleClipScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        const barcode = clipBarcode.trim()
        if (!barcode || isValidating) return

        if (!operator || !itemToProduce) {
            setError('Please select operator and item before scanning.')
            return
        }
        
        if (draftItems.find(d => d.sheeting_clip === barcode)) {
            setError(`Clip ${barcode} has already been scanned.`)
            setClipBarcode('')
            return
        }

        setIsValidating(true)
        setError('')

        try {
            const res = await validateClip({ barcode, item_to_produce: itemToProduce })
            const result = res?.message || res

            if (result?.ok) {
                setActiveClipData(result)
                setTimeout(() => binInputRef.current?.focus(), 100)
            } else {
                setError(result?.error || 'Invalid clip')
            }
        } catch (err: any) {
            setError(getFrappeErrorMessage(err, 'Clip validation failed'))
        } finally {
            setIsValidating(false)
        }
    }

    const handleBinScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        const barcode = binBarcode.trim()
        if (!barcode || isValidating) return

        setIsValidating(true)
        setError('')

        try {
            const res = await validateBin({ barcode })
            const result = res?.message || res

            if (result?.ok) {
                // FIX: Dedup against resolved bin_code (not raw scan barcode)
                // Handles cases where "BLB 1" and "BLB -00001" resolve to the same bin
                if (draftItems.find(d => d.bin_code === result.bin_code)) {
                    setError(`Bin ${result.bin_code} is already in the draft list.`)
                    setBinBarcode('')
                    return
                }
                setActiveBinData(result)
                setTimeout(() => weightInputRef.current?.focus(), 100)
            } else {
                setError(result?.error || 'Invalid bin')
            }
        } catch (err: any) {
            setError(getFrappeErrorMessage(err, 'Bin validation failed'))
        } finally {
            setIsValidating(false)
        }
    }

    const handleAddDraft = () => {
        if (!activeClipData || !activeBinData) {
            setError('Scan a valid clip and blanking bin before adding weight.')
            return
        }

        const gw = parseFloat(grossWeight)
        if (isNaN(gw) || gw <= 0) {
            setError('Please enter a valid Gross Weight')
            return
        }
        
        if (gw <= activeBinData.bin_weight) {
            setError(`Gross Weight must be greater than Bin Tare Weight (${activeBinData.bin_weight} Kgs)`)
            return
        }
        
        const nw = gw - activeBinData.bin_weight
        
        if (nw > activeClipData.qty) {
            setError(`Net weight (${nw.toFixed(2)} Kgs) exceeds available clip quantity (${activeClipData.qty} Kgs)`)
            return
        }
        
        const draft: BlankingDraftItem = {
            id: Math.random().toString(36).substring(2, 15) + Date.now().toString(36),
            sheeting_clip: activeClipData.sheeting_clip,
            compound: activeClipData.compound,
            spp_batch_number: activeClipData.spp_batch_number,
            bin_code: activeBinData.bin_code,
            bin_weight: activeBinData.bin_weight,
            gross_weight: gw,
            net_weight: nw,
            item_to_produce: itemToProduce
        }
        
        setDraftItems(prev => [draft, ...prev])
        
        setActiveClipData(null)
        setActiveBinData(null)
        setClipBarcode('')
        setBinBarcode('')
        setGrossWeight('')
        setError('')
        
        setTimeout(() => clipInputRef.current?.focus(), 100)
    }

    const handleRemoveAsset = (id: string) => {
        setDraftItems(prev => prev.filter(a => a.id !== id))
    }

    const clearActiveScan = () => {
        setActiveClipData(null)
        setActiveBinData(null)
        setClipBarcode('')
        setBinBarcode('')
        setGrossWeight('')
        setTimeout(() => clipInputRef.current?.focus(), 100)
    }

    const handleSubmit = async () => {
        if (draftItems.length === 0 || !operator || !itemToProduce) return

        setIsSubmitting(true)
        setError('')

        try {
            if (!referenceIdRef.current) referenceIdRef.current = `BDC-${Date.now()}`
            const referenceId = referenceIdRef.current

            const payload = {
                metadata: {
                    process_code: 'BLANKING_DC_ENTRY',
                    reference_id: referenceId,
                    run_as: operator,
                    produced_item: itemToProduce,
                },
                item_to_produce: itemToProduce,
                items: draftItems.map(d => ({
                    sheeting_clip: d.sheeting_clip,
                    compound: d.compound,
                    spp_batch_number: d.spp_batch_number,
                    bin_code: d.bin_code,
                    bin_weight: d.bin_weight,
                    gross_weight: d.gross_weight,
                    net_weight: d.net_weight,
                    item_to_produce: d.item_to_produce,
                })),
            }

            // Step 1: Initialize — creates Console audit record + pending sync logs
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

            // Step 2: Execute each sync target (Bridge + Ops) concurrently
            await Promise.all(
                target_logs.map(async (logInfo: any) => {
                    setSubmissionResult((prev: any) => ({
                        ...prev,
                        results: prev.results.map((r: any) =>
                            r.target === logInfo.target ? { ...r, status: 'Processing' } : r
                        ),
                    }))
                    try {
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
                    } catch (e: any) {
                        setSubmissionResult((prev: any) => ({
                            ...prev,
                            results: prev.results.map((r: any) =>
                                r.target === logInfo.target ? { ...r, status: 'Failed' } : r
                            ),
                        }))
                    }
                })
            )

            setSubmissionResult((prev: any) => ({ ...prev, status: 'Completed' }))
        } catch (err: any) {
            setError(err.message || 'Submission failed')
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleSuccessClose = () => {
        referenceIdRef.current = null
        setShowSuccessModal(false)
        onComplete?.()
    }

    const totalNetWeight = draftItems.reduce((acc, curr) => acc + curr.net_weight, 0)

    return (
        <ProcessScreen
            icon={Layers}
            title="Blanking DC Entry"
            subtitle="Consolidate Clips into Blanking Bins"
            date={format(now, 'yyyy-MM-dd')}
            time={format(now, 'HH:mm')}
            onCancel={onCancel}
        >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                        <Label className="text-mini uppercase font-semibold text-slate-400 tracking-widest flex items-center gap-1.5 opacity-80">
                            <User className="w-3.5 h-3.5" /> Operator
                        </Label>
                        <SearchableSelect
                            options={employeesList.map((e: any) => ({ value: e.name, label: e.employee_name || e.name }))}
                            value={operator}
                            onChange={setOperator}
                            placeholder="Select operator..."
                            className="bg-slate-900 border-slate-700 text-white"
                        />
                    </div>
                    <div className="space-y-1.5">
                        <Label className="text-mini uppercase font-semibold text-slate-400 tracking-widest flex items-center gap-1.5 opacity-80">
                            <Package className="w-3.5 h-3.5" /> Item To Produce
                            {/* FIX: Show lock indicator when rows are in draft */}
                            {draftItems.length > 0 && (
                                <span className="ml-auto text-[9px] font-semibold uppercase tracking-widest text-amber-500 bg-amber-500/10 px-2 py-0.5 rounded-sm border border-amber-500/20">
                                    Locked
                                </span>
                            )}
                        </Label>
                        <SearchableSelect
                            options={itemsList.map((e: any) => ({
                                value: e.name,
                                label: e.item_code || e.name,
                            }))}
                            value={itemToProduce}
                            onChange={setItemToProduce}
                            placeholder="Select item..."
                            className="bg-slate-900 border-slate-700 text-white"
                            disabled={draftItems.length > 0}
                        />
                    </div>
                </div>

            <div className="flex-1 flex flex-col md:flex-row gap-4 overflow-hidden">
                {/* Left Side: Scan & Entry */}
                <div className="w-full md:w-[400px] flex flex-col gap-4 overflow-auto shrink-0">
                    <Card className="border-slate-200 shadow-sm">
                        <div className="p-4 bg-slate-900 text-white rounded-t-xl flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <SearchCheck className="w-4 h-4 text-blue-400" />
                                <span className="font-semibold uppercase tracking-tighter text-sm">Scan Sequence</span>
                            </div>
                            <div className="text-[10px] font-semibold uppercase text-slate-400 tracking-widest">
                                Step {activeBinData ? '3' : activeClipData ? '2' : '1'}/3
                            </div>
                        </div>
                        <CardContent className="p-4 space-y-5 bg-white">
                            {/* Step 1: Clip */}
                            <div className={`space-y-2 p-3 rounded-sm border-2 transition-all ${!activeClipData ? 'border-blue-500/30 bg-blue-50/20' : 'border-emerald-500/20 bg-emerald-50/20'}`}>
                                <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500 flex justify-between items-center">
                                    <span>01. Sheeting Clip</span>
                                    {activeClipData && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                                </Label>
                                {!activeClipData ? (
                                    <form onSubmit={handleClipScan} className="flex gap-2">
                                        <div className="relative flex-1">
                                            <Barcode className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                                            <Input
                                                ref={clipInputRef}
                                                value={clipBarcode}
                                                onChange={e => setClipBarcode(e.target.value)}
                                                placeholder="Scan clip barcode..."
                                                className="pl-9 h-10 font-bold border-slate-200 focus:border-blue-500"
                                                disabled={isValidating || !operator || !itemToProduce}
                                            />
                                        </div>
                                        <Button type="submit" disabled={!clipBarcode || isValidating} size="sm" className="h-10 bg-slate-900">
                                            {isValidating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                                        </Button>
                                    </form>
                                ) : (
                                    <div className="bg-white p-2.5 rounded-lg border border-emerald-100 flex justify-between items-center shadow-sm">
                                        <div className="space-y-0.5">
                                            <div className="font-semibold text-slate-900 text-sm">{activeClipData.sheeting_clip}</div>
                                            <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                                                {activeClipData.compound} • {activeClipData.qty} Kgs
                                            </div>
                                        </div>
                                        <IconButton aria-label="Clear active scan" variant="ghost" size="icon-sm" onClick={clearActiveScan} className="text-slate-300 hover:text-danger">
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </IconButton>
                                    </div>
                                )}
                            </div>

                            {/* Step 2: Bin */}
                            <div className={`space-y-2 p-3 rounded-sm border-2 transition-all ${activeClipData && !activeBinData ? 'border-blue-500/30 bg-blue-50/20' : activeBinData ? 'border-emerald-500/20 bg-emerald-50/20' : 'border-slate-100 opacity-40'}`}>
                                <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500 flex justify-between items-center">
                                    <span>02. Blanking Bin</span>
                                    {activeBinData && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                                </Label>
                                {!activeBinData ? (
                                    <form onSubmit={handleBinScan} className="flex gap-2">
                                        <div className="relative flex-1">
                                            <Backpack className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                                            <Input
                                                ref={binInputRef}
                                                value={binBarcode}
                                                onChange={e => setBinBarcode(e.target.value)}
                                                placeholder="Scan bin barcode..."
                                                className="pl-9 h-10 font-bold border-slate-200 focus:border-blue-500"
                                                disabled={isValidating || !activeClipData}
                                            />
                                        </div>
                                        <Button type="submit" disabled={!binBarcode || isValidating || !activeClipData} size="sm" className="h-10 bg-slate-900">
                                            {isValidating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                                        </Button>
                                    </form>
                                ) : (
                                    <div className="bg-white p-2.5 rounded-lg border border-emerald-100 flex justify-between items-center shadow-sm">
                                        <div className="space-y-0.5">
                                            {/* FIX: Use bin_code which is what the API actually returns */}
                                            <div className="font-semibold text-slate-900 text-sm">{activeBinData.bin_code}</div>
                                            <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                                                Tare Wt: {activeBinData.bin_weight} Kgs
                                            </div>
                                        </div>
                                        <IconButton
                                            aria-label="Clear active bin"
                                            variant="ghost"
                                            size="icon-sm"
                                            onClick={() => { setActiveBinData(null); setTimeout(() => binInputRef.current?.focus(), 100); }}
                                            className="text-slate-300 hover:text-danger"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </IconButton>
                                    </div>
                                )}
                            </div>

                            {/* Step 3: Weight */}
                            <div className={`space-y-2 p-3 rounded-sm border-2 transition-all ${activeBinData ? 'border-blue-500/30 bg-blue-50/20' : 'border-slate-100 opacity-40'}`}>
                                <Label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                                    03. Gross Weight (Kgs)
                                </Label>
                                <div className="flex gap-2">
                                    <div className="relative flex-1">
                                        <Scale className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                                        <Input
                                            ref={weightInputRef}
                                            type="number"
                                            value={grossWeight}
                                            onChange={e => setGrossWeight(e.target.value)}
                                            placeholder="0.00"
                                            className="pl-9 h-10 font-semibold text-lg text-blue-600 border-slate-200 focus:border-blue-500"
                                            disabled={!activeBinData}
                                            onKeyDown={e => { if (e.key === 'Enter') handleAddDraft(); }}
                                        />
                                    </div>
                                    <Button 
                                        onClick={handleAddDraft} 
                                        disabled={!activeBinData || !grossWeight} 
                                        className="h-10 px-6 bg-blue-600 hover:bg-blue-700 font-semibold uppercase tracking-widest text-[10px]"
                                    >
                                        Add
                                    </Button>
                                </div>
                                {activeBinData && grossWeight && !isNaN(parseFloat(grossWeight)) && (
                                    <div className="bg-slate-900 rounded-lg p-2.5 mt-2 flex items-center justify-between border-l-4 border-blue-500">
                                        <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">Net Transfer</div>
                                        <div className="text-sm font-semibold text-white">
                                            {(parseFloat(grossWeight) - activeBinData.bin_weight).toFixed(2)} Kgs
                                        </div>
                                    </div>
                                )}
                            </div>
                        </CardContent>
                    </Card>

                    {error && (
                        <Alert variant="destructive" className="bg-red-50 border-red-200 rounded-sm">
                            <AlertCircle className="h-4 w-4 text-red-600" />
                            <AlertDescription className="text-xs font-bold text-red-700 uppercase tracking-tight leading-none pl-2">
                                {error}
                            </AlertDescription>
                        </Alert>
                    )}
                </div>

                {/* Right Side: Draft Table */}
                <Card className="flex-1 border-slate-200 shadow-sm flex flex-col overflow-hidden bg-white">
                    <div className="p-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
                        <div className="flex items-center gap-2">
                            <LayoutGrid className="w-4 h-4 text-blue-400" />
                            <span className="font-semibold uppercase tracking-tighter text-sm">Draft Payload</span>
                            <Badge className="bg-blue-600 text-[10px] font-semibold ml-2 rounded-md">{draftItems.length}</Badge>
                        </div>
                        <div className="flex items-center gap-3">
                            <span className="text-[10px] font-semibold uppercase text-slate-400 tracking-widest">Total Batch Weight</span>
                            <div className="bg-slate-800 px-3 py-1 rounded-lg text-emerald-400 font-semibold font-mono text-sm border border-slate-700">
                                {totalNetWeight.toFixed(2)} Kgs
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
                                    <h4 className="text-sm font-semibold uppercase tracking-tight text-slate-900">No Bins Mapped</h4>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest leading-relaxed">
                                        Complete the scan sequence on the left to build your transfer manifest.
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
                                                    <span className="font-semibold text-slate-900 uppercase tracking-tighter text-lg">{asset.bin_code}</span>
                                                    <Badge variant="outline" className="text-[9px] font-semibold uppercase bg-white border-slate-200 text-slate-500 rounded-sm">
                                                        {asset.compound}
                                                    </Badge>
                                                </div>
                                                <div className="flex items-center gap-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                                                    <span className="flex items-center gap-1"><Barcode className="w-3 h-3" /> {asset.sheeting_clip}</span>
                                                    <span>Batch: {asset.spp_batch_number}</span>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-8">
                                            <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-right">
                                                <span className="text-[9px] font-semibold uppercase tracking-widest text-slate-300">Gross</span>
                                                <span className="text-xs font-semibold text-slate-600 tracking-tighter">{asset.gross_weight}</span>
                                                <span className="text-[9px] font-semibold uppercase tracking-widest text-slate-300">Tare</span>
                                                <span className="text-xs font-semibold text-slate-600 tracking-tighter">{asset.bin_weight}</span>
                                            </div>
                                            <div className="bg-slate-900 p-2.5 rounded-sm border border-slate-800 text-right min-w-[120px]/10 transform transition-transform group-hover:scale-105">
                                                <div className="text-[9px] font-semibold uppercase tracking-[0.2em] text-slate-500 mb-0.5">Net Transfer</div>
                                                <div className="text-lg font-semibold text-white tracking-tighter leading-none">
                                                    {asset.net_weight.toFixed(2)} <span className="text-[10px] text-blue-500 ml-0.5">KGS</span>
                                                </div>
                                            </div>
                                            <IconButton
                                                aria-label="Remove asset"
                                                variant="destructive"
                                                onClick={() => handleRemoveAsset(asset.id)}
                                                className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-all rounded-sm bg-danger-soft text-danger border-0 hover:bg-danger hover:text-danger-foreground"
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
                        
                        <div className="flex gap-3">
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
                                        Commit Transaction
                                        <div className="p-1.5 bg-blue-600 rounded-lg">
                                            <ArrowRight className="w-3 h-3 text-white" />
                                        </div>
                                    </>
                                )}
                            </Button>
                        </div>
                    </div>
                </Card>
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
                            <h3 className="text-2xl font-semibold uppercase tracking-tighter leading-none">Manifest Committed</h3>
                            <p className="text-xs font-bold text-slate-400 uppercase tracking-widest opacity-70 leading-relaxed max-w-[200px]">
                                Material transfer successfully queued for Ops App synchronization.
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
