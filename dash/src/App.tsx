import { FrappeProvider, useFrappeAuth } from 'frappe-react-sdk'
import { SidebarProvider, SidebarInset, SidebarTrigger } from "@/components/ui/sidebar"
import { Separator } from "@/components/ui/separator"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
} from "@/components/ui/breadcrumb"
import { AppSidebar } from "@/components/app-sidebar"
import { ThemeToggle } from "@/components/theme-toggle"
import { LoginPage } from "@/pages/LoginPage"
import SettingsPage from "@/pages/SettingsPage"
import HistoryPage from "@/pages/HistoryPage"
import { ConnectivityStatus } from "@/components/shared/ConnectivityStatus"
import { getProcessComponent } from "@/lib/processRegistry"
import { QuickActions } from "@/components/dashboard/QuickActions"
import { ActivityPulse } from "@/components/dashboard/ActivityPulse"
import { ShiftProgress } from "@/components/dashboard/ShiftProgress"
import { MaterialWatch } from "@/components/dashboard/MaterialWatch"
import { SyncHealth } from "@/components/dashboard/SyncHealth"
import { useEffect, useState } from 'react'
import { useFrappeGetCall } from 'frappe-react-sdk'

type Page = 'dashboard' | 'process' | 'settings' | 'history'

interface AppState {
  activePage: Page
  processCode?: string
}

interface ProcessComponentLoaderProps {
  processCode?: string
  onComplete?: (data: any) => void
  onCancel?: () => void
}

function ProcessComponentLoader({ processCode, onComplete, onCancel }: ProcessComponentLoaderProps) {
  // Fetch process template from database to get component_name
  const { data, error, isLoading } = useFrappeGetCall(
    'frappe.client.get_value',
    {
      doctype: 'Console Process Template',
      filters: JSON.stringify({ process_code: processCode }),
      fieldname: JSON.stringify(['component_name', 'entry_role', 'output_doctypes'])
    },
    processCode ? undefined : null, // Don't fetch if no processCode
    {
      revalidateOnFocus: false
    }
  )

  if (isLoading) {
    return <div className="flex items-center justify-center h-full">Loading process...</div>
  }

  if (error) {
    return <div className="flex items-center justify-center h-full text-red-500">Error loading process: {error.message}</div>
  }

  // Get the component to render
  const componentName = data?.message?.component_name
  const ProcessComponent = getProcessComponent(componentName)

  return (
    <ProcessComponent
      processCode={processCode || ''}
      onComplete={onComplete}
      onCancel={onCancel}
    />
  )
}

function DashboardContent({ onNavigate }: { onNavigate: (page: Page, processCode?: string) => void }) {
  return (
    <div className="flex flex-1 flex-col h-full bg-slate-950/20">
      {/* Header with Breadcrumb */}
      <header className="flex h-16 shrink-0 items-center gap-2 border-b bg-background/50 px-4 backdrop-blur-sm">
        <div className="flex items-center gap-2 flex-1">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 h-4" />
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbPage className="font-black uppercase tracking-widest text-xs">Command Center</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </div>
        <div className="flex items-center gap-4">
          <ConnectivityStatus />
          <ThemeToggle />
        </div>
      </header>

      {/* Main Dashboard Grid */}
      <main className="flex-1 overflow-auto p-4 lg:p-6 custom-scrollbar">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 max-w-[1600px] mx-auto">

          {/* Left Column: Awareness & Pulse (8/12) */}
          <div className="lg:col-span-8 flex flex-col gap-6">

            {/* Top Row: Numeric Stats (Existing) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-emerald-900/10 border-4 border-emerald-900/30 p-4 transition-all hover:bg-emerald-900/20">
                <div className="text-3xl font-black tabular-nums text-emerald-500">761</div>
                <div className="text-[10px] uppercase font-black tracking-tighter opacity-70 mt-1">Active Bins</div>
              </div>
              <div className="bg-blue-900/10 border-4 border-blue-900/30 p-4 transition-all hover:bg-blue-900/20">
                <div className="text-3xl font-black tabular-nums text-blue-500">505</div>
                <div className="text-[10px] uppercase font-black tracking-tighter opacity-70 mt-1">Unique Batches</div>
              </div>
              <div className="bg-purple-900/10 border-4 border-purple-900/30 p-4 transition-all hover:bg-purple-900/20">
                <div className="text-3xl font-black tabular-nums text-purple-500">121</div>
                <div className="text-[10px] uppercase font-black tracking-tighter opacity-70 mt-1">Unique Items</div>
              </div>
              <div className="bg-orange-900/10 border-4 border-orange-900/30 p-4 transition-all hover:bg-orange-900/20">
                <div className="text-3xl font-black tabular-nums text-orange-500">105</div>
                <div className="text-[10px] uppercase font-black tracking-tighter opacity-70 mt-1">Racks in Use</div>
              </div>
            </div>

            {/* Middle Row: Live Pulse & Shift Progress */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <ActivityPulse />
              <div className="flex flex-col gap-6">
                <ShiftProgress />
                <div className="flex-1 p-6 border-4 border-primary/10 bg-primary/5 flex flex-col justify-center">
                  <h3 className="text-lg font-black uppercase tracking-tighter mb-2">Industrial Policy</h3>
                  <p className="text-[11px] font-bold opacity-70 leading-relaxed uppercase">
                    All shopfloor transitions must be logged in real-time. Scan barcodes for 100% accuracy. Zero-shadow mode active for visibility.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Actions & Alerts (4/12) */}
          <div className="lg:col-span-4 flex flex-col gap-6">

            {/* Quick Actions Grid */}
            <section className="flex flex-col gap-3">
              <h4 className="text-[10px] font-bold uppercase tracking-[0.2em] opacity-50 ml-1">Quick Start Commands</h4>
              <QuickActions onNavigate={onNavigate} />
            </section>

            {/* Critical Alerts */}
            <MaterialWatch />

            {/* System Pulse */}
            <SyncHealth />

          </div>
        </div>
      </main>
    </div>
  )
}

function App() {
  const { currentUser, isLoading } = useFrappeAuth()
  const [authChecked, setAuthChecked] = useState(false)
  const [appState, setAppState] = useState<AppState>({
    activePage: 'dashboard',
  })


  useEffect(() => {
    const theme = localStorage.getItem('theme') || 'dark'
    document.documentElement.classList.add(theme)
  }, [])

  // Force re-check auth state after a short delay
  useEffect(() => {
    if (!authChecked && !isLoading) {
      const timer = setTimeout(() => {
        setAuthChecked(true)
      }, 100)
      return () => clearTimeout(timer)
    }
  }, [authChecked, isLoading])

  // Listen for navigation events from sidebar
  useEffect(() => {
    const handleNavigation = (event: CustomEvent) => {
      const { page, processCode } = event.detail
      setAppState({ activePage: page, processCode })
    }

    window.addEventListener('navigate' as any, handleNavigation)
    return () => window.removeEventListener('navigate' as any, handleNavigation)
  }, [])

  const handleNavigate = (page: Page, processCode?: string) => {
    setAppState({ activePage: page, processCode })
  }

  const handleWorkflowComplete = () => {
    setAppState({ activePage: 'dashboard' })
  }

  const handleWorkflowCancel = () => {
    setAppState({ activePage: 'dashboard' })
  }

  // Show loading state
  if (isLoading || !authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted">
        <div className="text-lg">Loading...</div>
      </div>
    )
  }

  // Show login page if not authenticated
  if (!currentUser) {
    return <LoginPage />
  }

  // Authenticated - show main app
  return (
    <SidebarProvider>
      <AppSidebar onNavigate={handleNavigate} />
      <SidebarInset>
        {appState.activePage === 'dashboard' && (
          <DashboardContent onNavigate={handleNavigate} />
        )}

        {appState.activePage === 'settings' && (
          <SettingsPage />
        )}

        {appState.activePage === 'history' && (
          <>
            {/* Header with Breadcrumb */}
            <header className="flex h-16 shrink-0 items-center gap-2 border-b px-4">
              <div className="flex items-center gap-2 flex-1">
                <SidebarTrigger className="-ml-1" />
                <Separator orientation="vertical" className="mr-2 h-4" />
                <Breadcrumb>
                  <BreadcrumbList>
                    <BreadcrumbItem>
                      <button
                        onClick={() => handleNavigate('dashboard')}
                        className="text-muted-foreground hover:text-foreground transition-colors"
                      >
                        Dashboard
                      </button>
                    </BreadcrumbItem>
                    <BreadcrumbItem>
                      <BreadcrumbPage>Transaction History</BreadcrumbPage>
                    </BreadcrumbItem>
                  </BreadcrumbList>
                </Breadcrumb>
                <div className="flex items-center gap-4">
                  <ConnectivityStatus />
                  <ThemeToggle />
                </div>
              </div>
            </header>
            <div className="flex-1 overflow-hidden">
              <HistoryPage />
            </div>
          </>
        )}

        {appState.activePage === 'process' && appState.processCode && (
          <>
            {/* Header with Breadcrumb */}
            <header className="flex h-16 shrink-0 items-center gap-2 border-b px-4">
              <div className="flex items-center gap-2 flex-1">
                <SidebarTrigger className="-ml-1" />
                <Separator orientation="vertical" className="mr-2 h-4" />
                <Breadcrumb>
                  <BreadcrumbList>
                    <BreadcrumbItem>
                      <button
                        onClick={() => handleNavigate('dashboard')}
                        className="text-muted-foreground hover:text-foreground transition-colors"
                      >
                        Dashboard
                      </button>
                    </BreadcrumbItem>
                    <BreadcrumbItem>
                      <BreadcrumbPage>
                        {appState.processCode === 'MIXING_PROCESS' ? 'Mixing Process Entry' : appState.processCode === 'COMPOUND_INSPECTION' ? 'Compound Inspection' : 'Process Entry'}
                      </BreadcrumbPage>
                    </BreadcrumbItem>
                  </BreadcrumbList>
                </Breadcrumb>
                <div className="flex items-center gap-4">
                  <ConnectivityStatus />
                  <ThemeToggle />
                </div>
              </div>
            </header>

            {/* Process Content */}
            <div className="flex-1 p-0 overflow-hidden">
              <ProcessComponentLoader
                processCode={appState.processCode}
                onComplete={handleWorkflowComplete}
                onCancel={handleWorkflowCancel}
              />
            </div>
          </>
        )}
      </SidebarInset>
    </SidebarProvider>
  )
}

export default function RootApp() {
  const getSiteName = () => {
    // @ts-ignore
    if (window.frappe?.boot?.versions?.frappe.startsWith('14')) {
      return import.meta.env.VITE_SITE_NAME
    }
    // @ts-ignore
    else {
      // @ts-ignore
      return window.frappe?.boot?.sitename ?? import.meta.env.VITE_SITE_NAME
    }
  }

  return (
    <FrappeProvider
      url={import.meta.env.VITE_FRAPPE_PATH ?? ''}
      socketPort={import.meta.env.VITE_SOCKET_PORT ? import.meta.env.VITE_SOCKET_PORT : undefined}
      siteName={getSiteName()}
    >
      <App />
    </FrappeProvider>
  )
}
