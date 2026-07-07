import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ModeBadge, type SubmissionMode } from '../components/shared/ModeBadge'

describe('ModeBadge', () => {
    it.each<[SubmissionMode, string]>([
        ['Direct', 'blue'],
        ['Queued', 'teal'],
    ])('renders %s as a Carbon %s Tag', (mode, type) => {
        render(<ModeBadge mode={mode} />)
        const node = screen.getByText(mode)
        expect(node).toBeInTheDocument()
        // Carbon Tag: semantic type class is applied to the tag element
        expect(node.className).toContain(`cds--tag--${type}`)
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
