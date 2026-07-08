import { useFrappeGetDoc } from 'frappe-react-sdk';
import { Tag, InlineLoading } from '@carbon/react';

export function ConnectivityStatus() {
    const { data: settings, isLoading } = useFrappeGetDoc('Console Device Settings', 'Console Device Settings', undefined, {
        revalidateOnFocus: true,
        refreshInterval: 15000
    });

    if (isLoading) {
        return <InlineLoading />;
    }

    const isOnline = settings?.connection_status === 'Online';

    return (
        <Tag type={isOnline ? 'green' : 'red'}>
            {isOnline ? 'Live' : 'Offline'}
        </Tag>
    );
}
