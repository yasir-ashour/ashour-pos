/* firebase-sync.js — المزامنة السحابية الحقيقية */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// =================================================================
// ✅ تم وضع بيانات مشروعك هنا بنجاح
// =================================================================
const firebaseConfig = { 
  apiKey: "AIzaSyDrP28cCIUEijbGkUqkz-OtUFrLlvLsmeY", 
  authDomain: "ashour-pos.firebaseapp.com", 
  projectId: "ashour-pos", 
  storageBucket: "ashour-pos.firebasestorage.app", 
  messagingSenderId: "619934148936", 
  appId: "1:619934148936:web:2ab4014729d64fb8786b7d",
  measurementId: "G-2G1WE91GVC"
};
// =================================================================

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
      if(e.code === 'auth/popup-blocked') Swal.fire('خطأ', 'المتصفح منع النافذة، يرجى السماح بالنوافذ المنبثقة', 'error');
      else if(e.code === 'auth/unauthorized-domain') Swal.fire('خطأ', 'هذا النطاق غير مصرح به في Firebase. يرجى إضافته في إعدادات Authentication.', 'error');
      else Swal.fire('خطأ', 'فشل تسجيل الدخول: ' + e.message, 'error'); 
    }
  },

  async logout() {
    if(!auth) return;
    const r = await Swal.fire({ title: 'تسجيل خروج؟', icon: 'question', showCancelButton: true, confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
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
