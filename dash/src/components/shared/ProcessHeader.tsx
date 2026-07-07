import * as React from "react"
import type { ComponentType } from 'react'
type IconComponent = ComponentType<{ size?: number | string; className?: string }>
import { cn } from "@/lib/utils"

export interface ProcessHeaderProps {
  icon: IconComponent
  title: string
  subtitle?: string
  actions?: React.ReactNode
  children?: React.ReactNode
  className?: string
}

export interface ProcessHeaderTimestampProps {
  icon: IconComponent
  label: string
  value: string
}

export function ProcessHeaderTimestamp({
  icon: Icon,
  label,
  value,
}: ProcessHeaderTimestampProps) {
  return (
    <div className="flex flex-col items-end gap-0.5">
      <label className="text-mini text-muted-foreground flex items-center gap-1">
        <Icon className="h-3 w-3" aria-hidden="true" /> {label}
      </label>
      <span className="font-medium text-sm text-foreground tabular">
        {value}
      </span>
    </div>
  )
}

export function ProcessHeader({
  icon: Icon,
  title,
  subtitle,
  actions,
  children,
  className,
}: ProcessHeaderProps) {
  return (
    <header
      className={cn(
        "px-4 py-3 bg-card border-b border-border space-y-3",
        className
      )}
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="size-9 flex items-center justify-center bg-primary text-primary-foreground rounded-sm shrink-0">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-0.5">
            <h2 className="text-base font-semibold leading-tight text-foreground">
              {title}
            </h2>
            {subtitle && (
              <div className="text-mini text-muted-foreground">
                {subtitle}
              </div>
            )}
          </div>
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  )
}
