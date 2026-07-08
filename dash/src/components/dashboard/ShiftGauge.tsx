import { Tile, Stack } from '@carbon/react'
import { GaugeChart } from '@carbon/charts-react'
import { GaugeTypes, Statuses } from '@carbon/charts'

export interface ShiftGaugeProps {
    actual: number
    target: number
    theme: 'white' | 'g100'
}

export function ShiftGauge({ actual, target, theme }: ShiftGaugeProps) {
    const percentage = target > 0 ? Math.min(100, Math.round((actual / target) * 100)) : 0
    const status = percentage >= 100 ? Statuses.SUCCESS : percentage >= 50 ? Statuses.INFO : Statuses.WARNING

    return (
        <Tile className="spp-panel">
            <div className="spp-panel-header">
                <h3 className="spp-panel-header__title">Shift progress</h3>
            </div>
            <div className="spp-panel-body spp-chart-body">
                <Stack gap={2}>
                    <GaugeChart
                        data={[{ group: 'value', value: percentage }]}
                        options={{
                            theme,
                            height: '200px',
                            gauge: {
                                type: GaugeTypes.SEMI,
                                status,
                                showPercentageSymbol: true,
                                arcWidth: 16,
                            },
                            toolbar: { enabled: false },
                        }}
                    />
                    <div className="spp-row spp-row--between">
                        <span className="spp-kv__label">Actual batches</span>
                        <span className="spp-kv__value">{actual}</span>
                    </div>
                    <div className="spp-row spp-row--between">
                        <span className="spp-kv__label">Daily target</span>
                        <span className="spp-kv__value">{target}</span>
                    </div>
                </Stack>
            </div>
        </Tile>
    )
}
