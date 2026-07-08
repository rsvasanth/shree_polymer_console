import { useState, useEffect } from 'react'
import { Stack, Tag, Tile } from '@carbon/react'
import { Construction, Scale, Timer, Checkmark, CutOut } from '@carbon/icons-react'
import { format } from 'date-fns'
import { ProcessScreen } from '@/components/shared/ProcessScreen'
import type { ProcessComponentProps } from '../../lib/processRegistry'

export function DeflashingEntry({ onCancel }: ProcessComponentProps) {
    const [now, setNow] = useState<Date>(new Date())
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 60_000)
        return () => clearInterval(timer)
    }, [])

    return (
        <ProcessScreen
            icon={CutOut}
            title="Deflashing Workflow"
            subtitle="Flash Removal — Finishing Stage"
            date={format(now, 'yyyy-MM-dd')}
            time={format(now, 'HH:mm')}
            onCancel={onCancel}
            bodyScrollable
        >
            <div className="spp-empty-state">
                <Stack gap={6}>
                    <Tag type="blue">Under Construction</Tag>

                    <Tile className="spp-panel">
                        <div className="spp-panel-header">
                            <h3 className="spp-panel-header__title">Deflashing Ops Pending</h3>
                        </div>
                        <div className="spp-panel-body spp-panel-body--scroll">
                            <Stack gap={4}>
                                <div className="spp-row">
                                    <Construction size={48} />
                                </div>
                                <p className="spp-text-secondary">
                                    This module orchestrates finished part flash removal. Design is mapped to legacy{' '}
                                    <strong>receive_deflashing_entry</strong>.
                                </p>
                            </Stack>
                        </div>
                    </Tile>

                    <div className="spp-field-row">
                        <Tile>
                            <Stack gap={2}>
                                <span className="spp-kv__label">Entry Reference</span>
                                <span className="spp-kv__value">Deflash Despatch No. (DD)</span>
                            </Stack>
                        </Tile>
                        <Tile>
                            <Stack gap={2}>
                                <span className="spp-kv__label">Inventory Sync</span>
                                <span className="spp-kv__value">Multi-Lot Receipt Scan</span>
                            </Stack>
                        </Tile>
                        <Tile>
                            <Stack gap={2}>
                                <span className="spp-kv__label">Reporting</span>
                                <span className="spp-kv__value">Total Lots / Product Kg's</span>
                            </Stack>
                        </Tile>
                        <Tile>
                            <Stack gap={2}>
                                <span className="spp-kv__label">Storage</span>
                                <span className="spp-kv__value">U1 Receiving Warehouse</span>
                            </Stack>
                        </Tile>
                    </div>

                    <div className="spp-row">
                        <Tag type="gray" renderIcon={Scale}>Yield Logic</Tag>
                        <Tag type="gray" renderIcon={Timer}>Worker Timer</Tag>
                        <Tag type="gray" renderIcon={Checkmark}>Receipt Lock</Tag>
                    </div>
                </Stack>
            </div>
        </ProcessScreen>
    )
}
