import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { CheckCircle2, AlertCircle, Barcode, Loader2, ShieldCheck, XCircle } from 'lucide-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

interface CustomerCtx {
    lot_number: string
    batch_no: string
    item: string
    mould: string
    customer?: string
    customer_qc_template?: string
    already_inspected?: string | null
    already_result?: string | null
}

export function CustomerInspectionEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const [lotScan, setLotScan] = useState<string>('')
    const [ctx, setCtx] = useState<CustomerCtx | null>(null)
    const [employee, setEmployee] = useState<string>('')
    const [notes, setNotes] = useState<string>('')

    const [isValidating, setIsValidating] = useState<boolean>(false)
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [done, setDone] = useState<{ result: string; name: string } | null>(null)

    const [now, setNow] = useState<Date>(new Date())
    useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t) }, [])
    const lotInputRef = useRef<HTMLInputElement>(null)

    const { call: getContext } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_customer_inspection_context')
    const { call: recordInspection } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.record_customer_inspection')

    useEffect(() => { setTimeout(() => lotInputRef.current?.focus(), 50) }, [])

    const handleLotScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        if (!lotScan.trim()) { setError('Scan a lot/batch'); return }
        setIsValidating(true); setError('')
        try {
            const result = await getContext({ scan: lotScan.trim() }) as any
            const msg = result?.message || result
            if (!msg?.ok) { setError(msg?.error || 'Lot not recognized'); setCtx(null); return }
            setCtx(msg as CustomerCtx)
        } catch (err: any) { setError(err.message || 'Failed to resolve lot') }
        finally { setIsValidating(false) }
    }

    const reset = () => {
        setLotScan(''); setCtx(null); setEmployee(''); setNotes(''); setError(''); setDone(null)
        setTimeout(() => lotInputRef.current?.focus(), 50)
    }

    const submit = async (result: 'Pass' | 'Fail') => {
        if (!ctx) return
        if (result === 'Fail' && !notes.trim()) { setError('Enter the failure details'); return }
        setIsSubmitting(true); setError('')
        try {
            const res = await recordInspection({
                lot_number: ctx.lot_number, result, notes: notes.trim(),
                operator_id: employee.trim(), batch_no: ctx.batch_no, item: ctx.item,
                mould: ctx.mould, customer: ctx.customer, customer_qc_template: ctx.customer_qc_template,
            }) as any
            const msg = res?.message || res
            if (!msg?.ok) { setError(msg?.error || 'Failed to record inspection'); return }
            setDone({ result: msg.result, name: msg.name })
        } catch (err: any) { setError(err.message || String(err)) }
        finally { setIsSubmitting(false) }
    }

    const today = format(now, 'EEE, dd MMM yyyy')
    const timeStr = format(now, 'HH:mm')

    return (
        <ProcessScreen icon={ShieldCheck} title="Customer Inspection" subtitle="Pre-pickup gate" date={today} time={timeStr} onCancel={onCancel}>
            <div className="flex flex-col gap-4 max-w-2xl">
                {error && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>}

                {!done && (
                    <form onSubmit={handleLotScan} className="flex gap-2 items-end">
                        <div className="flex-1">
                            <Label className="text-xs uppercase tracking-wide opacity-70">Scan Lot / Batch</Label>
                            <div className="relative">
                                <Barcode className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 opacity-50" />
                                <Input ref={lotInputRef} value={lotScan} onChange={e => setLotScan(e.target.value)} placeholder="Scan P-lot…" className="pl-8 font-mono" disabled={!!ctx} />
                            </div>
                        </div>
                        {!ctx && <Button type="submit" disabled={isValidating}>{isValidating ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Resolve'}</Button>}
                        {ctx && <Button type="button" variant="outline" onClick={reset}>Reset</Button>}
                    </form>
                )}

                {ctx && !done && (
                    <Card>
                        <CardContent className="pt-6 flex flex-col gap-4">
                            <div className="grid grid-cols-2 gap-3 text-sm">
                                <div><span className="opacity-60">Item</span><p className="font-mono font-semibold">{ctx.item}</p></div>
                                <div><span className="opacity-60">Customer</span><p className="font-semibold">{ctx.customer || '—'}</p></div>
                                <div className="col-span-2"><span className="opacity-60">QC Template</span><p className="font-mono">{ctx.customer_qc_template || '—'}</p></div>
                            </div>
                            {ctx.already_inspected && (
                                <Alert><AlertDescription>Already inspected: <b>{ctx.already_result}</b> ({ctx.already_inspected})</AlertDescription></Alert>
                            )}
                            <div>
                                <Label className="text-xs uppercase tracking-wide opacity-70">Inspector (optional)</Label>
                                <Input value={employee} onChange={e => setEmployee(e.target.value)} placeholder="Scan inspector ID…" className="font-mono" />
                            </div>
                            <div>
                                <Label className="text-xs uppercase tracking-wide opacity-70">Notes / Defects</Label>
                                <Textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Inspection notes…" rows={3} />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <Button onClick={() => submit('Pass')} disabled={isSubmitting} className="bg-green-600 hover:bg-green-700">
                                    {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle2 className="h-4 w-4 mr-2" />} Pass — clear gate
                                </Button>
                                <Button onClick={() => submit('Fail')} disabled={isSubmitting} variant="destructive">
                                    <XCircle className="h-4 w-4 mr-2" /> Fail
                                </Button>
                            </div>
                        </CardContent>
                    </Card>
                )}

                {done && (
                    <Card>
                        <CardContent className="pt-6 flex flex-col gap-3 items-center text-center">
                            {done.result === 'Pass'
                                ? <CheckCircle2 className="h-10 w-10 text-green-600" />
                                : <XCircle className="h-10 w-10 text-red-600" />}
                            <p className="font-semibold text-lg">{done.result === 'Pass' ? 'Gate cleared' : 'Inspection failed'}</p>
                            <p className="text-sm opacity-60 font-mono">{done.name}</p>
                            <p className="text-sm opacity-70">{done.result === 'Pass' ? 'Lot can now be issued into finishing.' : 'Lot cannot be issued — resolve and re-inspect.'}</p>
                            <Button className="mt-2 w-full" onClick={() => { reset(); onComplete?.() }}>Next Lot</Button>
                        </CardContent>
                    </Card>
                )}
            </div>
        </ProcessScreen>
    )
}
