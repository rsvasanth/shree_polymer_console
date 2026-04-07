/**
 * Process Registry
 * Maps process template codes to their dedicated React components
 */

import type { ComponentType } from 'react';
import { MixingProcessEntry } from '@/components/processes/MixingProcessEntry';
import { CompoundInspectionEntry } from '@/components/processes/CompoundInspectionEntry';
import { CompoundDeviationEntry } from '@/components/processes/CompoundDeviationEntry';
<<<<<<< HEAD
<<<<<<< HEAD
<<<<<<< HEAD
<<<<<<< HEAD
import { SheetingProcessEntry } from '@/components/processes/SheetingProcessEntry';
import { CutbitTransferEntry } from '@/components/processes/CutbitTransferEntry';
import { PurchaseReceiptEntry } from '@/components/processes/PurchaseReceiptEntry';
import {QualityInspectionEntry} from '@/components/processes/QualityInspectionEntry';
import { BlankingDcEntry } from '@/components/processes/BlankingDcEntry';
<<<<<<< HEAD
<<<<<<< HEAD
=======
import { WorkPlanEntry } from '@/components/processes/WorkPlanEntry';
>>>>>>> work-plan
=======
import { BulkClipReleaseEntry } from '@/components/processes/BulkClipReleaseEntry';
>>>>>>> bulk-clip-release
=======
import { AddonWorkPlan } from '@/components/processes/AddonWorkPlan';
>>>>>>> addon-workplan
=======
import { BinMovementEntry } from '@/components/processes/BinMovementEntry';
>>>>>>> bin-movement
=======
import { BlankBinIssueEntry } from '@/components/processes/BlankBinIssueEntry';
>>>>>>> blank-bin-issue
=======
import { BlankBinInwardEntry } from '@/components/processes/BlankBinInwardEntry';
>>>>>>> feature/blank-bin-inward-entry-ui

// Type for process component props
export interface ProcessComponentProps {
    processCode: string;
    onComplete?: (data: any) => void;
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
    'MixingProcessEntry': MixingProcessEntry,
    'CompoundInspectionEntry': CompoundInspectionEntry,
    'CompoundDeviationEntry': CompoundDeviationEntry,
<<<<<<< HEAD
<<<<<<< HEAD
<<<<<<< HEAD
<<<<<<< HEAD
    'SheetingProcessEntry': SheetingProcessEntry,
    'CutbitTransferEntry': CutbitTransferEntry,
    'PurchaseReceiptEntry':PurchaseReceiptEntry,
    'QualityInspectionEntry':QualityInspectionEntry,
    'BlankingDcEntry':BlankingDcEntry,
<<<<<<< HEAD
    'AddonWorkPlan' : AddonWorkPlan,
=======
    'BlankingBinInwardEntry':BlankBinInwardEntry,

>>>>>>> feature/blank-bin-inward-entry-ui
    
=======
    'WorkPlanEntry': WorkPlanEntry,
>>>>>>> work-plan
=======
    'BulkClipReleaseEntry' : BulkClipReleaseEntry,
>>>>>>> bulk-clip-release
=======
    'BinMovementEntry' : BinMovementEntry,
>>>>>>> bin-movement
=======
    'BlankBinIssueEntry': BlankBinIssueEntry,
>>>>>>> blank-bin-issue

    // Process code mappings (as fallback if component_name lookup fails)
    'MIXING_PROCESS': MixingProcessEntry,
    'COMPOUND_INSPECTION': CompoundInspectionEntry,
    'COMPOUND_DEVIATION': CompoundDeviationEntry,
<<<<<<< HEAD
<<<<<<< HEAD
<<<<<<< HEAD
<<<<<<< HEAD

    'SHEETING_PROCESS': SheetingProcessEntry,
    'CUTBIT_TRANSFER' : CutbitTransferEntry,
    'PURCHASE_RECEIPT':PurchaseReceiptEntry,
    'Quality_INSPECTION':QualityInspectionEntry,
<<<<<<< HEAD
<<<<<<< HEAD
    'BLANKING_DC_ENTRY':BlankingDcEntry
=======
    'WORK_PLAN_ENTRY' : WorkPlanEntry,
>>>>>>> work-plan
=======
    'BULK_CLIP_RELEASE_ENTRY' : BulkClipReleaseEntry
>>>>>>> bulk-clip-release
=======
    'BLANKING_DC_ENTRY':BlankingDcEntry,
    'ADDON_WORKPLAN' : AddonWorkPlan,
>>>>>>> addon-workplan
=======
    'BIN_MOVEMENT_ENTRY': BinMovementEntry,
>>>>>>> bin-movement
=======
    'BLANK_BIN_ISSUE' : BlankBinIssueEntry,
>>>>>>> blank-bin-issue
=======
    'BLANKING_DC_ENTRY':BlankingDcEntry,
    'BLANKING_BIN_INWARD_ENTRY':BlankBinInwardEntry,
>>>>>>> feature/blank-bin-inward-entry-ui
};

/**
 * Get the component for a specific process
 * Returns fallback component if no specialized component exists
 */
/*export function getProcessComponent(
    componentName?: string | null
): ComponentType<ProcessComponentProps> {
    if (!componentName) {
        return FallbackComponent;
    }

    return PROCESS_COMPONENTS[componentName] || FallbackComponent;
}*/

export function getProcessComponent(
    componentName?: string | null,
    processCode?: string
) {
    const key = (componentName || processCode || '')
        .trim()
        .replace(/\s+/g, '_');

    return PROCESS_COMPONENTS[key] || FallbackComponent;
}

/*export function getProcessComponent(
    componentName?: string | null,
    processCode?: string
): ComponentType<ProcessComponentProps> {

    const rawKey = componentName || processCode;

    if (!rawKey) return FallbackComponent;

    const key = rawKey
        .trim()
        .replace(/\s+/g, '_')
        .toUpperCase();

    return PROCESS_COMPONENTS[key] || FallbackComponent;
}*/

/**
 * Register a new process component
 */
export function registerProcessComponent(
    name: string,
    component: ComponentType<ProcessComponentProps>
) {
    PROCESS_COMPONENTS[name] = component;
}
