// Keep image data in IndexedDB, not localStorage. No external dependencies.
const DB_NAME = 'style-studio-v2';
let database;
function openDatabase() {
  if (database) return database;
  database = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('works', {keyPath: 'id'});
      db.createObjectStore('summaries', {keyPath: 'id'});
      db.createObjectStore('session');
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); database = null; };
      resolve(request.result);
    };
    request.onerror = () => { database = null; reject(request.error); };
    request.onblocked = () => reject(Error('请关闭其他旧版页面后重试'));
  });
  return database;
}
async function transaction(stores, mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    try { result = operation(tx); } catch (error) { tx.abort(); reject(error); return; }
    tx.oncomplete = () => resolve(typeof result === 'function' ? result() : result);
    tx.onerror = () => reject(tx.error || Error('本地保存失败'));
    tx.onabort = () => reject(tx.error || Error('本地保存已中断'));
  });
}
export function loadSession() {
  return transaction(['session', 'summaries', 'works'], 'readonly', tx => {
    const library = tx.objectStore('session').get('library');
    const works = tx.objectStore('works').getAll();
    const session = tx.objectStore('session').get('current');
    const history = tx.objectStore('summaries').getAll();
    return () => ({session: session.result, library: library.result, works: works.result, history: history.result.sort((a, b) => b.createdAt.localeCompare(a.createdAt))});
  });
}
export function saveSession(session, library) {
  return transaction(['session'], 'readwrite', tx => { tx.objectStore('session').put(session, 'current'); if (library) tx.objectStore('session').put(library, 'library'); });
}
export function loadWork(id) {
  return transaction(['works'], 'readonly', tx => {
    const request = tx.objectStore('works').get(id);
    return () => request.result;
  });
}
export function saveWork(work, summary, session, library) {
  // A result and its history entry are committed together.
  return transaction(['works', 'summaries', 'session'], 'readwrite', tx => {
    tx.objectStore('works').put(work);
    tx.objectStore('summaries').put(summary);
    tx.objectStore('session').put(session, 'current');
    if (library) tx.objectStore('session').put(library, 'library');
  });
}
