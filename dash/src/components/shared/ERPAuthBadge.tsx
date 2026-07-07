import { useERPAuth } from '@/hooks/useERPAuth'
import { Tag, Button, InlineLoading, Tooltip } from '@carbon/react'
import { Security, ShieldAlert, Logout } from '@carbon/icons-react'

interface ERPAuthBadgeProps {
    /** Show the full status with connect/disconnect buttons */
    variant?: 'compact' | 'full'
}

/**
 * Shows the user's ERP OAuth authentication status.
 *
 * Compact: small badge for header bars
 * Full: card with connect/disconnect actions (for Settings page)
 */
export function ERPAuthBadge({ variant = 'compact' }: ERPAuthBadgeProps) {
    const {
        isERPAuthenticated,
        erpUser,
        statusMessage,
        isLoading,
        connectToERP,
        disconnectFromERP,
    } = useERPAuth()

    if (isLoading) {
        return (
            <Tag type="gray" className="gap-1.5 h-6 text-mini">
                <InlineLoading />
                ERP Auth...
            </Tag>
        )
    }

    if (variant === 'compact') {
        return (
            <Tooltip
                label={
                    isERPAuthenticated
                        ? `Authenticated as ${erpUser} on ERP`
                        : 'Click to connect your identity to ERP for transaction attribution'
                }
                align="bottom"
            >
                <Tag
                    type={isERPAuthenticated ? 'green' : 'magenta'}
                    className={`gap-1.5 h-6 text-mini cursor-pointer transition-colors`}
                    onClick={!isERPAuthenticated ? connectToERP : undefined}
                >
                    {isERPAuthenticated ? (
                        <Security size={12} />
                    ) : (
                        <ShieldAlert size={12} />
                    )}
                    {isERPAuthenticated ? 'ERP ✓' : 'ERP ✗'}
                </Tag>
            </Tooltip>
        )
    }

    // Full variant — for Settings page
    return (
        <div className={`p-4 rounded-lg border-2 ${
            isERPAuthenticated
                ? 'bg-green-500/5 border-green-500/20'
                : 'bg-orange-500/5 border-orange-500/20'
        }`}>
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    {isERPAuthenticated ? (
                        <div className="h-10 w-10 rounded-full bg-green-500/10 flex items-center justify-center">
                            <Security size={20} className="text-green-600" />
                        </div>
                    ) : (
                        <div className="h-10 w-10 rounded-full bg-orange-500/10 flex items-center justify-center">
                            <ShieldAlert size={20} className="text-orange-600" />
                        </div>
                    )}
                    <div>
                        <div className="text-sm font-bold">
                            {isERPAuthenticated ? 'ERP Identity Connected' : 'ERP Identity Not Connected'}
                        </div>
                        <div className="text-xs text-muted-foreground">
                            {isERPAuthenticated ? (
                                <>Transactions will be attributed to <strong>{erpUser}</strong></>
                            ) : (
                                <>Transactions will use the device service account (no operator attribution)</>
                            )}
                        </div>
                    </div>
                </div>
                <div>
                    {isERPAuthenticated ? (
                        <Button
                            kind="ghost"
                            size="sm"
                            onClick={disconnectFromERP}
                            className="gap-2 text-xs text-red-600 hover:text-red-700 hover:bg-red-50"
                            renderIcon={Logout}
                        >
                            Disconnect
                        </Button>
                    ) : (
                        <Button
                            kind="primary"
                            size="sm"
                            onClick={connectToERP}
                            className="gap-2 text-xs font-bold"
                            renderIcon={Security}
                        >
                            Connect to ERP
                        </Button>
                    )}
                </div>
            </div>
            {!isERPAuthenticated && statusMessage && statusMessage !== 'Not connected to ERP' && (
                <div className="mt-3 text-xs text-muted-foreground bg-muted/50 rounded p-2">
                    {statusMessage}
                </div>
            )}
        </div>
    )
}
