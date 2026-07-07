
import React, { useEffect, useState } from 'react';
import {
    useFrappeAuth,
    useFrappePostCall,
    useFrappeGetDoc,
    useFrappeGetDocList,
} from 'frappe-react-sdk';
import {
    Button,
    TextInput,
    PasswordInput,
    Toggle,
    Tag,
    Tabs,
    TabList,
    Tab,
    TabPanels,
    TabPanel,
    Table,
    TableHead,
    TableRow,
    TableHeader,
    TableBody,
    TableCell,
    Tile,
    InlineLoading,
    SkeletonText,
} from '@carbon/react';
import {
    SettingsAdjust,
    CheckmarkFilled,
    Renew,
    Save,
    Globe,
    Flash,
    Package,
    Warning,
    Security,
    Activity,
    DataBase,
    Close,
    Time,
} from '@carbon/icons-react';
import { format } from 'date-fns';
import { ERPAuthBadge } from '@/components/shared/ERPAuthBadge';
import { StatusBadge, type TransactionStatus } from '@/components/shared/StatusBadge';

// ─── Section Header (matches WorkPlanning card header pattern) ────────────────

function SectionHeader({
    icon: Icon,
    title,
    action,
}: {
    icon: React.ElementType;
    title: string;
    action?: React.ReactNode;
}) {
    return (
        <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 border-b border-slate-200">
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 flex items-center gap-2">
                <Icon className="h-3.5 w-3.5 text-primary" />
                {title}
            </span>
            {action}
        </div>
    );
}

// ─── Field Row (label + value pair inside summary cards) ─────────────────────

function FieldRow({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="flex justify-between items-center border-b border-dashed border-slate-200 pb-2 last:border-0 last:pb-0">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{label}</span>
            <span className="text-xs font-semibold text-slate-700">{value}</span>
        </div>
    );
}

// ─── Status Toast ─────────────────────────────────────────────────────────────

function StatusToast({
    message,
    onDismiss,
}: {
    message: { type: 'success' | 'error'; text: string };
    onDismiss: () => void;
}) {
    return (
        <div
            className={`flex items-center gap-3 px-4 py-2.5 rounded-sm border text-xs font-semibold animate-in slide-in-from-top-2 fade-in duration-300 ${
                message.type === 'success'
                    ? 'bg-success-soft border-success/20 text-success'
                    : 'bg-danger-soft border-danger/20 text-danger'
            }`}
        >
            {message.type === 'success' ? (
                <CheckmarkFilled className="h-3.5 w-3.5 shrink-0" />
            ) : (
                <Warning className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="flex-1">{message.text}</span>
            <button
                onClick={onDismiss}
                className="opacity-50 hover:opacity-100 transition-opacity ml-2"
                aria-label="Dismiss"
            >
                <Close className="h-3.5 w-3.5" />
            </button>
        </div>
    );
}

// ─── Skeleton Row ─────────────────────────────────────────────────────────────

function SkeletonRow({ cols }: { cols: number }) {
    return (
        <TableRow className="h-10">
            {Array.from({ length: cols }).map((_, i) => (
                <TableCell key={i} className="py-2">
                    <div style={{ width: `${55 + (i % 3) * 20}%` }}>
                        <SkeletonText />
                    </div>
                </TableCell>
            ))}
        </TableRow>
    );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function SettingsPage() {
    const { currentUser } = useFrappeAuth();
    const [isSaving, setIsSaving] = useState(false);
    const [isTesting, setIsTesting] = useState(false);
    const [isRegistering, setIsRegistering] = useState(false);
    const [isSyncingMaster, setIsSyncingMaster] = useState(false);
    const [isSyncingStock, setIsSyncingStock] = useState(false);
    const [settings, setSettings] = useState<any>(null);
    const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    // ─── Data Hooks ───────────────────────────────────────────────────────────

    const { data: deviceSettings, isLoading, mutate: refreshSettings } = useFrappeGetDoc(
        'Console Device Settings',
        'Console Device Settings'
    );
    const { data: syncLogsData, mutate: refreshSyncLogs } = useFrappeGetDocList('Console Sync Log', {
        fields: ['*'],
        orderBy: { field: 'sync_time', order: 'desc' },
        limit: 20,
    });
    const { data: transactionLogsData, mutate: refreshTransactionLogs } = useFrappeGetDocList(
        'Console Transaction Log',
        {
            fields: ['*'],
            orderBy: { field: 'submission_time', order: 'desc' },
            limit: 10,
        }
    );

    const { call: updateSettings } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.update_settings.update_console_settings'
    );
    const { call: testConnection } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.sync_handler.handle_test_connection'
    );
    const { call: registerWithOps } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.sync_handler.register_with_ops'
    );
    const { call: syncMaster } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.sync_handler.sync_master_data'
    );
    const { call: syncStock } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.stock_sync.trigger_full_sync'
    );

    // Sync local state with fetched settings
    useEffect(() => {
        if (deviceSettings) {
            const s = { ...deviceSettings };
            s.ops_api_key = '';
            s.ops_api_secret = '';
            setSettings(s);
        }
    }, [deviceSettings]);

    // Auto-dismiss status messages after 5 s
    useEffect(() => {
        if (!statusMessage) return;
        const t = setTimeout(() => setStatusMessage(null), 5000);
        return () => clearTimeout(t);
    }, [statusMessage]);

    // ─── Handlers ─────────────────────────────────────────────────────────────

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSaving(true);
        setStatusMessage(null);
        try {
            const payload = { ...settings };
            if (!payload.ops_api_secret) delete payload.ops_api_secret;
            const res: any = await updateSettings({ settings: JSON.stringify(payload) });
            if (res?.message?.status === 'error') throw new Error(res.message.message);
            setStatusMessage({ type: 'success', text: 'Settings saved successfully.' });
            refreshSettings();
        } catch (error: any) {
            setStatusMessage({ type: 'error', text: error.message || 'Error saving settings.' });
        } finally {
            setIsSaving(false);
        }
    };

    const handleTestConnection = async () => {
        setIsTesting(true);
        setStatusMessage(null);
        try {
            const res: any = await testConnection({
                url: settings.ops_site_url,
                api_key: settings.ops_api_key,
                api_secret: settings.ops_api_secret,
            });
            const result = res?.message || res;
            if (result?.status === 'success') {
                setStatusMessage({ type: 'success', text: result.message });
            } else {
                throw new Error(result?.message);
            }
        } catch (error: any) {
            setStatusMessage({ type: 'error', text: error.message || 'Connection test failed.' });
        } finally {
            setIsTesting(false);
        }
    };

    const handleRegister = async () => {
        setIsRegistering(true);
        setStatusMessage(null);
        try {
            const res: any = await registerWithOps({});
            const result = res?.message || res;
            if (result?.status === 'success') {
                setStatusMessage({ type: 'success', text: result.message });
                refreshSettings();
            } else {
                throw new Error(result?.message);
            }
        } catch (error: any) {
            setStatusMessage({ type: 'error', text: error.message || 'Registration failed.' });
        } finally {
            setIsRegistering(false);
        }
    };

    const handleSyncMaster = async () => {
        setIsSyncingMaster(true);
        setStatusMessage(null);
        try {
            await syncMaster({ force: true });
            setStatusMessage({ type: 'success', text: 'Master data sync initiated. Logs will update shortly.' });
            setTimeout(() => { refreshSyncLogs(); refreshSettings(); }, 5000);
        } catch (error: any) {
            setStatusMessage({ type: 'error', text: error.message || 'Master sync failed.' });
        } finally {
            setIsSyncingMaster(false);
        }
    };

    const handleSyncStock = async () => {
        setIsSyncingStock(true);
        setStatusMessage(null);
        try {
            await syncStock({});
            setStatusMessage({ type: 'success', text: 'Stock sync initiated. Cache will refresh shortly.' });
            setTimeout(() => { refreshSyncLogs(); refreshSettings(); }, 5000);
        } catch (error: any) {
            setStatusMessage({ type: 'error', text: error.message || 'Stock sync failed.' });
        } finally {
            setIsSyncingStock(false);
        }
    };

    const syncLogs = syncLogsData || [];
    const transactionLogs = transactionLogsData || [];

    // ─── Loading State ────────────────────────────────────────────────────────

    if (isLoading && !settings) {
        return (
            <div className="flex flex-col items-center justify-center gap-4 h-full">
                <InlineLoading description="Initializing system settings..." />
            </div>
        );
    }

    // ─── Render ───────────────────────────────────────────────────────────────

    return (
        <div className="h-full flex flex-col overflow-hidden relative bg-background">

            {/* ── Header Strip (ProcessScreen style) ── */}
            <div className="bg-card border-b border-border px-4 py-2.5 flex items-center justify-between gap-4 z-10 shrink-0">
                <div className="flex items-center gap-3">
                    <div className="bg-primary text-primary-foreground p-1.5 rounded-sm shrink-0">
                        <SettingsAdjust className="w-5 h-5" />
                    </div>
                    <div>
                        <h1 className="text-sm font-semibold leading-tight text-foreground">
                            Console Management
                        </h1>
                        <p className="text-mini text-muted-foreground mt-0.5">
                            Device configuration, sync controls &amp; system diagnostics
                        </p>
                    </div>
                </div>
                <Tag
                    type="blue"
                    className="py-0 h-6 text-[10px] font-mono font-bold shrink-0"
                >
                    {settings?.instance_id || 'LOCAL-DEV'}
                </Tag>
            </div>

            {/* ── Body ── */}
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                <Tabs onChange={({ selectedIndex }) => {
                    if (selectedIndex === 1) refreshSyncLogs();
                    if (selectedIndex === 2) refreshTransactionLogs();
                }}>

                    {/* ── Tab Bar + Status Toast ── */}
                    <div className="px-4 pt-3 pb-0 bg-background border-b border-slate-200 shrink-0">
                        <div className="flex items-center justify-between gap-4 mb-3">
                            <TabList aria-label="Settings tabs" className="bg-slate-100 rounded-sm">
                                <Tab renderIcon={Globe}>
                                    Configuration
                                </Tab>
                                <Tab renderIcon={Renew}>
                                    Sync Logs
                                </Tab>
                                <Tab renderIcon={Activity}>
                                    Transactions
                                </Tab>
                            </TabList>
                        </div>

                        {/* Status Toast */}
                        {statusMessage && (
                            <div className="mb-3">
                                <StatusToast message={statusMessage} onDismiss={() => setStatusMessage(null)} />
                            </div>
                        )}
                    </div>

                    {/* ── Tab Content Wrapper ── */}
                    <div className="flex-1 overflow-auto p-4">
                        <TabPanels>

                        {/* ════════════════════════════════════════════
                            TAB 1 — CONFIGURATION
                        ════════════════════════════════════════════ */}
                        <TabPanel>
                            <form onSubmit={handleSave}>
                                {/* ERP Identity Banner */}
                                <div className="mb-6">
                                    <ERPAuthBadge variant="full" />
                                </div>

                                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                                    {/* ── Left Column: Connection + Device Profile ── */}
                                    <div className="lg:col-span-2 space-y-6">

                                        {/* Ops Site Connection */}
                                        <Tile className="border border-slate-200 rounded-sm overflow-hidden shadow-none p-0">
                                            <SectionHeader icon={Globe} title="Ops Site Connection" />
                                            <div className="p-5 space-y-5">
                                                <TextInput
                                                    id="ops_site_url"
                                                    labelText={<span className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">Ops Site URL *</span>}
                                                    value={settings?.ops_site_url || ''}
                                                    onChange={(e) =>
                                                        setSettings({ ...settings, ops_site_url: e.target.value })
                                                    }
                                                    placeholder="http://spp15.local"
                                                    required
                                                />

                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                                    <TextInput
                                                        id="ops_api_key"
                                                        labelText={<span className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">API Key</span>}
                                                        value={settings?.ops_api_key || ''}
                                                        onChange={(e) =>
                                                            setSettings({ ...settings, ops_api_key: e.target.value })
                                                        }
                                                        placeholder="API Token Key"
                                                    />
                                                    <PasswordInput
                                                        id="ops_api_secret"
                                                        labelText={<span className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">API Secret</span>}
                                                        value={settings?.ops_api_secret || ''}
                                                        onChange={(e) =>
                                                            setSettings({ ...settings, ops_api_secret: e.target.value })
                                                        }
                                                        placeholder="••••••••••••••••"
                                                        showPasswordLabel="Show"
                                                        hidePasswordLabel="Hide"
                                                    />
                                                </div>

                                                {/* Connection Actions */}
                                                <div className="flex items-center justify-between pt-1 border-t border-dashed border-slate-200">
                                                    <Button
                                                        kind="secondary"
                                                        size="sm"
                                                        type="button"
                                                        onClick={handleRegister}
                                                        disabled={isRegistering || !settings?.ops_site_url}
                                                        renderIcon={Flash}
                                                        className="h-9 gap-2 text-[10px] font-bold uppercase tracking-wider bg-slate-900 text-white hover:bg-slate-800 border-none"
                                                    >
                                                        {settings?.registration_status === 'Registered'
                                                            ? 'Re-Register with Ops'
                                                            : 'Register with Ops'}
                                                    </Button>
                                                    <Button
                                                        kind="ghost"
                                                        size="sm"
                                                        type="button"
                                                        onClick={handleTestConnection}
                                                        disabled={isTesting}
                                                        renderIcon={Security}
                                                        className="h-9 gap-2 text-[10px] font-bold uppercase tracking-wider border-slate-200 text-slate-700 hover:bg-slate-50"
                                                    >
                                                        Test Connection
                                                    </Button>
                                                </div>
                                            </div>
                                        </Tile>

                                        {/* Device Profile */}
                                        <Tile className="border border-slate-200 rounded-sm overflow-hidden shadow-none p-0">
                                            <SectionHeader icon={Package} title="Device Profile" />
                                            <div className="p-5">
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                                    <TextInput
                                                        id="device_id"
                                                        labelText={<span className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">Device Identifier *</span>}
                                                        value={settings?.device_id || ''}
                                                        onChange={(e) =>
                                                            setSettings({ ...settings, device_id: e.target.value })
                                                        }
                                                        placeholder="e.g. MIX-01"
                                                        required
                                                    />
                                                    <TextInput
                                                        id="device_name"
                                                        labelText={<span className="text-[10px] font-semibold uppercase text-slate-400 tracking-wider">Display Name *</span>}
                                                        value={settings?.device_name || ''}
                                                        onChange={(e) =>
                                                            setSettings({ ...settings, device_name: e.target.value })
                                                        }
                                                        placeholder="e.g. Primary Mixing Unit"
                                                        required
                                                    />
                                                </div>
                                            </div>
                                        </Tile>
                                    </div>

                                    {/* ── Right Column: System Sync ── */}
                                    <div>
                                        <Tile className="border border-slate-200 rounded-sm overflow-hidden shadow-none flex flex-col p-0">
                                            <SectionHeader icon={Renew} title="System Sync" />
                                            <div className="p-5 flex-1 space-y-4">

                                                {/* Master Sync Toggle */}
                                                <div className="flex items-center justify-between p-3 rounded-sm bg-slate-50 border border-slate-200">
                                                    <div className="space-y-0.5">
                                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 block">
                                                            Master Sync
                                                        </span>
                                                        <p className="text-[10px] text-slate-400 font-medium">
                                                            Enable background data retrieval
                                                        </p>
                                                    </div>
                                                    <Toggle
                                                        id="is_sync_enabled"
                                                        labelA="Off"
                                                        labelB="On"
                                                        toggled={settings?.is_sync_enabled === 1}
                                                        onToggle={(checked) =>
                                                            setSettings({ ...settings, is_sync_enabled: checked ? 1 : 0 })
                                                        }
                                                        size="sm"
                                                    />
                                                </div>

                                                {/* Force Sync Buttons */}
                                                <div className="space-y-2">
                                                    <Button
                                                        kind="ghost"
                                                        size="sm"
                                                        type="button"
                                                        onClick={handleSyncMaster}
                                                        disabled={isSyncingMaster}
                                                        renderIcon={DataBase}
                                                        className="w-full justify-start h-10 gap-3 px-3 rounded-sm border-slate-200 hover:bg-slate-50 text-slate-700"
                                                    >
                                                        <div className="text-left">
                                                            <div className="text-[10px] font-bold uppercase tracking-wider leading-none">
                                                                Force Master Sync
                                                            </div>
                                                            <div className="text-[9px] text-slate-400 leading-none mt-0.5">
                                                                Items, BOMs, Users
                                                            </div>
                                                        </div>
                                                    </Button>
                                                    <Button
                                                        kind="ghost"
                                                        size="sm"
                                                        type="button"
                                                        onClick={handleSyncStock}
                                                        disabled={isSyncingStock}
                                                        renderIcon={Renew}
                                                        className="w-full justify-start h-10 gap-3 px-3 rounded-sm border-slate-200 hover:bg-slate-50 text-slate-700"
                                                    >
                                                        <div className="text-left">
                                                            <div className="text-[10px] font-bold uppercase tracking-wider leading-none">
                                                                Force Stock Sync
                                                            </div>
                                                            <div className="text-[9px] text-slate-400 leading-none mt-0.5">
                                                                Balances, Warehouses
                                                            </div>
                                                        </div>
                                                    </Button>
                                                </div>

                                                {/* Sync Metadata */}
                                                <div className="pt-3 border-t border-dashed border-slate-200 space-y-2">
                                                    <FieldRow
                                                        label="Auto-Interval"
                                                        value={
                                                            <Tag type="gray" className="text-[10px] font-mono h-5">
                                                                {settings?.sync_interval_minutes || 60}m
                                                            </Tag>
                                                        }
                                                    />
                                                    <FieldRow
                                                        label="Last Sync"
                                                        value={
                                                            <span className="font-mono text-[10px] text-slate-600">
                                                                {settings?.last_sync_time
                                                                    ? format(new Date(settings.last_sync_time), 'HH:mm:ss')
                                                                    : 'Never'}
                                                            </span>
                                                        }
                                                    />
                                                </div>

                                                {/* Webhook Info */}
                                                <div className="p-3 bg-info-soft border border-info/20 rounded-sm">
                                                    <p className="text-[10px] text-info/80 font-medium leading-relaxed">
                                                        Real-time updates are handled via secure webhooks from the Ops site.
                                                    </p>
                                                </div>
                                            </div>

                                            {/* Save Button in Footer */}
                                            <div className="p-5 pt-0">
                                                <Button
                                                    type="submit"
                                                    kind="primary"
                                                    renderIcon={Save}
                                                    className="w-full h-10 gap-2 font-bold uppercase tracking-wider text-xs bg-slate-900 hover:bg-slate-800 text-white"
                                                    disabled={isSaving}
                                                >
                                                    Save Configuration
                                                </Button>
                                            </div>
                                        </Tile>
                                    </div>
                                </div>
                            </form>
                        </TabPanel>

                        {/* ════════════════════════════════════════════
                            TAB 2 — SYNC LOGS
                        ════════════════════════════════════════════ */}
                        <TabPanel>
                            <Tile className="border border-slate-200 rounded-sm overflow-hidden shadow-none p-0">
                                <SectionHeader
                                    icon={Renew}
                                    title="Synchronisation History"
                                    action={
                                        <Button
                                            kind="ghost"
                                            size="sm"
                                            onClick={() => refreshSyncLogs()}
                                            renderIcon={Renew}
                                            className="h-7 text-[10px] gap-1.5 font-bold uppercase tracking-wider text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                                        >
                                            Reload
                                        </Button>
                                    }
                                />
                                <Table size="sm">
                                    <TableHead>
                                        <TableRow className="h-9 bg-slate-50 border-b border-slate-200">
                                            <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4">Time</TableHeader>
                                            <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4">Type</TableHeader>
                                            <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4">Trigger</TableHeader>
                                            <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4">Status</TableHeader>
                                            <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4 text-right">Count</TableHeader>
                                            <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4 text-right">Dur (s)</TableHeader>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {!syncLogsData ? (
                                            Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} cols={6} />)
                                        ) : syncLogs.length > 0 ? (
                                            syncLogs.map((log: any) => (
                                                <TableRow
                                                    key={log.name}
                                                    className="h-10 hover:bg-slate-50 transition-colors border-b border-slate-100"
                                                >
                                                    <TableCell className="font-mono text-[11px] font-semibold text-slate-700 px-4 tabular whitespace-nowrap">
                                                        {format(new Date(log.sync_time), 'yyyy-MM-dd HH:mm:ss')}
                                                    </TableCell>
                                                    <TableCell className="px-4">
                                                        <Tag
                                                            type="gray"
                                                            className="text-[9px] py-0 h-4 font-bold"
                                                        >
                                                            {log.sync_type}
                                                        </Tag>
                                                    </TableCell>
                                                    <TableCell className="px-4 text-[11px] text-slate-500 font-medium">
                                                        {log.trigger_type}
                                                    </TableCell>
                                                    <TableCell className="px-4">
                                                        <StatusBadge status={log.status as TransactionStatus} size="sm" />
                                                    </TableCell>
                                                    <TableCell className="text-right font-mono text-[11px] font-semibold text-slate-700 px-4 tabular">
                                                        {log.items_synced}
                                                    </TableCell>
                                                    <TableCell className="text-right font-mono text-[11px] font-semibold text-slate-700 px-4 tabular">
                                                        {log.duration}
                                                    </TableCell>
                                                </TableRow>
                                            ))
                                        ) : (
                                            <TableRow>
                                                <TableCell colSpan={6} className="h-32 text-center">
                                                    <div className="flex flex-col items-center gap-2 text-slate-400">
                                                        <Time className="h-8 w-8 opacity-20" />
                                                        <span className="text-[10px] font-bold uppercase tracking-widest">
                                                            No sync logs found
                                                        </span>
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        )}
                                    </TableBody>
                                </Table>
                            </Tile>
                        </TabPanel>

                        {/* ════════════════════════════════════════════
                            TAB 3 — TRANSACTION LOGS
                        ════════════════════════════════════════════ */}
                        <TabPanel>
                            <Tile className="border border-slate-200 rounded-sm overflow-hidden shadow-none p-0">
                                <SectionHeader
                                    icon={Activity}
                                    title="MES Submission Log"
                                    action={
                                        <Button
                                            kind="ghost"
                                            size="sm"
                                            onClick={() => refreshTransactionLogs()}
                                            renderIcon={Renew}
                                            className="h-7 text-[10px] gap-1.5 font-bold uppercase tracking-wider text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                                        >
                                            Reload
                                        </Button>
                                    }
                                />
                                <Table size="sm">
                                    <TableHead>
                                        <TableRow className="h-9 bg-slate-50 border-b border-slate-200">
                                            <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4">Time</TableHeader>
                                            <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4">Process</TableHeader>
                                            <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4">Ref ID</TableHeader>
                                            <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4">User</TableHeader>
                                            <TableHeader className="text-[10px] font-bold uppercase tracking-wider h-9 py-0 px-4">Status</TableHeader>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {!transactionLogsData ? (
                                            Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} cols={5} />)
                                        ) : transactionLogs.length > 0 ? (
                                            transactionLogs.map((log: any) => (
                                                <TableRow
                                                    key={log.name}
                                                    className="h-10 hover:bg-slate-50 transition-colors border-b border-slate-100"
                                                >
                                                    <TableCell className="font-mono text-[11px] font-semibold text-slate-700 px-4 tabular whitespace-nowrap">
                                                        {format(new Date(log.submission_time), 'yyyy-MM-dd HH:mm:ss')}
                                                    </TableCell>
                                                    <TableCell className="px-4 text-[10px] uppercase font-bold text-slate-700 tracking-tight">
                                                        {(log.process_code || '').replace(/_/g, ' ')}
                                                    </TableCell>
                                                    <TableCell className="px-4 font-mono text-[11px] text-primary font-semibold">
                                                        {log.reference_id}
                                                    </TableCell>
                                                    <TableCell className="px-4 text-[11px] text-slate-500 font-medium">
                                                        {log.submitted_by}
                                                    </TableCell>
                                                    <TableCell className="px-4">
                                                        <StatusBadge status={log.status as TransactionStatus} size="sm" />
                                                    </TableCell>
                                                </TableRow>
                                            ))
                                        ) : (
                                            <TableRow>
                                                <TableCell colSpan={5} className="h-32 text-center">
                                                    <div className="flex flex-col items-center gap-2 text-slate-400">
                                                        <Activity className="h-8 w-8 opacity-20" />
                                                        <span className="text-[10px] font-bold uppercase tracking-widest">
                                                            No transaction records found
                                                        </span>
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        )}
                                    </TableBody>
                                </Table>
                            </Tile>
                        </TabPanel>

                        </TabPanels>
                    </div>
                </Tabs>
            </div>

            {/* ── Footer Status Strip ── */}
            <div className="px-4 py-1.5 bg-card border-t border-border flex items-center justify-between text-mini text-muted-foreground shrink-0">
                <div className="flex gap-4 items-center">
                    <span>Console Management v1.0</span>
                    {currentUser && (
                        <span className="opacity-60">Session: {currentUser}</span>
                    )}
                </div>
                <span className="font-mono text-[10px] opacity-40">
                    {settings?.instance_id || 'LOCAL-DEV'}
                </span>
            </div>
        </div>
    );
}
