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
    TableContainer,
    Stack,
    Select,
    SelectItem,
    InlineLoading,
    Tile,
    Layer,
} from '@carbon/react'
import {
    Add,
    TrashCan,
    Tools,
    Information,
    Edit,
    Play,
    Printer,
    InProgress,
    CheckmarkFilled,
} from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { useProcessTemplate } from '@/hooks/useProcessTemplate'
import { useUserInfo } from '@/hooks/useUserInfo'
import { comboBoxContainsFilter } from '@/lib/utils'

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
            <div className="spp-empty-state">
                <InlineLoading description="Loading template…" />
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
                bodyScrollable
                primaryAction={{
                    label: 'New Plan',
                    onClick: handleCreateNew,
                    icon: Add,
                }}
            >
                <Stack gap={5}>
                    {/* Filter bar */}
                    <Tile>
                        <Layer>
                        <div className="spp-field-row">
                            <TextInput
                                id="wp-search"
                                labelText="Search plans"
                                placeholder="Search ref, supervisor, ID…"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                            <Select
                                id="wp-status-filter"
                                labelText="Status"
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                            >
                                <SelectItem value="all" text="All statuses" />
                                <SelectItem value="draft" text="Draft" />
                                <SelectItem value="submitted" text="Submitted / Syncing" />
                                <SelectItem value="completed" text="Completed (Synced)" />
                            </Select>
                            <Select
                                id="wp-shift-filter"
                                labelText="Shift"
                                value={shiftFilter}
                                onChange={(e) => setShiftFilter(e.target.value)}
                            >
                                <SelectItem value="all" text="All shifts" />
                                <SelectItem value="X" text="Shift A (X)" />
                                <SelectItem value="Y" text="Shift B (Y)" />
                                <SelectItem value="Z" text="Shift C (Z)" />
                            </Select>
                            <TextInput
                                id="wp-date-filter"
                                labelText="Date"
                                type="date"
                                value={dateFilter}
                                onChange={(e) => setDateFilter(e.target.value)}
                            />
                        </div>
                        </Layer>
                        {(searchQuery || statusFilter !== 'all' || shiftFilter !== 'all' || dateFilter) && (
                            <div className="spp-actions-end">
                                <Button
                                    kind="ghost"
                                    size="sm"
                                    onClick={() => {
                                        setSearchQuery('')
                                        setStatusFilter('all')
                                        setShiftFilter('all')
                                        setDateFilter('')
                                    }}
                                >
                                    Reset filters
                                </Button>
                            </div>
                        )}
                    </Tile>

                    {/* Plans table */}
                    <TableContainer>
                        <Table size="sm">
                            <TableHead>
                                <TableRow>
                                    <TableHeader>Date</TableHeader>
                                    <TableHeader>Shift</TableHeader>
                                    <TableHeader>Supervisor</TableHeader>
                                    <TableHeader>Reference ID</TableHeader>
                                    <TableHeader>Status</TableHeader>
                                    <TableHeader className="spp-col-fit">Actions</TableHeader>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {drafts.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={6}>
                                            <div className="spp-empty-state">
                                                <p className="spp-text-secondary">No plans found. Click &ldquo;New Plan&rdquo; to get started.</p>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    drafts.map((draft: any) => (
                                        <TableRow key={draft.name}>
                                            <TableCell>{draft.date}</TableCell>
                                            <TableCell><Tag type="gray" size="sm">{draft.shift_series}</Tag></TableCell>
                                            <TableCell>{draft.supervisor_name}</TableCell>
                                            <TableCell>{draft.reference_id}</TableCell>
                                            <TableCell>
                                                {draft.docstatus === 0 ? (
                                                    <Tag type="gray" size="sm">Draft</Tag>
                                                ) : draft.job_card_wo === 1 ? (
                                                    <Tag type="green" size="sm">Completed</Tag>
                                                ) : (
                                                    <Tag type="warm-gray" size="sm">Submitted / Pending WO</Tag>
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                <div className="spp-row">
                                                    <Button
                                                        kind="ghost"
                                                        size="sm"
                                                        onClick={() => handleEditPlan(draft.name)}
                                                        renderIcon={draft.docstatus === 0 ? Edit : Information}
                                                    >
                                                        {draft.docstatus === 0 ? 'Edit' : 'View'}
                                                    </Button>

                                                    {draft.job_card_wo !== 1 && (
                                                        <Button
                                                            size="sm"
                                                            kind="primary"
                                                            onClick={() => handleSubmitWorkOrder(draft.name)}
                                                            renderIcon={isSubmitting ? InProgress : Play}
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
                                                            disabled={isSubmitting}
                                                        >
                                                            Cancel Plan
                                                        </Button>
                                                    )}

                                                    {draft.job_card_wo === 1 && (
                                                        <Button kind="ghost" size="sm" renderIcon={CheckmarkFilled}>
                                                            Synced
                                                        </Button>
                                                    )}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </TableContainer>
                </Stack>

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
                    <Stack gap={4}>
                        <p className="spp-text-secondary">
                            Plan <strong>{submissionResult?.reference_id}</strong> saved and submitted locally.
                        </p>
                        <h4 className="spp-section-title">Sync targets</h4>
                        {submissionResult?.orchestration?.map((r: any) => (
                            <div key={r.target} className="spp-row spp-row--between">
                                <div>
                                    <span className="spp-kv__value">{r.target} System</span>
                                    {r.log && <span className="spp-text-secondary"> · Log: {r.log}</span>}
                                </div>
                                {r.status === 'Success' ? (
                                    <Tag type="green" size="sm">Synced</Tag>
                                ) : (
                                    <Tag type="red" size="sm">Failed</Tag>
                                )}
                            </div>
                        ))}
                    </Stack>
                </Modal>
            </ProcessScreen>
        )
    }

    return (
        <ProcessScreen
            icon={Tools}
            title={editingPlanName ? 'Edit Plan' : 'New Plan'}
            subtitle={referenceId}
            bodyScrollable
            date={date}
            onDateChange={setDate}
            canEditDateTime={true}
            headerExtra={(
                <>
                    <ComboBox
                        id="wp-shift"
                        titleText="Shift"
                        placeholder="Shift…"
                        items={shiftOptions}
                        itemToString={(item: any) => item?.label || ''}
                        selectedItem={shiftOptions.find((o: any) => o.value === selectedShift) || null}
                        onChange={({ selectedItem }: any) => {
                            if (selectedItem) setSelectedShift(selectedItem.value)
                        }}
                        shouldFilterItem={comboBoxContainsFilter}
                        size="sm"
                    />
                    <ComboBox
                        id="wp-supervisor"
                        titleText="Supervisor"
                        placeholder="Supervisor…"
                        items={supervisorOptions}
                        itemToString={(item: any) => item?.label || ''}
                        selectedItem={supervisorOptions.find((o: any) => o.value === supervisor) || null}
                        onChange={({ selectedItem }: any) => {
                            if (selectedItem) setSupervisor(selectedItem.value)
                        }}
                        shouldFilterItem={comboBoxContainsFilter}
                        size="sm"
                    />
                    <Toggle
                        id="wp-addon"
                        labelText="Add-on"
                        toggled={isAddOn}
                        onToggle={setIsAddOn}
                        size="sm"
                    />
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
            <Stack gap={5}>
                {/* Row editor */}
                <Tile className="spp-panel">
                    <div className="spp-panel-header">
                        <h3 className="spp-panel-header__title">Add item to plan</h3>
                    </div>
                    <div className="spp-panel-body spp-panel-body--scroll">
                        <Stack gap={4}>
                            <Layer>
                                <div className="spp-field-row">
                                    <ComboBox
                                        id="wp-item"
                                        titleText="Item"
                                        placeholder="Search items…"
                                        items={itemOptions}
                                        itemToString={(item: any) => item?.label || ''}
                                        selectedItem={itemOptions.find((o: any) => o.value === editingItem) || null}
                                        onChange={({ selectedItem }: any) => {
                                            setEditingItem(selectedItem?.value || '')
                                        }}
                                        shouldFilterItem={comboBoxContainsFilter}
                                        size="lg"
                                    />
                                    <ComboBox
                                        id="wp-workstation"
                                        titleText="Workstation"
                                        placeholder="Select station…"
                                        items={workstationOptions}
                                        itemToString={(item: any) => item?.label || ''}
                                        selectedItem={workstationOptions.find((o: any) => o.value === editingWorkstation) || null}
                                        onChange={({ selectedItem }: any) => {
                                            setEditingWorkstation(selectedItem?.value || '')
                                        }}
                                        shouldFilterItem={comboBoxContainsFilter}
                                        size="lg"
                                    />
                                    <div>
                                        <ComboBox
                                            id="wp-mould"
                                            titleText="Mould"
                                            placeholder={editingItem ? 'Select mould…' : 'Select item first…'}
                                            items={mouldOptions}
                                            itemToString={(item: any) => item?.label || ''}
                                            selectedItem={mouldOptions.find((o: any) => o.value === editingMould) || null}
                                            onChange={({ selectedItem }: any) => {
                                                setEditingMould(selectedItem?.value || '')
                                            }}
                                            shouldFilterItem={comboBoxContainsFilter}
                                            disabled={!editingItem}
                                            size="lg"
                                        />
                                        {editingItem && normalizedMoulds.length === 0 && (
                                            <p className="spp-text-secondary">No moulds configured for this item. Add a Product Mould Definition first.</p>
                                        )}
                                    </div>
                                    <div>
                                        <TextInput
                                            id="wp-planned-qty"
                                            labelText="Planned qty"
                                            type="number"
                                            size="lg"
                                            value={editingQty}
                                            onChange={(e) => setEditingQty(parseFloat(e.target.value) || 0)}
                                            placeholder="Qty…"
                                        />
                                        {qtyMetadata && qtyMetadata.target_qty !== undefined && (
                                            <p className="spp-text-secondary">
                                                Calculated ({qtyMetadata.target_qty} × {qtyMetadata.multiplier})
                                            </p>
                                        )}
                                    </div>
                                </div>
                            </Layer>
                            <div className="spp-actions-end">
                                <Button kind="primary" size="sm" onClick={handleAddItem} renderIcon={Add}>
                                    Add row
                                </Button>
                            </div>
                        </Stack>
                    </div>
                </Tile>

                {error && (
                    <InlineNotification
                        kind="error"
                        lowContrast
                        hideCloseButton
                        title="Cannot continue"
                        subtitle={error}
                    />
                )}

                {/* Plan items table */}
                <TableContainer
                    title={
                        <span className="spp-row">
                            Plan items
                            <Tag type="blue" size="sm">{planItems.length}</Tag>
                        </span>
                    }
                >
                    <div className="spp-scroll">
                        <Table size="sm">
                            <TableHead>
                                <TableRow>
                                    <TableHeader>Item</TableHeader>
                                    <TableHeader>Workstation</TableHeader>
                                    <TableHeader>BOM</TableHeader>
                                    <TableHeader>Mould</TableHeader>
                                    <TableHeader>Lot number</TableHeader>
                                    <TableHeader>Job card</TableHeader>
                                    <TableHeader>Planned qty</TableHeader>
                                    <TableHeader className="spp-col-fit" aria-label="Row actions" />
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {planItems.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={8}>
                                            <div className="spp-empty-state">
                                                <p className="spp-text-secondary">No items added to the plan yet</p>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    planItems.map((item) => (
                                        <TableRow key={item.id}>
                                            <TableCell>
                                                <div>
                                                    <div>{item.item_name}</div>
                                                    <div className="spp-text-secondary">{item.item}</div>
                                                </div>
                                            </TableCell>
                                            <TableCell>{item.workstation_name || item.work_station}</TableCell>
                                            <TableCell>
                                                <Tag type="gray" size="sm">{item.bom || 'No BOM'}</Tag>
                                            </TableCell>
                                            <TableCell>{item.mould_name || item.mould}</TableCell>
                                            <TableCell>
                                                {item.lot_number ? (
                                                    <Tag type="purple" size="sm">{item.lot_number}</Tag>
                                                ) : (
                                                    <span className="spp-text-secondary">Generated on submit</span>
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                {item.job_card ? (
                                                    <Tag type="teal" size="sm">{item.job_card}</Tag>
                                                ) : (
                                                    <span className="spp-text-secondary">—</span>
                                                )}
                                            </TableCell>
                                            <TableCell>{item.planned_qty || 0}</TableCell>
                                            <TableCell>
                                                <div className="spp-row">
                                                    {item.job_card && (
                                                        <Button
                                                            kind="ghost"
                                                            size="sm"
                                                            hasIconOnly
                                                            renderIcon={Printer}
                                                            iconDescription="Print Job Card Label"
                                                            onClick={() => handlePrintJcLabel(item.idx)}
                                                        />
                                                    )}
                                                    <Button
                                                        kind="ghost"
                                                        size="sm"
                                                        hasIconOnly
                                                        renderIcon={TrashCan}
                                                        iconDescription="Remove item"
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
                </TableContainer>
            </Stack>
        </ProcessScreen>
    )
}
