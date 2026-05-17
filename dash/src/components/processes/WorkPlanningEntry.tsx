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
    Hammer, Settings2, Info, Edit2, Play, Search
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
    id: string
    item: string
    item_name?: string
    work_station: string
    workstation_name?: string
    mould: string
    mould_name?: string
    bom?: string
    target_qty?: number
    planned_qty?: number
    lot_number?: string
    job_card?: string
}

interface ShiftType {
    name: string
    shift_series: string
    start_time: string
    end_time: string
}

type ViewState = 'list' | 'form'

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

    // View State
    const [view, setView] = useState<ViewState>('list')
    const [editingPlanName, setEditingPlanName] = useState<string | null>(null)
    const [referenceId, setReferenceId] = useState<string>('')

    // Row editor state
    const [editingItem, setEditingItem] = useState<string>('')
    const [editingWorkstation, setEditingWorkstation] = useState<string>('')
    const [editingMould, setEditingMould] = useState<string>('')
    const [editingQty, setEditingQty] = useState<number>(0)
    const [qtyMetadata, setQtyMetadata] = useState<{ target_qty?: number, multiplier?: number } | null>(null)

    // Form state
    const [date, setDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'))
    const [selectedShift, setSelectedShift] = useState<string>('')
    const [supervisor, setSupervisor] = useState<string>('')
    const [isAddOn, setIsAddOn] = useState<boolean>(false)
    const [planItems, setPlanItems] = useState<WorkPlanItemRow[]>([])

    // UI state
    const [error, setError] = useState<string>('')
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
    const [isSaving, setIsSaving] = useState<boolean>(false)
    const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false)
    const [submissionResult, setSubmissionResult] = useState<any>(null)
    const [actionType, setActionType] = useState<'save' | 'submit'>('save')

    // List view search & filter state
    const [searchQuery, setSearchQuery] = useState<string>('')
    const [statusFilter, setStatusFilter] = useState<string>('all')
    const [shiftFilter, setShiftFilter] = useState<string>('all')
    const [dateFilter, setDateFilter] = useState<string>('')

    // ─── APIs ──────────────────────────────────────────────────────────────────

    const { data: draftPlans, mutate: refreshDrafts } = useFrappeGetCall<any>(
        'frappe.client.get_list',
        {
            doctype: 'Console Work Planning',
            filters: JSON.stringify([['docstatus', '<', 2]]),
            fields: JSON.stringify(['name', 'reference_id', 'date', 'shift_series', 'supervisor_name', 'modified', 'docstatus', 'job_card_wo', 'sync_status']),
            order_by: 'modified desc',
            limit: 50
        },
        view === 'list' ? 'all_work_plans' : null,
        { revalidateOnFocus: true }
    )

    const { call: getDoc } = useFrappePostCall('frappe.client.get')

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
        { revalidateOnFocus: false, revalidateOnMount: true }
    )

    const { data: workstations } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_workstations',
        {},
        'workstations',
        { revalidateOnFocus: false }
    )

    const { data: moulds } = useFrappeGetCall<any[]>(
        'shree_polymer_console.shree_polymer_console.api.get_available_moulds',
        editingItem ? { item_code: editingItem } : {},
        `moulds_${processCode}_${editingItem || 'all'}`,
        { revalidateOnFocus: false, revalidateOnMount: true }
    )

    const { call: validateRules } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_work_planning_business_rules'
    )

    const { call: saveLocalPlan } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.save_local_work_planning'
    )

    const { call: submitPlan } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.submit_work_planning'
    )

    const { call: cancelPlan } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.cancel_work_planning'
    )

    const { call: getCalculatedQty } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.get_work_planning_item_target'
    )

    // Reset mould selection whenever item changes
    useEffect(() => {
        setEditingMould('')
    }, [editingItem])

    // Derived Data
    const normalizedShiftTypes = (shiftTypes as any)?.message || (Array.isArray(shiftTypes) ? shiftTypes : [])
    const normalizedEmployees = (employees as any)?.message || (Array.isArray(employees) ? employees : [])
    const normalizedItems = (itemsList as any)?.message || (Array.isArray(itemsList) ? itemsList : [])
    const normalizedWorkstations = (workstations as any)?.message || (Array.isArray(workstations) ? workstations : [])
    const normalizedMoulds = (moulds as any)?.message || (Array.isArray(moulds) ? moulds : [])
    
    // Memoized filtering of the draft plans list
    const drafts = useMemo(() => {
        const rawDrafts = draftPlans?.message || []
        return rawDrafts.filter((draft: any) => {
            // 1. Text Search Filter
            if (searchQuery) {
                const query = searchQuery.toLowerCase()
                const refMatch = draft.reference_id?.toLowerCase().includes(query)
                const nameMatch = draft.name?.toLowerCase().includes(query)
                const superMatch = draft.supervisor_name?.toLowerCase().includes(query)
                if (!refMatch && !nameMatch && !superMatch) return false
            }

            // 2. Status Filter
            if (statusFilter !== 'all') {
                if (statusFilter === 'draft' && draft.docstatus !== 0) return false
                if (statusFilter === 'completed' && (draft.docstatus !== 1 || draft.job_card_wo !== 1)) return false
                if (statusFilter === 'submitted' && (draft.docstatus !== 1 || draft.job_card_wo === 1)) return false
            }

            // 3. Shift Filter
            if (shiftFilter !== 'all' && draft.shift_series !== shiftFilter) return false

            // 4. Date Filter
            if (dateFilter && draft.date !== dateFilter) return false

            return true
        })
    }, [draftPlans, searchQuery, statusFilter, shiftFilter, dateFilter])

    const currentShiftData = normalizedShiftTypes.find((s: any) => s.name === selectedShift)
    const selectedSupervisorData = normalizedEmployees.find((e: any) => e.employee_id === supervisor || e.name === supervisor)

    // Fetch and pre-fill calculated actual weight automatically when item or shift changes
    useEffect(() => {
        if (editingItem && currentShiftData?.start_time) {
            getCalculatedQty({
                item_code: editingItem,
                shift_time: currentShiftData.start_time
            }).then((res: any) => {
                const qtyData = res?.message || res
                if (qtyData && qtyData.actual_weight) {
                    setEditingQty(qtyData.actual_weight)
                    setQtyMetadata({ target_qty: qtyData.target_qty, multiplier: qtyData.multiplier })
                } else {
                    setEditingQty(0)
                    setQtyMetadata(null)
                }
            }).catch((err) => {
                console.error("Failed to fetch legacy target and actual weight", err)
                setEditingQty(0)
                setQtyMetadata(null)
            })
        } else {
            setEditingQty(0)
            setQtyMetadata(null)
        }
    }, [editingItem, selectedShift, currentShiftData])

    // ─── Handlers ───────────────────────────────────────────────────────────

    const handleCreateNew = () => {
        setEditingPlanName(null)
        setReferenceId(`WP-${Date.now()}`)
        setDate(format(new Date(), 'yyyy-MM-dd'))
        setSelectedShift('')
        setSupervisor('')
        setIsAddOn(false)
        setPlanItems([])
        setQtyMetadata(null)
        setError('')
        setView('form')
    }

    const handleEditPlan = async (name: string) => {
        try {
            const res = await getDoc({ doctype: 'Console Work Planning', name })
            const doc = res.message || res
            
            setEditingPlanName(name)
            setReferenceId(doc.reference_id)
            setDate(doc.date)
            
            // Re-map Shift
            const shift = normalizedShiftTypes.find((s: any) => s.shift_series === doc.shift_series)
            if (shift) setSelectedShift(shift.name)
            else setSelectedShift(doc.shift_type) // fallback

            setSupervisor(doc.supervisor_id || doc.supervisor_name)
            setIsAddOn(doc.is_add_on === 1)

            setPlanItems(doc.items.map((i: any) => ({
                id: i.name || Math.random().toString(36).substr(2, 9),
                item: i.item,
                item_name: i.item, // Note: ideally we'd look up the real name
                work_station: i.work_station,
                workstation_name: i.work_station,
                mould: i.mould,
                mould_name: i.mould,
                bom: i.bom,
                planned_qty: i.planned_qty,
                lot_number: i.lot_number,
                job_card: i.job_card
            })))
            
            setError('')
            setView('form')
        } catch (err: any) {
            console.error("Failed to load plan", err)
        }
    }

    const handleAddItem = () => {
        if (!editingItem || !editingWorkstation || !editingMould) {
            setError('Please select Item, Workstation, and Mould')
            return
        }

        if (!editingQty || editingQty <= 0) {
            setError('Planned Quantity must be greater than 0')
            return
        }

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
            item_name: itemData?.item_name || editingItem,
            work_station: editingWorkstation,
            workstation_name: wsData?.workstation_name || editingWorkstation,
            mould: editingMould,
            mould_name: mData?.asset_name || editingMould,
            bom: itemData?.default_bom,
            planned_qty: editingQty
        }

        setPlanItems([...planItems, newRow])
        setEditingItem('')
        setEditingWorkstation('')
        setEditingMould('')
        setEditingQty(0)
        setQtyMetadata(null)
        setError('')
    }

    const handleRemoveItem = (id: string) => {
        setPlanItems(planItems.filter(i => i.id !== id))
    }

    const handleSaveDraft = async () => {
        if (!selectedShift || !supervisor || planItems.length === 0) {
            setError('Missing required fields: Shift, Supervisor, or Items')
            return
        }

        setIsSaving(true)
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
                    mould: i.mould,
                    planned_qty: i.planned_qty
                }))
            }

            const valRes = await validateRules({ payload })
            const valData = valRes?.message || valRes
            if (valData?.status !== 'Valid') {
                setError(valData?.errors?.join(', ') || 'Validation failed')
                setIsSaving(false)
                return
            }

            const refId = referenceId || `WP-${Date.now()}`
            const saveRes = await saveLocalPlan({ 
                payload, 
                reference_id: refId,
                doc_name: editingPlanName 
            })
            
            const saveData = saveRes?.message || saveRes
            if (saveData?.status === 'Error') {
                setError(saveData?.error || 'Failed to save plan')
                setIsSaving(false)
                return
            }

            // Success - switch to list view
            refreshDrafts()
            setView('list')
            
        } catch (err: any) {
            setError(err.message || 'An unexpected error occurred')
        } finally {
            setIsSaving(false)
        }
    }

    const handleSubmitWorkOrder = async (docName: string) => {
        setIsSubmitting(true)
        setActionType('submit')
        try {
            const submitRes = await submitPlan({ reference_id_or_name: docName })
            const submitData = submitRes?.message || submitRes
            if (submitData?.status === 'Success') {
                setSubmissionResult(submitData)
                setShowSuccessModal(true)
                refreshDrafts()
            } else {
                alert(submitData?.error || 'Submission failed')
            }
        } catch (err: any) {
            alert(err.message || 'An unexpected error occurred')
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleCancelPlan = async (docName: string) => {
        if (!confirm('Are you sure you want to cancel this plan? This will set its status to Cancelled.')) {
            return
        }
        setIsSubmitting(true)
        try {
            const cancelRes = await cancelPlan({ reference_id_or_name: docName })
            const cancelData = cancelRes?.message || cancelRes
            if (cancelData?.status === 'Success') {
                alert('Plan cancelled successfully')
                refreshDrafts()
            } else {
                alert(cancelData?.error || 'Cancellation failed')
            }
        } catch (err: any) {
            alert(err.message || 'An error occurred during cancellation')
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

    if (view === 'list') {
        return (
            <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
                <div className="bg-slate-900 border-b border-slate-800 px-6 py-4 flex items-center justify-between gap-4 shadow-lg z-10">
                    <div className="flex items-center gap-3">
                        <div className="bg-primary p-2 rounded-lg shadow-inner">
                            <Hammer className="w-5 h-5 text-white" />
                        </div>
                        <div>
                            <h1 className="text-sm font-black leading-none text-white tracking-tight">WORK PLANNING</h1>
                            <p className="text-[10px] text-slate-400 mt-0.5 font-bold uppercase tracking-widest">Saved Draft Plans</p>
                        </div>
                    </div>
                    <Button onClick={handleCreateNew} size="sm" className="h-9 gap-2 px-6 bg-emerald-500 hover:bg-emerald-600 text-white shadow-[0_0_15px_rgba(16,185,129,0.3)] transition-all border-none">
                        <Plus className="w-4 h-4" />
                        <span className="text-xs font-black uppercase tracking-widest">New Plan</span>
                    </Button>
                </div>
                
                <div className="flex-1 p-6 overflow-auto">
                    {/* Premium, Interactive Filter Bar */}
                    <div className="mb-6 grid grid-cols-1 md:grid-cols-4 gap-4 bg-white p-5 rounded-2xl border border-slate-200/60 shadow-sm transition-all duration-300">
                        <div className="flex flex-col gap-1.5">
                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Search Plans</label>
                            <div className="relative">
                                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                                <Input
                                    placeholder="Search ref, supervisor, ID..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="pl-9 h-10 rounded-xl border-slate-200 bg-slate-50/50 focus:bg-white text-xs font-semibold text-slate-700 transition-all focus:border-indigo-500"
                                />
                            </div>
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Status</label>
                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                                className="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all"
                            >
                                <option value="all">All Statuses</option>
                                <option value="draft">Draft</option>
                                <option value="submitted">Submitted / Syncing</option>
                                <option value="completed">Completed (Synced)</option>
                            </select>
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Shift</label>
                            <select
                                value={shiftFilter}
                                onChange={(e) => setShiftFilter(e.target.value)}
                                className="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all"
                            >
                                <option value="all">All Shifts</option>
                                <option value="X">Shift A (X)</option>
                                <option value="Y">Shift B (Y)</option>
                                <option value="Z">Shift C (Z)</option>
                            </select>
                        </div>

                        <div className="flex flex-col gap-1.5 justify-end">
                            <div className="flex gap-2">
                                <div className="flex-1 flex flex-col gap-1.5">
                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Date</label>
                                    <Input
                                        type="date"
                                        value={dateFilter}
                                        onChange={(e) => setDateFilter(e.target.value)}
                                        className="h-10 rounded-xl border-slate-200 bg-slate-50/50 text-xs font-bold text-slate-700 focus:border-indigo-500 transition-all"
                                    />
                                </div>
                                {(searchQuery || statusFilter !== 'all' || shiftFilter !== 'all' || dateFilter) && (
                                    <Button
                                        onClick={() => {
                                            setSearchQuery('')
                                            setStatusFilter('all')
                                            setShiftFilter('all')
                                            setDateFilter('')
                                        }}
                                        variant="outline"
                                        className="h-10 px-3 rounded-xl text-slate-500 hover:text-slate-900 border border-slate-200 hover:bg-slate-50 mt-auto text-xs font-black uppercase tracking-wider transition-all"
                                    >
                                        Reset
                                    </Button>
                                )}
                            </div>
                        </div>
                    </div>

                    <Card className="shadow-2xl border-none overflow-hidden rounded-xl bg-white">
                        <Table>
                            <TableHeader className="bg-slate-50">
                                <TableRow>
                                    <TableHead className="font-bold uppercase text-xs">Date</TableHead>
                                    <TableHead className="font-bold uppercase text-xs">Shift</TableHead>
                                    <TableHead className="font-bold uppercase text-xs">Supervisor</TableHead>
                                    <TableHead className="font-bold uppercase text-xs">Reference ID</TableHead>
                                    <TableHead className="font-bold uppercase text-xs">Status</TableHead>
                                    <TableHead className="text-right font-bold uppercase text-xs">Actions</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {drafts.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={6} className="h-32 text-center text-muted-foreground italic">
                                            No plans found. Click "New Plan" to get started.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    drafts.map((draft: any) => (
                                        <TableRow key={draft.name} className="hover:bg-slate-50 transition-colors">
                                            <TableCell className="font-bold text-slate-700">{draft.date}</TableCell>
                                            <TableCell><Badge variant="outline" className="font-bold bg-slate-50">{draft.shift_series}</Badge></TableCell>
                                            <TableCell className="text-slate-600 font-medium">{draft.supervisor_name}</TableCell>
                                            <TableCell className="font-mono text-[11px] text-slate-400">{draft.reference_id}</TableCell>
                                            <TableCell>
                                                {draft.docstatus === 0 ? (
                                                    <Badge className="bg-slate-200 text-slate-700 border-none font-black text-[9px] px-2 py-0.5">DRAFT</Badge>
                                                ) : draft.job_card_wo === 1 ? (
                                                    <Badge className="bg-emerald-100 text-emerald-700 border-none font-black text-[9px] px-2 py-0.5">COMPLETED</Badge>
                                                ) : (
                                                    <Badge className="bg-amber-100 text-amber-700 border-none font-black text-[9px] px-2 py-0.5 animate-pulse">SUBMITTED / PENDING WO</Badge>
                                                )}
                                            </TableCell>
                                            <TableCell className="text-right space-x-2">
                                                <Button 
                                                    variant="ghost" 
                                                    size="sm" 
                                                    onClick={() => handleEditPlan(draft.name)} 
                                                    className="h-8 text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                                                >
                                                    {draft.docstatus === 0 ? <><Edit2 className="w-3.5 h-3.5 mr-1.5" /> Edit</> : <><Info className="w-3.5 h-3.5 mr-1.5" /> View</>}
                                                </Button>
                                                
                                                {draft.job_card_wo !== 1 && (
                                                    <Button 
                                                        size="sm" 
                                                        onClick={() => handleSubmitWorkOrder(draft.name)} 
                                                        className={`h-8 border-none text-white font-bold px-4 ${draft.docstatus === 0 ? 'bg-blue-600 hover:bg-blue-700' : 'bg-amber-600 hover:bg-amber-700'}`}
                                                        disabled={isSubmitting}
                                                    >
                                                        {isSubmitting ? (
                                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                        ) : (
                                                            <>
                                                                <Play className="w-3.5 h-3.5 mr-1.5" /> 
                                                                {draft.docstatus === 0 ? 'Create Work Orders' : 'Retry WO Creation'}
                                                            </>
                                                        )}
                                                    </Button>
                                                )}

                                                {draft.docstatus === 1 && draft.job_card_wo !== 1 && (
                                                    <Button 
                                                        variant="outline" 
                                                        size="sm" 
                                                        onClick={() => handleCancelPlan(draft.name)} 
                                                        className="h-8 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                                                        disabled={isSubmitting}
                                                    >
                                                        Cancel Plan
                                                    </Button>
                                                )}

                                                {draft.job_card_wo === 1 && (
                                                    <Button variant="outline" size="sm" className="h-8 border-emerald-200 text-emerald-700 bg-emerald-50/50 cursor-default hover:bg-emerald-50/50">
                                                        <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" /> Synced
                                                    </Button>
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </Card>
                </div>

                {/* Dynamic Dialog for Work Order creation & Sync Status */}
                <Dialog open={showSuccessModal} onOpenChange={(open) => {
                    if (!open && submissionResult) {
                        setShowSuccessModal(false)
                        setSubmissionResult(null)
                    }
                }}>
                    <DialogContent className="sm:max-w-md bg-white border border-slate-200 shadow-2xl rounded-2xl p-6">
                        <DialogHeader>
                            <DialogTitle className="flex items-center gap-2 text-lg font-black tracking-tight">
                                {submissionResult?.orchestration?.every((r: any) => r.status === 'Success') ? (
                                    <>
                                        <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                                        <span className="text-emerald-700">Work Orders Created Successfully</span>
                                    </>
                                ) : (
                                    <>
                                        <AlertCircle className="w-6 h-6 text-amber-500" />
                                        <span className="text-amber-700">Work Planning Submitted (With Sync Alerts)</span>
                                    </>
                                )}
                            </DialogTitle>
                            <DialogDescription className="text-sm pt-2 text-slate-500 font-bold">
                                The plan <span className="font-extrabold text-slate-800">{submissionResult?.reference_id}</span> has been saved and submitted locally.
                            </DialogDescription>
                        </DialogHeader>

                        {/* Leg Status Breakdown */}
                        <div className="mt-4 space-y-2">
                            <h4 className="text-xs font-black uppercase text-slate-400 tracking-widest">Sync Targets Status</h4>
                            {submissionResult?.orchestration?.map((r: any) => (
                                <div key={r.target} className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-100 shadow-sm">
                                    <div className="flex flex-col">
                                        <span className="text-sm font-black text-slate-700">{r.target} System</span>
                                        {r.log && (
                                            <span className="text-[10px] font-bold text-slate-400">Log: {r.log}</span>
                                        )}
                                    </div>
                                    {r.status === 'Success' ? (
                                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-100 text-emerald-800">
                                            ✓ Synced
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-black bg-red-100 text-red-800">
                                            ✗ Failed
                                        </span>
                                    )}
                                </div>
                            ))}
                        </div>

                        <DialogFooter className="mt-6">
                            <Button onClick={() => setShowSuccessModal(false)} className="w-full h-11 text-base font-bold bg-slate-900 text-white hover:bg-slate-800 transition-colors">
                                Close
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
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
                        <h1 className="text-sm font-black leading-none text-white tracking-tight">
                            {editingPlanName ? 'EDIT PLAN' : 'NEW PLAN'}
                        </h1>
                        <p className="text-[10px] text-slate-400 mt-0.5 font-bold uppercase tracking-widest">{referenceId}</p>
                    </div>
                </div>

                <div className="flex items-center gap-6">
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

                <div className="flex items-center gap-2">
                    <Button
                        size="sm"
                        variant="outline"
                        className="h-9 px-4 text-white border-slate-600 hover:bg-slate-800"
                        onClick={() => setView('list')}
                    >
                        Cancel
                    </Button>
                    <Button
                        size="sm"
                        className="h-9 gap-2 px-6 bg-emerald-500 hover:bg-emerald-600 text-white shadow-[0_0_15px_rgba(16,185,129,0.3)] transition-all border-none"
                        disabled={isSaving || planItems.length === 0}
                        onClick={handleSaveDraft}
                    >
                        {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                        <span className="text-xs font-black uppercase tracking-widest">Save Draft</span>
                    </Button>
                </div>
            </div>

            <div className="flex-1 flex flex-col p-4 overflow-hidden gap-4">
                {/* Main Card */}
                <Card className="flex-1 flex flex-col shadow-2xl border-none overflow-hidden rounded-xl">
                    <div className="p-4 bg-slate-100 border-b flex items-center justify-between shadow-inner">
                        <div className="flex items-center gap-4 flex-1">
                            <div className="grid grid-cols-4 gap-4 flex-1">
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
                                <div className="space-y-1">
                                    <Label className="text-[9px] font-black uppercase text-slate-500 ml-1">Planned Qty</Label>
                                    <Input
                                        type="number"
                                        value={editingQty}
                                        onChange={(e) => setEditingQty(parseFloat(e.target.value) || 0)}
                                        placeholder="Qty..."
                                        className="h-10 text-xs bg-white border-slate-200 shadow-sm text-slate-900 font-bold"
                                    />
                                    {qtyMetadata && qtyMetadata.target_qty !== undefined && (
                                        <p className="text-[9px] text-slate-500 font-medium ml-1 mt-0.5 whitespace-nowrap">
                                            Calculated ({qtyMetadata.target_qty} × {qtyMetadata.multiplier})
                                        </p>
                                    )}
                                </div>
                            </div>
                            <div className="pt-5">
                                <Button onClick={handleAddItem} size="sm" className="h-10 gap-2 shadow-lg px-6 bg-slate-900 hover:bg-slate-800 text-white">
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
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Lot Number</TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Job Card</TableHead>
                                    <TableHead className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 text-right">Planned Qty</TableHead>
                                    <TableHead className="w-[50px] h-9 py-0"></TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {planItems.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={8} className="h-32 text-center text-muted-foreground italic text-xs">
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
                                            <TableCell className="py-1 h-8">
                                                {item.lot_number ? (
                                                    <Badge className="text-[10px] font-mono bg-indigo-50 text-indigo-700 border-indigo-100 font-extrabold px-2 py-0.5 shadow-sm">
                                                        {item.lot_number}
                                                    </Badge>
                                                ) : (
                                                    <span className="text-[10px] text-slate-400 font-extrabold tracking-tight uppercase">Generated on Submit</span>
                                                )}
                                            </TableCell>
                                            <TableCell className="py-1 h-8">
                                                {item.job_card ? (
                                                    <Badge className="text-[10px] font-mono bg-teal-50 text-teal-700 border-teal-100 font-extrabold px-2 py-0.5 shadow-sm">
                                                        {item.job_card}
                                                    </Badge>
                                                ) : (
                                                    <span className="text-[10px] text-slate-400 font-bold tracking-tight uppercase">—</span>
                                                )}
                                            </TableCell>
                                            <TableCell className="py-1 h-8 text-right">
                                                <span className="text-xs font-black text-slate-900">{item.planned_qty || 0}</span>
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
                    </div>
                </Card>
            </div>
        </div>
    )
}
