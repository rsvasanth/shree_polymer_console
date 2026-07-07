import { useState, useEffect, useMemo } from 'react'
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    TextInput,
    InlineNotification,
    Tag,
    Toggle,
    Modal,
    ComboBox,
    Table,
    TableHead,
    TableRow,
    TableHeader,
    TableBody,
    TableCell,
} from '@carbon/react'
import {
    Calendar,
    User,
    Package,
    CheckmarkFilled,
    WarningFilled,
    InProgress,
    ArrowRight,
    Time,
    Add,
    TrashCan,
    Tools,
    Settings,
    Information,
    Edit,
    Play,
    Search,
    Printer,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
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
    idx?: number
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

    const { call: renderJcLabel } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.render_jc_label'
    )

    // Print the moulding Job Card label for one item row (backend renders the
    // console_jc_label.html template into a full printable document).
    const handlePrintJcLabel = async (rowIdx?: number) => {
        if (!editingPlanName || !rowIdx) return
        try {
            const res = await renderJcLabel({ work_plan: editingPlanName, row_idx: rowIdx }) as any
            const html = res?.message ?? res
            if (!html || typeof html !== 'string') {
                setError('Could not render job card label')
                return
            }
            const w = window.open('', '_blank', 'width=420,height=620')
            if (!w) {
                setError('Popup blocked — allow popups to print the label')
                return
            }
            w.document.write(html)
            w.document.close()
            w.focus()
            setTimeout(() => w.print(), 300)
        } catch (e: any) {
            setError(e?.message || 'Failed to render job card label')
        }
    }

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
                shift_time: currentShiftData.start_time,
                shift_series: currentShiftData.shift_series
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
                job_card: i.job_card,
                idx: i.idx
            })))

            setError('')
            setView('form')
        } catch (err: any) {
            // ignore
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
            mould_name: mData?.spec_name || mData?.asset_name || editingMould,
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
                <InProgress size={32} className="animate-spin text-primary" />
            </div>
        )
    }

    // Build ComboBox option lists
    const shiftOptions = normalizedShiftTypes
        .filter((s: any) => s?.shift_series)
        .map((s: any) => ({ value: s.name, label: s.name }))

    const supervisorOptions = normalizedEmployees.map((e: any) => ({
        value: e.employee_id || e.name,
        label: e.employee_name
    }))

    const itemOptions = normalizedItems.map((i: any) => ({ value: i.name, label: `${i.item_name} (${i.name})` }))
    const workstationOptions = normalizedWorkstations.map((w: any) => ({ value: w.name, label: w.workstation_name }))
    const mouldOptions = normalizedMoulds.map((m: any) => ({ value: m.name, label: m.spec_name || m.asset_name }))

    if (view === 'list') {
        return (
            <ProcessScreen
                icon={Tools}
                title="Work Planning"
                subtitle="Saved Draft Plans"
                primaryAction={{
                    label: 'New Plan',
                    onClick: handleCreateNew,
                    icon: Add,
                }}
            >
                <div className="flex-1 overflow-auto">
                    {/* Filter Bar */}
                    <div className="mb-6 grid grid-cols-1 md:grid-cols-4 gap-4 bg-white p-5 rounded-sm border border-slate-200/60 shadow-sm transition-all duration-300">
                        <div className="flex flex-col gap-1.5">
                            <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">Search Plans</label>
                            <TextInput
                                id="wp-search"
                                labelText=""
                                placeholder="Search ref, supervisor, ID..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="pl-9 h-10 rounded-sm border-slate-200 bg-slate-50/50 text-xs font-semibold text-slate-700"
                            />
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">Status</label>
                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                                className="h-10 px-3 rounded-sm border border-slate-200 bg-slate-50/50 hover:bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all"
                            >
                                <option value="all">All Statuses</option>
                                <option value="draft">Draft</option>
                                <option value="submitted">Submitted / Syncing</option>
                                <option value="completed">Completed (Synced)</option>
                            </select>
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">Shift</label>
                            <select
                                value={shiftFilter}
                                onChange={(e) => setShiftFilter(e.target.value)}
                                className="h-10 px-3 rounded-sm border border-slate-200 bg-slate-50/50 hover:bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all"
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
                                    <label className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">Date</label>
                                    <TextInput
                                        id="wp-date-filter"
                                        labelText=""
                                        type="date"
                                        value={dateFilter}
                                        onChange={(e) => setDateFilter(e.target.value)}
                                        className="h-10 rounded-sm border-slate-200 bg-slate-50/50 text-xs font-bold text-slate-700"
                                    />
                                </div>
                                {(searchQuery || statusFilter !== 'all' || shiftFilter !== 'all' || dateFilter) && (
                                    <Button
                                        kind="tertiary"
                                        size="sm"
                                        onClick={() => {
                                            setSearchQuery('')
                                            setStatusFilter('all')
                                            setShiftFilter('all')
                                            setDateFilter('')
                                        }}
                                        className="h-10 px-3 rounded-sm mt-auto text-xs font-semibold uppercase tracking-wider"
                                    >
                                        Reset
                                    </Button>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="border border-border overflow-hidden rounded-sm bg-card">
                        <Table size="sm">
                            <TableHead>
                                <TableRow>
                                    <TableHeader className="font-bold uppercase text-xs">Date</TableHeader>
                                    <TableHeader className="font-bold uppercase text-xs">Shift</TableHeader>
                                    <TableHeader className="font-bold uppercase text-xs">Supervisor</TableHeader>
                                    <TableHeader className="font-bold uppercase text-xs">Reference ID</TableHeader>
                                    <TableHeader className="font-bold uppercase text-xs">Status</TableHeader>
                                    <TableHeader className="text-right font-bold uppercase text-xs">Actions</TableHeader>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {drafts.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={6} className="h-32 text-center text-muted-foreground">
                                            No plans found. Click "New Plan" to get started.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    drafts.map((draft: any) => (
                                        <TableRow key={draft.name} className="hover:bg-slate-50 transition-colors">
                                            <TableCell className="font-bold text-slate-700">{draft.date}</TableCell>
                                            <TableCell><Tag type="gray" size="sm">{draft.shift_series}</Tag></TableCell>
                                            <TableCell className="text-slate-600 font-medium">{draft.supervisor_name}</TableCell>
                                            <TableCell className="font-mono text-[11px] text-slate-400">{draft.reference_id}</TableCell>
                                            <TableCell>
                                                {draft.docstatus === 0 ? (
                                                    <Tag type="gray" size="sm">DRAFT</Tag>
                                                ) : draft.job_card_wo === 1 ? (
                                                    <Tag type="green" size="sm">COMPLETED</Tag>
                                                ) : (
                                                    <Tag type="warm-gray" size="sm">SUBMITTED / PENDING WO</Tag>
                                                )}
                                            </TableCell>
                                            <TableCell className="text-right space-x-2">
                                                <Button
                                                    kind="ghost"
                                                    size="sm"
                                                    onClick={() => handleEditPlan(draft.name)}
                                                    renderIcon={draft.docstatus === 0 ? Edit : Information}
                                                    className="h-8 text-slate-600"
                                                >
                                                    {draft.docstatus === 0 ? 'Edit' : 'View'}
                                                </Button>

                                                {draft.job_card_wo !== 1 && (
                                                    <Button
                                                        size="sm"
                                                        kind="primary"
                                                        onClick={() => handleSubmitWorkOrder(draft.name)}
                                                        renderIcon={isSubmitting ? InProgress : Play}
                                                        className={`h-8 font-bold px-4 ${draft.docstatus === 0 ? 'bg-blue-600 hover:bg-blue-700' : 'bg-amber-600 hover:bg-amber-700'}`}
                                                        disabled={isSubmitting}
                                                    >
                                                        {draft.docstatus === 0 ? 'Create Work Orders' : 'Retry WO Creation'}
                                                    </Button>
                                                )}

                                                {draft.docstatus === 1 && draft.job_card_wo !== 1 && (
                                                    <Button
                                                        kind="danger"
                                                        size="sm"
                                                        onClick={() => handleCancelPlan(draft.name)}
                                                        className="h-8"
                                                        disabled={isSubmitting}
                                                    >
                                                        Cancel Plan
                                                    </Button>
                                                )}

                                                {draft.job_card_wo === 1 && (
                                                    <Button kind="ghost" size="sm" renderIcon={CheckmarkFilled} className="h-8 text-emerald-700 cursor-default">
                                                        Synced
                                                    </Button>
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </div>
                </div>

                {/* Work Order creation status Modal */}
                <Modal
                    open={showSuccessModal}
                    onRequestClose={() => {
                        if (submissionResult) {
                            setShowSuccessModal(false)
                            setSubmissionResult(null)
                        }
                    }}
                    primaryButtonText="Close"
                    onRequestSubmit={() => setShowSuccessModal(false)}
                    modalHeading={
                        submissionResult?.orchestration?.every((r: any) => r.status === 'Success')
                            ? 'Work Orders Created Successfully'
                            : 'Work Planning Submitted (With Sync Alerts)'
                    }
                    size="sm"
                >
                    <div className="mt-4 space-y-2">
                        <p className="text-sm pt-2 text-slate-500 font-bold">
                            The plan <span className="font-extrabold text-slate-800">{submissionResult?.reference_id}</span> has been saved and submitted locally.
                        </p>
                        <h4 className="text-xs font-semibold uppercase text-slate-400 tracking-widest mt-4">Sync Targets Status</h4>
                        {submissionResult?.orchestration?.map((r: any) => (
                            <div key={r.target} className="flex items-center justify-between p-3 bg-slate-50 rounded-sm border border-slate-100 shadow-sm">
                                <div className="flex flex-col">
                                    <span className="text-sm font-semibold text-slate-700">{r.target} System</span>
                                    {r.log && (
                                        <span className="text-[10px] font-bold text-slate-400">Log: {r.log}</span>
                                    )}
                                </div>
                                {r.status === 'Success' ? (
                                    <Tag type="green" size="sm">✓ Synced</Tag>
                                ) : (
                                    <Tag type="red" size="sm">✗ Failed</Tag>
                                )}
                            </div>
                        ))}
                    </div>
                </Modal>
            </ProcessScreen>
        )
    }

    return (
        <ProcessScreen
            icon={Tools}
            title={editingPlanName ? 'Edit Plan' : 'New Plan'}
            subtitle={referenceId}
            date={date}
            onDateChange={setDate}
            canEditDateTime={true}
            headerExtra={(
                <>
                    <div className="flex items-center gap-2 w-48">
                        <span className="text-[10px] font-semibold uppercase text-slate-400 tracking-tighter">Shift</span>
                        <ComboBox
                            id="wp-shift"
                            titleText=""
                            placeholder="Shift..."
                            items={shiftOptions}
                            itemToString={(item: any) => item?.label || ''}
                            selectedItem={shiftOptions.find((o: any) => o.value === selectedShift) || null}
                            onChange={({ selectedItem }: any) => {
                                if (selectedItem) setSelectedShift(selectedItem.value)
                            }}
                            className="h-8 text-xs bg-slate-800 border-slate-700 text-white font-bold"
                        />
                    </div>
                    <div className="flex items-center gap-2 w-64">
                        <span className="text-[10px] font-semibold uppercase text-slate-400 tracking-tighter">Supervisor</span>
                        <ComboBox
                            id="wp-supervisor"
                            titleText=""
                            placeholder="Supervisor..."
                            items={supervisorOptions}
                            itemToString={(item: any) => item?.label || ''}
                            selectedItem={supervisorOptions.find((o: any) => o.value === supervisor) || null}
                            onChange={({ selectedItem }: any) => {
                                if (selectedItem) setSupervisor(selectedItem.value)
                            }}
                            className="h-8 text-xs bg-slate-800 border-slate-700 text-white font-bold"
                        />
                    </div>
                    <div className="flex items-center gap-2 px-3 border-l border-slate-700 ml-2">
                        <span className="text-[10px] font-semibold uppercase text-slate-400 tracking-tighter">Add-on</span>
                        <Toggle
                            id="wp-addon"
                            labelText=""
                            toggled={isAddOn}
                            onToggle={setIsAddOn}
                            size="sm"
                        />
                    </div>
                </>
            )}
            onCancel={() => setView('list')}
            primaryAction={{
                label: 'Save Draft',
                onClick: handleSaveDraft,
                disabled: isSaving || planItems.length === 0,
                loading: isSaving,
            }}
            footer={{
                left: (
                    <>
                        <span>{planItems.length} Items Planned</span>
                        <span>Shift {currentShiftData?.shift_series || '—'}</span>
                    </>
                ),
            }}
        >
                {/* Main Card */}
                <div className="flex-1 flex flex-col border-none overflow-hidden rounded-sm">
                    <div className="p-4 border-b flex items-center justify-between">
                        <div className="flex items-center gap-4 flex-1">
                            <div className="grid grid-cols-4 gap-4 flex-1">
                                <div className="space-y-1">
                                    <span className="text-[9px] font-semibold uppercase text-slate-500 ml-1">Item Selection</span>
                                    <ComboBox
                                        id="wp-item"
                                        titleText=""
                                        placeholder="Search Items..."
                                        items={itemOptions}
                                        itemToString={(item: any) => item?.label || ''}
                                        selectedItem={itemOptions.find((o: any) => o.value === editingItem) || null}
                                        onChange={({ selectedItem }: any) => {
                                            setEditingItem(selectedItem?.value || '')
                                        }}
                                        className="h-10 text-xs bg-white border-slate-200 shadow-sm text-slate-900"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <span className="text-[9px] font-semibold uppercase text-slate-500 ml-1">Workstation</span>
                                    <ComboBox
                                        id="wp-workstation"
                                        titleText=""
                                        placeholder="Select Station..."
                                        items={workstationOptions}
                                        itemToString={(item: any) => item?.label || ''}
                                        selectedItem={workstationOptions.find((o: any) => o.value === editingWorkstation) || null}
                                        onChange={({ selectedItem }: any) => {
                                            setEditingWorkstation(selectedItem?.value || '')
                                        }}
                                        className="h-10 text-xs bg-white border-slate-200 shadow-sm text-slate-900"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <span className="text-[9px] font-semibold uppercase text-slate-500 ml-1">Mould</span>
                                    <ComboBox
                                        id="wp-mould"
                                        titleText=""
                                        placeholder={editingItem ? 'Select Mould...' : 'Select Item First...'}
                                        items={mouldOptions}
                                        itemToString={(item: any) => item?.label || ''}
                                        selectedItem={mouldOptions.find((o: any) => o.value === editingMould) || null}
                                        onChange={({ selectedItem }: any) => {
                                            setEditingMould(selectedItem?.value || '')
                                        }}
                                        className="h-10 text-xs bg-white border-slate-200 shadow-sm text-slate-900"
                                        disabled={!editingItem}
                                    />
                                    {editingItem && normalizedMoulds.length === 0 && (
                                        <p className="text-[9px] text-amber-600 font-bold ml-1 mt-0.5">
                                            No moulds configured for this item. Add a Product Mould Definition first.
                                        </p>
                                    )}
                                </div>
                                <div className="space-y-1">
                                    <span className="text-[9px] font-semibold uppercase text-slate-500 ml-1">Planned Qty</span>
                                    <TextInput
                                        id="wp-planned-qty"
                                        labelText=""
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
                                <Button kind="primary" size="sm" onClick={handleAddItem} renderIcon={Add} className="h-10 gap-2 px-6 bg-slate-900 hover:bg-slate-800 text-white">
                                    Add Row
                                </Button>
                            </div>
                        </div>
                    </div>

                    <div className="p-0 flex-1 overflow-auto bg-white">
                        <Table size="sm" className="relative">
                            <TableHead className="bg-slate-50 sticky top-0 z-10 shadow-sm">
                                <TableRow className="hover:bg-transparent h-9 border-b border-slate-200">
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Item</TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Workstation</TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">BOM</TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Mould</TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Lot Number</TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0">Job Card</TableHeader>
                                    <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 text-right">Planned Qty</TableHeader>
                                    <TableHeader className="w-[50px] h-9 py-0"></TableHeader>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {planItems.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={8} className="h-32 text-center text-muted-foreground text-xs">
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
                                                <Tag type="gray" size="sm" className="font-mono text-slate-600">
                                                    {item.bom || 'No BOM'}
                                                </Tag>
                                            </TableCell>
                                            <TableCell className="py-1 h-8 text-xs font-medium text-slate-700">
                                                {item.mould_name || item.mould}
                                            </TableCell>
                                            <TableCell className="py-1 h-8">
                                                {item.lot_number ? (
                                                    <Tag type="purple" size="sm" className="font-mono font-extrabold">
                                                        {item.lot_number}
                                                    </Tag>
                                                ) : (
                                                    <span className="text-[10px] text-slate-400 font-extrabold tracking-tight uppercase">Generated on Submit</span>
                                                )}
                                            </TableCell>
                                            <TableCell className="py-1 h-8">
                                                {item.job_card ? (
                                                    <Tag type="teal" size="sm" className="font-mono font-extrabold">
                                                        {item.job_card}
                                                    </Tag>
                                                ) : (
                                                    <span className="text-[10px] text-slate-400 font-bold tracking-tight uppercase">—</span>
                                                )}
                                            </TableCell>
                                            <TableCell className="py-1 h-8 text-right">
                                                <span className="text-xs font-semibold text-slate-900">{item.planned_qty || 0}</span>
                                            </TableCell>
                                            <TableCell className="py-1 h-8 text-right">
                                                <div className="flex items-center justify-end gap-1">
                                                    {item.job_card && (
                                                        <Button
                                                            kind="ghost"
                                                            size="sm"
                                                            hasIconOnly
                                                            renderIcon={Printer}
                                                            iconDescription="Print Job Card Label"
                                                            className="h-6 w-6 text-teal-700 hover:bg-teal-50"
                                                            onClick={() => handlePrintJcLabel(item.idx)}
                                                        />
                                                    )}
                                                    <Button
                                                        kind="ghost"
                                                        size="sm"
                                                        hasIconOnly
                                                        renderIcon={TrashCan}
                                                        iconDescription="Remove item"
                                                        className="h-6 w-6 text-destructive opacity-0 group-hover:opacity-100 transition-opacity"
                                                        onClick={() => handleRemoveItem(item.id)}
                                                    />
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </div>

                    {error && (
                        <div className="px-4 py-2 bg-destructive/10 border-t border-destructive/20 flex items-center gap-2">
                            <WarningFilled size={12} className="text-destructive" />
                            <span className="text-[10px] font-bold text-destructive uppercase tracking-tight">{error}</span>
                        </div>
                    )}

                </div>
        </ProcessScreen>
    )
}
