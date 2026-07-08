import { Tile, Tag, Stack } from '@carbon/react'
import { LocationSupplier, ArrowRight } from '@carbon/icons-react'

export interface DeflashVendorPanelProps {
    vendorCode: string
    vendorName?: string
    fromLabel: string
    toLabel: string
}

/**
 * Console Deflashing Vendor.vendor_name carries a legacy "CODE: Name"
 * convention (e.g. "DF492: M Kala") — the code is already shown in its own
 * Tag above, so repeating it inside the name reads as a duplicate. Strips
 * a leading "<code>:" prefix (any whitespace after the colon) when present;
 * leaves the name untouched otherwise.
 */
export function stripRedundantCodePrefix(vendorName: string, vendorCode: string): string {
    const escapedCode = vendorCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const prefix = new RegExp(`^${escapedCode}:\\s*`, 'i')
    return vendorName.replace(prefix, '').trim() || vendorName
}

/**
 * Shared "Deflashing vendor" identity panel for Deflash Dispatch and
 * Deflash Receiving — both screens move a lot between Unit-2 Store and a
 * deflashing vendor, just in opposite directions, so they share this one
 * component rather than each hand-rolling their own vendor display.
 */
export function DeflashVendorPanel({ vendorCode, vendorName, fromLabel, toLabel }: DeflashVendorPanelProps) {
    const displayName = vendorName ? stripRedundantCodePrefix(vendorName, vendorCode) : undefined

    return (
        <Tile className="spp-panel">
            <div className="spp-panel-header">
                <h3 className="spp-panel-header__title">
                    <LocationSupplier size={16} /> Deflashing vendor
                </h3>
            </div>
            <div className="spp-panel-body">
                <Stack gap={4}>
                    <div className="spp-row spp-row--between">
                        <span className="spp-kv__label">Vendor</span>
                        <Tag type="blue">{vendorCode}</Tag>
                    </div>
                    {displayName && (
                        <div className="spp-kv">
                            <span className="spp-kv__label">Name</span>
                            <span className="spp-kv__value">{displayName}</span>
                        </div>
                    )}
                    <div className="spp-row spp-row--between">
                        <span className="spp-kv__label">Route</span>
                        <span className="spp-kv__value spp-row">
                            {fromLabel} <ArrowRight size={14} /> {toLabel}
                        </span>
                    </div>
                </Stack>
            </div>
        </Tile>
    )
}
