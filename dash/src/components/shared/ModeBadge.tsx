import * as React from "react"
import { Wifi, WifiOff } from "lucide-react"
import { cn } from "@/lib/utils"

export type SubmissionMode = "Direct" | "Queued"

interface ModeStyle {
    surface: string
    text: string
    Icon: typeof Wifi
    iconTestId: string
}

const MODE_STYLES: Record<SubmissionMode, ModeStyle> = {
    Direct: {
        surface: "bg-info-soft",
        text: "text-info",
        Icon: Wifi,
        iconTestId: "mode-icon-direct",
    },
    Queued: {
        surface: "bg-warning-soft",
        text: "text-warning",
        Icon: WifiOff,
        iconTestId: "mode-icon-queued",
    },
}

interface ModeBadgeProps extends React.ComponentProps<"span"> {
    mode: SubmissionMode | null | undefined
    size?: "sm" | "md"
}

export function ModeBadge({ mode, size = "md", className, ...rest }: ModeBadgeProps) {
    const resolved: SubmissionMode = mode ?? "Direct"
    const style = MODE_STYLES[resolved] ?? MODE_STYLES.Direct
    const sizeClasses =
        size === "sm"
            ? "text-tiny px-1.5 py-0.5 gap-1"
            : "text-xs px-2 py-0.5 gap-1.5"
    const iconSize = size === "sm" ? "h-2.5 w-2.5" : "h-3 w-3"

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
            <style.Icon
                data-testid={style.iconTestId}
                aria-hidden="true"
                className={iconSize}
            />
            {resolved}
        </span>
    )
}
