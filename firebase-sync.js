// firebase-sync.js — مزامنة سحابية كاملة بين كل الأجهزة
const FireSync = {
  currentUser: null,
  _isSyncing: false,
  _pendingSave: null,
  _initialized: false,
  _hasPendingUpload: false,
  _loadedOnce: false,
  _isRemoteUpdate: false,
  _applyingRemote: false,
  _wiping: false,
  _unsubscribes: [],
  _unsubscribePrint: null,
  _unsubscribeSettings: null,
  _unsubscribeControl: null,
  _settingsAck: {},
  _cloudFieldTs: {},
  _cachedWipeAt: 0,
  _wipeCheckAt: 0,
  _retryTimer: null,
  _retryDelay: 4000,
  _syncCollections: [
    'clients', 'products', 'invoices', 'payments', 'returns',
    'purchases', 'companyPayments', 'expenses', 'orders',
    'personDebts', 'companies', 'directSales',
    'noInvoiceItems', 'heldInvoices', 'refunds', 'dailyCloses',
    'stockLog', 'auditLog'
  ],
  _settingsKeys: ['storeInfo', 'exchangeRate', 'printerWidth', 'darkMode', 'displayCurrency', 'pin', 'invoiceCounter', 'cart', 'posDraft'],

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
  _cleanForCloud(item) {
    const c = JSON.parse(JSON.stringify(item));
    delete c._isDirty;
    delete c._mirroredAt;
    return c;
  },
  _fp(item) {
    const c = { ...item };
    delete c._mirroredAt;
    delete c._isDirty;
    return JSON.stringify(c);
  },

  _mergeById(localArr = [], remoteArr = []) {
    const map = new Map();
    (Array.isArray(localArr) ? localArr : []).forEach((it) => {
      if (it && it.id != null) map.set(String(it.id), it);
    });
    (Array.isArray(remoteArr) ? remoteArr : []).forEach((remote) => {
      if (!remote || remote.id == null) return;
      const key = String(remote.id);
      const local = map.get(key);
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

  _controlRef(uid) {
    return window.firebaseDB.collection('users').doc(uid || this.currentUser.uid).collection('store').doc('control');
  },

  async _peekWipe(force) {
    const seen = Number(localStorage.getItem('ashour_wipe_seen') || 0);
    if (this._cachedWipeAt > seen) return this._cachedWipeAt;
    if (!this.currentUser || !window.firebaseDB || !navigator.onLine) return 0;
    const now = Date.now();
    if (!force && now - (this._wipeCheckAt || 0) < 15000) return 0;
    this._wipeCheckAt = now;
    try {
      const doc = await this._controlRef().get();
      const wipeAt = doc.exists ? Number((doc.data() || {}).wipeAt) || 0 : 0;
      this._cachedWipeAt = wipeAt;
      if (wipeAt > seen) return wipeAt;
    } catch (e) { console.error('wipe check', e); }
    return 0;
  },

  async applyRemoteWipe(wipeAt) {
    if (!wipeAt) return;
    this._wiping = true;
    this.stopRealtimeListener();
    try { localStorage.setItem('ashour_wipe_seen', String(wipeAt)); } catch (e) {}
    try {
      if (window.AshourDB && typeof AshourDB.wipeAll === 'function') await AshourDB.wipeAll();
    } catch (e) { console.error(e); }
    try { localStorage.setItem('ashour_wipe_seen', String(wipeAt)); } catch (e) {}
    window.location.href = window.location.pathname + '?v=' + Date.now();
  },

  init() {
    const auth = window.firebaseAuth;
    if (!auth) { setTimeout(() => this.init(), 500); return; }
    if (this._initialized) return;
    this._initialized = true;

    window.firebaseOnAuthStateChanged(async (user) => {
      this.currentUser = user;
      this._settingsAck = {};
      this._cloudFieldTs = {};
      this._loadedOnce = false;
      this._updateLoginUI(user);
      if (user) {
        if (navigator.onLine) {
          await this.loadFromCloud(user.uid);
          this.startRealtimeListener(user.uid);
          if (this._hasPendingUpload && typeof state !== 'undefined' && !this._wiping) {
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
      if (this.currentUser && typeof state !== 'undefined' && !this._wiping) {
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
          const data = change.doc.data() || {};
          if (data.id == null) data.id = change.doc.id;
          const arr = state[key];
          const idx = arr.findIndex((x) => x && String(x.id) === String(data.id));
          if (change.type === 'removed') {
            if (idx > -1 && !arr[idx].isDeleted) {
              arr[idx].isDeleted = true;
              arr[idx].deletedAt = Date.now();
              arr[idx]._mirroredAt = Date.now();
              delete arr[idx]._isDirty;
              changed = true;
            }
          } else if (idx > -1) {
            const before = this._fp(arr[idx]);
            arr[idx] = this._mergeById([arr[idx]], [data])[0];
            if (this._fp(arr[idx]) !== before) changed = true;
          } else {
            arr.push(this._mergeById([], [data])[0]);
            changed = true;
          }
        });
        if (changed) {
          if (!state._knownCloudIds) state._knownCloudIds = {};
          state._knownCloudIds[key] = arr.filter((it) => it && it.id != null).map((it) => String(it.id));
          this._scheduleRemoteRefresh(!isFirst);
        }
      }, (err) => console.error('listen ' + key, err));
      this._unsubscribes.push(unsub);
    });

    this._startSettingsListener(uid);
    this._startControlListener(uid);
    this.startPrintListener(uid);
  },

  stopRealtimeListener() {
    this._unsubscribes.forEach((u) => { try { u(); } catch (e) {} });
    this._unsubscribes = [];
    if (this._unsubscribeSettings) { try { this._unsubscribeSettings(); } catch (e) {} this._unsubscribeSettings = null; }
    if (this._unsubscribeControl) { try { this._unsubscribeControl(); } catch (e) {} this._unsubscribeControl = null; }
    if (this._unsubscribePrint) { try { this._unsubscribePrint(); } catch (e) {} this._unsubscribePrint = null; }
  },

  _scheduleRemoteRefresh(notify) {
    if (this._wiping) return;
    if (notify) this._notifyPending = true;
    clearTimeout(this._refreshTimer);
    this._refreshTimer = setTimeout(() => {
      if (this._wiping) return;
      this._isRemoteUpdate = true;
      if (typeof refreshSettingsSnap === 'function') refreshSettingsSnap();
      if (window.AshourDB && typeof AshourDB.save === 'function') AshourDB.save(state);
      if (typeof captureCloudFingerprint === 'function') captureCloudFingerprint();
      if (typeof safeRenderAll === 'function') safeRenderAll();
      else if (typeof renderAll === 'function') renderAll();
      if (this._notifyPending && typeof toast === 'function') toast('تم تحديث البيانات من جهاز آخر', 'info');
      this._notifyPending = false;
      setTimeout(() => {
        this._isRemoteUpdate = false;
        if (this._pendingSave && this.currentUser && !this._wiping) {
          const p = this._pendingSave;
          this._pendingSave = null;
          this.saveToCloud(p);
        }
      }, 500);
    }, 250);
  },

  _settingsRef(uid) {
    return window.firebaseDB.collection('users').doc(uid).collection('store').doc('settings');
  },

  _readSettingsParts() {
    const draft = (typeof state !== 'undefined' && state.posDraft) || {};
    const discountEl = document.getElementById('posDiscount');
    const paidEl = document.getElementById('posPaidAmount');
    const clientEl = document.getElementById('posClientSelect');
    return {
      storeInfo: state.storeInfo || {},
      exchangeRate: Number(state.exchangeRate) || 0,
      printerWidth: Number(state.printerWidth) || 80,
      darkMode: !!state.darkMode,
      displayCurrency: state.displayCurrency === 'USD' ? 'USD' : 'SYP',
      pin: {
        h: state.pinHash || '',
        s: state.pinSalt || '',
        l: Number(state.pinLength) || 4,
        c: !!state.pinChangedByUser
      },
      invoiceCounter: Number(state.invoiceCounter) || 1000,
      cart: Array.isArray(state.cart) ? state.cart : [],
      posDraft: {
        discount: discountEl ? discountEl.value : (draft.discount || ''),
        paid: paidEl ? paidEl.value : (draft.paid || ''),
        clientId: clientEl ? clientEl.value : (draft.clientId || ''),
        posPriceOverride: state.posPriceOverride || null,
        selectedPosCategory: state.selectedPosCategory || 'الكل',
        editingInvoiceId: state.editingInvoiceId || null
      }
    };
  },

  _writeSettingsPart(key, value) {
    if (key === 'storeInfo' && value && typeof value === 'object') {
      state.storeInfo = { ...(state.storeInfo || {}), ...value };
    } else if (key === 'exchangeRate') {
      if (Number(value) > 0) state.exchangeRate = Number(value);
    } else if (key === 'printerWidth') {
      state.printerWidth = Number(value) || 80;
      if (typeof applyPrinterWidth === 'function') applyPrinterWidth(state.printerWidth);
    } else if (key === 'darkMode') {
      state.darkMode = !!value;
      if (typeof applyTheme === 'function') applyTheme(state.darkMode);
    } else if (key === 'displayCurrency') {
      state.displayCurrency = value === 'USD' ? 'USD' : 'SYP';
    } else if (key === 'pin' && value && typeof value === 'object') {
      if (value.h) state.pinHash = value.h;
      if (value.s) state.pinSalt = value.s;
      if (value.l) state.pinLength = Number(value.l) || 4;
      state.pinChangedByUser = !!value.c;
    } else if (key === 'invoiceCounter') {
      state.invoiceCounter = Math.max(Number(state.invoiceCounter) || 0, Number(value) || 0);
    } else if (key === 'cart' && Array.isArray(value)) {
      state.cart = value;
    } else if (key === 'posDraft' && value && typeof value === 'object') {
      state.posDraft = value;
      state.posPriceOverride = value.posPriceOverride || null;
      state.selectedPosCategory = value.selectedPosCategory || 'الكل';
      state.editingInvoiceId = value.editingInvoiceId || null;
      const discountEl = document.getElementById('posDiscount');
      const paidEl = document.getElementById('posPaidAmount');
      if (discountEl && document.activeElement !== discountEl) discountEl.value = value.discount || '';
      if (paidEl && document.activeElement !== paidEl) paidEl.value = value.paid || '';
      if (value.clientId) {
      const c = (state.clients || []).find((x) => x && !x.isDeleted && String(x.id) === String(value.clientId));
      const sel = document.getElementById('posClientSelect');
      const label = document.getElementById('selectedClientText');
      if (c && sel && document.activeElement !== sel) sel.value = c.id;
      if (c && label && document.activeElement !== label) label.textContent = c.name;
    }
    }
  },

  _normalizeRemoteSettings(remote) {
    const out = {};
    if (!remote || typeof remote !== 'object') return out;
    const legacyT = Number(remote.updatedAt) || 0;
    this._settingsKeys.forEach((key) => {
      const part = remote[key];
      if (part && typeof part === 'object' && Object.prototype.hasOwnProperty.call(part, 'v') && Object.prototype.hasOwnProperty.call(part, 't')) {
        out[key] = { v: part.v, t: Number(part.t) || 0 };
      }
    });
    if (!out.storeInfo && remote.storeInfo && typeof remote.storeInfo === 'object' && !Object.prototype.hasOwnProperty.call(remote.storeInfo, 'v')) {
      out.storeInfo = { v: remote.storeInfo, t: legacyT };
    }
    if (!out.exchangeRate && remote.exchangeRate != null && typeof remote.exchangeRate !== 'object') {
      out.exchangeRate = { v: Number(remote.exchangeRate) || 0, t: legacyT };
    }
    return out;
  },

  _startSettingsListener(uid) {
    if (!window.firebaseDB) return;
    if (this._unsubscribeSettings) { try { this._unsubscribeSettings(); } catch (e) {} }
    this._unsubscribeSettings = this._settingsRef(uid).onSnapshot((doc) => {
      if (this._wiping || doc.metadata.hasPendingWrites || !doc.exists) return;
      this._applyRemoteSettings(doc.data() || {}, false);
    }, (err) => console.error('listen settings', err));
  },

  _startControlListener(uid) {
    if (!window.firebaseDB) return;
    if (this._unsubscribeControl) { try { this._unsubscribeControl(); } catch (e) {} }
    this._unsubscribeControl = this._controlRef(uid).onSnapshot((doc) => {
      if (!doc.exists || this._wiping) return;
      const wipeAt = Number((doc.data() || {}).wipeAt) || 0;
      this._cachedWipeAt = wipeAt;
      const seen = Number(localStorage.getItem('ashour_wipe_seen') || 0);
      if (wipeAt > seen) this.applyRemoteWipe(wipeAt);
    }, (err) => console.error('listen control', err));
  },

  _applyRemoteSettings(remote, fromLoad) {
    if (typeof state === 'undefined' || this._wiping) return false;
    const parts = this._normalizeRemoteSettings(remote);
    if (!state.settingsFieldTs || typeof state.settingsFieldTs !== 'object') state.settingsFieldTs = {};
    const base = Number(state.settingsUpdatedAt) || 0;
    let changed = false;
    const active = document.activeElement;
    const typing = (typeof isUserTyping !== 'undefined' && isUserTyping) || (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT'));
    this._applyingRemote = true;
    try {
      this._settingsKeys.forEach((key) => {
        const localT = Number(state.settingsFieldTs[key] || base || 0);
        const remotePart = parts[key];
        if (!remotePart) return;
        this._cloudFieldTs[key] = remotePart.t;
        if (key === 'invoiceCounter') {
          const localN = Number(state.invoiceCounter) || 0;
          const remoteN = Number(remotePart.v) || 0;
          const next = Math.max(localN, remoteN);
          if (next !== localN) {
            state.invoiceCounter = next;
            changed = true;
          }
          if (localN > remoteN) state.settingsFieldTs[key] = Date.now();
          else state.settingsFieldTs[key] = Math.max(localT, remotePart.t);
          return;
        }
        if ((key === 'cart' || key === 'posDraft') && typing && !fromLoad) return;
        if (remotePart.t > localT) {
          this._writeSettingsPart(key, remotePart.v);
          state.settingsFieldTs[key] = remotePart.t;
          changed = true;
        } else if (remotePart.t > 0 && remotePart.t === localT) {
          const localV = this._readSettingsParts()[key];
          if (JSON.stringify(localV) !== JSON.stringify(remotePart.v)) {
            state.settingsFieldTs[key] = Date.now();
            changed = true;
          }
        } else if (remotePart.t > 0 && remotePart.t < localT) {
          changed = true;
        }
      });
      state.settingsUpdatedAt = Math.max(base, ...this._settingsKeys.map((k) => Number(state.settingsFieldTs[k]) || 0));
    } finally {
      this._applyingRemote = false;
      if (typeof refreshSettingsSnap === 'function') refreshSettingsSnap();
    }
    if (!fromLoad && changed) {
      if (typeof loadStoreInfoToSettings === 'function' && !(active && (active.tagName === 'INPUT' || active.tagName === 'SELECT' || active.tagName === 'TEXTAREA'))) {
        loadStoreInfoToSettings();
      }
      this._scheduleRemoteRefresh(false);
    }
    return changed;
  },

  async _syncSettings(data) {
    if (!this.currentUser || !window.firebaseDB || !data || !this._loadedOnce || this._wiping) return;
    if (!data.settingsFieldTs || typeof data.settingsFieldTs !== 'object') data.settingsFieldTs = {};
    const parts = this._readSettingsParts();
    const payload = {};
    this._settingsKeys.forEach((key) => {
      let t = Number(data.settingsFieldTs[key]) || 0;
      const cloudT = Number(this._cloudFieldTs[key]) || 0;
      const fp = JSON.stringify(parts[key]);
      if (this._settingsAck[key] && this._settingsAck[key].fp === fp) return;
      if (cloudT > t) return;
      if (!t) {
        t = Date.now();
        data.settingsFieldTs[key] = t;
      }
      let clean = parts[key];
      try { clean = JSON.parse(JSON.stringify(parts[key])); } catch (e) {}
      payload[key] = { v: clean, t };
    });
    if (!Object.keys(payload).length) return;
    payload.updatedAt = Date.now();
    await this._settingsRef(this.currentUser.uid).set(payload, { merge: true });
    Object.keys(payload).forEach((key) => {
      if (key === 'updatedAt') return;
      this._settingsAck[key] = { fp: JSON.stringify(parts[key]), t: payload[key].t };
      this._cloudFieldTs[key] = payload[key].t;
    });
    data.settingsUpdatedAt = payload.updatedAt;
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
      const ref = await window.firebaseDB.collection('users').doc(this.currentUser.uid).collection('print_queue').add({
        status: 'pending',
        invoiceData: clean,
        createdAt: Date.now()
      });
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

  async _mirrorCollections(data) {
    if (!this.currentUser || !window.firebaseDB || !data || this._wiping) return;
    const uid = this.currentUser.uid;
    const db = window.firebaseDB;
    const clientsPending = [];
    const pending = [];

    const collect = (arr, col, out) => {
      (Array.isArray(arr) ? arr : []).forEach((item) => {
        if (!item || item.id == null) return;
        if (item._mirroredAt && !item._isDirty && Number(item._mirroredAt) >= this._touched(item)) return;
        out.push({ col, item });
      });
    };
    collect(data.clients, 'clients', clientsPending);
    this._syncCollections.forEach((key) => { if (key !== 'clients') collect(data[key], key, pending); });

    const uploadChunk = async (list, size) => {
      for (let i = 0; i < list.length; i += size) {
        const part = list.slice(i, i + size);
        const batch = db.batch();
        part.forEach((entry) => {
          entry.sent = JSON.stringify(this._cleanForCloud(entry.item));
          const clean = JSON.parse(entry.sent);
          const ref = db.collection('users').doc(uid).collection(entry.col).doc(String(entry.item.id));
          batch.set(ref, clean, { mergeFields: Object.keys(clean) });
        });
        await batch.commit();
        const now = Date.now();
        part.forEach((entry) => {
          if (JSON.stringify(this._cleanForCloud(entry.item)) !== entry.sent) return;
          entry.item._mirroredAt = now;
          delete entry.item._isDirty;
          if (typeof _cloudFp !== 'undefined' && typeof itemCloudFingerprint === 'function') {
            _cloudFp.set(entry.col + ':' + entry.item.id, itemCloudFingerprint(entry.item));
          }
        });
      }
    };

    await uploadChunk(clientsPending, 100);
    await uploadChunk(pending, 250);
    await this._syncSettings(data);

    if (window.AshourDB && typeof AshourDB.save === 'function' && typeof state !== 'undefined' && !this._wiping) {
      await AshourDB.save(state);
    }
  },

  async tombstoneCloudExtras(data) {
    if (!this.currentUser || !window.firebaseDB || !data || this._wiping) return;
    const uid = this.currentUser.uid;
    const db = window.firebaseDB;
    const now = Date.now();
    for (const key of this._syncCollections) {
      const localIds = new Set((data[key] || []).filter((x) => x && x.id != null).map((x) => String(x.id)));
      let snap;
      try { snap = await db.collection('users').doc(uid).collection(key).get(); }
      catch (e) { console.error('tombstone read', key, e); continue; }
      const refs = [];
      snap.docs.forEach((d) => {
        const body = d.data() || {};
        const id = body.id != null ? body.id : d.id;
        if (!localIds.has(String(id)) && !body.isDeleted) refs.push(d.ref);
      });
      for (let i = 0; i < refs.length; i += 400) {
        const batch = db.batch();
        refs.slice(i, i + 400).forEach((ref) => batch.set(ref, { isDeleted: true, deletedAt: now, _localTs: now }, { merge: true }));
        await batch.commit();
      }
    }
  },

  _scheduleRetry() {
    clearTimeout(this._retryTimer);
    const d = this._retryDelay;
    this._retryDelay = Math.min(d * 2, 60000);
    this._retryTimer = setTimeout(() => {
      if (this.currentUser && typeof state !== 'undefined' && !this._wiping) this.saveToCloud(state);
    }, d);
  },

  _updateLoginUI(user) {
    const isOnline = navigator.onLine;
    const btn = document.getElementById('settingsGoogleBtn');
    const text = document.getElementById('settingsGoogleBtnText');
    const statusEl = document.getElementById('settingsSyncStatus');
    const emailEl = document.getElementById('settingsSyncEmail');
    const headerStatus = document.getElementById('syncStatus');

    if (!isOnline) {
      if (headerStatus) headerStatus.innerHTML = `<i class="fa-solid fa-wifi-slash text-amber-300"></i> أوفلاين (محلي 100%)`;
    }

    if (user) {
      if (text) text.textContent = 'تسجيل الخروج';
      if (btn) {
        btn.classList.remove('bg-white', 'text-blue-700', 'border-blue-300', 'hover:bg-blue-50');
        btn.classList.add('bg-rose-50', 'text-rose-700', 'border-rose-300', 'hover:bg-rose-100');
      }
      if (statusEl) {
        if (!isOnline) statusEl.innerHTML = `<span class="text-amber-600 font-bold"><i class="fa-solid fa-cloud-slash"></i> غير متصل</span>`;
        else if (this._isSyncing) statusEl.innerHTML = `<span class="text-blue-600 font-bold"><i class="fa-solid fa-rotate fa-spin"></i> جاري المزامنة...</span>`;
        else if (this._hasPendingUpload) statusEl.innerHTML = `<span class="text-amber-600 font-bold"><i class="fa-solid fa-clock"></i> بانتظار الإرسال</span>`;
        else statusEl.innerHTML = `<span class="text-emerald-600 font-bold"><i class="fa-solid fa-cloud"></i> متزامن</span>`;
      }
      if (emailEl) emailEl.textContent = user.email || '';
      if (headerStatus && isOnline) {
        headerStatus.innerHTML = this._isSyncing
          ? `<i class="fa-solid fa-rotate fa-spin text-sky-300"></i> جاري المزامنة...`
          : (this._hasPendingUpload
            ? `<i class="fa-solid fa-clock text-amber-300"></i> بانتظار الإرسال`
            : `<i class="fa-solid fa-cloud text-emerald-300"></i> متزامن`);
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

  async saveToCloud(data) {
    if (this._wiping) return false;
    if (!this.currentUser || !window.firebaseDB) return false;
    const wipeAt = await this._peekWipe(false);
    if (wipeAt) { await this.applyRemoteWipe(wipeAt); return false; }
    if (!navigator.onLine) {
      this._hasPendingUpload = true;
      this._pendingSave = data;
      this._updateLoginUI(this.currentUser);
      return false;
    }
    if (this._isSyncing || this._isRemoteUpdate) {
      this._pendingSave = data;
      if (!this._isRemoteUpdate) this._hasPendingUpload = true;
      return false;
    }

    this._isSyncing = true;
    this._updateLoginUI(this.currentUser);
    let ok = true;
    try {
      await this._mirrorCollections(data);
      this._hasPendingUpload = false;
      this._retryDelay = 4000;
    } catch (e) {
      console.error('Firebase Save Error:', e);
      ok = false;
      this._hasPendingUpload = true;
      this._scheduleRetry();
    }
    this._isSyncing = false;
    this._updateLoginUI(this.currentUser);

    if (this._pendingSave && !this._wiping) {
      const pending = this._pendingSave;
      this._pendingSave = null;
      setTimeout(() => this.saveToCloud(pending), 250);
    }
    return ok;
  },

  async loadFromCloud(uid) {
    if (!navigator.onLine || !window.firebaseDB || typeof state === 'undefined' || this._wiping) return;
    const wipeAt = await this._peekWipe(true);
    if (wipeAt) { await this.applyRemoteWipe(wipeAt); return; }

    this._isSyncing = true;
    this._updateLoginUI(this.currentUser);
    let loaded = false;

    try {
      const base = window.firebaseDB.collection('users').doc(uid);
      const [settingsDoc, ...snaps] = await Promise.all([
        this._settingsRef(uid).get(),
        ...this._syncCollections.map((col) => base.collection(col).get())
      ]);

      let hasCloudData = false;
      this._syncCollections.forEach((key, i) => {
        const snap = snaps[i];
        if (!snap || snap.empty) return;
        state[key] = this._mergeById(Array.isArray(state[key]) ? state[key] : [], snap.docs.map((d) => {
          const body = d.data() || {};
          if (body.id == null) body.id = d.id;
          return body;
        }));
        hasCloudData = true;
      });
      if (!state._knownCloudIds) state._knownCloudIds = {};
      this._syncCollections.forEach((key) => {
        state._knownCloudIds[key] = (state[key] || []).filter((it) => it && it.id != null).map((it) => String(it.id));
      });

      let settingsApplied = false;
      if (settingsDoc.exists) settingsApplied = this._applyRemoteSettings(settingsDoc.data() || {}, true);
      this._loadedOnce = true;

      if (hasCloudData || settingsApplied) {
        if (window.AshourDB && typeof AshourDB.save === 'function') await AshourDB.save(state);
        if (typeof ensureCookieProducts === 'function') await ensureCookieProducts();
        if (typeof refreshCategoryWidgets === 'function') refreshCategoryWidgets();
        if (typeof initPOSCategories === 'function') initPOSCategories();
        if (typeof renderAll === 'function') renderAll();
        if (typeof captureCloudFingerprint === 'function') captureCloudFingerprint();
        if (typeof toast === 'function') toast('تم تحديث البيانات من السحابة', 'info');
      } else if (typeof captureCloudFingerprint === 'function') {
        captureCloudFingerprint();
      }
      loaded = true;
    } catch (e) {
      console.error('Firebase Load Error:', e);
      this._hasPendingUpload = true;
    } finally {
      this._isSyncing = false;
      this._updateLoginUI(this.currentUser);
    }

    if (loaded && !this._wiping) await this.saveToCloud(state);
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
