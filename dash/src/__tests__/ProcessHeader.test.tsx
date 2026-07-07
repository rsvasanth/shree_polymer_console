import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Chemistry as Beaker } from '@carbon/icons-react'
import { ProcessHeader } from '../components/shared/ProcessHeader'

describe('ProcessHeader', () => {
    it('renders title and subtitle', () => {
        render(
            <ProcessHeader
                icon={Beaker}
                title="Compound Inspection"
                subtitle="QC Entry — Lab Testing Station"
            />
        )
        expect(screen.getByRole('heading', { name: 'Compound Inspection' })).toBeInTheDocument()
        expect(screen.getByText('QC Entry — Lab Testing Station')).toBeInTheDocument()
    })

    it('omits subtitle when not provided', () => {
        const { container } = render(
            <ProcessHeader icon={Beaker} title="Bare Header" />
        )
        // Subtitle div has the pl-14 class — none should be present
        expect(container.querySelector('.pl-14')).toBeNull()
    })

    it('renders actions slot', () => {
        render(
            <ProcessHeader
                icon={Beaker}
                title="X"
                actions={<button>Refresh</button>}
            />
        )
        expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
    })

    it('renders children below title row', () => {
        render(
            <ProcessHeader icon={Beaker} title="X">
                <div data-testid="child-content">Extra row</div>
            </ProcessHeader>
        )
        expect(screen.getByTestId('child-content')).toHaveTextContent('Extra row')
    })
})
