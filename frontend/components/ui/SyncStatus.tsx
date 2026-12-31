'use client';

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useSyncStatus } from '@/hooks/useSyncStatus';
import { Cloud, RefreshCw, AlertTriangle, CheckCircle, WifiOff, Pause } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

const SyncStatusIndicator = () => {
  const {
    isOnline,
    isSyncing,
    error,
    isConnected,
    lastSync,
    collectionStatus,
    manualSync,
    status: syncStatus,
    setAutoSync,
    isAutoSyncEnabled,
  } = useSyncStatus();
  const [isOpen, setIsOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [toggling, setToggling] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (syncStatus === 'BLOCKED') return null;

  const toggleAutoSync = async (enabled: boolean) => {
    if (toggling) return;
    setToggling(true);
    try {
      await setAutoSync(enabled);
    } finally {
      setToggling(false);
    }
  };

  // Determine accurate UI status without falsely reporting "Synced"
  let status: 'SYNCING' | 'ERROR' | 'OFFLINE' | 'DISABLED' | 'COMPLETED' | 'IDLE' = 'IDLE';
  if (!isOnline) status = 'OFFLINE';
  else if (isSyncing) status = 'SYNCING';
  else if (error) status = 'ERROR';
  else if (!isAutoSyncEnabled) status = 'DISABLED';
  else if (isConnected) status = 'COMPLETED';
  else status = 'IDLE';

  const config = {
    SYNCING: { icon: RefreshCw, text: 'Syncing...', color: 'text-blue-500', bg: 'bg-blue-500/10', animate: true },
    ERROR: { icon: AlertTriangle, text: 'Error', color: 'text-amber-500', bg: 'bg-amber-500/10', animate: false },
    OFFLINE: { icon: WifiOff, text: 'Offline', color: 'text-gray-500', bg: 'bg-gray-500/10', animate: false },
    DISABLED: { icon: Pause, text: 'Sync Off', color: 'text-gray-400', bg: 'bg-gray-400/10', animate: false },
    IDLE: { icon: Cloud, text: 'Not Connected', color: 'text-gray-400', bg: 'bg-gray-400/10', animate: false },
    COMPLETED: { icon: CheckCircle, text: 'Synced', color: 'text-green-500', bg: 'bg-green-500/10', animate: false },
  }[status];

  const Icon = config.icon;

  const connectionSubtitle = !isOnline
    ? 'Offline'
    : isSyncing
      ? 'Syncing with CouchDB...'
      : error
        ? 'Connection or sync issue'
        : isConnected
          ? 'Online & Connected'
          : isAutoSyncEnabled
            ? 'Online · Waiting to connect'
            : 'Online · Auto-sync off';

  const failedCollections = Object.entries(collectionStatus).filter(
    ([, c]) => c.state === 'ERROR',
  );

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        title={error ? `${config.text}: ${error}` : config.text}
        aria-label={`Sync status: ${config.text}`}
        className={`flex items-center gap-1.5 px-2 xl:px-3 py-1.5 rounded-full transition-all hover:bg-gray-800 ${config.bg} ${config.color} border border-transparent hover:border-gray-700 whitespace-nowrap shrink-0`}
      >
        <Icon className={`w-4 h-4 shrink-0 ${config.animate ? 'animate-spin' : ''}`} />
        <span className="text-xs font-bold hidden xl:inline">{config.text}</span>
      </button>

      {mounted &&
        createPortal(
          <AnimatePresence>
            {isOpen && (
              <>
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setIsOpen(false)}
                  className="fixed inset-0 bg-black/60 z-[9998] backdrop-blur-sm"
                />
                <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 pointer-events-none">
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 10 }}
                    className="glass-panel p-5 shadow-2xl w-full max-w-sm pointer-events-auto max-h-[90dvh] overflow-y-auto"
                  >
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-white font-bold text-lg flex items-center gap-2">
                        <Cloud className="w-5 h-5 text-purple-500" /> Sync Status
                      </h3>
                      <div
                        className={`px-2 py-0.5 rounded text-xs font-bold border ${config.bg} ${config.color
                          .replace('text-', 'border-')
                          .replace('500', '500/30')
                          .replace('400', '400/30')}`}
                      >
                        {status}
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="flex items-center justify-between p-3 bg-gray-800/50 rounded-xl">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className={`p-2 rounded-lg shrink-0 ${config.bg}`}>
                            <Icon
                              className={`w-5 h-5 ${config.color} ${config.animate ? 'animate-spin' : ''}`}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-white">Connection</div>
                            <div className="text-xs text-gray-400 truncate">
                              {connectionSubtitle}
                            </div>
                            {lastSync && (
                              <div className="text-[11px] text-gray-500 mt-0.5">
                                Last synced: {new Date(lastSync).toLocaleTimeString()}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {error && (
                        <div className="p-3 bg-amber-500/10 border border-amber-500/25 rounded-xl text-xs text-amber-200 space-y-1">
                          <div className="font-semibold text-amber-300">Sync Error</div>
                          <div className="break-words">{String(error)}</div>
                          {failedCollections.length > 0 && (
                            <ul className="list-disc list-inside text-[11px] text-amber-200/80 pt-1">
                              {failedCollections.slice(0, 5).map(([name, c]) => (
                                <li key={name}>
                                  {name}: {c.error || 'Failed'}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}

                      <div className="h-px bg-gray-800" />

                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-gray-300">Auto-Sync</span>
                        <button
                          onClick={() => void toggleAutoSync(!isAutoSyncEnabled)}
                          disabled={toggling || !isOnline}
                          className={`w-11 h-6 rounded-full p-1 transition-colors duration-200 disabled:opacity-50 ${
                            isAutoSyncEnabled ? 'bg-green-500' : 'bg-gray-700'
                          }`}
                        >
                          <motion.div
                            className="w-4 h-4 bg-white rounded-full shadow-sm"
                            animate={{ x: isAutoSyncEnabled ? 20 : 0 }}
                            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                          />
                        </button>
                      </div>

                      <button
                        onClick={() => void manualSync()}
                        disabled={!isOnline || isSyncing || toggling}
                        className="w-full py-3 bg-purple-600 hover:bg-purple-500 text-white font-bold rounded-xl transition-all shadow-lg shadow-purple-900/20 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                      >
                        <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                        {isSyncing ? 'Syncing...' : 'Sync Now'}
                      </button>

                      <button
                        onClick={() => setIsOpen(false)}
                        className="w-full py-2 text-gray-400 hover:text-white text-sm font-medium"
                      >
                        Close
                      </button>
                    </div>
                  </motion.div>
                </div>
              </>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
};

export default SyncStatusIndicator;
