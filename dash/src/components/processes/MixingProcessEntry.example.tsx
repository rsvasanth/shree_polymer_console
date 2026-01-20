/**
 * Example: Using Process Template Metadata in MixingProcessEntry
 * 
 * This shows how to enhance the specialized component with database-driven settings
 * without losing the custom UI/UX.
 */

import { useProcessTemplate } from '@/hooks/useProcessTemplate';

import type { ProcessComponentProps } from '@/lib/processRegistry';
import { useState } from 'react';
import { useFrappeGetCall } from 'frappe-react-sdk';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';

export function MixingProcessEntry({ processCode, onComplete, onCancel }: ProcessComponentProps) {
    // Fetch process template metadata
    const {
        template,
        getStepSetting,
        getStepValidations,
        entryRole,
        isLoading: templateLoading
    } = useProcessTemplate(processCode);

    // Your existing state...
    const [operatorId, setOperatorId] = useState('');
    const [producedItem, setProducedItem] = useState('');

    // GET SETTINGS FROM DATABASE instead of hardcoding

    // Example 1: Get default workstation from settings
    const defaultWorkstation = getStepSetting('Workstation', 'default') || 'Mixing Station';
    const configWorkstation = getStepSetting('Workstation', 'config_key');

    // Example 2: Get validation rules for Operator
    const operatorValidations = getStepValidations('Operator');
    const requiredRole = operatorValidations?.required_role || 'Mixing Operator';

    // Example 3: Get item group filter
    const producedItemValidations = getStepValidations('Produced Item');
    const allowedItemGroups = producedItemValidations?.item_groups || ['Master Batch', 'Compound'];

    // Example 4: Get date validation rules
    const dateValidations = getStepValidations('Date');
    const canBePast = dateValidations?.can_be_past ?? true;
    const maxDaysPast = dateValidations?.max_days_past || 1;

    // Use in API calls
    const { data: availableItems } = useFrappeGetCall(
        'shree_polymer_console.api.get_available_items',
        {
            item_groups: allowedItemGroups // ✅ From database!
        }
    );

    const handleOperatorValidation = async () => {
        // Example only:
        // const result = await call.post('shree_polymer_console.api.validate_operator_role', { ... })
    };

    // Build payload with settings
    const handleSubmit = () => {
        const payload = {
            reference_id: Date.now().toString(),
            metadata: {
                process_type: template?.template_name || 'Mixing',
                entry_role: entryRole, // ✅ From database!
                process_code: processCode
            },
            work_order_data: {
                item_to_manufacture: producedItem,
                // ... other fields
            },
            job_card_data: {
                employee_code: operatorId,
                workstation: defaultWorkstation, // ✅ From database!
                // ... other fields
            }
        };

        // Submit...
    };

    // Your existing JSX with custom UI
    return (
        <div className="flex flex-col gap-4">
            {/* Custom UI remains the same */}
            <Card>
                <CardHeader>
                    <CardTitle>{template?.template_name || 'Mixing Process Entry'}</CardTitle>
                    {template?.description && (
                        <p className="text-sm text-muted-foreground">{template.description}</p>
                    )}
                </CardHeader>
                <CardContent>
                    {/* Your custom form fields */}
                </CardContent>
            </Card>
        </div>
    );
}

/**
 * BENEFITS OF THIS APPROACH:
 * 
 * 1. ✅ Keep Custom UI - Beautiful, tailored UX for each process
 * 2. ✅ Database-Driven Config - Change rules without code deployment
 * 3. ✅ Type Safety - Full TypeScript support
 * 4. ✅ Performance - Single query at component mount
 * 5. ✅ Flexibility - Override DB settings in code if needed
 * 6. ✅ Validation Consistency - Same rules in UI and backend
 * 
 * WHAT TO STORE IN DATABASE:
 * - Validation rules (required roles, item groups, date constraints)
 * - Default values (workstations, operations, warehouses)
 * - Feature flags (enable/disable certain steps)
 * - Display settings (labels, help text)
 * 
 * WHAT TO KEEP IN CODE:
 * - UI layout and styling
 * - Complex interactions (barcode scanning flow)
 * - State management
 * - Animation/transitions
 */
