import { Tile } from '@carbon/react'
import { DonutChart } from '@carbon/charts-react'
import type { DonutSlice } from '@/hooks/useDashboardMetrics'
import { CHART_COLORS } from './chartColors'

export interface SyncStatusDonutProps {
    data: DonutSlice[]
    theme: 'white' | 'g100'
}

export function SyncStatusDonut({ data, theme }: SyncStatusDonutProps) {
    const total = data.reduce((sum, slice) => sum + slice.value, 0)

    return (
        <Tile className="spp-panel">
            <div className="spp-panel-header">
                <h3 className="spp-panel-header__title">Sync status — today</h3>
            </div>
            <div className="spp-panel-body spp-chart-body">
                {total === 0 ? (
                    <div className="spp-empty-state">
                        <p className="spp-text-secondary">No submissions yet today.</p>
                    </div>
                ) : (
                    <DonutChart
                        data={data}
                        options={{
                            theme,
                            height: '240px',
                            resizable: true,
                            color: {
                                scale: {
                                    Success: CHART_COLORS.success,
                                    Failed: CHART_COLORS.error,
                                    Pending: CHART_COLORS.warning,
                                },
                            },
                            donut: {
                                center: { label: 'Submissions' },
                                alignment: 'center',
                            },
                            toolbar: { enabled: false },
                        }}
                    />
                )}
            </div>
        </Tile>
    )
}
