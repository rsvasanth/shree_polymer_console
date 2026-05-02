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
import { ThemeToggle } from "@/components/theme-toggle"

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
      <header className="flex h-16 shrink-0 items-center gap-2 border-b bg-background/50 px-4 backdrop-blur-sm">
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
                      <BreadcrumbPage className="font-black uppercase tracking-widest text-xs">
                        {item.label}
                      </BreadcrumbPage>
                    ) : (
                      <button
                        type="button"
                        onClick={item.onClick}
                        className="text-muted-foreground hover:text-foreground transition-colors"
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
        <div className="flex items-center gap-4">
          <ConnectivityStatus />
          <UserBadge />
          <ThemeToggle />
        </div>
      </header>
      <div className="flex-1 overflow-hidden">{children}</div>
    </div>
  )
}
