'use client';

export const dynamic = 'force-dynamic';

import React, { useState } from 'react';
import { downloadBackup, readBackupFile, importBackup } from '@/lib/backup';
import {
  Loader2,
  Download,
  Upload,
  AlertTriangle,
  CheckCircle,
  ChevronRight,
  User,
  Folder,
  Cloud,
  RefreshCw,
  CreditCard,
  ArchiveRestore,
  EyeOff,
} from 'lucide-react';
import { useUser } from '@clerk/nextjs';
import Navbar from '@/components/Navbar';
import Link from 'next/link';
import NativeHeader from '@/components/dashboard/NativeHeader';
import SyncStatusIndicator from '@/components/ui/SyncStatus';
import { useServiceWorker } from '@/hooks/useServiceWorker';
import {
  useCreditCards,
  useAccounts,
  useHouseholdSettings,
} from '@/hooks/useLocalData';
import { useToast } from '@/context/ToastContext';

export default function SettingsPage() {
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);
  const { user } = useUser();
  const { isUpdateAvailable, updateApp, autoUpdateEnabled, toggleAutoUpdate } =
    useServiceWorker();

  const handleExport = async () => {
    try {
      setLoading(true);
      setStatus({ type: 'info', message: 'Preparing backup...' });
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

    if (
      !confirm('OVERWRITE WARNING: This will replace ALL current data. Continue?')
    ) {
      e.target.value = '';
      return;
    }

    try {
      setLoading(true);
      setStatus({ type: 'info', message: 'Importing backup...' });
      const backupData = await readBackupFile(file);
      const householdId = (user?.publicMetadata as any)?.householdId || user?.id;
      await importBackup(backupData, householdId);
      setStatus({ type: 'success', message: 'Done. Reloading...' });
      setTimeout(() => window.location.reload(), 1500);
    } catch {
      setStatus({ type: 'error', message: 'Import failed.' });
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  return (
    <div className="min-h-screen bg-black text-gray-100 pb-32 md:pb-12 font-sans relative overflow-x-clip">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-blue-600/[0.06] via-purple-600/[0.03] to-transparent" />
      <Navbar />

      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-0 md:pt-6 space-y-6 relative z-10">
        <NativeHeader title="Settings" />

        <div className="hidden md:block">
          <h1 className="text-3xl font-bold text-white tracking-tight">Settings</h1>
          <p className="text-sm text-gray-400 mt-1">
            Preferences, privacy, backups, and cloud sync configuration.
          </p>
        </div>

        {/* Updates */}
        <div className="space-y-3">
          <div className="flex items-center justify-between p-4 rounded-3xl bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 shadow-xl">
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-2xl bg-blue-500/15 flex items-center justify-center text-blue-400">
                <RefreshCw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-white text-sm">Auto Updates</h3>
                <p className="text-xs text-gray-400">
                  Install app updates automatically
                </p>
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                className="sr-only peer"
                checked={autoUpdateEnabled}
                onChange={(e) => toggleAutoUpdate(e.target.checked)}
              />
              <div className="w-11 h-6 bg-white/15 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-gradient-to-r peer-checked:from-blue-500 peer-checked:to-purple-600" />
            </label>
          </div>

          {isUpdateAvailable && (
            <div className="p-4 rounded-3xl bg-gradient-to-r from-blue-500/15 to-purple-600/15 border border-blue-500/30 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white shadow-lg">
                  <RefreshCw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-sm">Update Available</h3>
                  <p className="text-xs text-gray-300">
                    Version {process.env.NEXT_PUBLIC_APP_VERSION} is ready.
                  </p>
                </div>
              </div>
              <button
                onClick={updateApp}
                className="px-4 py-2 bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold rounded-xl active:scale-95 transition-all shrink-0"
              >
                Update Now
              </button>
            </div>
          )}
        </div>

        {/* Status Toast */}
        {status && (
          <div
            className={`p-4 rounded-2xl border flex items-center gap-3 ${
              status.type === 'error'
                ? 'bg-red-500/15 border-red-500/25 text-red-200'
                : status.type === 'success'
                ? 'bg-emerald-500/15 border-emerald-500/25 text-emerald-200'
                : 'bg-blue-500/15 border-blue-500/25 text-blue-200'
            }`}
          >
            {status.type === 'error' ? (
              <AlertTriangle className="h-5 w-5 shrink-0" />
            ) : status.type === 'success' ? (
              <CheckCircle className="h-5 w-5 shrink-0" />
            ) : (
              <Loader2 className="h-5 w-5 animate-spin shrink-0" />
            )}
            <span className="text-sm font-medium">{status.message}</span>
          </div>
        )}

        <div className="space-y-6">
          <IncognitoModeSection />

          {/* General */}
          <div>
            <h2 className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-2 px-2">
              General
            </h2>
            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl overflow-hidden border border-white/5 divide-y divide-white/5 shadow-xl">
              <SettingsItem
                icon={User}
                color="bg-blue-500/15 text-blue-400"
                label="Household Settings"
                desc="Share snapshots & guest access"
                href="/household"
              />
              <SettingsItem
                icon={Folder}
                color="bg-purple-500/15 text-purple-400"
                label="Manage Categories"
                desc="Custom categories & unaccountable flags"
                href="/settings/categories"
              />
            </div>
          </div>

          <ArchivedCreditCardsSection />

          {/* Data Management */}
          <div>
            <h2 className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-2 px-2">
              Data Management
            </h2>
            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl overflow-hidden border border-white/5 divide-y divide-white/5 shadow-xl">
              <button
                onClick={handleExport}
                className="w-full flex items-center justify-between p-4 hover:bg-white/[0.04] transition-colors text-left"
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                    <Download className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="block text-sm font-semibold text-white">
                      Export Backup
                    </span>
                    <span className="block text-xs text-gray-500">
                      Download local JSON snapshot
                    </span>
                  </div>
                </div>
                {loading && status?.message.includes('Preparing') ? (
                  <Loader2 className="w-4 h-4 animate-spin text-gray-400" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-gray-600" />
                )}
              </button>

              <label className="w-full flex items-center justify-between p-4 hover:bg-white/[0.04] transition-colors cursor-pointer">
                <div className="flex items-center gap-3.5">
                  <div className="w-9 h-9 rounded-2xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="block text-sm font-semibold text-white">
                      Import Backup
                    </span>
                    <span className="block text-xs text-gray-500">
                      Restore from JSON file
                    </span>
                  </div>
                </div>
                <input
                  type="file"
                  accept=".json"
                  onChange={handleImport}
                  disabled={loading}
                  className="hidden"
                />
                {loading && status?.message.includes('Importing') ? (
                  <Loader2 className="w-4 h-4 animate-spin text-gray-400" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-gray-600" />
                )}
              </label>
            </div>
          </div>

          {/* Sync */}
          <div>
            <h2 className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-2 px-2">
              Sync
            </h2>
            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white">Sync Status</span>
                <SyncStatusIndicator />
              </div>
              <div className="h-px bg-white/5" />
              <CouchDbSettings />
            </div>
          </div>
        </div>

        <div className="pt-4 text-center">
          <p className="text-xs font-mono text-gray-600">PocketTogether v1.2</p>
        </div>
      </main>
    </div>
  );
}

function IncognitoModeSection() {
  const { incognitoMode, loading: settingsLoading, updateSettings } =
    useHouseholdSettings();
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
      <h2 className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-2 px-2">
        Privacy
      </h2>
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl overflow-hidden border border-white/5 shadow-xl">
        <div className="flex items-center justify-between gap-4 p-4 sm:p-5">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
                incognitoMode
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-white/5 text-gray-400'
              }`}
            >
              <EyeOff className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm text-white">Incognito Mode</div>
              <p className="text-xs text-gray-400 mt-0.5">
                {incognitoMode
                  ? 'Showing incognito accounts, cards, and their transactions.'
                  : 'Hiding incognito accounts, cards, and their transactions.'}
              </p>
              <p
                className={`text-[11px] mt-1 font-mono ${
                  totalMarked > 0 ? 'text-amber-300/80' : 'text-gray-500'
                }`}
              >
                {totalMarked > 0
                  ? `${incognitoAccountCount} account${incognitoAccountCount === 1 ? '' : 's'} · ${incognitoCardCount} card${incognitoCardCount === 1 ? '' : 's'} marked`
                  : 'Mark vaults from Accounts or Credit Cards.'}
              </p>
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
            <div className="w-11 h-6 bg-white/15 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500 peer-disabled:opacity-50" />
          </label>
        </div>
      </div>
    </div>
  );
}

function ArchivedCreditCardsSection() {
  const { creditCards, loading, updateCreditCard } = useCreditCards({
    includeIncognito: true,
  });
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
      <h2 className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-2 px-2">
        Archived Credit Cards
      </h2>
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl overflow-hidden border border-white/5 divide-y divide-white/5 shadow-xl">
        {loading ? (
          <div className="flex items-center gap-3 p-4 text-sm text-gray-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading credit cards...</span>
          </div>
        ) : archivedCards.length === 0 ? (
          <div className="flex items-center gap-3 p-4">
            <div className="w-9 h-9 rounded-2xl bg-white/5 flex items-center justify-center text-gray-500 shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
            <span className="text-sm text-gray-400">No archived credit cards</span>
          </div>
        ) : (
          archivedCards.map((card) => {
            const title =
              card.bankName && card.name && card.name !== card.bankName
                ? `${card.bankName} · ${card.name}`
                : card.bankName || card.name;
            const outstanding = Number(card.currentOutstanding || 0);
            const isRestoring = restoringId === card.id;

            return (
              <div
                key={card.id}
                className="flex items-center justify-between gap-3 p-4"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-2xl bg-purple-500/15 flex items-center justify-center text-purple-400 shrink-0">
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">
                      {title}
                    </div>
                    <div className="text-xs text-gray-500 flex items-center gap-2 font-mono tabular-nums">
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
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold transition-colors disabled:opacity-50 shrink-0"
                >
                  {isRestoring ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ArchiveRestore className="w-3.5 h-3.5" />
                  )}
                  <span>Restore</span>
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function SettingsItem({ icon: Icon, color, label, desc, href }: any) {
  return (
    <Link
      href={href}
      className="flex items-center justify-between p-4 hover:bg-white/[0.04] transition-colors"
    >
      <div className="flex items-center gap-3.5 min-w-0">
        <div
          className={`w-9 h-9 rounded-2xl ${color} flex items-center justify-center shrink-0`}
        >
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <span className="block text-sm font-semibold text-white truncate">
            {label}
          </span>
          {desc && (
            <span className="block text-xs text-gray-500 truncate">{desc}</span>
          )}
        </div>
      </div>
      <ChevronRight className="w-4 h-4 text-gray-600 shrink-0" />
    </Link>
  );
}

function CouchDbSettings() {
  const [config, setConfig] = useState<{
    url: string;
    username: string;
    password: string;
    enabled: boolean;
    forceEnable?: boolean;
  }>({ url: '', username: '', password: '', enabled: false });

  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  React.useEffect(() => {
    const stored = localStorage.getItem('couchdb_config');
    if (stored) {
      try {
        setConfig(JSON.parse(stored));
      } catch {
        // ignore invalid config
      }
    }
  }, []);

  const handleSave = () => {
    setErrorMsg('');
    const trimmedUrl = config.url.trim().replace(/\/+$/, '');
    if (config.enabled) {
      if (!trimmedUrl) {
        setErrorMsg('Please enter a CouchDB server URL.');
        return;
      }
      const isRelative = trimmedUrl.startsWith('/');
      if (!isRelative) {
        try {
          const parsed = new URL(trimmedUrl);
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            setErrorMsg('Server URL must start with http://, https://, or /');
            return;
          }
        } catch {
          setErrorMsg('Please enter a valid CouchDB URL.');
          return;
        }
      }
    }

    const normalized = {
      ...config,
      url: trimmedUrl,
      forceEnable: config.enabled,
    };
    localStorage.setItem('couchdb_config', JSON.stringify(normalized));
    setStatus('Saved. Reloading...');
    setTimeout(() => window.location.reload(), 800);
  };

  return (
    <div>
      <div
        className="flex items-center justify-between cursor-pointer"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center gap-3.5">
          <div className="w-9 h-9 rounded-2xl bg-amber-500/15 flex items-center justify-center text-amber-400">
            <Cloud className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-white">
              Custom Sync Server
            </div>
            <div className="text-xs text-gray-500">
              {config.enabled ? 'CouchDB replication enabled' : 'Using default config'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <span
            className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${
              config.enabled
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-white/5 text-gray-400'
            }`}
          >
            {config.enabled ? 'Active' : 'Off'}
          </span>
          <ChevronRight
            className={`w-4 h-4 text-gray-500 transition-transform ${
              expanded ? 'rotate-90' : ''
            }`}
          />
        </div>
      </div>

      {expanded && (
        <div className="mt-4 pt-4 border-t border-white/5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-gray-300">
              Enable Custom Sync
            </span>
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) =>
                setConfig({
                  ...config,
                  enabled: e.target.checked,
                  forceEnable: e.target.checked,
                })
              }
              className="w-4 h-4 rounded accent-blue-500"
            />
          </div>

          {config.enabled && (
            <>
              <input
                type="text"
                placeholder="Server URL (https://... or /db)"
                value={config.url}
                onChange={(e) => setConfig({ ...config, url: e.target.value })}
                className="w-full bg-white/5 border border-white/10 rounded-2xl px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  placeholder="Username"
                  value={config.username}
                  onChange={(e) =>
                    setConfig({ ...config, username: e.target.value })
                  }
                  className="w-full bg-white/5 border border-white/10 rounded-2xl px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none"
                />
                <input
                  type="password"
                  placeholder="Password"
                  value={config.password}
                  onChange={(e) =>
                    setConfig({ ...config, password: e.target.value })
                  }
                  className="w-full bg-white/5 border border-white/10 rounded-2xl px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </>
          )}

          {errorMsg && (
            <p className="text-xs text-amber-400 text-center">{errorMsg}</p>
          )}
          <button
            onClick={handleSave}
            className="w-full py-2.5 bg-gradient-to-r from-blue-500 to-purple-600 text-white font-bold rounded-2xl text-sm hover:opacity-95 transition-all"
          >
            Save Configuration
          </button>
          {status && (
            <p className="text-xs text-emerald-400 text-center">{status}</p>
          )}
        </div>
      )}
    </div>
  );
}
