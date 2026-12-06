// firebase-sync.js — المزامنة السحابية الاحترافية (تحديث المجموعات لحل مشكلة 1MB)
const FireSync = {
  currentUser: null,
  _isSyncing: false,
  _pendingSave: null,
  _initialized: false,
  _hasPendingUpload: false,
  _unsubscribeMain: null, // لم نعد بحاجة له، لكن سنبقيه لتوافق الكود
  _unsubscribePrint: null,
  _isRemoteUpdate: false,
  _suppressEchoUntil: 0,
  _unsubscribes: [], // لحفظ مستمعي المجموعات
  _syncCollections: [
    'clients', // 👈 أولوية قصوى للزبائن
    'products', 'invoices', 'payments', 'returns',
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

  _mergeById(localArr = [], remoteArr = []) {
    const map = new Map();
    (Array.isArray(localArr) ? localArr : []).forEach((item) => {
      if (item && item.id != null) map.set(String(item.id), item);
    });
    (Array.isArray(remoteArr) ? remoteArr : []).forEach((item) => {
      if (item && item.id != null) {
        const key = String(item.id);
        const existing = map.get(key);
        if (existing && typeof existing === 'object' && typeof item === 'object') {
          if (Number(existing._localTs) > Number(item._localTs || 0) && existing._isDirty) {
            map.set(key, existing);
            return;
          }
          const merged = { ...existing };
          for (const k in item) {
            if (item[k] !== undefined && item[k] !== null && item[k] !== '') {
              merged[k] = item[k];
            }
          }

          if (existing._localTs && (Date.now() - existing._localTs) < 30000) {
            merged.stock = existing.stock;
          }

          if (item.isDeleted || existing.isDeleted) {
            merged.isDeleted = true;
            merged.deletedAt = item.deletedAt || existing.deletedAt;
          }

          if (existing.customPrices || item.customPrices) {
            merged.customPrices = {
              ...(existing.customPrices && typeof existing.customPrices === 'object' ? existing.customPrices : {}),
              ...(item.customPrices && typeof item.customPrices === 'object' ? item.customPrices : {})
            };
          }
          this._normalizeProductPrices(merged);
          map.set(key, merged);
        } else {
          map.set(key, this._normalizeProductPrices({ ...item }));
        }
      }
    });
    return Array.from(map.values());
  },

  _reconcileState(localState, cloudData) {
    const merged = typeof deepMerge === 'function'
      ? deepMerge(localState, cloudData)
      : { ...localState, ...cloudData };

    const arrayKeys = [
      'products', 'clients', 'invoices', 'expenses', 'payments', 'returns',
      'directSales', 'noInvoiceItems', 'companies', 'purchases', 'companyPayments', 'personDebts', 'orders'
    ];

    arrayKeys.forEach((key) => {
      merged[key] = this._mergeById(localState[key], cloudData[key]);
    });

    if (Array.isArray(localState.auditLog) || Array.isArray(cloudData.auditLog)) {
      const seenTs = new Set();
      merged.auditLog = [...(cloudData.auditLog || []), ...(localState.auditLog || [])]
        .filter((entry) => {
          if (!entry) return false;
          const k = `${entry.ts || ''}_${entry.type || ''}_${entry.details || ''}`;
          if (seenTs.has(k)) return false;
          seenTs.add(k);
          return true;
        })
        .sort((a, b) => (b.ts || 0) - (a.ts || 0))
        .slice(0, 500);
    }

    merged.invoiceCounter = Math.max(
      Number(localState.invoiceCounter) || 1000,
      Number(cloudData.invoiceCounter) || 1000
    );

    merged.clients.forEach((c) => {
      if (!c.customPrices || typeof c.customPrices !== 'object') c.customPrices = {};
    });

    merged.products.forEach((p) => {
      if (p.stock == null) p.stock = 0;
    });

    merged.cart = Array.isArray(localState.cart) ? localState.cart : [];
    merged.lastUpdated = Math.max(
      Number(localState.lastUpdated) || 0,
      Number(cloudData.lastUpdated) || 0,
      Date.now()
    );

    return merged;
  },

  init() {
    const auth = window.firebaseAuth;
    if (!auth) { setTimeout(() => this.init(), 500); return; }
    if (this._initialized) return;
    this._initialized = true;

    window.firebaseOnAuthStateChanged(async (user) => {
      this.currentUser = user;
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

  // ==== المزامنة اللحظية (تستمع للمجموعات مباشرة) ====
  startRealtimeListener(uid) {
    if (!window.firebaseDB) return;
    this.stopRealtimeListener();
    const db = window.firebaseDB;

    const listenToCollection = (colName, stateKey) => {
      let first = true;
      const unsub = db.collection('users').doc(uid).collection(colName).onSnapshot((snap) => {
        // تجاهل صدى كتاباتنا نحن فقط، ولا نُسقط تغييرات الأجهزة الأخرى
        if (snap.metadata && snap.metadata.hasPendingWrites) return;
        const isFirst = first; first = false;
        let hasChanges = false;
        if (!Array.isArray(state[stateKey])) state[stateKey] = [];
        snap.docChanges().forEach((change) => {
          const data = change.doc.data();
          if (change.type === 'added' || change.type === 'modified') {
            const arr = state[stateKey];
            const idx = arr.findIndex(x => String(x.id) === String(data.id));
            if (idx > -1) {
              const before = JSON.stringify(arr[idx]);
              arr[idx] = this._mergeById([arr[idx]], [data])[0];
              if (JSON.stringify(arr[idx]) !== before) hasChanges = true;
            } else { arr.push(data); hasChanges = true; }
          } else if (change.type === 'removed') {
            const n = state[stateKey].length;
            state[stateKey] = state[stateKey].filter(x => String(x.id) !== String(data.id));
            if (state[stateKey].length !== n) hasChanges = true;
          }
        });
        if (hasChanges) this._scheduleRemoteRefresh(!isFirst);
      }, (err) => console.error('listen ' + colName, err));
      this._unsubscribes.push(unsub);
    };

    this._syncCollections.forEach((key) => listenToCollection(key, key));

    this.startPrintListener(uid);
  },

  stopRealtimeListener() {
    this._unsubscribes.forEach(unsub => { try { unsub(); } catch(e){} });
    this._unsubscribes = [];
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
      setTimeout(() => { this._isRemoteUpdate = false; }, 500);
    }, 250);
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
          // احجز الطلب أولاً حتى لا يُسلَّم مرة ثانية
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

  async _mirrorCollections(data) {
    if (!this.currentUser || !window.firebaseDB || !data) return;
    const uid = this.currentUser.uid;
    const db = window.firebaseDB;
    const pending = [];
    
    const collect = (arr, col) => {
      (Array.isArray(arr) ? arr : []).forEach((item) => {
        if (!item || item.id == null) return;
        const touched = Math.max(Number(item._localTs) || 0, Number(item.deletedAt) || 0, Number(item.ts) || 0);
        if (item._mirroredAt && !item._isDirty && Number(item._mirroredAt) >= touched) return;
        pending.push({ col, item });
      });
    };
    
    // أولوية الزبائن: نجمعهم أولاً ونرفعهم في دفعة منفصلة أسرع
    collect(data.clients, 'clients');
    const clientsPending = pending.splice(0, pending.length); // خذ كل ما جمعناه للزبائن
    
    this._syncCollections.forEach((key) => {
      if (key === 'clients') return; // تم مسبقاً
      collect(data[key], key);
    });
    
    const uploadChunk = async (list, chunkSize = 200) => {
      if (!list.length) return;
      for (let i = 0; i < list.length; i += chunkSize) {
        const batch = db.batch();
        list.slice(i, i + chunkSize).forEach(({ col, item }) => {
          const clean = JSON.parse(JSON.stringify(item));
          delete clean._isDirty;
          const ref = db.collection('users').doc(uid).collection(col).doc(String(item.id));
          batch.set(ref, clean, { merge: true });
        });
        await batch.commit();
      }
    };

    // رفع الزبائن أولاً وبسرعة
    await uploadChunk(clientsPending, 100);
    
    // ثم باقي البيانات
    await uploadChunk(pending, 250);
    
    const now = Date.now();
    [...clientsPending, ...pending].forEach(({ item }) => {
      item._mirroredAt = now;
      delete item._isDirty;
    });
    if (typeof captureCloudFingerprint === 'function') captureCloudFingerprint();
    
    if (window.AshourDB && typeof AshourDB.save === 'function' && typeof state !== 'undefined') {
      await AshourDB.save(state);
    }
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
          : `<i class="fa-solid fa-cloud text-emerald-300"></i> متزامن`;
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
      if(!this._isRemoteUpdate) this._hasPendingUpload = true;
      return false;
    }

    this._isSyncing = true;
    this._updateLoginUI(this.currentUser);

    try {
      // ✅ إصلاح: تم إزالة حفظ الوثيقة الكبيرة (store/data) لمنع حد 1 ميجابايت.
      // نحن نعتمد الآن كلياً على _mirrorCollections
      try {
        await this._mirrorCollections(data);
        this._suppressEchoUntil = Date.now() + 1200; // تسريع التفاعل
      } catch (mirrorErr) {
        console.error('mirror collections error', mirrorErr);
      }

      this._hasPendingUpload = false;
      this._isSyncing = false;
      this._updateLoginUI(this.currentUser);

      if (this._pendingSave) {
        const pending = this._pendingSave;
        this._pendingSave = null;
        setTimeout(() => this.saveToCloud(pending), 250);
      }
      return true;
    } catch (e) {
      console.error('Firebase Save Error:', e);
      this._hasPendingUpload = true;
      this._isSyncing = false;
      this._updateLoginUI(this.currentUser);
      return false;
    }
  },

  async loadFromCloud(uid) {
    if (!navigator.onLine || !window.firebaseDB || typeof state === 'undefined') return;
    this._isSyncing = true;
    this._updateLoginUI(this.currentUser);

    try {
      const db = window.firebaseDB;

      // جلب كل المجموعات (منتجات، زبائن، فواتير، مدفوعات، ديون، مصاريف، مرتجعات...)
      const snaps = await Promise.all(
        this._syncCollections.map((col) => db.collection('users').doc(uid).collection(col).get())
      );

      let hasCloudData = false;
      this._syncCollections.forEach((key, i) => {
        const snap = snaps[i];
        if (!snap || snap.empty) return;
        const remote = snap.docs.map((d) => d.data());
        const local = Array.isArray(state[key]) ? state[key] : [];
        state[key] = this._mergeById(local, remote);
        hasCloudData = true;
      });

      if (hasCloudData) {
        if (window.AshourDB && typeof AshourDB.save === 'function') await AshourDB.save(state);
        if (typeof ensureCookieProducts === 'function') await ensureCookieProducts();
        if (typeof refreshCategoryWidgets === 'function') refreshCategoryWidgets();
        if (typeof initPOSCategories === 'function') initPOSCategories();
        if (typeof renderAll === 'function') renderAll();
        if (typeof captureCloudFingerprint === 'function') captureCloudFingerprint();
        if (typeof toast === 'function') toast('تم تحديث البيانات من السحابة', 'info');
      } else {
        // إذا كانت المجموعات فارغة (أول استخدام)، نرفع البيانات المحلية
        this._isSyncing = false;
        await this.saveToCloud(state);
      }
    } catch (e) {
      console.error('Firebase Load Error:', e);
      this._hasPendingUpload = true;
    } finally {
      this._isSyncing = false;
      this._updateLoginUI(this.currentUser);
    }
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
