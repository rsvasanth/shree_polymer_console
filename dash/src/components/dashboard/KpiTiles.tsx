import { Tile } from '@carbon/react'
import { Activity, Checkmark, Layers, WarningAlt } from '@carbon/icons-react'
import type { DashboardMetrics } from '@/hooks/useDashboardMetrics'

export interface KpiTilesProps {
    metrics: DashboardMetrics
}

export function KpiTiles({ metrics }: KpiTilesProps) {
    const { submissionsToday, successRate, batchesInCache, lowStockCount } = metrics

    return (
        <div className="spp-kpi-row">
            <Tile>
                <div className="spp-kv">
                    <Activity size={16} />
                    <span className="spp-kv__label">Submissions today</span>
                </div>
                <span className="spp-kpi-value">{submissionsToday}</span>
            </Tile>

            <Tile>
                <div className="spp-kv">
                    <Checkmark size={16} />
                    <span className="spp-kv__label">Sync success rate</span>
                </div>
                <span className="spp-kpi-value">
                    {successRate === null ? '—' : `${successRate.toFixed(1)}%`}
                </span>
            </Tile>

            <Tile>
                <div className="spp-kv">
                    <Layers size={16} />
                    <span className="spp-kv__label">Batches in cache</span>
                </div>
                <span className="spp-kpi-value">{batchesInCache}</span>
            </Tile>

            <Tile className={lowStockCount > 0 ? 'spp-kpi-tile--warning' : undefined}>
                <div className="spp-kv">
                    <WarningAlt size={16} />
                    <span className="spp-kv__label">Low-stock materials</span>
                </div>
                <span className="spp-kpi-value">{lowStockCount}</span>
            </Tile>
        </div>
    )
}
