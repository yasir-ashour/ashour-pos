(function (global) {
  'use strict';
  const DB_NAME = 'ashour_pos_db', DB_VERSION = 5; // 5: أرشيف محلي للفواتير لا يُمسح مع الحالة اليومية
  const STORE_MAIN = 'main', STORE_BACKUP = 'backup', STORE_AUDIT = 'audit', STORE_CLIENTS = 'clients_snap', STORE_ARCHIVE = 'archive';
  const LS_KEY = 'ashour_pos_db_v12';
  const LS_CLIENTS_KEY = 'ashour_pos_clients_instant_v1'; // تخزين لحظي مخصص للزبائن
  let _db = null;

  function openDB() {
    return new Promise((resolve, reject) => {
      if (_db) return resolve(_db);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_MAIN)) db.createObjectStore(STORE_MAIN);
        if (!db.objectStoreNames.contains(STORE_BACKUP)) db.createObjectStore(STORE_BACKUP);
        if (!db.objectStoreNames.contains(STORE_AUDIT)) db.createObjectStore(STORE_AUDIT, { autoIncrement: true });
        // تخزين لحظي مخصص للزبائن داخل IndexedDB
        if (!db.objectStoreNames.contains(STORE_CLIENTS)) db.createObjectStore(STORE_CLIENTS);
        if (!db.objectStoreNames.contains(STORE_ARCHIVE)) db.createObjectStore(STORE_ARCHIVE, { keyPath: 'id' });
      };
      req.onsuccess = (ev) => { _db = ev.target.result; _db.onclose = () => { _db = null; }; resolve(_db); };
      req.onerror = (ev) => reject(ev.target.error);
    });
  }

  function put(s, k, v) {
    return openDB().then(db => new Promise((res, rej) => {
      const tx = db.transaction(s, 'readwrite');
      if (s === STORE_AUDIT) tx.objectStore(s).add(v);
      else tx.objectStore(s).put(v, k);
      tx.oncomplete = () => res(true);
      tx.onerror = e => rej(e.target.error);
      tx.onabort = () => rej(tx.error || new Error('أُلغي الحفظ'));
    }));
  }

  function get(s, k) {
    return openDB().then(db => new Promise((res, rej) => {
      const tx = db.transaction(s, 'readonly');
      const r = tx.objectStore(s).get(k);
      r.onsuccess = () => res(r.result);
      r.onerror = e => rej(e.target.error);
    }));
  }
  function del(s, k) {
    return openDB().then(db => new Promise((res, rej) => {
      const tx = db.transaction(s, 'readwrite');
      tx.objectStore(s).delete(k);
      tx.oncomplete = () => res(true);
      tx.onerror = e => rej(e.target.error);
    }));
  }
  function clearStore(s) {
    return openDB().then(db => new Promise((res, rej) => {
      const tx = db.transaction(s, 'readwrite');
      tx.objectStore(s).clear();
      tx.oncomplete = () => res(true);
      tx.onerror = e => rej(e.target.error);
    }));
  }

  const deepClone = (obj) => {
    try { return structuredClone(obj); }
    catch (e) { return JSON.parse(JSON.stringify(obj)); }
  };

  const Storage = {
    async save(state) {
      const errors = [];
      let okIDB = false, okLS = false;
      // حماية: إذا فشلت قراءة البيانات عند التشغيل لا نكتب فوقها حالة فارغة
      if (Storage._readFailed) {
        return { ok: false, okIndexedDB: false, okLocalStorage: false, errors: ['تعذرت قراءة البيانات عند التشغيل، تم منع الحفظ حمايةً لها. أعد تحميل الصفحة.'] };
      }
      try {
        await put(STORE_MAIN, 'state', deepClone(state));
        okIDB = true;
      } catch (e) { errors.push('IDB: ' + (e.message || e)); }

      try {
        // نحفظ بيانات صغيرة فقط في localStorage لتجنب حد 5 ميجابايت
        localStorage.setItem(LS_KEY + '_meta', JSON.stringify({
          lastUpdated: (state && state.lastUpdated) || Date.now(),
          clientsCount: (state && Array.isArray(state.clients)) ? state.clients.length : 0
        }));
        if (okIDB) {
          // تحرير المساحة: حذف النسخ الكاملة القديمة بعد نجاح الحفظ الرئيسي
          localStorage.removeItem(LS_KEY);
          localStorage.removeItem(LS_KEY + '_mini');
          localStorage.removeItem(LS_CLIENTS_KEY);
        }
        okLS = true;
      } catch (e) { errors.push('LS: ' + (e.message || e)); }

      return { ok: okIDB, okIndexedDB: okIDB, okLocalStorage: okLS, errors };
    },

    async saveBackup(state) {
      if (Storage._readFailed) return false; // لا نحفظ نسخة من حالة فارغة إذا فشلت القراءة
      try {
        const now = Date.now();
        await put(STORE_BACKUP, 'backup_' + now, {
          ts: now,
          date: new Date().toISOString(),
          state: deepClone(state)
        });
        // احتفظ بـ 15 نسخة بدلاً من 10
        await this._trimBackups(15);
        return true;
      } catch (_) {
        return false;
      }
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
          for (const rec of toDelete) {
            try { await del(STORE_BACKUP, 'backup_' + rec.ts); } catch (_) {}
          }
        }
      } catch (_) {}
    },

    async load() {
      Storage._readFailed = false;
      let idbProblem = false;
      try {
        const d = await get(STORE_MAIN, 'state');
        if (d && typeof d === 'object' && Array.isArray(d.products)) {
          return { ok: true, source: 'indexeddb', state: d };
        }
        if (d) idbProblem = true; // موجود لكن شكله غير سليم
      } catch (_) { idbProblem = true; }

      // ترحيل: نسخة localStorage القديمة الكاملة إن وُجدت
      try {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) {
          const s = JSON.parse(raw);
          if (s && Array.isArray(s.products)) return { ok: true, source: 'localstorage', state: s };
        }
      } catch (_) {}

      if (idbProblem) {
        Storage._readFailed = true;
        return { ok: false, state: null, readFailed: true };
      }
      return { ok: false, state: null };
    },

    async getStatus() {
      const s = {
        indexedDB: 'غير متاح',
        localStorage: 'غير متاح',
        clientsInstant: 'غير متاح',
        localStorageSize: 0,
        estimate: null
      };
      try {
        await openDB();
        s.indexedDB = 'متاح ✓';
      } catch (_) {
        s.indexedDB = 'غير مدعوم';
      }
      try {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) {
          s.localStorage = 'متاح ✓';
          s.localStorageSize = new Blob([raw]).size;
        }
      } catch (_) {}
      try {
        if (localStorage.getItem(LS_CLIENTS_KEY)) s.clientsInstant = 'متاح ✓ (لحظي)';
      } catch (_) {}
      if (navigator.storage && navigator.storage.estimate) {
        try {
          const e = await navigator.storage.estimate();
          s.estimate = {
            usage: e.usage || 0,
            quota: e.quota || 0,
            percent: e.quota ? Math.round((e.usage / e.quota) * 100) : 0
          };
        } catch (_) {}
      }
      s.ok = s.indexedDB === 'متاح ✓';
      s.mode = 'IndexedDB + Instant Clients';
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

    async addAudit(entry) {
      try {
        await put(STORE_AUDIT, null, entry);
        const db = await openDB();
        await new Promise((resolve) => {
          const tx = db.transaction(STORE_AUDIT, 'readwrite');
          const st = tx.objectStore(STORE_AUDIT);
          const req = st.getAllKeys();
          req.onsuccess = () => {
            const keys = req.result || [];
            if (keys.length > 200) {
              for (let i = 0; i < keys.length - 100; i++) st.delete(keys[i]);
            }
          };
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        });
      } catch (_) {}
    },

    async saveToArchive(store, data) {
      if (!data || data.id == null) return false;
      try {
        const db = await openDB();
        const row = { id: String(store) + ':' + String(data.id), type: store, ts: Date.now(), data: deepClone(data) };
        await new Promise((res, rej) => {
          const tx = db.transaction(STORE_ARCHIVE, 'readwrite');
          tx.objectStore(STORE_ARCHIVE).put(row);
          tx.oncomplete = () => res(true);
          tx.onerror = (e) => rej(e.target.error);
        });
        return true;
      } catch (_) { return false; }
    },

    async loadArchive(type) {
      try {
        const db = await openDB();
        const all = await new Promise((res, rej) => {
          const tx = db.transaction(STORE_ARCHIVE, 'readonly');
          const r = tx.objectStore(STORE_ARCHIVE).getAll();
          r.onsuccess = () => res(r.result || []);
          r.onerror = (e) => rej(e.target.error);
        });
        return (all || []).filter((x) => x && (!type || x.type === type)).map((x) => x.data);
      } catch (_) { return []; }
    },

    async wipeAll() {
      try { await clearStore(STORE_MAIN); } catch (_) {}
      try { await clearStore(STORE_BACKUP); } catch (_) {}
      try { await clearStore(STORE_AUDIT); } catch (_) {}
      try { await clearStore(STORE_CLIENTS); } catch (_) {}
      try { await clearStore(STORE_ARCHIVE); } catch (_) {}
      try {
        const keys = [];
        for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
        keys.forEach((k) => { if (k && k.indexOf('ashour') === 0) localStorage.removeItem(k); });
      } catch (_) {}
      localStorage.removeItem(LS_KEY);
      localStorage.removeItem(LS_KEY + '_meta');
      localStorage.removeItem(LS_KEY + '_mini');
      localStorage.removeItem(LS_CLIENTS_KEY);
      try { if (_db) { _db.close(); _db = null; } } catch (_) {}
      await new Promise((resolve) => {
        try {
          const req = indexedDB.deleteDatabase(DB_NAME);
          req.onsuccess = () => resolve(true);
          req.onerror = () => resolve(false);
          req.onblocked = () => resolve(false);
        } catch (_) { resolve(false); }
      });
    },
  };

  global.AshourDB = Storage;
})(window);
