/**
 * One-time move of data that builds before the rename saved under the old storage name, so settings,
 * servers, the library and watch progress survive the update. The old copies are deleted afterwards.
 * shortcut: only needed until every install has started once on a renamed build, delete in mid 2027.
 */
import { createStore, keys, setMany } from 'idb-keyval';

const OLD = 'janala';
const NEW = 'streamghor';

// localStorage / sessionStorage: synchronous, done on import (before settings are read)
for (const area of [() => localStorage, () => sessionStorage]) {
  try {
    const s = area();
    for (const k of Object.keys(s)) {
      if (!k.startsWith(OLD + ':')) continue;
      const nk = NEW + k.slice(OLD.length);
      if (s.getItem(nk) === null) s.setItem(nk, s.getItem(k) ?? '');
      s.removeItem(k);
    }
  } catch {
    /* no storage (private mode, very old TV) */
  }
}

/** IndexedDB: the library. db.ts waits for this before its first read or write. */
export const migrated: Promise<void> = (async () => {
  try {
    if (localStorage.getItem(NEW + ':idb-moved') === '1') return;
    const rows = await readOld();
    if (rows.length) {
      const fresh = createStore(NEW, 'kv');
      const have = new Set(await keys(fresh));
      await setMany(rows.filter(([k]) => !have.has(k)), fresh); // never overwrite newer data
    }
    localStorage.setItem(NEW + ':idb-moved', '1');
  } catch {
    /* no IndexedDB here: nothing to move */
  }
})();

/** All rows of the old database, which is then closed and deleted. A missing one is not created. */
function readOld(): Promise<[IDBValidKey, unknown][]> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OLD);
    req.onupgradeneeded = () => req.transaction?.abort(); // it did not exist: don't create it
    req.onerror = () => resolve([]); // includes the abort above
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) {
        db.close();
        indexedDB.deleteDatabase(OLD);
        return resolve([]);
      }
      const store = db.transaction('kv', 'readonly').objectStore('kv');
      const ks = store.getAllKeys();
      const vs = store.getAll();
      vs.onsuccess = () => {
        db.close(); // closed first, so the delete below is not blocked
        indexedDB.deleteDatabase(OLD);
        resolve((ks.result as IDBValidKey[]).map((k, i) => [k, vs.result[i]]));
      };
      vs.onerror = () => {
        db.close();
        reject(vs.error);
      };
    };
  });
}
