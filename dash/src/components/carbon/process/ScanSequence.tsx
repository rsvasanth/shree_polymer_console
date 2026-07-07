import { ProgressIndicator, ProgressStep } from '@carbon/react'

/**
 * Vertical scan-sequence indicator for scan-and-accumulate process screens.
 * Wraps Carbon's ProgressIndicator so every screen renders the same wizard
 * chrome: completed steps show their scanned value as the secondary label.
 */

export interface ScanSequenceStep {
    label: string
    /** Shown under the label once known (e.g. the scanned clip + qty). */
    secondaryLabel?: string
}

export interface ScanSequenceProps {
    steps: ScanSequenceStep[]
    /** Index of the step currently awaiting input. */
    currentIndex: number
}

export function ScanSequence({ steps, currentIndex }: ScanSequenceProps) {
    return (
        <ProgressIndicator vertical currentIndex={currentIndex}>
            {steps.map((step) => (
                <ProgressStep
                    key={step.label}
                    label={step.label}
                    secondaryLabel={step.secondaryLabel}
                />
            ))}
        </ProgressIndicator>
    )
}
