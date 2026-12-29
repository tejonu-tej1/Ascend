import { LocalJsonStore } from './localJsonStore.js';
import { PostgresStore } from './postgresStore.js';
import { DataStore } from './types.js';

let activeStore: DataStore | null = null;

export async function initDataStore(): Promise<DataStore> {
  if (activeStore) return activeStore;

  const dbUrl = (process.env.DATABASE_URL || '').trim();
  if (dbUrl) {
    try {
      const pgStore = new PostgresStore(dbUrl);
      await pgStore.init();
      activeStore = pgStore;
      console.log('[ASCEND db] Connected to PostgreSQL and verified schema.');
      return activeStore;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.warn(
        `[ASCEND db] PostgreSQL unavailable (${reason}). Falling back to local JSON dev store (server/.data/ascend-dev.json).`
      );
    }
  }

  activeStore = new LocalJsonStore();
  return activeStore;
}

export function getDataStore(): DataStore {
  if (!activeStore) {
    activeStore = new LocalJsonStore();
  }
  return activeStore;
}

export * from './types.js';
