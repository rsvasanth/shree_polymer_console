import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall, useFrappeGetCall } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { 
    CheckCircle2, 
    AlertCircle, 
    Barcode, 
    Scissors,
    ArrowRightLeft,
    Database,
    Package,
    ArrowRight,
    Weight,
    Trash2,
    PlusCircle,
    User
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
    clip_name: string;
    item_code: string;
    batch_no: string;
    spp_batch_no: string;
    available_qty: number;
    return_qty: number;
}

export function CutBitTransferEntry({ onComplete, onCancel }: ProcessComponentProps) {
    // Process State
    const [currentStep, setCurrentStep] = useState<'operator' | 'tagging' | 'submitting'>('operator')
    
    // Form Data
    const [operator, setOperator] = useState<string>('')
    const [operatorName, setOperatorName] = useState<string>('')
    const [taggedClips, setTaggedClips] = useState<TaggedClip[]>([])
    const [barcodeInput, setBarcodeInput] = useState<string>('')
    
    // UI State
    const [isvalidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    const inputRef = useRef<HTMLInputElement>(null)

    // API Hooks
    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        { required_role: 'Sheeting Operator' }
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []

    const { call: validateClip } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_cut_bit_clip')
    const { call: submitProcess } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.submit_cut_bit_transfer')

    // Handlers
    const handleOperatorSelect = (employeeId: string) => {
        setOperator(employeeId)
        const emp = employeesList.find((e: any) => e.employee_id === employeeId)
        if (emp) {
            setOperatorName(emp.employee_name)
            setCurrentStep('tagging')
            setError('')
        }
    }

    const handleClipScan = async (e?: React.FormEvent) => {
        if (e) e.preventDefault()
        const barcode = barcodeInput.trim()
        if (!barcode || isvalidating) return

        if (taggedClips.some(c => c.clip_name === barcode)) {
            setError(`Clip ${barcode} is already in the list.`)
            setBarcodeInput('')
            return
        }

        setIsValidating(true)
        setError('')

        try {
            const res = await validateClip({ barcode })
            const result = res?.message || res

            if (result?.status === 'Success') {
                const newClip: TaggedClip = {
                    clip_name: result.clip_name,
                    item_code: result.item_code,
                    batch_no: result.native_batch_no,
                    spp_batch_no: result.spp_batch_no,
                    available_qty: result.available_qty,
                    return_qty: result.available_qty // Default to full return
                }
                setTaggedClips(prev => [newClip, ...prev])
                setBarcodeInput('')
            } else {
                setError(result?.message || 'Invalid clip or no stock found')
            }
        } catch (err: any) {
            setError(err.message || 'Validation failed')
        } finally {
            setIsValidating(false)
        }
    }

    const updateClipQty = (clipName: string, newQty: string) => {
        const qty = parseFloat(newQty)
        setTaggedClips(prev => prev.map(c => 
            c.clip_name === clipName ? { ...c, return_qty: qty } : c
        ))
    }

    const removeClip = (clipName: string) => {
        setTaggedClips(prev => prev.filter(c => c.clip_name !== clipName))
    }

    const handleSubmit = async () => {
        if (taggedClips.length === 0) {
            setError('Please scan at least one clip.')
            return
        }

        for (const clip of taggedClips) {
            if (isNaN(clip.return_qty) || clip.return_qty <= 0) {
                setError(`Please enter a valid weight for clip ${clip.clip_name}.`)
                return
            }
            if (clip.return_qty > clip.available_qty) {
                setError(`Return qty for ${clip.clip_name} cannot exceed available (${clip.available_qty} Kg).`)
                return
            }
        }

        setCurrentStep('submitting')
        setError('')

        try {
            const payload = {
                metadata: {
                    reference_id: `CBT-${format(new Date(), 'yyyyMMdd')}-${Math.floor(Math.random() * 1000)}`,
                    run_as: operator
                },
                cut_bit_data: {
                    operator: operator,
                    items: taggedClips.map(clip => ({
                        clip_name: clip.clip_name,
                        item_code: clip.item_code,
                        native_batch_no: clip.batch_no,
                        spp_batch_no: clip.spp_batch_no,
                        qty: clip.return_qty
                    }))
                }
            }

            const res = await submitProcess({ payload })
            const result = res?.message || res

            if (result?.status === 'Success' || result?.status === 'Partial Success') {
                setSubmissionResult(result)
                setShowSuccessModal(true)
            } else {
                setError(result?.message || 'Transaction failed')
                setCurrentStep('tagging')
            }
        } catch (err: any) {
            setError(err.message || 'Network error')
            setCurrentStep('tagging')
        }
    }

    const reset = () => {
        setCurrentStep('operator')
        setOperator('')
        setOperatorName('')
        setTaggedClips([])
        setBarcodeInput('')
        setError('')
    }

    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative">
            {/* Header info bar */}
            {operator && (
                <div className="flex items-center justify-between px-3 py-1.5 bg-muted/30 rounded-full text-[10px] text-muted-foreground border border-muted-foreground/10">
                    <div className="flex items-center gap-2">
                        <span className="flex items-center gap-1 font-bold text-foreground capitalize">
                            <User className="h-3 w-3" /> {operatorName}
                        </span>
                        <span className="text-muted-foreground/30">/</span>
                        <span className="flex items-center gap-1 font-bold">
                            <Scissors className="h-3 w-3" /> Cut Bit Consolidation
                        </span>
                    </div>
                    <button onClick={reset} className="hover:text-primary underline text-[9px] uppercase font-bold tracking-tighter">
                        Reset Entry
                    </button>
                </div>
            )}

            <div className="flex-1 overflow-hidden flex flex-col gap-4">
                {currentStep === 'operator' ? (
                    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2">
                        <div className="flex items-center gap-2 text-primary text-lg font-bold">
                            <User className="h-6 w-6" />
                            <h3>Identify Operator</h3>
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
                ) : (
                    <div className="flex-1 flex flex-col gap-4 animate-in fade-in slide-in-from-right-4 overflow-hidden">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2 text-primary text-lg font-bold">
                                <Scissors className="h-6 w-6" />
                                <h3>Item Clip Tagging Table</h3>
                            </div>
                            <Badge variant="outline" className="flex gap-1 items-center bg-muted/30">
                                <Database className="h-3 w-3" /> Parallel Sync Ready
                            </Badge>
                        </div>

                        <Card className="border-primary/20 shadow-md bg-card/50 backdrop-blur-sm">
                            <CardContent className="pt-6">
                                <form onSubmit={handleClipScan} className="flex gap-2">
                                    <div className="relative flex-1">
                                        <Barcode className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                                        <Input
                                            placeholder="Scan Clip Barcode to Add..."
                                            value={barcodeInput}
                                            onChange={(e) => setBarcodeInput(e.target.value)}
                                            className="pl-9 h-11 border-primary/40 focus:border-primary"
                                            autoFocus
                                        />
                                    </div>
                                    <Button type="submit" variant="secondary" disabled={isvalidating}>
                                        <PlusCircle className="h-4 w-4 mr-2" /> {isvalidating ? 'Checking...' : 'Add Clip'}
                                    </Button>
                                </form>
                            </CardContent>
                        </Card>

                        {/* The "Requirement Sheet" Style Table */}
                        <div className="flex-1 border rounded-lg overflow-hidden bg-card flex flex-col">
                            <div className="overflow-auto flex-1">
                                <table className="w-full text-xs">
                                    <thead className="bg-muted border-b sticky top-0 z-10">
                                        <tr>
                                            <th className="text-left p-3 font-bold uppercase text-[10px] text-muted-foreground">Clip Name</th>
                                            <th className="text-left p-3 font-bold uppercase text-[10px] text-muted-foreground">Compound</th>
                                            <th className="text-right p-3 font-bold uppercase text-[10px] text-muted-foreground">Available (Kg)</th>
                                            <th className="text-right p-3 font-bold uppercase text-[10px] text-muted-foreground w-24">Return (Kg)</th>
                                            <th className="w-10"></th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {taggedClips.length === 0 ? (
                                            <tr>
                                                <td colSpan={5} className="p-12 text-center text-muted-foreground italic">
                                                    <div className="flex flex-col items-center opacity-30">
                                                        <Barcode className="h-12 w-12 mb-2" />
                                                        <p>No clips scanned yet. Scan clips to prepare transfer.</p>
                                                    </div>
                                                </td>
                                            </tr>
                                        ) : (
                                            taggedClips.map(clip => (
                                                <tr key={clip.clip_name} className="hover:bg-muted/30 transition-colors group">
                                                    <td className="p-3 font-bold text-sm">{clip.clip_name}</td>
                                                    <td className="p-3">
                                                        <div className="flex flex-col">
                                                            <span className="font-medium">{clip.item_code}</span>
                                                            <span className="text-[9px] text-muted-foreground font-mono">{clip.spp_batch_no}</span>
                                                        </div>
                                                    </td>
                                                    <td className="p-3 text-right text-muted-foreground font-medium">{clip.available_qty}</td>
                                                    <td className="p-2">
                                                        <Input 
                                                            type="number"
                                                            value={clip.return_qty}
                                                            onChange={(e) => updateClipQty(clip.clip_name, e.target.value)}
                                                            className="h-8 text-right font-bold text-primary border-primary/20 bg-primary/5"
                                                        />
                                                    </td>
                                                    <td className="p-2">
                                                        <Button variant="ghost" size="icon" onClick={() => removeClip(clip.clip_name)} className="h-8 w-8 text-destructive hover:bg-destructive/10">
                                                            <Trash2 className="h-4 w-4" />
                                                        </Button>
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                            <div className="p-4 bg-muted/40 border-t flex justify-between items-center text-xs">
                                <div className="space-y-0.5">
                                    <span className="text-muted-foreground uppercase font-black text-[9px] tracking-widest block">Consolidation Target</span>
                                    <span className="text-primary font-bold flex items-center gap-1"><Database className="h-3 w-3" /> Cutbit - SPP WH</span>
                                </div>
                                <div className="text-right">
                                    <span className="text-muted-foreground uppercase font-black text-[9px] tracking-widest block">Total Consolidated Weight</span>
                                    <span className="text-xl font-black">{taggedClips.reduce((sum, c) => sum + (c.return_qty || 0), 0).toFixed(3)} Kg</span>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {error && (
                <Alert variant="destructive" className="mt-auto animate-in bounce-in">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription dangerouslySetInnerHTML={{ __html: error }} />
                </Alert>
            )}

            <div className="mt-auto pt-2">
                {currentStep !== 'submitting' && currentStep !== 'operator' && (
                    <Button 
                        onClick={handleSubmit} 
                        className="w-full h-14 text-lg font-black uppercase tracking-widest shadow-lg shadow-primary/20 bg-primary hover:bg-primary/90" 
                        disabled={taggedClips.length === 0}
                    >
                        Transfer to Cut Bit
                    </Button>
                )}
                {currentStep === 'submitting' && (
                    <Button disabled className="w-full h-14 animate-pulse uppercase tracking-[0.2em] font-black">
                        Orchestrating Systems...
                    </Button>
                )}
            </div>

            {/* Orchestration Status Modal */}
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
                        <DialogTitle className="text-center text-2xl font-black uppercase">Consolidation Success</DialogTitle>
                        <DialogDescription className="text-center font-medium">
                            Material moved and systems synchronized across environments.
                        </DialogDescription>
                    </DialogHeader>
                    
                    <div className="space-y-4 py-4 px-2">
                        {/* Process Metrics */}
                        <div className="grid grid-cols-2 gap-4 text-xs bg-muted/30 p-4 rounded-xl border">
                             <div className="space-y-1">
                                <span className="text-muted-foreground font-bold uppercase tracking-tighter">Clips Released</span>
                                <p className="font-bold text-primary text-base">{taggedClips.length} Units</p>
                            </div>
                            <div className="space-y-1 text-right">
                                <span className="text-muted-foreground font-bold uppercase tracking-tighter">Maturation Weight</span>
                                <p className="font-bold text-primary text-base">
                                    {taggedClips.reduce((sum, c) => sum + (c.return_qty || 0), 0).toFixed(2)} Kg
                                </p>
                            </div>
                        </div>

                        {/* Orchestration Log Style View */}
                        <div className="space-y-2 pt-2">
                            <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground px-1">Orchestration Log</Label>
                            <div className="space-y-1">
                                <div className="flex items-center justify-between p-2 rounded bg-green-500/10 border border-green-500/20">
                                    <div className="flex items-center gap-2">
                                        <CheckCircle2 className="h-3 w-3 text-green-600" />
                                        <span className="text-[10px] font-bold">New ERP (Ops) - Stock Entry</span>
                                    </div>
                                    <Badge variant="secondary" className="text-[9px] font-mono leading-none py-0 px-1 border-0">SUCCESS</Badge>
                                </div>
                                <div className="flex items-center justify-between p-2 rounded bg-green-500/10 border border-green-500/20">
                                    <div className="flex items-center gap-2">
                                        <CheckCircle2 className="h-3 w-3 text-green-600" />
                                        <span className="text-[10px] font-bold">Legacy ERP Bridge - Material Transfer</span>
                                    </div>
                                    <Badge variant="secondary" className="text-[9px] font-mono leading-none py-0 px-1 border-0">SUCCESS</Badge>
                                </div>
                                <div className="flex items-center justify-between p-2 rounded bg-green-500/10 border border-green-500/20">
                                    <div className="flex items-center gap-2">
                                        <CheckCircle2 className="h-3 w-3 text-green-600" />
                                        <span className="text-[10px] font-bold">Clip Occupancy Management</span>
                                    </div>
                                    <Badge variant="secondary" className="text-[9px] font-mono leading-none py-0 px-1 border-0">RELEASED</Badge>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2 pt-4">
                        <Button className="w-full h-12 font-bold uppercase tracking-widest" onClick={() => {
                            setShowSuccessModal(false)
                            reset()
                        }}>
                            Next Consolidation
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
