
(function (global) {
  'use strict';
  const DB_NAME = 'ashour_pos_db', DB_VERSION = 6; // 6: فصل السلة (STORE_CART) + طابور المزامنة (STORE_SYNC_QUEUE)
  const STORE_MAIN = 'main', STORE_BACKUP = 'backup', STORE_AUDIT = 'audit', STORE_CLIENTS = 'clients_snap', STORE_ARCHIVE = 'archive';
  const STORE_CART = 'cart_state', STORE_SYNC_QUEUE = 'sync_queue';

  // 2.12 ضغط LZ-String خفيف ومحلي بالكامل (بدون إنترنت)
  const LZString = (function () {
    const f = String.fromCharCode;
    function _compress(uncompressed, bitsPerChar, getCharFromInt) {
      if (uncompressed == null) return '';
      let i, value, context_dictionary = {}, context_dictionaryToCreate = {}, context_c = '', context_wc = '', context_w = '',
        context_enlargeIn = 2, context_dictSize = 3, context_numBits = 2, context_data = [], context_data_val = 0, context_data_position = 0;
      for (let ii = 0; ii < uncompressed.length; ii += 1) {
        context_c = uncompressed.charAt(ii);
        if (!Object.prototype.hasOwnProperty.call(context_dictionary, context_c)) {
          context_dictionary[context_c] = context_dictSize++;
          context_dictionaryToCreate[context_c] = true;
        }
        context_wc = context_w + context_c;
        if (Object.prototype.hasOwnProperty.call(context_dictionary, context_wc)) {
          context_w = context_wc;
        } else {
          if (Object.prototype.hasOwnProperty.call(context_dictionaryToCreate, context_w)) {
            if (context_w.charCodeAt(0) < 256) {
              for (i = 0; i < context_numBits; i++) { context_data_val = (context_data_val << 1); if (context_data_position == bitsPerChar - 1) { context_data_position = 0; context_data.push(getCharFromInt(context_data_val)); context_data_val = 0; } else { context_data_position++; } }
              value = context_w.charCodeAt(0);
              for (i = 0; i < 8; i++) { context_data_val = (context_data_val << 1) | (value & 1); if (context_data_position == bitsPerChar - 1) { context_data_position = 0; context_data.push(getCharFromInt(context_data_val)); context_data_val = 0; } else { context_data_position++; } value = value >> 1; }
            } else {
              value = 1;
              for (i = 0; i < context_numBits; i++) { context_data_val = (context_data_val << 1) | value; if (context_data_position == bitsPerChar - 1) { context_data_position = 0; context_data.push(getCharFromInt(context_data_val)); context_data_val = 0; } else { context_data_position++; } value = 0; }
              value = context_w.charCodeAt(0);
              for (i = 0; i < 16; i++) { context_data_val = (context_data_val << 1) | (value & 1); if (context_data_position == bitsPerChar - 1) { context_data_position = 0; context_data.push(getCharFromInt(context_data_val)); context_data_val = 0; } else { context_data_position++; } value = value >> 1; }
            }
            context_enlargeIn--; if (context_enlargeIn == 0) { context_enlargeIn = Math.pow(2, context_numBits); context_numBits++; }
            delete context_dictionaryToCreate[context_w];
          } else {
            value = context_dictionary[context_w];
            for (i = 0; i < context_numBits; i++) { context_data_val = (context_data_val << 1) | (value & 1); if (context_data_position == bitsPerChar - 1) { context_data_position = 0; context_data.push(getCharFromInt(context_data_val)); context_data_val = 0; } else { context_data_position++; } value = value >> 1; }
          }
          context_enlargeIn--; if (context_enlargeIn == 0) { context_enlargeIn = Math.pow(2, context_numBits); context_numBits++; }
          context_dictionary[context_wc] = context_dictSize++;
          context_w = String(context_c);
        }
      }
      if (context_w !== '') {
        if (Object.prototype.hasOwnProperty.call(context_dictionaryToCreate, context_w)) {
          if (context_w.charCodeAt(0) < 256) {
            for (i = 0; i < context_numBits; i++) { context_data_val = (context_data_val << 1); if (context_data_position == bitsPerChar - 1) { context_data_position = 0; context_data.push(getCharFromInt(context_data_val)); context_data_val = 0; } else { context_data_position++; } }
            value = context_w.charCodeAt(0);
            for (i = 0; i < 8; i++) { context_data_val = (context_data_val << 1) | (value & 1); if (context_data_position == bitsPerChar - 1) { context_data_position = 0; context_data.push(getCharFromInt(context_data_val)); context_data_val = 0; } else { context_data_position++; } value = value >> 1; }
          } else {
            value = 1;
            for (i = 0; i < context_numBits; i++) { context_data_val = (context_data_val << 1) | value; if (context_data_position == bitsPerChar - 1) { context_data_position = 0; context_data.push(getCharFromInt(context_data_val)); context_data_val = 0; } else { context_data_position++; } value = 0; }
            value = context_w.charCodeAt(0);
            for (i = 0; i < 16; i++) { context_data_val = (context_data_val << 1) | (value & 1); if (context_data_position == bitsPerChar - 1) { context_data_position = 0; context_data.push(getCharFromInt(context_data_val)); context_data_val = 0; } else { context_data_position++; } value = value >> 1; }
          }
          context_enlargeIn--; if (context_enlargeIn == 0) { context_enlargeIn = Math.pow(2, context_numBits); context_numBits++; }
          delete context_dictionaryToCreate[context_w];
        } else {
          value = context_dictionary[context_w];
          for (i = 0; i < context_numBits; i++) { context_data_val = (context_data_val << 1) | (value & 1); if (context_data_position == bitsPerChar - 1) { context_data_position = 0; context_data.push(getCharFromInt(context_data_val)); context_data_val = 0; } else { context_data_position++; } value = value >> 1; }
        }
        context_enlargeIn--; if (context_enlargeIn == 0) { context_enlargeIn = Math.pow(2, context_numBits); context_numBits++; }
      }
      value = 2;
      for (i = 0; i < context_numBits; i++) { context_data_val = (context_data_val << 1) | (value & 1); if (context_data_position == bitsPerChar - 1) { context_data_position = 0; context_data.push(getCharFromInt(context_data_val)); context_data_val = 0; } else { context_data_position++; } value = value >> 1; }
      while (true) { context_data_val = (context_data_val << 1); if (context_data_position == bitsPerChar - 1) { context_data.push(getCharFromInt(context_data_val)); break; } else context_data_position++; }
      return context_data.join('');
    }
    function _decompress(length, resetValue, getNextValue) {
      let dictionary = [], next, enlargeIn = 4, dictSize = 4, numBits = 3, entry = '', result = [], i, w, bits, resb, maxpower, power, c,
        data = { val: getNextValue(0), position: resetValue, index: 1 };
      for (i = 0; i < 3; i += 1) dictionary[i] = i;
      bits = 0; maxpower = Math.pow(2, 2); power = 1;
      while (power != maxpower) { resb = data.val & data.position; data.position >>= 1; if (data.position == 0) { data.position = resetValue; data.val = getNextValue(data.index++); } bits |= (resb > 0 ? 1 : 0) * power; power <<= 1; }
      switch (next = bits) {
        case 0: bits = 0; maxpower = Math.pow(2, 8); power = 1; while (power != maxpower) { resb = data.val & data.position; data.position >>= 1; if (data.position == 0) { data.position = resetValue; data.val = getNextValue(data.index++); } bits |= (resb > 0 ? 1 : 0) * power; power <<= 1; } c = f(bits); break;
        case 1: bits = 0; maxpower = Math.pow(2, 16); power = 1; while (power != maxpower) { resb = data.val & data.position; data.position >>= 1; if (data.position == 0) { data.position = resetValue; data.val = getNextValue(data.index++); } bits |= (resb > 0 ? 1 : 0) * power; power <<= 1; } c = f(bits); break;
        case 2: return '';
      }
      dictionary[3] = c; w = c; result.push(c);
      while (true) {
        if (data.index > length) return '';
        bits = 0; maxpower = Math.pow(2, numBits); power = 1;
        while (power != maxpower) { resb = data.val & data.position; data.position >>= 1; if (data.position == 0) { data.position = resetValue; data.val = getNextValue(data.index++); } bits |= (resb > 0 ? 1 : 0) * power; power <<= 1; }
        switch (c = bits) {
          case 0: bits = 0; maxpower = Math.pow(2, 8); power = 1; while (power != maxpower) { resb = data.val & data.position; data.position >>= 1; if (data.position == 0) { data.position = resetValue; data.val = getNextValue(data.index++); } bits |= (resb > 0 ? 1 : 0) * power; power <<= 1; } dictionary[dictSize++] = f(bits); c = dictSize - 1; enlargeIn--; break;
          case 1: bits = 0; maxpower = Math.pow(2, 16); power = 1; while (power != maxpower) { resb = data.val & data.position; data.position >>= 1; if (data.position == 0) { data.position = resetValue; data.val = getNextValue(data.index++); } bits |= (resb > 0 ? 1 : 0) * power; power <<= 1; } dictionary[dictSize++] = f(bits); c = dictSize - 1; enlargeIn--; break;
          case 2: return result.join('');
        }
        if (enlargeIn == 0) { enlargeIn = Math.pow(2, numBits); numBits++; }
        if (dictionary[c]) entry = dictionary[c];
        else if (c === dictSize) entry = w + w.charAt(0);
        else return null;
        result.push(entry);
        dictionary[dictSize++] = w + entry.charAt(0);
        enlargeIn--;
        w = entry;
        if (enlargeIn == 0) { enlargeIn = Math.pow(2, numBits); numBits++; }
      }
    }
    return {
      compressToUTF16(input) { return input == null ? '' : _compress(input, 15, (a) => f(a + 32)) + ' '; },
      decompressFromUTF16(compressed) {
        if (compressed == null || compressed === '') return null;
        return _decompress(compressed.length, 16384, (i) => compressed.charCodeAt(i) - 32);
      }
    };
  })();
  global.LZString = LZString;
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
        if (!db.objectStoreNames.contains(STORE_CART)) db.createObjectStore(STORE_CART);
        if (!db.objectStoreNames.contains(STORE_SYNC_QUEUE)) db.createObjectStore(STORE_SYNC_QUEUE, { keyPath: 'key' });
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

    async listBackups() {
      try {
        const db = await openDB();
        const records = await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_BACKUP, 'readonly');
          const req = tx.objectStore(STORE_BACKUP).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        });
        return records.sort((a,b)=>(b.ts||0)-(a.ts||0)).map(r => ({
          ts:Number(r.ts)||0, date:r.date||'',
          products:Array.isArray(r.state && r.state.products)?r.state.products.length:0,
          invoices:Array.isArray(r.state && r.state.invoices)?r.state.invoices.length:0,
          clients:Array.isArray(r.state && r.state.clients)?r.state.clients.length:0
        }));
      } catch (_) { return []; }
    },
    async getBackup(ts) {
      try { return await get(STORE_BACKUP, 'backup_' + Number(ts)); } catch (_) { return null; }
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
          s.localStorage = 'متاح ✓ (نسخة احتياطية)';
          s.localStorageSize = new Blob([raw]).size;
        } else if (s.indexedDB === 'متاح ✓') {
          // The full state is intentionally kept in IndexedDB; legacy localStorage copies are evicted after save.
          s.localStorage = 'غير مستخدم حالياً (البيانات الأساسية في IndexedDB)';
        }
      } catch (_) {}
      try {
        const legacyClients = localStorage.getItem(LS_CLIENTS_KEY);
        s.clientsInstant = legacyClients
          ? 'متاح ✓ (نسخة قديمة)'
          : (s.indexedDB === 'متاح ✓' ? 'مدمج ضمن تخزين IndexedDB الأساسي' : 'غير متاح');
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

    // 2.17 حفظ وتحميل السلة في STORE_CART منفصل (~2ms)
    async saveCart(cartPayload) {
      if (Storage._readFailed) return { ok: false };
      try {
        await put(STORE_CART, 'current', deepClone(cartPayload));
        return { ok: true };
      } catch (e) { return { ok: false, error: e && e.message }; }
    },
    async loadCart() {
      try { return (await get(STORE_CART, 'current')) || null; }
      catch (_) { return null; }
    },

    // 2.7 طابور المزامنة المستمر في IndexedDB مع ضغط LZString
    async enqueueSync(op) {
      if (!op || !op.key) return false;
      try {
        const db = await openDB();
        const rawJson = JSON.stringify(op.payload || {});
        const stored = {
          key: String(op.key),
          col: String(op.col || ''),
          itemId: String(op.itemId || ''),
          action: op.action || 'upsert',
          priority: Number(op.priority) || 3,
          ts: Number(op.ts) || Date.now(),
          lz: LZString.compressToUTF16(rawJson)
        };
        await new Promise((res, rej) => {
          const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
          tx.objectStore(STORE_SYNC_QUEUE).put(stored);
          tx.oncomplete = () => res(true);
          tx.onerror = e => rej(e.target.error);
        });
        return true;
      } catch (_) { return false; }
    },
    async getSyncQueue() {
      try {
        const db = await openDB();
        const rows = await new Promise((res, rej) => {
          const tx = db.transaction(STORE_SYNC_QUEUE, 'readonly');
          const r = tx.objectStore(STORE_SYNC_QUEUE).getAll();
          r.onsuccess = () => res(r.result || []);
          r.onerror = e => rej(e.target.error);
        });
        return (rows || []).map((r) => {
          let payload = {};
          try { payload = JSON.parse(LZString.decompressFromUTF16(r.lz) || '{}'); } catch (_) {}
          return { key: r.key, col: r.col, itemId: r.itemId, action: r.action, priority: r.priority, ts: r.ts, payload };
        }).sort((a, b) => (a.priority - b.priority) || (a.ts - b.ts));
      } catch (_) { return []; }
    },
    // واجهة دقيقة لعمليات الحماية: تميّز بين الطابور الفارغ وفشل قراءته.
    async getSyncQueueStatus() {
      try {
        const db = await openDB();
        const rows = await new Promise((res, rej) => {
          const tx = db.transaction(STORE_SYNC_QUEUE, 'readonly');
          const r = tx.objectStore(STORE_SYNC_QUEUE).getAll();
          r.onsuccess = () => res(r.result || []);
          r.onerror = e => rej(e.target.error);
          tx.onerror = e => rej(e.target.error || new Error('تعذرت قراءة طابور المزامنة'));
          tx.onabort = () => rej(tx.error || new Error('أُلغيت قراءة طابور المزامنة'));
        });
        const queue = (rows || []).map((r) => {
          let payload = {};
          try { payload = JSON.parse(LZString.decompressFromUTF16(r.lz) || '{}'); } catch (_) {}
          return { key: r.key, col: r.col, itemId: r.itemId, action: r.action, priority: r.priority, ts: r.ts, payload };
        }).sort((a, b) => (a.priority - b.priority) || (a.ts - b.ts));
        return { ok: true, queue };
      } catch (error) {
        return { ok: false, error: error && error.message ? error.message : String(error), queue: null };
      }
    },
    async removeSyncOps(keys) {
      if (!Array.isArray(keys) || !keys.length) return true;
      try {
        const db = await openDB();
        await new Promise((res, rej) => {
          const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
          const st = tx.objectStore(STORE_SYNC_QUEUE);
          keys.forEach((k) => st.delete(String(k)));
          tx.oncomplete = () => res(true);
          tx.onerror = e => rej(e.target.error);
        });
        return true;
      } catch (_) { return false; }
    },
    async clearSyncQueue() {
      try { await clearStore(STORE_SYNC_QUEUE); return true; } catch (_) { return false; }
    },

    async wipeAll() {
      try { await clearStore(STORE_MAIN); } catch (_) {}
      try { await clearStore(STORE_BACKUP); } catch (_) {}
      try { await clearStore(STORE_AUDIT); } catch (_) {}
      try { await clearStore(STORE_CLIENTS); } catch (_) {}
      try { await clearStore(STORE_ARCHIVE); } catch (_) {}
      try { await clearStore(STORE_CART); } catch (_) {}
      try { await clearStore(STORE_SYNC_QUEUE); } catch (_) {}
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
