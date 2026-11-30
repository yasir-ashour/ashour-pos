/* firebase-sync.js — مزامنة ذكية ومحسنة */
const FireSync = {
  currentUser: null, _initialized: false, _listeners: [], _isUploading: false,

  init() {
    const auth = window.firebaseAuth;
    if (!auth) { setTimeout(() => this.init(), 500); return; }
    if (this._initialized) return;
    this._initialized = true;

    window.firebaseOnAuthStateChanged(auth, async (user) => {
      this.currentUser = user;
      this._updateLoginUI(user);
      if (user) {
        if (navigator.onLine) { this.startRealtimeListeners(user.uid); await this.loadInitialData(user.uid); }
      } else this.stopRealtimeListeners();
    });

    window.addEventListener('online', () => {
      this._updateLoginUI(this.currentUser);
      if (this.currentUser) { this.startRealtimeListeners(this.currentUser.uid); this.flushQueue(); }
    });
    window.addEventListener('offline', () => this._updateLoginUI(this.currentUser));
  },

  _updateLoginUI(user) {
    const isOnline = navigator.onLine;
    const btn = document.getElementById('settingsGoogleBtn');
    const text = document.getElementById('settingsGoogleBtnText');
    const statusEl = document.getElementById('settingsSyncStatus');
    const emailEl = document.getElementById('settingsSyncEmail');
    const headerStatus = document.getElementById('syncStatus');

    if (!isOnline && headerStatus) headerStatus.innerHTML = `<i class="fa-solid fa-wifi-slash text-amber-300"></i> أوفلاين (محلي)`;
    if (user) {
      if (text) text.textContent = 'تسجيل الخروج';
      if (btn) { btn.classList.remove('bg-white','text-blue-700','border-blue-300','hover:bg-blue-50'); btn.classList.add('bg-rose-50','text-rose-700','border-rose-300','hover:bg-rose-100'); }
      if (statusEl) statusEl.innerHTML = isOnline ? `<span class="text-emerald-600 font-bold"><i class="fa-solid fa-bolt"></i> مزامنة لحظية</span>` : `<span class="text-amber-600 font-bold"><i class="fa-solid fa-cloud-slash"></i> غير متصل</span>`;
      if (emailEl) emailEl.textContent = user.email || '';
      if (headerStatus && isOnline) headerStatus.innerHTML = `<i class="fa-solid fa-bolt text-emerald-300"></i> متزامن`;
    } else {
      if (text) text.textContent = 'تسجيل الدخول بـ Google';
      if (btn) { btn.classList.add('bg-white','text-blue-700','border-blue-300','hover:bg-blue-50'); btn.classList.remove('bg-rose-50','text-rose-700','border-rose-300','hover:bg-rose-100'); }
      if (statusEl) statusEl.innerHTML = `<span class="text-slate-500"><i class="fa-solid fa-cloud-slash"></i> غير متزامن</span>`;
      if (emailEl) emailEl.textContent = 'سجّل الدخول للمزامنة';
      if (headerStatus && isOnline) headerStatus.innerHTML = `<i class="fa-solid fa-hard-drive text-emerald-300"></i> محلي`;
    }
  },

  async login() {
    if (!navigator.onLine) return Swal.fire('لا يوجد إنترنت', 'تسجيل الدخول يحتاج اتصالاً.', 'info');
    if (!window.firebaseAuth || !window.firebaseSignIn) return;
    try { await window.firebaseSignIn(window.firebaseAuth, window.googleProvider); }
    catch (e) {
      if (e.code === 'auth/popup-blocked') Swal.fire('خطأ', 'المتصفح منع النافذة.', 'error');
      else if (e.code === 'auth/unauthorized-domain') Swal.fire('خطأ', 'النطاق غير مصرح.', 'error');
    }
  },
  async logout() {
    if (!window.firebaseAuth || !window.firebaseSignOut) return;
    const r = await Swal.fire({ title: 'تسجيل خروج؟', icon: 'question', showCancelButton: true, confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
    if (r.isConfirmed) { this.stopRealtimeListeners(); await window.firebaseSignOut(window.firebaseAuth); }
  },

  _mergeById(localArr = [], remoteArr = []) {
    const map = new Map();
    (Array.isArray(localArr) ? localArr : []).forEach(it => { if (it && it.id != null) map.set(String(it.id), it); });
    (Array.isArray(remoteArr) ? remoteArr : []).forEach(it => {
      if (it && it.id != null) {
        const key = String(it.id);
        const ex = map.get(key);
        if (ex && typeof ex === 'object' && typeof it === 'object') {
          const merged = { ...ex, ...it };
          if (ex._localTs && (Date.now() - ex._localTs) < 30000) merged.stock = ex.stock;
          map.set(key, merged);
        } else map.set(key, it);
      }
    });
    return Array.from(map.values());
  },

  startRealtimeListeners(uid) {
    this.stopRealtimeListeners();
    if (!window.firebaseDB || !window.firebaseOnSnapshot) return;

    const mainRef = window.firebaseDoc(window.firebaseDB, 'users', uid, 'store', 'main');
    this._listeners.push(window.firebaseOnSnapshot(mainRef, (snap) => {
      if (!snap.exists()) return;
      const c = snap.data();
      if (!c.lastUpdated || c.lastUpdated <= (state.lastUpdated || 0)) return;
      if (Array.isArray(c.products)) state.products = this._mergeById(state.products, c.products);
      if (Array.isArray(c.clients)) state.clients = this._mergeById(state.clients, c.clients);
      if (c.storeInfo) state.storeInfo = { ...state.storeInfo, ...c.storeInfo };
      if (c.exchangeRate) state.exchangeRate = c.exchangeRate;
      state.lastUpdated = c.lastUpdated;
      window.AshourDB?.save(state);
      if (typeof safeRenderAll === 'function') safeRenderAll(); // تم التعديل
    }));

    const colls = [
      ['invoices', 'invoices'], ['payments', 'payments'], ['returns', 'returns'],
      ['purchases', 'purchases'], ['companyPayments', 'companyPayments'],
      ['expenses', 'expenses'], ['orders', 'orders'], ['personDebts', 'personDebts'],
      ['companies', 'companies'], ['directSales', 'directSales']
    ];
    colls.forEach(([name, arrKey]) => this._listenCollection(uid, name, arrKey));
  },

  _listenCollection(uid, name, arrKey) {
    const ref = window.firebaseCollection(window.firebaseDB, 'users', uid, name);
    this._listeners.push(window.firebaseOnSnapshot(ref, (snap) => {
      let changed = false;
      snap.docChanges().forEach(ch => {
        const arr = state[arrKey]; if (!Array.isArray(arr)) return;
        
        // إصلاح: معالجة الحذف
        if (ch.type === 'removed') {
          const index = arr.findIndex(x => x.id === ch.doc.id);
          if (index > -1) { arr.splice(index, 1); changed = true; }
          return;
        }

        const d = ch.doc.data(); if (!d || !d.id) return;
        const i = arr.findIndex(x => x.id === d.id);
        if (i < 0) { arr.push(d); changed = true; } 
        else if (JSON.stringify(arr[i]) !== JSON.stringify(d)) { arr[i] = d; changed = true; }
      });
      if (changed) {
        window.AshourDB?.save(state);
        if (typeof safeRenderAll === 'function') safeRenderAll(); // تم التعديل
      }
    }));
  },

  stopRealtimeListeners() { this._listeners.forEach(u => { try { u(); } catch (_) {} }); this._listeners = []; },

  async loadInitialData(uid) {
    if (!window.firebaseDB || !window.firebaseGetDoc) return;
    try {
      const snap = await window.firebaseGetDoc(window.firebaseDoc(window.firebaseDB, 'users', uid, 'store', 'main'));
      if (snap.exists()) {
        const c = snap.data();
        if (Array.isArray(c.products)) state.products = this._mergeById(state.products, c.products);
        if (Array.isArray(c.clients)) state.clients = this._mergeById(state.clients, c.clients);
        if (c.storeInfo) state.storeInfo = { ...state.storeInfo, ...c.storeInfo };
        if (c.exchangeRate) state.exchangeRate = c.exchangeRate;
        state.lastUpdated = Math.max(state.lastUpdated || 0, c.lastUpdated || 0);
      }
      window.AshourDB?.save(state);
      if (typeof safeRenderAll === 'function') safeRenderAll();
    } catch (_) {}
  },

  async saveToCloud(data) {
    if (!this.currentUser || !window.firebaseDB) return false;
    if (!navigator.onLine) { this._enqueue(data); return false; }
    try {
      const uid = this.currentUser.uid;
      const stamp = Date.now();
      data.lastUpdated = stamp;
      const payload = { products: data.products, clients: data.clients, storeInfo: data.storeInfo, exchangeRate: data.exchangeRate, lastUpdated: stamp };
      await window.firebaseSetDoc(window.firebaseDoc(window.firebaseDB, 'users', uid, 'store', 'main'), payload);
      
      const syncTasks = [
        this._syncCollection(uid, 'invoices', data.invoices, 'syncedInvoices'),
        this._syncCollection(uid, 'payments', data.payments, 'syncedPayments'),
        this._syncCollection(uid, 'returns', data.returns, 'syncedReturns'),
        this._syncCollection(uid, 'purchases', data.purchases, 'syncedPurchases'),
        this._syncCollection(uid, 'companyPayments', data.companyPayments, 'syncedCompanyPayments'),
        this._syncCollection(uid, 'expenses', data.expenses, 'syncedExpenses'),
        this._syncCollection(uid, 'orders', data.orders, 'syncedOrders'),
        this._syncCollection(uid, 'personDebts', data.personDebts, 'syncedPersonDebts'),
        this._syncCollection(uid, 'companies', data.companies, 'syncedCompanies'),
        this._syncCollection(uid, 'directSales', data.directSales, 'syncedDirectSales')
      ];
      await Promise.all(syncTasks);
      return true;
    } catch (e) { console.error('Sync error:', e); this._enqueue(data); return false; }
  },

  _hash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) { hash = ((hash << 5) - hash) + str.charCodeAt(i); hash |= 0; }
    return hash;
  },

  async _syncCollection(uid, collName, items, markerKey) {
    if (!Array.isArray(items) || !items.length) return;
    if (!Array.isArray(state[markerKey])) state[markerKey] = [];
    const synced = new Set(state[markerKey]);
    for (const item of items) {
      if (!item || !item.id) continue;
      const key = String(item.id);
      // إصلاح البصمة
      const hash = this._hash(JSON.stringify(item)) + '_' + (item.ts || 0) + '_' + (item.status || 'active');
      const composite = key + '::' + hash;
      if (synced.has(composite)) continue;
      try {
        await window.firebaseSetDoc(window.firebaseDoc(window.firebaseDB, 'users', uid, collName, key), item);
        state[markerKey].push(composite);
        if (state[markerKey].length > 5000) state[markerKey] = state[markerKey].slice(-3000);
      } catch (e) { console.warn(`${collName}/${key} fail:`, e); }
    }
    try { localStorage.setItem('ashour_sync_' + markerKey, JSON.stringify(state[markerKey])); } catch (_) {}
  },

  _enqueue(data) {
    try {
      const q = JSON.parse(localStorage.getItem('ashour_upload_queue') || '[]');
      q.push({ ts: Date.now() });
      if (q.length > 50) q.splice(0, q.length - 50);
      localStorage.setItem('ashour_upload_queue', JSON.stringify(q));
    } catch (_) {}
  },

  async flushQueue() {
    if (this._isUploading || !this.currentUser || !navigator.onLine) return;
    this._isUploading = true;
    try {
      const q = JSON.parse(localStorage.getItem('ashour_upload_queue') || '[]');
      if (!q.length) { this._isUploading = false; return; }
      localStorage.removeItem('ashour_upload_queue');
      await this.saveToCloud(state);
    } catch (_) {}
    this._isUploading = false;
  }
};

window.FireSync = FireSync;
window.handleGoogleLoginClick = function () {
  if (!FireSync._initialized) FireSync.init();
  if (FireSync.currentUser) FireSync.logout();
  else FireSync.login();
};
window.addEventListener('DOMContentLoaded', () => { setTimeout(() => FireSync.init(), 500); });
