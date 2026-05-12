/**
 * WorkPlanningEntry — Console Dash component for Work Planning process
 *
 * Process: WORK_PLANNING
 * Purpose: Official shift production plan — creates Work Orders and Job Cards with Lot #
 *
 * Flow:
 *  1. Date picker
 *  2. Shift Type selector (cascades to shift_series + shift_time)
 *  3. Supervisor scan input (validates Moulding Supervisor / Shift Engineer)
 *  4. Item builder table (Item + Workstation + Mould + BOM)
 *  5. Review + Submit → calls submit_work_planning()
 *
 * The component mirrors legacy Work Planning behavior but uses the Console's
 * native ERPNext Job Card creation (batch_code = Lot # downstream identity).
 */

import { useState } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Separator } from '@/components/ui/separator'
import {
    Dialog, DialogContent, DialogHeader, DialogTitle,
    DialogFooter
} from '@/components/ui/dialog'
import {
    Calendar, User, Package, ChevronRight, CheckCircle2,
    AlertCircle, Loader2, ArrowRight, Clock
} from 'lucide-react'
import { format } from 'date-fns'
import type { ProcessComponentProps } from '@/lib/processRegistry'

// frappe is available globally in Desk context
declare const frappe: any

// ─── Types ────────────────────────────────────────────────────────────────────

interface WorkPlanItemRow {
    idx: number
    item: string
    item_name?: string
    work_station: string
    workstation_name?: string
    mould: string
    mould_name?: string
    bom: string
    bom_name?: string
    target_qty: number
    planned_qty: number
    job_card?: string
    lot_number?: string
}

interface ShiftType {
    name: string
    shift_series: string
    start_time: string
}

interface ValidationResult {
    status: string
    errors?: string[]
}

// ─── Component ────────────────────────────────────────────────────────────────

export function WorkPlanningEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {

    const { call: callSubmit } = useFrappePostCall('shree_polymer_console.api.submit_work_planning')
    const { call: callValidate } = useFrappePostCall('shree_polymer_console.api.validate_work_planning_business_rules')

    // ── State ──────────────────────────────────────────────────────────────

    const [date, setDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'))
    const [shiftType, setShiftType] = useState<string>('')
    const [shiftSeries, setShiftSeries] = useState<string>('')
    const [shiftTime, setShiftTime] = useState<string>('')
    const [scanSupervisor, setScanSupervisor] = useState<string>('')
    const [supervisorId, setSupervisorId] = useState<string>('')
    const [supervisorName, setSupervisorName] = useState<string>('')
    const [isAddOn, setIsAddOn] = useState<boolean>(false)

    const [items, setItems] = useState<WorkPlanItemRow[]>([])
    const [nextIdx, setNextIdx] = useState<number>(1)

    // New row being edited
    const [newItem, setNewItem] = useState<string>('')
    const [newWorkstation, setNewWorkstation] = useState<string>('')
    const [newMould, setNewMould] = useState<string>('')
    const [newBom, setNewBom] = useState<string>('')

    // UI state
    const [step, setStep] = useState<number>(1)
    const [showDialog, setShowDialog] = useState<boolean>(false)
    const [validationErrors, setValidationErrors] = useState<string[]>([])
    const [submitResult, setSubmitResult] = useState<any>(null)
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [supervisorValidated, setSupervisorValidated] = useState<boolean>(false)

    // ── Shift Type change ──────────────────────────────────────────────────

    async function handleShiftTypeChange(value: string) {
        setShiftType(value)
        if (value) {
            // Fetch shift_series + start_time from Shift Type
            const shiftData = await new Promise<ShiftType | null>((resolve) => {
                frappe.db.get_value('Shift Type', value, ['shift_series', 'start_time'], (r) => {
                    resolve(r.message ? { ...r.message, name: value } : null)
                })
            })
            if (shiftData) {
                setShiftSeries((shiftData as any).shift_series || '')
                setShiftTime((shiftData as any).start_time || '')
            }
        } else {
            setShiftSeries('')
            setShiftTime('')
        }
    }

    // ── Supervisor scan ────────────────────────────────────────────────────

    async function handleSupervisorScan(value: string) {
        setScanSupervisor(value)
        if (!value) return

        // Quick validation — actual server-side validation runs on submit
        const emp = await new Promise<{ name: string; employee_name: string; designation: string } | null>((resolve) => {
            frappe.db.get_value('Employee', value, ['name', 'employee_name', 'designation'], (r) => {
                resolve(r.message ? { ...r.message, name: value } : null)
            })
        })

        if (emp) {
            setSupervisorId((emp as any).name || value)
            setSupervisorName((emp as any).employee_name || '')
            setSupervisorValidated(true)
        } else {
            setSupervisorValidated(false)
            setValidationErrors(['Supervisor not found'])
        }
    }

    // ── Add item row ────────────────────────────────────────────────────────

    function handleAddItem() {
        if (!newItem || !newWorkstation || !newMould) {
            setValidationErrors(['Item, Workstation, and Mould are required'])
            return
        }

        // Prevent duplicate workstation or mould
        const wsDup = items.some(r => r.work_station === newWorkstation)
        const moDup = items.some(r => r.mould === newMould)
        if (wsDup) { setValidationErrors([`Workstation '${newWorkstation}' already added`]); return }
        if (moDup) { setValidationErrors([`Mould '${newMould}' already added`]); return }

        const row: WorkPlanItemRow = {
            idx: nextIdx,
            item: newItem,
            work_station: newWorkstation,
            mould: newMould,
            bom: newBom || '',
            target_qty: 0,
            planned_qty: 0,
        }
        setItems([...items, row])
        setNextIdx(nextIdx + 1)
        setNewItem('')
        setNewWorkstation('')
        setNewMould('')
        setNewBom('')
        setValidationErrors([])
    }

    // ── Remove item row ─────────────────────────────────────────────────────

    function handleRemoveItem(idx: number) {
        setItems(items.filter(r => r.idx !== idx))
    }

    // ── Submit ──────────────────────────────────────────────────────────────

    async function handleSubmit() {
        setIsSubmitting(true)
        setValidationErrors([])

        const payload = {
            date,
            shift_type: shiftType,
            shift_series: shiftSeries,
            shift_time: shiftTime,
            scan_supervisor: scanSupervisor,
            supervisor_id: supervisorId,
            supervisor_name: supervisorName,
            is_add_on: isAddOn ? 1 : 0,
            items: items.map(r => ({
                item: r.item,
                work_station: r.work_station,
                mould: r.mould,
                bom: r.bom,
            })),
        }

        // Pre-submit validation
        if (callValidate) {
            const validResult = await callValidate({ payload } as any) as ValidationResult
            if (validResult?.status !== 'Valid') {
                setValidationErrors(validResult?.errors || ['Validation failed'])
                setIsSubmitting(false)
                return
            }
        }

        // Submit
        if (callSubmit) {
            const result = await callSubmit({ reference_id_or_name: '' } as any) as any
            if (result?.status === 'Submitted') {
                setSubmitResult(result)
                setShowDialog(true)
            } else {
                setValidationErrors([result?.error || 'Submission failed'])
            }
        }

        setIsSubmitting(false)
    }

    // ── Render helpers ──────────────────────────────────────────────────────

    const canGoNext = step >= 1 && date && shiftType
    const canSubmit = step === 5 && supervisorValidated && items.length > 0 && !isSubmitting

    return (
        <div className="flex flex-col gap-4 p-4 max-w-3xl mx-auto">

            {/* Header */}
            <Card>
                <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                        <CardTitle className="text-lg flex items-center gap-2">
                            <Calendar className="w-5 h-5" />
                            Work Planning
                        </CardTitle>
                        <div className="flex items-center gap-2">
                            <Badge variant={isAddOn ? 'destructive' : 'default'}>
                                {isAddOn ? 'Add On' : 'Regular'}
                            </Badge>
                            <Badge variant="outline">
                                Step {step} / 5
                            </Badge>
                        </div>
                    </div>
                </CardHeader>
            </Card>

            {/* Step 1: Date */}
            {step === 1 && (
                <Card>
                    <CardContent className="pt-6">
                        <Label className="text-sm font-medium mb-2 block">Select Date</Label>
                        <Input
                            type="date"
                            value={date}
                            onChange={e => setDate(e.target.value)}
                            max={format(new Date(), 'yyyy-MM-dd')}
                        />
                    </CardContent>
                </Card>
            )}

            {/* Step 2: Shift Type */}
            {step === 2 && (
                <Card>
                    <CardContent className="pt-6">
                        <Label className="text-sm font-medium mb-2 block">Shift Type</Label>
                        <div className="space-y-3">
                            {['A', 'B', 'C'].map(s => (
                                <button
                                    key={s}
                                    onClick={() => {
                                        // Lookup shift type by series
                                        frappe.db.get_value('Shift Type', { shift_series: s }, 'name', (r: any) => {
                                            if (r.message?.name) {
                                                handleShiftTypeChange(r.message.name)
                                            }
                                        })
                                    }}
                                    className={`w-full text-left px-4 py-3 rounded-lg border transition-colors ${shiftSeries === s ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'
                                        }`}
                                >
                                    <div className="font-medium">Shift {s}</div>
                                </button>
                            ))}
                        </div>
                        {shiftType && (
                            <div className="mt-3 text-sm text-muted-foreground flex items-center gap-2">
                                <Clock className="w-4 h-4" />
                                {shiftSeries} — {shiftTime}
                            </div>
                        )}
                    </CardContent>
                </Card>
            )}

            {/* Step 3: Supervisor */}
            {step === 3 && (
                <Card>
                    <CardContent className="pt-6">
                        <Label className="text-sm font-medium mb-2 block">Scan Supervisor ID</Label>
                        <Input
                            placeholder="Scan or enter Employee ID..."
                            value={scanSupervisor}
                            onChange={e => handleSupervisorScan(e.target.value)}
                        />
                        {supervisorValidated && (
                            <div className="mt-3 flex items-center gap-2 text-sm text-green-600">
                                <CheckCircle2 className="w-4 h-4" />
                                Supervisor: {supervisorName}
                            </div>
                        )}
                    </CardContent>
                </Card>
            )}

            {/* Step 4: Add Items */}
            {step === 4 && (
                <Card>
                    <CardContent className="pt-6">
                        <div className="space-y-4">

                            {/* Existing items */}
                            {items.length > 0 && (
                                <div className="space-y-2">
                                    <Label className="text-sm font-medium">Added Items</Label>
                                    {items.map(row => (
                                        <div key={row.idx} className="flex items-center gap-2 p-3 rounded-lg border bg-muted/50">
                                            <div className="flex-1 grid grid-cols-3 gap-2 text-sm">
                                                <div className="font-medium">{row.item}</div>
                                                <div className="text-muted-foreground">WS: {row.work_station}</div>
                                                <div className="text-muted-foreground">M: {row.mould}</div>
                                            </div>
                                            <Button size="sm" variant="destructive" onClick={() => handleRemoveItem(row.idx)}>
                                                ×
                                            </Button>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Add new row */}
                            <Separator />

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <Label className="text-xs">Item *</Label>
                                    <Input
                                        placeholder="Item code..."
                                        value={newItem}
                                        onChange={e => setNewItem(e.target.value)}
                                    />
                                </div>
                                <div>
                                    <Label className="text-xs">Workstation *</Label>
                                    <Input
                                        placeholder="Workstation..."
                                        value={newWorkstation}
                                        onChange={e => setNewWorkstation(e.target.value)}
                                    />
                                </div>
                                <div>
                                    <Label className="text-xs">Mould *</Label>
                                    <Input
                                        placeholder="Mould..."
                                        value={newMould}
                                        onChange={e => setNewMould(e.target.value)}
                                    />
                                </div>
                                <div>
                                    <Label className="text-xs">BOM</Label>
                                    <Input
                                        placeholder="BOM..."
                                        value={newBom}
                                        onChange={e => setNewBom(e.target.value)}
                                    />
                                </div>
                            </div>

                            <Button variant="outline" onClick={handleAddItem} className="w-full">
                                + Add Item
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Step 5: Review + Submit */}
            {step === 5 && (
                <Card>
                    <CardContent className="pt-6">
                        <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3 text-sm">
                                <div><span className="text-muted-foreground">Date:</span> {date}</div>
                                <div><span className="text-muted-foreground">Shift:</span> {shiftSeries} ({shiftTime})</div>
                                <div><span className="text-muted-foreground">Supervisor:</span> {supervisorName}</div>
                                <div><span className="text-muted-foreground">Items:</span> {items.length}</div>
                            </div>

                            <Separator />

                            <div className="space-y-1">
                                <Label className="text-sm font-medium">Items</Label>
                                {items.map(row => (
                                    <div key={row.idx} className="text-sm p-2 rounded border flex gap-3">
                                        <span>{row.item}</span>
                                        <span className="text-muted-foreground">WS: {row.work_station}</span>
                                        <span className="text-muted-foreground">M: {row.mould}</span>
                                    </div>
                                ))}
                            </div>

                            <Button
                                className="w-full mt-3"
                                onClick={handleSubmit}
                                disabled={!canSubmit}
                            >
                                {isSubmitting ? (
                                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Submitting...</>
                                ) : (
                                    <><ArrowRight className="w-4 h-4 mr-2" /> Submit Work Planning</>
                                )}
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Validation Errors */}
            {validationErrors.length > 0 && (
                <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                        <ul className="list-disc pl-4">
                            {validationErrors.map((e, i) => <li key={i}>{e}</li>)}
                        </ul>
                    </AlertDescription>
                </Alert>
            )}

            {/* Navigation */}
            <div className="flex justify-between">
                <Button variant="ghost" onClick={() => step > 1 ? setStep(step - 1) : onCancel?.()}>
                    Back
                </Button>
                {step < 5 && (
                    <Button onClick={() => setStep(step + 1)} disabled={!canGoNext}>
                        Next <ChevronRight className="w-4 h-4 ml-1" />
                    </Button>
                )}
            </div>

            {/* Result Dialog */}
            <Dialog open={showDialog} onOpenChange={setShowDialog}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <CheckCircle2 className="w-5 h-5 text-green-600" />
                            Work Planning Submitted
                        </DialogTitle>
                    </DialogHeader>
                    <div className="space-y-2 text-sm">
                        {submitResult?.job_cards?.map((jc: string) => (
                            <div key={jc} className="flex justify-between p-2 rounded bg-muted">
                                <span>Job Card:</span>
                                <code className="text-xs">{jc}</code>
                            </div>
                        ))}
                    </div>
                    <DialogFooter>
                        <Button onClick={() => {
                            setShowDialog(false)
                            onComplete?.(submitResult)
                        }}>
                            Done
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    )
}
