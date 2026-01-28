"use client"

import * as React from "react"
import {
  Home,
  Receipt,
  History,
  Settings2,
  Package,
  TrendingUp,
  BarChart3,
} from "lucide-react"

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

// MES Console Data
const data = {
  teams: [
    {
      name: "Shree Polymer",
      logo: Package,
      plan: "MES Console",
    },
  ],
  navMain: [
    {
      title: "Dashboard",
      url: "/",
      icon: Home,
      isActive: true,
    },
    {
      title: "Production",
      url: "#",
      icon: TrendingUp,
      items: [
        {
          title: "Mixing Process",
          url: "/mixing",
        },
      ],
    },
    {
      title: "Reports",
      url: "#",
      icon: BarChart3,
      items: [
        {
          title: "Audit Logs",
          url: "/audit",
        },
        {
          title: "Transactions",
          url: "/transactions",
        },
      ],
    },
    {
      title: "Settings",
      url: "/settings",
      icon: Settings2,
    },
  ],
}

interface AppSidebarProps extends React.ComponentProps<typeof Sidebar> {
  onNavigate?: (page: 'dashboard' | 'process' | 'settings' | 'history', processCode?: string) => void
  isSystemManager?: boolean
}

export function AppSidebar({ onNavigate, isSystemManager, ...props }: AppSidebarProps) {
  const handleItemClick = (url: string) => {
    if (url === '/mixing') {
      onNavigate?.('process', 'MIXING_PROCESS')
    } else if (url === '/') {
      onNavigate?.('dashboard')
    } else if (url === '/settings') {
      onNavigate?.('settings')
    } else if (url === '/transactions') {
      onNavigate?.('history')
    }
  }

  // Filter nav items based on role
  const navItems = data.navMain.filter(item => {
    if (item.title === 'Settings') {
      return !!isSystemManager
    }
    return true
  })

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <TeamSwitcher teams={data.teams} />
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
