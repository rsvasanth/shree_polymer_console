import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { PageShell } from '../components/shared/PageShell'

vi.mock('frappe-react-sdk', () => ({
    useFrappeAuth: () => ({ currentUser: 'test@example.com', logout: vi.fn() }),
    useFrappeGetCall: () => ({ data: null, error: null, isLoading: false, mutate: vi.fn() }),
    useFrappeGetDoc: () => ({ data: null, error: null, isLoading: false, mutate: vi.fn() }),
}))

describe('PageShell', () => {
    it('renders a single breadcrumb as the current page', () => {
        render(
            <PageShell breadcrumb={[{ label: 'Command Center' }]}>
                <div>body</div>
            </PageShell>
        )
        expect(screen.getByText('Command Center')).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'Command Center' })).toBeNull()
    })

    it('renders earlier breadcrumb items as links that fire onClick', () => {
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
        const dashLink = screen.getByRole('link', { name: 'Dashboard' })
        fireEvent.click(dashLink)
        expect(onDashboard).toHaveBeenCalledTimes(1)
        expect(screen.queryByRole('link', { name: 'Transaction History' })).toBeNull()
        expect(screen.getByText('Transaction History')).toBeInTheDocument()
    })

    it('does not render a theme toggle (theme follows the system)', () => {
        render(
            <PageShell breadcrumb={[{ label: 'X' }]}>
                <div>body</div>
            </PageShell>
        )
        expect(screen.queryByLabelText(/switch to.*mode/i)).toBeNull()
    })

    it('renders children inside the body', () => {
        render(
            <PageShell breadcrumb={[{ label: 'X' }]}>
                <div data-testid="page-body">hello</div>
            </PageShell>
        )
        expect(screen.getByTestId('page-body')).toHaveTextContent('hello')
    })
})
