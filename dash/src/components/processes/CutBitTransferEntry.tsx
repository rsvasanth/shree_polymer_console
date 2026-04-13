import { useState, useRef } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
    Weight
} from 'lucide-react'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog"
import type { ProcessComponentProps } from '../../lib/processRegistry'

export function CutBitTransferEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [step, setStep] = useState<'scan' | 'entry' | 'submitting'>('scan')
    const [barcodeInput, setBarcodeInput] = useState<string>('')
    const [clipInfo, setClipInfo] = useState<any>(null)
    const [returnQty, setReturnQty] = useState<string>('')
    const [isvalidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    const inputRef = useRef<HTMLInputElement>(null)

    // API Hooks
    const { call: validateClip } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_cut_bit_clip')
    const { call: submitTransfer } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.submit_cut_bit_transfer')

    const handleScan = async (e: React.FormEvent) => {
        e.preventDefault()
        const barcode = barcodeInput.trim()
        if (!barcode || isvalidating) return

        setIsValidating(true)
        setError('')

        try {
            const res = await validateClip({ barcode })
            const result = res?.message || res

            if (result?.status === 'Success') {
                setClipInfo(result)
                setReturnQty(result.available_qty.toString())
                setStep('entry')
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

    const handleSubmit = async () => {
        const qty = parseFloat(returnQty)
        if (isNaN(qty) || qty <= 0) {
            setError('Please enter a valid weight.')
            return
        }

        if (qty > clipInfo.available_qty) {
            setError(`Cannot return more than available quantity (${clipInfo.available_qty} Kg).`)
            return
        }

        setStep('submitting')
        setError('')

        try {
            const payload = {
                clip_name: clipInfo.clip_name,
                item_code: clipInfo.item_code,
                native_batch_no: clipInfo.native_batch_no,
                qty: qty
            }

            const res = await submitTransfer({ payload })
            const result = res?.message || res

            if (result?.status === 'Success') {
                setSubmissionResult(result)
                setShowSuccessModal(true)
            } else {
                setError(result?.message || 'Transaction failed')
                setStep('entry')
            }
        } catch (err: any) {
            setError(err.message || 'Network error')
            setStep('entry')
        }
    }

    const reset = () => {
        setStep('scan')
        setClipInfo(null)
        setReturnQty('')
        setBarcodeInput('')
        setError('')
    }

    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative">
            <div className="flex items-center justify-between px-2">
                <div className="flex items-center gap-2">
                    <Scissors className="h-5 w-5 text-primary" />
                    <h2 className="text-xl font-bold uppercase tracking-tight">Cut Bit Transfer</h2>
                </div>
                <Badge variant="outline" className="flex gap-1 items-center bg-muted/30">
                    <Database className="h-3 w-3" /> Ops Direct Connected
                </Badge>
            </div>

            <Card className="border-primary/20 shadow-lg bg-card/50 backdrop-blur-sm">
                <CardHeader className="pb-3 border-b border-border/40">
                    <CardTitle className="text-sm font-medium text-muted-foreground flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <Barcode className="h-4 w-4" /> 
                            {step === 'scan' ? 'Step 1: Scan Source Clip' : 'Step 2: Enter Return Quantity'}
                        </div>
                        {step === 'entry' && (
                            <button onClick={reset} className="text-primary hover:underline flex items-center gap-1 text-[10px]">
                                <ArrowRightLeft className="h-3 w-3" /> Rescan
                            </button>
                        )}
                    </CardTitle>
                </CardHeader>
                <CardContent className="pt-6">
                    {step === 'scan' ? (
                        <form onSubmit={handleScan} className="flex gap-2">
                            <div className="relative flex-1">
                                <Input
                                    ref={inputRef}
                                    placeholder="Scan Barcode Text..."
                                    value={barcodeInput}
                                    onChange={(e) => setBarcodeInput(e.target.value)}
                                    className="h-14 text-xl font-bold pl-4 border-primary/30 focus-visible:ring-primary shadow-inner"
                                    autoFocus
                                />
                            </div>
                            <Button type="submit" size="lg" disabled={isvalidating} className="px-8 h-14 font-bold">
                                {isvalidating ? 'Verifying...' : 'Scan'}
                            </Button>
                        </form>
                    ) : (
                        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div className="p-4 rounded-2xl bg-muted/50 border border-border shadow-sm">
                                    <Label className="text-[10px] text-muted-foreground uppercase font-bold mb-1 block tracking-wider">Source Material</Label>
                                    <p className="font-bold text-lg leading-tight">{clipInfo?.item_code}</p>
                                    <p className="text-[10px] text-muted-foreground mt-1 font-mono truncate">{clipInfo?.spp_batch_number}</p>
                                </div>
                                <div className="p-4 rounded-2xl bg-primary/5 border border-primary/10 shadow-sm text-right">
                                    <Label className="text-[10px] text-muted-foreground uppercase font-bold mb-1 block tracking-wider">Available Stock</Label>
                                    <p className="font-bold text-lg leading-tight text-primary">{clipInfo?.available_qty} Kg</p>
                                    <p className="text-[10px] text-primary/60 mt-1 uppercase font-bold">In Sheeting WH</p>
                                </div>
                            </div>

                            <div className="space-y-4">
                                <div className="flex items-center gap-2 text-muted-foreground">
                                    <Weight className="h-4 w-4" />
                                    <Label className="font-bold">Enter Maturation Return Weight (Kg)</Label>
                                </div>
                                <div className="relative">
                                    <Input
                                        type="number"
                                        value={returnQty}
                                        onChange={(e) => setReturnQty(e.target.value)}
                                        className="h-16 text-4xl font-black text-center border-primary focus-visible:ring-offset-2"
                                        autoFocus
                                    />
                                    <div className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground font-bold">
                                        Kg
                                    </div>
                                </div>
                                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-muted-foreground px-1">
                                    <span>Cut Bit Consolidation</span>
                                    <ArrowRight className="h-3 w-3" />
                                    <span className="text-primary">Cutbit - SPP</span>
                                </div>
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>

            {error && (
                <Alert variant="destructive" className="animate-in fade-in zoom-in-95">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            )}

            <div className="mt-auto pt-2 flex gap-2">
                <Button variant="outline" size="lg" className="flex-1 h-16 text-lg" onClick={() => onCancel?.()}>
                    Cancel
                </Button>
                {step === 'entry' && (
                    <Button 
                        size="lg" 
                        className="flex-[2] h-16 text-xl font-black bg-primary hover:bg-primary/90 shadow-xl shadow-primary/20" 
                        disabled={step === 'submitting'}
                        onClick={handleSubmit}
                    >
                        {step === 'submitting' ? 'Processing...' : 'Transfer to Cut Bit'}
                    </Button>
                )}
            </div>

            {/* Success Modal */}
            <Dialog open={showSuccessModal} onOpenChange={(open) => {
                if (!open) {
                    setShowSuccessModal(false)
                    onComplete?.(submissionResult)
                }
            }}>
                <DialogContent className="max-w-md bg-background border-green-500/20">
                    <DialogHeader>
                        <div className="flex justify-center mb-4">
                            <div className="h-20 w-20 bg-green-100 rounded-full flex items-center justify-center shadow-inner">
                                <CheckCircle2 className="h-12 w-12 text-green-600" />
                            </div>
                        </div>
                        <DialogTitle className="text-center text-3xl font-black text-green-700">Transfer Success</DialogTitle>
                        <DialogDescription className="text-center text-lg font-medium">
                            Material has been moved to the <span className="text-primary font-bold lowercase">Cut Bit Warehouse</span>.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-6 py-4">
                        <div className="bg-muted/40 p-4 rounded-2xl border space-y-3">
                            <div className="flex justify-between items-center text-sm">
                                <span className="text-muted-foreground font-medium">Stock Entry</span>
                                <Badge variant="secondary" className="font-mono text-[10px]">{submissionResult?.stock_entry}</Badge>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-muted-foreground text-sm font-medium">Released Clip</span>
                                <span className="font-black text-lg">{clipInfo?.clip_name}</span>
                            </div>
                            <div className="pt-2 border-t flex justify-between items-baseline">
                                <span className="text-muted-foreground text-sm font-medium">Final Qty</span>
                                <span className="font-black text-2xl text-primary">{returnQty} <span className="text-xs font-bold text-muted-foreground tracking-tighter uppercase">Kg</span></span>
                            </div>
                        </div>

                        <div className="text-center p-3 border-2 border-dashed rounded-xl border-green-500/20 bg-green-500/5">
                            <p className="text-[10px] text-green-700 font-black uppercase tracking-[0.2em] flex items-center justify-center gap-2">
                                <Database className="h-3 w-3" /> All Systems Synced
                            </p>
                        </div>
                    </div>
                    
                    <Button 
                        className="w-full h-14 text-lg font-black shadow-lg shadow-green-900/10" 
                        onClick={() => {
                            setShowSuccessModal(false)
                            reset()
                        }}
                    >
                        Another Transfer
                    </Button>
                </DialogContent>
            </Dialog>
        </div>
    )
}
