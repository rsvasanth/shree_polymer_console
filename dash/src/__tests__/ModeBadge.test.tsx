import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ModeBadge, type SubmissionMode } from '../components/shared/ModeBadge'

describe('ModeBadge', () => {
    it.each<[SubmissionMode, string]>([
        ['Direct', 'info'],
        ['Queued', 'warning'],
    ])('renders %s using the %s semantic token', (mode, token) => {
        render(<ModeBadge mode={mode} />)
        const node = screen.getByText(mode)
        expect(node).toBeInTheDocument()
        expect(node.className).toMatch(new RegExp(`bg-${token}-soft`))
        expect(node.className).toMatch(new RegExp(`text-${token}`))
    })

    it('defaults to Direct when mode is null/undefined', () => {
        render(<ModeBadge mode={null} />)
        expect(screen.getByText('Direct')).toBeInTheDocument()
    })

    it('shows a wifi-off icon for Queued and wifi for Direct', () => {
        const { rerender } = render(<ModeBadge mode="Direct" />)
        expect(screen.getByTestId('mode-icon-direct')).toBeInTheDocument()
        rerender(<ModeBadge mode="Queued" />)
        expect(screen.getByTestId('mode-icon-queued')).toBeInTheDocument()
    })

    it('renders the label in sentence case', () => {
        render(<ModeBadge mode="Direct" />)
        const node = screen.getByText('Direct')
        expect(node.className).not.toContain('uppercase')
        expect(node.className).not.toContain('font-black')
    })
})
