/**
 * Process Registry
 * Maps process template codes to their dedicated React components
 */

import type { ComponentType } from 'react';
import { MasterBatchMixingEntry } from '@/components/processes/MasterBatchMixingEntry';
import { FinalBatchMixingEntry } from '@/components/processes/FinalBatchMixingEntry';
import { CompoundInspectionEntry } from '@/components/processes/CompoundInspectionEntry';
import { CompoundDeviationEntry } from '@/components/processes/CompoundDeviationEntry';
import { SheetingProcessEntry } from '@/components/processes/SheetingProcessEntry';
import { BulkClipReleaseEntry } from '@/components/processes/BulkClipReleaseEntry';
import { CutBitTransferEntry } from '@/components/processes/CutBitTransferEntry';
import { BlankingDCEntry } from '@/components/processes/BlankingDCEntry';
import { BlankBinIssueEntry } from '@/components/processes/BlankBinIssueEntry';
import { BlankBinInwardEntry } from '@/components/processes/BlankBinInwardEntry';
import { MouldingProductionEntry } from '@/components/processes/MouldingProductionEntry';
import { SubLotProcessEntry } from '@/components/processes/SubLotProcessEntry';
import { DeflashingEntry } from '@/components/processes/DeflashingEntry';
import { DeflashDispatchEntry } from '@/components/processes/DeflashDispatchEntry';
import { DeflashReceivingEntry } from '@/components/processes/DeflashReceivingEntry';
import { QualityControlEntry } from '@/components/processes/QualityControlEntry';
import { PackingEntry } from '@/components/processes/PackingEntry';
import { U1DispatchEntry } from '@/components/processes/U1DispatchEntry';
import { U1ReceiveEntry } from '@/components/processes/U1ReceiveEntry';
import { DespatchEntry } from '@/components/processes/DespatchEntry'
import { WorkPlanningEntry } from '@/components/processes/WorkPlanningEntry';
import { InspectionEntryEntry } from '@/components/processes/InspectionEntryEntry';
import { FinishingPickupEntry } from '@/components/processes/FinishingPickupEntry';
import { FinishingProcessEntry } from '@/components/processes/FinishingProcessEntry';
import { PDIREntry } from '@/components/processes/PDIREntry';
import { CustomerInspectionEntry } from '@/components/processes/CustomerInspectionEntry';

// Type for process component props
export interface ProcessComponentProps {
    processCode: string;
    onComplete?: (data?: any) => void;
    onCancel?: () => void;
}

// Fallback component for processes without specialized UI
const FallbackComponent = ({ processCode }: ProcessComponentProps) => {
    return (
        <div className="flex items-center justify-center h-full flex-col gap-4">
            <div className="text-xl font-semibold text-red-600">
                No specialized component registered for process: {processCode}
            </div>
            <div className="text-sm text-muted-foreground">
                Please create a component in src/components/processes/ and register it in processRegistry.tsx
            </div>
        </div>
    );
};

// Registry of specialized process components
const PROCESS_COMPONENTS: Record<string, ComponentType<ProcessComponentProps>> = {
    // Specialized process components
    'MasterBatchMixingEntry': MasterBatchMixingEntry,
    'FinalBatchMixingEntry': FinalBatchMixingEntry,
    'CompoundInspectionEntry': CompoundInspectionEntry,
    'CompoundDeviationEntry': CompoundDeviationEntry,
    'SheetingProcessEntry': SheetingProcessEntry,

    // Process code mappings (as fallback if component_name lookup fails)
    'MASTER_BATCH_MIXING': MasterBatchMixingEntry,
    'FINAL_BATCH_MIXING': FinalBatchMixingEntry,
    'MIXING_PROCESS': FinalBatchMixingEntry, // Fallback for legacy generic code
    'COMPOUND_INSPECTION': CompoundInspectionEntry,
    'COMPOUND_DEVIATION': CompoundDeviationEntry,
    'SHEETING': SheetingProcessEntry,
    'BULK_CLIP_RELEASE': BulkClipReleaseEntry,
    'BulkClipReleaseEntry': BulkClipReleaseEntry,
    'CUT_BIT_TRANSFER': CutBitTransferEntry,
    'CutBitTransferEntry': CutBitTransferEntry,
    'BLANKING_DC_ENTRY': BlankingDCEntry,
    'BlankingDCEntry': BlankingDCEntry,
    'BLANK_BIN_ISSUE': BlankBinIssueEntry,
    'BlankBinIssueEntry': BlankBinIssueEntry,
    'BLANK_BIN_INWARD': BlankBinInwardEntry,
    'BlankBinInwardEntry': BlankBinInwardEntry,

    // Newly Provisioned Processes
    'MouldingProductionEntry': MouldingProductionEntry,
    'MOULDING_PRODUCTION_ENTRY': MouldingProductionEntry,
    'SUB_LOT_PROCESS': SubLotProcessEntry,
    'SubLotProcessEntry': SubLotProcessEntry,
    // DEFLASHING legacy stub kept for back-compat; DEFLASH_DISPATCH /
    // DEFLASH_RECEIVING are the real operator-facing flows.
    'DEFLASHING': DeflashingEntry,
    'DeflashingEntry': DeflashingEntry,
    'DEFLASH_DISPATCH': DeflashDispatchEntry,
    'DeflashDispatchEntry': DeflashDispatchEntry,
    'DEFLASH_RECEIVING': DeflashReceivingEntry,
    'DeflashReceivingEntry': DeflashReceivingEntry,
    'QUALITY_CONTROL': QualityControlEntry,
    'QualityControlEntry': QualityControlEntry,
    'PACKING': PackingEntry,
    'PackingEntry': PackingEntry,
    'U1_DISPATCH': U1DispatchEntry,
    'U1DispatchEntry': U1DispatchEntry,
    'U1_RECEIVE': U1ReceiveEntry,
    'U1ReceiveEntry': U1ReceiveEntry,
    'DESPATCH': DespatchEntry,
    'DespatchEntry': DespatchEntry,
    'WORK_PLANNING': WorkPlanningEntry,
    'WorkPlanningEntry': WorkPlanningEntry,

    // Production Inspection Entry (Line/Patrol/Lot/Incoming)
    'LINE_INSPECTION': InspectionEntryEntry,
    'PATROL_INSPECTION': InspectionEntryEntry,
    'LOT_INSPECTION': InspectionEntryEntry,
    'INCOMING_INSPECTION': InspectionEntryEntry,
    'InspectionEntryEntry': InspectionEntryEntry,

    // Finishing flow
    'FINISHING_PICKUP': FinishingPickupEntry,
    'FinishingPickupEntry': FinishingPickupEntry,
    'FINISHING_PROCESS': FinishingProcessEntry,
    'FinishingProcessEntry': FinishingProcessEntry,
    'PDIR_ENTRY': PDIREntry,
    'PDIREntry': PDIREntry,
    'CUSTOMER_INSPECTION': CustomerInspectionEntry,
    'CustomerInspectionEntry': CustomerInspectionEntry,
};

/**
 * Get the component for a specific process
 * Returns fallback component if no specialized component exists
 */
export function getProcessComponent(
    componentName?: string | null
): ComponentType<ProcessComponentProps> {
    if (!componentName) {
        return FallbackComponent;
    }

    return PROCESS_COMPONENTS[componentName] || FallbackComponent;
}

/**
 * Register a new process component
 */
export function registerProcessComponent(
    name: string,
    component: ComponentType<ProcessComponentProps>
) {
    PROCESS_COMPONENTS[name] = component;
}
