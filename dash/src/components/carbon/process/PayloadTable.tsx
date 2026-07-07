import type { ReactNode } from 'react'
import {
    Table,
    TableHead,
    TableRow,
    TableHeader,
    TableBody,
    TableCell,
    TableContainer,
    Button,
    Tag,
} from '@carbon/react'
import { TrashCan } from '@carbon/icons-react'

/**
 * Draft-payload table for process screens: accumulated scan rows waiting to
 * be committed. Pure Carbon DataTable chrome — title + row-count tag +
 * running total in the container header, ghost icon button per row to
 * remove it, and a quiet empty state.
 */

export interface PayloadColumn {
    key: string
    header: string
}

export interface PayloadRow {
    id: string
    cells: Record<string, ReactNode>
}

export interface PayloadTableProps {
    title: string
    /** Running total / summary shown as the container description. */
    meta?: string
    columns: PayloadColumn[]
    rows: PayloadRow[]
    onRemove?: (id: string) => void
    removeLabel?: string
    emptyTitle: string
    emptyDescription?: string
}

export function PayloadTable({
    title,
    meta,
    columns,
    rows,
    onRemove,
    removeLabel = 'Remove row',
    emptyTitle,
    emptyDescription,
}: PayloadTableProps) {
    return (
        <TableContainer
            title={
                <span className="spp-row">
                    {title}
                    <Tag type="blue" size="sm">
                        {rows.length}
                    </Tag>
                </span>
            }
            description={meta}
            className="spp-fill-column"
        >
            <div className="spp-scroll">
                {rows.length === 0 ? (
                    <div className="spp-empty-state">
                        <h4 className="spp-section-title">{emptyTitle}</h4>
                        {emptyDescription && (
                            <p className="spp-text-secondary">{emptyDescription}</p>
                        )}
                    </div>
                ) : (
                    <Table size="md">
                        <TableHead>
                            <TableRow>
                                {columns.map((col) => (
                                    <TableHeader key={col.key}>{col.header}</TableHeader>
                                ))}
                                {onRemove && <TableHeader aria-label="Row actions" />}
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {rows.map((row) => (
                                <TableRow key={row.id}>
                                    {columns.map((col) => (
                                        <TableCell key={col.key}>{row.cells[col.key]}</TableCell>
                                    ))}
                                    {onRemove && (
                                        <TableCell>
                                            <Button
                                                kind="ghost"
                                                size="sm"
                                                hasIconOnly
                                                renderIcon={TrashCan}
                                                iconDescription={removeLabel}
                                                onClick={() => onRemove(row.id)}
                                            />
                                        </TableCell>
                                    )}
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </div>
        </TableContainer>
    )
}
