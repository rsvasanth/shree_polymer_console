import { useState, useRef, useEffect } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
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
    Trash2, 
    RotateCcw,
    Database,
    Package,
    ArrowRight
} from 'lucide-react'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog"
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface ScannedClip {
    clip_name: string;
    compound: string;
    spp_batch_number: string;
    qty: number;
}

export function BulkClipReleaseEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [scannedClips, setScannedClips] = useState<ScannedClip[]>([])
    const [barcodeInput, setBarcodeInput] = useState<string>('')
    const [isvalidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [releasedCount, setReleasedCount] = useState<number>(0)

    const inputRef = useRef<HTMLInputElement>(null)

    // API Hooks
    const { call: validateClip } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.validate_clip_for_release')
    const { call: bulkRelease } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.bulk_release_clips')

    const handleScan = async (e: React.FormEvent) => {
        e.preventDefault()
        const barcode = barcodeInput.trim()
        if (!barcode || isvalidating) return

        if (scannedClips.find(c => c.clip_name === barcode)) {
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
                const newClip: ScannedClip = {
                    clip_name: result.clip_name,
                    compound: result.material.compound,
                    spp_batch_number: result.material.spp_batch_number,
                    qty: result.material.qty
                }
                setScannedClips(prev => [newClip, ...prev])
                setBarcodeInput('')
                inputRef.current?.focus()
            } else {
                setError(result?.message || 'Invalid clip or already available')
            }
        } catch (err: any) {
            setError(err.message || 'Validation failed')
        } finally {
            setIsValidating(false)
        }
    }

    const removeClip = (clipName: string) => {
        setScannedClips(prev => prev.filter(c => c.clip_name !== clipName))
    }

    const handleRelease = async () => {
        if (scannedClips.length === 0 || isSubmitting) return

        setIsSubmitting(true)
        setError('')

        try {
            const barcodes = scannedClips.map(c => c.clip_name)
            const res = await bulkRelease({ barcodes })
            const result = res?.message || res

            if (result?.status === 'Success') {
                setReleasedCount(result.impacted_clips?.length || 0)
                setShowSuccessModal(true)
            } else {
                setError(result?.message || 'Failed to release clips')
            }
        } catch (err: any) {
            setError(err.message || 'Network error during release')
        } finally {
            setIsSubmitting(false)
        }
    }

    return (
        <div className="h-full flex flex-col p-4 gap-4 bg-background overflow-hidden relative">
            <div className="flex items-center justify-between px-2">
                <div className="flex items-center gap-2">
                    <RotateCcw className="h-5 w-5 text-primary" />
                    <h2 className="text-xl font-bold">Bulk Clip Release</h2>
                </div>
                <Badge variant="outline" className="flex gap-1 items-center bg-muted/30">
                    <Database className="h-3 w-3" /> Real-time Sync Active
                </Badge>
            </div>

            <Card className="border-primary/20 shadow-lg">
                <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                        <Barcode className="h-4 w-4" /> Scan Clip Barcodes to Release
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <form onSubmit={handleScan} className="flex gap-2">
                        <div className="relative flex-1">
                            <Input
                                ref={inputRef}
                                placeholder="Scan Barcode..."
                                value={barcodeInput}
                                onChange={(e) => setBarcodeInput(e.target.value)}
                                className="h-12 text-lg font-bold pl-4 border-primary/30 focus-visible:ring-primary"
                                autoFocus
                            />
                        </div>
                        <Button type="submit" size="lg" disabled={isvalidating} className="px-8">
                            {isvalidating ? 'Checking...' : 'Add'}
                        </Button>
                    </form>
                </CardContent>
            </Card>

            <div className="flex-1 overflow-hidden flex flex-col gap-2">
                <div className="flex justify-between items-center px-1">
                    <Label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                        Scanned Clips ({scannedClips.length})
                    </Label>
                    {scannedClips.length > 0 && (
                        <button 
                            onClick={() => setScannedClips([])} 
                            className="text-[10px] text-destructive hover:underline font-bold"
                        >
                            Clear List
                        </button>
                    )}
                </div>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                    {scannedClips.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-muted-foreground opacity-30 border-2 border-dashed rounded-xl border-muted py-12">
                            <Barcode className="h-16 w-16 mb-2" />
                            <p className="font-medium">No clips scanned yet</p>
                        </div>
                    ) : (
                        scannedClips.map((clip) => (
                            <div 
                                key={clip.clip_name}
                                className="flex items-center justify-between p-3 bg-card border rounded-xl animate-in fade-in slide-in-from-left-4 transition-all hover:border-primary/40 group"
                            >
                                <div className="flex items-center gap-4">
                                    <div className="bg-primary/10 p-2 rounded-lg">
                                        <Package className="h-5 w-5 text-primary" />
                                    </div>
                                    <div className="flex flex-col">
                                        <span className="font-bold text-lg leading-none">{clip.clip_name}</span>
                                        <span className="text-[10px] text-muted-foreground mt-1 font-mono">
                                            {clip.compound} | {clip.spp_batch_number}
                                        </span>
                                    </div>
                                </div>
                                <div className="flex items-center gap-4">
                                    <div className="text-right">
                                        <span className="font-bold text-sm block">{clip.qty} Kg</span>
                                        <Badge variant="secondary" className="text-[8px] h-3 px-1">Occupied</Badge>
                                    </div>
                                    <Button 
                                        variant="ghost" 
                                        size="icon" 
                                        onClick={() => removeClip(clip.clip_name)}
                                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                    >
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>

            {error && (
                <Alert variant="destructive" className="animate-in fade-in zoom-in-95">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            )}

            <div className="pt-2 flex gap-2">
                <Button variant="outline" size="lg" className="flex-1 h-14" onClick={() => onCancel?.()}>
                    Back
                </Button>
                <Button 
                    size="lg" 
                    className="flex-[2] h-14 text-lg font-bold bg-green-600 hover:bg-green-700 shadow-lg shadow-green-900/20" 
                    disabled={scannedClips.length === 0 || isSubmitting}
                    onClick={handleRelease}
                >
                    {isSubmitting ? 'Releasing...' : 'Release All Clips'}
                </Button>
            </div>

            {/* Success Modal */}
            <Dialog open={showSuccessModal} onOpenChange={(open) => {
                if (!open) {
                    setShowSuccessModal(false)
                    setScannedClips([])
                    onComplete?.({ released_count: releasedCount })
                }
            }}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <div className="flex justify-center mb-4">
                            <div className="h-16 w-16 bg-green-100 rounded-full flex items-center justify-center">
                                <CheckCircle2 className="h-10 w-10 text-green-600" />
                            </div>
                        </div>
                        <DialogTitle className="text-center text-2xl font-bold">Clips Released</DialogTitle>
                        <DialogDescription className="text-center text-lg">
                            Successfully released <span className="text-primary font-bold">{releasedCount}</span> clips for reuse.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="bg-primary/5 rounded-xl p-4 border border-primary/10 text-center">
                        <p className="text-sm text-primary flex items-center justify-center gap-2 font-medium">
                            <RotateCcw className="h-4 w-4" />
                            All clips are now marked as "Available" in the grid.
                        </p>
                    </div>
                    
                    <Button 
                        className="w-full h-12 text-lg font-bold mt-4" 
                        onClick={() => {
                            setShowSuccessModal(false)
                            setScannedClips([])
                            // Focus input for next batch
                            inputRef.current?.focus()
                        }}
                    >
                        Scan More
                    </Button>
                </DialogContent>
            </Dialog>
        </div>
    )
}
