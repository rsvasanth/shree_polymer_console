import * as React from 'react'
import { format } from 'date-fns'
import type { ComponentType } from 'react'
import {
    Button,
    InlineLoading,
    DatePicker,
    DatePickerInput,
    TimePicker,
} from '@carbon/react'
import { CheckmarkFilled } from '@carbon/icons-react'

type IconComponent = ComponentType<{ size?: number | string; className?: string }>

/**
 * Shared layout shell for every process entry screen.
 *
 * Pure Carbon chrome: layer-01 header strip with Carbon type styles, theme
 * tokens and spacing only (spp-* classes in styles/carbon.scss). Per-screen
 * content (forms, tables, tiles) goes in `children`; extras plug into
 * `headerExtra` (centre) and `headerActions` (right, before Cancel/primary).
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
     * Anchored action bar pinned below the body (e.g. a ButtonSet of
     * Reset + Submit). Sits on layer-01 so the primary action lives where
     * the work ends, not floating in the canvas. Right-aligned.
     */
    footerActions?: React.ReactNode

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
    footerActions,
    bodyScrollable = false,
    children,
}: ProcessScreenProps) {
    const PrimaryIcon = primaryAction?.icon ?? CheckmarkFilled
    return (
        <div className="spp-process-screen">
            {/* ─── Header Strip ─── */}
            <header className="spp-process-header">
                <div className="spp-process-header__title-block">
                    <span className="spp-process-header__icon">
                        <Icon size={20} />
                    </span>
                    <div>
                        <h1 className="spp-process-header__title">{title}</h1>
                        {subtitle && (
                            <p className="spp-process-header__subtitle">{subtitle}</p>
                        )}
                    </div>
                </div>

                {/* Centre fields */}
                <div className="spp-process-header__meta">
                    {date !== undefined &&
                        (canEditDateTime && onDateChange ? (
                            <DatePicker
                                datePickerType="single"
                                dateFormat="Y-m-d"
                                value={date}
                                onChange={(dates: Date[]) => {
                                    if (dates?.[0]) onDateChange(format(dates[0], 'yyyy-MM-dd'))
                                }}
                            >
                                <DatePickerInput
                                    id="process-screen-date"
                                    labelText={dateLabel}
                                    placeholder="yyyy-mm-dd"
                                    size="sm"
                                />
                            </DatePicker>
                        ) : (
                            <div className="spp-kv">
                                <span className="spp-kv__label">{dateLabel}</span>
                                <span className="spp-kv__value">
                                    {date ? format(new Date(`${date}T00:00:00`), 'dd-MM-yyyy') : '—'}
                                </span>
                            </div>
                        ))}
                    {time !== undefined &&
                        (canEditDateTime && onTimeChange ? (
                            <TimePicker
                                id="process-screen-time"
                                labelText={timeLabel}
                                size="sm"
                                value={time}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    onTimeChange(e.target.value)
                                }
                            />
                        ) : (
                            <div className="spp-kv">
                                <span className="spp-kv__label">{timeLabel}</span>
                                <span className="spp-kv__value">{time || '—'}</span>
                            </div>
                        ))}
                    {headerExtra}
                </div>

                {/* Right actions */}
                <div className="spp-process-header__actions">
                    {headerActions}
                    {onCancel && (
                        <Button kind="ghost" size="sm" onClick={onCancel}>
                            Cancel
                        </Button>
                    )}
                    {primaryAction && (
                        <Button
                            kind="primary"
                            size="sm"
                            renderIcon={primaryAction.loading ? undefined : PrimaryIcon}
                            onClick={primaryAction.onClick}
                            disabled={primaryAction.disabled || primaryAction.loading}
                        >
                            {primaryAction.loading ? (
                                <InlineLoading description={primaryAction.label} />
                            ) : (
                                primaryAction.label
                            )}
                        </Button>
                    )}
                </div>
            </header>

            {/* ─── Body ─── */}
            <div
                className={`spp-process-body${bodyScrollable ? ' spp-process-body--scrollable' : ''}`}
            >
                {children}
            </div>

            {/* ─── Anchored Action Bar ─── */}
            {footerActions && (
                <div className="spp-process-footer-actions">{footerActions}</div>
            )}

            {/* ─── Footer Status Strip ─── */}
            {footer && (
                <footer className="spp-process-footer">
                    <div className="spp-row">{footer.left}</div>
                    {footer.right && (
                        <Button
                            kind="ghost"
                            size="sm"
                            onClick={footer.right.onClick}
                            disabled={footer.right.disabled}
                        >
                            {footer.right.label}
                        </Button>
                    )}
                </footer>
            )}
        </div>
    )
}
