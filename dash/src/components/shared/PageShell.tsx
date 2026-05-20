import * as React from "react"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Separator } from "@/components/ui/separator"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
} from "@/components/ui/breadcrumb"
import { ConnectivityStatus } from "@/components/shared/ConnectivityStatus"
import { UserBadge } from "@/components/shared/UserBadge"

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
      <header className="flex h-14 shrink-0 items-center gap-2 hairline-b bg-background px-4">
        <div className="flex items-center gap-2 flex-1">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 h-4" />
          <Breadcrumb>
            <BreadcrumbList>
              {breadcrumb.map((item, index) => {
                const isLast = index === breadcrumb.length - 1
                return (
                  <BreadcrumbItem key={`${item.label}-${index}`}>
                    {isLast || !item.onClick ? (
                      <BreadcrumbPage className="text-sm font-semibold text-foreground">
                        {item.label}
                      </BreadcrumbPage>
                    ) : (
                      <button
                        type="button"
                        onClick={item.onClick}
                        className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                      >
                        {item.label}
                      </button>
                    )}
                  </BreadcrumbItem>
                )
              })}
            </BreadcrumbList>
          </Breadcrumb>
        </div>
        <div className="flex items-center gap-3">
          <ConnectivityStatus />
          <UserBadge />
        </div>
      </header>
      <div className="flex-1 overflow-hidden bg-muted">{children}</div>
    </div>
  )
}
