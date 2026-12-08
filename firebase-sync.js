// firebase-sync.js — مزامنة سحابية كاملة: المجموعات + إعدادات المتجر وسعر الصرف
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
  _syncCollections: [
    'clients', 'products', 'invoices', 'payments', 'returns',
    'purchases', 'companyPayments', 'expenses', 'orders',
    'personDebts', 'companies', 'directSales',
    'noInvoiceItems', 'heldInvoices', 'refunds', 'dailyCloses'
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

  // الأحدث يربح. الحقول تُستبدل بقيمة السحابة كاملة (بما فيها الأسعار الخاصة)، والحذف الناعم ثابت.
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

  // ==== المزامنة اللحظية ====
  startRealtimeListener(uid) {
    if (!window.firebaseDB) return;
    this.stopRealtimeListener();
    const db = window.firebaseDB;

    this._syncCollections.forEach((key) => {
      let first = true;
      const unsub = db.collection('users').doc(uid).collection(key).onSnapshot((snap) => {
        const isFirst = first; first = false;
        if (!Array.isArray(state[key])) state[key] = [];
        let changed = false;
        snap.docChanges().forEach((change) => {
          // نتجاهل صدى كتاباتنا نحن فقط، وكل تغيير قادم من جهاز آخر يُطبَّق
          if (change.doc.metadata.hasPendingWrites) return;
          const data = change.doc.data();
          const arr = state[key];
          const idx = arr.findIndex((x) => String(x.id) === String(data.id));
          if (change.type === 'removed') {
            if (idx > -1) { arr.splice(idx, 1); changed = true; }
          } else if (idx > -1) {
            const before = this._fp(arr[idx]);
            arr[idx] = this._mergeById([arr[idx]], [data])[0];
            if (this._fp(arr[idx]) !== before) changed = true;
          } else {
            arr.push(this._mergeById([], [data])[0]);
            changed = true;
          }
        });
        if (changed) this._scheduleRemoteRefresh(!isFirst);
      }, (err) => console.error('listen ' + key, err));
      this._unsubscribes.push(unsub);
    });

    this._startSettingsListener(uid);
    this.startPrintListener(uid);
  },

  stopRealtimeListener() {
    this._unsubscribes.forEach((u) => { try { u(); } catch (e) {} });
    this._unsubscribes = [];
    if (this._unsubscribeSettings) { try { this._unsubscribeSettings(); } catch (e) {} this._unsubscribeSettings = null; }
    if (this._unsubscribePrint) { this._unsubscribePrint(); this._unsubscribePrint = null; }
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
        if (this._pendingSave && this.currentUser) {
          const p = this._pendingSave;
          this._pendingSave = null;
          this.saveToCloud(p);
        }
      }, 500);
    }, 250);
  },

  // ==== الإعدادات (بيانات المتجر + سعر الصرف) ====
  _settingsRef(uid) {
    return window.firebaseDB.collection('users').doc(uid).collection('store').doc('settings');
  },
  _settingsFingerprint() {
    return JSON.stringify({ s: state.storeInfo || {}, r: Number(state.exchangeRate) || 0 });
  },
  _startSettingsListener(uid) {
    if (!window.firebaseDB) return;
    if (this._unsubscribeSettings) { try { this._unsubscribeSettings(); } catch (e) {} }
    this._unsubscribeSettings = this._settingsRef(uid).onSnapshot((doc) => {
      if (doc.metadata.hasPendingWrites || !doc.exists) return;
      this._applyRemoteSettings(doc.data() || {}, false);
    }, (err) => console.error('listen settings', err));
  },
  _applyRemoteSettings(remote, fromLoad) {
    if (typeof state === 'undefined') return false;
    const remoteTs = Number(remote.updatedAt) || 0;
    if (remoteTs <= (Number(state.settingsUpdatedAt) || 0)) return false;
    if (remote.storeInfo && typeof remote.storeInfo === 'object') state.storeInfo = { ...(state.storeInfo || {}), ...remote.storeInfo };
    if (Number(remote.exchangeRate) > 0) state.exchangeRate = Number(remote.exchangeRate);
    state.settingsUpdatedAt = remoteTs;
    this._settingsFp = this._settingsFingerprint();
    if (!fromLoad) {
      const a = document.activeElement;
      if (typeof loadStoreInfoToSettings === 'function' && !(a && a.tagName === 'INPUT')) loadStoreInfoToSettings();
      this._scheduleRemoteRefresh(false);
    }
    return true;
  },
  async _syncSettings(data) {
    if (!this.currentUser || !window.firebaseDB || !data || !this._loadedOnce) return;
    const fp = this._settingsFingerprint();
    if (fp === this._settingsFp) return;
    const ts = Date.now();
    await this._settingsRef(this.currentUser.uid).set({
      storeInfo: data.storeInfo || {},
      exchangeRate: Number(data.exchangeRate) || 0,
      updatedAt: ts
    }, { merge: true });
    data.settingsUpdatedAt = ts;
    this._settingsFp = fp;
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
    if (!this.currentUser || !navigator.onLine || !window.firebaseDB || !invoice) return false;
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

  // ==== رفع التغييرات ====
  async _mirrorCollections(data) {
    if (!this.currentUser || !window.firebaseDB || !data) return;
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
          // استبدال كل حقل بالكامل: حذف سعر خاص أو منتج من شركة ينتقل للسحابة ولا يعود
          batch.set(ref, clean, { mergeFields: Object.keys(clean) });
        });
        await batch.commit();
        const now = Date.now();
        part.forEach((entry) => {
          // إن تغيّر العنصر أثناء الرفع نبقيه معلّماً ليُرفع في الدورة التالية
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

    if (window.AshourDB && typeof AshourDB.save === 'function' && typeof state !== 'undefined') {
      await AshourDB.save(state);
    }
  },

  _scheduleRetry() {
    clearTimeout(this._retryTimer);
    const d = this._retryDelay;
    this._retryDelay = Math.min(d * 2, 60000);
    this._retryTimer = setTimeout(() => {
      if (this.currentUser && typeof state !== 'undefined') this.saveToCloud(state);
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
      else if (error.code === 'auth/unauthorized-domain') msg = `النطاق غير مصرّح به في Firebase.`;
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
    if (!this.currentUser || !window.firebaseDB) return false;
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

    if (this._pendingSave) {
      const pending = this._pendingSave;
      this._pendingSave = null;
      setTimeout(() => this.saveToCloud(pending), 250);
    }
    return ok;
  },

  async loadFromCloud(uid) {
    if (!navigator.onLine || !window.firebaseDB || typeof state === 'undefined') return;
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
        state[key] = this._mergeById(Array.isArray(state[key]) ? state[key] : [], snap.docs.map((d) => d.data()));
        hasCloudData = true;
      });

      let settingsApplied = false;
      if (settingsDoc.exists) {
        const remote = settingsDoc.data() || {};
        settingsApplied = this._applyRemoteSettings(remote, true);
        if (!settingsApplied && (Number(remote.updatedAt) || 0) === (Number(state.settingsUpdatedAt) || 0)) {
          this._settingsFp = this._settingsFingerprint();
        }
      }
      this._loadedOnce = true;

      if (hasCloudData || settingsApplied) {
        if (window.AshourDB && typeof AshourDB.save === 'function') await AshourDB.save(state);
        if (typeof ensureCookieProducts === 'function') await ensureCookieProducts();
        if (typeof refreshCategoryWidgets === 'function') refreshCategoryWidgets();
        if (typeof initPOSCategories === 'function') initPOSCategories();
        if (typeof renderAll === 'function') renderAll();
        if (typeof captureCloudFingerprint === 'function') captureCloudFingerprint();
        if (typeof toast === 'function') toast('تم تحديث البيانات من السحابة', 'info');
      }
      loaded = true;
    } catch (e) {
      console.error('Firebase Load Error:', e);
      this._hasPendingUpload = true;
    } finally {
      this._isSyncing = false;
      this._updateLoginUI(this.currentUser);
    }

    // ارفع كل ما لم يصل للسحابة بعد (بيانات أُنشئت قبل تسجيل الدخول أو دون اتصال)
    if (loaded) await this.saveToCloud(state);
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
