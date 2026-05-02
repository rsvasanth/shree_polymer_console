import * as React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { PageShell } from '../components/shared/PageShell'

vi.mock('frappe-react-sdk', () => ({
    useFrappeAuth: () => ({ currentUser: 'test@example.com', logout: vi.fn() }),
    useFrappeGetCall: () => ({ data: null, error: null, isLoading: false, mutate: vi.fn() }),
    useFrappeGetDoc: () => ({ data: null, error: null, isLoading: false, mutate: vi.fn() }),
}))

vi.mock('@/components/ui/sidebar', () => ({
    SidebarTrigger: (props: React.ComponentProps<'button'>) => (
        <button data-testid="sidebar-trigger" {...props} />
    ),
}))

vi.mock('@/components/shared/ConnectivityStatus', () => ({
    ConnectivityStatus: () => <div data-testid="connectivity-status" />,
}))

vi.mock('@/components/shared/UserBadge', () => ({
    UserBadge: () => <div data-testid="user-badge" />,
}))

vi.mock('@/components/theme-toggle', () => ({
    ThemeToggle: () => <div data-testid="theme-toggle" />,
}))

describe('PageShell', () => {
    it('renders a single breadcrumb as the current page', () => {
        render(
            <PageShell breadcrumb={[{ label: 'Command Center' }]}>
                <div>body</div>
            </PageShell>
        )
        expect(screen.getByText('Command Center')).toBeInTheDocument()
        // Single item is non-clickable (rendered as BreadcrumbPage span, not button)
        expect(screen.queryByRole('button', { name: 'Command Center' })).toBeNull()
    })

    it('renders earlier breadcrumb items as buttons that fire onClick', () => {
        const onDashboard = vi.fn()
        render(
            <PageShell
                breadcrumb={[
                    { label: 'Dashboard', onClick: onDashboard },
                    { label: 'Transaction History' },
                ]}
            >
                <div>body</div>
            </PageShell>
        )
        const dashBtn = screen.getByRole('button', { name: 'Dashboard' })
        fireEvent.click(dashBtn)
        expect(onDashboard).toHaveBeenCalledTimes(1)
        // Last item is non-clickable
        expect(screen.queryByRole('button', { name: 'Transaction History' })).toBeNull()
        expect(screen.getByText('Transaction History')).toBeInTheDocument()
    })

    it('always renders the global action bar (connectivity, user, theme)', () => {
        render(
            <PageShell breadcrumb={[{ label: 'X' }]}>
                <div>body</div>
            </PageShell>
        )
        expect(screen.getByTestId('connectivity-status')).toBeInTheDocument()
        expect(screen.getByTestId('user-badge')).toBeInTheDocument()
        expect(screen.getByTestId('theme-toggle')).toBeInTheDocument()
    })

    it('renders children inside the body', () => {
        render(
            <PageShell breadcrumb={[{ label: 'X' }]}>
                <div data-testid="page-body">hello</div>
            </PageShell>
        )
        expect(screen.getByTestId('page-body')).toHaveTextContent('hello')
    })

    it('renders sidebar trigger in header', () => {
        render(
            <PageShell breadcrumb={[{ label: 'X' }]}>
                <div>body</div>
            </PageShell>
        )
        expect(screen.getByTestId('sidebar-trigger')).toBeInTheDocument()
    })

    it('current page label has consistent uppercase tracking-widest styling', () => {
        render(
            <PageShell
                breadcrumb={[
                    { label: 'Dashboard', onClick: vi.fn() },
                    { label: 'Settings' },
                ]}
            >
                <div>body</div>
            </PageShell>
        )
        const currentPage = screen.getByText('Settings')
        expect(currentPage.className).toContain('uppercase')
        expect(currentPage.className).toContain('tracking-widest')
        expect(currentPage.className).toContain('font-black')
    })
})
