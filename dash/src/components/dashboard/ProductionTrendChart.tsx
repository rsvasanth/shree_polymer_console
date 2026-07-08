import { Tile } from '@carbon/react'
import { LineChart } from '@carbon/charts-react'
import { ScaleTypes } from '@carbon/charts'
import type { TrendPoint } from '@/hooks/useDashboardMetrics'
import { CHART_COLORS } from './chartColors'

export interface ProductionTrendChartProps {
    data: TrendPoint[]
    theme: 'white' | 'g100'
}

export function ProductionTrendChart({ data, theme }: ProductionTrendChartProps) {
    return (
        <Tile className="spp-panel spp-panel--flex">
            <div className="spp-panel-header">
                <h3 className="spp-panel-header__title">Production volume — today</h3>
                <p className="spp-panel-header__meta">Console Transaction Log · hourly</p>
            </div>
            <div className="spp-panel-body spp-chart-body">
                <LineChart
                    data={data}
                    options={{
                        theme,
                        height: '280px',
                        color: { scale: { Production: CHART_COLORS.production, Quality: CHART_COLORS.quality } },
                        axes: {
                            bottom: { title: 'Hour', mapsTo: 'date', scaleType: ScaleTypes.TIME },
                            left: { title: 'Submissions', mapsTo: 'value', scaleType: ScaleTypes.LINEAR },
                        },
                        legend: { alignment: 'left' },
                        toolbar: { enabled: false },
                    }}
                />
            </div>
        </Tile>
    )
}
