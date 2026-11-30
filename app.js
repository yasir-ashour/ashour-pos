/* ==========================================================================
   app.js — مركز عاشور — الجزء 1/2
   ========================================================================== */

const CURRENCY = 'ل.س.ج';
const $ = id => document.getElementById(id);

// ====== [إضافات جديدة: الحفظ التلقائي ومنع القفزات] ======
let cartSaveTimeout;
let qtyLock = {};
let isUserTyping = false;

function autoSaveCart() {
  clearTimeout(cartSaveTimeout);
  const indicator = document.getElementById('saveStatusIndicator');
  if (indicator) indicator.innerHTML = '<i class="fa-solid fa-spinner fa-spin text-blue-500"></i> <span>جارٍ الحفظ...</span>';

  cartSaveTimeout = setTimeout(async () => {
    if (window.AshourDB) {
      const res = await window.AshourDB.save(state);
      if (indicator) {
        indicator.innerHTML = res.ok
          ? '<i class="fa-solid fa-check text-emerald-500"></i> <span>محفوظ</span>'
          : '<i class="fa-solid fa-triangle-exclamation text-rose-500"></i> <span>فشل!</span>';
      }
    }
  }, 800);
}
window.autoSaveCart = autoSaveCart;

function safeRenderAll() {
  const activeTag = document.activeElement ? document.activeElement.tagName : '';
  if (isUserTyping || activeTag === 'INPUT' || activeTag === 'SELECT') {
    console.log('تم تأجيل إعادة الرسم لتجنب القفزات');
    return;
  }
  if (typeof renderAll === 'function') renderAll();
}
window.safeRenderAll = safeRenderAll;

function logStockMovement(productId, type, qtyBefore, qtyAfter, refId) {
  if (!state.stockLog) state.stockLog = [];
  state.stockLog.push({
    id: Date.now().toString(), productId, type, qtyBefore, qtyAfter,
    delta: qtyAfter - qtyBefore, refId, ts: Date.now()
  });
  if (state.stockLog.length > 1000) state.stockLog.shift();
}
window.logStockMovement = logStockMovement;
// =======================================================

/* ---------- أدوات ---------- */
function toNum(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
function roundMoney(v) { return Math.round((toNum(v) + Number.EPSILON) * 100) / 100; }
function calcLineTotal(p, q) { return roundMoney(toNum(p) * toNum(q)); }
function sumList(arr, g) { let t = 0; for (let i = 0; i < arr.length; i++) t = roundMoney(t + toNum(g(arr[i]))); return t; }
function getRate() { const r = toNum(state.exchangeRate); return r > 0 ? r : 15000; }
function sypToUsd(v) { return roundMoney(toNum(v) / getRate()); }
function usdToSyp(v) { return roundMoney(toNum(v) * getRate()); }
function fmt(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}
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
    heldInvoices: [], stockLog: [],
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
  const indicator = document.getElementById('saveStatusIndicator');
  if (indicator) indicator.innerHTML = '<i class="fa-solid fa-spinner fa-spin text-blue-500"></i> <span>جارٍ الحفظ...</span>';
  const result = await AshourDB.save(state);
  if (!result.ok) {
    if (indicator) indicator.innerHTML = '<i class="fa-solid fa-triangle-exclamation text-rose-500"></i> <span>فشل!</span>';
    Swal.fire({ icon: 'error', title: 'فشل الحفظ!', html: `تعذّر حفظ البيانات.<br><small>${esc((result.errors||[]).join(' | '))}</small>`, confirmButtonColor: '#d33' });
    return false;
  }
  if (indicator) indicator.innerHTML = '<i class="fa-solid fa-check text-emerald-500"></i> <span>محفوظ</span>';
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
  ['returns','directSales','noInvoiceItems','companies','payments','expenses','invoices','products','clients','purchases','companyPayments','personDebts','orders','dailyCloses','refunds','syncedInvoices','heldInvoices','stockLog'].forEach(k => { if (!Array.isArray(state[k])) state[k] = []; });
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
  document.querySelectorAll('.tab-view').forEach(el => {
    el.classList.remove('active');
    el.classList.add('hidden');
  });
  const v = $('view-' + tabId) || $(tabId);
  if (v) {
    v.classList.remove('hidden');
    setTimeout(() => v.classList.add('active'), 15);
  }
  document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('bg-white/20','active'));
  const btn = $('tab-' + tabId); if (btn) btn.classList.add('bg-white/20','active');
  document.querySelectorAll('.nav-btn').forEach(btnEl => btnEl.classList.remove('active', 'text-blue-600'));
  const activeNavBtn = $('btn-' + tabId);
  if (activeNavBtn) activeNavBtn.classList.add('active', 'text-blue-600');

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
  logStockMovement(id, 'manual_adjust', prev, clean, 'INV');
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
  renderCart(); autoSaveCart(); playSound('scan'); input.value = ''; input.focus();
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
  autoSaveCart();
}
window.addToCart = addToCart;

function changeQty(id, delta) {
  const now = Date.now();
  if (qtyLock[id] && now - qtyLock[id] < 250) return;
  qtyLock[id] = now;

  const item = state.cart.find(i => (i.quickId || i.productId || i.id) === id);
  if (item) {
    item.qty = roundMoney(toNum(item.qty) + toNum(delta));
    if (item.qty <= 0) {
      state.cart = state.cart.filter(i => (i.quickId || i.productId || i.id) !== id);
    }
    if (typeof renderCart === 'function') renderCart();
    if (typeof updatePaymentSummaryPreview === 'function') updatePaymentSummaryPreview();
    autoSaveCart();
  }
}
window.changeQty = changeQty;

function setCartItemQtyDirect(key, rawVal) {
  const item = state.cart.find(i => (i.quickId||i.productId) === key); if (!item) return;
  const val = roundMoney(rawVal);
  if (val <= 0) state.cart = state.cart.filter(i => (i.quickId||i.productId) !== key);
  else item.qty = val;
  renderCart();
  autoSaveCart();
}
window.setCartItemQtyDirect = setCartItemQtyDirect;
function updateCartQty(key, delta) {
  changeQty(key, delta);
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
  autoSaveCart();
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
    renderCart(); autoSaveCart(); toast('تم تعديل السعر');
  });
}
window.editCartItemPrice = editCartItemPrice;

function resetCartItemPrice(key) {
  const item = state.cart.find(i => (i.quickId||i.productId) === key); if (!item) return;
  delete item.customPrice; renderCart(); autoSaveCart(); toast('تم استرجاع السعر الأصلي');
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
    const invId = nextInvoiceNumber();

    items.forEach(it => {
      if (!it.isQuickOnly) {
        const prod = state.products.find(p => p.id === it.productId);
        if (prod) {
          const before = toNum(prod.stock);
          const after = roundMoney(before - toNum(it.qty));
          prod.stock = after;
          logStockMovement(prod.id, 'sale', before, after, invId);
        }
      }
    });

    const inv = {
      id: invId, ts: Date.now(), date: nowStr(),
      clientId: client.id, clientName: client.name, priceMode: priceModeLabel, paymentType,
      items, discount, priceDiscount, manualDiscount, total,
      paid: paidRecorded, remaining, changeGiven,
      profit: roundMoney(total - cost), status: 'active',
      exchangeRate: getRate(), exchangeRateUsd: sypToUsd(total),
      clientBalanceSnapshot: typeof getClientRawBalance === 'function' ? getClientRawBalance(client.id || 'c1') : 0
    };
    const prevInvs = [...state.invoices];
    state.invoices.push(inv);
    state.products.forEach(p => { p._localTs = Date.now(); });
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
  showReceiptModal({ id: order.id, ts: order.ts, date: order.date, clientId: client.id, clientName: client.name, priceMode: 'طلب محجوز', items, discount, total, paid: 0, remaining: total, changeGiven: 0, clientBalanceSnapshot: typeof getClientRawBalance === 'function' ? getClientRawBalance(client.id || 'c1') : 0 });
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
  renderCart(); autoSaveCart(); switchTab('pos'); toast('تم تحميل الطلب');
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

  const saleId = 'QS-' + Date.now();
  let prevStock = null;
  if (matched) {
    prevStock = toNum(matched.stock);
    const nextStock = roundMoney(prevStock - qty);
    matched.stock = nextStock;
    matched._localTs = Date.now();
    logStockMovement(matched.id, 'direct_sale', prevStock, nextStock, saleId);
  }

  const newSale = { id: saleId, ts: Date.now(), date: nowStr(), name, price, qty, total, cost, profit, matchedProductId: matched ? matched.id : null, clientId: client.id, clientName: client.name, paid: paidRecorded, remaining, exchangeRate: getRate() };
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
    if (toNum(p.stock) !== stock) logStockMovement(p.id, 'edit', toNum(p.stock), stock, 'EDIT');
    Object.assign(p, { sku, barcode, name, category, stock, cost, retailPrice: retail, wholesalePrice: wholesale, lowStockThreshold: th, _localTs: Date.now() });
    logAudit('تعديل منتج', name);
  } else {
    const newId = Date.now().toString();
    state.products.push({ id: newId, sku, barcode, name, category, stock, cost, retailPrice: retail, wholesalePrice: wholesale, lowStockThreshold: th, _localTs: Date.now() });
    if (stock !== 0) logStockMovement(newId, 'create', 0, stock, 'NEW');
    logAudit('إضافة منتج', `${name} (كود: ${sku})`);
  }
  const ok = await saveToStorage();
  if (!ok) { if (editId && prev) { const p = state.products.find(x => x.id === editId); if (p) Object.assign(p, prev); } else state.products.pop(); return; }
  closeModal('productModal');
  refreshCategoryWidgets(); renderAll(); playSound('success'); toast('تم الحفظ');
}
window.saveProduct = saveProduct;

async function deleteProduct(id) {
  const pIndex = state.products.findIndex(p => p.id === id);
  if (pIndex === -1) return;

  const confirm = await Swal.fire({
    title: 'تأكيد الحذف',
    text: 'سيتم حذف المنتج نهائياً',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#d33',
    cancelButtonColor: '#3085d6',
    confirmButtonText: 'نعم',
    cancelButtonText: 'إلغاء'
  });
  if (!confirm.isConfirmed) return;

  const deletedProduct = state.products[pIndex];
  const prevClients = JSON.parse(JSON.stringify(state.clients || []));
  const prevCart = [...(state.cart || [])];

  state.products.splice(pIndex, 1);
  state.cart = state.cart.filter(i => i.productId !== id);

  // تنظيف سعر المنتج من الزبائن
  if (state.clients) {
    state.clients.forEach(c => {
      if (c.customPrices && Object.prototype.hasOwnProperty.call(c.customPrices, id)) {
        delete c.customPrices[id];
      }
    });
  }

  logAudit('حذف منتج', deletedProduct ? deletedProduct.name : id);

  try {
    await window.AshourDB.save(state);
    if (window.FireSync && window.FireSync.currentUser && typeof window.FireSync.saveToCloud === 'function') {
      await window.FireSync.saveToCloud(state);
    }
    if (typeof renderAll === 'function') renderAll();
    Swal.fire('تم', 'تم حذف المنتج', 'success');
  } catch (e) {
    state.products.splice(pIndex, 0, deletedProduct);
    state.clients = prevClients;
    state.cart = prevCart;
    if (typeof renderAll === 'function') renderAll();
    Swal.fire('خطأ', 'فشل الحفظ، تم التراجع', 'error');
  }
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
  closeModal('quickProductModal'); playSound('add'); renderCart(true); autoSaveCart(); toast(`تمت إضافة ${qty} × ${name}`);
}
window.saveQuickProduct = saveQuickProduct;

/* ---------- استيراد CSV (محلل يحترم التنصيص والفواصل العربية) ---------- */
function triggerImportCSV() { const i = $('importCSVFile'); if (!i) return; i.value = ''; i.click(); }
window.triggerImportCSV = triggerImportCSV;

function parseCSVLine(line, sep = ',') {
  const out = []; let cur = ''; let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (inQuotes && line[i+1] === '"') { cur += '"'; i++; } else inQuotes = !inQuotes; }
    else if (c === sep && !inQuotes) { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  out.push(cur.trim()); return out;
}

async function importProductsCSV(ev) {
  const file = ev.target.files?.[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = async function(e) {
    let text = e.target.result;
    text = text.replace(/^\uFEFF/, '');
    const sep = text.split(';').length > text.split(',').length ? ';' : ',';
    const lines = text.split(/\r?\n/).filter(l => l.trim() !== '');
    try {
      if (lines.length < 2) return warn('ملف فارغ', 'لا توجد بيانات', 'error');
      const headers = parseCSVLine(lines[0], sep).map(h => h.toLowerCase());
      let added = 0, skipped = 0;
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCSVLine(lines[i], sep);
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
          lowStockThreshold: idx('lowstockthreshold') >= 0 ? Math.max(0, Math.round(toNum(cols[idx('lowstockthreshold')]))) : 10,
          _localTs: Date.now()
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
  demos.forEach((d,i) => state.products.push({ ...d, id:'demo_' + Date.now() + '_' + i, sku: generateUniqueSku(), barcode:'', _localTs: Date.now() }));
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
function deleteLastItem() {
  if (!state.cart.length) return;
  const last = state.cart[state.cart.length - 1];
  const info = getCartItemInfo(last);
  state.cart.pop();
  renderCart(); autoSaveCart(); playSound('add');
  toast(`تم حذف ${info ? info.name : 'آخر صنف'}`);
}
function quickCashCheckout() {
  if (!state.cart.length) return warn('السلة فارغة', 'أضف منتجات أولاً');
  $('posPaidAmount').value = '';
  updatePaymentSummaryPreview();
  checkoutPOS();
}
function openShortcutsHelp() { openModal('shortcutsHelpModal'); }
window.openShortcutsHelp = openShortcutsHelp;

/* ============================================================
   🔥 الإعدادات (الضريبة والفرع)
   ============================================================ */
function loadStoreInfoToSettings() {
  $('setStoreName').value = state.storeInfo?.name || '';
  $('setStorePhone').value = state.storeInfo?.phone || '';
  $('setStoreAddress').value = state.storeInfo?.address || '';
  if ($('setTaxNumber')) $('setTaxNumber').value = state.storeInfo?.taxNumber || '';
  if ($('setBranchNumber')) $('setBranchNumber').value = state.storeInfo?.branchNumber || '';
  if ($('setShowTaxInInvoice')) $('setShowTaxInInvoice').checked = !!state.storeInfo?.showTaxInInvoice;
  if ($('setExchangeRate')) $('setExchangeRate').value = getRate();
  if ($('setPrinterWidth')) $('setPrinterWidth').value = String(state.printerWidth || 80);
}

async function saveStoreSettings() {
  if (!state.storeInfo) state.storeInfo = {};
  state.storeInfo.name = $('setStoreName').value.trim() || 'مركز عاشور';
  state.storeInfo.phone = $('setStorePhone').value.trim();
  state.storeInfo.address = $('setStoreAddress').value.trim();
  await saveToStorage(); renderAll(); playSound('success'); toast('تم حفظ بيانات المتجر');
}
window.saveStoreSettings = saveStoreSettings;

async function saveTaxSettings() {
  if (!state.storeInfo) state.storeInfo = {};
  state.storeInfo.taxNumber = $('setTaxNumber')?.value.trim() || '';
  state.storeInfo.branchNumber = $('setBranchNumber')?.value.trim() || '';
  state.storeInfo.showTaxInInvoice = !!$('setShowTaxInInvoice')?.checked;
  logAudit('إعدادات الضريبة', `عرض: ${state.storeInfo.showTaxInInvoice ? 'نعم' : 'لا'} — ضريبي: ${state.storeInfo.taxNumber || '—'} — فرع: ${state.storeInfo.branchNumber || '—'}`);
  await saveToStorage();
  playSound('success');
  toast(state.storeInfo.showTaxInInvoice ? 'سيظهر الرقم الضريبي والفرع في الفاتورة' : 'تم إخفاء الرقم الضريبي والفرع');
}
window.saveTaxSettings = saveTaxSettings;

/* ============================================================
   🔥 الفاتورة
   ============================================================ */
function showReceiptModal(inv) {
  state.currentReceiptInv = inv;
  $('recStoreName').textContent = state.storeInfo?.name || 'مركز عاشور';
  $('recStorePhone').textContent = state.storeInfo?.phone ? `هاتف: ${state.storeInfo.phone}` : '';
  $('recStoreAddress').textContent = state.storeInfo?.address ? `العنوان: ${state.storeInfo.address}` : '';

  const taxBox = $('recTaxInfo');
  if (taxBox) {
    if (state.storeInfo?.showTaxInInvoice) {
      taxBox.classList.remove('hidden');
      $('recTaxNumber').textContent = state.storeInfo.taxNumber || '—';
      $('recBranchNumber').textContent = state.storeInfo.branchNumber || '—';
    } else {
      taxBox.classList.add('hidden');
    }
  }

  $('recNum').textContent = inv.id;
  $('recPaymentType').textContent = inv.remaining > 0 ? (inv.paid > 0 ? 'جزئي' : 'آجل') : 'نقد';
  $('recDate').textContent = inv.date || nowStr();
  $('recClient').textContent = inv.clientName || 'زبون نقدي مباشر';

  $('recItemsBody').innerHTML = (inv.items||[]).map(it => {
    const p = toNum(it.price), q = toNum(it.qty), lt = calcLineTotal(p, q);
    return `<tr class="border-b border-dotted border-black/30">
      <td class="py-0.5 font-bold">${esc(it.name)}</td>
      <td class="py-0.5 text-center">${fmt(q)}</td>
      <td class="py-0.5 text-left">${fmt(p)}</td>
      <td class="py-0.5 text-left font-bold">${fmt(lt)}</td>
    </tr>`;
  }).join('');

  const subtotal = sumList(inv.items||[], it => calcLineTotal(it.price, it.qty));
  const disc = toNum(inv.manualDiscount != null ? inv.manualDiscount : inv.discount);
  const net = toNum(inv.total != null ? inv.total : (subtotal - disc));
  const paid = toNum(inv.paid);
  const rem = toNum(inv.remaining != null ? inv.remaining : (net - paid));
  const client = state.clients.find(c => c.id === inv.clientId) || { id: 'c1' };
  const isCashClient = !inv.clientId || inv.clientId === 'c1';

  const prevBalance = isCashClient ? 0 : (inv.ts ? getBalanceBefore(inv.clientId, inv.ts) : getClientRawBalance(inv.clientId));
  const currentBalance = inv.clientBalanceSnapshot !== undefined
    ? inv.clientBalanceSnapshot
    : (typeof getClientRawBalance === 'function' ? getClientRawBalance(inv.clientId) : 0);

  $('recPrevBalance').textContent = `${fmt(prevBalance)} ل.س.ج`;
  $('recSubtotal').textContent = `${fmt(subtotal)} ل.س.ج`;
  if (disc > 0) { $('recDiscountRow').classList.remove('hidden'); $('recDiscount').textContent = `${fmt(disc)} ل.س.ج`; }
  else { $('recDiscountRow').classList.add('hidden'); }
  $('recTotal').textContent = `${fmt(net)} ل.س.ج`;
  $('recPaid').textContent = `${fmt(paid)} ل.س.ج`;
  $('recRemaining').textContent = `${fmt(rem)} ل.س.ج`;
  $('recCurrentBalance').textContent = `${fmt(currentBalance)} ل.س.ج`;

  $('recFooterTagline').textContent = 'البضاعة المباعة لا ترد ولا تستبدل بعد مرور 24 ساعة';
  $('recTimestamp').textContent = nowStr();

  openModal('receiptModal');
}
window.showReceiptModal = showReceiptModal;

async function generateReceiptCanvas() {
  const rec = $('printableReceipt'); if (!rec) return null;
  const old = rec.style.maxWidth;
  rec.style.maxWidth = '300px';
  const canvas = await html2canvas(rec, { backgroundColor: '#ffffff', scale: 2, useCORS: true });
  rec.style.maxWidth = old || '';
  return canvas;
}
async function saveReceiptAsImage() {
  try {
    const c = await generateReceiptCanvas(); if (!c) return;
    const a = document.createElement('a');
    a.download = `Ashour-${state.currentReceiptInv?.id || 'Receipt'}.png`;
    a.href = c.toDataURL('image/png'); a.click(); toast('تم حفظ الصورة');
  } catch (_) { warn('خطأ', 'تعذر حفظ الصورة', 'error'); }
}
async function shareReceiptImage() {
  try {
    const c = await generateReceiptCanvas(); if (!c) return;
    c.toBlob(async blob => {
      if (!blob) return;
      const f = new File([blob], `Ashour-${state.currentReceiptInv?.id || 'Receipt'}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ title: `فاتورة ${state.currentReceiptInv?.id || ''}`, files: [f] }); toast('تمت المشاركة'); }
      else { const a = document.createElement('a'); a.download = f.name; a.href = URL.createObjectURL(f); a.click(); toast('تم التنزيل'); }
    });
  } catch (_) { warn('خطأ', 'تعذر المشاركة', 'error'); }
}
function shareReceiptWhatsApp() {
  const inv = state.currentReceiptInv; if (!inv) return;
  const lines = (inv.items||[]).map(it => `• ${it.name} (${it.qty}) = ${fmt(calcLineTotal(it.price, it.qty))}`).join('\n');
  const txt = `*${state.storeInfo?.name || 'مركز عاشور'}*\nفاتورة: *${inv.id}*\nالتاريخ: ${inv.date}\nالزبون: ${inv.clientName}\n───────────\n${lines}\n───────────\nالإجمالي: *${fmt(inv.total)} ل.س.ج*\nالمدفوع: ${fmt(inv.paid)} ل.س.ج\nالمتبقي: ${fmt(inv.remaining)} ل.س.ج`;
  let phone = '';
  if (inv.clientId && inv.clientId !== 'c1') { const c = state.clients.find(x => x.id === inv.clientId); if (c && c.phone) phone = c.phone.replace(/[^0-9]/g, ''); }
  window.open(`https://wa.me/${phone ? phone : ''}?text=${encodeURIComponent(txt)}`, '_blank');
}
window.saveReceiptAsImage = saveReceiptAsImage;
window.shareReceiptImage = shareReceiptImage;
window.shareReceiptWhatsApp = shareReceiptWhatsApp;

function printA4Invoice() {
  const inv = state.currentReceiptInv; if (!inv) return;
  const storeName = state.storeInfo?.name || 'مركز عاشور';
  const rows = (inv.items||[]).map((it, i) => `<tr><td style="padding:8px;border:1px solid #cbd5e1;text-align:center">${i+1}</td><td style="padding:8px;border:1px solid #cbd5e1">${esc(it.name)}</td><td style="padding:8px;border:1px solid #cbd5e1;text-align:center">${fmt(it.qty)}</td><td style="padding:8px;border:1px solid #cbd5e1;text-align:left">${fmt(it.price)}</td><td style="padding:8px;border:1px solid #cbd5e1;text-align:left;font-weight:bold">${fmt(calcLineTotal(it.price, it.qty))}</td></tr>`).join('');
  const taxHtml = state.storeInfo?.showTaxInInvoice ? `<p>الرقم الضريبي: ${esc(state.storeInfo.taxNumber||'—')} | الفرع: ${esc(state.storeInfo.branchNumber||'—')}</p>` : '';
  const html = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>فاتورة ${esc(inv.id)}</title><style>body{font-family:sans-serif;padding:24px;color:#0f172a}.hdr{display:flex;justify-content:space-between;border-bottom:2px solid #0F5C4E;padding-bottom:12px;margin-bottom:16px}table{width:100%;border-collapse:collapse;margin-bottom:16px}th{background:#0F5C4E;color:#fff;padding:8px;border:1px solid #0F5C4E}</style></head><body><div class="hdr"><div><h1 style="margin:0;color:#0F5C4E">${esc(storeName)}</h1><p>${esc(state.storeInfo?.address||'')}</p><p>${esc(state.storeInfo?.phone||'')}</p>${taxHtml}</div><div style="text-align:left"><h2>فاتورة مبيعات</h2><p>رقم: <b>${esc(inv.id)}</b></p><p>${esc(inv.date)}</p></div></div><p><b>الزبون:</b> ${esc(inv.clientName)}</p><table><thead><tr><th>#</th><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table><div style="max-width:320px;margin-right:auto"><p>الإجمالي: <b>${fmt(inv.total)} ل.س.ج</b></p><p>المدفوع: <b>${fmt(inv.paid)} ل.س.ج</b></p><p>المتبقي: <b>${fmt(inv.remaining)} ل.س.ج</b></p></div><script>window.onload=function(){window.print()}<\/script></body></html>`;
  const w = window.open('', '_blank', 'width=800,height=900');
  if (w) { w.document.write(html); w.document.close(); }
}
window.printA4Invoice = printA4Invoice;

/* ---------- المبيعات ---------- */
function renderInvoicesTable() {
  const q = normalizeArabic(($('invoiceSearchInput')?.value || '').trim());
  const st = $('invoiceStatusFilter')?.value || 'all';
  const fromD = $('invoiceFromDate')?.value || '';
  const toD = $('invoiceToDate')?.value || '';
  const fromTs = fromD ? new Date(fromD + 'T00:00:00').getTime() : 0;
  const toTs = toD ? new Date(toD + 'T23:59:59').getTime() : Infinity;

  const list = [...state.invoices].filter(i => {
    const ts = toNum(i.ts);
    if (ts < fromTs || ts > toTs) return false;
    const isCancelled = i.status === 'cancelled';
    const rem = toNum(i.remaining), paid = toNum(i.paid);
    if (st === 'cancelled' && !isCancelled) return false;
    if (st === 'cash' && (isCancelled || rem > 0)) return false;
    if (st === 'partial' && (isCancelled || !(rem > 0 && paid > 0))) return false;
    if (st === 'debt' && (isCancelled || !(rem > 0 && paid === 0))) return false;
    if (q && !(normalizeArabic(i.id).includes(q) || normalizeArabic(i.clientName).includes(q))) return false;
    return true;
  }).sort((a, b) => toNum(b.ts) - toNum(a.ts));

  const active = list.filter(i => i.status !== 'cancelled');
  const totSales = sumList(active, i => i.total);
  const totPaid = sumList(active, i => i.paid);
  const totRem = sumList(active, i => i.remaining);
  const totProf = sumList(active, i => i.profit);
  if ($('invoicesSummaryStrip')) {
    $('invoicesSummaryStrip').innerHTML = `
      <div class="bg-slate-50 border rounded-xl p-2"><span class="block text-[11px] text-slate-500">المبيعات</span><span class="font-bold text-ashour">${fmtCur(totSales)}</span></div>
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2"><span class="block text-[11px] text-emerald-700">المحصل</span><span class="font-bold text-emerald-700">${fmtCur(totPaid)}</span></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-2"><span class="block text-[11px] text-rose-700">الآجل</span><span class="font-bold text-rose-700">${fmtCur(totRem)}</span></div>
      <div class="bg-amber-50 border border-amber-200 rounded-xl p-2"><span class="block text-[11px] text-amber-700">الربح</span><span class="font-bold text-amber-800">${fmtCur(totProf)}</span></div>`;
  }

  $('invoicesTableBody').innerHTML = list.map(i => {
    const isC = i.status === 'cancelled', rem = toNum(i.remaining), paid = toNum(i.paid);
    let badge = `<span class="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800">مدفوع</span>`;
    if (isC) badge = `<span class="px-2 py-0.5 rounded text-[11px] font-bold bg-slate-200 text-slate-600">ملغاة</span>`;
    else if (rem > 0 && paid > 0) badge = `<span class="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-800">جزئي</span>`;
    else if (rem > 0) badge = `<span class="px-2 py-0.5 rounded text-[11px] font-bold bg-rose-100 text-rose-700">آجل</span>`;
    return `<tr class="hover:bg-slate-50 border-b border-slate-100 ${isC ? 'opacity-60 line-through' : ''}">
      <td class="p-3 font-bold text-ashour">${esc(i.id)}</td>
      <td class="p-3 text-xs text-slate-600">${esc(i.date)}</td>
      <td class="p-3 font-bold text-slate-800">${esc(i.clientName)}</td>
      <td class="p-3 font-bold text-ashour">${fmtCur(i.total)}</td>
      <td class="p-3 text-emerald-700">${fmtCur(i.paid)}</td>
      <td class="p-3 ${rem>0?'text-rose-600 font-bold':'text-slate-500'}">${fmtCur(rem)}</td>
      <td class="p-3 text-amber-800">${fmtCur(i.profit)}</td>
      <td class="p-3">${badge}</td>
      <td class="p-3 text-center"><div class="flex justify-center gap-1">
        <button onclick='showReceiptModal(${JSON.stringify(i).replace(/'/g,"&#39;")})' class="bg-blue-100 text-blue-700 hover:bg-blue-600 hover:text-white px-2.5 py-1 rounded text-xs font-bold"><i class="fa-solid fa-print"></i></button>
        ${!isC ? `<button onclick="cancelInvoice('${esc(i.id)}')" class="bg-rose-100 text-rose-700 hover:bg-rose-600 hover:text-white px-2.5 py-1 rounded text-xs font-bold"><i class="fa-solid fa-ban"></i></button>` : ''}
      </div></td>
    </tr>`;
  }).join('') || `<tr><td colspan="9" class="p-6 text-center text-slate-400 text-sm">لا توجد فواتير</td></tr>`;
}

async function cancelInvoice(invId) {
  const inv = state.invoices.find(x => x.id === invId);
  if (!inv || inv.status === 'cancelled') return;
  const r = await Swal.fire({ title: `إلغاء الفاتورة ${inv.id}؟`, text: 'سيتم إعادة الكميات إلى المخزون.', icon: 'warning', showCancelButton: true, confirmButtonColor: '#d33', cancelButtonColor: '#64748b', confirmButtonText: 'نعم، إلغاء', cancelButtonText: 'تراجع' });
  if (!r.isConfirmed) return;
  if (!(await promptForPin('أدخل PIN لإلغاء الفاتورة'))) return;

  const prevStatus = inv.status;
  const prevStock = new Map(state.products.map(p => [p.id, toNum(p.stock)]));
  (inv.items||[]).forEach(it => {
    if (!it.isQuickOnly) {
      const p = state.products.find(x => x.id === it.productId);
      if (p) {
        const before = toNum(p.stock);
        const after = roundMoney(before + toNum(it.qty));
        p.stock = after;
        p._localTs = Date.now();
        logStockMovement(p.id, 'cancel_invoice', before, after, inv.id);
      }
    }
  });
  inv.status = 'cancelled';
  logAudit('إلغاء فاتورة', `فاتورة ${inv.id} — ${inv.clientName}`);
  const ok = await saveToStorage();
  if (!ok) { inv.status = prevStatus; state.products.forEach(p => { if (prevStock.has(p.id)) p.stock = prevStock.get(p.id); }); return; }
  renderAll(); playSound('success'); toast('تم إلغاء الفاتورة');
}
window.cancelInvoice = cancelInvoice;

/* ---------- المشتريات ---------- */
function generatePurchaseCode() {
  const ex = new Set(state.purchases.map(p => String(p.id||'').trim()));
  let c;
  do { c = String(Math.floor(100000 + Math.random() * 900000)); } while (ex.has(c));
  return c;
}
function getCompanyDebt(compId) {
  return roundMoney(sumList(state.purchases.filter(p => p.companyId === compId), p => p.remaining) - sumList(state.companyPayments.filter(p => p.companyId === compId), p => p.amount));
}
function populatePurchaseCompanies(selVal = '') {
  const s = $('purCompanySelect'); if (!s) return;
  s.innerHTML = `<option value="">-- اختر شركة --</option>` + state.companies.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (دين: ${fmtCur(getCompanyDebt(c.id))})</option>`).join('');
  if (selVal) s.value = selVal;
  onPurchaseCompanyChange();
}
function populatePurchaseItemOptions() {
  const s = $('purAddItemSelect'); if (!s) return;
  s.innerHTML = `<option value="">-- اختر منتجاً --</option>` + state.products.map(p => `<option value="${esc(p.id)}">${esc(p.name)} (مخزون: ${fmt(p.stock)} | شراء: ${fmtCur(p.cost)})</option>`).join('');
}
function openPurchaseModal() {
  tempPurchaseItems = [];
  $('purPreviewCode').textContent = generatePurchaseCode();
  populatePurchaseCompanies(); populatePurchaseItemOptions();
  $('purPaidAmount').value = '';
  renderPurchaseItemsList(); updatePurchaseCalc(); openModal('purchaseModal');
}
window.openPurchaseModal = openPurchaseModal;
function onPurchaseCompanyChange() {
  const cid = $('purCompanySelect')?.value;
  const info = $('purCompanyDebtInfo'); if (!info) return;
  if (!cid) { info.classList.add('hidden'); return; }
  const c = state.companies.find(x => x.id === cid);
  const d = getCompanyDebt(cid);
  info.classList.remove('hidden');
  info.innerHTML = `<span class="font-bold text-slate-800">${esc(c?.name||'')}</span> — الدين الحالي: <b class="${d>0?'text-rose-600':'text-emerald-700'}">${fmtCur(d)}</b>`;
  updatePurchaseCalc();
}
window.onPurchaseCompanyChange = onPurchaseCompanyChange;
async function quickAddCompanyForPurchase() {
  const { value: name } = await Swal.fire({ title: 'إضافة شركة سريعة', input: 'text', inputPlaceholder: 'اسم الشركة', showCancelButton: true, confirmButtonColor: '#059669', cancelButtonText: 'إلغاء' });
  if (!name || !name.trim()) return;
  const id = 'comp_' + Date.now();
  state.companies.push({ id, name: name.trim(), phone:'', address:'', distributor:'', cycle:'', products:[] });
  await saveToStorage(); populatePurchaseCompanies(id); toast('تمت إضافة الشركة');
}
window.quickAddCompanyForPurchase = quickAddCompanyForPurchase;
function addPurchaseItemRow() {
  const pid = $('purAddItemSelect')?.value; if (!pid) return warn('تنبيه', 'اختر منتجاً');
  const p = state.products.find(x => x.id === pid); if (!p) return;
  const ex = tempPurchaseItems.find(x => x.productId === pid);
  if (ex) ex.qty = roundMoney(toNum(ex.qty) + 1);
  else tempPurchaseItems.push({ productId: p.id, name: p.name, qty: 1, cost: toNum(p.cost) });
  renderPurchaseItemsList(); updatePurchaseCalc();
}
window.addPurchaseItemRow = addPurchaseItemRow;
function updateTempPurchaseRow(idx, field, val) {
  const it = tempPurchaseItems[idx]; if (!it) return;
  if (field === 'qty') it.qty = Math.max(0.01, roundMoney(val));
  if (field === 'cost') { const raw = Math.max(0, toNum(val)); it.cost = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw); }
  updatePurchaseCalc();
}
window.updateTempPurchaseRow = updateTempPurchaseRow;
function removeTempPurchaseRow(idx) { tempPurchaseItems.splice(idx, 1); renderPurchaseItemsList(); updatePurchaseCalc(); }
window.removeTempPurchaseRow = removeTempPurchaseRow;
function renderPurchaseItemsList() {
  const c = $('purItemsList'); if (!c) return;
  if (!tempPurchaseItems.length) { c.innerHTML = `<div class="text-center py-6 text-slate-400 text-xs font-bold">لم يتم إضافة أصناف</div>`; return; }
  c.innerHTML = tempPurchaseItems.map((it, i) => {
    const costDisp = state.displayCurrency === 'USD' ? sypToUsd(it.cost) : it.cost;
    return `<div class="grid grid-cols-12 gap-2 items-center text-xs font-bold">
      <div class="col-span-6 truncate text-slate-800">${esc(it.name)}</div>
      <div class="col-span-2"><input type="number" step="any" min="0.01" value="${it.qty}" onchange="updateTempPurchaseRow(${i}, 'qty', this.value)" class="w-full text-center border border-slate-300 rounded-lg py-1"></div>
      <div class="col-span-3"><input type="number" step="any" min="0" value="${costDisp}" onchange="updateTempPurchaseRow(${i}, 'cost', this.value)" class="w-full text-center border border-slate-300 rounded-lg py-1"></div>
      <div class="col-span-1 text-center"><button type="button" onclick="removeTempPurchaseRow(${i})" class="text-rose-500 hover:text-rose-700"><i class="fa-solid fa-trash"></i></button></div>
    </div>`;
  }).join('');
}
function updatePurchaseCalc() {
  const tot = sumList(tempPurchaseItems, it => calcLineTotal(it.cost, it.qty));
  if ($('purTotalAmount')) $('purTotalAmount').value = state.displayCurrency === 'USD' ? sypToUsd(tot) : tot;
  const paid = parseEnteredSyp($('purPaidAmount')?.value, 0);
  const rem = roundMoney(Math.max(0, tot - paid));
  const cid = $('purCompanySelect')?.value;
  const curDebt = cid ? getCompanyDebt(cid) : 0;
  const after = roundMoney(curDebt + rem);
  if ($('purDebtAfterInfo')) $('purDebtAfterInfo').innerHTML = `إجمالي الفاتورة: <b>${fmtCur(tot)}</b> • المدفوع: <b class="text-emerald-700">${fmtCur(paid)}</b> • المتبقي: <b class="text-rose-600">${fmtCur(rem)}</b> • دين الشركة بعد: <b class="text-rose-700">${fmtCur(after)}</b>`;
}
window.updatePurchaseCalc = updatePurchaseCalc;

async function savePurchase() {
  const cid = $('purCompanySelect')?.value;
  if (!cid) return warn('خطأ', 'اختر الشركة');
  if (!tempPurchaseItems.length) return warn('خطأ', 'أضف صنفاً واحداً على الأقل');
  const comp = state.companies.find(c => c.id === cid); if (!comp) return;
  const tot = sumList(tempPurchaseItems, it => calcLineTotal(it.cost, it.qty));
  const paid = parseEnteredSyp($('purPaidAmount')?.value, 0);
  const rem = roundMoney(Math.max(0, tot - paid));
  const code = $('purPreviewCode')?.textContent || generatePurchaseCode();

  const prevStock = new Map(state.products.map(p => [p.id, toNum(p.stock)]));
  const prevCost = new Map(state.products.map(p => [p.id, toNum(p.cost)]));

  tempPurchaseItems.forEach(it => {
    const p = state.products.find(x => x.id === it.productId);
    if (p) {
      const before = toNum(p.stock);
      const after = roundMoney(before + toNum(it.qty));
      p.stock = after;
      p.cost = toNum(it.cost);
      p._localTs = Date.now();
      logStockMovement(p.id, 'purchase', before, after, code);
    }
  });
  const pur = { id: code, ts: Date.now(), date: nowStr(), companyId: cid, companyName: comp.name, items: [...tempPurchaseItems], total: tot, paid, remaining: rem, exchangeRate: getRate() };
  state.purchases.push(pur);
  logAudit('فاتورة شراء', `فاتورة ${code} من ${comp.name} بقيمة ${fmtCur(tot)} — متبقٍ ${fmtCur(rem)}`);
  const ok = await saveToStorage();
  if (!ok) { state.purchases.pop(); state.products.forEach(p => { if (prevStock.has(p.id)) p.stock = prevStock.get(p.id); if (prevCost.has(p.id)) p.cost = prevCost.get(p.id); }); return; }
  closeModal('purchaseModal'); renderAll(); playSound('success'); toast('تم حفظ فاتورة الشراء');
}
window.savePurchase = savePurchase;

function renderPurchases() {
  const cf = $('purchaseCompanyFilter');
  if (cf) {
    const prev = cf.value;
    cf.innerHTML = `<option value="">كل الشركات</option>` + state.companies.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    cf.value = prev;
  }
  const cid = cf?.value || '';
  const fromD = $('purchaseFromDate')?.value || '';
  const toD = $('purchaseToDate')?.value || '';
  const fromTs = fromD ? new Date(fromD + 'T00:00:00').getTime() : 0;
  const toTs = toD ? new Date(toD + 'T23:59:59').getTime() : Infinity;

  const list = [...state.purchases].filter(p => {
    const ts = toNum(p.ts);
    if (ts < fromTs || ts > toTs) return false;
    if (cid && p.companyId !== cid) return false;
    return true;
  }).sort((a, b) => toNum(b.ts) - toNum(a.ts));

  const tot = sumList(list, p => p.total);
  const paid = sumList(list, p => p.paid);
  const rem = sumList(list, p => p.remaining);
  if ($('purchasesSummaryStrip')) {
    $('purchasesSummaryStrip').innerHTML = `
      <div class="bg-slate-50 border rounded-xl p-2"><span class="block text-[11px] text-slate-500">إجمالي المشتريات</span><span class="font-bold text-slate-800">${fmtCur(tot)}</span></div>
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2"><span class="block text-[11px] text-emerald-700">المدفوع</span><span class="font-bold text-emerald-700">${fmtCur(paid)}</span></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-2"><span class="block text-[11px] text-rose-700">المتبقي</span><span class="font-bold text-rose-700">${fmtCur(rem)}</span></div>`;
  }
  $('purchasesTableBody').innerHTML = list.map(p => `<tr class="hover:bg-slate-50 border-b border-slate-100">
    <td class="p-3 font-bold text-ashour">${esc(p.id)}</td>
    <td class="p-3 text-xs text-slate-600">${esc(p.date)}</td>
    <td class="p-3 font-bold text-slate-800">${esc(p.companyName)}</td>
    <td class="p-3 font-bold text-slate-800">${fmtCur(p.total)}</td>
    <td class="p-3 text-emerald-700">${fmtCur(p.paid)}</td>
    <td class="p-3 ${toNum(p.remaining)>0?'text-rose-600 font-bold':'text-slate-500'}">${fmtCur(p.remaining)}</td>
    <td class="p-3 text-center"><button onclick="viewPurchaseDetails('${esc(p.id)}')" class="bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded text-xs font-bold"><i class="fa-solid fa-eye"></i></button></td>
  </tr>`).join('') || `<tr><td colspan="7" class="p-6 text-center text-slate-400 text-sm">لا توجد فواتير شراء</td></tr>`;
}
function viewPurchaseDetails(id) {
  const p = state.purchases.find(x => x.id === id); if (!p) return;
  const rows = (p.items||[]).map(it => `<div class="flex justify-between py-1 border-b border-slate-100 text-xs font-bold"><span>${fmt(it.qty)} × ${esc(it.name)}</span><span>${fmtCur(calcLineTotal(it.cost, it.qty))}</span></div>`).join('');
  Swal.fire({ title: `فاتورة شراء #${esc(p.id)}`, html: `<div class="text-right space-y-2 text-sm"><p><b>الشركة:</b> ${esc(p.companyName)}</p><p><b>التاريخ:</b> ${esc(p.date)}</p><div class="max-h-48 overflow-y-auto my-2">${rows}</div><p><b>الإجمالي:</b> ${fmtCur(p.total)}</p><p><b>المدفوع:</b> ${fmtCur(p.paid)}</p><p><b>المتبقي:</b> <span class="text-rose-600 font-bold">${fmtCur(p.remaining)}</span></p></div>`, confirmButtonColor: '#0F5C4E' });
}
window.viewPurchaseDetails = viewPurchaseDetails;

/* ---------- الزبائن وكشف الحساب والمرتجعات ---------- */
function renderClientsGrid() {
  const q = normalizeArabic(($('clientSearch')?.value || '').trim());
  const list = state.clients.filter(c => !q || normalizeArabic(c.name).includes(q) || (c.phone||'').includes(q));
  $('clientsGrid').innerHTML = list.map(c => {
    const raw = getClientRawBalance(c.id), debt = Math.max(0, raw);
    const cCount = c.customPrices ? Object.values(c.customPrices).filter(v => toNum(v) > 0).length : 0;
    return `<div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col justify-between card-hover">
      <div>
        <div class="flex justify-between items-start gap-2">
          <div><h4 class="font-bold text-base text-slate-800">${esc(c.name)}</h4><p class="text-xs text-slate-500 font-semibold">${esc(c.phone||'-')}</p></div>
          <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${c.type==='wholesale'?'bg-amber-100 text-amber-800':'bg-emerald-100 text-emerald-800'}">${c.type==='wholesale'?'جملة':'تجزئة'}</span>
        </div>
        ${cCount > 0 ? `<div class="mt-2"><span class="text-[11px] bg-purple-100 text-purple-800 px-2 py-0.5 rounded font-bold">${cCount} سعر خاص</span></div>` : ''}
      </div>
      <div class="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
        <div><span class="text-[11px] text-slate-500 block">الرصيد</span><span class="text-sm font-bold ${raw>0?'text-rose-600':(raw<0?'text-blue-600':'text-emerald-700')}">${raw<0?`دائن ${fmtCur(Math.abs(raw))}`:fmtCur(debt)}</span></div>
        <button onclick="openClientLedger('${esc(c.id)}')" class="bg-ashour hover:bg-ashour-dark text-white px-3 py-1.5 rounded-xl text-xs font-bold"><i class="fa-solid fa-file-invoice"></i> كشف</button>
      </div>
    </div>`;
  }).join('');
}

function openClientModal(clientId = null) {
  $('clientEditId').value = clientId || '';
  if (clientId) {
    const c = state.clients.find(x => x.id === clientId); if (!c) return;
    $('clientModalTitle').textContent = 'تعديل زبون';
    $('clientNameInput').value = c.name || '';
    document.querySelectorAll('input[name="clientTypeRadio"]').forEach(r => { r.checked = (r.value === (c.type||'retail')); });
    $('clientPhoneInput').value = c.phone || ''; $('clientAddressInput').value = c.address || '';
    $('clientOpeningInput').value = state.displayCurrency === 'USD' ? sypToUsd(c.openingDebt) : toNum(c.openingDebt);
    $('clientCreditLimitInput').value = state.displayCurrency === 'USD' ? sypToUsd(c.creditLimit) : toNum(c.creditLimit);
  } else {
    $('clientModalTitle').textContent = 'إضافة زبون';
    $('clientNameInput').value = '';
    document.querySelectorAll('input[name="clientTypeRadio"]').forEach(r => { r.checked = (r.value === 'retail'); });
    $('clientPhoneInput').value = ''; $('clientAddressInput').value = '';
    $('clientOpeningInput').value = '0'; $('clientCreditLimitInput').value = '0';
  }
  openModal('clientModal');
}
window.openClientModal = openClientModal;

async function saveClient() {
  const editId = $('clientEditId').value;
  const name = $('clientNameInput').value.trim();
  if (!name) return warn('خطأ', 'أدخل اسم الزبون');
  const type = document.querySelector('input[name="clientTypeRadio"]:checked')?.value || 'retail';
  const phone = $('clientPhoneInput').value.trim();
  const address = $('clientAddressInput').value.trim();
  const opRaw = toNum($('clientOpeningInput').value);
  const openingDebt = state.displayCurrency === 'USD' ? usdToSyp(opRaw) : roundMoney(opRaw);
  const limRaw = Math.max(0, toNum($('clientCreditLimitInput').value));
  const creditLimit = state.displayCurrency === 'USD' ? usdToSyp(limRaw) : roundMoney(limRaw);

  if (editId) {
    const c = state.clients.find(x => x.id === editId); if (!c) return;
    Object.assign(c, { name, type, phone, address, openingDebt, creditLimit });
    logAudit('تعديل زبون', name);
  } else {
    state.clients.push({ id: 'c_' + Date.now(), name, type, phone, address, openingDebt, customPrices: {}, creditLimit });
    logAudit('إضافة زبون', name);
  }
  await saveToStorage(); closeModal('clientModal');
  populatePosClients(); renderClientsGrid();
  if (editId && state.currentLedgerClientId === editId) openClientLedger(editId);
  playSound('success'); toast('تم الحفظ');
}
window.saveClient = saveClient;

function openClientLedger(clientId) {
  const c = state.clients.find(x => x.id === clientId); if (!c) return;
  state.currentLedgerClientId = clientId;
  $('ledgerClientName').textContent = c.name;
  $('ledgerClientBadge').textContent = c.type === 'wholesale' ? 'جملة' : 'تجزئة';
  $('ledgerClientBadge').className = c.type === 'wholesale' ? 'text-xs font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800' : 'text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800';
  $('payDebtAmount').value = '';

  const salesTot = sumList(state.invoices.filter(i => i.clientId === clientId && i.status === 'active'), i => i.total) + sumList((state.directSales||[]).filter(s => s.clientId === clientId), s => s.total);
  const paidTot = sumList(state.payments.filter(p => p.clientId === clientId), p => p.amount) + sumList(state.invoices.filter(i => i.clientId === clientId && i.status === 'active'), i => i.paid) + sumList((state.directSales||[]).filter(s => s.clientId === clientId), s => s.paid);
  const retTot = sumList(state.returns.filter(r => r.clientId === clientId), r => r.amount);
  const raw = getClientRawBalance(clientId), debt = Math.max(0, raw), credit = raw < 0 ? Math.abs(raw) : 0;

  $('ledgerSummaryCards').innerHTML = `
    <div class="bg-slate-50 border rounded-xl p-2.5"><span class="block text-xs text-slate-500">المشتريات</span><span class="font-bold text-ashour">${fmtCur(salesTot)}</span></div>
    <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5"><span class="block text-xs text-emerald-700">المدفوع</span><span class="font-bold text-emerald-700">${fmtCur(paidTot)}</span></div>
    <div class="bg-amber-50 border border-amber-200 rounded-xl p-2.5"><span class="block text-xs text-amber-700">المرتجعات</span><span class="font-bold text-amber-800">${fmtCur(retTot)}</span></div>
    <div class="bg-rose-50 border border-rose-200 rounded-xl p-2.5"><span class="block text-xs text-rose-700">${credit > 0 ? 'رصيد دائن' : 'الدين'}</span><span class="font-bold ${credit > 0 ? 'text-blue-600' : 'text-rose-600'}">${credit > 0 ? fmtCur(credit) : fmtCur(debt)}</span></div>`;

  renderClientSpecialPrices(clientId);

  const tx = [];
  if (toNum(c.openingDebt) !== 0) {
    const od = toNum(c.openingDebt);
    tx.push({ ts: 0, date: 'افتتاحي', details: 'رصيد افتتاحي', debit: od > 0 ? od : 0, credit: od < 0 ? Math.abs(od) : 0, canDelete: false });
  }
  state.invoices.filter(i => i.clientId === clientId && i.status === 'active').forEach(i => {
    tx.push({ ts: toNum(i.ts), date: i.date, details: `فاتورة ${i.id} (${i.items.length} صنف)`, debit: toNum(i.total), credit: toNum(i.paid), canDelete: false });
  });
  (state.directSales||[]).filter(s => s.clientId === clientId).forEach(s => {
    tx.push({ ts: toNum(s.ts), date: s.date, details: `بيع سريع: ${s.qty} × ${s.name}`, debit: toNum(s.total), credit: toNum(s.paid), canDelete: false });
  });
  state.payments.filter(p => p.clientId === clientId).forEach(p => {
    tx.push({ ts: toNum(p.ts), date: p.date, details: `تسديد: ${p.notes || ''}`, debit: 0, credit: toNum(p.amount), canDelete: true, paymentId: p.id });
  });
  state.returns.filter(r => r.clientId === clientId).forEach(r => {
    tx.push({ ts: toNum(r.ts), date: r.date, details: `مرتجع: ${r.qty} × ${r.name}`, debit: 0, credit: toNum(r.amount), canDelete: false });
  });
  tx.sort((a, b) => a.ts - b.ts);

  $('ledgerTableBody').innerHTML = tx.map(t => `<tr class="border-b border-slate-100">
    <td class="p-3 text-xs text-slate-500">${esc(t.date)}</td>
    <td class="p-3 text-slate-800">${esc(t.details)}</td>
    <td class="p-3 text-rose-600 font-bold">${t.debit > 0 ? fmtCur(t.debit) : '-'}</td>
    <td class="p-3 text-emerald-700 font-bold">${t.credit > 0 ? fmtCur(t.credit) : '-'}</td>
    <td class="p-3 text-center">${t.canDelete ? `<button onclick="deletePayment('${esc(t.paymentId)}')" class="text-rose-500 hover:text-rose-700 text-xs font-bold"><i class="fa-solid fa-trash"></i></button>` : '-'}</td>
  </tr>`).join('') || `<tr><td colspan="5" class="p-6 text-center text-slate-400 text-sm">لا توجد حركات</td></tr>`;

  renderClientReturnableItems(clientId);
  renderClientReturnsHistory(clientId);
  switchLedgerSubTab('statement');
  switchTab('client-detail');
}
window.openClientLedger = openClientLedger;

function renderClientSpecialPrices(clientId) {
  const c = state.clients.find(x => x.id === clientId);
  const el = $('clientSpecialPricesList'); if (!el) return;
  const entries = Object.entries((c && c.customPrices) || {}).filter(([,v]) => toNum(v) > 0);
  if (!entries.length) { el.innerHTML = `<span class="text-slate-400">لا توجد أسعار خاصة.</span>`; return; }
  el.innerHTML = entries.map(([pid, pr]) => {
    const p = state.products.find(x => x.id === pid); if (!p) return '';
    return `<span class="bg-purple-50 text-purple-800 border border-purple-200 px-2.5 py-1 rounded-lg flex items-center gap-1.5">${esc(p.name)}: <b>${fmtCur(pr)}</b><button onclick="removeClientSpecialPrice('${esc(clientId)}','${esc(pid)}')" class="text-rose-500 hover:text-rose-700 mr-1"><i class="fa-solid fa-xmark"></i></button></span>`;
  }).join('');
}
async function removeClientSpecialPrice(cid, pid) {
  if (!(await setClientSpecialPrice(cid, pid, 0))) return;
  renderClientSpecialPrices(cid);
  if (getSelectedPosClient().id === cid) { renderPosProducts(); renderCart(); }
  toast('تم الحذف');
}
window.removeClientSpecialPrice = removeClientSpecialPrice;

function switchLedgerSubTab(sub) {
  const isS = sub === 'statement';
  $('ledgerStatementPanel').classList.toggle('hidden', !isS);
  $('ledgerReturnsPanel').classList.toggle('hidden', isS);
  $('ledgerTabStatementBtn').className = isS ? 'px-4 py-2 rounded-xl bg-ashour text-white transition' : 'px-4 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 transition';
  $('ledgerTabReturnsBtn').className = !isS ? 'px-4 py-2 rounded-xl bg-amber-600 text-white transition' : 'px-4 py-2 rounded-xl bg-amber-100 text-amber-900 hover:bg-amber-200 transition';
}
window.switchLedgerSubTab = switchLedgerSubTab;

async function recordDebtPayment() {
  const cid = state.currentLedgerClientId; if (!cid) return;
  const raw = toNum($('payDebtAmount').value);
  const amt = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  if (!(amt > 0)) return warn('خطأ', 'أدخل مبلغاً صحيحاً');
  const c = state.clients.find(x => x.id === cid); if (!c) return;
  const pid = 'pay_' + Date.now();
  state.payments.push({ id: pid, ts: Date.now(), date: nowStr(), clientId: cid, clientName: c.name, amount: amt, notes: 'تسديد' });
  logAudit('تسديد دين', `${c.name}: ${fmtCur(amt)}`);
  const ok = await saveToStorage();
  if (!ok) { state.payments.pop(); return; }
  openClientLedger(cid); renderClientsGrid(); playSound('success'); toast('تم التسديد');
}
window.recordDebtPayment = recordDebtPayment;

async function deletePayment(pid) {
  const idx = state.payments.findIndex(p => p.id === pid); if (idx === -1) return;
  const r = await Swal.fire({ title: 'حذف الدفعة؟', icon: 'warning', showCancelButton: true, confirmButtonColor: '#d33', cancelButtonColor: '#64748b', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
  if (!r.isConfirmed) return;
  if (!(await promptForPin('أدخل PIN لحذف الدفعة'))) return;
  const removed = state.payments[idx];
  state.payments.splice(idx, 1);
  logAudit('حذف دفعة', `${removed.clientName}: ${fmtCur(removed.amount)}`);
  const ok = await saveToStorage();
  if (!ok) { state.payments.splice(idx, 0, removed); return; }
  openClientLedger(removed.clientId); renderClientsGrid(); toast('تم الحذف');
}
window.deletePayment = deletePayment;

function renderClientReturnableItems(clientId) {
  const c = $('clientReturnableItemsList'); if (!c) return;
  const map = new Map();
  state.invoices.filter(i => i.clientId === clientId && i.status === 'active').forEach(inv => {
    (inv.items||[]).forEach(it => {
      if (it.isQuickOnly) return;
      const k = it.productId;
      const cur = map.get(k) || { productId: k, name: it.name, boughtQty: 0, returnedQty: 0, price: toNum(it.price), cost: toNum(it.cost) };
      cur.boughtQty = roundMoney(cur.boughtQty + toNum(it.qty));
      cur.price = toNum(it.price); cur.cost = toNum(it.cost);
      map.set(k, cur);
    });
  });
  state.returns.filter(r => r.clientId === clientId).forEach(ret => {
    const cur = map.get(ret.productId);
    if (cur) cur.returnedQty = roundMoney(cur.returnedQty + toNum(ret.qty));
  });
  const list = [...map.values()].map(x => ({ ...x, remQty: roundMoney(x.boughtQty - x.returnedQty) })).filter(x => x.remQty > 0);
  if (!list.length) { c.innerHTML = `<div class="text-center py-8 text-slate-400 text-xs font-bold">لا توجد أصناف قابلة للإرجاع</div>`; return; }
  c.innerHTML = list.map(x => `<div class="border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
    <div><div class="text-sm text-slate-800">${esc(x.name)}</div><div class="text-slate-500">متاح: <b class="text-ashour">${fmt(x.remQty)}</b> • السعر: <b>${fmtCur(x.price)}</b></div></div>
    <div class="flex items-center gap-1.5">
      <input type="number" step="any" min="0.01" max="${x.remQty}" value="1" id="retQty_${esc(x.productId)}" class="w-16 text-center border border-slate-300 rounded-lg py-1.5">
      <button onclick="processClientReturn('${esc(clientId)}','${esc(x.productId)}', ${x.remQty}, ${x.price}, ${x.cost}, '${esc(x.name)}')" class="bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-lg">إرجاع</button>
    </div>
  </div>`).join('');
}
async function processClientReturn(cid, pid, maxQty, price, cost, name) {
  const qty = roundMoney(toNum($(`retQty_${pid}`)?.value));
  if (!(qty > 0) || qty > maxQty + 1e-6) return warn('كمية غير صالحة', `الأقصى ${fmt(maxQty)}`);
  const amt = calcLineTotal(price, qty);
  const r = await Swal.fire({ title: 'تأكيد المرتجع؟', html: `إرجاع <b>${fmt(qty)} × ${esc(name)}</b> بقيمة <b>${fmtCur(amt)}</b>`, icon: 'question', showCancelButton: true, confirmButtonColor: '#d97706', cancelButtonColor: '#64748b', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
  if (!r.isConfirmed) return;
  const prod = state.products.find(p => p.id === pid);
  const prevStock = prod ? toNum(prod.stock) : null;
  const retId = 'ret_' + Date.now();
  if (prod) {
    const after = roundMoney(prevStock + qty);
    prod.stock = after;
    prod._localTs = Date.now();
    logStockMovement(prod.id, 'return', prevStock, after, retId);
  }
  const retObj = { id: retId, ts: Date.now(), date: nowStr(), clientId: cid, productId: pid, name, qty, price, amount: amt, lossProfit: roundMoney((price - cost) * qty) };
  state.returns.push(retObj);
  logAudit('مرتجع', `${qty} × ${name} بقيمة ${fmtCur(amt)}`);
  const ok = await saveToStorage();
  if (!ok) { state.returns.pop(); if (prod && prevStock !== null) prod.stock = prevStock; return; }
  openClientLedger(cid); renderAll(); playSound('success'); toast('تم تسجيل المرتجع');
}
window.processClientReturn = processClientReturn;
function renderClientReturnsHistory(clientId) {
  const c = $('clientReturnsHistoryList'); if (!c) return;
  const list = state.returns.filter(r => r.clientId === clientId);
  c.innerHTML = list.length ? list.map(r => `<div class="flex justify-between py-1 border-b border-slate-100"><span>${esc(r.date)} — ${fmt(r.qty)} × ${esc(r.name)}</span><span class="text-amber-800 font-bold">${fmtCur(r.amount)}</span></div>`).join('') : `<div class="text-slate-400 text-xs">لا يوجد مرتجعات</div>`;
}
function shareClientStatementWhatsApp() {
  const cid = state.currentLedgerClientId; if (!cid) return;
  const c = state.clients.find(x => x.id === cid); if (!c) return;
  const txt = `*${state.storeInfo?.name || 'مركز عاشور'}*\nكشف حساب: *${c.name}*\nالدين الحالي: *${fmtCur(getClientDebt(cid))}*`;
  const phone = (c.phone||'').replace(/[^0-9]/g, '');
  window.open(`https://wa.me/${phone ? phone : ''}?text=${encodeURIComponent(txt)}`, '_blank');
}
window.shareClientStatementWhatsApp = shareClientStatementWhatsApp;

/* ---------- الشركات ---------- */
function renderCompaniesGrid() {
  const q = normalizeArabic(($('companySearch')?.value || '').trim());
  const list = state.companies.filter(c => !q || normalizeArabic(c.name).includes(q) || normalizeArabic(c.distributor).includes(q));
  $('companiesGrid').innerHTML = list.map(c => {
    const debt = getCompanyDebt(c.id), pCount = (c.products||[]).length;
    return `<div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col justify-between card-hover">
      <div>
        <div class="flex justify-between items-start gap-2"><div><h4 class="font-bold text-base text-slate-800">${esc(c.name)}</h4><p class="text-xs text-slate-500 font-semibold">${esc(c.distributor||'موزع غير محدد')}</p></div><span class="text-[11px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded font-bold">${fmt(pCount)} صنف</span></div>
        ${c.cycle ? `<p class="text-xs text-slate-500 mt-2"><i class="fa-solid fa-rotate"></i> ${esc(c.cycle)}</p>` : ''}
      </div>
      <div class="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
        <div><span class="text-[11px] text-slate-500 block">الدين</span><span class="text-sm font-bold ${debt>0?'text-rose-600':'text-emerald-700'}">${fmtCur(debt)}</span></div>
        <button onclick="openCompanyDetail('${esc(c.id)}')" class="bg-ashour hover:bg-ashour-dark text-white px-3 py-1.5 rounded-xl text-xs font-bold">فتح</button>
      </div>
    </div>`;
  }).join('') || `<div class="col-span-full text-center py-10 text-slate-400 text-sm font-bold bg-white rounded-2xl border border-dashed">لا توجد شركات</div>`;
}
function openCompanyModal(compId = null) {
  $('compEditId').value = compId || '';
  if (compId) {
    const c = state.companies.find(x => x.id === compId); if (!c) return;
    $('companyModalTitle').textContent = 'تعديل شركة';
    $('compNameInput').value = c.name || ''; $('compPhoneInput').value = c.phone || '';
    $('compAddressInput').value = c.address || ''; $('compDistributorInput').value = c.distributor || ''; $('compCycleInput').value = c.cycle || '';
  } else {
    $('companyModalTitle').textContent = 'إضافة شركة';
    $('compNameInput').value = ''; $('compPhoneInput').value = ''; $('compAddressInput').value = ''; $('compDistributorInput').value = ''; $('compCycleInput').value = '';
  }
  openModal('companyModal');
}
window.openCompanyModal = openCompanyModal;
async function saveCompany() {
  const editId = $('compEditId').value, name = $('compNameInput').value.trim();
  if (!name) return warn('خطأ', 'أدخل اسم الشركة');
  const phone = $('compPhoneInput').value.trim(), address = $('compAddressInput').value.trim(), distributor = $('compDistributorInput').value.trim(), cycle = $('compCycleInput').value.trim();
  if (editId) { const c = state.companies.find(x => x.id === editId); if (!c) return; Object.assign(c, { name, phone, address, distributor, cycle }); logAudit('تعديل شركة', name); }
  else { state.companies.push({ id: 'comp_' + Date.now(), name, phone, address, distributor, cycle, products: [] }); logAudit('إضافة شركة', name); }
  await saveToStorage(); closeModal('companyModal'); renderCompaniesGrid();
  if (editId && state.activeCompanyId === editId) openCompanyDetail(editId);
  playSound('success'); toast('تم الحفظ');
}
window.saveCompany = saveCompany;
function openCompanyDetail(compId) {
  const c = state.companies.find(x => x.id === compId); if (!c) return;
  state.activeCompanyId = compId;
  $('companyDetailName').textContent = c.name;
  $('companyDetailInfo').textContent = [c.phone, c.address].filter(Boolean).join(' • ') || '-';
  $('compDetailDistributor').textContent = c.distributor || '-';
  $('compDetailCycle').textContent = c.cycle || '-';
  $('compDetailDebt').textContent = fmtCur(getCompanyDebt(compId));
  renderCompanyProducts(c); switchTab('company-detail');
}
window.openCompanyDetail = openCompanyDetail;
function renderCompanyProducts(comp) {
  const g = $('companyProductsGrid'); if (!g) return;
  const list = comp.products || [];
  if (!list.length) { g.innerHTML = `<div class="col-span-full text-center py-6 text-slate-400 text-xs font-bold">لا توجد منتجات</div>`; return; }
  g.innerHTML = list.map((p, i) => `<div class="border border-slate-200 rounded-xl p-3 space-y-2 text-xs font-bold bg-slate-50">
    <div class="flex justify-between items-start"><span class="text-sm text-slate-800">${esc(p.name)}</span><button onclick="openCompanyProductEdit(${i})" class="text-indigo-600 hover:text-indigo-800"><i class="fa-solid fa-pen"></i></button></div>
    <div class="text-slate-600">طرد: <b>${fmtCur(p.boxPrice)}</b> (${p.piecesPerBox||1} علبة)</div>
    <div class="text-slate-600">علبة: <b>${fmtCur(p.piecePrice)}</b> • مستهلك: <b class="text-emerald-700">${fmtCur(p.consumerPrice)}</b></div>
  </div>`).join('');
}
async function addProductDirectlyToCompany() {
  const comp = state.companies.find(c => c.id === state.activeCompanyId); if (!comp) return;
  const { value: name } = await Swal.fire({ title: 'إضافة منتج للشركة', input: 'text', inputPlaceholder: 'اسم المنتج', showCancelButton: true, confirmButtonColor: '#0F5C4E', cancelButtonText: 'إلغاء' });
  if (!name || !name.trim()) return;
  if (!Array.isArray(comp.products)) comp.products = [];
  comp.products.push({ name: name.trim(), boxPrice: 0, piecesPerBox: 1, piecePrice: 0, consumerPrice: 0 });
  await saveToStorage(); renderCompanyProducts(comp); toast('تمت الإضافة');
}
window.addProductDirectlyToCompany = addProductDirectlyToCompany;
function openCompanyProductEdit(idx) {
  const comp = state.companies.find(c => c.id === state.activeCompanyId); const p = comp?.products?.[idx]; if (!p) return;
  $('cpEditIdx').value = idx; $('cpNameInput').value = p.name || '';
  $('cpBoxPriceInput').value = toNum(p.boxPrice) || ''; $('cpPiecesPerBoxInput').value = p.piecesPerBox || 1;
  $('cpPiecePriceInput').value = toNum(p.piecePrice) || ''; $('cpConsumerPriceInput').value = toNum(p.consumerPrice) || '';
  openModal('companyProductModal');
}
window.openCompanyProductEdit = openCompanyProductEdit;
async function saveCompanyProductEdit() {
  const idx = parseInt($('cpEditIdx').value, 10);
  const comp = state.companies.find(c => c.id === state.activeCompanyId); const p = comp?.products?.[idx]; if (!p) return;
  p.name = $('cpNameInput').value.trim() || p.name;
  p.boxPrice = roundMoney(toNum($('cpBoxPriceInput').value));
  p.piecesPerBox = Math.max(1, parseInt($('cpPiecesPerBoxInput').value, 10) || 1);
  p.piecePrice = roundMoney(toNum($('cpPiecePriceInput').value));
  p.consumerPrice = roundMoney(toNum($('cpConsumerPriceInput').value));
  await saveToStorage(); closeModal('companyProductModal'); renderCompanyProducts(comp); toast('تم الحفظ');
}
window.saveCompanyProductEdit = saveCompanyProductEdit;
function openCompanyPaymentModal() { $('payCompanyAmount').value = ''; $('payCompanyNotes').value = ''; openModal('companyPaymentModal'); }
window.openCompanyPaymentModal = openCompanyPaymentModal;
async function recordCompanyPayment() {
  const cid = state.activeCompanyId; if (!cid) return;
  const raw = toNum($('payCompanyAmount').value);
  const amt = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  if (!(amt > 0)) return warn('خطأ', 'أدخل مبلغاً صحيحاً');
  const comp = state.companies.find(c => c.id === cid); if (!comp) return;
  const notes = $('payCompanyNotes').value.trim();
  const pid = 'cpay_' + Date.now();
  state.companyPayments.push({ id: pid, ts: Date.now(), date: nowStr(), companyId: cid, companyName: comp.name, amount: amt, notes });
  logAudit('تسديد شركة', `${comp.name}: ${fmtCur(amt)}`);
  const ok = await saveToStorage();
  if (!ok) { state.companyPayments.pop(); return; }
  closeModal('companyPaymentModal'); openCompanyDetail(cid); renderCompaniesGrid(); playSound('success'); toast('تم التسديد');
}
window.recordCompanyPayment = recordCompanyPayment;

/* ---------- ديون الأشخاص ---------- */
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
  document.querySelectorAll('input[name="debtTypeRadio"]').forEach(r => { r.checked = (r.value === currentDebtTab); });
  openModal('personDebtModal');
}
window.openPersonDebtModal = openPersonDebtModal;
async function savePersonDebt() {
  const name = $('debtPersonName').value.trim(); if (!name) return warn('خطأ', 'أدخل اسم الشخص');
  const raw = toNum($('debtPersonAmount').value);
  const amt = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  if (!(amt > 0)) return warn('خطأ', 'أدخل مبلغاً صحيحاً');
  const type = document.querySelector('input[name="debtTypeRadio"]:checked')?.value || currentDebtTab;
  const phone = $('debtPersonPhone').value.trim(), notes = $('debtPersonNotes').value.trim();
  const id = 'pd_' + Date.now();
  state.personDebts.push({ id, ts: Date.now(), date: nowStr(), name, phone, type, amount: amt, notes });
  logAudit('دين شخصي', `${type==='take'?'لي':'له'} ${name}: ${fmtCur(amt)}`);
  const ok = await saveToStorage();
  if (!ok) { state.personDebts.pop(); return; }
  closeModal('personDebtModal'); switchDebtTab(type); playSound('success'); toast('تم الحفظ');
}
window.savePersonDebt = savePersonDebt;
function renderPersonDebts() {
  const takeList = state.personDebts.filter(d => d.type === 'take');
  const giveList = state.personDebts.filter(d => d.type === 'give');
  if ($('debtSumTake')) $('debtSumTake').textContent = fmtCur(sumList(takeList, d => d.amount));
  if ($('debtSumGive')) $('debtSumGive').textContent = fmtCur(sumList(giveList, d => d.amount));
  const list = currentDebtTab === 'take' ? takeList : giveList;
  $('personDebtsTableBody').innerHTML = list.map(d => `<tr class="hover:bg-slate-50 border-b border-slate-100">
    <td class="p-3 font-bold text-slate-800">${esc(d.name)}</td>
    <td class="p-3 text-slate-500 text-xs">${esc(d.phone||'-')}</td>
    <td class="p-3 font-bold ${d.type==='take'?'text-emerald-700':'text-rose-600'}">${fmtCur(d.amount)}</td>
    <td class="p-3 text-slate-600 text-xs">${esc(d.notes||'-')}</td>
    <td class="p-3 text-center"><div class="flex justify-center gap-1">
      <button onclick="settlePersonDebt('${esc(d.id)}')" class="bg-emerald-100 text-emerald-800 hover:bg-emerald-600 hover:text-white px-2.5 py-1 rounded text-xs font-bold">تسوية</button>
      <button onclick="deletePersonDebt('${esc(d.id)}')" class="bg-rose-100 text-rose-700 hover:bg-rose-600 hover:text-white px-2.5 py-1 rounded text-xs font-bold"><i class="fa-solid fa-trash"></i></button>
    </div></td>
  </tr>`).join('') || `<tr><td colspan="5" class="p-6 text-center text-slate-400 text-sm">لا توجد ديون</td></tr>`;
}
async function settlePersonDebt(id) {
  const d = state.personDebts.find(x => x.id === id); if (!d) return;
  const { value: raw } = await Swal.fire({ title: `تسوية دين ${esc(d.name)}`, html: `المتبقي: <b>${fmtCur(d.amount)}</b>`, input: 'number', inputValue: state.displayCurrency === 'USD' ? sypToUsd(d.amount) : d.amount, inputAttributes: { step: 'any', min: '0.01' }, showCancelButton: true, confirmButtonColor: '#059669', cancelButtonText: 'إلغاء' });
  if (!raw) return;
  const paid = state.displayCurrency === 'USD' ? usdToSyp(toNum(raw)) : roundMoney(toNum(raw));
  if (!(paid > 0)) return;
  const prevAmt = d.amount;
  d.amount = roundMoney(Math.max(0, d.amount - paid));
  if (d.amount <= 0) state.personDebts = state.personDebts.filter(x => x.id !== id);
  logAudit('تسوية دين شخصي', `${d.name}: ${fmtCur(paid)}`);
  const ok = await saveToStorage();
  if (!ok) { d.amount = prevAmt; if (!state.personDebts.some(x => x.id === id)) state.personDebts.push(d); return; }
  renderPersonDebts(); toast('تمت التسوية');
}
window.settlePersonDebt = settlePersonDebt;
async function deletePersonDebt(id) {
  const idx = state.personDebts.findIndex(x => x.id === id); if (idx === -1) return;
  const r = await Swal.fire({ title: 'حذف الدين؟', icon: 'warning', showCancelButton: true, confirmButtonColor: '#d33', cancelButtonText: 'إلغاء' });
  if (!r.isConfirmed) return;
  const removed = state.personDebts[idx]; state.personDebts.splice(idx, 1);
  await saveToStorage(); renderPersonDebts(); toast('تم الحذف');
}
window.deletePersonDebt = deletePersonDebt;

/* ---------- المصاريف ---------- */
function openExpenseModal() { $('expTitle').value = ''; $('expCategory').value = 'عام'; $('expAmount').value = ''; $('expNotes').value = ''; openModal('expenseModal'); }
window.openExpenseModal = openExpenseModal;
async function saveExpense() {
  const title = $('expTitle').value.trim(), cat = $('expCategory').value || 'عام';
  const raw = toNum($('expAmount').value);
  const amt = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  const notes = $('expNotes').value.trim();
  if (!title) return warn('خطأ', 'أدخل البند');
  if (!(amt > 0)) return warn('خطأ', 'أدخل مبلغاً صحيحاً');
  const id = 'exp_' + Date.now();
  state.expenses.push({ id, ts: Date.now(), date: nowStr(), title, category: cat, amount: amt, notes });
  logAudit('مصروف', `${title} (${cat}): ${fmtCur(amt)}`);
  const ok = await saveToStorage();
  if (!ok) { state.expenses.pop(); return; }
  closeModal('expenseModal'); renderExpenses(); playSound('success'); toast('تم الحفظ');
}
window.saveExpense = saveExpense;
function renderExpenses() {
  const list = [...state.expenses].sort((a, b) => toNum(b.ts) - toNum(a.ts));
  $('expensesTableBody').innerHTML = list.map(e => `<tr class="hover:bg-slate-50 border-b border-slate-100">
    <td class="p-3 text-xs text-slate-500">${esc(e.date)}</td>
    <td class="p-3 font-bold text-slate-800">${esc(e.title)}</td>
    <td class="p-3"><span class="bg-purple-50 text-purple-800 px-2 py-0.5 rounded text-[11px] font-bold">${esc(e.category||'عام')}</span></td>
    <td class="p-3 font-bold text-rose-600">${fmtCur(e.amount)}</td>
    <td class="p-3 text-xs text-slate-500">${esc(e.notes||'-')}</td>
    <td class="p-3 text-center"><button onclick="deleteExpense('${esc(e.id)}')" class="text-rose-500 hover:text-rose-700 text-xs font-bold"><i class="fa-solid fa-trash"></i></button></td>
  </tr>`).join('') || `<tr><td colspan="6" class="p-6 text-center text-slate-400 text-sm">لا توجد مصاريف</td></tr>`;
}
async function deleteExpense(id) {
  const idx = state.expenses.findIndex(x => x.id === id); if (idx === -1) return;
  const r = await Swal.fire({ title: 'حذف المصروف؟', icon: 'warning', showCancelButton: true, confirmButtonColor: '#d33', cancelButtonText: 'إلغاء' });
  if (!r.isConfirmed) return;
  const removed = state.expenses[idx]; state.expenses.splice(idx, 1);
  await saveToStorage(); renderExpenses(); toast('تم الحذف');
}
window.deleteExpense = deleteExpense;

/* ---------- التقارير ---------- */
function setReportRange(days) {
  const to = new Date(), from = new Date();
  from.setDate(to.getDate() - days);
  const f = d => d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  if ($('repFrom')) $('repFrom').value = f(from);
  if ($('repTo')) $('repTo').value = f(to);
  renderReports();
}
window.setReportRange = setReportRange;

function renderReports() {
  const fStr = $('repFrom')?.value || '', tStr = $('repTo')?.value || '';
  const fTs = fStr ? new Date(fStr + 'T00:00:00').getTime() : 0;
  const tTs = tStr ? new Date(tStr + 'T23:59:59').getTime() : Infinity;

  const invs = state.invoices.filter(i => i.status === 'active' && toNum(i.ts) >= fTs && toNum(i.ts) <= tTs);
  const qs = (state.directSales||[]).filter(s => toNum(s.ts) >= fTs && toNum(s.ts) <= tTs);
  const exps = state.expenses.filter(e => toNum(e.ts) >= fTs && toNum(e.ts) <= tTs);
  const rets = state.returns.filter(r => toNum(r.ts) >= fTs && toNum(r.ts) <= tTs);

  const sales = sumList(invs, i => i.total) + sumList(qs, s => s.total);
  const grossProfit = sumList(invs, i => i.profit) + sumList(qs, s => s.profit != null ? s.profit : s.total);
  const expTot = sumList(exps, e => e.amount);
  const retLoss = sumList(rets, r => r.lossProfit);
  const netProfit = roundMoney(grossProfit - expTot - retLoss);

  if ($('reportCards')) {
    $('reportCards').innerHTML = `
      <div class="bg-slate-50 border rounded-xl p-2.5"><span class="block text-xs text-slate-500">المبيعات</span><span class="font-bold text-ashour">${fmtCur(sales)}</span></div>
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5"><span class="block text-xs text-emerald-700">إجمالي الربح</span><span class="font-bold text-emerald-700">${fmtCur(grossProfit)}</span></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-2.5"><span class="block text-xs text-rose-700">المصاريف</span><span class="font-bold text-rose-700">${fmtCur(expTot)}</span></div>
      <div class="bg-amber-50 border border-amber-200 rounded-xl p-2.5"><span class="block text-xs text-amber-700">صافي الربح</span><span class="font-bold ${netProfit>=0?'text-emerald-800':'text-rose-700'}">${fmtCur(netProfit)}</span></div>`;
  }

  const pMap = new Map();
  invs.forEach(inv => (inv.items||[]).forEach(it => {
    const cur = pMap.get(it.name) || { name: it.name, qty: 0, total: 0 };
    cur.qty = roundMoney(cur.qty + toNum(it.qty));
    cur.total = roundMoney(cur.total + calcLineTotal(it.price, it.qty));
    pMap.set(it.name, cur);
  }));
  const topList = [...pMap.values()].sort((a, b) => b.total - a.total).slice(0, 10);
  if ($('topProductsBody')) {
    $('topProductsBody').innerHTML = topList.map((p, i) => `<tr class="border-b border-slate-100"><td class="p-2.5 font-bold">${i+1}. ${esc(p.name)}</td><td class="p-2.5 text-slate-500">${fmt(p.qty)}</td><td class="p-2.5 font-bold text-ashour">${fmtCur(p.total)}</td></tr>`).join('') || `<tr><td colspan="3" class="p-4 text-center text-slate-400">لا توجد بيانات</td></tr>`;
  }

  if ($('auditLogBody')) {
    $('auditLogBody').innerHTML = (state.auditLog||[]).slice(0, 50).map(a => `<tr class="border-b border-slate-100"><td class="p-2 text-slate-400 whitespace-nowrap">${esc(a.date)}</td><td class="p-2 font-bold text-ashour whitespace-nowrap">${esc(a.type)}</td><td class="p-2 text-slate-700">${esc(a.details)}</td></tr>`).join('');
  }
}

function exportReportCSV() {
  const fStr = $('repFrom')?.value || '', tStr = $('repTo')?.value || '';
  const fTs = fStr ? new Date(fStr + 'T00:00:00').getTime() : 0;
  const tTs = tStr ? new Date(tStr + 'T23:59:59').getTime() : Infinity;
  const rows = [['رقم الفاتورة','التاريخ','الزبون','الإجمالي','المدفوع','المتبقي','الربح','الحالة']];
  state.invoices.filter(i => toNum(i.ts) >= fTs && toNum(i.ts) <= tTs).forEach(i => {
    rows.push([i.id, i.date, i.clientName, i.total, i.paid, i.remaining, i.profit, i.status]);
  });
  const csv = rows.map(r => r.map(c => `"${String(c||'').replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `Ashour-Report-${fStr||'all'}.csv`; a.click();
}
window.exportReportCSV = exportReportCSV;

/* ---------- إغلاق الصندوق اليومي ---------- */
function computeTodayStats() {
  const today = dayKey(Date.now());
  const invs = state.invoices.filter(i => i.status === 'active' && dayKey(i.ts) === today);
  const qs = (state.directSales||[]).filter(s => dayKey(s.ts) === today);
  const exps = state.expenses.filter(e => dayKey(e.ts) === today);
  const pays = state.payments.filter(p => dayKey(p.ts) === today);
  const sales = sumList(invs, i => i.total) + sumList(qs, s => s.total);
  const cashIn = sumList(invs, i => i.paid) + sumList(qs, s => s.paid) + sumList(pays, p => p.amount);
  const expOut = sumList(exps, e => e.amount);
  const expectedCash = roundMoney(cashIn - expOut);
  return { today, sales, cashIn, expOut, expectedCash };
}
function openDailyCloseModal() {
  const st = computeTodayStats();
  $('dailyCloseDate').textContent = `التاريخ: ${st.today}`;
  $('dailyCloseSummary').innerHTML = `
    <div class="flex justify-between p-2 bg-slate-50 rounded-lg"><span>المبيعات:</span><b>${fmtCur(st.sales)}</b></div>
    <div class="flex justify-between p-2 bg-emerald-50 rounded-lg"><span>المقبوضات:</span><b class="text-emerald-700">${fmtCur(st.cashIn)}</b></div>
    <div class="flex justify-between p-2 bg-rose-50 rounded-lg"><span>المصاريف:</span><b class="text-rose-700">${fmtCur(st.expOut)}</b></div>
    <div class="flex justify-between p-2 bg-amber-50 rounded-lg border border-amber-200"><span>النقدية المتوقعة:</span><b class="text-amber-900">${fmtCur(st.expectedCash)}</b></div>`;
  $('dailyCloseActualCash').value = ''; $('dailyCloseNotes').value = '';
  openModal('dailyCloseModal');
}
window.openDailyCloseModal = openDailyCloseModal;
async function saveDailyClose() {
  const st = computeTodayStats();
  const raw = $('dailyCloseActualCash').value.trim();
  const actual = raw === '' ? st.expectedCash : (state.displayCurrency === 'USD' ? usdToSyp(toNum(raw)) : roundMoney(toNum(raw)));
  const diff = roundMoney(actual - st.expectedCash);
  const notes = $('dailyCloseNotes').value.trim();
  state.dailyCloses.push({ id: 'cls_' + Date.now(), ts: Date.now(), date: st.today, ...st, actualCash: actual, diff, notes });
  logAudit('إغلاق صندوق', `${st.today} — متوقع ${fmtCur(st.expectedCash)} — فعلي ${fmtCur(actual)}`);
  await saveToStorage(); closeModal('dailyCloseModal'); playSound('success'); toast('تم إغلاق الصندوق');
}
window.saveDailyClose = saveDailyClose;
function viewLastDailyClose() {
  const last = state.dailyCloses[state.dailyCloses.length - 1];
  if (!last) return warn('لا يوجد', 'لم يتم تسجيل إغلاق صندوق سابق', 'info');
  Swal.fire({ title: `آخر إغلاق (${esc(last.date)})`, html: `<div class="text-right space-y-1.5 text-sm"><p><b>المبيعات:</b> ${fmtCur(last.sales)}</p><p><b>المقبوضات:</b> ${fmtCur(last.cashIn)}</p><p><b>المصاريف:</b> ${fmtCur(last.expOut)}</p><p><b>المتوقع:</b> ${fmtCur(last.expectedCash)}</p><p><b>الفعلي:</b> ${fmtCur(last.actualCash)}</p><p><b>الفرق:</b> <span class="${last.diff<0?'text-rose-600':'text-emerald-700'} font-bold">${fmtCur(last.diff)}</span></p></div>`, confirmButtonColor: '#0F5C4E' });
}
window.viewLastDailyClose = viewLastDailyClose;

/* ---------- إعدادات إضافية والنسخ الاحتياطي ---------- */
async function saveExchangeRateSetting() {
  const r = toNum($('setExchangeRate')?.value);
  if (!(r > 0)) return warn('خطأ', 'أدخل سعر صرف صحيحاً');
  state.exchangeRate = r; logAudit('سعر الصرف', `1$ = ${fmt(r)} ل.س.ج`);
  await saveToStorage(); renderAll(); playSound('success'); toast('تم حفظ سعر الصرف');
}
window.saveExchangeRateSetting = saveExchangeRateSetting;

function applyPrinterWidth(w) { const n = parseInt(w, 10) === 58 ? 58 : 80; const rec = $('printableReceipt'); if (rec) rec.style.maxWidth = n === 58 ? '220px' : '320px'; }
async function savePrinterWidth() {
  const w = parseInt($('setPrinterWidth')?.value, 10) || 80;
  state.printerWidth = w; applyPrinterWidth(w); await saveToStorage(); toast(`عرض الطباعة: ${w}mm`);
}
window.savePrinterWidth = savePrinterWidth;

async function changePinCode() {
  const oldP = $('oldPinInput').value.trim(), newP = $('newPinInput').value.trim();
  if (!oldP || !newP) return warn('خطأ', 'أدخل الرمز الحالي والجديد');
  if (!/^\d{4,6}$/.test(newP)) return warn('خطأ', 'الرمز الجديد يجب أن يكون من 4 إلى 6 أرقام');
  const h = await hashPin(oldP, state.pinSalt);
  if (h !== state.pinHash) return warn('خطأ', 'الرمز الحالي غير صحيح', 'error');
  const salt = generateSalt();
  state.pinSalt = salt; state.pinHash = await hashPin(newP, salt);
  state.pinLength = newP.length; state.pinChangedByUser = true;
  $('oldPinInput').value = ''; $('newPinInput').value = '';
  logAudit('تغيير PIN', 'تم تغيير رمز PIN بنجاح');
  await saveToStorage(); playSound('success'); toast('تم تغيير رمز PIN');
}
window.changePinCode = changePinCode;

function exportDataBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `Ashour-POS-Backup-${dayKey(Date.now())}.json`; a.click(); toast('تم تصدير النسخة الاحتياطية');
}
window.exportDataBackup = exportDataBackup;
function triggerImportBackup() { const i = $('importBackupFile'); if (!i) return; i.value = ''; i.click(); }
window.triggerImportBackup = triggerImportBackup;
async function importDataBackup(ev) {
  const f = ev.target.files?.[0]; if (!f) return;
  const r = await Swal.fire({ title: 'استعادة نسخة احتياطية؟', text: 'سيتم استبدال البيانات الحالية.', icon: 'warning', showCancelButton: true, confirmButtonColor: '#4f46e5', cancelButtonText: 'إلغاء' });
  if (!r.isConfirmed) return;
  const txt = await f.text();
  try {
    const parsed = JSON.parse(txt);
    if (!parsed || !Array.isArray(parsed.products)) return warn('ملف غير صالح', 'بنية الملف غير صحيحة', 'error');
    state = deepMerge(defaultState(), parsed);
    await AshourDB.save(state);
    location.reload();
  } catch (e) { warn('خطأ', e.message, 'error'); }
}
window.importDataBackup = importDataBackup;

async function refreshStorageStatus() {
  const el = $('storageStatus'); if (!el || !window.AshourDB?.getStorageInfo) return;
  const info = await AshourDB.getStorageInfo();
  el.innerHTML = `<div>النوع: <b class="text-ashour">${esc(info.type)}</b></div><div>البيانات المحفوظة: <b>${fmt(info.usedKB)} KB</b></div><div>السعة المقدرة: <b>${fmt(info.quotaMB)} MB</b></div>`;
}
async function testStorageCapacity() {
  if (!window.AshourDB?.testCapacity) return;
  const res = await AshourDB.testCapacity();
  Swal.fire({ icon: res.ok ? 'success' : 'error', title: 'نتيجة فحص الذاكرة', html: `الكتابة: <b>${res.writeMs}ms</b> • القراءة: <b>${res.readMs}ms</b>`, confirmButtonColor: '#0F5C4E' });
}
window.testStorageCapacity = testStorageCapacity;

async function resetRecordsKeepProducts() {
  const r = await Swal.fire({ title: 'تصفير السجلات؟', text: 'سيتم حذف الفواتير والمشتريات والمصاريف والديون مع الإبقاء على المنتجات والزبائن والشركات.', icon: 'warning', showCancelButton: true, confirmButtonColor: '#d33', cancelButtonText: 'إلغاء' });
  if (!r.isConfirmed) return;
  if (!(await promptForPin('أدخل PIN للتصفير'))) return;
  exportDataBackup();
  state.invoices = []; state.expenses = []; state.payments = []; state.returns = [];
  state.directSales = []; state.purchases = []; state.companyPayments = [];
  state.personDebts = []; state.orders = []; state.dailyCloses = []; state.heldInvoices = [];
  state.clients.forEach(c => { c.openingDebt = 0; });
  logAudit('تصفير السجلات', 'تم تصفير السجلات مع الإبقاء على المنتجات');
  await saveToStorage(); renderAll(); toast('تم التصفير');
}
window.resetRecordsKeepProducts = resetRecordsKeepProducts;

/* ---------- تحديث الواجهة ---------- */
function renderAll() {
  if ($('headerStoreName')) $('headerStoreName').textContent = state.storeInfo?.name || 'مركز عاشور';
  const curLabel = state.displayCurrency === 'USD' ? 'USD' : 'ل.س.ج';
  if ($('currencyToggleBtn')) $('currencyToggleBtn').textContent = curLabel;
  if ($('currencyToggleBtnDesktop')) $('currencyToggleBtnDesktop').textContent = curLabel;
  updateLowStockBadge(); updateOrdersBadge(); updateHeldInvoicesBadge();
  renderPosProducts(); renderCart(); renderInventory(); renderOrders();
  renderInvoicesTable(); renderPurchases(); renderProductsTable();
  renderClientsGrid(); renderCompaniesGrid(); renderPersonDebts(); renderExpenses();
}

/* ---------- اختصارات لوحة المفاتيح ---------- */
document.addEventListener('keydown', (e) => {
  const isPinOpen = $('pinOverlay') && !$('pinOverlay').classList.contains('hidden');
  if (isPinOpen) {
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); pressPin(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); enteredPin = enteredPin.slice(0, -1); updatePinDots(); }
    else if (e.key === 'Escape') { e.preventDefault(); clearPin(); }
    else if (e.key === 'Enter') { e.preventDefault(); submitPin(); }
    return;
  }
  if (e.key === 'Escape') {
    if ($('barcodeScannerModal') && !$('barcodeScannerModal').classList.contains('hidden')) { closeBarcodeScanner(); return; }
    const m = MODAL_IDS.find(id => $(id) && !$(id).classList.contains('hidden'));
    if (m) { closeModal(m); return; }
    if ($('mobileMenuPanel')?.classList.contains('open')) { closeMobileMenu(); return; }
  }
  if (e.ctrlKey && e.key === '/') { e.preventDefault(); openShortcutsHelp(); return; }
  if (e.key === 'F2') { e.preventDefault(); const q = $('quickEntryInput'); if (q) { q.focus(); q.select(); } return; }
  if (e.key === 'F4') { e.preventDefault(); openQuickProductModal(); return; }
  if (e.key === 'F6') { e.preventDefault(); openHeldInvoicesModal(); return; }
  if (e.key === 'F8') { e.preventDefault(); quickCashCheckout(); return; }
  if (e.key === 'F9') { e.preventDefault(); openDirectSaleModal(); return; }
  if (e.key === 'F10') { e.preventDefault(); holdCurrentInvoice(); return; }
  if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); checkoutPOS(); return; }

  const activeTag = document.activeElement ? document.activeElement.tagName : '';
  const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
  if (!isTyping && (e.key === '+' || e.key === '=')) { e.preventDefault(); incLastQty(); return; }
  if (!isTyping && e.key === '-') { e.preventDefault(); decLastQty(); return; }
  if (!isTyping && e.key === 'Delete') { e.preventDefault(); deleteLastItem(); return; }
});

document.addEventListener('focusin', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) {
    isUserTyping = true;
  }
});
document.addEventListener('focusout', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) {
    setTimeout(() => {
      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      isUserTyping = (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT');
    }, 100);
  }
});

/* ---------- التشغيل ---------- */
window.addEventListener('DOMContentLoaded', async () => {
  await loadFromStorage();
  refreshCategoryWidgets();
  populatePosClients();
  setReportRange(30);
  renderAll();
});
