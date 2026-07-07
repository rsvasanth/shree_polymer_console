import * as React from "react"
import { Wifi, WifiOff } from "@carbon/icons-react"

export type SubmissionMode = "Direct" | "Queued"

interface ModeStyle {
    type: string
    Icon: React.ComponentType<{ size?: number; 'data-testid'?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>
    iconTestId: string
}

const MODE_STYLES: Record<SubmissionMode, ModeStyle> = {
    Direct: {
        type: 'blue',
        Icon: Wifi,
        iconTestId: 'mode-icon-direct',
    },
    Queued: {
        type: 'teal',
        Icon: WifiOff,
        iconTestId: 'mode-icon-queued',
    },
}

interface ModeBadgeProps extends React.ComponentProps<"span"> {
    mode: SubmissionMode | null | undefined
    size?: "sm" | "md"
}

export function ModeBadge({ mode, size = "md", className, ...rest }: ModeBadgeProps) {
    const resolved: SubmissionMode = mode ?? "Direct"
    const style = MODE_STYLES[resolved] ?? MODE_STYLES.Direct
    const sizeClass = size === 'sm' ? ' cds--tag--sm' : ''
    const iconSize = size === 'sm' ? 10 : 12
    const extraClass = className ? ` ${className}` : ''

    return (
        <span
            className={`cds--tag cds--tag--${style.type}${sizeClass}${extraClass}`}
            {...rest}
        >
            <style.Icon
                data-testid={style.iconTestId}
                aria-hidden="true"
                size={iconSize}
            />
            {resolved}
        </span>
    )
}
