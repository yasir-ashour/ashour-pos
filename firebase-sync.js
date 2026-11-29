/* firebase-sync.js — مزامنة لحظية متعددة الأجهزة */
const FireSync = {
  currentUser: null,
  _isSyncing: false,
  _initialized: false,
  _listeners: [],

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
          // نحتفظ بالحقوق المحلية للحقول الحساسة (السعر، المخزون) لأنها business-critical
          const merged = { ...existing, ...item };
          // لو الفرق أقل من 30 ثانية، المحلي يفوز في المخزون
          if (existing._localTs && (Date.now() - existing._localTs) < 30000) {
            merged.stock = existing.stock;
          }
          map.set(key, merged);
        } else {
          map.set(key, item);
        }
      }
    });
    return Array.from(map.values());
  },

  init() {
    const auth = window.firebaseAuth;
    if (!auth) { setTimeout(() => this.init(), 500); return; }
    if (this._initialized) return;
    this._initialized = true;

    window.firebaseOnAuthStateChanged(auth, async (user) => {
      this.currentUser = user;
      this._updateLoginUI(user);
      if (user) {
        if (navigator.onLine) {
          this.startRealtimeListeners(user.uid);
          await this.loadInitialData(user.uid);
        }
      } else {
        this.stopRealtimeListeners();
      }
    });

    window.addEventListener('online', () => this._updateLoginUI(this.currentUser));
    window.addEventListener('offline', () => this._updateLoginUI(this.currentUser));
  },

  _updateLoginUI(user) {
    const isOnline = navigator.onLine;
    const btn = document.getElementById('settingsGoogleBtn');
    const text = document.getElementById('settingsGoogleBtnText');
    const statusEl = document.getElementById('settingsSyncStatus');
    const emailEl = document.getElementById('settingsSyncEmail');
    const headerStatus = document.getElementById('syncStatus');

    if (!isOnline && headerStatus) {
      headerStatus.innerHTML = `<i class="fa-solid fa-wifi-slash text-amber-300"></i> أوفلاين (محلي 100%)`;
    }

    if (user) {
      if (text) text.textContent = 'تسجيل الخروج';
      if (btn) {
        btn.classList.remove('bg-white', 'text-blue-700', 'border-blue-300', 'hover:bg-blue-50');
        btn.classList.add('bg-rose-50', 'text-rose-700', 'border-rose-300', 'hover:bg-rose-100');
      }
      if (statusEl) {
        if (!isOnline) statusEl.innerHTML = `<span class="text-amber-600 font-bold"><i class="fa-solid fa-cloud-slash"></i> غير متصل</span>`;
        else statusEl.innerHTML = `<span class="text-emerald-600 font-bold"><i class="fa-solid fa-bolt"></i> مزامنة لحظية متصلة</span>`;
      }
      if (emailEl) emailEl.textContent = user.email || '';
      if (headerStatus && isOnline) headerStatus.innerHTML = `<i class="fa-solid fa-bolt text-emerald-300"></i> متزامن لحظياً`;
    } else {
      if (text) text.textContent = 'تسجيل الدخول بـ Google';
      if (btn) {
        btn.classList.add('bg-white', 'text-blue-700', 'border-blue-300', 'hover:bg-blue-50');
        btn.classList.remove('bg-rose-50', 'text-rose-700', 'border-rose-300', 'hover:bg-rose-100');
      }
      if (statusEl) statusEl.innerHTML = `<span class="text-slate-500"><i class="fa-solid fa-cloud-slash"></i> غير متزامن</span>`;
      if (emailEl) emailEl.textContent = 'سجّل الدخول للمزامنة اللحظية بين أجهزتك';
      if (headerStatus && isOnline) headerStatus.innerHTML = `<i class="fa-solid fa-hard-drive text-emerald-300"></i> تخزين محلي`;
    }
  },

  async login() {
    if (!navigator.onLine) return Swal.fire('لا يوجد إنترنت', 'تسجيل الدخول يحتاج اتصالاً.', 'info');
    if (!window.firebaseAuth || !window.firebaseSignIn) return;
    try {
      await window.firebaseSignIn(window.firebaseAuth, window.googleProvider);
    } catch (error) {
      if (error.code === 'auth/popup-blocked') Swal.fire('خطأ', 'المتصفح منع النافذة. اسمح بها.', 'error');
      else if (error.code === 'auth/unauthorized-domain') Swal.fire('خطأ', 'النطاق غير مصرح في Firebase.', 'error');
      else Swal.fire('خطأ', error.message || 'فشل تسجيل الدخول', 'error');
    }
  },

  async logout() {
    if (!window.firebaseAuth || !window.firebaseSignOut) return;
    const confirmed = await Swal.fire({ title: 'تسجيل خروج؟', icon: 'question', showCancelButton: true, confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
    if (confirmed.isConfirmed) {
      this.stopRealtimeListeners();
      await window.firebaseSignOut(window.firebaseAuth);
    }
  },

  startRealtimeListeners(uid) {
    this.stopRealtimeListeners();
    if (!window.firebaseDB || !window.firebaseOnSnapshot) return;

    // 1. الوثيقة الأساسية (منتجات، زبائن، إعدادات)
    const mainDocRef = window.firebaseDoc(window.firebaseDB, 'users', uid, 'store', 'main');
    const unsubMain = window.firebaseOnSnapshot(mainDocRef, (docSnap) => {
      if (!docSnap.exists()) return;
      const cloudMain = docSnap.data();
      if (!cloudMain.lastUpdated || cloudMain.lastUpdated <= (state.lastUpdated || 0)) return;
      state.products = this._mergeById(state.products, cloudMain.products || []);
      state.clients = this._mergeById(state.clients, cloudMain.clients || []);
      if (cloudMain.storeInfo) state.storeInfo = { ...state.storeInfo, ...cloudMain.storeInfo };
      if (cloudMain.exchangeRate) state.exchangeRate = cloudMain.exchangeRate;
      state.lastUpdated = cloudMain.lastUpdated;
      if (window.AshourDB) AshourDB.save(state);
      if (typeof renderAll === 'function') renderAll();
      if (typeof toast === 'function') toast('تم استلام تحديث للمنتجات أو الزبائن', 'info');
    });
    this._listeners.push(unsubMain);

    // 2. الفواتير (added + modified + removed)
    const invColRef = window.firebaseCollection(window.firebaseDB, 'users', uid, 'invoices');
    const unsubInvs = window.firebaseOnSnapshot(invColRef, (snapshot) => {
      let hasChange = false;
      snapshot.docChanges().forEach((change) => {
        const data = change.doc.data();
        if (change.type === 'added') {
          if (!state.invoices.some(i => i.id === data.id)) {
            state.invoices.push(data);
            hasChange = true;
            if (typeof playSound === 'function') playSound('scan');
            if (typeof toast === 'function') toast(`فاتورة جديدة: ${data.id}`, 'info');
          }
        } else if (change.type === 'modified') {
          const idx = state.invoices.findIndex(i => i.id === data.id);
          if (idx >= 0) { state.invoices[idx] = data; hasChange = true; }
          else { state.invoices.push(data); hasChange = true; }
          if (typeof toast === 'function') toast(`تحديث فاتورة: ${data.id}`, 'info');
        } else if (change.type === 'removed') {
          const before = state.invoices.length;
          state.invoices = state.invoices.filter(i => i.id !== data.id);
          if (state.invoices.length !== before) hasChange = true;
        }
      });
      if (hasChange) {
        if (window.AshourDB) AshourDB.save(state);
        if (typeof renderAll === 'function') renderAll();
      }
    });
    this._listeners.push(unsubInvs);
  },

  stopRealtimeListeners() {
    this._listeners.forEach(unsub => { try { unsub(); } catch (_) {} });
    this._listeners = [];
  },

  async loadInitialData(uid) {
    if (!window.firebaseDB || !window.firebaseGetDoc) return;
    const mainDocRef = window.firebaseDoc(window.firebaseDB, 'users', uid, 'store', 'main');
    const docSnap = await window.firebaseGetDoc(mainDocRef);
    if (docSnap.exists()) {
      const cloudMain = docSnap.data();
      state.products = this._mergeById(state.products, cloudMain.products || []);
      state.clients = this._mergeById(state.clients, cloudMain.clients || []);
      if (cloudMain.storeInfo) state.storeInfo = { ...state.storeInfo, ...cloudMain.storeInfo };
      if (cloudMain.exchangeRate) state.exchangeRate = cloudMain.exchangeRate;
      state.lastUpdated = Math.max(state.lastUpdated || 0, cloudMain.lastUpdated || 0);
    }
    if (window.AshourDB) AshourDB.save(state);
    if (typeof renderAll === 'function') renderAll();
  },

  async saveToCloud(data) {
    if (!this.currentUser || !window.firebaseDB) return false;
    if (!navigator.onLine) return false;
    try {
      const uid = this.currentUser.uid;
      const stamp = Date.now();
      data.lastUpdated = stamp;

      const mainPayload = {
        products: data.products, clients: data.clients,
        storeInfo: data.storeInfo, exchangeRate: data.exchangeRate,
        lastUpdated: stamp
      };
      const mainDocRef = window.firebaseDoc(window.firebaseDB, 'users', uid, 'store', 'main');
      await window.firebaseSetDoc(mainDocRef, mainPayload);

      if (!data.syncedInvoices || !Array.isArray(data.syncedInvoices)) {
        data.syncedInvoices = JSON.parse(localStorage.getItem('ashour_synced_invoices') || '[]');
      }
      const newInvoices = data.invoices.filter(inv => !data.syncedInvoices.includes(inv.id));
      for (const inv of newInvoices) {
        const invDocRef = window.firebaseDoc(window.firebaseDB, 'users', uid, 'invoices', String(inv.id));
        await window.firebaseSetDoc(invDocRef, inv);
        data.syncedInvoices.push(inv.id);
      }
      if (newInvoices.length > 0) {
        localStorage.setItem('ashour_synced_invoices', JSON.stringify(data.syncedInvoices));
      }
      return true;
    } catch (e) {
      console.error('Sync error:', e);
      return false;
    }
  }
};

window.FireSync = FireSync;
window.handleGoogleLoginClick = function () {
  if (!FireSync._initialized) FireSync.init();
  if (FireSync.currentUser) FireSync.logout();
  else FireSync.login();
};
window.addEventListener('DOMContentLoaded', () => { setTimeout(() => FireSync.init(), 500); });
