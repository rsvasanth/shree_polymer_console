import * as React from 'react'
import {
    Tag,
    Table,
    TableHead,
    TableRow,
    TableHeader,
    TableBody,
    TableCell,
    TableContainer,
    ProgressBar,
} from '@carbon/react'
import { Package } from '@carbon/icons-react'

interface BOMPanelProps {
    bomInfo: {
        bom: {
            name: string
            item: string
            item_name: string
        }
        bom_items: Array<{
            item_code: string
            item_name: string
            qty: number
            uom: string
            available_qty?: number
        }>
    } | null
    scannedItems: Array<{
        item_code: string
        qty: number
        batch_no?: string
    }>
}

export function BOMPanel({ bomInfo, scannedItems, children }: BOMPanelProps & { children?: React.ReactNode }) {
    if (!bomInfo) {
        return (
            <div className="spp-fill-column">
                <div className="spp-empty-state">
                    <Package size={32} aria-hidden="true" />
                    <p className="spp-section-title">BOM Requirements</p>
                    <p className="spp-text-secondary">Select a produced item</p>
                </div>
            </div>
        )
    }

    // Calculate total scanned qty for each item — business logic unchanged
    const scannedQtyMap = scannedItems.reduce((acc, item) => {
        acc[item.item_code] = (acc[item.item_code] || 0) + item.qty
        return acc
    }, {} as Record<string, number>)

    const completedCount = (bomInfo.bom_items || []).filter(
        item => (scannedQtyMap[item.item_code] || 0) > 0
    ).length
    const totalCount = (bomInfo.bom_items || []).length
    const allComplete = totalCount > 0 && completedCount === totalCount

    return (
        <div className="spp-fill-column">
            {children}

            <TableContainer
                title={
                    <span className="spp-row">
                        BOM Requirements
                        <Tag type="blue" size="sm">{bomInfo.bom?.name}</Tag>
                    </span>
                }
                description={bomInfo.bom?.item_name || bomInfo.bom?.item}
                className="spp-fill-column"
            >
                <div className="spp-scroll">
                    <Table size="sm">
                        <TableHead>
                            <TableRow>
                                <TableHeader>Item</TableHeader>
                                <TableHeader>Target</TableHeader>
                                <TableHeader>Scanned</TableHeader>
                                <TableHeader>Progress</TableHeader>
                                <TableHeader>Status</TableHeader>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {bomInfo.bom_items?.map((item) => {
                                const scannedQty = scannedQtyMap[item.item_code] || 0
                                const itemQty = item.qty || 0
                                const isComplete = scannedQty > 0
                                const progress = itemQty > 0 ? Math.min((scannedQty / itemQty) * 100, 100) : 0

                                return (
                                    <TableRow key={item.item_code}>
                                        <TableCell>
                                            <p className="spp-kv__value">{item.item_name || item.item_code}</p>
                                            <p className="spp-kv__label">{item.item_code}</p>
                                        </TableCell>
                                        <TableCell>
                                            {itemQty.toFixed(3)} {item.uom}
                                        </TableCell>
                                        <TableCell>
                                            {scannedQty.toFixed(3)}
                                        </TableCell>
                                        <TableCell>
                                            <ProgressBar
                                                value={progress}
                                                label={item.item_code}
                                                hideLabel
                                                size="sm"
                                            />
                                        </TableCell>
                                        <TableCell>
                                            {isComplete ? (
                                                <Tag type="green">Complete</Tag>
                                            ) : (
                                                <Tag type={item.available_qty && item.available_qty >= item.qty ? 'blue' : 'red'}>
                                                    Stock: {item.available_qty?.toFixed(2) || '0.00'}
                                                </Tag>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                )
                            })}
                        </TableBody>
                    </Table>
                </div>
            </TableContainer>

            <div className="spp-row spp-row--between">
                <span className="spp-section-title">Total Items</span>
                <Tag type={allComplete ? 'green' : 'gray'}>{completedCount} / {totalCount}</Tag>
            </div>
        </div>
    )
}
