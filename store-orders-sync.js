/**
 * المزامنة المجانية المباشرة لطلبات المتجر (Ashour / ashour-e5e42) داخل ashour-pos
 * تعمل على خطة Firebase Spark المجانية بدون الحاجة إلى Cloud Functions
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
  let listenerStarted = false;
  let initialLoadDone = false;
  let catalogDb = null;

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
    const parsed = Date.parse(String(ts));
    return Number.isFinite(parsed) ? parsed : Date.now();
  }

  function normalizeRemoteDoc(doc) {
    const d = doc.data() || {};
    const statuses = loadLocalStatuses();
    const customer = d.customer || {};
    const rawItems = Array.isArray(d.items) ? d.items : (Array.isArray(d.cart) ? d.cart : []);
    const items = rawItems.map((i) => ({
      name: String(i.name || i.title || "منتج"),
      flavor: String(i.flavor || i.selectedFlavor || ""),
      qty: Number(i.qty || i.quantity || 1),
      price: Number(i.price || 0),
      boxesPerCarton: Number(i.boxesPerCarton || 1),
      subtotal: Number(i.qty || i.quantity || 1) * Number(i.price || 0),
    }));
    const computedTotal = items.reduce((acc, i) => acc + i.subtotal, 0);
    const id = String(doc.id);
    const createdAt = toMillis(d.createdAt || d.timestamp || d.date);
    return {
      id,
      orderCode: String(d.orderCode || d.code || id.slice(-4)),
      source: "catalog_app",
      storeStatus: statuses[id] || d.storeStatus || "new",
      customerName: String(customer.name || d.customerName || d.name || "زبون المتجر"),
      shopName: String(customer.shop || d.shopName || d.shop || ""),
      phone: String(customer.phone || d.phone || ""),
      address: String(customer.address || d.address || d.addr || ""),
      notes: String(customer.notes || d.notes || ""),
      items,
      total: Number(d.total || d.totalPrice || computedTotal),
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
      const existing = byId.get(o.id);
      byId.set(o.id, existing ? Object.assign({}, o, { storeStatus: existing.storeStatus || o.storeStatus }) : o);
    });
    return Array.from(byId.values()).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  }

  function setOrderStatus(id, nextStatus) {
    saveLocalStatus(id, nextStatus);
    const targetRemote = remoteOrders.find((o) => String(o.id) === String(id));
    if (targetRemote) targetRemote.storeStatus = nextStatus;
    if (window.state && Array.isArray(window.state.orders)) {
      const targetLocal = window.state.orders.find((o) => String(o.id) === String(id));
      if (targetLocal) {
        targetLocal.storeStatus = nextStatus;
        targetLocal.status = nextStatus === "converted" || nextStatus === "cancelled" ? nextStatus : "pending";
        targetLocal.updatedAt = Date.now();
        if (typeof window.saveState === "function") window.saveState();
        if (typeof window.syncCollectionDoc === "function") window.syncCollectionDoc("orders", targetLocal);
      }
    }
    if (typeof window.updateOrdersBadge === "function") window.updateOrdersBadge();
    render();
  }

  function convertToPos(id) {
    const order = getMergedOrders().find((o) => String(o.id) === String(id));
    if (!order) return;
    if (window.state && Array.isArray(window.state.orders)) {
      const exists = window.state.orders.find((o) => String(o.id) === String(id));
      if (!exists) {
        const posOrder = Object.assign({}, order, { status: "pending", storeStatus: "converted", updatedAt: Date.now(), deleted: false });
        window.state.orders.push(posOrder);
        if (typeof window.saveState === "function") window.saveState();
        if (typeof window.syncCollectionDoc === "function") window.syncCollectionDoc("orders", posOrder);
      }
    }
    setOrderStatus(id, "converted");
    if (typeof window.loadOrderToPOS === "function") {
      window.loadOrderToPOS(id);
    } else if (window.Swal) {
      window.Swal.fire("تم التحويل", "أُضيف الطلب إلى قائمة الطلبات في الكاشير.", "success");
    }
  }

  function render() {
    const orders = getMergedOrders();
    const badge = document.getElementById("storeOrdersBadge");
    if (badge) {
      const c = orders.filter((o) => (o.storeStatus || "new") === "new").length;
      badge.textContent = String(c);
      badge.classList.toggle("hidden", c === 0);
    }
    if (initialLoadDone) {
      const incoming = orders.filter((o) => !KNOWN_IDS.has(o.id) && (o.storeStatus || "new") === "new");
      if (incoming.length && window.Swal) {
        window.Swal.fire({ toast: true, position: "top-start", icon: "info", title: "وصل طلب جديد من المتجر (#" + (incoming[0].orderCode || "") + ")", showConfirmButton: false, timer: 4500 });
      }
    }
    orders.forEach((o) => KNOWN_IDS.add(o.id));
    if (orders.length > 0 || listenerStarted) initialLoadDone = true;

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

  function startCatalogListener() {
    if (listenerStarted || typeof window.firebase === "undefined") return;
    try {
      const apps = window.firebase.apps || [];
      const catApp = apps.find((a) => a && a.name === "ashourCatalog") ||
        window.firebase.initializeApp(CATALOG_FIREBASE_CONFIG, "ashourCatalog");
      catalogDb = catApp.firestore();
      listenerStarted = true;
      catalogDb.collection("orders").onSnapshot(
        (snapshot) => {
          remoteOrders = snapshot.docs.map(normalizeRemoteDoc);
          render();
        },
        (err) => { console.warn("Catalog orders sync error:", err); }
      );
    } catch (e) { console.warn("Failed to initialize catalog listener:", e); }
  }

  window.StoreOrdersUI = { render, setOrderStatus, convertToPos, startCatalogListener };
  if (typeof window.renderOrders === "function") {
    const orig = window.renderOrders;
    window.renderOrders = function () { const r = orig.apply(this, arguments); render(); return r; };
  }
  document.addEventListener("DOMContentLoaded", function () {
    render();
    startCatalogListener();
    setTimeout(startCatalogListener, 2500);
  });
})();
