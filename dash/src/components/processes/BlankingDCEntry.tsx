import { useState, useRef, useEffect } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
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
    LayoutGrid
} from 'lucide-react'
import { format } from 'date-fns'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog"
import { SearchableSelect } from '@/components/ui/searchable-select'
import { ProcessHeader, ProcessHeaderTimestamp } from '@/components/shared/ProcessHeader'
import type { ProcessComponentProps } from '../../lib/processRegistry'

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

export function BlankingDCEntry({ onComplete, onCancel }: ProcessComponentProps) {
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
    const [completedAssetCount, setCompletedAssetCount] = useState<number>(0)

    // Live clock — updates every minute
    const [now, setNow] = useState<Date>(new Date())
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 60_000)
        return () => clearInterval(timer)
    }, [])

    const clipInputRef = useRef<HTMLInputElement>(null)
    const binInputRef = useRef<HTMLInputElement>(null)
    const weightInputRef = useRef<HTMLInputElement>(null)

    // API Hooks
    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        { required_role: 'Blanker', fallback_to_active: 1 }
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []
    
    const { data: availableItems } = useFrappeGetCall<any[]>(
        'frappe.client.get_list',
        {
            doctype: 'Item',
            filters: { is_stock_item: 1, has_batch_no: 1 }, // Standard item filter for now
            fields: ['name', 'item_name'],
            limit: 500
        }
    )
    const itemsList = Array.isArray(availableItems) ? availableItems : (availableItems as any)?.message || []

    const { call: validateClip } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_blanking_clip_barcode')
    const { call: validateBin } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_blanking_bin_barcode')
    const { call: submitEntry } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')

    const handleClipScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        const barcode = clipBarcode.trim()
        if (!barcode || isValidating) return

        if (!operator) {
            setError('Please select an operator before scanning.')
            return
        }
        if (!itemToProduce) {
            setError('Please select an Item To Produce before scanning.')
            return
        }
        
        // Check if clip is already scanned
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
            setError(err.message || 'Validation failed')
        } finally {
            setIsValidating(false)
        }
    }
    
    const handleBinScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        const barcode = binBarcode.trim()
        if (!barcode || isValidating) return

        if (draftItems.find(d => d.bin_code === barcode)) {
            setError(`Bin ${barcode} is already in the draft list.`)
            setBinBarcode('')
            return
        }

        setIsValidating(true)
        setError('')

        try {
            const res = await validateBin({ barcode })
            const result = res?.message || res

            if (result?.ok) {
                setActiveBinData(result)
                setTimeout(() => weightInputRef.current?.focus(), 100)
            } else {
                setError(result?.error || 'Invalid bin')
            }
        } catch (err: any) {
            setError(err.message || 'Validation failed')
        } finally {
            setIsValidating(false)
        }
    }

    const handleAddDraft = () => {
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
            id: crypto.randomUUID(),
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
        
        // Reset states for next scan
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
        setError('')
        setTimeout(() => clipInputRef.current?.focus(), 100)
    }

    const handleSubmit = async () => {
        if (draftItems.length === 0) return

        setIsSubmitting(true)
        setError('')

        try {
            const dateStr = format(now, 'yyyy-MM-dd')
            const timeStr = format(now, 'HH:mm:ss')

            const payload = {
                context: {
                    metadata: {
                        process_code: 'BLANKING_DC_ENTRY',
                        run_as: operator
                    },
                    posting_date: dateStr,
                    posting_time: timeStr,
                    item_to_produce: itemToProduce,
                    operator_id: operator,
                    items: draftItems
                }
            }

            const res = await submitEntry({ payload })
            const result = res?.message || res

            if (result?.status === 'Success') {
                setCompletedAssetCount(draftItems.length)
                setSubmissionResult(result)
                setShowSuccessModal(true)
            } else {
                setError(result?.message || 'Submission failed')
            }
        } catch (err: any) {
            setError(err.message || 'Submission failed')
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleSuccessClose = () => {
        setShowSuccessModal(false)
        onComplete?.()
    }

    const totalNetWeight = draftItems.reduce((acc, item) => acc + item.net_weight, 0)

    return (
        <div className="flex flex-col h-full bg-slate-50/50">
            <ProcessHeader
                icon={Box}
                title="Blanking DC Entry"
                subtitle="Consolidate Clips into Blanking Bins"
                onClose={onCancel}
            />

            <div className="flex-1 overflow-auto p-4 md:p-6 space-y-6">
                <div className="flex flex-col md:flex-row gap-6">
                    {/* Left Column: Context & Scanning */}
                    <div className="w-full md:w-1/3 flex flex-col gap-6">
                        <Card className="border-indigo-100 shadow-sm">
                            <CardHeader className="bg-indigo-50/50 border-b border-indigo-100 pb-4">
                                <CardTitle className="text-lg flex items-center gap-2">
                                    <Database className="w-5 h-5 text-indigo-600" />
                                    Process Context
                                </CardTitle>
                                <CardDescription>Operator and Item</CardDescription>
                            </CardHeader>
                            <CardContent className="pt-6 space-y-4">
                                <div className="space-y-2">
                                    <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                                        <User className="w-3.5 h-3.5" />
                                        Operator
                                    </Label>
                                    <SearchableSelect
                                        options={employeesList.map(e => ({ value: e.name, label: e.employee_name || e.name }))}
                                        value={operator}
                                        onChange={setOperator}
                                        placeholder="Select operator..."
                                    />
                                </div>
                                
                                <div className="space-y-2">
                                    <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                                        <Package className="w-3.5 h-3.5" />
                                        Item To Produce
                                    </Label>
                                    <SearchableSelect
                                        options={itemsList.map(e => ({ value: e.name, label: e.name }))}
                                        value={itemToProduce}
                                        onChange={(val) => {
                                            setItemToProduce(val)
                                            // Focus clip scan if operator is selected
                                            if (operator) {
                                                setTimeout(() => clipInputRef.current?.focus(), 100)
                                            }
                                        }}
                                        placeholder="Select item..."
                                    />
                                </div>

                                {error && (
                                    <Alert variant="destructive" className="py-2">
                                        <AlertCircle className="h-4 w-4" />
                                        <AlertDescription>{error}</AlertDescription>
                                    </Alert>
                                )}
                            </CardContent>
                        </Card>

                        <Card className="border-indigo-100 shadow-sm flex-1">
                            <CardHeader className="bg-indigo-50/50 border-b border-indigo-100 pb-4">
                                <CardTitle className="text-lg flex items-center gap-2">
                                    <SearchCheck className="w-5 h-5 text-indigo-600" />
                                    Scan Sequence
                                </CardTitle>
                                <CardDescription>Clip → Bin → Weight</CardDescription>
                            </CardHeader>
                            <CardContent className="pt-6 space-y-6">
                                {/* Step 1: Clip Scan */}
                                <div className={`space-y-2 p-3 rounded-lg border transition-colors ${!activeClipData ? 'border-indigo-200 bg-indigo-50/30' : 'border-green-200 bg-green-50/30'}`}>
                                    <Label className="text-xs font-semibold uppercase tracking-wider flex justify-between items-center">
                                        <span className="flex items-center gap-1.5">
                                            <span className="bg-indigo-600 text-white rounded-full w-4 h-4 flex items-center justify-center text-[10px]">1</span>
                                            Sheeting Clip
                                        </span>
                                        {activeClipData && <CheckCircle2 className="w-4 h-4 text-green-600" />}
                                    </Label>
                                    {!activeClipData ? (
                                        <form onSubmit={handleClipScan} className="flex gap-2">
                                            <div className="relative flex-1">
                                                <Barcode className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                                                <Input
                                                    ref={clipInputRef}
                                                    value={clipBarcode}
                                                    onChange={e => setClipBarcode(e.target.value)}
                                                    placeholder="Scan clip..."
                                                    className="pl-9 h-9"
                                                    disabled={isValidating || !operator || !itemToProduce}
                                                />
                                            </div>
                                            <Button type="submit" disabled={!clipBarcode || isValidating} size="sm" className="h-9">
                                                {isValidating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                                            </Button>
                                        </form>
                                    ) : (
                                        <div className="text-sm font-medium text-slate-700 bg-white p-2 rounded border border-green-100 flex justify-between items-center shadow-sm">
                                            <div>
                                                <div>{activeClipData.sheeting_clip}</div>
                                                <div className="text-xs text-slate-500 font-normal">{activeClipData.compound} • {activeClipData.qty} Kgs</div>
                                            </div>
                                            <Button variant="ghost" size="sm" onClick={clearActiveScan} className="h-7 w-7 p-0 text-slate-400 hover:text-red-500">
                                                <Trash2 className="h-4 w-4" />
                                            </Button>
                                        </div>
                                    )}
                                </div>
                                
                                {/* Step 2: Bin Scan */}
                                <div className={`space-y-2 p-3 rounded-lg border transition-colors ${activeClipData && !activeBinData ? 'border-indigo-200 bg-indigo-50/30' : activeBinData ? 'border-green-200 bg-green-50/30' : 'border-slate-100 bg-slate-50/50 opacity-50'}`}>
                                    <Label className="text-xs font-semibold uppercase tracking-wider flex justify-between items-center">
                                        <span className="flex items-center gap-1.5">
                                            <span className={`rounded-full w-4 h-4 flex items-center justify-center text-[10px] ${activeClipData ? 'bg-indigo-600 text-white' : 'bg-slate-300 text-slate-600'}`}>2</span>
                                            Blanking Bin
                                        </span>
                                        {activeBinData && <CheckCircle2 className="w-4 h-4 text-green-600" />}
                                    </Label>
                                    {!activeBinData ? (
                                        <form onSubmit={handleBinScan} className="flex gap-2">
                                            <div className="relative flex-1">
                                                <Barcode className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                                                <Input
                                                    ref={binInputRef}
                                                    value={binBarcode}
                                                    onChange={e => setBinBarcode(e.target.value)}
                                                    placeholder="Scan bin..."
                                                    className="pl-9 h-9"
                                                    disabled={isValidating || !activeClipData}
                                                />
                                            </div>
                                            <Button type="submit" disabled={!binBarcode || isValidating || !activeClipData} size="sm" className="h-9">
                                                {isValidating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                                            </Button>
                                        </form>
                                    ) : (
                                        <div className="text-sm font-medium text-slate-700 bg-white p-2 rounded border border-green-100 flex justify-between items-center shadow-sm">
                                            <div>
                                                <div>{activeBinData.bin_code}</div>
                                                <div className="text-xs text-slate-500 font-normal">Tare Wt: {activeBinData.bin_weight} Kgs</div>
                                            </div>
                                            <Button variant="ghost" size="sm" onClick={() => { setActiveBinData(null); setTimeout(() => binInputRef.current?.focus(), 100); }} className="h-7 w-7 p-0 text-slate-400 hover:text-red-500">
                                                <Trash2 className="h-4 w-4" />
                                            </Button>
                                        </div>
                                    )}
                                </div>
                                
                                {/* Step 3: Gross Weight Entry */}
                                <div className={`space-y-2 p-3 rounded-lg border transition-colors ${activeBinData ? 'border-indigo-200 bg-indigo-50/30' : 'border-slate-100 bg-slate-50/50 opacity-50'}`}>
                                    <Label className="text-xs font-semibold uppercase tracking-wider flex justify-between items-center">
                                        <span className="flex items-center gap-1.5">
                                            <span className={`rounded-full w-4 h-4 flex items-center justify-center text-[10px] ${activeBinData ? 'bg-indigo-600 text-white' : 'bg-slate-300 text-slate-600'}`}>3</span>
                                            Gross Weight (Kgs)
                                        </span>
                                    </Label>
                                    <div className="flex gap-2">
                                        <Input
                                            ref={weightInputRef}
                                            type="number"
                                            value={grossWeight}
                                            onChange={e => setGrossWeight(e.target.value)}
                                            placeholder="Enter gross weight..."
                                            className="h-9 font-medium"
                                            disabled={!activeBinData}
                                            onKeyDown={e => { if (e.key === 'Enter') handleAddDraft(); }}
                                        />
                                        <Button 
                                            onClick={handleAddDraft} 
                                            disabled={!activeBinData || !grossWeight} 
                                            size="sm" 
                                            className="h-9 px-4 shrink-0 bg-indigo-600 hover:bg-indigo-700"
                                        >
                                            <PlusCircle className="h-4 w-4 mr-1.5" /> Add
                                        </Button>
                                    </div>
                                    {activeBinData && grossWeight && !isNaN(parseFloat(grossWeight)) && (
                                        <div className="text-xs font-medium text-slate-600 pt-1 flex items-center justify-between">
                                            <span>Net Wt: <span className="text-indigo-600 font-bold">{(parseFloat(grossWeight) - activeBinData.bin_weight).toFixed(2)} Kgs</span></span>
                                            <span className="text-slate-400">Tare: {activeBinData.bin_weight} Kgs</span>
                                        </div>
                                    )}
                                </div>

                            </CardContent>
                        </Card>
                    </div>

                    {/* Right Column: Draft List */}
                    <Card className="w-full md:w-2/3 border-indigo-100 shadow-sm flex flex-col h-[calc(100vh-140px)]">
                        <CardHeader className="bg-indigo-50/50 border-b border-indigo-100 pb-4 shrink-0 flex flex-row items-center justify-between py-4">
                            <div>
                                <CardTitle className="text-lg flex items-center gap-2">
                                    <LayoutGrid className="w-5 h-5 text-indigo-600" />
                                    Draft Payload ({draftItems.length})
                                </CardTitle>
                                <CardDescription>Bins ready for material transfer</CardDescription>
                            </div>
                            {draftItems.length > 0 && (
                                <Badge variant="secondary" className="bg-indigo-100 text-indigo-800 border-indigo-200 text-sm py-1 px-3">
                                    Total Net Wt: {totalNetWeight.toFixed(2)} Kgs
                                </Badge>
                            )}
                        </CardHeader>
                        <CardContent className="p-0 flex-1 overflow-auto bg-white relative">
                            {draftItems.length === 0 ? (
                                <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400 p-6 text-center space-y-3 bg-slate-50/50">
                                    <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center mb-2">
                                        <Package className="w-8 h-8 text-slate-300" />
                                    </div>
                                    <p className="text-lg font-medium text-slate-600">No bins added yet</p>
                                    <p className="text-sm max-w-sm">
                                        Scan a clip, scan a bin, and enter weight to build the transfer list.
                                    </p>
                                </div>
                            ) : (
                                <div className="divide-y divide-slate-100">
                                    {draftItems.map((asset, index) => (
                                        <div key={asset.id} className="p-4 hover:bg-slate-50/80 transition-colors group flex items-start justify-between gap-4">
                                            <div className="flex items-start gap-3">
                                                <div className="flex flex-col items-center justify-center w-8 h-8 rounded-full bg-indigo-50 text-indigo-700 font-bold text-sm shrink-0 border border-indigo-100">
                                                    {draftItems.length - index}
                                                </div>
                                                <div className="space-y-2">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="font-semibold text-slate-800 text-base">{asset.bin_code}</span>
                                                        <Badge variant="outline" className="text-[10px] font-semibold bg-white uppercase tracking-wider text-slate-600 border-slate-200">
                                                            {asset.compound}
                                                        </Badge>
                                                        <span className="text-xs font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                                            {asset.spp_batch_number}
                                                        </span>
                                                    </div>
                                                    
                                                    <div className="flex items-center gap-4 text-sm text-slate-600">
                                                        <div className="flex items-center gap-1.5">
                                                            <Barcode className="w-4 h-4 text-slate-400" />
                                                            {asset.sheeting_clip}
                                                        </div>
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="font-medium text-slate-700">Gross:</span> {asset.gross_weight}
                                                        </div>
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="font-medium text-slate-700">Tare:</span> {asset.bin_weight}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-4">
                                                <div className="text-right">
                                                    <div className="text-xs text-slate-500 font-medium uppercase tracking-wider mb-1">Net Weight</div>
                                                    <div className="text-lg font-bold text-indigo-600 font-mono bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100">
                                                        {asset.net_weight.toFixed(2)} Kgs
                                                    </div>
                                                </div>
                                                <IconButton
                                                    icon={<Trash2 className="w-4 h-4" />}
                                                    variant="destructive"
                                                    onClick={() => handleRemoveAsset(asset.id)}
                                                    className="opacity-0 group-hover:opacity-100 transition-opacity"
                                                    tooltip="Remove bin"
                                                />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                        
                        {/* Footer / Submit */}
                        <div className="shrink-0 p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-4 z-10">
                            <div className="flex gap-4">
                                <ProcessHeaderTimestamp icon={Calendar} label="Date" value={format(now, 'dd-MM-yyyy')} />
                                <ProcessHeaderTimestamp icon={Clock} label="Time" value={format(now, 'HH:mm')} />
                            </div>
                            
                            <div className="flex gap-3">
                                <Button
                                    variant="outline"
                                    onClick={onCancel}
                                    disabled={isSubmitting}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    className="bg-indigo-600 hover:bg-indigo-700 text-white min-w-[140px]"
                                    onClick={handleSubmit}
                                    disabled={draftItems.length === 0 || isSubmitting}
                                >
                                    {isSubmitting ? (
                                        <>
                                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                            Submitting
                                        </>
                                    ) : (
                                        <>
                                            Submit Entry
                                            <ArrowRight className="w-4 h-4 ml-2" />
                                        </>
                                    )}
                                </Button>
                            </div>
                        </div>
                    </Card>
                </div>
            </div>

            {/* Success Modal */}
            <Dialog open={showSuccessModal} onOpenChange={handleSuccessClose}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <div className="mx-auto w-12 h-12 bg-green-100 rounded-full flex items-center justify-center mb-4">
                            <CheckCircle2 className="w-6 h-6 text-green-600" />
                        </div>
                        <DialogTitle className="text-center text-xl">Success!</DialogTitle>
                        <DialogDescription className="text-center text-base">
                            Successfully transferred <strong className="text-slate-900">{completedAssetCount}</strong> bins to blanking.
                        </DialogDescription>
                    </DialogHeader>

                    {submissionResult?.console_reference && (
                        <div className="bg-slate-50 border border-slate-100 rounded-lg p-4 mt-2">
                            <div className="text-sm text-slate-500 mb-1">Local Reference</div>
                            <div className="font-mono text-sm font-medium text-slate-700 break-all">
                                {submissionResult.console_reference}
                            </div>
                        </div>
                    )}

                    <div className="flex justify-center mt-4">
                        <Button onClick={handleSuccessClose} className="bg-green-600 hover:bg-green-700 px-8">
                            Done
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    )
} 
