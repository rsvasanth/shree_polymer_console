export interface MasterBatchMixingEntryProps {
    processCode: string
    onComplete?: (data: any) => void
    onCancel?: () => void
}

export interface FinalBatchMixingEntryProps {
    processCode: string
    onComplete?: (data: any) => void
    onCancel?: () => void
}
