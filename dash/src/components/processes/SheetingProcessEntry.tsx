import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall, useFrappeGetCall } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Separator } from '@/components/ui/separator'
import { 
    CheckCircle2, 
    AlertCircle, 
    Barcode, 
    Database,
    Package,
    ArrowRight,
    Trash2,
    LayoutGrid,
    Search,
    User,
    Hash,
    Scale,
    Factory,
    Clock,
    Calendar,
    Settings2,
    ChevronRight,
    SearchCheck,
    PlusCircle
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
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface TaggedClip {
    sheeting_clip: string;
    clip_no: string;
    qty: number;
}

interface ScannedItem {
    barcode: string;
    item_code: string;
    batch_no: string;
    qty: number;
    available_qty: number;
    is_cut_bit: boolean;
    warehouse: string;
}

import { useProcessTemplate } from '@/hooks/useProcessTemplate'

export function SheetingProcessEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {
    const { template, isLoading } = useProcessTemplate(processCode)
    const [currentStep, setCurrentStep] = useState<'operator' | 'mix_batch' | 'clip_tagging' | 'submitting'>('operator')
    const [operator, setOperator] = useState<string>('')
    const [operatorName, setOperatorName] = useState<string>('')
    const [mixBatchBarcode, setMixBatchBarcode] = useState<string>('')
    const [mixBatchInfo, setMixBatchInfo] = useState<any>(null)
    const [scannedItems, setScannedItems] = useState<ScannedItem[]>([])
    const [taggedClips, setTaggedClips] = useState<TaggedClip[]>([])
    const [totalQty, setTotalQty] = useState<string>('')
    const [availableQty, setAvailableQty] = useState<number>(0)
    const [barcodeInput, setBarcodeInput] = useState<string>('')
    const [isScanning, setIsScanning] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    // API Hooks
    // fallback_to_active=1: keep the dropdown populated when role-data drift
    // (Console User.roles missing the literal "Mill Operator" string OR
    // Console Employee.user_id unpopulated) would otherwise leave it empty.
    // Function logs a server-side warning when the fallback fires, so the
    // data gap is diagnosable. See Obsidian: Wave 1 / 02 Sheeting Process / S0.
    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        { required_role: 'Mill Operator', fallback_to_active: 1 }
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []
    const operatorListEmpty = availableEmployees !== undefined && employeesList.length === 0

    const { call: validateStock } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_mix_batch_for_sheeting')
    const { call: validateClip } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_sheeting_clip')
    const { call: submitProcess } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.submit_sheeting_process')
    const { call: getClips } = useFrappeGetCall('shree_polymer_console.shree_polymer_console.api.get_available_sheeting_clips')

    const inputRef = useRef<HTMLInputElement>(null)

    const handleOperatorSelect = (employeeId: string) => {
        setOperator(employeeId)
        const emp = employeesList.find((e: any) => e.employee_id === employeeId)
        if (emp) {
            setOperatorName(emp.employee_name)
            setCurrentStep('mix_batch')
            setError('')
        }
    }

    const handleMixBatchScan = async (barcode: string) => {
        setIsScanning(true)
        setError('')
        try {
            const res = await validateStock({ barcode })
            const result = res?.message || res
            if (result?.status === 'Success') {
                const stockQty = Number(result.stock.available_qty || result.stock.actual_qty || 0)
                const isCutBit = barcode.toUpperCase().startsWith('CB_')
                
                if (isCutBit) {
                    // Cut bit item: add to scanned items, update total
                    if (scannedItems.some(i => i.is_cut_bit)) {
                        setError('A cut bit item has already been scanned.')
                        setBarcodeInput('')
                        return
                    }
                    if (!mixBatchInfo) {
                        setError('Please scan the primary compound batch first.')
                        setBarcodeInput('')
                        return
                    }
                    if (result.stock.item_code !== mixBatchInfo.item_code) {
                        setError(`Cut bit item (${result.stock.item_code}) must match compound item (${mixBatchInfo.item_code}).`)
                        setBarcodeInput('')
                        return
                    }
                    const newItem: ScannedItem = {
                        barcode,
                        item_code: result.stock.item_code,
                        batch_no: result.stock.batch_no || barcode,
                        qty: stockQty,
                        available_qty: stockQty,
                        is_cut_bit: true,
                        warehouse: 'Cutbit - SPP'
                    }
                    setScannedItems(prev => [...prev, newItem])
                    const newTotal = scannedItems.reduce((sum, i) => sum + i.qty, 0) + stockQty
                    setAvailableQty(newTotal)
                    setTotalQty(newTotal.toString())
                } else {
                    // Primary compound batch
                    setMixBatchInfo(result.stock)
                    setMixBatchBarcode(barcode)
                    const newItem: ScannedItem = {
                        barcode,
                        item_code: result.stock.item_code,
                        batch_no: result.stock.batch_no || barcode,
                        qty: stockQty,
                        available_qty: stockQty,
                        is_cut_bit: false,
                        warehouse: 'Compound - SPP'
                    }
                    setScannedItems([newItem])  // Reset items with primary
                    setAvailableQty(stockQty)
                    setTotalQty(stockQty.toString())
                    setCurrentStep('clip_tagging')
                }
                setBarcodeInput('')
            } else {
                setError(result?.message || 'Stock validation failed')
            }
        } catch (err: any) {
            setError(err.message || 'Network error')
        } finally {
            setIsScanning(false)
        }
    }

    const handleClipScan = async (barcode: string) => {
        if (isScanning) return
        // If barcode starts with CB_, treat as cut bit scan instead of clip
        if (barcode.toUpperCase().startsWith('CB_')) {
            await handleMixBatchScan(barcode)
            return
        }
        setIsScanning(true)
        setError('')
        try {
            const res = await validateClip({ barcode })
            const result = res?.message || res
            if (result?.status === 'Success') {
                const clipName = result.clip.name
                if (taggedClips.some(c => c.sheeting_clip === clipName)) {
                    setError(`Clip ${result.clip.clip_name} is already in the tagging table.`)
                    setBarcodeInput('')
                    return
                }
                setTaggedClips(prev => [...prev, {
                    sheeting_clip: clipName,
                    clip_no: result.clip.clip_name,
                    qty: 0  // Clips are tags, qty is shared
                }])
                setBarcodeInput('')
            } else {
                setError(result?.message || 'Invalid clip barcode')
            }
        } catch (err: any) {
            setError(err.message || 'Validation failed')
        } finally {
            setIsScanning(false)
        }
    }

    const handleItemQtyChange = (barcode: string, newQty: string) => {
        const val = parseFloat(newQty)
        setScannedItems(prev => prev.map(i => 
            i.barcode === barcode ? { ...i, qty: isNaN(val) ? 0 : val } : i
        ))
        // Recalculate total
        const updated = scannedItems.map(i => i.barcode === barcode ? { ...i, qty: isNaN(val) ? 0 : val } : i)
        const newTotal = updated.reduce((sum, i) => sum + i.qty, 0)
        setTotalQty(newTotal.toString())
    }

    const removeItem = (barcode: string) => {
        setScannedItems(prev => {
            const updated = prev.filter(i => i.barcode !== barcode)
            const newTotal = updated.reduce((sum, i) => sum + i.qty, 0)
            setAvailableQty(newTotal)
            setTotalQty(newTotal.toString())
            return updated
        })
    }

    const handleGlobalScan = (e: React.FormEvent) => {
        e.preventDefault()
        const code = barcodeInput.trim()
        if (!code) return
        if (currentStep === 'mix_batch') handleMixBatchScan(code)
        else if (currentStep === 'clip_tagging') {
            // In clip_tagging step, CB_ barcodes go to cut bit handler
            if (code.toUpperCase().startsWith('CB_')) {
                handleMixBatchScan(code)
            } else {
                handleClipScan(code)
            }
        }
    }


    const handleSubmit = async () => {
        if (!operator || !mixBatchBarcode || taggedClips.length === 0 || !totalQty) {
            setError('Please complete all fields and tag at least one clip.')
            return
        }
        const qtyVal = parseFloat(totalQty)
        if (isNaN(qtyVal) || qtyVal <= 0) {
            setError('Qty to process must be greater than zero.')
            return
        }
        if (qtyVal > availableQty) {
            setError(`Qty to process (${qtyVal}) exceeds available stock (${availableQty}).`)
            return
        }
        setCurrentStep('submitting')
        setError('')
        try {
            const payload = {
                metadata: {
                    process_code: processCode,
                    reference_id: `SHT-${format(new Date(), 'yyyyMMdd')}-${mixBatchBarcode.slice(-4)}`,
                    run_as: operator
                },
                config: {
                    source_warehouse: opsSourceWarehouse,
                    target_warehouse: opsTargetWarehouse,
                    legacy_source_warehouse: legacySourceWarehouse,
                    legacy_target_warehouse: legacyTargetWarehouse,
                },
                stock_entry_data: {
                    posting_date: format(new Date(), 'yyyy-MM-dd'),
                    posting_time: format(new Date(), 'HH:mm:ss'),
                    item_code: mixBatchInfo.item_code,
                    qty: parseFloat(totalQty),
                    batch_no: mixBatchInfo.batch_no || mixBatchBarcode,
                    spp_batch_number: mixBatchBarcode,
                    from_warehouse: opsSourceWarehouse,
                    to_warehouse: opsTargetWarehouse,
                },
                items: scannedItems.map(i => ({
                    item_code: i.item_code,
                    batch_no: i.batch_no,
                    qty: i.qty,
                    spp_batch_number: i.barcode,
                    is_cut_bit_item: i.is_cut_bit ? 1 : 0,
                    s_warehouse: i.warehouse
                })),
                tagged_clips: taggedClips.map(c => ({
                    sheeting_clip: c.sheeting_clip,
                    clip_no: c.clip_no,
                    qty: parseFloat(totalQty)
                })),
                legacy_payload: {
                    operator,
                    mix_barcode: mixBatchBarcode,
                    clips: taggedClips.map(c => c.sheeting_clip),
                    qty: parseFloat(totalQty),
                    items: scannedItems.map(i => ({
                        mix_barcode: i.barcode,
                        item_code: i.item_code,
                        qty: i.qty,
                        spp_batch_number: i.barcode,
                        is_cut_bit_item: i.is_cut_bit ? 1 : 0
                    }))
                }
            }
            const res = await submitProcess({ payload })
            const result = res?.message || res
            if (result?.status === 'Success' || result?.status === 'Partial Success') {
                setSubmissionResult(result)
                setShowSuccessModal(true)
            } else {
                setError(result?.message || 'Submission failed')
                setCurrentStep('clip_tagging')
            }
        } catch (err: any) {
            setError(err.message || 'Network error')
            setCurrentStep('clip_tagging')
        }
    }

    if (isLoading) {
        return (
            <div className="flex items-center justify-center h-full">
                <p className="text-muted-foreground animate-pulse font-black uppercase tracking-widest text-[10px]">Loading template...</p>
            </div>
        )
    }

    if (!template) {
        return (
            <div className="p-6 text-center">
                <Alert className="mb-4 bg-red-50 border-red-600 font-bold">
                    <AlertCircle className="h-5 w-5 text-red-600" />
                    <AlertDescription>Failed to load process template for {processCode}</AlertDescription>
                </Alert>
                <Button onClick={onCancel} variant="outline">Back to Dashboard</Button>
            </div>
        )
    }

    const warehouses = template.warehouses || []
    const sourceConfig = warehouses.find((w: any) => w.purpose === 'Source')
    const targetConfig = warehouses.find((w: any) => w.purpose === 'Target')

    const opsSourceWarehouse = sourceConfig?.ops_warehouse || template.ops_default_source_warehouse || template.source_warehouse || ""
    const opsTargetWarehouse = targetConfig?.ops_warehouse || template.target_warehouse || ""

    const legacySourceWarehouse = sourceConfig?.legacy_warehouse || template.source_warehouse || ""
    const legacyTargetWarehouse = targetConfig?.legacy_warehouse || template.target_warehouse || ""

    const removeClip = (clipId: string) => {
        setTaggedClips(prev => prev.filter(c => c.sheeting_clip !== clipId))
    }

    const reset = () => {
        setCurrentStep('operator')
        setOperator('')
        setOperatorName('')
        setMixBatchBarcode('')
        setMixBatchInfo(null)
        setScannedItems([])
        setTaggedClips([])
        setBarcodeInput('')
        setError('')
    }

    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative">
            {/* Standardized Industrial Header */}
            <header className="p-6 rounded-2xl bg-[#2b81b7] shadow-xl border-b-4 border-blue-900/30 space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                        <div className="flex items-center gap-3">
                             <div className="p-3 bg-blue-600 rounded-xl shadow-lg shadow-blue-900/20 text-white">
                                <LayoutGrid className="h-6 w-6" />
                            </div>
                            <h2 className="text-2xl font-black uppercase tracking-tight text-white italic">Sheeting Process</h2>
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest pl-14">
                            Maturation Prep — Conversion Station
                        </div>
                    </div>
                    
                    <div className="flex items-center gap-3">
                        <div className="flex flex-col items-end gap-1">
                            <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                                <Calendar className="h-3 w-3" /> Date
                            </Label>
                            <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg border-0">
                                {format(new Date(), 'dd-MM-yyyy')}
                            </Badge>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                            <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                                <Clock className="h-3 w-3" /> Time
                            </Label>
                            <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg border-0">
                                {format(new Date(), 'HH:mm')}
                            </Badge>
                        </div>
                    </div>
                </div>

                <Separator className="bg-slate-800" />

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                            <User className="h-3 w-3" /> System Operator
                        </Label>
                        <SearchableSelect
                            placeholder="SELECT OPERATOR..."
                            options={employeesList.map((emp: any) => ({
                                value: emp.employee_id,
                                label: `${emp.employee_name} (${emp.employee_id})`
                            }))}
                            value={operator}
                            onChange={handleOperatorSelect}
                            disabled={currentStep !== 'operator'}
                            className="h-12 bg-slate-800 text-white font-bold border-slate-700 focus:border-blue-500 rounded-xl shadow-none placeholder:text-slate-500"
                        />
                        {operatorListEmpty ? (
                            <p className="text-[10px] text-amber-300 mt-1">
                                No operators found. Likely cause: Console Employee rows
                                without <code>user_id</code> set, or Console User.roles
                                missing &quot;Mill Operator&quot;. Ask admin to fix
                                Console Employee &lt;-&gt; Console User mapping.
                            </p>
                        ) : null}
                    </div>
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                            <Barcode className="h-3 w-3" /> Compound Batch Barcode
                        </Label>
                        <form onSubmit={handleGlobalScan} className="flex gap-2">
                            <Input
                                placeholder={currentStep === 'operator' ? 'SELECT OPERATOR FIRST...' : 'SCAN BATCH BARCODE...'}
                                value={mixBatchBarcode || (currentStep === 'mix_batch' ? barcodeInput : '')}
                                onChange={(e) => setBarcodeInput(e.target.value)}
                                disabled={currentStep !== 'mix_batch' && currentStep !== 'operator'}
                                className="h-12 bg-slate-800 text-white font-bold border-slate-700 focus:border-blue-500 rounded-xl shadow-none placeholder:text-slate-500 px-4"
                            />
                            {currentStep === 'mix_batch' && (
                                <Button type="submit" className="h-12 bg-blue-600 hover:bg-blue-700 text-white rounded-xl px-6 font-bold shadow-lg shadow-blue-900/20">
                                    {isScanning ? 'CHECKING...' : 'VALIDATE'}
                                </Button>
                            )}
                            {mixBatchBarcode && currentStep !== 'mix_batch' && (
                                <div className="h-12 w-12 flex items-center justify-center bg-green-500 text-white rounded-xl shadow-lg shadow-green-900/20">
                                    <CheckCircle2 className="h-6 w-6" />
                                </div>
                            )}
                        </form>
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
                <div className="lg:col-span-12 flex flex-col gap-4 overflow-hidden">
                    {currentStep === 'operator' && (
                         <Card className="flex-1 border-dashed flex flex-col items-center justify-center p-12 text-center opacity-60">
                            <div className="h-max p-4 rounded-full bg-muted mb-4">
                                <User className="h-12 w-12 text-muted-foreground" />
                            </div>
                            <h3 className="text-xl font-semibold mb-2 italic uppercase">Operator Identification Required</h3>
                            <p className="max-w-[300px] text-sm text-muted-foreground">
                                Please select or scan your operator identity in the header to unlock the sheeting process.
                            </p>
                        </Card>
                    )}

                    {currentStep === 'mix_batch' && (
                        <Card className="flex-1 border-dashed flex flex-col items-center justify-center p-12 text-center opacity-60">
                            <div className="h-max p-4 rounded-full bg-muted mb-4 text-blue-600">
                                <Barcode className="h-12 w-12" />
                            </div>
                            <h3 className="text-xl font-semibold mb-2 italic uppercase">Scan Compound Batch</h3>
                            <p className="max-w-[300px] text-sm text-muted-foreground">
                                Ensure the batch is currently located in the [U3-Store] before scanning.
                            </p>
                        </Card>
                    )}

                    {(currentStep === 'clip_tagging' || currentStep === 'submitting') && (
                        <div className="flex-1 flex flex-col gap-4 animate-in fade-in slide-in-from-right-4 overflow-hidden">
                            {/* Scanned Items Section */}
                            <div className="border rounded-2xl overflow-hidden bg-white shadow-sm border-slate-200">
                                <div className="bg-[#f8fafc] px-4 py-2 border-b border-slate-100 flex items-center justify-between">
                                    <span className="text-[10px] font-black uppercase tracking-[0.15em] text-slate-400">Scanned Items</span>
                                    <span className="text-[10px] font-black uppercase text-blue-600">Total: {totalQty} Kg</span>
                                </div>
                                <div className="divide-y divide-slate-50">
                                    {scannedItems.map(item => (
                                        <div key={item.barcode} className="flex items-center gap-4 p-3">
                                            <Badge variant={item.is_cut_bit ? 'secondary' : 'default'} className={`text-[9px] font-black uppercase px-2 py-0.5 ${item.is_cut_bit ? 'bg-orange-100 text-orange-700' : 'bg-blue-100 text-blue-700'}`}>
                                                {item.is_cut_bit ? 'Cut Bit' : 'Compound'}
                                            </Badge>
                                            <div className="flex-1">
                                                <span className="font-bold text-sm">{item.item_code}</span>
                                                <span className="text-[10px] text-slate-400 ml-2 font-mono">{item.barcode}</span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <Input
                                                    type="number"
                                                    step="0.001"
                                                    min="0.001"
                                                    max={item.available_qty}
                                                    value={item.qty}
                                                    onChange={(e) => handleItemQtyChange(item.barcode, e.target.value)}
                                                    className="w-28 h-8 text-sm font-black text-blue-600 text-right bg-blue-50 border-blue-200 rounded-lg"
                                                />
                                                <span className="text-[10px] text-slate-400 font-bold">/ {item.available_qty} Kg</span>
                                                {item.is_cut_bit && (
                                                    <Button variant="ghost" size="icon" onClick={() => removeItem(item.barcode)} className="h-7 w-7 text-slate-300 hover:text-red-500">
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </Button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Scan input for clips or cut bit */}
                            <div className="flex gap-4">
                                <div className="flex-1 p-3 rounded-2xl bg-card border-2 border-dashed border-primary/20">
                                    <form onSubmit={handleGlobalScan} className="flex gap-2">
                                        <Input
                                            placeholder="SCAN CLIP OR CUT BIT BARCODE (CB_)..."
                                            value={barcodeInput}
                                            onChange={(e) => setBarcodeInput(e.target.value)}
                                            className="h-10 text-xs font-black border-primary/20 bg-primary/5 focus:border-primary shadow-inner"
                                            autoFocus
                                        />
                                        <Button size="sm" type="submit" disabled={isScanning} className="font-black bg-primary">
                                            {isScanning ? '...' : <PlusCircle className="h-4 w-4" />}
                                        </Button>
                                    </form>
                                </div>
                            </div>

                            {/* Clips Table */}
                            <div className="flex-1 border rounded-2xl overflow-hidden bg-white shadow-sm flex flex-col border-slate-200">
                                <div className="overflow-auto flex-1">
                                    <table className="w-full text-xs">
                                        <thead className="bg-[#f8fafc] border-b-2 border-slate-100 sticky top-0 z-10">
                                            <tr>
                                                <th className="text-left p-4 font-black uppercase text-[10px] text-slate-400 tracking-[0.1em]">Clip Name</th>
                                                <th className="text-left p-4 font-black uppercase text-[10px] text-slate-400 tracking-[0.1em]">Parent Batch</th>
                                                <th className="w-10"></th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-50">
                                            {taggedClips.length === 0 ? (
                                                <tr>
                                                    <td colSpan={3} className="p-16 text-center text-slate-300 italic">
                                                        <div className="flex flex-col items-center opacity-40">
                                                            <SearchCheck className="h-10 w-10 mb-2" />
                                                            <p className="font-black uppercase text-[10px] tracking-widest">Scan clips to tag</p>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ) : (
                                                taggedClips.map(clip => (
                                                    <tr key={clip.sheeting_clip} className="hover:bg-blue-50/30 transition-colors group">
                                                        <td className="p-4 font-black text-sm text-blue-900 italic tracking-tight">{clip.clip_no}</td>
                                                        <td className="p-4 font-mono text-slate-500 font-bold">{mixBatchBarcode}</td>
                                                        <td className="p-4">
                                                            <Button variant="ghost" size="icon" onClick={() => removeClip(clip.sheeting_clip)} className="h-8 w-8 text-slate-300 hover:text-red-500 hover:bg-red-50">
                                                                <Trash2 className="h-4 w-4" />
                                                            </Button>
                                                        </td>
                                                    </tr>
                                                ))
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            <Button 
                                onClick={handleSubmit} 
                                className="w-full h-16 text-xl font-black uppercase tracking-[0.2em] shadow-2xl shadow-blue-500/20 bg-primary hover:bg-primary/90 mt-2" 
                                disabled={taggedClips.length === 0 || !totalQty || currentStep === 'submitting'}
                            >
                                {currentStep === 'submitting' ? 'Orchestrating Systems...' : 'Confirm Sheeting & Transfer'}
                            </Button>
                        </div>
                    )}
                </div>
            </div>

            {/* Success Orchestration Modal */}
            <Dialog open={showSuccessModal} onOpenChange={(open) => {
                if (!open) {
                    setShowSuccessModal(false)
                    onComplete?.(submissionResult)
                }
            }}>
                <DialogContent className="max-w-md bg-background border-2 border-green-500/20">
                    <DialogHeader>
                        <div className="flex justify-center mb-4">
                            <div className="h-20 w-20 bg-green-500/10 rounded-full flex items-center justify-center border-4 border-green-500/20">
                                <CheckCircle2 className="h-12 w-12 text-green-500 font-black" />
                            </div>
                        </div>
                        <DialogTitle className="text-center text-3xl font-black uppercase italic tracking-tighter">Sheeting Execution Success</DialogTitle>
                        <DialogDescription className="text-center font-bold text-slate-500">
                            The material has been securely moved to maturation and systems are in sync.
                        </DialogDescription>
                    </DialogHeader>
                    
                    <div className="space-y-4 py-4 px-2">
                        {/* Summary Card */}
                        <div className="grid grid-cols-2 gap-4 text-xs bg-[#f8fafc] p-5 rounded-2xl border border-slate-100 italic">
                             <div className="space-y-1">
                                <span className="text-slate-400 font-black uppercase tracking-widest text-[9px]">Clips Linked</span>
                                <p className="font-black text-blue-600 text-lg">{taggedClips.length} <span className="text-[10px] text-slate-400 uppercase tracking-tighter font-bold">Units</span></p>
                            </div>
                            <div className="space-y-1 text-right">
                                <span className="text-slate-400 font-black uppercase tracking-widest text-[9px]">Consolidated Wt</span>
                                <p className="font-black text-blue-600 text-lg">{totalQty} <span className="text-[10px] text-slate-400 uppercase tracking-tighter font-bold">Kg</span></p>
                            </div>
                        </div>

                        {/* Orchestration Log Style View */}
                        <div className="space-y-2 pt-2">
                             <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground px-1 flex items-center gap-2">
                                <Search className="h-3 w-3" />
                                Orchestration Status
                            </Label>
                            <div className="space-y-1.5">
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
                                                    {res.status === 'Success' ? 'Transaction persisted' : 'Post-back failed'}
                                                </div>
                                            </div>
                                        </div>
                                        <Badge variant="secondary" className={`font-black uppercase tracking-tighter text-[9px] h-6 px-3 rounded-full border-0 ${res.status === 'Success' ? 'bg-green-500 text-white' : 'bg-red-500 text-white'}`}>
                                            {res.status}
                                        </Badge>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2 pt-4">
                        <Button className="w-full h-14 font-black uppercase tracking-widest bg-slate-900 hover:bg-slate-800" onClick={() => {
                            setShowSuccessModal(false)
                            setMixBatchBarcode('')
                            setMixBatchInfo(null)
                            setTaggedClips([])
                            setCurrentStep('mix_batch')
                            setError('')
                        }}>
                             New Sheeting Cycle
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    )
}

