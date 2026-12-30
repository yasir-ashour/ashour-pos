// firebase-sync.js — مزامنة ذكية بين الأجهزة (المرحلة 2: Delta Sync + 4 مستمعات + طابور IndexedDB + Mutex + Delta Upload)
window.isAshourDesktopPrintHost = function () {
  const ua = String(navigator.userAgent || '');
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const wideScreen = window.matchMedia && window.matchMedia('(min-width: 1025px)').matches;
  return !isMobile && !!wideScreen;
};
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
  _printHostHeartbeatTimer: null,
  _printHostRef: null,
  _printHostPageHideHandler: null,
  _printHostVisibilityHandler: null,
  _printHostId: null,
  _settingsFp: null,
  _retryTimer: null,
  _deltaPollTimer: null,
  _retryDelay: 4000,
  _replacing: false,
  _wipingRemote: false,
  _wiping: false,
  _loadingCloud: false,
  _loadInflight: null,
  _activeSave: null,
  _tail: Promise.resolve(),
  _mutexChain: Promise.resolve(),
  _quotaBlocked: false,
  _listenUid: null,
  _firstCols: null,
  _failedCols: new Set(),
  _settingsFirst: false,
  _tombSet: new Set(),
  _cloudDocMap: new Map(),
  _lastError: '',
  _syncCollections: [
    'clients', 'products', 'invoices', 'payments', 'returns',
    'purchases', 'companyPayments', 'orders',
    'personDebts', 'companies', 'directSales',
    'noInvoiceItems', 'heldInvoices', 'refunds', 'dailyCloses',
    'tombstones'
  ],
  // مزامنة فورية كاملة للبيانات التشغيلية (مقيدة بـ _serverTs بدون includeMetadataChanges لتقليل القراءات)
  _realtimeCols: ['invoices', 'clients', 'products', 'payments', 'returns', 'orders', 'directSales', 'tombstones'],
  _dateBoundedCols: ['invoices', 'directSales'],
  _priorityMap: {
    invoices: 1,
    payments: 1,
    returns: 1,
    clients: 1,
    companies: 1,
    purchases: 1,
    companyPayments: 1,
    tombstones: 1,
    products: 2,
    directSales: 2
  },

  _priorityOf(col) {
    return this._priorityMap[col] || 3;
  },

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

  // 2.14 توحيد الطابع الزمني updatedAt مع دعم _localTs القديم
  _touched(item) {
    if (!item || typeof item !== 'object') return 0;
    return Math.max(
      Number(item.updatedAt) || 0,
      Number(item._localTs) || 0,
      Number(item.deletedAt) || 0,
      Number(item.ts) || 0
    );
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
    delete c._cloudFail;
    delete c._cloudBlocked;
    // منع رفع أرقام سالبة أو غير صالحة للحقول المحمية بقواعد Firestore
    ['total', 'paid', 'remaining', 'amount', 'actualCash', 'expectedCash'].forEach((field) => {
      if (!(field in c)) return;
      const n = Number(c[field]);
      if (!Number.isFinite(n) || n < 0) c[field] = 0;
      else c[field] = n;
    });
    const ts = this._touched(item) || Date.now();
    c.updatedAt = Number(c.updatedAt) || ts;
    c._localTs = Number(c._localTs) || c.updatedAt;
    return c;
  },

  _fp(item) {
    const c = { ...item };
    delete c._mirroredAt;
    delete c._isDirty;
    delete c._cloudFail;
    delete c._cloudBlocked;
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
      const now = Date.now();
      state.clients.unshift({
        id: 'c1', name: 'زبون نقدي مباشر', type: 'retail', phone: '-', address: '-',
        openingDebt: 0, customPrices: {}, creditLimit: 0, _isDirty: true, _localTs: now, updatedAt: now
      });
    }
  },

  // 2.2 حفظ واسترجاع آخر وقت مزامنة لكل مجموعة
  _syncMapKey(uid) {
    return 'ashour_last_sync_v3_' + String(uid || 'anon');
  },
  _extractServerTs(data) {
    if (!data || !data._serverTs) return 0;
    if (typeof data._serverTs.toMillis === 'function') return data._serverTs.toMillis();
    if (typeof data._serverTs.seconds === 'number') return data._serverTs.seconds * 1000;
    const n = Number(data._serverTs);
    return Number.isFinite(n) ? n : 0;
  },
  _getLastSyncMap(uid) {
    try {
      const raw = localStorage.getItem(this._syncMapKey(uid));
      const parsed = raw ? JSON.parse(raw) : {};
      return (parsed && typeof parsed === 'object') ? parsed : {};
    } catch (_) { return {}; }
  },
  _clearLastSyncTs(uid, col) {
    if (!uid || !col) return;
    try {
      const map = this._getLastSyncMap(uid);
      delete map[col];
      localStorage.setItem(this._syncMapKey(uid), JSON.stringify(map));
    } catch (_) {}
  },
  _setLastSyncTs(uid, col, ts) {
    if (!uid || !col || !(ts > 0)) return;
    try {
      const map = this._getLastSyncMap(uid);
      if ((Number(map[col]) || 0) < ts) {
        map[col] = ts;
        localStorage.setItem(this._syncMapKey(uid), JSON.stringify(map));
      }
    } catch (_) {}
  },

  _rememberCloudDoc(col, docData) {
    if (!col || !docData || docData.id == null) return;
    const clean = this._cleanForCloud(docData);
    this._cloudDocMap.set(col + ':' + String(docData.id), clean);
    if (typeof _cloudFp !== 'undefined' && _cloudFp && typeof itemCloudFingerprint === 'function') {
      _cloudFp.set(col + ':' + String(docData.id), itemCloudFingerprint(docData));
    }
  },

  // 1.5 + 2.14 دمج السجلات باستخدام updatedAt/_localTs مع إعادة بناء الكائن من السحابة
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
      if (collectionName) this._rememberCloudDoc(collectionName, remote);
      const key = String(remote.id);
      const local = map.get(key);
      const localTs = this._touched(local);
      const remoteTs = this._touched(remote);
      const specialMerge = local && typeof window.mergeSyncedRecord === 'function'
        ? window.mergeSyncedRecord(local, remote, collectionName, remoteTs >= localTs)
        : null;
      const specialNeedsPush = !!(specialMerge && specialMerge.changed);
      const specialMergeTs = Math.max(localTs, remoteTs) + 1;

      if (!local || typeof local !== 'object') {
        const fresh = this._normalizeProductPrices({ ...remote });
        delete fresh._isDirty;
        fresh._mirroredAt = Math.max(Date.now(), this._touched(fresh));
        map.set(key, fresh);
        return;
      }

      if (localTs > remoteTs) {
        if (specialMerge) Object.assign(local, specialMerge.fields);
        if (specialNeedsPush) {
          local._isDirty = true;
          local._localTs = specialMergeTs;
          local.updatedAt = specialMergeTs;
          delete local._mirroredAt;
        }
        // التعديل المحلي أحدث: لا يجوز لحذف قديم من جهاز آخر أن يمحوه
        if (remote.isDeleted && !local.isDeleted) {
          // الأرشفة السحابية نهائية حتى لو كانت بيانات الجهاز المحلي أحدث زمنياً.
          // نحافظ على حقول السجل المحلية الأحدث، لكن ننسخ علامة الأرشفة قبل رفعها.
          local.isDeleted = true;
          local.deletedAt = Math.max(Number(remote.deletedAt) || 0, Number(local.deletedAt) || 0, Date.now());
          local._isDirty = true;
          const now = Date.now();
          local._localTs = now;
          local.updatedAt = now;
          delete local._mirroredAt;
        }
        return;
      }

      const merged = { ...remote };
      if (specialMerge) Object.assign(merged, specialMerge.fields);
      // لا يُعتمد حقل settled أو debtClosed من المزامنة كحقيقة نهائية؛ يُعاد حسابهما محلياً من الدفعات والمرتجعات
      if (collectionName === 'invoices') {
        merged.settled = Number(local.settled) || 0;
        merged.debtClosed = !!local.debtClosed;
      }
      if (remote.isDeleted || local.isDeleted) {
        // الحذف نهائي عبر الأجهزة حتى لا يعيد جهاز آخر إحياء سجل محذوف
        merged.isDeleted = true;
        merged.deletedAt = Math.max(Number(remote.deletedAt) || 0, Number(local.deletedAt) || 0, Date.now());
      } else {
        delete merged.isDeleted;
        delete merged.deletedAt;
      }
      if (specialNeedsPush) {
        merged._isDirty = true;
        merged._localTs = specialMergeTs;
        merged.updatedAt = specialMergeTs;
      } else {
        delete merged._isDirty;
      }
      merged._mirroredAt = Math.max(Date.now(), this._touched(merged));
      map.set(key, this._normalizeProductPrices(merged));
    });
    return Array.from(map.values());
  },

  _isQuotaError(err) {
    const code = String((err && err.code) || '');
    const msg = String((err && (err.message || err)) || '');
    return /resource-exhausted|quota exceeded/i.test(code + ' ' + msg);
  },

  _stopForQuota(err) {
    if (!this._isQuotaError(err)) return false;
    this._quotaBlocked = true;
    this._lastError = 'تجاوز حد القراءات اليومي. بياناتك محفوظة على الجهاز، والمزامنة تعود بعد تجدد الحد أو عند الضغط على إعادة المحاولة.';
    clearTimeout(this._retryTimer);
    clearInterval(this._deltaPollTimer);
    this.stopRealtimeListener();
    this._updateLoginUI(this.currentUser);
    if (typeof toast === 'function') toast('توقفت المزامنة: حد القراءات اليومي', 'warning');
    return true;
  },

  // 2.9 Mutex Lock لمنع تداخل عمليات المزامنة
  async _withMutex(fn) {
    if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
      return navigator.locks.request('ashour_sync_lock', { mode: 'exclusive' }, () => fn());
    }
    const prev = this._mutexChain;
    let release;
    this._mutexChain = new Promise((res) => { release = res; });
    await prev.catch(() => {});
    try {
      return await fn();
    } finally {
      release();
    }
  },

  // 2.1 التأكد من تفعيل Firestore IndexedDB Persistence
  _ensurePersistence() {
    if (window._firestorePersistenceReady || !window.firebaseDB || typeof window.firebaseDB.enablePersistence !== 'function') return;
    window._firestorePersistenceReady = true;
    /* index.html يفعّلها مسبقاً. في Firebase 8 الاستدعاء الثاني يرمي استثناءً متزامناً
       (failed-precondition) كان يوقف init() قبل ربط حالة الحساب، فلا يعرف التطبيق أنك سجّلت الدخول. */
    try {
      const p = window.firebaseDB.enablePersistence({ synchronizeTabs: true });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  },

  init() {
    const auth = window.firebaseAuth;
    if (!auth) { setTimeout(() => this.init(), 500); return; }
    if (this._initialized) return;
    this._initialized = true;
    this._ensurePersistence();
    if (typeof auth.getRedirectResult === 'function') {
      auth.getRedirectResult().then((res) => {
        let wasRedir = false;
        try { wasRedir = sessionStorage.getItem('ashour_auth_redirecting') === '1'; sessionStorage.removeItem('ashour_auth_redirecting'); } catch (_) {}
        if (wasRedir && (!res || !res.user) && !auth.currentUser && typeof Swal !== 'undefined') {
          Swal.fire({
            icon: 'info',
            title: 'حظر المتصفح جلسة الدخول في وضع التطبيق',
            html: 'بسبب اختلاف النطاق بين <b>github.io</b> و<b>firebaseapp.com</b>، يمنع Chrome إكمال دخول Redirect داخل التطبيق المثبّت.<br><br>افتح الموقع في <b>متصفح Chrome العادي</b> لتسجيل الدخول، أو انشر الموقع على <b>ashour-pos.firebaseapp.com</b>.',
            confirmButtonColor: '#0F5C4E'
          });
        }
      }).catch((err) => {
        try { sessionStorage.removeItem('ashour_auth_redirecting'); } catch (_) {}
        if (err && err.code && err.code !== 'auth/popup-closed-by-user') console.warn('redirect auth:', err);
      });
    }

    window.firebaseOnAuthStateChanged(async (user) => {
      const sameUser = !!(user && this.currentUser && user.uid === this.currentUser.uid);
      this.currentUser = user;
      this._updateLoginUI(user);
      if (user) {
        if (this._quotaBlocked) return;
        if (sameUser && this._loadedOnce && this._unsubscribes.length) return;
        if (!sameUser) {
          this._settingsFp = null;
          this._loadedOnce = false;
          this._cloudDocMap.clear();
        }
        await this.loadDataBundleIfAvailable(user.uid);
        if (navigator.onLine) {
          this.startRealtimeListener(user.uid);
        } else {
          this._hasPendingUpload = true;
          this._updateLoginUI(user);
        }
      } else {
        this.stopRealtimeListener();
        this._listenUid = null;
        this._loadedOnce = false;
      }
    });

    window.addEventListener('online', async () => {
      this._updateLoginUI(this.currentUser);
      if (!this.currentUser || typeof state === 'undefined' || this._quotaBlocked) return;
      if (!this._unsubscribes.length) {
        this.startRealtimeListener(this.currentUser.uid);
      } else if (this._loadedOnce) {
        await this._pullDeltaCollections(this.currentUser.uid, false);
        const ok = await this.saveToCloud(state);
        if (ok && typeof toast === 'function') toast('تمت مزامنة البيانات بعد عودة الاتصال', 'success');
      }
    });

    window.addEventListener('offline', () => {
      this._updateLoginUI(this.currentUser);
      if (typeof toast === 'function') toast('وضع عدم الاتصال: العمل مستمر محلياً 100%', 'info');
    });

    document.addEventListener('visibilitychange', () => {
      if (!this.currentUser || typeof state === 'undefined' || this._quotaBlocked || !navigator.onLine) return;
      if (document.visibilityState === 'hidden') {
        this.saveToCloud(state).catch(() => {});
      } else if (document.visibilityState === 'visible') {
        if (!this._unsubscribes.length) {
          this.startRealtimeListener(this.currentUser.uid);
        } else if (this._loadedOnce) {
          this._pullDeltaCollections(this.currentUser.uid, false).catch(() => {});
          this.saveToCloud(state).catch(() => {});
        }
      }
    });

    window.addEventListener('pagehide', () => {
      if (!this.currentUser || typeof state === 'undefined' || this._quotaBlocked || !navigator.onLine) return;
      this.saveToCloud(state).catch(() => {});
    });
  },

  // 2.4 تحميل حزمة البيانات الأولية (Data Bundle) لتقليل القراءات عند التشغيل الأول
  async loadDataBundleIfAvailable(uid) {
    if (!uid || typeof state === 'undefined') return false;
    const bundleFlag = 'ashour_bundle_loaded_' + uid;
    if (localStorage.getItem(bundleFlag)) return false;
    const hasLocal = (Array.isArray(state.products) && state.products.length > 0) ||
      (Array.isArray(state.invoices) && state.invoices.length > 0) ||
      (Array.isArray(state.clients) && state.clients.length > 1);
    if (hasLocal) return false;

    try {
      const res = await fetch('./data-bundle.json', { cache: 'no-store' });
      if (!res || !res.ok) return false;
      let raw = await res.json();
      if (raw && raw.compressed && raw.lz && typeof window.LZString !== 'undefined') {
        raw = JSON.parse(window.LZString.decompressFromUTF16(raw.lz) || '{}');
      }
      if (!raw || typeof raw !== 'object') return false;
      const genTs = Number(raw.generatedAt) || Date.now();
      this._syncCollections.forEach((col) => {
        if (!Array.isArray(raw[col])) return;
        state[col] = this._mergeById(state[col] || [], raw[col], col);
        this._setLastSyncTs(uid, col, genTs);
      });
      this._applyTombstones();
      this._ensureCashClient();
      if (window.AshourDB && typeof AshourDB.save === 'function') await AshourDB.save(state);
      localStorage.setItem(bundleFlag, String(genTs));
      if (typeof renderAll === 'function') renderAll();
      return true;
    } catch (_) {
      return false;
    }
  },

  exportDataBundle(compressed = true) {
    if (typeof state === 'undefined') return null;
    const payload = { generatedAt: Date.now() };
    this._syncCollections.forEach((col) => {
      payload[col] = (Array.isArray(state[col]) ? state[col] : []).map((it) => this._cleanForCloud(it));
    });
    const out = (compressed && typeof window.LZString !== 'undefined')
      ? { compressed: true, generatedAt: payload.generatedAt, lz: window.LZString.compressToUTF16(JSON.stringify(payload)) }
      : payload;
    const blob = new Blob([JSON.stringify(out)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'data-bundle.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return out;
  },

  _kickLegacySweep(uid, key, colRef, legacyKey) {
    if (!this._sweepInflight) this._sweepInflight = new Set();
    if (!this._sweepSessionDone) this._sweepSessionDone = new Set();
    const sKey = String(uid) + ':' + String(key);
    if (this._sweepSessionDone.has(sKey) || this._sweepInflight.has(key) || !colRef) return;
    this._sweepSessionDone.add(sKey);
    this._sweepInflight.add(key);
    this._sweepCollectionMissingServerTs(uid, key, colRef, legacyKey).catch((err) => {
      console.error('legacy sweep ' + key, err);
      this._stopForQuota(err);
    }).finally(() => {
      if (this._sweepInflight) this._sweepInflight.delete(key);
    });
  },

  async _readAllDocs(colRef) {
    const FieldPath = window.firebase && window.firebase.firestore && window.firebase.firestore.FieldPath;
    const out = [];
    let cursor = null;
    let guard = 0;
    while (guard < 80) {
      guard += 1;
      let q = FieldPath ? colRef.orderBy(FieldPath.documentId()).limit(400) : colRef.limit(400);
      if (cursor) q = q.startAfter(cursor);
      const snap = await q.get();
      if (!snap || snap.empty) break;
      snap.forEach((d) => {
        const x = d.data() || {};
        if (x.id == null) x.id = d.id;
        out.push(x);
      });
      if (snap.size < 400 || !snap.docs || !snap.docs.length) break;
      cursor = snap.docs[snap.docs.length - 1];
    }
    return out;
  },

  async _sweepCollectionMissingServerTs(uid, key, colRef, legacyKey) {
    if (this._wiping || this._wipingRemote || typeof state === 'undefined') return;
    const incoming = await this._readAllDocs(colRef);
    if (!Array.isArray(state[key])) state[key] = [];
    if (incoming.length) state[key] = this._mergeById(state[key], incoming, key);
    try { localStorage.setItem(legacyKey, '1'); } catch (_) {}
    this._afterFinancialMerge();
  },

  async _fetchOlderByTs(colRef, key, cutoff) {
    if (typeof state === 'undefined' || !colRef) return;
    let cursor = null;
    let guard = 0;
    while (guard < 50) {
      guard += 1;
      let oldQuery = colRef.where('ts', '<', cutoff).orderBy('ts', 'asc').limit(400);
      if (cursor) oldQuery = oldQuery.startAfter(cursor);
      const snap = await oldQuery.get();
      if (!snap || snap.empty || this._wiping || this._wipingRemote) break;
      const incoming = [];
      snap.forEach((d) => {
        const x = d.data() || {};
        if (x.id == null) x.id = d.id;
        incoming.push(x);
      });
      if (!Array.isArray(state[key])) state[key] = [];
      if (incoming.length) state[key] = this._mergeById(state[key], incoming, key);
      if (snap.size < 400 || !snap.docs || !snap.docs.length) break;
      cursor = snap.docs[snap.docs.length - 1];
    }
    this._afterFinancialMerge();
  },

  _afterFinancialMerge() {
    clearTimeout(this._financeMergeTimer);
    this._financeMergeTimer = setTimeout(() => {
      if (typeof state === 'undefined' || this._wiping) return;
      this._applyTombstones();
      let healed = false;
      const uid = this.currentUser && this.currentUser.uid;
      const healFlag = uid ? ('ashour_dup_clients_healed_v1_' + uid) : '';
      let alreadyHealed = false;
      try { alreadyHealed = !!(healFlag && localStorage.getItem(healFlag) === '1'); } catch (_) {}
      if (!alreadyHealed && this._forceHealDuplicatesOnce) {
        this._forceHealDuplicatesOnce = false;
        healed = this._healDuplicateClients();
        if (healFlag) { try { localStorage.setItem(healFlag, '1'); } catch (_) {} }
      }
      if (typeof window.recalculateAllClientAllocationsLocal === 'function') {
        try { window.recalculateAllClientAllocationsLocal(); } catch (e) { console.error('recalculate reconciled receivables', e); }
      }
      if (window.AshourDB && typeof AshourDB.save === 'function') AshourDB.save(state).catch(() => {});
      if (this._loadedOnce) this._scheduleRemoteRefresh(false);
      if (!this._financeNoticeShown && typeof toast === 'function') {
        this._financeNoticeShown = true;
        toast('تمت مطابقة الفواتير والدفعات والمرتجعات من السحابة', 'success');
      }
      if (healed && this.currentUser && this._loadedOnce) this.saveToCloud(state).catch(() => {});
    }, 500);
  },

  _normClientKeyPart(value) {
    return String(value || '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ');
  },

  _healDuplicateClients() {
    if (typeof state === 'undefined' || !Array.isArray(state.clients)) return false;
    const groups = new Map();
    state.clients.forEach((c) => {
      if (!c || c.isDeleted || String(c.id) === 'c1') return;
      const name = this._normClientKeyPart(c.name);
      if (name.length < 8) return;
      const phoneDigits = String(c.phone || '').replace(/\D/g, '');
      const debt = Number(c.openingDebt) || 0;
      let key = '';
      if (phoneDigits.length >= 6) key = name + '|p:' + phoneDigits;
      else if (debt !== 0) key = name + '|od:' + String(debt);
      else return;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(c);
    });
    let changed = false;
    const now = Date.now();
    groups.forEach((list) => {
      if (list.length < 2) return;
      const debt0 = Number(list[0].openingDebt) || 0;
      if (!list.every((c) => (Number(c.openingDebt) || 0) === debt0)) return;
      const score = (c) => {
        const id = String(c.id);
        const n = (arr) => (Array.isArray(arr) ? arr : []).filter((x) => x && !x.isDeleted && String(x.clientId) === id).length;
        return n(state.invoices) * 4 + n(state.payments) * 2 + n(state.returns) + n(state.directSales);
      };
      list.sort((a, b) => score(b) - score(a) || String(a.id).localeCompare(String(b.id)));
      const keep = list[0];
      list.slice(1).forEach((dup) => {
        if (score(dup) === 0 && score(keep) === 0 && debt0 === 0) return;
        const from = String(dup.id);
        ['invoices', 'payments', 'returns', 'directSales', 'orders', 'noInvoiceItems'].forEach((col) => {
          (state[col] || []).forEach((item) => {
            if (!item || String(item.clientId) !== from) return;
            item.clientId = keep.id;
            if (item.clientName) item.clientName = keep.name;
            item._isDirty = true;
            item._localTs = now;
            item.updatedAt = now;
            delete item._mirroredAt;
            changed = true;
          });
        });
        if (dup.customPrices && typeof dup.customPrices === 'object') {
          keep.customPrices = Object.assign({}, dup.customPrices, keep.customPrices || {});
          keep._isDirty = true;
          keep._localTs = now;
          keep.updatedAt = now;
        }
        dup.isDeleted = true;
        dup.deletedAt = now;
        dup.deletedReason = 'merged_duplicate_client';
        dup.mergedInto = keep.id;
        dup._isDirty = true;
        dup._localTs = now;
        dup.updatedAt = now;
        delete dup._mirroredAt;
        changed = true;
      });
    });
    return changed;
  },

  // 2.2 + 2.5 + 2.6: 4 مستمعات مقيدة فقط (invoices, clients, settings, print_queue) + Delta get() للباقي
  startRealtimeListener(uid) {
    if (!window.firebaseDB || this._wiping || !uid || this._quotaBlocked) return;
    if (this._listenUid === uid && this._unsubscribes.length) return;
    this.stopRealtimeListener();
    this._listenUid = uid;
    this._firstCols = new Set();
    this._settingsFirst = false;
    const db = window.firebaseDB;
    const syncMap = this._getLastSyncMap(uid);

    clearTimeout(this._firstTimer);
    this._firstTimer = setTimeout(() => this._finishFirstLoad(), 12000);

    // المستمعان 1 و 2: الفواتير والزبائن (مقيدان بالزمن / آخر مزامنة + includeMetadataChanges)
    this._realtimeCols.forEach((key) => {
      let first = true;
      const colRef = db.collection('users').doc(uid).collection(key);
      let lastTs = Number(syncMap[key]) || 0;
      // إصلاح تلقائي للابتوب وجهاز الشريك: إذا كان عدد العناصر المحلية شبه فارغ رغم وجود مؤشر قديم،
      // نُصفّر lastTs لهذا القسم فوراً لجلب جميع المنتجات والزبائن والفواتير القديمة من السحابة!
      if (lastTs > 0 && typeof state !== 'undefined') {
        // لا نُصفّر مؤشر المزامنة لمجرد قلة السجلات؛ نُصفّر فقط إذا فُقد التخزين المحلي كلياً
        const activeProducts = Array.isArray(state.products) ? state.products.filter((x) => x && !x.isDeleted).length : 0;
        const activeClients = Array.isArray(state.clients) ? state.clients.filter((x) => x && !x.isDeleted && String(x.id) !== 'c1').length : 0;
        const localWiped = activeProducts === 0 && activeClients === 0;
        if (localWiped) {
          lastTs = 0;
          try { delete syncMap[key]; } catch (_) {}
          this._clearLastSyncTs(uid, key);
        }
      }
      const legacyKey = 'ashour_legacy_server_ts_sweep_v1_' + uid + '_' + key;
      let legacySweepDone = false;
      try { legacySweepDone = localStorage.getItem(legacyKey) === '1'; } catch (_) {}
      const needsLegacySweep = lastTs > 0 && !legacySweepDone;
      if (needsLegacySweep) {
        this._kickLegacySweep(uid, key, colRef, legacyKey);
      } else if (lastTs === 0 && !legacySweepDone) {
        // على التشغيل الأول يغطي الاستعلام الأساسي (+ الأرشيف الأقدم للفواتير) كامل المجموعة مرة واحدة
        try { localStorage.setItem(legacyKey, '1'); } catch (_) {}
      }
      let queryRef = colRef;
      if (lastTs > 0) {
        // استعلام بتوقيت الخادم _serverTs فقط بدون إعادة تنزيل آخر 24 ساعة
        queryRef = colRef.where('_serverTs', '>=', new Date(Math.max(0, lastTs - 5000)));
      } else if (key === 'invoices' || key === 'directSales') {
        const cutoff = Date.now() - (45 * 86400000);
        queryRef = colRef.where('ts', '>=', cutoff);
        // الفواتير المسددة قديماً تبقى جزءاً من إجمالي المشتريات. لا نفلتر بحقل remaining لأنه رقم محسوب ويتأخر عن الحقيقة.
        this._fetchOlderByTs(colRef, key, cutoff).catch((err) => {
          console.error('older archive ' + key, err);
          if (!this._failedCols) this._failedCols = new Set();
          this._failedCols.add(key + ':archive');
          this._lastError = 'تعذر جلب السجلات الأقدم: ' + ((err && (err.message || err.code)) || '');
          this._updateLoginUI(this.currentUser);
          this._stopForQuota(err);
        });
      }

      const unsub = queryRef.onSnapshot((snap) => {
        if (this._wiping || this._wipingRemote || typeof state === 'undefined') return;
        const isFirst = first;
        first = false;
        if (snap.metadata && snap.metadata.fromCache && this._loadedOnce && !snap.docChanges().length) return;

        if (!Array.isArray(state[key])) state[key] = [];
        let changed = false;
        let maxTs = Number(syncMap[key]) || 0;

        snap.docChanges().forEach((change) => {
          if (change.doc.metadata.hasPendingWrites) return;
          const data = change.doc.data() || {};
          if (data.id == null) data.id = change.doc.id;
          const st = this._extractServerTs(data);
          if (st > maxTs) maxTs = st;

          const arr = state[key];
          const idx = arr.findIndex((x) => String(x.id) === String(data.id));
          if (change.type === 'removed') {
            // خروج السجل من نافذة الاستعلام ليس حذفاً. الحذف الحقيقي يصل عبر isDeleted أو شاهد tombstone.
            // حذف محلي هنا كان يسقط فواتير ودفعات ما زالت موجودة على الجهاز الآخر.
            return;
          } else if (this._isTombstoned(key, data.id)) {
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

        if (!snap.metadata.fromCache && maxTs > 0) {
          this._setLastSyncTs(uid, key, maxTs);
        }
        if (!snap.metadata.fromCache && this._failedCols) this._failedCols.delete(key);
        if (isFirst) this._noteFirstCol(key);
        if (changed && (!isFirst || this._loadedOnce)) {
          if (key === 'tombstones') this._applyTombstones();
          if (['clients', 'invoices', 'payments', 'returns', 'directSales', 'tombstones'].includes(key) &&
              typeof window.recalculateAllClientAllocationsLocal === 'function') {
            try { window.recalculateAllClientAllocationsLocal(); } catch (e) { console.error('recalculate remote receivables', e); }
          }
          this._scheduleRemoteRefresh(true);
        }
      }, (err) => {
        console.error('listen ' + key, err);
        if (!this._failedCols) this._failedCols = new Set();
        this._failedCols.add(key);
        if (this._stopForQuota(err)) return;
        this._lastError = 'تعذر الاستماع للمجموعة (' + key + '): ' + ((err && (err.message || err.code)) || 'خطأ اتصال');
        this._updateLoginUI(this.currentUser);
      });
      this._unsubscribes.push(unsub);
    });

    // المستمع 3: الإعدادات (وثيقة واحدة)
    this._startSettingsListener(uid);
    // المستمع 4: طابور الطباعة (على اللابتوب فقط)
    this.startPrintListener(uid);

    // جلب Delta لباقي المجموعات عند البدء ثم كل دقيقتين (مقيد بـ _serverTs)
    this._pullDeltaCollections(uid, true).catch(() => {});
    clearInterval(this._deltaPollTimer);
    this._deltaPollTimer = setInterval(() => {
      if (document.hidden) return;
      if (navigator.onLine && this.currentUser && !this._quotaBlocked && !this._wiping) {
        this._pullDeltaCollections(this.currentUser.uid, false).catch(() => {});
      }
    }, 120000);
  },

  async _pullDeltaCollections(uid, notifyFirst) {
    if (!window.firebaseDB || !uid || this._wiping || this._wipingRemote || this._quotaBlocked || !navigator.onLine) return false;
    const db = window.firebaseDB;
    const syncMap = this._getLastSyncMap(uid);
    const deltaCols = this._syncCollections.filter((k) => !this._realtimeCols.includes(k));
    let anyChanged = false;
    let tombChanged = false;

    const fetchCol = async (key) => {
      const colRef = db.collection('users').doc(uid).collection(key);
      let lastTs = Number(syncMap[key]) || 0;
      let q = colRef;
      if (lastTs > 0) {
        q = colRef.where('_serverTs', '>=', new Date(Math.max(0, lastTs - 5000)));
      } else if (this._dateBoundedCols.includes(key)) {
        const cutoff = Date.now() - (60 * 86400000);
        q = colRef.where('ts', '>=', cutoff);
        this._fetchOlderByTs(colRef, key, cutoff).catch((err) => {
          console.error('older archive delta ' + key, err);
          this._stopForQuota(err);
        });
      }
      const snap = await q.get();
      if (!Array.isArray(state[key])) state[key] = [];
      let maxTs = lastTs;
      const incoming = [];
      snap.forEach((doc) => {
        const d = doc.data();
        if (!d) return;
        if (d.id == null) d.id = doc.id;
        const st = this._extractServerTs(d);
        if (st > maxTs) maxTs = st;
        incoming.push(d);
      });
      if (incoming.length) {
        const beforeLen = state[key].length;
        // Compare every incoming record against its current local version by ID.
        // Looking only at the first 50 records can hide edits to older/later records
        // and prevent the UI/local database from being refreshed on another device.
        const beforeById = new Map();
        state[key].forEach((item) => {
          if (item && item.id != null) beforeById.set(String(item.id), this._fp(item));
        });
        const incomingChanged = incoming.some((remote) => {
          if (!remote || remote.id == null) return false;
          if (key !== 'tombstones' && this._isTombstoned(key, remote.id)) {
            return beforeById.has(String(remote.id));
          }
          const oldFp = beforeById.get(String(remote.id));
          return oldFp === undefined || oldFp !== this._fp(remote);
        });
        state[key] = this._mergeById(state[key], incoming, key);
        if (state[key].length !== beforeLen || incomingChanged) {
          anyChanged = true;
          if (key === 'tombstones') tombChanged = true;
        }
      }
      if (maxTs > 0) this._setLastSyncTs(uid, key, maxTs);
      if (notifyFirst) this._noteFirstCol(key);
    };

    try {
      await Promise.all(deltaCols.map((k) => fetchCol(k).then(() => {
        if (this._failedCols) this._failedCols.delete(k);
      }).catch((err) => {
        console.error('delta pull ' + k, err);
        if (!this._failedCols) this._failedCols = new Set();
        this._failedCols.add(k);
        this._lastError = 'تعذر تحميل بعض المجموعات (' + Array.from(this._failedCols).join(', ') + '). اضغط إعادة المحاولة.';
        this._stopForQuota(err);
        this._updateLoginUI(this.currentUser);
      })));
      if (tombChanged) this._applyTombstones();
      if (anyChanged && typeof window.recalculateAllClientAllocationsLocal === 'function') {
        try { window.recalculateAllClientAllocationsLocal(); } catch (_) {}
      }
      if (anyChanged && this._loadedOnce) this._scheduleRemoteRefresh(true);
      return anyChanged;
    } catch (e) {
      this._stopForQuota(e);
      return false;
    }
  },

  // 2.3 زر "جلب الأرشيف الأقدم" لتحميل السجلات الأقدم من 45/60 يوماً عند الحاجة
  async fetchOlderArchive(daysBack = 90) {
    if (!this.currentUser || !window.firebaseDB) throw new Error('يرجى تسجيل الدخول أولاً');
    if (!navigator.onLine) throw new Error('لا يوجد اتصال بالإنترنت');
    const uid = this.currentUser.uid;
    const db = window.firebaseDB;
    const cursorKey = 'ashour_archive_cursor_' + uid;
    const defaultCursor = Date.now() - (45 * 86400000);
    const upperTs = Number(localStorage.getItem(cursorKey)) || defaultCursor;
    const lowerTs = Math.max(0, upperTs - (daysBack * 86400000));

    let fetchedCount = 0;
    await Promise.all(this._dateBoundedCols.map(async (col) => {
      const snap = await db.collection('users').doc(uid).collection(col)
        .where('ts', '>=', lowerTs)
        .where('ts', '<', upperTs)
        .get();
      const incoming = [];
      snap.forEach((doc) => { const d = doc.data(); if (d) incoming.push(d); });
      if (incoming.length) {
        fetchedCount += incoming.length;
        state[col] = this._mergeById(state[col] || [], incoming, col);
      }
    }));

    localStorage.setItem(cursorKey, String(lowerTs));
    this._applyTombstones();
    if (typeof window.recalculateAllClientAllocationsLocal === 'function') {
      try { window.recalculateAllClientAllocationsLocal(); } catch (e) { console.error('recalculate older archive', e); }
    }
    if (window.AshourDB && typeof AshourDB.save === 'function') await AshourDB.save(state);
    if (typeof safeRenderAll === 'function') safeRenderAll();
    else if (typeof renderAll === 'function') renderAll();
    return { fetchedCount, fromTs: lowerTs, toTs: upperTs };
  },

  async fetchOlderArchiveUI() {
    try {
      if (typeof toast === 'function') toast('جاري جلب الأرشيف الأقدم...', 'info');
      const res = await this.fetchOlderArchive(90);
      if (typeof toast === 'function') {
        toast(res.fetchedCount > 0 ? `تم جلب ${res.fetchedCount} سجل من الأرشيف الأقدم` : 'لا توجد سجلات أقدم في هذه الفترة (يمكنك الضغط مجدداً للرجوع أكثر)', res.fetchedCount > 0 ? 'success' : 'info');
      }
    } catch (e) {
      if (typeof toast === 'function') toast((e && e.message) || 'تعذر جلب الأرشيف', 'error');
    }
  },

  _noteFirstCol(key) {
    if (!this._firstCols) this._firstCols = new Set();
    this._firstCols.add(key);
    if (this._settingsFirst && this._firstCols.size >= this._syncCollections.length) this._finishFirstLoad();
  },

  async _finishFirstLoad() {
    if (this._loadedOnce || this._wiping || typeof state === 'undefined') return;
    clearTimeout(this._firstTimer);
    this._loadedOnce = true;
    if (this._pendingReplaceLocal) {
      const now = Date.now();
      this._syncCollections.forEach((key) => {
        const pending = Array.isArray(this._pendingReplaceLocal[key]) ? this._pendingReplaceLocal[key] : [];
        pending.forEach((item) => {
          if (!item || typeof item !== 'object') return;
          item._isDirty = true;
          item._localTs = now;
          item.updatedAt = now;
          delete item._mirroredAt;
        });
        if (pending.length) state[key] = this._mergeById(pending, state[key] || [], key);
      });
      this._pendingReplaceLocal = null;
      this._remoteReplacePending = false;
      if (typeof toast === 'function') toast('تم تحميل النسخة الجديدة مع حفظ العمليات المحلية التي لم تكن قد رُفعت.', 'success');
    }
    this._applyTombstones();
    this._ensureCashClient();
    if (typeof window.recalculateAllClientAllocationsLocal === 'function') {
      try { window.recalculateAllClientAllocationsLocal(); } catch (e) { console.error('recalculate initial receivables', e); }
    }
    if (window.AshourDB && typeof AshourDB.save === 'function') AshourDB.save(state).catch(() => {});
    if (typeof ensureCookieProducts === 'function') { try { ensureCookieProducts(); } catch (_) {} }
    if (typeof refreshCategoryWidgets === 'function') refreshCategoryWidgets();
    if (typeof initPOSCategories === 'function') initPOSCategories();
    if (typeof renderAll === 'function') renderAll();
    if (!this._quotaBlocked && typeof markChangedForCloud === 'function') markChangedForCloud();

    // 2.7 استرجاع أي عمليات معلقة في IndexedDB Sync Queue
    let hasQueued = false;
    if (window.AshourDB && typeof AshourDB.getSyncQueue === 'function') {
      try {
        const q = await AshourDB.getSyncQueue();
        hasQueued = Array.isArray(q) && q.length > 0;
      } catch (_) {}
    }

    const dirty = this._pendingUploadCount() > 0;
    if ((dirty || hasQueued || this._pendingSave) && this.currentUser && !this._quotaBlocked) {
      const p = this._pendingSave || state;
      this._pendingSave = null;
      this.saveToCloud(p);
    }
    this._updateLoginUI(this.currentUser);
  },

  stopRealtimeListener() {
    this._unsubscribes.forEach((u) => { try { u(); } catch (e) {} });
    this._unsubscribes = [];
    clearInterval(this._deltaPollTimer);
    this._deltaPollTimer = null;
    this._stopPrintHostHeartbeat();
    if (this._unsubscribeSettings) { try { this._unsubscribeSettings(); } catch (e) {} this._unsubscribeSettings = null; }
    if (this._unsubscribePrint) { try { this._unsubscribePrint(); } catch (e) {} this._unsubscribePrint = null; }
  },

  _stopPrintHostHeartbeat(markOffline = true) {
    clearInterval(this._printHostHeartbeatTimer);
    this._printHostHeartbeatTimer = null;
    if (this._printHostPageHideHandler) {
      window.removeEventListener('pagehide', this._printHostPageHideHandler);
      this._printHostPageHideHandler = null;
    }
    if (this._printHostVisibilityHandler) {
      document.removeEventListener('visibilitychange', this._printHostVisibilityHandler);
      this._printHostVisibilityHandler = null;
    }
    const ref = this._printHostRef;
    this._printHostRef = null;
    if (markOffline && ref) ref.set({ status: 'host_offline', lastSeen: Date.now(), visibility: 'hidden' }, { merge: true }).catch(() => {});
  },

  _listenLooseLog() { return; },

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
        const dirty = this._syncCollections.some((k) => (state[k] || []).some((it) => it && it._isDirty && !it._cloudBlocked));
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
      printSettings: (s.printSettings && typeof s.printSettings === 'object') ? s.printSettings : null,
      darkMode: !!s.darkMode,
      invoiceCounter: Number(s.invoiceCounter) || 1000,
      cloudEpoch: Number(s.cloudEpoch) || 0,
      reportsResetTs: Number(s.reportsResetTs) || 0,
      // PIN hashes are never synchronized in public store settings.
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
      printSettings: (r.printSettings && typeof r.printSettings === 'object') ? r.printSettings : null,
      darkMode: !!r.darkMode,
      invoiceCounter: Number(r.invoiceCounter) || 0,
      cloudEpoch: Number(r.cloudEpoch) || 0,
      reportsResetTs: Number(r.reportsResetTs) || 0,
      // PIN hashes are stored only in the server-protected security subcollection.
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


  _startSettingsListener(uid) {
    if (!window.firebaseDB) return;
    if (this._unsubscribeSettings) { try { this._unsubscribeSettings(); } catch (e) {} }
    this._unsubscribeSettings = this._settingsRef(uid).onSnapshot((doc) => {
      if (!this._settingsFirst) {
        this._settingsFirst = true;
        if (this._firstCols && this._firstCols.size >= this._syncCollections.length) this._finishFirstLoad();
      }
      if (!doc.exists || this._wiping || this._replacing || typeof state === 'undefined') return;
      if (doc.metadata && doc.metadata.fromCache && this._loadedOnce) return;
      const remote = doc.data() || {};
      if (doc.metadata.hasPendingWrites && !remote.wipeLock) return;
      if (navigator.onLine && !this._legacyPinCleaned && ('pinHash' in remote || 'pinSalt' in remote || 'pinLength' in remote || 'pinChangedByUser' in remote) && window.firebase && firebase.firestore && firebase.firestore.FieldValue) {
        this._legacyPinCleaned = true;
        const legacyDelete = firebase.firestore.FieldValue.delete();
        this._settingsRef(uid).update({
          pinHash: legacyDelete, pinSalt: legacyDelete, pinLength: legacyDelete, pinChangedByUser: legacyDelete
        }).catch(() => {});
      }
      const remoteEpoch = Number(remote.cloudEpoch) || 0;
      if (remote.wipeLock) {
        this._enterRemoteWipe(remoteEpoch, remote);
        return;
      }
      if (this._wipingRemote || remoteEpoch > (Number(state.cloudEpoch) || 0)) {
        this._wipingRemote = false;
        this._resyncFromListeners(remoteEpoch);
        return;
      }
      this._applyRemoteSettings(remote, false);
    }, (err) => {
      console.error('listen settings', err);
      if (!this._settingsFirst) {
        this._settingsFirst = true;
        if (this._firstCols && this._firstCols.size >= this._syncCollections.length) this._finishFirstLoad();
      }
      this._stopForQuota(err);
    });
  },

  _resyncFromListeners(remoteEpoch) {
    if (typeof state === 'undefined' || !this.currentUser) return;
    // احتفظ بالسجلات التي لم تُرفع من هذا الجهاز قبل تحميل نسخة الاستبدال الجديدة.
    if (this._remoteReplacePending) {
      const pending = {};
      this._syncCollections.forEach((key) => {
        pending[key] = (Array.isArray(state[key]) ? state[key] : []).filter((item) =>
          item && typeof item === 'object' && item._isDirty
        );
      });
      this._pendingReplaceLocal = pending;
    }
    this._syncCollections.forEach((key) => { state[key] = []; });
    state.tombstones = [];
    state.cart = [];
    if (remoteEpoch) state.cloudEpoch = remoteEpoch;
    this._tombSet = new Set();
    this._cloudDocMap.clear();
    try { localStorage.removeItem(this._syncMapKey(this.currentUser.uid)); } catch (_) {}
    if (typeof _cloudFp !== 'undefined') _cloudFp = new Map();
    this._loadedOnce = false;
    this._listenUid = null;
    this._settingsFirst = false;
    this.stopRealtimeListener();
    this.startRealtimeListener(this.currentUser.uid);
  },

  _enterRemoteWipe(remoteEpoch, remoteSettings) {
    if (typeof state === 'undefined') return;
    let hasLocalRecovery = false;
    try {
      const uid = this.currentUser && this.currentUser.uid;
      hasLocalRecovery = !!(uid && localStorage.getItem('ashour_full_replace_pending_' + uid));
    } catch (_) {}

    if (remoteSettings && remoteSettings.wipeMode === 'replace') {
      this._wipingRemote = true;
      this._pendingSave = null;
      this._remoteReplacePending = true;
      if (hasLocalRecovery) {
        // الجهاز الذي بدأ الاستعادة يحتفظ بنسخته المحلية ويستأنفها بإعادة استيراد النسخة الاحتياطية.
        this.stopRealtimeListener();
        if (typeof toast === 'function') toast('الاستعادة السحابية غير مكتملة؛ النسخة المحلية محفوظة. أعد استيراد النسخة الاحتياطية من هذا الجهاز لإكمالها.', 'warning');
      } else {
        // بقية الأجهزة تجمّد المزامنة فقط؛ لا تفرّغ بياناتها ولا تمسح طابور العمليات المحلية.
        if (window.AshourDB && typeof AshourDB.save === 'function') AshourDB.save(state).catch(() => {});
        if (typeof toast === 'function') toast('يجري استبدال النسخة على جهاز آخر؛ بيانات هذا الجهاز محفوظة مؤقتاً.', 'warning');
      }
      this._updateLoginUI(this.currentUser);
      return;
    }

    // التصفير الصريح (wipeMode=clear أو بيانات قديمة بلا وضع محدد) يبقى منفصلاً.
    this._wipingRemote = true;
    this._pendingSave = null;
    this._syncCollections.forEach((key) => { state[key] = []; });
    state.tombstones = [];
    state.cart = [];
    state.auditLog = [];
    if (remoteEpoch) state.cloudEpoch = remoteEpoch;
    this._tombSet = new Set();
    this._cloudDocMap.clear();
    if (typeof _cloudFp !== 'undefined') _cloudFp = new Map();
    if (window.AshourDB && typeof AshourDB.clearSyncQueue === 'function') AshourDB.clearSyncQueue();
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
    if (remote.printSettings && typeof remote.printSettings === 'object') state.printSettings = remote.printSettings;
    if (typeof remote.darkMode === 'boolean') state.darkMode = remote.darkMode;
    if (Number(remote.invoiceCounter) > 0) state.invoiceCounter = Math.max(Number(state.invoiceCounter) || 0, Number(remote.invoiceCounter));
    if (remoteEpoch) state.cloudEpoch = Math.max(Number(state.cloudEpoch) || 0, remoteEpoch);
    if (Number(remote.reportsResetTs) > (Number(state.reportsResetTs) || 0)) state.reportsResetTs = Number(remote.reportsResetTs);
    state.settingsUpdatedAt = remoteTs || state.settingsUpdatedAt || 0;
    if (typeof applyTheme === 'function') applyTheme(!!state.darkMode);
    if (typeof applyPrinterWidth === 'function') applyPrinterWidth(state.printerWidth);
    if (window.AshourPrinter && typeof window.AshourPrinter.apply === 'function') window.AshourPrinter.apply();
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
    const FieldValue = (window.firebase && window.firebase.firestore && window.firebase.firestore.FieldValue) ? window.firebase.firestore.FieldValue : null;
    const setPayload = { ...view, updatedAt: ts };
    if (FieldValue) setPayload._serverTs = FieldValue.serverTimestamp();
    await this._settingsRef(this.currentUser.uid).set(setPayload, { merge: true });
    data.settingsUpdatedAt = ts;
    this._settingsFp = this._settingsFingerprint();
  },

  startPrintListener(uid) {
    if (!window.firebaseDB || !uid) return;
    const ua = String(navigator.userAgent || '');
    const isMobileDevice = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
    if (isMobileDevice) return;

    if (this._unsubscribePrint) {
      this._unsubscribePrint();
      this._unsubscribePrint = null;
    }
    this._stopPrintHostHeartbeat(false);

    const db = window.firebaseDB;
    const userRef = db.collection('users').doc(uid);
    const queueCol = userRef.collection('print_queue');
    const hostRef = queueCol.doc('__ashour_laptop_host__');
    this._printHostRef = hostRef;

    try {
      this._printHostId = localStorage.getItem('ashour_print_host_id') || '';
      if (!this._printHostId) {
        this._printHostId = 'host_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
        localStorage.setItem('ashour_print_host_id', this._printHostId);
      }
    } catch (_) {
      this._printHostId = this._printHostId || ('host_' + Date.now());
    }

    const publishHostPresence = () => {
      if (!navigator.onLine || !this.currentUser || this.currentUser.uid !== uid) return;
      hostRef.set({
        status: 'host_online',
        hostId: this._printHostId,
        lastSeen: Date.now(),
        visibility: document.visibilityState || 'visible'
      }, { merge: true }).catch((err) => console.warn('print host heartbeat', err));
    };
    publishHostPresence();
    this._printHostHeartbeatTimer = setInterval(publishHostPresence, 120000);
    this._printHostVisibilityHandler = () => {
      publishHostPresence();
      if (document.visibilityState === 'visible') {
        setTimeout(() => {
          if (this.currentUser && this.currentUser.uid === uid) {
            if (this._unsubscribePrint) { try { this._unsubscribePrint(); } catch (_) {} this._unsubscribePrint = null; }
            this.startPrintListener(uid);
          }
        }, 250);
      }
    };
    this._printHostPageHideHandler = () => {
      hostRef.set({ status: 'host_offline', lastSeen: Date.now(), visibility: 'hidden' }, { merge: true }).catch(() => {});
    };
    document.addEventListener('visibilitychange', this._printHostVisibilityHandler);
    window.addEventListener('pagehide', this._printHostPageHideHandler);

    // حذف الطلبات القديمة فقط؛ لا نحذف مستند حضور اللابتوب.
    queueCol.where('createdAt', '<', Date.now() - 86400000).limit(30).get().then((oldSnap) => {
      if (!oldSnap || oldSnap.empty) return;
      const b = db.batch();
      oldSnap.docs.forEach((d) => { if (d.id !== '__ashour_laptop_host__') b.delete(d.ref); });
      b.commit().catch(() => {});
    }).catch(() => {});

    this._claimingPrintIds = this._claimingPrintIds || new Set();
    const q = queueCol.where('status', '==', 'pending');
    this._unsubscribePrint = q.onSnapshot((snap) => {
      snap.docChanges().forEach(async (change) => {
        if (change.type !== 'added' && change.type !== 'modified') return;
        const docId = change.doc.id;
        if (docId === '__ashour_laptop_host__' || this._claimingPrintIds.has(docId)) return;
        if (document.visibilityState === 'hidden') return;
        const job = change.doc.data() || {};
        if (typeof printInvoiceByRemoteJob !== 'function' || !job.invoiceData) return;
        if (job.createdAt && (Date.now() - Number(job.createdAt)) > 600000) {
          change.doc.ref.update({ status: 'expired', expiredAt: Date.now() }).catch(() => {});
          return;
        }
        this._claimingPrintIds.add(docId);
        let claimed = false;
        try {
          claimed = await db.runTransaction(async (tx) => {
            const fresh = await tx.get(change.doc.ref);
            if (!fresh.exists || (fresh.data() || {}).status !== 'pending') return false;
            tx.update(change.doc.ref, { status: 'printing', claimedAt: Date.now(), claimedBy: this._printHostId });
            return true;
          });
        } catch (err) {
          console.error('print claim tx', err);
          this._claimingPrintIds.delete(docId);
          return;
        }
        if (!claimed) {
          this._claimingPrintIds.delete(docId);
          return;
        }
        printInvoiceByRemoteJob(
          job.invoiceData,
          () => {
            change.doc.ref.update({ status: 'dialog_closed', printedAt: Date.now() }).catch(() => {});
            this._claimingPrintIds.delete(docId);
          },
          () => {
            change.doc.ref.update({ status: 'failed', failedAt: Date.now() }).catch(() => {});
            this._claimingPrintIds.delete(docId);
          }
        );
      });
    }, (err) => {
      console.error('print queue', err);
      this._stopPrintHostHeartbeat();
      this._stopForQuota(err);
    });
  },

  async sendPrintJobToCloud(invoice) {
    if (!this.currentUser || !navigator.onLine || !window.firebaseDB || !invoice || this._wiping) return false;
    try {
      const userRef = window.firebaseDB.collection('users').doc(this.currentUser.uid);
      const queueCol = userRef.collection('print_queue');
      const clean = JSON.parse(JSON.stringify(invoice));
      delete clean._isDirty;
      delete clean._mirroredAt;
      const jobKey = String(invoice.printJobId || (String(invoice.id) + '_' + Date.now())).replace(/\//g, '_');
      const ref = queueCol.doc(jobKey);

      // لا نعتمد على نبضة حضور منفصلة؛ قد تكون متأخرة رغم أن مستمع الطباعة يعمل.
      // نرسل إلى الطابور أولاً، ثم ننتظر تأكيد اللابتوب الحقيقي عبر تغيير حالة الطلب.
      const existing = await ref.get({ source: 'server' });
      const existingStatus = existing && existing.exists ? String((existing.data() || {}).status || '') : '';
      if (['printing', 'dialog_closed', 'printed'].includes(existingStatus)) return true;

      if (!existing || !existing.exists || existingStatus === 'failed' || existingStatus === 'expired') {
        await Promise.race([
          ref.set({
            status: 'pending',
            invoiceData: clean,
            createdAt: Date.now(),
            requestedAt: Date.now()
          }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('انتهت مهلة إرسال الطباعة')), 10000))
        ]);
      }

      // ننتظر إقرار اللابتوب باستلام الطلب (تحويل الحالة إلى printing).
      return await new Promise((resolve) => {
        let settled = false;
        let unsub = null;
        const finish = (ok) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (unsub) { try { unsub(); } catch (_) {} }
          resolve(ok);
        };
        const timer = setTimeout(() => finish(false), 20000);
        unsub = ref.onSnapshot((snap) => {
          if (!snap || !snap.exists) return;
          const status = String((snap.data() || {}).status || '');
          if (['printing', 'dialog_closed', 'printed'].includes(status)) {
            if (typeof setPrintJobStatus === 'function') setPrintJobStatus(invoice.id, 'out', status === 'printing' ? 'printing' : 'dialog_closed');
            finish(true);
          } else if (status === 'failed' || status === 'expired') {
            finish(false);
          }
        }, (err) => {
          console.error('print acknowledgement', err);
          finish(false);
        });
      });
    } catch (e) {
      console.error('sendPrintJobToCloud', e);
      return false;
    }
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
    // الحذف السحابي يتم عبر الشواهد (tombstones) أو isDeleted فقط؛ لا يُحذف سجل من السحابة لمجرد غيابه من الكاش المحلي الجزئي
    return;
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
        data.tombstones.push({ id: tid, col: key, itemId: String(id), ts: now, _isDirty: true, _localTs: now, updatedAt: now });
      }
    });
    this._applyTombstones();
    const deleteBatches = [];
    for (let i = 0; i < jobs.length; i += 400) {
      if (this._wiping) return;
      const part = jobs.slice(i, i + 400);
      const batch = db.batch();
      part.forEach(({ key, id }) => batch.delete(db.collection('users').doc(uid).collection(key).doc(String(id))));
      deleteBatches.push(batch.commit().then(() => {
        part.forEach(({ key, id }) => {
          this._cloudDocMap.delete(key + ':' + id);
          try { _cloudFp.delete(key + ':' + id); } catch (_) {}
        });
      }));
    }
    await Promise.all(deleteBatches);
  },

  // 2.7 تسجيل العناصر المتغيرة في طابور IndexedDB المضغوط
  async _enqueueDirtyItems(data) {
    if (!window.AshourDB || typeof AshourDB.enqueueSync !== 'function' || !data) return;
    const ops = [];
    this._syncCollections.forEach((col) => {
      (Array.isArray(data[col]) ? data[col] : []).forEach((item) => {
        if (!item || item.id == null || item._cloudBlocked) return;
        if (col !== 'tombstones' && this._isTombstoned(col, item.id)) return;
        if (Number(item._cloudFail) >= 3) return;
        if (item._mirroredAt && !item._isDirty && Number(item._mirroredAt) >= this._touched(item)) return;
        ops.push(AshourDB.enqueueSync({
          key: col + ':' + String(item.id),
          col,
          itemId: String(item.id),
          action: 'upsert',
          priority: this._priorityOf(col),
          ts: this._touched(item) || Date.now(),
          payload: this._cleanForCloud(item)
        }));
      });
    });
    if (ops.length) await Promise.all(ops);
  },

  // 2.13 حساب الحقول المعدلة فقط (Delta Upload)
  _computeDeltaPayload(col, itemId, clean, FieldValue) {
    const prev = this._cloudDocMap.get(col + ':' + String(itemId));
    if (!prev || typeof prev !== 'object') return { isDelta: false, payload: clean };
    const delta = {};
    let changed = false;
    Object.keys(clean).forEach((k) => {
      if (k === 'updatedAt' || k === '_localTs') return;
      if (JSON.stringify(clean[k]) !== JSON.stringify(prev[k])) {
        delta[k] = clean[k];
        changed = true;
      }
    });
    if (FieldValue) {
      Object.keys(prev).forEach((k) => {
        if (!(k in clean) && k !== 'updatedAt' && k !== '_localTs') {
          delta[k] = FieldValue.delete();
          changed = true;
        }
      });
    }
    if (!changed) return { isDelta: true, empty: true, payload: {} };
    delta.updatedAt = clean.updatedAt;
    delta._localTs = clean._localTs;
    return { isDelta: true, empty: false, payload: delta };
  },

  // 2.10 + 2.11 + 2.18 طابور أولويات + رفع متوازي (Promise.all)
  async _mirrorCollections(data) {
    if (!this.currentUser || !window.firebaseDB || !data || this._wiping || this._wipingRemote) return;
    const uid = this.currentUser.uid;
    const db = window.firebaseDB;
    const byPriority = { 1: [], 2: [], 3: [] };
    const seenKeys = new Set();

    this._syncCollections.forEach((col) => {
      const p = this._priorityOf(col);
      (Array.isArray(data[col]) ? data[col] : []).forEach((item) => {
        if (!item || item.id == null) return;
        if (col !== 'tombstones' && this._isTombstoned(col, item.id)) return;
        if (item._cloudBlocked || Number(item._cloudFail) >= 3) return;
        if (item._mirroredAt && !item._isDirty && Number(item._mirroredAt) >= this._touched(item)) return;
        const k = col + ':' + String(item.id);
        seenKeys.add(k);
        byPriority[p].push({ col, item, queueKey: k });
      });
    });

    // استرداد أي عمليات من طابور IndexedDB لم تعد موجودة في state._isDirty (مثلاً بعد إعادة تحميل الصفحة)
    if (window.AshourDB && typeof AshourDB.getSyncQueue === 'function') {
      try {
        const queued = await AshourDB.getSyncQueue();
        queued.forEach((q) => {
          if (!q || !q.col || !q.itemId || seenKeys.has(q.key)) return;
          if (!this._syncCollections.includes(q.col)) return;
          const arr = Array.isArray(data[q.col]) ? data[q.col] : [];
          const existing = arr.find((x) => x && String(x.id) === String(q.itemId));
          const item = existing || q.payload;
          if (item && item.id != null) {
            seenKeys.add(q.key);
            byPriority[this._priorityOf(q.col)].push({ col: q.col, item, queueKey: q.key });
          }
        });
      } catch (_) {}
    }

    const uploadGroupParallel = async (list) => {
      if (!list.length || this._wiping || this._wipingRemote) return;
      const chunks = [];
      for (let i = 0; i < list.length; i += 200) {
        chunks.push(list.slice(i, i + 200));
      }
      await Promise.all(chunks.map((chunk) => this._commitItemBatch(db, uid, chunk)));
    };

    // الأولوية 1 أولاً (الفواتير والدفعات والزبائن والشواهد)، ثم 2 و 3 بالتوازي
    await uploadGroupParallel(byPriority[1]);
    await Promise.all([
      uploadGroupParallel(byPriority[2]),
      uploadGroupParallel(byPriority[3])
    ]);

    await this._pushLooseLogs(data);
    await this._syncSettings(data);

    if (window.AshourDB && typeof AshourDB.save === 'function' && typeof state !== 'undefined') {
      await AshourDB.save(state);
    }
  },

  _productOnCloud(item) {
    if (!item || item.id == null) return false;
    if (this._cloudDocMap.has('products:' + String(item.id))) return true;
    if (typeof _cloudFp !== 'undefined' && _cloudFp && _cloudFp.has('products:' + item.id)) return true;
    return !!item._mirroredAt;
  },

  async _pushLooseLogs() { return; },

  async _commitItemBatch(db, uid, part) {
    if (!part.length || this._wiping || this._wipingRemote) return;
    const FieldValue = (window.firebase && window.firebase.firestore && window.firebase.firestore.FieldValue)
      ? window.firebase.firestore.FieldValue
      : null;

    const activeEntries = [];
    const noopKeys = [];

    part.forEach((entry) => {
      if (!entry._prepared) {
        entry._prepared = true;
        const clean = this._cleanForCloud(entry.item);
        entry._clean = clean;
        const diff = this._computeDeltaPayload(entry.col, entry.item.id, clean, FieldValue);
        if (diff.isDelta && diff.empty) {
          noopKeys.push(entry);
          return;
        }
        entry._useMerge = diff.isDelta;
        entry._payload = diff.payload;
      }
      activeEntries.push(entry);
    });

    if (noopKeys.length) {
      const doneNoop = [];
      noopKeys.forEach((entry) => {
        if (entry.item) {
          entry.item._mirroredAt = Date.now();
          delete entry.item._isDirty;
        }
        if (entry.queueKey) doneNoop.push(entry.queueKey);
      });
      if (doneNoop.length && window.AshourDB && typeof AshourDB.removeSyncOps === 'function') {
        AshourDB.removeSyncOps(doneNoop).catch(() => {});
      }
    }

    if (!activeEntries.length) return;

    const batch = db.batch();
    activeEntries.forEach((entry) => {
      const ref = db.collection('users').doc(uid).collection(entry.col).doc(String(entry.item.id));
      const payload = FieldValue ? { ...entry._payload, _serverTs: FieldValue.serverTimestamp() } : entry._payload;
      if (entry._useMerge) {
        batch.set(ref, payload, { merge: true });
      } else {
        batch.set(ref, payload);
      }
    });

    try {
      await Promise.race([
        batch.commit(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('انتهت مهلة رفع الدفعة')), 45000))
      ]);
    } catch (e) {
      if (activeEntries.length === 1) {
        const single = activeEntries[0];
        const errCode = String((e && e.code) || '');
        const errMsg = String((e && (e.message || e)) || '');
        const isPermanent = /permission-denied|unauthenticated|invalid-argument/i.test(errCode + ' ' + errMsg);
        const failCount = isPermanent ? 3 : ((Number(single.item._cloudFail) || 0) + 1);
        single.item._cloudFail = failCount;
        if (failCount >= 3) {
          single.item._cloudBlocked = true;
          if (single.queueKey && window.AshourDB && typeof AshourDB.removeSyncOps === 'function') {
            AshourDB.removeSyncOps([single.queueKey]).catch(() => {});
          }
        }
        console.error('تخطّي وثيقة لم تُرفع', single.col, single.item && single.item.id, isPermanent ? '(blocked immediately: ' + errCode + ')' : '(attempt ' + failCount + ')', e);
        this._lastError = 'تعذر رفع ' + single.col + '/' + (single.item && single.item.id) + (isPermanent ? ' (مرفوض من القواعد — تم إيقاف إعادة المحاولة فوراً)' : (failCount >= 3 ? ' (توقفت المحاولات التلقائية — راجع الصلاحيات)' : ': ' + (errMsg || errCode)));
        return;
      }
      const mid = Math.ceil(activeEntries.length / 2);
      await this._commitItemBatch(db, uid, activeEntries.slice(0, mid));
      await this._commitItemBatch(db, uid, activeEntries.slice(mid));
      return;
    }

    const now = Date.now();
    const committedKeys = [];
    activeEntries.forEach((entry) => {
      if (entry.item) {
        entry.item._mirroredAt = now;
        delete entry.item._isDirty;
        delete entry.item._cloudFail;
        delete entry.item._cloudBlocked;
        if (entry.queueKey) committedKeys.push(entry.queueKey);
        this._rememberCloudDoc(entry.col, entry._clean || entry.item);
      }
    });

    if (committedKeys.length && window.AshourDB && typeof AshourDB.removeSyncOps === 'function') {
      AshourDB.removeSyncOps(committedKeys).catch(() => {});
    }

    this._uploadDone = (this._uploadDone || 0) + activeEntries.length;
    this._updateLoginUI(this.currentUser);
  },

  // 2.8 Exponential Backoff: 4s -> 8s -> 16s -> 32s -> 60s
  _scheduleRetry() {
    if (this._wiping) return;
    clearTimeout(this._retryTimer);
    const d = this._retryDelay;
    this._retryDelay = Math.min(d * 2, 60000);
    this._retryTimer = setTimeout(() => {
      if (this.currentUser && typeof state !== 'undefined' && !this._wiping) this.saveToCloud(state);
    }, d);
  },

  // 2.16 زر "إعادة المحاولة الآن"
  _clearCloudFailFlags() {
    if (typeof state === 'undefined' || !state) return 0;
    let cleared = 0;
    this._syncCollections.forEach((key) => {
      (Array.isArray(state[key]) ? state[key] : []).forEach((item) => {
        if (item && item._cloudFail) {
          delete item._cloudFail;
          delete item._cloudBlocked;
          cleared++;
        }
      });
    });
    return cleared;
  },

  async forceFullResync() {
    if (!this.currentUser || !window.firebaseDB) return false;
    if (!navigator.onLine) {
      if (typeof toast === 'function') toast('لا يوجد اتصال بالإنترنت حالياً', 'warning');
      return false;
    }
    const uid = this.currentUser.uid;
    this._quotaBlocked = false;
    this._lastError = '';
    this._clearCloudFailFlags();
    try { localStorage.removeItem(this._syncMapKey(uid)); } catch (_) {}
    try { localStorage.removeItem('ashour_last_sync_' + uid); } catch (_) {}
    try { localStorage.removeItem('ashour_archive_cursor_' + uid); } catch (_) {}
    this._syncCollections.forEach((key) => {
      try { localStorage.removeItem('ashour_legacy_server_ts_sweep_v1_' + uid + '_' + key); } catch (_) {}
    });
    this._financeHealedOnce = false;
    this._forceHealDuplicatesOnce = true;
    try { if (this._failedCols) this._failedCols.clear(); } catch (_) {}
    if (typeof toast === 'function') toast('جاري جلب جميع البيانات من السحابة...');

    let pulledTotal = 0;
    const baseRef = window.firebaseDB.collection('users').doc(uid);
    const settingsDoc = await this._settingsRef(uid).get({ source: 'server' }).catch(() => null);
    if (settingsDoc && settingsDoc.exists) {
      this._applyRemoteSettings(settingsDoc.data() || {}, false);
    }

    for (const key of this._syncCollections) {
      try {
        const incoming = await this._readAllDocs(baseRef.collection(key));
        if (Array.isArray(incoming) && incoming.length > 0 && typeof state !== 'undefined') {
          if (!Array.isArray(state[key])) state[key] = [];
          state[key] = this._mergeById(state[key], incoming, key);
          pulledTotal += incoming.length;
        }
      } catch (err) {
        console.error('forceFullResync col failed:', key, err);
        this._stopForQuota(err);
        if (this._quotaBlocked) break;
      }
    }

    if (typeof this._applyTombstones === 'function') {
      try { this._applyTombstones(); } catch (_) {}
    }
    if (typeof recalculateAllClientAllocationsLocal === 'function') {
      try { recalculateAllClientAllocationsLocal(); } catch (_) {}
    }
    if (window.AshourDB && typeof window.AshourDB.save === 'function') {
      try { await window.AshourDB.save(state); } catch (_) {}
    } else if (typeof saveToStorage === 'function') {
      try { await saveToStorage({ touchTime: false }); } catch (_) {}
    }

    this.stopRealtimeListener();
    this._listenUid = null;
    this.startRealtimeListener(uid);

    if (typeof state !== 'undefined') {
      await this.saveToCloud(state).catch(() => {});
    }
    if (typeof renderAll === 'function') renderAll();
    if (typeof toast === 'function') toast(`اكتمل جلب البيانات (${pulledTotal} سجل)`, 'success');
    return true;
  },

  async forceFullResyncUI() {
    const btn = document.getElementById('settingsFullResyncBtn');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = 'جاري جلب كل البيانات...';
    }
    try {
      await this.forceFullResync();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml || 'جلب كل البيانات من المزامنة';
      }
    }
  },

  async retryNow() {
    if (!this.currentUser) {
      if (typeof toast === 'function') toast('يرجى تسجيل الدخول أولاً', 'warning');
      return false;
    }
    if (!navigator.onLine) {
      if (typeof toast === 'function') toast('لا يوجد اتصال بالإنترنت حالياً', 'warning');
      return false;
    }
    this._quotaBlocked = false;
    this._lastError = '';
    this._clearCloudFailFlags();
    if (this._failedCols) this._failedCols.clear();
    this._retryDelay = 4000;
    clearTimeout(this._retryTimer);
    this._updateLoginUI(this.currentUser);
    if (!this._unsubscribes.length) this.startRealtimeListener(this.currentUser.uid);
    await this._pullDeltaCollections(this.currentUser.uid, false);
    const ok = (typeof state !== 'undefined') ? await this.saveToCloud(state) : true;
    if (typeof toast === 'function') toast(ok ? 'تمت المزامنة بنجاح' : 'تمت إعادة المحاولة، راجع حالة الاتصال', ok ? 'success' : 'info');
    return ok;
  },

  _pendingUploadCount() {
    if (typeof state === 'undefined' || !state) return 0;
    let n = 0;
    this._syncCollections.forEach((k) => {
      (Array.isArray(state[k]) ? state[k] : []).forEach((it) => { if (it && it._isDirty && !it._cloudBlocked) n += 1; });
    });
    return n;
  },

  // 2.16 عرض حالة المزامنة وسبب الفشل بوضوح مع زر إعادة المحاولة
  _updateLoginUI(user) {
    const isOnline = navigator.onLine;
    const btn = document.getElementById('settingsGoogleBtn');
    const text = document.getElementById('settingsGoogleBtnText');
    const statusEl = document.getElementById('settingsSyncStatus');
    const emailEl = document.getElementById('settingsSyncEmail');
    const headerStatus = document.getElementById('syncStatus');
    const retryBtn = document.getElementById('settingsRetrySyncBtn');
    const errDetailEl = document.getElementById('settingsSyncErrorDetail');
    const failedList = this._failedCols && this._failedCols.size ? Array.from(this._failedCols).join('، ') : '';
    const err = failedList ? ('مجموعات لم تكتمل مزامنتها: ' + failedList) : (this._lastError ? String(this._lastError).slice(0, 180) : '');
    const pendingCount = this._pendingUploadCount();
    const syncAge = this._syncStartedAt ? Date.now() - this._syncStartedAt : 0;
    const spinning = this._isSyncing && syncAge < 20000;

    if (errDetailEl) {
      if (err && user) {
        errDetailEl.textContent = err;
        errDetailEl.classList.remove('hidden');
      } else {
        errDetailEl.textContent = '';
        errDetailEl.classList.add('hidden');
      }
    }
    if (retryBtn) {
      if (user && (err || pendingCount > 0 || this._quotaBlocked)) retryBtn.classList.remove('hidden');
      else retryBtn.classList.add('hidden');
    }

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
        if (!isOnline) statusEl.innerHTML = `<span class="text-amber-600 font-bold"><i class="fa-solid fa-cloud-slash"></i> غير متصل (${pendingCount} في الطابور)</span>`;
        else if (spinning) statusEl.innerHTML = `<span class="text-blue-600 font-bold"><i class="fa-solid fa-rotate fa-spin"></i> جاري المزامنة...</span>`;
        else if (this._isSyncing) statusEl.innerHTML = `<span class="text-sky-700 font-bold"><i class="fa-solid fa-cloud-arrow-up"></i> محفوظ، والرفع يكمل بالخلفية</span>`;
        else if (err) statusEl.innerHTML = `<span class="text-rose-600 font-bold"><i class="fa-solid fa-triangle-exclamation"></i> تعثرت المزامنة</span>`;
        else if (pendingCount > 0) statusEl.innerHTML = `<span class="text-amber-600 font-bold"><i class="fa-solid fa-clock"></i> محفوظ محلياً · ${pendingCount} بانتظار السحابة</span>`;
        else statusEl.innerHTML = `<span class="text-emerald-600 font-bold"><i class="fa-solid fa-cloud"></i> متزامن</span>`;
      }
      if (emailEl) emailEl.textContent = user.email || '';
      if (headerStatus && isOnline) {
        if (spinning) headerStatus.innerHTML = `<i class="fa-solid fa-cloud-arrow-up text-sky-300"></i> جاري الرفع${pendingCount ? ` (${pendingCount})` : ''}`;
        else if (this._isSyncing) headerStatus.innerHTML = `<i class="fa-solid fa-cloud text-sky-300"></i> محفوظ · الرفع بالخلفية`;
        else if (err) headerStatus.innerHTML = `<i class="fa-solid fa-triangle-exclamation text-rose-300"></i> خطأ مزامنة`;
        else if (pendingCount > 0) headerStatus.innerHTML = `<i class="fa-solid fa-hard-drive text-emerald-300"></i> محفوظ محلياً (${pendingCount})`;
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
      if (error && (error.code === 'auth/cancelled-popup-request' || error.code === 'auth/popup-closed-by-user' || error.code === 'auth/modal-cancelled')) return;
      let msg = 'فشل تسجيل الدخول.';
      if (error && error.code === 'auth/popup-blocked') msg = 'المتصفح منع النافذة المنبثقة.';
      else if (error && error.code === 'auth/unauthorized-domain') msg = 'النطاق غير مصرّح به في Firebase.';
      else if (error && error.code === 'auth/operation-not-allowed') msg = 'تسجيل الدخول بـ Google غير مفعّل في Firebase Authentication.';
      else if (error && error.code === 'auth/invalid-credential') msg = 'بيانات اعتماد Google غير صالحة أو منتهية.';
      else if (error && error.message) msg = error.message + (error.code ? ' (' + error.code + ')' : '');
      Swal.fire('خطأ في تسجيل الدخول', msg, 'error');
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
    const job = this._tail.then(() => this._withMutex(() => this._saveToCloudNow(data))).catch((e) => {
      console.error(e);
      return false;
    });
    this._tail = job.then(() => {}, () => {});
    return job;
  },

  async _saveToCloudNow(data) {
    if (this._wiping || this._wipingRemote) return false;
    if (!this.currentUser || !window.firebaseDB) return false;
    await this._enqueueDirtyItems(data);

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
      if (!this._stopForQuota(e)) {
        this._lastError = (e && (e.message || e.code)) || 'تعذر الرفع';
        this._hasPendingUpload = true;
        this._scheduleRetry();
      }
    }
    this._isSyncing = false;
    this._syncStartedAt = 0;
    if (this._syncWatch) clearTimeout(this._syncWatch);
    this._updateLoginUI(this.currentUser);
    return ok;
  },

  async loadFromCloud(uid) {
    if (!uid || this._quotaBlocked || !window.firebaseDB) return false;
    if (!this._unsubscribes.length) this.startRealtimeListener(uid);
    return true;
  },

  async _loadFromCloudNow() { return false; },

  async pushFullReplace(data) {
    throw new Error('الاستبدال الكامل للسحابة متوقف لحماية البيانات (تمت إزالة Cloud Functions).');
    if (!this.currentUser || !window.firebaseDB) return false;
    if (!navigator.onLine) throw new Error('لا يوجد اتصال بالسحابة');
    const job = this._tail.then(() => this._withMutex(async () => {
      if (this._wiping) return false;
      const uid = this.currentUser.uid;
      const recoveryKey = 'ashour_full_replace_pending_' + uid;
      let hasPendingRecovery = false;
      try { hasPendingRecovery = !!localStorage.getItem(recoveryKey); } catch (_) {}
      if (this._wipingRemote && !hasPendingRecovery) return false;

      // إعادة المحاولة مسموحة فقط على الجهاز الذي يحتفظ بالنسخة الاحتياطية.
      this._wipingRemote = false;
      this._replacing = true;
      this.stopRealtimeListener();
      let resumeListener = true;
      let lockSet = false;
      try {
        const epoch = Number(data.cloudEpoch) || 1;
        data.cloudEpoch = epoch;
        try {
          localStorage.setItem(recoveryKey, String(epoch));
        } catch (_) {
          throw new Error('تعذر حفظ علامة الاستعادة المحلية؛ أوقف الاستبدال لحماية البيانات.');
        }

        // تم إزالة Cloud Functions بناءً على طلب المالك.
        await this._settingsRef(uid).set({
          ...this._settingsView(data),
          cloudEpoch: epoch,
          wipeLock: true,
          wipeAuthorized: true,
          wipeMode: 'replace',
          updatedAt: Date.now()
        }, { merge: true });
        lockSet = true;
        resumeListener = false;

        await new Promise((r) => setTimeout(r, 1200));
        await Promise.all(this._syncCollections.map((key) => this._deleteCollection(uid, key)));
        if (typeof _cloudFp !== 'undefined') _cloudFp = new Map();
        this._cloudDocMap.clear();
        const queuedOps = (window.AshourDB && typeof AshourDB.getSyncQueue === 'function')
          ? await AshourDB.getSyncQueue()
          : [];
        // ادمج العمليات المحلية المعلقة قبل تفريغ الطابور حتى لا تضيع أثناء الاستبدال.
        if (Array.isArray(queuedOps) && queuedOps.length) {
          queuedOps.forEach((op) => {
            if (!op || !this._syncCollections.includes(op.col) || !op.payload || op.payload.id == null) return;
            const key = op.col;
            const merged = this._mergeById(data[key] || [], [op.payload], key);
            const item = merged.find((x) => String(x.id) === String(op.payload.id));
            if (item) {
              item._isDirty = true;
              item._localTs = Date.now();
              item.updatedAt = Date.now();
              delete item._mirroredAt;
              data[key] = merged;
            }
          });
          if (typeof AshourDB.clearSyncQueue === 'function') await AshourDB.clearSyncQueue();
        }

        data.tombstones = [];
        this._tombSet = new Set();

        // أعد إدراج العناصر التي كانت في طابور الجهاز ولم تكن موجودة في ملف النسخة.
        // عند وجود السجل في النسخة، نحتفظ بالأحدث زمنياً لتجنب فقدان عملية محلية أحدث.
        const queueNow = Date.now();
        (Array.isArray(queuedOps) ? queuedOps : []).forEach((op) => {
          if (!op || !this._syncCollections.includes(op.col) || !op.payload || op.payload.id == null) return;
          const key = op.col;
          if (!Array.isArray(data[key])) data[key] = [];
          const id = String(op.itemId || op.payload.id);
          const idx = data[key].findIndex((item) => item && String(item.id) === id);
          const queuedTs = this._touched(op.payload);
          const backupTs = idx >= 0 ? this._touched(data[key][idx]) : 0;
          if (idx < 0 || queuedTs >= backupTs) {
            const preserved = { ...op.payload, _isDirty: true };
            preserved._localTs = Math.max(queueNow, queuedTs);
            preserved.updatedAt = Math.max(queueNow, Number(preserved.updatedAt) || 0);
            delete preserved._mirroredAt;
            if (idx >= 0) data[key][idx] = preserved;
            else data[key].push(preserved);
          }
        });

        const now = Date.now();
        this._syncCollections.forEach((key) => {
          if (key === 'tombstones') return;
          (Array.isArray(data[key]) ? data[key] : []).forEach((item) => {
            if (!item || item.id == null) return;
            item._isDirty = true;
            item._localTs = now;
            item.updatedAt = now;
            delete item._mirroredAt;
          });
        });

        this._loadedOnce = true;
        this._settingsFp = null;
        const uploaded = await this._saveToCloudNow(data);
        const allRecordsUploaded = uploaded === true &&
          !this._hasPendingUpload &&
          this._pendingUploadCount() === 0;
        if (!allRecordsUploaded) {
          this._wipingRemote = true;
          this._lastError = 'لم يكتمل رفع جميع السجلات؛ بقي قفل الاستبدال لحماية الأجهزة الأخرى. أعد المحاولة من الجهاز الذي يحتفظ بالنسخة الاحتياطية.';
          this._updateLoginUI(this.currentUser);
          return false;
        }

        const cleanSettings = {
          ...this._settingsView(data),
          cloudEpoch: epoch,
          updatedAt: Date.now()
        };
        delete cleanSettings.wipeLock;
        delete cleanSettings.wipeAuthorized;
        delete cleanSettings.wipeMode;
        await this._settingsRef(uid).set(cleanSettings);
        try { localStorage.removeItem(recoveryKey); } catch (_) {}
        this._wipingRemote = false;
        this._lastError = '';
        resumeListener = true;
        return true;
      } finally {
        if (!lockSet) {
          if (hasPendingRecovery) {
            this._wipingRemote = true;
            resumeListener = false;
          } else {
            try { localStorage.removeItem(recoveryKey); } catch (_) {}
            this._wipingRemote = false;
          }
        } else if (!resumeListener) {
          this._wipingRemote = true;
        }
        this._replacing = false;
        if (resumeListener && this.currentUser && !this._wiping) {
          this.startRealtimeListener(this.currentUser.uid);
        } else {
          this._updateLoginUI(this.currentUser);
        }
      }
    })).catch((e) => {
      console.error(e);
      return false;
    });
    this._tail = job.then(() => {}, () => {});
    return job;
  },

  async wipeAllCloud() {
    throw new Error('التصفير السحابي الكامل متوقف لحماية البيانات (تمت إزالة Cloud Functions).');
    const uid = this.currentUser.uid;
    let epoch = 1;
    try {
      const prev = await this._settingsRef(uid).get();
      if (prev && prev.exists) epoch = (Number((prev.data() || {}).cloudEpoch) || 0) + 1;
    } catch (_) {}

    this._wiping = true;
    this._pendingSave = null;
    clearTimeout(this._retryTimer);
    this.stopRealtimeListener();
    if (this._activeSave) { try { await this._activeSave; } catch (_) {} }
    if (this._tail) { try { await this._tail; } catch (_) {} }

    try { localStorage.removeItem(this._syncMapKey(uid)); } catch (_) {}
    try { localStorage.removeItem('ashour_archive_cursor_' + uid); } catch (_) {}
    try { localStorage.removeItem('ashour_bundle_loaded_' + uid); } catch (_) {}
    this._cloudDocMap.clear();
    if (window.AshourDB && typeof AshourDB.clearSyncQueue === 'function') await AshourDB.clearSyncQueue();

    const blank = {
      cloudEpoch: epoch,
      wipeLock: true,
      wipeAuthorized: true,
      wipeMode: 'clear',
      updatedAt: Date.now(),
      storeInfo: { name: 'مركز عاشور', phone: '', address: '', taxNumber: '', branchNumber: '', showTaxInInvoice: false },
      exchangeRate: 15000,
      displayCurrency: 'SYP',
      printerWidth: 80,
      darkMode: false,
      invoiceCounter: 1000,
      auditLog: [],
    };
    await this._settingsRef(uid).set(blank);
    await new Promise((r) => setTimeout(r, 1500));

    const cols = [...this._syncCollections, 'print_queue'];
    const purge = async () => {
      await Promise.all(cols.map((name) => this._deleteCollection(uid, name)));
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
    delete finalDoc.wipeAuthorized;
    delete finalDoc.wipeMode;
    await this._settingsRef(uid).set(finalDoc);
    this._wiping = false;
    this.startRealtimeListener(uid);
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
