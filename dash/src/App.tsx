import { FrappeProvider, useFrappeAuth } from 'frappe-react-sdk'
import { Stack, InlineLoading, InlineNotification } from '@carbon/react'
import { AppShell } from "@/components/carbon/AppShell"
import { LoginPage } from "@/pages/LoginPage"
import SettingsPage from "@/pages/SettingsPage"
import HistoryPage from "@/pages/HistoryPage"
import StockExplorerPage from "@/pages/StockExplorerPage"
import TraceabilityPage from "@/pages/TraceabilityPage"
import ProductionAnalysisPage from "@/pages/ProductionAnalysisPage"
import WeightMismatchTrackerPage from "@/pages/WeightMismatchTrackerPage"
import InspectionReview from "@/components/processes/InspectionReview"
import { getProcessComponent } from "@/lib/processRegistry"
import { KpiTiles } from "@/components/dashboard/KpiTiles"
import { ProductionTrendChart } from "@/components/dashboard/ProductionTrendChart"
import { SyncStatusDonut } from "@/components/dashboard/SyncStatusDonut"
import { ProcessBreakdownChart } from "@/components/dashboard/ProcessBreakdownChart"
import { ShiftGauge } from "@/components/dashboard/ShiftGauge"
import { useDashboardMetrics } from "@/hooks/useDashboardMetrics"
import { useCarbonTheme } from "@/components/carbon/ThemeProvider"
import { PageShell, type PageBreadcrumbItem } from "@/components/shared/PageShell"
import { useEffect, useState } from 'react'
import { useFrappeGetCall } from 'frappe-react-sdk'

type Page = 'dashboard' | 'process' | 'settings' | 'history' | 'review' | 'stock' | 'wmt' | 'trace' | 'analysis'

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
    return <div className="spp-empty-state"><InlineLoading description="Loading process…" /></div>
  }

  if (error) {
    return <div className="spp-empty-state"><InlineNotification kind="error" lowContrast hideCloseButton title="Error loading process" subtitle={error.message} /></div>
  }

  // Try component_name first (e.g. "MasterBatchMixingEntry"), fall back to processCode (e.g. "MASTER_BATCH_MIXING")
  const componentName = data?.message?.component_name || processCode
  const ProcessComponent = getProcessComponent(componentName)

  return (
    <ProcessComponent
      processCode={processCode || ''}
      onComplete={onComplete}
      onCancel={onCancel}
    />
  )
}

function DashboardContent() {
  const metrics = useDashboardMetrics()
  const { theme } = useCarbonTheme()

  return (
    <main className="spp-process-body spp-process-body--scrollable">
      <Stack gap={5}>
        <KpiTiles metrics={metrics} />

        <div className="spp-columns">
          <ProductionTrendChart data={metrics.trendData} theme={theme} />
          <SyncStatusDonut data={metrics.statusDonutData} theme={theme} />
        </div>

        <div className="spp-columns">
          <ProcessBreakdownChart data={metrics.processBreakdownData} theme={theme} />
          <ShiftGauge actual={metrics.shiftActual} target={metrics.shiftTarget} theme={theme} />
        </div>
      </Stack>
    </main>
  )
}

function App() {
  const { currentUser, isLoading } = useFrappeAuth()
  const [authChecked, setAuthChecked] = useState(false)
  const [appState, setAppState] = useState<AppState>({
    activePage: 'dashboard',
  })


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
      <div className="spp-centered-page">
        <InlineLoading description="Loading…" />
      </div>
    )
  }

  // Show login page if not authenticated
  if (!currentUser) {
    return <LoginPage />
  }

  const backToDashboard: PageBreadcrumbItem = {
    label: 'Dashboard',
    onClick: () => handleNavigate('dashboard'),
  }

  const processLabel = appState.processCode === 'MIXING_PROCESS'
    ? 'Mixing Process Entry'
    : 'Process Entry'

  // Authenticated - show main app
  return (
    <AppShell onNavigate={handleNavigate}>
        {appState.activePage === 'dashboard' && (
          <PageShell breadcrumb={[{ label: 'Command Center' }]}>
            <DashboardContent />
          </PageShell>
        )}

        {appState.activePage === 'review' && (
          <PageShell breadcrumb={[backToDashboard, { label: 'Inspection Review' }]}>
            <InspectionReview />
          </PageShell>
        )}

        {appState.activePage === 'settings' && (
          <PageShell breadcrumb={[backToDashboard, { label: 'Console Management' }]}>
            <SettingsPage />
          </PageShell>
        )}

        {appState.activePage === 'stock' && (
          <PageShell breadcrumb={[backToDashboard, { label: 'Stock Cache Explorer' }]}>
            <StockExplorerPage />
          </PageShell>
        )}

        {appState.activePage === 'history' && (
          <PageShell breadcrumb={[backToDashboard, { label: 'Transaction History' }]}>
            <HistoryPage />
          </PageShell>
        )}

        {appState.activePage === 'trace' && (
          <PageShell breadcrumb={[backToDashboard, { label: 'Production Traceback' }]}>
            <TraceabilityPage />
          </PageShell>
        )}

        {appState.activePage === 'analysis' && (
          <PageShell breadcrumb={[backToDashboard, { label: 'Production Analysis' }]}>
            <ProductionAnalysisPage />
          </PageShell>
        )}

        {appState.activePage === 'wmt' && (
          <PageShell breadcrumb={[backToDashboard, { label: 'Weight Mismatch Tracker' }]}>
            <WeightMismatchTrackerPage />
          </PageShell>
        )}

        {appState.activePage === 'process' && appState.processCode && (
          <PageShell breadcrumb={[backToDashboard, { label: processLabel }]}>
            <ProcessComponentLoader
              processCode={appState.processCode}
              onComplete={handleWorkflowComplete}
              onCancel={handleWorkflowCancel}
            />
          </PageShell>
        )}
    </AppShell>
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
