import type { ReactNode } from 'react'
import {
    Table,
    TableHead,
    TableRow,
    TableHeader,
    TableBody,
    TableCell,
    Tile,
    Button,
    Tag,
} from '@carbon/react'
import { TrashCan } from '@carbon/icons-react'

/**
 * Draft-payload table for process screens: accumulated scan rows waiting to
 * be committed. Shares the spp-panel header/body chrome with every other
 * process-screen panel (layer-02 title bar + row-count tag + running
 * total), ghost icon button per row to remove it, and a quiet empty state.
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
        <Tile className="spp-panel spp-panel--flex">
            <div className="spp-panel-header">
                <div>
                    <h3 className="spp-panel-header__title spp-row">
                        <span>{title}</span>
                        <Tag type="blue" size="sm">
                            {rows.length}
                        </Tag>
                    </h3>
                    {meta && <p className="spp-panel-header__meta">{meta}</p>}
                </div>
            </div>
            <div className="spp-panel-body spp-panel-body--scroll">
                {rows.length === 0 ? (
                    <div className="spp-empty-state">
                        <h4 className="spp-section-title">{emptyTitle}</h4>
                        {emptyDescription && (
                            <p className="spp-text-secondary">{emptyDescription}</p>
                        )}
                    </div>
                ) : (
                    <Table size="lg">
                        <TableHead>
                            <TableRow>
                                {columns.map((col) => (
                                    <TableHeader key={col.key}>{col.header}</TableHeader>
                                ))}
                                {onRemove && <TableHeader className="spp-col-fit" aria-label="Row actions" />}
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
        </Tile>
    )
}
