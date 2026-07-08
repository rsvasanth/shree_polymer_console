import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StatusBadge, type TransactionStatus } from '../components/shared/StatusBadge'

describe('StatusBadge', () => {
    it.each<[TransactionStatus, string]>([
        ['Success', 'green'],
        ['Pending', 'teal'],
        ['Failed', 'red'],
    ])('renders %s as a Carbon %s Tag', (status, type) => {
        render(<StatusBadge status={status} />)
        const node = screen.getByText(status)
        expect(node).toBeInTheDocument()
        // Carbon Tag: semantic type class is applied to the tag element
        expect(node.className).toContain(`cds--tag--${type}`)
    })

    it('shows a pulse indicator for Pending status', () => {
        render(<StatusBadge status="Pending" />)
        const dot = screen.getByTestId('status-dot')
        expect(dot.className).toContain('animate-pulse')
    })

    it('does not animate for terminal statuses', () => {
        render(<StatusBadge status="Success" />)
        const dot = screen.getByTestId('status-dot')
        expect(dot.className ?? '').not.toContain('animate-pulse')
    })

    it('renders the label in sentence case (no uppercase or font-black)', () => {
        render(<StatusBadge status="Success" />)
        const node = screen.getByText('Success')
        expect(node.className).not.toContain('uppercase')
        expect(node.className).not.toContain('font-black')
    })

    it('falls back to gray Tag for unknown statuses', () => {
        // @ts-expect-error — intentionally testing runtime defensive behaviour
        render(<StatusBadge status="Weird" />)
        const node = screen.getByText('Weird')
        expect(node.className).toContain('cds--tag--gray')
    })

    it('supports a compact size', () => {
        render(<StatusBadge status="Success" size="sm" />)
        const node = screen.getByText('Success')
        expect(node.className).toContain('cds--tag--sm')
    })
})
