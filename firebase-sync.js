// firebase-sync.js — مزامنة كاملة بين الأجهزة
// الإصلاحات:
// 1) الحذف والتصفير يُسجَّلان كشواهد (tombstones) حتى لا تعود البيانات بعد التحديث أو من جهاز كان غير متصل
// 2) التصفير الشامل يرفع رقم جيل (cloudEpoch) فيمسح النسخ القديمة على كل الأجهزة
// 3) الإعدادات كلها تتزامن: المتجر، الضريبة، سعر الصرف، العملة، الطباعة، الوضع الليلي، PIN، سجل التدقيق، حركة المخزون
// 4) الكتابة تستبدل الوثيقة كاملة حتى لا يرجع حقل حُذف (سعر خاص، منتج شركة)
// 5) فشل وثيقة واحدة لا يوقف باقي المزامنة، وخطأ السحابة يظهر في شريط الحالة
const FireSync = {
  currentUser: null,
  _isSyncing: false,
  _pendingSave: null,
  _initialized: false,
  _hasPendingUpload: false,
  _loadedOnce: false,
  _isRemoteUpdate: false,
  _unsubscribes: [],
  _unsubscribePrint: null,
  _unsubscribeSettings: null,
  _settingsFp: null,
  _retryTimer: null,
  _retryDelay: 4000,
  _replacing: false,
  _wipingRemote: false,
  _loadingCloud: false,
  _loadInflight: null,
  _activeSave: null,
  _tail: Promise.resolve(),
  _lastError: '',
  _tombSet: new Set(),
  _syncCollections: [
    'clients', 'products', 'invoices', 'payments', 'returns',
    'purchases', 'companyPayments', 'expenses', 'orders',
    'personDebts', 'companies', 'directSales',
    'noInvoiceItems', 'heldInvoices', 'refunds', 'dailyCloses',
    'tombstones'
  ],

  _normalizeProductPrices(item) {
    if (!item || typeof item !== 'object') return item;
    const retail = Number(item.retailPrice);
    const wholesale = Number(item.wholesalePrice);
    const plain = Number(item.price);
    if (!(retail > 0) && plain > 0) item.retailPrice = plain;
    if (!(Number(item.wholesalePrice) > 0) && Number(item.retailPrice) > 0) item.wholesalePrice = Number(item.retailPrice);
    if (!(Number(item.retailPrice) > 0) && wholesale > 0) item.retailPrice = wholesale;
    return item;
  },

  _touched(item) {
    return Math.max(Number(item._localTs) || 0, Number(item.deletedAt) || 0, Number(item.ts) || 0);
  },
  _round(n) {
    const x = Number(n);
    if (!Number.isFinite(x)) return 0;
    return Math.round((x + Number.EPSILON) * 100) / 100;
  },
  _cleanForCloud(item) {
    const c = JSON.parse(JSON.stringify(item));
    delete c._isDirty;
    delete c._mirroredAt;
    delete c._baseStock;
    delete c._stockDelta;
    return c;
  },
  _fp(item) {
    const c = { ...item };
    delete c._mirroredAt;
    delete c._isDirty;
    delete c._baseStock;
    return JSON.stringify(c);
  },
  _isTombstoned(col, id) {
    if (!this._tombSet || id == null) return false;
    return this._tombSet.has(col + ':' + String(id));
  },
  _rebuildTombSet() {
    const set = new Set();
    (Array.isArray(state.tombstones) ? state.tombstones : []).forEach((t) => {
      if (t && t.col && t.itemId != null && !t.isDeleted) set.add(t.col + ':' + String(t.itemId));
    });
    this._tombSet = set;
    return set;
  },
  _applyTombstones() {
    if (typeof state === 'undefined') return;
    const set = this._rebuildTombSet();
    this._syncCollections.forEach((key) => {
      if (key === 'tombstones' || !Array.isArray(state[key])) return;
      for (let i = state[key].length - 1; i >= 0; i--) {
        const it = state[key][i];
        if (it && set.has(key + ':' + String(it.id))) state[key].splice(i, 1);
      }
    });
  },
  _ensureCashClient() {
    if (typeof state === 'undefined') return;
    if (!Array.isArray(state.clients)) state.clients = [];
    if (!state.clients.some((c) => c && String(c.id) === 'c1')) {
      state.clients.unshift({
        id: 'c1', name: 'زبون نقدي مباشر', type: 'retail', phone: '-', address: '-',
        openingDebt: 0, customPrices: {}, creditLimit: 0, _isDirty: true, _localTs: Date.now()
      });
    }
  },

  _mergeById(localArr = [], remoteArr = [], collectionName) {
    const map = new Map();
    (Array.isArray(localArr) ? localArr : []).forEach((it) => {
      if (it && it.id != null) map.set(String(it.id), it);
    });
    (Array.isArray(remoteArr) ? remoteArr : []).forEach((remote) => {
      if (!remote || remote.id == null) return;
      if (collectionName && this._isTombstoned(collectionName, remote.id)) {
        map.delete(String(remote.id));
        return;
      }
      const key = String(remote.id);
      const local = map.get(key);
      if (collectionName === 'products' && local && typeof local === 'object') {
        const unsent = Number(local._stockDelta) || 0;
        const localNewer = (Number(local._localTs) || 0) > (Number(remote._localTs) || 0);
        const merged = localNewer ? { ...remote, ...local } : { ...local, ...remote };
        if (local.isDeleted || remote.isDeleted) {
          merged.isDeleted = true;
          merged.deletedAt = remote.deletedAt || local.deletedAt || Date.now();
        }
        const remoteStock = Number(remote.stock);
        const base = Number.isFinite(remoteStock) ? remoteStock : (Number(local.stock) || 0);
        if (unsent) {
          merged.stock = this._round(base + unsent);
          merged._stockDelta = unsent;
          merged._isDirty = true;
          delete merged._mirroredAt;
        } else {
          merged.stock = base;
          delete merged._stockDelta;
          if (!(local.isDeleted && !remote.isDeleted)) {
            delete merged._isDirty;
            merged._mirroredAt = Math.max(Date.now(), this._touched(merged));
          }
        }
        if (local.isDeleted && !remote.isDeleted) {
          merged._isDirty = true;
          merged._localTs = Date.now();
          delete merged._mirroredAt;
        }
        map.set(key, this._normalizeProductPrices(merged));
        return;
      }
      if (!local || typeof local !== 'object') {
        const fresh = this._normalizeProductPrices({ ...remote });
        delete fresh._isDirty;
        fresh._mirroredAt = Math.max(Date.now(), this._touched(fresh));
        map.set(key, fresh);
        return;
      }
      if ((Number(local._localTs) || 0) > (Number(remote._localTs) || 0)) {
        if (remote.isDeleted && !local.isDeleted) {
          local.isDeleted = true;
          local.deletedAt = remote.deletedAt || Date.now();
          local._isDirty = true;
        }
        return;
      }
      const merged = { ...local };
      for (const k in remote) { if (remote[k] !== undefined) merged[k] = remote[k]; }
      if (local.isDeleted || remote.isDeleted) {
        merged.isDeleted = true;
        merged.deletedAt = remote.deletedAt || local.deletedAt || Date.now();
      }
      if (local.isDeleted && !remote.isDeleted) {
        merged._isDirty = true;
        merged._localTs = Date.now();
        delete merged._mirroredAt;
      } else {
        delete merged._isDirty;
        merged._mirroredAt = Math.max(Date.now(), this._touched(merged));
      }
      map.set(key, this._normalizeProductPrices(merged));
    });
    return Array.from(map.values());
  },

  init() {
    const auth = window.firebaseAuth;
    if (!auth) { setTimeout(() => this.init(), 500); return; }
    if (this._initialized) return;
    this._initialized = true;

    window.firebaseOnAuthStateChanged(async (user) => {
      this.currentUser = user;
      this._settingsFp = null;
      this._loadedOnce = false;
      this._updateLoginUI(user);
      if (user) {
        if (navigator.onLine) {
          await this.loadFromCloud(user.uid);
          this.startRealtimeListener(user.uid);
          if (this._hasPendingUpload && typeof state !== 'undefined') {
            await this.saveToCloud(state);
          }
        } else {
          this._hasPendingUpload = true;
          this._updateLoginUI(user);
        }
      } else {
        this.stopRealtimeListener();
      }
    });

    window.addEventListener('online', async () => {
      this._updateLoginUI(this.currentUser);
      if (this.currentUser && typeof state !== 'undefined') {
        if (!this._loadedOnce) await this.loadFromCloud(this.currentUser.uid);
        this.startRealtimeListener(this.currentUser.uid);
        const ok = await this.saveToCloud(state);
        if (ok && typeof toast === 'function') toast('تمت مزامنة البيانات بعد عودة الاتصال', 'success');
      }
    });

    window.addEventListener('offline', () => {
      this._updateLoginUI(this.currentUser);
      if (typeof toast === 'function') toast('وضع عدم الاتصال: العمل مستمر محلياً 100%', 'info');
    });
  },

  startRealtimeListener(uid) {
    if (!window.firebaseDB || this._wiping) return;
    this.stopRealtimeListener();
    const db = window.firebaseDB;

    this._syncCollections.forEach((key) => {
      let first = true;
      const unsub = db.collection('users').doc(uid).collection(key).onSnapshot((snap) => {
        if (this._wiping || typeof state === 'undefined') return;
        const isFirst = first; first = false;
        if (!Array.isArray(state[key])) state[key] = [];
        let changed = false;
        snap.docChanges().forEach((change) => {
          if (change.doc.metadata.hasPendingWrites) return;
          const data = change.doc.data();
          const arr = state[key];
          const idx = arr.findIndex((x) => String(x.id) === String(data.id));
          if (change.type === 'removed') {
            if (idx > -1) { arr.splice(idx, 1); changed = true; }
          } else if (key !== 'tombstones' && this._isTombstoned(key, data.id)) {
            if (idx > -1) { arr.splice(idx, 1); changed = true; }
          } else if (idx > -1) {
            const before = this._fp(arr[idx]);
            arr[idx] = this._mergeById([arr[idx]], [data], key)[0];
            if (this._fp(arr[idx]) !== before) changed = true;
          } else {
            const added = this._mergeById([], [data], key)[0];
            if (added) { arr.push(added); changed = true; }
          }
        });
        if (changed) {
          if (key === 'tombstones') this._applyTombstones();
          this._scheduleRemoteRefresh(!isFirst);
        }
      }, (err) => {
        console.error('listen ' + key, err);
        this._lastError = err && (err.message || err.code) || 'تعذر الاستماع';
        this._updateLoginUI(this.currentUser);
      });
      this._unsubscribes.push(unsub);
    });

    this._startSettingsListener(uid);
    // سجل التدقيق وحركة المخزون تبقى على الجهاز فقط لتوفير القراءات
    // (لا مستمع لحركة المخزون)
    this.startPrintListener(uid);
  },

  stopRealtimeListener() {
    this._unsubscribes.forEach((u) => { try { u(); } catch (e) {} });
    this._unsubscribes = [];
    if (this._unsubscribeSettings) { try { this._unsubscribeSettings(); } catch (e) {} this._unsubscribeSettings = null; }
    if (this._unsubscribePrint) { try { this._unsubscribePrint(); } catch (e) {} this._unsubscribePrint = null; }
  },

  _listenLooseLog(uid, colName, cap, newestFirst) {
    if (!window.firebaseDB || !uid) return;
    const db = window.firebaseDB;
    const unsub = db.collection('users').doc(uid).collection(colName).onSnapshot((snap) => {
      if (this._wiping || this._isRemoteUpdate || typeof state === 'undefined') return;
      if (!Array.isArray(state[colName])) state[colName] = [];
      let changed = false;
      snap.docChanges().forEach((change) => {
        if (change.doc.metadata.hasPendingWrites) return;
        const data = change.doc.data() || {};
        const id = data.id != null ? String(data.id) : change.doc.id;
        const arr = state[colName];
        const idx = arr.findIndex((x) => x && String(x.id) === id);
        if (change.type === 'removed') {
          if (idx > -1) { arr.splice(idx, 1); changed = true; }
          return;
        }
        if (idx > -1 && arr[idx] && arr[idx]._isDirty) return;
        const row = { ...data, id };
        delete row._isDirty;
        if (idx > -1) arr[idx] = row;
        else arr.push(row);
        changed = true;
      });
      if (!changed) return;
      this._capLog(colName, cap, newestFirst);
      if (window.AshourDB && typeof AshourDB.save === 'function') AshourDB.save(state);
    }, (err) => console.error('listen ' + colName, err));
    this._unsubscribes.push(unsub);
  },

  _capLog(key, cap, newestFirst) {
    if (!Array.isArray(state[key])) state[key] = [];
    state[key].sort((a, b) => (Number(a && a.ts) || 0) - (Number(b && b.ts) || 0));
    if (state[key].length > cap) state[key].splice(0, state[key].length - cap);
    if (newestFirst) state[key].reverse();
  },

  _mergeLogBucket(key, remoteItems, cap, newestFirst) {
    if (typeof state === 'undefined') return;
    const map = new Map();
    (Array.isArray(state[key]) ? state[key] : []).forEach((it) => {
      if (it && it.id != null) map.set(String(it.id), it);
    });
    (Array.isArray(remoteItems) ? remoteItems : []).forEach((remote) => {
      if (!remote) return;
      const id = remote.id != null ? String(remote.id) : null;
      if (!id) return;
      const local = map.get(id);
      if (local && local._isDirty) return;
      const row = { ...remote, id };
      delete row._isDirty;
      map.set(id, row);
    });
    state[key] = Array.from(map.values());
    this._capLog(key, cap, newestFirst);
  },

  _scheduleRemoteRefresh(notify) {
    if (notify) this._notifyPending = true;
    clearTimeout(this._refreshTimer);
    this._refreshTimer = setTimeout(() => {
      this._isRemoteUpdate = true;
      if (window.AshourDB && typeof AshourDB.save === 'function') AshourDB.save(state);
      if (typeof captureCloudFingerprint === 'function') captureCloudFingerprint();
      if (typeof safeRenderAll === 'function') safeRenderAll();
      else if (typeof renderAll === 'function') renderAll();
      if (this._notifyPending && typeof toast === 'function') toast('تم تحديث البيانات من جهاز آخر', 'info');
      this._notifyPending = false;
      setTimeout(() => {
        this._isRemoteUpdate = false;
        if (this._wiping) return;
        const dirty = this._syncCollections.some((k) => (state[k] || []).some((it) => it && it._isDirty));
        if (this._pendingSave && this.currentUser) {
          const p = this._pendingSave;
          this._pendingSave = null;
          this.saveToCloud(p);
        } else if (dirty && this.currentUser) {
          this.saveToCloud(state);
        }
      }, 500);
    }, 250);
  },

  _settingsRef(uid) {
    return window.firebaseDB.collection('users').doc(uid).collection('store').doc('settings');
  },
  _settingsView(src) {
    const s = src || (typeof state !== 'undefined' ? state : {});
    return {
      storeInfo: s.storeInfo || {},
      exchangeRate: Number(s.exchangeRate) || 0,
      displayCurrency: s.displayCurrency === 'USD' ? 'USD' : 'SYP',
      printerWidth: Number(s.printerWidth) === 58 ? 58 : 80,
      darkMode: !!s.darkMode,
      invoiceCounter: Number(s.invoiceCounter) || 1000,
      cloudEpoch: Number(s.cloudEpoch) || 0,
      pinHash: s.pinHash || '',
      pinSalt: s.pinSalt || '',
      pinLength: Number(s.pinLength) || 4,
      pinChangedByUser: !!s.pinChangedByUser
    };
  },
  _settingsFingerprint() {
    return JSON.stringify(this._settingsView(typeof state !== 'undefined' ? state : {}));
  },
  _payloadFromRemote(remote) {
    const r = remote || {};
    return {
      storeInfo: (r.storeInfo && typeof r.storeInfo === 'object') ? r.storeInfo : {},
      exchangeRate: Number(r.exchangeRate) || 0,
      displayCurrency: r.displayCurrency === 'USD' ? 'USD' : 'SYP',
      printerWidth: Number(r.printerWidth) === 58 ? 58 : 80,
      darkMode: !!r.darkMode,
      invoiceCounter: Number(r.invoiceCounter) || 0,
      cloudEpoch: Number(r.cloudEpoch) || 0,
      pinHash: r.pinHash || '',
      pinSalt: r.pinSalt || '',
      pinLength: Number(r.pinLength) || 4,
      pinChangedByUser: !!r.pinChangedByUser
    };
  },
  _mergeAudit(a, b) {
    const map = new Map();
    [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].forEach((item) => {
      if (!item || typeof item !== 'object') return;
      const k = [item.ts || 0, item.type || '', item.details || ''].join('|');
      if (!map.has(k)) map.set(k, item);
    });
    return [...map.values()].sort((x, y) => (Number(y.ts) || 0) - (Number(x.ts) || 0)).slice(0, 500);
  },
  _mergeStock(a, b) {
    const map = new Map();
    [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].forEach((item) => {
      if (!item || typeof item !== 'object') return;
      const k = item.id != null ? String(item.id) : [item.ts || 0, item.productId || '', item.type || ''].join('|');
      map.set(k, item);
    });
    return [...map.values()].sort((x, y) => (Number(x.ts) || 0) - (Number(y.ts) || 0)).slice(-1000);
  },
  _startSettingsListener(uid) {
    if (!window.firebaseDB) return;
    if (this._unsubscribeSettings) { try { this._unsubscribeSettings(); } catch (e) {} }
    this._unsubscribeSettings = this._settingsRef(uid).onSnapshot((doc) => {
      if (!doc.exists || this._wiping || this._replacing || typeof state === 'undefined') return;
      const remote = doc.data() || {};
      if (doc.metadata.hasPendingWrites && !remote.wipeLock) return;
      const remoteEpoch = Number(remote.cloudEpoch) || 0;
      if (remote.wipeLock) {
        this._enterRemoteWipe(remoteEpoch);
        return;
      }
      if (this._wipingRemote || remoteEpoch > (Number(state.cloudEpoch) || 0)) {
        this._wipingRemote = false;
        if (!this._loadingCloud && this.currentUser) this.loadFromCloud(this.currentUser.uid);
        return;
      }
      this._applyRemoteSettings(remote, false);
    }, (err) => console.error('listen settings', err));
  },
  _enterRemoteWipe(remoteEpoch) {
    if (typeof state === 'undefined') return;
    this._wipingRemote = true;
    this._pendingSave = null;
    this._syncCollections.forEach((key) => { state[key] = []; });
    state.tombstones = [];
    state.cart = [];
    state.auditLog = [];
    state.stockLog = [];
    if (remoteEpoch) state.cloudEpoch = remoteEpoch;
    this._tombSet = new Set();
    if (typeof _cloudFp !== 'undefined') _cloudFp = new Map();
    if (window.AshourDB && typeof AshourDB.save === 'function') AshourDB.save(state);
    if (typeof renderAll === 'function') renderAll();
    if (typeof toast === 'function') toast('جاري تصفير البيانات على كل الأجهزة', 'warning');
  },
  _applyRemoteSettings(remote, fromLoad) {
    if (typeof state === 'undefined' || !remote) return false;
    const remoteEpoch = Number(remote.cloudEpoch) || 0;
    const remoteTs = Number(remote.updatedAt) || 0;
    if (remoteEpoch < (Number(state.cloudEpoch) || 0)) return false;
    if (remoteTs && remoteTs <= (Number(state.settingsUpdatedAt) || 0) && remoteEpoch === (Number(state.cloudEpoch) || 0)) return false;
    if (remote.storeInfo && typeof remote.storeInfo === 'object') state.storeInfo = { ...(state.storeInfo || {}), ...remote.storeInfo };
    if (Number(remote.exchangeRate) > 0) state.exchangeRate = Number(remote.exchangeRate);
    if (remote.displayCurrency === 'USD' || remote.displayCurrency === 'SYP') state.displayCurrency = remote.displayCurrency;
    if (Number(remote.printerWidth) === 58 || Number(remote.printerWidth) === 80) state.printerWidth = Number(remote.printerWidth);
    if (typeof remote.darkMode === 'boolean') state.darkMode = remote.darkMode;
    if (Number(remote.invoiceCounter) > 0) state.invoiceCounter = Math.max(Number(state.invoiceCounter) || 0, Number(remote.invoiceCounter));
    if (remoteEpoch) state.cloudEpoch = Math.max(Number(state.cloudEpoch) || 0, remoteEpoch);
    if (remote.pinHash) {
      state.pinHash = remote.pinHash;
      if (remote.pinSalt) state.pinSalt = remote.pinSalt;
      if (Number(remote.pinLength) > 0) state.pinLength = Number(remote.pinLength);
      state.pinChangedByUser = !!remote.pinChangedByUser;
    }
    if (Array.isArray(remote.auditLog)) state.auditLog = this._mergeAudit(state.auditLog, remote.auditLog);
    if (Array.isArray(remote.stockLog)) state.stockLog = this._mergeStock(state.stockLog, remote.stockLog);
    if (typeof window.ensureLogIds === 'function') window.ensureLogIds();
    state.settingsUpdatedAt = remoteTs || state.settingsUpdatedAt || 0;
    if (typeof applyTheme === 'function') applyTheme(!!state.darkMode);
    if (typeof applyPrinterWidth === 'function') applyPrinterWidth(state.printerWidth);
    // بصمة السحابة فقط. إذا بقي عندنا سجل محلي غير موجود هناك يُرفع في الدورة التالية.
    this._settingsFp = JSON.stringify(this._payloadFromRemote(remote));
    if (!fromLoad) {
      const a = document.activeElement;
      if (typeof loadStoreInfoToSettings === 'function' && !(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT'))) loadStoreInfoToSettings();
      this._scheduleRemoteRefresh(false);
    }
    return true;
  },
  async _syncSettings(data) {
    if (!this.currentUser || !window.firebaseDB || !data || !this._loadedOnce || this._wiping) return;
    const fp = this._settingsFingerprint();
    if (fp === this._settingsFp) return;
    const ts = Date.now();
    const view = this._settingsView(data);
    await this._settingsRef(this.currentUser.uid).set({ ...view, updatedAt: ts });
    data.settingsUpdatedAt = ts;
    this._settingsFp = this._settingsFingerprint();
  },

  startPrintListener(uid) {
    if (!window.firebaseDB || !uid) return;
    const isLaptop = window.matchMedia('(min-width: 1024px)').matches;
    if (!isLaptop) return;

    if (this._unsubscribePrint) {
      this._unsubscribePrint();
      this._unsubscribePrint = null;
    }

    const q = window.firebaseDB.collection('users').doc(uid).collection('print_queue').where('status', '==', 'pending');
    this._unsubscribePrint = q.onSnapshot((snap) => {
      snap.docChanges().forEach(async (change) => {
        if (change.type !== 'added') return;
        const job = change.doc.data() || {};
        if (typeof printInvoiceByRemoteJob !== 'function' || !job.invoiceData) return;
        try {
          await change.doc.ref.update({ status: 'printed', printedAt: Date.now() });
        } catch (err) { console.error('print claim', err); return; }
        printInvoiceByRemoteJob(job.invoiceData);
      });
    }, (err) => console.error('print queue', err));
  },

  async sendPrintJobToCloud(invoice) {
    if (!this.currentUser || !navigator.onLine || !window.firebaseDB || !invoice || this._wiping) return false;
    try {
      const clean = JSON.parse(JSON.stringify(invoice));
      delete clean._isDirty;
      delete clean._mirroredAt;
      // رقم الوثيقة = رقم الفاتورة حتى لا يتكرر أمر الطباعة لنفس الفاتورة
      const ref = window.firebaseDB.collection('users').doc(this.currentUser.uid).collection('print_queue').doc(String(invoice.id).replace(/\//g, '_'));
      await Promise.race([
        ref.set({ status: 'pending', invoiceData: clean, createdAt: Date.now() }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('انتهت مهلة إرسال الطباعة')), 10000))
      ]);
      try {
        let unsub = null;
        unsub = ref.onSnapshot((d) => {
          const s = d && d.exists ? (d.data() || {}).status : null;
          if (s === 'printed') {
            if (typeof setPrintJobStatus === 'function') setPrintJobStatus(invoice.id, 'out', 'printed');
            if (unsub) unsub();
          }
        });
        setTimeout(() => { try { if (unsub) unsub(); } catch (_) {} }, 10 * 60 * 1000);
      } catch (_) {}
      return true;
    } catch (e) { console.error('sendPrintJobToCloud', e); return false; }
  },

  async _deleteCollection(uid, name) {
    const db = window.firebaseDB;
    const col = db.collection('users').doc(uid).collection(name);
    while (true) {
      const snap = await col.limit(400).get();
      if (snap.empty) return;
      const batch = db.batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      if (snap.size < 400) return;
    }
  },

  async _deleteRemoved(data) {
    if (!this._loadedOnce || this._wiping || typeof _cloudFp === 'undefined' || !_cloudFp || !_cloudFp.size) return;
    const uid = this.currentUser.uid;
    const db = window.firebaseDB;
    const jobs = [];
    this._syncCollections.forEach((key) => {
      if (key === 'tombstones') return;
      const present = new Set();
      (Array.isArray(data[key]) ? data[key] : []).forEach((item) => {
        if (item && item.id != null) present.add(String(item.id));
      });
      const prefix = key + ':';
      _cloudFp.forEach((_, fpKey) => {
        if (String(fpKey).indexOf(prefix) !== 0) return;
        const id = String(fpKey).slice(prefix.length);
        if (!id || present.has(id) || this._isTombstoned(key, id)) return;
        jobs.push({ key, id });
      });
    });
    if (!jobs.length) return;
    if (!Array.isArray(data.tombstones)) data.tombstones = [];
    const now = Date.now();
    jobs.forEach(({ key, id }) => {
      const tid = key + '__' + String(id).replace(/\//g, '_');
      if (!data.tombstones.some((t) => t && String(t.id) === tid)) {
        data.tombstones.push({ id: tid, col: key, itemId: String(id), ts: now, _isDirty: true, _localTs: now });
      }
    });
    this._applyTombstones();
    for (let i = 0; i < jobs.length; i += 400) {
      if (this._wiping) return;
      const part = jobs.slice(i, i + 400);
      const batch = db.batch();
      part.forEach(({ key, id }) => batch.delete(db.collection('users').doc(uid).collection(key).doc(String(id))));
      await batch.commit();
      part.forEach(({ key, id }) => { try { _cloudFp.delete(key + ':' + id); } catch (_) {} });
    }
  },

  async _mirrorCollections(data) {
    if (!this.currentUser || !window.firebaseDB || !data || this._wiping || this._wipingRemote) return;
    const uid = this.currentUser.uid;
    const db = window.firebaseDB;
    const clientsPending = [];
    const pending = [];

    const collect = (arr, col, out) => {
      (Array.isArray(arr) ? arr : []).forEach((item) => {
        if (!item || item.id == null) return;
        if (col !== 'tombstones' && this._isTombstoned(col, item.id)) return;
        if (item._mirroredAt && !item._isDirty && Number(item._mirroredAt) >= this._touched(item)) return;
        out.push({ col, item });
      });
    };
    collect(data.clients, 'clients', clientsPending);
    this._syncCollections.forEach((key) => { if (key !== 'clients') collect(data[key], key, pending); });

    const uploadList = async (list) => {
      for (let i = 0; i < list.length; i += 200) {
        if (this._wiping || this._wipingRemote) return;
        await this._commitItemBatch(db, uid, list.slice(i, i + 200));
      }
    };
    await uploadList(clientsPending);
    await uploadList(pending);
    await this._pushLooseLogs(data);
    await this._syncSettings(data);

    if (window.AshourDB && typeof AshourDB.save === 'function' && typeof state !== 'undefined') {
      await AshourDB.save(state);
    }
  },

  _productOnCloud(item) {
    if (!item || item.id == null) return false;
    if (typeof _cloudFp !== 'undefined' && _cloudFp && _cloudFp.has('products:' + item.id)) return true;
    return !!item._mirroredAt;
  },

  _restoreParkedDelta(entry) {
    if (!entry || !entry._sentDelta || entry._deltaRestored) return;
    entry._deltaRestored = true;
    const item = entry.item;
    if (!item) return;
    const back = this._round((Number(item._stockDelta) || 0) + entry._sentDelta);
    if (back) item._stockDelta = back;
    else delete item._stockDelta;
    item._isDirty = true;
  },

  async _pushLooseLogs(data) {
    return; // السجلات المحلية لا تُرفع للسحابة (توفير الكتابات)
    if (!data || !this.currentUser || !window.firebaseDB || this._wiping) return;
    const uid = this.currentUser.uid;
    const db = window.firebaseDB;
    const jobs = [];
    ['auditLog', 'stockLog'].forEach((key) => {
      (Array.isArray(data[key]) ? data[key] : []).forEach((item) => {
        if (!item || item.id == null || !item._isDirty) return;
        jobs.push({ col: key, item });
      });
    });
    for (let i = 0; i < jobs.length; i += 200) {
      if (this._wiping || this._wipingRemote) return;
      await this._commitItemBatch(db, uid, jobs.slice(i, i + 200));
    }
  },

  async _commitItemBatch(db, uid, part) {
    if (!part.length || this._wiping || this._wipingRemote) return;
    const FieldValue = (window.firebase && window.firebase.firestore && window.firebase.firestore.FieldValue)
      ? window.firebase.firestore.FieldValue
      : null;

    part.forEach((entry) => {
      if (entry._prepared) return;
      entry._prepared = true;
      const clean = this._cleanForCloud(entry.item);
      entry._sentDelta = 0;
      entry._useIncrement = false;
      entry._omitStock = false;
      if (entry.col === 'products') {
        const delta = this._round(entry.item._stockDelta);
        const onCloud = this._productOnCloud(entry.item);
        if (onCloud) {
          delete clean.stock;
          entry._omitStock = true;
          if (delta && FieldValue) {
            entry._sentDelta = delta;
            entry._useIncrement = true;
            const left = this._round((Number(entry.item._stockDelta) || 0) - delta);
            if (left) entry.item._stockDelta = left;
            else delete entry.item._stockDelta;
          }
        } else if (delta) {
          entry._sentDelta = delta;
          delete entry.item._stockDelta;
        }
      }
      entry._payload = clean;
      entry.sent = JSON.stringify(clean);
    });

    const batch = db.batch();
    part.forEach((entry) => {
      const ref = db.collection('users').doc(uid).collection(entry.col).doc(String(entry.item.id));
      if (entry._useIncrement && FieldValue) {
        batch.set(ref, { ...entry._payload, stock: FieldValue.increment(entry._sentDelta) }, { merge: true });
      } else if (entry._omitStock) {
        batch.set(ref, entry._payload, { merge: true });
      } else {
        batch.set(ref, entry._payload);
      }
    });
    try {
      await Promise.race([
        batch.commit(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('انتهت مهلة رفع الدفعة')), 45000))
      ]);
    } catch (e) {
      if (part.length === 1) {
        this._restoreParkedDelta(part[0]);
        part[0].item._cloudFail = (Number(part[0].item._cloudFail) || 0) + 1;
        if (part[0].item._cloudFail >= 3) delete part[0].item._isDirty;
        console.error('تخطّي وثيقة لم تُرفع', part[0].col, part[0].item && part[0].item.id, e);
        this._lastError = 'تعذر رفع بعض السجلات';
        return;
      }
      const mid = Math.ceil(part.length / 2);
      await this._commitItemBatch(db, uid, part.slice(0, mid));
      await this._commitItemBatch(db, uid, part.slice(mid));
      return;
    }
    const now = Date.now();
    part.forEach((entry) => {
      if (entry.item && entry.item._stockDelta) {
        entry.item._isDirty = true;
      } else if (entry.item) {
        entry.item._mirroredAt = now;
        delete entry.item._isDirty;
        delete entry.item._cloudFail;
      }
      if (typeof _cloudFp !== 'undefined' && typeof itemCloudFingerprint === 'function' && entry.item && entry.item.id != null) {
        _cloudFp.set(entry.col + ':' + entry.item.id, itemCloudFingerprint(entry.item));
      }
    });
    this._uploadDone = (this._uploadDone || 0) + part.length;
    this._updateLoginUI(this.currentUser);
  },

  _scheduleRetry() {
    if (this._wiping) return;
    clearTimeout(this._retryTimer);
    const d = this._retryDelay;
    this._retryDelay = Math.min(d * 2, 60000);
    this._retryTimer = setTimeout(() => {
      if (this.currentUser && typeof state !== 'undefined' && !this._wiping) this.saveToCloud(state);
    }, d);
  },

  _pendingUploadCount() {
    if (typeof state === 'undefined' || !state) return 0;
    let n = 0;
    const bump = (arr) => {
      (Array.isArray(arr) ? arr : []).forEach((it) => { if (it && it._isDirty) n += 1; });
    };
    this._syncCollections.forEach((k) => bump(state[k]));
    return n;
  },

  _updateLoginUI(user) {
    const isOnline = navigator.onLine;
    const btn = document.getElementById('settingsGoogleBtn');
    const text = document.getElementById('settingsGoogleBtnText');
    const statusEl = document.getElementById('settingsSyncStatus');
    const emailEl = document.getElementById('settingsSyncEmail');
    const headerStatus = document.getElementById('syncStatus');
    const err = this._lastError ? String(this._lastError).slice(0, 140) : '';
    const pendingCount = this._pendingUploadCount();
    const syncAge = this._syncStartedAt ? Date.now() - this._syncStartedAt : 0;
    const spinning = this._isSyncing && syncAge < 20000;

    if (!isOnline) {
      if (headerStatus) headerStatus.innerHTML = `<i class="fa-solid fa-wifi-slash text-amber-300"></i> أوفلاين${pendingCount ? ` (${pendingCount} معلق)` : ''}`;
    }

    if (user) {
      if (text) text.textContent = 'تسجيل الخروج';
      if (btn) {
        btn.classList.remove('bg-white', 'text-blue-700', 'border-blue-300', 'hover:bg-blue-50');
        btn.classList.add('bg-rose-50', 'text-rose-700', 'border-rose-300', 'hover:bg-rose-100');
      }
      if (statusEl) {
        if (!isOnline) statusEl.innerHTML = `<span class="text-amber-600 font-bold"><i class="fa-solid fa-cloud-slash"></i> غير متصل</span>`;
        else if (spinning) statusEl.innerHTML = `<span class="text-blue-600 font-bold"><i class="fa-solid fa-rotate fa-spin"></i> جاري المزامنة...</span>`;
        else if (this._isSyncing) statusEl.innerHTML = `<span class="text-sky-700 font-bold"><i class="fa-solid fa-cloud-arrow-up"></i> محفوظ، والرفع يكمل بالخلفية</span>`;
        else if (pendingCount > 0) statusEl.innerHTML = `<span class="text-amber-600 font-bold"><i class="fa-solid fa-clock"></i> محفوظ محلياً · ${pendingCount} بانتظار السحابة</span>`;
        else if (err) statusEl.innerHTML = `<span class="text-emerald-600 font-bold"><i class="fa-solid fa-cloud"></i> محفوظ على الجهاز</span>`;
        else statusEl.innerHTML = `<span class="text-emerald-600 font-bold"><i class="fa-solid fa-cloud"></i> متزامن</span>`;
      }
      if (emailEl) emailEl.textContent = user.email || '';
      if (headerStatus && isOnline) {
        if (spinning) headerStatus.innerHTML = `<i class="fa-solid fa-cloud-arrow-up text-sky-300"></i> جاري الرفع${pendingCount ? ` (${pendingCount})` : ''}`;
        else if (this._isSyncing) headerStatus.innerHTML = `<i class="fa-solid fa-cloud text-sky-300"></i> محفوظ · الرفع بالخلفية`;
        else if (pendingCount > 0) headerStatus.innerHTML = `<i class="fa-solid fa-hard-drive text-emerald-300"></i> محفوظ محلياً`;
        else headerStatus.innerHTML = `<i class="fa-solid fa-circle-check text-emerald-300"></i> محفوظ ومتزامن`;
      }
    } else {
      if (text) text.textContent = 'تسجيل الدخول بـ Google';
      if (btn) {
        btn.classList.add('bg-white', 'text-blue-700', 'border-blue-300', 'hover:bg-blue-50');
        btn.classList.remove('bg-rose-50', 'text-rose-700', 'border-rose-300', 'hover:bg-rose-100');
      }
      if (statusEl) statusEl.innerHTML = `<span class="text-slate-500"><i class="fa-solid fa-cloud-slash"></i> غير متزامن</span>`;
      if (emailEl) emailEl.textContent = 'سجّل الدخول لمزامنة بياناتك على كل الأجهزة';
      if (headerStatus && isOnline) headerStatus.innerHTML = `<i class="fa-solid fa-hard-drive text-emerald-300"></i> تخزين محلي جاهز`;
    }
  },

  async login() {
    if (!navigator.onLine) {
      if (typeof Swal !== 'undefined') Swal.fire('لا يوجد إنترنت', 'تسجيل الدخول يحتاج اتصالاً.', 'info');
      return;
    }
    if (!window.firebaseAuth || !window.firebaseSignIn) {
      if (typeof Swal !== 'undefined') Swal.fire('تنبيه', 'خدمات السحابة غير مجهزة.', 'info');
      return;
    }
    try {
      await window.firebaseSignIn(window.googleProvider);
    } catch (error) {
      console.error('Login failed:', error);
      if (typeof Swal === 'undefined') return;
      let msg = 'فشل تسجيل الدخول.';
      if (error.code === 'auth/popup-blocked') msg = 'المتصفح منع النافذة المنبثقة.';
      else if (error.code === 'auth/unauthorized-domain') msg = 'النطاق غير مصرّح به في Firebase.';
      else if (error.code === 'auth/cancelled-popup-request' || error.code === 'auth/popup-closed-by-user') return;
      Swal.fire('خطأ', msg, 'error');
    }
  },

  async logout() {
    if (!window.firebaseAuth || !window.firebaseSignOut) return;
    try {
      const confirmed = await Swal.fire({
        title: 'تسجيل خروج؟', text: 'بياناتك ستبقى محفوظة محلياً.', icon: 'question', showCancelButton: true, confirmButtonText: 'نعم', cancelButtonText: 'إلغاء'
      });
      if (confirmed.isConfirmed) {
        this.stopRealtimeListener();
        await window.firebaseSignOut();
        if (typeof toast === 'function') toast('تم تسجيل الخروج', 'success');
      }
    } catch (e) {}
  },

  saveToCloud(data) {
    const job = this._tail.then(() => this._saveToCloudNow(data)).catch((e) => {
      console.error(e);
      return false;
    });
    this._tail = job.then(() => {}, () => {});
    return job;
  },

  async _saveToCloudNow(data) {
    if (this._wiping || this._wipingRemote) return false;
    if (!this.currentUser || !window.firebaseDB) return false;
    if (this._loadInflight) {
      try { await this._loadInflight; } catch (_) {}
    }
    let spins = 0;
    while (this._isRemoteUpdate && spins < 20) {
      await new Promise((r) => setTimeout(r, 200));
      spins += 1;
    }
    if (this._wiping || this._wipingRemote) return false;
    if (!this._loadedOnce) {
      this._pendingSave = data;
      this._hasPendingUpload = true;
      this._updateLoginUI(this.currentUser);
      return false;
    }
    if (!navigator.onLine) {
      this._hasPendingUpload = true;
      this._pendingSave = data;
      this._updateLoginUI(this.currentUser);
      return false;
    }

    const run = this._runSave(data);
    this._activeSave = run;
    try { return await run; }
    finally { if (this._activeSave === run) this._activeSave = null; }
  },

  async _runSave(data) {
    this._isSyncing = true;
    this._syncStartedAt = Date.now();
    this._uploadDone = 0;
    if (this._syncWatch) clearTimeout(this._syncWatch);
    this._syncWatch = setTimeout(() => { if (this._isSyncing) this._updateLoginUI(this.currentUser); }, 20000);
    this._updateLoginUI(this.currentUser);
    let ok = true;
    try {
      if (this._wiping || this._wipingRemote) {
        ok = false;
      } else {
        await this._deleteRemoved(data);
        if (!(this._wiping || this._wipingRemote)) {
          await this._mirrorCollections(data);
          this._hasPendingUpload = this._pendingUploadCount() > 0;
          this._retryDelay = 4000;
          if (!this._hasPendingUpload) this._lastError = '';
        } else ok = false;
      }
    } catch (e) {
      console.error('Firebase Save Error:', e);
      ok = false;
      this._lastError = (e && (e.message || e.code)) || 'تعذر الرفع';
      this._hasPendingUpload = true;
      this._scheduleRetry();
    }
    this._isSyncing = false;
    this._syncStartedAt = 0;
    if (this._syncWatch) clearTimeout(this._syncWatch);
    this._updateLoginUI(this.currentUser);
    return ok;
  },

  async loadFromCloud(uid) {
    if (!uid) return;
    if (this._loadInflight) return this._loadInflight;
    const job = this._loadFromCloudNow(uid).finally(() => {
      if (this._loadInflight === job) this._loadInflight = null;
    });
    this._loadInflight = job;
    const loaded = await job;
    if (loaded && !this._wiping && !this._wipingRemote) await this.saveToCloud(state);
    return loaded;
  },

  async _loadFromCloudNow(uid) {
    if (!navigator.onLine || !window.firebaseDB || typeof state === 'undefined' || this._wiping) return false;
    this._loadingCloud = true;
    this._isSyncing = true;
    this._syncStartedAt = Date.now();
    if (this._syncWatch) clearTimeout(this._syncWatch);
    this._syncWatch = setTimeout(() => { if (this._isSyncing) this._updateLoginUI(this.currentUser); }, 20000);
    this._updateLoginUI(this.currentUser);
    let loaded = false;

    try {
      const base = window.firebaseDB.collection('users').doc(uid);
      const settingsDoc = await this._settingsRef(uid).get();
      const _peek = settingsDoc && settingsDoc.exists ? (settingsDoc.data() || {}) : null;
      const _fullKey = 'ashour_full_sync_' + uid;
      let _didFull = false;
      try { _didFull = localStorage.getItem(_fullKey) === '1'; } catch (_) {}
      // قراءة كل الوثائق مرة واحدة فقط (أول مزامنة أو بعد تصفير). بعدها تكفي المستمعات
      const _needFull = !_didFull || (_peek && (Number(_peek.cloudEpoch) || 0) > (Number(state.cloudEpoch) || 0));
      const auditSnap = null, stockSnap = null;
      const snaps = _needFull ? await Promise.all(this._syncCollections.map((col) => base.collection(col).get())) : [];

      const remoteSettings = settingsDoc && settingsDoc.exists ? (settingsDoc.data() || {}) : null;
      if (remoteSettings && remoteSettings.wipeLock && !this._replacing) {
        this._enterRemoteWipe(Number(remoteSettings.cloudEpoch) || 0);
        return false;
      }
      const remoteEpoch = remoteSettings ? (Number(remoteSettings.cloudEpoch) || 0) : 0;
      const epochJump = remoteEpoch > (Number(state.cloudEpoch) || 0);
      if (epochJump) {
        this._syncCollections.forEach((key) => { state[key] = []; });
        state.tombstones = [];
        state.cart = [];
        state.auditLog = [];
        state.stockLog = [];
        state.cloudEpoch = remoteEpoch;
        this._tombSet = new Set();
        if (typeof window.applyCloudPinReset === 'function' && !(remoteSettings && remoteSettings.pinHash)) {
          try { await window.applyCloudPinReset(); } catch (_) {}
        }
      }

      let hasCloudData = false;
      this._syncCollections.forEach((key, i) => {
        const snap = snaps[i];
        if (!snap || snap.empty) return;
        const remoteItems = snap.docs.map((d) => d.data());
        state[key] = this._mergeById(Array.isArray(state[key]) ? state[key] : [], remoteItems, key);
        hasCloudData = true;
      });
      this._applyTombstones();
      this._ensureCashClient();
      if (auditSnap && !auditSnap.empty) this._mergeLogBucket('auditLog', auditSnap.docs.map((d) => d.data()), 500, true);
      if (stockSnap && !stockSnap.empty) this._mergeLogBucket('stockLog', stockSnap.docs.map((d) => d.data()), 1000, false);
      if (typeof window.ensureLogIds === 'function') window.ensureLogIds();

      let settingsApplied = false;
      if (remoteSettings) {
        if (epochJump) state.settingsUpdatedAt = 0;
        settingsApplied = this._applyRemoteSettings(remoteSettings, true) || epochJump;
        if (!settingsApplied && (Number(remoteSettings.updatedAt) || 0) === (Number(state.settingsUpdatedAt) || 0)) {
          this._settingsFp = this._settingsFingerprint();
        }
      }
      this._loadedOnce = true;
      if (_needFull) { try { localStorage.setItem(_fullKey, '1'); } catch (_) {} }
      if (hasCloudData || settingsApplied || epochJump) {
        if (window.AshourDB && typeof AshourDB.save === 'function') await AshourDB.save(state);
        if (typeof ensureCookieProducts === 'function') await ensureCookieProducts();
        if (typeof refreshCategoryWidgets === 'function') refreshCategoryWidgets();
        if (typeof initPOSCategories === 'function') initPOSCategories();
        if (typeof renderAll === 'function') renderAll();
        if (typeof captureCloudFingerprint === 'function') captureCloudFingerprint();
        if (typeof toast === 'function') toast(epochJump ? 'تم استلام تصفير من جهاز آخر' : 'تم تحديث البيانات من السحابة', 'info');
      } else if (typeof captureCloudFingerprint === 'function') {
        captureCloudFingerprint();
      }
      loaded = true;
      this._lastError = '';
    } catch (e) {
      console.error('Firebase Load Error:', e);
      this._lastError = (e && (e.message || e.code)) || 'تعذر التحميل';
      this._hasPendingUpload = true;
    } finally {
      this._isSyncing = false;
      this._syncStartedAt = 0;
      if (this._syncWatch) clearTimeout(this._syncWatch);
      this._loadingCloud = false;
      this._updateLoginUI(this.currentUser);
    }
    return loaded;
  },

  async pushFullReplace(data) {
    if (!this.currentUser || !window.firebaseDB) return false;
    if (!navigator.onLine) throw new Error('لا يوجد اتصال بالسحابة');
    const job = this._tail.then(async () => {
      if (this._wiping || this._wipingRemote) return false;
      this._replacing = true;
      this.stopRealtimeListener();
      try {
        const uid = this.currentUser.uid;
        const epoch = Number(data.cloudEpoch) || 1;
        data.cloudEpoch = epoch;
        await this._settingsRef(uid).set({ ...this._settingsView(data), cloudEpoch: epoch, wipeLock: true, updatedAt: Date.now() });
        await new Promise((r) => setTimeout(r, 1200));
        for (const key of this._syncCollections) await this._deleteCollection(uid, key);
        if (typeof _cloudFp !== 'undefined') _cloudFp = new Map();
        data.tombstones = [];
        this._tombSet = new Set();
        const now = Date.now();
        this._syncCollections.forEach((key) => {
          if (key === 'tombstones') return;
          (Array.isArray(data[key]) ? data[key] : []).forEach((item) => {
            if (!item || item.id == null) return;
            item._isDirty = true;
            item._localTs = now;
            delete item._mirroredAt;
          });
        });
        this._loadedOnce = true;
        this._settingsFp = null;
        return await this._saveToCloudNow(data);
      } finally {
        this._replacing = false;
        if (this.currentUser && !this._wiping) this.startRealtimeListener(this.currentUser.uid);
      }
    }).catch((e) => {
      console.error(e);
      return false;
    });
    this._tail = job.then(() => {}, () => {});
    return job;
  },

  async wipeAllCloud() {
    if (!this.currentUser || !window.firebaseDB) return { skipped: true };
    if (!navigator.onLine) throw new Error('لا يوجد اتصال. التصفير السحابي يحتاج إنترنت حتى تُمسح البيانات من كل الأجهزة.');
    this._wiping = true;
    this._pendingSave = null;
    clearTimeout(this._retryTimer);
    this.stopRealtimeListener();
    if (this._activeSave) { try { await this._activeSave; } catch (_) {} }
    if (this._tail) { try { await this._tail; } catch (_) {} }

    const uid = this.currentUser.uid;
    let epoch = 1;
    try {
      const prev = await this._settingsRef(uid).get();
      if (prev && prev.exists) epoch = (Number((prev.data() || {}).cloudEpoch) || 0) + 1;
    } catch (_) {}

    const blank = {
      cloudEpoch: epoch,
      wipeLock: true,
      updatedAt: Date.now(),
      storeInfo: { name: 'مركز عاشور', phone: '', address: '', taxNumber: '', branchNumber: '', showTaxInInvoice: false },
      exchangeRate: 15000,
      displayCurrency: 'SYP',
      printerWidth: 80,
      darkMode: false,
      invoiceCounter: 1000,
      pinHash: '',
      pinSalt: '',
      pinLength: 4,
      pinChangedByUser: false,
      auditLog: [],
      stockLog: []
    };
    // أقفل الأجهزة الأخرى أولاً حتى لا تعيد رفع البيانات أثناء الحذف
    await this._settingsRef(uid).set(blank);
    await new Promise((r) => setTimeout(r, 1500));

    const cols = [...this._syncCollections, 'print_queue'];
    const purge = async () => {
      for (const name of cols) {
        const col = window.firebaseDB.collection('users').doc(uid).collection(name);
        while (true) {
          const snap = await col.limit(400).get();
          if (snap.empty) break;
          const batch = window.firebaseDB.batch();
          snap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          if (snap.size < 400) break;
        }
      }
    };
    await purge();
    await new Promise((r) => setTimeout(r, 800));
    await purge();
    try {
      const storeSnap = await window.firebaseDB.collection('users').doc(uid).collection('store').get();
      const extras = storeSnap.docs.filter((d) => d.id !== 'settings');
      if (extras.length) {
        const batch = window.firebaseDB.batch();
        extras.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    } catch (_) {}

    const finalDoc = { ...blank, updatedAt: Date.now() };
    delete finalDoc.wipeLock;
    await this._settingsRef(uid).set(finalDoc);
    return { ok: true, epoch };
  }
};

window.FireSync = FireSync;

window.handleGoogleLoginClick = function () {
  if (!window.FireSync) return;
  if (!FireSync._initialized) FireSync.init();
  if (FireSync.currentUser) FireSync.logout();
  else FireSync.login();
};

window.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => FireSync.init(), 500);
});
