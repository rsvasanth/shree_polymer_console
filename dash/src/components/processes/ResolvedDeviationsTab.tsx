import { useState, useEffect, useCallback } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import {
    Button,
    Tag,
    InlineNotification,
    InlineLoading,
    Modal,
    TextInput,
    TextArea,
    Dropdown,
    DatePicker,
    DatePickerInput,
    OverflowMenu,
    OverflowMenuItem,
    Table,
    TableHead,
    TableRow,
    TableHeader,
    TableBody,
    TableCell,
} from '@carbon/react'
import { Renew, Locked } from '@carbon/icons-react'
import { format } from 'date-fns'

// ─── Types ──────────────────────────────────────────────────────────────────

interface ResolvedDeviation {
    name: string
    item_code: string
    batch_no: string
    spp_batch_no: string
    qty: number
    status: string
    deviation_reason: string
    quality_approver: string
    submitted_by: string
    posting_date: string
    posting_time: string
    ops_sync_status: string
    legacy_sync_status: string
    ops_reference: string
    locked: number | boolean
}

// The verdict is stored as `status`; these map it to operator-facing language.
const VERDICTS = ['Accepted', 'Rejected', 'Rework']
const verdictTag = (s: string) => (s === 'Accepted' ? 'green' : s === 'Rejected' ? 'red' : 'purple')
const verdictLabel = (s: string) =>
    s === 'Accepted' ? 'Release' : s === 'Rejected' ? 'Scrap' : s === 'Rework' ? 'Rework' : (s || '—')

const fmtDate = (d?: Date) => (d ? format(d, 'yyyy-MM-dd') : '')

// ─── Component ──────────────────────────────────────────────────────────────

/**
 * Supervisor audit tab: resolved Compound Deviations over a period, with
 * guarded CRUD. A deviation whose Ops leg has synced (stock moved) is `locked`
 * and shows no actions — the backend refuses edits/voids on it. Changing the
 * verdict or voiding requires a reason, captured in the modals below.
 */
export function ResolvedDeviationsTab() {
    const { call: getResolved } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.get_resolved_compound_deviations'
    )
    const { call: updateDeviation } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.update_compound_deviation'
    )
    const { call: deleteDeviation } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.delete_compound_deviation'
    )

    const [rows, setRows] = useState<ResolvedDeviation[]>([])
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')

    // Filters
    const [fromDate, setFromDate] = useState('')
    const [toDate, setToDate] = useState('')
    const [resolver, setResolver] = useState('')
    const [verdict, setVerdict] = useState('')

    // Edit modal
    const [editRow, setEditRow] = useState<ResolvedDeviation | null>(null)
    const [editReason, setEditReason] = useState('')
    const [editVerdict, setEditVerdict] = useState('')
    const [editChangeReason, setEditChangeReason] = useState('')
    const [saving, setSaving] = useState(false)

    // Void modal
    const [voidRow, setVoidRow] = useState<ResolvedDeviation | null>(null)
    const [voidReason, setVoidReason] = useState('')

    const load = useCallback(async () => {
        setLoading(true)
        setError('')
        try {
            const res = await getResolved({
                from_date: fromDate || undefined,
                to_date: toDate || undefined,
                resolver: resolver || undefined,
                verdict: verdict || undefined,
            })
            const r = res?.message || res
            if (r?.status === 'Success') setRows(r.data || [])
            else setError(r?.message || 'Failed to load resolved deviations')
        } catch (e: any) {
            setError(e.message || String(e))
        } finally {
            setLoading(false)
        }
    }, [fromDate, toDate, resolver, verdict])

    useEffect(() => {
        load()
        // Initial load only; subsequent loads are user-driven via Apply.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const openEdit = (row: ResolvedDeviation) => {
        setEditRow(row)
        setEditReason(row.deviation_reason || '')
        setEditVerdict(row.status)
        setEditChangeReason('')
        setError('')
    }

    const verdictChanged = !!editRow && editVerdict !== editRow.status

    const saveEdit = async () => {
        if (!editRow) return
        setSaving(true)
        setError('')
        try {
            const res = await updateDeviation({
                name: editRow.name,
                deviation_reason: editReason,
                new_status: verdictChanged ? editVerdict : undefined,
                reason: editChangeReason,
            })
            const r = res?.message || res
            if (r?.status === 'Success') {
                setEditRow(null)
                await load()
            } else {
                setError(r?.message || 'Update failed')
            }
        } catch (e: any) {
            setError(e.message || String(e))
        } finally {
            setSaving(false)
        }
    }

    const doVoid = async () => {
        if (!voidRow) return
        setSaving(true)
        setError('')
        try {
            const res = await deleteDeviation({ name: voidRow.name, reason: voidReason })
            const r = res?.message || res
            if (r?.status === 'Success') {
                setVoidRow(null)
                setVoidReason('')
                await load()
            } else {
                setError(r?.message || 'Void failed')
            }
        } catch (e: any) {
            setError(e.message || String(e))
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className="spp-panel-body spp-panel-body--scroll">
            {/* Filters */}
            <div className="spp-row" style={{ gap: '1rem', alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: '1rem' }}>
                <DatePicker datePickerType="single" onChange={(d: Date[]) => setFromDate(fmtDate(d[0]))}>
                    <DatePickerInput id="dev-from" labelText="From" placeholder="yyyy-mm-dd" size="md" />
                </DatePicker>
                <DatePicker datePickerType="single" onChange={(d: Date[]) => setToDate(fmtDate(d[0]))}>
                    <DatePickerInput id="dev-to" labelText="To" placeholder="yyyy-mm-dd" size="md" />
                </DatePicker>
                <TextInput
                    id="dev-resolver"
                    labelText="Resolved by"
                    size="md"
                    value={resolver}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setResolver(e.target.value)}
                    placeholder="Console User"
                />
                <Dropdown
                    id="dev-verdict"
                    size="md"
                    titleText="Verdict"
                    label="Any"
                    items={['', ...VERDICTS]}
                    itemToString={(i: string) => (i ? verdictLabel(i) : 'Any')}
                    selectedItem={verdict}
                    onChange={({ selectedItem }: any) => setVerdict(selectedItem || '')}
                />
                <Button size="md" onClick={load} renderIcon={Renew}>Apply</Button>
            </div>

            {error && (
                <InlineNotification
                    kind="error"
                    lowContrast
                    title="Error"
                    subtitle={error}
                    onCloseButtonClick={() => setError('')}
                />
            )}

            {loading ? (
                <InlineLoading description="Loading resolved deviations..." />
            ) : (
                <Table size="sm" useZebraStyles>
                    <TableHead>
                        <TableRow>
                            <TableHeader>Date</TableHeader>
                            <TableHeader>Batch</TableHeader>
                            <TableHeader>Compound</TableHeader>
                            <TableHeader>Qty</TableHeader>
                            <TableHeader>Verdict</TableHeader>
                            <TableHeader>Justification</TableHeader>
                            <TableHeader>Resolved by</TableHeader>
                            <TableHeader>Sync</TableHeader>
                            <TableHeader aria-label="Actions" />
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {rows.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={9}>No resolved deviations for these filters.</TableCell>
                            </TableRow>
                        ) : (
                            rows.map((row) => (
                                <TableRow key={row.name}>
                                    <TableCell>{row.posting_date}</TableCell>
                                    <TableCell>{row.batch_no}</TableCell>
                                    <TableCell>{row.item_code}</TableCell>
                                    <TableCell>{row.qty} Kg</TableCell>
                                    <TableCell>
                                        <Tag type={verdictTag(row.status)} size="sm">{verdictLabel(row.status)}</Tag>
                                    </TableCell>
                                    <TableCell>{row.deviation_reason}</TableCell>
                                    <TableCell>{row.submitted_by}</TableCell>
                                    <TableCell>
                                        {row.locked ? (
                                            <Tag type="cool-gray" size="sm"><Locked size={12} /> Synced</Tag>
                                        ) : (
                                            <Tag type="teal" size="sm">{row.ops_sync_status || 'Pending'}</Tag>
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        {row.locked ? (
                                            <span className="spp-text-secondary">Locked</span>
                                        ) : (
                                            <OverflowMenu aria-label="Actions" size="sm" flipped>
                                                <OverflowMenuItem itemText="Edit" onClick={() => openEdit(row)} />
                                                <OverflowMenuItem
                                                    itemText="Void"
                                                    isDelete
                                                    onClick={() => { setVoidRow(row); setVoidReason('') }}
                                                />
                                            </OverflowMenu>
                                        )}
                                    </TableCell>
                                </TableRow>
                            ))
                        )}
                    </TableBody>
                </Table>
            )}

            {/* Edit modal */}
            <Modal
                open={!!editRow}
                modalHeading={`Edit deviation ${editRow?.batch_no || ''}`}
                primaryButtonText={saving ? 'Saving…' : 'Save'}
                secondaryButtonText="Cancel"
                primaryButtonDisabled={saving || (verdictChanged && !editChangeReason.trim())}
                onRequestClose={() => setEditRow(null)}
                onRequestSubmit={saveEdit}
            >
                <TextArea
                    id="edit-just"
                    labelText="Justification"
                    value={editReason}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setEditReason(e.target.value)}
                    rows={3}
                />
                <div style={{ marginTop: '1rem' }}>
                    <Dropdown
                        id="edit-verdict"
                        titleText="Verdict"
                        label="Verdict"
                        items={VERDICTS}
                        itemToString={verdictLabel}
                        selectedItem={editVerdict}
                        onChange={({ selectedItem }: any) => setEditVerdict(selectedItem)}
                    />
                </div>
                {verdictChanged && (
                    <div style={{ marginTop: '1rem' }}>
                        <TextInput
                            id="edit-change-reason"
                            labelText="Reason for changing the verdict (required)"
                            value={editChangeReason}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditChangeReason(e.target.value)}
                        />
                    </div>
                )}
            </Modal>

            {/* Void modal */}
            <Modal
                danger
                open={!!voidRow}
                modalHeading={`Void deviation ${voidRow?.batch_no || ''}`}
                primaryButtonText={saving ? 'Voiding…' : 'Void'}
                secondaryButtonText="Cancel"
                primaryButtonDisabled={saving || !voidReason.trim()}
                onRequestClose={() => setVoidRow(null)}
                onRequestSubmit={doVoid}
            >
                <p>This cancels the deviation resolution and is recorded in the audit trail.</p>
                <div style={{ marginTop: '1rem' }}>
                    <TextInput
                        id="void-reason"
                        labelText="Reason (required)"
                        value={voidReason}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setVoidReason(e.target.value)}
                    />
                </div>
            </Modal>
        </div>
    )
}
