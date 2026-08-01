import * as React from "react"
import type { ComponentType } from 'react'

type IconComponent = ComponentType<{ size?: number | string }>

export interface EmptyStateProps {
  icon: IconComponent
  title: string
  description?: string
  action?: React.ReactNode
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: EmptyStateProps) {
  return (
    <div role="status" className="spp-empty-state">
      <Icon size={40} aria-hidden="true" />
      <p className="spp-section-title">{title}</p>
      {description && (
        <p className="spp-text-secondary">{description}</p>
      )}
      {action && <div>{action}</div>}
    </div>
  )
}
