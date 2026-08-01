/**
 * Hook to fetch and use Console Process Template metadata
 * 
 * Usage in specialized components:
 * 
 * const template = useProcessTemplate("MIXING_PROCESS");
 * const workstation = template?.getStepSetting("Workstation", "default");
 * const validations = template?.getStepValidations("Operator");
 */

import { useFrappeGetDoc } from 'frappe-react-sdk';

interface ProcessStep {
    label: string;
    method?: string;
    validations?: string; // JSON string
    is_primary_input?: number;
    output_mapping?: string;
    reference_data?: string;
    settings?: string; // JSON string
}

interface ProcessWarehouse {
    purpose: 'Source' | 'Target' | 'WIP' | 'Scrap' | 'Maturation' | 'Other';
    condition?: string;
    legacy_warehouse?: string;
    ops_warehouse?: string;
}

interface ProcessTemplate {
    process_code: string;
    template_name: string;
    description?: string;
    component_name: string;
    entry_role?: string;
    output_doctypes?: string;
    is_active: number;
    steps?: ProcessStep[];
    warehouses?: ProcessWarehouse[];
    ops_default_source_warehouse?: string;
    ops_wip_warehouse?: string;
    master_batch_target_warehouse?: string;
    final_batch_target_warehouse?: string;
    custom_config?: string;
    // Legacy fallback fields — older templates store warehouses on the doc
    // directly rather than via the structured `warehouses` child table. New
    // templates should use `warehouses[]` with purpose=Source/Target/WIP, but
    // these stay as fallbacks until all templates are migrated.
    source_warehouse?: string;
    target_warehouse?: string;
    wip_warehouse?: string;
    company?: string;
}

export function useProcessTemplate(processCode: string) {
    const { data: template, error, isLoading } = useFrappeGetDoc<ProcessTemplate>(
        'Console Process Template',
        processCode,
        {
            revalidateOnFocus: false
        }
    );

    const getStep = (label: string): ProcessStep | undefined => {
        return template?.steps?.find(step => step.label === label);
    };

    const getStepSetting = (stepLabel: string, settingKey: string): any => {
        const step = getStep(stepLabel);
        if (!step?.settings) return null;

        try {
            const settings = JSON.parse(step.settings);
            return settings[settingKey];
        } catch {
            return null;
        }
    };

    const getStepValidations = (stepLabel: string): any => {
        const step = getStep(stepLabel);
        if (!step?.validations) return null;

        try {
            return JSON.parse(step.validations);
        } catch {
            return null;
        }
    };

    const getStepMethod = (stepLabel: string): string | undefined => {
        return getStep(stepLabel)?.method;
    };

    const getAllSettings = (): Record<string, any> => {
        const allSettings: Record<string, any> = {};

        template?.steps?.forEach(step => {
            if (step.settings) {
                try {
                    allSettings[step.label] = JSON.parse(step.settings);
                } catch {
                    // Skip invalid JSON
                }
            }
        });

        return allSettings;
    };

    return {
        template,
        error,
        isLoading,
        // Helper methods
        getStep,
        getStepSetting,
        getStepValidations,
        getStepMethod,
        getAllSettings,
        // Convenience properties
        entryRole: template?.entry_role,
        componentName: template?.component_name,
        outputDoctypes: template?.output_doctypes,
        isActive: template?.is_active === 1
    };
}
