import { useState, useRef, useEffect } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { CheckCircle2, AlertCircle, Barcode, Loader2, Truck, ArrowRight, X, Printer } from 'lucide-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'
import { printLabel } from '@/lib/printLabel'

interface U1DispatchItem {
    ok: boolean
    error?: string
    item_code: string
    batch_no: string
    spp_batch_no: string
    lot_no: string
    warehouse: string
    available_qty: number | string
    dispatch_qty: string
}

interface TargetLog {
    target: string
    log_name: string
    [key: string]: unknown
}

interface InitResponse {
    status?: string
    message?: string
    target_logs?: TargetLog[]
}

interface StepResult {
    target: string
    status?: string
    message?: string
    [key: string]: unknown
}

interface DoneState {
    ref: string
    results: StepResult[]
}

function unwrapMessage<T>(value: unknown): T {
    if (value && typeof value === 'object' && 'message' in value) {
        return (value as { message: T }).message
    }
    return value as T
}

function getErrorMessage(error: unknown, fallback: string) {
    return error instanceof Error ? error.message : fallback
}

export function U1DispatchEntry({ onComplete, onCancel }: ProcessComponentProps) {
    const today = format(new Date(), 'yyyy-MM-dd')
    const now = format(new Date(), 'HH:mm')
    const [scan, setScan] = useState('')
    const [vehicle, setVehicle] = useState('')
    const [items, setItems] = useState<U1DispatchItem[]>([])
    const [error, setError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const [done, setDone] = useState<DoneState | null>(null)
    const scanRef = useRef<HTMLInputElement>(null)
    const isSubmittingRef = useRef(false)

    const { call: getCtx, loading: fetching } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.get_lot_stock_context')
    const { call: initSubmission } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.initialize_submission')
    const { call: execStep } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.execute_submission_step')

    useEffect(() => { setTimeout(() => scanRef.current?.focus(), 50) }, [])

    const totalQty = items.reduce((sum, item) => sum + (parseFloat(item.dispatch_qty) || 0), 0)

    const handleScan = async (e?: React.FormEvent) => {
        e?.preventDefault()
        if (!scan.trim() || fetching) return
        setError(null)
        
        // Prevent duplicate scans
        if (items.some(i => i.lot_no === scan.trim() || i.batch_no === scan.trim())) {
            setError('Lot already scanned')
            setScan('')
            return
        }

        try {
            const res = await getCtx({ scan: scan.trim(), process_code: 'U1_DISPATCH' })
            const m = unwrapMessage<Omit<U1DispatchItem, 'dispatch_qty'>>(res)
            if (!m?.ok) { setError(m?.error || 'Lookup failed'); return }
            
            setItems(prev => [...prev, { ...m, dispatch_qty: String(m.available_qty || '') }])
            setScan('')
            setTimeout(() => scanRef.current?.focus(), 50)
        } catch (err: unknown) { setError(getErrorMessage(err, 'Lookup failed')) }
    }

    const removeItem = (idx: number) => {
        setItems(prev => prev.filter((_, i) => i !== idx))
    }

    const updateQty = (idx: number, qty: string) => {
        setItems(prev => prev.map((item, i) => i === idx ? { ...item, dispatch_qty: qty } : item))
    }

    const submit = async () => {
        if (!items.length || isSubmittingRef.current) return
        
        // Validate quantities
        for (const item of items) {
            const n = parseFloat(item.dispatch_qty) || 0
            if (n <= 0) { setError(`Dispatch qty must be greater than zero for ${item.item_code}`); return }
            if (n > parseFloat(item.available_qty)) { setError(`Dispatch qty exceeds available stock for ${item.item_code}`); return }
        }

        isSubmittingRef.current = true
        setSubmitting(true); setError(null)
        const ref = `U1D-${format(new Date(), 'yyyyMMddHHmmss')}`
        
        const payload = {
            reference_id: ref,
            metadata: { process_code: 'U1_DISPATCH', process_type: 'U1 Dispatch', entry_role: 'Despatch Operator' },
            config: { company: 'Shree Polymer Products' },
            vehicle_no: vehicle.trim(),
            items: items.map(ctx => ({
                item_code: ctx.item_code, 
                batch_no: ctx.batch_no,
                spp_batch_no: ctx.spp_batch_no, 
                lot_no: ctx.lot_no,
                source_warehouse: ctx.warehouse,
                qty_nos: parseFloat(ctx.dispatch_qty) || 0
            }))
        }
        
        try {
            const initRes = await initSubmission({ payload })
            const init = unwrapMessage<InitResponse>(initRes)
            if (init?.status !== 'Success') throw new Error(init?.message || 'Submission init failed')
            const results = await Promise.all((init?.target_logs || []).map((t: TargetLog) =>
                execStep({ log_name: t.log_name, target_info: t })
                    .then((r: unknown) => ({ target: t.target, ...unwrapMessage<Partial<StepResult>>(r) }))
                    .catch((e: unknown) => ({ target: t.target, status: 'Failed', message: getErrorMessage(e, 'Step failed') }))))
            setDone({ ref, results })
        } catch (err: unknown) { setError(getErrorMessage(err, 'Submit failed')) }
        finally { setSubmitting(false); isSubmittingRef.current = false }
    }

    const reset = () => { setScan(''); setItems([]); setDone(null); setError(null); setTimeout(() => scanRef.current?.focus(), 50) }

    return (
        <ProcessScreen icon={Truck} title="U1 Dispatch" subtitle="Dispatch to Unit-1 (In Transit)" date={today} time={now} onCancel={onCancel}>
            <div className="p-4 space-y-4">
                {error && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription dangerouslySetInnerHTML={{ __html: error }} /></Alert>}

                {!done && (
                    <>
                        <form onSubmit={handleScan} className="space-y-3">
                            <div><Label>Vehicle No</Label><Input value={vehicle} onChange={e => setVehicle(e.target.value)} placeholder="Vehicle number (optional)" /></div>
                            <Label>Scan Lot / Batch</Label>
                            <div className="flex gap-2">
                                <Input ref={scanRef} value={scan} onChange={e => setScan(e.target.value)} placeholder="Scan the lot to dispatch…" disabled={fetching} />
                                <Button type="submit" disabled={fetching}>
                                    {fetching ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Barcode className="h-4 w-4 mr-1.5" />}
                                    Add
                                </Button>
                            </div>
                        </form>

                        <div className="space-y-3 mt-6">
                            <div className="flex items-center justify-between">
                                <Label>Items to Dispatch ({items.length})</Label>
                                <span className="text-xs text-muted-foreground">Scan lot, Add row, then dispatch all rows</span>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="rounded-sm border border-border bg-card p-3">
                                    <span className="text-xs text-muted-foreground">Total Lots</span>
                                    <div className="text-lg font-semibold tabular-nums">{items.length}</div>
                                </div>
                                <div className="rounded-sm border border-border bg-card p-3">
                                    <span className="text-xs text-muted-foreground">Total Qty (Nos)</span>
                                    <div className="text-lg font-semibold tabular-nums">{totalQty}</div>
                                </div>
                            </div>
                            {items.length === 0 ? (
                                <div className="rounded-sm border border-dashed border-border bg-muted/40 p-6 text-center text-sm text-muted-foreground">
                                    No items added yet. Scan a lot or batch, then choose Add.
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {items.map((ctx, idx) => (
                                        <Card key={idx} className="relative overflow-hidden">
                                            <div className="absolute top-2 right-2">
                                                <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${ctx.lot_no || ctx.batch_no || 'item'}`} className="h-6 w-6 text-muted-foreground hover:text-destructive" onClick={() => removeItem(idx)}>
                                                    <X className="h-4 w-4" />
                                                </Button>
                                            </div>
                                            <CardContent className="p-3 text-sm pt-5">
                                                <div className="grid grid-cols-2 gap-3 mb-3">
                                                    <div><span className="text-muted-foreground text-xs">Item</span><div className="font-semibold">{ctx.item_code}</div></div>
                                                    <div><span className="text-muted-foreground text-xs">Batch</span><div className="font-semibold">{ctx.batch_no}</div></div>
                                                    <div><span className="text-muted-foreground text-xs">From</span><div className="font-semibold">{ctx.warehouse}</div></div>
                                                    <div>
                                                        <span className="text-muted-foreground text-xs">Available</span>
                                                        <div className="font-semibold">
                                                            {ctx.available_qty} Nos
                                                        </div>
                                                    </div>
                                                </div>
                                                <div>
                                                    <Label className="text-xs">Dispatch Qty (Nos)</Label>
                                                    <Input className="h-8 text-sm" value={ctx.dispatch_qty} onChange={e => updateQty(idx, e.target.value)} />
                                                </div>
                                            </CardContent>
                                        </Card>
                                    ))}
                                </div>
                            )}
                            <Button type="button" className="w-full mt-4" disabled={submitting || items.length === 0} onClick={submit}>
                                {submitting ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Truck className="h-4 w-4 mr-1.5" />}
                                Dispatch All Items
                            </Button>
                        </div>
                    </>
                )}

                {done && (
                    <div className="space-y-3 text-center p-6">
                        <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto" />
                        <h3 className="text-xl font-semibold">Dispatched to Transit</h3>
                        <div className="text-sm text-muted-foreground">{done.ref}</div>
                        <div className="text-left text-xs space-y-1 max-w-sm mx-auto">
                            {done.results.map((r, i: number) => (
                                <div key={i}>{r.target}: <span className={r.status === 'Success' ? 'text-emerald-600' : 'text-red-600'}>{r.status}</span>{r.message && r.status !== 'Success' ? ` — ${String(r.message).slice(0, 80)}` : ''}</div>
                            ))}
                        </div>
                        <div className="flex gap-2 justify-center flex-wrap">
                            <Button type="button" variant="secondary" onClick={() => printLabel({
                                title: 'DESPATCH TO U1',
                                barcode: done.ref,
                                lines: [
                                    { label: 'Total Lots', value: items.length },
                                    { label: 'Total Qty (Nos)', value: totalQty },
                                    ...items.map(it => ({
                                        label: it.lot_no || it.batch_no,
                                        value: `${it.dispatch_qty} Nos`,
                                    })),
                                ],
                                footer: done.ref,
                            })}>
                                <Printer className="h-4 w-4 mr-1.5" /> Print Slip
                            </Button>
                            <Button type="button" onClick={() => { reset(); onComplete?.() }}>Done <ArrowRight className="h-4 w-4 ml-1" /></Button>
                            <Button type="button" variant="outline" onClick={reset}>Another</Button>
                        </div>
                    </div>
                )}
            </div>
        </ProcessScreen>
    )
}
