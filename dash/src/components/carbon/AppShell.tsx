import { type ReactNode, useState } from "react"
import { useFrappeGetCall } from "frappe-react-sdk"
import {
  Header,
  HeaderName,
  HeaderGlobalBar,
  HeaderMenuButton,
  SideNav,
  SideNavItems,
  SideNavLink,
  SideNavMenu,
  SideNavMenuItem,
  Content,
} from "@carbon/react"
import {
  Home,
  Settings,
  Box,
  ChartBar,
  Chemistry,
  Layers,
  Calendar,
  Industry,
  Security,
  Delivery,
  Task,
  Flash,
  Scales,
  Growth,
  Package,
} from "@carbon/icons-react"
import { ConnectivityStatus } from "@/components/shared/ConnectivityStatus"
import { UserBadge } from "@/components/shared/UserBadge"

type Page = "dashboard" | "process" | "settings" | "history" | "review" | "stock" | "wmt"

// Maps the icon string stored on Console Process Template / Category to a Carbon icon
const ICON_MAP: Record<string, React.ComponentType<{ size?: number }>> = {
  TrendingUp: Growth,
  FlaskConical: Chemistry,
  Layers,
  Package,
  BarChart3: ChartBar,
  Planning: Calendar,
  Mixing: Chemistry,
  Production: Industry,
  Quality: Security,
  Packing: Box,
  Logistics: Delivery,
  "Compound Inspection": Task,
  "Moulding Production": Flash,
}

interface ProcessItem {
  process_code: string
  template_name: string
  icon: string
  component_name: string
}

interface ProcessGroup {
  title: string
  items: ProcessItem[]
}

export interface AppShellProps {
  onNavigate: (page: Page, processCode?: string) => void
  children: ReactNode
}

export function AppShell({ onNavigate, children }: AppShellProps) {
  const [sideNavExpanded, setSideNavExpanded] = useState(true)

  const { data, isLoading } = useFrappeGetCall<any>(
    "shree_polymer_console.shree_polymer_console.api.get_active_processes",
    {},
    undefined,
    { revalidateOnFocus: true, revalidateOnReconnect: true }
  )

  const processGroups: ProcessGroup[] = data?.message?.groups ?? []

  const navigate = (page: Page, processCode?: string) => () => onNavigate(page, processCode)

  return (
    <>
      <Header aria-label="SPP Console">
        <HeaderMenuButton
          aria-label={sideNavExpanded ? "Close menu" : "Open menu"}
          isCollapsible
          isActive={sideNavExpanded}
          onClick={() => setSideNavExpanded((expanded) => !expanded)}
        />
        <HeaderName href="#" prefix="Shree Polymer" onClick={navigate("dashboard")}>
          MES Console
        </HeaderName>
        <HeaderGlobalBar>
          <div className="flex items-center gap-3 pr-3">
            <ConnectivityStatus />
            <UserBadge />
          </div>
        </HeaderGlobalBar>
      </Header>

      <SideNav
        aria-label="Side navigation"
        expanded={sideNavExpanded}
        isPersistent
        isChildOfHeader
        onOverlayClick={() => setSideNavExpanded(false)}
      >
        <SideNavItems>
          <SideNavLink renderIcon={Home} href="#" onClick={navigate("dashboard")}>
            Dashboard
          </SideNavLink>

          {isLoading ? (
            <SideNavMenu renderIcon={Growth} title="Production">
              <SideNavMenuItem href="#">Loading…</SideNavMenuItem>
            </SideNavMenu>
          ) : (
            processGroups.map((group) => (
              <SideNavMenu
                key={group.title}
                renderIcon={ICON_MAP[group.title] ?? Growth}
                title={group.title}
              >
                {group.items.map((proc) => (
                  <SideNavMenuItem
                    key={proc.process_code}
                    href="#"
                    onClick={navigate("process", proc.process_code)}
                  >
                    {proc.template_name}
                  </SideNavMenuItem>
                ))}
              </SideNavMenu>
            ))
          )}

          <SideNavMenu renderIcon={ChartBar} title="Reports">
            <SideNavMenuItem href="#" onClick={navigate("history")}>
              Audit Logs
            </SideNavMenuItem>
            <SideNavMenuItem href="#" onClick={navigate("history")}>
              Transactions
            </SideNavMenuItem>
            <SideNavMenuItem href="#" onClick={navigate("review")}>
              Inspection Review
            </SideNavMenuItem>
          </SideNavMenu>
          <SideNavLink renderIcon={Scales} href="#" onClick={navigate("wmt")}>
            Weight Mismatch
          </SideNavLink>
          <SideNavLink renderIcon={Box} href="#" onClick={navigate("stock")}>
            Stock Explorer
          </SideNavLink>
          <SideNavLink renderIcon={Settings} href="#" onClick={navigate("settings")}>
            Settings
          </SideNavLink>
        </SideNavItems>
      </SideNav>

      <Content className="h-[calc(100vh-3rem)] overflow-hidden p-0">{children}</Content>
    </>
  )
}
