import {
  accountsDB,
  transactionsDB,
  categoriesDB,
  creditcardsDB,
  loansDB,
  budgetsDB,
  recurringDB,
  portfolioDB,
  settingsDB,
  pantryDB,
  sharedDB,
} from './pouchdb';
import { BehaviorSubject } from 'rxjs';
import PouchDB from 'pouchdb-core';
import { events, EVENTS } from './events';

export type CollectionSyncStatus = {
  state: 'ACTIVE' | 'PAUSED' | 'ERROR' | 'DISABLED' | 'IDLE';
  lastSync?: Date;
  error?: string;
};

export type SyncState = {
  status: 'ACTIVE' | 'PAUSED' | 'ERROR' | 'DISABLED' | 'BLOCKED';
  connected: boolean;
  lastSync?: Date;
  error?: string;
  isAutoSyncEnabled: boolean;
  isSyncing: boolean;
  collectionStatus: Record<string, CollectionSyncStatus>;
};

export type ReplicationConfig = {
  couchURL?: string;
  username: string;
  password: string;
  forceEnable: boolean;
};

type DirectionState = 'ACTIVE' | 'PAUSED' | 'ERROR' | 'IDLE';

type CollectionDirections = {
  push?: DirectionState;
  pull?: DirectionState;
  pushError?: string;
  pullError?: string;
  lastSync?: Date;
};

type ActiveHandlerEntry = {
  cancel: () => void;
  closeRemote?: () => void;
};

const CONNECTION_TIMEOUT_MS = 10000;
const PULL_EVENT_DEBOUNCE_MS = 150;
const SHARED_TARGET_STORAGE_KEY = 'shared_db_target_id';
const BATCH_SIZE = 60;

const PERSONAL_DBS: Array<{ name: string; db: PouchDB.Database }> = [
  { name: 'accounts', db: accountsDB },
  { name: 'transactions', db: transactionsDB },
  { name: 'categories', db: categoriesDB },
  { name: 'creditcards', db: creditcardsDB },
  { name: 'loans', db: loansDB },
  { name: 'budgets', db: budgetsDB },
  { name: 'recurring', db: recurringDB },
  { name: 'portfolio', db: portfolioDB },
  { name: 'settings', db: settingsDB },
  { name: 'pantry', db: pantryDB },
];

const COLLECTION_EVENTS: Record<string, string[]> = {
  accounts: [EVENTS.ACCOUNTS_CHANGED],
  transactions: [
    EVENTS.TRANSACTIONS_CHANGED,
    EVENTS.ACCOUNTS_CHANGED,
    EVENTS.CREDIT_CARDS_CHANGED,
  ],
  categories: [EVENTS.CATEGORIES_CHANGED],
  creditcards: [EVENTS.CREDIT_CARDS_CHANGED],
  loans: [EVENTS.LOANS_CHANGED],
  budgets: [EVENTS.BUDGETS_CHANGED],
  recurring: [EVENTS.RECURRING_CHANGED],
  portfolio: [EVENTS.PORTFOLIO_CHANGED],
  settings: [EVENTS.SETTINGS_CHANGED],
  pantry: [EVENTS.PANTRY_CHANGED],
  shared: [EVENTS.SHARED_CHANGED],
};

const INITIAL_SYNC_STATE: SyncState = {
  status: 'DISABLED',
  connected: false,
  isAutoSyncEnabled: false,
  isSyncing: false,
  collectionStatus: {},
};

export const syncState$ = new BehaviorSubject<SyncState>({ ...INITIAL_SYNC_STATE });

// Module runtime state
let activeHandlers: ActiveHandlerEntry[] = [];
let directionStateByCollection: Record<string, CollectionDirections> = {};
let pullEventTimers: Record<string, ReturnType<typeof setTimeout>> = {};
let isAutoSyncEnabled = false;
let initEpoch = 0;
let manualSyncPromise: Promise<boolean> | null = null;
let cachedGetToken: (() => Promise<string | null>) | null = null;
let cachedHouseholdId: string | null = null;
let cachedViewingHouseholdId: string | undefined = undefined;
let networkListenersAttached = false;

// ============================================
// Pure helpers (exported for testing)
// ============================================

export function isSyncableDoc(doc: any): boolean {
  return Boolean(doc && typeof doc._id === 'string' && !doc._id.startsWith('_design/'));
}

export function sanitizeHouseholdId(id: string): string {
  return (id || '').replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase();
}

export function isReplicationEnvBlocked(): boolean {
  return (
    process.env.NEXT_PUBLIC_REPLICATION_DISABLED === 'true' ||
    process.env.NEXT_PUBLIC_REPLICATION_DISSABLED === 'true'
  );
}

export function encodeBasicAuth(username: string, password: string): string {
  const raw = `${username}:${password}`;
  if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(raw);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return `Basic ${btoa(binary)}`;
  }
  return `Basic ${Buffer.from(raw, 'utf8').toString('base64')}`;
}

export function normalizeCouchUrl(
  rawUrl: string | undefined,
  origin?: string,
): { url?: string; username: string; password: string } {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return { url: undefined, username: '', password: '' };
  }

  try {
    const base =
      origin || (typeof window !== 'undefined' ? window.location.origin : undefined);
    const parsed = base ? new URL(trimmed, base) : new URL(trimmed);

    const username = parsed.username ? decodeURIComponent(parsed.username) : '';
    const password = parsed.password ? decodeURIComponent(parsed.password) : '';
    parsed.username = '';
    parsed.password = '';

    // Downgrade accidental https://localhost:5984 to http
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'localhost' &&
      parsed.port === '5984'
    ) {
      parsed.protocol = 'http:';
    }

    let cleaned = parsed.toString();
    while (cleaned.endsWith('/')) {
      cleaned = cleaned.slice(0, -1);
    }

    return { url: cleaned, username, password };
  } catch (e) {
    console.error('Error parsing CouchDB URL:', trimmed, e);
    return { url: undefined, username: '', password: '' };
  }
}

export function deriveCollectionStatus(
  dirs: CollectionDirections | undefined,
): CollectionSyncStatus {
  if (!dirs) return { state: 'IDLE' };
  const states = [dirs.push, dirs.pull].filter(Boolean) as DirectionState[];
  if (states.length === 0) return { state: 'IDLE', lastSync: dirs.lastSync };

  if (states.includes('ERROR')) {
    return {
      state: 'ERROR',
      error: dirs.pushError || dirs.pullError || 'Replication error',
      lastSync: dirs.lastSync,
    };
  }
  if (states.includes('ACTIVE')) {
    return { state: 'ACTIVE', lastSync: dirs.lastSync };
  }
  if (states.includes('PAUSED')) {
    return { state: 'PAUSED', lastSync: dirs.lastSync };
  }
  return { state: 'IDLE', lastSync: dirs.lastSync };
}

export function aggregateSyncStatus(
  collectionStatus: Record<string, CollectionSyncStatus>,
  autoSync: boolean,
): { status: SyncState['status']; error?: string; connected: boolean; isSyncing: boolean } {
  const entries = Object.entries(collectionStatus);
  if (entries.length === 0) {
    return {
      status: autoSync ? 'PAUSED' : 'DISABLED',
      error: undefined,
      connected: false,
      isSyncing: false,
    };
  }

  const errorEntry = entries.find(([, s]) => s.state === 'ERROR');
  const hasActive = entries.some(([, s]) => s.state === 'ACTIVE');
  const hasPaused = entries.some(([, s]) => s.state === 'PAUSED');
  const hasIdle = entries.some(([, s]) => s.state === 'IDLE');

  if (errorEntry) {
    const [name, err] = errorEntry;
    return {
      status: 'ERROR',
      error: err.error ? `${name}: ${err.error}` : `${name}: Sync error`,
      connected: hasPaused || hasActive,
      isSyncing: hasActive,
    };
  }
  if (hasActive) {
    return {
      status: 'ACTIVE',
      error: undefined,
      connected: true,
      isSyncing: true,
    };
  }
  if (hasPaused) {
    return {
      status: 'PAUSED',
      error: undefined,
      connected: true,
      isSyncing: false,
    };
  }
  if (hasIdle) {
    return {
      status: autoSync ? 'PAUSED' : 'DISABLED',
      error: undefined,
      connected: true,
      isSyncing: false,
    };
  }

  return {
    status: autoSync ? 'PAUSED' : 'DISABLED',
    error: undefined,
    connected: false,
    isSyncing: false,
  };
}

// ============================================
// Internal helpers
// ============================================

const clearPullEventTimers = () => {
  Object.values(pullEventTimers).forEach((timer) => clearTimeout(timer));
  pullEventTimers = {};
};

const emitPullEvents = (collectionName: string) => {
  const names = COLLECTION_EVENTS[collectionName];
  if (!names || names.length === 0) return;

  if (pullEventTimers[collectionName]) {
    clearTimeout(pullEventTimers[collectionName]);
  }
  pullEventTimers[collectionName] = setTimeout(() => {
    delete pullEventTimers[collectionName];
    names.forEach((evt) => events.emit(evt));
  }, PULL_EVENT_DEBOUNCE_MS);
};

const patchSyncState = (patch: Partial<SyncState>) => {
  syncState$.next({ ...syncState$.getValue(), ...patch });
};

const updateDirectionState = (
  collectionName: string,
  direction: 'push' | 'pull',
  state: DirectionState,
  error?: string,
  didSync?: boolean,
) => {
  const existing = directionStateByCollection[collectionName] || {};
  const now = new Date();
  const updated: CollectionDirections = {
    ...existing,
    [direction]: state,
    ...(direction === 'push' ? { pushError: error } : { pullError: error }),
    ...(didSync ? { lastSync: now } : {}),
  };
  directionStateByCollection[collectionName] = updated;

  const current = syncState$.getValue();
  const nextCollectionStatus = {
    ...current.collectionStatus,
    [collectionName]: deriveCollectionStatus(updated),
  };
  const agg = aggregateSyncStatus(nextCollectionStatus, isAutoSyncEnabled);

  syncState$.next({
    ...current,
    ...agg,
    isAutoSyncEnabled,
    lastSync: didSync ? now : current.lastSync,
    collectionStatus: nextCollectionStatus,
  });
};

const cancelActiveHandlers = () => {
  const handlers = activeHandlers;
  activeHandlers = [];
  handlers.forEach(({ cancel, closeRemote }) => {
    try {
      cancel();
    } catch {
      // ignore cancel errors
    }
    if (closeRemote) {
      try {
        closeRemote();
      } catch {
        // ignore close errors
      }
    }
  });
};

const getStoredAutoSync = (): boolean => {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem('autoSyncEnabled') === 'true';
};

const setStoredAutoSync = (enabled: boolean) => {
  if (typeof window !== 'undefined') {
    localStorage.setItem('autoSyncEnabled', enabled.toString());
  }
};

const getErrorMessage = (err: any): string => {
  if (!err) return 'Unknown replication error';
  if (typeof err === 'string') return err;
  if (err.status === 401 || err.name === 'unauthorized') return 'Unauthorized (check credentials)';
  if (err.status === 403 || err.name === 'forbidden') return 'Forbidden (permission denied)';
  return err.message || err.reason || err.error || 'Unknown replication error';
};

const loadReplicationConfig = (): ReplicationConfig => {
  let envParsed = normalizeCouchUrl(process.env.NEXT_PUBLIC_COUCHDB_URL);
  let couchURL = envParsed.url;
  let username = envParsed.username;
  let password = envParsed.password;
  let forceEnable = false;

  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem('couchdb_config');
      if (stored) {
        const config = JSON.parse(stored);
        if (config.enabled && config.url) {
          // Do NOT inherit env credentials when overriding URL with a custom server
          const customParsed = normalizeCouchUrl(config.url);
          couchURL = customParsed.url;
          username = config.username || customParsed.username || '';
          password = config.password || customParsed.password || '';
        }
        if (config.forceEnable) {
          forceEnable = true;
        }
      }
    } catch (e) {
      console.error('Error loading custom couchdb config', e);
    }
  }

  return { couchURL, username, password, forceEnable };
};

const buildAuthHeader = async (
  config: ReplicationConfig,
  getToken: () => Promise<string | null>,
): Promise<string | null> => {
  if (config.username && config.password) {
    return encodeBasicAuth(config.username, config.password);
  }
  try {
    const token = await getToken();
    if (token) {
      return `Bearer ${token}`;
    }
  } catch (e) {
    console.warn('Failed to get auth token for CouchDB sync', e);
  }
  return null;
};

const createAuthedFetch = (
  config: ReplicationConfig,
  getToken: () => Promise<string | null>,
) => {
  return async (url: RequestInfo | URL, opts?: RequestInit): Promise<Response> => {
    const headers = new Headers(opts?.headers);
    if (!headers.has('Authorization')) {
      const authHeader = await buildAuthHeader(config, getToken);
      if (authHeader) {
        headers.set('Authorization', authHeader);
      }
    }
    return fetch(url, { ...opts, headers });
  };
};

const fetchWithTimeout = async (
  url: string,
  init: RequestInit,
  timeoutMs = CONNECTION_TIMEOUT_MS,
): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const verifyConnection = async (
  config: ReplicationConfig,
  getToken: () => Promise<string | null>,
): Promise<{ ok: boolean; error?: string }> => {
  if (!config.couchURL) {
    return { ok: false, error: 'CouchDB URL is not configured' };
  }

  const headers: Record<string, string> = {};
  const authHeader = await buildAuthHeader(config, getToken);
  if (authHeader) {
    headers['Authorization'] = authHeader;
  }

  try {
    const rootRes = await fetchWithTimeout(config.couchURL, { method: 'GET', headers });
    if (rootRes.status === 401) {
      return { ok: false, error: 'Authentication failed (401 Unauthorized)' };
    }
    if (rootRes.status === 403) {
      return { ok: false, error: 'Access denied (403 Forbidden)' };
    }
    if (!rootRes.ok) {
      return { ok: false, error: `Server returned ${rootRes.status} ${rootRes.statusText}` };
    }

    // CouchDB 3 returns 200 on GET / even with invalid/missing auth.
    // Probe /_session to verify credentials when auth is configured.
    if (authHeader) {
      try {
        const sessionRes = await fetchWithTimeout(`${config.couchURL}/_session`, {
          method: 'GET',
          headers,
        });
        if (sessionRes.status === 401) {
          return { ok: false, error: 'Authentication failed (invalid credentials)' };
        }
        if (sessionRes.status === 403) {
          return { ok: false, error: 'Access denied (403 Forbidden)' };
        }
        if (sessionRes.ok) {
          const data = await sessionRes.json().catch(() => null);
          if (data?.userCtx && data.userCtx.name === null) {
            return { ok: false, error: 'Not authenticated with CouchDB' };
          }
        }
      } catch (sessionErr) {
        console.warn('CouchDB _session check failed:', sessionErr);
        return { ok: false, error: 'Unable to verify CouchDB session' };
      }
    }

    return { ok: true };
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      return { ok: false, error: 'Connection timed out' };
    }
    return { ok: false, error: e?.message || 'Connection failed' };
  }
};

const ensureRemoteDB = async (
  remoteURL: string,
  config: ReplicationConfig,
  getToken: () => Promise<string | null>,
): Promise<{ ok: boolean; error?: string }> => {
  const headers: Record<string, string> = {};
  const authHeader = await buildAuthHeader(config, getToken);
  if (authHeader) {
    headers['Authorization'] = authHeader;
  }

  try {
    // Check existence first to avoid unnecessary PUT 403/412 errors for non-admin users
    const checkRes = await fetchWithTimeout(remoteURL, { method: 'GET', headers });
    if (checkRes.ok) {
      return { ok: true };
    }
    if (checkRes.status === 401) {
      return { ok: false, error: 'Unauthorized (401)' };
    }
    if (checkRes.status === 403) {
      return { ok: false, error: 'Forbidden (403)' };
    }
    if (checkRes.status !== 404) {
      return { ok: false, error: `HTTP ${checkRes.status} ${checkRes.statusText}` };
    }

    const createRes = await fetchWithTimeout(remoteURL, { method: 'PUT', headers });
    if (createRes.ok || createRes.status === 412) {
      return { ok: true };
    }
    if (createRes.status === 401) {
      return { ok: false, error: 'Unauthorized to create database (401)' };
    }
    if (createRes.status === 403) {
      return { ok: false, error: 'Forbidden to create database (403)' };
    }
    return { ok: false, error: `Failed to create DB (${createRes.status})` };
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      return { ok: false, error: 'Timed out checking remote DB' };
    }
    return { ok: false, error: e?.message || 'Network error checking remote DB' };
  }
};

const clearSharedDBIfTargetChanged = async (targetHouseholdId: string) => {
  if (typeof window === 'undefined') return;
  const previousTarget = localStorage.getItem(SHARED_TARGET_STORAGE_KEY);
  if (previousTarget && previousTarget !== targetHouseholdId) {
    try {
      const all = await sharedDB.allDocs({ include_docs: false });
      const deletions = all.rows
        .filter((row) => !row.id.startsWith('_design/'))
        .map((row) => ({
          _id: row.id,
          _rev: row.value.rev,
          _deleted: true,
        }));
      if (deletions.length > 0) {
        await sharedDB.bulkDocs(deletions);
      }
      events.emit(EVENTS.SHARED_CHANGED);
    } catch (e) {
      console.error('Failed to clear stale sharedDB docs when switching household:', e);
    }
  }
  localStorage.setItem(SHARED_TARGET_STORAGE_KEY, targetHouseholdId);
};

const attachNetworkListeners = () => {
  if (typeof window === 'undefined' || networkListenersAttached) return;
  networkListenersAttached = true;

  window.addEventListener('offline', () => {
    if (isAutoSyncEnabled) {
      patchSyncState({ connected: false, isSyncing: false });
    }
  });

  window.addEventListener('online', () => {
    if (isAutoSyncEnabled && cachedGetToken && cachedHouseholdId) {
      void initializeReplication(
        cachedGetToken,
        cachedHouseholdId,
        cachedViewingHouseholdId,
      );
    }
  });
};

type SyncTargetSpec = {
  name: string;
  db: PouchDB.Database;
  remoteDBName: string;
  pullOnly?: boolean;
};

const buildSyncTargets = (
  personalHouseholdId: string,
  viewingHouseholdId?: string,
): { targets: SyncTargetSpec[]; sharedTargetId: string; isGuestView: boolean } | null => {
  const safePersonalId = sanitizeHouseholdId(personalHouseholdId);
  if (!safePersonalId) {
    return null;
  }

  const isGuestView = Boolean(
    viewingHouseholdId && viewingHouseholdId !== personalHouseholdId,
  );
  const sharedTargetId = isGuestView ? viewingHouseholdId! : personalHouseholdId;
  const safeSharedId = sanitizeHouseholdId(sharedTargetId);

  const targets: SyncTargetSpec[] = PERSONAL_DBS.map(({ name, db }) => ({
    name,
    db,
    remoteDBName: `hh_${safePersonalId}_${name}`,
  }));

  if (safeSharedId) {
    targets.push({
      name: 'shared',
      db: sharedDB,
      remoteDBName: `hh_${safeSharedId}_shared`,
      pullOnly: isGuestView,
    });
  }

  return { targets, sharedTargetId, isGuestView };
};

const startLiveCollectionReplication = async (
  spec: SyncTargetSpec,
  config: ReplicationConfig,
  getToken: () => Promise<string | null>,
  epoch: number,
) => {
  const remoteURL = `${config.couchURL}/${spec.remoteDBName}`;
  const ensured = await ensureRemoteDB(remoteURL, config, getToken);

  if (epoch !== initEpoch) return;

  if (!ensured.ok) {
    updateDirectionState(
      spec.name,
      spec.pullOnly ? 'pull' : 'push',
      'ERROR',
      ensured.error || 'Remote DB unavailable',
    );
    return;
  }

  const remoteDB = new PouchDB(remoteURL, {
    skip_setup: true,
    fetch: createAuthedFetch(config, getToken),
  });

  const baseOpts: any = {
    live: true,
    retry: true,
    batch_size: BATCH_SIZE,
  };

  let closed = false;
  const closeRemote = () => {
    if (closed) return;
    closed = true;
    remoteDB.close().catch(() => {});
  };

  // Pull replication (remote -> local)
  updateDirectionState(spec.name, 'pull', 'ACTIVE');
  const pullHandler = spec.db.replicate.from(remoteDB, baseOpts);

  pullHandler
    .on('active', () => {
      if (epoch !== initEpoch) return;
      updateDirectionState(spec.name, 'pull', 'ACTIVE');
    })
    .on('change', (info: any) => {
      if (epoch !== initEpoch) return;
      const docsWritten = info?.docs_written ?? info?.docs?.length ?? 0;
      updateDirectionState(spec.name, 'pull', 'ACTIVE', undefined, docsWritten > 0);
      if (docsWritten > 0) {
        emitPullEvents(spec.name);
      }
    })
    .on('paused', (err: any) => {
      if (epoch !== initEpoch) return;
      if (err) {
        updateDirectionState(spec.name, 'pull', 'ERROR', getErrorMessage(err));
      } else {
        updateDirectionState(spec.name, 'pull', 'PAUSED');
      }
    })
    .on('denied', (err: any) => {
      if (epoch !== initEpoch) return;
      console.error(`Pull denied on ${spec.remoteDBName}:`, err);
      updateDirectionState(spec.name, 'pull', 'ERROR', getErrorMessage(err));
    })
    .on('error', (err: any) => {
      if (epoch !== initEpoch) return;
      console.error(`Pull error on ${spec.remoteDBName}:`, err);
      updateDirectionState(spec.name, 'pull', 'ERROR', getErrorMessage(err));
    });

  activeHandlers.push({
    cancel: () => pullHandler.cancel(),
    closeRemote: spec.pullOnly ? closeRemote : undefined,
  });

  // Push replication (local -> remote) — skipped for Guest read-only shared view
  if (!spec.pullOnly) {
    updateDirectionState(spec.name, 'push', 'ACTIVE');
    const pushHandler = spec.db.replicate.to(remoteDB, {
      ...baseOpts,
      filter: isSyncableDoc,
    });

    pushHandler
      .on('active', () => {
        if (epoch !== initEpoch) return;
        updateDirectionState(spec.name, 'push', 'ACTIVE');
      })
      .on('change', (info: any) => {
        if (epoch !== initEpoch) return;
        const docsWritten = info?.docs_written ?? info?.docs?.length ?? 0;
        updateDirectionState(spec.name, 'push', 'ACTIVE', undefined, docsWritten > 0);
      })
      .on('paused', (err: any) => {
        if (epoch !== initEpoch) return;
        if (err) {
          updateDirectionState(spec.name, 'push', 'ERROR', getErrorMessage(err));
        } else {
          updateDirectionState(spec.name, 'push', 'PAUSED');
        }
      })
      .on('denied', (err: any) => {
        if (epoch !== initEpoch) return;
        console.error(`Push denied on ${spec.remoteDBName}:`, err);
        updateDirectionState(spec.name, 'push', 'ERROR', getErrorMessage(err));
      })
      .on('error', (err: any) => {
        if (epoch !== initEpoch) return;
        console.error(`Push error on ${spec.remoteDBName}:`, err);
        updateDirectionState(spec.name, 'push', 'ERROR', getErrorMessage(err));
      });

    activeHandlers.push({
      cancel: () => pushHandler.cancel(),
      closeRemote,
    });
  }
};

const runOneOffDirection = (
  direction: 'push' | 'pull',
  spec: SyncTargetSpec,
  remoteDB: PouchDB.Database,
  epoch: number,
): Promise<{ ok: boolean; error?: string; docsWritten: number }> => {
  return new Promise((resolve) => {
    let settled = false;
    let docsWritten = 0;

    const finish = (result: { ok: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      resolve({ ...result, docsWritten });
    };

    const handler =
      direction === 'pull'
        ? spec.db.replicate.from(remoteDB, { live: false, retry: false, batch_size: BATCH_SIZE })
        : spec.db.replicate.to(remoteDB, {
            live: false,
            retry: false,
            batch_size: BATCH_SIZE,
            filter: isSyncableDoc,
          });

    activeHandlers.push({ cancel: () => handler.cancel() });

    handler
      .on('change', (info: any) => {
        const count = info?.docs_written ?? info?.docs?.length ?? 0;
        docsWritten += count;
        if (direction === 'pull' && count > 0) {
          emitPullEvents(spec.name);
        }
      })
      .on('denied', (err: any) => {
        console.error(`Manual ${direction} denied on ${spec.remoteDBName}:`, err);
        if (epoch === initEpoch) {
          updateDirectionState(spec.name, direction, 'ERROR', getErrorMessage(err));
        }
      })
      .on('complete', () => {
        if (epoch === initEpoch) {
          updateDirectionState(spec.name, direction, 'IDLE', undefined, docsWritten > 0);
        }
        finish({ ok: true });
      })
      .on('error', (err: any) => {
        const msg = getErrorMessage(err);
        console.error(`Manual ${direction} error on ${spec.remoteDBName}:`, err);
        if (epoch === initEpoch) {
          updateDirectionState(spec.name, direction, 'ERROR', msg);
        }
        finish({ ok: false, error: msg });
      });
  });
};

// ============================================
// Public API
// ============================================

export const stopReplication = () => {
  initEpoch++;
  clearPullEventTimers();
  cancelActiveHandlers();
  directionStateByCollection = {};
  patchSyncState({
    status: 'DISABLED',
    connected: false,
    isSyncing: false,
  });
};

export const resetReplicationState = () => {
  stopReplication();
  cachedGetToken = null;
  cachedHouseholdId = null;
  cachedViewingHouseholdId = undefined;
  isAutoSyncEnabled = false;
  manualSyncPromise = null;
  syncState$.next({ ...INITIAL_SYNC_STATE });
};

export const initializeReplication = async (
  getToken: () => Promise<string | null>,
  personalHouseholdId: string,
  viewingHouseholdId?: string,
): Promise<ActiveHandlerEntry[]> => {
  attachNetworkListeners();

  cachedGetToken = getToken;
  cachedHouseholdId = personalHouseholdId;
  cachedViewingHouseholdId = viewingHouseholdId;

  // Cancel any prior run and claim a new epoch so overlapping async calls can't duplicate handlers
  stopReplication();
  const epoch = initEpoch;

  isAutoSyncEnabled = getStoredAutoSync();
  patchSyncState({ isAutoSyncEnabled, error: undefined });

  const config = loadReplicationConfig();

  // 1. Env restriction check first
  if (isReplicationEnvBlocked() && !config.forceEnable) {
    console.warn('CouchDB Sync is disabled via environment variable.');
    patchSyncState({ status: 'BLOCKED', connected: false, isSyncing: false, error: undefined });
    return [];
  }

  // 2. Respect user auto-sync preference before validating URL/connecting
  if (!isAutoSyncEnabled) {
    patchSyncState({ status: 'DISABLED', connected: false, isSyncing: false, error: undefined });
    return [];
  }

  // 3. Validate config URL
  if (!config.couchURL) {
    patchSyncState({
      status: 'ERROR',
      error: 'CouchDB URL is not configured',
      connected: false,
      isSyncing: false,
    });
    return [];
  }

  // 4. Verify household ID and build targets
  const targetPlan = buildSyncTargets(personalHouseholdId, viewingHouseholdId);
  if (!targetPlan) {
    patchSyncState({
      status: 'ERROR',
      error: 'Invalid household ID',
      connected: false,
      isSyncing: false,
    });
    return [];
  }

  // 5. Verify CouchDB reachability & authentication
  patchSyncState({ status: 'ACTIVE', connected: false, isSyncing: true, error: undefined });
  const verification = await verifyConnection(config, getToken);
  if (epoch !== initEpoch) return [];

  if (!verification.ok) {
    patchSyncState({
      status: 'ERROR',
      error: verification.error || 'Connection Failed',
      connected: false,
      isSyncing: false,
    });
    return [];
  }

  // 6. Prevent cross-household stale doc bleed in local sharedDB
  await clearSharedDBIfTargetChanged(targetPlan.sharedTargetId);
  if (epoch !== initEpoch) return [];

  // 7. Reset collection statuses and start replications
  directionStateByCollection = {};
  const initialCollectionStatus: Record<string, CollectionSyncStatus> = Object.fromEntries(
    targetPlan.targets.map(({ name }) => [name, { state: 'IDLE' as const }]),
  );
  patchSyncState({ collectionStatus: initialCollectionStatus });

  await Promise.all(
    targetPlan.targets.map((spec) =>
      startLiveCollectionReplication(spec, config, getToken, epoch),
    ),
  );

  if (epoch !== initEpoch) return [];

  // Re-aggregate actual status after all handlers started (do NOT blindly force ACTIVE/connected)
  const current = syncState$.getValue();
  const agg = aggregateSyncStatus(current.collectionStatus, isAutoSyncEnabled);
  syncState$.next({ ...current, ...agg, isAutoSyncEnabled });

  return [...activeHandlers];
};

export const triggerManualSync = async (): Promise<boolean> => {
  if (!cachedGetToken || !cachedHouseholdId) {
    patchSyncState({
      status: 'ERROR',
      error: 'Not signed in — cannot sync yet',
      connected: false,
      isSyncing: false,
    });
    return false;
  }

  if (isAutoSyncEnabled) {
    const handlers = await initializeReplication(
      cachedGetToken,
      cachedHouseholdId,
      cachedViewingHouseholdId,
    );
    return handlers.length > 0 && syncState$.getValue().status !== 'ERROR';
  }

  if (manualSyncPromise) {
    return manualSyncPromise;
  }

  manualSyncPromise = (async () => {
    const getToken = cachedGetToken!;
    const householdId = cachedHouseholdId!;
    const viewingId = cachedViewingHouseholdId;

    stopReplication();
    const epoch = initEpoch;

    const config = loadReplicationConfig();
    if (isReplicationEnvBlocked() && !config.forceEnable) {
      patchSyncState({ status: 'BLOCKED', connected: false, isSyncing: false, error: undefined });
      return false;
    }

    if (!config.couchURL) {
      patchSyncState({
        status: 'ERROR',
        error: 'CouchDB URL is not configured',
        connected: false,
        isSyncing: false,
      });
      return false;
    }

    const targetPlan = buildSyncTargets(householdId, viewingId);
    if (!targetPlan) {
      patchSyncState({
        status: 'ERROR',
        error: 'Invalid household ID',
        connected: false,
        isSyncing: false,
      });
      return false;
    }

    patchSyncState({ status: 'ACTIVE', connected: false, isSyncing: true, error: undefined });
    const verification = await verifyConnection(config, getToken);
    if (epoch !== initEpoch) return false;

    if (!verification.ok) {
      patchSyncState({
        status: 'ERROR',
        error: verification.error || 'Connection Failed',
        connected: false,
        isSyncing: false,
      });
      return false;
    }

    await clearSharedDBIfTargetChanged(targetPlan.sharedTargetId);
    if (epoch !== initEpoch) return false;

    directionStateByCollection = {};
    const initialCollectionStatus: Record<string, CollectionSyncStatus> = Object.fromEntries(
      targetPlan.targets.map(({ name }) => [name, { state: 'ACTIVE' as const }]),
    );
    patchSyncState({ collectionStatus: initialCollectionStatus });

    let anyError = false;
    let firstError: string | undefined;

    await Promise.allSettled(
      targetPlan.targets.map(async (spec) => {
        const remoteURL = `${config.couchURL}/${spec.remoteDBName}`;
        const ensured = await ensureRemoteDB(remoteURL, config, getToken);
        if (epoch !== initEpoch) return;

        if (!ensured.ok) {
          anyError = true;
          firstError = firstError || `${spec.name}: ${ensured.error || 'Remote DB unavailable'}`;
          updateDirectionState(
            spec.name,
            spec.pullOnly ? 'pull' : 'push',
            'ERROR',
            ensured.error || 'Remote DB unavailable',
          );
          return;
        }

        const remoteDB = new PouchDB(remoteURL, {
          skip_setup: true,
          fetch: createAuthedFetch(config, getToken),
        });

        try {
          const ops = spec.pullOnly
            ? [runOneOffDirection('pull', spec, remoteDB, epoch)]
            : [
                runOneOffDirection('pull', spec, remoteDB, epoch),
                runOneOffDirection('push', spec, remoteDB, epoch),
              ];

          const results = await Promise.all(ops);
          for (const res of results) {
            if (!res.ok) {
              anyError = true;
              firstError = firstError || `${spec.name}: ${res.error || 'Sync failed'}`;
            }
          }
        } finally {
          remoteDB.close().catch(() => {});
        }
      }),
    );

    if (epoch !== initEpoch) return false;

    // Clear finished one-off handlers
    activeHandlers = [];

    const now = new Date();
    if (anyError) {
      patchSyncState({
        status: 'ERROR',
        error: firstError || 'One or more collections failed to sync',
        connected: false,
        isSyncing: false,
      });
      return false;
    }

    patchSyncState({
      status: 'DISABLED',
      error: undefined,
      connected: true,
      isSyncing: false,
      lastSync: now,
    });
    return true;
  })().finally(() => {
    manualSyncPromise = null;
  });

  return manualSyncPromise;
};

export const setAutoSync = async (enable: boolean): Promise<boolean> => {
  if (!enable) {
    setStoredAutoSync(false);
    isAutoSyncEnabled = false;
    stopReplication();
    patchSyncState({
      isAutoSyncEnabled: false,
      status: 'DISABLED',
      error: undefined,
      connected: false,
      isSyncing: false,
    });
    return true;
  }

  // Verify preconditions & connection BEFORE persisting autoSyncEnabled = true
  if (!cachedGetToken || !cachedHouseholdId) {
    patchSyncState({
      status: 'ERROR',
      error: 'Please sign in before enabling auto-sync',
      isAutoSyncEnabled: false,
      connected: false,
      isSyncing: false,
    });
    return false;
  }

  const config = loadReplicationConfig();
  if (isReplicationEnvBlocked() && !config.forceEnable) {
    patchSyncState({
      status: 'BLOCKED',
      isAutoSyncEnabled: false,
      connected: false,
      isSyncing: false,
      error: undefined,
    });
    return false;
  }

  if (!config.couchURL) {
    patchSyncState({
      status: 'ERROR',
      error: 'CouchDB URL is not configured',
      isAutoSyncEnabled: false,
      connected: false,
      isSyncing: false,
    });
    return false;
  }

  patchSyncState({ status: 'ACTIVE', connected: false, isSyncing: true, error: undefined });
  const verification = await verifyConnection(config, cachedGetToken);
  if (!verification.ok) {
    setStoredAutoSync(false);
    isAutoSyncEnabled = false;
    patchSyncState({
      status: 'ERROR',
      error: verification.error || 'Connection Failed',
      isAutoSyncEnabled: false,
      connected: false,
      isSyncing: false,
    });
    return false;
  }

  setStoredAutoSync(true);
  isAutoSyncEnabled = true;

  const handlers = await initializeReplication(
    cachedGetToken,
    cachedHouseholdId,
    cachedViewingHouseholdId,
  );
  if (handlers.length === 0) {
    // Initialization failed — revert persisted preference
    setStoredAutoSync(false);
    isAutoSyncEnabled = false;
    const current = syncState$.getValue();
    patchSyncState({
      isAutoSyncEnabled: false,
      status: current.status === 'BLOCKED' ? 'BLOCKED' : 'ERROR',
      connected: false,
      isSyncing: false,
    });
    return false;
  }

  return true;
};
