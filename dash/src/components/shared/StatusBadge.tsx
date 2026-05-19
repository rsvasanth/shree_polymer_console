import * as React from "react"
import { cn } from "@/lib/utils"

export type TransactionStatus = "Success" | "Pending" | "Failed"

interface StatusStyle {
    surface: string
    text: string
    dot: string
    pulse: boolean
}

const STATUS_STYLES: Record<TransactionStatus, StatusStyle> = {
    Success: {
        surface: "bg-success-soft",
        text: "text-success",
        dot: "bg-success",
        pulse: false,
    },
    Pending: {
        surface: "bg-warning-soft",
        text: "text-warning",
        dot: "bg-warning",
        pulse: true,
    },
    Failed: {
        surface: "bg-danger-soft",
        text: "text-danger",
        dot: "bg-danger",
        pulse: false,
    },
}

const FALLBACK: StatusStyle = {
    surface: "bg-muted",
    text: "text-muted-foreground",
    dot: "bg-muted-foreground",
    pulse: false,
}

interface StatusBadgeProps extends React.ComponentProps<"span"> {
    status: TransactionStatus
    size?: "sm" | "md"
}

export function StatusBadge({ status, size = "md", className, ...rest }: StatusBadgeProps) {
    const style = STATUS_STYLES[status] ?? FALLBACK
    const sizeClasses =
        size === "sm"
            ? "text-tiny px-1.5 py-0.5 gap-1"
            : "text-xs px-2 py-0.5 gap-1.5"

    return (
        <span
            className={cn(
                "inline-flex items-center rounded-full font-medium whitespace-nowrap",
                style.surface,
                style.text,
                sizeClasses,
                className,
            )}
            {...rest}
        >
            <span
                data-testid="status-dot"
                aria-hidden="true"
                className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    style.dot,
                    style.pulse && "animate-pulse",
                )}
            />
            {status}
        </span>
    )
}
