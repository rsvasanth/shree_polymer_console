/**
 * Process Registry
 * Maps process template codes to their dedicated React components
 */

import type { ComponentType } from 'react';
import { MixingProcessEntry } from '@/components/processes/MixingProcessEntry';
import { CompoundInspectionEntry } from '@/components/processes/CompoundInspectionEntry';
import { CompoundDeviationEntry } from '@/components/processes/CompoundDeviationEntry';
import { BulkClipReleaseEntry } from '@/components/processes/BulkClipReleaseEntry';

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
    'BulkClipReleaseEntry' : BulkClipReleaseEntry,

    // Process code mappings (as fallback if component_name lookup fails)
    'MIXING_PROCESS': MixingProcessEntry,
    'COMPOUND_INSPECTION': CompoundInspectionEntry,
    'COMPOUND_DEVIATION': CompoundDeviationEntry,
    'BULK_CLIP_RELEASE_ENTRY' : BulkClipReleaseEntry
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
