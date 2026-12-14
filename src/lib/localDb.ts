import type { LayoutPreferences, RiseTask } from '../types/rise';

const DB_NAME = 'rise_workspace_db';
const DB_VERSION = 1;
const TASKS_STORE = 'tasks';
const META_STORE = 'meta';

const LEGACY_TASKS_KEY = 'rise_sticky_tasks_v1';
const LEGACY_PREFS_KEY = 'rise_sticky_prefs_v1';
const LEGACY_SEEDED_KEY = 'rise_sticky_seeded_v1';

let dbPromise: Promise<IDBDatabase> | null = null;

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(TASKS_STORE)) {
        db.createObjectStore(TASKS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
  return dbPromise;
}

export async function idbLoadTasks(): Promise<{ tasks: RiseTask[] | null; seeded: boolean }> {
  if (!isIndexedDbAvailable()) {
    return loadFromLocalStorageFallback();
  }
  try {
    const db = await openDatabase();
    const seededMeta = await new Promise<{ key: string; value: boolean } | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(META_STORE, 'readonly');
        const req = tx.objectStore(META_STORE).get('seeded');
        req.onsuccess = () => resolve(req.result as { key: string; value: boolean } | undefined);
        req.onerror = () => reject(req.error);
      }
    );

    const tasks = await new Promise<RiseTask[]>((resolve, reject) => {
      const tx = db.transaction(TASKS_STORE, 'readonly');
      const req = tx.objectStore(TASKS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as RiseTask[]) || []);
      req.onerror = () => reject(req.error);
    });

    if (tasks.length === 0 && !seededMeta?.value) {
      // Check legacy localStorage to migrate seamlessly without losing existing data
      const legacy = loadFromLocalStorageFallback();
      if (legacy.tasks && legacy.tasks.length > 0) {
        await idbSaveTasks(legacy.tasks);
        await idbMarkSeeded();
        return { tasks: legacy.tasks, seeded: true };
      }
      return { tasks: null, seeded: false };
    }

    return { tasks, seeded: Boolean(seededMeta?.value) };
  } catch {
    return loadFromLocalStorageFallback();
  }
}

export async function idbMarkSeeded(): Promise<void> {
  try {
    localStorage.setItem(LEGACY_SEEDED_KEY, 'true');
  } catch {
    // ignore
  }
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).put({ key: 'seeded', value: true });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function idbSaveTasks(tasks: RiseTask[]): Promise<void> {
  // Mirror lightweight backup in localStorage for instant first-paint hydration
  try {
    localStorage.setItem(LEGACY_TASKS_KEY, JSON.stringify(tasks));
    localStorage.setItem(LEGACY_SEEDED_KEY, 'true');
  } catch {
    // ignore quota issues in localStorage
  }

  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([TASKS_STORE, META_STORE], 'readwrite');
      const store = tx.objectStore(TASKS_STORE);
      store.clear();
      for (const task of tasks) {
        store.put(task);
      }
      tx.objectStore(META_STORE).put({ key: 'seeded', value: true });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // localStorage mirror already saved
  }
}

export async function idbLoadPreferences(): Promise<Partial<LayoutPreferences> | null> {
  if (isIndexedDbAvailable()) {
    try {
      const db = await openDatabase();
      const record = await new Promise<{ key: string; value: Partial<LayoutPreferences> } | undefined>(
        (resolve, reject) => {
          const tx = db.transaction(META_STORE, 'readonly');
          const req = tx.objectStore(META_STORE).get('preferences');
          req.onsuccess = () =>
            resolve(req.result as { key: string; value: Partial<LayoutPreferences> } | undefined);
          req.onerror = () => reject(req.error);
        }
      );
      if (record?.value) return record.value;
    } catch {
      // fallback to localStorage
    }
  }
  return loadPreferencesSync();
}

export function loadPreferencesSync(): Partial<LayoutPreferences> | null {
  try {
    const raw = localStorage.getItem(LEGACY_PREFS_KEY);
    if (raw) return JSON.parse(raw) as Partial<LayoutPreferences>;
  } catch {
    // ignore
  }
  return null;
}

export function loadTasksSync(): { tasks: RiseTask[] | null; seeded: boolean } {
  return loadFromLocalStorageFallback();
}

export async function idbSavePreferences(prefs: LayoutPreferences): Promise<void> {
  try {
    localStorage.setItem(LEGACY_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).put({ key: 'preferences', value: prefs });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

function loadFromLocalStorageFallback(): { tasks: RiseTask[] | null; seeded: boolean } {
  try {
    const seeded = localStorage.getItem(LEGACY_SEEDED_KEY) === 'true';
    const raw = localStorage.getItem(LEGACY_TASKS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as RiseTask[];
      if (Array.isArray(parsed)) return { tasks: parsed, seeded: true };
    }
    return { tasks: null, seeded };
  } catch {
    return { tasks: null, seeded: false };
  }
}
