import * as React from 'react'
import { format } from 'date-fns'
import { CheckCircle2, Loader2, type LucideIcon } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'

/**
 * Shared layout shell for every process entry screen in the dash app.
 *
 * Provides:
 *  - the slate-900 dark header strip (title + optional date / time + extra slots + actions)
 *  - the padded scrollable body container (children render here)
 *  - the optional footer status strip
 *
 * Per-screen content (forms, tables, cards) goes in `children`.
 * Per-screen extras (History sheets, Refresh buttons, etc.) plug into
 * `headerExtra` (centre) and `headerActions` (right, before Cancel/primary).
 */

export interface ProcessScreenPrimaryAction {
    label: string
    onClick: () => void
    disabled?: boolean
    loading?: boolean
    icon?: LucideIcon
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
    icon: LucideIcon
    title: string
    subtitle?: string

    // Header date/time (optional — omit either if the screen doesn't have it)
    date?: string
    onDateChange?: (value: string) => void
    dateLabel?: string
    time?: string
    onTimeChange?: (value: string) => void
    timeLabel?: string
    /** When true, date/time render as editable inputs. When false, they render as read-only badges. */
    canEditDateTime?: boolean

    /** Extra centre-header content (e.g. Shift + Supervisor selects, pending count badge). */
    headerExtra?: React.ReactNode

    /** Right-side header content rendered before the Cancel/Primary buttons (History sheet, Refresh, etc.). */
    headerActions?: React.ReactNode

    /** When provided, renders an outlined Cancel button on the right. */
    onCancel?: () => void

    /** When provided, renders the emerald primary action button at the far right. */
    primaryAction?: ProcessScreenPrimaryAction

    /** Optional bottom status strip — leave undefined to omit. */
    footer?: ProcessScreenFooter

    /**
     * When true, the body container scrolls vertically as content overflows
     * (good for screens that stack natural-height cards, e.g. Compound Inspection).
     * When false (default), the body uses overflow-hidden so flex-1 children
     * can manage their own internal scroll (e.g. Work Planning's table card).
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
        <div className="h-full flex flex-col overflow-hidden relative">
            {/* ─── Dark Header Strip ─── */}
            <div className="bg-slate-900 border-b border-slate-800 px-4 py-3 flex items-center justify-between gap-4 shadow-lg z-10">
                {/* Title block (left) */}
                <div className="flex items-center gap-3">
                    <div className="bg-primary p-2 rounded-lg shadow-inner">
                        <Icon className="w-5 h-5 text-white" />
                    </div>
                    <div>
                        <h1 className="text-sm font-black leading-none text-white tracking-tight">
                            {title.toUpperCase()}
                        </h1>
                        {subtitle && (
                            <p className="text-[10px] text-slate-400 mt-0.5 font-bold uppercase tracking-widest">
                                {subtitle}
                            </p>
                        )}
                    </div>
                </div>

                {/* Centre fields */}
                <div className="flex items-center gap-6">
                    {date !== undefined && (
                        <div className="flex items-center gap-2">
                            <Label className="text-[10px] font-black uppercase text-slate-400 tracking-tighter">
                                {dateLabel}
                            </Label>
                            {canEditDateTime && onDateChange ? (
                                <Input
                                    type="date"
                                    value={date}
                                    onChange={(e) => onDateChange(e.target.value)}
                                    className="h-8 py-0 text-xs w-36 bg-slate-800 border-slate-700 text-white font-bold focus:ring-primary/50"
                                />
                            ) : (
                                <Badge variant="outline" className="h-8 px-3 text-xs font-bold bg-slate-800 text-white border-slate-700">
                                    {date ? format(new Date(`${date}T00:00:00`), 'dd-MM-yyyy') : '—'}
                                </Badge>
                            )}
                        </div>
                    )}
                    {time !== undefined && (
                        <div className="flex items-center gap-2">
                            <Label className="text-[10px] font-black uppercase text-slate-400 tracking-tighter">
                                {timeLabel}
                            </Label>
                            {canEditDateTime && onTimeChange ? (
                                <Input
                                    type="time"
                                    value={time}
                                    onChange={(e) => onTimeChange(e.target.value)}
                                    className="h-8 py-0 text-xs w-28 bg-slate-800 border-slate-700 text-white font-bold focus:ring-primary/50"
                                />
                            ) : (
                                <Badge variant="outline" className="h-8 px-3 text-xs font-bold bg-slate-800 text-white border-slate-700">
                                    {time || '—'}
                                </Badge>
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
                            size="sm"
                            variant="outline"
                            className="h-9 px-4 bg-transparent text-white border-slate-600 hover:bg-slate-800 hover:text-white"
                            onClick={onCancel}
                        >
                            Cancel
                        </Button>
                    )}
                    {primaryAction && (
                        <Button
                            size="sm"
                            onClick={primaryAction.onClick}
                            disabled={primaryAction.disabled || primaryAction.loading}
                            className="h-9 gap-2 px-6 bg-emerald-500 hover:bg-emerald-600 text-white shadow-[0_0_15px_rgba(16,185,129,0.3)] transition-all border-none disabled:opacity-40 disabled:shadow-none disabled:cursor-not-allowed"
                        >
                            {primaryAction.loading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : PrimaryIcon ? (
                                <PrimaryIcon className="w-4 h-4" />
                            ) : (
                                <CheckCircle2 className="w-4 h-4" />
                            )}
                            <span className="text-xs font-black uppercase tracking-widest">
                                {primaryAction.label}
                            </span>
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
                <div className="px-4 py-1.5 bg-card border-t flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-muted-foreground shrink-0">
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
