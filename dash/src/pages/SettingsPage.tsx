
import { useEffect, useState } from 'react';
import { useFrappeAuth, useFrappePostCall, useFrappeGetDoc, useFrappeGetDocList, useFrappeUpdateDoc } from 'frappe-react-sdk';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import {
    Terminal, CheckCircle2, RefreshCw, Save, Settings, Globe, Zap, Key, Loader2, Package, AlertTriangle, ShieldCheck, History, Activity, Database
} from 'lucide-react';
import { format } from 'date-fns';
import { StockCacheTable } from '@/components/shared/StockCacheTable';
import { ERPAuthBadge } from '@/components/shared/ERPAuthBadge';
import { ConnectivityStatus } from '@/components/shared/ConnectivityStatus';
import { UserBadge } from '@/components/shared/UserBadge';
import { ThemeToggle } from '@/components/theme-toggle';

export default function SettingsPage() {
    const { currentUser } = useFrappeAuth()
    const [isSaving, setIsSaving] = useState(false)
    const [isTesting, setIsTesting] = useState(false)
    const [isRegistering, setIsRegistering] = useState(false)
    const [isSyncingMaster, setIsSyncingMaster] = useState(false)
    const [isSyncingStock, setIsSyncingStock] = useState(false)
    const [isDeploying, setIsDeploying] = useState(false)
    const [settings, setSettings] = useState<any>(null)
    const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null)

    // Data Hooks
    const { data: deviceSettings, isLoading, mutate: refreshSettings } = useFrappeGetDoc('Console Device Settings', 'Console Device Settings')
    const { data: syncLogsData, mutate: refreshSyncLogs } = useFrappeGetDocList('Console Sync Log', {
        fields: ['*'],
        orderBy: { field: 'sync_time', order: 'desc' },
        limit: 20
    })
    const { data: transactionLogsData, mutate: refreshTransactionLogs } = useFrappeGetDocList('Console Transaction Log', {
        fields: ['*'],
        orderBy: { field: 'submission_time', order: 'desc' },
        limit: 10
    })

    const { call: updateSettings } = useFrappePostCall('shree_polymer_console.shree_polymer_console.update_settings.update_console_settings')

    const { call: testConnection } = useFrappePostCall('shree_polymer_console.shree_polymer_console.sync_handler.handle_test_connection')
    const { call: registerWithOps } = useFrappePostCall('shree_polymer_console.shree_polymer_console.sync_handler.register_with_ops')
    const { call: syncMaster } = useFrappePostCall('shree_polymer_console.shree_polymer_console.sync_handler.sync_master_data')
    const { call: syncStock } = useFrappePostCall('shree_polymer_console.shree_polymer_console.stock_sync.trigger_full_sync')
    const { call: reinitializeConfigs } = useFrappePostCall('shree_polymer_console.shree_polymer_console.api.reinitialize_system_configs')

    // Initialize/Sync local state with hook data
    useEffect(() => {
        if (deviceSettings) {
            const s = { ...deviceSettings }
            s.ops_api_key = ''
            s.ops_api_secret = '' // Empty for security but allows partial updates
            setSettings(s)
        }
    }, [deviceSettings])

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault()
        setIsSaving(true)
        setStatusMessage(null)

        try {
            const payload = { ...settings }
            // Remove secret if not touched
            if (!payload.ops_api_secret) {
                delete payload.ops_api_secret
            }

            // Using Custom API endpoint for robust Singleton updates
            const res: any = await updateSettings({ settings: JSON.stringify(payload) })

            if (res?.message?.status === 'error') {
                throw new Error(res.message.message)
            }

            setStatusMessage({ type: 'success', text: 'Settings saved successfully.' })
            refreshSettings()
        } catch (error: any) {
            console.error('Save error:', error)
            setStatusMessage({ type: 'error', text: error.message || 'Error saving settings.' })
        } finally {
            setIsSaving(false)
        }
    }

    const handleTestConnection = async () => {
        setIsTesting(true)
        setStatusMessage(null)
        try {
            // Pass current input values to test before saving
            const res: any = await testConnection({
                url: settings.ops_site_url,
                api_key: settings.ops_api_key,
                api_secret: settings.ops_api_secret
            })

            // Frappe wraps response in 'message'
            const result = res?.message || res;

            if (result?.status === 'success') {
                setStatusMessage({ type: 'success', text: result.message })
            } else if (result?.status === 'error') {
                throw new Error(result.message)
            }
        } catch (error: any) {
            console.error('Connection test error:', error)
            setStatusMessage({ type: 'error', text: error.message || 'Connection test failed.' })
        } finally {
            setIsTesting(false)
        }
    }

    const handleRegister = async () => {
        setIsRegistering(true)
        setStatusMessage(null)
        try {
            const res: any = await registerWithOps({})
            const result = res?.message || res;

            if (result?.status === 'success') {
                setStatusMessage({ type: 'success', text: result.message })
                refreshSettings()
            } else if (result?.status === 'error') {
                throw new Error(result.message)
            }
        } catch (error: any) {
            console.error('Registration error:', error)
            setStatusMessage({ type: 'error', text: error.message || 'Registration failed.' })
        } finally {
            setIsRegistering(false)
        }
    }

    const handleSyncMaster = async () => {
        setIsSyncingMaster(true)
        setStatusMessage(null)
        try {
            await syncMaster({ force: true })
            setStatusMessage({ type: 'success', text: 'Master data sync initiated.' })
            setTimeout(() => {
                refreshSyncLogs()
                refreshSettings()
            }, 5000)
        } catch (error: any) {
            setStatusMessage({ type: 'error', text: error.message || 'Master sync failed.' })
        } finally {
            setIsSyncingMaster(false)
        }
    }

    const handleSyncStock = async () => {
        setIsSyncingStock(true)
        setStatusMessage(null)
        try {
            await syncStock({})
            setStatusMessage({ type: 'success', text: 'Stock sync initiated.' })
            setTimeout(() => {
                refreshSyncLogs()
                refreshSettings()
            }, 5000)
        } catch (error: any) {
            setStatusMessage({ type: 'error', text: error.message || 'Stock sync failed.' })
        } finally {
            setIsSyncingStock(false)
        }
    }

    const handleDeployConfigs = async () => {
        setIsDeploying(true)
        setStatusMessage(null)
        try {
            const res: any = await reinitializeConfigs({})
            const result = res?.message || res;
            if (result?.status === 'Success') {
                setStatusMessage({ type: 'success', text: result.message })
            } else {
                throw new Error(result?.message || 'Deployment failed.')
            }
        } catch (error: any) {
            console.error('Config deploy error:', error)
            setStatusMessage({ type: 'error', text: error.message || 'Config deploy failed.' })
        } finally {
            setIsDeploying(false)
        }
    }

    if (isLoading && !settings) {
        return <div className="p-8 text-center flex flex-col items-center justify-center gap-4 h-full">
            <Loader2 className="animate-spin h-8 w-8 text-primary" />
            <p className="text-muted-foreground font-medium">Initializing system settings...</p>
        </div>
    }

    const syncLogs = syncLogsData || []
    const transactionLogs = transactionLogsData || []

    return (
        <div className="flex flex-col h-full bg-background text-foreground overflow-hidden">
            {/* Header */}
            <header className="flex h-12 shrink-0 items-center justify-between border-b px-6 bg-muted/20">
                <div className="flex items-center gap-2">
                    <Settings className="h-4 w-4 text-primary" />
                    <h1 className="text-sm font-bold uppercase tracking-wider">Console Management</h1>
                    <Badge variant="outline" className="ml-2 py-0 h-5 text-[10px] bg-primary/5">
                        Instance: {settings?.instance_id || 'LOCAL-DEV'}
                    </Badge>
                </div>
                <div className="flex items-center gap-4">
                    <ConnectivityStatus />
                    <UserBadge />
                    <ThemeToggle />
                </div>
            </header>

            {/* Main Content using Tabs */}
            <main className="flex-1 overflow-auto">
                <Tabs defaultValue="config" className="w-full h-full flex flex-col">
                    <div className="px-6 pt-4 border-b bg-background sticky top-0 z-10">
                        <TabsList className="bg-muted/50 p-1">
                            <TabsTrigger value="config" className="gap-2 px-4 py-1.5 text-xs data-[state=active]:bg-primary data-[state=active]:text-white data-[state=active]:border-2 data-[state=active]:border-primary">
                                <Globe className="h-3.5 w-3.5" />
                                Configuration
                            </TabsTrigger>
                            <TabsTrigger value="sync" className="gap-2 px-4 py-1.5 text-xs data-[state=active]:bg-primary data-[state=active]:text-white data-[state=active]:border-2 data-[state=active]:border-primary" onClick={() => refreshSyncLogs()}>
                                <RefreshCw className="h-3.5 w-3.5" />
                                Sync Logs
                            </TabsTrigger>
                            <TabsTrigger value="transactions" className="gap-2 px-4 py-1.5 text-xs data-[state=active]:bg-primary data-[state=active]:text-white data-[state=active]:border-2 data-[state=active]:border-primary" onClick={() => refreshTransactionLogs()}>
                                <Activity className="h-3.5 w-3.5" />
                                Transaction Logs
                            </TabsTrigger>
                            <TabsTrigger value="cache" className="gap-2 px-4 py-1.5 text-xs data-[state=active]:bg-primary data-[state=active]:text-white data-[state=active]:border-2 data-[state=active]:border-primary">
                                <Database className="h-3.5 w-3.5" />
                                Stock Cache
                            </TabsTrigger>
                        </TabsList>

                        {/* Status Alert Overlay - Sticky below header */}
                        {statusMessage && (
                            <div className="mt-4 animate-in fade-in slide-in-from-top-2 duration-300">
                                <Alert variant={statusMessage.type === 'success' ? 'default' : 'destructive'} className={`${statusMessage.type === 'success' ? 'bg-green-500/10 border-green-500/20 py-2' : 'py-2'}`}>
                                    <div className="flex items-center gap-3">
                                        {statusMessage.type === 'success' ? <CheckCircle2 className="h-3.5 w-3.5 text-green-500" /> : <AlertTriangle className="h-3.5 w-3.5 text-red-500" />}
                                        <AlertDescription className="text-xs font-medium text-foreground">{statusMessage.text}</AlertDescription>
                                        <Button variant="ghost" size="icon" className="h-5 w-5 ml-auto opacity-50 hover:opacity-100" onClick={() => setStatusMessage(null)}>×</Button>
                                    </div>
                                </Alert>
                            </div>
                        )}
                    </div>

                    <div className="flex-1 p-6">
                        <TabsContent value="config" className="m-0 space-y-6 animate-in fade-in duration-300">
                            {/* ERP User Identity */}
                            <ERPAuthBadge variant="full" />

                            <form onSubmit={handleSave} className="space-y-6 max-w-none">
                                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                                    {/* Connection Settings */}
                                    <div className="lg:col-span-2 space-y-6">
                                        <Card className="border-4 border-primary/20 shadow-none rounded-none">
                                            <CardHeader className="py-4 bg-muted/20 border-b">
                                                <CardTitle className="text-xs font-bold uppercase tracking-widest flex items-center gap-2">
                                                    <Globe className="h-3.5 w-3.5 text-primary" />
                                                    Ops Site Connection
                                                </CardTitle>
                                            </CardHeader>
                                            <CardContent className="pt-6 space-y-6">
                                                <div className="space-y-2">
                                                    <Label htmlFor="ops_site_url" className="text-xs uppercase text-muted-foreground font-semibold">Ops Site URL *</Label>
                                                    <Input
                                                        id="ops_site_url"
                                                        value={settings?.ops_site_url || ''}
                                                        onChange={(e) => setSettings({ ...settings, ops_site_url: e.target.value })}
                                                        placeholder="http://spp15.local"
                                                        className="h-9 text-sm"
                                                        required
                                                    />
                                                </div>
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                                    <div className="space-y-2">
                                                        <Label htmlFor="ops_api_key" className="text-xs uppercase text-muted-foreground font-semibold">API Key</Label>
                                                        <Input
                                                            id="ops_api_key"
                                                            value={settings?.ops_api_key || ''}
                                                            onChange={(e) => setSettings({ ...settings, ops_api_key: e.target.value })}
                                                            placeholder="🔑 API Token Key"
                                                            className="h-9 text-sm"
                                                        />
                                                    </div>
                                                    <div className="space-y-2">
                                                        <Label htmlFor="ops_api_secret" className="text-xs uppercase text-muted-foreground font-semibold">API Secret</Label>
                                                        <Input
                                                            id="ops_api_secret"
                                                            type="password"
                                                            value={settings?.ops_api_secret || ''}
                                                            onChange={(e) => setSettings({ ...settings, ops_api_secret: e.target.value })}
                                                            placeholder="••••••••••••••••"
                                                            className="h-9 text-sm"
                                                        />
                                                    </div>
                                                </div>
                                                <div className="flex justify-between items-center pt-2">
                                                    <Button variant="secondary" size="sm" type="button" onClick={handleRegister} disabled={isRegistering || !settings?.ops_site_url} className="h-8 gap-2 text-[11px] font-bold uppercase">
                                                        {isRegistering ? <Loader2 className="h-3 w-3 animate-spin" /> : <Zap className="h-3 w-3" />}
                                                        {settings?.registration_status === 'Registered' ? 'Re-Register with Ops' : 'Register with Ops'}
                                                    </Button>
                                                    <Button variant="outline" size="sm" type="button" onClick={handleTestConnection} disabled={isTesting} className="h-8 gap-2 text-[11px] font-bold uppercase">
                                                        {isTesting ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3" />}
                                                        Test Connection
                                                    </Button>
                                                </div>
                                            </CardContent>
                                        </Card>

                                        <Card className="border-4 border-primary/20 shadow-none rounded-none">
                                            <CardHeader className="py-4 bg-muted/20 border-b">
                                                <CardTitle className="text-xs font-bold uppercase tracking-widest flex items-center gap-2">
                                                    <Package className="h-3.5 w-3.5 text-primary" />
                                                    Device Profile
                                                </CardTitle>
                                            </CardHeader>
                                            <CardContent className="pt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                                                <div className="space-y-2">
                                                    <Label htmlFor="device_id" className="text-xs uppercase text-muted-foreground font-semibold">Device Identifier *</Label>
                                                    <Input
                                                        id="device_id"
                                                        value={settings?.device_id || ''}
                                                        onChange={(e) => setSettings({ ...settings, device_id: e.target.value })}
                                                        placeholder="e.g. MIX-01"
                                                        className="h-9 text-sm"
                                                        required
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="device_name" className="text-xs uppercase text-muted-foreground font-semibold">Display Name *</Label>
                                                    <Input
                                                        id="device_name"
                                                        value={settings?.device_name || ''}
                                                        onChange={(e) => setSettings({ ...settings, device_name: e.target.value })}
                                                        placeholder="e.g. Primary Mixing Unit"
                                                        className="h-9 text-sm"
                                                        required
                                                    />
                                                </div>
                                            </CardContent>
                                        </Card>
                                    </div>

                                    {/* Sync Controls & Info */}
                                    <div className="space-y-6">
                                        <Card className="border shadow-none h-full flex flex-col">
                                            <CardHeader className="py-4 bg-muted/20 border-b">
                                                <CardTitle className="text-xs font-bold uppercase tracking-widest flex items-center gap-2">
                                                    <RefreshCw className="h-3.5 w-3.5 text-primary" />
                                                    System Sync
                                                </CardTitle>
                                            </CardHeader>
                                            <CardContent className="pt-6 flex-1 space-y-4">
                                                <div className="flex items-center justify-between p-3 rounded-md bg-muted/30 border">
                                                    <div className="space-y-0.5">
                                                        <Label className="text-xs font-bold uppercase tracking-wide">Master Sync</Label>
                                                        <p className="text-[10px] text-muted-foreground">Enabled background data retrieval.</p>
                                                    </div>
                                                    <Switch
                                                        checked={settings?.is_sync_enabled === 1}
                                                        onCheckedChange={(checked) => setSettings({ ...settings, is_sync_enabled: checked ? 1 : 0 })}
                                                        className="scale-75"
                                                    />
                                                </div>

                                                <div className="space-y-2">
                                                    <Button variant="outline" size="sm" type="button" onClick={handleSyncMaster} disabled={isSyncingMaster} className="w-full justify-start h-9 gap-3 px-3">
                                                        <Database className={`h-3.5 w-3.5 ${isSyncingMaster ? 'animate-spin' : 'text-primary'}`} />
                                                        <div className="text-left">
                                                            <div className="text-[10px] font-bold uppercase leading-none">Force Master Sync</div>
                                                            <div className="text-[9px] text-muted-foreground leading-none mt-1">Items, BOMs, Users</div>
                                                        </div>
                                                    </Button>
                                                    <Button variant="outline" size="sm" type="button" onClick={handleSyncStock} disabled={isSyncingStock} className="w-full justify-start h-9 gap-3 px-3">
                                                        <RefreshCw className={`h-3.5 w-3.5 ${isSyncingStock ? 'animate-spin' : 'text-orange-500'}`} />
                                                        <div className="text-left">
                                                            <div className="text-[10px] font-bold uppercase leading-none">Force Stock Sync</div>
                                                            <div className="text-[9px] text-muted-foreground leading-none mt-1">Balances, Warehouses</div>
                                                        </div>
                                                    </Button>
                                                </div>

                                                {/* Master Configuration Deployment */}
                                                <div className="pt-4 border-t space-y-4">
                                                    <div className="flex items-center justify-between p-3 rounded-md bg-orange-50/50 border border-orange-200">
                                                        <div className="space-y-0.5 max-w-[200px]">
                                                            <Label className="text-xs font-bold uppercase tracking-wide text-orange-800 flex items-center gap-1.5">
                                                                <Server className="h-3.5 w-3.5" /> Deploy Setup
                                                            </Label>
                                                            <p className="text-[9px] text-orange-700 leading-tight">
                                                                Runs master seeder to reset Process Templates &amp; Sync Mappings from code. System Manager only.
                                                            </p>
                                                        </div>
                                                        <Button
                                                            variant="outline" size="sm" type="button"
                                                            onClick={handleDeployConfigs} disabled={isDeploying}
                                                            className="h-9 gap-2 px-3 border-orange-300 text-orange-800 hover:bg-orange-100"
                                                        >
                                                            {isDeploying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlayCircle className="h-3.5 w-3.5" />}
                                                            <span className="text-[10px] font-bold uppercase">Run Seeders</span>
                                                        </Button>
                                                    </div>
                                                </div>

                                                <div className="pt-4 border-t space-y-4">
                                                    <div className="flex justify-between items-center text-[11px]">
                                                        <span className="text-muted-foreground uppercase font-medium">Auto-Interval:</span>
                                                        <Badge variant="secondary" className="text-[10px] font-mono h-5">{settings?.sync_interval_minutes || 60}m</Badge>
                                                    </div>
                                                    <div className="flex justify-between items-center text-[11px]">
                                                        <span className="text-muted-foreground uppercase font-medium">Last Sync:</span>
                                                        <span className="font-mono text-[10px]">{settings?.last_sync_time ? format(new Date(settings.last_sync_time), 'HH:mm:ss') : 'Never'}</span>
                                                    </div>
                                                    <div className="p-3 bg-muted/40 rounded border border-dashed text-[10px] text-muted-foreground leading-relaxed italic">
                                                        Real-time updates are handled via secure webhooks from the Ops site.
                                                    </div>
                                                </div>
                                            </CardContent>
                                            <CardFooter className="pt-0 pb-6 px-6">
                                                <Button type="submit" className="w-full h-10 gap-2 font-bold uppercase tracking-wider" disabled={isSaving}>
                                                    {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                                    Save Configuration
                                                </Button>
                                            </CardFooter>
                                        </Card>
                                    </div>
                                </div>
                            </form>
                        </TabsContent>

                        {/* Sync Logs Tab */}
                        <TabsContent value="sync" className="m-0 animate-in fade-in duration-300">
                            <Card className="border-4 border-primary/20 shadow-none rounded-none">
                                <CardHeader className="py-2 bg-muted/20 border-b flex flex-row items-center justify-between">
                                    <div className="space-y-0.5">
                                        <CardTitle className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
                                            <RefreshCw className="h-3 w-3 text-primary" />
                                            Synchronization History
                                        </CardTitle>
                                    </div>
                                    <Button variant="ghost" size="sm" onClick={() => refreshSyncLogs()} className="h-7 text-[10px] gap-1.5 font-bold">
                                        <RefreshCw className="h-3 w-3" /> RELOAD
                                    </Button>
                                </CardHeader>
                                <CardContent className="p-0">
                                    <div className="rounded-b overflow-hidden border-t-0">
                                        <Table className="text-[11px]">
                                            <TableHeader className="bg-muted/50">
                                                <TableRow className="h-8 hover:bg-transparent">
                                                    <TableHead className="py-2 px-4 uppercase font-bold text-muted-foreground">Time</TableHead>
                                                    <TableHead className="py-2 px-4 uppercase font-bold text-muted-foreground">Type</TableHead>
                                                    <TableHead className="py-2 px-4 uppercase font-bold text-muted-foreground">Trigger</TableHead>
                                                    <TableHead className="py-2 px-4 uppercase font-bold text-muted-foreground">Status</TableHead>
                                                    <TableHead className="py-2 px-4 uppercase font-bold text-muted-foreground text-right font-mono">Count</TableHead>
                                                    <TableHead className="py-2 px-4 uppercase font-bold text-muted-foreground text-right font-mono">DUR (s)</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {syncLogs.length > 0 ? syncLogs.map((log: any) => (
                                                    <TableRow key={log.name} className="h-9 hover:bg-muted/30">
                                                        <TableCell className="font-medium whitespace-nowrap px-4">{format(new Date(log.sync_time), 'yyyy-MM-dd HH:mm:ss')}</TableCell>
                                                        <TableCell className="px-4"><Badge variant="outline" className="text-[9px] py-0 h-4">{log.sync_type}</Badge></TableCell>
                                                        <TableCell className="px-4 text-muted-foreground">{log.trigger_type}</TableCell>
                                                        <TableCell className="px-4">
                                                            <div className="flex items-center gap-1.5">
                                                                <div className={`w-1.5 h-1.5 rounded-full ${log.status === 'Success' ? 'bg-green-500' : 'bg-red-500'}`} />
                                                                {log.status}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="text-right font-mono px-4">{log.items_synced}</TableCell>
                                                        <TableCell className="text-right font-mono px-4">{log.duration}</TableCell>
                                                    </TableRow>
                                                )) : (
                                                    <TableRow>
                                                        <TableCell colSpan={6} className="h-32 text-center text-muted-foreground italic">No sync logs found.</TableCell>
                                                    </TableRow>
                                                )}
                                            </TableBody>
                                        </Table>
                                    </div>
                                </CardContent>
                            </Card>
                        </TabsContent>

                        {/* Transaction Logs Tab */}
                        <TabsContent value="transactions" className="m-0 animate-in fade-in duration-300">
                            <Card className="border-4 border-primary/20 shadow-none rounded-none">
                                <CardHeader className="py-2 bg-muted/20 border-b flex flex-row items-center justify-between">
                                    <div className="space-y-0.5">
                                        <CardTitle className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
                                            <Activity className="h-3 w-3 text-primary" />
                                            MES Submission Log
                                        </CardTitle>
                                    </div>
                                    <Button variant="ghost" size="sm" onClick={() => refreshTransactionLogs()} className="h-7 text-[10px] gap-1.5 font-bold">
                                        <RefreshCw className="h-3 w-3" /> RELOAD
                                    </Button>
                                </CardHeader>
                                <CardContent className="p-0">
                                    <div className="rounded-b overflow-hidden">
                                        <Table className="text-[11px]">
                                            <TableHeader className="bg-muted/50">
                                                <TableRow className="h-8 hover:bg-transparent">
                                                    <TableHead className="py-2 px-4 uppercase font-bold text-muted-foreground">Time</TableHead>
                                                    <TableHead className="py-2 px-4 uppercase font-bold text-muted-foreground">Process</TableHead>
                                                    <TableHead className="py-2 px-4 uppercase font-bold text-muted-foreground">Ref ID</TableHead>
                                                    <TableHead className="py-2 px-4 uppercase font-bold text-muted-foreground">User</TableHead>
                                                    <TableHead className="py-2 px-4 uppercase font-bold text-muted-foreground">Status</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {transactionLogs.length > 0 ? transactionLogs.map((log: any) => (
                                                    <TableRow key={log.name} className="h-9 hover:bg-muted/30">
                                                        <TableCell className="font-medium whitespace-nowrap px-4">{format(new Date(log.submission_time), 'yyyy-MM-dd HH:mm:ss')}</TableCell>
                                                        <TableCell className="px-4 uppercase font-semibold text-[10px]">{log.process_type}</TableCell>
                                                        <TableCell className="px-4 font-mono text-primary/70">{log.reference_id}</TableCell>
                                                        <TableCell className="px-4 text-muted-foreground italic">{log.submitted_by}</TableCell>
                                                        <TableCell className="px-4">
                                                            <div className="flex items-center gap-1.5">
                                                                <div className={`w-1.5 h-1.5 rounded-full ${log.status === 'Success' ? 'bg-green-500' : 'bg-red-500'}`} />
                                                                <span className={log.status === 'Failed' ? 'text-red-500 font-bold' : ''}>{log.status}</span>
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                )) : (
                                                    <TableRow>
                                                        <TableCell colSpan={5} className="h-32 text-center text-muted-foreground italic">No transaction records found.</TableCell>
                                                    </TableRow>
                                                )}
                                            </TableBody>
                                        </Table>
                                    </div>
                                </CardContent>
                            </Card>
                        </TabsContent>

                        {/* Stock Cache Tab */}
                        <TabsContent value="cache" className="m-0 animate-in fade-in duration-300">
                            <Card className="border shadow-none h-full flex flex-col">
                                <CardHeader className="py-2 bg-muted/20 border-b flex flex-row items-center justify-between">
                                    <div className="space-y-0.5">
                                        <CardTitle className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
                                            <Database className="h-3 w-3 text-primary" />
                                            Local Stock Explorer
                                        </CardTitle>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Badge variant="outline" className="h-6 text-[9px] bg-primary/5">Source: Console Stock Cache</Badge>
                                    </div>
                                </CardHeader>
                                <CardContent className="flex-1 overflow-hidden p-4">
                                    <StockCacheTable />
                                </CardContent>
                            </Card>
                        </TabsContent>
                    </div>
                </Tabs >
            </main >
        </div >
    )
}
