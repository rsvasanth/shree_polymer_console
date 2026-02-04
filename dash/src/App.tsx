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
import { getProcessComponent } from "@/lib/processRegistry"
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
    <>
      {/* Header with Breadcrumb */}
      <header className="flex h-16 shrink-0 items-center gap-2 border-b px-4">
        <div className="flex items-center gap-2 flex-1">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 h-4" />
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbPage>Dashboard</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </div>
        <ThemeToggle />
      </header>

      {/* Main Content */}
      <div className="flex flex-1 flex-col gap-4 p-4 pt-0">
        {/* Stats Grid */}
        <div className="grid auto-rows-min gap-4 md:grid-cols-4 mt-4">
          <div className="stat-success rounded-xl p-4 shadow-sm">
            <div className="text-3xl font-bold">761</div>
            <div className="text-xs uppercase opacity-90 mt-1">Active Bins</div>
          </div>
          <div className="stat-blue rounded-xl p-4 shadow-sm">
            <div className="text-3xl font-bold">505</div>
            <div className="text-xs uppercase opacity-90 mt-1">Unique Batches</div>
          </div>
          <div className="stat-purple rounded-xl p-4 shadow-sm">
            <div className="text-3xl font-bold">121</div>
            <div className="text-xs uppercase opacity-90 mt-1">Unique Items</div>
          </div>
          <div className="stat-orange rounded-xl p-4 shadow-sm">
            <div className="text-3xl font-bold">105</div>
            <div className="text-xs uppercase opacity-90 mt-1">Racks in Use</div>
          </div>
        </div>

        {/* Content Area */}
        <div className="min-h-[100vh] flex-1 rounded-xl bg-muted/50 p-4">
          <div className="rounded-xl bg-card p-6 shadow-sm">
            <h2 className="text-2xl font-bold mb-2">Welcome to MES Console</h2>
            <p className="text-muted-foreground">
              Select an operation from the sidebar to begin your shopfloor tasks.
            </p>
          </div>
        </div>
      </div>
    </>
  )
}

function App() {
  const { currentUser, isLoading } = useFrappeAuth()
  const [authChecked, setAuthChecked] = useState(false)
  const [appState, setAppState] = useState<AppState>({
    activePage: 'dashboard',
  })

  // Check if user is System Manager or Administrator
  const getRoles = (): string[] => {
    // 1. From window.frappe (standard Frappe boot)
    // @ts-ignore
    const bootRoles = window.frappe?.boot?.user_roles || window.frappe?.user_roles || [];

    // 2. From currentUser object (frappe-react-sdk)
    let userRoles: string[] = [];
    if (currentUser && typeof currentUser !== 'string') {
      if (Array.isArray(currentUser.roles)) {
        userRoles = currentUser.roles;
      } else if (typeof currentUser.roles === 'string') {
        // Handle comma-separated string from custom Console User doctype
        userRoles = currentUser.roles.split(',').map((r: string) => r.trim());
      }
    }

    return [...new Set([...bootRoles, ...userRoles])];
  };

  const roles = getRoles();
  const isSystemManager = !!(
    currentUser &&
    (
      roles.includes('System Manager') ||
      roles.includes('Administrator') ||
      // Email or username based fallback
      (typeof currentUser === 'string'
        ? (currentUser.toLowerCase() === 'administrator')
        : (currentUser.email?.toLowerCase() === 'administrator' || currentUser.name?.toLowerCase() === 'administrator')
      )
    )
  );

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
      <AppSidebar onNavigate={handleNavigate} isSystemManager={isSystemManager} />
      <SidebarInset>
        {appState.activePage === 'dashboard' && (
          <DashboardContent onNavigate={handleNavigate} />
        )}

        {appState.activePage === 'settings' && isSystemManager && (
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
              </div>
              <ThemeToggle />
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
                        {appState.processCode === 'MIXING_PROCESS' ? 'Mixing Process Entry' : 'Process Entry'}
                      </BreadcrumbPage>
                    </BreadcrumbItem>
                  </BreadcrumbList>
                </Breadcrumb>
              </div>
              <ThemeToggle />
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
