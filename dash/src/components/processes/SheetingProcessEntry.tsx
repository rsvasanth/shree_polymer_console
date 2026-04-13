import { useState, useEffect, useRef } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { 
    Calendar, 
    User, 
    Package, 
    CheckCircle2, 
    AlertCircle, 
    Search, 
    Database, 
    LayoutGrid, 
    Barcode,
    Hash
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

export function SheetingProcessEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {
    // Process State
    const [currentStep, setCurrentStep] = useState<'operator' | 'mix_batch' | 'clip_selection' | 'submitting'>('operator')
    
    // Form Data
    const [operator, setOperator] = useState<string>('')
    const [operatorName, setOperatorName] = useState<string>('')
    const [mixBatchBarcode, setMixBatchBarcode] = useState<string>('')
    const [mixBatchInfo, setMixBatchInfo] = useState<any>(null)
    const [selectedClip, setSelectedClip] = useState<SheetingClip | null>(null)
    const [qty, setQty] = useState<string>('')
    
    // UI State
    const [error, setError] = useState<string>('')
    const [isScanning, setIsScanning] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)
    const [barcodeInput, setBarcodeInput] = useState<string>('')

    // 1. API Hooks
    
    // Fetch available employees
    const { data: availableEmployees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        { required_role: 'Sheeting Operator' }
    )
    const employeesList = Array.isArray(availableEmployees) ? availableEmployees : (availableEmployees as any)?.message || []

    // Fetch available clips (Local Cache)
    const { data: clipsData, mutate: refreshClips } = useFrappeGetCall<any>(
        'shree_polymer_console.shree_polymer_console.api.get_available_clips',
        {}
    )
    const clipsList: SheetingClip[] = clipsData?.clips || []

    // Validate Mix Barcode
    const { call: validateMixBarcode } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_sheeting_barcode'
    )

    // Validate Clip Barcode
    const { call: validateClipBarcode } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_sheeting_clip'
    )

    // Submit Process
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
                setQty(result.stock.available_qty.toString())
                setCurrentStep('clip_selection')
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
        if (!barcode || currentStep !== 'clip_selection' || isScanning) return
        setIsScanning(true)
        setError('')

        try {
            const res = await validateClipBarcode({ barcode })
            const result = res?.message || res

            if (result?.status === 'Success') {
                const clip = clipsList.find(c => c.sheeting_clip === result.clip.name)
                if (clip) {
                    setSelectedClip(clip)
                    setBarcodeInput('')
                } else {
                    setError('Clip found but not in local cache list. Please sync.')
                }
            } else {
                setError(result?.message || 'Invalid clip barcode')
            }
        } catch (err: any) {
            setError(err.message || 'Validation failed')
        } finally {
            setIsScanning(false)
        }
    }

    const handleGlobalScan = (e: React.FormEvent) => {
        e.preventDefault()
        const code = barcodeInput.trim()
        if (!code) return
        
        if (currentStep === 'mix_batch') {
            handleMixBatchScan(code)
        } else if (currentStep === 'clip_selection') {
            handleClipScan(code)
        }
    }

    const handleSubmit = async () => {
        if (!operator || !mixBatchBarcode || !selectedClip || !qty) {
            setError('Please complete all fields.')
            return
        }

        setCurrentStep('submitting')
        setError('')

        try {
            const payload = {
                operator,
                mix_barcode: mixBatchBarcode,
                sheeting_clip: selectedClip.sheeting_clip,
                qty: parseFloat(qty),
                posting_date: format(new Date(), 'yyyy-MM-dd'),
                posting_time: format(new Date(), 'HH:mm:ss')
            }

            const res = await submitProcess({ payload })
            const result = res?.message || res

            if (result?.status === 'Success') {
                setSubmissionResult(result)
                setShowSuccessModal(true)
                // Local cache update is handled by backend return of impacted_clips
                // which apply_clip_updates handles, but we can also refresh local list
                refreshClips()
            } else {
                setError(result?.message || 'Submission failed')
                setCurrentStep('clip_selection')
            }
        } catch (err: any) {
            setError(err.message || 'Network error')
            setCurrentStep('clip_selection')
        }
    }

    // 3. Render Helpers

    const renderStepOperator = () => (
        <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2">
            <div className="flex items-center gap-2 text-primary">
                <User className="h-5 w-5" />
                <h3 className="font-semibold">Step 1: Identify Operator</h3>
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
            <div className="flex items-center gap-2 text-primary">
                <Barcode className="h-5 w-5" />
                <h3 className="font-semibold">Step 2: Scan Compound Mix Batch</h3>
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
                    {isScanning ? 'Validating...' : 'Validate'}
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

    const renderStepClipSelection = () => (
        <div className="space-y-6 animate-in fade-in slide-in-from-right-4">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-primary">
                    <LayoutGrid className="h-5 w-5" />
                    <h3 className="font-semibold">Step 3: Attach Sheeting Clip</h3>
                </div>
                <Badge variant="outline" className="flex gap-1 items-center">
                    <Database className="h-3 w-3" /> Local Cache Active
                </Badge>
            </div>

            <Card className="bg-muted/30 border-none shadow-none">
                <CardContent className="pt-6 grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground uppercase">Compound</Label>
                        <p className="font-medium text-sm truncate">{mixBatchInfo?.item_code}</p>
                    </div>
                    <div className="space-y-1 text-right">
                        <Label className="text-xs text-muted-foreground uppercase">Batch Qty</Label>
                        <p className="font-medium text-sm">{mixBatchInfo?.available_qty} {mixBatchInfo?.stock_uom}</p>
                    </div>
                </CardContent>
            </Card>

            <form onSubmit={handleGlobalScan} className="flex gap-2">
                <div className="relative flex-1">
                    <Barcode className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Scan Clip Barcode..."
                        value={barcodeInput}
                        onChange={(e) => setBarcodeInput(e.target.value)}
                        className="pl-9 h-11 border-primary/50"
                        autoFocus
                    />
                </div>
                <Button type="submit" variant="secondary" disabled={isScanning}>
                    Scan
                </Button>
            </form>

            <div className="space-y-3">
                <Label>Or Select Available Clip From Grid</Label>
                <div className="grid grid-cols-5 gap-2 max-h-[240px] overflow-y-auto p-1">
                    {clipsList.map((clip) => (
                        <button
                            key={clip.sheeting_clip}
                            onClick={() => clip.is_available && setSelectedClip(clip)}
                            disabled={!clip.is_available}
                            className={`
                                flex flex-col items-center justify-center p-2 rounded-lg border transition-all text-[10px] font-bold h-16
                                ${clip.is_available 
                                    ? selectedClip?.sheeting_clip === clip.sheeting_clip
                                        ? 'bg-primary text-primary-foreground border-primary scale-105 shadow-md'
                                        : 'bg-background hover:border-primary border-muted-foreground/20'
                                    : 'bg-muted/50 opacity-40 cursor-not-allowed border-transparent'
                                }
                            `}
                        >
                            <span className="truncate w-full">{clip.clip_no}</span>
                            <span className={`mt-1 h-1.5 w-1.5 rounded-full ${clip.is_available ? 'bg-green-500' : 'bg-red-500'}`} />
                        </button>
                    ))}
                </div>
            </div>

            {selectedClip && (
                <div className="p-4 bg-primary/5 rounded-lg border border-primary/20 flex items-center justify-between">
                    <div>
                        <p className="text-xs text-muted-foreground">Selected Clip</p>
                        <p className="font-bold text-lg">{selectedClip.clip_no}</p>
                    </div>
                    <div className="text-right">
                        <Label htmlFor="sheeting-qty" className="text-xs text-muted-foreground uppercase">Qty (Kg)</Label>
                        <Input 
                            id="sheeting-qty"
                            type="number"
                            value={qty}
                            onChange={(e) => setQty(e.target.value)}
                            className="w-24 mt-1 text-right font-bold h-9"
                        />
                    </div>
                </div>
            )}

            <Button 
                onClick={handleSubmit} 
                className="w-full h-12 text-lg font-bold" 
                disabled={!selectedClip || !qty || currentStep === 'submitting'}
            >
                {currentStep === 'submitting' ? 'Completing Transaction...' : 'Submit Sheeting Entry'}
            </Button>
        </div>
    )

    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative">
            {/* Header info bar */}
            {operator && (
                <div className="flex items-center justify-between px-2 py-1 bg-muted/30 rounded-full text-[10px] text-muted-foreground">
                    <div className="flex items-center gap-1">
                        <User className="h-3 w-3" /> {operatorName} ({operator})
                    </div>
                    <div className="flex items-center gap-3">
                        {mixBatchBarcode && (
                            <span className="flex items-center gap-1 text-primary font-medium">
                                <Hash className="h-3 w-3" /> {mixBatchBarcode}
                            </span>
                        )}
                        <button onClick={() => setCurrentStep('operator')} className="hover:text-primary underline">
                            Change
                        </button>
                    </div>
                </div>
            )}

            <div className="flex-1 overflow-y-auto">
                {currentStep === 'operator' && renderStepOperator()}
                {currentStep === 'mix_batch' && renderStepMixBatch()}
                {(currentStep === 'clip_selection' || currentStep === 'submitting') && renderStepClipSelection()}
            </div>

            {error && (
                <Alert variant="destructive" className="mt-auto animate-in fade-in zoom-in-95">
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
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <div className="flex justify-center mb-4">
                            <div className="h-16 w-16 bg-green-100 rounded-full flex items-center justify-center">
                                <CheckCircle2 className="h-10 w-10 text-green-600" />
                            </div>
                        </div>
                        <DialogTitle className="text-center text-2xl">Sheeting Complete</DialogTitle>
                        <DialogDescription className="text-center">
                            Transaction submitted successfully to both Ops and Legacy sites.
                        </DialogDescription>
                    </DialogHeader>
                    
                    <div className="space-y-4 py-4">
                        <div className="grid grid-cols-2 gap-4 text-sm">
                            <div className="space-y-1">
                                <span className="text-muted-foreground">Clip</span>
                                <p className="font-bold text-lg">{selectedClip?.clip_no}</p>
                            </div>
                            <div className="space-y-1 text-right">
                                <span className="text-muted-foreground">Quantity</span>
                                <p className="font-bold text-lg">{qty} Kg</p>
                            </div>
                            <div className="space-y-1">
                                <span className="text-muted-foreground">Batch</span>
                                <p className="font-mono">{mixBatchBarcode}</p>
                            </div>
                            <div className="space-y-1 text-right">
                                <span className="text-muted-foreground">Status</span>
                                <Badge className="bg-green-600">Occupied</Badge>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2">
                        <Button className="w-full" onClick={() => {
                            setShowSuccessModal(false)
                            // Reset state for next entry but keep operator
                            setMixBatchBarcode('')
                            setMixBatchInfo(null)
                            setSelectedClip(null)
                            setQty('')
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

            <div className="hidden">
                 {/* For any future label printing expansion */}
            </div>
        </div>
    )
}
