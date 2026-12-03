(function (global) {
  'use strict';
  const DB_NAME = 'ashour_pos_db', DB_VERSION = 3; // رفعنا الإصدار لـ 3
  const STORE_MAIN = 'main', STORE_BACKUP = 'backup', STORE_AUDIT = 'audit';
  const LS_KEY = 'ashour_pos_db_v12'; 
  let _db = null;

  function openDB() {
    return new Promise((resolve, reject) => {
      if (_db) return resolve(_db);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_MAIN)) db.createObjectStore(STORE_MAIN);
        if (!db.objectStoreNames.contains(STORE_BACKUP)) db.createObjectStore(STORE_BACKUP);
        // ✅ إصلاح: سجل التدقيق بـ autoIncrement لمنع تصادم الميلي ثانية
        if (!db.objectStoreNames.contains(STORE_AUDIT)) db.createObjectStore(STORE_AUDIT, { autoIncrement: true });
      };
      req.onsuccess = (ev) => { _db = ev.target.result; _db.onclose = () => { _db = null; }; resolve(_db); };
      req.onerror = (ev) => reject(ev.target.error);
    });
  }

  function put(s, k, v) { 
    return openDB().then(db => new Promise((res, rej) => { 
      const tx = db.transaction(s, 'readwrite'); 
      if (s === STORE_AUDIT) tx.objectStore(s).add(v); // add بدلاً من put للـ autoIncrement
      else tx.objectStore(s).put(v, k); 
      tx.oncomplete = () => res(true); 
      tx.onerror = e => rej(e.target.error); 
    })); 
  }

  function get(s, k) { return openDB().then(db => new Promise((res, rej) => { const tx = db.transaction(s, 'readonly'); const r = tx.objectStore(s).get(k); r.onsuccess = () => res(r.result); r.onerror = e => rej(e.target.error); })); }
  function del(s, k) { return openDB().then(db => new Promise((res, rej) => { const tx = db.transaction(s, 'readwrite'); tx.objectStore(s).delete(k); tx.oncomplete = () => res(true); tx.onerror = e => rej(e.target.error); })); }
  function clearStore(s) { return openDB().then(db => new Promise((res, rej) => { const tx = db.transaction(s, 'readwrite'); tx.objectStore(s).clear(); tx.oncomplete = () => res(true); tx.onerror = e => rej(e.target.error); })); }

  const deepClone = (obj) => { try { return structuredClone(obj); } catch(e) { return JSON.parse(JSON.stringify(obj)); } };

  const Storage = {
    async save(state) {
      const errors = []; let okIDB = false, okLS = false;
      const clonedState = deepClone(state);
      try { await put(STORE_MAIN, 'state', clonedState); okIDB = true; } catch (e) { errors.push(e.message); }
      try { const j = JSON.stringify(clonedState); localStorage.setItem(LS_KEY, j); okLS = true; } catch (e) { errors.push(e.message); }
      return { ok: okIDB || okLS, okIndexedDB: okIDB, okLocalStorage: okLS, errors };
    },
    async saveBackup(state) {
      try {
        const now = Date.now();
        await put(STORE_BACKUP, 'backup_' + now, { ts: now, date: new Date().toISOString(), state: deepClone(state) });
        await this._trimBackups(10); return true;
      } catch (_) { return false; }
    },
    async _trimBackups(maxCount) {
      try {
        const db = await openDB();
        const records = await new Promise((resolve) => {
          const tx = db.transaction(STORE_BACKUP, 'readonly');
          const r = tx.objectStore(STORE_BACKUP).getAll();
          r.onsuccess = () => resolve(r.result || []);
        });
        records.sort((a, b) => (b.ts || 0) - (a.ts || 0)); 
        if (records.length > maxCount) {
          const toDelete = records.slice(maxCount);
          for (const rec of toDelete) { try { await del(STORE_BACKUP, 'backup_' + rec.ts); } catch (_) {} }
        }
      } catch (_) {}
    },
    async load() {
      try { const d = await get(STORE_MAIN, 'state'); if (d) return { ok: true, source: 'indexeddb', state: d }; } catch (_) {}
      try { const raw = localStorage.getItem(LS_KEY); if (raw) return { ok: true, source: 'localstorage', state: JSON.parse(raw) }; } catch (_) {}
      return { ok: false, state: null };
    },
    async getStatus() {
      const s = { indexedDB: 'غير متاح', localStorage: 'غير متاح', localStorageSize: 0, estimate: null };
      try { await openDB(); s.indexedDB = 'متاح ✓'; } catch (_) { s.indexedDB = 'غير مدعوم'; }
      try { const raw = localStorage.getItem(LS_KEY); if (raw) { s.localStorage = 'متاح ✓'; s.localStorageSize = new Blob([raw]).size; } } catch (_) {}
      if (navigator.storage && navigator.storage.estimate) {
        try { const e = await navigator.storage.estimate(); s.estimate = { usage: e.usage || 0, quota: e.quota || 0, percent: e.quota ? Math.round((e.usage / e.quota) * 100) : 0 }; } catch (_) {}
      }
      s.ok = s.indexedDB === 'متاح ✓'; s.mode = 'IndexedDB';
      return s;
    },
    async testCapacity() {
      const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const payload = 'x'.repeat(100 * 1024);
      const sizeKB = Math.round(payload.length / 1024);
      try {
        await put(STORE_MAIN, '__capacity_probe', { ts: Date.now(), payload });
        await del(STORE_MAIN, '__capacity_probe');
        const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
        return { ok: true, sizeKB, ms };
      } catch (e) {
        const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
        return { ok: false, sizeKB, ms, error: e && e.message ? e.message : String(e) };
      }
    },
    async addAudit(entry) { try { await put(STORE_AUDIT, null, entry); } catch (_) {} },
    async wipeAll() {
      await clearStore(STORE_MAIN); await clearStore(STORE_BACKUP); await clearStore(STORE_AUDIT);
      localStorage.removeItem(LS_KEY);
    }
  };
  global.AshourDB = Storage;
})(window);
