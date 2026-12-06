(function (global) {
  'use strict';
  const DB_NAME = 'ashour_pos_db', DB_VERSION = 4; // رفعنا الإصدار لـ 4 لتقوية الزبائن
  const STORE_MAIN = 'main', STORE_BACKUP = 'backup', STORE_AUDIT = 'audit', STORE_CLIENTS = 'clients_snap';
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

  // حفظ لحظي فائق السرعة للزبائن فقط (لا يعتمد على Promise الطويل)
  function saveClientsInstant(clients) {
    try {
      const payload = {
        ts: Date.now(),
        clients: Array.isArray(clients) ? clients : []
      };
      // 1) localStorage فوري
      localStorage.setItem(LS_CLIENTS_KEY, JSON.stringify(payload));
      // 2) IndexedDB في الخلفية بدون انتظار
      put(STORE_CLIENTS, 'latest', payload).catch(() => {});
      return true;
    } catch (e) {
      console.error('saveClientsInstant failed', e);
      return false;
    }
  }

  function loadClientsInstant() {
    try {
      const raw = localStorage.getItem(LS_CLIENTS_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data && Array.isArray(data.clients) && data.clients.length) {
          return { ok: true, source: 'clients_instant', clients: data.clients, ts: data.ts };
        }
      }
    } catch (_) {}
    return { ok: false, clients: null };
  }

  const Storage = {
    async save(state) {
      const errors = [];
      let okIDB = false, okLS = false;
      const clonedState = deepClone(state);

      // ① حفظ الزبائن لحظياً أولاً (الأهم)
      if (clonedState && Array.isArray(clonedState.clients)) {
        saveClientsInstant(clonedState.clients);
      }

      // ② IndexedDB
      try {
        await put(STORE_MAIN, 'state', clonedState);
        okIDB = true;
      } catch (e) {
        errors.push('IDB: ' + (e.message || e));
      }

      // ③ localStorage (نسخة احتياطية كاملة)
      try {
        const j = JSON.stringify(clonedState);
        localStorage.setItem(LS_KEY, j);
        okLS = true;
      } catch (e) {
        errors.push('LS: ' + (e.message || e));
        // محاولة حفظ نسخة مصغرة إذا فشل الكامل
        try {
          const mini = {
            clients: clonedState.clients || [],
            products: (clonedState.products || []).slice(0, 50),
            lastUpdated: clonedState.lastUpdated,
            invoiceCounter: clonedState.invoiceCounter
          };
          localStorage.setItem(LS_KEY + '_mini', JSON.stringify(mini));
        } catch (_) {}
      }

      return {
        ok: okIDB || okLS,
        okIndexedDB: okIDB,
        okLocalStorage: okLS,
        errors
      };
    },

    // حفظ فوري مخصص للزبائن فقط (يُستدعى عند إضافة/تعديل زبون)
    async saveClientsOnly(clients) {
      saveClientsInstant(clients);
      // نحدث أيضاً النسخة الرئيسية إن أمكن
      try {
        const current = await this.load();
        if (current.ok && current.state) {
          current.state.clients = deepClone(clients);
          current.state.lastUpdated = Date.now();
          await this.save(current.state);
        }
      } catch (_) {}
      return true;
    },

    async saveBackup(state) {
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
      // 1) حاول IndexedDB أولاً
      try {
        const d = await get(STORE_MAIN, 'state');
        if (d) return { ok: true, source: 'indexeddb', state: d };
      } catch (_) {}

      // 2) localStorage الكامل
      try {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) return { ok: true, source: 'localstorage', state: JSON.parse(raw) };
      } catch (_) {}

      // 3) استعادة الزبائن على الأقل من التخزين اللحظي
      try {
        const inst = loadClientsInstant();
        if (inst.ok) {
          return {
            ok: true,
            source: 'clients_instant_fallback',
            state: {
              clients: inst.clients,
              products: [],
              invoices: [],
              payments: [],
              lastUpdated: inst.ts || Date.now()
            }
          };
        }
      } catch (_) {}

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
      try { await put(STORE_AUDIT, null, entry); } catch (_) {}
    },

    async wipeAll() {
      await clearStore(STORE_MAIN);
      await clearStore(STORE_BACKUP);
      await clearStore(STORE_AUDIT);
      try { await clearStore(STORE_CLIENTS); } catch (_) {}
      localStorage.removeItem(LS_KEY);
      localStorage.removeItem(LS_CLIENTS_KEY);
      localStorage.removeItem(LS_KEY + '_mini');
    },

    // واجهة مساعدة
    saveClientsInstant,
    loadClientsInstant
  };

  global.AshourDB = Storage;
})(window);
