import * as React from "react"
import type { ComponentType } from 'react'
type IconComponent = ComponentType<{ size?: number | string; className?: string }>
import { cn } from "@/lib/utils"

export interface EmptyStateProps {
  icon: IconComponent
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col items-center justify-center text-center p-8 text-muted-foreground",
        className
      )}
    >
      <Icon className="h-10 w-10 mb-3 opacity-30" aria-hidden="true" />
      <span className="font-bold uppercase tracking-widest text-sm">
        {title}
      </span>
      {description && (
        <p className="mt-1 text-xs font-medium opacity-70 max-w-sm">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
