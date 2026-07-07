import { useERPAuth } from '@/hooks/useERPAuth'
import { Tag, Button, InlineLoading, Tooltip, Tile, Stack } from '@carbon/react'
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
            <Tag type="gray">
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
        <Tile>
            <Stack gap={4}>
                <div className="spp-row spp-row--between">
                    <div className="spp-row">
                        {isERPAuthenticated ? (
                            <Security size={20} />
                        ) : (
                            <ShieldAlert size={20} />
                        )}
                        <div>
                            <p className="spp-section-title">
                                {isERPAuthenticated ? 'ERP Identity Connected' : 'ERP Identity Not Connected'}
                            </p>
                            <p className="spp-text-secondary">
                                {isERPAuthenticated ? (
                                    <>Transactions will be attributed to <strong>{erpUser}</strong></>
                                ) : (
                                    <>Transactions will use the device service account (no operator attribution)</>
                                )}
                            </p>
                        </div>
                    </div>
                    <div>
                        {isERPAuthenticated ? (
                            <Button
                                kind="ghost"
                                size="sm"
                                onClick={disconnectFromERP}
                                renderIcon={Logout}
                            >
                                Disconnect
                            </Button>
                        ) : (
                            <Button
                                kind="primary"
                                size="sm"
                                onClick={connectToERP}
                                renderIcon={Security}
                            >
                                Connect to ERP
                            </Button>
                        )}
                    </div>
                </div>
                {!isERPAuthenticated && statusMessage && statusMessage !== 'Not connected to ERP' && (
                    <p className="spp-text-secondary">{statusMessage}</p>
                )}
            </Stack>
        </Tile>
    )
}
