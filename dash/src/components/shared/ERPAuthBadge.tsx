import { useERPAuth } from '@/hooks/useERPAuth'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ShieldCheck, ShieldAlert, Loader2, LogOut } from 'lucide-react'
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from "@/components/ui/tooltip"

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
            <Badge variant="outline" className="gap-1.5 h-6 text-[10px]">
                <Loader2 className="h-3 w-3 animate-spin" />
                ERP Auth...
            </Badge>
        )
    }

    if (variant === 'compact') {
        return (
            <TooltipProvider>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Badge
                            variant="outline"
                            className={`gap-1.5 h-6 text-[10px] cursor-pointer transition-colors ${
                                isERPAuthenticated
                                    ? 'bg-green-500/10 border-green-500/30 text-green-700 dark:text-green-400'
                                    : 'bg-orange-500/10 border-orange-500/30 text-orange-700 dark:text-orange-400'
                            }`}
                            onClick={!isERPAuthenticated ? connectToERP : undefined}
                        >
                            {isERPAuthenticated ? (
                                <ShieldCheck className="h-3 w-3" />
                            ) : (
                                <ShieldAlert className="h-3 w-3" />
                            )}
                            {isERPAuthenticated ? 'ERP ✓' : 'ERP ✗'}
                        </Badge>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="text-xs">
                        {isERPAuthenticated ? (
                            <span>Authenticated as <strong>{erpUser}</strong> on ERP</span>
                        ) : (
                            <span>Click to connect your identity to ERP for transaction attribution</span>
                        )}
                    </TooltipContent>
                </Tooltip>
            </TooltipProvider>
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
                            <ShieldCheck className="h-5 w-5 text-green-600" />
                        </div>
                    ) : (
                        <div className="h-10 w-10 rounded-full bg-orange-500/10 flex items-center justify-center">
                            <ShieldAlert className="h-5 w-5 text-orange-600" />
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
                            variant="ghost"
                            size="sm"
                            onClick={disconnectFromERP}
                            className="gap-2 text-xs text-red-600 hover:text-red-700 hover:bg-red-50"
                        >
                            <LogOut className="h-3.5 w-3.5" />
                            Disconnect
                        </Button>
                    ) : (
                        <Button
                            size="sm"
                            onClick={connectToERP}
                            className="gap-2 text-xs font-bold"
                        >
                            <ShieldCheck className="h-3.5 w-3.5" />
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
