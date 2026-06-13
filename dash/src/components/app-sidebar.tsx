"use client"

import * as React from "react"
import { useFrappeGetCall } from "frappe-react-sdk"
import {
  Home,
  Settings2,
  Package,
  TrendingUp,
  BarChart3,
  FlaskConical,
  Layers,
  Loader2,
  Calendar,
  Factory,
  ShieldCheck,
  Box,
  Truck,
  ClipboardCheck,
  Zap,
  Scale,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"

import { NavMain } from "@/components/nav-main"
import { NavUser } from "@/components/nav-user"
import { TeamSwitcher } from "@/components/team-switcher"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
} from "@/components/ui/sidebar"

// ─── Icon map — maps the string stored on Console Process Template or Category to a Lucide component ──
const ICON_MAP: Record<string, LucideIcon> = {
  TrendingUp,
  FlaskConical,
  Layers,
  Package,
  BarChart3,
  Planning: Calendar,
  Mixing: FlaskConical,
  Production: Factory,
  Quality: ShieldCheck,
  Packing: Box,
  Logistics: Truck,
  "Compound Inspection": ClipboardCheck,
  "Moulding Production": Zap,
}

// ─── Static nav items (non-process pages) ────────────────────────────────────
const STATIC_TOP: any[] = [
  {
    title: "Dashboard",
    url: "/",
    icon: Home,
    isActive: true,
  },
]

const STATIC_BOTTOM: any[] = [
  {
    title: "Reports",
    url: "#",
    icon: BarChart3,
    items: [
      { title: "Audit Logs", url: "/audit" },
      { title: "Transactions", url: "/transactions" },
      { title: "Inspection Review", url: "/review" },
    ],
  },
  {
    title: "Weight Mismatch",
    url: "/wmt",
    icon: Scale,
  },
  {
    title: "Stock Explorer",
    url: "/stock",
    icon: Package,
  },
  {
    title: "Settings",
    url: "/settings",
    icon: Settings2,
  },
]

// ─── Types ────────────────────────────────────────────────────────────────────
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

interface AppSidebarProps extends React.ComponentProps<typeof Sidebar> {
  onNavigate?: (page: "dashboard" | "process" | "settings" | "history" | "review" | "stock" | "wmt", processCode?: string) => void
}

// ─── Component ────────────────────────────────────────────────────────────────
export function AppSidebar({ onNavigate, ...props }: AppSidebarProps) {

  // Fetch active process templates from backend
  const { data, isLoading } = useFrappeGetCall<any>(
    "shree_polymer_console.shree_polymer_console.api.get_active_processes",
    {},
    undefined,
    { revalidateOnFocus: true, revalidateOnReconnect: true }
  )

  // Build nav groups from API response (or fall back to empty while loading)
  const processGroups: ProcessGroup[] = data?.message?.groups ?? []

  // Convert each process group into a nav item group
  const dynamicGroups = processGroups.map((group: ProcessGroup) => ({
    title: group.title,
    url: "#",
    icon: ICON_MAP[group.title] ?? TrendingUp,  // map group title to an icon
    items: group.items.map((proc: ProcessItem) => ({
      title: proc.template_name,
      url: `/process/${proc.process_code}`,
      icon: ICON_MAP[proc.icon] ?? Layers,
    })),
  }))

  // Full nav: static top + dynamic process groups + static bottom
  const navItems = [
    ...STATIC_TOP,
    ...(isLoading
      ? [{
        title: "Production",
        url: "#",
        icon: TrendingUp,
        items: [{ title: "Loading…", url: "#", disabled: true }],
      }]
      : dynamicGroups),
    ...STATIC_BOTTOM,
  ]

  // ── Click handler — handles both static and dynamic URLs ──────────────────
  const handleItemClick = (url: string) => {
    if (url === "/") {
      onNavigate?.("dashboard")
    } else if (url === "/settings") {
      onNavigate?.("settings")
    } else if (url === "/stock") {
      onNavigate?.("stock")
    } else if (url === "/transactions" || url === "/audit") {
      onNavigate?.("history")
    } else if (url === "/review") {
      onNavigate?.("review")
    } else if (url === "/wmt") {
      onNavigate?.("wmt")
    } else if (url.startsWith("/process/")) {
      // Dynamic process route — e.g. /process/COMPOUND_INSPECTION
      const processCode = url.replace("/process/", "")
      onNavigate?.("process", processCode)
    }
  }

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <TeamSwitcher teams={[{ name: "Shree Polymer", logo: Package, plan: "MES Console" }]} />
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={navItems} onItemClick={handleItemClick} />
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
