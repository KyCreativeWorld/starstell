/**
 * Web version of checkpointStore: the paused audit is kept in IndexedDB (it can
 * be several MB, too big for localStorage), in the same database as the report PDF.
 */
const DB_NAME = 'starstell';
const STORE = 'files';
const KEY = 'audit.checkpoint';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = op(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function readCheckpoint(): Promise<unknown> {
  try {
    return (await run<unknown>('readonly', (s) => s.get(KEY))) ?? null;
  } catch {
    return null;
  }
}

/** Throws if it couldn't be saved. */
export async function writeCheckpoint(value: unknown): Promise<void> {
  await run('readwrite', (s) => s.put(value, KEY));
}

export async function deleteCheckpoint(): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete(KEY));
  } catch {
    // ignore
  }
}
