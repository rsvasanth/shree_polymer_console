import { useFrappeGetDoc } from 'frappe-react-sdk';
import { Badge } from "@/components/ui/badge";
import { Loader2 } from 'lucide-react';

export function ConnectivityStatus() {
    const { data: settings, isLoading } = useFrappeGetDoc('Console Device Settings', 'Console Device Settings', undefined, {
        revalidateOnFocus: true,
        refreshInterval: 15000 // Poll every 15 seconds
    });

    if (isLoading) {
        return <Loader2 className="h-3 w-3 animate-spin text-muted-foreground mr-4" />;
    }

    const isOnline = settings?.connection_status === 'Online';

    return (
        <div className="flex items-center gap-2 mr-4">
            <div className={`w-2 h-2 rounded-full ${isOnline ? 'bg-green-500' : 'bg-red-500'} animate-pulse`} />
            <span className={`text-mini font-semibold uppercase tracking-tighter ${isOnline ? 'text-green-500' : 'text-red-500'}`}>
                {isOnline ? 'Live' : 'Offline'}
            </span>
        </div>
    );
}
