// Tiny IndexedDB key/value store. Demo mode swaps in a Map so sample data never
// touches the real library.
const memory = new Map();
export const demo = sessionStorage.getItem('demo') === '1';

let dbPromise;
function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('anime-tracker', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbPromise = undefined; reject(req.error); };
  });
  return dbPromise;
}

async function run(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const get = async (key) => demo ? memory.get(key) : run('readonly', (s) => s.get(key));
export const set = async (key, value) => demo ? void memory.set(key, value) : void await run('readwrite', (s) => s.put(value, key));
export const clear = async () => demo ? memory.clear() : void await run('readwrite', (s) => s.clear());
