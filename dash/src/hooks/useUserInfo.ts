import { useFrappeGetCall } from 'frappe-react-sdk'
import { useMemo } from 'react'

export interface UserInfo {
    roles: string[]
    user: string
    full_name: string
}

/**
 * Hook to retrieve current user information and roles from the backend.
 */
export function useUserInfo() {
    const { data, isLoading, error, mutate } = useFrappeGetCall<UserInfo>(
        'shree_polymer_console.shree_polymer_console.api.get_user_info',
        {},
        'user-info', // cache key
        {
            revalidateOnFocus: false,
            revalidateOnReconnect: true
        }
    )

    const userInfo = useMemo(() => {
        if (!data) return null
        return (data as any).message || data
    }, [data])

    const roles = useMemo(() => userInfo?.roles || [], [userInfo])

    const hasRole = (role: string) => roles.includes(role)
    const isSystemManager = hasRole('System Manager')
    const isAdministrator = hasRole('Administrator')

    return {
        userInfo,
        roles,
        isLoading,
        error,
        hasRole,
        isSystemManager,
        isAdministrator,
        refresh: mutate
    }
}
