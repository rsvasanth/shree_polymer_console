import { Tile } from '@carbon/react'
import { SimpleBarChart } from '@carbon/charts-react'
import { ScaleTypes } from '@carbon/charts'
import type { ProcessBreakdownBar } from '@/hooks/useDashboardMetrics'
import { CHART_COLORS } from './chartColors'

export interface ProcessBreakdownChartProps {
    data: ProcessBreakdownBar[]
    theme: 'white' | 'g100'
}

export function ProcessBreakdownChart({ data, theme }: ProcessBreakdownChartProps) {
    return (
        <Tile className="spp-panel spp-panel--flex">
            <div className="spp-panel-header">
                <h3 className="spp-panel-header__title">Volume by process — today</h3>
                <p className="spp-panel-header__meta">Top {data.length} of active processes</p>
            </div>
            <div className="spp-panel-body spp-chart-body">
                {data.length === 0 ? (
                    <div className="spp-empty-state">
                        <p className="spp-text-secondary">No submissions yet today.</p>
                    </div>
                ) : (
                    <SimpleBarChart
                        data={data}
                        options={{
                            theme,
                            height: '280px',
                            color: { scale: { Production: CHART_COLORS.production, Quality: CHART_COLORS.quality } },
                            axes: {
                                left: { mapsTo: 'process', scaleType: ScaleTypes.LABELS },
                                bottom: { mapsTo: 'value', scaleType: ScaleTypes.LINEAR, title: 'Submissions' },
                            },
                            legend: { alignment: 'left' },
                            toolbar: { enabled: false },
                        }}
                    />
                )}
            </div>
        </Tile>
    )
}
