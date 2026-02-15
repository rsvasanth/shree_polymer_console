export interface MixingProcessEntryProps {
    processCode: string
    onComplete?: (data: any) => void
    onCancel?: () => void
}

export interface CompoundInspectionEntryProps {
    processCode: string
    onComplete?: (data: any) => void
    onCancel?: () => void
}
