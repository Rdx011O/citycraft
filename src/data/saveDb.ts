import { validateSaveData, type CitySaveData, type SaveSlotSummary } from './saveFormat';

const DB_NAME = 'citycraft_saves';
const DB_VERSION = 1;
const STORE_NAME = 'slots';
export const AUTOSAVE_SLOT = 'autosave';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'name' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveCitySlot(slotName: string, data: CitySaveData): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put({ ...data, name: slotName, savedAt: Date.now() });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save city'));
    };
  });
}

export async function loadCitySlot(
  slotName: string,
): Promise<{ ok: true; data: CitySaveData } | { ok: false; error: string }> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(slotName);
    req.onsuccess = () => {
      db.close();
      if (!req.result) {
        resolve({ ok: false, error: `Save slot "${slotName}" not found.` });
        return;
      }
      resolve(validateSaveData(req.result));
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('Failed to load city'));
    };
  });
}

export async function listSaveSlots(): Promise<SaveSlotSummary[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      db.close();
      const rows = (req.result as Partial<CitySaveData>[]) ?? [];
      const summaries: SaveSlotSummary[] = rows
        .map((r) => ({
          name: String(r.name ?? 'unnamed'),
          version: Number(r.version ?? 0),
          savedAt: Number(r.savedAt ?? 0),
          seed: Number(r.seed ?? 0),
          day: Number(r.economy?.day ?? 1),
          population: Number(r.population ?? 0),
          money: Number(r.economy?.money ?? 0),
        }))
        .sort((a, b) => b.savedAt - a.savedAt);
      resolve(summaries);
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('Failed to list save slots'));
    };
  });
}

export async function deleteCitySlot(slotName: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(slotName);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to delete save slot'));
    };
  });
}
