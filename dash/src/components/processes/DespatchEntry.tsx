import { Tag, Tile, Stack } from '@carbon/react'
import { DeliveryTruck, Construction, ListChecked, Time } from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

export function DespatchEntry({ onCancel }: ProcessComponentProps) {
    const today = format(new Date(), 'yyyy-MM-dd')
    const now = format(new Date(), 'HH:mm')

    return (
        <ProcessScreen
            icon={DeliveryTruck}
            title="Dispatch Core"
            subtitle="Logistics Gate — Unit 1 Transfer"
            date={today}
            time={now}
            onCancel={onCancel}
        >
            <div className="spp-empty-state">
                <Tile>
                    <Stack gap={5}>
                        <Construction size={48} />
                        <Tag type="blue">Logic Standby</Tag>
                    </Stack>
                </Tile>

                <Stack gap={5}>
                    <h3 className="spp-section-title">Dispatch Gate Pending</h3>
                    <p className="spp-text-secondary">
                        This module will manage the final transfer of goods to Unit 1. Design is mapped to legacy despatch_to_u1_entry.
                    </p>

                    <div className="spp-field-row">
                        <Tile>
                            <Stack gap={2}>
                                <span className="spp-text-secondary">Transport</span>
                                <span className="spp-kv__value">Vehicle No / Driver Scan</span>
                            </Stack>
                        </Tile>
                        <Tile>
                            <Stack gap={2}>
                                <span className="spp-text-secondary">Inventory Handover</span>
                                <span className="spp-kv__value">Multi-Lot Manifest Scan</span>
                            </Stack>
                        </Tile>
                        <Tile>
                            <Stack gap={2}>
                                <span className="spp-text-secondary">Verification</span>
                                <span className="spp-kv__value">Weight vs Count Check</span>
                            </Stack>
                        </Tile>
                        <Tile>
                            <Stack gap={2}>
                                <span className="spp-text-secondary">System Sync</span>
                                <span className="spp-kv__value">U1 Receipt Bridge Link</span>
                            </Stack>
                        </Tile>
                    </div>

                    <div className="spp-row">
                        <Tag type="gray">
                            <DeliveryTruck size={12} /> Route Tracking
                        </Tag>
                        <Tag type="gray">
                            <ListChecked size={12} /> Manifest Print
                        </Tag>
                        <Tag type="gray">
                            <Time size={12} /> Transfer Audit
                        </Tag>
                    </div>
                </Stack>
            </div>
        </ProcessScreen>
    )
}
