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
    <div className="flex flex-1 flex-col h-full">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-background px-4">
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
      <div className="flex-1 overflow-hidden bg-muted">{children}</div>
    </div>
  )
}
