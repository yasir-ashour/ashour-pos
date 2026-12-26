/**
 * عرض طلبات متجر Ashour (ashour-e5e42) لحظياً داخل ashour-pos
 * يقرأ البنية الحقيقية لحقول Firestore: userName, shopName, phone, address, notes, orderCode, createdAt, items{product: {flavor: qty}}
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
  let authState = "checking";
  let authMessage = "";

  const STATUS_META = {
    new: { label: "جديد", cls: "bg-amber-100 text-amber-800 border-amber-200" },
    preparing: { label: "قيد التجهيز", cls: "bg-blue-100 text-blue-800 border-blue-200" },
    done: { label: "تمت الإضافة", cls: "bg-emerald-100 text-emerald-800 border-emerald-200" },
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
  function toMillis(ts) {
    if (!ts) return Date.now();
    if (typeof ts === "number") return ts;
    if (typeof ts.toMillis === "function") return ts.toMillis();
    if (typeof ts.seconds === "number") return ts.seconds * 1000;
    const p = Date.parse(String(ts));
    return Number.isFinite(p) ? p : Date.now();
  }
  function formatDateAr(ms) {
    try {
      return new Date(ms).toLocaleString("ar-SY", {
        year: "numeric", month: "numeric", day: "numeric",
        hour: "2-digit", minute: "2-digit"
      });
    } catch (_) {
      return "";
    }
  }

  /**
   * يحوّل حقل items من كائن Ashour المتداخل { "المنتج": { "النكهة": qty } }
   * أو من مصفوفة (في حال جاء من تطبيق Kotlin) إلى قائمة موحدة للعرض
   */
  function parseItems(rawItems) {
    const list = [];
    if (Array.isArray(rawItems)) {
      rawItems.forEach((i) => {
        if (!i) return;
        const qty = Number(i.qty || i.quantity || 1);
        if (qty > 0) {
          list.push({
            name: String(i.name || i.title || "منتج"),
            flavor: String(i.flavor || i.selectedFlavor || ""),
            qty,
            price: Number(i.price || 0),
          });
        }
      });
    } else if (rawItems && typeof rawItems === "object") {
      Object.keys(rawItems).forEach((productName) => {
        const val = rawItems[productName];
        if (typeof val === "number" || typeof val === "string") {
          const qty = Number(val);
          if (Number.isFinite(qty) && qty > 0) {
            list.push({ name: productName, flavor: "", qty, price: 0 });
          }
        } else if (val && typeof val === "object") {
          Object.keys(val).forEach((flavorName) => {
            const qty = Number(val[flavorName]);
            if (Number.isFinite(qty) && qty > 0) {
              const cleanFlavor = flavorName === "افتراضي" || flavorName === "default" ? "" : flavorName;
              list.push({ name: productName, flavor: cleanFlavor, qty, price: 0 });
            }
          });
        }
      });
    }
    return list;
  }

  function normalizeRemoteDoc(doc) {
    const d = doc.data() || {};
    const statuses = loadLocalStatuses();
    const id = String(doc.id);
    const createdAt = toMillis(d.createdAt || d.timestamp || d.date);
    const items = parseItems(d.items || d.cart);
    const totalQty = items.reduce((sum, i) => sum + Number(i.qty || 0), 0);
    const savedStatus = statuses[id];
    const mappedRemote = d.status === "تم" || d.status === "مكتمل" ? "done"
      : d.status === "قيد التجهيز" ? "preparing"
      : d.status === "ملغي" ? "cancelled" : "new";
    const statusKey = savedStatus === "converted" ? "done" : (savedStatus || mappedRemote || "new");

    return {
      id,
      orderCode: String(d.orderCode || d.code || id.slice(-4)),
      storeStatus: statusKey,
      customerName: String(d.userName || (d.customer && d.customer.name) || d.customerName || d.name || "زبون المتجر"),
      shopName: String(d.shopName || (d.customer && d.customer.shop) || d.shop || ""),
      phone: String(d.phone || (d.customer && d.customer.phone) || ""),
      address: String(d.address || (d.customer && d.customer.address) || d.addr || ""),
      notes: String(d.notes || (d.customer && d.customer.notes) || ""),
      paymentMethod: String(d.paymentMethod || ""),
      items,
      totalQty,
      createdAt,
    };
  }

  function setOrderStatus(id, nextStatus) {
    saveLocalStatus(id, nextStatus);
    const r = remoteOrders.find((o) => String(o.id) === String(id));
    if (r) r.storeStatus = nextStatus;
    render();
  }

  function copyOrderItems(id) {
    const o = remoteOrders.find((x) => String(x.id) === String(id));
    if (!o) return;
    const lines = [
      `طلب #${o.orderCode} - ${o.customerName}${o.shopName ? " (" + o.shopName + ")" : ""}`,
      ...o.items.map((i) => `- ${i.name}${i.flavor ? " (" + i.flavor + ")" : ""} × ${i.qty}`),
      `إجمالي العدد: ${o.totalQty}`,
    ];
    if (o.notes) lines.push(`ملاحظة: ${o.notes}`);
    const text = lines.join("\n");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        if (window.Swal) {
          window.Swal.fire({ toast: true, position: "top-start", icon: "success", title: "تم نسخ تفاصيل الطلب", showConfirmButton: false, timer: 2000 });
        }
      }).catch(() => {});
    }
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
        remoteOrders = snapshot.docs
          .map(normalizeRemoteDoc)
          .sort((a, b) => b.createdAt - a.createdAt);
        render();
        initialLoadDone = true;
      },
      (err) => {
        authState = err && err.code === "permission-denied" ? "denied" : "error";
        authMessage = authState === "denied"
          ? "تم رفض الوصول لمجموعة orders. تأكد من أن هذا الحساب أدمن وأن قواعد firestore.rules لمشروع الكتالوج تسمح له بقراءة orders."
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
    const newCount = remoteOrders.filter((o) => o.storeStatus === "new").length;
    ["storeOrdersBadge", "storeOrdersBadgeMobile"].forEach((bid) => {
      const badge = document.getElementById(bid);
      if (!badge) return;
      badge.textContent = String(newCount);
      badge.classList.toggle("hidden", newCount === 0);
    });

    if (initialLoadDone) {
      const incoming = remoteOrders.filter((o) => !KNOWN_IDS.has(o.id) && o.storeStatus === "new");
      if (incoming.length && window.Swal) {
        window.Swal.fire({ toast: true, position: "top-start", icon: "info", title: "وصل طلب جديد من المتجر (#" + incoming[0].orderCode + ")", showConfirmButton: false, timer: 4500 });
      }
    }
    remoteOrders.forEach((o) => KNOWN_IDS.add(o.id));

    const grid = document.getElementById("storeOrdersGrid");
    if (!grid) return;
    const rawFilter = (document.getElementById("storeOrdersFilter")?.value || "all").toLowerCase();
    const filter = rawFilter === "converted" ? "done" : rawFilter;
    const q = normAr(document.getElementById("storeOrdersSearch")?.value || "");

    const list = remoteOrders.filter((o) => {
      if (filter !== "all" && o.storeStatus !== filter) return false;
      if (!q) return true;
      const itemsText = o.items.map((i) => `${i.name} ${i.flavor}`).join(" ");
      return normAr(`${o.orderCode} ${o.customerName} ${o.shopName} ${o.phone} ${o.address} ${itemsText}`).includes(q);
    });

    if (!list.length) {
      grid.innerHTML = '<div class="col-span-full text-center py-12 bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-500"><i class="fa-solid fa-box-open text-3xl mb-2 text-[#0F5C4E]/60"></i><p class="font-semibold">لا توجد طلبات متجر مطابقة حالياً</p></div>';
      return;
    }

    grid.innerHTML = list.map((o) => {
      const m = STATUS_META[o.storeStatus] || STATUS_META.new;
      const itemsHtml = o.items.length
        ? o.items.map((i) => `
          <li class="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-slate-200/70 dark:border-slate-700/70 last:border-0">
            <span class="font-semibold text-slate-800 dark:text-slate-100">
              ${esc(i.name)}
              ${i.flavor ? `<span class="text-[#0F5C4E] dark:text-[#D4AF37] font-normal"> — ${esc(i.flavor)}</span>` : ""}
            </span>
            <span class="shrink-0 bg-[#0F5C4E]/10 text-[#0F5C4E] dark:bg-emerald-900/50 dark:text-emerald-200 font-bold px-2 py-0.5 rounded-lg">
              × ${Number(i.qty || 1)}
            </span>
          </li>`).join("")
        : '<li class="text-xs text-slate-400 py-1 text-center">لا توجد أصناف مسجلة</li>';

      const waPhone = String(o.phone || "").replace(/\D/g, "");
      const waLink = waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(`مرحباً ${o.customerName || ""}، تم استلام طلبكم رقم #${o.orderCode} من مركز عاشور للتجارة.`)}` : "";

      return `
      <article class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700 p-4 shadow-sm flex flex-col justify-between gap-3">
        <div class="space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div>
              <span class="font-bold text-sm text-[#0F5C4E] dark:text-emerald-300">طلب #${esc(o.orderCode)}</span>
              <p class="text-[10px] text-slate-400">${esc(formatDateAr(o.createdAt))}</p>
            </div>
            <span class="text-[11px] px-2.5 py-0.5 rounded-full border font-semibold ${m.cls}">${m.label}</span>
          </div>

          <div class="text-xs text-slate-600 dark:text-slate-300 space-y-1 bg-slate-50/70 dark:bg-slate-800/40 rounded-xl p-2.5">
            <p><strong>الزبون:</strong> ${esc(o.customerName)}</p>
            ${o.shopName ? `<p><strong>المحل:</strong> ${esc(o.shopName)}</p>` : ""}
            ${o.phone ? `<p><strong>الهاتف:</strong> <a href="tel:${esc(o.phone)}" class="underline">${esc(o.phone)}</a></p>` : ""}
            ${o.address ? `<p><strong>العنوان:</strong> ${esc(o.address)}</p>` : ""}
            ${o.notes ? `<p class="text-amber-700 dark:text-amber-300 font-semibold"><strong>ملاحظة:</strong> ${esc(o.notes)}</p>` : ""}
          </div>

          <div>
            <div class="flex items-center justify-between text-[11px] font-bold text-slate-500 mb-1">
              <span>الأصناف المطلوبة (${o.items.length})</span>
              <span class="text-[#0F5C4E] dark:text-[#D4AF37]">إجمالي العدد: ${o.totalQty}</span>
            </div>
            <ul class="bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3 py-1.5 max-h-56 overflow-y-auto">
              ${itemsHtml}
            </ul>
          </div>
        </div>

        <div class="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button onclick="window.StoreOrdersUI.setOrderStatus('${esc(o.id)}','done')" class="flex-1 bg-[#0F5C4E] hover:bg-[#0A3F35] text-white text-xs font-bold py-2 px-3 rounded-xl transition">
            <i class="fa-solid fa-check ml-1"></i> تمت الإضافة
          </button>
          <button onclick="window.StoreOrdersUI.copyOrderItems('${esc(o.id)}')" class="bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold py-2 px-2.5 rounded-xl transition" title="نسخ الأصناف">
            <i class="fa-regular fa-copy"></i>
          </button>
          <button onclick="window.StoreOrdersUI.setOrderStatus('${esc(o.id)}','preparing')" class="bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold py-2 px-2.5 rounded-xl transition" title="قيد التجهيز">
            <i class="fa-solid fa-clock"></i>
          </button>
          ${waLink ? `<a href="${waLink}" target="_blank" rel="noopener" class="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold py-2 px-2.5 rounded-xl transition" title="واتساب"><i class="fa-brands fa-whatsapp"></i></a>` : ""}
          <button onclick="window.StoreOrdersUI.setOrderStatus('${esc(o.id)}','cancelled')" class="bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold py-2 px-2.5 rounded-xl transition" title="إلغاء">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
      </article>`;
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
        if (user) attachOrdersListener();
        else {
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

  window.StoreOrdersUI = { render, setOrderStatus, copyOrderItems, signInCatalogAdmin, signOutCatalogAdmin };
  document.addEventListener("DOMContentLoaded", function () {
    render();
    initCatalogApp();
    setTimeout(initCatalogApp, 2000);
  });
})();
