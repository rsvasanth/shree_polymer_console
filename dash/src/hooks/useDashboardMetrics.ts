import { useMemo } from 'react'
import { useFrappeGetCall } from 'frappe-react-sdk'

interface ProcessTemplateMeta {
    process_code: string
    template_name: string
    process_category: string
}

interface TransactionLogRow {
    process_code: string
    status: 'Success' | 'Failed' | 'Pending'
    submission_time: string
    target_system: 'Both' | 'Legacy' | 'Ops'
}

export interface TrendPoint {
    group: string
    date: Date
    value: number
}

export interface DonutSlice {
    group: string
    value: number
}

export interface ProcessBreakdownBar {
    group: string
    process: string
    value: number
}

export interface DashboardMetrics {
    isLoading: boolean
    submissionsToday: number
    successRate: number | null
    batchesInCache: number
    lowStockCount: number
    shiftActual: number
    shiftTarget: number
    trendData: TrendPoint[]
    statusDonutData: DonutSlice[]
    processBreakdownData: ProcessBreakdownBar[]
}

const SHIFT_TARGET = 100 // carried over from the previous ShiftProgress widget's demo target

function todayDateString(): string {
    return new Date().toISOString().split('T')[0]
}

/**
 * Aggregates the Console dashboard's real backing data — Console Transaction
 * Log (today's events), Console Process Template (process_code -> readable
 * name + category, the same source the sidebar uses), and Console Stock
 * Cache (batch/low-stock counts) — into chart-ready shapes for
 * @carbon/charts-react. All grouping/labeling happens here so every chart
 * consumes pre-shaped data rather than raw rows.
 */
export function useDashboardMetrics(): DashboardMetrics {
    const today = todayDateString()

    const { data: templateResp } = useFrappeGetCall<any>(
        'frappe.client.get_list',
        {
            doctype: 'Console Process Template',
            fields: JSON.stringify(['process_code', 'template_name', 'process_category']),
            filters: JSON.stringify([['is_active', '=', 1]]),
            limit_page_length: 0,
        },
        'dashboard-process-templates',
        { revalidateOnFocus: false }
    )

    const { data: logResp, isLoading: logsLoading } = useFrappeGetCall<any>(
        'frappe.client.get_list',
        {
            doctype: 'Console Transaction Log',
            fields: JSON.stringify(['process_code', 'status', 'submission_time', 'target_system']),
            filters: JSON.stringify([['submission_time', '>=', `${today} 00:00:00`]]),
            limit_page_length: 0,
            order_by: 'submission_time asc',
        },
        'dashboard-transactions-today',
        { refreshInterval: 30_000 }
    )

    const { data: batchCountResp } = useFrappeGetCall<any>(
        'frappe.client.get_count',
        { doctype: 'Console Stock Cache', filters: JSON.stringify([]) },
        'dashboard-batch-count',
        { refreshInterval: 60_000 }
    )

    const { data: lowStockCountResp } = useFrappeGetCall<any>(
        'frappe.client.get_count',
        { doctype: 'Console Stock Cache', filters: JSON.stringify([['available_qty', '<', 10]]) },
        'dashboard-low-stock-count',
        { refreshInterval: 60_000 }
    )

    const templates: ProcessTemplateMeta[] = templateResp?.message || []
    const logs: TransactionLogRow[] = logResp?.message || []

    const templateMap = useMemo(() => {
        const map = new Map<string, ProcessTemplateMeta>()
        templates.forEach((t) => map.set(t.process_code, t))
        return map
    }, [templates])

    const trendData = useMemo<TrendPoint[]>(() => {
        const currentHour = new Date().getHours()
        const buckets = new Map<number, { production: number; quality: number }>()
        for (let h = 0; h <= currentHour; h++) buckets.set(h, { production: 0, quality: 0 })

        logs.forEach((log) => {
            const hour = new Date(log.submission_time).getHours()
            const bucket = buckets.get(hour)
            if (!bucket) return
            const isQuality = templateMap.get(log.process_code)?.process_category === 'Quality'
            if (isQuality) bucket.quality += 1
            else bucket.production += 1
        })

        const points: TrendPoint[] = []
        buckets.forEach((counts, hour) => {
            const date = new Date()
            date.setHours(hour, 0, 0, 0)
            points.push({ group: 'Production', date, value: counts.production })
            points.push({ group: 'Quality', date, value: counts.quality })
        })
        return points.sort((a, b) => a.date.getTime() - b.date.getTime())
    }, [logs, templateMap])

    const statusDonutData = useMemo<DonutSlice[]>(() => {
        const counts: Record<string, number> = { Success: 0, Failed: 0, Pending: 0 }
        logs.forEach((log) => {
            counts[log.status] = (counts[log.status] || 0) + 1
        })
        return (['Success', 'Failed', 'Pending'] as const)
            .map((status) => ({ group: status, value: counts[status] }))
            .filter((slice) => slice.value > 0)
    }, [logs])

    const processBreakdownData = useMemo<ProcessBreakdownBar[]>(() => {
        const counts = new Map<string, number>()
        logs.forEach((log) => {
            const processCode = log.process_code || 'unknown'
            counts.set(processCode, (counts.get(processCode) || 0) + 1)
        })
        return [...counts.entries()]
            .map(([processCode, value]) => {
                const meta = templateMap.get(processCode)
                return {
                    process: meta?.template_name || processCode.replace(/_/g, ' '),
                    group: meta?.process_category || 'Production',
                    value,
                }
            })
            .sort((a, b) => b.value - a.value)
            .slice(0, 8)
    }, [logs, templateMap])

    const submissionsToday = logs.length
    const successCount = logs.filter((l) => l.status === 'Success').length
    const successRate = submissionsToday > 0 ? (successCount / submissionsToday) * 100 : null

    return {
        isLoading: logsLoading,
        submissionsToday,
        successRate,
        batchesInCache: batchCountResp?.message || 0,
        lowStockCount: lowStockCountResp?.message || 0,
        shiftActual: successCount,
        shiftTarget: SHIFT_TARGET,
        trendData,
        statusDonutData,
        processBreakdownData,
    }
}
