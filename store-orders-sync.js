/**
 * المزامنة الآمنة والمجانية المباشرة لطلبات المتجر (ashour-e5e42) داخل ashour-pos
 * تعمل على خطة Firebase Spark المجانية مع الحفاظ الكامل على قواعد أمان Firestore
 */
(function () {
  const CATALOG_FIREBASE_CONFIG = {
    apiKey: "AIzaSyBxx1QuW66PEzHVgRllday9uPn_V-4zwfs",
    authDomain: "ashour-e5e42.firebaseapp.com",
    projectId: "ashour-e5e42",
    storageBucket: "ashour-e5e42.firebasestorage.app",
    messagingSenderId: "198701450405",
    appId: "1:198701450405:web:80275ed45ff3da7941f94c",
    measurementId: "G-MET5QXQWM5"
  };

  const LOCAL_STATUS_KEY = "ashour_catalog_order_statuses_v1";
  const KNOWN_IDS = new Set();
  let remoteOrders = [];
  let catApp = null;
  let catAuth = null;
  let catDb = null;
  let unsubOrders = null;
  let initialLoadDone = false;
  let authState = "checking"; // checking | signed_out | connected | denied | error
  let authMessage = "";

  const STATUS_META = {
    new: { label: "جديد", cls: "bg-amber-100 text-amber-800 border-amber-200" },
    preparing: { label: "قيد التجهيز", cls: "bg-blue-100 text-blue-800 border-blue-200" },
    converted: { label: "تم التحويل", cls: "bg-emerald-100 text-emerald-800 border-emerald-200" },
    cancelled: { label: "ملغي", cls: "bg-rose-100 text-rose-800 border-rose-200" },
  };

  function loadLocalStatuses() {
    try { return JSON.parse(localStorage.getItem(LOCAL_STATUS_KEY) || "{}"); }
    catch (_) { return {}; }
  }
  function saveLocalStatus(id, status) {
    try {
      const map = loadLocalStatuses();
      map[String(id)] = status;
      localStorage.setItem(LOCAL_STATUS_KEY, JSON.stringify(map));
    } catch (_) {}
  }
  function normAr(t) {
    return typeof window.normalizeArabic === "function"
      ? window.normalizeArabic(String(t || ""))
      : String(t || "").toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").trim();
  }
  function esc(s) {
    return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function fmt(n) { return Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  function toMillis(ts) {
    if (!ts) return Date.now();
    if (typeof ts === "number") return ts;
    if (typeof ts.toMillis === "function") return ts.toMillis();
    if (typeof ts.seconds === "number") return ts.seconds * 1000;
    const p = Date.parse(String(ts));
    return Number.isFinite(p) ? p : Date.now();
  }

  function normalizeRemoteDoc(doc) {
    const d = doc.data() || {};
    const statuses = loadLocalStatuses();
    const c = d.customer || {};
    const rawItems = Array.isArray(d.items) ? d.items : (Array.isArray(d.cart) ? d.cart : []);
    const items = rawItems.map((i) => ({
      name: String(i.name || i.title || "منتج"),
      flavor: String(i.flavor || i.selectedFlavor || ""),
      qty: Number(i.qty || i.quantity || 1),
      price: Number(i.price || 0),
      boxesPerCarton: Number(i.boxesPerCarton || 1),
      subtotal: Number(i.qty || i.quantity || 1) * Number(i.price || 0),
    }));
    const id = String(doc.id);
    const createdAt = toMillis(d.createdAt || d.timestamp || d.date);
    return {
      id,
      orderCode: String(d.orderCode || d.code || id.slice(-4)),
      source: "catalog_app",
      storeStatus: statuses[id] || d.storeStatus || "new",
      customerName: String(c.name || d.customerName || d.name || "زبون المتجر"),
      shopName: String(c.shop || d.shopName || d.shop || ""),
      phone: String(c.phone || d.phone || ""),
      address: String(c.address || d.address || d.addr || ""),
      notes: String(c.notes || d.notes || ""),
      items,
      total: Number(d.total || d.totalPrice || items.reduce((a, i) => a + i.subtotal, 0)),
      createdAt,
      dueTs: createdAt,
    };
  }

  function getMergedOrders() {
    const byId = new Map();
    const localPos = (window.state && Array.isArray(window.state.orders) ? window.state.orders : [])
      .filter((o) => !o.deleted && o.source === "catalog_app");
    localPos.forEach((o) => byId.set(String(o.id), o));
    remoteOrders.forEach((o) => {
      const ex = byId.get(o.id);
      byId.set(o.id, ex ? Object.assign({}, o, { storeStatus: ex.storeStatus || o.storeStatus }) : o);
    });
    return Array.from(byId.values()).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  }

  function setOrderStatus(id, nextStatus) {
    saveLocalStatus(id, nextStatus);
    const r = remoteOrders.find((o) => String(o.id) === String(id));
    if (r) r.storeStatus = nextStatus;
    if (window.state && Array.isArray(window.state.orders)) {
      const l = window.state.orders.find((o) => String(o.id) === String(id));
      if (l) {
        l.storeStatus = nextStatus;
        l.status = nextStatus === "converted" || nextStatus === "cancelled" ? nextStatus : "pending";
        l.updatedAt = Date.now();
        if (typeof window.saveState === "function") window.saveState();
        if (typeof window.syncCollectionDoc === "function") window.syncCollectionDoc("orders", l);
      }
    }
    if (typeof window.updateOrdersBadge === "function") window.updateOrdersBadge();
    render();
  }

  function convertToPos(id) {
    const order = getMergedOrders().find((o) => String(o.id) === String(id));
    if (!order) return;
    if (window.state && Array.isArray(window.state.orders)) {
      if (!window.state.orders.find((o) => String(o.id) === String(id))) {
        const posOrder = Object.assign({}, order, { status: "pending", storeStatus: "converted", updatedAt: Date.now(), deleted: false });
        window.state.orders.push(posOrder);
        if (typeof window.saveState === "function") window.saveState();
        if (typeof window.syncCollectionDoc === "function") window.syncCollectionDoc("orders", posOrder);
      }
    }
    setOrderStatus(id, "converted");
    if (typeof window.loadOrderToPOS === "function") window.loadOrderToPOS(id);
  }

  function signInCatalogAdmin() {
    if (!catAuth || typeof window.firebase === "undefined") return;
    const provider = new window.firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    catAuth.signInWithPopup(provider).catch((err) => {
      authState = "error";
      authMessage = err && err.message ? err.message : "تعذّر تسجيل الدخول";
      render();
    });
  }

  function signOutCatalogAdmin() {
    if (unsubOrders) { unsubOrders(); unsubOrders = null; }
    remoteOrders = [];
    if (catAuth) catAuth.signOut().catch(() => {});
  }

  function attachOrdersListener() {
    if (!catDb) return;
    if (unsubOrders) unsubOrders();
    unsubOrders = catDb.collection("orders").onSnapshot(
      (snapshot) => {
        authState = "connected";
        authMessage = "";
        remoteOrders = snapshot.docs.map(normalizeRemoteDoc);
        render();
        initialLoadDone = true;
      },
      (err) => {
        authState = err && err.code === "permission-denied" ? "denied" : "error";
        authMessage = authState === "denied"
          ? "هذا الحساب ليس أدمن في مشروع Ashour. سجّل الدخول بحساب الأدمن الصحيح."
          : (err && err.message ? err.message : "تعذّر جلب الطلبات");
        render();
      }
    );
  }

  function renderAuthBanner() {
    const view = document.getElementById("view-store-orders");
    if (!view) return;
    let banner = document.getElementById("storeOrdersAuthBanner");
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "storeOrdersAuthBanner";
      view.insertBefore(banner, view.children[1] || null);
    }
    if (authState === "connected") {
      banner.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-2 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200"><span><i class="fa-solid fa-circle-check ml-1"></i> مزامنة المتجر متصلة وآمنة (${esc(catAuth?.currentUser?.email || "")})</span><button onclick="window.StoreOrdersUI.signOutCatalogAdmin()" class="underline font-semibold">تغيير الحساب</button></div>`;
    } else if (authState === "denied" || authState === "error") {
      banner.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl px-4 py-3 text-xs text-rose-800 dark:text-rose-200"><span><i class="fa-solid fa-shield-halved ml-1"></i> ${esc(authMessage)}</span><button onclick="window.StoreOrdersUI.signInCatalogAdmin()" class="bg-[#0F5C4E] text-white font-bold px-3 py-1.5 rounded-lg">تسجيل دخول بحساب الأدمن</button></div>`;
    } else if (authState === "signed_out") {
      banner.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-3 text-sm text-amber-900 dark:text-amber-100"><span><i class="fa-solid fa-lock ml-1"></i> لحماية بيانات الزبائن، فعّل مزامنة طلبات المتجر مرة واحدة بحساب الأدمن.</span><button onclick="window.StoreOrdersUI.signInCatalogAdmin()" class="bg-[#0F5C4E] hover:bg-[#0A3F35] text-white text-xs font-bold px-4 py-2 rounded-xl"><i class="fa-brands fa-google ml-1"></i> تفعيل المزامنة الآمنة</button></div>`;
    } else {
      banner.innerHTML = "";
    }
  }

  function render() {
    renderAuthBanner();
    const orders = getMergedOrders();
    ["storeOrdersBadge", "storeOrdersBadgeMobile"].forEach((id) => { const badge = document.getElementById(id);
    if (badge) {
      const c = orders.filter((o) => (o.storeStatus || "new") === "new").length;
      badge.textContent = String(c);
      badge.classList.toggle("hidden", c === 0);
    }});
    if (initialLoadDone) {
      const incoming = orders.filter((o) => !KNOWN_IDS.has(o.id) && (o.storeStatus || "new") === "new");
      if (incoming.length && window.Swal) {
        window.Swal.fire({ toast: true, position: "top-start", icon: "info", title: "وصل طلب جديد من المتجر (#" + (incoming[0].orderCode || "") + ")", showConfirmButton: false, timer: 4500 });
      }
    }
    orders.forEach((o) => KNOWN_IDS.add(o.id));

    const grid = document.getElementById("storeOrdersGrid");
    if (!grid) return;
    const filter = (document.getElementById("storeOrdersFilter")?.value || "all").toLowerCase();
    const q = normAr(document.getElementById("storeOrdersSearch")?.value || "");
    const list = orders.filter((o) => {
      const st = (o.storeStatus || "new").toLowerCase();
      if (filter !== "all" && st !== filter) return false;
      return !q || normAr(`${o.orderCode || ""} ${o.customerName || ""} ${o.shopName || ""} ${o.phone || ""} ${o.address || ""}`).includes(q);
    });
    if (!list.length) {
      grid.innerHTML = '<div class="col-span-full text-center py-12 bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-500"><i class="fa-solid fa-box-open text-3xl mb-2 text-[#0F5C4E]/60"></i><p class="font-semibold">لا توجد طلبات متجر مطابقة حالياً</p></div>';
      return;
    }
    grid.innerHTML = list.map((o) => {
      const m = STATUS_META[o.storeStatus || "new"] || STATUS_META.new;
      const items = (Array.isArray(o.items) ? o.items : []).map((i) =>
        `<li class="flex justify-between text-xs py-1 border-b border-slate-100 dark:border-slate-800 last:border-0"><span>${esc(i.name)}${i.flavor ? ` <span class="text-slate-400">(${esc(i.flavor)})</span>` : ""}</span><span class="font-semibold">${Number(i.qty || 1)} × ${fmt(i.price)}</span></li>`
      ).join("");
      const waPhone = String(o.phone || "").replace(/\D/g, "");
      const waLink = waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(`مرحباً ${o.customerName || ""}، تم استلام طلبكم رقم #${o.orderCode || ""} من مركز عاشور للتجارة.`)}` : "";
      return `<article class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700 p-4 shadow-sm flex flex-col justify-between gap-3"><div class="space-y-2"><div class="flex items-center justify-between gap-2"><span class="font-bold text-sm text-[#0F5C4E] dark:text-emerald-300">طلب #${esc(o.orderCode || o.id)}</span><span class="text-[11px] px-2 py-0.5 rounded-full border font-semibold ${m.cls}">${m.label}</span></div><div class="text-xs text-slate-600 dark:text-slate-300 space-y-1"><p><strong>الزبون:</strong> ${esc(o.customerName || "—")}</p>${o.shopName ? `<p><strong>المحل:</strong> ${esc(o.shopName)}</p>` : ""}${o.phone ? `<p><strong>الهاتف:</strong> ${esc(o.phone)}</p>` : ""}${o.address ? `<p><strong>العنوان:</strong> ${esc(o.address)}</p>` : ""}${o.notes ? `<p class="text-amber-700 dark:text-amber-300"><strong>ملاحظة:</strong> ${esc(o.notes)}</p>` : ""}</div><ul class="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-2.5 max-h-40 overflow-y-auto">${items}</ul></div><div class="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800"><div class="flex justify-between font-bold text-sm"><span class="text-slate-500">الإجمالي:</span><span class="text-[#0F5C4E] dark:text-[#D4AF37]">${fmt(o.total)}</span></div><div class="flex flex-wrap gap-2"><button onclick="window.StoreOrdersUI.convertToPos('${esc(o.id)}')" class="flex-1 bg-[#0F5C4E] hover:bg-[#0A3F35] text-white text-xs font-bold py-2 px-3 rounded-xl transition"><i class="fa-solid fa-cash-register ml-1"></i> تحويل إلى الكاشير</button><button onclick="window.StoreOrdersUI.setOrderStatus('${esc(o.id)}','preparing')" class="bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold py-2 px-2.5 rounded-xl transition" title="تجهيز"><i class="fa-solid fa-clock"></i></button>${waLink ? `<a href="${waLink}" target="_blank" rel="noopener" class="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold py-2 px-2.5 rounded-xl transition" title="واتساب"><i class="fa-brands fa-whatsapp"></i></a>` : ""}<button onclick="window.StoreOrdersUI.setOrderStatus('${esc(o.id)}','cancelled')" class="bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold py-2 px-2.5 rounded-xl transition" title="إلغاء"><i class="fa-solid fa-xmark"></i></button></div></div></article>`;
    }).join("");
  }

  function initCatalogApp() {
    if (catApp || typeof window.firebase === "undefined") return;
    try {
      const apps = window.firebase.apps || [];
      catApp = apps.find((a) => a && a.name === "ashourCatalog") ||
        window.firebase.initializeApp(CATALOG_FIREBASE_CONFIG, "ashourCatalog");
      catDb = catApp.firestore();
      catAuth = catApp.auth();
      catAuth.onAuthStateChanged((user) => {
        if (user) {
          attachOrdersListener();
        } else {
          if (unsubOrders) { unsubOrders(); unsubOrders = null; }
          authState = "signed_out";
          render();
        }
      });
    } catch (e) {
      authState = "error";
      authMessage = e && e.message ? e.message : "خطأ في التهيئة";
      render();
    }
  }

  window.StoreOrdersUI = { render, setOrderStatus, convertToPos, signInCatalogAdmin, signOutCatalogAdmin };
  if (typeof window.renderOrders === "function") {
    const orig = window.renderOrders;
    window.renderOrders = function () { const r = orig.apply(this, arguments); render(); return r; };
  }
  document.addEventListener("DOMContentLoaded", function () {
    render();
    initCatalogApp();
    setTimeout(initCatalogApp, 2000);
  });
})();
