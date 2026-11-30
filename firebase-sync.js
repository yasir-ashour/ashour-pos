/* firebase-sync.js — المزامنة السحابية الحقيقية */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// ⚠️ ضع بيانات مشروعك هنا من لوحة تحكم Firebase
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_AUTH_DOMAIN",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_STORAGE_BUCKET",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

let app, auth, db;
try {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
} catch (e) { console.warn("Firebase config missing or invalid", e); }

const provider = new GoogleAuthProvider();

window.FireSync = {
  currentUser: null,
  _unsubscribeMain: null,

  async login() {
    if(!auth) return Swal.fire('خطأ', 'إعدادات Firebase غير مكتملة', 'error');
    try { await signInWithPopup(auth, provider); } 
    catch (e) { 
      if(e.code === 'auth/popup-blocked') Swal.fire('خطأ', 'المتصفح منع النافذة', 'error');
      else Swal.fire('خطأ', 'فشل تسجيل الدخول: ' + e.message, 'error'); 
    }
  },

  async logout() {
    if(!auth) return;
    const r = await Swal.fire({ title: 'تسجيل خروج؟', icon: 'question', showCancelButton: true });
    if (r.isConfirmed) await signOut(auth);
  },

  init() {
    if(!auth) return;
    onAuthStateChanged(auth, async (user) => {
      this.currentUser = user;
      const statusEl = document.getElementById('syncStatus');
      const btnText = document.getElementById('settingsGoogleBtnText');
      
      if (user) {
        if(statusEl) statusEl.innerHTML = `<i class="fa-solid fa-bolt text-emerald-300"></i> متزامن`;
        if(btnText) btnText.textContent = 'تسجيل الخروج';
        await this.loadInitialData(user.uid);
        this.startRealtimeListeners(user.uid);
      } else {
        if(statusEl) statusEl.innerHTML = `<i class="fa-solid fa-hard-drive text-emerald-300"></i> محلي`;
        if(btnText) btnText.textContent = 'تسجيل الدخول بـ Google';
        if(this._unsubscribeMain) this._unsubscribeMain();
      }
    });
  },

  async saveToCloud(data) {
    if (!this.currentUser || !db) return;
    try {
      const uid = this.currentUser.uid;
      const mainRef = doc(db, 'users', uid, 'store', 'main');
      await setDoc(mainRef, { 
        products: data.products, 
        clients: data.clients, 
        storeInfo: data.storeInfo, 
        exchangeRate: data.exchangeRate, 
        lastUpdated: Date.now() 
      }, { merge: true });
    } catch(e) { console.error("Sync save error:", e); }
  },

  async loadInitialData(uid) {
    if(!db) return;
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'store', 'main'));
      if(snap.exists()) {
         const data = snap.data();
         // دمج البيانات
         if(data.products) state.products = data.products;
         if(data.clients) state.clients = data.clients;
         if(data.storeInfo) state.storeInfo = data.storeInfo;
         if(typeof safeRenderAll === 'function') safeRenderAll();
         else if(typeof renderAll === 'function') renderAll();
      }
    } catch(e) { console.error("Load error:", e); }
  },

  startRealtimeListeners(uid) {
    if(!db) return;
    if(this._unsubscribeMain) this._unsubscribeMain();
    
    this._unsubscribeMain = onSnapshot(doc(db, 'users', uid, 'store', 'main'), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data.products) state.products = data.products;
        if (data.clients) state.clients = data.clients;
        if (typeof safeRenderAll === 'function') safeRenderAll();
        else if(typeof renderAll === 'function') renderAll();
      }
    });
  }
};

window.handleGoogleLoginClick = function () {
  if (window.FireSync.currentUser) window.FireSync.logout();
  else window.FireSync.login();
};

document.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => window.FireSync.init(), 1000);
});
