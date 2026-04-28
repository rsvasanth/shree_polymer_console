import { useState, useEffect, useCallback } from 'react'
import { useFrappePostCall, useFrappeAuth } from 'frappe-react-sdk'

interface ERPAuthStatus {
    authenticated: boolean
    erp_user: string | null
    status: string
    auth_url: string | null
}

/**
 * Hook to manage per-user OAuth authentication with the ERP site.
 * 
 * Device API Key handles: master data sync, stock sync, webhooks
 * Per-user OAuth handles: transaction submission (documents attributed to operator)
 */
export function useERPAuth() {
    const { currentUser } = useFrappeAuth()
    const [erpAuth, setErpAuth] = useState<ERPAuthStatus | null>(null)
    const [isLoading, setIsLoading] = useState(true)

    const { call: checkStatus } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.oauth_client.get_erp_auth_status'
    )

    const { call: revokeToken } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.oauth_client.revoke_erp_token'
    )

    const fetchStatus = useCallback(async () => {
        if (!currentUser) return
        setIsLoading(true)
        try {
            const res: any = await checkStatus({})
            const data = res?.message || res
            setErpAuth(data)
        } catch (err) {
            console.error('ERP auth status check failed:', err)
            setErpAuth({
                authenticated: false,
                erp_user: null,
                status: 'Error checking ERP auth',
                auth_url: null,
            })
        } finally {
            setIsLoading(false)
        }
    }, [currentUser, checkStatus])

    // Check status on mount and when user changes
    useEffect(() => {
        fetchStatus()
    }, [fetchStatus])

    // Check for OAuth callback result in URL params
    useEffect(() => {
        const params = new URLSearchParams(window.location.search)
        const oauthSuccess = params.get('oauth_success')
        const oauthError = params.get('oauth_error')

        if (oauthSuccess) {
            // OAuth completed — refresh status
            fetchStatus()
            // Clean URL
            window.history.replaceState({}, '', window.location.pathname)
        } else if (oauthError) {
            setErpAuth({
                authenticated: false,
                erp_user: null,
                status: `OAuth error: ${oauthError}`,
                auth_url: null,
            })
            window.history.replaceState({}, '', window.location.pathname)
        }
    }, [fetchStatus])

    const connectToERP = useCallback(() => {
        if (erpAuth?.auth_url) {
            // Redirect to ERP OAuth authorize page
            window.location.href = erpAuth.auth_url
        }
    }, [erpAuth])

    const disconnectFromERP = useCallback(async () => {
        try {
            await revokeToken({})
            setErpAuth({
                authenticated: false,
                erp_user: null,
                status: 'Token revoked',
                auth_url: null,
            })
            // Re-fetch to get fresh auth_url
            fetchStatus()
        } catch (err) {
            console.error('Failed to revoke ERP token:', err)
        }
    }, [revokeToken, fetchStatus])

    return {
        /** Whether the user has a valid ERP OAuth token */
        isERPAuthenticated: erpAuth?.authenticated ?? false,
        /** The user's identity on the ERP side */
        erpUser: erpAuth?.erp_user ?? null,
        /** Human-readable status message */
        statusMessage: erpAuth?.status ?? 'Loading...',
        /** Whether the status is still being loaded */
        isLoading,
        /** Initiate OAuth flow (redirects to ERP) */
        connectToERP,
        /** Revoke the stored OAuth token */
        disconnectFromERP,
        /** Manually re-check auth status */
        refreshStatus: fetchStatus,
    }
}
