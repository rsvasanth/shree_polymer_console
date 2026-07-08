import * as React from "react"

export type TransactionStatus = "Success" | "Pending" | "Failed"

const STATUS_CARBON_TYPE: Record<string, string> = {
    Success: 'green',
    Pending: 'teal',
    Failed: 'red',
}

interface StatusBadgeProps extends React.ComponentProps<"span"> {
    status: TransactionStatus
    size?: "sm" | "md"
}

export function StatusBadge({ status, size = "md", className, ...rest }: StatusBadgeProps) {
    const type = STATUS_CARBON_TYPE[status] ?? 'gray'
    const isPending = status === 'Pending'
    const sizeClass = size === 'sm' ? ' cds--tag--sm' : ''
    const extraClass = className ? ` ${className}` : ''

    return (
        <span
            className={`cds--tag cds--tag--${type}${sizeClass}${extraClass}`}
            {...rest}
        >
            <span
                data-testid="status-dot"
                aria-hidden="true"
                className={isPending ? 'animate-pulse' : undefined}
            />
            {status}
        </span>
    )
}
