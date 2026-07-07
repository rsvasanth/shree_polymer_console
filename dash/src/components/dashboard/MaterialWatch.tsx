import { useFrappeGetCall } from "frappe-react-sdk"
import { Warning } from "@carbon/icons-react"
import {
    Tile,
    Tag,
    Stack,
    InlineLoading,
    StructuredListWrapper,
    StructuredListBody,
    StructuredListRow,
    StructuredListCell,
} from "@carbon/react"

export function MaterialWatch() {
    const { data, isLoading } = useFrappeGetCall(
        'frappe.client.get_list',
        {
            doctype: 'Console Stock Cache',
            filters: JSON.stringify([['available_qty', '<', 10]]),
            fields: JSON.stringify(['item_code', 'item_name', 'available_qty', 'stock_uom']),
            limit: 5,
            order_by: 'available_qty asc'
        },
        'material-watch',
        { refreshInterval: 60000 }
    )

    const items = data?.message || []

    return (
        <Tile>
            <Stack gap={4}>
                <div className="spp-row">
                    <Warning size={16} />
                    <span className="spp-section-title">Material Watch</span>
                </div>

                {isLoading && !items.length ? (
                    <InlineLoading description="Checking inventory..." />
                ) : items.length === 0 ? (
                    <div className="spp-empty-state">
                        <span className="spp-text-secondary">Stock levels optimal</span>
                    </div>
                ) : (
                    <StructuredListWrapper>
                        <StructuredListBody>
                            {items.map((item: any) => (
                                <StructuredListRow key={item.item_code}>
                                    <StructuredListCell>
                                        <Stack gap={1}>
                                            <span className="spp-kv__value">
                                                {item.item_name || item.item_code}
                                            </span>
                                            <span className="spp-text-secondary">
                                                {item.item_code}
                                            </span>
                                        </Stack>
                                    </StructuredListCell>
                                    <StructuredListCell>
                                        <Tag type="red">
                                            {item.available_qty} {item.stock_uom}
                                        </Tag>
                                    </StructuredListCell>
                                </StructuredListRow>
                            ))}
                        </StructuredListBody>
                    </StructuredListWrapper>
                )}
            </Stack>
        </Tile>
    )
}
