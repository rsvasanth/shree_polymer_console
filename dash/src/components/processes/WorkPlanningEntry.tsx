import { useState, useEffect, useMemo } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Switch } from '@/components/ui/switch'
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'
import {
    Calendar, User, Package, ChevronRight, CheckCircle2,
    AlertCircle, Loader2, ArrowRight, Clock, Plus, Trash2,
    Hammer, Settings2, Info
} from 'lucide-react'
import { format } from 'date-fns'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from "@/components/ui/dialog"
import { SearchableSelect } from '@/components/ui/searchable-select'
import { ProcessHeader } from '@/components/shared/ProcessHeader'
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'
import { useUserInfo } from '@/hooks/useUserInfo'

// ─── Types ────────────────────────────────────────────────────────────────────

interface WorkPlanItemRow {
    id: string // Client-side unique ID
    item: string
    item_name?: string
    work_station: string
    workstation_name?: string
    mould: string
    mould_name?: string
    bom?: string
    target_qty?: number
    planned_qty?: number
}

interface ShiftType {
    name: string
    shift_series: string
    start_time: string
    end_time: string
}

// ─── Component ────────────────────────────────────────────────────────────────

export function WorkPlanningEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {
    const { template, isLoading: isTemplateLoading } = useProcessTemplate(processCode)
    const { isSystemManager, isAdministrator } = useUserInfo()

    const processConfig = useMemo(() => {
        try {
            return template?.custom_config ? JSON.parse(template.custom_config) : {}
        } catch (e) {
            return {}
        }
    }, [template])

    // ─── Row editor state (must be declared before the moulds API hook that reads editingItem) ───

    const [editingItem, setEditingItem] = useState<string>('')
    const [editingWorkstation, setEditingWorkstation] = useState<string>('')
    const [editingMould, setEditingMould] = useState<string>('')

    // ─── APIs ──────────────────────────────────────────────────────────────────

    const { data: shiftTypes } = useFrappeGetCall<ShiftType[]>(
        'shree_polymer_console.shree_polymer_console.api.get_shift_types',
        {},
        'shift_types',
        { revalidateOnFocus: false }
    )

    const { data: employees } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_employees',
        {
            required_role: 'Moulding Supervisor,Shift Engineer,Production Incharge',
            fallback_to_active: 1
        },
        'employees',
        { revalidateOnFocus: false }
    )

    const { data: itemsList } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_items',
        { item_groups: JSON.stringify(processConfig.item_groups || ['Mat']) },
        `items_${processCode}_${JSON.stringify(processConfig.item_groups || ['Mat'])}`,
        {
            revalidateOnFocus: false,
            revalidateOnMount: true
        }
    )

    const { data: workstations } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_workstations',
        {},
        'workstations',
        { revalidateOnFocus: false }
    )

    const { data: moulds } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_moulds',
        editingItem ? { item_code: editingItem } : {}, // filter by item via mould spec JOIN
        `moulds_${processCode}_${editingItem || 'all'}`, // key changes → refetch on item change
        {
            revalidateOnFocus: false,
            revalidateOnMount: true
        }
    )

    const { call: validateRules } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_work_planning_business_rules'
    )

    const { call: createLocalPlan } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.create_local_work_planning'
    )

    const { call: submitPlan } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.submit_work_planning'
    )

    // ─── State ──────────────────────────────────────────────────────────────

    const [date, setDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'))
    const [selectedShift, setSelectedShift] = useState<string>('')
    const [supervisor, setSupervisor] = useState<string>('')
    const [isAddOn, setIsAddOn] = useState<boolean>(false)
    const [planItems, setPlanItems] = useState<WorkPlanItemRow[]>([])

    // Reset mould selection whenever item changes to prevent stale/invalid selection
    useEffect(() => {
        setEditingMould('')
    }, [editingItem])

    // UI state
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)

    // ─── Derived (Normalized Arrays) ─────────────────────────────────────────

    const normalizedShiftTypes = (shiftTypes as any)?.message || (Array.isArray(shiftTypes) ? shiftTypes : [])
    const normalizedEmployees = (employees as any)?.message || (Array.isArray(employees) ? employees : [])
    const normalizedItems = (itemsList as any)?.message || (Array.isArray(itemsList) ? itemsList : [])
    const normalizedWorkstations = (workstations as any)?.message || (Array.isArray(workstations) ? workstations : [])
    const normalizedMoulds = (moulds as any)?.message || (Array.isArray(moulds) ? moulds : [])

    const currentShiftData = normalizedShiftTypes.find((s: any) => s.name === selectedShift)
    const selectedSupervisorData = normalizedEmployees.find((e: any) => e.employee_id === supervisor || e.name === supervisor)

    // ─── Handlers ───────────────────────────────────────────────────────────

    const handleAddItem = () => {
        if (!editingItem || !editingWorkstation || !editingMould) {
            setError('Please select Item, Workstation, and Mould')
            return
        }

        // Prevent duplicate workstation or mould in same plan
        if (planItems.some(i => i.work_station === editingWorkstation)) {
            setError(`Workstation ${editingWorkstation} is already in the plan`)
            return
        }
        if (planItems.some(i => i.mould === editingMould)) {
            setError(`Mould ${editingMould} is already in the plan`)
            return
        }

        const itemData = normalizedItems.find((i: any) => i.name === editingItem)
        const wsData = normalizedWorkstations.find((w: any) => w.name === editingWorkstation)
        const mData = normalizedMoulds.find((m: any) => m.name === editingMould)

        const newRow: WorkPlanItemRow = {
            id: Math.random().toString(36).substr(2, 9),
            item: editingItem,
            item_name: itemData?.item_name,
            work_station: editingWorkstation,
            workstation_name: wsData?.workstation_name,
            mould: editingMould,
            mould_name: mData?.asset_name,
            bom: itemData?.default_bom
        }

        setPlanItems([...planItems, newRow])
        setEditingItem('')
        setEditingWorkstation('')
        setEditingMould('')
        setError('')
    }

    const handleRemoveItem = (id: string) => {
        setPlanItems(planItems.filter(i => i.id !== id))
    }

    const handleSubmit = async () => {
        if (!selectedShift || !supervisor || planItems.length === 0) {
            setError('Missing required fields: Shift, Supervisor, or Items')
            return
        }

        setIsSubmitting(true)
        setError('')

        try {
            const payload = {
                inspection_type: template?.name,
                date,
                shift_type: selectedShift,
                shift_series: currentShiftData?.shift_series,
                shift_time: currentShiftData?.start_time,
                scan_supervisor: supervisor,
                supervisor_id: selectedSupervisorData?.employee_id,
                supervisor_name: selectedSupervisorData?.employee_name,
                is_add_on: isAddOn ? 1 : 0,
                items: planItems.map(i => ({
                    item: i.item,
                    work_station: i.work_station,
                    mould: i.mould
                }))
            }

            // 1. Validate
            const valRes = await validateRules({ payload })
            const valData = valRes?.message || valRes
            if (valData?.status !== 'Valid') {
                setError(valData?.errors?.join(', ') || 'Validation failed')
                setIsSubmitting(false)
                return
            }

            // 2. Create Local Doc
            const referenceId = `WP-${Date.now()}`
            const createRes = await createLocalPlan({ payload, reference_id: referenceId })
            const createData = createRes?.message || createRes
            if (createData?.status === 'Error') {
                setError(createData?.error || 'Failed to create plan')
                setIsSubmitting(false)
                return
            }

            // 3. Submit (Triggers WO/JC creation)
            const submitRes = await submitPlan({ reference_id_or_name: createData.name })
            const submitData = submitRes?.message || submitRes
            if (submitData?.status === 'Success') {
                setSubmissionResult(submitData)
                setShowSuccessModal(true)
            } else {
                setError(submitData?.error || 'Submission failed')
            }
        } catch (err: any) {
            setError(err.message || 'An unexpected error occurred')
        } finally {
            setIsSubmitting(false)
        }
    }

    if (isTemplateLoading) {
        return (
            <div className="flex items-center justify-center h-full">
                <Loader2 className="w-8 h-8 animate-spin text-primary" />
            </div>
        )
    }

    return (
        <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
            {/* Filled Top Bar */}
            <div className="bg-slate-900 border-b border-slate-800 px-4 py-3 flex items-center justify-between gap-4 shadow-lg z-10">
                <div className="flex items-center gap-3">
                    <div className="bg-primary p-2 rounded-lg shadow-inner">
                        <Hammer className="w-5 h-5 text-white" />
                    </div>
                    <div>
                        <h1 className="text-sm font-black leading-none text-white tracking-tight">WORK PLANNING</h1>
                        <p className="text-[10px] text-slate-400 mt-0.5 font-bold uppercase tracking-widest">Shift Production Plan</p>
                    </div>
                </div>

                <div className="flex items-center gap-6">
                    {processConfig.item_groups?.includes('Mat') && (
                        <Badge className="bg-emerald-500 text-white border-none text-[10px] px-2 py-0 h-5 font-black">
                            MAT ONLY
                        </Badge>
                    )}
                    
                    <div className="flex items-center gap-2">
                        <Label className="text-[10px] font-black uppercase text-slate-400 tracking-tighter">Date</Label>
                        <Input
                            type="date"
                            className="h-8 py-0 text-xs w-36 bg-slate-800 border-slate-700 text-white font-bold focus:ring-primary/50"
                            value={date}
                            onChange={(e) => setDate(e.target.value)}
                        />
                    </div>

                    <div className="flex items-center gap-2 w-48">
                        <Label className="text-[10px] font-black uppercase text-slate-400 tracking-tighter">Shift</Label>
                        <SearchableSelect
                            options={normalizedShiftTypes.map((s: any) => ({
                                value: s.name,
                                label: `${s.shift_series} (${s.start_time})`
                            })) || []}
                            value={selectedShift}
                            onChange={setSelectedShift}
                            placeholder="Shift..."
                            className="h-8 text-xs bg-slate-800 border-slate-700 text-white font-bold"
                        />
                    </div>

                    <div className="flex items-center gap-2 w-64">
                        <Label className="text-[10px] font-black uppercase text-slate-400 tracking-tighter">Supervisor</Label>
                        <SearchableSelect
                            options={normalizedEmployees.map((e: any) => ({
                                value: e.employee_id || e.name,
                                label: e.employee_name
                            })) || []}
                            value={supervisor}
                            onChange={setSupervisor}
                            placeholder="Supervisor..."
                            className="h-8 text-xs bg-slate-800 border-slate-700 text-white font-bold"
                        />
                    </div>

                    <div className="flex items-center gap-2 px-3 border-l border-slate-700 ml-2">
                        <Label className="text-[10px] font-black uppercase text-slate-400 tracking-tighter">Add-on</Label>
                        <Switch
                            checked={isAddOn}
                            onCheckedChange={setIsAddOn}
                            className="scale-75 data-[state=checked]:bg-primary"
                        />
                    </div>
                </div>

                <Button
                    size="sm"
                    className="h-9 gap-2 px-6 bg-emerald-500 hover:bg-emerald-600 text-white shadow-[0_0_15px_rgba(16,185,129,0.3)] transition-all border-none"
                    disabled={isSubmitting || planItems.length === 0}
                    onClick={handleSubmit}
                >
                    {isSubmitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                        <ArrowRight className="w-4 h-4" />
                    )}
                    <span className="text-xs font-black uppercase tracking-widest">Submit Plan</span>
                </Button>
            </div>

            <div className="flex-1 flex flex-col p-4 overflow-hidden gap-4">
                {/* Main Card */}
                <Card className="flex-1 flex flex-col shadow-2xl border-none overflow-hidden rounded-xl">
                    <div className="p-4 bg-slate-100 border-b flex items-center justify-between shadow-inner">
                        <div className="flex items-center gap-4 flex-1">
                            {/* Inline Quick Add */}
                            <div className="grid grid-cols-3 gap-4 flex-1">
                                <div className="space-y-1">
                                    <Label className="text-[9px] font-black uppercase text-slate-500 ml-1">Item Selection</Label>
                                    <SearchableSelect
                                        options={normalizedItems.map((i: any) => ({ value: i.name, label: `${i.item_name} (${i.name})` })) || []}
                                        value={editingItem}
                                        onChange={setEditingItem}
                                        placeholder="Search Items..."
                                        className="h-10 text-xs bg-white border-slate-200 shadow-sm text-slate-900"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-[9px] font-black uppercase text-slate-500 ml-1">Workstation</Label>
                                    <SearchableSelect
                                        options={normalizedWorkstations.map((w: any) => ({ value: w.name, label: w.workstation_name })) || []}
                                        value={editingWorkstation}
                                        onChange={setEditingWorkstation}
                                        placeholder="Select Station..."
                                        className="h-10 text-xs bg-white border-slate-200 shadow-sm text-slate-900"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-[9px] font-black uppercase text-slate-500 ml-1">Mould Asset</Label>
                                    <SearchableSelect
                                        options={normalizedMoulds.map((m: any) => ({ value: m.name, label: m.asset_name }))}
                                        value={editingMould}
                                        onChange={setEditingMould}
                                        placeholder={editingItem ? 'Select Mould...' : 'Select Item First...'}
                                        className="h-10 text-xs bg-white border-slate-200 shadow-sm text-slate-900"
                                    />
                                </div>
                            </div>
                            <div className="pt-5">
                                <Button onClick={handleAddItem} size="sm" className="h-10 gap-2 shadow-lg px-6 bg-slate-900 hover:bg-slate-800">
                                    <Plus className="w-4 h-4" /> 
                                    <span className="font-bold uppercase tracking-tight">Add Row</span>
                                </Button>
                            </div>
                        </div>
                    </div>

                    <CardContent className="p-0 flex-1 overflow-auto bg-white">
                        <Table className="relative">
                            <TableHeader className="bg-slate-50 sticky top-0 z-10 shadow-sm">
                                <TableRow className="hover:bg-transparent h-9 border-b border-slate-200">
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Item</TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Workstation</TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">BOM</TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Mould</TableHead>
                                    <TableHead className="w-[50px] h-9 py-0"></TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {planItems.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={4} className="h-32 text-center text-muted-foreground italic text-xs">
                                            No items added to the plan yet
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    planItems.map((item) => (
                                        <TableRow key={item.id} className="group hover:bg-slate-50 transition-colors h-8">
                                            <TableCell className="py-1 h-8">
                                                <div className="flex flex-col">
                                                    <span className="text-xs font-bold text-slate-900">{item.item_name}</span>
                                                    <span className="text-[10px] text-muted-foreground font-mono leading-none">{item.item}</span>
                                                </div>
                                            </TableCell>
                                            <TableCell className="py-1 h-8 text-xs font-medium text-slate-700">
                                                {item.workstation_name || item.work_station}
                                            </TableCell>
                                            <TableCell className="py-1 h-8">
                                                <Badge variant="outline" className="text-[10px] font-mono bg-slate-50 text-slate-600 border-slate-200">
                                                    {item.bom || 'No BOM'}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="py-1 h-8 text-xs font-medium text-slate-700">
                                                {item.mould_name || item.mould}
                                            </TableCell>
                                            <TableCell className="py-1 h-8 text-right">
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-6 w-6 text-destructive opacity-0 group-hover:opacity-100 transition-opacity"
                                                    onClick={() => handleRemoveItem(item.id)}
                                                >
                                                    <Trash2 className="w-3 h-3" />
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </CardContent>

                    {error && (
                        <div className="px-4 py-2 bg-destructive/10 border-t border-destructive/20 flex items-center gap-2">
                            <AlertCircle className="h-3 w-3 text-destructive" />
                            <span className="text-[10px] font-bold text-destructive uppercase tracking-tight">{error}</span>
                        </div>
                    )}

                    <div className="px-4 py-1.5 bg-slate-50 border-t flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-slate-500">
                        <div className="flex gap-4">
                            <span>{planItems.length} Items Planned</span>
                            <span>Shift {currentShiftData?.shift_series || '—'}</span>
                        </div>
                        <span className="text-slate-400">Press Alt+Enter to Add Item</span>
                    </div>
                </Card>
            </div>

            {/* Success Dialog */}
            <Dialog open={showSuccessModal} onOpenChange={(open) => {
                if (!open && submissionResult) onComplete?.(submissionResult)
                setShowSuccessModal(open)
            }}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-emerald-600">
                            <CheckCircle2 className="w-6 h-6" />
                            Production Plan Created
                        </DialogTitle>
                        <DialogDescription className="text-base pt-2">
                            The production plan <span className="font-bold text-foreground">{submissionResult?.name}</span> has been saved locally and queued for synchronization.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="bg-slate-50 p-4 rounded-lg border space-y-3 my-4">
                        <div className="flex justify-between items-center text-sm">
                            <span className="text-muted-foreground">Reference ID</span>
                            <span className="font-mono font-bold">{submissionResult?.reference_id}</span>
                        </div>
                        <div className="flex justify-between items-center text-sm">
                            <span className="text-muted-foreground">Items Planned</span>
                            <span className="font-bold">{planItems.length} Rows</span>
                        </div>
                        <div className="flex justify-between items-center text-sm">
                            <span className="text-muted-foreground">Sync Status</span>
                            <Badge variant="secondary" className="bg-blue-100 text-blue-700 border-blue-200">Pending</Badge>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button onClick={() => onComplete?.(submissionResult)} className="w-full h-11 text-lg font-bold">
                            Close & Refresh Dashboard
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    )
}
