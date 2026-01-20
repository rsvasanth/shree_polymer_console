import { useState, useEffect } from 'react'
import { useFrappeGetDocList } from 'frappe-react-sdk'

interface MasterDataOptions {
    doctype: string
    fields?: string[]
    filters?: Record<string, any>
    limit?: number
}

export function useMasterData({ doctype, fields = ['name'], filters = {}, limit = 100 }: MasterDataOptions) {
    const [data, setData] = useState<any[]>([])
    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)

    const { data: fetchedData, error: fetchError, isLoading: isFetching } = useFrappeGetDocList(
        doctype,
        {
            fields,
            filters: Object.keys(filters).length > 0 ? Object.entries(filters).map(([k, v]) => [k, '=', v]) : [],
            limit,
        }
    )

    useEffect(() => {
        if (fetchedData) {
            setData(fetchedData)
            setIsLoading(false)
        }
    }, [fetchedData])

    useEffect(() => {
        if (fetchError) {
            setError(fetchError.message || `Failed to load ${doctype} data`)
            setIsLoading(false)
        }
    }, [fetchError, doctype])

    return { data, isLoading, error }
}
