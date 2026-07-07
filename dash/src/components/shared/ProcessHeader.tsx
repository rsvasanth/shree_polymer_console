import * as React from "react"
import type { ComponentType } from 'react'

type IconComponent = ComponentType<{ size?: number | string }>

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
    <div className="spp-kv">
      <span className="spp-kv__label">
        <Icon size={12} aria-hidden="true" /> {label}
      </span>
      <span className="spp-kv__value">{value}</span>
    </div>
  )
}

export function ProcessHeader({
  icon: Icon,
  title,
  subtitle,
  actions,
  children,
}: ProcessHeaderProps) {
  return (
    <header className="spp-process-header">
      <div className="spp-process-header__title-block">
        <span className="spp-process-header__icon">
          <Icon size={20} aria-hidden="true" />
        </span>
        <div>
          <h2 className="spp-process-header__title">{title}</h2>
          {subtitle && (
            <p className="spp-process-header__subtitle">{subtitle}</p>
          )}
        </div>
      </div>
      {actions && (
        <div className="spp-process-header__actions">{actions}</div>
      )}
      {children && <div>{children}</div>}
    </header>
  )
}
