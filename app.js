/* ==========================================================================
   app.js — مركز عاشور — الجزء 1/2
   ========================================================================== */

const CURRENCY = 'ل.س.ج';
const $ = id => document.getElementById(id);

/* ---------- أدوات ---------- */
function toNum(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
function roundMoney(v) { return Math.round((toNum(v) + Number.EPSILON) * 100) / 100; }
function calcLineTotal(p, q) { return roundMoney(toNum(p) * toNum(q)); }
function sumList(arr, g) { let t = 0; for (let i = 0; i < arr.length; i++) t = roundMoney(t + toNum(g(arr[i]))); return t; }
function getRate() { const r = toNum(state.exchangeRate); return r > 0 ? r : 15000; }
function sypToUsd(v) { return roundMoney(toNum(v) / getRate()); }
function usdToSyp(v) { return roundMoney(toNum(v) * getRate()); }
function fmt(n) { const num = roundMoney(n); const p = String(num).split('.'); const i = Number(p[0]).toLocaleString('en-US'); return p.length > 1 ? `${i}.${p[1]}` : i; }
function fmtCur(syp) { if (state.displayCurrency === 'USD') { const usd = toNum(syp) / getRate(); return '$' + usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); } return `${fmt(syp)} ل.س.ج`; }
function fmtDual(syp) { return `${fmt(syp)} ل.س.ج (≈ $${(toNum(syp)/getRate()).toFixed(2)})`; }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function normalizeArabic(s) { return String(s||'').toLowerCase().replace(/[أآإٱ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/[\u064b-\u065f]/g,''); }
function nowStr() { return new Date().toLocaleString('ar-SY'); }
function dayKey(ts) { const d = new Date(ts); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function debounce(fn, ms=200) { let t=null; return function(...a){ clearTimeout(t); t=setTimeout(()=>fn.apply(this,a),ms); }; }

/* ---------- الصوت ---------- */
let audioCtx = null;
function playSound(type='success') {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext||window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    if (type === 'success') {
      [880,1320].forEach((f,i)=>{ const o=audioCtx.createOscillator(),g=audioCtx.createGain(); o.connect(g); g.connect(audioCtx.destination); o.frequency.value=f; o.type='sine'; g.gain.setValueAtTime(0,now+i*0.08); g.gain.linearRampToValueAtTime(0.25,now+i*0.08+0.01); g.gain.exponentialRampToValueAtTime(0.001,now+i*0.08+0.16); o.start(now+i*0.08); o.stop(now+i*0.08+0.16); });
    } else if (type === 'error') {
      const o=audioCtx.createOscillator(),g=audioCtx.createGain(); o.connect(g); g.connect(audioCtx.destination); o.frequency.value=200; o.type='sawtooth'; g.gain.setValueAtTime(0.22,now); g.gain.exponentialRampToValueAtTime(0.001,now+0.3); o.start(now); o.stop(now+0.3);
    } else if (type === 'scan') {
      const o=audioCtx.createOscillator(),g=audioCtx.createGain(); o.connect(g); g.connect(audioCtx.destination); o.frequency.value=1500; o.type='square'; g.gain.setValueAtTime(0.15,now); g.gain.exponentialRampToValueAtTime(0.001,now+0.08); o.start(now); o.stop(now+0.08);
    } else if (type === 'add') {
      const o=audioCtx.createOscillator(),g=audioCtx.createGain(); o.connect(g); g.connect(audioCtx.destination); o.frequency.value=660; o.type='triangle'; g.gain.setValueAtTime(0.18,now); g.gain.exponentialRampToValueAtTime(0.001,now+0.12); o.start(now); o.stop(now+0.12);
    }
  } catch(_) {}
}
window.playSound = playSound;

/* ---------- SweetAlert ---------- */
const warn = (t, x, i='warning') => Swal.fire({ icon: i, title: t, text: x, confirmButtonColor: '#0F5C4E' });
const toast = (t, i='success') => Swal.fire({ toast: true, position: 'top-end', icon: i, title: t, showConfirmButton: false, timer: 1600 });

const debouncedRenderPosProducts = debounce(() => renderPosProducts(), 150);
const debouncedPopulatePosClients = debounce(() => populatePosClients(), 150);
const debouncedRenderInvoicesTable = debounce(() => renderInvoicesTable(), 180);
const debouncedRenderProductsTable = debounce(() => renderProductsTable(), 180);
const debouncedRenderInventory = debounce(() => renderInventory(), 180);
const debouncedRenderClientsGrid = debounce(() => renderClientsGrid(), 180);
const debouncedRenderCompaniesGrid = debounce(() => renderCompaniesGrid(), 180);

const DEFAULT_CATEGORIES = ['بسكويت','شيبس','عصائر ومشروبات','سكاكر وعلكة','قهوة','مواد غذائية'];

let state = {};
let isCheckoutSubmitting = false;
let currentDebtTab = 'take';
let tempPurchaseItems = [];

function defaultState() {
  return {
    pinHash: null, pinSalt: null, pinLength: 4, pinAttempts: 0, pinLockUntil: 0, pinChangedByUser: false,
    storeInfo: { name: 'مركز عاشور', phone: '0991234567', address: 'السوق المركزي - صالة الجملة', taxNumber: '', branchNumber: '', showTaxInInvoice: false },
    displayCurrency: 'SYP', exchangeRate: 15000, printerWidth: 80, darkMode: false,
    products: [], clients: [{ id:'c1', name:'زبون نقدي مباشر', type:'retail', phone:'-', address:'-', openingDebt:0, customPrices:{}, creditLimit:0 }],
    invoices: [], expenses: [], payments: [], returns: [], directSales: [], noInvoiceItems: [], refunds: [],
    companies: [], purchases: [], companyPayments: [], personDebts: [], orders: [], dailyCloses: [],
    heldInvoices: [],
    auditLog: [{ ts: Date.now(), date: nowStr(), type: 'النظام', details: 'بدء تشغيل النظام', status: 'مكتمل' }],
    invoiceCounter: 1000, cart: [],
    selectedPosCategory: 'الكل', posPriceOverride: null,
    currentLedgerClientId: null, currentReceiptInv: null, activeCompanyId: null,
    customPricesEditing: null,
    syncedInvoices: [], syncedPayments: [], syncedReturns: [], syncedPurchases: [],
    syncedCompanyPayments: [], syncedExpenses: [], syncedOrders: [], syncedPersonDebts: [],
    syncedCompanies: [], syncedDirectSales: [],
    lastUpdated: 0
  };
}

/* ---------- حفظ / تحميل ---------- */
async function saveToStorage(options = { touchTime: true }) {
  if (options && options.touchTime !== false) state.lastUpdated = Date.now();
  const result = await AshourDB.save(state);
  if (!result.ok) {
    Swal.fire({ icon: 'error', title: 'فشل الحفظ!', html: `تعذّر حفظ البيانات.<br><small>${esc((result.errors||[]).join(' | '))}</small>`, confirmButtonColor: '#d33' });
    return false;
  }
  if (window.FireSync && window.FireSync.currentUser && typeof window.FireSync.saveToCloud === 'function') {
    window.FireSync.saveToCloud(state).catch(() => {});
  }
  return true;
}

let backupTimer = null;
function startAutoBackup() {
  if (backupTimer) clearInterval(backupTimer);
  backupTimer = setInterval(async () => { if (state && Array.isArray(state.products)) await AshourDB.saveBackup(state); }, 5 * 60 * 1000);
}

async function loadFromStorage() {
  const result = await AshourDB.load();
  if (result.ok && result.state) state = deepMerge(defaultState(), result.state);
  else state = defaultState();
  ['returns','directSales','noInvoiceItems','companies','payments','expenses','invoices','products','clients','purchases','companyPayments','personDebts','orders','dailyCloses','refunds','syncedInvoices','heldInvoices'].forEach(k => { if (!Array.isArray(state[k])) state[k] = []; });
  state.clients.forEach(c => { if (!c.customPrices || typeof c.customPrices !== 'object') c.customPrices = {}; if (typeof c.creditLimit === 'undefined') c.creditLimit = 0; });
  state.products.forEach(p => { if (p.stock == null || !Number.isFinite(Number(p.stock))) p.stock = 0; if (p.lowStockThreshold == null) p.lowStockThreshold = 10; });
  if (!state.invoiceCounter) state.invoiceCounter = 1000;
  if (!toNum(state.exchangeRate) || toNum(state.exchangeRate) <= 0) state.exchangeRate = 15000;
  if (!state.printerWidth) state.printerWidth = 80;
  if (typeof state.darkMode === 'undefined') state.darkMode = false;
  if (!state.storeInfo) state.storeInfo = {};
  if (typeof state.storeInfo.taxNumber === 'undefined') state.storeInfo.taxNumber = '';
  if (typeof state.storeInfo.branchNumber === 'undefined') state.storeInfo.branchNumber = '';
  if (typeof state.storeInfo.showTaxInInvoice === 'undefined') state.storeInfo.showTaxInInvoice = false;
  if (!state.pinSalt) state.pinSalt = generateSalt();
  if (!state.pinHash) { state.pinHash = await hashPin('1234', state.pinSalt); state.pinLength = 4; }
  if (!state.pinLength) state.pinLength = 4;
  await AshourDB.save(state);
  applyTheme(state.darkMode);
  applyPrinterWidth(state.printerWidth);
  startAutoBackup();
}

function deepMerge(target, source) {
  const out = Array.isArray(target) ? [...target] : { ...target };
  if (!source || typeof source !== 'object') return out;
  Object.keys(source).forEach(k => {
    const sv = source[k], tv = out[k];
    if (sv && typeof sv === 'object' && !Array.isArray(sv) && tv && typeof tv === 'object' && !Array.isArray(tv)) out[k] = deepMerge(tv, sv);
    else out[k] = sv;
  });
  return out;
}

function generateSalt() {
  try { const a = new Uint8Array(16); crypto.getRandomValues(a); return Array.from(a).map(b => b.toString(16).padStart(2, '0')).join(''); }
  catch (_) { return 'salt_' + Date.now() + '_' + Math.random().toString(36).slice(2); }
}
async function hashPin(pin, salt) {
  const txt = String(salt || '') + String(pin);
  try {
    if (window.crypto && crypto.subtle && crypto.subtle.digest) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
  } catch (e) {}
  let h = 5381;
  for (let i = 0; i < txt.length; i++) h = ((h << 5) + h + txt.charCodeAt(i)) | 0;
  return 'f' + (h >>> 0).toString(16);
}

/* ---------- PIN ---------- */
let enteredPin = '';
function pressPin(n) {
  const targetLen = state.pinLength || 4;
  if (enteredPin.length < 6) { enteredPin += n; updatePinDots(); if (enteredPin.length === targetLen) submitPin(); }
}
function clearPin() { enteredPin = ''; updatePinDots(); }
window.pressPin = pressPin;
window.clearPin = clearPin;

function updatePinDots() {
  const container = $('pinDots'); if (!container) return;
  const targetLen = state.pinLength || 4;
  if (container.children.length !== targetLen) {
    container.innerHTML = '';
    for (let i = 0; i < targetLen; i++) { const d = document.createElement('div'); d.className = 'pin-dot'; container.appendChild(d); }
  }
  container.querySelectorAll('.pin-dot').forEach((d, i) => { d.classList.toggle('filled', i < enteredPin.length); d.classList.remove('bg-rose-500','border-rose-500'); });
}

async function submitPin() {
  const errEl = $('pinError'); if (!errEl) return;
  errEl.classList.add('hidden');
  if (state.pinLockUntil && Date.now() < state.pinLockUntil) {
    const secs = Math.ceil((state.pinLockUntil - Date.now()) / 1000);
    errEl.textContent = `محاولات كثيرة. انتظر ${secs} ثانية.`;
    errEl.classList.remove('hidden'); clearPin(); playSound('error'); return;
  }
  const h = await hashPin(enteredPin, state.pinSalt);
  if (h === state.pinHash) {
    $('pinOverlay').classList.add('hidden');
    state.pinAttempts = 0;
    await saveToStorage({ touchTime: false });
    clearPin(); resetAutoLock();
    if (!state.pinChangedByUser) {
      setTimeout(() => {
        Swal.fire({ icon: 'warning', title: 'تغيير رمز PIN مطلوب', html: 'لأمان حسابك، يجب تغيير الرمز الافتراضي (1234).', allowOutsideClick: false, allowEscapeKey: false, showCancelButton: false, confirmButtonColor: '#0F5C4E', confirmButtonText: 'الذهاب لتغيير الرمز' })
          .then(() => { switchTab('settings'); setTimeout(() => { const n = $('newPinInput'); if (n) n.focus(); }, 300); });
      }, 200);
    }
    setTimeout(() => { const q = $('quickEntryInput'); if (q) q.focus(); }, 200);
  } else {
    state.pinAttempts = toNum(state.pinAttempts) + 1;
    const dotsContainer = $('pinDots');
    dotsContainer.classList.add('animate-shake');
    document.querySelectorAll('.pin-dot').forEach(d => d.classList.add('bg-rose-500','border-rose-500'));
    setTimeout(() => dotsContainer.classList.remove('animate-shake'), 400);
    if (state.pinAttempts >= 5) { state.pinLockUntil = Date.now() + 30000; state.pinAttempts = 0; errEl.textContent = 'قفل 30 ثانية.'; }
    else errEl.textContent = 'رمز PIN غير صحيح';
    errEl.classList.remove('hidden'); playSound('error');
    setTimeout(() => clearPin(), 600);
    await saveToStorage({ touchTime: false });
  }
}
window.submitPin = submitPin;

function lockApp() { $('pinOverlay').classList.remove('hidden'); clearPin(); $('pinError').classList.add('hidden'); }
window.lockApp = lockApp;

let autoLockTimer = null, lastActivity = 0;
function resetAutoLock() {
  const now = Date.now();
  if (now - lastActivity < 1500) return;
  lastActivity = now;
  clearTimeout(autoLockTimer);
  autoLockTimer = setTimeout(() => { if ($('pinOverlay').classList.contains('hidden')) lockApp(); }, 300000);
}
['click','mousemove','keydown','touchstart'].forEach(ev => document.addEventListener(ev, resetAutoLock, { passive: true }));

function logAudit(type, details) {
  const entry = { ts: Date.now(), date: nowStr(), type, details, status: 'PIN ✓' };
  state.auditLog.unshift(entry);
  if (state.auditLog.length > 500) state.auditLog.length = 500;
  AshourDB.addAudit(entry);
}

/* ---------- العملة والوضع ---------- */
async function toggleCurrency() {
  state.displayCurrency = state.displayCurrency === 'USD' ? 'SYP' : 'USD';
  const label = state.displayCurrency === 'USD' ? 'USD' : 'ل.س.ج';
  const b = $('currencyToggleBtn'); const bD = $('currencyToggleBtnDesktop');
  if (b) b.textContent = label; if (bD) bD.textContent = label;
  await saveToStorage(); renderAll();
  toast(`تم التبديل إلى ${state.displayCurrency === 'USD' ? 'الدولار ($)' : 'الليرة السورية (ل.س.ج)'}`, 'info');
}
window.toggleCurrency = toggleCurrency;
function applyTheme(isDark) { document.documentElement.classList.toggle('dark', !!isDark); }
async function toggleDarkMode() {
  state.darkMode = !state.darkMode; applyTheme(state.darkMode); await saveToStorage();
  toast(state.darkMode ? 'الوضع الليلي مفعّل' : 'الوضع النهاري مفعّل', 'info');
}
window.toggleDarkMode = toggleDarkMode;

/* ---------- القائمة ---------- */
function openMobileMenu() { $('mobileMenuPanel')?.classList.add('open'); $('mobileMenuBackdrop')?.classList.add('open'); document.body.style.overflow = 'hidden'; }
function closeMobileMenu() { $('mobileMenuPanel')?.classList.remove('open'); $('mobileMenuBackdrop')?.classList.remove('open'); document.body.style.overflow = ''; }
window.openMobileMenu = openMobileMenu;
window.closeMobileMenu = closeMobileMenu;

function closeAllDropdowns() { document.querySelectorAll('.dropdown-panel').forEach(el => el.classList.add('hidden')); }
function toggleDropdown(id) { const t = $(id); if (!t) return; const wasHidden = t.classList.contains('hidden'); closeAllDropdowns(); if (wasHidden) t.classList.remove('hidden'); }
document.addEventListener('click', (e) => { if (!e.target.closest('.relative')) closeAllDropdowns(); });

function switchTab(tabId) {
  closeAllDropdowns();
  document.querySelectorAll('.tab-view').forEach(el => { el.classList.add('hidden'); el.classList.remove('active'); });
  const v = $('view-' + tabId);
  if (v) { v.classList.remove('hidden'); setTimeout(() => v.classList.add('active'), 15); }
  document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('bg-white/20','active'));
  const btn = $('tab-' + tabId); if (btn) btn.classList.add('bg-white/20','active');
  if (tabId === 'settings') { loadStoreInfoToSettings(); refreshStorageStatus(); if (window.FireSync) window.FireSync._updateLoginUI(window.FireSync.currentUser); }
  if (tabId === 'reports') renderReports();
  if (tabId === 'purchases') renderPurchases();
  if (tabId === 'inventory') renderInventory();
  if (tabId === 'debts') switchDebtTab(currentDebtTab || 'take');
  if (tabId === 'clients') renderClientsGrid();
  if (tabId === 'companies') renderCompaniesGrid();
  if (tabId === 'orders') { renderOrders(); updateOrdersBadge(); }
  renderAll();
}
window.switchTab = switchTab;

const MODAL_IDS = ['barcodeScannerModal','quickProductModal','directSaleModal','productModal','companyModal','companyProductModal','purchaseModal','personDebtModal','companyPaymentModal','receiptModal','clientModal','customPricesModal','expenseModal','dailyCloseModal','heldInvoicesModal','shortcutsHelpModal'];

window.addEventListener('popstate', () => {
  if ($('barcodeScannerModal') && !$('barcodeScannerModal').classList.contains('hidden')) { closeBarcodeScanner(); history.pushState(null, null, location.href); return; }
  const openMod = MODAL_IDS.find(id => $(id) && !$(id).classList.contains('hidden'));
  if (openMod) { closeModal(openMod); history.pushState(null, null, location.href); return; }
  const activeTab = document.querySelector('.tab-btn.active');
  if (activeTab && activeTab.id !== 'tab-pos') { switchTab('pos'); history.pushState(null, null, location.href); return; }
});
history.pushState(null, null, location.href);

function openModal(id) { const el = $(id); if (!el) return; el.classList.remove('hidden'); el.style.display = 'flex'; }
function closeModal(id) { const el = $(id); if (!el) return; el.classList.add('hidden'); el.style.display = 'none'; }
window.openModal = openModal;
window.closeModal = closeModal;

/* ---------- PIN Prompt ---------- */
async function promptForPin(title = 'أدخل رمز PIN للتأكيد') {
  const { value: pin } = await Swal.fire({
    title, input: 'password', inputPlaceholder: '••••',
    inputAttributes: { maxlength: 6, inputmode: 'numeric' },
    showCancelButton: true, confirmButtonText: 'تأكيد', cancelButtonText: 'إلغاء',
    confirmButtonColor: '#0F5C4E',
    inputValidator: (v) => (!v || !/^\d{4,6}$/.test(v)) ? 'رمز غير صالح' : null
  });
  if (!pin) return false;
  const h = await hashPin(pin, state.pinSalt);
  if (h !== state.pinHash) { await warn('خطأ', 'رمز PIN غير صحيح', 'error'); return false; }
  return true;
}

/* ---------- الفئات ---------- */
function allCategories() {
  const set = new Set(DEFAULT_CATEGORIES);
  state.products.forEach(p => { if (p.category) set.add(p.category); });
  return [...set];
}
function refreshCategoryWidgets() {
  const cats = allCategories();
  if ($('categoryList')) $('categoryList').innerHTML = cats.map(c => `<option value="${esc(c)}"></option>`).join('');
  if ($('prodCatDropdownList')) {
    $('prodCatDropdownList').innerHTML = `<div data-cat="" class="prod-cat-opt p-2.5 hover:bg-slate-100 cursor-pointer text-xs font-bold">جميع الفئات</div>` + cats.map(c => `<div data-cat="${esc(c)}" class="prod-cat-opt p-2.5 hover:bg-slate-100 cursor-pointer text-xs font-bold">${esc(c)}</div>`).join('');
    $('prodCatDropdownList').querySelectorAll('.prod-cat-opt').forEach(el => el.addEventListener('click', () => selectProdCat(el.dataset.cat)));
  }
  initPOSCategories();
}
function selectProdCat(cat) {
  $('prodCategoryFilter').value = cat;
  $('selectedProdCatText').textContent = cat || 'جميع الفئات';
  $('prodCatDropdownList').classList.add('hidden');
  renderProductsTable();
}
function toggleProdCatDropdown() { toggleDropdown('prodCatDropdownList'); }
window.toggleProdCatDropdown = toggleProdCatDropdown;
window.selectProdCat = selectProdCat;

/* ---------- المخزون ---------- */
function adjustProductStockDelta(id, delta) {
  const p = state.products.find(x => x.id === id); if (!p) return;
  setProductStockExact(id, roundMoney(toNum(p.stock) + toNum(delta)));
}
async function setProductStockExact(id, val) {
  const p = state.products.find(x => x.id === id); if (!p) return;
  const clean = roundMoney(val), prev = toNum(p.stock);
  if (clean === prev) return;
  p.stock = clean;
  logAudit('تعديل مخزون', `${p.name}: من ${fmt(prev)} إلى ${fmt(clean)}`);
  const ok = await saveToStorage();
  if (!ok) { p.stock = prev; return; }
  renderInventory(); renderProductsTable(); renderPosProducts(); updateLowStockBadge();
  playSound('success'); toast(`تم تحديث مخزون ${p.name} إلى ${fmt(clean)}`);
}
window.adjustProductStockDelta = adjustProductStockDelta;
window.setProductStockExact = setProductStockExact;

function isLowStock(p) { const t = p.lowStockThreshold != null ? toNum(p.lowStockThreshold) : 10; return toNum(p.stock) <= t; }
function updateLowStockBadge() {
  const n = state.products.filter(isLowStock).length;
  const b = $('lowStockBadge'); if (!b) return;
  if (n > 0) { b.textContent = n; b.classList.remove('hidden'); } else b.classList.add('hidden');
}

function renderInventory() {
  updateLowStockBadge();
  const q = normalizeArabic(($('invSearchInput')?.value || '').trim());
  const sf = $('invStatusFilter')?.value || 'all';
  const total = state.products.length;
  const low = state.products.filter(isLowStock).length;
  const out = state.products.filter(p => toNum(p.stock) <= 0).length;
  const costVal = sumList(state.products, p => calcLineTotal(p.cost, p.stock));
  if ($('inventorySummaryCards')) {
    $('inventorySummaryCards').innerHTML = `
      <div class="bg-slate-50 border rounded-xl p-2.5"><span class="block text-xs text-slate-500">إجمالي</span><span class="font-bold text-slate-800">${fmt(total)}</span></div>
      <div class="bg-amber-50 border border-amber-200 rounded-xl p-2.5"><span class="block text-xs text-amber-700">منخفض</span><span class="font-bold text-amber-800">${fmt(low)}</span></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-2.5"><span class="block text-xs text-rose-700">نافذ</span><span class="font-bold text-rose-700">${fmt(out)}</span></div>
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5"><span class="block text-xs text-emerald-700">قيمة</span><span class="font-bold text-emerald-800">${fmtCur(costVal)}</span></div>`;
  }
  const list = state.products.filter(p => {
    const s = toNum(p.stock);
    if (sf === 'low' && !isLowStock(p)) return false;
    if (sf === 'out' && !(s <= 0)) return false;
    if (sf === 'available' && isLowStock(p)) return false;
    if (q && !(normalizeArabic(p.name).includes(q) || normalizeArabic(p.sku).includes(q) || normalizeArabic(p.barcode).includes(q))) return false;
    return true;
  });
  const tb = $('inventoryTableBody'); if (!tb) return;
  tb.innerHTML = list.map(p => {
    const s = toNum(p.stock), th = p.lowStockThreshold != null ? toNum(p.lowStockThreshold) : 10;
    const val = calcLineTotal(p.cost, s);
    let badge = `<span class="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800">متوفر</span>`;
    if (s <= 0) badge = `<span class="px-2 py-0.5 rounded text-[11px] font-bold bg-rose-100 text-rose-700">نافذ</span>`;
    else if (s <= th) badge = `<span class="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-800">منخفض</span>`;
    return `<tr class="hover:bg-slate-50 border-b border-slate-100">
      <td class="p-3 font-bold text-ashour">${esc(p.sku||'-')}</td>
      <td class="p-3 font-bold text-slate-800">${esc(p.name)}</td>
      <td class="p-3"><span class="bg-slate-100 text-slate-700 px-2 py-0.5 rounded text-[11px]">${esc(p.category||'-')}</span></td>
      <td class="p-3 font-bold ${s<=0?'text-rose-600':(s<=th?'text-amber-700':'text-emerald-800')}">${fmt(s)}</td>
      <td class="p-3 text-amber-700 font-bold">${fmt(th)}</td>
      <td class="p-3 text-slate-700">${fmtCur(val)}</td>
      <td class="p-3">${badge}</td>
      <td class="p-3 text-center"><div class="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl border">
        <button type="button" onclick="adjustProductStockDelta('${esc(p.id)}', -1)" class="w-8 h-8 bg-white hover:bg-rose-500 hover:text-white rounded-lg text-xs font-bold">−</button>
        <input type="number" step="any" value="${s}" onchange="setProductStockExact('${esc(p.id)}', this.value)" class="w-16 text-center bg-white border border-slate-300 rounded-lg text-xs font-bold py-1">
        <button type="button" onclick="adjustProductStockDelta('${esc(p.id)}', 1)" class="w-8 h-8 bg-white hover:bg-ashour hover:text-white rounded-lg text-xs font-bold">+</button>
        <button type="button" onclick="adjustProductStockDelta('${esc(p.id)}', 10)" class="bg-emerald-100 hover:bg-emerald-600 hover:text-white text-emerald-800 px-2 py-1 rounded-lg text-[11px] font-bold">+10</button>
      </div></td>
    </tr>`;
  }).join('') || `<tr><td colspan="8" class="p-6 text-center text-slate-400 text-sm">لا توجد أصناف</td></tr>`;
}

/* ---------- أرصدة الزبائن ---------- */
function getClientRawBalance(clientId) {
  const c = state.clients.find(x => x.id === clientId); if (!c) return 0;
  return roundMoney(toNum(c.openingDebt) +
    sumList(state.invoices.filter(i => i.clientId === clientId && i.status === 'active'), i => i.remaining) +
    sumList((state.directSales||[]).filter(s => s.clientId === clientId), s => s.remaining) -
    sumList(state.payments.filter(p => p.clientId === clientId), p => p.amount) -
    sumList(state.returns.filter(r => r.clientId === clientId), r => r.amount));
}
function getClientDebt(clientId) { return Math.max(0, getClientRawBalance(clientId)); }
function getBalanceBefore(clientId, ts) {
  const c = state.clients.find(x => x.id === clientId); if (!c) return 0;
  return roundMoney(toNum(c.openingDebt) +
    sumList(state.invoices.filter(i => i.clientId === clientId && i.status === 'active' && i.ts < ts), i => i.remaining) +
    sumList((state.directSales||[]).filter(s => s.clientId === clientId && s.ts < ts), s => s.remaining) -
    sumList(state.payments.filter(p => p.clientId === clientId && p.ts < ts), p => p.amount) -
    sumList(state.returns.filter(r => r.clientId === clientId && r.ts < ts), r => r.amount));
}
function getClientCustomPrice(client, productId) {
  if (!client || !client.customPrices || typeof client.customPrices !== 'object') return 0;
  const p = toNum(client.customPrices[productId]); return p > 0 ? roundMoney(p) : 0;
}
function resolveProductPricing(product, client, overrideMode = null) {
  if (!product) return { price: 0, label: 'تجزئة', isCustom: false };
  const customPrice = getClientCustomPrice(client, product.id);
  if (!overrideMode && customPrice > 0) return { price: customPrice, label: 'سعر خاص', isCustom: true };
  const mode = overrideMode || (client && client.type === 'wholesale' ? 'wholesale' : 'retail');
  if (mode === 'wholesale') return { price: toNum(product.wholesalePrice), label: 'جملة', isCustom: false };
  return { price: toNum(product.retailPrice), label: 'تجزئة', isCustom: false };
}
async function setClientSpecialPrice(clientId, productId, price) {
  const c = state.clients.find(x => x.id === clientId); const p = state.products.find(x => x.id === productId);
  if (!c) return false;
  if (!c.customPrices || typeof c.customPrices !== 'object') c.customPrices = {};
  const clean = roundMoney(price);
  if (clean > 0) c.customPrices[productId] = clean; else delete c.customPrices[productId];
  logAudit('تسعير خاص', `${c.name} — ${p ? p.name : productId}: ${clean > 0 ? fmtCur(clean) : 'إلغاء'}`);
  return await saveToStorage();
}

function openCustomPricesModal(clientId) {
  const c = state.clients.find(x => x.id === clientId);
  if (!c) { warn('تنبيه', 'الزبون غير موجود', 'error'); return; }
  if (!state.products.length) { warn('لا توجد منتجات', 'أضف منتجات أولاً', 'info'); return; }
  if (!c.customPrices || typeof c.customPrices !== 'object') c.customPrices = {};
  state.customPricesEditing = { clientId, draft: { ...c.customPrices } };
  $('customPricesClientName').textContent = c.name;
  $('cpSearchInput').value = '';
  renderCustomPricesList();
  openModal('customPricesModal');
  setTimeout(() => $('cpSearchInput')?.focus(), 100);
}
window.openCustomPricesModal = openCustomPricesModal;

function renderCustomPricesList() {
  const e = state.customPricesEditing; if (!e) return;
  const q = normalizeArabic(($('cpSearchInput')?.value || '').trim());
  const list = state.products.filter(p => !q || normalizeArabic(p.name).includes(q) || normalizeArabic(p.sku).includes(q) || normalizeArabic(p.barcode).includes(q));
  const setCount = Object.values(e.draft).filter(v => toNum(v) > 0).length;
  if ($('cpStats')) $('cpStats').textContent = `${setCount} سعر مفعّل`;
  if (!list.length) { $('customPricesList').innerHTML = `<div class="text-center py-10 text-slate-400 text-sm font-bold">لا توجد منتجات</div>`; return; }
  $('customPricesList').innerHTML = list.map(p => {
    const cur = toNum(e.draft[p.id]) || 0;
    const dispVal = cur > 0 ? (state.displayCurrency === 'USD' ? sypToUsd(cur) : cur) : '';
    return `<div class="cp-row ${cur > 0 ? 'is-set' : ''}">
      <div class="min-w-0"><div class="font-bold text-sm text-slate-800 truncate">${esc(p.name)}</div><div class="text-[11px] text-slate-500 font-semibold num-tabular">تجزئة: ${fmtCur(p.retailPrice)} • جملة: ${fmtCur(p.wholesalePrice)}</div></div>
      <div class="flex items-center gap-1">
        <input type="number" step="any" min="0" data-pid="${esc(p.id)}" value="${dispVal}" placeholder="0" oninput="onCustomPriceInput(this)" class="w-24 border border-slate-300 rounded-lg px-2 py-1.5 text-sm">
        <button type="button" onclick="clearCustomPriceField('${esc(p.id)}')" class="text-rose-500 hover:text-rose-700 w-8 h-8 flex items-center justify-center"><i class="fa-solid fa-xmark"></i></button>
      </div>
    </div>`;
  }).join('');
}
window.renderCustomPricesList = renderCustomPricesList;

function onCustomPriceInput(el) {
  const e = state.customPricesEditing; if (!e) return;
  const pid = el.dataset.pid;
  const raw = toNum(el.value);
  const val = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  if (val > 0) e.draft[pid] = val; else delete e.draft[pid];
  const row = el.closest('.cp-row'); if (row) row.classList.toggle('is-set', val > 0);
  const setCount = Object.values(e.draft).filter(v => toNum(v) > 0).length;
  if ($('cpStats')) $('cpStats').textContent = `${setCount} سعر مفعّل`;
}
window.onCustomPriceInput = onCustomPriceInput;
function clearCustomPriceField(pid) {
  const e = state.customPricesEditing; if (!e) return;
  delete e.draft[pid]; renderCustomPricesList();
}
window.clearCustomPriceField = clearCustomPriceField;

async function saveAllCustomPrices() {
  const e = state.customPricesEditing; if (!e) return;
  const c = state.clients.find(x => x.id === e.clientId); if (!c) return;
  const prev = { ...(c.customPrices || {}) };
  c.customPrices = { ...e.draft };
  logAudit('تحديث أسعار خاصة', `${c.name}: ${Object.values(e.draft).filter(v => toNum(v) > 0).length} سعر`);
  const ok = await saveToStorage();
  if (!ok) { c.customPrices = prev; return; }
  state.customPricesEditing = null;
  closeModal('customPricesModal');
  if (state.currentLedgerClientId === e.clientId) renderClientSpecialPrices(e.clientId);
  if (getSelectedPosClient().id === e.clientId) { renderPosProducts(); renderCart(); }
  renderClientsGrid(); playSound('success'); toast('تم الحفظ');
}
window.saveAllCustomPrices = saveAllCustomPrices;

async function clearAllCustomPrices() {
  const e = state.customPricesEditing; if (!e) return;
  const r = await Swal.fire({ title: 'مسح كل الأسعار؟', icon: 'warning', showCancelButton: true, confirmButtonColor: '#d33', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
  if (!r.isConfirmed) return;
  e.draft = {}; renderCustomPricesList(); toast('سيتم المسح عند الحفظ', 'info');
}
window.clearAllCustomPrices = clearAllCustomPrices;

/* ---------- الكاشير والسلة ---------- */
function initPOSCategories() {
  const cats = ['الكل', ...allCategories()];
  if (!cats.includes(state.selectedPosCategory)) state.selectedPosCategory = 'الكل';
  const container = $('posCategoryFilter');
  if (!container) return;
  container.innerHTML = cats.map(cat => {
    const active = state.selectedPosCategory === cat;
    const count = cat === 'الكل' ? state.products.length : state.products.filter(p => p.category === cat).length;
    return `<button type="button" data-cat="${esc(cat)}" class="pos-cat-btn px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition ${active ? 'bg-ashour text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">${esc(cat)} <span class="text-[10px] opacity-75">(${count})</span></button>`;
  }).join('');
  container.querySelectorAll('.pos-cat-btn').forEach(btn => btn.addEventListener('click', () => setPosCat(btn.dataset.cat)));
}
function setPosCat(cat) { state.selectedPosCategory = cat; initPOSCategories(); renderPosProducts(); }

function getSelectedPosClient() {
  const id = $('posClientSelect').value || (state.clients[0] ? state.clients[0].id : 'c1');
  return state.clients.find(c => c.id === id) || state.clients[0] || { id: 'c1', name: 'زبون نقدي مباشر', type: 'retail', customPrices: {} };
}
function getActivePriceType() {
  if (state.posPriceOverride === 'wholesale' || state.posPriceOverride === 'retail') return state.posPriceOverride;
  const c = getSelectedPosClient();
  return c.type === 'wholesale' ? 'wholesale' : 'retail';
}

async function togglePosPriceMode() {
  const cur = getActivePriceType();
  const next = cur === 'wholesale' ? 'retail' : 'wholesale';
  const nextLabel = next === 'wholesale' ? 'جملة' : 'تجزئة';
  const client = getSelectedPosClient();
  if (state.cart.length > 0) {
    const r = await Swal.fire({ title: `تبديل التسعيرة إلى (${nextLabel})؟`, text: 'هل تريد تحديث أسعار الأصناف في السلة؟', icon: 'question', showCancelButton: true, showDenyButton: true, confirmButtonColor: '#0F5C4E', denyButtonColor: '#475569', cancelButtonColor: '#d33', confirmButtonText: 'نعم، حدّث', denyButtonText: 'الشارة فقط', cancelButtonText: 'إلغاء' });
    if (r.isDismissed) return;
    if (r.isConfirmed) {
      state.cart.forEach(item => { if (!item.isQuickOnly) { const p = state.products.find(x => x.id === item.productId); if (p) { const res = resolveProductPricing(p, client, next); if (res.price > 0) item.customPrice = res.price; } } });
    }
  }
  state.posPriceOverride = next;
  updatePosPriceUI(); renderPosProducts(); renderCart();
  toast(`التسعيرة: ${nextLabel}`);
}
window.togglePosPriceMode = togglePosPriceMode;

function updatePosPriceUI() {
  const client = getSelectedPosClient();
  const cCount = client && client.customPrices ? Object.values(client.customPrices).filter(v => toNum(v) > 0).length : 0;
  const mode = getActivePriceType();
  const isW = mode === 'wholesale';
  const baseLabel = isW ? 'جملة' : 'تجزئة';
  if ($('posPriceTypeBadge')) {
    $('posPriceTypeBadge').textContent = !state.posPriceOverride && cCount > 0 ? `${baseLabel} + خاص (${cCount})` : baseLabel;
    $('posPriceTypeBadge').className = isW ? 'inline-block bg-amber-100 text-amber-800 text-[10px] px-2 py-0.5 rounded font-bold' : 'inline-block bg-emerald-100 text-emerald-800 text-[10px] px-2 py-0.5 rounded font-bold';
  }
  if ($('posInvoicePriceBadge')) {
    $('posInvoicePriceBadge').textContent = `تسعيرة: ${isW ? 'جملة' : 'تجزئة'}${!state.posPriceOverride && cCount > 0 ? ' (خاص)' : ''}`;
    $('posInvoicePriceBadge').className = isW ? 'text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-400 text-slate-950' : 'text-[10px] px-2 py-0.5 rounded-full font-bold bg-emerald-500/25 text-white border border-white/20';
  }
}

function populatePosClients() {
  const filter = ($('posClientSearch')?.value || '').trim();
  const list = state.clients.filter(c => !filter || normalizeArabic(c.name).includes(normalizeArabic(filter)) || (c.phone||'').includes(filter));
  const dd = $('clientDropdownList'); if (!dd) return;
  dd.innerHTML = list.map(c => {
    const cCount = c.customPrices ? Object.values(c.customPrices).filter(v => toNum(v) > 0).length : 0;
    return `<div data-cid="${esc(c.id)}" class="pos-client-opt p-2.5 hover:bg-emerald-50 cursor-pointer text-xs font-bold flex justify-between items-center num-tabular">
      <span>${esc(c.name)} ${cCount > 0 ? `<span class="text-[10px] bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded mr-1">${cCount} خاص</span>` : ''}</span>
      <span class="text-[11px] text-slate-500">دين: ${fmtCur(getClientDebt(c.id))}</span></div>`;
  }).join('');
  dd.querySelectorAll('.pos-client-opt').forEach(el => el.addEventListener('click', () => selectClientById(el.dataset.cid)));
  if (list.length && !$('posClientSelect').value) selectClientById(list[0].id, true);
}
function selectClientById(id, silent = false) {
  const c = state.clients.find(x => x.id === id) || state.clients[0]; if (!c) return;
  $('posClientSelect').value = c.id;
  $('selectedClientText').textContent = c.name;
  $('clientDropdownList').classList.add('hidden');
  state.posPriceOverride = null;
  onPosClientChange(silent);
}
window.selectClientById = selectClientById;
function toggleClientDropdown() { populatePosClients(); toggleDropdown('clientDropdownList'); }
window.toggleClientDropdown = toggleClientDropdown;
function onPosClientChange(silent = false) {
  const client = getSelectedPosClient();
  if (state.cart.length > 0) state.cart.forEach(item => { if (!item.isQuickOnly) delete item.customPrice; });
  updatePosPriceUI(); renderPosProducts(); renderCart();
  if (!silent && client && client.id !== 'c1') {
    const cCount = client.customPrices ? Object.values(client.customPrices).filter(v => toNum(v) > 0).length : 0;
    if (cCount > 0) toast(`${cCount} سعر خاص لـ ${client.name}`, 'info');
  }
}
window.onPosClientChange = onPosClientChange;

function renderPosProducts() {
  const search = normalizeArabic(($('posSearch')?.value || '').trim());
  const client = getSelectedPosClient();
  const filtered = state.products.filter(p => {
    const okCat = state.selectedPosCategory === 'الكل' || p.category === state.selectedPosCategory;
    return okCat && (!search || normalizeArabic(p.name).includes(search) || normalizeArabic(p.sku).includes(search) || normalizeArabic(p.barcode).includes(search));
  });
  if (!filtered.length) { $('posProductsGrid').innerHTML = `<div class="col-span-full text-center py-10 text-slate-400 text-sm font-bold">لا توجد منتجات</div>`; return; }
  $('posProductsGrid').innerHTML = filtered.map(p => {
    const res = resolveProductPricing(p, client, state.posPriceOverride);
    const price = res.price;
    const s = toNum(p.stock), th = p.lowStockThreshold != null ? toNum(p.lowStockThreshold) : 10;
    const badge = s <= 0 ? 'bg-rose-100 text-rose-700' : (s <= th ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600');
    return `<div onclick="addToCart('${esc(p.id)}', this)" class="bg-white border ${res.isCustom ? 'border-purple-300 ring-1 ring-purple-200' : 'border-slate-200'} hover:border-ashour cursor-pointer transition flex flex-col justify-between rounded-xl p-2 shadow-sm card-hover relative group">
      <div>
        <div class="flex items-center justify-between gap-1">
          <span class="text-[10px] text-ashour font-bold bg-ashour/10 px-1.5 py-0.5 rounded w-fit num-tabular">${esc(p.sku||'-')}</span>
          <span class="text-[9px] px-1.5 py-0.5 rounded font-bold num-tabular ${badge}">${fmt(s)}</span>
        </div>
        <h4 class="font-bold text-xs text-slate-800 line-clamp-2 leading-tight mt-1">${esc(p.name)}</h4>
      </div>
      <div class="mt-1.5 flex items-end justify-between border-t border-slate-100 pt-1 num-tabular">
        <span class="text-xs ${price > 0 ? (res.isCustom ? 'text-purple-700 font-bold' : 'text-ashour font-bold') : 'text-rose-500 font-bold text-[10px]'}">${price > 0 ? fmtCur(price) : 'حدد السعر'}</span>
        <div class="w-6 h-6 bg-ashour/10 text-ashour rounded-md flex items-center justify-center group-hover:bg-ashour group-hover:text-white transition"><i class="fa-solid fa-plus text-[10px]"></i></div>
      </div>
    </div>`;
  }).join('');
}

function showFloatPlus(cardEl) {
  if (!cardEl) return;
  const span = document.createElement('span');
  span.className = 'float-plus'; span.textContent = '+1';
  cardEl.style.position = 'relative'; cardEl.appendChild(span);
  setTimeout(() => span.remove(), 750);
}

function handleQuickEntry(ev) {
  if (ev.key !== 'Enter') return;
  const input = ev.target; const val = input.value.trim();
  if (!val) return;
  let code = val, qty = 1;
  if (val.includes('*')) { const p = val.split('*'); code = p[0].trim(); qty = Math.max(1, parseInt(p[1].trim(), 10) || 1); }
  const product = state.products.find(p => String(p.barcode||'').trim() === code || String(p.sku||'').trim() === code || normalizeArabic(p.name) === normalizeArabic(code));
  if (!product) {
    playSound('error');
    Swal.fire({ icon: 'question', title: 'رمز غير موجود', text: `لم يتم العثور على منتج (${code}). فتح منتج سريع؟`, showCancelButton: true, confirmButtonColor: '#4f46e5', cancelButtonColor: '#64748b', confirmButtonText: 'منتج سريع', cancelButtonText: 'إغلاق' })
      .then(r => { if (r.isConfirmed) openQuickProductModal(code); });
    input.value = ''; input.focus(); return;
  }
  const client = getSelectedPosClient();
  const res = resolveProductPricing(product, client, state.posPriceOverride);
  if (!(res.price > 0)) {
    playSound('error');
    Swal.fire({ icon: 'info', title: 'السعر غير محدد', text: `حدّد سعر ${product.name} أولاً.`, confirmButtonColor: '#0F5C4E' }).then(() => openProductModal(product.id));
    return;
  }
  const existing = state.cart.find(i => i.productId === product.id && !i.isQuickOnly);
  if (existing) existing.qty = roundMoney(toNum(existing.qty) + qty);
  else state.cart.push({ productId: product.id, qty });
  renderCart(); playSound('scan'); input.value = ''; input.focus();
  toast(`تمت إضافة ${qty} × ${product.name}`);
}
window.handleQuickEntry = handleQuickEntry;

function addToCart(productId, cardEl = null) {
  const product = state.products.find(p => p.id === productId); if (!product) return;
  const client = getSelectedPosClient();
  const res = resolveProductPricing(product, client, state.posPriceOverride);
  if (!(res.price > 0)) {
    playSound('error');
    Swal.fire({ icon: 'info', title: 'السعر غير محدد', text: 'حدد السعر أولاً.', confirmButtonColor: '#0F5C4E' }).then(() => openProductModal(productId));
    return;
  }
  const existing = state.cart.find(i => i.productId === productId && !i.isQuickOnly);
  if (existing) existing.qty = roundMoney(toNum(existing.qty) + 1);
  else state.cart.push({ productId, qty: 1 });
  playSound('add'); showFloatPlus(cardEl);
  if (cardEl) { cardEl.classList.add('product-flash'); setTimeout(() => cardEl.classList.remove('product-flash'), 600); }
  renderCart(true);
}
window.addToCart = addToCart;

function setCartItemQtyDirect(key, rawVal) {
  const item = state.cart.find(i => (i.quickId||i.productId) === key); if (!item) return;
  const val = roundMoney(rawVal);
  if (val <= 0) state.cart = state.cart.filter(i => (i.quickId||i.productId) !== key);
  else item.qty = val;
  renderCart();
}
window.setCartItemQtyDirect = setCartItemQtyDirect;
function updateCartQty(key, delta) {
  const item = state.cart.find(i => (i.quickId||i.productId) === key); if (!item) return;
  const n = roundMoney(toNum(item.qty) + toNum(delta));
  if (n <= 0) state.cart = state.cart.filter(i => (i.quickId||i.productId) !== key);
  else item.qty = n;
  renderCart();
}
window.updateCartQty = updateCartQty;
function addQtyToLast(n) {
  if (!state.cart.length) return;
  const last = state.cart[state.cart.length - 1];
  updateCartQty(last.quickId || last.productId, n);
}
window.addQtyToLast = addQtyToLast;

function clearCart() {
  state.cart = []; state.posPriceOverride = null;
  $('posDiscount').value = ''; $('posPaidAmount').value = '';
  updatePosPriceUI(); renderPosProducts(); renderCart();
}
window.clearCart = clearCart;

function getCartItemInfo(item) {
  const client = getSelectedPosClient();
  if (item.isQuickOnly) {
    return { key: item.quickId, productId: item.quickId, name: item.name, unitPrice: toNum(item.price), unitCost: 0, isQuickOnly: true, isCustom: false, originalPrice: toNum(item.price), hasCustomEdit: false };
  }
  const p = state.products.find(x => x.id === item.productId); if (!p) return null;
  const res = resolveProductPricing(p, client, state.posPriceOverride);
  const activePrice = item.customPrice != null && toNum(item.customPrice) > 0 ? toNum(item.customPrice) : res.price;
  const isCustomPrice = item.customPrice != null && toNum(item.customPrice) > 0 && toNum(item.customPrice) !== res.price;
  return { key: p.id, productId: p.id, name: p.name, unitPrice: activePrice, unitCost: toNum(p.cost), isQuickOnly: false, isCustom: res.isCustom || isCustomPrice, originalPrice: res.price, hasCustomEdit: isCustomPrice };
}

function cartTotals() {
  let subtotal = 0, cost = 0, priceDiscount = 0;
  state.cart.forEach(item => {
    const info = getCartItemInfo(item); if (!info) return;
    subtotal = roundMoney(subtotal + calcLineTotal(info.unitPrice, item.qty));
    cost = roundMoney(cost + calcLineTotal(info.unitCost, item.qty));
    if (info.hasCustomEdit && info.originalPrice > info.unitPrice) priceDiscount = roundMoney(priceDiscount + calcLineTotal(info.originalPrice - info.unitPrice, item.qty));
  });
  const rawDiscount = toNum($('posDiscount')?.value);
  const manualDiscount = state.displayCurrency === 'USD' ? usdToSyp(rawDiscount) : roundMoney(rawDiscount);
  const totalDiscount = roundMoney(priceDiscount + manualDiscount);
  const total = roundMoney(subtotal - manualDiscount);
  const discountPct = subtotal > 0 ? roundMoney((totalDiscount / subtotal) * 100) : 0;
  return { subtotal, discount: totalDiscount, manualDiscount, priceDiscount, total, cost, discountPct };
}

function editCartItemPrice(key) {
  const item = state.cart.find(i => (i.quickId||i.productId) === key); if (!item) return;
  const info = getCartItemInfo(item); if (!info) return;
  Swal.fire({
    title: 'تعديل السعر لهذه الفاتورة فقط',
    html: `<div class="text-right text-sm"><p class="font-bold mb-1">${esc(info.name)}</p><p class="text-xs text-slate-500 mb-2">السعر الأصلي: <b>${fmtCur(info.originalPrice)}</b></p><p class="text-xs text-amber-700 mb-2">⚠️ التعديل يُخصم من الربح في هذه الفاتورة فقط، ولن يتغير السعر الأصلي للمنتج.</p></div>`,
    input: 'number', inputValue: state.displayCurrency === 'USD' ? sypToUsd(info.unitPrice) : info.unitPrice,
    inputAttributes: { step: 'any', min: '0' }, showCancelButton: true,
    confirmButtonColor: '#7c3aed', cancelButtonColor: '#64748b', confirmButtonText: 'تطبيق', cancelButtonText: 'إلغاء',
    inputValidator: (v) => (!v || toNum(v) < 0) ? 'أدخل سعراً صحيحاً' : null
  }).then(async r => {
    if (!r.isConfirmed) return;
    const raw = toNum(r.value);
    const syp = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
    if (syp <= 0) delete item.customPrice; else item.customPrice = syp;
    renderCart(); toast('تم تعديل السعر');
  });
}
window.editCartItemPrice = editCartItemPrice;

function resetCartItemPrice(key) {
  const item = state.cart.find(i => (i.quickId||i.productId) === key); if (!item) return;
  delete item.customPrice; renderCart(); toast('تم استرجاع السعر الأصلي');
}
window.resetCartItemPrice = resetCartItemPrice;

function renderCart(animateLast = false) {
  const container = $('cartItemsList'); if (!container) return;
  const { subtotal, total, discount, discountPct } = cartTotals();
  if (!state.cart.length) {
    container.innerHTML = `<div class="text-center py-10 text-slate-400"><i class="fa-solid fa-basket-shopping text-3xl mb-2 opacity-40"></i><p class="text-xs font-bold">السلة فارغة.</p></div>`;
  } else {
    container.innerHTML = state.cart.map((item, idx) => {
      const info = getCartItemInfo(item); if (!info) return '';
      const isLast = idx === state.cart.length - 1 && animateLast;
      const priceClass = info.hasCustomEdit ? 'text-purple-700 font-bold' : 'text-slate-500';
      return `<div class="py-2 flex items-center justify-between gap-2 num-tabular ${isLast ? 'cart-item-new' : ''}">
        <div class="flex-grow min-w-0">
          <h5 class="font-bold text-xs text-slate-800 truncate">${esc(info.name)} ${info.isCustom ? '<span class="text-[10px] bg-purple-100 text-purple-800 px-1 rounded">خاص</span>' : ''}</h5>
          <div class="flex items-center gap-1">
            <button onclick="editCartItemPrice('${esc(info.key)}')" class="text-[11px] ${priceClass} font-semibold hover:underline cursor-pointer" title="اضغط لتعديل السعر">${fmtCur(info.unitPrice)}</button>
            ${info.hasCustomEdit ? `<span class="text-[10px] text-slate-400 line-through">${fmtCur(info.originalPrice)}</span><button onclick="resetCartItemPrice('${esc(info.key)}')" class="text-[9px] text-rose-500 hover:text-rose-700" title="استرجاع"><i class="fa-solid fa-rotate-left"></i></button>` : ''}
            <span class="text-[11px] text-slate-500">× ${item.qty}</span>
          </div>
        </div>
        <div class="flex items-center gap-1">
          <button onclick="updateCartQty('${esc(info.key)}', -1)" class="w-6 h-6 bg-slate-200 hover:bg-rose-500 hover:text-white rounded text-[11px] font-bold">−</button>
          <input type="number" min="0" step="any" value="${item.qty}" onchange="setCartItemQtyDirect('${esc(info.key)}', this.value)" class="w-10 text-center bg-slate-50 border border-slate-300 rounded text-[11px] font-bold py-0.5">
          <button onclick="updateCartQty('${esc(info.key)}', 1)" class="w-6 h-6 bg-slate-200 hover:bg-ashour hover:text-white rounded text-[11px] font-bold">+</button>
        </div>
        <div class="text-left font-bold text-xs text-ashour min-w-[80px]">${fmtCur(calcLineTotal(info.unitPrice, item.qty))}</div>
      </div>`;
    }).join('');
  }
  if ($('discountWarningBadge')) {
    const shouldWarn = discount >= 50 && discountPct >= 15;
    if (shouldWarn) { $('discountPctText').textContent = `${discountPct}%`; $('discountWarningBadge').classList.remove('hidden'); }
    else { $('discountWarningBadge').classList.add('hidden'); $('discountPctText').textContent = '0%'; }
  }
  if ($('cartSubtotal')) $('cartSubtotal').textContent = fmtDual(subtotal);
  if ($('cartTotal')) $('cartTotal').textContent = fmtDual(total);
  if ($('posPaidAmount')) $('posPaidAmount').placeholder = state.displayCurrency === 'USD' ? `الإجمالي: $${sypToUsd(total).toFixed(2)}` : `الإجمالي: ${fmt(total)} ل.س.ج`;
  updatePaymentSummaryPreview();
}

function setPaidExact() { $('posPaidAmount').value = ''; updatePaymentSummaryPreview(); }
function setCreditMode() { $('posPaidAmount').value = 0; updatePaymentSummaryPreview(); }
window.setPaidExact = setPaidExact;
window.setCreditMode = setCreditMode;

function parseEnteredSyp(rawStr, fallbackSyp) {
  const trimmed = String(rawStr || '').trim();
  if (trimmed === '') return fallbackSyp;
  const val = Math.max(0, toNum(trimmed));
  return state.displayCurrency === 'USD' ? usdToSyp(val) : roundMoney(val);
}
function updatePaymentSummaryPreview() {
  const { total } = cartTotals();
  const paid = parseEnteredSyp($('posPaidAmount').value, total);
  const labelEl = $('posBalanceLabel'), valEl = $('posBalanceValue');
  if (!labelEl || !valEl) return;
  if (paid > total) {
    labelEl.textContent = 'الباقي للزبون:'; valEl.textContent = fmtCur(roundMoney(paid - total));
    valEl.className = 'text-emerald-700 font-bold';
  } else {
    const rem = roundMoney(total - paid);
    labelEl.textContent = 'المتبقي (دين):'; valEl.textContent = fmtCur(rem);
    valEl.className = rem > 0 ? 'text-rose-600 font-bold' : 'text-slate-700 font-bold';
  }
}
window.updatePaymentSummaryPreview = updatePaymentSummaryPreview;

function nextInvoiceNumber() {
  state.invoiceCounter = toNum(state.invoiceCounter || 1000) + 1;
  return 'INV-' + state.invoiceCounter;
}

async function checkoutPOS() {
  if (isCheckoutSubmitting) return;
  if (!state.cart.length) return warn('السلة فارغة', 'أضف منتجات أولاً');
  const client = getSelectedPosClient();
  const { total, discount, cost, priceDiscount, manualDiscount } = cartTotals();

  for (const item of state.cart) {
    const info = getCartItemInfo(item);
    if (!info) return warn('منتج محذوف', 'أزل المنتجات المحذوفة', 'error');
    if (!(info.unitPrice > 0)) return warn('سعر غير محدد', info.name, 'error');
    if (!info.isQuickOnly) {
      const prod = state.products.find(p => p.id === info.productId);
      if (prod && toNum(prod.stock) < toNum(item.qty)) {
        const cont = await Swal.fire({ icon: 'warning', title: 'كمية غير كافية', text: `${prod.name}: المتوفر ${fmt(prod.stock)} والمطلوب ${fmt(item.qty)}. البيع بالسالب؟`, showCancelButton: true, confirmButtonColor: '#d97706', cancelButtonColor: '#64748b', confirmButtonText: 'متابعة', cancelButtonText: 'إلغاء' });
        if (!cont.isConfirmed) return;
      }
    }
  }

  const paid = parseEnteredSyp($('posPaidAmount').value, total);
  const changeGiven = paid > total ? roundMoney(paid - total) : 0;
  const paidRecorded = roundMoney(Math.min(paid, total));
  const remaining = roundMoney(total - paidRecorded);

  if (remaining > 0 && client.id === 'c1') return warn('اختيار الزبون مطلوب', 'لتسجيل فاتورة آجلة، اختر زبوناً مسجلاً.', 'warning');
  if (remaining > 0 && toNum(client.creditLimit) > 0) {
    const curDebt = getClientDebt(client.id);
    const newDebt = roundMoney(curDebt + remaining);
    if (newDebt > toNum(client.creditLimit)) {
      const cont = await Swal.fire({ icon: 'warning', title: 'تجاوز الحد الائتماني', html: `الحد: <b>${fmtCur(client.creditLimit)}</b><br>الدين: <b>${fmtCur(curDebt)}</b><br>بعد: <b class="text-rose-600">${fmtCur(newDebt)}</b>`, showCancelButton: true, confirmButtonColor: '#d33', cancelButtonColor: '#64748b', confirmButtonText: 'متابعة', cancelButtonText: 'إلغاء' });
      if (!cont.isConfirmed) return;
    }
  }

  const saveBtn = $('checkoutSaveBtn');
  isCheckoutSubmitting = true;
  if (saveBtn) saveBtn.disabled = true;

  try {
    const items = state.cart.map(item => {
      const info = getCartItemInfo(item);
      return { productId: info.productId, name: info.name, qty: toNum(item.qty), price: info.unitPrice, cost: info.unitCost, originalPrice: info.originalPrice, total: calcLineTotal(info.unitPrice, item.qty), isQuickOnly: info.isQuickOnly };
    });
    const paymentType = remaining > 0 ? (paidRecorded > 0 ? 'partial' : 'debt') : 'cash';
    const priceModeLabel = getActivePriceType() === 'wholesale' ? 'جملة' : 'تجزئة';
    const prevCounter = state.invoiceCounter;
    const prevStockMap = new Map(state.products.map(p => [p.id, toNum(p.stock)]));

    items.forEach(it => { if (!it.isQuickOnly) { const prod = state.products.find(p => p.id === it.productId); if (prod) prod.stock = roundMoney(toNum(prod.stock) - toNum(it.qty)); } });

    const inv = {
      id: nextInvoiceNumber(), ts: Date.now(), date: nowStr(),
      clientId: client.id, clientName: client.name, priceMode: priceModeLabel, paymentType,
      items, discount, priceDiscount, manualDiscount, total,
      paid: paidRecorded, remaining, changeGiven,
      profit: roundMoney(total - cost), status: 'active',
      exchangeRate: getRate(), exchangeRateUsd: sypToUsd(total)
    };
    const prevInvs = [...state.invoices];
    state.invoices.push(inv);
    logAudit('بيع فاتورة', `فاتورة ${inv.id} للزبون ${client.name} بمبلغ ${fmtCur(total)} — متبقٍ ${fmtCur(remaining)}`);
    const ok = await saveToStorage();
    if (!ok) { state.invoices = prevInvs; state.invoiceCounter = prevCounter; state.products.forEach(p => { if (prevStockMap.has(p.id)) p.stock = prevStockMap.get(p.id); }); playSound('error'); return; }
    playSound('success');
    try { showReceiptModal(inv); } catch (e) { console.error('Receipt error:', e); }
    clearCart();
    renderAll();
    toast('تم حفظ الفاتورة');
  } catch (e) {
    console.error('checkout error:', e);
    warn('خطأ', 'حدث خطأ أثناء الحفظ: ' + (e.message || ''), 'error');
  } finally {
    setTimeout(() => { isCheckoutSubmitting = false; if (saveBtn) saveBtn.disabled = false; }, 350);
  }
}
window.checkoutPOS = checkoutPOS;

async function addCartToOrdersAndPrint() {
  if (!state.cart.length) return warn('السلة فارغة', 'أضف منتجات أولاً');
  const currentClient = getSelectedPosClient();
  const { value: formVals } = await Swal.fire({
    title: 'إضافة إلى الطلبات وطباعة',
    html: `<div class="text-right space-y-2 text-sm font-bold">
      <label class="block">الزبون:</label>
      <select id="swal-ord-client" class="swal2-select w-full m-0">${state.clients.map(c => `<option value="${esc(c.id)}" ${c.id === currentClient.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <label class="block pt-1">تاريخ الاستلام:</label>
      <input id="swal-ord-date" type="date" class="swal2-input w-full m-0" value="${new Date(Date.now() + 86400000).toISOString().split('T')[0]}">
      <label class="block pt-1">ملاحظات:</label>
      <input id="swal-ord-notes" type="text" class="swal2-input w-full m-0" placeholder="اختياري"></div>`,
    focusConfirm: false, showCancelButton: true, confirmButtonColor: '#d97706', cancelButtonColor: '#64748b',
    confirmButtonText: 'حفظ وطباعة', cancelButtonText: 'إلغاء',
    preConfirm: () => { const cid = $('swal-ord-client').value, dueDate = $('swal-ord-date').value, notes = $('swal-ord-notes').value.trim(); if (!cid) return Swal.showValidationMessage('اختر الزبون'); if (!dueDate) return Swal.showValidationMessage('حدد التاريخ'); return { cid, dueDate, notes }; }
  });
  if (!formVals) return;
  const client = state.clients.find(c => c.id === formVals.cid) || currentClient;
  const { subtotal, discount, total } = cartTotals();
  const items = state.cart.map(item => {
    const info = getCartItemInfo(item);
    return { productId: info.productId, name: info.name, qty: toNum(item.qty), price: info.unitPrice, cost: info.unitCost, originalPrice: info.originalPrice, total: calcLineTotal(info.unitPrice, item.qty), isQuickOnly: info.isQuickOnly };
  });
  const order = { id: 'ORD-' + Date.now().toString().slice(-6), ts: Date.now(), date: nowStr(), clientId: client.id, clientName: client.name, dueDate: formVals.dueDate, dueTime: '', dueTs: new Date(formVals.dueDate + 'T12:00:00').getTime(), items, discount, subtotal, total, notes: formVals.notes || '-', status: 'pending' };
  state.orders.push(order);
  logAudit('طلب', `طلب ${order.id} للزبون ${client.name} بقيمة ${fmtCur(total)}`);
  const ok = await saveToStorage();
  if (!ok) { state.orders.pop(); return; }
  updateOrdersBadge(); renderOrders(); playSound('success');
  showReceiptModal({ id: order.id, ts: order.ts, date: order.date, clientId: client.id, clientName: client.name, priceMode: 'طلب محجوز', items, discount, total, paid: 0, remaining: total, changeGiven: 0 });
  toast('تمت إضافة الطلب');
}
window.addCartToOrdersAndPrint = addCartToOrdersAndPrint;

function renderOrders() {
  updateOrdersBadge();
  const grid = $('ordersGrid'); if (!grid) return;
  const list = [...state.orders].filter(o => o.status === 'pending').sort((a, b) => (a.dueTs||0) - (b.dueTs||0));
  if (!list.length) { grid.innerHTML = `<div class="col-span-full text-center py-10 text-slate-400 text-sm font-bold bg-white rounded-2xl border border-dashed">لا توجد طلبات</div>`; return; }
  grid.innerHTML = list.map(o => {
    const totalVal = o.total != null ? toNum(o.total) : sumList(o.items||[], it => calcLineTotal(it.price, it.qty));
    return `<div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3 flex flex-col justify-between card-hover">
      <div>
        <div class="flex justify-between items-start gap-2">
          <div><span class="text-[11px] font-bold bg-ashour/10 text-ashour px-2 py-0.5 rounded">${esc(o.id)}</span><h4 class="font-bold text-base text-slate-800 mt-1">${esc(o.clientName)}</h4></div>
          <span class="text-xs font-bold px-2 py-1 rounded-lg bg-slate-100 text-slate-700 num-tabular"><i class="fa-regular fa-calendar"></i> ${esc(o.dueDate)}</span>
        </div>
        <div class="mt-2.5 bg-slate-50 border border-slate-100 rounded-xl p-2 space-y-1 text-xs font-semibold num-tabular">${(o.items||[]).map(it => `<div class="flex justify-between"><span>${fmt(it.qty)} × ${esc(it.name)}</span><span class="font-bold text-slate-700">${fmtCur(calcLineTotal(it.price, it.qty))}</span></div>`).join('')}</div>
        ${o.notes && o.notes !== '-' ? `<p class="text-xs text-slate-500 mt-2 font-semibold"><i class="fa-regular fa-note-sticky"></i> ${esc(o.notes)}</p>` : ''}
      </div>
      <div class="border-t border-slate-100 pt-3 flex items-center justify-between gap-2 num-tabular">
        <span class="text-sm font-bold text-ashour">${fmtCur(totalVal)}</span>
        <div class="flex gap-1.5">
          <button onclick="loadOrderToPOS('${esc(o.id)}')" class="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold"><i class="fa-solid fa-cash-register"></i> للكاشير</button>
          <button onclick="deleteOrder('${esc(o.id)}')" class="bg-rose-100 hover:bg-rose-600 text-rose-700 hover:text-white px-2.5 py-1.5 rounded-lg text-xs font-bold"><i class="fa-solid fa-trash"></i></button>
        </div>
      </div>
    </div>`;
  }).join('');
}

async function loadOrderToPOS(orderId) {
  const o = state.orders.find(x => x.id === orderId); if (!o) return;
  if (state.cart.length > 0) {
    const r = await Swal.fire({ title: 'استبدال السلة؟', text: 'يوجد أصناف. هل تريد استبدالها؟', icon: 'question', showCancelButton: true, confirmButtonColor: '#0F5C4E', cancelButtonColor: '#64748b', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
    if (!r.isConfirmed) return;
  }
  if (o.clientId && state.clients.some(c => c.id === o.clientId)) selectClientById(o.clientId, true);
  state.cart = (o.items||[]).map(it => it.isQuickOnly ? { isQuickOnly: true, quickId: 'q_' + Date.now() + '_' + Math.random().toString(36).slice(2,5), name: it.name, price: toNum(it.price), qty: toNum(it.qty) } : { productId: it.productId, qty: toNum(it.qty), customPrice: toNum(it.price) });
  renderCart(); switchTab('pos'); toast('تم تحميل الطلب');
}
window.loadOrderToPOS = loadOrderToPOS;

function deleteOrder(orderId) {
  Swal.fire({ title: 'حذف الطلب؟', icon: 'warning', showCancelButton: true, confirmButtonColor: '#d33', cancelButtonColor: '#3085d6', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' }).then(async r => {
    if (!r.isConfirmed) return;
    const removed = state.orders.find(o => o.id === orderId);
    state.orders = state.orders.filter(o => o.id !== orderId);
    logAudit('حذف طلب', removed ? `طلب ${removed.id}` : orderId);
    const ok = await saveToStorage();
    if (!ok) { if (removed) state.orders.push(removed); return; }
    renderOrders(); toast('تم الحذف');
  });
}
window.deleteOrder = deleteOrder;
function updateOrdersBadge() {
  const n = (state.orders || []).filter(o => o.status === 'pending').length;
  const b = $('ordersBadge'); if (!b) return;
  if (n > 0) { b.textContent = n; b.classList.remove('hidden'); } else b.classList.add('hidden');
}

/* ---------- الباركود ---------- */
let html5QrCode = null, currentScanTarget = 'quickEntryInput';
async function openBarcodeScanner(targetId = 'quickEntryInput') {
  currentScanTarget = targetId;
  await closeBarcodeScanner();
  const modal = $('barcodeScannerModal');
  modal.classList.remove('hidden'); modal.style.display = 'flex';
  try {
    html5QrCode = new Html5Qrcode("barcode-reader");
    await html5QrCode.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 250, height: 150 } }, t => handleBarcodeScanSuccess(t), () => {});
  } catch (_) { warn('خطأ', 'تعذر تشغيل الكاميرا.', 'error'); await closeBarcodeScanner(); }
}
window.openBarcodeScanner = openBarcodeScanner;
async function handleBarcodeScanSuccess(text) {
  await closeBarcodeScanner(); playSound('scan');
  if (currentScanTarget === 'prodBarcodeInput') { $('prodBarcodeInput').value = text; toast('تم قراءة الباركود'); return; }
  const input = $('quickEntryInput'); input.value = text;
  handleQuickEntry({ key: 'Enter', target: input });
}
async function closeBarcodeScanner() {
  if (html5QrCode) { try { await html5QrCode.stop(); } catch(_) {} try { await html5QrCode.clear(); } catch(_) {} html5QrCode = null; }
  const m = $('barcodeScannerModal'); if (m) { m.classList.add('hidden'); m.style.display = 'none'; }
}
window.closeBarcodeScanner = closeBarcodeScanner;

/* ---------- البيع السريع (مُحسَّن: يخصم المخزون + يحسب الربح صح) ---------- */
function openDirectSaleModal() {
  $('dsName').value = ''; $('dsQty').value = '1'; $('dsPrice').value = ''; $('dsPaid').value = '';
  const sel = $('dsClientSelect');
  if (sel) { sel.innerHTML = state.clients.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join(''); sel.value = 'c1'; }
  updateDirectSaleCalc(); openModal('directSaleModal');
}
window.openDirectSaleModal = openDirectSaleModal;
function updateDirectSaleCalc() {
  const qty = Math.max(1, parseInt($('dsQty').value, 10) || 1);
  const priceRaw = Math.max(0, toNum($('dsPrice').value));
  const priceSyp = state.displayCurrency === 'USD' ? usdToSyp(priceRaw) : roundMoney(priceRaw);
  const total = calcLineTotal(priceSyp, qty);
  const paidEntered = parseEnteredSyp($('dsPaid').value, total);
  const change = paidEntered > total ? roundMoney(paidEntered - total) : 0;
  const remaining = paidEntered < total ? roundMoney(total - paidEntered) : 0;
  const cid = $('dsClientSelect')?.value || 'c1';
  let warnText = '';
  if (remaining > 0 && cid === 'c1') warnText = ' ⚠️ اختر زبوناً للتسجيل الآجل';
  $('dsSummaryText').textContent = `الإجمالي: ${fmtCur(total)} • المدفوع: ${fmtCur(paidEntered)} • الباقي: ${fmtCur(change)} • متبقي: ${fmtCur(remaining)}${warnText}`;
}
window.updateDirectSaleCalc = updateDirectSaleCalc;

async function saveDirectSale() {
  const name = $('dsName').value.trim();
  const qty = Math.max(1, parseInt($('dsQty').value, 10) || 1);
  const priceRaw = toNum($('dsPrice').value);
  const price = state.displayCurrency === 'USD' ? usdToSyp(priceRaw) : roundMoney(priceRaw);
  if (!name) return warn('خطأ', 'أدخل اسم الصنف');
  if (price <= 0) return warn('خطأ', 'أدخل سعراً صحيحاً');

  const matched = state.products.find(p => normalizeArabic(p.name) === normalizeArabic(name));
  const cost = matched ? toNum(matched.cost) : 0;
  const profit = roundMoney((price - cost) * qty);

  const cid = $('dsClientSelect')?.value || 'c1';
  const client = state.clients.find(c => c.id === cid) || state.clients[0];
  const total = calcLineTotal(price, qty);
  const paidEntered = parseEnteredSyp($('dsPaid').value, total);
  const paidRecorded = roundMoney(Math.min(paidEntered, total));
  const remaining = roundMoney(total - paidRecorded);
  if (remaining > 0 && (!client || client.id === 'c1')) return warn('اختيار الزبون مطلوب', 'اختر زبوناً للتسجيل الآجل.', 'warning');

  let prevStock = null;
  if (matched) { prevStock = toNum(matched.stock); matched.stock = roundMoney(prevStock - qty); }

  const newSale = { id: 'QS-' + Date.now(), ts: Date.now(), date: nowStr(), name, price, qty, total, cost, profit, matchedProductId: matched ? matched.id : null, clientId: client.id, clientName: client.name, paid: paidRecorded, remaining, exchangeRate: getRate() };
  state.directSales.push(newSale);
  logAudit('بيع سريع', `${qty} × ${name} بقيمة ${fmtCur(total)} — ربح ${fmtCur(profit)}`);
  const ok = await saveToStorage();
  if (!ok) { state.directSales.pop(); if (matched) matched.stock = prevStock; return; }
  closeModal('directSaleModal'); playSound('success'); renderAll();
  toast(`تم تسجيل ${qty} × ${name}${matched ? ' (خُصم من المخزون)' : ''}`);
}
window.saveDirectSale = saveDirectSale;

/* ---------- المنتجات ---------- */
function generateUniqueSku() {
  const ex = new Set(state.products.map(p => String(p.sku||'').trim()));
  let n = Math.max(200, 101 + state.products.length);
  while (ex.has(String(n))) n++;
  return String(n);
}
function setAutoGeneratedSku() { $('prodSkuInput').value = generateUniqueSku(); }
window.setAutoGeneratedSku = setAutoGeneratedSku;

function updateProductCurrencyUI(cur) {
  $('prodInputCurrency').value = cur;
  $('prodCurrencyLabel').textContent = cur === 'USD' ? 'USD ($)' : 'ل.س.ج';
  const unit = cur === 'USD' ? '(USD $)' : '(ل.س.ج)';
  document.querySelectorAll('.prod-cur-unit').forEach(el => { el.textContent = unit; });
}
function toggleProductInputCurrency() {
  const cur = $('prodInputCurrency').value || 'SYP';
  const next = cur === 'SYP' ? 'USD' : 'SYP';
  const conv = (v) => { if (!v) return ''; return next === 'USD' ? sypToUsd(v) : usdToSyp(v); };
  if ($('prodCostInput').value.trim() !== '') $('prodCostInput').value = conv(toNum($('prodCostInput').value));
  if ($('prodRetailInput').value.trim() !== '') $('prodRetailInput').value = conv(toNum($('prodRetailInput').value));
  if ($('prodWholesaleInput').value.trim() !== '') $('prodWholesaleInput').value = conv(toNum($('prodWholesaleInput').value));
  updateProductCurrencyUI(next);
}
window.toggleProductInputCurrency = toggleProductInputCurrency;

function renderProductsTable() {
  const search = normalizeArabic(($('prodSearch')?.value || '').trim());
  const cat = $('prodCategoryFilter')?.value || '';
  const list = state.products.filter(p => (!cat || p.category === cat) && (!search || normalizeArabic(p.name).includes(search) || normalizeArabic(p.sku).includes(search) || normalizeArabic(p.barcode).includes(search)));
  if ($('prodCountBadge')) $('prodCountBadge').textContent = fmt(list.length);
  $('productsTableBody').innerHTML = list.map(p => {
    const s = toNum(p.stock), th = p.lowStockThreshold != null ? toNum(p.lowStockThreshold) : 10;
    return `<tr class="hover:bg-slate-50 border-b border-slate-100">
      <td class="p-3 text-ashour font-bold">${esc(p.sku||'-')}<br><span class="text-[11px] text-slate-500 font-normal">${esc(p.barcode||'')}</span></td>
      <td class="p-3 font-bold text-indigo-700">${esc(p.name)}</td>
      <td class="p-3"><span class="bg-slate-100 text-slate-700 px-2 py-0.5 rounded text-[11px]">${esc(p.category||'-')}</span></td>
      <td class="p-3 font-bold ${s<=0?'text-rose-600':(s<=th?'text-amber-700':'text-slate-800')}">${fmt(s)}</td>
      <td class="p-3 text-amber-700 font-bold">${fmt(th)}</td>
      <td class="p-3 text-slate-600">${fmtCur(p.cost)}</td>
      <td class="p-3 text-emerald-800">${fmtCur(p.retailPrice)}</td>
      <td class="p-3 text-amber-800">${fmtCur(p.wholesalePrice)}</td>
      <td class="p-3 text-center"><div class="flex justify-center gap-1">
        <button onclick="openProductModal('${esc(p.id)}')" class="bg-indigo-100 text-indigo-700 hover:bg-indigo-600 hover:text-white px-2.5 py-1 rounded transition text-xs font-bold"><i class="fa-solid fa-pen"></i></button>
        <button onclick="deleteProduct('${esc(p.id)}')" class="bg-rose-100 text-rose-700 hover:bg-rose-600 hover:text-white px-2.5 py-1 rounded transition text-xs font-bold"><i class="fa-solid fa-trash"></i></button>
      </div></td>
    </tr>`;
  }).join('') || `<tr><td colspan="9" class="p-6 text-center text-slate-400 text-sm">لا توجد منتجات</td></tr>`;
}

function openProductModal(prodId = null) {
  $('prodEditId').value = prodId || '';
  updateProductCurrencyUI('SYP');
  if (prodId) {
    const p = state.products.find(x => x.id === prodId); if (!p) return;
    $('productModalTitle').textContent = 'تعديل منتج';
    $('prodSkuInput').value = p.sku || ''; $('prodBarcodeInput').value = p.barcode || '';
    $('prodNameInput').value = p.name || ''; $('prodCatInput').value = p.category || '';
    $('prodStockInput').value = toNum(p.stock);
    $('prodThresholdInput').value = p.lowStockThreshold != null ? p.lowStockThreshold : 10;
    $('prodCostInput').value = toNum(p.cost) || '';
    $('prodRetailInput').value = toNum(p.retailPrice) || '';
    $('prodWholesaleInput').value = toNum(p.wholesalePrice) || '';
  } else {
    $('productModalTitle').textContent = 'إضافة منتج';
    $('prodSkuInput').value = generateUniqueSku();
    $('prodBarcodeInput').value = ''; $('prodNameInput').value = '';
    $('prodCatInput').value = ''; $('prodStockInput').value = '0'; $('prodThresholdInput').value = '10';
    $('prodCostInput').value = ''; $('prodRetailInput').value = ''; $('prodWholesaleInput').value = '';
  }
  openModal('productModal');
}
window.openProductModal = openProductModal;

async function saveProduct() {
  const editId = $('prodEditId').value;
  let sku = $('prodSkuInput').value.trim();
  const barcode = $('prodBarcodeInput').value.trim();
  const name = $('prodNameInput').value.trim();
  const category = $('prodCatInput').value.trim() || 'مواد غذائية';
  const stock = roundMoney(toNum($('prodStockInput').value));
  const th = Math.max(0, Math.round(toNum($('prodThresholdInput').value)));
  const cur = $('prodInputCurrency').value || 'SYP';
  const toSyp = (v) => { const n = Math.max(0, toNum(v)); return cur === 'USD' ? usdToSyp(n) : roundMoney(n); };
  const cost = toSyp($('prodCostInput').value);
  const retail = toSyp($('prodRetailInput').value);
  const wholesale = toSyp($('prodWholesaleInput').value);
  if (!name) return warn('خطأ', 'أدخل اسم المنتج');
  if (retail <= 0 && wholesale <= 0) return warn('خطأ', 'أدخل سعراً واحداً على الأقل');
  if (!sku) sku = generateUniqueSku();
  const dup = state.products.find(p => p.sku === sku && p.id !== editId);
  if (dup) return warn('كود مكرر', `الكود ${sku} مستخدم: ${dup.name}`, 'error');
  if (barcode) { const db = state.products.find(p => p.barcode === barcode && p.id !== editId); if (db) return warn('باركود مكرر', `الباركود ${barcode} مستخدم: ${db.name}`, 'error'); }
  let prev = null;
  if (editId) {
    const p = state.products.find(x => x.id === editId); if (!p) return;
    prev = { ...p };
    Object.assign(p, { sku, barcode, name, category, stock, cost, retailPrice: retail, wholesalePrice: wholesale, lowStockThreshold: th });
    logAudit('تعديل منتج', name);
  } else {
    state.products.push({ id: Date.now().toString(), sku, barcode, name, category, stock, cost, retailPrice: retail, wholesalePrice: wholesale, lowStockThreshold: th });
    logAudit('إضافة منتج', `${name} (كود: ${sku})`);
  }
  const ok = await saveToStorage();
  if (!ok) { if (editId && prev) { const p = state.products.find(x => x.id === editId); if (p) Object.assign(p, prev); } else state.products.pop(); return; }
  closeModal('productModal');
  refreshCategoryWidgets(); renderAll(); playSound('success'); toast('تم الحفظ');
}
window.saveProduct = saveProduct;

function deleteProduct(id) {
  Swal.fire({ title: 'حذف المنتج؟', icon: 'warning', showCancelButton: true, confirmButtonColor: '#d33', cancelButtonColor: '#3085d6', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' }).then(async r => {
    if (!r.isConfirmed) return;
    const removed = state.products.find(p => p.id === id);
    const removedCart = state.cart.filter(i => i.productId === id);
    state.products = state.products.filter(p => p.id !== id);
    state.cart = state.cart.filter(i => i.productId !== id);
    logAudit('حذف منتج', removed ? removed.name : id);
    const ok = await saveToStorage();
    if (!ok) { if (removed) state.products.push(removed); state.cart.push(...removedCart); return; }
    renderAll();
  });
}
window.deleteProduct = deleteProduct;

function openQuickProductModal(prefill = '') {
  $('qpName').value = ''; $('qpPrice').value = ''; $('qpQty').value = '1'; $('qpBarcode').value = prefill || '';
  openModal('quickProductModal');
}
window.openQuickProductModal = openQuickProductModal;
function saveQuickProduct() {
  const name = $('qpName').value.trim();
  const priceRaw = toNum($('qpPrice').value);
  const price = state.displayCurrency === 'USD' ? usdToSyp(priceRaw) : roundMoney(priceRaw);
  const qty = Math.max(1, parseInt($('qpQty').value, 10) || 1);
  const barcode = $('qpBarcode').value.trim();
  if (!name) return warn('خطأ', 'أدخل اسم المنتج');
  if (!(price > 0)) return warn('خطأ', 'أدخل سعراً');
  state.cart.push({ isQuickOnly: true, quickId: 'q_' + Date.now() + '_' + Math.random().toString(36).slice(2,5), name, price, qty, barcode });
  closeModal('quickProductModal'); playSound('add'); renderCart(true); toast(`تمت إضافة ${qty} × ${name}`);
}
window.saveQuickProduct = saveQuickProduct;

/* ---------- استيراد CSV (محلل يحترم التنصيص) ---------- */
function triggerImportCSV() { const i = $('importCSVFile'); if (!i) return; i.value = ''; i.click(); }
window.triggerImportCSV = triggerImportCSV;

function parseCSVLine(line) {
  const out = []; let cur = ''; let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (inQuotes && line[i+1] === '"') { cur += '"'; i++; } else inQuotes = !inQuotes; }
    else if (c === ',' && !inQuotes) { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  out.push(cur.trim()); return out;
}

async function importProductsCSV(ev) {
  const file = ev.target.files?.[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const lines = e.target.result.split(/\r?\n/).filter(l => l.trim());
      if (lines.length < 2) return warn('ملف فارغ', 'لا توجد بيانات', 'error');
      const headers = parseCSVLine(lines[0]).map(h => h.toLowerCase());
      let added = 0, skipped = 0;
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCSVLine(lines[i]);
        if (cols.length < 3) { skipped++; continue; }
        const name = cols[headers.indexOf('name') >= 0 ? headers.indexOf('name') : 0];
        if (!name) { skipped++; continue; }
        const idx = (k) => headers.indexOf(k);
        const sku = idx('sku') >= 0 && cols[idx('sku')] ? cols[idx('sku')] : generateUniqueSku();
        if (state.products.some(p => p.sku === sku)) { skipped++; continue; }
        state.products.push({
          id: 'csv_' + Date.now() + '_' + Math.random().toString(36).slice(2,6),
          sku, barcode: idx('barcode') >= 0 ? (cols[idx('barcode')] || '') : '',
          name, category: idx('category') >= 0 ? (cols[idx('category')] || 'مواد غذائية') : 'مواد غذائية',
          stock: idx('stock') >= 0 ? roundMoney(toNum(cols[idx('stock')])) : 0,
          cost: idx('cost') >= 0 ? roundMoney(toNum(cols[idx('cost')])) : 0,
          retailPrice: idx('retailprice') >= 0 ? roundMoney(toNum(cols[idx('retailprice')])) : 0,
          wholesalePrice: idx('wholesaleprice') >= 0 ? roundMoney(toNum(cols[idx('wholesaleprice')])) : 0,
          lowStockThreshold: idx('lowstockthreshold') >= 0 ? Math.max(0, Math.round(toNum(cols[idx('lowstockthreshold')]))) : 10
        });
        added++;
      }
      await saveToStorage(); refreshCategoryWidgets(); renderAll(); playSound('success');
      Swal.fire({ icon: 'success', title: 'تم الاستيراد', html: `أضيف <b>${added}</b> — تم تجاهل <b>${skipped}</b>`, confirmButtonColor: '#0F5C4E' });
    } catch (err) { warn('خطأ', err.message, 'error'); }
  };
  reader.readAsText(file);
}
window.importProductsCSV = importProductsCSV;

/* ---------- بيانات تجريبية ---------- */
async function loadDemoData() {
  const r = await Swal.fire({ title: 'بيانات تجريبية؟', text: 'سيتم إضافة 8 منتجات.', icon: 'question', showCancelButton: true, confirmButtonColor: '#7c3aed', cancelButtonColor: '#64748b', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
  if (!r.isConfirmed) return;
  const demos = [
    { name:'بسكويت شاي 100غ', category:'بسكويت', cost:500, retailPrice:750, wholesalePrice:650, stock:50, lowStockThreshold:10 },
    { name:'شيبس كبير', category:'شيبس', cost:800, retailPrice:1200, wholesalePrice:1000, stock:30, lowStockThreshold:5 },
    { name:'عصير برتقال 1L', category:'عصائر ومشروبات', cost:1500, retailPrice:2000, wholesalePrice:1800, stock:20, lowStockThreshold:8 },
    { name:'علكة نعناع', category:'سكاكر وعلكة', cost:300, retailPrice:500, wholesalePrice:400, stock:100, lowStockThreshold:20 },
    { name:'قهوة عربية 250غ', category:'قهوة', cost:3000, retailPrice:4500, wholesalePrice:4000, stock:15, lowStockThreshold:5 },
    { name:'أرز مصري 1كغ', category:'مواد غذائية', cost:2000, retailPrice:2800, wholesalePrice:2500, stock:40, lowStockThreshold:10 },
    { name:'سكر أبيض 1كغ', category:'مواد غذائية', cost:1800, retailPrice:2500, wholesalePrice:2200, stock:35, lowStockThreshold:10 },
    { name:'ماء معدني 1.5L', category:'عصائر ومشروبات', cost:400, retailPrice:600, wholesalePrice:500, stock:60, lowStockThreshold:15 }
  ];
  demos.forEach((d,i) => state.products.push({ ...d, id:'demo_' + Date.now() + '_' + i, sku: generateUniqueSku(), barcode:'' }));
  await saveToStorage(); refreshCategoryWidgets(); renderAll(); playSound('success'); toast('تم تحميل البيانات');
}
window.loadDemoData = loadDemoData;

/* ============================================================
   🔥 الفواتير المعلّقة (جديد)
   ============================================================ */
function updateHeldInvoicesBadge() {
  const btn = $('heldInvoicesBtn'); if (!btn) return;
  const count = (state.heldInvoices || []).length;
  if (count > 0) { btn.classList.remove('hidden'); if ($('heldCount')) $('heldCount').textContent = count; }
  else btn.classList.add('hidden');
}

function holdCurrentInvoice() {
  if (!state.cart.length) return warn('السلة فارغة', 'أضف منتجات أولاً');
  if (!Array.isArray(state.heldInvoices)) state.heldInvoices = [];
  const { total } = cartTotals();
  const held = { id: 'HOLD-' + Date.now(), ts: Date.now(), date: nowStr(), cart: JSON.parse(JSON.stringify(state.cart)), clientId: $('posClientSelect').value, clientName: $('selectedClientText').textContent, discount: $('posDiscount').value, paid: $('posPaidAmount').value, posPriceOverride: state.posPriceOverride, total };
  state.heldInvoices.push(held);
  logAudit('تعليق فاتورة', `${held.cart.length} صنف — ${fmtCur(total)}`);
  saveToStorage().catch(() => {});
  clearCart(); updateHeldInvoicesBadge(); playSound('success');
  toast(`تم تعليق الفاتورة (${state.heldInvoices.length} معلّقة)`);
  setTimeout(() => $('quickEntryInput')?.focus(), 300);
}
window.holdCurrentInvoice = holdCurrentInvoice;

function openHeldInvoicesModal() {
  const list = state.heldInvoices || [];
  if (!list.length) return warn('لا يوجد', 'لا توجد فواتير معلّقة', 'info');
  $('heldInvoicesList').innerHTML = list.map((h, idx) => `
    <div class="bg-amber-50 border border-amber-200 rounded-xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-2">
      <div class="flex-1 min-w-0">
        <div class="font-bold text-sm text-amber-900">${esc(h.clientName)} — ${esc(h.date)}</div>
        <div class="text-xs text-slate-600 font-semibold">${h.cart.length} صنف • الإجمالي: <b class="text-ashour">${fmtCur(h.total)}</b></div>
      </div>
      <div class="flex gap-1">
        <button onclick="restoreHeldInvoice(${idx});closeModal('heldInvoicesModal')" class="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold"><i class="fa-solid fa-arrow-rotate-left"></i> استرجاع</button>
        <button onclick="deleteHeldInvoice(${idx})" class="bg-rose-100 hover:bg-rose-600 text-rose-700 hover:text-white px-2.5 py-1.5 rounded-lg text-xs font-bold"><i class="fa-solid fa-trash"></i></button>
      </div>
    </div>`).join('');
  openModal('heldInvoicesModal');
}
window.openHeldInvoicesModal = openHeldInvoicesModal;

async function restoreHeldInvoice(idx) {
  const h = (state.heldInvoices || [])[idx]; if (!h) return;
  if (state.cart.length > 0) {
    const r = await Swal.fire({ title: 'استبدال السلة الحالية؟', text: 'السلة الحالية غير فارغة.', icon: 'question', showCancelButton: true, confirmButtonColor: '#0F5C4E', cancelButtonColor: '#64748b', confirmButtonText: 'نعم، استبدل', cancelButtonText: 'إلغاء' });
    if (!r.isConfirmed) return;
  }
  state.cart = JSON.parse(JSON.stringify(h.cart));
  state.posPriceOverride = h.posPriceOverride;
  $('posDiscount').value = h.discount || '';
  $('posPaidAmount').value = h.paid || '';
  if (h.clientId && state.clients.some(c => c.id === h.clientId)) selectClientById(h.clientId, true);
  state.heldInvoices.splice(idx, 1);
  await saveToStorage();
  updateHeldInvoicesBadge(); renderCart(); renderPosProducts();
  playSound('success'); toast('تم استرجاع الفاتورة');
  setTimeout(() => $('quickEntryInput')?.focus(), 300);
}
window.restoreHeldInvoice = restoreHeldInvoice;

async function deleteHeldInvoice(idx) {
  const h = (state.heldInvoices || [])[idx]; if (!h) return;
  const r = await Swal.fire({ title: 'حذف الفاتورة المعلّقة؟', icon: 'warning', showCancelButton: true, confirmButtonColor: '#d33', cancelButtonColor: '#3085d6', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
  if (!r.isConfirmed) return;
  state.heldInvoices.splice(idx, 1);
  await saveToStorage();
  updateHeldInvoicesBadge(); openHeldInvoicesModal(); toast('تم الحذف');
}
window.deleteHeldInvoice = deleteHeldInvoice;

/* ============================================================
   🔥 اختصارات الموسّعة (جديد)
   ============================================================ */
function incLastQty() { if (!state.cart.length) return; const last = state.cart[state.cart.length - 1]; updateCartQty(last.quickId || last.productId, 1); }
function decLastQty() { if (!state.cart.length) return; const last = state.cart[state.cart.length - 1]; updateCartQty(last.quickId || last.productId, -1); }
function deleteLastLine() { if (!state.cart.length) return; const last = state.cart[state.cart.length - 1]; state.cart = state.cart.filter(i => (i.quickId || i.productId) !== (last.quickId || last.productId)); renderCart(); playSound('error'); }

async function fastCashPrint() {
  if (!state.cart.length) return warn('السلة فارغة', 'أضف منتجات أولاً');
  $('posPaidAmount').value = '';
  await checkoutPOS();
}
window.fastCashPrint = fastCashPrint;

function openShortcutsHelp() { openModal('shortcutsHelpModal'); }
window.openShortcutsHelp = openShortcutsHelp;

/* ============================================================
   🔥 فحص الأسعار الناقصة (جديد)
   ============================================================ */
function checkMissingPrices() {
  const missing = (state.products || []).filter(p => toNum(p.retailPrice) <= 0 && toNum(p.wholesalePrice) <= 0);
  if (!missing.length) {
    const b = $('missingPricesBanner'); if (b) b.remove();
    return;
  }
  let banner = $('missingPricesBanner');
  if (!banner) {
    const main = $('view-pos'); if (!main) return;
    const div = document.createElement('div');
    div.id = 'missingPricesBanner';
    div.className = 'bg-rose-50 border-2 border-rose-300 rounded-xl p-3 mb-2 flex flex-wrap items-center justify-between gap-2';
    div.innerHTML = `
      <div class="flex items-center gap-2 text-rose-800 font-bold text-sm">
        <i class="fa-solid fa-triangle-exclamation text-lg"></i>
        <span><span id="missingPricesCount">${missing.length}</span> منتج بدون سعر — لن يظهر في الكاشير</span>
      </div>
      <div class="flex gap-1">
        <button onclick="switchTab('products')" class="bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold"><i class="fa-solid fa-pen"></i> تعديل الأسعار</button>
        <button onclick="dismissMissingPricesBanner()" class="bg-white border border-rose-300 text-rose-700 px-2 py-1.5 rounded-lg text-xs font-bold">لاحقاً</button>
      </div>`;
    main.insertBefore(div, main.firstChild);
  } else {
    if ($('missingPricesCount')) $('missingPricesCount').textContent = missing.length;
  }
}
function dismissMissingPricesBanner() { const b = $('missingPricesBanner'); if (b) b.remove(); }
window.dismissMissingPricesBanner = dismissMissingPricesBanner;
/* ============================================================
   الزبائن
   ============================================================ */
function openClientModal(clientId = null) {
  $('clientEditId').value = clientId || '';
  if (clientId) {
    const c = state.clients.find(x => x.id === clientId); if (!c) return;
    $('clientModalTitle').textContent = 'تعديل بيانات الزبون';
    $('clientNameInput').value = c.name || '';
    $('clientPhoneInput').value = c.phone || '';
    $('clientAddressInput').value = c.address || '';
    $('clientOpeningInput').value = toNum(c.openingDebt) || 0;
    $('clientCreditLimitInput').value = toNum(c.creditLimit) || 0;
    document.querySelectorAll('input[name="clientTypeRadio"]').forEach(r => { r.checked = r.value === (c.type || 'retail'); });
  } else {
    $('clientModalTitle').textContent = 'إضافة زبون';
    $('clientNameInput').value = ''; $('clientPhoneInput').value = '';
    $('clientAddressInput').value = ''; $('clientOpeningInput').value = '0'; $('clientCreditLimitInput').value = '0';
    document.querySelectorAll('input[name="clientTypeRadio"]').forEach(r => { r.checked = r.value === 'retail'; });
  }
  openModal('clientModal');
}
window.openClientModal = openClientModal;

async function saveClient() {
  const editId = $('clientEditId').value;
  const name = $('clientNameInput').value.trim();
  const phone = $('clientPhoneInput').value.trim() || '-';
  const address = $('clientAddressInput').value.trim() || '-';
  const openingDebt = parseEnteredSyp($('clientOpeningInput').value, 0);
  const creditLimit = parseEnteredSyp($('clientCreditLimitInput').value, 0);
  const checked = document.querySelector('input[name="clientTypeRadio"]:checked');
  const type = checked ? checked.value : 'retail';
  if (!name) return warn('خطأ', 'أدخل اسم الزبون');
  let prev = null;
  if (editId) {
    const c = state.clients.find(x => x.id === editId); if (!c) return;
    prev = { ...c, customPrices: { ...(c.customPrices || {}) } };
    Object.assign(c, { name, type, phone, address, openingDebt, creditLimit });
    logAudit('تعديل زبون', name);
  } else {
    state.clients.push({ id: 'c_' + Date.now(), name, type, phone, address, openingDebt, creditLimit, customPrices: {} });
    logAudit('إضافة زبون', name);
  }
  const ok = await saveToStorage();
  if (!ok) {
    if (editId && prev) { const c = state.clients.find(x => x.id === editId); if (c) Object.assign(c, prev); }
    else state.clients.pop();
    return;
  }
  closeModal('clientModal'); renderClientsGrid(); populatePosClients();
  if (editId && state.currentLedgerClientId === editId) openClientDetailPage(editId);
  playSound('success'); toast('تم حفظ بيانات الزبون');
}
window.saveClient = saveClient;

function renderClientsGrid() {
  const q = normalizeArabic(($('clientSearch')?.value || '').trim());
  const list = state.clients.filter(c => !q || normalizeArabic(c.name).includes(q) || (c.phone||'').includes(q));
  $('clientsGrid').innerHTML = list.map(c => {
    const rawBal = getClientRawBalance(c.id);
    const invCount = state.invoices.filter(i => i.clientId === c.id && i.status === 'active').length;
    const customCount = c.customPrices ? Object.values(c.customPrices).filter(v => toNum(v) > 0).length : 0;
    const limitWarn = toNum(c.creditLimit) > 0 && rawBal > toNum(c.creditLimit);
    const balHtml = rawBal < 0
      ? `<span class="text-sm font-bold text-indigo-700">دائن له: ${fmtCur(-rawBal)}</span>`
      : `<span class="text-sm font-bold ${limitWarn ? 'text-rose-700 animate-pulse' : (rawBal > 0 ? 'text-rose-600' : 'text-emerald-700')}">${fmtCur(rawBal)}</span>`;
    return `<div onclick="openClientDetailPage('${esc(c.id)}')" class="bg-white border ${limitWarn ? 'border-rose-300' : 'border-slate-200'} hover:border-ashour rounded-2xl p-4 shadow-sm space-y-3 flex flex-col justify-between card-hover cursor-pointer">
      <div>
        <div class="flex items-center justify-between gap-1">
          <div class="flex items-center gap-1 flex-wrap">
            <span class="text-[11px] font-bold px-2 py-0.5 rounded ${c.type === 'wholesale' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}">${c.type === 'wholesale' ? 'موزع جملة' : 'عميل تجزئة'}</span>
            ${customCount > 0 ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-100 text-purple-800">${customCount} خاص</span>` : ''}
            ${limitWarn ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-800">تجاوز الحد</span>` : ''}
          </div>
          <span class="text-xs text-slate-400 font-bold"><i class="fa-solid fa-phone text-[10px]"></i> ${esc(c.phone||'-')}</span>
        </div>
        <h4 class="font-bold text-base text-slate-800 mt-2">${esc(c.name)}</h4>
        <p class="text-xs text-slate-500 font-semibold">${esc(c.address||'-')} • ${fmt(invCount)} فاتورة</p>
      </div>
      <div class="border-t border-slate-100 pt-3 flex items-center justify-between gap-2">
        <div><span class="text-[11px] text-slate-500 font-bold block">الرصيد</span>${balHtml}</div>
        <span class="text-ashour font-bold text-xs">فتح <i class="fa-solid fa-arrow-left"></i></span>
      </div>
    </div>`;
  }).join('') || `<div class="col-span-full text-center py-10 text-slate-400 text-sm font-bold">لا يوجد زبائن</div>`;
}

function renderClientSpecialPrices(clientId) {
  const container = $('clientSpecialPricesList'); if (!container) return;
  const c = state.clients.find(x => x.id === clientId);
  if (!c || !c.customPrices) { container.innerHTML = `<span class="text-slate-400">لا توجد أسعار خاصة.</span>`; return; }
  const entries = Object.entries(c.customPrices).filter(([_, p]) => toNum(p) > 0);
  if (!entries.length) { container.innerHTML = `<span class="text-slate-400">لا توجد أسعار خاصة.</span>`; return; }
  container.innerHTML = entries.map(([pid, price]) => {
    const prod = state.products.find(p => p.id === pid);
    const name = prod ? prod.name : `منتج #${pid}`;
    return `<div class="bg-purple-50 border border-purple-200 text-purple-900 rounded-xl px-3 py-1.5 flex items-center gap-2">
      <span>${esc(name)}: <b class="text-purple-700">${fmtCur(price)}</b></span>
      <button type="button" onclick="removeClientSpecialPrice('${esc(clientId)}','${esc(pid)}')" class="text-rose-500 hover:text-rose-700 text-xs"><i class="fa-solid fa-xmark"></i></button>
    </div>`;
  }).join('');
}

async function removeClientSpecialPrice(clientId, prodId) {
  const ok = await setClientSpecialPrice(clientId, prodId, 0);
  if (ok) {
    renderClientSpecialPrices(clientId);
    if (getSelectedPosClient().id === clientId) { renderPosProducts(); renderCart(); }
    renderClientsGrid(); toast('تمت إزالة السعر الخاص');
  }
}
window.removeClientSpecialPrice = removeClientSpecialPrice;

function openClientDetailPage(clientId) {
  state.currentLedgerClientId = clientId;
  const c = state.clients.find(x => x.id === clientId); if (!c) return;
  $('ledgerClientName').textContent = c.name;
  $('ledgerClientBadge').textContent = c.type === 'wholesale' ? 'موزع جملة' : 'زبون تجزئة';
  $('ledgerClientBadge').className = `text-xs font-bold px-2 py-0.5 rounded-full ${c.type === 'wholesale' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`;
  switchTab('client-detail');
  renderClientSpecialPrices(clientId);
  renderLedgerSummary(clientId);
  switchLedgerSubTab('statement');
}
window.openClientDetailPage = openClientDetailPage;

function renderLedgerSummary(clientId) {
  const c = state.clients.find(x => x.id === clientId); if (!c) return;
  const activeInvs = state.invoices.filter(i => i.clientId === clientId && i.status === 'active');
  const ds = (state.directSales||[]).filter(s => s.clientId === clientId);
  const totalPurchases = sumList(activeInvs, i => i.total) + sumList(ds, s => s.total);
  const totalPaid = sumList(activeInvs, i => i.paid) + sumList(ds, s => s.paid) + sumList(state.payments.filter(p => p.clientId === clientId), p => p.amount);
  const totalReturns = sumList(state.returns.filter(r => r.clientId === clientId), r => r.amount);
  const rawBal = getClientRawBalance(clientId);
  const balCard = rawBal < 0
    ? `<span class="text-sm font-bold text-indigo-700">دائن: ${fmtCur(-rawBal)}</span>`
    : `<span class="text-sm font-bold ${rawBal > 0 ? 'text-rose-600' : 'text-emerald-700'}">${fmtCur(rawBal)}</span>`;
  $('ledgerSummaryCards').innerHTML = `
    <div class="bg-white border border-slate-200 rounded-xl p-3 shadow-sm"><span class="block text-xs text-slate-500">المشتريات</span><span class="text-sm font-bold text-slate-800">${fmtCur(totalPurchases)}</span></div>
    <div class="bg-white border border-slate-200 rounded-xl p-3 shadow-sm"><span class="block text-xs text-emerald-700">المدفوع</span><span class="text-sm font-bold text-emerald-700">${fmtCur(totalPaid)}</span></div>
    <div class="bg-white border border-slate-200 rounded-xl p-3 shadow-sm"><span class="block text-xs text-amber-700">المرتجعات</span><span class="text-sm font-bold text-amber-700">${fmtCur(totalReturns)}</span></div>
    <div class="bg-white border border-rose-200 rounded-xl p-3 shadow-sm"><span class="block text-xs text-rose-600">الرصيد</span>${balCard}</div>`;
  const rows = [];
  if (toNum(c.openingDebt) > 0) rows.push({ id:'op', type:'opening', ts:0, label:'رصيد افتتاحي', debit: toNum(c.openingDebt), credit:0 });
  activeInvs.forEach(i => rows.push({ id:i.id, type:'invoice', ts:i.ts, label:`فاتورة ${i.id} — [${i.items.map(it => `${it.qty} × ${it.name} (${fmt(it.price)})`).join(' ، ')}]`, debit:i.total, credit:i.paid }));
  ds.forEach(s => rows.push({ id:s.id, type:'directSale', ts:s.ts, label:`بيع سريع: ${s.qty} × ${s.name}`, debit:s.total, credit:s.paid }));
  state.payments.filter(p => p.clientId === clientId).forEach(p => rows.push({ id:p.id, type:'payment', ts:p.ts, label:'تسديد دفعة', debit:0, credit:p.amount }));
  state.returns.filter(r => r.clientId === clientId).forEach(r => rows.push({ id:r.id, type:'return', ts:r.ts, label:`مرتجع: ${r.qty} × ${r.productName}`, debit:0, credit:r.amount }));
  rows.sort((a,b) => (a.ts||0) - (b.ts||0));
  $('ledgerTableBody').innerHTML = rows.map(r => `
    <tr class="border-b border-slate-100 hover:bg-slate-50">
      <td class="p-3 text-slate-500 whitespace-nowrap">${r.ts ? new Date(r.ts).toLocaleString('ar-SY') : '—'}</td>
      <td class="p-3 text-slate-800">${esc(r.label)}</td>
      <td class="p-3 text-rose-600 whitespace-nowrap">${r.debit ? fmtCur(r.debit) : '—'}</td>
      <td class="p-3 text-emerald-700 whitespace-nowrap">${r.credit ? fmtCur(r.credit) : '—'}</td>
      <td class="p-3 text-center whitespace-nowrap">
        ${r.type === 'invoice' ? `<button onclick="viewPastInvoice('${esc(r.id)}')" class="bg-ashour text-white hover:bg-ashour-dark px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-receipt"></i></button>` : ''}
        ${r.type === 'payment' ? `<button onclick="deletePayment('${esc(r.id)}')" class="text-rose-500 hover:text-rose-700 font-bold text-xs"><i class="fa-solid fa-trash"></i></button>` : ''}
        ${r.type !== 'invoice' && r.type !== 'payment' ? '—' : ''}
      </td>
    </tr>`).join('') || `<tr><td colspan="5" class="p-4 text-center text-slate-400">لا توجد معاملات</td></tr>`;
}

function shareClientStatementWhatsApp() {
  const clientId = state.currentLedgerClientId;
  const c = state.clients.find(x => x.id === clientId); if (!c) return;
  const rawBal = getClientRawBalance(clientId);
  const balTxt = rawBal < 0 ? `دائن له: ${fmtCur(-rawBal)}` : `الدين: ${fmtCur(rawBal)}`;
  window.open(`https://wa.me/?text=${encodeURIComponent(`كشف حساب — ${state.storeInfo.name}\nالزبون: ${c.name}\n${balTxt}`)}`, '_blank');
}
window.shareClientStatementWhatsApp = shareClientStatementWhatsApp;

function switchLedgerSubTab(sub) {
  const isRet = sub === 'returns';
  $('ledgerStatementPanel').classList.toggle('hidden', isRet);
  $('ledgerReturnsPanel').classList.toggle('hidden', !isRet);
  $('ledgerTabStatementBtn').className = isRet ? 'px-4 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 transition' : 'px-4 py-2 rounded-xl bg-ashour text-white transition';
  $('ledgerTabReturnsBtn').className = isRet ? 'px-4 py-2 rounded-xl bg-amber-600 text-white transition' : 'px-4 py-2 rounded-xl bg-amber-100 text-amber-900 hover:bg-amber-200 transition';
  if (isRet && state.currentLedgerClientId) renderClientReturnsTab(state.currentLedgerClientId);
}
window.switchLedgerSubTab = switchLedgerSubTab;

function getClientReturnableSummary(clientId) {
  const map = new Map();
  state.invoices.filter(i => i.clientId === clientId && i.status === 'active').forEach(inv => {
    inv.items.forEach(it => {
      const key = (it.productId || 'name:' + normalizeArabic(it.name)) + '||' + toNum(it.price);
      const liveProd = state.products.find(p => p.id === it.productId);
      const cost = it.cost != null ? toNum(it.cost) : (liveProd ? toNum(liveProd.cost) : 0);
      if (!map.has(key)) map.set(key, { key, productId: it.productId, name: it.name, price: toNum(it.price), cost, boughtQty: 0, returnedQty: 0 });
      map.get(key).boughtQty = roundMoney(map.get(key).boughtQty + toNum(it.qty));
    });
  });
  state.returns.filter(r => r.clientId === clientId).forEach(ret => {
    if (ret.returnKey && map.has(ret.returnKey)) { map.get(ret.returnKey).returnedQty = roundMoney(map.get(ret.returnKey).returnedQty + toNum(ret.qty)); return; }
    for (const item of map.values()) {
      if (normalizeArabic(item.name) === normalizeArabic(ret.productName) && toNum(item.price) === toNum(ret.unitPrice)) { item.returnedQty = roundMoney(item.returnedQty + toNum(ret.qty)); break; }
    }
  });
  return [...map.values()].map(x => ({ ...x, remainingQty: Math.max(0, roundMoney(x.boughtQty - x.returnedQty)) }));
}

function renderClientReturnsTab(clientId) {
  const list = getClientReturnableSummary(clientId);
  const container = $('clientReturnableItemsList');
  if (!list.length) {
    container.innerHTML = `<div class="text-center py-6 text-slate-400 text-sm font-bold bg-slate-50 rounded-xl border border-dashed">لا توجد أصناف في فواتير هذا الزبون</div>`;
  } else {
    container.innerHTML = list.map((item, idx) => `
      <div class="bg-white border border-slate-200 rounded-xl p-3 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3" data-ret-idx="${idx}">
        <div>
          <div class="font-bold text-sm text-slate-800">${esc(item.name)}</div>
          <div class="text-xs text-slate-600 font-semibold mt-1">سعر: <span class="text-ashour font-bold">${fmtCur(item.price)}</span> • مشتراة: <b>${fmt(item.boughtQty)}</b> • مرتجع: <b>${fmt(item.returnedQty)}</b> • متاح: <span class="text-emerald-700 font-bold">${fmt(item.remainingQty)}</span></div>
        </div>
        <div class="flex items-center gap-2 bg-slate-50 p-1.5 rounded-lg border border-slate-200">
          <span class="text-xs font-bold text-slate-600">كمية:</span>
          <div class="flex items-center gap-1 bg-white border border-slate-300 rounded-md p-0.5">
            <button type="button" onclick="adjustReturnQty(${idx}, -1)" ${item.remainingQty<=0?'disabled':''} class="w-7 h-7 flex items-center justify-center bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded font-bold">−</button>
            <input type="number" id="returnQty_${idx}" min="1" max="${item.remainingQty}" value="${item.remainingQty>0?1:0}" ${item.remainingQty<=0?'disabled':''} class="w-10 text-center border-none focus:outline-none text-sm font-bold bg-transparent num-tabular">
            <button type="button" onclick="adjustReturnQty(${idx}, 1)" ${item.remainingQty<=0?'disabled':''} class="w-7 h-7 flex items-center justify-center bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded font-bold">+</button>
          </div>
          <button type="button" onclick="submitClientReturnByIdx('${esc(clientId)}', ${idx})" ${item.remainingQty<=0?'disabled':''} class="bg-ashour hover:bg-ashour-dark disabled:opacity-40 text-white px-3 py-1.5 rounded-md text-xs font-bold">تأكيد</button>
        </div>
      </div>`).join('');
  }
  const rets = state.returns.filter(r => r.clientId === clientId).sort((a,b) => (b.ts||0) - (a.ts||0));
  $('clientReturnsHistoryList').innerHTML = rets.length
    ? rets.map(r => `<div class="flex justify-between items-center border-b border-slate-200 py-1"><span>${esc(r.date)} — ${fmt(r.qty)} × ${esc(r.productName)}</span><span class="text-emerald-700 font-bold">خصم ${fmtCur(r.amount)}</span></div>`).join('')
    : `<div class="text-slate-400 text-sm">لا توجد مرتجعات.</div>`;
}

function adjustReturnQty(idx, delta) {
  const input = $('returnQty_' + idx); if (!input || input.disabled) return;
  let val = parseInt(input.value, 10) || 1;
  val += delta;
  const max = parseInt(input.max, 10) || 1;
  if (val > max) val = max; if (val < 1) val = 1;
  input.value = val;
}
window.adjustReturnQty = adjustReturnQty;

async function submitClientReturnByIdx(clientId, idx) {
  const list = getClientReturnableSummary(clientId);
  const item = list[idx]; if (!item) return;
  const input = $('returnQty_' + idx);
  const qty = parseInt(input.value, 10);
  if (!qty || qty <= 0) return warn('خطأ', 'أدخل كمية صحيحة');
  const max = parseInt(input.max, 10);
  if (qty > max) return warn('خطأ', 'الكمية تتجاوز المتاح');
  const client = state.clients.find(c => c.id === clientId);
  const amount = calcLineTotal(item.price, qty);
  const profitAdj = roundMoney((toNum(item.price) - toNum(item.cost)) * qty);
  const newReturn = { id:'RET-' + Date.now(), ts: Date.now(), date: nowStr(), clientId, clientName: client.name, productName: item.name, qty, unitPrice: item.price, unitCost: toNum(item.cost), amount, profitAdjustment: profitAdj, returnKey: item.key };
  const matchedProd = state.products.find(p => p.id === item.productId || normalizeArabic(p.name) === normalizeArabic(item.name));
  const prevStock = matchedProd ? toNum(matchedProd.stock) : 0;
  if (matchedProd) matchedProd.stock = roundMoney(toNum(matchedProd.stock) + qty);
  state.returns.push(newReturn);
  logAudit('مرتجع', `إرجاع ${qty} × ${item.name} لـ ${client.name}`);
  const ok = await saveToStorage();
  if (!ok) { state.returns.pop(); if (matchedProd) matchedProd.stock = prevStock; return; }
  renderLedgerSummary(clientId); renderClientReturnsTab(clientId); renderReports(); updateLowStockBadge();
  playSound('success'); toast(`تم إرجاع ${qty} ${item.name}`);
}
window.submitClientReturnByIdx = submitClientReturnByIdx;

async function recordDebtPayment() {
  const clientId = state.currentLedgerClientId;
  const c = state.clients.find(x => x.id === clientId); if (!c) return;
  const amount = parseEnteredSyp($('payDebtAmount').value, 0);
  if (amount <= 0) return warn('تنبيه', 'أدخل مبلغاً صحيحاً');
  const newPay = { id:'PAY-' + Date.now(), ts: Date.now(), date: nowStr(), clientId, amount, note:'' };
  state.payments.push(newPay);
  logAudit('تسديد دين زبون', `${c.name}: ${fmtCur(amount)}`);
  const ok = await saveToStorage();
  if (!ok) { state.payments.pop(); return; }
  $('payDebtAmount').value = '';
  renderLedgerSummary(clientId); switchLedgerSubTab('statement'); playSound('success'); toast('تم تسجيل الدفعة');
}
window.recordDebtPayment = recordDebtPayment;

function deletePayment(payId) {
  Swal.fire({ title:'حذف الدفعة؟', icon:'warning', showCancelButton:true, confirmButtonColor:'#d33', cancelButtonColor:'#3085d6', confirmButtonText:'نعم', cancelButtonText:'إلغاء' }).then(async r => {
    if (!r.isConfirmed) return;
    const removed = state.payments.find(p => p.id === payId);
    state.payments = state.payments.filter(p => p.id !== payId);
    logAudit('حذف دفعة', removed ? `${fmtCur(removed.amount)}` : payId);
    const ok = await saveToStorage();
    if (!ok) { if (removed) state.payments.push(removed); return; }
    renderLedgerSummary(state.currentLedgerClientId); switchLedgerSubTab('statement'); toast('تم الحذف');
  });
}
window.deletePayment = deletePayment;

/* ============================================================
   الشركات
   ============================================================ */
function getCompanyDebt(companyId) {
  const purchasesRemaining = sumList(state.purchases.filter(p => p.companyId === companyId && p.status === 'active'), p => p.remaining);
  const paymentsMade = sumList(state.companyPayments.filter(p => p.companyId === companyId), p => p.amount);
  return Math.max(0, roundMoney(purchasesRemaining - paymentsMade));
}

function renderCompaniesGrid() {
  const q = normalizeArabic(($('companySearch')?.value || '').trim());
  const list = state.companies.filter(c => !q || normalizeArabic(c.name).includes(q) || (c.phone||'').includes(q));
  $('companiesGrid').innerHTML = list.map(c => {
    const debt = getCompanyDebt(c.id);
    return `<div onclick="openCompanyDetailPage('${esc(c.id)}')" class="bg-white border border-slate-200 hover:border-ashour rounded-2xl p-4 shadow-sm space-y-3 cursor-pointer card-hover">
      <div>
        <h4 class="font-bold text-base text-ashour flex items-center gap-2"><i class="fa-solid fa-building text-ashour-gold"></i> ${esc(c.name)}</h4>
        <p class="text-xs text-slate-500 font-semibold mt-1"><i class="fa-solid fa-user-tie"></i> ${esc(c.distributorName||'-')} • <i class="fa-solid fa-phone"></i> ${esc(c.phone||'-')}</p>
      </div>
      <div class="flex justify-between items-center text-sm font-bold border-t border-slate-100 pt-2">
        <span class="text-slate-600">الدين: <b class="${debt>0?'text-rose-600':'text-emerald-700'}">${fmtCur(debt)}</b></span>
        <span class="text-ashour text-xs">فتح <i class="fa-solid fa-arrow-left"></i></span>
      </div>
    </div>`;
  }).join('') || `<div class="col-span-full text-center py-10 text-slate-400 text-sm font-bold">لا توجد شركات</div>`;
}

function openCompanyDetailPage(compId) {
  state.activeCompanyId = compId;
  const c = state.companies.find(x => x.id === compId); if (!c) return;
  $('companyDetailName').textContent = c.name;
  $('companyDetailInfo').textContent = `هاتف: ${c.phone||'-'} • عنوان: ${c.address||'-'}`;
  $('compDetailDistributor').textContent = c.distributorName || '-';
  $('compDetailCycle').textContent = c.cycle || '-';
  $('compDetailDebt').textContent = fmtCur(getCompanyDebt(compId));
  renderCompanyProductsGrid(compId);
  switchTab('company-detail');
}
window.openCompanyDetailPage = openCompanyDetailPage;

function renderCompanyProductsGrid(compId) {
  const c = state.companies.find(x => x.id === compId); if (!c) return;
  const prods = Array.isArray(c.products) ? c.products : [];
  $('companyProductsGrid').innerHTML = prods.map((pr, idx) => `
    <div class="border border-slate-200 rounded-2xl p-3 bg-slate-50/70 flex items-start justify-between gap-2">
      <div>
        <div class="font-bold text-sm text-slate-800 mb-1">${esc(pr.name)}</div>
        <div class="text-xs text-slate-600 font-semibold">مستهلك: <span class="text-emerald-700 font-bold">${fmtCur(pr.consumerPrice)}</span></div>
        <div class="text-xs text-slate-600 font-semibold">طرد: ${fmt(pr.piecesPerBox||1)} × ${fmtCur(pr.boxPrice||0)}</div>
        <div class="text-xs text-slate-600 font-semibold">علبة: <b>${fmtCur(pr.piecePrice||0)}</b></div>
      </div>
      <button onclick="openCompanyProductEditModal(${idx})" class="bg-white border border-slate-300 text-indigo-600 hover:bg-indigo-50 w-8 h-8 rounded-lg flex items-center justify-center shadow-sm"><i class="fa-solid fa-pen"></i></button>
    </div>`).join('') || `<div class="col-span-full text-center py-6 text-slate-400 text-sm font-bold">لا توجد منتجات</div>`;
}

function openCompanyProductEditModal(idx) {
  const c = state.companies.find(x => x.id === state.activeCompanyId); if (!c || !c.products[idx]) return;
  const pr = c.products[idx];
  $('cpEditIdx').value = idx;
  $('cpNameInput').value = pr.name || '';
  $('cpBoxPriceInput').value = toNum(pr.boxPrice) || '';
  $('cpPiecesPerBoxInput').value = pr.piecesPerBox || 1;
  $('cpPiecePriceInput').value = toNum(pr.piecePrice) || '';
  $('cpConsumerPriceInput').value = toNum(pr.consumerPrice) || '';
  openModal('companyProductModal');
}
window.openCompanyProductEditModal = openCompanyProductEditModal;

async function saveCompanyProductEdit() {
  const c = state.companies.find(x => x.id === state.activeCompanyId); if (!c) return;
  const idx = parseInt($('cpEditIdx').value, 10);
  const pr = c.products[idx]; if (!pr) return;
  const old = { ...pr };
  pr.name = $('cpNameInput').value.trim();
  const box = roundMoney(toNum($('cpBoxPriceInput').value));
  pr.piecesPerBox = Math.max(1, toNum($('cpPiecesPerBoxInput').value) || 1);
  const enteredPiece = roundMoney(toNum($('cpPiecePriceInput').value));
  const consumer = roundMoney(toNum($('cpConsumerPriceInput').value));
  pr.boxPrice = box;
  pr.piecePrice = enteredPiece > 0 ? enteredPiece : (pr.boxPrice > 0 ? roundMoney(pr.boxPrice / pr.piecesPerBox) : 0);
  pr.consumerPrice = consumer;
  const linked = state.products.find(p => normalizeArabic(p.name) === normalizeArabic(old.name) || p.id === pr.linkedProductId);
  const oldLinked = linked ? { ...linked } : null;
  if (linked) { linked.name = pr.name; linked.cost = pr.piecePrice; if (consumer > 0) linked.retailPrice = consumer; }
  logAudit('تعديل منتج شركة', `${c.name}: ${pr.name}`);
  const ok = await saveToStorage();
  if (!ok) { Object.assign(pr, old); if (linked && oldLinked) Object.assign(linked, oldLinked); return; }
  closeModal('companyProductModal'); renderCompanyProductsGrid(c.id); renderAll(); toast('تم الحفظ');
}
window.saveCompanyProductEdit = saveCompanyProductEdit;

function openCompanyModal(compId = null) {
  $('compEditId').value = compId || '';
  if (compId) {
    const c = state.companies.find(x => x.id === compId); if (!c) return;
    $('companyModalTitle').textContent = 'تعديل شركة';
    $('compNameInput').value = c.name || ''; $('compPhoneInput').value = c.phone || '';
    $('compAddressInput').value = c.address || ''; $('compDistributorInput').value = c.distributorName || '';
    $('compCycleInput').value = c.cycle || '';
  } else {
    $('companyModalTitle').textContent = 'إضافة شركة';
    $('compNameInput').value = ''; $('compPhoneInput').value = '';
    $('compAddressInput').value = ''; $('compDistributorInput').value = ''; $('compCycleInput').value = '';
  }
  openModal('companyModal');
}
window.openCompanyModal = openCompanyModal;

async function saveCompany() {
  const editId = $('compEditId').value;
  const name = $('compNameInput').value.trim();
  const phone = $('compPhoneInput').value.trim() || '-';
  const address = $('compAddressInput').value.trim() || '-';
  const dist = $('compDistributorInput').value.trim() || '-';
  const cycle = $('compCycleInput').value.trim() || '-';
  if (!name) return warn('خطأ', 'أدخل اسم الشركة');
  let prev = null;
  if (editId) {
    const c = state.companies.find(x => x.id === editId); if (!c) return;
    prev = { ...c };
    Object.assign(c, { name, phone, address, distributorName: dist, cycle });
    logAudit('تعديل شركة', name);
  } else {
    state.companies.push({ id:'comp_' + Date.now(), name, phone, address, distributorName: dist, cycle, products: [] });
    logAudit('إضافة شركة', name);
  }
  const ok = await saveToStorage();
  if (!ok) {
    if (editId && prev) { const c = state.companies.find(x => x.id === editId); if (c) Object.assign(c, prev); }
    else state.companies.pop();
    return;
  }
  closeModal('companyModal'); renderCompaniesGrid();
  if (editId && state.activeCompanyId === editId) openCompanyDetailPage(editId);
  toast('تم الحفظ');
}
window.saveCompany = saveCompany;

function addProductDirectlyToCompany() {
  const compId = state.activeCompanyId;
  const c = state.companies.find(x => x.id === compId); if (!c) return;
  Swal.fire({
    title: 'إضافة منتج إلى ' + c.name,
    html: `
      <input id="swal-p-name" class="swal2-input" placeholder="اسم المنتج">
      <input id="swal-p-box-price" type="number" step="any" class="swal2-input" placeholder="سعر الطرد">
      <input id="swal-p-pieces" type="number" class="swal2-input" placeholder="عدد العلب" value="1">
      <input id="swal-p-piece-price" type="number" step="any" class="swal2-input" placeholder="سعر العلبة (شراء)">
      <input id="swal-p-consumer" type="number" step="any" class="swal2-input" placeholder="سعر التجزئة">
      <input id="swal-p-wholesale" type="number" step="any" class="swal2-input" placeholder="سعر الجملة">`,
    focusConfirm: false, showCancelButton: true, confirmButtonText: 'إضافة', cancelButtonText: 'إلغاء',
    preConfirm: () => {
      const name = $('swal-p-name').value.trim();
      const box = roundMoney(toNum($('swal-p-box-price').value));
      const pieces = Math.max(1, toNum($('swal-p-pieces').value) || 1);
      const pieceIn = roundMoney(toNum($('swal-p-piece-price').value));
      const consumer = roundMoney(toNum($('swal-p-consumer').value));
      const wholesale = roundMoney(toNum($('swal-p-wholesale').value));
      const piece = pieceIn > 0 ? pieceIn : (box > 0 ? roundMoney(box / pieces) : 0);
      if (!name) return Swal.showValidationMessage('أدخل الاسم');
      if (consumer <= 0 && wholesale <= 0) return Swal.showValidationMessage('أدخل سعر البيع');
      return { name, box, pieces, piece, consumer, wholesale };
    }
  }).then(async r => {
    if (!r.isConfirmed) return;
    const d = r.value;
    const newId = (Date.now() + 1).toString();
    const newProd = { id:newId, sku: generateUniqueSku(), barcode:'', name: d.name, category:'مواد غذائية', stock:0, cost: d.piece, retailPrice: d.consumer || d.wholesale, wholesalePrice: d.wholesale || d.consumer, lowStockThreshold:10 };
    c.products.push({ id:'cp_' + Date.now(), name:d.name, boxPrice:d.box, piecesPerBox:d.pieces, piecePrice:d.piece, consumerPrice:d.consumer, linkedProductId:newId });
    state.products.push(newProd);
    logAudit('إضافة منتج لشركة', `${d.name} → ${c.name}`);
    const ok = await saveToStorage();
    if (!ok) { c.products.pop(); state.products.pop(); return; }
    renderCompanyProductsGrid(compId); renderAll(); toast('تمت الإضافة');
  });
}
window.addProductDirectlyToCompany = addProductDirectlyToCompany;

function openCompanyPaymentModal() {
  const c = state.companies.find(x => x.id === state.activeCompanyId); if (!c) return;
  $('payCompanyAmount').value = ''; $('payCompanyNotes').value = '';
  openModal('companyPaymentModal');
}
window.openCompanyPaymentModal = openCompanyPaymentModal;

/* دفع الشركة مع تحذير إن كان أكبر من الدين */
async function recordCompanyPayment() {
  const compId = state.activeCompanyId;
  const c = state.companies.find(x => x.id === compId); if (!c) return;
  const amount = parseEnteredSyp($('payCompanyAmount').value, 0);
  const notes = $('payCompanyNotes').value.trim();
  if (amount <= 0) return warn('تنبيه', 'أدخل مبلغاً صحيحاً');

  const currentDebt = getCompanyDebt(compId);
  if (amount > currentDebt) {
    const r = await Swal.fire({
      icon: 'warning',
      title: 'المبلغ أكبر من الدين',
      html: `الدين الحالي: <b>${fmtCur(currentDebt)}</b><br>المبلغ المُدخل: <b>${fmtCur(amount)}</b><br>الفرق سيكون دفعة مقدمة.`,
      showCancelButton: true, confirmButtonColor: '#d97706', cancelButtonColor: '#64748b',
      confirmButtonText: 'متابعة', cancelButtonText: 'إلغاء'
    });
    if (!r.isConfirmed) return;
  }

  const newPay = { id:'CPAY-' + Date.now(), ts: Date.now(), date: nowStr(), companyId: compId, amount, notes };
  state.companyPayments.push(newPay);
  logAudit('تسديد شركة', `${c.name}: ${fmtCur(amount)}`);
  const ok = await saveToStorage();
  if (!ok) { state.companyPayments.pop(); return; }
  closeModal('companyPaymentModal'); openCompanyDetailPage(compId); toast('تم التسجيل');
}
window.recordCompanyPayment = recordCompanyPayment;

/* ============================================================
   المشتريات
   ============================================================ */
function generatePurchaseCode() {
  const used = new Set(state.purchases.map(p => String(p.id)));
  let code = '';
  do { code = String(Math.floor(100000 + Math.random() * 900000)); } while (used.has(code));
  return code;
}

function openPurchaseModal(preselect = null) {
  if (!state.companies.length) {
    Swal.fire({ title:'لا توجد شركات', text:'أضف شركة أولاً؟', icon:'info', showCancelButton:true, confirmButtonColor:'#0F5C4E', cancelButtonColor:'#64748b', confirmButtonText:'نعم', cancelButtonText:'إلغاء' })
      .then(r => { if (r.isConfirmed) openCompanyModal(); });
    return;
  }
  tempPurchaseItems = [];
  $('purPreviewCode').textContent = generatePurchaseCode();
  const sel = $('purCompanySelect');
  sel.innerHTML = state.companies.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  if (preselect && state.companies.some(c => c.id === preselect)) sel.value = preselect;
  else if (state.activeCompanyId && state.companies.some(c => c.id === state.activeCompanyId)) sel.value = state.activeCompanyId;
  const prodSel = $('purAddItemSelect');
  prodSel.innerHTML = `<option value="">-- اختر منتجاً --</option>` + state.products.map(p => `<option value="${esc(p.id)}">${esc(p.name)} (مخزون: ${p.stock})</option>`).join('');
  $('purTotalAmount').value = '0'; $('purPaidAmount').value = '';
  renderPurItems(); onPurchaseCompanyChange(); updatePurchaseCalc();
  openModal('purchaseModal');
}
window.openPurchaseModal = openPurchaseModal;

function onPurchaseCompanyChange() {
  const compId = $('purCompanySelect').value;
  const c = state.companies.find(x => x.id === compId);
  const infoEl = $('purCompanyDebtInfo'); if (!c || !infoEl) return;
  const debt = getCompanyDebt(compId);
  infoEl.classList.remove('hidden');
  infoEl.textContent = `الموزع: ${c.distributorName||'-'} • هاتف: ${c.phone||'-'} • الدين: ${fmtCur(debt)}`;
}
window.onPurchaseCompanyChange = onPurchaseCompanyChange;

async function quickAddCompanyForPurchase() {
  const { value: name } = await Swal.fire({ title:'إضافة شركة', input:'text', inputPlaceholder:'اسم الشركة', showCancelButton:true, confirmButtonColor:'#0F5C4E', confirmButtonText:'إضافة', cancelButtonText:'إلغاء' });
  if (!name || !name.trim()) return;
  const newComp = { id:'comp_' + Date.now(), name:name.trim(), phone:'-', address:'-', distributorName:'-', cycle:'-', products:[] };
  state.companies.push(newComp);
  logAudit('إضافة شركة سريعة', newComp.name);
  const ok = await saveToStorage();
  if (!ok) { state.companies.pop(); return; }
  openPurchaseModal(newComp.id); toast('تمت الإضافة');
}
window.quickAddCompanyForPurchase = quickAddCompanyForPurchase;

function addPurchaseItemRow() {
  const pid = $('purAddItemSelect').value; if (!pid) return;
  const prod = state.products.find(p => p.id === pid); if (!prod) return;
  if (tempPurchaseItems.some(i => i.productId === pid)) return warn('تنبيه', 'هذا المنتج مضاف مسبقاً', 'info');
  tempPurchaseItems.push({ productId: prod.id, name: prod.name, qty: 1, cost: toNum(prod.cost) || 0 });
  $('purAddItemSelect').value = '';
  renderPurItems();
}
window.addPurchaseItemRow = addPurchaseItemRow;

function removePurchaseItemRow(idx) { tempPurchaseItems.splice(idx, 1); renderPurItems(); }
window.removePurchaseItemRow = removePurchaseItemRow;

function onPurchaseItemInput(idx, field, val) {
  if (!tempPurchaseItems[idx]) return;
  if (field === 'qty') tempPurchaseItems[idx].qty = Math.max(1, toNum(val));
  if (field === 'cost') tempPurchaseItems[idx].cost = Math.max(0, toNum(val));
  updatePurchaseCalc();
}
window.onPurchaseItemInput = onPurchaseItemInput;

function renderPurItems() {
  const container = $('purItemsList'); if (!container) return;
  if (!tempPurchaseItems.length) {
    container.innerHTML = `<div class="text-center py-4 text-slate-400 text-sm font-bold">لم تتم إضافة أصناف.</div>`;
    updatePurchaseCalc(); return;
  }
  container.innerHTML = tempPurchaseItems.map((item, idx) => {
    const total = calcLineTotal(item.cost, item.qty);
    return `<div class="grid grid-cols-12 gap-2 items-center bg-slate-50 border border-slate-200 p-1.5 rounded-lg mb-1 text-center">
      <div class="col-span-6 text-right font-bold text-sm truncate px-1">${esc(item.name)} <span class="text-[10px] text-slate-400">(${fmtCur(total)})</span></div>
      <div class="col-span-2"><input type="number" min="1" step="any" value="${item.qty}" onchange="onPurchaseItemInput(${idx}, 'qty', this.value)" class="w-full text-center border rounded p-1 text-sm font-bold"></div>
      <div class="col-span-3"><input type="number" min="0" step="any" value="${item.cost}" onchange="onPurchaseItemInput(${idx}, 'cost', this.value)" class="w-full text-center border rounded p-1 text-sm font-bold"></div>
      <div class="col-span-1 flex justify-center"><button type="button" onclick="removePurchaseItemRow(${idx})" class="text-rose-500 hover:text-rose-700 w-6 h-6 flex items-center justify-center"><i class="fa-solid fa-trash"></i></button></div>
    </div>`;
  }).join('');
  updatePurchaseCalc();
}

function updatePurchaseCalc() {
  let total = 0;
  tempPurchaseItems.forEach(it => { total = roundMoney(total + calcLineTotal(it.cost, it.qty)); });
  $('purTotalAmount').value = total;
  const paidRaw = $('purPaidAmount').value.trim();
  const paid = paidRaw === '' ? total : Math.max(0, roundMoney(toNum(paidRaw)));
  const remaining = Math.max(0, roundMoney(total - paid));
  const el = $('purDebtAfterInfo'); if (!el) return;
  el.textContent = `المتبقي (يُضاف لدين الشركة): ${fmtCur(remaining)}`;
  el.className = remaining > 0
    ? 'text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 rounded-xl p-2.5'
    : 'text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl p-2.5';
}
window.updatePurchaseCalc = updatePurchaseCalc;

async function savePurchase() {
  const compId = $('purCompanySelect').value;
  const c = state.companies.find(x => x.id === compId); if (!c) return warn('خطأ', 'اختر الشركة');
  if (!tempPurchaseItems.length) return warn('خطأ', 'الفاتورة لا تحتوي أصنافاً');
  const total = roundMoney(toNum($('purTotalAmount').value));
  if (!(total > 0)) return warn('خطأ', 'الإجمالي يجب أن يكون أكبر من صفر');
  const paidRaw = $('purPaidAmount').value.trim();
  const paidEntered = paidRaw === '' ? total : Math.max(0, roundMoney(toNum(paidRaw)));
  const paidRecorded = roundMoney(Math.min(paidEntered, total));
  const remaining = Math.max(0, roundMoney(total - paidRecorded));
  const pur = {
    id: generatePurchaseCode(), ts: Date.now(), date: nowStr(),
    companyId: c.id, companyName: c.name,
    items: JSON.parse(JSON.stringify(tempPurchaseItems)),
    total, paid: paidRecorded, remaining, status: 'active'
  };
  const prevProducts = JSON.parse(JSON.stringify(state.products));
  tempPurchaseItems.forEach(it => {
    const p = state.products.find(x => x.id === it.productId);
    if (p) { p.stock = roundMoney(toNum(p.stock) + toNum(it.qty)); p.cost = roundMoney(it.cost); }
  });
  state.purchases.push(pur);
  logAudit('فاتورة شراء', `#${pur.id} من ${c.name} بمبلغ ${fmtCur(total)}`);
  const ok = await saveToStorage();
  if (!ok) { state.purchases.pop(); state.products = prevProducts; return; }
  closeModal('purchaseModal');
  renderPurchases(); renderCompaniesGrid(); renderProductsTable(); renderInventory(); renderPosProducts();
  if (state.activeCompanyId === c.id) $('compDetailDebt').textContent = fmtCur(getCompanyDebt(c.id));
  playSound('success'); toast('تم تسجيل الفاتورة');
}
window.savePurchase = savePurchase;

function renderPurchases() {
  const sel = $('purchaseCompanyFilter');
  const cur = sel ? sel.value : '';
  if (sel) sel.innerHTML = `<option value="">كل الشركات</option>` + state.companies.map(c => `<option value="${esc(c.id)}" ${c.id===cur?'selected':''}>${esc(c.name)}</option>`).join('');
  const fromVal = $('purchaseFromDate')?.value, toVal = $('purchaseToDate')?.value;
  const fromTs = fromVal ? new Date(fromVal + 'T00:00:00').getTime() : -Infinity;
  const toTs = toVal ? new Date(toVal + 'T23:59:59').getTime() : Infinity;
  const list = state.purchases.filter(p => p.status === 'active').filter(p => (!cur || p.companyId === cur) && p.ts >= fromTs && p.ts <= toTs).sort((a,b) => (b.ts||0) - (a.ts||0));
  const sumT = sumList(list, p => p.total);
  const sumP = sumList(list, p => p.paid);
  const sumR = cur ? getCompanyDebt(cur) : sumList(list, p => p.remaining);
  if ($('purchasesSummaryStrip')) {
    $('purchasesSummaryStrip').innerHTML = `
      <div class="bg-slate-50 border rounded-xl p-2"><span class="block text-xs text-slate-500">الإجمالي</span><span class="font-bold text-slate-800">${fmtCur(sumT)}</span></div>
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2"><span class="block text-xs text-emerald-700">المدفوع</span><span class="font-bold text-emerald-800">${fmtCur(sumP)}</span></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-2"><span class="block text-xs text-rose-700">${cur?'دين الشركة':'المتبقي'}</span><span class="font-bold text-rose-700">${fmtCur(sumR)}</span></div>`;
  }
  $('purchasesTableBody').innerHTML = list.map(p => `
    <tr class="hover:bg-slate-50 border-b border-slate-100">
      <td class="p-3 font-bold text-ashour">${esc(p.id)}</td>
      <td class="p-3 text-slate-500 text-xs">${esc(p.date || new Date(p.ts).toLocaleString('ar-SY'))}</td>
      <td class="p-3 font-bold text-slate-800">${esc(p.companyName||'-')}</td>
      <td class="p-3 font-bold text-slate-800">${fmtCur(p.total)}</td>
      <td class="p-3 text-emerald-700 font-bold">${fmtCur(p.paid)}</td>
      <td class="p-3 font-bold ${p.remaining>0?'text-rose-600':'text-slate-500'}">${fmtCur(p.remaining)}</td>
      <td class="p-3 text-center"><button onclick="deletePurchase('${esc(p.id)}')" class="bg-rose-100 text-rose-700 hover:bg-rose-600 hover:text-white px-2.5 py-1 rounded text-xs font-bold"><i class="fa-solid fa-trash"></i></button></td>
    </tr>`).join('') || `<tr><td colspan="7" class="p-6 text-center text-slate-400 text-sm">لا توجد فواتير شراء</td></tr>`;
}

function deletePurchase(purId) {
  Swal.fire({ title:'حذف فاتورة الشراء؟', text:'سيتم إرجاع المخزون وتحديث الدين.', icon:'warning', showCancelButton:true, confirmButtonColor:'#d33', cancelButtonColor:'#3085d6', confirmButtonText:'نعم', cancelButtonText:'إلغاء' }).then(async r => {
    if (!r.isConfirmed) return;
    const pur = state.purchases.find(p => p.id === purId); if (!pur) return;
    if (Array.isArray(pur.items)) pur.items.forEach(it => { const p = state.products.find(x => x.id === it.productId); if (p) p.stock = roundMoney(toNum(p.stock) - toNum(it.qty)); });
    const prev = pur.status;
    pur.status = 'cancelled';
    logAudit('حذف فاتورة شراء', `#${pur.id}`);
    const ok = await saveToStorage();
    if (!ok) {
      pur.status = prev;
      if (Array.isArray(pur.items)) pur.items.forEach(it => { const p = state.products.find(x => x.id === it.productId); if (p) p.stock = roundMoney(toNum(p.stock) + toNum(it.qty)); });
      return;
    }
    renderPurchases(); renderCompaniesGrid(); renderProductsTable(); renderInventory(); toast('تم الحذف');
  });
}
window.deletePurchase = deletePurchase;

/* ============================================================
   ديون الأشخاص
   ============================================================ */
function switchDebtTab(type) {
  currentDebtTab = type === 'give' ? 'give' : 'take';
  const isTake = currentDebtTab === 'take';
  $('debtTabTake').className = isTake ? 'px-5 py-2 rounded-xl text-sm font-bold bg-emerald-600 text-white' : 'px-5 py-2 rounded-xl text-sm font-bold bg-slate-100 text-slate-700 hover:bg-slate-200';
  $('debtTabGive').className = !isTake ? 'px-5 py-2 rounded-xl text-sm font-bold bg-rose-600 text-white' : 'px-5 py-2 rounded-xl text-sm font-bold bg-slate-100 text-slate-700 hover:bg-slate-200';
  $('debtSummaryTake').classList.toggle('hidden', !isTake);
  $('debtSummaryGive').classList.toggle('hidden', isTake);
  $('debtAddBtnLabel').textContent = isTake ? 'لي' : 'له';
  $('debtTableHead').className = isTake ? 'bg-emerald-700 text-white font-bold' : 'bg-rose-700 text-white font-bold';
  renderPersonDebts();
}
window.switchDebtTab = switchDebtTab;

function openPersonDebtModal() {
  $('debtPersonName').value = ''; $('debtPersonPhone').value = ''; $('debtPersonAmount').value = ''; $('debtPersonNotes').value = '';
  document.querySelectorAll('input[name="debtTypeRadio"]').forEach(r => { r.checked = r.value === currentDebtTab; });
  openModal('personDebtModal');
}
window.openPersonDebtModal = openPersonDebtModal;

async function savePersonDebt() {
  const name = $('debtPersonName').value.trim();
  const phone = $('debtPersonPhone').value.trim() || '-';
  const amount = parseEnteredSyp($('debtPersonAmount').value, 0);
  const notes = $('debtPersonNotes').value.trim() || '-';
  const checked = document.querySelector('input[name="debtTypeRadio"]:checked');
  const type = checked ? checked.value : currentDebtTab;
  if (!name) return warn('خطأ', 'أدخل اسم الشخص');
  if (!(amount > 0)) return warn('خطأ', 'أدخل مبلغاً صحيحاً');
  const item = { id:'PD-' + Date.now(), ts: Date.now(), date: nowStr(), name, phone, type, amount, notes };
  state.personDebts.push(item);
  logAudit('دين شخصي', `${type === 'take' ? 'لي' : 'له'} — ${name}: ${fmtCur(amount)}`);
  const ok = await saveToStorage();
  if (!ok) { state.personDebts.pop(); return; }
  closeModal('personDebtModal'); switchDebtTab(type); toast('تم الحفظ');
}
window.savePersonDebt = savePersonDebt;

function renderPersonDebts() {
  const takeList = state.personDebts.filter(d => d.type === 'take');
  const giveList = state.personDebts.filter(d => d.type === 'give');
  $('debtSumTake').textContent = fmtCur(sumList(takeList, d => d.amount));
  $('debtSumGive').textContent = fmtCur(sumList(giveList, d => d.amount));
  const list = (currentDebtTab === 'take' ? takeList : giveList).sort((a,b) => (b.ts||0) - (a.ts||0));
  $('personDebtsTableBody').innerHTML = list.map(d => `
    <tr class="hover:bg-slate-50 border-b border-slate-100">
      <td class="p-3 font-bold text-slate-800">${esc(d.name)}</td>
      <td class="p-3 text-slate-600">${esc(d.phone||'-')}</td>
      <td class="p-3 font-bold ${d.type === 'take' ? 'text-emerald-700' : 'text-rose-600'}">${fmtCur(d.amount)}</td>
      <td class="p-3 text-slate-600">${esc(d.notes||'-')}</td>
      <td class="p-3 text-center"><button onclick="deletePersonDebt('${esc(d.id)}')" class="bg-rose-100 text-rose-700 hover:bg-rose-600 hover:text-white px-2.5 py-1 rounded text-xs font-bold"><i class="fa-solid fa-trash"></i></button></td>
    </tr>`).join('') || `<tr><td colspan="5" class="p-6 text-center text-slate-400 text-sm">لا توجد سجلات</td></tr>`;
}

function deletePersonDebt(id) {
  Swal.fire({ title:'حذف؟', icon:'warning', showCancelButton:true, confirmButtonColor:'#d33', cancelButtonColor:'#3085d6', confirmButtonText:'نعم', cancelButtonText:'إلغاء' }).then(async r => {
    if (!r.isConfirmed) return;
    const removed = state.personDebts.find(d => d.id === id);
    state.personDebts = state.personDebts.filter(d => d.id !== id);
    logAudit('حذف دين شخصي', removed ? removed.name : id);
    const ok = await saveToStorage();
    if (!ok) { if (removed) state.personDebts.push(removed); return; }
    renderPersonDebts(); toast('تم الحذف');
  });
}
window.deletePersonDebt = deletePersonDebt;

/* ============================================================
   المبيعات
   ============================================================ */
function renderInvoicesTable() {
  const search = normalizeArabic(($('invoiceSearchInput')?.value || '').trim());
  const sf = $('invoiceStatusFilter')?.value || 'all';
  const fromVal = $('invoiceFromDate')?.value, toVal = $('invoiceToDate')?.value;
  const fromTs = fromVal ? new Date(fromVal + 'T00:00:00').getTime() : -Infinity;
  const toTs = toVal ? new Date(toVal + 'T23:59:59').getTime() : Infinity;
  const combined = [
    ...state.invoices.map(i => ({ ...i, _kind: 'invoice' })),
    ...state.directSales.map(s => ({
      id: s.id, ts: s.ts, date: s.date,
      clientId: s.clientId, clientName: s.clientName ? ('بيع سريع — ' + s.clientName) : ('بيع سريع — ' + s.name),
      paymentType: toNum(s.remaining) > 0 ? (toNum(s.paid) > 0 ? 'partial' : 'debt') : 'cash',
      total: toNum(s.total), paid: toNum(s.paid), remaining: toNum(s.remaining), profit: toNum(s.profit),
      status: 'active', _kind: 'direct'
    }))
  ].filter(item => {
    if (item.ts < fromTs || item.ts > toTs) return false;
    if (sf === 'cancelled' && item.status !== 'cancelled') return false;
    if (sf !== 'all' && sf !== 'cancelled') {
      if (item.status === 'cancelled') return false;
      if (item.paymentType !== sf) return false;
    }
    if (search && !(normalizeArabic(item.id).includes(search) || normalizeArabic(item.clientName).includes(search))) return false;
    return true;
  }).sort((a,b) => (b.ts||0) - (a.ts||0));
  const active = combined.filter(x => x.status !== 'cancelled');
  const sumS = sumList(active, x => x.total);
  const sumP = sumList(active, x => x.paid);
  const sumR = sumList(active, x => x.remaining);
  const sumPr = sumList(active, x => x.profit);
  if ($('invoicesSummaryStrip')) {
    $('invoicesSummaryStrip').innerHTML = `
      <div class="bg-slate-50 border rounded-xl p-2"><span class="block text-xs text-slate-500">المبيعات</span><span class="font-bold text-slate-800">${fmtCur(sumS)}</span></div>
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2"><span class="block text-xs text-emerald-700">المدفوع</span><span class="font-bold text-emerald-800">${fmtCur(sumP)}</span></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-2"><span class="block text-xs text-rose-700">المتبقي</span><span class="font-bold text-rose-700">${fmtCur(sumR)}</span></div>
      <div class="bg-amber-50 border border-amber-200 rounded-xl p-2"><span class="block text-xs text-amber-700">الربح</span><span class="font-bold text-amber-800">${fmtCur(sumPr)}</span></div>`;
  }
  $('invoicesTableBody').innerHTML = combined.map(item => {
    const isCancelled = item.status === 'cancelled';
    const badge = isCancelled ? `<span class="bg-rose-100 text-rose-700 px-2 py-0.5 rounded text-[11px] font-bold">ملغاة</span>` :
                  item.paymentType === 'debt' ? `<span class="bg-rose-100 text-rose-700 px-2 py-0.5 rounded text-[11px] font-bold">آجل</span>` :
                  item.paymentType === 'partial' ? `<span class="bg-amber-100 text-amber-800 px-2 py-0.5 rounded text-[11px] font-bold">جزئي</span>` :
                  `<span class="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded text-[11px] font-bold">مدفوع</span>`;
    return `<tr class="hover:bg-slate-50 border-b border-slate-100 ${isCancelled?'opacity-60 line-through':''}">
      <td class="p-3 font-bold text-ashour">${esc(item.id)}</td>
      <td class="p-3 text-slate-500 text-xs">${esc(item.date || new Date(item.ts).toLocaleString('ar-SY'))}</td>
      <td class="p-3 font-bold text-slate-800">${esc(item.clientName||'-')}</td>
      <td class="p-3 font-bold text-slate-800">${fmtCur(item.total)}</td>
      <td class="p-3 text-emerald-700">${fmtCur(item.paid)}</td>
      <td class="p-3 text-rose-600" title="المتبقي لحظة البيع — تحقق من كشف الزبون للدين الحالي">${fmtCur(item.remaining)} <span class="text-[9px] text-slate-400">*</span></td>
      <td class="p-3 text-amber-800">${fmtCur(item.profit)}</td>
      <td class="p-3">${badge}</td>
      <td class="p-3 text-center"><div class="flex justify-center gap-1">
        ${item._kind === 'invoice' ? `<button onclick="viewPastInvoice('${esc(item.id)}')" class="bg-slate-200 text-slate-800 hover:bg-ashour hover:text-white px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-eye"></i></button>` : ''}
        ${!isCancelled && item._kind === 'invoice' ? `<button onclick="cancelInvoice('${esc(item.id)}')" class="bg-rose-100 text-rose-700 hover:bg-rose-600 hover:text-white px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-ban"></i></button>` : ''}
        ${!isCancelled && item._kind === 'direct' ? `<button onclick="deleteDirectSale('${esc(item.id)}')" class="bg-rose-100 text-rose-700 hover:bg-rose-600 hover:text-white px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-trash"></i></button>` : ''}
      </div></td>
    </tr>`;
  }).join('') || `<tr><td colspan="9" class="p-6 text-center text-slate-400 text-sm">لا توجد عمليات</td></tr>`;
}

function deleteDirectSale(id) {
  Swal.fire({ title:'حذف البيع السريع؟', icon:'warning', showCancelButton:true, confirmButtonColor:'#d33', cancelButtonColor:'#3085d6', confirmButtonText:'نعم', cancelButtonText:'إلغاء' }).then(async r => {
    if (!r.isConfirmed) return;
    const removed = state.directSales.find(s => s.id === id);
    state.directSales = state.directSales.filter(s => s.id !== id);
    logAudit('حذف بيع سريع', removed ? `${removed.name} (${fmtCur(removed.total)})` : id);
    const ok = await saveToStorage();
    if (!ok) { if (removed) state.directSales.push(removed); return; }
    renderAll(); toast('تم الحذف');
  });
}
window.deleteDirectSale = deleteDirectSale;

function viewPastInvoice(invId) {
  const inv = state.invoices.find(i => i.id === invId);
  if (inv) showReceiptModal(inv);
}
window.viewPastInvoice = viewPastInvoice;

async function cancelInvoice(invId) {
  const pinOk = await promptForPin('إلغاء الفاتورة — أدخل PIN');
  if (!pinOk) return;
  const res = await Swal.fire({ title:'إلغاء الفاتورة؟', html:'سيتم إرجاع الكميات للمخزون.<br><b>إذا كانت مدفوعة</b> سيُسجَّل استرداد.', icon:'warning', showCancelButton:true, confirmButtonColor:'#d33', cancelButtonColor:'#3085d6', confirmButtonText:'نعم', cancelButtonText:'تراجع' });
  if (!res.isConfirmed) return;
  const inv = state.invoices.find(i => i.id === invId);
  if (!inv || inv.status === 'cancelled') return;
  const prevStatus = inv.status;
  const prevStock = new Map(state.products.map(p => [p.id, toNum(p.stock)]));
  if (!Array.isArray(state.refunds)) state.refunds = [];
  const prevRefundLen = state.refunds.length;
  (inv.items || []).forEach(it => {
    if (!it.isQuickOnly) { const p = state.products.find(x => x.id === it.productId); if (p) p.stock = roundMoney(toNum(p.stock) + toNum(it.qty)); }
  });
  inv.status = 'cancelled';
  if (toNum(inv.paid) > 0) {
    state.refunds.push({ id:'REF-' + Date.now(), ts: Date.now(), date: nowStr(), type:'invoice_cancel', invoiceId: inv.id, clientId: inv.clientId, amount: toNum(inv.paid) });
  }
  logAudit('إلغاء فاتورة', `فاتورة ${inv.id}${toNum(inv.paid) > 0 ? ' — استرداد ' + fmtCur(inv.paid) : ''}`);
  const ok = await saveToStorage();
  if (!ok) {
    inv.status = prevStatus;
    state.products.forEach(p => { if (prevStock.has(p.id)) p.stock = prevStock.get(p.id); });
    if (state.refunds.length > prevRefundLen) state.refunds.length = prevRefundLen;
    return;
  }
  renderAll(); toast('تم الإلغاء');
}
window.cancelInvoice = cancelInvoice;

/* ============================================================
   المصاريف
   ============================================================ */
function openExpenseModal() {
  $('expTitle').value = ''; $('expCategory').value = 'عام'; $('expAmount').value = ''; $('expNotes').value = '';
  openModal('expenseModal');
}
window.openExpenseModal = openExpenseModal;

async function saveExpense() {
  const title = $('expTitle').value.trim();
  const category = $('expCategory').value || 'عام';
  const amount = parseEnteredSyp($('expAmount').value, 0);
  const notes = $('expNotes').value.trim();
  if (!title) return warn('خطأ', 'أدخل البند');
  if (!(amount > 0)) return warn('خطأ', 'أدخل مبلغاً صحيحاً');
  const e = { id:'EXP-' + Date.now(), ts: Date.now(), date: nowStr(), title, category, amount, notes };
  state.expenses.push(e);
  logAudit('مصروف', `${title} (${category}): ${fmtCur(amount)}`);
  const ok = await saveToStorage();
  if (!ok) { state.expenses.pop(); return; }
  closeModal('expenseModal'); renderExpenses(); toast('تم الحفظ');
}
window.saveExpense = saveExpense;

function deleteExpense(id) {
  Swal.fire({ title:'حذف؟', icon:'warning', showCancelButton:true, confirmButtonColor:'#d33', cancelButtonColor:'#3085d6', confirmButtonText:'نعم', cancelButtonText:'إلغاء' }).then(async r => {
    if (!r.isConfirmed) return;
    const removed = state.expenses.find(e => e.id === id);
    state.expenses = state.expenses.filter(e => e.id !== id);
    logAudit('حذف مصروف', removed ? removed.title : id);
    const ok = await saveToStorage();
    if (!ok) { if (removed) state.expenses.push(removed); return; }
    renderExpenses(); toast('تم الحذف');
  });
}
window.deleteExpense = deleteExpense;

function renderExpenses() {
  $('expensesTableBody').innerHTML = [...state.expenses].sort((a,b) => (b.ts||0) - (a.ts||0)).map(e => `
    <tr class="hover:bg-slate-50 border-b border-slate-100">
      <td class="p-3 text-slate-500 text-xs">${esc(e.date || new Date(e.ts).toLocaleString('ar-SY'))}</td>
      <td class="p-3 font-bold text-slate-800">${esc(e.title)}</td>
      <td class="p-3"><span class="bg-purple-100 text-purple-800 px-2 py-0.5 rounded text-[11px] font-bold">${esc(e.category||'عام')}</span></td>
      <td class="p-3 text-rose-600 font-bold">${fmtCur(e.amount)}</td>
      <td class="p-3 text-slate-600 text-xs">${esc(e.notes||'-')}</td>
      <td class="p-3 text-center"><button onclick="deleteExpense('${esc(e.id)}')" class="bg-rose-100 text-rose-700 hover:bg-rose-600 hover:text-white px-2.5 py-1 rounded text-xs font-bold"><i class="fa-solid fa-trash"></i></button></td>
    </tr>`).join('') || `<tr><td colspan="6" class="p-6 text-center text-slate-400 text-sm">لا توجد مصاريف</td></tr>`;
}

/* ============================================================
   التقارير
   ============================================================ */
function setReportRange(days) {
  const to = new Date(), from = new Date();
  from.setDate(to.getDate() - days);
  $('repTo').value = to.toISOString().split('T')[0];
  $('repFrom').value = from.toISOString().split('T')[0];
  renderReports();
}
window.setReportRange = setReportRange;

function renderReports() {
  const from = $('repFrom')?.value ? new Date($('repFrom').value + 'T00:00:00').getTime() : -Infinity;
  const to = $('repTo')?.value ? new Date($('repTo').value + 'T23:59:59').getTime() : Infinity;
  const invs = state.invoices.filter(i => i.status === 'active' && i.ts >= from && i.ts <= to);
  const ds = state.directSales.filter(s => s.ts >= from && s.ts <= to);
  const exps = state.expenses.filter(e => e.ts >= from && e.ts <= to);
  const rets = state.returns.filter(r => r.ts >= from && r.ts <= to);
  const sales = sumList(invs, i => i.total) + sumList(ds, s => s.total);
  const expenses = sumList(exps, e => e.amount);
  const returnsCost = sumList(rets, r => r.profitAdjustment != null ? r.profitAdjustment : r.amount);
  const grossProfit = roundMoney(sumList(invs, i => i.profit) + sumList(ds, s => s.profit) - returnsCost);
  const netProfit = roundMoney(grossProfit - expenses);
  $('reportCards').innerHTML = `
    <div class="bg-white border rounded-xl p-3 shadow-sm"><span class="text-xs text-slate-500 block">المبيعات</span><span class="text-sm font-bold text-ashour">${fmtCur(sales)}</span></div>
    <div class="bg-white border rounded-xl p-3 shadow-sm"><span class="text-xs text-slate-500 block">المصاريف</span><span class="text-sm font-bold text-rose-600">${fmtCur(expenses)}</span></div>
    <div class="bg-white border rounded-xl p-3 shadow-sm"><span class="text-xs text-slate-500 block">إجمالي الربح</span><span class="text-sm font-bold text-amber-800">${fmtCur(grossProfit)}</span></div>
    <div class="bg-white border rounded-xl p-3 shadow-sm"><span class="text-xs text-slate-500 block">صافي الربح</span><span class="text-sm font-bold ${netProfit>=0?'text-emerald-700':'text-rose-600'}">${fmtCur(netProfit)}</span></div>`;
  const map = new Map();
  invs.forEach(i => i.items.forEach(it => map.set(it.name, roundMoney((map.get(it.name)||0) + toNum(it.qty)))));
  const sorted = [...map.entries()].sort((a,b) => b[1]-a[1]).slice(0, 8);
  $('topProductsBody').innerHTML = sorted.map(([n,q],i) => `<tr><td class="p-2.5 text-slate-500 font-bold">#${i+1}</td><td class="p-2.5 font-bold">${esc(n)}</td><td class="p-2.5 text-ashour font-bold">${fmt(q)}</td></tr>`).join('') || `<tr><td colspan="3" class="p-4 text-center text-slate-400">لا توجد بيانات</td></tr>`;
  $('auditLogBody').innerHTML = state.auditLog.slice(0, 40).map(a => `<tr><td class="p-2 text-slate-400 whitespace-nowrap">${esc(a.date)}</td><td class="p-2 font-bold text-ashour">${esc(a.type)}</td><td class="p-2">${esc(a.details)}</td></tr>`).join('');
}

function exportReportCSV() {
  const from = $('repFrom')?.value ? new Date($('repFrom').value + 'T00:00:00').getTime() : -Infinity;
  const to = $('repTo')?.value ? new Date($('repTo').value + 'T23:59:59').getTime() : Infinity;
  const rows = [['الرقم','التاريخ','الزبون','الإجمالي','المدفوع','المتبقي','الربح','الحالة']];
  state.invoices.filter(i => i.ts >= from && i.ts <= to).forEach(i => rows.push([i.id, i.date || '', i.clientName, i.total, i.paid, i.remaining, i.profit, i.status === 'cancelled' ? 'ملغاة' : 'نشطة']));
  const csv = '\uFEFF' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `تقرير_${new Date().toISOString().split('T')[0]}.csv`; a.click();
}
window.exportReportCSV = exportReportCSV;

/* ============================================================
   الإعدادات
   ============================================================ */
function loadStoreInfoToSettings() {
  if ($('setStoreName')) $('setStoreName').value = state.storeInfo.name || '';
  if ($('setStorePhone')) $('setStorePhone').value = state.storeInfo.phone || '';
  if ($('setStoreAddress')) $('setStoreAddress').value = state.storeInfo.address || '';
  if ($('setExchangeRate')) $('setExchangeRate').value = getRate();
  if ($('setPrinterWidth')) $('setPrinterWidth').value = state.printerWidth || '80';
  if ($('setTaxNumber')) $('setTaxNumber').value = state.storeInfo.taxNumber || '';
  if ($('setBranchNumber')) $('setBranchNumber').value = state.storeInfo.branchNumber || '';
  if ($('setShowTaxInInvoice')) $('setShowTaxInInvoice').checked = !!state.storeInfo.showTaxInInvoice;
}

async function saveExchangeRateSetting() {
  const r = toNum($('setExchangeRate')?.value);
  if (!(r > 0)) return warn('تنبيه', 'أدخل سعر صرف صحيحاً');
  const prev = state.exchangeRate;
  state.exchangeRate = roundMoney(r);
  logAudit('سعر الصرف', `1$ = ${fmt(state.exchangeRate)} ل.س.ج`);
  const ok = await saveToStorage();
  if (!ok) { state.exchangeRate = prev; return; }
  renderAll(); toast(`1$ = ${fmt(state.exchangeRate)} ل.س.ج`);
}
window.saveExchangeRateSetting = saveExchangeRateSetting;

function applyPrinterWidth(w) {
  const width = w == 58 ? '58mm' : '80mm';
  let tag = document.getElementById('printerWidthStyle');
  if (!tag) { tag = document.createElement('style'); tag.id = 'printerWidthStyle'; document.head.appendChild(tag); }
  tag.textContent = `@media print { #printableReceipt { max-width: ${width} !important; } #receiptModal .max-w-md { max-width: ${w == 58 ? '260px' : '380px'} !important; } }`;
}
async function savePrinterWidth() {
  const w = $('setPrinterWidth').value || '80';
  state.printerWidth = w; applyPrinterWidth(w);
  if (await saveToStorage()) toast(`عرض الورق: ${w}mm`);
}
window.savePrinterWidth = savePrinterWidth;

async function saveStoreSettings() {
  const prev = { ...state.storeInfo };
  state.storeInfo = { ...state.storeInfo, name: $('setStoreName').value.trim() || 'مركز عاشور', phone: $('setStorePhone').value.trim() || '', address: $('setStoreAddress').value.trim() || '' };
  logAudit('بيانات المتجر', state.storeInfo.name);
  const ok = await saveToStorage();
  if (!ok) { state.storeInfo = prev; return; }
  $('headerStoreName').textContent = state.storeInfo.name;
  toast('تم الحفظ');
}
window.saveStoreSettings = saveStoreSettings;

async function saveTaxSettings() {
  const prev = { ...state.storeInfo };
  state.storeInfo.taxNumber = $('setTaxNumber').value.trim();
  state.storeInfo.branchNumber = $('setBranchNumber').value.trim();
  state.storeInfo.showTaxInInvoice = $('setShowTaxInInvoice').checked;
  logAudit('إعدادات الضريبة', `ضريبي: ${state.storeInfo.taxNumber || 'معطل'} — إظهار: ${state.storeInfo.showTaxInInvoice ? 'نعم' : 'لا'}`);
  const ok = await saveToStorage();
  if (!ok) { state.storeInfo = prev; return; }
  toast('تم حفظ إعدادات الضريبة');
}
window.saveTaxSettings = saveTaxSettings;

async function changePinCode() {
  const oldP = $('oldPinInput').value.trim(), newP = $('newPinInput').value.trim();
  if (!oldP || !newP) return warn('خطأ', 'أدخل الرمز القديم والجديد');
  if (newP.length < 4 || newP.length > 6 || !/^\d+$/.test(newP)) return warn('خطأ', 'PIN من 4 إلى 6 أرقام');
  const oldH = await hashPin(oldP, state.pinSalt);
  if (oldH !== state.pinHash) return warn('خطأ', 'الرمز الحالي غير صحيح', 'error');
  const prev = { salt: state.pinSalt, hash: state.pinHash, len: state.pinLength, changed: state.pinChangedByUser };
  const newSalt = generateSalt();
  state.pinSalt = newSalt;
  state.pinHash = await hashPin(newP, newSalt);
  state.pinLength = newP.length;
  state.pinChangedByUser = true;
  logAudit('تغيير PIN', 'تم التغيير');
  const ok = await saveToStorage();
  if (!ok) { state.pinSalt = prev.salt; state.pinHash = prev.hash; state.pinLength = prev.len; state.pinChangedByUser = prev.changed; return; }
  $('oldPinInput').value = ''; $('newPinInput').value = '';
  updatePinDots();
  toast('تم تغيير PIN');
}
window.changePinCode = changePinCode;

async function resetRecordsKeepProducts() {
  const pinOk = await promptForPin('تصفير السجلات — أدخل PIN');
  if (!pinOk) return;
  await AshourDB.saveBackup(state);
  const r = await Swal.fire({ title:'تصفير السجلات والإبقاء على المنتجات؟', html:'سيتم حذف الفواتير والمرتجعات والمصاريف والمشتريات والديون، مع الإبقاء على المنتجات.<br><small class="text-emerald-600 font-bold">✓ نسخة احتياطية تلقائية</small>', icon:'warning', showCancelButton:true, confirmButtonColor:'#d33', cancelButtonColor:'#3085d6', confirmButtonText:'نعم', cancelButtonText:'إلغاء' });
  if (!r.isConfirmed) return;
  state.invoices = []; state.expenses = []; state.payments = []; state.returns = []; state.directSales = []; state.noInvoiceItems = [];
  state.purchases = []; state.companyPayments = []; state.personDebts = []; state.orders = []; state.dailyCloses = []; state.refunds = [];
  state.cart = []; state.invoiceCounter = 1000; state.heldInvoices = [];
  state.clients = [{ id:'c1', name:'زبون نقدي مباشر', type:'retail', phone:'-', address:'-', openingDebt:0, customPrices:{}, creditLimit:0 }];
  state.companies.forEach(c => { if (c.products) c.products = []; });
  logAudit('تصفير السجلات', 'تم المسح');
  await saveToStorage(); refreshStorageStatus(); renderAll();
  toast('تم التصفير');
}
window.resetRecordsKeepProducts = resetRecordsKeepProducts;

/* ============================================================
   إغلاق الصندوق
   ============================================================ */
function openDailyCloseModal() {
  const today = dayKey(Date.now());
  const tInv = state.invoices.filter(i => i.status === 'active' && dayKey(i.ts) === today);
  const tDS = state.directSales.filter(s => dayKey(s.ts) === today);
  const tExp = state.expenses.filter(e => dayKey(e.ts) === today);
  const tPay = (state.payments||[]).filter(p => dayKey(p.ts) === today);
  const tPur = state.purchases.filter(p => p.status === 'active' && dayKey(p.ts) === today);
  const tCP = (state.companyPayments||[]).filter(p => dayKey(p.ts) === today);
  const tRef = (state.refunds||[]).filter(r => dayKey(r.ts) === today);
  const cashS = sumList(tInv, i => i.paid) + sumList(tDS, s => s.paid);
  const custPay = sumList(tPay, p => p.amount);
  const totExp = sumList(tExp, e => e.amount);
  const cashPur = sumList(tPur, p => p.paid);
  const suppPay = sumList(tCP, p => p.amount);
  const invRef = sumList(tRef, r => r.amount);
  const expected = roundMoney(cashS + custPay - totExp - cashPur - suppPay - invRef);
  const credit = sumList(tInv, i => i.remaining) + sumList(tDS, s => s.remaining);
  const total = sumList(tInv, i => i.total) + sumList(tDS, s => s.total);
  $('dailyCloseDate').textContent = 'اليوم: ' + new Date().toLocaleDateString('ar-SY');
  $('dailyCloseSummary').innerHTML = `
    <div class="flex justify-between bg-slate-50 border rounded-lg p-2"><span>عدد الفواتير:</span><span class="font-bold">${fmt(tInv.length + tDS.length)}</span></div>
    <div class="flex justify-between bg-slate-50 border rounded-lg p-2"><span>إجمالي المبيعات:</span><span class="font-bold text-ashour">${fmtCur(total)}</span></div>
    <div class="flex justify-between bg-emerald-50 border border-emerald-200 rounded-lg p-2"><span>+ نقد مبيعات:</span><span class="font-bold text-emerald-700">${fmtCur(cashS)}</span></div>
    <div class="flex justify-between bg-emerald-50 border border-emerald-200 rounded-lg p-2"><span>+ تسديد زبائن:</span><span class="font-bold text-emerald-700">${fmtCur(custPay)}</span></div>
    <div class="flex justify-between bg-rose-50 border border-rose-200 rounded-lg p-2"><span>− مصاريف:</span><span class="font-bold text-rose-700">${fmtCur(totExp)}</span></div>
    <div class="flex justify-between bg-rose-50 border border-rose-200 rounded-lg p-2"><span>− مشتريات:</span><span class="font-bold text-rose-700">${fmtCur(cashPur)}</span></div>
    <div class="flex justify-between bg-rose-50 border border-rose-200 rounded-lg p-2"><span>− دفعات موردين:</span><span class="font-bold text-rose-700">${fmtCur(suppPay)}</span></div>
    <div class="flex justify-between bg-rose-50 border border-rose-200 rounded-lg p-2"><span>− استردادات:</span><span class="font-bold text-rose-700">${fmtCur(invRef)}</span></div>
    <div class="flex justify-between bg-slate-100 border rounded-lg p-2 text-xs"><span>آجل (لا يمس الصندوق):</span><span class="font-bold">${fmtCur(credit)}</span></div>
    <div class="flex justify-between bg-emerald-100 border-2 border-emerald-400 rounded-lg p-2 text-base"><span>النقدية المتوقعة:</span><span class="font-bold text-emerald-800">${fmtCur(expected)}</span></div>`;
  $('dailyCloseActualCash').value = ''; $('dailyCloseNotes').value = '';
  openModal('dailyCloseModal');
}
window.openDailyCloseModal = openDailyCloseModal;

async function saveDailyClose() {
  const today = dayKey(Date.now());
  const actual = roundMoney(toNum($('dailyCloseActualCash').value));
  const notes = $('dailyCloseNotes').value.trim();
  if (!$('dailyCloseActualCash').value) return warn('تنبيه', 'أدخل النقدية الفعلية');
  const tInv = state.invoices.filter(i => i.status === 'active' && dayKey(i.ts) === today);
  const tDS = state.directSales.filter(s => dayKey(s.ts) === today);
  const tExp = state.expenses.filter(e => dayKey(e.ts) === today);
  const tPay = (state.payments||[]).filter(p => dayKey(p.ts) === today);
  const tPur = state.purchases.filter(p => p.status === 'active' && dayKey(p.ts) === today);
  const tCP = (state.companyPayments||[]).filter(p => dayKey(p.ts) === today);
  const tRef = (state.refunds||[]).filter(r => dayKey(r.ts) === today);
  const cashS = sumList(tInv, i => i.paid) + sumList(tDS, s => s.paid);
  const custPay = sumList(tPay, p => p.amount);
  const totExp = sumList(tExp, e => e.amount);
  const cashPur = sumList(tPur, p => p.paid);
  const suppPay = sumList(tCP, p => p.amount);
  const invRef = sumList(tRef, r => r.amount);
  const expected = roundMoney(cashS + custPay - totExp - cashPur - suppPay - invRef);
  const credit = sumList(tInv, i => i.remaining) + sumList(tDS, s => s.remaining);
  const total = sumList(tInv, i => i.total) + sumList(tDS, s => s.total);
  const diff = roundMoney(actual - expected);
  const obj = { id:'CLOSE-' + Date.now(), ts: Date.now(), date: nowStr(), dayKey: today, totalSales: total, cashSales: cashS, customerPays: custPay, creditSales: credit, totalExpenses: totExp, cashPurchases: cashPur, supplierPays: suppPay, invoiceRefunds: invRef, expectedCash: expected, actualCash: actual, diff, notes };
  state.dailyCloses.push(obj);
  logAudit('إغلاق الصندوق', `متوقع ${fmtCur(expected)} — فعلي ${fmtCur(actual)} — فرق ${fmtCur(diff)}`);
  const ok = await saveToStorage();
  if (!ok) { state.dailyCloses.pop(); return; }
  closeModal('dailyCloseModal'); playSound('success');
  Swal.fire({ icon: diff === 0 ? 'success' : (Math.abs(diff) < expected * 0.05 ? 'info' : 'warning'), title:'تم الإغلاق', html:`متوقع: <b>${fmtCur(expected)}</b><br>فعلي: <b>${fmtCur(actual)}</b><br>فرق: <b class="${diff===0?'text-emerald-700':(diff>0?'text-blue-700':'text-rose-700')}">${fmtCur(diff)}</b>`, confirmButtonColor:'#0F5C4E' });
}
window.saveDailyClose = saveDailyClose;

function viewLastDailyClose() {
  if (!state.dailyCloses.length) return warn('لا يوجد', 'لا يوجد إغلاق سابق', 'info');
  const last = state.dailyCloses[state.dailyCloses.length - 1];
  Swal.fire({ icon: last.diff === 0 ? 'success' : 'info', title: 'آخر إغلاق: ' + last.date, html: `
    <div class="text-right space-y-1 text-sm font-bold">
      <div>المبيعات: <b>${fmtCur(last.totalSales)}</b></div>
      <div>نقد مبيعات: <b class="text-emerald-700">${fmtCur(last.cashSales)}</b></div>
      <div>تسديد زبائن: <b class="text-emerald-700">${fmtCur(last.customerPays||0)}</b></div>
      <div>آجل: <b class="text-rose-700">${fmtCur(last.creditSales)}</b></div>
      <div>مصاريف: <b>${fmtCur(last.totalExpenses)}</b></div>
      <div>مشتريات نقدية: <b>${fmtCur(last.cashPurchases||0)}</b></div>
      <div>دفعات موردين: <b>${fmtCur(last.supplierPays||0)}</b></div>
      <div>استردادات: <b>${fmtCur(last.invoiceRefunds||0)}</b></div>
      <div class="border-t pt-1">متوقع: <b>${fmtCur(last.expectedCash)}</b></div>
      <div>فعلي: <b>${fmtCur(last.actualCash)}</b></div>
      <div>فرق: <b class="${last.diff===0?'text-emerald-700':'text-rose-700'}">${fmtCur(last.diff)}</b></div>
      ${last.notes ? `<div>ملاحظات: ${esc(last.notes)}</div>` : ''}
    </div>`, confirmButtonColor:'#0F5C4E' });
}
window.viewLastDailyClose = viewLastDailyClose;

/* ============================================================
   🔥 الفاتورة الجديدة (رامزكو) — مُصلحة
   ============================================================ */
function showReceiptModal(inv) {
  if (!inv) { console.error('showReceiptModal: inv is null'); return; }
  state.currentReceiptInv = inv;

  $('recStoreName').textContent = state.storeInfo.name || 'مركز عاشور';
  $('recStorePhone').textContent = state.storeInfo.phone ? `هاتف: ${state.storeInfo.phone}` : '';
  $('recStoreAddress').textContent = state.storeInfo.address ? `عنوان: ${state.storeInfo.address}` : '';

  const taxBox = $('recTaxInfo');
  if (taxBox) {
    if (state.storeInfo.showTaxInInvoice && (state.storeInfo.taxNumber || state.storeInfo.branchNumber)) {
      taxBox.classList.remove('hidden');
      const tn = $('recTaxNumber'), bn = $('recBranchNumber');
      if (tn) tn.textContent = state.storeInfo.taxNumber || '-';
      if (bn) bn.textContent = state.storeInfo.branchNumber || '-';
    } else taxBox.classList.add('hidden');
  }

  $('recNum').textContent = inv.id;
  $('recDate').textContent = inv.date || new Date(inv.ts).toLocaleString('ar-SY');
  $('recClient').textContent = inv.clientName || '-';

  const payType = inv.paymentType === 'debt' ? 'آجل' : inv.paymentType === 'partial' ? 'جزئي' : 'نقدي';
  $('recPaymentType').textContent = payType;

  $('recItemsBody').innerHTML = (inv.items || []).map(it => `
    <tr>
      <td class="py-0.5">${esc(it.name)}</td>
      <td class="py-0.5 text-center">${fmt(it.qty)}</td>
      <td class="py-0.5 text-left">${fmtCur(it.price)}</td>
      <td class="py-0.5 text-left font-bold">${fmtCur(calcLineTotal(it.price, it.qty))}</td>
    </tr>`).join('');

  const prevBal = inv.clientId && inv.clientId !== 'c1' ? getBalanceBefore(inv.clientId, inv.ts) : 0;
  if ($('recPrevBalance')) $('recPrevBalance').textContent = fmtCur(prevBal);

  const subtotal = sumList(inv.items || [], it => calcLineTotal(it.price, it.qty));
  if ($('recSubtotal')) $('recSubtotal').textContent = fmtCur(subtotal);

  const discRow = $('recDiscountRow');
  if (toNum(inv.discount) > 0) {
    if (discRow) discRow.classList.remove('hidden');
    if ($('recDiscount')) $('recDiscount').textContent = fmtCur(inv.discount);
  } else if (discRow) discRow.classList.add('hidden');

  if ($('recTotal')) $('recTotal').textContent = fmtCur(inv.total);
  if ($('recPaid')) $('recPaid').textContent = fmtCur(inv.paid);
  if ($('recRemaining')) $('recRemaining').textContent = fmtCur(inv.remaining);

  const curBal = inv.clientId && inv.clientId !== 'c1' ? getClientRawBalance(inv.clientId) : 0;
  if ($('recCurrentBalance')) $('recCurrentBalance').textContent = fmtCur(curBal);

  if ($('recFooterTagline')) $('recFooterTagline').textContent = state.storeInfo.name || 'مركز عاشور';
  if ($('recTimestamp')) $('recTimestamp').textContent = new Date().toLocaleString('ar-SY');

  openModal('receiptModal');
}
window.showReceiptModal = showReceiptModal;

/* ============================================================
   A4 / PDF
   ============================================================ */
async function printA4Invoice() {
  const inv = state.currentReceiptInv;
  if (!inv) return warn('خطأ', 'لا توجد فاتورة');
  try {
    const canvas = await html2canvas($('printableReceipt'), { scale: 3, backgroundColor: '#ffffff', useCORS: true });
    const imgData = canvas.toDataURL('image/jpeg', 0.95);
    if (!window.jspdf || !window.jspdf.jsPDF) {
      window.print(); return;
    }
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF('p', 'mm', 'a4');
    const pageW = 210, pageH = 297, margin = 15;
    const imgW = pageW - margin * 2;
    const imgH = (canvas.height * imgW) / canvas.width;
    const finalH = Math.min(imgH, pageH - margin * 2 - 40);
    pdf.setFontSize(16);
    pdf.text(state.storeInfo.name || 'مركز عاشور', pageW/2, 20, { align: 'center' });
    pdf.setFontSize(10);
    pdf.text('فاتورة رقم: ' + inv.id, pageW/2, 27, { align: 'center' });
    pdf.text('التاريخ: ' + (inv.date || new Date(inv.ts).toLocaleString('ar-SY')), pageW/2, 33, { align: 'center' });
    pdf.addImage(imgData, 'JPEG', margin, 40, imgW, finalH);
    pdf.setFontSize(9);
    pdf.text('هذه الفاتورة صادرة من ' + (state.storeInfo.name || 'مركز عاشور'), pageW/2, pageH - 15, { align: 'center' });
    pdf.save(`فاتورة_${inv.id}.pdf`);
    toast('تم تحميل PDF');
  } catch (e) { console.error('PDF error:', e); warn('خطأ', 'تعذر إنشاء PDF: ' + e.message, 'error'); }
}
window.printA4Invoice = printA4Invoice;

/* ============================================================
   صورة / مشاركة / واتساب
   ============================================================ */
async function generateReceiptBlob() {
  const el = $('printableReceipt'); if (!el) return null;
  return new Promise(resolve => {
    html2canvas(el, { scale: 2.5, backgroundColor: '#ffffff', useCORS: true }).then(canvas => {
      canvas.toBlob(blob => resolve(blob), 'image/png', 1.0);
    }).catch(() => resolve(null));
  });
}
async function saveReceiptAsImage() {
  const blob = await generateReceiptBlob();
  if (!blob) return warn('خطأ', 'تعذر إنشاء الصورة', 'error');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `فاتورة_${state.currentReceiptInv?.id || 'invoice'}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('تم حفظ الصورة');
}
window.saveReceiptAsImage = saveReceiptAsImage;

async function shareReceiptImage() {
  const blob = await generateReceiptBlob();
  if (!blob) return warn('خطأ', 'تعذر إنشاء الصورة', 'error');
  const file = new File([blob], `فاتورة_${state.currentReceiptInv?.id || 'invoice'}.png`, { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'فاتورة', text: `فاتورة ${state.storeInfo.name}` }); } catch (_) {}
  } else saveReceiptAsImage();
}
window.shareReceiptImage = shareReceiptImage;

function shareReceiptWhatsApp() {
  const inv = state.currentReceiptInv; if (!inv) return;
  const items = (inv.items || []).map(i => `• ${i.name} (${i.qty}) = ${fmtCur(calcLineTotal(i.price, i.qty))}`).join('\n');
  const txt = `*${state.storeInfo.name}*\nفاتورة: *${inv.id}*\nالزبون: ${inv.clientName}\nالتاريخ: ${inv.date}\n━━━━━━━━━\n${items}\n━━━━━━━━━\nالإجمالي: *${fmtCur(inv.total)}*\nالمدفوع: ${fmtCur(inv.paid)}\nالمتبقي: ${fmtCur(inv.remaining)}`;
  window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`, '_blank');
}
window.shareReceiptWhatsApp = shareReceiptWhatsApp;

/* ============================================================
   النسخ الاحتياطي
   ============================================================ */
function exportDataBackup() {
  const obj = { ...state };
  delete obj.pinHash; delete obj.pinSalt;
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `نسخة_احتياطية_${new Date().toISOString().split('T')[0]}.json`;
  a.click();
  toast('تم التصدير');
}
window.exportDataBackup = exportDataBackup;

function triggerImportBackup() { const i = $('importBackupFile'); if (!i) return; i.value = ''; i.click(); }
window.triggerImportBackup = triggerImportBackup;

function importDataBackup(ev) {
  const file = ev.target.files?.[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = async e => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.products)) return warn('ملف غير صالح', 'تأكد من الملف', 'error');
      const pinOk = await promptForPin('استعادة — أدخل PIN');
      if (!pinOk) return;
      await AshourDB.saveBackup(state);
      const keep = { h: state.pinHash, s: state.pinSalt, l: state.pinLength, c: state.pinChangedByUser };
      state = deepMerge(defaultState(), parsed);
      state.pinHash = keep.h; state.pinSalt = keep.s; state.pinLength = keep.l; state.pinChangedByUser = keep.c;
      ['returns','directSales','noInvoiceItems','companies','payments','expenses','invoices','purchases','companyPayments','personDebts','orders','dailyCloses','refunds','syncedInvoices','heldInvoices'].forEach(k => { if (!Array.isArray(state[k])) state[k] = []; });
      await saveToStorage();
      refreshCategoryWidgets(); applyTheme(state.darkMode); applyPrinterWidth(state.printerWidth); renderAll();
      toast('تمت الاستعادة');
    } catch (_) { warn('خطأ', 'تعذر القراءة', 'error'); }
  };
  reader.readAsText(file);
}
window.importDataBackup = importDataBackup;

async function refreshStorageStatus() {
  const box = $('storageStatus'); if (!box) return;
  try {
    const info = await AshourDB.getStatus();
    const kb = Math.round((info.localStorageSize || 0) / 1024);
    const quotaMB = info.estimate && info.estimate.quota ? (info.estimate.quota / (1024*1024)).toFixed(1) : 'غير محدد';
    const pct = info.estimate ? info.estimate.percent : 0;
    box.innerHTML = `<div>IndexedDB: <span class="text-emerald-700">${esc(info.indexedDB)}</span></div><div>localStorage: <span class="text-emerald-700">${esc(info.localStorage)}</span> • ${fmt(kb)} KB</div><div>السعة: <span class="text-slate-800">${quotaMB} MB</span> (استخدام ${pct}%)</div>`;
  } catch (e) { box.innerHTML = `<div class="text-rose-600">تعذر القراءة</div>`; }
}
window.refreshStorageStatus = refreshStorageStatus;

async function testStorageCapacity() {
  toast('جارٍ الاختبار...', 'info');
  const res = await AshourDB.testCapacity();
  if (res.ok) {
    refreshStorageStatus();
    Swal.fire({ icon:'success', title:'الذاكرة سليمة', html:`تم اختبار ${res.sizeKB} KB في ${res.ms}ms<br>IndexedDB: ${res.okIDB?'✓':'✗'} • localStorage: ${res.okLS?'✓':'✗'}`, confirmButtonColor:'#0F5C4E' });
  } else {
    Swal.fire({ icon:'error', title:'فشل', html: esc(res.error || 'خطأ'), confirmButtonColor:'#d33' });
  }
}
window.testStorageCapacity = testStorageCapacity;

/* ============================================================
   Render All
   ============================================================ */
function renderAll() {
  if ($('headerStoreName')) $('headerStoreName').textContent = state.storeInfo.name;
  const label = state.displayCurrency === 'USD' ? 'USD' : 'ل.س.ج';
  if ($('currencyToggleBtn')) $('currencyToggleBtn').textContent = label;
  if ($('currencyToggleBtnDesktop')) $('currencyToggleBtnDesktop').textContent = label;
  applyTheme(state.darkMode); applyPrinterWidth(state.printerWidth);
  populatePosClients(); renderPosProducts(); renderCart();
  renderProductsTable(); renderInventory(); renderClientsGrid(); renderCompaniesGrid();
  renderInvoicesTable(); renderPurchases(); renderExpenses(); renderOrders();
  updateLowStockBadge(); updateOrdersBadge(); updateHeldInvoicesBadge();
}
window.renderAll = renderAll;

/* ============================================================
   🔥 مستمعات الكيبورد الموسّعة
   ============================================================ */
document.addEventListener('keydown', (e) => {
  const pinOverlay = $('pinOverlay');
  if (pinOverlay && !pinOverlay.classList.contains('hidden')) {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); pressPin(e.key); return; }
    if (e.key === 'Backspace') { e.preventDefault(); enteredPin = String(enteredPin || '').slice(0, -1); updatePinDots(); return; }
    if (e.key === 'Delete' || e.key === 'Escape') { e.preventDefault(); clearPin(); return; }
    if (e.key === 'Enter') { e.preventDefault(); submitPin(); return; }
    return;
  }

  const tag = (document.activeElement && document.activeElement.tagName) || '';
  const inInput = (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT');

  if (e.key === 'Escape') { const openMod = MODAL_IDS.find(id => $(id) && !$(id).classList.contains('hidden')); if (openMod) closeModal(openMod); return; }
  if (e.key === '/' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); openShortcutsHelp(); return; }

  if (e.key === 'F2') { e.preventDefault(); const i = $('quickEntryInput'); if (i) { i.focus(); i.select(); } return; }
  if (e.key === 'F4') { e.preventDefault(); if (typeof openQuickProductModal === 'function') openQuickProductModal(); return; }
  if (e.key === 'F6') { e.preventDefault(); openHeldInvoicesModal(); return; }
  if (e.key === 'F8') { e.preventDefault(); if (!$('view-pos')?.classList.contains('hidden')) fastCashPrint(); return; }
  if (e.key === 'F9') { e.preventDefault(); if (typeof openDirectSaleModal === 'function') openDirectSaleModal(); return; }
  if (e.key === 'F10') { e.preventDefault(); holdCurrentInvoice(); return; }

  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    if ($('view-pos') && !$('view-pos').classList.contains('hidden')) {
      e.preventDefault();
      if (typeof checkoutPOS === 'function') checkoutPOS();
    }
    return;
  }

  if (inInput) return;

  if ($('view-pos') && !$('view-pos').classList.contains('hidden')) {
    if (e.key === '+' || e.key === '=') { e.preventDefault(); incLastQty(); return; }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); decLastQty(); return; }
    if (e.key === 'Delete') { e.preventDefault(); deleteLastLine(); return; }
  }
});

/* ============================================================
   التخزين الدائم
   ============================================================ */
async function requestPersistentStorage() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      const granted = await navigator.storage.persist();
      if (granted) { console.log('✓ تخزين دائم'); return true; }
      const est = await navigator.storage.estimate();
      if (est && est.quota > 500 * 1024 * 1024) return true;
    }
  } catch (_) {}
  return false;
}

/* ============================================================
   التهيئة النهائية
   ============================================================ */
document.addEventListener('DOMContentLoaded', async () => {
  await loadFromStorage();
  updatePinDots();
  refreshCategoryWidgets();
  setReportRange(30);
  renderAll();
  requestPersistentStorage();
  checkMissingPrices();
  updateHeldInvoicesBadge();
  setInterval(checkMissingPrices, 30000);
});
