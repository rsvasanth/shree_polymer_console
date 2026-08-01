import * as React from "react"
import { WarningAlt, Renew } from '@carbon/icons-react'
import type { ComponentType } from 'react'
import { Button } from '@carbon/react'

type IconComponent = ComponentType<{ size?: number | string }>

export interface ErrorStateProps {
  title: string
  description?: string
  icon?: IconComponent
  onRetry?: () => void
  retryLabel?: string
}

export function ErrorState({
  title,
  description,
  icon: Icon = WarningAlt,
  onRetry,
  retryLabel = "Retry",
}: ErrorStateProps) {
  return (
    <div role="alert" className="spp-empty-state">
      <Icon size={40} aria-hidden="true" />
      <p className="spp-section-title">{title}</p>
      {description && (
        <p className="spp-text-secondary">{description}</p>
      )}
      {onRetry && (
        <Button
          kind="tertiary"
          size="sm"
          onClick={onRetry}
          renderIcon={Renew}
        >
          {retryLabel}
        </Button>
      )}
    </div>
  )
}
