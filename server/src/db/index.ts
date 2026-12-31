import { LocalJsonStore } from './localJsonStore.js';
import { PostgresStore } from './postgresStore.js';
import { DataStore } from './types.js';

let activeStore: DataStore | null = null;
let initPromise: Promise<DataStore> | null = null;

function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

export async function initDataStore(): Promise<DataStore> {
  if (activeStore) return activeStore;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const isProd = isProductionRuntime();
    const dbUrl = (process.env.DATABASE_URL || '').trim();

    if (!dbUrl) {
      if (isProd) {
        throw new Error('DATABASE_URL is required in production (JSON fallback is disabled).');
      }
      activeStore = new LocalJsonStore();
      return activeStore;
    }

    try {
      const pgStore = new PostgresStore(dbUrl);
      await pgStore.init();
      activeStore = pgStore;
      console.log('[ASCEND db] Connected to PostgreSQL and verified schema.');
      return activeStore;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      if (isProd) {
        throw new Error(`PostgreSQL is unavailable in production (${reason}).`);
      }
      console.warn(
        `[ASCEND db] PostgreSQL unavailable (${reason}). Falling back to local JSON dev store (server/.data/ascend-dev.json).`
      );
      activeStore = new LocalJsonStore();
      return activeStore;
    }
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
}

export function getDataStore(): DataStore {
  if (!activeStore) {
    if (isProductionRuntime()) {
      throw new Error('Database is not initialized.');
    }
    activeStore = new LocalJsonStore();
  }
  return activeStore;
}

export * from './types.js';
