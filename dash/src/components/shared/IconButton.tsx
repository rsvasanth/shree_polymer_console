import * as React from "react"
import { IconButton as CarbonIconButton } from "@carbon/react"
import type { IconButtonProps as CarbonIconButtonProps } from "@carbon/react"

// Size mapping: old shadcn sizes → Carbon sizes
const SIZE_MAP: Record<string, CarbonIconButtonProps['size']> = {
    icon: 'sm',
    'icon-sm': 'sm',
    'icon-lg': 'lg',
    sm: 'sm',
    md: 'md',
    lg: 'lg',
}

// Kind mapping: old shadcn variant → Carbon kind
const KIND_MAP: Record<string, CarbonIconButtonProps['kind']> = {
    default: 'primary',
    primary: 'primary',
    secondary: 'secondary',
    ghost: 'ghost',
    outline: 'tertiary',
    tertiary: 'tertiary',
    destructive: 'ghost', // Carbon IconButton has no danger kind; fallback to ghost
}

export type IconButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
    'aria-label': string
    size?: 'icon' | 'icon-sm' | 'icon-lg' | 'sm' | 'md' | 'lg'
    variant?: string
    kind?: CarbonIconButtonProps['kind']
    label?: React.ReactNode
    children?: React.ReactNode
    className?: string
}

export function IconButton({
    size = 'icon',
    variant,
    kind,
    label,
    'aria-label': ariaLabel,
    children,
    ...props
}: IconButtonProps) {
    const carbonSize = SIZE_MAP[size] ?? 'sm'
    const carbonKind = kind ?? (variant ? KIND_MAP[variant] ?? 'ghost' : 'ghost')
    const carbonLabel = label ?? ariaLabel

    return (
        <CarbonIconButton
            size={carbonSize}
            kind={carbonKind}
            label={carbonLabel}
            {...props}
        >
            {children}
        </CarbonIconButton>
    )
}
