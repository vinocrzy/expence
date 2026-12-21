'use client';

export const dynamic = 'force-dynamic';

import React, { useState } from 'react';
import { downloadBackup, readBackupFile, importBackup } from '@/lib/backup';
import { Loader2, Download, Upload, AlertTriangle, CheckCircle, Database, ChevronRight, User, Folder, Shield, Cloud, RefreshCw, CreditCard, ArchiveRestore, EyeOff } from 'lucide-react';
import { useUser } from '@clerk/nextjs';
import Navbar from '@/components/Navbar';
import Link from 'next/link';
import NativeHeader from '@/components/dashboard/NativeHeader';
import SyncStatusIndicator from '@/components/ui/SyncStatus';
import { useServiceWorker } from '@/hooks/useServiceWorker';
import { useCreditCards, useAccounts, useHouseholdSettings } from '@/hooks/useLocalData';
import { useToast } from '@/context/ToastContext';

export default function SettingsPage() {
    const [loading, setLoading] = useState(false);
    const [status, setStatus] = useState<{ type: 'success' | 'error' | 'info', message: string } | null>(null);
    const { user } = useUser();
    const { isUpdateAvailable, updateApp, autoUpdateEnabled, toggleAutoUpdate } = useServiceWorker();

    const handleExport = async () => {
        try {
            setLoading(true);
            setStatus({ type: 'info', message: 'Preparing...' });
            await downloadBackup();
            setStatus({ type: 'success', message: 'Backup downloaded.' });
        } catch (err) {
            console.error(err);
            setStatus({ type: 'error', message: 'Export failed.' });
        } finally {
            setLoading(false);
            setTimeout(() => setStatus(null), 3000);
        }
    };

    const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (!confirm('OVERWRITE WARNING: This will replace ALL current data. Continue?')) {
            e.target.value = '';
            return;
        }

        try {
            setLoading(true);
            setStatus({ type: 'info', message: 'Importing...' });
            const backupData = await readBackupFile(file);
            const householdId = (user?.publicMetadata as any)?.householdId || user?.id;
            await importBackup(backupData, householdId);
            setStatus({ type: 'success', message: 'Done. Reloading...' });
            setTimeout(() => window.location.reload(), 1500);
        } catch (err) {
            setStatus({ type: 'error', message: 'Import failed.' });
        } finally {
            setLoading(false);
            e.target.value = '';
        }
    };

    return (
        <div className="min-h-screen bg-black text-gray-100 pb-32 md:pb-8 font-sans">
            <Navbar />
            
             <main className="max-w-3xl mx-auto px-4 py-8">
                 <NativeHeader title="Settings" />
                 <h1 className="text-3xl font-bold text-white mb-8 hidden md:block">Settings</h1>

                 {/* Update Available Card */}
                 {/* Update Available Card */}
                 <div className="mb-6 space-y-4 animate-in fade-in slide-in-from-top-2">
                    
                    {/* Auto Update Toggle */}
                     <div className="flex items-center justify-between p-4 rounded-2xl bg-[#1c1c1e] border border-gray-800">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-blue-500/10 flex items-center justify-center text-blue-500">
                                <RefreshCw className="w-5 h-5" />
                            </div>
                            <div>
                                <h3 className="font-bold text-white text-sm">Auto Updates</h3>
                                <p className="text-xs text-gray-400">Install updates automatically</p>
                            </div>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer">
                            <input 
                                type="checkbox" 
                                className="sr-only peer"
                                checked={autoUpdateEnabled}
                                onChange={(e) => toggleAutoUpdate(e.target.checked)}
                            />
                            <div className="w-11 h-6 bg-gray-700 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-blue-800 rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                        </label>
                     </div>

                    {isUpdateAvailable && (
                        <div className="p-4 rounded-2xl bg-gradient-to-r from-purple-500/20 to-blue-500/20 border border-purple-500/30 flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-full bg-purple-500 flex items-center justify-center text-white shadow-lg shadow-purple-500/30">
                                    <RefreshCw className="w-5 h-5 animate-spin-slow" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-white">Update Available</h3>
                                    <p className="text-xs text-gray-300">
                                        Version {process.env.NEXT_PUBLIC_APP_VERSION} is ready.
                                    </p>
                                </div>
                            </div>
                            <button 
                                onClick={updateApp}
                                className="px-4 py-2 bg-white text-black text-sm font-bold rounded-xl hover:scale-105 active:scale-95 transition-all shadow-lg"
                            >
                                Update Now
                            </button>
                        </div>
                    )}
                 </div>

                 {/* Status Toast */}
                 {status && (
                    <div className={`mb-6 p-4 rounded-2xl flex items-center gap-3 animate-in fade-in slide-in-from-top-2 ${
                        status.type === 'error' ? 'bg-red-500/20 text-red-200' :
                        status.type === 'success' ? 'bg-green-500/20 text-green-200' : 'bg-blue-500/20 text-blue-200'
                    }`}>
                        {status.type === 'error' ? <AlertTriangle className="h-5 w-5" /> : status.type === 'success' ? <CheckCircle className="h-5 w-5" /> : <Loader2 className="h-5 w-5 animate-spin" />}
                        <span className="font-medium">{status.message}</span>
                    </div>
                 )}

                 <div className="space-y-6">
                    
                    {/* Group 1: Privacy / Incognito Mode */}
                    <IncognitoModeSection />

                    {/* Group 2: General */}
                    <div>
                        <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 px-4">General</h2>
                        <div className="bg-[#1c1c1e] rounded-2xl overflow-hidden divide-y divide-gray-800">
                             <SettingsItem 
                                icon={User} color="bg-blue-500" 
                                label="Household Settings" 
                                href="/household"
                             />
                             <SettingsItem 
                                icon={Folder} color="bg-pink-500" 
                                label="Manage Categories" 
                                href="/settings/categories"
                             />
                        </div>
                    </div>

                    {/* Group 2: Archived Credit Cards */}
                    <ArchivedCreditCardsSection />

                    {/* Group 3: Data */}
                    <div>
                        <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 px-4">Data Management</h2>
                        <div className="bg-[#1c1c1e] rounded-2xl overflow-hidden divide-y divide-gray-800">
                             
                             <button onClick={handleExport} className="w-full flex items-center justify-between p-4 hover:bg-white/5 transition-colors text-left">
                                <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-lg bg-green-500 flex items-center justify-center text-white">
                                        <Download className="w-5 h-5" />
                                    </div>
                                    <span className="font-medium">Export Backup</span>
                                </div>
                                {loading && status?.message.includes('Preparing') ? <Loader2 className="w-5 h-5 animate-spin text-gray-500" /> : <ChevronRight className="w-5 h-5 text-gray-600" />}
                             </button>

                             <label className="w-full flex items-center justify-between p-4 hover:bg-white/5 transition-colors cursor-pointer">
                                <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-lg bg-indigo-500 flex items-center justify-center text-white">
                                        <Upload className="w-5 h-5" />
                                    </div>
                                    <span className="font-medium">Import Backup</span>
                                </div>
                                <input type="file" accept=".json" onChange={handleImport} disabled={loading} className="hidden" />
                                {loading && status?.message.includes('Importing') ? <Loader2 className="w-5 h-5 animate-spin text-gray-500" /> : <ChevronRight className="w-5 h-5 text-gray-600" />}
                             </label>

                        </div>
                    </div>

                    {/* Group 3: Sync */}
                    <div>
                        <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 px-4">Sync</h2>
                        <div className="bg-[#1c1c1e] rounded-2xl p-4 space-y-4">
                            <div className="flex items-center justify-between">
                                <span className="font-medium text-white">Sync Status</span>
                                <SyncStatusIndicator />
                            </div>
                            <div className="h-px bg-gray-800" />
                            <CouchDbSettings />
                        </div>
                    </div>

                 </div>

                 <div className="mt-12 text-center">
                    <p className="text-xs text-gray-600">PocketTogether v1.2</p>
                 </div>
             </main>
        </div>
    );
}

function IncognitoModeSection() {
    const { incognitoMode, loading: settingsLoading, updateSettings } = useHouseholdSettings();
    const { accounts } = useAccounts({ includeIncognito: true });
    const { creditCards } = useCreditCards({ includeIncognito: true });
    const { showToast } = useToast();
    const [saving, setSaving] = useState(false);

    const incognitoAccountCount = accounts.filter((a) => a.isIncognito).length;
    const incognitoCardCount = creditCards.filter((c) => c.isIncognito).length;
    const totalMarked = incognitoAccountCount + incognitoCardCount;

    const handleToggle = async (checked: boolean) => {
        try {
            setSaving(true);
            await updateSettings({ incognitoMode: checked });
            showToast(
                checked
                    ? 'Incognito Mode enabled — incognito accounts and transactions are now visible.'
                    : 'Incognito Mode disabled — incognito accounts and transactions are now hidden.',
                'success'
            );
        } catch (err) {
            console.error('Failed to toggle Incognito Mode', err);
            showToast('Failed to update Incognito Mode', 'error');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div>
            <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 px-4">Privacy</h2>
            <div className="bg-[#1c1c1e] rounded-2xl overflow-hidden divide-y divide-gray-800">
                <div className="flex items-center justify-between gap-4 p-4">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors ${incognitoMode ? 'bg-amber-500/20 text-amber-300' : 'bg-gray-800 text-gray-400'}`}>
                            <EyeOff className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                            <div className="font-medium text-white">Incognito Mode</div>
                            <p className="text-xs text-gray-400">
                                {incognitoMode
                                    ? 'Including incognito accounts, cards, and their transactions everywhere.'
                                    : 'Excluding incognito accounts, cards, and their transactions from the app.'}
                            </p>
                            {totalMarked > 0 ? (
                                <p className="text-[11px] text-amber-300/80 mt-1">
                                    {incognitoAccountCount > 0 ? `${incognitoAccountCount} account${incognitoAccountCount === 1 ? '' : 's'}` : ''}
                                    {incognitoAccountCount > 0 && incognitoCardCount > 0 ? ' · ' : ''}
                                    {incognitoCardCount > 0 ? `${incognitoCardCount} card${incognitoCardCount === 1 ? '' : 's'}` : ''}
                                    {' '}marked incognito
                                </p>
                            ) : (
                                <p className="text-[11px] text-gray-500 mt-1">
                                    Mark accounts or cards as Incognito from Accounts or Credit Cards.
                                </p>
                            )}
                        </div>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                            type="checkbox"
                            className="sr-only peer"
                            checked={incognitoMode}
                            disabled={settingsLoading || saving}
                            onChange={(e) => handleToggle(e.target.checked)}
                            aria-label="Toggle Incognito Mode"
                        />
                        <div className="w-11 h-6 bg-gray-700 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-amber-800/50 rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500 peer-disabled:opacity-50"></div>
                    </label>
                </div>
            </div>
        </div>
    );
}

function ArchivedCreditCardsSection() {
    const { creditCards, loading, updateCreditCard } = useCreditCards({ includeIncognito: true });
    const { showToast } = useToast();
    const [restoringId, setRestoringId] = useState<string | null>(null);

    const archivedCards = creditCards.filter((card) => card.isArchived);

    const handleUnarchive = async (id: string, label: string) => {
        try {
            setRestoringId(id);
            await updateCreditCard(id, { isArchived: false });
            showToast(`${label} restored to Credit Cards`, 'success');
        } catch (err) {
            console.error('Failed to unarchive credit card', err);
            showToast('Failed to unarchive credit card', 'error');
        } finally {
            setRestoringId(null);
        }
    };

    return (
        <div>
            <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 px-4">
                Archived Credit Cards
            </h2>
            <div className="bg-[#1c1c1e] rounded-2xl overflow-hidden divide-y divide-gray-800">
                {loading ? (
                    <div className="flex items-center gap-3 p-4 text-sm text-gray-400">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Loading credit cards...</span>
                    </div>
                ) : archivedCards.length === 0 ? (
                    <div className="flex items-center gap-3 p-4">
                        <div className="w-8 h-8 rounded-lg bg-gray-800 flex items-center justify-center text-gray-500 shrink-0">
                            <CreditCard className="w-4 h-4" />
                        </div>
                        <span className="text-sm text-gray-400">No archived credit cards</span>
                    </div>
                ) : (
                    archivedCards.map((card) => {
                        const title = card.bankName && card.name && card.name !== card.bankName
                            ? `${card.bankName} · ${card.name}`
                            : (card.bankName || card.name);
                        const outstanding = Number(card.currentOutstanding || 0);
                        const isRestoring = restoringId === card.id;

                        return (
                            <div key={card.id} className="flex items-center justify-between gap-3 p-4">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-8 h-8 rounded-lg bg-purple-500/20 flex items-center justify-center text-purple-400 shrink-0">
                                        <CreditCard className="w-4 h-4" />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="font-medium text-white truncate">{title}</div>
                                        <div className="text-xs text-gray-500 flex items-center gap-2 tabular-nums">
                                            <span>•••• {card.lastFourDigits || 'CARD'}</span>
                                            <span>·</span>
                                            <span>₹{outstanding.toLocaleString('en-IN')}</span>
                                        </div>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => handleUnarchive(card.id, title)}
                                    disabled={isRestoring}
                                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
                                >
                                    {isRestoring ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                        <ArchiveRestore className="w-3.5 h-3.5" />
                                    )}
                                    <span>Unarchive</span>
                                </button>
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
}

function SettingsItem({ icon: Icon, color, label, href }: any) {
    return (
        <Link href={href} className="flex items-center justify-between p-4 hover:bg-white/5 transition-colors">
            <div className="flex items-center gap-3">
                <div className={`w-8 h-8 rounded-lg ${color} flex items-center justify-center text-white shadow-sm`}>
                    <Icon className="w-5 h-5" />
                </div>
                <span className="font-medium text-white">{label}</span>
            </div>
            <ChevronRight className="w-5 h-5 text-gray-600" />
        </Link>
    );
}

function CouchDbSettings() {
    const { user } = useUser();
    const [config, setConfig] = useState<{
        url: string;
        username: string;
        password: string;
        enabled: boolean;
        forceEnable?: boolean;
    }>({ url: '', username: '', password: '', enabled: false });
    
    const [expanded, setExpanded] = useState(false);
    const [status, setStatus] = useState('');

    React.useEffect(() => {
        const stored = localStorage.getItem('couchdb_config');
        if (stored) {
            try { setConfig(JSON.parse(stored)); } catch (e) {}
        }
    }, []);

    const handleSave = () => {
        localStorage.setItem('couchdb_config', JSON.stringify(config));
        setStatus('Saved. Please reload.');
        setTimeout(() => window.location.reload(), 1000);
    };

    return (
        <div>
            <div className="flex items-center justify-between cursor-pointer" onClick={() => setExpanded(!expanded)}>
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-orange-500 flex items-center justify-center text-white">
                        <Cloud className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="font-medium text-white">Custom Sync Server</div>
                        <div className="text-xs text-gray-500">{config.enabled ? 'Enabled' : 'Disabled'}</div>
                    </div>
                </div>
                 <div className="flex items-center gap-3">
                     <div className={`text-xs px-3 py-1 rounded-full ${config.enabled ? 'bg-green-500/20 text-green-400' : 'bg-gray-700 text-gray-400'}`}>
                        {config.enabled ? 'Active' : 'Off'}
                     </div>
                     <ChevronRight className={`w-5 h-5 text-gray-500 transition-transform ${expanded ? 'rotate-90' : ''}`} />
                 </div>
            </div>

            {/* Inline Form */}
            {expanded && (
                <div className="mt-4 pt-4 border-t border-gray-800 space-y-4 animate-in fade-in slide-in-from-top-2">
                    <div className="flex items-center justify-between">
                         <span className="text-sm text-gray-300">Enable Custom Sync</span>
                         <input 
                            type="checkbox" 
                            checked={config.enabled} 
                            onChange={e => setConfig({...config, enabled: e.target.checked,forceEnable:e.target.checked})}
                            className="w-5 h-5 rounded border-gray-700 bg-gray-800 text-purple-600 focus:ring-purple-500"
                         />
                    </div>
                    
                    {config.enabled && (
                        <>
                            <input 
                                type="text" 
                                placeholder="Server URL (https://...)" 
                                value={config.url}
                                onChange={e => setConfig({...config, url: e.target.value})}
                                className="w-full bg-black/50 border border-gray-700 rounded-xl px-3 py-2 text-sm text-white focus:border-purple-500 focus:outline-none"
                            />
                            <div className="grid grid-cols-2 gap-2">
                                <input 
                                    type="text" 
                                    placeholder="Username" 
                                    value={config.username}
                                    onChange={e => setConfig({...config, username: e.target.value})}
                                    className="w-full bg-black/50 border border-gray-700 rounded-xl px-3 py-2 text-sm text-white focus:border-purple-500 focus:outline-none"
                                />
                                <input 
                                    type="password" 
                                    placeholder="Password" 
                                    value={config.password}
                                    onChange={e => setConfig({...config, password: e.target.value})}
                                    className="w-full bg-black/50 border border-gray-700 rounded-xl px-3 py-2 text-sm text-white focus:border-purple-500 focus:outline-none"
                                />
                            </div>
                            <button 
                                onClick={handleSave}
                                className="w-full py-2 bg-white text-black font-bold rounded-xl text-sm hover:bg-gray-200 transition-colors"
                            >
                                Save Configuration
                            </button>
                            {status && <p className="text-xs text-green-400 text-center">{status}</p>}
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
