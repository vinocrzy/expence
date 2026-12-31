import { useState, useEffect } from 'react';
import { syncState$ } from '../lib/replication';

export function useSyncStatus() {
  const [status, setStatus] = useState(() => syncState$.getValue());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const sub = syncState$.subscribe(setStatus);
    return () => sub.unsubscribe();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setIsOnline(navigator.onLine);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return {
    status: status.status,
    isOnline,
    isSyncing: Boolean(status.isSyncing),
    isConnected: status.connected,
    isAutoSyncEnabled: status.isAutoSyncEnabled,
    lastSync: status.lastSync,
    error: status.error,
    collectionStatus: status.collectionStatus || {},
    unsyncedCount: 0,
    setAutoSync: async (enabled: boolean): Promise<boolean> => {
      const { setAutoSync } = await import('../lib/replication');
      return setAutoSync(enabled);
    },
    manualSync: async (): Promise<boolean> => {
      const { triggerManualSync } = await import('../lib/replication');
      return triggerManualSync();
    },
  };
}
