/* db.js — محرك التخزين (IndexedDB + localStorage) — النسخة النهائية المُصلحة */
(function (global) {
  'use strict';
  const DB_NAME = 'ashour_pos_db', DB_VERSION = 2;
  const STORE_MAIN = 'main', STORE_BACKUP = 'backup', STORE_AUDIT = 'audit';
  const LS_KEY = 'ashour_pos_db_v12'; 
  // تم إزالة LS_BACKUP_KEY لتوفير المساحة ومنع تكرار النسخ في localStorage (حل مشكلة امتلاء الذاكرة)
  let _db = null;

  function openDB() {
    return new Promise((resolve, reject) => {
      if (_db) return resolve(_db);
      if (!('indexedDB' in global)) return reject(new Error('IndexedDB غير مدعوم'));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_MAIN)) db.createObjectStore(STORE_MAIN);
        if (!db.objectStoreNames.contains(STORE_BACKUP)) db.createObjectStore(STORE_BACKUP);
        // إصلاح: سجل التدقيق يحتاج keyPath
        if (!db.objectStoreNames.contains(STORE_AUDIT)) db.createObjectStore(STORE_AUDIT, { keyPath: 'ts' });
      };
      req.onsuccess = (ev) => { _db = ev.target.result; _db.onclose = () => { _db = null; }; resolve(_db); };
      req.onerror = (ev) => reject(ev.target.error);
    });
  }

  function put(s, k, v) { 
    return openDB().then(db => new Promise((res, rej) => { 
      const tx = db.transaction(s, 'readwrite'); 
      // إصلاح: إذا كان سجل التدقيق، لا نمرر مفتاح خارجي (لأنه يحتوي keyPath داخلي)
      if (s === STORE_AUDIT) tx.objectStore(s).put(v); 
      else tx.objectStore(s).put(v, k); 
      tx.oncomplete = () => res(true); 
      tx.onerror = e => rej(e.target.error); 
    })); 
  }

  function get(s, k) { return openDB().then(db => new Promise((res, rej) => { const tx = db.transaction(s, 'readonly'); const r = tx.objectStore(s).get(k); r.onsuccess = () => res(r.result); r.onerror = e => rej(e.target.error); })); }
  function del(s, k) { return openDB().then(db => new Promise((res, rej) => { const tx = db.transaction(s, 'readwrite'); tx.objectStore(s).delete(k); tx.oncomplete = () => res(true); tx.onerror = e => rej(e.target.error); })); }
  function clearStore(s) { return openDB().then(db => new Promise((res, rej) => { const tx = db.transaction(s, 'readwrite'); tx.objectStore(s).clear(); tx.oncomplete = () => res(true); tx.onerror = e => rej(e.target.error); })); }

  // نسخ عميق سريع لتجنب بطء JSON.parse(JSON.stringify)
  const deepClone = (obj) => {
    try { return structuredClone(obj); } catch(e) { return JSON.parse(JSON.stringify(obj)); }
  };

  const Storage = {
    async save(state) {
      const errors = []; let okIDB = false, okLS = false;
      const clonedState = deepClone(state);
      try { await put(STORE_MAIN, 'state', clonedState); okIDB = true; }
      catch (e) { errors.push('IndexedDB: ' + e.message); }
      try { const j = JSON.stringify(clonedState); localStorage.setItem(LS_KEY, j); okLS = true; }
      catch (e) { errors.push('localStorage: ' + e.message); }
      return { ok: okIDB || okLS, okIndexedDB: okIDB, okLocalStorage: okLS, errors };
    },

    async saveBackup(state) {
      try {
        const now = Date.now();
        // إصلاح (نقطة 11): استخدام نفس الـ now للمفتاح والداخل لضمان الحذف الصحيح لاحقاً
        await put(STORE_BACKUP, 'backup_' + now, { ts: now, date: new Date().toISOString(), state: deepClone(state) });
        await this._trimBackups(10); return true;
      } catch (_) { return false; }
    },

    async _trimBackups(maxCount) {
      try {
        const db = await openDB();
        const records = await new Promise((resolve) => {
          const tx = db.transaction(STORE_BACKUP, 'readonly');
          const r = tx.objectStore(STORE_BACKUP).getAll(); // جلب العناصر لقراءة الـ ts منها
          r.onsuccess = () => resolve(r.result || []);
          r.onerror = () => resolve([]);
        });
        // إصلاح: الفرز بالاعتماد على ts رقمياً (وليس أبجدياً)
        records.sort((a, b) => (b.ts || 0) - (a.ts || 0)); 
        if (records.length > maxCount) {
          const toDelete = records.slice(maxCount);
          for (const rec of toDelete) { 
            // إصلاح (نقطة 11): المفتاح الآن يطابق الـ ts الموجود في السجل بدقة
            try { await del(STORE_BACKUP, 'backup_' + rec.ts); } catch (_) {} 
          }
        }
      } catch (_) {}
    },

    async load() {
      try { const d = await get(STORE_MAIN, 'state'); if (d && typeof d === 'object') return { ok: true, source: 'indexeddb', state: d }; } catch (_) {}
      try { const raw = localStorage.getItem(LS_KEY); if (raw) return { ok: true, source: 'localstorage', state: JSON.parse(raw) }; } catch (_) {}
      try {
        const db = await openDB();
        const backups = await new Promise((res) => { const tx = db.transaction(STORE_BACKUP, 'readonly'); const r = tx.objectStore(STORE_BACKUP).getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => res([]); });
        if (backups.length) { backups.sort((a, b) => (b.ts || 0) - (a.ts || 0)); return { ok: true, source: 'backup', state: backups[0].state }; }
      } catch (_) {}
      return { ok: false, state: null };
    },

    async getStatus() {
      const s = { indexedDB: 'غير متاح', localStorage: 'غير متاح', localStorageSize: 0, estimate: null };
      try { await openDB(); s.indexedDB = 'متاح ✓'; } catch (_) { s.indexedDB = 'غير مدعوم'; }
      try { const raw = localStorage.getItem(LS_KEY); if (raw) { s.localStorage = 'متاح ✓'; s.localStorageSize = new Blob([raw]).size; } else s.localStorage = 'متاح (فارغ)'; } catch (_) { s.localStorage = 'ممتلئ أو معطل'; }
      
      if (navigator.storage && navigator.storage.estimate) {
        try { const e = await navigator.storage.estimate(); s.estimate = { usage: e.usage || 0, quota: e.quota || 0, percent: e.quota ? Math.round((e.usage / e.quota) * 100) : 0 }; } catch (_) {}
      }
      
      // ✅ إصلاح (نقطة 10): إرجاع المتغيرات التي تبحث عنها الواجهة لكي لا تظهر رسالة "تعذر قراءة حالة التخزين"
      s.ok = s.indexedDB === 'متاح ✓' || s.localStorage.includes('متاح');
      s.mode = s.indexedDB === 'متاح ✓' ? 'IndexedDB' : 'localStorage';
      
      return s;
    },

    async testCapacity() {
      const start = performance.now();
      const fake = { invoices: [], products: [], clients: [] };
      for (let i = 0; i < 3000; i++) fake.invoices.push({ id: 'T-' + i, ts: Date.now(), clientId: 'c1', total: 1000, items: [] });
      for (let i = 0; i < 400; i++) fake.products.push({ id: String(i), name: 'منتج ' + i, cost: 100, retailPrice: 150, stock: 50 });
      const payload = { test: fake, ts: Date.now() };
      const sizeKB = Math.round(new Blob([JSON.stringify(payload)]).size / 1024);
      let okIDB = false, okLS = false, err = null;
      try { await put(STORE_MAIN, 'cap_test', payload); okIDB = true; await del(STORE_MAIN, 'cap_test'); } catch (e) { err = 'IDB: ' + e.message; }
      try { const k = '__cap_test__'; localStorage.setItem(k, JSON.stringify(payload)); localStorage.removeItem(k); okLS = true; } catch (e) { err = (err || '') + ' LS: ' + e.message; }
      
      // ✅ إصلاح: إرجاع ms و sizeKB بدلاً من writeMs و readMs لكي تعرضها الواجهة بشكل صحيح
      return { ok: okIDB || okLS, okIDB, okLS, sizeKB, ms: Math.round(performance.now() - start), error: err };
    },

    async addAudit(entry) { try { await put(STORE_AUDIT, entry.ts || Date.now(), entry); } catch (_) {} },

    async wipeAll() {
      try { await clearStore(STORE_MAIN); } catch (_) {}
      try { await clearStore(STORE_BACKUP); } catch (_) {}
      try { await clearStore(STORE_AUDIT); } catch (_) {}
      try { localStorage.removeItem(LS_KEY); } catch (_) {}
    }
  };
  
  global.AshourDB = Storage;
})(window);
