import * as React from 'react'
import { format } from 'date-fns'
import type { ComponentType } from 'react'
type IconComponent = ComponentType<{ size?: number | string; className?: string }>
import { Button, InlineLoading, TextInput } from '@carbon/react'
import { CheckmarkFilled } from '@carbon/icons-react'

/**
 * Shared layout shell for every process entry screen.
 *
 * Industrial chrome: flat header strip on a neutral surface,
 * sentence-case title, denser fields, no shadows.
 * Per-screen content (forms, tables, cards) goes in `children`.
 * Per-screen extras plug into `headerExtra` (centre) and `headerActions` (right, before Cancel/primary).
 */

export interface ProcessScreenPrimaryAction {
    label: string
    onClick: () => void
    disabled?: boolean
    loading?: boolean
    icon?: IconComponent
}

export interface ProcessScreenFooterRight {
    label: string
    onClick: () => void
    disabled?: boolean
}

export interface ProcessScreenFooter {
    left: React.ReactNode
    right?: ProcessScreenFooterRight
}

export interface ProcessScreenProps {
    icon: IconComponent
    title: string
    subtitle?: string

    date?: string
    onDateChange?: (value: string) => void
    dateLabel?: string
    time?: string
    onTimeChange?: (value: string) => void
    timeLabel?: string
    /** When true, date/time render as editable inputs. When false, they render as read-only values. */
    canEditDateTime?: boolean

    /** Extra centre-header content (e.g. Shift + Supervisor selects, pending count). */
    headerExtra?: React.ReactNode

    /** Right-side header content rendered before Cancel/Primary (History sheet, Refresh, etc.). */
    headerActions?: React.ReactNode

    onCancel?: () => void
    primaryAction?: ProcessScreenPrimaryAction

    /** Optional bottom status strip. */
    footer?: ProcessScreenFooter

    /**
     * When true, body scrolls vertically as content overflows.
     * When false (default), body uses overflow-hidden so flex-1 children manage their own internal scroll.
     */
    bodyScrollable?: boolean

    children: React.ReactNode
}

export function ProcessScreen({
    icon: Icon,
    title,
    subtitle,
    date,
    onDateChange,
    dateLabel = 'Date',
    time,
    onTimeChange,
    timeLabel = 'Time',
    canEditDateTime = false,
    headerExtra,
    headerActions,
    onCancel,
    primaryAction,
    footer,
    bodyScrollable = false,
    children,
}: ProcessScreenProps) {
    const PrimaryIcon = primaryAction?.icon
    return (
        <div className="h-full flex flex-col overflow-hidden relative bg-background">
            {/* ─── Header Strip ─── */}
            <div className="bg-card border-b border-border px-4 py-2.5 flex items-center justify-between gap-4 z-10">
                {/* Title block (left) */}
                <div className="flex items-center gap-3">
                    <div className="bg-primary text-primary-foreground p-1.5 rounded-sm shrink-0">
                        <Icon className="w-5 h-5" />
                    </div>
                    <div>
                        <h1 className="text-sm font-semibold leading-tight text-foreground">
                            {title}
                        </h1>
                        {subtitle && (
                            <p className="text-mini text-muted-foreground mt-0.5">
                                {subtitle}
                            </p>
                        )}
                    </div>
                </div>

                {/* Centre fields */}
                <div className="flex items-center gap-4">
                    {date !== undefined && (
                        <div className="flex items-center gap-2">
                            <label className="text-mini text-muted-foreground">
                                {dateLabel}
                            </label>
                            {canEditDateTime && onDateChange ? (
                                <input
                                    type="date"
                                    value={date}
                                    onChange={(e) => onDateChange(e.target.value)}
                                    className="w-36 tabular border border-border rounded px-2 py-1 text-sm"
                                />
                            ) : (
                                <span className="text-sm font-medium text-foreground tabular">
                                    {date ? format(new Date(`${date}T00:00:00`), 'dd-MM-yyyy') : '—'}
                                </span>
                            )}
                        </div>
                    )}
                    {time !== undefined && (
                        <div className="flex items-center gap-2">
                            <label className="text-mini text-muted-foreground">
                                {timeLabel}
                            </label>
                            {canEditDateTime && onTimeChange ? (
                                <input
                                    type="time"
                                    value={time}
                                    onChange={(e) => onTimeChange(e.target.value)}
                                    className="w-28 tabular border border-border rounded px-2 py-1 text-sm"
                                />
                            ) : (
                                <span className="text-sm font-medium text-foreground tabular">
                                    {time || '—'}
                                </span>
                            )}
                        </div>
                    )}
                    {headerExtra}
                </div>

                {/* Right actions */}
                <div className="flex items-center gap-2">
                    {headerActions}
                    {onCancel && (
                        <Button
                            kind="secondary"
                            size="sm"
                            onClick={onCancel}
                        >
                            Cancel
                        </Button>
                    )}
                    {primaryAction && (
                        <Button
                            kind="primary"
                            size="sm"
                            onClick={primaryAction.onClick}
                            disabled={primaryAction.disabled || primaryAction.loading}
                        >
                            {primaryAction.loading ? (
                                <InlineLoading />
                            ) : PrimaryIcon ? (
                                <PrimaryIcon className="w-4 h-4" />
                            ) : (
                                <CheckmarkFilled size={16} />
                            )}
                            <span>{primaryAction.label}</span>
                        </Button>
                    )}
                </div>
            </div>

            {/* ─── Body ─── */}
            <div className={`flex-1 flex flex-col p-4 gap-4 min-h-0 ${bodyScrollable ? 'overflow-y-auto' : 'overflow-hidden'}`}>
                {children}
            </div>

            {/* ─── Footer Status Strip ─── */}
            {footer && (
                <div className="px-4 py-1.5 bg-card border-t border-border flex items-center justify-between text-mini text-muted-foreground shrink-0">
                    <div className="flex gap-4 items-center">
                        {footer.left}
                    </div>
                    {footer.right && (
                        <button
                            type="button"
                            onClick={footer.right.onClick}
                            disabled={footer.right.disabled}
                            className="hover:text-foreground transition-colors disabled:opacity-50"
                        >
                            {footer.right.label}
                        </button>
                    )}
                </div>
            )}
        </div>
    )
}
