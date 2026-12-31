import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockLocalDB, mockClose } = vi.hoisted(() => {
  const createLocalDB = () => {
    const createEmitter = () => {
      const handlers: Record<string, Array<(...args: any[]) => void>> = {};
      const emitter: any = {
        on(event: string, fn: (...args: any[]) => void) {
          handlers[event] = handlers[event] || [];
          handlers[event].push(fn);
          return emitter;
        },
        emit(event: string, ...args: any[]) {
          (handlers[event] || []).forEach((fn) => fn(...args));
        },
        cancel: vi.fn(),
      };
      return emitter;
    };

    return {
      createIndex: vi.fn().mockResolvedValue({}),
      allDocs: vi.fn().mockResolvedValue({ rows: [] }),
      bulkDocs: vi.fn().mockResolvedValue([]),
      replicate: {
        from: vi.fn(() => {
          const em = createEmitter();
          queueMicrotask(() => em.emit('complete', {}));
          return em;
        }),
        to: vi.fn(() => {
          const em = createEmitter();
          queueMicrotask(() => em.emit('complete', {}));
          return em;
        }),
      },
      __createEmitter: createEmitter,
    };
  };

  return {
    mockLocalDB: createLocalDB,
    mockClose: vi.fn().mockResolvedValue({}),
  };
});

vi.mock('./pouchdb', () => ({
  accountsDB: mockLocalDB(),
  transactionsDB: mockLocalDB(),
  categoriesDB: mockLocalDB(),
  creditcardsDB: mockLocalDB(),
  loansDB: mockLocalDB(),
  budgetsDB: mockLocalDB(),
  recurringDB: mockLocalDB(),
  portfolioDB: mockLocalDB(),
  settingsDB: mockLocalDB(),
  pantryDB: mockLocalDB(),
  sharedDB: mockLocalDB(),
}));

vi.mock('pouchdb-core', () => {
  const MockPouchDB = vi.fn(function (this: any) {
    this.close = mockClose;
  });
  return { default: MockPouchDB };
});

import {
  isSyncableDoc,
  sanitizeHouseholdId,
  encodeBasicAuth,
  normalizeCouchUrl,
  deriveCollectionStatus,
  aggregateSyncStatus,
  initializeReplication,
  setAutoSync,
  triggerManualSync,
  resetReplicationState,
  syncState$,
} from './replication';
import { sharedDB, accountsDB, recurringDB, settingsDB } from './pouchdb';

describe('replication helpers', () => {
  it('filters out design documents in isSyncableDoc', () => {
    expect(isSyncableDoc({ _id: 'tx-123' })).toBe(true);
    expect(isSyncableDoc({ _id: '_design/idx-abc' })).toBe(false);
    expect(isSyncableDoc(null)).toBe(false);
    expect(isSyncableDoc({})).toBe(false);
  });

  it('sanitizes household IDs to lowercase safe CouchDB names', () => {
    expect(sanitizeHouseholdId('user_2AbC-123!')).toBe('user_2abc-123');
    expect(sanitizeHouseholdId('***')).toBe('');
  });

  it('encodes UTF-8 Basic auth credentials safely', () => {
    const header = encodeBasicAuth('user', 'pässwörd🔒');
    expect(header.startsWith('Basic ')).toBe(true);
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    expect(decoded).toBe('user:pässwörd🔒');
  });

  it('normalizes CouchDB URLs including trailing slashes, embedded creds, localhost downgrade, and relative paths', () => {
    expect(normalizeCouchUrl('https://alice:s%40cret@db.example.com:6984///')).toEqual({
      url: 'https://db.example.com:6984',
      username: 'alice',
      password: 's@cret',
    });

    expect(normalizeCouchUrl('https://localhost:5984/')).toEqual({
      url: 'http://localhost:5984',
      username: '',
      password: '',
    });

    expect(normalizeCouchUrl('/db/', 'https://pocket.example.com')).toEqual({
      url: 'https://pocket.example.com/db',
      username: '',
      password: '',
    });

    expect(normalizeCouchUrl('')).toEqual({
      url: undefined,
      username: '',
      password: '',
    });
  });

  it('derives collection status prioritizing ERROR > ACTIVE > PAUSED > IDLE', () => {
    expect(
      deriveCollectionStatus({ push: 'PAUSED', pull: 'ERROR', pullError: '401 Unauthorized' }),
    ).toEqual({ state: 'ERROR', error: '401 Unauthorized', lastSync: undefined });

    expect(deriveCollectionStatus({ push: 'PAUSED', pull: 'ACTIVE' }).state).toBe('ACTIVE');
    expect(deriveCollectionStatus({ push: 'PAUSED', pull: 'PAUSED' }).state).toBe('PAUSED');
    expect(deriveCollectionStatus({ push: 'IDLE', pull: 'IDLE' }).state).toBe('IDLE');
  });

  it('aggregates global status accurately across all collections', () => {
    // One paused collection must NOT hide another active collection
    expect(
      aggregateSyncStatus(
        {
          accounts: { state: 'PAUSED' },
          transactions: { state: 'ACTIVE' },
        },
        true,
      ),
    ).toMatchObject({ status: 'ACTIVE', connected: true, isSyncing: true, error: undefined });

    // Any error collection surfaces global ERROR with collection name
    expect(
      aggregateSyncStatus(
        {
          accounts: { state: 'PAUSED' },
          pantry: { state: 'ERROR', error: 'Forbidden' },
        },
        true,
      ),
    ).toMatchObject({
      status: 'ERROR',
      error: 'pantry: Forbidden',
      connected: true,
      isSyncing: false,
    });

    // All paused -> PAUSED (Synced)
    expect(
      aggregateSyncStatus(
        {
          accounts: { state: 'PAUSED' },
          transactions: { state: 'PAUSED' },
        },
        true,
      ),
    ).toMatchObject({ status: 'PAUSED', connected: true, isSyncing: false, error: undefined });
  });
});

describe('replication flow', () => {
  const originalEnv = process.env;
  const storageMap = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => storageMap.get(k) ?? null,
    setItem: (k: string, v: string) => {
      storageMap.set(k, String(v));
    },
    removeItem: (k: string) => {
      storageMap.delete(k);
    },
    clear: () => storageMap.clear(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.NEXT_PUBLIC_REPLICATION_DISABLED;
    delete process.env.NEXT_PUBLIC_REPLICATION_DISSABLED;
    delete process.env.NEXT_PUBLIC_COUCHDB_URL;
    storageMap.clear();
    vi.stubGlobal('localStorage', mockLocalStorage);
    vi.stubGlobal('window', {
      location: { origin: 'https://app.example.com' },
      addEventListener: vi.fn(),
    });
    resetReplicationState();
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.unstubAllGlobals();
  });

  it('reports BLOCKED when env var disables replication', async () => {
    process.env.NEXT_PUBLIC_REPLICATION_DISSABLED = 'true';
    const handlers = await initializeReplication(async () => 'tok', 'user_123');
    expect(handlers).toEqual([]);
    expect(syncState$.getValue().status).toBe('BLOCKED');
  });

  it('reports DISABLED (not ERROR) when auto-sync is off and no URL is set', async () => {
    const handlers = await initializeReplication(async () => 'tok', 'user_123');
    expect(handlers).toEqual([]);
    expect(syncState$.getValue().status).toBe('DISABLED');
    expect(syncState$.getValue().error).toBeUndefined();
  });

  it('does not persist autoSyncEnabled when CouchDB _session auth fails', async () => {
    process.env.NEXT_PUBLIC_COUCHDB_URL = 'https://couch.example.com';
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/_session')) {
        return { ok: false, status: 401, statusText: 'Unauthorized', json: async () => ({}) };
      }
      return { ok: true, status: 200, statusText: 'OK', json: async () => ({ couchdb: 'Welcome' }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    await initializeReplication(async () => 'bad-token', 'user_123');
    const ok = await setAutoSync(true);

    expect(ok).toBe(false);
    expect(mockLocalStorage.getItem('autoSyncEnabled')).toBe('false');
    expect(syncState$.getValue().isAutoSyncEnabled).toBe(false);
    expect(syncState$.getValue().status).toBe('ERROR');
  });

  it('uses one-way pull only on sharedDB in GUEST mode', async () => {
    process.env.NEXT_PUBLIC_COUCHDB_URL = 'https://couch.example.com';
    mockLocalStorage.setItem('autoSyncEnabled', 'true');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/_session')) {
          return {
            ok: true,
            status: 200,
            statusText: 'OK',
            json: async () => ({ userCtx: { name: 'guest' } }),
          };
        }
        return { ok: true, status: 200, statusText: 'OK', json: async () => ({}) };
      }),
    );

    await initializeReplication(async () => 'tok', 'guest_hh', 'owner_hh');

    expect((sharedDB as any).replicate.from).toHaveBeenCalledTimes(1);
    expect((sharedDB as any).replicate.to).not.toHaveBeenCalled();
    // Personal DBs (including recurring & settings) still replicate both ways
    expect((accountsDB as any).replicate.from).toHaveBeenCalledTimes(1);
    expect((accountsDB as any).replicate.to).toHaveBeenCalledTimes(1);
    expect((recurringDB as any).replicate.from).toHaveBeenCalledTimes(1);
    expect((recurringDB as any).replicate.to).toHaveBeenCalledTimes(1);
    expect((settingsDB as any).replicate.from).toHaveBeenCalledTimes(1);
    expect((settingsDB as any).replicate.to).toHaveBeenCalledTimes(1);
  });

  it('cancels superseded overlapping initializeReplication runs without duplicating handlers', async () => {
    process.env.NEXT_PUBLIC_COUCHDB_URL = 'https://couch.example.com';
    mockLocalStorage.setItem('autoSyncEnabled', 'true');

    let resolveFirst!: (val: any) => void;
    let callCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === 'https://couch.example.com') {
          callCount++;
          if (callCount === 1) {
            return await new Promise((resolve) => {
              resolveFirst = resolve;
            });
          }
        }
        if (url.endsWith('/_session')) {
          return {
            ok: true,
            status: 200,
            statusText: 'OK',
            json: async () => ({ userCtx: { name: 'alice' } }),
          };
        }
        return { ok: true, status: 200, statusText: 'OK', json: async () => ({}) };
      }),
    );

    const first = initializeReplication(async () => 'tok', 'owner_hh');
    const second = initializeReplication(async () => 'tok', 'owner_hh');
    await second;

    resolveFirst({ ok: true, status: 200, statusText: 'OK', json: async () => ({}) });
    const firstHandlers = await first;

    expect(firstHandlers).toEqual([]);
    expect((accountsDB as any).replicate.from).toHaveBeenCalledTimes(1);
    expect((accountsDB as any).replicate.to).toHaveBeenCalledTimes(1);
  });

  it('preserves guest viewingHouseholdId during manual sync', async () => {
    process.env.NEXT_PUBLIC_COUCHDB_URL = 'https://couch.example.com';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/_session')) {
          return {
            ok: true,
            status: 200,
            statusText: 'OK',
            json: async () => ({ userCtx: { name: 'guest' } }),
          };
        }
        return { ok: true, status: 200, statusText: 'OK', json: async () => ({}) };
      }),
    );

    await initializeReplication(async () => 'tok', 'guest_hh', 'owner_hh');
    const ok = await triggerManualSync();

    expect(ok).toBe(true);
    expect((sharedDB as any).replicate.from).toHaveBeenCalledTimes(1);
    expect((sharedDB as any).replicate.to).not.toHaveBeenCalled();
  });

  it('completes manual sync with ERROR instead of hanging when a collection fails', async () => {
    process.env.NEXT_PUBLIC_COUCHDB_URL = 'https://couch.example.com';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/_session')) {
          return {
            ok: true,
            status: 200,
            statusText: 'OK',
            json: async () => ({ userCtx: { name: 'alice' } }),
          };
        }
        return { ok: true, status: 200, statusText: 'OK', json: async () => ({}) };
      }),
    );

    (accountsDB as any).replicate.to.mockImplementationOnce(() => {
      const em = (accountsDB as any).__createEmitter();
      queueMicrotask(() => em.emit('error', { status: 500, message: 'Server boom' }));
      return em;
    });

    await initializeReplication(async () => 'tok', 'owner_hh');
    const ok = await triggerManualSync();

    expect(ok).toBe(false);
    expect(syncState$.getValue().isSyncing).toBe(false);
    expect(syncState$.getValue().status).toBe('ERROR');
    expect(syncState$.getValue().error).toContain('accounts');
  });
});
