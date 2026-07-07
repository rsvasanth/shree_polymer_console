import { FrappeProvider, useFrappeAuth } from 'frappe-react-sdk'
import { Grid, Column, Stack, Tile, InlineLoading, InlineNotification } from '@carbon/react'
import { AppShell } from "@/components/carbon/AppShell"
import { LoginPage } from "@/pages/LoginPage"
import SettingsPage from "@/pages/SettingsPage"
import HistoryPage from "@/pages/HistoryPage"
import StockExplorerPage from "@/pages/StockExplorerPage"
import WeightMismatchTrackerPage from "@/pages/WeightMismatchTrackerPage"
import InspectionReview from "@/components/processes/InspectionReview"
import { getProcessComponent } from "@/lib/processRegistry"
import { QuickActions } from "@/components/dashboard/QuickActions"
import { ActivityPulse } from "@/components/dashboard/ActivityPulse"
import { ShiftProgress } from "@/components/dashboard/ShiftProgress"
import { MaterialWatch } from "@/components/dashboard/MaterialWatch"
import { SyncHealth } from "@/components/dashboard/SyncHealth"
import { DashboardStats } from "@/components/dashboard/DashboardStats"
import { PageShell, type PageBreadcrumbItem } from "@/components/shared/PageShell"
import { useEffect, useState } from 'react'
import { useFrappeGetCall } from 'frappe-react-sdk'

type Page = 'dashboard' | 'process' | 'settings' | 'history' | 'review' | 'stock' | 'wmt'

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

function DashboardContent({ onNavigate }: { onNavigate: (page: Page, processCode?: string) => void }) {
  return (
    <main className="spp-process-body spp-process-body--scrollable">
      <Grid fullWidth>
        {/* Left Column: Awareness & Pulse */}
        <Column sm={4} md={8} lg={11}>
          <Stack gap={6}>
            <DashboardStats />
            <div className="spp-field-row">
              <ActivityPulse />
              <Stack gap={6}>
                <ShiftProgress />
                <Tile>
                  <Stack gap={3}>
                    <h3 className="spp-section-title">Industrial Policy</h3>
                    <p className="spp-text-secondary">
                      All shopfloor transitions must be logged in real-time. Scan barcodes for 100% accuracy. Zero-shadow mode active for visibility.
                    </p>
                  </Stack>
                </Tile>
              </Stack>
            </div>
          </Stack>
        </Column>

        {/* Right Column: Actions & Alerts */}
        <Column sm={4} md={8} lg={5}>
          <Stack gap={6}>
            <section>
              <Stack gap={3}>
                <h4 className="spp-section-title">Quick Start Commands</h4>
                <QuickActions onNavigate={onNavigate} />
              </Stack>
            </section>
            <MaterialWatch />
            <SyncHealth />
          </Stack>
        </Column>
      </Grid>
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
            <DashboardContent onNavigate={handleNavigate} />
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
