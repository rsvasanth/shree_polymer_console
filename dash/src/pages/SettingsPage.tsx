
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
    InlineNotification,
    Stack,
} from '@carbon/react';
import {
    SettingsAdjust,
    Renew,
    Save,
    Globe,
    Flash,
    Package,
    Security,
    ShieldAlert,
    Activity,
    DataBase,
    Logout,
    Time,
} from '@carbon/icons-react';
import { format } from 'date-fns';
import { useERPAuth } from '@/hooks/useERPAuth';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function statusTag(status: string) {
    if (status === 'Success') return <Tag type="green">{status}</Tag>;
    if (status === 'Failed') return <Tag type="red">{status}</Tag>;
    if (status === 'Pending') return <Tag type="warm-gray">{status}</Tag>;
    return <Tag type="gray">{status}</Tag>;
}

function SkeletonRow({ cols }: { cols: number }) {
    return (
        <TableRow>
            {Array.from({ length: cols }).map((_, i) => (
                <TableCell key={i}>
                    <SkeletonText />
                </TableCell>
            ))}
        </TableRow>
    );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function SettingsPage() {
    const { currentUser } = useFrappeAuth();
    const { isERPAuthenticated, erpUser, isLoading: isERPAuthLoading, connectToERP, disconnectFromERP } = useERPAuth();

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
            <div className="spp-process-screen">
                <div className="spp-empty-state">
                    <InlineLoading description="Initializing system settings..." />
                </div>
            </div>
        );
    }

    // ─── Render ───────────────────────────────────────────────────────────────

    return (
        <div className="spp-process-screen">

            {/* ── Header ── */}
            <div className="spp-process-header">
                <div className="spp-process-header__title-block">
                    <span className="spp-process-header__icon">
                        <SettingsAdjust size={20} />
                    </span>
                    <div>
                        <p className="spp-process-header__title">Console Management</p>
                        <p className="spp-process-header__subtitle">
                            Device configuration, sync controls &amp; system diagnostics
                        </p>
                    </div>
                </div>
                <div className="spp-process-header__meta">
                    <Tag type="blue">{settings?.instance_id || 'LOCAL-DEV'}</Tag>
                </div>
            </div>

            {/* ── Body ── */}
            <div className="spp-process-body">
                <Tabs
                    className="spp-fill-column"
                    onChange={({ selectedIndex }) => {
                        if (selectedIndex === 1) refreshSyncLogs();
                        if (selectedIndex === 2) refreshTransactionLogs();
                    }}
                >
                    <TabList aria-label="Settings tabs">
                        <Tab renderIcon={Globe}>Configuration</Tab>
                        <Tab renderIcon={Renew}>Sync Logs</Tab>
                        <Tab renderIcon={Activity}>Transactions</Tab>
                    </TabList>

                    {statusMessage && (
                        <InlineNotification
                            kind={statusMessage.type === 'success' ? 'success' : 'error'}
                            lowContrast
                            title={statusMessage.type === 'success' ? 'Saved' : 'Error'}
                            subtitle={statusMessage.text}
                            onCloseButtonClick={() => setStatusMessage(null)}
                        />
                    )}

                    <div className="spp-scroll">
                        <TabPanels>

                            {/* ════════════════════════════════
                                TAB 1 — CONFIGURATION
                            ════════════════════════════════ */}
                            <TabPanel>
                                <form onSubmit={handleSave}>
                                    <Stack gap={6}>

                                        {/* ERP Identity Banner */}
                                        <Tile>
                                            <Stack gap={4}>
                                                {isERPAuthLoading ? (
                                                    <InlineLoading description="Checking ERP identity..." />
                                                ) : (
                                                    <InlineNotification
                                                        kind={isERPAuthenticated ? 'success' : 'warning'}
                                                        lowContrast
                                                        hideCloseButton
                                                        title={isERPAuthenticated ? 'ERP Identity Connected' : 'ERP Identity Not Connected'}
                                                        subtitle={isERPAuthenticated
                                                            ? `Transactions will be attributed to ${erpUser}`
                                                            : 'Transactions will use the device service account (no operator attribution)'
                                                        }
                                                    />
                                                )}
                                                <div className="spp-actions-end">
                                                    {isERPAuthenticated ? (
                                                        <Button
                                                            kind="ghost"
                                                            size="sm"
                                                            renderIcon={Logout}
                                                            onClick={disconnectFromERP}
                                                        >
                                                            Disconnect
                                                        </Button>
                                                    ) : (
                                                        <Button
                                                            kind="primary"
                                                            size="sm"
                                                            renderIcon={Security}
                                                            onClick={connectToERP}
                                                        >
                                                            Connect to ERP
                                                        </Button>
                                                    )}
                                                </div>
                                            </Stack>
                                        </Tile>

                                        {/* Two-column layout: config left, sync right */}
                                        <div className="spp-columns">

                                            {/* ── Left: Connection + Device Profile ── */}
                                            <div className="spp-fill-column">
                                                <Stack gap={5}>

                                                    {/* Ops Site Connection */}
                                                    <Tile>
                                                        <Stack gap={5}>
                                                            <h4 className="spp-section-title">
                                                                <Globe size={16} /> Ops Site Connection
                                                            </h4>
                                                            <TextInput
                                                                id="ops_site_url"
                                                                labelText="Ops Site URL"
                                                                value={settings?.ops_site_url || ''}
                                                                onChange={(e) =>
                                                                    setSettings({ ...settings, ops_site_url: e.target.value })
                                                                }
                                                                placeholder="http://spp15.local"
                                                                required
                                                            />
                                                            <div className="spp-field-row">
                                                                <TextInput
                                                                    id="ops_api_key"
                                                                    labelText="API Key"
                                                                    value={settings?.ops_api_key || ''}
                                                                    onChange={(e) =>
                                                                        setSettings({ ...settings, ops_api_key: e.target.value })
                                                                    }
                                                                    placeholder="API Token Key"
                                                                />
                                                                <PasswordInput
                                                                    id="ops_api_secret"
                                                                    labelText="API Secret"
                                                                    value={settings?.ops_api_secret || ''}
                                                                    onChange={(e) =>
                                                                        setSettings({ ...settings, ops_api_secret: e.target.value })
                                                                    }
                                                                    placeholder="••••••••••••••••"
                                                                    showPasswordLabel="Show"
                                                                    hidePasswordLabel="Hide"
                                                                />
                                                            </div>
                                                            <div className="spp-row spp-row--between">
                                                                <Button
                                                                    kind="secondary"
                                                                    size="sm"
                                                                    type="button"
                                                                    renderIcon={Flash}
                                                                    onClick={handleRegister}
                                                                    disabled={isRegistering || !settings?.ops_site_url}
                                                                >
                                                                    {settings?.registration_status === 'Registered'
                                                                        ? 'Re-Register with Ops'
                                                                        : 'Register with Ops'}
                                                                </Button>
                                                                <Button
                                                                    kind="ghost"
                                                                    size="sm"
                                                                    type="button"
                                                                    renderIcon={Security}
                                                                    onClick={handleTestConnection}
                                                                    disabled={isTesting}
                                                                >
                                                                    Test Connection
                                                                </Button>
                                                            </div>
                                                        </Stack>
                                                    </Tile>

                                                    {/* Device Profile */}
                                                    <Tile>
                                                        <Stack gap={5}>
                                                            <h4 className="spp-section-title">
                                                                <Package size={16} /> Device Profile
                                                            </h4>
                                                            <div className="spp-field-row">
                                                                <TextInput
                                                                    id="device_id"
                                                                    labelText="Device Identifier"
                                                                    value={settings?.device_id || ''}
                                                                    onChange={(e) =>
                                                                        setSettings({ ...settings, device_id: e.target.value })
                                                                    }
                                                                    placeholder="e.g. MIX-01"
                                                                    required
                                                                />
                                                                <TextInput
                                                                    id="device_name"
                                                                    labelText="Display Name"
                                                                    value={settings?.device_name || ''}
                                                                    onChange={(e) =>
                                                                        setSettings({ ...settings, device_name: e.target.value })
                                                                    }
                                                                    placeholder="e.g. Primary Mixing Unit"
                                                                    required
                                                                />
                                                            </div>
                                                        </Stack>
                                                    </Tile>
                                                </Stack>
                                            </div>

                                            {/* ── Right: System Sync ── */}
                                            <div className="spp-side-panel">
                                                <Tile>
                                                    <Stack gap={5}>
                                                        <h4 className="spp-section-title">
                                                            <Renew size={16} /> System Sync
                                                        </h4>

                                                        {/* Master Sync Toggle */}
                                                        <div className="spp-row spp-row--between">
                                                            <div>
                                                                <p className="spp-section-title">Master Sync</p>
                                                                <p className="spp-text-secondary">Enable background data retrieval</p>
                                                            </div>
                                                            <Toggle
                                                                id="is_sync_enabled"
                                                                labelA="Off"
                                                                labelB="On"
                                                                toggled={settings?.is_sync_enabled === 1}
                                                                onToggle={(checked: boolean) =>
                                                                    setSettings({ ...settings, is_sync_enabled: checked ? 1 : 0 })
                                                                }
                                                                size="sm"
                                                            />
                                                        </div>

                                                        {/* Force Sync Buttons */}
                                                        <Stack gap={3}>
                                                            <Button
                                                                kind="ghost"
                                                                size="sm"
                                                                type="button"
                                                                renderIcon={DataBase}
                                                                onClick={handleSyncMaster}
                                                                disabled={isSyncingMaster}
                                                            >
                                                                Force Master Sync
                                                            </Button>
                                                            <Button
                                                                kind="ghost"
                                                                size="sm"
                                                                type="button"
                                                                renderIcon={Renew}
                                                                onClick={handleSyncStock}
                                                                disabled={isSyncingStock}
                                                            >
                                                                Force Stock Sync
                                                            </Button>
                                                        </Stack>

                                                        {/* Sync Metadata */}
                                                        <Stack gap={2}>
                                                            <div className="spp-row spp-row--between">
                                                                <span className="spp-kv__label">Auto-Interval</span>
                                                                <Tag type="gray">
                                                                    {settings?.sync_interval_minutes || 60}m
                                                                </Tag>
                                                            </div>
                                                            <div className="spp-row spp-row--between">
                                                                <span className="spp-kv__label">Last Sync</span>
                                                                <span className="spp-kv__value">
                                                                    {settings?.last_sync_time
                                                                        ? format(new Date(settings.last_sync_time), 'HH:mm:ss')
                                                                        : 'Never'}
                                                                </span>
                                                            </div>
                                                        </Stack>

                                                        {/* Webhook info */}
                                                        <InlineNotification
                                                            kind="info"
                                                            lowContrast
                                                            hideCloseButton
                                                            title=""
                                                            subtitle="Real-time updates are handled via secure webhooks from the Ops site."
                                                        />

                                                        {/* Save Button */}
                                                        <div className="spp-actions-end">
                                                            <Button
                                                                type="submit"
                                                                kind="primary"
                                                                renderIcon={Save}
                                                                disabled={isSaving}
                                                            >
                                                                {isSaving ? 'Saving…' : 'Save Configuration'}
                                                            </Button>
                                                        </div>
                                                    </Stack>
                                                </Tile>
                                            </div>
                                        </div>
                                    </Stack>
                                </form>
                            </TabPanel>

                            {/* ════════════════════════════════
                                TAB 2 — SYNC LOGS
                            ════════════════════════════════ */}
                            <TabPanel>
                                <Tile>
                                    <Stack gap={4}>
                                        <div className="spp-row spp-row--between">
                                            <h4 className="spp-section-title">Synchronisation History</h4>
                                            <Button
                                                kind="ghost"
                                                size="sm"
                                                renderIcon={Renew}
                                                onClick={() => refreshSyncLogs()}
                                            >
                                                Reload
                                            </Button>
                                        </div>
                                        <Table size="sm">
                                            <TableHead>
                                                <TableRow>
                                                    <TableHeader>Time</TableHeader>
                                                    <TableHeader>Type</TableHeader>
                                                    <TableHeader>Trigger</TableHeader>
                                                    <TableHeader>Status</TableHeader>
                                                    <TableHeader>Count</TableHeader>
                                                    <TableHeader>Dur (s)</TableHeader>
                                                </TableRow>
                                            </TableHead>
                                            <TableBody>
                                                {!syncLogsData ? (
                                                    Array.from({ length: 5 }).map((_, i) => (
                                                        <SkeletonRow key={i} cols={6} />
                                                    ))
                                                ) : syncLogs.length > 0 ? (
                                                    syncLogs.map((log: any) => (
                                                        <TableRow key={log.name}>
                                                            <TableCell>
                                                                {format(new Date(log.sync_time), 'yyyy-MM-dd HH:mm:ss')}
                                                            </TableCell>
                                                            <TableCell>
                                                                <Tag type="gray">{log.sync_type}</Tag>
                                                            </TableCell>
                                                            <TableCell>{log.trigger_type}</TableCell>
                                                            <TableCell>{statusTag(log.status)}</TableCell>
                                                            <TableCell>{log.items_synced}</TableCell>
                                                            <TableCell>{log.duration}</TableCell>
                                                        </TableRow>
                                                    ))
                                                ) : (
                                                    <TableRow>
                                                        <TableCell colSpan={6}>
                                                            <div className="spp-empty-state">
                                                                <Time size={32} />
                                                                <p className="spp-text-secondary">No sync logs found</p>
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                )}
                                            </TableBody>
                                        </Table>
                                    </Stack>
                                </Tile>
                            </TabPanel>

                            {/* ════════════════════════════════
                                TAB 3 — TRANSACTION LOGS
                            ════════════════════════════════ */}
                            <TabPanel>
                                <Tile>
                                    <Stack gap={4}>
                                        <div className="spp-row spp-row--between">
                                            <h4 className="spp-section-title">MES Submission Log</h4>
                                            <Button
                                                kind="ghost"
                                                size="sm"
                                                renderIcon={Renew}
                                                onClick={() => refreshTransactionLogs()}
                                            >
                                                Reload
                                            </Button>
                                        </div>
                                        <Table size="sm">
                                            <TableHead>
                                                <TableRow>
                                                    <TableHeader>Time</TableHeader>
                                                    <TableHeader>Process</TableHeader>
                                                    <TableHeader>Ref ID</TableHeader>
                                                    <TableHeader>User</TableHeader>
                                                    <TableHeader>Status</TableHeader>
                                                </TableRow>
                                            </TableHead>
                                            <TableBody>
                                                {!transactionLogsData ? (
                                                    Array.from({ length: 5 }).map((_, i) => (
                                                        <SkeletonRow key={i} cols={5} />
                                                    ))
                                                ) : transactionLogs.length > 0 ? (
                                                    transactionLogs.map((log: any) => (
                                                        <TableRow key={log.name}>
                                                            <TableCell>
                                                                {format(new Date(log.submission_time), 'yyyy-MM-dd HH:mm:ss')}
                                                            </TableCell>
                                                            <TableCell>
                                                                {(log.process_code || '').replace(/_/g, ' ')}
                                                            </TableCell>
                                                            <TableCell>{log.reference_id}</TableCell>
                                                            <TableCell>{log.submitted_by}</TableCell>
                                                            <TableCell>{statusTag(log.status)}</TableCell>
                                                        </TableRow>
                                                    ))
                                                ) : (
                                                    <TableRow>
                                                        <TableCell colSpan={5}>
                                                            <div className="spp-empty-state">
                                                                <Activity size={32} />
                                                                <p className="spp-text-secondary">No transaction records found</p>
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                )}
                                            </TableBody>
                                        </Table>
                                    </Stack>
                                </Tile>
                            </TabPanel>

                        </TabPanels>
                    </div>
                </Tabs>
            </div>

            {/* ── Footer ── */}
            <div className="spp-process-footer">
                <div className="spp-row">
                    <span>Console Management v1.0</span>
                    {currentUser && (
                        <span className="spp-text-secondary">Session: {currentUser}</span>
                    )}
                </div>
                <span>{settings?.instance_id || 'LOCAL-DEV'}</span>
            </div>
        </div>
    );
}
