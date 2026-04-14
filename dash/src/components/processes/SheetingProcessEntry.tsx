import { useState, useEffect } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { 
    User, 
    CheckCircle2, 
    AlertCircle, 
    Search, 
    Database, 
    LayoutGrid, 
    Barcode,
    Hash,
    Trash2,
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

interface SheetingClip {
    sheeting_clip: string;
    clip_no: string;
    status: 'Available' | 'Occupied';
    is_available: boolean;
}

interface TaggedClip {
    sheeting_clip: string;
    clip_no: string;
    qty: number;
}

export function SheetingProcessEntry({ onComplete, onCancel }: ProcessComponentProps) {
    // Process State
    const [currentStep, setCurrentStep] = useState<'operator' | 'mix_batch' | 'clip_tagging' | 'submitting'>('operator')
    
    // Form Data
    const [operator, setOperator] = useState<string>('')
    const [operatorName, setOperatorName] = useState<string>('')
    const [mixBatchBarcode, setMixBatchBarcode] = useState<string>('')
    const [mixBatchInfo, setMixBatchInfo] = useState<any>(null)
    const [taggedClips, setTaggedClips] = useState<TaggedClip[]>([])
    const [totalQty, setTotalQty] = useState<string>('')
    
    // UI State
    const [error, setError] = useState<string>('')
    const [isScanning, setIsScanning] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)
    const [barcodeInput, setBarcodeInput] = useState<string>('')

    // 1. API Hooks
    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        { required_role: 'Sheeting Operator' }
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []

    const { data: clipsData, mutate: refreshClips } = useFrappeGetCall<any>(
        'shree_polymer_console.shree_polymer_console.api.get_available_clips',
        {}
    )
    const clipsList: SheetingClip[] = clipsData?.clips || []

    const { call: validateMixBarcode } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_sheeting_barcode'
    )

    const { call: validateClipBarcode } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_sheeting_clip'
    )

    const { call: submitProcess } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.submit_sheeting_process'
    )

    // 2. Handlers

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
        if (!barcode || isScanning) return
        setIsScanning(true)
        setError('')
        
        try {
            const res = await validateMixBarcode({ barcode })
            const result = res?.message || res
            
            if (result?.status === 'Success') {
                setMixBatchInfo(result.stock)
                setMixBatchBarcode(barcode)
                setTotalQty(result.stock.available_qty.toString())
                setCurrentStep('clip_tagging')
                setBarcodeInput('')
            } else {
                setError(result?.message || 'Invalid mix batch barcode')
            }
        } catch (err: any) {
            setError(err.message || 'Validation failed')
        } finally {
            setIsScanning(false)
        }
    }

    const handleClipScan = async (barcode: string) => {
        if (!barcode || currentStep !== 'clip_tagging' || isScanning) return
        
        // Prevent duplicate clips in the table
        const normalizedBarcode = barcode.trim()
        
        setIsScanning(true)
        setError('')

        try {
            const res = await validateClipBarcode({ barcode: normalizedBarcode })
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
                    qty: parseFloat(totalQty)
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

    const removeClip = (clipName: string) => {
        setTaggedClips(prev => prev.filter(c => c.sheeting_clip !== clipName))
    }

    const handleGlobalScan = (e: React.FormEvent) => {
        e.preventDefault()
        const code = barcodeInput.trim()
        if (!code) return
        
        if (currentStep === 'mix_batch') {
            handleMixBatchScan(code)
        } else if (currentStep === 'clip_tagging') {
            handleClipScan(code)
        }
    }

    const handleSubmit = async () => {
        if (!operator || !mixBatchBarcode || taggedClips.length === 0 || !totalQty) {
            setError('Please complete all fields and tag at least one clip.')
            return
        }

        setCurrentStep('submitting')
        setError('')

        try {
            // Standardized payload for both targets
            const payload = {
                metadata: {
                    reference_id: `SHT-${format(new Date(), 'yyyyMMdd')}-${mixBatchBarcode.slice(-4)}`,
                    run_as: operator
                },
                stock_entry_data: {
                    posting_date: format(new Date(), 'yyyy-MM-dd'),
                    posting_time: format(new Date(), 'HH:mm:ss'),
                    item_code: mixBatchInfo.item_code,
                    items: [
                        {
                            item_code: mixBatchInfo.item_code,
                            s_warehouse: "Compound - SPP",
                            t_warehouse: "Sheeting - SPP",
                            qty: parseFloat(totalQty),
                            batch_no: mixBatchInfo.batch_no,
                            spp_batch_number: mixBatchInfo.spp_batch_no
                        }
                    ],
                    tagged_clips: taggedClips, // For ops_map_clips action
                    legacy_payload: {
                        operator: operator,
                        mix_barcode: mixBatchBarcode,
                        clips: taggedClips.map(c => c.sheeting_clip),
                        qty: parseFloat(totalQty)
                    }
                }
            }

            const res = await submitProcess({ payload })
            const result = res?.message || res

            if (result?.status === 'Success' || result?.status === 'Partial Success') {
                setSubmissionResult(result)
                setShowSuccessModal(true)
                refreshClips()
            } else {
                setError(result?.message || 'Submission failed')
                setCurrentStep('clip_tagging')
            }
        } catch (err: any) {
            setError(err.message || 'Network error')
            setCurrentStep('clip_tagging')
        }
    }

    const renderStepOperator = () => (
        <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2">
            <div className="flex items-center gap-2 text-primary text-lg font-bold">
                <User className="h-6 w-6" />
                <h3>Step 1: Identify Operator</h3>
            </div>
            <div className="space-y-2">
                <Label htmlFor="operator-select">Select Sheeting Operator</Label>
                <SearchableSelect
                    id="operator-select"
                    options={employeesList.map((e: any) => ({
                        value: e.employee_id,
                        label: `${e.employee_id} - ${e.employee_name}`
                    }))}
                    value={operator}
                    onSelect={handleOperatorSelect}
                    placeholder="Search operator..."
                />
            </div>
        </div>
    )

    const renderStepMixBatch = () => (
        <div className="space-y-4 animate-in fade-in slide-in-from-right-4">
            <div className="flex items-center gap-2 text-primary text-lg font-bold">
                <Barcode className="h-6 w-6" />
                <h3>Step 2: Scan Compound Batch</h3>
            </div>
            <form onSubmit={handleGlobalScan} className="flex gap-2">
                <div className="relative flex-1">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Scan Batch Barcode..."
                        value={barcodeInput}
                        onChange={(e) => setBarcodeInput(e.target.value)}
                        className="pl-9 h-11"
                        autoFocus
                    />
                </div>
                <Button type="submit" disabled={isScanning}>
                    {isScanning ? 'Checking Stock...' : 'Validate'}
                </Button>
            </form>
            <Alert className="bg-muted/50 border-dashed">
                <LayoutGrid className="h-4 w-4" />
                <AlertDescription>
                    Requires batch to be in <b>U3-Store</b>.
                </AlertDescription>
            </Alert>
        </div>
    )

    const renderStepClipTagging = () => (
        <div className="space-y-6 animate-in fade-in slide-in-from-right-4">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-primary text-lg font-bold">
                    <LayoutGrid className="h-6 w-6" />
                    <h3>Step 3: Item Clip Tagging Table</h3>
                </div>
                <Badge variant="outline" className="flex gap-1 items-center">
                    <Database className="h-3 w-3" /> Live Sync Active
                </Badge>
            </div>

            <Card className="bg-primary/5 border-primary/20">
                <CardContent className="pt-6 grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground uppercase font-bold">Compound</Label>
                        <p className="font-bold text-sm truncate">{mixBatchInfo?.item_code}</p>
                    </div>
                    <div className="space-y-1 text-right">
                        <Label className="text-[10px] text-muted-foreground uppercase font-bold">Available Qty</Label>
                        <Input 
                            value={totalQty} 
                            onChange={(e) => setTotalQty(e.target.value)}
                            className="h-8 text-right font-bold w-full"
                            type="number"
                        />
                    </div>
                </CardContent>
            </Card>

            <div className="space-y-4">
                <form onSubmit={handleGlobalScan} className="flex gap-2">
                    <div className="relative flex-1">
                        <Barcode className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            placeholder="Scan Clip to Add..."
                            value={barcodeInput}
                            onChange={(e) => setBarcodeInput(e.target.value)}
                            className="pl-9 h-11 border-primary/40 focus:border-primary"
                            autoFocus
                        />
                    </div>
                    <Button type="submit" variant="secondary" disabled={isScanning}>
                        <PlusCircle className="h-4 w-4 mr-2" /> Add Clip
                    </Button>
                </form>

                {/* The "Requirement Sheet" Style Table */}
                <div className="border rounded-lg overflow-hidden bg-card">
                    <table className="w-full text-xs">
                        <thead className="bg-muted border-b">
                            <tr>
                                <th className="text-left p-3 font-bold uppercase text-[10px] text-muted-foreground">Clip Name</th>
                                <th className="text-left p-3 font-bold uppercase text-[10px] text-muted-foreground">Batch Number</th>
                                <th className="text-right p-3 font-bold uppercase text-[10px] text-muted-foreground">Qty (kg)</th>
                                <th className="w-10"></th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {taggedClips.length === 0 ? (
                                <tr>
                                    <td colSpan={4} className="p-8 text-center text-muted-foreground italic">
                                        No clips tagged yet. Scan a clip to start tagging.
                                    </td>
                                </tr>
                            ) : (
                                taggedClips.map(clip => (
                                    <tr key={clip.sheeting_clip} className="hover:bg-muted/30">
                                        <td className="p-3 font-bold">{clip.clip_no}</td>
                                        <td className="p-3 font-mono text-muted-foreground">{mixBatchBarcode}</td>
                                        <td className="p-3 text-right font-bold text-primary">{totalQty}</td>
                                        <td className="p-2">
                                            <Button variant="ghost" size="icon" onClick={() => removeClip(clip.sheeting_clip)} className="h-8 w-8 text-destructive hover:bg-destructive/10">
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
                className="w-full h-14 text-lg font-black uppercase tracking-widest shadow-lg shadow-primary/20" 
                disabled={taggedClips.length === 0 || !totalQty || currentStep === 'submitting'}
            >
                {currentStep === 'submitting' ? 'Orchestrating Environments...' : 'Finalize Sheeting Entry'}
            </Button>
        </div>
    )

    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative">
            {/* Context breadcrumbs */}
            {operator && (
                <div className="flex items-center justify-between px-3 py-1.5 bg-muted/30 rounded-full text-[10px] text-muted-foreground border border-muted-foreground/10">
                    <div className="flex items-center gap-2">
                        <span className="flex items-center gap-1 font-bold text-foreground">
                            <User className="h-3 w-3" /> {operatorName}
                        </span>
                        {mixBatchBarcode && (
                            <>
                                <span className="text-muted-foreground/30">/</span>
                                <span className="flex items-center gap-1 font-mono">
                                    <Hash className="h-3 w-3" /> {mixBatchBarcode}
                                </span>
                            </>
                        )}
                    </div>
                    <button onClick={() => setCurrentStep('operator')} className="hover:text-primary underline text-[9px] uppercase font-bold tracking-tighter">
                        Reset Entry
                    </button>
                </div>
            )}

            <div className="flex-1 overflow-y-auto">
                {currentStep === 'operator' && renderStepOperator()}
                {currentStep === 'mix_batch' && renderStepMixBatch()}
                {(currentStep === 'clip_tagging' || currentStep === 'submitting') && renderStepClipTagging()}
            </div>

            {error && (
                <Alert variant="destructive" className="mt-auto animate-in bounce-in duration-300">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription dangerouslySetInnerHTML={{ __html: error }} />
                </Alert>
            )}

            {/* Success Summary Modal */}
            <Dialog open={showSuccessModal} onOpenChange={(open) => {
                if (!open) {
                    setShowSuccessModal(false)
                    onComplete?.(submissionResult)
                }
            }}>
                <DialogContent className="max-w-md bg-background border-2 border-green-500/20">
                    <DialogHeader>
                        <div className="flex justify-center mb-4">
                            <div className="h-16 w-16 bg-green-500/10 rounded-full flex items-center justify-center border-4 border-green-500/20">
                                <CheckCircle2 className="h-10 w-10 text-green-500" />
                            </div>
                        </div>
                        <DialogTitle className="text-center text-2xl font-black">SHEETING SUCCESS</DialogTitle>
                        <DialogDescription className="text-center font-medium">
                            Orchestration complete across Ops and Legacy systems.
                        </DialogDescription>
                    </DialogHeader>
                    
                    <div className="space-y-4 py-4 bg-muted/30 rounded-xl p-4 border border-muted-foreground/10">
                        <div className="grid grid-cols-2 gap-4 text-xs">
                             <div className="space-y-1">
                                <span className="text-muted-foreground font-bold uppercase">Clips Linked</span>
                                <p className="font-bold text-primary">{taggedClips.length} Units</p>
                            </div>
                            <div className="space-y-1 text-right">
                                <span className="text-muted-foreground font-bold uppercase">Net Weight</span>
                                <p className="font-bold text-primary">{totalQty} Kg</p>
                            </div>
                            <div className="col-span-2 pt-2 border-t border-dashed border-muted-foreground/20">
                                <span className="text-muted-foreground font-bold uppercase">Reference ID</span>
                                <p className="font-mono text-[10px] break-all">{submissionResult?.reference_id}</p>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2 pt-4">
                        <Button className="w-full h-12 font-bold uppercase tracking-widest" onClick={() => {
                            setShowSuccessModal(false)
                            setMixBatchBarcode('')
                            setMixBatchInfo(null)
                            setTaggedClips([])
                            setCurrentStep('mix_batch')
                            setError('')
                        }}>
                            Next Sheeting Entry
                        </Button>
                        <Button variant="outline" className="w-full" onClick={() => onCancel?.()}>
                            Back to Dashboard
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    )
}
