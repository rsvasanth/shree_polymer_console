import * as React from "react"
import { WarningAlt, Renew } from '@carbon/icons-react'
import type { ComponentType } from 'react'
import { cn } from "@/lib/utils"
import { Button } from '@carbon/react'

type IconComponent = ComponentType<{ size?: number | string; className?: string }>

export interface ErrorStateProps {
  title: string
  description?: string
  icon?: IconComponent
  onRetry?: () => void
  retryLabel?: string
  className?: string
}

export function ErrorState({
  title,
  description,
  icon: Icon = WarningAlt,
  onRetry,
  retryLabel = "Retry",
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center text-center p-8 text-destructive",
        className
      )}
    >
      <Icon className="h-10 w-10 mb-3" aria-hidden="true" />
      <span className="font-bold uppercase tracking-widest text-sm">
        {title}
      </span>
      {description && (
        <p className="mt-1 text-xs font-medium text-muted-foreground max-w-sm">
          {description}
        </p>
      )}
      {onRetry && (
        <Button
          kind="tertiary"
          size="sm"
          onClick={onRetry}
          className="mt-4"
          renderIcon={Renew}
        >
          {retryLabel}
        </Button>
      )}
    </div>
  )
}
