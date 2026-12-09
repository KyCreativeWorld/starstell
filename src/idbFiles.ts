/**
 * The web app's IndexedDB store ('starstell' / 'files'), shared by the report PDF
 * and the paused-audit checkpoint. Every operation has a time limit: IndexedDB can
 * wait forever (another tab holding the database open during an upgrade, a stuck
 * browser storage process), and a save that never finishes must not freeze the
 * audit. On a timeout the operation rejects and the caller carries on without it.
 */
const DB_NAME = 'starstell';
const STORE = 'files';
const TIMEOUT_MS = 10_000;

function withTimeout<T>(start: (resolve: (v: T) => void, reject: (e: unknown) => void) => void, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`IndexedDB ${what} timed out`)), TIMEOUT_MS);
    start(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

function openDb(): Promise<IDBDatabase> {
  return withTimeout<IDBDatabase>((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error('IndexedDB is unavailable'));
    const req = globalThis.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      const db = req.result;
      // Lets another tab upgrade the database instead of waiting on this one.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
  }, 'open');
}

export async function idbRun<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await withTimeout<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = op(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    }, mode === 'readonly' ? 'read' : 'write');
  } finally {
    db.close();
  }
}
