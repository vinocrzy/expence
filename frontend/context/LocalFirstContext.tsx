/**
 * Local-First Context Provider
 * Manages local database initialization and background replication lifecycle
 */

'use client';

import { createContext, useContext, useEffect, useState, useRef, ReactNode } from 'react';
import { useAuth } from '@/context/AuthContext';
import { setHouseholdId } from '@/lib/localdb-services';
import { useHouseholdPublisher } from '@/hooks/useHouseholdPublisher';
import LoadingScreen from '@/components/ui/LoadingScreen';

interface LocalFirstContextValue {
  isReady: boolean;
}

const LocalFirstContext = createContext<LocalFirstContextValue>({
  isReady: false,
});

export function useLocalFirst() {
  return useContext(LocalFirstContext);
}

const getInitialRole = (): 'OWNER' | 'GUEST' => {
  if (typeof window !== 'undefined' && localStorage.getItem('household_role') === 'GUEST') {
    return 'GUEST';
  }
  return 'OWNER';
};

export function LocalFirstProvider({ children }: { children: ReactNode }) {
  const [isReady, setIsReady] = useState(false);
  const [role, setRole] = useState<'OWNER' | 'GUEST'>(getInitialRole);
  const { getToken, user, loading } = useAuth();

  // Keep latest getToken in a ref so token getter identity stays stable
  // and doesn't re-trigger replication init on Clerk user refreshes.
  const getTokenRef = useRef(getToken);
  useEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  const userId = user?.id;
  const userHouseholdId = user?.householdId;

  // Only publish personal household snapshots once DB & householdId are initialized
  // and ONLY when the current user is an OWNER (never in GUEST view).
  useHouseholdPublisher(isReady && Boolean(userHouseholdId) && role === 'OWNER');

  useEffect(() => {
    if (loading) return;

    let cancelled = false;

    const handleLogout = async () => {
      setIsReady(false);
      try {
        const { resetReplicationState } = await import('@/lib/replication');
        resetReplicationState();
      } catch (e) {
        console.error('Failed to reset replication state on logout:', e);
      }
      setHouseholdId(null);
      if (!cancelled) {
        setIsReady(true);
      }
    };

    const initializeLocalFirst = async () => {
      try {
        let activeViewingId: string | undefined = undefined;
        let nextRole: 'OWNER' | 'GUEST' = 'OWNER';

        if (typeof window !== 'undefined') {
          const guestRole = localStorage.getItem('household_role');
          const joinedId = localStorage.getItem('joined_household_id');
          if (guestRole === 'GUEST' && joinedId) {
            activeViewingId = joinedId;
            nextRole = 'GUEST';
          }
        }

        if (!cancelled) {
          setRole(nextRole);
        }

        if (!userHouseholdId) {
          console.warn('User has no householdId; skipping replication init.');
          return;
        }

        const { initDB } = await import('@/lib/pouchdb');
        const { initializeReplication } = await import('@/lib/replication');

        await initDB();
        if (cancelled) return;

        // ALWAYS personal ID for write ops
        setHouseholdId(userHouseholdId);

        // Mark app ready BEFORE network sync verification so offline/slow CouchDB
        // never blocks a local-first startup.
        if (!cancelled) {
          setIsReady(true);
        }

        void initializeReplication(
          async () => getTokenRef.current(),
          userHouseholdId,
          activeViewingId,
        );
      } catch (err) {
        console.error('Failed to initialize local-first context:', err);
      } finally {
        if (!cancelled) {
          setIsReady(true);
        }
      }
    };

    if (userId) {
      void initializeLocalFirst();
    } else {
      void handleLogout();
    }

    return () => {
      cancelled = true;
    };
  }, [loading, userId, userHouseholdId]);

  if (!isReady && user) {
    return <LoadingScreen />;
  }

  return (
    <LocalFirstContext.Provider value={{ isReady }}>
      {children}
    </LocalFirstContext.Provider>
  );
}
