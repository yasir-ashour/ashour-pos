(function () {
  const KNOWN_ORDER_IDS = new Set();
  let initialized = false;
  const STATUS_META = {
    new: { label: "جديد", cls: "bg-amber-100 text-amber-800 border-amber-200" },
    preparing: { label: "قيد التجهيز", cls: "bg-blue-100 text-blue-800 border-blue-200" },
    converted: { label: "تم التحويل", cls: "bg-emerald-100 text-emerald-800 border-emerald-200" },
    cancelled: { label: "ملغي", cls: "bg-rose-100 text-rose-800 border-rose-200" },
  };
  function normAr(text) {
    if (typeof window.normalizeArabic === "function") return window.normalizeArabic(String(text || ""));
    return String(text || "").toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").trim();
  }
  function escapeHtml(str) {
    return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function formatMoney(n) {
    return Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  function getCatalogOrders() {
    const all = window.state && Array.isArray(window.state.orders) ? window.state.orders : [];
    return all
      .filter((o) => !o.deleted && o.source === "catalog_app")
      .sort((a, b) => Number(b.createdAt || b.dueTs || 0) - Number(a.createdAt || a.dueTs || 0));
  }
  function updateBadge(orders) {
    const badge = document.getElementById("storeOrdersBadge");
    if (!badge) return;
    const newCount = orders.filter((o) => (o.storeStatus || "new") === "new").length;
    if (newCount > 0) {
      badge.textContent = String(newCount);
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }
  function setOrderStatus(orderId, nextStatus) {
    const orders = window.state && window.state.orders ? window.state.orders : [];
    const target = orders.find((o) => String(o.id) === String(orderId));
    if (!target) return;
    target.storeStatus = nextStatus;
    target.updatedAt = Date.now();
    target.status = nextStatus === "converted" || nextStatus === "cancelled" ? nextStatus : "pending";
    if (typeof window.saveState === "function") window.saveState();
    if (typeof window.syncCollectionDoc === "function") window.syncCollectionDoc("orders", target);
    if (typeof window.updateOrdersBadge === "function") window.updateOrdersBadge();
    render();
  }
  function convertToPos(orderId) {
    if (typeof window.loadOrderToPOS === "function") {
      window.loadOrderToPOS(orderId);
      setOrderStatus(orderId, "converted");
    } else if (window.Swal) {
      window.Swal.fire("تنبيه", "تم تجهيز الطلب، يرجى فتح شاشة الكاشير.", "info");
    }
  }
  function render() {
    const grid = document.getElementById("storeOrdersGrid");
    const orders = getCatalogOrders();
    updateBadge(orders);
    if (initialized) {
      const incoming = orders.filter((o) => !KNOWN_ORDER_IDS.has(o.id) && (o.storeStatus || "new") === "new");
      if (incoming.length > 0 && window.Swal) {
        window.Swal.fire({
          toast: true, position: "top-start", icon: "info",
          title: "وصل طلب جديد من المتجر (#" + (incoming[0].orderCode || "") + ")",
          showConfirmButton: false, timer: 4000,
        });
      }
    }
    orders.forEach((o) => KNOWN_ORDER_IDS.add(o.id));
    initialized = true;
    if (!grid) return;
    const filter = (document.getElementById("storeOrdersFilter")?.value || "all").toLowerCase();
    const q = normAr(document.getElementById("storeOrdersSearch")?.value || "");
    const filtered = orders.filter((o) => {
      const st = (o.storeStatus || "new").toLowerCase();
      if (filter !== "all" && st !== filter) return false;
      if (!q) return true;
      return normAr(`${o.orderCode || ""} ${o.customerName || ""} ${o.shopName || ""} ${o.phone || ""} ${o.address || ""}`).includes(q);
    });
    if (filtered.length === 0) {
      grid.innerHTML = '<div class="col-span-full text-center py-12 bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-500"><i class="fa-solid fa-box-open text-3xl mb-2 text-[#0F5C4E]/60"></i><p class="font-semibold">لا توجد طلبات متجر مطابقة حالياً</p></div>';
      return;
    }
    grid.innerHTML = filtered.map((o) => {
      const meta = STATUS_META[o.storeStatus || "new"] || STATUS_META.new;
      const itemsHtml = (Array.isArray(o.items) ? o.items : []).map((item) =>
        `<li class="flex items-center justify-between text-xs py-1 border-b border-slate-100 dark:border-slate-800 last:border-0"><span class="font-medium">${escapeHtml(item.name)}${item.flavor ? ` <span class="text-slate-400">(${escapeHtml(item.flavor)})</span>` : ""}</span><span class="font-semibold">${Number(item.qty || 1)} × ${formatMoney(item.price)}</span></li>`
      ).join("");
      const waPhone = String(o.phone || "").replace(/\D/g, "");
      const waLink = waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(`مرحباً ${o.customerName || ""}، تم استلام طلبكم رقم #${o.orderCode || ""} من مركز عاشور للتجارة.`)}` : "";
      return `<article class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700 p-4 shadow-sm flex flex-col justify-between gap-3"><div class="space-y-2"><div class="flex items-center justify-between gap-2"><span class="font-bold text-sm text-[#0F5C4E] dark:text-emerald-300">طلب #${escapeHtml(o.orderCode || o.id)}</span><span class="text-[11px] px-2 py-0.5 rounded-full border font-semibold ${meta.cls}">${meta.label}</span></div><div class="text-xs text-slate-600 dark:text-slate-300 space-y-1"><p><strong>الزبون:</strong> ${escapeHtml(o.customerName || "—")}</p>${o.shopName ? `<p><strong>المحل:</strong> ${escapeHtml(o.shopName)}</p>` : ""}${o.phone ? `<p><strong>الهاتف:</strong> ${escapeHtml(o.phone)}</p>` : ""}${o.address ? `<p><strong>العنوان:</strong> ${escapeHtml(o.address)}</p>` : ""}${o.notes ? `<p class="text-amber-700 dark:text-amber-300"><strong>ملاحظة:</strong> ${escapeHtml(o.notes)}</p>` : ""}</div><ul class="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-2.5 max-h-40 overflow-y-auto">${itemsHtml}</ul></div><div class="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800"><div class="flex items-center justify-between text-sm font-bold"><span class="text-slate-500">الإجمالي:</span><span class="text-[#0F5C4E] dark:text-[#D4AF37]">${formatMoney(o.total)}</span></div><div class="flex flex-wrap gap-2"><button onclick="window.StoreOrdersUI.convertToPos('${escapeHtml(o.id)}')" class="flex-1 bg-[#0F5C4E] hover:bg-[#0A3F35] text-white text-xs font-bold py-2 px-3 rounded-xl transition"><i class="fa-solid fa-cash-register ml-1"></i> تحويل إلى الكاشير</button><button onclick="window.StoreOrdersUI.setOrderStatus('${escapeHtml(o.id)}', 'preparing')" class="bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold py-2 px-2.5 rounded-xl transition" title="قيد التجهيز"><i class="fa-solid fa-clock"></i></button>${waLink ? `<a href="${waLink}" target="_blank" rel="noopener" class="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold py-2 px-2.5 rounded-xl transition" title="واتساب"><i class="fa-brands fa-whatsapp"></i></a>` : ""}<button onclick="window.StoreOrdersUI.setOrderStatus('${escapeHtml(o.id)}', 'cancelled')" class="bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold py-2 px-2.5 rounded-xl transition" title="إلغاء"><i class="fa-solid fa-xmark"></i></button></div></div></article>`;
    }).join("");
  }
  window.StoreOrdersUI = { render, setOrderStatus, convertToPos };
  if (typeof window.renderOrders === "function") {
    const origRenderOrders = window.renderOrders;
    window.renderOrders = function () {
      const res = origRenderOrders.apply(this, arguments);
      render();
      return res;
    };
  }
  document.addEventListener("DOMContentLoaded", render);
})();
