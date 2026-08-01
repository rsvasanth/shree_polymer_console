import * as React from "react"
import { Breadcrumb, BreadcrumbItem } from "@carbon/react"

export interface PageBreadcrumbItem {
  label: string
  onClick?: () => void
}

export interface PageShellProps {
  breadcrumb: PageBreadcrumbItem[]
  children: React.ReactNode
}

export function PageShell({ breadcrumb, children }: PageShellProps) {
  return (
    <div className="spp-process-screen">
      <header className="spp-process-header">
        <Breadcrumb noTrailingSlash>
          {breadcrumb.map((item, index) => {
            const isLast = index === breadcrumb.length - 1
            return (
              <BreadcrumbItem
                key={`${item.label}-${index}`}
                isCurrentPage={isLast || !item.onClick}
                href={isLast || !item.onClick ? undefined : "#"}
                onClick={(event: React.MouseEvent) => {
                  if (!isLast && item.onClick) {
                    event.preventDefault()
                    item.onClick()
                  }
                }}
              >
                {item.label}
              </BreadcrumbItem>
            )
          })}
        </Breadcrumb>
      </header>
      <div className="spp-process-body spp-process-body--scrollable">{children}</div>
    </div>
  )
}
