import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { View as Eye, Notification as Inbox, WarningFilled as AlertCircle } from '@carbon/icons-react'
import { IconButton } from '../components/shared/IconButton'
import { EmptyState } from '../components/shared/EmptyState'
import { ErrorState } from '../components/shared/ErrorState'

describe('IconButton', () => {
    it('renders as a button with the supplied aria-label', () => {
        render(
            <IconButton aria-label="View details">
                <Eye />
            </IconButton>
        )
        expect(screen.getByRole('button', { name: 'View details' })).toBeInTheDocument()
    })

    it('fires onClick', () => {
        const handler = vi.fn()
        render(
            <IconButton aria-label="Refresh" onClick={handler}>
                <Eye />
            </IconButton>
        )
        fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
        expect(handler).toHaveBeenCalledTimes(1)
    })

    it('respects size variants', () => {
        // Carbon renders size as a CSS class (cds--btn--sm / cds--btn--lg) rather
        // than a data-size attribute. Assert the equivalent class-based behaviour.
        const { rerender } = render(
            <IconButton aria-label="Small" size="icon-sm">
                <Eye />
            </IconButton>
        )
        expect(screen.getByRole('button').className).toContain('--btn--sm')

        rerender(
            <IconButton aria-label="Large" size="icon-lg">
                <Eye />
            </IconButton>
        )
        expect(screen.getByRole('button').className).toContain('--btn--lg')
    })

    it('forwards disabled state', () => {
        render(
            <IconButton aria-label="Disabled" disabled>
                <Eye />
            </IconButton>
        )
        expect(screen.getByRole('button')).toBeDisabled()
    })
})

describe('EmptyState', () => {
    it('renders title and icon, exposes role=status', () => {
        render(<EmptyState icon={Inbox} title="No transactions" />)
        expect(screen.getByRole('status')).toBeInTheDocument()
        expect(screen.getByText('No transactions')).toBeInTheDocument()
    })

    it('renders description when supplied', () => {
        render(
            <EmptyState
                icon={Inbox}
                title="Empty"
                description="Try adjusting filters."
            />
        )
        expect(screen.getByText('Try adjusting filters.')).toBeInTheDocument()
    })

    it('renders action slot', () => {
        render(
            <EmptyState
                icon={Inbox}
                title="Empty"
                action={<button>New entry</button>}
            />
        )
        expect(screen.getByRole('button', { name: 'New entry' })).toBeInTheDocument()
    })
})

describe('ErrorState', () => {
    it('renders with role=alert and default icon', () => {
        render(<ErrorState title="Load failed" />)
        expect(screen.getByRole('alert')).toBeInTheDocument()
        expect(screen.getByText('Load failed')).toBeInTheDocument()
    })

    it('renders retry button only when onRetry supplied', () => {
        const { rerender } = render(<ErrorState title="Failed" />)
        expect(screen.queryByRole('button')).toBeNull()

        const onRetry = vi.fn()
        rerender(<ErrorState title="Failed" onRetry={onRetry} />)
        const btn = screen.getByRole('button', { name: /retry/i })
        fireEvent.click(btn)
        expect(onRetry).toHaveBeenCalledTimes(1)
    })

    it('uses custom icon and retry label', () => {
        const onRetry = vi.fn()
        render(
            <ErrorState
                title="Failed"
                icon={AlertCircle}
                onRetry={onRetry}
                retryLabel="Try again"
            />
        )
        expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument()
    })
})
