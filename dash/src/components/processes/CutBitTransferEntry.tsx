import { useState, useRef, useEffect } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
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
    Trash2,
    Database,
    Package,
    ArrowRight,
    Search,
    Loader2,
    LayoutGrid,
    User,
    Calendar,
    Clock,
    PlusCircle,
    SearchCheck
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

interface ScannedAsset {
    asset_id: string;
    asset_type: 'Clip' | 'Bin';
    mapping_name: string;
    item_code: string;
    item_name: string;
    spp_batch_number: string;
    native_batch_no: string;
    qty: number;
    available_qty: number;
    source_warehouse: string;
}

export function CutBitTransferEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [scannedAssets, setScannedAssets] = useState<ScannedAsset[]>([])
    const [barcodeInput, setBarcodeInput] = useState<string>('')
    const [operator, setOperator] = useState<string>('')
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

    const inputRef = useRef<HTMLInputElement>(null)

    // API Hooks
    // fallback_to_active=1: keep the dropdown populated when role-data drift
    // (Console User.roles missing the literal "Blanker" string OR Console
    // Employee.user_id unpopulated) would otherwise leave it empty. Function
    // logs a server-side warning when the fallback fires, so the data gap is
    // diagnosable. See Obsidian: Wave 1 / 03 Cut Bit Transfer / C1.0.
    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        { required_role: 'Blanker', fallback_to_active: 1 }
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []
    const operatorListEmpty = availableEmployees !== undefined && employeesList.length === 0

    const { call: validateAsset } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_cut_bit_asset')
    const { call: submitTransfer } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.submit_cut_bit_transfer')

    // Auto-focus barcode input after operator is selected
    const handleOperatorSelect = (val: string) => {
        setOperator(val)
        setError('')
        // Defer focus so the select closes first
        setTimeout(() => inputRef.current?.focus(), 100)
    }

    const handleScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        const barcode = barcodeInput.trim()
        if (!barcode || isValidating) return

        if (!operator) {
            setError('Please select an operator before scanning.')
            return
        }

        if (scannedAssets.find(a => a.asset_id === barcode)) {
            setError(`Asset ${barcode} is already in the list.`)
            setBarcodeInput('')
            return
        }

        setIsValidating(true)
        setError('')

        try {
            const res = await validateAsset({ barcode })
            const result = res?.message || res

            if (result?.status === 'Success') {
                const newAsset: ScannedAsset = {
                    asset_id: result.asset_id,
                    asset_type: result.asset_type,
                    mapping_name: result.mapping_name,
                    item_code: result.item_code,
                    item_name: result.item_name || result.item_code,
                    spp_batch_number: result.spp_batch_number,
                    native_batch_no: result.native_batch_no,
                    qty: result.available_qty,
                    available_qty: result.available_qty,
                    source_warehouse: result.source_warehouse
                }
                setScannedAssets(prev => [newAsset, ...prev])
                setBarcodeInput('')
                inputRef.current?.focus()
            } else {
                setError(result?.message || 'Invalid asset or already transferred')
            }
        } catch (err: any) {
            setError(err.message || 'Validation failed')
        } finally {
            setIsValidating(false)
        }
    }

    const updateAssetQty = (assetId: string, newQty: string) => {
        const val = parseFloat(newQty)
        setScannedAssets(prev => prev.map(a =>
            a.asset_id === assetId ? { ...a, qty: isNaN(val) ? 0 : val } : a
        ))
    }

    const removeAsset = (assetId: string) => {
        setScannedAssets(prev => prev.filter(a => a.asset_id !== assetId))
    }

    const handleSubmit = async () => {
        if (!operator) {
            setError('Please select an operator before submitting.')
            return
        }

        if (scannedAssets.length === 0) {
            setError('No assets scanned. Scan at least one clip or bin.')
            return
        }

        // Validate all assets have valid qty
        const invalidAssets = scannedAssets.filter(a => a.qty <= 0 || a.qty > a.available_qty)
        if (invalidAssets.length > 0) {
            setError(`Invalid quantity for ${invalidAssets[0].asset_type} ${invalidAssets[0].asset_id}. Must be between 0.001 and ${invalidAssets[0].available_qty} Kg.`)
            return
        }

        setIsSubmitting(true)
        setError('')

        try {
            const payload = {
                metadata: {
                    reference_id: `CBT-${Date.now()}`,
                    run_as: operator
                },
                items: scannedAssets.map(a => ({
                    item_code: a.item_code,
                    batch_no: a.native_batch_no,
                    native_batch_no: a.native_batch_no,
                    spp_batch_number: a.spp_batch_number,
                    qty: a.qty,
                    asset_id: a.asset_id,
                    asset_type: a.asset_type,
                    mapping_name: a.mapping_name,
                    source_warehouse: a.source_warehouse,
                    // Bridge field: clip/bin barcode for Legacy scan_barcode resolution
                    clip_name: a.asset_id,
                }))
            }

            const res = await submitTransfer({ payload })
            const result = res?.message || res

            if (result?.status === 'Success' || result?.status === 'Partial Success') {
                // Capture count before assets are cleared
                setCompletedAssetCount(scannedAssets.length)
                setSubmissionResult(result)
                setShowSuccessModal(true)
            } else {
                setError(result?.message || 'Transfer orchestration failed')
            }
        } catch (err: any) {
            setError(err.message || 'Network error')
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleCloseSuccessModal = () => {
        setShowSuccessModal(false)
        setScannedAssets([])
        onComplete?.(submissionResult)
    }

    const handleStartNextBatch = () => {
        setShowSuccessModal(false)
        setScannedAssets([])
        setBarcodeInput('')
        setSubmissionResult(null)
        setTimeout(() => inputRef.current?.focus(), 100)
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
                            <h2 className="text-2xl font-black uppercase tracking-tight text-white italic">Cut Bit Transfer</h2>
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest pl-14">
                            Material Consolidation — Maturation Flow
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        <div className="flex flex-col items-end gap-1">
                            <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                                <Calendar className="h-3 w-3" /> Date
                            </Label>
                            <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg border-0">
                                {format(now, 'dd-MM-yyyy')}
                            </Badge>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                            <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                                <Clock className="h-3 w-3" /> Time
                            </Label>
                            <Badge variant="outline" className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg border-0">
                                {format(now, 'HH:mm')}
                            </Badge>
                        </div>
                    </div>
                </div>

                <Separator className="bg-slate-800" />

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                            <User className="h-3 w-3" /> Process Operator
                        </Label>
                        <SearchableSelect
                            placeholder="SELECT OPERATOR..."
                            options={employeesList.map((emp: any) => ({
                                value: emp.employee_id,
                                label: `${emp.employee_name} (${emp.employee_id})`
                            }))}
                            value={operator}
                            onChange={handleOperatorSelect}
                            className="h-12 bg-slate-800 text-white font-bold border-slate-700 focus:border-blue-500 rounded-xl shadow-none placeholder:text-slate-500"
                        />
                        {operatorListEmpty ? (
                            <p className="text-[10px] text-amber-300 mt-1">
                                No operators found. Likely cause: Console Employee rows
                                without <code>user_id</code> set, or Console User.roles
                                missing &quot;Blanker&quot;. Ask admin to fix Console
                                Employee &lt;-&gt; Console User mapping.
                            </p>
                        ) : null}
                    </div>
                    <div className="space-y-2">
                        <Label className="text-[10px] uppercase font-black text-slate-400 tracking-widest flex items-center gap-1">
                            <Barcode className="h-3 w-3" /> Scan Asset Barcode
                        </Label>
                        <form onSubmit={handleScan} className="flex gap-2">
                            <div className="relative flex-1">
                                <Input
                                    ref={inputRef}
                                    placeholder={!operator ? 'SELECT OPERATOR FIRST...' : 'SCAN CLIP / BIN BARCODE...'}
                                    value={barcodeInput}
                                    onChange={(e) => {
                                        setBarcodeInput(e.target.value)
                                        if (error) setError('')
                                    }}
                                    disabled={!operator || isValidating}
                                    className="h-12 bg-slate-800 text-white font-bold border-slate-700 focus:border-blue-500 rounded-xl shadow-none placeholder:text-slate-500 px-4"
                                    autoFocus
                                />
                            </div>
                            <Button type="submit" size="lg" disabled={isValidating || !operator} className="bg-blue-600 hover:bg-blue-700 font-black px-6 shadow-lg shadow-blue-900/20">
                                {isValidating ? 'CHECKING...' : 'ADD ASSET'}
                            </Button>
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

            <div className="flex-1 overflow-hidden flex flex-col gap-4">
                <div className="flex justify-between items-center px-2">
                    <Label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">
                        Assets Ready for Transfer ({scannedAssets.length})
                    </Label>
                    {scannedAssets.length > 0 && (
                        <button
                            onClick={() => setScannedAssets([])}
                            className="text-[10px] text-destructive hover:underline font-black uppercase tracking-tighter"
                        >
                            Clear Entire Batch
                        </button>
                    )}
                </div>

                <div className="flex-1 border rounded-2xl overflow-hidden bg-white shadow-sm flex flex-col border-slate-200">
                    <div className="overflow-auto flex-1">
                        <table className="w-full text-xs">
                            <thead className="bg-[#f8fafc] border-b-2 border-slate-100 sticky top-0 z-10">
                                <tr>
                                    <th className="text-left p-4 font-black uppercase text-[10px] text-slate-400 tracking-[0.1em]">Asset / Type</th>
                                    <th className="text-left p-4 font-black uppercase text-[10px] text-slate-400 tracking-[0.1em]">Material / Batch</th>
                                    <th className="text-left p-4 font-black uppercase text-[10px] text-slate-400 tracking-[0.1em]">Source WH</th>
                                    <th className="text-right p-4 font-black uppercase text-[10px] text-slate-400 tracking-[0.1em]">Transfer Qty (Kg)</th>
                                    <th className="w-10"></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50">
                                {scannedAssets.length === 0 ? (
                                    <tr>
                                        <td colSpan={5} className="p-24 text-center">
                                            <div className="flex flex-col items-center opacity-30">
                                                <SearchCheck className="h-16 w-16 mb-4 text-slate-400" />
                                                <p className="font-black uppercase tracking-widest text-xs italic">Awaiting Asset Scan</p>
                                            </div>
                                        </td>
                                    </tr>
                                ) : (
                                    scannedAssets.map((asset) => (
                                        <tr key={asset.asset_id} className="hover:bg-blue-50/30 transition-colors group">
                                            <td className="p-4 font-black text-sm text-slate-900 italic tracking-tight">
                                                <div className="flex flex-col">
                                                    <span>{asset.asset_id}</span>
                                                    <span className="text-[9px] text-blue-500 font-bold uppercase">{asset.asset_type}</span>
                                                </div>
                                            </td>
                                            <td className="p-4">
                                                <div className="flex flex-col">
                                                    <span className="font-bold text-slate-700">{asset.item_name}</span>
                                                    <span className="text-[9px] font-mono text-slate-400 uppercase font-black">{asset.spp_batch_number}</span>
                                                </div>
                                            </td>
                                            <td className="p-4">
                                                <Badge variant="outline" className="text-[9px] h-5 font-black uppercase border-slate-200 text-slate-500 bg-slate-50 px-2">{asset.source_warehouse}</Badge>
                                            </td>
                                            <td className="p-4 text-right">
                                                <div className="flex items-center justify-end gap-2">
                                                    <Input
                                                        type="number"
                                                        min={0.001}
                                                        max={asset.available_qty}
                                                        step="any"
                                                        value={asset.qty}
                                                        onChange={(e) => updateAssetQty(asset.asset_id, e.target.value)}
                                                        className="h-8 w-24 text-right font-black text-blue-600 border-blue-200 bg-blue-50 focus:border-blue-500 rounded-lg"
                                                    />
                                                    <span className="text-[10px] text-slate-400 font-bold">/ {asset.available_qty}</span>
                                                </div>
                                            </td>
                                            <td className="p-4">
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => removeAsset(asset.asset_id)}
                                                    className="h-8 w-8 text-slate-300 hover:text-red-500 hover:bg-red-50 transition-colors"
                                                >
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

                <div className="pt-2 flex gap-4">
                    <Button variant="outline" size="lg" className="flex-1 h-16 text-lg font-black uppercase tracking-widest border-2" onClick={() => onCancel?.()}>
                        Exit
                    </Button>
                    <Button
                        size="lg"
                        className="flex-[2] h-16 text-xl font-black bg-primary hover:bg-primary/90 shadow-2xl shadow-blue-500/20 uppercase tracking-[0.2em]"
                        disabled={scannedAssets.length === 0 || isSubmitting || !operator}
                        onClick={handleSubmit}
                    >
                        {isSubmitting ? 'ORCHESTRATING...' : 'Consolidate & Transfer'}
                    </Button>
                </div>
            </div>

            {/* Orchestration Status Modal */}
            <Dialog open={showSuccessModal} onOpenChange={(open) => {
                if (!open) handleCloseSuccessModal()
            }}>
                <DialogContent className="max-w-md bg-background border-2 border-green-500/20">
                    <DialogHeader>
                        <div className="flex justify-center mb-4">
                            <div className="h-20 w-20 bg-green-500/10 rounded-full flex items-center justify-center border-4 border-green-500/20">
                                <CheckCircle2 className="h-12 w-12 text-green-500" />
                            </div>
                        </div>
                        <DialogTitle className="text-center text-3xl font-black uppercase italic tracking-tighter">Consolidation Successful</DialogTitle>
                        <DialogDescription className="text-center font-bold text-slate-500 mt-2">
                            Assets have been successfully moved to the consolidated warehouse.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4 py-4 px-2">
                        {/* Summary Metrics */}
                        <div className="bg-[#f8fafc] p-6 rounded-2xl border border-slate-100 flex items-center justify-between italic">
                            <div className="space-y-1">
                                <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1">Transfer Metric</Label>
                                <p className="font-black text-2xl text-blue-600 leading-none">{completedAssetCount} <span className="text-xs text-slate-400 uppercase tracking-tighter ml-1">Assets Moved</span></p>
                            </div>
                            <div className="h-12 w-12 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-600 border border-blue-500/20">
                                <Package className="h-6 w-6" />
                            </div>
                        </div>

                        {/* Orchestration Status */}
                        <div className="space-y-3 pt-2">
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
                                                {res.target === 'Legacy' ? <Database className="h-5 w-5" /> : <Package className="h-5 w-5" />}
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

                    <Button
                        className="w-full h-14 text-lg font-black uppercase tracking-widest shadow-lg bg-slate-900 hover:bg-slate-800"
                        onClick={handleStartNextBatch}
                    >
                        Start Next Batch
                    </Button>
                </DialogContent>
            </Dialog>
        </div>
    )
}
