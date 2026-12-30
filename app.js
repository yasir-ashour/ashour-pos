
/* ==========================================================================
   app.js — مركز عاشور — الجزء 1/2
   ========================================================================== */

const CURRENCY = 'ل.س.ج';

// قفل الطباعة: يمنع إرسال window.print أكثر من مرة في نفس اللحظة
let _isPrinting = false;

let showAllPosProducts = false;
function toggleShowAllPosProducts() {
  showAllPosProducts = !showAllPosProducts;
  renderPosProducts();
}
window.toggleShowAllPosProducts = toggleShowAllPosProducts;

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
      const payload = {
        cart: state.cart || [],
        posPriceOverride: state.posPriceOverride || null,
        editingInvoiceId: state.editingInvoiceId || null,
        loadedOrderId: state.loadedOrderId || null,
        clientId: ($('posClientSelect') && $('posClientSelect').value) || 'c1',
        discount: ($('posDiscount') && $('posDiscount').value) || '',
        paid: ($('posPaidAmount') && $('posPaidAmount').value) || '',
        updatedAt: Date.now()
      };
      const res = typeof window.AshourDB.saveCart === 'function'
        ? await window.AshourDB.saveCart(payload)
        : await window.AshourDB.save(state);
      if (indicator) {
        indicator.innerHTML = res.ok
          ? '<i class="fa-solid fa-check text-emerald-500"></i> <span>محفوظ</span>'
          : '<i class="fa-solid fa-triangle-exclamation text-rose-500"></i> <span>فشل!</span>';
      }
    }
  }, 150); // حفظ السلة في STORE_CART خلال ~150ms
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

// تتبّع المخزون معطّل حسب الطلب
// =======================================================

/* ---------- أدوات ---------- */
function toNum(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
function roundMoney(v) { return Math.round((toNum(v) + Number.EPSILON) * 100) / 100; }
function calcLineTotal(p, q) { return roundMoney(toNum(p) * toNum(q)); }
function sumList(arr, g) { let t = 0; for (let i = 0; i < arr.length; i++) t = roundMoney(t + toNum(g(arr[i]))); return t; }
function getRate() { const r = toNum(state.exchangeRate); return r > 0 ? r : 15000; }
function rateOf(rate) { const r = toNum(rate); return r > 0 ? r : getRate(); }
function sypToUsd(v) { return roundMoney(toNum(v) / getRate()); }
function usdToSyp(v) { return roundMoney(toNum(v) * getRate()); }
function fmtCurAt(syp, rate) {
  if (state.displayCurrency === 'USD') {
    const usd = toNum(syp) / rateOf(rate);
    return '$' + usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return `${fmt(syp)} ل.س.ج`;
}
function fmt(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}
function fmtCur(syp) { if (state.displayCurrency === 'USD') { const usd = toNum(syp) / getRate(); return '$' + usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); } return `${fmt(syp)} ل.س.ج`; }
function fmtDual(syp) { return `${fmt(syp)} ل.س.ج (≈ $${(toNum(syp)/getRate()).toFixed(2)})`; }
function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
function normalizeArabic(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[أآإٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ؤئ]/g, 'ء')
    .replace(/گ/g, 'ك')
    .replace(/پ/g, 'ب')
    .replace(/[\u064b-\u065f\u0670]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
const _searchIdx = { prodLen: -1, prodItems: [], clientLen: -1, clientItems: [], dirtyAt: 0 };
function invalidateSearchIndex() { _searchIdx.prodLen = -1; _searchIdx.clientLen = -1; }
function getIndexedProducts() {
  const arr = state.products || [];
  if (_searchIdx.prodLen !== arr.length) {
    _searchIdx.prodItems = arr.filter(p => p && !p.isDeleted).map(p => ({
      item: p,
      hay: normalizeArabic([p.name, p.sku, p.barcode, p.category].join(' '))
    }));
    _searchIdx.prodLen = arr.length;
  }
  return _searchIdx.prodItems;
}
function getIndexedClients() {
  const arr = state.clients || [];
  if (_searchIdx.clientLen !== arr.length) {
    _searchIdx.clientItems = arr.filter(c => c && c.id !== 'c1' && !c.isDeleted).map(c => ({
      item: c,
      hay: normalizeArabic([c.name, c.phone, c.address].join(' '))
    }));
    _searchIdx.clientLen = arr.length;
  }
  return _searchIdx.clientItems;
}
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
const debouncedRenderClientsGrid = debounce(() => renderClientsGrid(), 180);
const debouncedRenderCompaniesGrid = debounce(() => renderCompaniesGrid(), 180);

const DEFAULT_CATEGORIES = ['بسكويت','شيبس','عصائر ومشروبات','سكاكر وعلكة','قهوة','مواد غذائية'];

let state = {};
let isCheckoutSubmitting = false;
let currentDebtTab = 'take';
let tempPurchaseItems = [];

function defaultState() {
  return {
    pinHash: null, pinSalt: null, pinLength: 4, pinAttempts: 0, pinLockUntil: 0, pinChangedByUser: false, pendingArchiveOps: [], pendingInvoiceEditRestores: [],
    settings: { role: 'admin' },
    storeInfo: { name: 'مركز عاشور', phone: '', address: '', taxNumber: '', branchNumber: '', showTaxInInvoice: false },
    displayCurrency: 'SYP', exchangeRate: 15000, printerWidth: 80, darkMode: false,
    printSettings: { version: 1, templates: {
      sale: { fontSize: 13, showLogo: true, showContact: true, header: '', footer: 'شكراً لتعاملكم معنا' },
      purchase: { fontSize: 13, showLogo: true, showContact: true, header: '', footer: 'تم الاستلام — مركز عاشور' },
      payment: { fontSize: 13, showLogo: true, showContact: true, header: '', footer: 'شكراً لتعاملكم معنا' },
      returns: { fontSize: 13, showLogo: true, showContact: true, header: '', footer: 'شكراً لتعاملكم معنا' }
    } },
    products: [], clients: [{ id:'c1', name:'زبون نقدي مباشر', type:'retail', phone:'-', address:'-', openingDebt:0, customPrices:{}, creditLimit:0 }],
    invoices: [], payments: [], returns: [], directSales: [], noInvoiceItems: [], refunds: [],
    companies: [], purchases: [], companyPayments: [], personDebts: [], orders: [], dailyCloses: [],
    heldInvoices: [], tombstones: [], cloudEpoch: 0,
    auditLog: [{ ts: Date.now(), date: nowStr(), type: 'النظام', details: 'بدء تشغيل النظام', status: 'مكتمل' }],
    invoiceCounter: 2800, cart: [], loadedOrderId: null,
    selectedPosCategory: 'الكل', posPriceOverride: null,
    currentLedgerClientId: null, currentReceiptInv: null, activeCompanyId: null,
    customPricesEditing: null,
    lastUpdated: 0
  };
}

const CLOUD_SYNC_KEYS = ['products','clients','invoices','payments','returns','purchases','companyPayments','orders','personDebts','companies','directSales','noInvoiceItems','heldInvoices','refunds','dailyCloses','tombstones'];
let _cloudFp = new Map();

function itemCloudFingerprint(item) {
  const copy = { ...item };
  delete copy._isDirty;
  delete copy._mirroredAt;
  delete copy._localTs;
  delete copy.updatedAt;
  return JSON.stringify(copy);
}

function captureCloudFingerprint() {
  _cloudFp = new Map();
  CLOUD_SYNC_KEYS.forEach((key) => {
    (state[key] || []).forEach((item) => {
      if (item && item.id != null) _cloudFp.set(key + ':' + item.id, itemCloudFingerprint(item));
    });
  });
}
window.captureCloudFingerprint = captureCloudFingerprint;

function touchItem(item) {
  if (!item || typeof item !== 'object') return item;
  const now = Date.now();
  item.updatedAt = now;
  item._localTs = now;
  item._isDirty = true;
  return item;
}
window.touchItem = touchItem;

function markChangedForCloud() {
  if (!_cloudFp.size) return;
  const now = Date.now();
  CLOUD_SYNC_KEYS.forEach((key) => {
    (state[key] || []).forEach((item) => {
      if (!item || item.id == null || item._isDirty) return;
      const id = key + ':' + item.id;
      if (_cloudFp.get(id) !== itemCloudFingerprint(item)) {
        item._isDirty = true;
        item._localTs = now;
        item.updatedAt = now;
      }
    });
  });
}

/* ---------- حفظ / تحميل ---------- */
async function saveToStorage(options = { touchTime: true }) {
  if (options && options.touchTime !== false) state.lastUpdated = Date.now();
  markChangedForCloud();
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
  if (state && Array.isArray(state.products) && window.AshourDB && typeof AshourDB.saveBackup === 'function') {
    AshourDB.saveBackup(state).then(ok => { if (ok) window.dispatchEvent(new Event('ashour:backup-updated')); }).catch(() => {});
  }
  backupTimer = setInterval(async () => {
    if (state && Array.isArray(state.products) && window.AshourDB && typeof AshourDB.saveBackup === 'function') {
      const ok = await AshourDB.saveBackup(state);
      if (ok) window.dispatchEvent(new Event('ashour:backup-updated'));
    }
  }, 5 * 60 * 1000);
}

async function loadFromStorage() {
  const result = await AshourDB.load();
  if (result.ok && result.state) state = deepMerge(defaultState(), result.state);
  else state = defaultState();
  ['returns','directSales','noInvoiceItems','companies','payments','invoices','products','clients','purchases','companyPayments','personDebts','orders','dailyCloses','refunds','heldInvoices','tombstones'].forEach(k => { if (!Array.isArray(state[k])) state[k] = []; });
  state.clients.forEach(c => { if (!c.customPrices || typeof c.customPrices !== 'object') c.customPrices = {}; if (typeof c.creditLimit === 'undefined') c.creditLimit = 0; });
  ensureLogIds();
  if (!Number(state.invoiceCounter) || Number(state.invoiceCounter) < 2800) state.invoiceCounter = 2800;
  if (!Number.isFinite(Number(state.cloudEpoch))) state.cloudEpoch = 0;
  if (!toNum(state.exchangeRate) || toNum(state.exchangeRate) <= 0) state.exchangeRate = 15000;
  if (!state.printerWidth) state.printerWidth = 80;
  if (typeof state.darkMode === 'undefined') state.darkMode = false;
  if (!state.settings) state.settings = { role: 'admin' };
  if (!state.settings.role) state.settings.role = 'admin';
  if (!state.storeInfo) state.storeInfo = {};
  if (typeof state.storeInfo.taxNumber === 'undefined') state.storeInfo.taxNumber = '';
  if (typeof state.storeInfo.branchNumber === 'undefined') state.storeInfo.branchNumber = '';
  if (typeof state.storeInfo.showTaxInInvoice === 'undefined') state.storeInfo.showTaxInInvoice = false;
  // لا نعيد إنشاء الرمز الافتراضي 1234. يعيّن المالك رمزاً جديداً عبر الخادم.
  if (!state.pinChangedByUser) { state.pinHash = null; state.pinSalt = null; state.pinAttempts = 0; state.pinLockUntil = 0; }
  if (!Array.isArray(state.pendingArchiveOps)) state.pendingArchiveOps = [];
  if (!state.pinLength) state.pinLength = 4;
  if (!state.pinHash && $('pinOverlay')) $('pinOverlay').classList.add('hidden');
  if (result && result.readFailed) {
    Swal.fire({ icon: 'error', title: 'تعذرت قراءة البيانات', text: 'تم إيقاف الحفظ لحماية بياناتك. أعد تحميل الصفحة، وإذا تكرر ذلك استعد نسخة احتياطية.', confirmButtonColor: '#d33' });
  } else {
    if (typeof recalculateAllClientAllocationsLocal === 'function') {
      try { recalculateAllClientAllocationsLocal(); } catch (e) { console.error('recalculate local receivables', e); }
    }
    await AshourDB.save(state);
  }
  applyTheme(state.darkMode);
  applyPrinterWidth(state.printerWidth);
  startAutoBackup();
  captureCloudFingerprint();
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
async function applyCloudPinReset() {
  // لا نعيد الرمز المعروف 1234 بعد إعادة الضبط.
  state.pinSalt = null; state.pinHash = null; state.pinLength = 4;
  state.pinChangedByUser = false; state.pinAttempts = 0; state.pinLockUntil = 0;
  if ($('pinOverlay')) $('pinOverlay').classList.add('hidden');
}
window.applyCloudPinReset = applyCloudPinReset;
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
  if (enteredPin.length >= 4) return;
  enteredPin += String(n);
  updatePinDots();
}
function clearPin() { enteredPin = ''; updatePinDots(); }
window.pressPin = pressPin;
window.clearPin = clearPin;

function updatePinDots() {
  const container = $('pinDots'); if (!container) return;
  const targetLen = 4;
  if (container.children.length !== targetLen) {
    container.innerHTML = '';
    for (let i = 0; i < targetLen; i++) { const d = document.createElement('div'); d.className = 'pin-dot'; container.appendChild(d); }
  }
  container.querySelectorAll('.pin-dot').forEach((d, i) => { d.classList.toggle('filled', i < enteredPin.length); d.classList.remove('bg-rose-500','border-rose-500'); });
}

function showPinErrorTemporary(msg) {
  const errEl = $('pinError');
  if (!errEl) return;
  if (msg) errEl.textContent = msg;
  errEl.classList.remove('hidden');
  clearTimeout(showPinErrorTemporary._t);
  showPinErrorTemporary._t = setTimeout(() => {
    errEl.classList.add('hidden');
  }, 3000);
}

async function submitPin() {
  const errEl = $('pinError'); if (!errEl) return;
  errEl.classList.add('hidden');
  if (state.pinLockUntil && Date.now() < state.pinLockUntil) {
    const secs = Math.ceil((state.pinLockUntil - Date.now()) / 1000);
    showPinErrorTemporary(`محاولات كثيرة. انتظر ${secs} ثانية.`);
    clearPin(); playSound('error'); return;
  }
  if (enteredPin.length !== 4) {
    showPinErrorTemporary('الرمز يجب أن يكون 4 أرقام');
    return;
  }
  const h = await hashPin(enteredPin, state.pinSalt);
  if (h === state.pinHash) {
    $('pinOverlay').classList.add('hidden');
    state.pinAttempts = 0;
    await saveToStorage({ touchTime: false });
    clearPin(); resetAutoLock();
    // تنبيه تغيير الرمز الافتراضي معطّل حسب الطلب
    setTimeout(() => { const q = $('quickEntryInput'); if (q) q.focus(); }, 200);
  } else {
    state.pinAttempts = toNum(state.pinAttempts) + 1;
    const dotsContainer = $('pinDots');
    dotsContainer.classList.add('animate-shake');
    document.querySelectorAll('.pin-dot').forEach(d => d.classList.add('bg-rose-500','border-rose-500'));
    setTimeout(() => dotsContainer.classList.remove('animate-shake'), 400);
    if (state.pinAttempts >= 5) { state.pinLockUntil = Date.now() + 30000; state.pinAttempts = 0; showPinErrorTemporary('قفل 30 ثانية.'); }
    else showPinErrorTemporary('رمز PIN غير صحيح');
    playSound('error');
    setTimeout(() => clearPin(), 600);
    await saveToStorage({ touchTime: false });
  }
}
window.submitPin = submitPin;

function lockApp() { return; }
window.lockApp = lockApp;

let autoLockTimer = null, lastActivity = 0;
function resetAutoLock() {
  if (!state.pinHash || !state.pinChangedByUser) { clearTimeout(autoLockTimer); return; }
  const now = Date.now();
  if (now - lastActivity < 1500) return;
  lastActivity = now;
  clearTimeout(autoLockTimer);
  autoLockTimer = setTimeout(() => { if ($('pinOverlay').classList.contains('hidden')) lockApp(); }, 300000);
}
['click','mousemove','keydown','touchstart'].forEach(ev => document.addEventListener(ev, resetAutoLock, { passive: true }));

function stableLogId(prefix, item, i) {
  const raw = [prefix, item.ts || 0, item.type || '', item.productId || '', item.details || '', i].join('|');
  let h = 2166136261;
  for (let c = 0; c < raw.length; c++) { h ^= raw.charCodeAt(c); h = Math.imul(h, 16777619); }
  return prefix + '_' + (item.ts || 0) + '_' + (h >>> 0).toString(36);
}
function ensureLogIds() {
  const calm = (key, keep) => {
    const arr = Array.isArray(state[key]) ? state[key] : [];
    arr.forEach((a, i) => {
      if (!a || typeof a !== 'object') return;
      if (!a.id) {
        a.id = stableLogId('aud', a, i);
        a._isDirty = true;
      }
    });
    const newest = arr.slice().sort((a, b) => (Number(b && b.ts) || 0) - (Number(a && a.ts) || 0));
    const keepIds = new Set(newest.slice(0, keep).map((a) => a && a.id));
    arr.forEach((a) => {
      if (!a || !a._isDirty) return;
      if (!keepIds.has(a.id)) delete a._isDirty;
    });
  };
  calm('auditLog', 40);
}
window.ensureLogIds = ensureLogIds;

function logAudit(type, details) {
  const entry = {
    id: 'aud_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    ts: Date.now(), date: nowStr(), type, details, status: 'PIN ✓',
    _isDirty: true, _localTs: Date.now()
  };
  state.auditLog.unshift(entry);
  if (state.auditLog.length > 500) state.auditLog.length = 500;
  AshourDB.addAudit(entry);
}

/* ---------- العملة والوضع ---------- */
async function toggleCurrency() {
  // لا نسمح بتغيير وحدة الإدخال أثناء تعديل فاتورة قائمة؛ قيم المدفوع والخصم
  // في الفاتورة المخزنة بالليرة، وتغيير الوحدة أثناء التحرير قد يفسرها كدولار.
  if (state.editingInvoiceId) {
    return warn('إنهاء تعديل الفاتورة أولاً', 'احفظ تعديل الفاتورة أو ألغِه قبل تغيير العملة. تُجرى تعديلات الفواتير بالليرة السورية لضمان دقة المدفوع والخصم.', 'warning');
  }

  const oldCurrency = state.displayCurrency === 'USD' ? 'USD' : 'SYP';
  const discountInput = String($('posDiscount')?.value ?? '').trim();
  const paidInput = String($('posPaidAmount')?.value ?? '').trim();
  const discountSyp = oldCurrency === 'USD' ? usdToSyp(discountInput) : roundMoney(discountInput);
  const paidSyp = paidInput === '' ? null : parseEnteredSyp(paidInput, 0);

  state.displayCurrency = oldCurrency === 'USD' ? 'SYP' : 'USD';
  const newCurrency = state.displayCurrency;
  if ($('posDiscount')) $('posDiscount').value = newCurrency === 'USD' ? sypToUsd(discountSyp) : roundMoney(discountSyp);
  // الخانة الفارغة تعني دفع كامل الإجمالي؛ نحافظ عليها فارغة ولا نحوّلها إلى رقم.
  if ($('posPaidAmount') && paidSyp !== null) $('posPaidAmount').value = newCurrency === 'USD' ? sypToUsd(paidSyp) : roundMoney(paidSyp);

  const label = newCurrency === 'USD' ? 'USD' : 'ل.س.ج';
  const b = $('currencyToggleBtn'); const bD = $('currencyToggleBtnDesktop');
  if (b) b.textContent = label; if (bD) bD.textContent = label;
  updatePaymentSummaryPreview();
  await saveToStorage();
  renderAll();
  toast(`تم التبديل إلى ${newCurrency === 'USD' ? 'الدولار ($)' : 'الليرة السورية (ل.س.ج)'}`, 'info');
}
window.toggleCurrency = toggleCurrency;
function applyTheme(isDark) { document.documentElement.classList.toggle('dark', !!isDark); }
async function toggleDarkMode() {
  state.darkMode = !state.darkMode; applyTheme(state.darkMode); await saveToStorage();
  toast(state.darkMode ? 'الوضع الليلي مفعّل' : 'الوضع النهاري مفعّل', 'info');
}
window.toggleDarkMode = toggleDarkMode;

/* ---------- القائمة ---------- */
let _currentTab = 'pos';
const _tabHistory = [];
let _exitBackArmed = false;
let _exitBackTimer = null;

function pushNavStep(kind, id) {
  try { history.pushState({ ashourStep: kind || 'step', id: id || '' }, '', location.href); } catch (_) {}
}
window.pushNavStep = pushNavStep;

function openMobileMenu() {
  const panel = $('mobileMenuPanel');
  const wasOpen = panel && panel.classList.contains('open');
  panel?.classList.add('open');
  $('mobileMenuBackdrop')?.classList.add('open');
  document.body.style.overflow = 'hidden';
  if (!wasOpen) pushNavStep('mobileMenu');
}
function closeMobileMenu() { $('mobileMenuPanel')?.classList.remove('open'); $('mobileMenuBackdrop')?.classList.remove('open'); document.body.style.overflow = ''; }
window.openMobileMenu = openMobileMenu;
window.closeMobileMenu = closeMobileMenu;

function closeAllDropdowns() { document.querySelectorAll('.dropdown-panel').forEach(el => el.classList.add('hidden')); }
function toggleDropdown(id) { const t = $(id); if (!t) return; const wasHidden = t.classList.contains('hidden'); closeAllDropdowns(); if (wasHidden) t.classList.remove('hidden'); }
document.addEventListener('click', (e) => {
  if (e.target.closest('.relative') || e.target.closest('#posClientSearch') || e.target.closest('#clientDropdownList')) return;
  closeAllDropdowns();
});

function switchTab(tabId, fromBack = false) {
  closeAllDropdowns();
  if (!fromBack && tabId && tabId !== _currentTab) {
    _tabHistory.push(_currentTab);
    pushNavStep('tab', tabId);
  }
  _currentTab = tabId || 'pos';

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
  if (tabId === 'debts') switchDebtTab(currentDebtTab || 'take');
  if (tabId === 'clients') renderClientsGrid();
  if (tabId === 'companies') renderCompaniesGrid();
  if (tabId === 'orders') { renderOrders(); updateOrdersBadge(); }
  renderAll();
}
window.switchTab = switchTab;

const MODAL_IDS = ['barcodeScannerModal','directSaleModal','productModal','companyModal','companyProductModal','purchaseModal','personDebtModal','companyPaymentModal','receiptModal','clientModal','customPricesModal','dailyCloseModal','heldInvoicesModal','shortcutsHelpModal','printQueueModal'];

window.addEventListener('popstate', () => {
  const abCf = $('abCf');
  if (abCf && abCf.classList.contains('show') && typeof window.__abCfDone === 'function') {
    window.__abCfDone(null);
    return;
  }
  if ($('barcodeScannerModal') && !$('barcodeScannerModal').classList.contains('hidden')) {
    closeBarcodeScanner();
    return;
  }
  const openMod = MODAL_IDS.find(id => $(id) && !$(id).classList.contains('hidden'));
  if (openMod) {
    closeModal(openMod);
    return;
  }
  if ($('mobileMenuPanel') && $('mobileMenuPanel').classList.contains('open')) {
    closeMobileMenu();
    return;
  }
  const cartEl = document.querySelector('.pos-v2-cart');
  if (cartEl && cartEl.classList.contains('mobile-cart-open')) {
    toggleMobileCart(false);
    return;
  }
  if (_currentTab && _currentTab !== 'pos') {
    let prev = _tabHistory.pop();
    if (!prev) {
      if (_currentTab === 'client-detail') prev = 'clients';
      else if (_currentTab === 'company-detail') prev = 'companies';
      else prev = 'pos';
    }
    switchTab(prev, true);
    return;
  }
  if (!_exitBackArmed) {
    _exitBackArmed = true;
    clearTimeout(_exitBackTimer);
    _exitBackTimer = setTimeout(() => { _exitBackArmed = false; }, 2000);
    if (typeof toast === 'function') toast('اضغط رجوع مرة أخرى للخروج', 'info');
    pushNavStep('pos-exit-guard');
  }
});
pushNavStep('pos-root');

function openModal(id) {
  const el = $(id); if (!el) return;
  const wasHidden = el.classList.contains('hidden');
  el.classList.remove('hidden'); el.style.display = 'flex';
  if (wasHidden) pushNavStep('modal', id);
}
function closeModal(id) { const el = $(id); if (!el) return; el.classList.add('hidden'); el.style.display = 'none'; }
window.openModal = openModal;
window.closeModal = closeModal;

/* ---------- PIN Prompt ---------- */
async function promptForPin(title = 'أدخل رمز PIN للتأكيد') {
  const { value: pin } = await Swal.fire({
    title, input: 'password', inputPlaceholder: '••••',
    inputAttributes: { maxlength: 4, inputmode: 'numeric' },
    showCancelButton: true, confirmButtonText: 'تأكيد', cancelButtonText: 'إلغاء',
    confirmButtonColor: '#0F5C4E',
    inputValidator: (v) => (!v || !/^\d{4}$/.test(v)) ? 'رمز غير صالح' : null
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

// تم حذف المخزون نهائياً
/* ---------- أرصدة الزبائن ---------- */
function getClientRawBalance(clientId) {
  const c = state.clients.find(x => String(x.id) === String(clientId)); if (!c) return 0;
  const same = (id) => String(id) === String(clientId);
  return roundMoney(toNum(c.openingDebt) +
    sumList(state.invoices.filter(i => !i.isDeleted && same(i.clientId) && i.status === 'active'), i => i.remaining) +
    sumList((state.directSales||[]).filter(s => s && !s.isDeleted && same(s.clientId)), s => s.remaining) -
    sumList(state.payments.filter(p => !p.isDeleted && same(p.clientId)), p => p.amount) -
    sumList(state.returns.filter(r => !r.isDeleted && same(r.clientId)), r => r.refundType === 'cash' ? toNum(r.debtApplied) : toNum(r.amount)));
}
function getClientDebt(clientId) { return Math.max(0, getClientRawBalance(clientId)); }
function getClientBalanceAfterPayment(rawBalanceBefore, amount) {
  return roundMoney(toNum(rawBalanceBefore) - toNum(amount));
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
  const retail = toNum(product.retailPrice) || toNum(product.price) || toNum(product.wholesalePrice);
  const wholesale = toNum(product.wholesalePrice) || retail;
  if (mode === 'wholesale') return { price: wholesale, label: 'جملة', isCustom: false };
  return { price: retail, label: 'تجزئة', isCustom: false };
}
async function setClientSpecialPrice(clientId, productId, price) {
  const c = state.clients.find(x => String(x.id) === String(clientId)); const p = state.products.find(x => x.id === productId);
  if (!c) return false;
  if (!c.customPrices || typeof c.customPrices !== 'object') c.customPrices = {};
  const clean = roundMoney(price);
  if (clean > 0) c.customPrices[productId] = clean; else delete c.customPrices[productId];
  c._localTs = Date.now();
  c._isDirty = true;
  logAudit('تسعير خاص', `${c.name} — ${p ? p.name : productId}: ${clean > 0 ? fmtCur(clean) : 'إلغاء'}`);
  const ok = await saveToStorage();
  if (window.FireSync && FireSync.currentUser) FireSync.saveToCloud(state).catch(() => {});
  return ok;
}

function openCustomPricesModal(clientId) {
  const c = state.clients.find(x => String(x.id) === String(clientId));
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
  const list = state.products.filter(p => !p.isDeleted && (!q || normalizeArabic(p.name).includes(q) || normalizeArabic(p.sku).includes(q) || normalizeArabic(p.barcode).includes(q)));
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
  touchItem(c);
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
    const visibleProducts = state.products.filter(p => !p.isDeleted);
    const count = cat === 'الكل' ? visibleProducts.length : visibleProducts.filter(p => p.category === cat).length;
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
    $('posPriceTypeBadge').className = isW ? 'inline-block bg-amber-100 text-amber-800 text-xs px-2.5 py-1 rounded-lg font-bold border border-amber-200' : 'inline-block bg-emerald-100 text-emerald-800 text-xs px-2.5 py-1 rounded-lg font-bold border border-emerald-200';
  }
  if ($('posInvoicePriceBadge')) {
    $('posInvoicePriceBadge').textContent = `تسعيرة: ${isW ? 'جملة' : 'تجزئة'}${!state.posPriceOverride && cCount > 0 ? ' (خاص)' : ''}`;
    $('posInvoicePriceBadge').className = isW ? 'text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-400 text-slate-950' : 'text-[10px] px-2 py-0.5 rounded-full font-bold bg-emerald-500/25 text-white border border-white/20';
  }
}

function populatePosClients() {
  const raw = ($('posClientSearch')?.value || '').trim();
  const filter = normalizeArabic(raw);
  const dd = $('clientDropdownList'); if (!dd) return;
  let list = (state.clients || []).filter((c) => c && !c.isDeleted);
  if (filter) {
    list = list.filter((c) => c.id !== 'c1' && (normalizeArabic(c.name).includes(filter) || String(c.phone || '').includes(raw)));
  }
  dd.innerHTML = list.map((c, idx) => {
    const cCount = c.customPrices ? Object.values(c.customPrices).filter(v => toNum(v) > 0).length : 0;
    const debt = getClientDebt(c.id);
    const numBadge = `<span class="inline-flex items-center justify-center min-w-[22px] h-[22px] px-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-black ml-1.5">${idx + 1}</span>`;
    return `<button type="button" data-cid="${esc(c.id)}" style="direction:ltr;display:flex;flex-direction:row;justify-content:space-between;align-items:center;gap:8px;" class="pos-client-opt w-full p-2.5 hover:bg-emerald-50 cursor-pointer text-sm font-bold num-tabular border-b border-slate-100 last:border-0">
      <span dir="rtl" class="text-xs font-extrabold shrink-0 ${debt > 0 ? 'text-rose-600' : 'text-emerald-700'}">دين ${fmtCur(debt)}</span>
      <span dir="rtl" class="flex items-center justify-end min-w-0 truncate text-right">${numBadge}<span class="truncate text-slate-900">${esc(c.name)}</span>${cCount > 0 ? `<span class="text-[10px] bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded mr-1.5 shrink-0">${cCount} خاص</span>` : ''}</span></button>`;
  }).join('') || `<div class="p-3 text-center text-xs text-slate-400 font-bold">لا يوجد زبون مطابق</div>`;
  dd.querySelectorAll('.pos-client-opt').forEach(el => el.addEventListener('click', () => selectClientById(el.dataset.cid)));
  const typing = document.activeElement === $('posClientSearch') || !!filter;
  if (typing) dd.classList.remove('hidden');
}
function selectPosClient(id) { selectClientById(id); }
window.selectPosClient = selectPosClient;
function selectClientById(id, silent = false) {
  const c = state.clients.find(x => String(x.id) === String(id)) || state.clients[0]; if (!c) return;
  $('posClientSelect').value = c.id;
  $('selectedClientText').textContent = c.name;
  $('clientDropdownList').classList.add('hidden');
  if ($('posClientSearch')) $('posClientSearch').value = '';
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
  updatePosClientDebt();
  if (!silent && client && client.id !== 'c1') {
    const cCount = client.customPrices ? Object.values(client.customPrices).filter(v => toNum(v) > 0).length : 0;
    if (cCount > 0) toast(`${cCount} سعر خاص لـ ${client.name}`, 'info');
  }
}
window.onPosClientChange = onPosClientChange;

function updatePosClientDebt() {
  const debtEl = $('posClientDebtInfo');
  if (!debtEl) return;
  const client = getSelectedPosClient();
  const balance = client && client.id ? getClientRawBalance(client.id) : 0;
  if (client && String(client.id) !== 'c1' && balance > 0) {
    debtEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> عليه دين: ${fmtCur(balance)}`;
    debtEl.classList.remove('hidden');
  } else {
    debtEl.innerHTML = '';
    debtEl.classList.add('hidden');
  }
}
window.updatePosClientDebt = updatePosClientDebt;

async function openQuickClientModal() {
  const { value: formValues } = await Swal.fire({
    title: 'إضافة زبون سريع',
    html: `
      <input id="qc-name" class="swal2-input" placeholder="اسم الزبون">
      <input id="qc-phone" class="swal2-input" placeholder="رقم الهاتف (اختياري)">
      <select id="qc-type" class="swal2-input">
        <option value="retail">تجزئة</option>
        <option value="wholesale">جملة</option>
      </select>
    `,
    focusConfirm: false,
    showCancelButton: true,
    confirmButtonText: 'حفظ واختيار',
    cancelButtonText: 'إلغاء',
    confirmButtonColor: '#0F5C4E',
    preConfirm: () => {
      const name = document.getElementById('qc-name').value.trim();
      if (!name) return Swal.showValidationMessage('الاسم مطلوب');
      return {
        name,
        phone: document.getElementById('qc-phone').value.trim(),
        type: document.getElementById('qc-type').value === 'wholesale' ? 'wholesale' : 'retail'
      };
    }
  });
  if (!formValues) return;
  const newClient = {
    id: 'c_' + Date.now(),
    name: formValues.name,
    phone: formValues.phone,
    address: '',
    type: formValues.type,
    openingDebt: 0,
    balance: 0,
    creditLimit: 0,
    customPrices: {},
    _isDirty: true,
    _localTs: Date.now()
  };
  state.clients.push(newClient);
  logAudit('إضافة زبون', newClient.name);
  const ok = await saveToStorage();
  if (!ok) { state.clients.pop(); return; }
  selectClientById(newClient.id, true);
  updatePosClientDebt();
  Swal.fire('تم', 'تمت إضافة الزبون واختياره', 'success');
}
window.openQuickClientModal = openQuickClientModal;

// سحب بطاقات المنتجات يدوياً بالضغط المطوّل ثم الإفلات.
let _posDragTimer=null,_posDragCard=null,_posDragPointerId=null,_posDragActive=false,_posDragMoved=false,_posSuppressClick=false,_posDragStartX=0,_posDragStartY=0,_posDragGrid=null,_posDragOriginalOrder=null;
function _posDragClearTimer(){if(_posDragTimer){clearTimeout(_posDragTimer);_posDragTimer=null;}}
function _posDragReset(){_posDragClearTimer();if(_posDragCard)_posDragCard.classList.remove('pos-card-dragging');if(_posDragGrid)_posDragGrid.classList.remove('pos-grid-drag-active');_posDragCard=null;_posDragPointerId=null;_posDragActive=false;_posDragMoved=false;_posDragGrid=null;_posDragOriginalOrder=null;}
function posCardPointerDown(ev,productId,cardEl){if((ev.pointerType!=='mouse'&&!ev._manualTouch)||(ev.pointerType==='mouse'&&ev.button!==0))return;_posDragReset();_posSuppressClick=false;_posDragCard=cardEl;_posDragPointerId=ev.pointerId;_posDragStartX=ev.clientX;_posDragStartY=ev.clientY;_posDragTimer=setTimeout(()=>{_posDragTimer=null;if(!_posDragCard||!_posDragCard.isConnected)return;_posDragActive=true;_posDragGrid=$('posProductsGrid');_posDragOriginalOrder=[...(_posDragGrid?.querySelectorAll('[data-pos-product-id]')||[])].map(el=>el.dataset.posProductId);_posDragCard.classList.add('pos-card-dragging');_posDragGrid?.classList.add('pos-grid-drag-active');try{_posDragCard.setPointerCapture(_posDragPointerId);}catch(_){}try{if(navigator.vibrate)navigator.vibrate(20);}catch(_){}toast('اسحب البطاقة إلى المكان الذي تريده ثم اتركها','info');},420);}
window.posCardPointerDown=posCardPointerDown;
function posCardTouchStart(ev,productId,cardEl){const t=ev.touches&&ev.touches[0];if(!t)return;posCardPointerDown({pointerType:'touch',_manualTouch:true,pointerId:'touch',button:0,clientX:t.clientX,clientY:t.clientY},productId,cardEl);}
window.posCardTouchStart=posCardTouchStart;
function posCardTouchMove(ev){const t=ev.touches&&ev.touches[0];if(!t||!_posDragCard)return;if(_posDragActive&&ev.cancelable)ev.preventDefault();posCardPointerMove({pointerId:'touch',clientX:t.clientX,clientY:t.clientY,preventDefault:()=>{if(ev.cancelable)ev.preventDefault();}});}
window.posCardTouchMove=posCardTouchMove;
function posCardTouchEnd(ev){if(_posDragCard)posCardPointerUp({pointerId:'touch'});}
window.posCardTouchEnd=posCardTouchEnd;
function posCardPointerMove(ev){if(!_posDragCard||ev.pointerId!==_posDragPointerId)return;if(!_posDragActive){if(Math.abs(ev.clientX-_posDragStartX)>9||Math.abs(ev.clientY-_posDragStartY)>9)_posDragClearTimer();return;}ev.preventDefault();_posDragMoved=true;const hit=document.elementFromPoint(ev.clientX,ev.clientY),target=hit?.closest?.('[data-pos-product-id]');if(!target||target===_posDragCard||target.parentElement!==_posDragGrid)return;const r=target.getBoundingClientRect(),sameRow=ev.clientY>=r.top&&ev.clientY<=r.bottom,before=ev.clientY<r.top+r.height/2||(sameRow&&ev.clientX>r.left+r.width/2);_posDragGrid.insertBefore(_posDragCard,before?target:target.nextSibling);}
window.posCardPointerMove=posCardPointerMove;
async function posCardPointerUp(ev){if(!_posDragCard||(ev&&ev.pointerId!==_posDragPointerId))return;_posDragClearTimer();if(!_posDragActive){_posDragReset();return;}_posSuppressClick=true;const grid=_posDragGrid,ids=[...grid.querySelectorAll('[data-pos-product-id]')].map(el=>el.dataset.posProductId),changed=_posDragMoved&&_posDragOriginalOrder&&ids.some((id,i)=>id!==_posDragOriginalOrder[i]);if(!changed){_posDragReset();return;}const products=(state.products||[]).filter(p=>p&&!p.isDeleted),visible=new Set(ids),baseOrder=[...products].sort((a,b)=>{const ao=a.posOrder!==undefined&&Number.isFinite(Number(a.posOrder))?Number(a.posOrder):products.indexOf(a)*1000,bo=b.posOrder!==undefined&&Number.isFinite(Number(b.posOrder))?Number(b.posOrder):products.indexOf(b)*1000;return ao-bo;}),slots=baseOrder.map((p,i)=>visible.has(String(p.id))?i:-1).filter(i=>i>=0),previous=products.map(p=>({id:String(p.id),order:p.posOrder,ts:p._localTs,dirty:p._isDirty})),ordered=ids.map(id=>products.find(p=>String(p.id)===id)).filter(Boolean);slots.forEach((slot,i)=>{const p=ordered[i];if(p){p.posOrder=(slot+1)*1000;touchItem(p);}});_posSuppressClick=true;_posDragReset();const ok=await saveToStorage();if(!ok){previous.forEach(old=>{const p=products.find(x=>String(x.id)===old.id);if(p){if(old.order===undefined)delete p.posOrder;else p.posOrder=old.order;p._localTs=old.ts;p._isDirty=old.dirty;}});renderPosProducts();Swal.fire('تعذر حفظ الترتيب','لم يتم تغيير ترتيب المنتجات. تحقق من الاتصال ثم حاول مجدداً.','error');return;}renderPosProducts();toast('تم حفظ ترتيب المنتجات بنجاح');}
window.posCardPointerUp=posCardPointerUp;
function posCardClick(productId,cardEl){if(_posSuppressClick){_posSuppressClick=false;return;}addToCart(productId,cardEl);}
window.posCardClick=posCardClick;
function posCardContextMenu(ev){if(ev){ev.preventDefault();ev.stopPropagation();}return false;}
window.posCardContextMenu=posCardContextMenu;

function renderPosProducts(){
 const search=normalizeArabic(($('posSearch')?.value||'').trim()),client=getSelectedPosClient(),tokens=search?search.split(' ').filter(Boolean):[];
 const filtered=getIndexedProducts().filter(entry=>{const p=entry.item,okCat=state.selectedPosCategory==='الكل'||p.category===state.selectedPosCategory;return okCat&&(!tokens.length||tokens.every(t=>entry.hay.includes(t)));}).map(e=>e.item);
 filtered.sort((a,b)=>{const ao=a.posOrder!==undefined&&Number.isFinite(Number(a.posOrder))?Number(a.posOrder):state.products.indexOf(a)*1000,bo=b.posOrder!==undefined&&Number.isFinite(Number(b.posOrder))?Number(b.posOrder):state.products.indexOf(b)*1000;return ao-bo;});
 if(!filtered.length){$('posProductsGrid').innerHTML='<div class="col-span-full text-center py-10 text-slate-400 text-sm font-bold">لا توجد منتجات</div>';return;}
 const shown=showAllPosProducts?filtered:filtered.slice(0,15);
 const cartQtyById=new Map();
 (state.cart||[]).forEach(it=>{if(!it||it.isQuickOnly)return;const k=String(it.productId);cartQtyById.set(k,roundMoney((cartQtyById.get(k)||0)+toNum(it.qty)));});
 $('posProductsGrid').innerHTML=shown.map(p=>{const res=resolveProductPricing(p,client,state.posPriceOverride),price=res.price,pid=esc(p.id),qtyInCart=cartQtyById.get(String(p.id))||0,inCart=qtyInCart>0;const border=inCart?'border-[#0F5C4E] ring-2 ring-[#0F5C4E]/20 bg-emerald-50/35':(res.isCustom?'border-purple-300 ring-1 ring-purple-200 bg-white':'border-slate-200/90 bg-white');return `<div data-pos-product-id="${pid}" onclick="posCardClick('${pid}',this)" oncontextmenu="return posCardContextMenu(event)" onpointerdown="posCardPointerDown(event,'${pid}',this)" onpointermove="posCardPointerMove(event)" onpointerup="posCardPointerUp(event)" onpointercancel="posCardPointerUp(event)" ontouchstart="posCardTouchStart(event,'${pid}',this)" ontouchmove="posCardTouchMove(event)" ontouchend="posCardTouchEnd(event)" ontouchcancel="posCardTouchEnd(event)" aria-label="اضغط لإضافة ${esc(p.name)} أو اضغط مطولاً للترتيب" class="pos-card-touch pos-compact-card ${border} border hover:border-[#0F5C4E] cursor-pointer transition-all flex flex-col justify-between rounded-2xl p-2 shadow-sm relative group select-none"><span data-pos-qty-badge class="pos-qty-badge ${inCart?'':'hidden'}">×${fmt(qtyInCart)}</span><div class="min-w-0"><div class="flex items-center justify-between gap-1"><span class="text-[10px] text-[#0F5C4E] font-extrabold bg-[#0F5C4E]/10 px-1.5 py-0.5 rounded-md w-fit num-tabular leading-none">${esc(p.sku||'-')}</span>${res.isCustom?'<span class="text-[9px] text-purple-700 font-bold bg-purple-100 px-1 py-0.5 rounded">خاص</span>':''}</div><h4 class="pos-card-title font-extrabold text-slate-900 line-clamp-2 leading-tight mt-1">${esc(p.name)}</h4></div><div class="mt-1.5 pt-1 border-t border-slate-100/90 flex items-center justify-between gap-1 num-tabular"><span class="pos-card-price ${price>0?(res.isCustom?'text-purple-700':'text-[#0F5C4E]'):'text-rose-600'} font-extrabold leading-none">${price>0?fmtCur(price):'حدد السعر'}</span><div class="pos-card-actions"><span class="pos-card-plus ${inCart?'bg-[#0F5C4E] text-white':'bg-[#0F5C4E]/10 text-[#0F5C4E] group-hover:bg-[#0F5C4E] group-hover:text-white'} rounded-lg flex items-center justify-center transition-colors shrink-0"><i class="fa-solid fa-plus"></i></span><button type="button" data-pos-minus-btn onclick="decrementProductFromCard(event,'${pid}')" onpointerdown="event.stopPropagation()" ontouchstart="event.stopPropagation()" title="إنقاص 1" aria-label="إنقاص كمية ${esc(p.name)}" class="pos-card-minus ${inCart?'':'hidden'}"><i class="fa-solid fa-minus"></i></button></div></div></div>`;}).join('');
 const grid=document.getElementById('posProductsGrid');if(grid&&filtered.length>15)grid.insertAdjacentHTML('beforeend',`<div class="col-span-full text-center mt-2 pb-4"><button type="button" onclick="toggleShowAllPosProducts()" class="bg-ashour hover:bg-ashour-dark text-white font-bold py-2 px-6 rounded-xl shadow-md transition">${showAllPosProducts?'إظهار أقل <i class="fa-solid fa-chevron-up"></i>':'إظهار المزيد <i class="fa-solid fa-chevron-down"></i>'}</button></div>`);
}

function showFloatPlus(cardEl) {
  if (!cardEl) return;
  const span = document.createElement('span');
  span.className = 'float-plus'; span.textContent = '+1';
  cardEl.style.position = 'relative'; cardEl.appendChild(span);
  setTimeout(() => span.remove(), 750);
}

let _qeLast = 0;
let _qeBurst = 0;
function trackQuickEntrySpeed(ev) {
  if (!ev || ev.key === 'Enter' || ev.key === 'Shift' || ev.key === 'Control' || ev.key === 'Alt' || ev.key === 'Meta') return;
  const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  if (now - _qeLast < 45) _qeBurst += 1;
  else _qeBurst = 1;
  _qeLast = now;
}
window.trackQuickEntrySpeed = trackQuickEntrySpeed;

// يدعم عدة باركودات للمنتج الواحد مفصولة بفاصلة (, أو ،) أو مسافة
function splitBarcodes(v) {
  return String(v || '').split(/[,،\s]+/).map(s => s.trim()).filter(Boolean);
}
function normScanCode(raw) {
  return String(raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\r\n\t\s]+/g, '')
    .trim();
}
function findProductByCode(raw) {
  const code = normScanCode(raw);
  if (!code) return null;
  const fold = (s) => {
    const n = normScanCode(s);
    return n.replace(/^0+/, '') || '0';
  };
  const want = fold(code);
  return (state.products || []).find((p) => {
    if (!p || p.isDeleted) return false;
    const codes = splitBarcodes(p.barcode).concat([p.sku, p.id]);
    return codes.some((c) => {
      const n = normScanCode(c);
      return n === code || fold(n) === want;
    });
  }) || null;
}
function commitCartQty(product, qty) {
  if (!product) return 0;
  const q = Math.max(0.01, roundMoney(toNum(qty) || 1));
  const ex = state.cart.find((i) => String(i.productId) === String(product.id) && !i.isQuickOnly && i.customPrice == null);
  if (ex) ex.qty = roundMoney(toNum(ex.qty) + q);
  else state.cart.push({ productId: product.id, qty: q });
  playSound('add');
  markCartEdited(product.id, true);
  autoSaveCart();
  if (window.__reopenCart && typeof toggleMobileCart === 'function') {
    window.__reopenCart = false;
    try { toggleMobileCart(true); } catch (_) {}
  }
  return q;
}
window.normScanCode = normScanCode;
window.findProductByCode = findProductByCode;
window.commitCartQty = commitCartQty;
async function handleQuickEntry(ev) {
  if (!ev || ev.key !== 'Enter') return;
  const input = ev.target;
  const rawCode = input && input.value != null ? String(input.value) : '';
  if (!rawCode.trim()) return;
  const isScannerInput = !!(ev.isCamera || ev.isScanner || _qeBurst >= 6);
  _qeBurst = 0;
  const cleanCode = normScanCode(rawCode);
  let code = cleanCode;
  let qty = 1;
  if (cleanCode.includes('*')) {
    const parts = cleanCode.split('*');
    code = parts[0].trim();
    qty = Math.max(0.01, Number(parts[1]) || 1);
  }
  const product = findProductByCode(code);
  if (!product) {
    playSound('error');
    Swal.fire('غير موجود', 'هذا الباركود غير مسجل أو غير مطابق', 'warning');
    input.value = '';
    input.focus();
    return;
  }
  const client = getSelectedPosClient();
  const res = resolveProductPricing(product, client, state.posPriceOverride);
  if (!(res.price > 0)) {
    playSound('error');
    Swal.fire({ icon: 'info', title: 'السعر غير محدد', text: `حدّد سعر ${product.name} أولاً.`, confirmButtonColor: '#0F5C4E' }).then(() => openProductModal(product.id));
    input.value = '';
    return;
  }
  if (!cleanCode.includes('*') && !isScannerInput) {
    const ask = await Swal.fire({
      title: 'اختر العدد لهذا المنتج',
      html: `<b>${esc(product.name)}</b><br><span class="text-sm text-slate-500">السعر: ${fmtCur(res.price)}</span>`,
      input: 'number',
      inputValue: 1,
      inputAttributes: { min: 0.01, step: 'any' },
      didOpen: () => { const i = Swal.getInput(); if (i) { i.focus(); i.select(); } },
      showCancelButton: true,
      confirmButtonText: 'إضافة للسلة',
      cancelButtonText: 'إلغاء',
      confirmButtonColor: '#0F5C4E'
    });
    if (!ask.isConfirmed) { input.value = ''; input.focus(); return; }
    qty = Math.max(0.01, roundMoney(ask.value) || 1);
  }
  const existing = state.cart.find((i) => String(i.productId) === String(product.id) && !i.isQuickOnly);
  if (existing) existing.qty = roundMoney(toNum(existing.qty) + qty);
  else state.cart.push({ productId: product.id, qty });
  markCartEdited(product.id, true);
  autoSaveCart();
  playSound('scan');
  input.value = '';
  input.focus();
  toast(`تمت إضافة ${qty} × ${product.name}`);
}
window.handleQuickEntry = handleQuickEntry;

function markCartEdited(itemId, scroll) {
  window.lastEditedItemId = itemId;
  clearTimeout(window._cartHighlightTimer);
  renderCart(!!scroll);
  if (scroll) {
    const cartContainer = document.getElementById('cartItemsList');
    if (cartContainer) setTimeout(() => { cartContainer.scrollTop = cartContainer.scrollHeight; }, 100);
  }
  window._cartHighlightTimer = setTimeout(() => {
    window.lastEditedItemId = null;
    const el = document.querySelector('#cartItemsList .cart-item-new');
    if (el) el.classList.remove('cart-item-new');
  }, 2000);
}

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
  if (cardEl) { cardEl.classList.remove('product-flash'); void cardEl.offsetWidth; cardEl.classList.add('product-flash'); setTimeout(() => cardEl.classList.remove('product-flash'), 420); }
  if (typeof syncPosCardQtyInstant === 'function') syncPosCardQtyInstant(productId);
  markCartEdited(productId, true);
  autoSaveCart();
}
window.addToCart = addToCart;

function changeQty(id, delta) {

  const item = state.cart.find(i => (i.quickId || i.productId || i.id) === id);
  if (item) {
    item.qty = roundMoney(toNum(item.qty) + toNum(delta));
    if (item.qty <= 0) {
      state.cart = state.cart.filter(i => (i.quickId || i.productId || i.id) !== id);
    }
    if (typeof updatePaymentSummaryPreview === 'function') updatePaymentSummaryPreview();
    if (typeof syncPosCardQtyInstant === 'function') syncPosCardQtyInstant(id);
    markCartEdited(id, false);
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
  state.cart = []; state.posPriceOverride = null; state.editingInvoiceId = null; state.loadedOrderId = null;
  $('posDiscount').value = ''; $('posPaidAmount').value = '';
  updatePosPriceUI(); renderPosProducts(); renderCart();
  autoSaveCart();
}
window.clearCart = clearCart;

function getCartItemInfo(item) {
  const client = getSelectedPosClient();
  if (item.isQuickOnly) {
    const unitPrice = toNum(item.price);
    const unitCost = item.cost != null ? toNum(item.cost) : 0;
    return { key: item.quickId, productId: item.quickId, name: item.name, unitPrice, unitCost, isQuickOnly: true, isCustom: false, originalPrice: unitPrice, hasCustomEdit: false };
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

async function confirmRemoveCartItem(key) {
  const item = (state.cart || []).find(i => String(i.quickId || i.productId) === String(key));
  if (!item) return;
  const info = getCartItemInfo(item);
  const result = await Swal.fire({
    icon: 'warning',
    title: 'تأكيد حذف الصنف',
    text: 'هل تريد حذف «' + (info && info.name ? info.name : 'هذا الصنف') + '» من سلة الفاتورة؟',
    showCancelButton: true,
    confirmButtonText: 'نعم، احذف الصنف',
    cancelButtonText: 'إلغاء',
    confirmButtonColor: '#dc2626',
    cancelButtonColor: '#64748b',
    reverseButtons: true
  });
  if (!result.isConfirmed) return;
  setCartItemQtyDirect(key, 0);
  toast('تم حذف الصنف من السلة');
}
window.confirmRemoveCartItem = confirmRemoveCartItem;

function syncPosCardBadgesInstant() {
  if (typeof state === 'undefined' || !state || !Array.isArray(state.cart)) return;
  const map = Object.create(null);
  state.cart.forEach(it => {
    if (!it || it.isQuickOnly) return;
    const k = String(it.productId);
    map[k] = roundMoney((map[k] || 0) + toNum(it.qty));
  });
  document.querySelectorAll('#posProductsGrid [data-pos-product-id]').forEach(card => {
    const pid = String(card.getAttribute('data-pos-product-id') || '');
    const qty = map[pid] || 0;
    const badge = card.querySelector('[data-pos-qty-badge]');
    const plus = card.querySelector('.pos-card-plus');
    if (qty > 0) {
      if (badge) { badge.textContent = '×' + fmt(qty); badge.classList.remove('hidden'); }
      card.classList.add('border-[#0F5C4E]', 'ring-2', 'ring-[#0F5C4E]/20', 'bg-emerald-50/35');
      card.classList.remove('border-slate-200/90', 'bg-white');
      if (plus) { plus.classList.add('bg-[#0F5C4E]', 'text-white'); plus.classList.remove('bg-[#0F5C4E]/10', 'text-[#0F5C4E]'); }
    } else {
      if (badge) badge.classList.add('hidden');
      card.classList.remove('border-[#0F5C4E]', 'ring-2', 'ring-[#0F5C4E]/20', 'bg-emerald-50/35');
      card.classList.add('border-slate-200/90', 'bg-white');
      if (plus) { plus.classList.remove('bg-[#0F5C4E]', 'text-white'); plus.classList.add('bg-[#0F5C4E]/10', 'text-[#0F5C4E]'); }
    }
  });
}
window.syncPosCardBadgesInstant = syncPosCardBadgesInstant;

function renderCart(animateLast = false) {
  try { syncPosCardBadgesInstant(); } catch (_) {}
  const container = $('cartItemsList'); if (!container) return;
  const { subtotal, total, discount, discountPct } = cartTotals();
  if (!state.cart.length) {
    container.innerHTML = `<div class="flex flex-col items-center justify-center h-full text-slate-400 py-10">
      <i class="fa-solid fa-basket-shopping text-5xl mb-3 opacity-30"></i>
      <p class="font-bold text-sm">السلة فارغة</p>
      <p class="text-xs mt-1">أضف منتجات من القائمة</p>
    </div>`;
  } else {
    container.innerHTML = state.cart.map((item, idx) => {
      const info = getCartItemInfo(item); if (!info) return '';
      const isNew = info.key === window.lastEditedItemId || (idx === state.cart.length - 1 && animateLast && !window.lastEditedItemId);
      const checked = !!item.isChecked;
      const checkIcon = checked
        ? '<i class="fa-solid fa-circle-check text-emerald-600 text-lg"></i>'
        : '<i class="fa-regular fa-circle text-slate-300 text-lg"></i>';
      return `<div data-cart-key="${esc(info.key)}" class="cart-item-row relative py-2 num-tabular rounded-lg ${checked ? 'bg-emerald-50 border border-emerald-300' : ''} ${isNew ? 'cart-item-new' : ''}">
        <div class="cart-item-info min-w-0">
          <div class="cart-item-heading">
            <button type="button" onclick="toggleCartItemCheck('${esc(info.key)}')" class="cart-select-check" aria-pressed="${checked}" title="${checked ? 'إلغاء تحديد الصنف' : 'تحديد الصنف'}">${checkIcon}</button>
            <h5 class="font-bold text-sm ${checked ? 'text-slate-500 line-through' : 'text-slate-800'}">${esc(info.name)} ${info.isCustom ? '<span class="text-[10px] bg-purple-100 text-purple-800 px-1 rounded">خاص</span>' : ''}</h5>
            <span class="cart-item-qty">× ${item.qty}</span>
          </div>
          <div class="cart-item-price-row flex items-center gap-1 flex-wrap">
            <button type="button" onclick="editCartItemPrice('${esc(info.key)}')" class="cart-price-edit ${info.hasCustomEdit ? 'is-custom' : ''}" title="تعديل السعر لهذه الفاتورة فقط">
              <span class="cart-price-value">${fmtCur(info.unitPrice)}</span>
              <span class="cart-price-action"><i class="fa-solid fa-pen"></i> تعديل السعر</span>
            </button>
            ${info.hasCustomEdit ? `<span class="text-[10px] text-slate-400 line-through">${fmtCur(info.originalPrice)}</span><button onclick="resetCartItemPrice('${esc(info.key)}')" class="text-[9px] text-rose-500 hover:text-rose-700" title="استرجاع"><i class="fa-solid fa-rotate-left"></i></button>` : ''}
          </div>
        </div>
        <div class="cart-item-qty-controls flex items-center gap-1">
          <button onclick="updateCartQty('${esc(info.key)}', -1)" class="qty-btn w-8 h-8 bg-slate-200 hover:bg-rose-500 hover:text-white rounded-lg text-lg leading-none font-bold">−</button>
          <input type="number" min="0" step="any" value="${item.qty}" onchange="setCartItemQtyDirect('${esc(info.key)}', this.value)" class="w-12 text-center bg-slate-50 border border-slate-300 rounded text-sm font-bold py-1">
          <button onclick="updateCartQty('${esc(info.key)}', 1)" class="qty-btn w-8 h-8 bg-slate-200 hover:bg-ashour hover:text-white rounded-lg text-lg leading-none font-bold">+</button>
        </div>
        <div class="text-left font-bold text-xs text-ashour min-w-[80px] cart-line-total">${fmtCur(calcLineTotal(info.unitPrice, item.qty))}</div>
        <button type="button" class="cart-remove-btn" onclick="confirmRemoveCartItem('${esc(info.key)}')" aria-label="حذف ${esc(info.name)} من الفاتورة" title="حذف الصنف"><i class="fa-solid fa-trash-can"></i></button>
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
  updatePosClientDebt();
  const mobileCount = $('mobileCartCount');
  const mobileTotal = $('mobileCartTotal');
  if (mobileCount) mobileCount.textContent = fmt(state.cart.reduce((sum, item) => sum + toNum(item.qty), 0));
  if (mobileTotal) mobileTotal.textContent = fmtCur(total);
  const itemCount = $('cartItemCount');
  if (itemCount) itemCount.textContent = fmt(state.cart.length);
  verifyCartItem();
}

function toggleCartItemCheck(key) {
  const item = state.cart.find((i) => String(i.quickId || i.productId) === String(key));
  if (!item) return;
  item.isChecked = !item.isChecked;
  renderCart();
  autoSaveCart();
}
window.toggleCartItemCheck = toggleCartItemCheck;

function verifyCartItem() {
  const query = normalizeArabic(($('cartVerifySearch')?.value || '').trim());
  document.querySelectorAll('.cart-item-row').forEach((el) => {
    el.classList.remove('ring-2', 'ring-emerald-500', 'shadow-lg');
  });
  if (!query) return;
  const found = state.cart.find((item) => {
    const info = getCartItemInfo(item);
    return info && normalizeArabic(info.name).includes(query);
  });
  if (!found) return;
  const info = getCartItemInfo(found);
  const el = document.querySelector(`[data-cart-key="${CSS.escape(String(info.key))}"]`);
  if (!el) return;
  el.classList.add('ring-2', 'ring-emerald-500', 'shadow-lg');
  if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  clearTimeout(window._cartVerifyTimer);
  window._cartVerifyTimer = setTimeout(() => el.classList.remove('ring-2', 'ring-emerald-500', 'shadow-lg'), 1500);
}
window.verifyCartItem = verifyCartItem;

let selectedPosPaymentMode = 'cash';
function setPaidExact() { selectedPosPaymentMode = 'cash'; const input = $('posPaidAmount'); input.value = ''; input.placeholder = 'المبلغ المدفوع'; updatePaymentSummaryPreview(); }
function setCreditMode() { selectedPosPaymentMode = 'credit'; const input = $('posPaidAmount'); input.value = 0; input.placeholder = 'المبلغ المدفوع'; updatePaymentSummaryPreview(); }
function setPartialMode() {
  selectedPosPaymentMode = 'partial';
  const input = $('posPaidAmount');
  if (!input) return;
  input.value = '0';
  input.placeholder = 'أدخل مبلغ الدفعة الجزئية';
  updatePaymentSummaryPreview();
  input.focus();
  input.select();
}
window.setPaidExact = setPaidExact;
window.setCreditMode = setCreditMode;
window.setPartialMode = setPartialMode;

function parseEnteredSyp(rawStr, fallbackSyp) {
  const trimmed = String(rawStr || '').trim();
  if (trimmed === '') return fallbackSyp;
  const val = Math.max(0, toNum(trimmed));
  return state.displayCurrency === 'USD' ? usdToSyp(val) : roundMoney(val);
}
function isMobilePrintDevice() {
  const ua = String(navigator.userAgent || '');
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
}
const LOCAL_PRINT_QUEUE_KEY = 'ashour_print_queue';
function queueLocalPrintJob(inv) {
  try {
    const q = JSON.parse(localStorage.getItem(LOCAL_PRINT_QUEUE_KEY) || '[]');
    const list = (Array.isArray(q) ? q : []).filter(j => !j || String(j.id) !== String(inv.id));
    list.push(inv);
    localStorage.setItem(LOCAL_PRINT_QUEUE_KEY, JSON.stringify(list.slice(-40)));
  } catch (_) {}
}
async function flushLocalPrintQueue() {
  if (!navigator.onLine || !window.FireSync || typeof window.FireSync.sendPrintJobToCloud !== 'function') return;
  let q = [];
  try { q = JSON.parse(localStorage.getItem(LOCAL_PRINT_QUEUE_KEY) || '[]'); } catch (_) { q = []; }
  if (!Array.isArray(q) || !q.length) return;
  const left = [];
  for (const job of q) {
    let ok = false;
    try { ok = !!(await window.FireSync.sendPrintJobToCloud(job)); } catch (_) { ok = false; }
    if (ok) setPrintJobStatus(job.id, 'out', 'sent'); else left.push(job);
  }
  localStorage.setItem(LOCAL_PRINT_QUEUE_KEY, JSON.stringify(left));
}

/* ---------- سجل طلبات الطباعة + أيقونة الطباعة ---------- */
const PRINT_LOG_KEY = 'ashour_print_log';
const PRINT_LOG_MAX = 50;
const PRINT_STATUS = {
  queued:   { label: 'بانتظار الاتصال', cls: 'bg-amber-100 text-amber-800' },
  sent:     { label: 'أُرسلت للابتوب', cls: 'bg-emerald-100 text-emerald-800' },
  printing: { label: 'قيد الطباعة', cls: 'bg-blue-100 text-blue-800' },
  printed:  { label: 'تمت الطباعة', cls: 'bg-emerald-100 text-emerald-800' },
  dialog_closed: { label: 'انتهى مربع الطباعة', cls: 'bg-slate-100 text-slate-700' },
  failed:   { label: 'فشلت', cls: 'bg-rose-100 text-rose-800' }
};
function readPrintLog() {
  try { const a = JSON.parse(localStorage.getItem(PRINT_LOG_KEY) || '[]'); return Array.isArray(a) ? a : []; }
  catch (_) { return []; }
}
function writePrintLog(list) {
  try { localStorage.setItem(PRINT_LOG_KEY, JSON.stringify(list.slice(0, PRINT_LOG_MAX))); } catch (_) {}
}
function logPrintJob(inv, dir, status) {
  if (!inv || inv.id == null) return;
  const list = readPrintLog();
  const key = dir + ':' + inv.id;
  const idx = list.findIndex(x => x.key === key);
  if (idx >= 0) list.splice(idx, 1);
  list.unshift({ key, dir, invId: String(inv.id), clientName: inv.clientName || '', total: toNum(inv.total), ts: Date.now(), status });
  writePrintLog(list);
  updatePrintQueueBadge();
}
function setPrintJobStatus(invId, dir, status) {
  const list = readPrintLog();
  const j = list.find(x => x.key === dir + ':' + invId);
  if (!j) return;
  j.status = status;
  writePrintLog(list);
  updatePrintQueueBadge();
}
async function dispatchPrintJob(inv) {
  const job = { ...inv, printJobId: inv.printJobId || (String(inv.id) + '_' + Date.now()) };
  logPrintJob(job, 'out', 'queued');
  let ok = false;
  try {
    // Preserve the original laptop popup flow over LocalSync first.
    if (window.LocalSync && window.LocalSync.isEnabled() && window.LocalSync.connected) {
      ok = !!window.LocalSync.sendPrintJob(job);
    }
    // Use the cloud queue only when the direct device channel is unavailable.
    if (!ok && navigator.onLine && window.FireSync && typeof window.FireSync.sendPrintJobToCloud === 'function') {
      ok = !!(await window.FireSync.sendPrintJobToCloud(job));
    }
  } catch (_) { ok = false; }
  if (ok) setPrintJobStatus(job.id, 'out', 'sent'); else queueLocalPrintJob(job);
  return ok;
}
async function resendPrintJob(invId) {
  const inv = (state.invoices || []).find(i => String(i.id) === String(invId));
  if (!inv) return warn('غير متاحة', 'لم يتم العثور على الفاتورة', 'error');
  const ok = await dispatchPrintJob(inv);
  toast(ok ? 'أُعيد إرسال الفاتورة للطباعة' : 'تعذر الإرسال، ستُرسل عند عودة الاتصال', ok ? 'success' : 'warning');
}
function reprintFromPrintLog(invId) {
  const inv = (state.invoices || []).find(i => String(i.id) === String(invId));
  if (!inv) return warn('غير متاحة', 'لم يتم العثور على الفاتورة', 'error');
  if (window._recentlyPrinted) window._recentlyPrinted.delete(String(inv.id));
  printInvoiceByRemoteJob(inv);
}
function clearPrintLog() {
  try { localStorage.removeItem(PRINT_LOG_KEY); } catch (_) {}
  updatePrintQueueBadge();
  toast('تم مسح السجل', 'info');
}
function openPrintQueue() {
  const list = readPrintLog();
  const pending = list.filter(j => j.status === 'queued' || j.status === 'failed').length;
  const rows = list.map(j => {
    const st = PRINT_STATUS[j.status] || PRINT_STATUS.sent;
    const when = new Date(j.ts).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' });
    const dirLabel = j.dir === 'in' ? 'وارد من الهاتف' : 'مُرسل للابتوب';
    const act = j.dir === 'in'
      ? `<button type="button" onclick="Swal.close();reprintFromPrintLog('${esc(j.invId)}')" class="bg-slate-100 hover:bg-ashour hover:text-white px-2 py-1 rounded text-[11px] font-bold"><i class="fa-solid fa-print"></i></button>`
      : `<button type="button" onclick="Swal.close();resendPrintJob('${esc(j.invId)}')" class="bg-slate-100 hover:bg-ashour hover:text-white px-2 py-1 rounded text-[11px] font-bold"><i class="fa-solid fa-paper-plane"></i></button>`;
    return `<div class="flex items-center justify-between gap-2 border-b border-slate-100 py-2 text-xs">
      <div class="text-right min-w-0">
        <div class="font-bold text-slate-800 truncate">فاتورة ${esc(j.invId)} — ${esc(j.clientName || '')}</div>
        <div class="text-slate-500">${esc(dirLabel)} • ${esc(when)} • ${fmtCur(j.total)}</div>
      </div>
      <div class="flex items-center gap-1 flex-shrink-0">
        <span class="px-2 py-0.5 rounded text-[11px] font-bold ${st.cls}">${st.label}</span>${act}
      </div>
    </div>`;
  }).join('');
  const flushBtn = pending > 0
    ? `<button type="button" onclick="Swal.close();flushLocalPrintQueue()" class="w-full mb-2 bg-amber-100 text-amber-800 hover:bg-amber-200 rounded-lg py-1.5 text-xs font-bold">إرسال المعلّق الآن (${pending})</button>`
    : '';
  Swal.fire({
    title: 'طلبات الطباعة',
    html: `<div style="max-height:55vh;overflow:auto">${flushBtn}${rows || '<div class="text-center py-6 text-slate-400 text-sm font-bold">لا توجد طلبات طباعة</div>'}</div>`,
    showDenyButton: list.length > 0,
    denyButtonText: 'مسح السجل',
    confirmButtonText: 'إغلاق',
    confirmButtonColor: '#0F5C4E',
    denyButtonColor: '#64748b'
  }).then(r => { if (r.isDenied) clearPrintLog(); });
}
function updatePrintQueueBadge() {
  const list = readPrintLog();
  const d = new Date(); d.setHours(0, 0, 0, 0);
  const today = list.filter(x => x.ts >= d.getTime()).length;
  const pending = list.filter(x => x.status === 'queued' || x.status === 'failed' || x.status === 'printing').length;
  const n = pending > 0 ? pending : today;
  document.querySelectorAll('.pq-badge').forEach(el => {
    el.textContent = n > 99 ? '99+' : String(n);
    el.classList.toggle('hidden', n === 0);
    el.classList.toggle('bg-rose-600', pending > 0);
    el.classList.toggle('bg-blue-600', pending === 0);
  });
}
function ensurePrintQueueButtons() {
  if (document.querySelector('.pq-btn')) return;
  const make = (floating) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = 'طلبات الطباعة';
    b.className = 'pq-btn relative bg-white/20 hover:bg-white/30 text-white rounded-lg px-2.5 py-1.5 text-sm font-bold flex-shrink-0';
    if (floating) b.style.cssText = 'position:fixed;bottom:80px;left:12px;z-index:40;background:#0F5C4E;border-radius:9999px;width:44px;height:44px;box-shadow:0 2px 8px rgba(0,0,0,.3)';
    b.innerHTML = '<i class="fa-solid fa-print"></i><span class="pq-badge hidden absolute -top-1.5 -left-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] leading-[18px] text-center font-bold bg-blue-600 text-white"></span>';
    b.addEventListener('click', openPrintQueue);
    return b;
  };
  const anchors = ['currencyToggleBtn', 'currencyToggleBtnDesktop'].map(id => $(id)).filter(Boolean);
  if (anchors.length) anchors.forEach(a => a.parentNode.insertBefore(make(false), a));
  else document.body.appendChild(make(true));
}
window.openPrintQueue = openPrintQueue;
window.resendPrintJob = resendPrintJob;
window.reprintFromPrintLog = reprintFromPrintLog;
window.clearPrintLog = clearPrintLog;
function printLocalMobile() {
  if (_isPrinting) return;
  _isPrinting = true;
  setTimeout(() => {
    try { window.print(); } catch (_) {}
    _isPrinting = false;
  }, 120);
}
window.printLocalMobile = printLocalMobile;

function printThermal(invoiceId) {
  const invoice = (invoiceId && Array.isArray(state.invoices) && state.invoices.find(i => i.id === invoiceId)) || state.currentReceiptInv;
  if (!invoice) return Swal.fire('خطأ', 'لم يتم العثور على الفاتورة', 'error');

  const isMobile = isMobilePrintDevice();
  if (isMobile) {
    dispatchPrintJob(invoice).then(sent => {
      Swal.fire({
        title: sent ? 'تم إرسال طلب الطباعة' : 'تعذّر الوصول إلى اللابتوب',
        text: sent
          ? 'تم إرسال الفاتورة إلى طابور طباعة اللابتوب. تأكد أن صفحة النظام مفتوحة على اللابتوب وأنه متصل بالطابعة.'
          : 'لم يُرسل الطلب بعد. تم الاحتفاظ به في قائمة الطلبات المعلّقة؛ افتح النظام على اللابتوب واتصل بالإنترنت ثم أعد الإرسال من سجل طلبات الطباعة.',
        icon: sent ? 'success' : 'warning',
        confirmButtonText: 'حسناً',
        confirmButtonColor: '#0F5C4E'
      });
    });
    return;
  }
  // قفل: إذا كانت طباعة جارية الآن، لا تُرسل أمر طباعة ثانٍ
  if (_isPrinting) return;
  _isPrinting = true;
  setTimeout(() => {
    try { window.print(); } catch (_) {}
    _isPrinting = false;
  }, 100);
}
window.printThermal = printThermal;
function printInvoice(inv) {
  if (inv && typeof showReceiptModal === 'function') showReceiptModal(inv);
  setTimeout(() => printThermal(inv && inv.id), 450);
}
window.queueLocalPrintJob = queueLocalPrintJob;
window.flushLocalPrintQueue = flushLocalPrintQueue;
window.printInvoice = printInvoice;
window.addEventListener('online', () => { flushLocalPrintQueue(); });
setInterval(() => {
  if (navigator.onLine) flushLocalPrintQueue();
}, 15000);

function updatePaymentSummaryPreview() {
  const totals = cartTotals();
  const total = toNum(totals.total);
  const discount = toNum(totals.discount);
  const paid = parseEnteredSyp($('posPaidAmount')?.value, total);
  const paidRecorded = roundMoney(Math.min(paid, total));
  const remaining = Math.max(0, roundMoney(total - paidRecorded));
  const summaryValues = { posSummaryTotal: total, posSummaryDiscount: discount, posSummaryPaid: paid, posSummaryRemaining: remaining };
  Object.entries(summaryValues).forEach(([id, value]) => { const el = $(id); if (el) el.textContent = fmtCur(value); });
  if (paid >= total && total > 0) selectedPosPaymentMode = 'cash';
  else if (paid > 0) selectedPosPaymentMode = 'partial';
  else if (selectedPosPaymentMode !== 'partial') selectedPosPaymentMode = 'credit';
  const mode = selectedPosPaymentMode;
  const modeButtons = {
    cash: ['posPayCashBtn', 'bg-emerald-700 text-white ring-2 ring-emerald-300', 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'],
    partial: ['posPayPartialBtn', 'bg-amber-700 text-white ring-2 ring-amber-300', 'bg-amber-50 text-amber-800 hover:bg-amber-100'],
    credit: ['posPayCreditBtn', 'bg-rose-700 text-white ring-2 ring-rose-300', 'bg-rose-50 text-rose-800 hover:bg-rose-100']
  };
  Object.entries(modeButtons).forEach(([key, cfg]) => {
    const btn = $(cfg[0]); if (!btn) return;
    const base = 'flex-1 text-xs py-2 rounded-lg font-bold shadow-sm transition flex items-center justify-center gap-1';
    btn.className = base + ' ' + (mode === key ? cfg[1] : cfg[2]);
    btn.setAttribute('aria-pressed', mode === key ? 'true' : 'false');
  });
  const labelEl = $('posBalanceLabel'), valEl = $('posBalanceValue');
  if (!labelEl || !valEl) return;
  if (paid > total) {
    const excess = roundMoney(paid - total);
    const clientId = $('posClientSelect')?.value || 'c1';
    const oldInv = state.editingInvoiceId
      ? (state.invoices || []).find(i => String(i.id) === String(state.editingInvoiceId) && !i.isDeleted && i.status === 'active')
      : null;
    const prevDebt = (clientId && String(clientId) !== 'c1')
      ? Math.max(0, roundMoney(getClientRawBalance(clientId) - (oldInv && String(oldInv.clientId) === String(clientId) ? toNum(oldInv.remaining) : 0)))
      : 0;
    const toDebt = prevDebt > 0 ? roundMoney(Math.min(excess, prevDebt)) : 0;
    const changeToReturn = roundMoney(Math.max(0, excess - toDebt));
    if (toDebt > 0) {
      labelEl.textContent = 'فائض الدفعة:';
      valEl.textContent = `يُسدَّد من الدين ${fmtCur(toDebt)} | أعد للزبون ${fmtCur(changeToReturn)}`;
      valEl.className = 'text-amber-700 font-extrabold text-xs sm:text-sm';
    } else {
      labelEl.textContent = 'الباقي للزبون (أعده نقداً):';
      valEl.textContent = fmtCur(changeToReturn);
      valEl.className = 'text-emerald-700 font-bold';
    }
  } else {
    labelEl.textContent = 'المتبقي (دين):'; valEl.textContent = fmtCur(remaining);
    valEl.className = remaining > 0 ? 'text-rose-600 font-bold' : 'text-slate-700 font-bold';
  }
}
window.updatePaymentSummaryPreview = updatePaymentSummaryPreview;

function getDeviceCode() {
  let deviceId = '';
  try { deviceId = localStorage.getItem('ashour_device_id') || ''; } catch (_) { deviceId = ''; }
  if (!/^[A-Z](\d{1,2})?$/.test(deviceId)) {
    deviceId = 'A' + String(Math.floor(Math.random() * 89) + 10);
    try { localStorage.setItem('ashour_device_id', deviceId); } catch (_) {}
  }
  return deviceId;
}
function setDeviceCode(code) {
  const clean = String(code || '').trim().toUpperCase();
  if (!/^[A-Z](\d{1,2})?$/.test(clean)) return false;
  try { localStorage.setItem('ashour_device_id', clean); } catch (_) { return false; }
  const sel = $('settingsDeviceCodeSelect');
  if (sel) {
    if (!Array.from(sel.options).some(o => o.value === clean)) {
      const opt = document.createElement('option');
      opt.value = clean; opt.textContent = clean;
      sel.appendChild(opt);
    }
    sel.value = clean;
  }
  if (typeof toast === 'function') toast(`تم تعيين رمز هذا الجهاز: ${clean}`, 'success');
  return true;
}
window.getDeviceCode = getDeviceCode;
window.setDeviceCode = setDeviceCode;

function nextInvoiceNumber() {
  const deviceId = getDeviceCode();
  let counter = Number(state.invoiceCounter) || 0;
  (state.invoices || []).forEach((inv) => {
    const id = String(inv && inv.id || '');
    const match = id.match(/^AS-[A-Z](?:\d{1,2})?-(\d+)$/i) || id.match(/^AS-(\d+)$/i);
    if (match) counter = Math.max(counter, Number(match[1]));
  });
  if (counter < 2800) counter = 2800;
  const used = new Set((state.invoices || []).map((inv) => String(inv.id)));
  let id = '';
  do {
    counter += 1;
    id = `AS-${deviceId}-${String(counter).padStart(4, '0')}`;
  } while (used.has(id));
  state.invoiceCounter = counter;
  return id;
}

// تم حذف دوال المخزون نهائياً

async function _checkoutPOSInner(shouldPrint = true) {
  if (isCheckoutSubmitting) return;
  if (!state.cart.length) return warn('السلة فارغة', 'أضف منتجات أولاً');
  if (state.loadedOrderId) {
    const sourceOrder = (state.orders || []).find(o => o && String(o.id) === String(state.loadedOrderId));
    if (!sourceOrder || sourceOrder.isDeleted || (sourceOrder.status && sourceOrder.status !== 'pending')) {
      return warn('الطلب لم يعد متاحاً', 'الطلب حُذف أو حُوّل بالفعل. لم نحفظ فاتورة جديدة لتجنب البيع المكرر.', 'error');
    }
  }
  // نوع التسعيرة ظاهر على الشاشة ويُحفظ في الفاتورة دون نافذة تأكيد متكررة.
  const priceModeBadge = document.getElementById('posPriceTypeBadge');
  const currentPriceMode = priceModeBadge ? priceModeBadge.textContent.trim() : 'تجزئة';
  const rawSelectedClientId = String($('posClientSelect')?.value || '').trim();
  const explicitClient = rawSelectedClientId
    ? (state.clients || []).find(c => c && !c.isDeleted && String(c.id) === rawSelectedClientId)
    : null;
  if (rawSelectedClientId && !explicitClient) {
    return warn('تعذر تحديد الزبون', 'الزبون المختار غير موجود محلياً أو لم تكتمل مزامنته بعد. اختر الزبون يدوياً قبل حفظ الفاتورة حتى لا تُسجَّل على زبون خاطئ.', 'error');
  }
  const client = explicitClient || getSelectedPosClient();
  const { subtotal, total, discount, cost, priceDiscount, manualDiscount } = cartTotals();

  if (manualDiscount > subtotal) {
    return Swal.fire('خطأ', 'الخصم لا يمكن أن يكون أكبر من إجمالي الفاتورة!', 'error');
  }
  if (discount > 0 && subtotal > 0 && discount / subtotal > 0.2) {
    const confirmDiscount = await Swal.fire({
      icon: 'warning', title: 'خصم مرتفع جداً!',
      text: `الخصم ${fmtCur(discount)} (${roundMoney((discount / subtotal) * 100)}% من الفاتورة). هل أنت متأكد؟`,
      showCancelButton: true, confirmButtonText: 'نعم، متأكد', cancelButtonText: 'إلغاء', confirmButtonColor: '#d33'
    });
    if (!confirmDiscount.isConfirmed) return;
  }
  for (const item of state.cart) {
    const info = getCartItemInfo(item);
    if (!info) return warn('منتج محذوف', 'أزل المنتجات المحذوفة', 'error');
    if (!(info.unitPrice > 0)) return warn('سعر غير محدد', info.name, 'error');
  }

  // الفاتورة التي يجري تعديلها (إن وُجدت). لا نحول معرّف تعديل مفقوداً إلى بيع جديد.
  const oldInv = state.editingInvoiceId
    ? state.invoices.find(i => String(i.id) === String(state.editingInvoiceId) && !i.isDeleted && i.status === 'active')
    : null;
  if (state.editingInvoiceId && !oldInv) {
    return warn('تعذر تعديل الفاتورة', 'الفاتورة الأصلية لم تعد نشطة أو لم تتم مزامنتها. أوقفنا الحفظ حتى لا ننشئ فاتورة مكررة أو نغيّر رصيد الزبون خطأً.', 'error');
  }

  const paid = parseEnteredSyp($('posPaidAmount').value, total);
  const paidRecorded = roundMoney(Math.min(paid, total));
  const remaining = roundMoney(total - paidRecorded);
  const rawBalBefore = (client && String(client.id) !== 'c1')
    ? roundMoney(getClientRawBalance(client.id) - (oldInv && String(oldInv.clientId) === String(client.id) ? toNum(oldInv.remaining) : 0))
    : 0;
  const prevDebtForExcess = Math.max(0, rawBalBefore);
  const excessOverInvoice = paid > total ? roundMoney(paid - total) : 0;
  const debtPayFromExcess = (client && String(client.id) !== 'c1' && prevDebtForExcess > 0 && excessOverInvoice > 0)
    ? roundMoney(Math.min(excessOverInvoice, prevDebtForExcess))
    : 0;
  const changeGiven = roundMoney(Math.max(0, excessOverInvoice - debtPayFromExcess));

  if (remaining > 0 && client.id === 'c1') return warn('اختيار الزبون مطلوب', 'لتسجيل فاتورة آجلة، اختر زبوناً مسجلاً.', 'warning');
  if (client && toNum(client.creditLimit) > 0 && remaining > 0) {
    let currentBalance = getClientRawBalance(client.id);
    if (oldInv && oldInv.clientId === client.id) currentBalance = roundMoney(currentBalance - toNum(oldInv.remaining));
    if ((currentBalance + remaining) > toNum(client.creditLimit)) {
      const confirm = await Swal.fire({
        icon: 'warning',
        title: 'تجاوز الحد الائتماني!',
        text: `رصيد الزبون الحالي (${fmtCur(currentBalance)}) + المتبقي من الفاتورة (${fmtCur(remaining)}) يتجاوز الحد المسموح (${fmtCur(client.creditLimit)}). هل تريد المتابعة؟`,
        showCancelButton: true,
        confirmButtonText: 'متابعة البيع',
        cancelButtonText: 'إلغاء'
      });
      if (!confirm.isConfirmed) return;
    }
  }

  const saveBtns = [$('checkoutSaveBtn'), $('checkoutSaveOnlyBtn')].filter(Boolean);
  isCheckoutSubmitting = true;
  saveBtns.forEach(b => { b.disabled = true; });
  const prevInvs = [...state.invoices];
  let archivedOld = false;
  let oldInvoiceArchiveSnapshot = null;

  try {
    let convertedOrder = null, convertedOrderSnapshot = null;
    const items = state.cart.map(item => {
      const info = getCartItemInfo(item);
      return { productId: info.productId, name: info.name, qty: toNum(item.qty), price: info.unitPrice, cost: info.unitCost, originalPrice: info.originalPrice, total: calcLineTotal(info.unitPrice, item.qty), isQuickOnly: info.isQuickOnly };
    });
    const paymentType = remaining > 0 ? (paidRecorded > 0 ? 'partial' : 'debt') : 'cash';
    const priceModeLabel = getActivePriceType() === 'wholesale' ? 'جملة' : 'تجزئة';
    const invId = nextInvoiceNumber();

    // نطلب تأكيد المستخدم ثم ننفذ الأرشفة محلياً ونرفعها عبر مزامنة Firestore.
    if (oldInv) {
      const archiveResult = await requestSecureArchive('invoices', oldInv.id, {
        action: 'replace', replacementId: invId,
        auditType: 'تعديل فاتورة', auditDetails: `${oldInv.id} ← ${invId}`
      });
      if (!archiveResult || !archiveResult.ok) return;
      oldInvoiceArchiveSnapshot = {};
      ['isDeleted', 'deletedAt', 'deletedReason', 'replacedBy', 'updatedAt', '_localTs', '_isDirty'].forEach(k => {
        oldInvoiceArchiveSnapshot[k] = oldInv[k];
      });
    }

    const balanceSnapshotBefore = getClientRawBalance(client.id || 'c1');
    if (oldInv) {
      oldInv.isDeleted = true; oldInv.deletedAt = Date.now();
      oldInv.deletedReason = 'invoice_edited'; oldInv.replacedBy = invId;
      oldInv.updatedAt = Date.now(); oldInv._localTs = Date.now(); oldInv._isDirty = true;
      archivedOld = true;
    }
    const cashEditTs = Date.now();
    let cashBaselineInvoice = oldInv;
    const cashBaselineSeen = new Set();
    while (cashBaselineInvoice && cashBaselineInvoice.editedFrom && !cashBaselineSeen.has(String(cashBaselineInvoice.id))) {
      cashBaselineSeen.add(String(cashBaselineInvoice.id));
      const parentInvoice = state.invoices.find(x => String(x.id) === String(cashBaselineInvoice.editedFrom));
      if (!parentInvoice) break;
      cashBaselineInvoice = parentInvoice;
    }
    const cashPaidAtOriginal = oldInv
      ? roundMoney(oldInv.cashPaidAtOriginal != null ? toNum(oldInv.cashPaidAtOriginal) : (cashBaselineInvoice && cashBaselineInvoice.cashPaidAtOriginal != null ? toNum(cashBaselineInvoice.cashPaidAtOriginal) : toNum(cashBaselineInvoice ? cashBaselineInvoice.paid : oldInv.paid)))
      : paidRecorded;
    const cashAdjustments = oldInv && Array.isArray(oldInv.cashAdjustments)
      ? oldInv.cashAdjustments.slice()
      : [];
    const cashAdjustmentDelta = oldInv ? roundMoney(paidRecorded - toNum(oldInv.paid)) : 0;
    if (oldInv && Math.abs(cashAdjustmentDelta) >= 0.01) {
      cashAdjustments.push({
        id: 'cash_adj_' + invId + '_' + cashEditTs,
        ts: cashEditTs,
        date: nowStr(),
        amount: cashAdjustmentDelta,
        sourceInvoiceId: String(oldInv.id),
        reason: 'invoice_edit'
      });
      logAudit('تسوية نقدية لتعديل فاتورة', oldInv.id + ' ← ' + invId + ': ' + (cashAdjustmentDelta > 0 ? '+' : '') + fmtCur(cashAdjustmentDelta));
    }
    const inv = {
      id: invId, ts: Date.now(), date: nowStr(),
      clientId: String(client.id), clientName: client.name, priceMode: priceModeLabel, paymentType,
      items, discount, priceDiscount, manualDiscount, total,
      paid: paidRecorded, remaining, changeGiven,
      debtPaidFromExcess: debtPayFromExcess,
      debtClosed: remaining <= 0,
      profit: roundMoney(total - cost), status: 'active',
      exchangeRate: getRate(), exchangeRateUsd: sypToUsd(total),
      clientBalanceSnapshot: balanceSnapshotBefore,
      originalCashTs: oldInv ? (oldInv.originalCashTs || oldInv.ts || Date.now()) : Date.now(),
      cashPaidAtOriginal,
      cashAdjustments,
      isAdjustment: !!oldInv,
      _isDirty: true,
      _localTs: Date.now(),
      ...(oldInv ? { editedFrom: oldInv.id, originalDate: oldInv.originalDate || oldInv.date } : {})
    };
    state.invoices.push(inv);
    if (state.loadedOrderId) {
      convertedOrder = (state.orders || []).find(o => o && String(o.id) === String(state.loadedOrderId) && !o.isDeleted);
      if (convertedOrder && convertedOrder.status !== 'converted') {
        convertedOrderSnapshot = { status: convertedOrder.status, convertedAt: convertedOrder.convertedAt, convertedInvoiceId: convertedOrder.convertedInvoiceId, _isDirty: convertedOrder._isDirty, _localTs: convertedOrder._localTs };
        convertedOrder.status = 'converted'; convertedOrder.convertedAt = Date.now();
        convertedOrder.convertedInvoiceId = invId; convertedOrder._isDirty = true; convertedOrder._localTs = Date.now();
      }
    }
    let excessPayment = null;
    if (debtPayFromExcess > 0) {
      const excessPaymentUid = window.crypto && typeof window.crypto.randomUUID === 'function'
        ? window.crypto.randomUUID()
        : Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12);
      const balBeforePay = getClientDebt(client.id);
      const balAfterPay = roundMoney(Math.max(0, balBeforePay - debtPayFromExcess));
      const allocs = allocatePaymentToInvoices(client.id, debtPayFromExcess);
      excessPayment = {
        id: 'pay_' + invId + '_ex_' + excessPaymentUid,
        ts: Date.now() + 1,
        date: nowStr(),
        clientId: String(client.id),
        clientName: client.name,
        amount: debtPayFromExcess,
        method: 'نقدي (فائض فاتورة ' + invId + ')',
        balanceBefore: balBeforePay,
        balanceAfter: balAfterPay,
        notes: `سداد من فائض الفاتورة ${invId}`,
        invoiceId: invId,
        exchangeRate: getRate(),
        allocations: allocs,
        _isDirty: true,
        _localTs: Date.now()
      };
      state.payments.push(excessPayment);
      logAudit('تسديد دين من فائض فاتورة', `${client.name} سدد ${fmtCur(debtPayFromExcess)} من فائض ${invId}`);
    }

    let retChanges = [];
    let excessPaymentChanges = [];
    const prevSettledSnap = oldInv
      ? state.invoices
          .filter(i => i && (String(i.clientId) === String(oldInv.clientId) || String(i.clientId) === String(client.id)))
          .map(i => ({ inv: i, settled: i.settled, debtClosed: i.debtClosed }))
      : [];
    if (oldInv) {
      retChanges = archiveReturnsForInvoice(oldInv, 'invoice_edited');
      excessPaymentChanges = archiveExcessPaymentsForInvoice(oldInv, 'invoice_edited');
      recalculateClientAllocations(oldInv.clientId);
      if (String(oldInv.clientId) !== String(client.id)) recalculateClientAllocations(client.id);
    }
    logAudit('بيع فاتورة', `فاتورة ${inv.id} للزبون ${client.name} بمبلغ ${fmtCur(total)} — متبقٍ ${fmtCur(remaining)}`);
    if (oldInv) logAudit('تعديل فاتورة', `${oldInv.id} ← ${inv.id}`);

    const ok = await saveToStorage();
    if (!ok) {
      state.invoices = prevInvs;
      prevSettledSnap.forEach(s => {
        s.inv.settled = s.settled;
        s.inv.debtClosed = s.debtClosed;
      });
      if (archivedOld && oldInvoiceArchiveSnapshot) {
        ['isDeleted', 'deletedAt', 'deletedReason', 'replacedBy', 'updatedAt', '_localTs', '_isDirty'].forEach(k => {
          if (oldInvoiceArchiveSnapshot[k] === undefined) delete oldInv[k];
          else oldInv[k] = oldInvoiceArchiveSnapshot[k];
        });
      }
      if (typeof restoreArchivedReturns === 'function') restoreArchivedReturns(retChanges);
      if (typeof restoreArchivedExcessPayments === 'function') restoreArchivedExcessPayments(excessPaymentChanges);
      if (excessPayment) {
        if (typeof shiftAllocations === 'function') shiftAllocations(excessPayment.allocations, -1);
        state.payments.pop();
      }
      if (convertedOrder && convertedOrderSnapshot) {
        Object.keys(convertedOrderSnapshot).forEach(k => {
          if (convertedOrderSnapshot[k] === undefined) delete convertedOrder[k];
          else convertedOrder[k] = convertedOrderSnapshot[k];
        });
      }
      if (oldInv) {
        recalculateClientAllocations(oldInv.clientId);
        if (String(oldInv.clientId) !== String(client.id)) recalculateClientAllocations(client.id);
      }
      playSound('error');
      return;
    }
    if (window.AshourDB && typeof AshourDB.saveToArchive === 'function') {
      AshourDB.saveToArchive('invoices', inv).catch(() => {});
      if (oldInv) AshourDB.saveToArchive('invoices', oldInv).catch(() => {});
    }
    playSound('success');

    if (!shouldPrint) {
      toast(`تم حفظ الفاتورة ${inv.id}`);
    } else {
      try { showReceiptModal(inv); } catch (e) { console.error('Receipt error:', e); }
      const isMobile = isMobilePrintDevice();
      if (isMobile) {
        const sent = await dispatchPrintJob(inv);
        Swal.fire({
          title: 'تم الحفظ',
          text: sent
            ? 'حُفظت الفاتورة في حساب الزبون وأُرسلت للابتوب للطباعة.'
            : 'حُفظت الفاتورة في حساب الزبون، لكن تعذر إرسالها للابتوب.',
          icon: sent ? 'success' : 'warning',
          showCancelButton: true,
          confirmButtonText: 'تم',
          cancelButtonText: 'طباعة على هذا الهاتف',
          confirmButtonColor: '#0F5C4E',
          cancelButtonColor: '#475569'
        }).then(res => {
          if (res.dismiss === Swal.DismissReason.cancel) printLocalMobile();
        });
      } else {
        printInvoice(inv);
      }
    }
    clearCart();
    renderAll();
    if (typeof renderClientLedger === 'function') {
      try { renderClientLedger(client.id); } catch (_) {}
    }
    setTimeout(() => { const barcodeInput = document.getElementById('quickEntryInput'); if (barcodeInput) barcodeInput.focus(); }, 500);
  } catch (e) {
    console.error('checkout error:', e);
    warn('خطأ', 'حدث خطأ أثناء الحفظ: ' + (e.message || ''), 'error');
  } finally {
    setTimeout(() => { isCheckoutSubmitting = false; saveBtns.forEach(b => { b.disabled = false; }); }, 350);
  }
}
let _checkoutBusy = false;
async function checkoutPOS(shouldPrint = true) {
  if (_checkoutBusy) return; // منع الضغط المزدوج أثناء نوافذ التأكيد
  _checkoutBusy = true;
  try { return await _checkoutPOSInner(shouldPrint); }
  finally { _checkoutBusy = false; }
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
  const { subtotal, discount, manualDiscount, total } = cartTotals();
  const items = state.cart.map(item => {
    const info = getCartItemInfo(item);
    return { productId: info.productId, name: info.name, qty: toNum(item.qty), price: info.unitPrice, cost: info.unitCost, originalPrice: info.originalPrice, total: calcLineTotal(info.unitPrice, item.qty), isQuickOnly: info.isQuickOnly };
  });
  const order = { id: 'ORD-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 5).toUpperCase(), ts: Date.now(), date: nowStr(), clientId: client.id, clientName: client.name, dueDate: formVals.dueDate, dueTime: '', dueTs: new Date(formVals.dueDate + 'T12:00:00').getTime(), items, discount, manualDiscount, subtotal, total, notes: formVals.notes || '-', status: 'pending' };

  state.orders.push(order);
  logAudit('طلب', `طلب ${order.id} للزبون ${client.name} بقيمة ${fmtCur(total)}`);
  const ok = await saveToStorage();
  if (!ok) {
    state.orders.pop();
    return;
  }

  state.cart = [];
  if ($('posDiscount')) $('posDiscount').value = '';
  if ($('posPaidAmount')) $('posPaidAmount').value = '';
  state.posPriceOverride = null;
  updatePosPriceUI();
  updateOrdersBadge(); renderOrders();
  if (typeof renderAll === 'function') renderAll();
  playSound('success');
  showReceiptModal({ id: order.id, ts: order.ts, date: order.date, clientId: client.id, clientName: client.name, priceMode: 'طلب محجوز', items, discount, total, paid: 0, remaining: total, changeGiven: 0, clientBalanceSnapshot: typeof getClientRawBalance === 'function' ? getClientRawBalance(client.id || 'c1') : 0 });
  toast('تمت إضافة الطلب');
}
window.addCartToOrdersAndPrint = addCartToOrdersAndPrint;

function renderOrders() {
  updateOrdersBadge();
  const grid = $('ordersGrid'); if (!grid) return;
  const list = [...state.orders].filter(o => !o.isDeleted && o.status === 'pending').sort((a, b) => (a.dueTs||0) - (b.dueTs||0));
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
  const o = state.orders.find(x => x.id === orderId);
  if (!o || o.isDeleted || o.status === 'converted') return warn('الطلب غير متاح', 'هذا الطلب محوّل إلى فاتورة بالفعل أو لم يعد متاحاً.', 'warning');
  if (state.cart.length > 0) {
    const r = await Swal.fire({ title: 'استبدال السلة؟', text: 'يوجد أصناف. هل تريد استبدالها؟', icon: 'question', showCancelButton: true, confirmButtonColor: '#0F5C4E', cancelButtonColor: '#64748b', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
    if (!r.isConfirmed) return;
  }
  if (o.clientId && state.clients.some(c => c.id === o.clientId)) selectClientById(o.clientId, true);
  state.editingInvoiceId = null; state.loadedOrderId = o.id;
  state.cart = (o.items||[]).map(it => it.isQuickOnly ? { isQuickOnly: true, quickId: 'q_' + Date.now() + '_' + Math.random().toString(36).slice(2,5), name: it.name, price: toNum(it.price), cost: toNum(it.cost), qty: toNum(it.qty) } : { productId: it.productId, qty: toNum(it.qty), customPrice: toNum(it.price) });
  const orderSubtotal = sumList(o.items || [], it => calcLineTotal(it.price, it.qty));
  const orderManualDiscount = o.manualDiscount != null ? toNum(o.manualDiscount) : Math.max(0, roundMoney(orderSubtotal - toNum(o.total)));
  $('posDiscount').value = state.displayCurrency === 'USD' ? sypToUsd(orderManualDiscount) : orderManualDiscount;
  $('posPaidAmount').value = '';
  renderCart(); autoSaveCart(); switchTab('pos'); toast('تم تحميل الطلب مع الخصم');
}
window.loadOrderToPOS = loadOrderToPOS;

/* ---------- Server-authorized archive PIN ---------- */
function ensurePendingArchiveQueue() {
  if (!Array.isArray(state.pendingArchiveOps)) state.pendingArchiveOps = [];
  return state.pendingArchiveOps;
}

function applyServerArchiveResult(op, result) {
  const now = Number(result && result.archivedAt) || Date.now();
  const update = (collection, id, action) => {
    const item = (state[collection] || []).find(x => String(x.id) === String(id));
    if (!item) return;
    if (action === 'cancel') { item.status = 'cancelled'; item.cancelledAt = now; }
    else { item.isDeleted = true; item.deletedAt = now; item.deletedReason = op.action === 'replace' ? 'invoice_edited' : (result && result.relatedReason && op.collection === 'invoices' ? result.relatedReason : 'confirmed_archive'); if (op.action === 'replace' && op.replacementId) item.replacedBy = op.replacementId; }
    item._localTs = now; item._isDirty = true;
  };
  if (op.action === 'archive-company-product') {
    const company = (state.companies || []).find(x => String(x.id) === String(op.docId));
    if (company) {
      const ids = new Set((Array.isArray(company.archivedProductIds) ? company.archivedProductIds : []).map(String));
      ids.add(String(op.productId));
      company.archivedProductIds = Array.from(ids);
      company._localTs = now; company._isDirty = true;
    }
  } else {
    update(op.collection, op.docId, op.action);
  }
  if (result && result.relatedIds) {
    (result.relatedIds.returns || []).forEach(id => update('returns', id, 'archive'));
    (result.relatedIds.payments || []).forEach(id => update('payments', id, 'archive'));
    const reason = result.relatedReason;
    if (reason) {
      (result.relatedIds.returns || []).forEach(id => { const x = (state.returns || []).find(v => String(v.id) === String(id)); if (x) x.deletedReason = reason; });
      (result.relatedIds.payments || []).forEach(id => { const x = (state.payments || []).find(v => String(v.id) === String(id)); if (x) x.deletedReason = reason; });
    }
  }
  if (op.collection === 'invoices') {
    const inv = (state.invoices || []).find(x => String(x.id) === String(op.docId));
    if (inv && typeof recalculateClientAllocations === 'function') recalculateClientAllocations(inv.clientId);
  }
  if (op.collection === 'payments') {
    const pay = (state.payments || []).find(x => String(x.id) === String(op.docId));
    if (pay && typeof recalculateClientAllocations === 'function') recalculateClientAllocations(pay.clientId);
  }
  if (op.collection === 'returns') {
    const ret = (state.returns || []).find(x => String(x.id) === String(op.docId));
    if (ret && typeof recalculateClientAllocations === 'function') recalculateClientAllocations(ret.clientId);
  }
}

async function enqueuePendingArchive(op) {
  const queue = ensurePendingArchiveQueue();
  if (!queue.some(x => x.collection === op.collection && String(x.docId) === String(op.docId) && x.action === op.action && String(x.productId || '') === String(op.productId || ''))) {
    queue.push({ ...op, id: 'pending_archive_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), requestedAt: Date.now() });
    await saveToStorage({ touchTime: false });
  }
  toast('انقطع الإنترنت: حُفظ طلب الأرشفة محلياً، وسيُطلب رمز PIN عند عودة الاتصال.');
  return { queued: true };
}

async function confirmArchiveDeletion(title, detailsHtml) {
  const r = await Swal.fire({
    icon: 'warning',
    title: title || 'تأكيد الحذف (الأرشفة)',
    html: `<div style="text-align:right;font-size:13px">${detailsHtml || ''}<div style="margin-top:10px;font-weight:800;color:#be123c">اكتب كلمة «حذف» للتأكيد:</div></div>`,
    input: 'text',
    inputPlaceholder: 'حذف',
    showCancelButton: true,
    confirmButtonText: 'تأكيد الحذف',
    cancelButtonText: 'إلغاء',
    confirmButtonColor: '#e11d48',
    cancelButtonColor: '#64748b',
    inputValidator: value => String(value || '').trim() === 'حذف' ? null : 'يرجى كتابة كلمة «حذف» بدقة للتأكيد'
  });
  return !!r.isConfirmed;
}
window.confirmArchiveDeletion = confirmArchiveDeletion;

async function executePendingArchive(op) {
  return requestSecureArchive(op.collection, op.docId, op);
}

function _mutateLocalArchiveItem(op, now) {
  const list = state[op.collection];
  if (!Array.isArray(list)) return null;
  const item = list.find(x => x && String(x.id) === String(op.docId));
  if (!item) return null;
  const snap = {
    item,
    isDeleted: item.isDeleted,
    deletedAt: item.deletedAt,
    status: item.status,
    _localTs: item._localTs,
    updatedAt: item.updatedAt,
    _isDirty: item._isDirty,
    archivedProductIds: Array.isArray(item.archivedProductIds) ? [...item.archivedProductIds] : item.archivedProductIds
  };
  if (op.action === 'cancel') {
    item.status = 'cancelled';
  } else if (op.action === 'archive-company-product') {
    const pid = String(op.productId || '');
    if (!Array.isArray(item.archivedProductIds)) item.archivedProductIds = [];
    if (pid && !item.archivedProductIds.includes(pid)) item.archivedProductIds.push(pid);
  } else {
    item.isDeleted = true;
    item.deletedAt = now;
  }
  item._localTs = now;
  item.updatedAt = now;
  item._isDirty = true;
  return snap;
}

function _restoreLocalArchiveSnap(snap) {
  if (!snap || !snap.item) return;
  const it = snap.item;
  if (snap.isDeleted === undefined) delete it.isDeleted; else it.isDeleted = snap.isDeleted;
  if (snap.deletedAt === undefined) delete it.deletedAt; else it.deletedAt = snap.deletedAt;
  if (snap.status === undefined) delete it.status; else it.status = snap.status;
  if (snap._localTs === undefined) delete it._localTs; else it._localTs = snap._localTs;
  if (snap.updatedAt === undefined) delete it.updatedAt; else it.updatedAt = snap.updatedAt;
  if (snap._isDirty === undefined) delete it._isDirty; else it._isDirty = snap._isDirty;
  if (snap.archivedProductIds === undefined) delete it.archivedProductIds; else it.archivedProductIds = snap.archivedProductIds;
}

async function requestSecureArchive(collection, docId, options = {}) {
  const op = { collection, docId: String(docId), action: options.action || 'archive', replacementId: options.replacementId || null, productId: options.productId || null, productIndex: options.productIndex == null ? null : options.productIndex, auditType: options.auditType || 'أرشفة سجل', auditDetails: options.auditDetails || '' };
  if (op.action === 'replace') {
    const confirmation = await Swal.fire({
      icon: 'question',
      title: 'تأكيد تعديل الفاتورة',
      text: 'سيتم حفظ التعديلات كفاتورة جديدة مع الاحتفاظ بالنسخة الأصلية في الأرشيف. هل تريد المتابعة؟',
      showCancelButton: true,
      confirmButtonText: 'نعم، تعديل الفاتورة',
      cancelButtonText: 'إلغاء',
      confirmButtonColor: '#0F5C4E',
      cancelButtonColor: '#64748b'
    });
    return confirmation.isConfirmed ? { ok: true, local: true } : { ok: false, cancelled: true };
  }
  const now = Date.now();
  const targetInv = collection === 'invoices' ? (state.invoices || []).find(x => x && String(x.id) === String(op.docId)) : null;
  const linkedRetChanges = (targetInv && (op.action === 'cancel' || op.action === 'archive') && typeof archiveReturnsForInvoice === 'function')
    ? archiveReturnsForInvoice(targetInv, op.action === 'cancel' ? 'invoice_cancelled' : 'invoice_archived') : [];
  const linkedPayChanges = (targetInv && (op.action === 'cancel' || op.action === 'archive') && typeof archiveExcessPaymentsForInvoice === 'function')
    ? archiveExcessPaymentsForInvoice(targetInv, op.action === 'cancel' ? 'invoice_cancelled' : 'invoice_archived') : [];
  const snap = _mutateLocalArchiveItem(op, now);
  if (!snap) {
    if (typeof restoreArchivedReturns === 'function') restoreArchivedReturns(linkedRetChanges);
    if (typeof restoreArchivedExcessPayments === 'function') restoreArchivedExcessPayments(linkedPayChanges);
    return { ok: false };
  }
  if ((collection === 'invoices' || collection === 'payments' || collection === 'returns') && snap.item.clientId && typeof recalculateClientAllocations === 'function') {
    recalculateClientAllocations(snap.item.clientId);
  }
  logAudit(op.auditType, op.auditDetails);
  const saved = await saveToStorage();
  if (!saved) {
    _restoreLocalArchiveSnap(snap);
    if (typeof restoreArchivedReturns === 'function') restoreArchivedReturns(linkedRetChanges);
    if (typeof restoreArchivedExcessPayments === 'function') restoreArchivedExcessPayments(linkedPayChanges);
    if ((collection === 'invoices' || collection === 'payments' || collection === 'returns') && snap.item.clientId && typeof recalculateClientAllocations === 'function') {
      recalculateClientAllocations(snap.item.clientId);
    }
    return { ok: false };
  }
  return { ok: true, local: true };
}

async function requestSecureArchiveBatch(collection, ids, options = {}) {
  const uniqueIds = [...new Set((ids || []).map(String))];
  if (!uniqueIds.length) return { ok: true };
  const now = Date.now();
  const snaps = [];
  const clientIds = new Set();
  for (const id of uniqueIds) {
    const snap = _mutateLocalArchiveItem({ collection, docId: id, action: 'archive' }, now);
    if (snap) {
      snaps.push(snap);
      if (snap.item.clientId) clientIds.add(String(snap.item.clientId));
    }
  }
  if ((collection === 'invoices' || collection === 'payments' || collection === 'returns') && typeof recalculateClientAllocations === 'function') {
    clientIds.forEach(cid => recalculateClientAllocations(cid));
  }
  logAudit(options.auditType || 'أرشفة سجلات', options.auditDetails || '');
  const saved = await saveToStorage();
  if (!saved) {
    snaps.forEach(_restoreLocalArchiveSnap);
    if ((collection === 'invoices' || collection === 'payments' || collection === 'returns') && typeof recalculateClientAllocations === 'function') {
      clientIds.forEach(cid => recalculateClientAllocations(cid));
    }
    return { ok: false };
  }
  return { ok: true, local: true };
}

function queuePendingInvoiceEditRestore(invoiceId, replacementId) {
  if (!Array.isArray(state.pendingInvoiceEditRestores)) state.pendingInvoiceEditRestores = [];
  const id = String(invoiceId), replacement = String(replacementId);
  if (!state.pendingInvoiceEditRestores.some(x => String(x.invoiceId) === id && String(x.replacementId) === replacement)) {
    state.pendingInvoiceEditRestores.push({ invoiceId: id, replacementId: replacement, requestedAt: Date.now() });
  }
  if (window.AshourDB && typeof AshourDB.save === 'function') AshourDB.save(state).catch(() => {});
}

let _flushingInvoiceEditRestores = false;
async function flushPendingInvoiceEditRestores() {
  // Cloud Functions removed: invoice edit rollback runs locally.
  if (Array.isArray(state.pendingInvoiceEditRestores) && state.pendingInvoiceEditRestores.length) {
    state.pendingInvoiceEditRestores = [];
  }
}
window.flushPendingInvoiceEditRestores = flushPendingInvoiceEditRestores;

let _flushingArchiveQueue = false;
async function flushPendingArchives() {
  if (_flushingArchiveQueue || !navigator.onLine || !window.firebase || !firebase.auth().currentUser) return;
  const queue = ensurePendingArchiveQueue();
  if (!queue.length) return;
  _flushingArchiveQueue = true;
  try {
    while (queue.length && navigator.onLine) {
      const op = queue[0];
      const ok = await confirmArchiveDeletion('تأكيد تنفيذ طلب أرشفة معلّق', `<div>المجموعة: <b>${esc(op.collection || '')}</b></div><div>السجل: <b>${esc(op.docId || '')}</b></div>`);
      if (!ok) break;
      try {
        await executePendingArchive(op);
        queue.shift();
        await saveToStorage({ touchTime: false });
        toast('تم تنفيذ طلب الأرشفة المعلّق.');
      } catch (e) {
        console.error('flushPendingArchives', e);
        await warn('تعذر تنفيذ الطلب المعلّق', (e && e.message) || 'تحقق من الاتصال ثم أعد المحاولة.', 'error');
        break;
      }
    }
  } finally {
    _flushingArchiveQueue = false;
  }
}
window.flushPendingArchives = flushPendingArchives;
window.addEventListener('online', () => setTimeout(async () => { await flushPendingInvoiceEditRestores(); }, 800));
if (window.firebaseAuth && typeof window.firebaseAuth.onAuthStateChanged === 'function') {
  window.firebaseAuth.onAuthStateChanged(user => {
    if (user) setTimeout(async () => {
      await flushPendingInvoiceEditRestores();
    }, 1200);
  });
}
setTimeout(async () => {
  if (window.firebaseAuth && window.firebaseAuth.currentUser) {
    await flushPendingInvoiceEditRestores();
  }
}, 2500);
/* ---------- End server-authorized archive PIN ---------- */

async function softDeleteItem(arrName, id, auditType, describe) {
  const item = (state[arrName] || []).find(x => String(x.id) === String(id));
  if (!item || item.isDeleted) return false;
  const result = await requestSecureArchive(arrName, id, {
    auditType,
    auditDetails: typeof describe === 'function' ? describe(item) : String(describe || '')
  });
  return !!(result && result.ok);
}

function confirmArchive(title) {
  return Swal.fire({ title, text: 'تبقى محفوظة في السجل والسحابة ولا تُحسب في الأرقام.', icon: 'warning', showCancelButton: true, confirmButtonColor: '#d33', cancelButtonColor: '#3085d6', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
}

function deleteOrder(orderId) {
  confirmArchive('أرشفة الطلب؟').then(async r => {
    if (!r.isConfirmed) return;
    if (await softDeleteItem('orders', orderId, 'أرشفة طلب', o => 'طلب ' + o.id)) { renderOrders(); toast('تمت الأرشفة'); }
  });
}
window.deleteOrder = deleteOrder;
function updateOrdersBadge() {
  const n = (state.orders || []).filter(o => !o.isDeleted && o.status === 'pending').length;
  const b = $('ordersBadge'); if (!b) return;
  if (n > 0) { b.textContent = n; b.classList.remove('hidden'); } else b.classList.add('hidden');
}

/* ---------- الباركود ---------- */
let html5QrCode = null, currentScanTarget = 'quickEntryInput';
let barcodeLoopActive = false;
let barcodeStream = null;
let scanBusy = false;
let multiScanMode = false;
let _lastMultiCode = '';
let _lastMultiAt = 0;
let _multiScanCount = 0;

function flashScannerPulse(ok = true) {
  const reader = $('barcode-reader');
  if (!reader) return;
  reader.style.transition = 'box-shadow 0.15s ease';
  reader.style.boxShadow = ok ? '0 0 0 4px #10b981, inset 0 0 24px rgba(16,185,129,0.45)' : '0 0 0 4px #ef4444, inset 0 0 24px rgba(239,68,68,0.45)';
  setTimeout(() => { if (reader) reader.style.boxShadow = ''; }, 320);
}

function updateMultiScanBadge() {
  const b = $('multiScanCountBadge');
  if (b) b.textContent = _multiScanCount > 0 ? `تم مسح: ${_multiScanCount}` : '';
}

function ensureMultiScanToggle(modal) {
  if (!modal || $('multiScanToggleBtn')) return;
  const cancelBtn = modal.querySelector('button[onclick*="closeBarcodeScanner"]');
  const box = modal.querySelector('.bg-slate-900') || modal.firstElementChild;
  if (!box) return;
  const wrap = document.createElement('label');
  wrap.className = 'flex items-center justify-between gap-2 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-200 cursor-pointer';
  wrap.innerHTML = '<span><i class="fa-solid fa-layer-group text-emerald-400"></i> مسح متعدد (إضافة سريعة بدون إغلاق) <span id="multiScanCountBadge" class="mr-1 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px]"></span></span><input type="checkbox" id="multiScanToggleBtn" class="w-4 h-4 accent-emerald-500">';
  const inp = wrap.querySelector('input');
  inp.checked = multiScanMode;
  inp.addEventListener('change', () => {
    multiScanMode = inp.checked;
    _multiScanCount = 0;
    updateMultiScanBadge();
    toast(multiScanMode ? 'تم تفعيل المسح المتعدد' : 'تم إيقاف المسح المتعدد', 'info');
  });
  if (cancelBtn && cancelBtn.parentNode === box) box.insertBefore(wrap, cancelBtn);
  else box.appendChild(wrap);
}

function stopBarcodeStream() {
  barcodeLoopActive = false;
  if (barcodeStream) {
    barcodeStream.getTracks().forEach((track) => { try { track.stop(); } catch (_) {} });
    barcodeStream = null;
  }
}

async function openBarcodeScanner(targetId = 'quickEntryInput') {
  currentScanTarget = targetId || 'quickEntryInput';
  await closeBarcodeScanner();
  const modal = $('barcodeScannerModal');
  const scannerContainer = $('barcode-reader');
  if (!modal || !scannerContainer) return;
  _multiScanCount = 0;
  ensureMultiScanToggle(modal);
  updateMultiScanBadge();
  const toggleWrap = $('multiScanToggleBtn')?.closest('label');
  if (toggleWrap) toggleWrap.style.display = currentScanTarget === 'prodBarcodeInput' ? 'none' : 'flex';
  modal.classList.remove('hidden');
  modal.style.display = 'flex';
  scannerContainer.innerHTML = '';

  if ('BarcodeDetector' in window) {
    try {
      const barcodeDetector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'code_128', 'upc_a', 'upc_e', 'qr_code'] });
      barcodeStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
      const video = document.createElement('video');
      video.srcObject = barcodeStream;
      video.setAttribute('playsinline', 'true');
      video.muted = true;
      video.autoplay = true;
      video.style.width = '100%';
      video.style.background = '#000';
      scannerContainer.appendChild(video);
      await video.play();
      barcodeLoopActive = true;
      (async function detectLoop() {
        while (barcodeLoopActive && barcodeStream) {
          try {
            if (video.readyState >= 2) {
              const barcodes = await barcodeDetector.detect(video);
              if (barcodes.length > 0) {
                await deliverScannedCode(barcodes[0].rawValue);
                if (!barcodeLoopActive) break;
              }
            }
          } catch (e) { console.error(e); }
          await new Promise(r => setTimeout(r, 150));
        }
      })();
      return;
    } catch (err) {
      console.warn('Google BarcodeDetector failed, falling back to html5-qrcode', err);
      stopBarcodeStream();
      scannerContainer.innerHTML = '';
    }
  }

  try {
    const formats = window.Html5QrcodeSupportedFormats || {};
    const formatsToSupport = [formats.EAN_13, formats.EAN_8, formats.CODE_128, formats.UPC_A, formats.UPC_E, formats.QR_CODE].filter((v) => v != null);
    html5QrCode = new Html5Qrcode('barcode-reader', formatsToSupport.length ? { formatsToSupport } : undefined);
    await html5QrCode.start(
      { facingMode: 'environment' },
      { fps: 15, qrbox: { width: 260, height: 100 }, aspectRatio: 16/9, experimentalFeatures: { useBarCodeDetectorIfSupported: true } },
      (decodedText) => { deliverScannedCode(decodedText); },
      () => {}
    );
  } catch (err) {
    console.error(err);
    warn('خطأ', 'تعذر تشغيل الكاميرا', 'error');
    await closeBarcodeScanner();
  }
}
window.openBarcodeScanner = openBarcodeScanner;

async function deliverScannedCode(text) {
  if (!text) return;
  const code = normScanCode(text);
  if (!code) return;
  if (currentScanTarget === 'prodBarcodeInput') {
    if (scanBusy) return;
    scanBusy = true;
    try {
      await closeBarcodeScanner();
      playSound('scan');
      const field = $('prodBarcodeInput');
      if (field) {
        const cur = splitBarcodes(field.value);
        if (!cur.includes(code)) cur.push(code);
        field.value = cur.join(', ');
      }
      toast('تم قراءة الباركود');
    } finally {
      setTimeout(() => { scanBusy = false; }, 700);
    }
    return;
  }
  const product = findProductByCode(code);
  if (!product) {
    if (!deliverScannedCode._unknownAt) deliverScannedCode._unknownAt = Date.now();
    if (Date.now() - deliverScannedCode._unknownAt < 1200) return;
    deliverScannedCode._unknownAt = 0;
    if (scanBusy) return;
    scanBusy = true;
    try {
      await closeBarcodeScanner();
      playSound('error');
      Swal.fire('غير موجود', 'هذا الباركود غير مسجل أو غير مطابق', 'warning');
    } finally {
      setTimeout(() => { scanBusy = false; }, 700);
    }
    return;
  }
  deliverScannedCode._unknownAt = 0;
  const now = Date.now();
  if (multiScanMode) {
    if (_lastMultiCode === code && (now - _lastMultiAt) < 1400) return;
    _lastMultiCode = code;
    _lastMultiAt = now;
    const res = resolveProductPricing(product, getSelectedPosClient(), state.posPriceOverride);
    if (!(res.price > 0)) {
      playSound('error');
      toast(`حدّد سعر ${product.name} أولاً`, 'warning');
      return;
    }
    playSound('scan');
    flashScannerPulse(true);
    _multiScanCount += 1;
    updateMultiScanBadge();
    try { if (navigator.vibrate) navigator.vibrate(80); } catch (_) {}
    commitCartQty(product, 1);
    toast(`+1 ${product.name}`);
    return;
  }
  if (scanBusy) return;
  scanBusy = true;
  try {
    await closeBarcodeScanner();
    playSound('scan');
    try { if (navigator.vibrate) navigator.vibrate(80); } catch (_) {}
    const res = resolveProductPricing(product, getSelectedPosClient(), state.posPriceOverride);
    if (!(res.price > 0)) {
      playSound('error');
      Swal.fire({ icon: 'info', title: 'السعر غير محدد', text: 'حدّد سعر ' + product.name + ' أولاً.', confirmButtonColor: '#0F5C4E' }).then(() => openProductModal(product.id));
      return;
    }
    if (typeof window.openQtyPad === 'function') window.openQtyPad(product);
    else {
      const ask = await Swal.fire({
        title: 'اختر العدد',
        html: '<b>' + esc(product.name) + '</b><br><span class="text-sm text-slate-500">السعر: ' + fmtCur(res.price) + '</span>',
        input: 'number', inputValue: 1, inputAttributes: { min: 0.01, step: 'any' },
        showCancelButton: true, confirmButtonText: 'أضف للسلة', cancelButtonText: 'إلغاء', confirmButtonColor: '#0F5C4E'
      });
      if (ask.isConfirmed) commitCartQty(product, ask.value);
    }
  } finally {
    setTimeout(() => { scanBusy = false; }, 400);
  }
}
window.deliverScannedCode = deliverScannedCode;
window.handleBarcodeScanSuccess = deliverScannedCode;

async function closeBarcodeScanner() {
  stopBarcodeStream();
  if (html5QrCode) {
    try { await html5QrCode.stop(); } catch (_) {}
    try { await html5QrCode.clear(); } catch (_) {}
    html5QrCode = null;
  }
  const box = $('barcode-reader');
  if (box) box.innerHTML = '';
  const m = $('barcodeScannerModal');
  if (m) { m.classList.add('hidden'); m.style.display = 'none'; }
}
window.closeBarcodeScanner = closeBarcodeScanner;

// تم حذف البيع السريع نهائياً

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
  const tokens = search ? search.split(' ').filter(Boolean) : [];
  const list = getIndexedProducts().filter(entry => (!cat || entry.item.category === cat) && (!tokens.length || tokens.every(t => entry.hay.includes(t)))).map(e => e.item);
  if ($('prodCountBadge')) $('prodCountBadge').textContent = fmt(list.length);
  const body = $('productsTableBody');
  if (!body) return;
  if (!list.length) {
    body.innerHTML = `<tr><td colspan="7" class="p-6 text-center text-slate-500 font-bold"><i class="fa-solid fa-box-open text-3xl mb-2 block opacity-50"></i>لا توجد منتجات مطابقة للبحث</td></tr>`;
    return;
  }
  body.innerHTML = list.map(p => {
    return `<tr class="hover:bg-slate-50 border-b border-slate-100">
      <td class="p-2 md:p-3 hidden md:table-cell text-ashour font-bold">${esc(p.sku||'-')}<br><span class="text-[11px] text-slate-500 font-normal">${esc(p.barcode||'')}</span></td>
      <td class="p-2 md:p-3 font-bold text-slate-800 text-sm">${esc(p.name)}</td>
      <td class="p-2 md:p-3 hidden md:table-cell"><span class="bg-slate-100 text-slate-700 px-2 py-0.5 rounded text-[11px]">${esc(p.category||'-')}</span></td>
      <td class="p-2 md:p-3 hidden md:table-cell text-amber-700">${fmtCur(p.cost)}</td>
      <td class="p-2 md:p-3 font-bold text-emerald-700 text-sm">${fmtCur(p.retailPrice)}</td>
      <td class="p-2 md:p-3 hidden sm:table-cell text-slate-600">${fmtCur(p.wholesalePrice)}</td>
      <td class="p-2 md:p-3 text-center"><div class="flex justify-center gap-1">
        <button onclick="openProductModal('${esc(p.id)}')" class="bg-indigo-50 text-indigo-600 hover:bg-indigo-100 p-2 rounded-lg" title="تعديل"><i class="fa-solid fa-pen text-xs"></i></button>
        <button onclick="deleteProduct('${esc(p.id)}')" class="bg-rose-50 text-rose-600 hover:bg-rose-100 p-2 rounded-lg" title="حذف"><i class="fa-solid fa-trash text-xs"></i></button>
      </div></td>
    </tr>`;
  }).join('');
}

function openProductModal(prodId = null) {
  $('prodEditId').value = prodId || '';
  updateProductCurrencyUI('SYP');
  if (prodId) {
    const p = state.products.find(x => x.id === prodId); if (!p) return;
    $('productModalTitle').textContent = 'تعديل منتج';
    $('prodSkuInput').value = p.sku || ''; $('prodBarcodeInput').value = p.barcode || '';
    $('prodNameInput').value = p.name || ''; $('prodCatInput').value = p.category || '';

    $('prodCostInput').value = toNum(p.cost) || '';
    $('prodRetailInput').value = toNum(p.retailPrice) || '';
    $('prodWholesaleInput').value = toNum(p.wholesalePrice) || '';
  } else {
    $('productModalTitle').textContent = 'إضافة منتج';
    $('prodSkuInput').value = generateUniqueSku();
    $('prodBarcodeInput').value = ''; $('prodNameInput').value = '';
    $('prodCatInput').value = '';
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
  const cur = $('prodInputCurrency').value || 'SYP';
  const toSyp = (v) => { const n = toNum(v); return cur === 'USD' ? usdToSyp(n) : roundMoney(n); };

  const rawCost = toNum($('prodCostInput').value);
  const rawRetail = toNum($('prodRetailInput').value);
  const rawWholesale = toNum($('prodWholesaleInput').value);
  if (rawCost < 0 || rawRetail < 0 || rawWholesale < 0) {
    return Swal.fire('خطأ', 'السعر والتكلفة لا يمكن أن يكونا سالبين', 'error');
  }

  const cost = toSyp(rawCost);
  let retail = toSyp(rawRetail);
  let wholesale = toSyp(rawWholesale);
  if (!(retail > 0) && wholesale > 0) retail = wholesale;
  if (!(wholesale > 0) && retail > 0) wholesale = retail;
  if (!name) return warn('خطأ', 'أدخل اسم المنتج');
  if (retail <= 0 && wholesale <= 0) return warn('خطأ', 'أدخل سعراً واحداً على الأقل');
  if (!sku) sku = generateUniqueSku();
  const dup = state.products.find(p => p.sku === sku && p.id !== editId);
  if (dup) return warn('كود مكرر', `الكود ${sku} مستخدم: ${dup.name}`, 'error');
  if (barcode !== '') {
    const newCodes = splitBarcodes(barcode);
    const db = state.products.find(p => !p.isDeleted && p.id !== editId && splitBarcodes(p.barcode).some(c => newCodes.includes(c)));
    if (db) return Swal.fire('خطأ', `أحد الباركودات مستخدم مسبقاً للمنتج: ${db.name}`, 'error');
  }
  const normName = normalizeArabic(name);
  const sameName = state.products.find(p => !p.isDeleted && p.id !== editId && normalizeArabic(p.name).trim() === normName);
  if (sameName) {
    const conf = await Swal.fire({
      title: 'المنتج موجود مسبقاً!',
      text: `يوجد منتج بنفس الاسم (${name}). هل تريد المتابعة وإضافته كمنتج منفصل؟`,
      icon: 'warning', showCancelButton: true, confirmButtonText: 'نعم، متابعة', cancelButtonText: 'إلغاء', confirmButtonColor: '#0F5C4E'
    });
    if (!conf.isConfirmed) return;
  }
  let prev = null;
  if (editId) {
    const p = state.products.find(x => x.id === editId); if (!p) return;
    prev = { ...p };
    Object.assign(p, { sku, barcode, name, category, cost, retailPrice: retail, wholesalePrice: wholesale, _localTs: Date.now(), _isDirty: true });
    logAudit('تعديل منتج', name);
  } else {
    const newId = Date.now().toString();
    state.products.push({ id: newId, sku, barcode, name, category, cost, retailPrice: retail, wholesalePrice: wholesale, _localTs: Date.now(), _isDirty: true });
    logAudit('إضافة منتج', `${name} (كود: ${sku})`);
  }
  const ok = await saveToStorage();
  if (!ok) { if (editId && prev) { const p = state.products.find(x => x.id === editId); if (p) Object.assign(p, prev); } else state.products.pop(); return; }
  closeModal('productModal');
  refreshCategoryWidgets(); renderAll(); playSound('success'); toast('تم الحفظ');
  if (!editId) setTimeout(() => { openProductModal(); const cat = $('prodCatInput'); if (cat) cat.value = category; setTimeout(() => $('prodNameInput')?.focus(), 50); }, 400);
}
window.saveProduct = saveProduct;

async function deleteProduct(id) {
  const pIndex = state.products.findIndex(p => p.id === id);
  if (pIndex === -1) return;

  const confirm = await Swal.fire({
    title: 'تأكيد الأرشفة',
    text: 'سيتم أرشفة المنتج ولن يظهر في الكاشير ولا في جدول المنتجات. ويبقى محفوظاً في السحابة.',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#d97706',
    cancelButtonColor: '#64748b',
    confirmButtonText: 'أرشفة',
    cancelButtonText: 'إلغاء'
  });
  if (!confirm.isConfirmed) return;

  const deletedProduct = state.products[pIndex];
  const secureResult = await requestSecureArchive('products', id, { auditType: 'أرشفة منتج', auditDetails: deletedProduct ? deletedProduct.name : id });
  if (!secureResult || !secureResult.ok) return;
  const prevCart = [...(state.cart || [])];
  state.cart = state.cart.filter(i => i.productId !== id);
  if (typeof renderAll === 'function') renderAll();
  Swal.fire('تم', 'تمت أرشفة المنتج وحفظ التغيير', 'success');
}
window.deleteProduct = deleteProduct;

async function openQuickProductModal(prefill = '') {
  const { value: formValues } = await Swal.fire({
    title: 'إضافة منتج سريع',
    html: `
      <input id="swal-q-name" class="swal2-input" placeholder="اسم المنتج">
      <input id="swal-q-cost" type="number" step="any" class="swal2-input" placeholder="سعر الشراء (التكلفة)">
      <input id="swal-q-price" type="number" step="any" class="swal2-input" placeholder="سعر البيع">
    `,
    focusConfirm: false,
    showCancelButton: true,
    confirmButtonText: 'إضافة للسلة',
    cancelButtonText: 'إلغاء',
    confirmButtonColor: '#0F5C4E',
    didOpen: () => {
      const nameEl = document.getElementById('swal-q-name');
      if (nameEl && prefill) nameEl.value = String(prefill);
    },
    preConfirm: () => {
      const name = document.getElementById('swal-q-name').value.trim();
      const cost = parseFloat(document.getElementById('swal-q-cost').value);
      const price = parseFloat(document.getElementById('swal-q-price').value);
      if (!name || Number.isNaN(cost) || Number.isNaN(price) || cost < 0 || !(price > 0)) {
        Swal.showValidationMessage('يرجى إدخال الاسم وسعر الشراء وسعر بيع أكبر من صفر');
        return false;
      }
      return { name, cost, price };
    }
  });

  if (!formValues) return;
  const price = state.displayCurrency === 'USD' ? usdToSyp(formValues.price) : roundMoney(formValues.price);
  const cost = state.displayCurrency === 'USD' ? usdToSyp(formValues.cost) : roundMoney(formValues.cost);
  state.cart.push({
    isQuickOnly: true,
    quickId: 'q_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
    name: formValues.name,
    price,
    cost,
    qty: 1,
    barcode: ''
  });
  playSound('add');
  if (typeof renderCart === 'function') renderCart(true);
  if (typeof autoSaveCart === 'function') autoSaveCart();
  toast('تمت إضافة 1 × ' + formValues.name);
}
window.openQuickProductModal = openQuickProductModal;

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
      const headers = parseCSVLine(lines[0], sep).map(h => normalizeArabic(String(h || '').trim().toLowerCase()));
      const findIdx = (keys) => headers.findIndex(h => keys.some(k => h.includes(normalizeArabic(k))));
      const nameIdx = findIdx(['name', 'اسم', 'الصنف']);
      // سعر الجملة أولاً حتى لا يلتقط عمود «سعر الجملة» كلمة «سعر»
      const wholesaleIdx = headers.findIndex(h => h.includes('جمله') || h.includes('جملة') || h.includes('wholesale'));
      const retailIdx = headers.findIndex(h => h.includes('تجزئه') || h.includes('تجزئة') || h.includes('retail') || h === 'سعر' || h === 'السعر' || h === 'price');
      const costIdx = findIdx(['cost', 'تكلفه']);
      const barcodeIdx = findIdx(['barcode', 'باركود']);
      const skuIdx = findIdx(['sku', 'كود']);
      const catIdx = findIdx(['category', 'تصنيف', 'فئه']);
      let added = 0, skipped = 0;
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCSVLine(lines[i], sep);
        const name = nameIdx >= 0 ? cols[nameIdx] : cols[0];
        if (!name || !String(name).trim()) { skipped++; continue; }
        const barcode = barcodeIdx >= 0 ? String(cols[barcodeIdx] || '').trim() : '';
        const sku = skuIdx >= 0 && cols[skuIdx] ? String(cols[skuIdx]).trim() : generateUniqueSku();
        if (state.products.some(p => (sku && p.sku === sku) || (barcode && p.barcode === barcode))) { skipped++; continue; }
        state.products.push({
          id: 'csv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          sku, barcode,
          name: String(name).trim(),
          category: catIdx >= 0 && cols[catIdx] ? String(cols[catIdx]).trim() : 'مواد غذائية',
          cost: costIdx >= 0 ? roundMoney(toNum(normalizeArabic(cols[costIdx]).replace(/[,٬\s]/g, ''))) : 0,
          retailPrice: roundMoney(retailIdx > -1 ? toNum(normalizeArabic(cols[retailIdx]).replace(/[,٬\s]/g, '')) : 0),
          wholesalePrice: roundMoney(wholesaleIdx > -1 ? toNum(normalizeArabic(cols[wholesaleIdx]).replace(/[,٬\s]/g, '')) : (retailIdx > -1 ? toNum(normalizeArabic(cols[retailIdx]).replace(/[,٬\s]/g, '')) : 0)),
          _localTs: Date.now()
        });
        added++;
      }
      await saveToStorage(); refreshCategoryWidgets(); renderAll(); playSound('success');
      Swal.fire({ icon: 'success', title: 'تم الاستيراد', html: `أضيف <b>${added}</b> — تم تجاهل <b>${skipped}</b>`, confirmButtonColor: '#0F5C4E' });
    } catch (err) { warn('خطأ', err.message, 'error'); }
  };
  reader.readAsText(file, 'UTF-8');
}
window.importProductsCSV = importProductsCSV;

/* ---------- بيانات تجريبية ---------- */
async function loadDemoData() {
  const r = await Swal.fire({ title: 'بيانات تجريبية؟', text: 'سيتم إضافة 8 منتجات.', icon: 'question', showCancelButton: true, confirmButtonColor: '#7c3aed', cancelButtonColor: '#64748b', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
  if (!r.isConfirmed) return;
  const demos = [
    { name:'بسكويت شاي 100غ', category:'بسكويت', cost:500, retailPrice:750, wholesalePrice:650 },
    { name:'شيبس كبير', category:'شيبس', cost:800, retailPrice:1200, wholesalePrice:1000 },
    { name:'عصير برتقال 1L', category:'عصائر ومشروبات', cost:1500, retailPrice:2000, wholesalePrice:1800 },
    { name:'علكة نعناع', category:'سكاكر وعلكة', cost:300, retailPrice:500, wholesalePrice:400 },
    { name:'قهوة عربية 250غ', category:'قهوة', cost:3000, retailPrice:4500, wholesalePrice:4000 },
    { name:'أرز مصري 1كغ', category:'مواد غذائية', cost:2000, retailPrice:2800, wholesalePrice:2500 },
    { name:'سكر أبيض 1كغ', category:'مواد غذائية', cost:1800, retailPrice:2500, wholesalePrice:2200 },
    { name:'ماء معدني 1.5L', category:'عصائر ومشروبات', cost:400, retailPrice:600, wholesalePrice:500 }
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
  const count = (state.heldInvoices || []).filter(h => h && !h.isDeleted && !h.restoredAt).length;
  if (count > 0) { btn.classList.remove('hidden'); if ($('heldCount')) $('heldCount').textContent = count; }
  else btn.classList.add('hidden');
}

let _holdInvoiceBusy = false;
async function holdCurrentInvoice() {
  if (_holdInvoiceBusy) return;
  if (!state.cart.length) return warn('السلة فارغة', 'أضف منتجات أولاً');
  if (!Array.isArray(state.heldInvoices)) state.heldInvoices = [];
  _holdInvoiceBusy = true;
  const { total, manualDiscount } = cartTotals();
  const held = {
    id: 'HOLD-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    ts: Date.now(), date: nowStr(),
    cart: JSON.parse(JSON.stringify(state.cart)),
    clientId: $('posClientSelect').value, clientName: $('selectedClientText').textContent,
    discount: $('posDiscount').value, paid: $('posPaidAmount').value,
    manualDiscountSyp: manualDiscount,
    paidSyp: parseEnteredSyp($('posPaidAmount').value, total),
    displayCurrency: state.displayCurrency,
    editingInvoiceId: state.editingInvoiceId || null,
    loadedOrderId: state.loadedOrderId || null,
    posPriceOverride: state.posPriceOverride, total
  };
  const auditLength = Array.isArray(state.auditLog) ? state.auditLog.length : 0;
  try {
    state.heldInvoices.push(held);
    logAudit('تعليق فاتورة', `${held.cart.length} صنف — ${fmtCur(total)}`);
    const saved = await saveToStorage();
    if (!saved) {
      state.heldInvoices = state.heldInvoices.filter(x => x !== held);
      if (Array.isArray(state.auditLog)) state.auditLog.splice(auditLength);
      updateHeldInvoicesBadge();
      return;
    }
    // لا نفرغ السلة إلا بعد تأكيد نجاح الحفظ المحلي.
    clearCart();
    updateHeldInvoicesBadge(); playSound('success');
    toast(`تم تعليق الفاتورة (${state.heldInvoices.filter(h => h && !h.isDeleted).length} معلّقة)`);
    setTimeout(() => $('quickEntryInput')?.focus(), 300);
  } finally {
    _holdInvoiceBusy = false;
  }
}
window.holdCurrentInvoice = holdCurrentInvoice;

function openHeldInvoicesModal() {
  const list = (state.heldInvoices || []).map((h, idx) => ({ h, idx })).filter(x => x.h && !x.h.isDeleted && !x.h.restoredAt);
  if (!list.length) return warn('لا يوجد', 'لا توجد فواتير معلّقة', 'info');
  $('heldInvoicesList').innerHTML = list.map(({ h, idx }) => `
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
  const h = (state.heldInvoices || [])[idx]; if (!h || h.isDeleted) return;

  // لا نحوّل عملية تعديل/طلب إلى بيع جديد إذا اختفى أصلها أو حُوّلت بالفعل.
  if (h.editingInvoiceId) {
    if (state.displayCurrency === 'USD') {
      return warn('بدّل العملة أولاً', 'استرجاع فاتورة بغرض تعديلها يتطلب عرض الليرة السورية. بدّل العملة ثم أعد الاسترجاع.', 'warning');
    }
    const original = (state.invoices || []).find(i =>
      String(i.id) === String(h.editingInvoiceId) && !i.isDeleted && i.status === 'active');
    if (!original) return warn('تعذر استرجاع التعديل', 'الفاتورة الأصلية لم تعد نشطة. أوقفنا الاسترجاع حتى لا تُنشأ فاتورة مكررة أو يتغير رصيد الزبون.', 'error');
  }
  if (h.loadedOrderId) {
    const order = (state.orders || []).find(o => o && String(o.id) === String(h.loadedOrderId));
    if (!order || order.isDeleted || (order.status && order.status !== 'pending')) {
      return warn('الطلب لم يعد متاحاً', 'الطلب حُذف أو حُوّل بالفعل. لم نسترجعه حتى لا يُباع مرتين.', 'error');
    }
  }

  if (state.cart.length > 0) {
    const r = await Swal.fire({
      title: 'استبدال السلة الحالية؟', text: 'السلة الحالية غير فارغة.',
      icon: 'question', showCancelButton: true,
      confirmButtonColor: '#0F5C4E', cancelButtonColor: '#64748b',
      confirmButtonText: 'نعم، استبدل', cancelButtonText: 'إلغاء'
    });
    if (!r.isConfirmed) return;
  }

  const previous = {
    cart: state.cart, editingInvoiceId: state.editingInvoiceId, loadedOrderId: state.loadedOrderId,
    posPriceOverride: state.posPriceOverride, clientId: $('posClientSelect')?.value || 'c1',
    discount: $('posDiscount').value, paid: $('posPaidAmount').value,
    heldMeta: { restoredAt: h.restoredAt, consumedAt: h.consumedAt, _localTs: h._localTs, _isDirty: h._isDirty, updatedAt: h.updatedAt }
  };

  // اختيار الزبون قبل وضع السلة المسترجعة؛ onPosClientChange يمسح customPrice
  // من السلة الحالية، لذلك يجب ألا نضع أصناف الفاتورة قبل هذا الاستدعاء.
  if (h.clientId && state.clients.some(c => String(c.id) === String(h.clientId))) {
    selectClientById(h.clientId, true);
  }
  state.cart = JSON.parse(JSON.stringify(h.cart || []));
  state.editingInvoiceId = h.editingInvoiceId || null;
  state.loadedOrderId = h.loadedOrderId || null;
  state.posPriceOverride = h.posPriceOverride || null;

  const heldDiscountSyp = h.manualDiscountSyp != null
    ? toNum(h.manualDiscountSyp)
    : (h.displayCurrency === 'USD' ? usdToSyp(h.discount) : toNum(h.discount));
  const heldPaidSyp = h.paidSyp != null
    ? toNum(h.paidSyp)
    : (h.displayCurrency === 'USD' ? usdToSyp(h.paid) : toNum(h.paid));
  $('posDiscount').value = state.displayCurrency === 'USD' ? sypToUsd(heldDiscountSyp) : roundMoney(heldDiscountSyp);
  $('posPaidAmount').value = state.displayCurrency === 'USD' ? sypToUsd(heldPaidSyp) : roundMoney(heldPaidSyp);

  h.restoredAt = Date.now(); h.consumedAt = h.restoredAt; touchItem(h);
  const saved = await saveToStorage();
  if (!saved) {
    ['restoredAt','consumedAt','_localTs','_isDirty','updatedAt'].forEach(k => {
      if (previous.heldMeta[k] === undefined) delete h[k]; else h[k] = previous.heldMeta[k];
    });
    state.editingInvoiceId = previous.editingInvoiceId;
    state.loadedOrderId = previous.loadedOrderId; state.posPriceOverride = previous.posPriceOverride;
    $('posDiscount').value = previous.discount; $('posPaidAmount').value = previous.paid;
    if (previous.clientId && state.clients.some(c => String(c.id) === String(previous.clientId))) selectClientById(previous.clientId, true);
    state.cart = JSON.parse(JSON.stringify(previous.cart || []));
    updatePosPriceUI(); renderCart(); updateHeldInvoicesBadge(); return;
  }
  updatePosPriceUI(); renderCart(); updateHeldInvoicesBadge();
  toast('تم استرجاع الفاتورة');
}
window.restoreHeldInvoice = restoreHeldInvoice;

async function deleteHeldInvoice(idx) {
  const h = (state.heldInvoices || [])[idx];
  if (!h || h.isDeleted || h.restoredAt) return;
  const result = await requestSecureArchive('heldInvoices', h.id, { auditType: 'أرشفة فاتورة معلقة', auditDetails: String(h.id) });
  if (result && result.ok) { updateHeldInvoicesBadge(); openHeldInvoicesModal(); toast('تمت أرشفة الفاتورة المعلقة'); }
}
window.deleteHeldInvoice = deleteHeldInvoice;

/* ============================================================
   🔥 اختصارات لوحة المفاتيح الشاملة
   ============================================================ */
function openShortcutsHelp() { openModal('shortcutsHelpModal'); }
window.openShortcutsHelp = openShortcutsHelp;

document.addEventListener('keydown', (e) => {
  const activeTag = document.activeElement?.tagName;
  const isInInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
  const pinVisible = $('pinOverlay') && !$('pinOverlay').classList.contains('hidden');

  if (pinVisible) {
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); pressPin(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); enteredPin = enteredPin.slice(0, -1); updatePinDots(); }
    else if (e.key === 'Enter') { e.preventDefault(); submitPin(); }
    else if (e.key === 'Escape') { e.preventDefault(); clearPin(); }
    return;
  }

  if (e.key === 'Escape') {
    if ($('barcodeScannerModal') && !$('barcodeScannerModal').classList.contains('hidden')) { closeBarcodeScanner(); return; }
    const openMod = MODAL_IDS.find(id => $(id) && !$(id).classList.contains('hidden'));
    if (openMod) { closeModal(openMod); return; }
  }

  if (e.key === 'F2') { e.preventDefault(); switchTab('pos'); setTimeout(() => { $('quickEntryInput')?.focus(); $('quickEntryInput')?.select(); }, 80); return; }
  if (e.key === 'F4') { e.preventDefault(); switchTab('pos'); openQuickProductModal(); return; }
  if (e.key === 'F6') { e.preventDefault(); openHeldInvoicesModal(); return; }
  if (e.key === 'F10') { e.preventDefault(); holdCurrentInvoice(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key === '/') { e.preventDefault(); openShortcutsHelp(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); checkoutPOS(); return; }

  if (e.key === 'F7') {
    e.preventDefault();
    const clientId = $('posClientSelect')?.value;
    if (!clientId || clientId === 'c1') {
      Swal.fire('تنبيه', 'يجب اختيار زبون مسجل لحفظ الفاتورة كآجل (دين).', 'warning');
      $('posClientSearch')?.focus();
      return;
    }
    if (!state.cart.length) return warn('السلة فارغة', 'أضف منتجات أولاً');
    $('posPaidAmount').value = 0;
    updatePaymentSummaryPreview();
    checkoutPOS(true);
    return;
  }
  if (e.key === 'F8') {
    e.preventDefault();
    if (!state.cart.length) return;
    const { total } = cartTotals();
    if (!(total > 0)) return;
    // منع فقدان الليرات عند العرض بالدولار: ترك الحقل فارغاً يعني دفع كامل المبلغ بالليرة تماماً
    $('posPaidAmount').value = '';
    updatePaymentSummaryPreview();
    checkoutPOS(true);
    return;
  }

  if (!isInInput) {
    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      if (state.cart.length) { const last = state.cart[state.cart.length - 1]; updateCartQty(last.quickId || last.productId, 1); playSound('add'); toast('+1'); }
    } else if (e.key === '-') {
      e.preventDefault();
      if (state.cart.length) { const last = state.cart[state.cart.length - 1]; updateCartQty(last.quickId || last.productId, -1); playSound('add'); toast('−1'); }
    } else if (e.key === 'Delete') {
      e.preventDefault();
      if (state.cart.length) { const last = state.cart.pop(); renderCart(); autoSaveCart(); toast(`حُذف ${getCartItemInfo(last)?.name || 'صنف'}`); }
    }
  }
});
/* ==========================================================================
   app.js — مركز عاشور — الجزء 2/2
   ========================================================================== */

/* ---------- الزبائن ---------- */
let currentClientFilter = 'all';
function filterClients(type, btn) {
  currentClientFilter = type || 'all';
  document.querySelectorAll('.filter-btn').forEach((b) => {
    b.className = 'filter-btn bg-slate-100 text-slate-700 hover:bg-slate-200 px-3 py-1.5 rounded-lg';
  });
  if (btn) btn.className = 'filter-btn bg-slate-800 text-white px-3 py-1.5 rounded-lg';
  renderClientsGrid();
}
window.filterClients = filterClients;

let _clientsRenderLimit = 60;

function buildClientGridStats() {
  const invoiceSums = new Map(), directSums = new Map(), paymentSums = new Map(), returnSums = new Map();
  const openCounts = new Map(), oldestDebt = new Map(), lastInvoiceTs = new Map(), lastPaymentTs = new Map();
  const add = (map, id, value) => { const key = String(id); map.set(key, roundMoney((map.get(key) || 0) + toNum(value))); };
  const setMin = (map, id, value) => {
    const key = String(id);
    const parsed = Number(value);
    const v = Number.isFinite(parsed) ? parsed : Infinity;
    const current = map.has(key) ? map.get(key) : Infinity;
    map.set(key, Math.min(current, v));
  };
  const setMax = (map, id, value) => { const key = String(id), v = Number(value) || 0; map.set(key, Math.max(map.get(key) || 0, v)); };

  (state.clients || []).forEach(client => {
    if (!client || client.isDeleted || client.id == null) return;
    const id = String(client.id);
    if (Math.max(0, roundMoney(toNum(client.openingDebt) - toNum(client.openingDebtSettled))) > 0) {
      openCounts.set(id, (openCounts.get(id) || 0) + 1);
      setMin(oldestDebt, id, 0);
    }
  });
  (state.invoices || []).forEach(inv => {
    if (!inv || inv.isDeleted || inv.clientId == null) return;
    const id = String(inv.clientId);
    if (inv.status === 'active') {
      add(invoiceSums, id, inv.remaining);
      const outstanding = invOutstanding(inv);
      if (outstanding > 0) {
        openCounts.set(id, (openCounts.get(id) || 0) + 1);
        setMin(oldestDebt, id, inv.ts);
      }
    }
    if (inv.status !== 'cancelled') setMax(lastInvoiceTs, id, inv.ts);
  });
  (state.directSales || []).forEach(sale => {
    if (!sale || sale.isDeleted || sale.clientId == null) return;
    const id = String(sale.clientId);
    add(directSums, id, sale.remaining);
    if (directSaleOutstanding(sale) > 0) {
      openCounts.set(id, (openCounts.get(id) || 0) + 1);
      setMin(oldestDebt, id, sale.ts);
    }
  });
  (state.payments || []).forEach(payment => {
    if (!payment || payment.isDeleted || payment.clientId == null) return;
    const id = String(payment.clientId);
    add(paymentSums, id, payment.amount);
    setMax(lastPaymentTs, id, payment.ts);
  });
  (state.returns || []).forEach(ret => {
    if (!ret || ret.isDeleted || ret.clientId == null) return;
    add(returnSums, ret.clientId, ret.refundType === 'cash' ? toNum(ret.debtApplied) : toNum(ret.amount));
  });
  const balances = new Map();
  (state.clients || []).forEach(client => {
    if (!client || client.id == null) return;
    const id = String(client.id);
    balances.set(id, roundMoney(toNum(client.openingDebt) + (invoiceSums.get(id) || 0) + (directSums.get(id) || 0) - (paymentSums.get(id) || 0) - (returnSums.get(id) || 0)));
  });
  return { balances, openCounts, oldestDebt, lastInvoiceTs, lastPaymentTs };
}

function renderClientsGrid(expand = false) {
  if (expand) _clientsRenderLimit += 60; else _clientsRenderLimit = 60;
  const search = normalizeArabic(($('clientSearch')?.value || '').trim());
  const grid = $('clientsGrid');
  if (!grid) return;
  const stats = buildClientGridStats();
  const balanceOf = id => stats.balances.get(String(id)) || 0;
  let clients = (state.clients || []).filter(c => c && c.id !== 'c1' && !c.isDeleted);
  if (currentClientFilter === 'debt') clients = clients.filter(c => balanceOf(c.id) > 0);
  else if (currentClientFilter === 'wholesale') clients = clients.filter(c => c.type === 'wholesale');
  else if (currentClientFilter === 'retail') clients = clients.filter(c => c.type !== 'wholesale');
  if (search) {
    const hayMap = new Map(getIndexedClients().map(e => [String(e.item.id), e.hay]));
    const tokens = search.split(' ').filter(Boolean);
    const searchDigits = search.replace(/\D/g, '');
    clients = clients.filter(c => {
      const h = hayMap.get(String(c.id)) || normalizeArabic(c.name + ' ' + (c.phone || ''));
      const phoneDigits = String(c.phone || '').replace(/\D/g, '');
      if (searchDigits && searchDigits.length >= 3 && phoneDigits.endsWith(searchDigits)) return true;
      if (searchDigits && searchDigits.length >= 4 && phoneDigits.includes(searchDigits)) return true;
      return tokens.every(t => h.includes(t));
    });
  }
  // رتب أصحاب الديون حسب أقدم فاتورة مفتوحة دون إعادة مسح جميع الفواتير لكل زبون.
  clients.sort((a, b) => {
    const aBal = balanceOf(a.id), bBal = balanceOf(b.id);
    const aDebt = aBal > 0, bDebt = bBal > 0;
    if (aDebt !== bDebt) return aDebt ? -1 : 1;
    const aAge = stats.oldestDebt.has(String(a.id)) ? stats.oldestDebt.get(String(a.id)) : Infinity;
    const bAge = stats.oldestDebt.has(String(b.id)) ? stats.oldestDebt.get(String(b.id)) : Infinity;
    if (aAge !== bAge) return aAge - bAge;
    return bBal - aBal;
  });
  const visibleClients = clients.slice(0, _clientsRenderLimit);
  grid.innerHTML = visibleClients.map(c => {
    const balance = balanceOf(c.id);
    const openInvs = stats.openCounts.get(String(c.id)) || 0;
    const lastInvTs = stats.lastInvoiceTs.get(String(c.id)) || 0;
    const lastPayTs = stats.lastPaymentTs.get(String(c.id)) || 0;
    const lastInv = lastInvTs ? new Date(lastInvTs).toLocaleDateString('ar-EG') : 'لا يوجد';
    const lastPay = lastPayTs ? new Date(lastPayTs).toLocaleDateString('ar-EG') : 'لا يوجد';
    const debtClass = balance > 0 ? 'text-rose-600' : 'text-emerald-600';
    return `
      <div class="bg-white border rounded-2xl p-3 shadow-sm hover:shadow-md transition">
        <div class="flex justify-between items-start mb-2">
          <div>
            <h3 class="font-bold text-base text-slate-800">${esc(c.name)}</h3>
            <p class="text-xs text-slate-500 font-semibold mt-0.5">${esc(c.phone || 'لا يوجد هاتف')}</p>
          </div>
          <span class="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-bold">${c.type === 'wholesale' ? 'جملة' : 'تجزئة'}</span>
        </div>
        <div class="grid grid-cols-2 gap-2 text-xs font-bold mb-3 border-t pt-2">
          <div><span class="text-slate-500 block text-[10px]">الدين</span><span class="${debtClass}">${fmtCur(balance)}</span></div>
          <div><span class="text-slate-500 block text-[10px]">مستحقات مفتوحة</span><span class="text-amber-600">${openInvs}</span></div>
          <div><span class="text-slate-500 block text-[10px]">آخر فاتورة</span><span>${esc(lastInv)}</span></div>
          <div><span class="text-slate-500 block text-[10px]">آخر دفعة</span><span>${esc(lastPay)}</span></div>
        </div>
        <div class="flex gap-1">
          <button onclick="openClientLedger('${esc(c.id)}')" class="flex-1 bg-ashour hover:bg-ashour-dark text-white py-1.5 rounded-lg text-xs font-bold"><i class="fa-solid fa-file-invoice"></i> كشف</button>
          <button onclick="quickPayClient('${esc(c.id)}')" class="bg-emerald-50 text-emerald-700 hover:bg-emerald-100 px-2 py-1.5 rounded-lg text-xs font-bold" title="تسديد سريع"><i class="fa-solid fa-money-bill-wave"></i> تسديد</button>
          <button onclick="openCustomPricesModal('${esc(c.id)}')" class="bg-purple-50 text-purple-700 hover:bg-purple-100 px-2 py-1.5 rounded-lg text-xs font-bold"><i class="fa-solid fa-tags"></i></button>
          <button onclick="openClientModal('${esc(c.id)}')" class="bg-indigo-50 text-indigo-700 hover:bg-indigo-100 px-2 py-1.5 rounded-lg text-xs font-bold"><i class="fa-solid fa-pen"></i></button>
        </div>
      </div>`;
  }).join('');
  if (clients.length > visibleClients.length) {
    const remaining = clients.length - visibleClients.length;
    grid.innerHTML += `<div class="col-span-full text-center py-4"><button onclick="renderClientsGrid(true)" class="bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 px-5 py-2 rounded-xl text-xs font-extrabold">عرض ${Math.min(60, remaining)} زبون إضافي (${visibleClients.length} من ${clients.length})</button></div>`;
  }
  if (!clients.length) grid.innerHTML = `<div class="col-span-full text-center py-8 text-slate-400 text-sm font-bold">لا يوجد زبائن</div>`;
  const totalDebt = clients.reduce((sum, c) => sum + Math.max(0, balanceOf(c.id)), 0);
  const wholesaleN = clients.filter(c => c.type === 'wholesale').length;
  const summary = $('clientSummaryCards');
  if (summary) {
    summary.innerHTML = `
      <div class="bg-slate-50 border rounded-xl p-2"><span class="text-slate-500 block text-[10px]">إجمالي الزبائن</span><span class="text-ashour">${clients.length}</span></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-2"><span class="text-rose-500 block text-[10px]">إجمالي الديون</span><span class="text-rose-700">${fmtCur(totalDebt)}</span></div>
      <div class="bg-amber-50 border border-amber-200 rounded-xl p-2"><span class="text-amber-700 block text-[10px]">جملة</span><span class="text-amber-800">${wholesaleN}</span></div>
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2"><span class="text-emerald-700 block text-[10px]">تجزئة</span><span class="text-emerald-800">${clients.length - wholesaleN}</span></div>`;
  }
}

let _clientEditSnapshot = null;
function openClientModal(clientId = null) {
  $('clientEditId').value = clientId || '';
  if (clientId) {
    const c = state.clients.find(x => String(x.id) === String(clientId)); if (!c) return;
    $('clientModalTitle').textContent = 'تعديل زبون'; $('clientNameInput').value = c.name || '';
    document.querySelectorAll('input[name="clientTypeRadio"]').forEach(r => r.checked = (r.value === (c.type||'retail')));
    $('clientPhoneInput').value = c.phone || ''; $('clientAddressInput').value = c.address || '';
    // العرض بعملة الواجهة، والقيم المخزنة تبقى بالليرة دائماً
    $('clientOpeningInput').value = roundMoney(toNum(c.openingDebt));
    $('clientCreditLimitInput').value = roundMoney(toNum(c.creditLimit) || 0);
    _clientEditSnapshot = {
      id: String(c.id),
      openingRaw: toNum(c.openingDebt),
      creditRaw: toNum(c.creditLimit),
      openingDisplay: String($('clientOpeningInput').value),
      creditDisplay: String($('clientCreditLimitInput').value)
    };
  } else {
    $('clientModalTitle').textContent = 'إضافة زبون'; $('clientNameInput').value = '';
    document.querySelectorAll('input[name="clientTypeRadio"]').forEach(r => r.checked = (r.value === 'retail'));
    $('clientPhoneInput').value = ''; $('clientAddressInput').value = ''; $('clientOpeningInput').value = '0';
    $('clientCreditLimitInput').value = '0';
    _clientEditSnapshot = null;
  }
  openModal('clientModal');
}
window.openClientModal = openClientModal;

async function saveClient() {
  const editId = $('clientEditId').value;
  const name = $('clientNameInput').value.trim();
  const type = document.querySelector('input[name="clientTypeRadio"]:checked')?.value || 'retail';
  const phone = $('clientPhoneInput').value.trim();
  const address = $('clientAddressInput').value.trim();
  const openingInput = String($('clientOpeningInput').value ?? '');
  const creditInput = String($('clientCreditLimitInput')?.value ?? '');
  const openingRaw = toNum(openingInput);
  const openingDebt = roundMoney(openingRaw);
  const creditLimitRaw = Math.max(0, toNum(creditInput));
  const creditLimit = roundMoney(creditLimitRaw);
  if (!name) return warn('خطأ', 'أدخل الاسم');
  const normalizedName = normalizeArabic(name);
  const duplicate = (state.clients || []).find(c =>
    c && !c.isDeleted && String(c.id) !== String(editId || '') &&
    normalizeArabic(c.name) === normalizedName
  );
  if (duplicate) return warn('اسم مكرر', 'يوجد زبون مسجل بهذا الاسم بالفعل. افتح سجله لتعديله بدلاً من إنشاء سجل مكرر.', 'warning');

  const snapshot = (editId && _clientEditSnapshot && _clientEditSnapshot.id === String(editId)) ? _clientEditSnapshot : null;
  // لا نرسل الرصيد الافتتاحي أو الحد الائتماني إذا لم يغيّرهما المستخدم فعلياً
  const openingChanged = !snapshot || openingInput !== snapshot.openingDisplay;
  const creditChanged = !snapshot || creditInput !== snapshot.creditDisplay;

  const payload = { name, type, phone, address };
  if (!editId || openingChanged) payload.openingDebt = openingDebt;
  if (!editId || creditChanged) payload.creditLimit = creditLimit;

  let prevClient = null;
  let newClient = null;
  if (editId) {
    const c = state.clients.find(x => x.id === editId); if (!c) return;
    prevClient = { ...c };
    Object.assign(c, payload, { _localTs: Date.now(), _isDirty: true });
    logAudit('تعديل زبون', name);
  } else {
    newClient = { id: 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), ...payload, customPrices: {}, _localTs: Date.now(), _isDirty: true };
    state.clients.push(newClient);
    logAudit('إضافة زبون', name);
  }

  const ok = await saveToStorage();
  if (!ok) {
    // تراجع كامل حتى لا يبقى تغيير في الذاكرة بلا حفظ
    if (prevClient) {
      const c = state.clients.find(x => x.id === editId);
      if (c) Object.assign(c, prevClient);
    }
    if (newClient) {
      const i = state.clients.indexOf(newClient);
      if (i > -1) state.clients.splice(i, 1);
    }
    return;
  }

  // نسخة احتياطية ومزامنة فقط بعد نجاح الحفظ المحلي
  if (window.AshourDB && typeof AshourDB.saveBackup === 'function') {
    AshourDB.saveBackup(state).catch(() => {});
  }
  if (window.FireSync && FireSync.currentUser && typeof FireSync.saveToCloud === 'function') {
    FireSync.saveToCloud(state).catch(() => {});
  }

  _clientEditSnapshot = null;
  closeModal('clientModal');
  renderAll();
  playSound('success');
  toast('تم حفظ بيانات الزبون');
}
window.saveClient = saveClient;

let _currentLedgerTab = 'overview';
function switchLedgerSubTab(sub) {
  const allowed = ['overview', 'invoices', 'payments', 'returns', 'statement'];
  _currentLedgerTab = allowed.includes(sub) ? sub : 'overview';
  const panels = {
    overview: 'ledgerOverviewPanel',
    invoices: 'ledgerInvoicesPanel',
    payments: 'ledgerPaymentsPanel',
    returns: 'ledgerReturnsPanel',
    statement: 'ledgerStatementPanel'
  };
  const btns = {
    overview: 'ledgerTabOverviewBtn',
    invoices: 'ledgerTabInvoicesBtn',
    payments: 'ledgerTabPaymentsBtn',
    returns: 'ledgerTabReturnsBtn',
    statement: 'ledgerTabStatementBtn'
  };
  allowed.forEach(k => {
    const p = $(panels[k]);
    if (p) p.classList.toggle('hidden', k !== _currentLedgerTab);
    const b = $(btns[k]);
    if (b) {
      if (k === _currentLedgerTab) {
        b.className = k === 'returns'
          ? 'px-3 py-2 rounded-xl bg-amber-600 text-white text-xs sm:text-sm font-bold transition'
          : 'px-3 py-2 rounded-xl bg-ashour text-white text-xs sm:text-sm font-bold transition';
      } else {
        b.className = k === 'returns'
          ? 'px-3 py-2 rounded-xl bg-amber-100 text-amber-900 hover:bg-amber-200 text-xs sm:text-sm font-bold transition'
          : 'px-3 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs sm:text-sm font-bold transition';
      }
    }
  });
    if (_currentLedgerTab === 'returns' && state.currentLedgerClientId) renderClientReturnsTab(state.currentLedgerClientId);
}
window.switchLedgerSubTab = switchLedgerSubTab;

function resetLedgerFilters() {
  if ($('ledgerSearchInput')) $('ledgerSearchInput').value = '';
  if ($('ledgerFromDate')) $('ledgerFromDate').value = '';
  if ($('ledgerToDate')) $('ledgerToDate').value = '';
  if ($('ledgerMinAmt')) $('ledgerMinAmt').value = '';
  if ($('ledgerStatusFilter')) $('ledgerStatusFilter').value = 'all';
  if (typeof syncStatusFilterBtn === 'function') syncStatusFilterBtn('ledgerStatusFilter', 'ledgerStatusFilterBtn');
  if (typeof syncDatePickerBtn === 'function') { syncDatePickerBtn('ledgerFromDate', 'ledgerFromDateBtn'); syncDatePickerBtn('ledgerToDate', 'ledgerToDateBtn'); }
  if (state.currentLedgerClientId) renderClientLedger(state.currentLedgerClientId);
}
window.resetLedgerFilters = resetLedgerFilters;

function updateDebtRemainingPreview() {
  const el = $('payDebtRemainingPreview');
  if (!el || !state.currentLedgerClientId) return;
  const raw = toNum($('payDebtAmount')?.value);
  if (!(raw > 0)) { el.textContent = ''; return; }
  const amt = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  const rawBalanceBefore = getClientRawBalance(state.currentLedgerClientId);
  const rem = getClientBalanceAfterPayment(rawBalanceBefore, amt);
  el.textContent = rem < 0
    ? `رصيد دائن بعد الدفعة: ${fmtCur(Math.abs(rem))}`
    : `المتبقي بعد الدفعة: ${fmtCur(rem)}`;
}
window.updateDebtRemainingPreview = updateDebtRemainingPreview;

function openClientLedger(clientId) {
  state.currentLedgerClientId = clientId;
  const c = state.clients.find(x => String(x.id) === String(clientId)); if (!c) return;
  $('ledgerClientName').textContent = c.name;
  $('ledgerClientBadge').textContent = c.type === 'wholesale' ? 'جملة' : 'تجزئة';
  if ($('payDebtAmount')) $('payDebtAmount').value = '';
  if ($('payDebtRemainingPreview')) $('payDebtRemainingPreview').textContent = '';
  switchLedgerSubTab('overview');
  switchTab('client-detail');
  renderClientSpecialPrices(clientId);
  renderClientLedger(clientId);
}
window.openClientLedger = openClientLedger;

function quickPayClient(clientId) {
  const debt = getClientDebt(clientId);
  if (!(debt > 0)) return warn('لا يوجد دين', 'هذا الزبون لا يملك رصيداً مستحقاً حالياً.', 'info');
  openClientLedger(clientId);
  setTimeout(() => {
    const input = $('payDebtAmount');
    if (!input) return;
    input.value = state.displayCurrency === 'USD' ? sypToUsd(debt) : debt;
    input.focus(); input.select();
    updateDebtRemainingPreview();
  }, 120);
}
window.quickPayClient = quickPayClient;


function renderClientSpecialPrices(clientId) {
  const box = $('clientSpecialPricesList'); if (!box) return;
  const c = state.clients.find(x => String(x.id) === String(clientId));
  const cp = c && c.customPrices ? c.customPrices : {};
  const entries = Object.entries(cp).filter(([, pr]) => toNum(pr) > 0);
  if (!entries.length) { box.innerHTML = `<span class="text-slate-400 font-semibold">لا توجد أسعار خاصة.</span>`; return; }
  box.innerHTML = entries.map(([pid, pr]) => {
    const p = state.products.find(x => x.id === pid); if (!p) return '';
    return `<span class="inline-flex items-center gap-1.5 bg-purple-50 text-purple-900 border border-purple-200 px-2.5 py-1 rounded-lg">${esc(p.name)}: <b>${fmtCur(pr)}</b> <button onclick="removeClientSpecialPrice('${esc(clientId)}','${esc(pid)}')" class="text-rose-500 hover:text-rose-700"><i class="fa-solid fa-xmark"></i></button></span>`;
  }).join('') || `<span class="text-slate-400 font-semibold">لا توجد أسعار خاصة.</span>`;
}
async function removeClientSpecialPrice(clientId, productId) {
  const ok = await setClientSpecialPrice(clientId, productId, 0);
  if (!ok) return;
  renderClientSpecialPrices(clientId);
  if (getSelectedPosClient().id === clientId) { renderPosProducts(); renderCart(); }
  renderClientsGrid(); toast('تم الحذف');
}
window.removeClientSpecialPrice = removeClientSpecialPrice;

function renderClientLedger(clientId) {
  const c = state.clients.find(x => String(x.id) === String(clientId)); if (!c) return;
  const invs = state.invoices.filter(i => !i.isDeleted && String(i.clientId) === String(clientId) && i.status === 'active');
  const dSales = (state.directSales||[]).filter(s => !s.isDeleted && String(s.clientId) === String(clientId));
  const pays = state.payments.filter(p => !p.isDeleted && String(p.clientId) === String(clientId));
  const rets = state.returns.filter(r => !r.isDeleted && String(r.clientId) === String(clientId));
  const salesSum = sumList(invs, i => i.total) + sumList(dSales, s => s.total);
  const retsSum = sumList(rets, r => r.refundType === 'cash' ? toNum(r.debtApplied) : (r.amount != null ? r.amount : r.total));
  const paidSum = sumList(invs, i => i.paid) + sumList(dSales, s => s.paid) + sumList(pays, p => p.amount);
  const rawBal = getClientRawBalance(clientId), netDebt = Math.max(0, rawBal), adv = Math.max(0, -rawBal);
  if ($('ledgerSummaryCards')) {
    $('ledgerSummaryCards').innerHTML = `
      <div class="bg-slate-50 border rounded-xl p-2.5"><span class="block text-xs text-slate-500">إجمالي المشتريات</span><span class="font-bold text-slate-800">${fmtCur(salesSum)}</span></div>
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5"><span class="block text-xs text-emerald-700">إجمالي المدفوعات</span><span class="font-bold text-emerald-800">${fmtCur(paidSum)}</span></div>
      <div class="bg-amber-50 border border-amber-200 rounded-xl p-2.5"><span class="block text-xs text-amber-700">مرتجعات خصم الدين</span><span class="font-bold text-amber-800">${fmtCur(retsSum)}</span></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-2.5"><span class="block text-xs text-rose-700">الرصيد الحالي (دين)</span><span class="font-bold text-rose-700">${fmtCur(netDebt)}</span></div>
      <div class="bg-indigo-50 border border-indigo-200 rounded-xl p-2.5"><span class="block text-xs text-indigo-700">رصيد دائن</span><span class="font-bold text-indigo-800">${fmtCur(adv)}</span></div>
      <div class="bg-sky-50 border border-sky-200 rounded-xl p-2.5"><span class="block text-xs text-sky-700">الرصيد الافتتاحي</span><span class="font-bold text-sky-800">${fmtCur(c.openingDebt || 0)}</span></div>`;
  }

  const lq = normalizeArabic(($('ledgerSearchInput')?.value || '').trim());
  const lf = $('ledgerFromDate')?.value ? new Date($('ledgerFromDate').value + 'T00:00:00').getTime() : 0;
  const lt = $('ledgerToDate')?.value ? new Date($('ledgerToDate').value + 'T23:59:59').getTime() : Infinity;
  const lmin = toNum($('ledgerMinAmt')?.value);
  const lstat = $('ledgerStatusFilter')?.value || 'all';

  // 3.1 تبويب نظرة عامة
  if ($('ledgerOverviewPanel')) {
    const unpaidInvs = invs.filter(i => invOutstanding(i) > 0);
    const unpaidDirectSales = dSales.filter(s => directSaleOutstanding(s) > 0);
    const openingDebtOutstanding = Math.max(0, roundMoney(toNum(c.openingDebt) - toNum(c.openingDebtSettled)));
    const receivableTimes = [
      ...unpaidInvs.map(i => toNum(i.ts) || Date.now()),
      ...unpaidDirectSales.map(s => toNum(s.ts) || Date.now()),
      ...(openingDebtOutstanding > 0 ? [0] : [])
    ];
    const oldestUnpaidTs = receivableTimes.length ? Math.min(...receivableTimes) : 0;
    const overdueDays = oldestUnpaidTs > 0 ? Math.floor((Date.now() - oldestUnpaidTs) / 86400000) : 0;
    $('ledgerOverviewPanel').innerHTML = `
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs sm:text-sm">
        <div class="bg-slate-50 border rounded-xl p-3 space-y-1">
          <div class="font-bold text-ashour"><i class="fa-solid fa-address-card"></i> بيانات الزبون</div>
          <div>الهاتف: <b>${esc(c.phone || '-')}</b></div>
          <div>العنوان: <b>${esc(c.address || '-')}</b></div>
          <div>سقف الدين: <b>${toNum(c.creditLimit) > 0 ? fmtCur(c.creditLimit) : 'غير محدد'}</b></div>
        </div>
        <div class="bg-slate-50 border rounded-xl p-3 space-y-1">
          <div class="font-bold text-ashour"><i class="fa-solid fa-chart-simple"></i> ملخص النشاط</div>
          <div>عدد الفواتير: <b>${invs.length}</b> (مفتوحة: <b class="text-rose-600">${unpaidInvs.length}</b>)</div>
          <div>المبيعات المباشرة المفتوحة: <b class="text-rose-600">${unpaidDirectSales.length}</b></div>
          <div>الرصيد الافتتاحي المتبقي: <b class="text-rose-600">${fmtCur(openingDebtOutstanding)}</b></div>
          <div>عدد الدفعات: <b>${pays.length}</b></div>
          <div>عدد المرتجعات: <b>${rets.length}</b></div>
        </div>
        <div class="bg-slate-50 border rounded-xl p-3 space-y-1">
          <div class="font-bold text-ashour"><i class="fa-solid fa-clock-rotate-left"></i> حالة الذمة</div>
          <div>أقدم مستحق غير مسدد: <b class="${overdueDays > 30 ? 'text-rose-600' : 'text-slate-700'}">${openingDebtOutstanding > 0 ? 'رصيد افتتاحي' : (receivableTimes.length ? overdueDays + ' يوم' : 'لا يوجد')}</b></div>
          <div>الرصيد الافتتاحي: <b>${fmtCur(c.openingDebt || 0)}</b></div>
        </div>
      </div>`;
  }

  // 3.2 تبويب الفواتير
  if ($('ledgerInvoicesBody')) {
    const fInvs = invs.filter(inv => {
      if ((inv.ts || 0) < lf || (inv.ts || 0) > lt) return false;
      if (lmin > 0 && toNum(inv.total) < lmin) return false;
      const out = invOutstanding(inv);
      if (lstat === 'paid' && out > 0) return false;
      if (lstat === 'debt' && !(out > 0 && toNum(inv.paid) <= 0)) return false;
      if (lstat === 'partial' && !(out > 0 && toNum(inv.paid) > 0)) return false;
      if (lq) {
        const hay = normalizeArabic([inv.id, inv.date, (inv.items || []).map(x => x.name).join(' ')].join(' '));
        if (!hay.includes(lq)) return false;
      }
      return true;
    }).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    $('ledgerInvoicesBody').innerHTML = fInvs.map(inv => {
      const out = invOutstanding(inv);
      const paidTotal = invoicePaidTotal(inv);
      const itemsSummary = (inv.items || []).slice(0, 3).map(x => `${esc(x.name)} (${fmt(x.qty)})`).join('، ') + ((inv.items || []).length > 3 ? '...' : '');
      return `<tr class="hover:bg-slate-50">
        <td class="p-2.5 text-slate-500 whitespace-nowrap">${esc(inv.date || '')}</td>
        <td class="p-2.5 font-bold text-ashour">${esc(inv.id)}</td>
        <td class="p-2.5 text-xs text-slate-600">${itemsSummary}</td>
        <td class="p-2.5 font-bold">${fmtCur(inv.total)}</td>
        <td class="p-2.5 text-emerald-700">${fmtCur(paidTotal)}</td>
        <td class="p-2.5 text-amber-700">${fmtCur(inv.returnSettled)}</td>
        <td class="p-2.5 font-bold ${out > 0 ? 'text-rose-600' : 'text-emerald-600'}">${out > 0 ? fmtCur(out) : 'مسددة'}</td>
        <td class="p-2.5 text-center whitespace-nowrap">
          <div class="inline-flex items-center gap-1.5">
            <button type="button" onclick="reprintInvoice('${esc(inv.id)}')" class="bg-slate-100 hover:bg-slate-200 min-w-[38px] min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-bold" title="طباعة"><i class="fa-solid fa-print"></i></button>
            <button type="button" onclick="returnInvoiceToCart('${esc(inv.id)}')" class="bg-amber-100 text-amber-800 hover:bg-amber-200 min-w-[38px] min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-bold" title="تعديل"><i class="fa-solid fa-pen"></i></button>
            <button type="button" onclick="deleteInvoice('${esc(inv.id)}')" class="bg-rose-100 text-rose-700 hover:bg-rose-200 min-w-[38px] min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-bold" title="حذف (أرشفة)"><i class="fa-solid fa-trash"></i></button>
          </div>
        </td>
      </tr>`;
    }).join('') || `<tr><td colspan="8" class="p-6 text-center text-slate-400">لا توجد فواتير مطابقة</td></tr>`;
  }

  // 3.3 + 3.9 تبويب الدفعات
  if ($('ledgerPaymentsBody')) {
    const fPays = pays.filter(p => {
      if ((p.ts || 0) < lf || (p.ts || 0) > lt) return false;
      if (lmin > 0 && toNum(p.amount) < lmin) return false;
      if (lq && !normalizeArabic([p.notes, p.method, p.date, p.amount].join(' ')).includes(lq)) return false;
      return true;
    }).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    $('ledgerPaymentsBody').innerHTML = fPays.map(p => {
      const remAfter = p.balanceAfter != null
        ? (toNum(p.balanceAfter) < 0 ? 'رصيد دائن ' + fmtCur(Math.abs(toNum(p.balanceAfter))) : fmtCur(p.balanceAfter))
        : '—';
      return `<tr class="hover:bg-slate-50">
        <td class="p-2.5 text-slate-500 whitespace-nowrap">${esc(p.date || '')}</td>
        <td class="p-2.5 font-bold text-emerald-700">${fmtCur(p.amount)}</td>
        <td class="p-2.5"><span class="bg-slate-100 px-2 py-0.5 rounded-md text-xs">${esc(p.method || 'نقدي')}</span></td>
        <td class="p-2.5 font-bold text-slate-700">${remAfter}</td>
        <td class="p-2.5 text-xs text-slate-600">${esc(p.notes || '-')}</td>
        <td class="p-2.5 text-center whitespace-nowrap">
          <button type="button" onclick="reprintClientPaymentReceipt('${esc(p.id)}')" class="bg-emerald-50 text-emerald-700 hover:bg-emerald-100 px-2.5 py-1 rounded-lg text-xs font-bold ml-1" title="طباعة وصل تسديد"><i class="fa-solid fa-print"></i> وصل</button>
          <button type="button" onclick="deletePayment('${esc(p.id)}')" class="bg-rose-50 text-rose-600 hover:bg-rose-100 px-2.5 py-1 rounded-lg text-xs font-bold" title="أرشفة الدفعة"><i class="fa-solid fa-trash"></i></button>
        </td>
      </tr>`;
    }).join('') || `<tr><td colspan="6" class="p-6 text-center text-slate-400">لا توجد دفعات مسجلة</td></tr>`;
  }
  const rows = [];
  if (toNum(c.openingDebt) !== 0) {
    const od = toNum(c.openingDebt);
    const odPaid = Math.min(Math.max(0, od), toNum(c.openingDebtSettled));
    const odRemaining = Math.max(0, roundMoney(od - odPaid));
    rows.push({
      ts: 0,
      date: 'افتتاحي',
      details: od < 0
        ? `رصيد افتتاحي دائن ${fmtCur(Math.abs(od))}`
        : `رصيد افتتاحي — مسدد ${fmtCur(odPaid)} — متبقي ${fmtCur(odRemaining)}`,
      debit: od > 0 ? od : 0,
      credit: od < 0 ? -od : 0,
      canDelete: false
    });
  }
  invs.forEach(i => rows.push({ ts: i.ts, date: i.date, details: `فاتورة ${i.id} (${(i.items || []).length} صنف) — إجمالي ${fmtCur(i.total)}، مدفوع ${fmtCur(invoicePaidTotal(i))}`, debit: toNum(i.remaining), credit: 0, canDelete: false, invoiceId: i.id }));
  dSales.forEach(s => rows.push({ ts: s.ts, date: s.date, details: `بيع سريع: ${s.name} (${s.qty}) — إجمالي ${fmtCur(s.total)}، مدفوع ${fmtCur(directSalePaidTotal(s))}`, debit: toNum(s.remaining), credit: 0, canDelete: false }));
  pays.forEach(p => rows.push({ ts: p.ts, date: p.date, details: `تسديد: ${p.notes||''}`, debit: 0, credit: toNum(p.amount), canDelete: true, payId: p.id }));
  rets.forEach(r => {
    const isCashRet = r.refundType === 'cash';
    const reasonTxt = r.reason ? ` — ${r.reason}` : '';
    rows.push({
      ts: r.ts, date: r.date,
      details: `مرتجع${isCashRet ? ' (كاش من الدرج — خفض الدين بمقدار ' + fmtCur(r.debtApplied) + ')' : ''}: ${r.productName} (${r.qty})${reasonTxt}`,
      debit: 0, credit: isCashRet ? toNum(r.debtApplied) : toNum(r.amount),
      displayAmount: toNum(r.amount), isCashReturn: isCashRet, canDelete: false,
      isReturn: true, returnBatchKey: getReturnBatchKey(r), clientId: r.clientId || clientId
    });
  });
  // حساب الرصيد التراكمي بعد كل حركة بالترتيب الزمني (الأقدم → الأحدث)
  rows.sort((a, b) => (a.ts || 0) - (b.ts || 0));
  let runningBal = 0;
  rows.forEach(r => {
    runningBal = roundMoney(runningBal + toNum(r.debit) - toNum(r.credit));
    r.runningBalance = runningBal;
  });
  const filteredRows = rows.filter(r => {
    if (r.ts > 0 && ((r.ts < lf) || (r.ts > lt))) return false;
    const amt = Math.max(toNum(r.debit), toNum(r.credit), toNum(r.displayAmount));
    if (lmin > 0 && amt < lmin) return false;
    if (lq && !normalizeArabic([r.details, r.date, r.invoiceId].join(' ')).includes(lq)) return false;
    return true;
  });
  filteredRows.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  $('ledgerTableBody').innerHTML = filteredRows.map(r => {
    const isInvoice = !!r.invoiceId;
    const isDebt = toNum(r.debit) > 0;
    const amountClass = isDebt ? 'text-rose-600' : 'text-emerald-600';
    const amountText = isDebt ? `+ ${fmtCur(r.debit)}` : (toNum(r.credit) > 0 ? `− ${fmtCur(r.credit)}` : (isInvoice ? 'مسددة' : fmtCur(0)));
    const kindLabel = isDebt ? 'مدين (فاتورة)' : (isInvoice ? 'فاتورة مسددة' : 'دائن (دفعة)');
    let dateStr = r.date || '';
    let timeStr = '';
    if (r.ts) {
      const dateObj = new Date(r.ts);
      if (!Number.isNaN(dateObj.getTime())) {
        dateStr = dateObj.toLocaleDateString('ar-EG', { month: 'short', day: 'numeric' });
        timeStr = dateObj.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
      }
    }
    const title = isInvoice ? r.invoiceId : (r.isReturn ? 'مرتجع' : (r.canDelete ? 'تسديد' : (String(r.date) === 'افتتاحي' ? 'رصيد افتتاحي' : 'حركة')));
    const icon = isInvoice
      ? '<i class="fa-solid fa-file-invoice text-slate-400"></i>'
      : '<i class="fa-solid fa-money-bill-transfer text-emerald-500"></i>';
    const action = isInvoice
      ? `<div class="inline-flex items-center gap-1.5"><button type="button" onclick="returnInvoiceToCart('${esc(r.invoiceId)}')" class="bg-amber-100 text-amber-700 hover:bg-amber-200 min-w-[38px] min-h-[38px] px-2.5 py-2 rounded-xl text-xs font-bold" title="تعديل هذه الفاتورة"><i class="fa-solid fa-pen-to-square"></i></button><button type="button" onclick="deleteInvoice('${esc(r.invoiceId)}')" class="bg-rose-100 text-rose-700 hover:bg-rose-200 min-w-[38px] min-h-[38px] px-2.5 py-2 rounded-xl text-xs font-bold" title="حذف (أرشفة) الفاتورة"><i class="fa-solid fa-trash"></i></button></div>`
      : (r.isReturn && r.returnBatchKey
          ? `<div class="inline-flex items-center gap-1.5"><button type="button" onclick="printReturnReceipt('${esc(r.returnBatchKey)}')" class="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 min-h-[38px] px-2.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1" title="وصل المرتجع"><i class="fa-solid fa-print"></i> وصل</button><button type="button" onclick="deleteReturnBatch('${esc(r.returnBatchKey)}','${esc(r.clientId || clientId)}')" class="bg-rose-100 text-rose-700 hover:bg-rose-200 min-w-[38px] min-h-[38px] px-2.5 py-2 rounded-xl text-xs font-bold" title="حذف المرتجع"><i class="fa-solid fa-trash"></i></button></div>`
          : (r.canDelete
              ? `<div class="inline-flex items-center gap-1.5"><button type="button" onclick="printPaymentReceipt('${esc(r.paymentId)}')" class="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 min-h-[38px] px-2.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1" title="طباعة وصل"><i class="fa-solid fa-print"></i> وصل</button><button type="button" onclick="deletePayment('${esc(r.paymentId)}')" class="bg-rose-100 text-rose-700 hover:bg-rose-200 min-w-[38px] min-h-[38px] px-2.5 py-2 rounded-xl text-xs font-bold" title="حذف التسديدة"><i class="fa-solid fa-trash"></i></button></div>`
              : ''));
    return `<tr class="border-b border-slate-100 hover:bg-slate-50">
      <td colspan="5" class="p-0">
        <div class="flex flex-col md:flex-row md:items-center justify-between p-3 gap-2">
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-2 mb-1 flex-wrap">
              <span class="text-xs font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-md">${esc(dateStr)}${timeStr ? ' - ' + esc(timeStr) : ''}</span>
              <span class="text-sm font-bold ${isDebt ? 'text-slate-800' : 'text-emerald-700'}">${esc(title)}</span>
            </div>
            <div class="text-xs text-slate-600 font-semibold flex items-center gap-1">${icon}<span>${esc(r.details)}</span></div>
          </div>
          <div class="flex items-center justify-between md:justify-end gap-4 border-t md:border-t-0 pt-2 md:pt-0">
            <div class="text-left">
              <span class="block text-[10px] text-slate-400 font-bold">${r.isCashReturn ? (toNum(r.credit) > 0 ? 'مرتجع كاش + خصم من الدين' : 'مرتجع كاش (لا يوجد دين غير مسدد)') : kindLabel}</span>
              <span class="font-bold text-base ${r.isCashReturn ? 'text-amber-700' : amountClass} num-tabular">${r.isCashReturn ? fmtCur(r.displayAmount) : amountText}</span>
              <span class="block text-[10px] font-bold num-tabular ${toNum(r.runningBalance) > 0 ? 'text-rose-600' : (toNum(r.runningBalance) < 0 ? 'text-emerald-700' : 'text-slate-400')}">الرصيد بعد: ${toNum(r.runningBalance) > 0 ? fmtCur(r.runningBalance) : (toNum(r.runningBalance) < 0 ? 'دائن ' + fmtCur(Math.abs(r.runningBalance)) : '0')}</span>
            </div>
            ${action}
          </div>
        </div>
      </td>
    </tr>`;
  }).join('') || `<tr><td colspan="5" class="p-6 text-center text-slate-400">لا توجد حركات</td></tr>`;
}

function invOutstanding(inv) {
  return Math.max(0, roundMoney(toNum(inv.remaining) - toNum(inv.settled)));
}

function directSaleOutstanding(sale) {
  return Math.max(0, roundMoney(toNum(sale.remaining) - toNum(sale.settled)));
}

function allocatedPaymentAmount(receivableId, isDirectSale = false) {
  return sumList((state.payments || []).filter(p => p && !p.isDeleted), p =>
    sumList((p.allocations || []).filter(a => a && String(isDirectSale ? a.directSaleId : a.invoiceId) === String(receivableId)), a => a.amount)
  );
}
function invoicePaidTotal(inv) {
  return roundMoney(toNum(inv.paid) + Math.max(toNum(inv.paymentSettled), allocatedPaymentAmount(inv.id, false)));
}
function directSalePaidTotal(sale) {
  return roundMoney(toNum(sale.paid) + Math.max(toNum(sale.paymentSettled), allocatedPaymentAmount(sale.id, true)));
}

// توزيع FIFO موحد على الفواتير وسجلات البيع المباشر القديمة للزبون.
function allocatePaymentToInvoices(clientId, amount, markDirty = true, allocationSource = 'payment') {
  if (!clientId || String(clientId) === 'c1') return [];
  let left = roundMoney(amount);
  const allocs = [];
  const now = Date.now();
  const receivables = [];
  const client = (state.clients || []).find(c => String(c.id) === String(clientId));
  if (client && Math.max(0, roundMoney(toNum(client.openingDebt) - toNum(client.openingDebtSettled))) > 0) {
    receivables.push({ kind: 'openingDebt', record: client, ts: 0 });
  }

  (state.invoices || []).forEach(inv => {
    if (inv && !inv.isDeleted && inv.status === 'active' &&
        String(inv.clientId) === String(clientId) && invOutstanding(inv) > 0) {
      receivables.push({ kind: 'invoice', record: inv, ts: toNum(inv.ts) });
    }
  });
  (state.directSales || []).forEach(sale => {
    if (sale && !sale.isDeleted && String(sale.clientId) === String(clientId) &&
        directSaleOutstanding(sale) > 0) {
      receivables.push({ kind: 'directSale', record: sale, ts: toNum(sale.ts) });
    }
  });

  receivables.sort((a, b) => a.ts - b.ts).forEach(entry => {
    if (left <= 0) return;
    const record = entry.record;
    const outstanding = entry.kind === 'invoice'
      ? invOutstanding(record)
      : entry.kind === 'directSale'
        ? directSaleOutstanding(record)
        : Math.max(0, roundMoney(toNum(record.openingDebt) - toNum(record.openingDebtSettled)));
    const take = Math.min(left, outstanding);
    if (!(take > 0)) return;

    const sourceField = allocationSource === 'return' ? 'returnSettled' : 'paymentSettled';
    if (entry.kind === 'openingDebt') {
      record.openingDebtSettled = roundMoney(toNum(record.openingDebtSettled) + take);
      record.openingDebtPaymentSettled = roundMoney(toNum(record.openingDebtPaymentSettled) + (allocationSource === 'payment' ? take : 0));
      record.openingDebtReturnSettled = roundMoney(toNum(record.openingDebtReturnSettled) + (allocationSource === 'return' ? take : 0));
      allocs.push({ clientId: String(clientId), openingDebt: true, amount: take, source: allocationSource });
    } else {
      record.settled = roundMoney(toNum(record.settled) + take);
      record[sourceField] = roundMoney(toNum(record[sourceField]) + take);
      if (entry.kind === 'invoice') {
        record.debtClosed = invOutstanding(record) <= 0;
        allocs.push({ invoiceId: record.id, amount: take, source: allocationSource });
      } else {
        record.debtClosed = directSaleOutstanding(record) <= 0;
        allocs.push({ directSaleId: record.id, type: 'directSale', amount: take, source: allocationSource });
      }
    }
    if (markDirty) {
      record._isDirty = true;
      record._localTs = now;
      record.updatedAt = now;
    }
    left = roundMoney(left - take);
  });
  return allocs;
}

function recalculateClientAllocations(clientId) {
  if (!clientId || String(clientId) === 'c1') return;
  const same = (id) => String(id) === String(clientId);
  // التسوية حقول محسوبة محلياً من الفواتير والدفعات والمرتجعات؛ لا نعلّم السجلات _isDirty لتفادي إعادة رفعها كلها.
  const client = (state.clients || []).find(c => same(c.id));
  if (client) {
    client.openingDebtSettled = 0;
    client.openingDebtPaymentSettled = 0;
    client.openingDebtReturnSettled = 0;
  }
  (state.invoices || []).forEach(inv => {
    if (!inv || !same(inv.clientId) || inv.isDeleted || inv.status !== 'active') return;
    inv.settled = 0;
    inv.paymentSettled = 0;
    inv.returnSettled = 0;
    inv.debtClosed = false;
  });
  (state.directSales || []).forEach(sale => {
    if (!sale || !same(sale.clientId) || sale.isDeleted) return;
    sale.settled = 0;
    sale.paymentSettled = 0;
    sale.returnSettled = 0;
    sale.debtClosed = false;
  });
  (state.payments || [])
    .filter(p => p && !p.isDeleted && same(p.clientId))
    .sort((a, b) => (a.ts || 0) - (b.ts || 0))
    .forEach(p => {
      p.allocations = allocatePaymentToInvoices(clientId, toNum(p.amount), false);
    });
  // المرتجعات تُخصم من المتبقي FIFO، مع احترام الفاتورة المرتبطة إن وُجدت.
  (state.returns || [])
    .filter(r => r && !r.isDeleted && same(r.clientId) && (r.refundType !== 'cash' || toNum(r.debtApplied) > 0))
    .sort((a, b) => (a.ts || 0) - (b.ts || 0))
    .forEach(r => {
      let allocs = [];
      const linked = r.invoiceId
        ? state.invoices.find(i => String(i.id) === String(r.invoiceId) && !i.isDeleted && i.status === 'active' && same(i.clientId))
        : null;
      if (linked) {
        const returnDebtAmount = r.refundType === 'cash' ? toNum(r.debtApplied) : toNum(r.amount);
        const take = Math.min(returnDebtAmount, invOutstanding(linked));
        if (take > 0) {
          linked.settled = roundMoney(toNum(linked.settled) + take);
          linked.returnSettled = roundMoney(toNum(linked.returnSettled) + take);
          linked.debtClosed = invOutstanding(linked) <= 0;
          allocs.push({ invoiceId: linked.id, amount: take, source: 'return' });
        }
        const excessReturn = roundMoney(Math.max(0, returnDebtAmount - take));
        if (excessReturn > 0) {
          allocs = allocs.concat(allocatePaymentToInvoices(clientId, excessReturn, false, 'return'));
        }
      } else {
        const unlinkedReturnDebt = r.refundType === 'cash' ? toNum(r.debtApplied) : toNum(r.amount);
        allocs = allocatePaymentToInvoices(clientId, unlinkedReturnDebt, false, 'return');
      }
      r.allocations = allocs;
    });
}
window.recalculateClientAllocations = recalculateClientAllocations;
function recalculateAllClientAllocationsLocal() {
  const ids = new Set((state.clients || []).filter(c => c && c.id && c.id !== 'c1').map(c => String(c.id)));
  ids.forEach(cid => {
    try { recalculateClientAllocationsLocalOnly(cid); } catch (_) {}
  });
}
function recalculateClientAllocationsLocalOnly(clientId) {
  if (!clientId || String(clientId) === 'c1') return;
  const same = (id) => String(id) === String(clientId);
  const client = (state.clients || []).find(c => same(c.id));
  if (client) {
    client.openingDebtSettled = 0;
    client.openingDebtPaymentSettled = 0;
    client.openingDebtReturnSettled = 0;
  }
  (state.invoices || []).forEach(inv => {
    if (!inv || !same(inv.clientId) || inv.isDeleted || inv.status !== 'active') return;
    inv.settled = 0;
    inv.paymentSettled = 0;
    inv.returnSettled = 0;
    inv.debtClosed = false;
  });
  (state.directSales || []).forEach(sale => {
    if (!sale || !same(sale.clientId) || sale.isDeleted) return;
    sale.settled = 0;
    sale.paymentSettled = 0;
    sale.returnSettled = 0;
    sale.debtClosed = false;
  });
  (state.payments || [])
    .filter(p => p && !p.isDeleted && same(p.clientId))
    .sort((a, b) => (a.ts || 0) - (b.ts || 0))
    .forEach(p => { p.allocations = allocatePaymentToInvoices(clientId, toNum(p.amount), false); });
  (state.returns || [])
    .filter(r => r && !r.isDeleted && same(r.clientId) && (r.refundType !== 'cash' || toNum(r.debtApplied) > 0))
    .sort((a, b) => (a.ts || 0) - (b.ts || 0))
    .forEach(r => {
      let allocations = [];
      const linked = r.invoiceId
        ? (state.invoices || []).find(i => i && String(i.id) === String(r.invoiceId) && !i.isDeleted && i.status === 'active' && same(i.clientId))
        : null;
      if (linked) {
        const amount = r.refundType === 'cash' ? toNum(r.debtApplied) : toNum(r.amount);
        const take = Math.min(amount, invOutstanding(linked));
        if (take > 0) {
          linked.settled = roundMoney(toNum(linked.settled) + take);
          linked.returnSettled = roundMoney(toNum(linked.returnSettled) + take);
          linked.debtClosed = invOutstanding(linked) <= 0;
          allocations.push({ invoiceId: linked.id, amount: take, source: 'return' });
        }
        const excessLocal = roundMoney(Math.max(0, amount - take));
        if (excessLocal > 0) {
          allocations = allocations.concat(allocatePaymentToInvoices(clientId, excessLocal, false, 'return'));
        }
      } else {
        allocations = allocatePaymentToInvoices(clientId, r.refundType === 'cash' ? toNum(r.debtApplied) : toNum(r.amount), false, 'return');
      }
      r.allocations = allocations;
    });
}
window.recalculateAllClientAllocationsLocal = recalculateAllClientAllocationsLocal;

// sign = -1 للتراجع عن التوزيع، +1 لإعادته
function shiftAllocations(allocs, sign) {
  (allocs || []).forEach(a => {
    const amount = sign * toNum(a.amount);
    if (a.openingDebt === true) {
      const client = (state.clients || []).find(c => String(c.id) === String(a.clientId));
      if (!client) return;
      client.openingDebtSettled = Math.max(0, roundMoney(toNum(client.openingDebtSettled) + amount));
      const sourceField = a.source === 'return' ? 'openingDebtReturnSettled' : 'openingDebtPaymentSettled';
      client[sourceField] = Math.max(0, roundMoney(toNum(client[sourceField]) + amount));
      client._isDirty = true;
      client._localTs = Date.now();
      return;
    }
    if (a.directSaleId != null || a.type === 'directSale') {
      const sale = (state.directSales || []).find(s => String(s.id) === String(a.directSaleId));
      if (!sale) return;
      sale.settled = Math.max(0, roundMoney(toNum(sale.settled) + amount));
      const sourceField = a.source === 'return' ? 'returnSettled' : 'paymentSettled';
      sale[sourceField] = Math.max(0, roundMoney(toNum(sale[sourceField]) + amount));
      sale.debtClosed = toNum(sale.remaining) > 0 && directSaleOutstanding(sale) <= 0;
      sale._isDirty = true;
      sale._localTs = Date.now();
      return;
    }
    const inv = (state.invoices || []).find(i => String(i.id) === String(a.invoiceId));
    if (!inv) return;
    inv.settled = Math.max(0, roundMoney(toNum(inv.settled) + amount));
    const sourceField = a.source === 'return' ? 'returnSettled' : 'paymentSettled';
    inv[sourceField] = Math.max(0, roundMoney(toNum(inv[sourceField]) + amount));
    inv.debtClosed = toNum(inv.remaining) > 0 && invOutstanding(inv) <= 0;
    inv._isDirty = true;
    inv._localTs = Date.now();
  });
}

async function recordDebtPayment() {
  const clientId = state.currentLedgerClientId; if (!clientId) return;
  const c = state.clients.find(x => String(x.id) === String(clientId));
  const raw = toNum($('payDebtAmount').value);
  const amt = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  if (!(amt > 0)) return warn('خطأ', 'أدخل مبلغاً صحيحاً');
  const rawBalanceBefore = roundMoney(getClientRawBalance(clientId));
  const curDebt = Math.max(0, rawBalanceBefore);
  if (curDebt <= 0) {
    const hasCredit = rawBalanceBefore < -0.009;
    const r = await Swal.fire({
      title: hasCredit ? 'لدى الزبون رصيد دائن' : 'لا يوجد دين مسجل',
      text: hasCredit
        ? `الرصيد الدائن الحالي ${fmtCur(Math.abs(rawBalanceBefore))}. هل تريد تسجيل ${fmtCur(amt)} كدفعة مقدمة إضافية؟`
        : `تسجيل ${fmtCur(amt)} كدفعة مقدمة لـ ${c.name}؟`,
      icon: 'info', showCancelButton: true, confirmButtonColor: '#0F5C4E', cancelButtonColor: '#64748b', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء'
    });
    if (!r.isConfirmed) return;
  } else if (amt > curDebt) {
    const r = await Swal.fire({ title: 'المبلغ أكبر من الدين', text: `الدين ${fmtCur(curDebt)} والمدفوع ${fmtCur(amt)}. تسجيل الفائض كرصيد دائن؟`, icon: 'question', showCancelButton: true, confirmButtonColor: '#0F5C4E', cancelButtonColor: '#64748b', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
    if (!r.isConfirmed) return;
  }
  // تأكيد احترافي للتسديد مع حقل لإضافة ملاحظة تُحفظ مع الدفعة والوصل
  const defaultNote = amt > curDebt && curDebt > 0 ? 'تسديد + رصيد دائن' : (curDebt <= 0 ? 'دفعة مقدمة' : 'تسديد دفعة من الدين');
  const confirmPay = await Swal.fire({
    icon: 'question',
    title: 'تأكيد تسجيل التسديد',
    html: `<div class="text-right text-sm leading-relaxed space-y-1">
      <div>الزبون: <b>${esc(c ? c.name : '')}</b></div>
      <div>المبلغ المدفوع: <b class="text-emerald-700">${fmtCur(amt)}</b></div>
      <div>الرصيد بعد الدفعة: <b>${fmtCur(getClientBalanceAfterPayment(rawBalanceBefore, amt))}</b></div>
    </div>`,
    input: 'text',
    inputLabel: 'ملاحظة (اختياري):',
    inputPlaceholder: 'اكتب ملاحظة تُضاف للدفعة والوصل...',
    inputValue: '',
    showCancelButton: true,
    confirmButtonText: 'تأكيد التسديد',
    cancelButtonText: 'إلغاء',
    confirmButtonColor: '#0F5C4E',
    cancelButtonColor: '#64748b'
  });
  if (!confirmPay.isConfirmed) return;
  const userNote = String(confirmPay.value || '').trim();
  const finalNote = userNote || defaultNote;

  // تسديد أقدم المستحقات (الرصيد الافتتاحي ثم البيع المباشر ثم الفواتير) والفائض يبقى رصيداً دائناً.
  const payMethod = 'نقدي';
  const balAfter = getClientBalanceAfterPayment(rawBalanceBefore, amt);
  const allocs = allocatePaymentToInvoices(clientId, Math.min(amt, curDebt));
  const payNow = Date.now();
  const p = touchItem({ id: 'pay_' + payNow + '_' + (typeof getDeviceCode === 'function' ? getDeviceCode() : 'X') + '_' + Math.random().toString(36).slice(2, 6), ts: payNow, date: nowStr(), clientId, clientName: c.name, amount: amt, method: payMethod, balanceBefore: rawBalanceBefore, balanceAfter: balAfter, notes: finalNote, exchangeRate: getRate(), allocations: allocs });
  state.payments.push(p);
  if (c) touchItem(c);
  logAudit('تسديد دين', `${c.name} سدد ${fmtCur(amt)}`);
  const ok = await saveToStorage();
  if (!ok) { shiftAllocations(allocs, -1); state.payments.pop(); return; }
  $('payDebtAmount').value = '';
  renderClientLedger(clientId); renderClientsGrid(); populatePosClients(); renderInvoicesTable(); playSound('success'); toast('تم تسجيل التسديد');
  showPaymentReceiptModal({
    kind: 'client',
    id: p.id,
    date: p.date,
    partyName: c ? c.name : '',
    partyPhone: c ? (c.phone || '') : '',
    method: p.method || 'نقدي',
    prevBalance: rawBalanceBefore,
    paidAmount: amt,
    remBalance: balAfter,
    notes: p.notes || '',
    exchangeRate: p.exchangeRate || getRate()
  });
}
window.recordDebtPayment = recordDebtPayment;
let _recordDebtPaymentBusy = false;
const _recordDebtPaymentUnlocked = recordDebtPayment;
recordDebtPayment = async function () {
  if (_recordDebtPaymentBusy) return;
  _recordDebtPaymentBusy = true;
  try { return await _recordDebtPaymentUnlocked.apply(this, arguments); }
  finally { _recordDebtPaymentBusy = false; }
};
window.recordDebtPayment = recordDebtPayment;
async function deletePayment(payId) {
  const pay = (state.payments || []).find(p => String(p.id) === String(payId));
  if (!pay || pay.isDeleted) return;
  const _pBalBefore = pay.clientId ? getClientRawBalance(pay.clientId) : 0;
  const _pBalAfter = roundMoney(_pBalBefore + toNum(pay.amount));
  const confirm = await Swal.fire({
    title: 'أرشفة التسديدة؟',
    html: `<div style="text-align:right;font-size:13px">
      <div>الزبون: <b>${esc(pay.clientName || '-')}</b></div>
      <div>قيمة التسديدة: <b style="color:#059669">${fmtCur(pay.amount)}</b></div>
      <div style="margin-top:6px;padding:8px;background:#f8fafc;border-radius:10px;border:1px solid #e2e8f0">
        رصيد الزبون: <b>${fmtCur(_pBalBefore)}</b> ← <b style="color:#be123c">${fmtCur(_pBalAfter)}</b>
      </div>
      <p style="margin:8px 0 0;color:#64748b;font-size:12px">تبقى محفوظة في الأرشيف والسحابة ولا تعود من الأجهزة الأخرى.</p>
    </div>`,
    icon: 'warning', showCancelButton: true, confirmButtonColor: '#e11d48', cancelButtonColor: '#64748b',
    confirmButtonText: 'نعم، أرشفة التسديدة', cancelButtonText: 'إلغاء'
  });
  if (!confirm.isConfirmed) return;
  const now = Date.now();
  pay.isDeleted = true; pay.deletedAt = now; pay._localTs = now; pay.updatedAt = now; pay._isDirty = true;
  if (typeof recalculateClientAllocations === 'function') recalculateClientAllocations(pay.clientId);
  logAudit('أرشفة تسديد', `${pay.clientName} (${fmtCur(pay.amount)})`);
  const saved = await saveToStorage();
  if (!saved) {
    delete pay.isDeleted; delete pay.deletedAt;
    if (typeof recalculateClientAllocations === 'function') recalculateClientAllocations(pay.clientId);
    return;
  }
  renderClientLedger(pay.clientId); renderClientsGrid(); populatePosClients(); renderInvoicesTable(); toast('تم حذف التسديدة بنجاح');
}
window.deletePayment = deletePayment;
function getClientReturnableRows(clientId) {
  const same = id => String(id) === String(clientId);
  const rows = [];
  const byKey = new Map();
  const invoices = (state.invoices || [])
    .filter(inv => inv && !inv.isDeleted && inv.status === 'active' && same(inv.clientId))
    .slice()
    .sort((a, b) => toNum(a.ts) - toNum(b.ts));

  invoices.forEach(inv => {
    const items = Array.isArray(inv.items) ? inv.items : [];
    // Quick-only lines participate in discount allocation, even though they are not returnable here.
    const grossSubtotal = sumList(items, it => calcLineTotal(it.price, it.qty));
    const storedDiscount = inv.manualDiscount != null
      ? Math.max(0, toNum(inv.manualDiscount))
      : Math.max(0, toNum(inv.discount) - toNum(inv.priceDiscount));
    const manualDiscount = Math.min(grossSubtotal, storedDiscount);

    items.forEach(it => {
      if (!it || it.isQuickOnly) return;
      const qty = Math.max(0, toNum(it.qty));
      if (!(qty > 0)) return;
      const unitPrice = roundMoney(it.price);
      const key = String(inv.id) + '|' + String(it.productId) + '|' + unitPrice;
      let row = byKey.get(key);
      if (!row) {
        row = {
          key, invoiceId: inv.id, invoiceDate: inv.date || '',
          productId: it.productId, name: it.name || 'صنف',
          unitPrice, unitCost: toNum(it.cost), soldQty: 0,
          grossTotal: 0, discountShare: 0, netTotal: 0,
          returnedQty: 0, ts: toNum(inv.ts),
          _savedLineNetSum: 0, _hasAllLineNet: true, _hasAnyLineNet: false
        };
        byKey.set(key, row);
        rows.push(row);
      }
      const lineGross = calcLineTotal(unitPrice, qty);
      row.soldQty = roundMoney(row.soldQty + qty);
      row.grossTotal = roundMoney(row.grossTotal + lineGross);
      if (it.lineNet != null && Number.isFinite(Number(it.lineNet))) {
        row._savedLineNetSum = roundMoney(row._savedLineNetSum + Math.max(0, toNum(it.lineNet)));
        row._hasAnyLineNet = true;
      } else {
        row._hasAllLineNet = false;
      }
      if (it.cost != null) row.unitCost = toNum(it.cost);
    });

    const invoiceRows = rows.filter(row => String(row.invoiceId) === String(inv.id));
    const fixedNetRows = invoiceRows.filter(row => row._hasAllLineNet && row._hasAnyLineNet);
    const fixedDiscTotal = roundMoney(sumList(fixedNetRows, row => Math.max(0, roundMoney(row.grossTotal - row._savedLineNetSum))));
    const dynamicRows = invoiceRows.filter(row => !(row._hasAllLineNet && row._hasAnyLineNet));
    const dynamicGross = roundMoney(sumList(dynamicRows, row => row.grossTotal));
    const remainingDiscount = Math.max(0, roundMoney(manualDiscount - fixedDiscTotal));

    fixedNetRows.forEach(row => {
      row.netTotal = Math.max(0, roundMoney(row._savedLineNetSum));
      row.discountShare = Math.max(0, roundMoney(row.grossTotal - row.netTotal));
    });
    let _discAssigned = 0;
    dynamicRows.forEach((row, idx) => {
      let share = 0;
      if (dynamicGross > 0 && remainingDiscount > 0) {
        if (idx === dynamicRows.length - 1) {
          share = Math.max(0, roundMoney(remainingDiscount - _discAssigned));
        } else {
          share = roundMoney(remainingDiscount * row.grossTotal / dynamicGross);
          _discAssigned = roundMoney(_discAssigned + share);
        }
      }
      row.discountShare = share;
      row.netTotal = Math.max(0, roundMoney(row.grossTotal - share));
    });
  });

  const returns = (state.returns || [])
    .filter(ret => ret && !ret.isDeleted && same(ret.clientId))
    .slice()
    .sort((a, b) => toNum(a.ts) - toNum(b.ts));

  returns.filter(ret => ret.invoiceId).forEach(ret => {
    const row = rows.find(item =>
      String(item.invoiceId) === String(ret.invoiceId) &&
      String(item.productId) === String(ret.productId) &&
      Math.abs(toNum(item.unitPrice) - toNum(ret.unitPrice)) < 0.001
    ) || rows.find(item =>
      String(item.invoiceId) === String(ret.invoiceId) &&
      String(item.productId) === String(ret.productId)
    );
    if (row) row.returnedQty = roundMoney(row.returnedQty + toNum(ret.qty));
  });

  // Allocate old unlinked returns FIFO to matching invoice lines.
  returns.filter(ret => !ret.invoiceId).forEach(ret => {
    let left = Math.max(0, toNum(ret.qty));
    const matches = rows.filter(row =>
      String(row.productId) === String(ret.productId) &&
      Math.abs(toNum(row.unitPrice) - toNum(ret.unitPrice)) < 0.001
    );
    for (const row of matches) {
      if (left <= 0) break;
      const available = Math.max(0, roundMoney(row.soldQty - row.returnedQty));
      const take = Math.min(left, available);
      row.returnedQty = roundMoney(row.returnedQty + take);
      left = roundMoney(left - take);
    }
  });

  return rows.map(row => ({
    ...row,
    availQty: Math.max(0, roundMoney(row.soldQty - row.returnedQty)),
    effectiveUnitPrice: row.soldQty > 0 ? roundMoney(row.netTotal / row.soldQty) : 0
  })).filter(row => row.availQty > 0);
}

function renderClientReturnsTab(clientId) {
  const listEl = $('clientReturnableItemsList'), histEl = $('clientReturnsHistoryList');
  if (!listEl) return;
  const rows = getClientReturnableRows(clientId);
  listEl.innerHTML = rows.length ? rows.map((row, idx) =>
    '<div class="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">' +
      '<div><div class="font-bold text-sm text-slate-800">' + esc(row.name) + '</div>' +
      '<div class="text-xs text-slate-500 font-semibold">الفاتورة: <b>' + esc(row.invoiceId) + '</b> • ' + esc(row.invoiceDate) + '<br>' +
      'السعر بعد توزيع الخصم: <b>' + fmtCur(row.effectiveUnitPrice) + '</b> • متاح للإرجاع: <b class="text-emerald-700">' + fmt(row.availQty) + '</b></div></div>' +
      '<div class="flex items-center gap-1.5">' +
      '<input type="number" step="any" min="0.01" max="' + row.availQty + '" id="retQty_' + idx + '" placeholder="الكمية" class="w-24 bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-sm font-bold text-center">' +
      '<button onclick="processClientItemReturn(\'' + esc(clientId) + '\',\'' + esc(row.invoiceId) + '\',\'' + esc(row.productId) + '\',' + row.unitPrice + ',' + row.unitCost + ',' + row.availQty + ',\'retQty_' + idx + '\',' + row.netTotal + ',' + row.soldQty + ')" class="bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold"><i class="fa-solid fa-rotate-left"></i> إرجاع</button>' +
      '</div></div>'
  ).join('') : '<div class="text-center py-6 text-slate-400 text-sm font-bold">لا توجد أصناف قابلة للإرجاع</div>';

  const clientRets = (state.returns || []).filter(ret => !ret.isDeleted && String(ret.clientId) === String(clientId));
  histEl.innerHTML = clientRets.length
    ? clientRets.map(ret => '<div class="flex justify-between items-center border-b border-slate-200/70 pb-1"><span>' + esc(ret.date) + ' — <b>' + esc(ret.productName) + '</b> (' + fmt(ret.qty) + ')</span><span class="text-emerald-700 font-bold">-' + fmtCur(ret.amount != null ? ret.amount : ret.total) + '</span></div>').join('')
    : '<div class="text-slate-400 text-xs">لا توجد مرتجعات</div>';
}

async function processClientItemReturn(clientId, invoiceId, productId, unitPrice, unitCost, maxQty, inputId, netLineTotal, soldQty) {
  const client = state.clients.find(x => String(x.id) === String(clientId));
  const invoice = (state.invoices || []).find(x =>
    x && String(x.id) === String(invoiceId) && !x.isDeleted &&
    x.status === 'active' && String(x.clientId) === String(clientId)
  );
  if (!client || !invoice) return warn('الفاتورة غير متاحة', 'تعذر العثور على الفاتورة الأصلية أو أنها لم تعد نشطة.', 'warning');

  const qty = roundMoney(toNum($(inputId)?.value));
  const currentRow = getClientReturnableRows(clientId).find(row =>
    String(row.invoiceId) === String(invoiceId) &&
    String(row.productId) === String(productId) &&
    Math.abs(toNum(row.unitPrice) - toNum(unitPrice)) < 0.001
  );
  if (!(qty > 0)) return warn('خطأ', 'أدخل كمية صحيحة');
  if (!currentRow || qty > currentRow.availQty || qty > maxQty) {
    return warn('الكمية غير متاحة', 'الكمية المتاحة حالياً ' + fmt(currentRow ? currentRow.availQty : 0) + '. حدّث القائمة ثم حاول مجدداً.', 'error');
  }

  // Refund the proportional net line value after the original invoice discount.
  const sourceSoldQty = Math.max(0, toNum(soldQty) || toNum(currentRow.soldQty));
  const sourceNetTotal = Math.max(0, toNum(netLineTotal) || toNum(currentRow.netTotal));
  if (!(sourceSoldQty > 0)) return warn('تعذر الحساب', 'كمية الصنف الأصلية غير صحيحة.', 'error');
  // Cap cumulative refunds to the original net line value. The last return receives
  // the exact remainder so repeated rounded partial returns cannot over-refund.
  const linkedReturns = (state.returns || []).filter(ret => ret && !ret.isDeleted &&
    String(ret.invoiceId) === String(invoiceId) && String(ret.productId) === String(productId) &&
    Math.abs(toNum(ret.unitPrice) - toNum(unitPrice)) < 0.001);
  const alreadyRefunded = roundMoney(sumList(linkedReturns, ret => ret.amount != null ? ret.amount : ret.total));
  const remainingNetByQty = roundMoney(sourceNetTotal * Math.max(0, toNum(currentRow.availQty)) / sourceSoldQty);
  const remainingNetByAmount = Math.max(0, roundMoney(sourceNetTotal - alreadyRefunded));
  const availableRefund = Math.max(0, Math.min(remainingNetByQty, remainingNetByAmount));
  const isFinalReturn = qty >= toNum(currentRow.availQty) - 0.001;
  const amount = isFinalReturn ? availableRefund : Math.min(availableRefund, roundMoney(sourceNetTotal * qty / sourceSoldQty));
  if (!(amount > 0)) return warn('لا توجد قيمة متبقية', 'تم استرداد القيمة القابلة للإرجاع لهذا الصنف بالكامل.', 'warning');
  const product = state.products.find(p => String(p.id) === String(productId));
  const retChoice = await Swal.fire({
    title: 'طريقة إرجاع المبلغ',
    html: 'قيمة المرتجع بعد الخصم: <b>' + fmtCur(amount) + '</b><br>الفاتورة: <b>' + esc(invoiceId) + '</b> — ' + esc(client.name),
    icon: 'question',
    showDenyButton: true,
    showCancelButton: true,
    confirmButtonText: 'خصم من الدين',
    denyButtonText: 'إرجاع كاش من الصندوق',
    cancelButtonText: 'إلغاء',
    confirmButtonColor: '#0F5C4E',
    denyButtonColor: '#d97706'
  });
  if (retChoice.isDismissed) return;

  const refundType = retChoice.isDenied ? 'cash' : 'credit';
  const debtApplied = refundType === 'cash' ? Math.min(amount, invOutstanding(invoice)) : 0;
  // عند إرجاع كاش على فاتورة غير مسددة بالكامل: يُلغى الجزء غير المدفوع من الدين
  // ويُخرج من الصندوق فقط المبلغ الذي دُفع فعلاً نقداً (amount - debtApplied).
  const cashOut = refundType === 'cash' ? roundMoney(Math.max(0, amount - debtApplied)) : 0;
  const ts = Date.now();
  const retObj = {
    id: 'ret_' + ts + '_' + Math.random().toString(36).slice(2, 7),
    ts, date: nowStr(), clientId: String(clientId), clientName: client.name,
    invoiceId: String(invoiceId), productId, productName: product ? product.name : 'صنف',
    qty, unitPrice: toNum(unitPrice), unitCost: toNum(unitCost),
    amount, total: amount, profit: roundMoney(amount - calcLineTotal(unitCost, qty)),
    refundType,
    debtApplied,
    cashOut,
    exchangeRate: getRate(), _isDirty: true, _localTs: ts
  };

  state.returns.push(retObj);
  recalculateClientAllocations(clientId);
  logAudit('مرتجع زبون', client.name + ' أرجع ' + fmt(qty) + ' × ' + retObj.productName + ' من الفاتورة ' + invoiceId + ' بقيمة ' + fmtCur(amount));
  const ok = await saveToStorage();
  if (!ok) {
    state.returns = (state.returns || []).filter(ret => String(ret.id) !== String(retObj.id));
    recalculateClientAllocations(clientId);
    return;
  }

  renderClientReturnsTab(clientId);
  renderClientLedger(clientId);
  renderClientsGrid();
  renderAll();
  playSound('success');
  toast('تم إرجاع ' + fmt(qty) + ' × ' + retObj.productName + ' بقيمة ' + fmtCur(amount) + ' بعد الخصم');
}
window.processClientItemReturn = processClientItemReturn;

function shareClientStatementWhatsApp() {
  const c = state.clients.find(x => String(x.id) === String(state.currentLedgerClientId)); if (!c) return;
  const rawBal = getClientRawBalance(c.id);
  const pays = (state.payments || []).filter(p => !p.isDeleted && String(p.clientId) === String(c.id)).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const lastPay = pays[0];
  const balLine = rawBal > 0 ? `الرصيد المستحق (دين): ${fmtCur(rawBal)}` : (rawBal < 0 ? `رصيد دائن لكم: ${fmtCur(Math.abs(rawBal))}` : `الرصيد الحالي: لا يوجد دين (0)`);
  const lastLine = lastPay ? `آخر دفعة: ${fmtCur(lastPay.amount)} بتاريخ ${lastPay.date || ''}` : 'آخر دفعة: لا يوجد';
  const msg = `السلام عليكم،\nكشف حساب من *${state.storeInfo?.name || 'مركز عاشور'}*\nالزبون: ${c.name}\n${balLine}\n${lastLine}\nالتاريخ: ${nowStr()}\nشكراً لتعاملكم معنا.`;
  const phone = String(c.phone || '').replace(/\D/g, '');
  window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
}
window.shareClientStatementWhatsApp = shareClientStatementWhatsApp;

// 3.5 كشف حساب PDF / طباعة احترافي
function printClientStatementPDF() {
  const clientId = state.currentLedgerClientId;
  const c = state.clients.find(x => String(x.id) === String(clientId));
  if (!c) return;
  const same = (id) => String(id) === String(clientId);
  const invs = state.invoices.filter(i => !i.isDeleted && same(i.clientId) && i.status === 'active').sort((a,b) => (a.ts||0) - (b.ts||0));
  const dSales = (state.directSales || []).filter(s => s && !s.isDeleted && same(s.clientId)).sort((a,b) => (a.ts||0) - (b.ts||0));
  const pays = state.payments.filter(p => !p.isDeleted && same(p.clientId)).sort((a,b) => (a.ts||0) - (b.ts||0));
  const rets = state.returns.filter(r => !r.isDeleted && same(r.clientId)).sort((a,b) => (a.ts||0) - (b.ts||0));
  const opening = toNum(c.openingDebt);
  const salesSum = sumList(invs, i => i.total) + sumList(dSales, s => s.total);
  const paidSum = sumList(invs, i => i.paid) + sumList(dSales, s => s.paid) + sumList(pays, p => p.amount);
  const retsSum = sumList(rets, r => r.refundType === 'cash' ? toNum(r.debtApplied) : (r.amount != null ? r.amount : r.total));
  const bal = getClientRawBalance(clientId);
  const info = state.storeInfo || {};
  const logoUrl = new URL('./logo.png', location.href).href;

  const w = window.open('', '_blank', 'width=900,height=960');
  if (!w) return warn('تنبيه', 'يرجى السماح بالنوافذ المنبثقة لطباعة كشف الحساب');
  w.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>كشف حساب - ${esc(c.name)}</title>
    <style>
      @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap');
      *{box-sizing:border-box}
      body{font-family:'Cairo',Tahoma,Arial,sans-serif;padding:28px;color:#0f172a;background:#fff;margin:0}
      .wrap{max-width:840px;margin:0 auto}
      .hdr{display:flex;justify-content:space-between;align-items:center;gap:16px;border-bottom:3px solid #0F5C4E;padding-bottom:16px;margin-bottom:18px}
      .brand{display:flex;align-items:center;gap:14px}
      .brand img{width:76px;height:76px;object-fit:contain;border-radius:12px;border:1px solid #e2e8f0;padding:4px;background:#fff}
      .brand h1{margin:0;color:#0F5C4E;font-size:22px;font-weight:800}
      .brand p{margin:2px 0 0;color:#475569;font-size:12px;font-weight:600}
      .doc-meta{text-align:left;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:10px 16px}
      .doc-meta .ttl{font-size:15px;font-weight:800;color:#0F5C4E;margin-bottom:2px}
      .doc-meta .dt{font-size:11px;color:#475569;font-weight:600}
      .client-box{display:flex;justify-content:space-between;align-items:center;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px 16px;margin-bottom:16px;font-size:13px}
      .badge{display:inline-block;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;background:#e0f2fe;color:#0369a1;margin-right:6px}
      .cards{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:20px}
      .card{border:1px solid #cbd5e1;border-radius:12px;padding:12px 10px;text-align:center;background:#f8fafc}
      .card.bal{background:${bal > 0 ? '#fff1f2' : '#ecfdf5'};border-color:${bal > 0 ? '#fecdd3' : '#a7f3d0'}}
      .card small{display:block;color:#64748b;font-size:11px;font-weight:700;margin-bottom:4px}
      .card b{font-size:16px;font-weight:800}
      h3{margin:18px 0 8px;color:#0F5C4E;font-size:14px;font-weight:800;border-right:4px solid #0F5C4E;padding-right:8px}
      table{width:100%;border-collapse:collapse;margin-bottom:16px;font-size:12px}
      th,td{border:1px solid #e2e8f0;padding:8px 10px;text-align:right}
      th{background:#0F5C4E;color:#fff;font-weight:700}
      tbody tr:nth-child(even){background:#f8fafc}
      .ftr{margin-top:26px;padding-top:12px;border-top:1px dashed #cbd5e1;display:flex;justify-content:space-between;font-size:11px;color:#64748b;font-weight:600}
      .btn-print{background:#0F5C4E;color:#fff;border:none;padding:11px 28px;border-radius:10px;font-family:inherit;font-size:14px;font-weight:700;cursor:pointer}
      @media print{body{padding:10px}.no-print{display:none}}
    </style></head><body><div class="wrap">
    <div class="hdr">
      <div class="brand">
        <img src="${logoUrl}" alt="شعار المركز" onerror="this.style.display='none'">
        <div>
          <h1>${esc(info.name || 'مركز عاشور')}</h1>
          <p>${esc(info.phone ? 'هاتف: ' + info.phone : '')}${info.address ? ' • ' + esc(info.address) : ''}</p>
          ${info.showTaxInInvoice ? `<p>الرقم الضريبي: ${esc(info.taxNumber || '—')} | السجل التجاري: ${esc(info.branchNumber || '—')}</p>` : ''}
        </div>
      </div>
      <div class="doc-meta">
        <div class="ttl">كشف حساب زبون</div>
        <div class="dt">${nowStr()}</div>
      </div>
    </div>

    <div class="client-box">
      <div><b>الزبون:</b> ${esc(c.name)} <span class="badge">${c.type === 'wholesale' ? 'جملة' : 'تجزئة'}</span></div>
      <div>${c.phone ? `<b>هاتف:</b> ${esc(c.phone)}` : ''}${opening ? ` &nbsp;|&nbsp; <b>رصيد افتتاحي:</b> ${fmtCur(opening)}` : ''}</div>
    </div>

    <div class="cards">
      <div class="card"><small>إجمالي المبيعات</small><b>${fmtCur(salesSum)}</b></div>
      <div class="card"><small>إجمالي المدفوعات</small><b style="color:#047857">${fmtCur(paidSum)}</b></div>
      <div class="card"><small>إجمالي المرتجعات</small><b style="color:#b45309">${fmtCur(retsSum)}</b></div>
      <div class="card bal"><small>${bal < 0 ? 'رصيد دائن للزبون' : 'الرصيد الحالي المستحق'}</small><b style="color:${bal > 0 ? '#be123c' : '#047857'}">${fmtCur(Math.abs(bal))}</b></div>
    </div>

    ${opening !== 0 ? `<h3>الرصيد الافتتاحي</h3>
    <table><thead><tr><th>الرصيد عند البداية</th><th>المسدد</th><th>المرتجعات/التسويات</th><th>المتبقي</th></tr></thead><tbody>
      <tr><td>${fmtCur(opening)}</td><td>${fmtCur(c.openingDebtPaymentSettled)}</td><td>${fmtCur(c.openingDebtReturnSettled)}</td><td>${opening < 0 ? 'رصيد دائن ' + fmtCur(Math.abs(opening)) : fmtCur(Math.max(0, roundMoney(opening - toNum(c.openingDebtSettled))))}</td></tr>
    </tbody></table>` : ''}

    <h3>الفواتير (${invs.length})</h3>
    <table><thead><tr><th>التاريخ</th><th>رقم الفاتورة</th><th>الإجمالي</th><th>المدفوع</th><th>المرتجعات/التسويات</th><th>المتبقي</th></tr></thead><tbody>
      ${invs.map(i => `<tr><td>${esc(i.date)}</td><td>${esc(i.id)}</td><td>${fmtCur(i.total)}</td><td>${fmtCur(invoicePaidTotal(i))}</td><td>${fmtCur(i.returnSettled)}</td><td style="font-weight:700;color:${invOutstanding(i)>0?'#be123c':'#047857'}">${fmtCur(invOutstanding(i))}</td></tr>`).join('') || '<tr><td colspan="6" style="text-align:center;color:#64748b">لا توجد فواتير</td></tr>'}
    </tbody></table>

    ${dSales.length ? `<h3>المبيعات المباشرة (${dSales.length})</h3>
    <table><thead><tr><th>التاريخ</th><th>البيان</th><th>الإجمالي</th><th>إجمالي المدفوع</th><th>المرتجعات/التسويات</th><th>المتبقي</th></tr></thead><tbody>
      ${dSales.map(s => `<tr><td>${esc(s.date || '')}</td><td>${esc(s.name || 'بيع مباشر')}</td><td>${fmtCur(s.total)}</td><td>${fmtCur(directSalePaidTotal(s))}</td><td>${fmtCur(s.returnSettled)}</td><td>${fmtCur(directSaleOutstanding(s))}</td></tr>`).join('')}
    </tbody></table>` : ''}

    <h3>الدفعات المسجلة (${pays.length})</h3>
    <table><thead><tr><th>التاريخ</th><th>المبلغ</th><th>طريقة الدفع</th><th>الرصيد بعد الدفعة</th><th>ملاحظات</th></tr></thead><tbody>
      ${pays.map(p => `<tr><td>${esc(p.date)}</td><td style="font-weight:700;color:#047857">${fmtCur(p.amount)}</td><td>${esc(p.method || 'نقدي')}</td><td>${p.balanceAfter != null ? (toNum(p.balanceAfter) < 0 ? 'رصيد دائن ' + fmtCur(Math.abs(toNum(p.balanceAfter))) : fmtCur(p.balanceAfter)) : '—'}</td><td>${esc(p.notes || '')}</td></tr>`).join('') || '<tr><td colspan="5" style="text-align:center;color:#64748b">لا توجد دفعات</td></tr>'}
    </tbody></table>

    ${rets.length ? `<h3>المرتجعات (${rets.length})</h3>
    <table><thead><tr><th>التاريخ</th><th>الصنف</th><th>الكمية</th><th>القيمة</th></tr></thead><tbody>
      ${rets.map(r => `<tr><td>${esc(r.date || '')}</td><td>${esc(r.productName || '')}</td><td>${fmt(r.qty)}</td><td>${fmtCur(r.amount != null ? r.amount : r.total)}</td></tr>`).join('')}
    </tbody></table>` : ''}

    <div class="ftr">
      <span>شكراً لتعاملكم مع ${esc(info.name || 'مركز عاشور')}</span>
      <span>توقيع المحاسب / الإدارة: __________________</span>
    </div>

    <div class="no-print" style="text-align:center;margin-top:22px"><button class="btn-print" onclick="window.print()">طباعة / حفظ الكشف</button></div>
    </div><script>setTimeout(()=>window.print(),450);<\/script>
  </body></html>`);
  w.document.close();
}
window.printClientStatementPDF = printClientStatementPDF;

// 3.8 تجميع وطباعة وحذف إيصال المرتجع الموحّد (عرض كامل 74mm في الوسط)
function getReturnBatchKey(r) {
  if (!r) return '';
  if (r.batchId) return String(r.batchId);
  const idStr = String(r.id || '');
  const m = idStr.match(/^ret_(\d+)_\d+$/);
  if (m) return 'retb_' + m[1];
  if (r.invoiceId && r.ts) return 'retinv_' + r.invoiceId + '_' + Math.floor(Number(r.ts) / 60000);
  return idStr;
}
window.getReturnBatchKey = getReturnBatchKey;

function getReturnGroupItems(keyOrId) {
  const k = String(keyOrId || '');
  const active = (state.returns || []).filter(x => !x.isDeleted);
  let items = active.filter(x => getReturnBatchKey(x) === k || String(x.id) === k);
  if (!items.length) return [];
  const primaryKey = getReturnBatchKey(items[0]);
  items = active.filter(x => getReturnBatchKey(x) === primaryKey);
  return items;
}
window.getReturnGroupItems = getReturnGroupItems;

async function deleteReturnBatch(batchKey, clientId) {
  const items = getReturnGroupItems(batchKey);
  if (!items.length) return warn('تنبيه', 'لم يتم العثور على المرتجع');
  const totalAmt = sumList(items, x => (x.amount != null ? x.amount : x.total));
  const debtImpact = sumList(items, x => (x.refundType === 'cash' ? toNum(x.debtApplied) : toNum(x.amount != null ? x.amount : x.total)));
  const cid = clientId || items[0].clientId;
  const curBal = cid ? getClientRawBalance(cid) : 0;
  const newBal = roundMoney(curBal + debtImpact);
  const res = await Swal.fire({
    icon: 'warning',
    title: 'تأكيد حذف المرتجع',
    html: `<div style="text-align:right;font-size:13px">
      <p style="margin:0 0 8px;font-weight:700;color:#be123c">سيتم حذف إيصال المرتجع (${items.length} صنف) وإرجاع المبلغ لحساب الزبون:</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:8px;max-height:140px;overflow-y:auto;margin-bottom:8px">
        ${items.map(it => `<div style="display:flex;justify-content:space-between;padding:2px 0;font-weight:700"><span>${fmt(it.qty)} × ${esc(it.productName)}</span><span>${fmtCur(it.amount != null ? it.amount : it.total)}</span></div>`).join('')}
      </div>
      <div style="display:flex;justify-content:space-between;font-weight:900;font-size:15px"><span>إجمالي الإيصال:</span><span>${fmtCur(totalAmt)}</span></div>
      ${debtImpact !== totalAmt ? `<div style="display:flex;justify-content:space-between;font-size:13px;font-weight:800;color:#b45309;margin-top:2px"><span>أثر الدين فقط:</span><span>${fmtCur(debtImpact)}</span></div>` : ''}
      ${cid ? `<div style="font-size:12px;color:#475569;margin-top:4px">رصيد الزبون: ${fmtCur(curBal)} ← <b>${fmtCur(newBal)}</b></div>` : ''}
    </div>`,
    showCancelButton: true,
    confirmButtonText: 'نعم، احذف المرتجع',
    cancelButtonText: 'إلغاء',
    confirmButtonColor: '#e11d48',
    cancelButtonColor: '#64748b'
  });
  if (!res.isConfirmed) return;
  const result = await requestSecureArchiveBatch('returns', items.map(x => x.id), {
    auditType: 'أرشفة مرتجع',
    auditDetails: `${items[0].clientName || ''} — ${items.length} صنف بقيمة ${fmtCur(totalAmt)}`
  });
  if (result && result.ok) {
    if (cid) {
      if (typeof renderClientReturnsTab === 'function') renderClientReturnsTab(cid);
      renderClientLedger(cid);
    }
    renderClientsGrid(); renderAll(); playSound('success'); toast('تمت أرشفة المرتجع وحفظ التغيير');
  }
}
window.deleteReturnBatch = deleteReturnBatch;

function printReturnReceipt(retIdOrBatchKey) {
  const items = getReturnGroupItems(retIdOrBatchKey);
  if (!items.length) return warn('لا توجد بيانات', 'تعذّر العثور على تفاصيل إيصال المرتجع.', 'warning');
  const first = items[0];
  const totalAmt = sumList(items, x => (x.amount != null ? x.amount : x.total));
  const bal = first.clientId ? getClientRawBalance(first.clientId) : 0;
  const dispNum = String(getReturnBatchKey(first)).replace(/^(retb_|retinv_|ret_)/, '').slice(-8);
  const settlementLabel = items.some(x => x.refundType === 'cash') ? 'إرجاع نقدي' : 'خصم من الحساب';
  const data = {
    id: getReturnBatchKey(first), code: dispNum, date: first.date || nowStr(),
    clientName: first.clientName || '-', invoiceId: first.invoiceId || '',
    settlement: settlementLabel,
    items: items.map(x => ({ ...x })), total: totalAmt, balance: bal,
    notes: items.map(x => x.notes).filter(Boolean).join(' — ')
  };
  const rowsHtml = items.map(it => {
    const lineAmt = it.amount != null ? it.amount : it.total;
    return `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px dashed #e2e8f0;gap:8px">
      <div style="text-align:right"><div style="font-weight:800;color:#0f172a;font-size:13px">${esc(it.productName || '-')}</div><div style="font-size:11px;color:#64748b">${fmt(it.qty)} × ${fmtCur(toNum(it.qty)>0 ? toNum(lineAmt)/toNum(it.qty) : lineAmt)}</div></div>
      <div style="font-weight:900;color:#0f5c4e;font-size:13px;white-space:nowrap">${fmtCur(lineAmt)}</div>
    </div>`;
  }).join('');
  Swal.fire({
    title: 'إيصال مرتجع',
    html: `<div style="text-align:right;font-size:13px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:14px;padding:12px" class="num-tabular">
      <div style="text-align:center;border-bottom:2px solid #0f5c4e;padding-bottom:8px;margin-bottom:8px">
        <div style="font-weight:900;font-size:16px;color:#0f5c4e">${esc((state.storeInfo && state.storeInfo.name) || 'مركز عاشور')}</div>
        <div style="font-size:11px;color:#64748b">رقم الإيصال: <b>#${esc(dispNum)}</b> • ${esc(data.date)}</div>
      </div>
      <div style="display:flex;justify-content:space-between;margin-bottom:4px"><span style="color:#64748b">الزبون:</span><b>${esc(data.clientName)}</b></div>
      ${data.invoiceId ? `<div style="display:flex;justify-content:space-between;margin-bottom:4px"><span style="color:#64748b">الفاتورة:</span><b>${esc(data.invoiceId)}</b></div>` : ''}
      <div style="display:flex;justify-content:space-between;margin-bottom:8px"><span style="color:#64748b">الطريقة:</span><b style="color:#b45309">${esc(settlementLabel)}</b></div>
      <div style="border-top:1px solid #cbd5e1;padding-top:4px;margin-bottom:8px">${rowsHtml}</div>
      <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:900;color:#be123c;padding:6px 0;border-top:2px solid #0f172a"><span>إجمالي المرتجع:</span><span>${fmtCur(totalAmt)}</span></div>
      ${first.clientId ? `<div style="display:flex;justify-content:space-between;font-size:12px;font-weight:800;color:#0f5c4e;margin-top:4px"><span>رصيد الزبون الحالي:</span><span>${fmtCur(bal)}</span></div>` : ''}
      ${data.notes ? `<div style="font-size:11px;color:#475569;margin-top:6px;background:#fff;padding:6px 8px;border-radius:8px;border:1px solid #e2e8f0">ملاحظة: ${esc(data.notes)}</div>` : ''}
    </div>`,
    showCancelButton: true,
    confirmButtonText: '<i class="fa-solid fa-print"></i> إرسال للطباعة',
    cancelButtonText: 'إغلاق',
    confirmButtonColor: '#0F5C4E',
    width: 420
  }).then((res) => {
    if (!res.isConfirmed) return;
    if (!window.AshourPrinter) return warn('إعدادات الطابعة غير جاهزة', 'أعد تحميل النظام ثم حاول مرة أخرى.', 'warning');
    if (isMobilePrintDevice()) {
      window.AshourPrinter.dispatch('returns', data);
      toast('تم إرسال إيصال المرتجع للطابعة');
    } else {
      logPrintJob(data, 'out', 'printing');
      window.AshourPrinter.printOnLaptop('returns', data,
        () => setPrintJobStatus(data.id, 'out', 'dialog_closed'),
        () => warn('تعذرت الطباعة', 'تحقق من نافذة الطباعة والطابعة المتصلة.', 'error'));
    }
  });
}
window.printReturnReceipt = printReturnReceipt;

/* ---------- الشركات والمشتريات ---------- */
function getCompanyRawBalance(compId) {
  const same = (id) => String(id) === String(compId);
  const c = state.companies.find(x => same(x.id)); if (!c) return 0;
  return roundMoney(
    toNum(c.openingDebt)
    + sumList((state.purchases || []).filter(p => !p.isDeleted && same(p.companyId)), p => p.remaining)
    - sumList((state.companyPayments || []).filter(cp => same(cp.companyId) && !cp.isDeleted), cp => cp.amount)
  );
}
window.getCompanyRawBalance = getCompanyRawBalance;
// توزيع دفعات تسديد الشركات على أقدم الفواتير المفتوحة للعرض فقط (بدون تغيير معادلة الدين الأصلية أو الخصم المزدوج)
function getCompanyPurchaseDisplayMap(compId) {
  const same = (id) => String(id) === String(compId);
  const purList = (state.purchases || [])
    .filter(p => !p.isDeleted && same(p.companyId))
    .slice()
    .sort((a, b) => (toNum(a.ts) - toNum(b.ts)));
  let pool = sumList((state.companyPayments || []).filter(cp => !cp.isDeleted && same(cp.companyId)), cp => cp.amount);
  const map = new Map();
  purList.forEach(p => {
    const total = p.total != null ? toNum(p.total) : toNum(p.remaining);
    const paidAtInv = toNum(p.paid);
    const openRem = Math.max(0, roundMoney(toNum(p.remaining)));
    const alloc = Math.min(openRem, Math.max(0, pool));
    pool = roundMoney(pool - alloc);
    const effPaid = roundMoney(paidAtInv + alloc);
    const effRem = Math.max(0, roundMoney(openRem - alloc));
    map.set(String(p.id), { total, paidAtInv, allocFromPays: roundMoney(alloc), effPaid, effRem });
  });
  return map;
}
window.getCompanyPurchaseDisplayMap = getCompanyPurchaseDisplayMap;

function getCompanyDebt(compId) {
  return Math.max(0, getCompanyRawBalance(compId));
}
function getCompanyBalance(compId) { return getCompanyDebt(compId); }
function renderCompaniesGrid() {
  const search = normalizeArabic(($('companySearch')?.value || '').trim());
  const grid = $('companiesGrid');
  if (!grid) return;
  let companies = (state.companies || []).filter(c => c && !c.isDeleted);
  if (search) companies = companies.filter(c => normalizeArabic(c.name).includes(search) || normalizeArabic(c.distributorName).includes(search));
  grid.innerHTML = companies.map(c => {
    const same = (id) => String(id) === String(c.id);
    const purchases = (state.purchases || []).filter(p => same(p.companyId) && !p.isDeleted);
    const pays = (state.companyPayments || []).filter(p => same(p.companyId) && !p.isDeleted).slice().sort((a, b) => toNum(a.ts) - toNum(b.ts));
    const totalAccount = roundMoney(toNum(c.openingDebt) + sumList(purchases, p => p.total != null ? p.total : p.remaining));
    const totalPaid = roundMoney(sumList(purchases, p => p.paid || 0) + sumList(pays, cp => cp.amount));
    const rawBalance = getCompanyRawBalance(c.id);
    const debt = Math.max(0, rawBalance);
    const credit = Math.max(0, -rawBalance);
    const lastPur = purchases.length ? new Date(purchases[purchases.length - 1].ts).toLocaleDateString('ar-EG') : 'لا يوجد';
    const lastPayObj = pays.length ? pays[pays.length - 1] : null;
    const lastPayTxt = lastPayObj
      ? `${fmtCur(lastPayObj.amount)} · ${new Date(lastPayObj.ts || Date.now()).toLocaleDateString('ar-EG')}`
      : 'لا يوجد';
    return `
      <div class="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm hover:shadow-md transition">
        <div class="flex justify-between items-start mb-2">
          <h3 class="font-extrabold text-base text-slate-800">${esc(c.name)}</h3>
        </div>
        <div class="grid grid-cols-4 gap-1.5 text-center text-xs font-bold mb-2.5 border-t border-slate-100 pt-2">
          <div class="bg-slate-50 rounded-lg p-1.5"><span class="text-slate-500 block text-[10px]">إجمالي الحساب</span><span class="text-slate-800">${fmtCur(totalAccount)}</span></div>
          <div class="bg-emerald-50 rounded-lg p-1.5"><span class="text-emerald-700 block text-[10px]">المدفوع</span><span class="text-emerald-700">${fmtCur(totalPaid)}</span></div>
          <div class="bg-rose-50 rounded-lg p-1.5"><span class="text-rose-600 block text-[10px]">المتبقي علينا</span><span class="${debt > 0 ? 'text-rose-600' : 'text-emerald-600'}">${fmtCur(debt)}</span></div>
          <div class="bg-indigo-50 rounded-lg p-1.5"><span class="text-indigo-700 block text-[10px]">رصيد دائن لنا</span><span class="text-indigo-700">${fmtCur(credit)}</span></div>
        </div>
        <div class="flex justify-between text-[11px] font-semibold text-slate-500 mb-2.5 px-0.5">
          <span>آخر فاتورة: <b class="text-slate-700">${esc(lastPur)}</b></span>
          <span>آخر دفعة: <b class="text-emerald-700">${esc(lastPayTxt)}</b></span>
        </div>
        <button onclick="openCompanyDetail('${esc(c.id)}')" class="w-full bg-ashour hover:bg-ashour-dark text-white py-2 rounded-xl text-xs font-bold">فتح الملف</button>
      </div>`;
  }).join('') || `<div class="col-span-full text-center py-8 text-slate-400 text-sm font-bold">لا توجد شركات</div>`;
}
function openCompanyModal(compId = null) {
  $('compEditId').value = compId || '';
  if (compId) {
    const c = state.companies.find(x => String(x.id) === String(compId)); if (!c) return;
    $('companyModalTitle').textContent = 'تعديل شركة'; $('compNameInput').value = c.name || ''; $('compPhoneInput').value = c.phone || ''; $('compAddressInput').value = c.address || ''; $('compDistributorInput').value = c.distributorName || ''; $('compCycleInput').value = c.cycle || '';
  } else {
    $('companyModalTitle').textContent = 'إضافة شركة'; $('compNameInput').value = ''; $('compPhoneInput').value = ''; $('compAddressInput').value = ''; $('compDistributorInput').value = ''; $('compCycleInput').value = '';
  }
  openModal('companyModal');
}
window.openCompanyModal = openCompanyModal;
function calcCompanyProductMetrics(p) {
  const boxPrice = Math.max(0, toNum(p?.boxPrice));
  const piecesPerBox = Math.max(1, parseInt(p?.piecesPerBox, 10) || 1);
  const discountPct = Math.min(99.99, Math.max(0, toNum(p?.discountPct)));
  const bonusBuy = Math.max(0, toNum(p?.bonusBuy));
  const bonusFree = Math.max(0, toNum(p?.bonusFree));
  const afterDiscount = boxPrice * (1 - discountPct / 100);
  const hasBonus = bonusBuy > 0 && bonusFree > 0;
  const afterBonus = hasBonus ? afterDiscount * (bonusBuy / (bonusBuy + bonusFree)) : afterDiscount;
  const netPiecePrice = afterBonus / piecesPerBox;
  return {
    boxPrice: roundMoney(boxPrice),
    piecesPerBox,
    discountPct,
    bonusBuy,
    bonusFree,
    hasBonus,
    afterDiscount: roundMoney(afterDiscount),
    afterBonus: roundMoney(afterBonus),
    netPiecePrice: roundMoney(netPiecePrice)
  };
}

function fmtUsdVal(sypAmount, rate) {
  const r = toNum(rate) > 0 ? toNum(rate) : getRate();
  if (!(r > 0)) return '$0.00';
  return '$' + (toNum(sypAmount) / r).toFixed(2);
}

function fmtSypVal(sypAmount) {
  const n = roundMoney(toNum(sypAmount));
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ل.س.ج';
}

function setCompanyProductCurrency(cur) {
  const c = cur === 'USD' ? 'USD' : 'SYP';
  if ($('cpInputCurrency')) $('cpInputCurrency').value = c;
  const btnS = $('cpCurBtnSYP'), btnU = $('cpCurBtnUSD');
  if (btnS && btnU) {
    if (c === 'USD') {
      btnU.className = 'py-2 rounded-xl text-xs font-extrabold border-2 border-ashour bg-ashour text-white transition';
      btnS.className = 'py-2 rounded-xl text-xs font-extrabold border border-slate-200 bg-slate-50 text-slate-700 transition';
    } else {
      btnS.className = 'py-2 rounded-xl text-xs font-extrabold border-2 border-ashour bg-ashour text-white transition';
      btnU.className = 'py-2 rounded-xl text-xs font-extrabold border border-slate-200 bg-slate-50 text-slate-700 transition';
    }
  }
  const lbl = c === 'USD' ? '$' : 'ل.س.ج';
  if ($('cpCurLabel1')) $('cpCurLabel1').textContent = lbl;
  if ($('cpCurLabel2')) $('cpCurLabel2').textContent = lbl;
  updateCompanyProductCalcPreview();
}
window.setCompanyProductCurrency = setCompanyProductCurrency;

function updateCompanyProductCalcPreview() {
  const cur = $('cpInputCurrency')?.value === 'USD' ? 'USD' : 'SYP';
  const rawBox = Math.max(0, toNum($('cpBoxPriceInput')?.value));
  const rawCons = Math.max(0, toNum($('cpConsumerPriceInput')?.value));
  const boxSyp = cur === 'USD' ? usdToSyp(rawBox) : roundMoney(rawBox);
  const consSyp = cur === 'USD' ? usdToSyp(rawCons) : roundMoney(rawCons);
  const m = calcCompanyProductMetrics({
    boxPrice: boxSyp,
    piecesPerBox: $('cpPiecesPerBoxInput')?.value,
    discountPct: $('cpDiscountPctInput')?.value,
    bonusBuy: $('cpBonusBuyInput')?.value,
    bonusFree: $('cpBonusFreeInput')?.value
  });
  if ($('cpPiecePriceInput')) $('cpPiecePriceInput').value = m.netPiecePrice;
  if ($('cpPrevAfterDisc')) $('cpPrevAfterDisc').textContent = `${fmtSypVal(m.afterDiscount)} (${fmtUsdVal(m.afterDiscount)})`;
  if ($('cpPrevAfterBonus')) $('cpPrevAfterBonus').textContent = `${fmtSypVal(m.afterBonus)} (${fmtUsdVal(m.afterBonus)})`;
  if ($('cpPrevNetUnitSyp')) $('cpPrevNetUnitSyp').textContent = fmtSypVal(m.netPiecePrice);
  if ($('cpPrevNetUnitUsd')) $('cpPrevNetUnitUsd').textContent = fmtUsdVal(m.netPiecePrice);
  const mRow = $('cpPrevMarginRow'), mVal = $('cpPrevMarginVal');
  if (mRow && mVal) {
    if (consSyp > 0 && m.netPiecePrice > 0) {
      const diff = roundMoney(consSyp - m.netPiecePrice);
      const pct = ((diff / m.netPiecePrice) * 100).toFixed(1);
      mVal.textContent = `${diff >= 0 ? '+' : ''}${fmtSypVal(diff)} (${pct}%)`;
      mVal.className = diff >= 0 ? 'font-bold text-emerald-300' : 'font-bold text-rose-300';
      mRow.classList.remove('hidden');
    } else {
      mRow.classList.add('hidden');
    }
  }
}
window.updateCompanyProductCalcPreview = updateCompanyProductCalcPreview;

async function saveCompany() {
  const editId = $('compEditId').value;
  const name = $('compNameInput').value.trim();
  if (!name) return warn('خطأ', 'أدخل اسم الشركة');
  const data = { name, phone: $('compPhoneInput').value.trim(), address: $('compAddressInput').value.trim(), distributorName: $('compDistributorInput').value.trim(), cycle: $('compCycleInput').value.trim() };
  let newCompId = null;
  if (editId) {
    const c = state.companies.find(x => String(x.id) === String(editId));
    if (!c) return;
    Object.assign(c, data);
    touchItem(c);
    logAudit('تعديل شركة', name);
  } else {
    newCompId = 'comp_' + Date.now();
    state.companies.push(touchItem({ id: newCompId, ...data, openingDebt: 0, products: [] }));
    logAudit('إضافة شركة', name);
  }
  await saveToStorage();
  closeModal('companyModal');
  renderCompaniesGrid();
  populatePurchaseCompanySelect();
  playSound('success');
  toast(editId ? 'تم حفظ التعديلات' : 'تمت إضافة الشركة');
  if (newCompId) {
    openCompanyDetail(newCompId);
  } else if (state.activeCompanyId && String(state.activeCompanyId) === String(editId)) {
    openCompanyDetail(editId);
  }
}
window.saveCompany = saveCompany;

function openCompanyDetail(compId) {
  state.activeCompanyId = compId;
  const c = state.companies.find(x => String(x.id) === String(compId)); if (!c) return;
  const same = (id) => String(id) === String(c.id);
  const compPurchases = (state.purchases || []).filter(p => !p.isDeleted && same(p.companyId));
  const compPayments = (state.companyPayments || []).filter(cp => !cp.isDeleted && same(cp.companyId));
  const totalPurchases = roundMoney(toNum(c.openingDebt) + sumList(compPurchases, p => p.total != null ? p.total : p.remaining));
  const paidOnPurchases = sumList(compPurchases, p => p.paid || 0);
  const totalPaid = roundMoney(paidOnPurchases + sumList(compPayments, cp => cp.amount));
  const debt = getCompanyDebt(c.id);

  $('companyDetailName').textContent = c.name;
  $('companyDetailInfo').textContent = `${c.phone || '-'} • ${c.address || '-'}`;
  $('compDetailDistributor').textContent = c.distributorName || '-';
  $('compDetailCycle').textContent = c.cycle || '-';
  if ($('compDetailTotalPurchases')) $('compDetailTotalPurchases').textContent = fmtCur(totalPurchases);
  if ($('compDetailTotalPaid')) $('compDetailTotalPaid').textContent = fmtCur(totalPaid);
  if ($('compDetailDebt')) $('compDetailDebt').textContent = fmtCur(debt);
  if ($('compDetailProductsCount')) $('compDetailProductsCount').textContent = String((c.products || []).length);
  if ($('companyProductSearch')) $('companyProductSearch').value = '';
  renderCompanyProducts(c);
  renderCompanyTransactions(c);
  switchTab('company-detail');
}
window.openCompanyDetail = openCompanyDetail;

function renderCompanyProducts(compArg) {
  const c = compArg || state.companies.find(x => String(x.id) === String(state.activeCompanyId));
  const grid = $('companyProductsGrid');
  if (!c || !grid) return;
  const allProds = Array.isArray(c.products) ? c.products : [];
  const archivedProductIds = new Set((Array.isArray(c.archivedProductIds) ? c.archivedProductIds : []).map(String));
  const isArchivedCompanyProduct = (p, idx) => p && archivedProductIds.has(String(p.id || stableCompanyProductId(c.id, idx, p.name)));
  const activeProductCount = allProds.filter((p, idx) => p && !isArchivedCompanyProduct(p, idx)).length;
  if ($('compDetailProductsCount')) $('compDetailProductsCount').textContent = String(activeProductCount);
  const q = normalizeArabic(($('companyProductSearch')?.value || '').trim());
  const rows = allProds
    .map((p, idx) => ({ p, idx }))
    .filter(({ p, idx }) => p && !isArchivedCompanyProduct(p, idx) && (!q || normalizeArabic(p.name || '').includes(q)));

  if (!rows.length) {
    grid.innerHTML = `<div class="col-span-full text-center py-10 text-slate-400 text-sm font-bold"><i class="fa-solid fa-box-open text-3xl mb-2 block opacity-40"></i>${activeProductCount ? 'لا توجد نتائج مطابقة للبحث' : 'لا توجد منتجات مسجّلة لهذه الشركة بعد — اضغط «إضافة منتج» للبدء'}</div>`;
    return;
  }

  grid.innerHTML = rows.map(({ p, idx }) => {
    const m = calcCompanyProductMetrics(p);
    const netUnit = m.netPiecePrice > 0 ? m.netPiecePrice : roundMoney(toNum(p.piecePrice));
    const normName = normalizeArabic(p.name || '');
    const storeMatch = normName ? (state.products || []).find(sp => !sp.isDeleted && normalizeArabic(sp.name || '') === normName) : null;
    const sellPrice = storeMatch ? toNum(storeMatch.price || storeMatch.retailPrice) : 0;
    const marginHtml = sellPrice > 0 && netUnit > 0
      ? (() => {
          const diff = roundMoney(sellPrice - netUnit);
          const pct = ((diff / netUnit) * 100).toFixed(1);
          return `<div class="flex justify-between text-[11px] pt-1 border-t border-dashed border-slate-200">
            <span class="text-slate-500">سعر البيع بالمتجر: <b>${fmtCur(sellPrice)}</b></span>
            <span class="font-extrabold ${diff >= 0 ? 'text-emerald-700' : 'text-rose-600'}">${diff >= 0 ? '+' : ''}${pct}%</span>
          </div>`;
        })()
      : '';
    const badges = [];
    if (m.discountPct > 0) badges.push(`<span class="bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full text-[11px] font-extrabold">حسم ${m.discountPct}%</span>`);
    if (m.hasBonus) badges.push(`<span class="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full text-[11px] font-extrabold">عرض: ${m.bonusBuy} + ${m.bonusFree} مجاناً</span>`);
    const updDate = p.updatedAt ? new Date(p.updatedAt).toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' }) : '';

    return `<div class="bg-white border border-slate-200 hover:border-ashour/40 rounded-2xl p-3.5 shadow-sm hover:shadow-md transition flex flex-col justify-between gap-2.5">
      <div>
        <div class="flex items-start justify-between gap-2">
          <h5 class="font-extrabold text-sm text-slate-800 leading-snug">${esc(p.name)}</h5>
          ${updDate ? `<span class="text-[10px] text-slate-400 font-semibold whitespace-nowrap shrink-0">${esc(updDate)}</span>` : ''}
        </div>
        ${badges.length ? `<div class="flex flex-wrap gap-1.5 mt-1.5">${badges.join('')}</div>` : ''}
        <div class="mt-2.5 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-center justify-between">
          <span class="text-xs font-extrabold text-emerald-800">صافي سعر العلبة</span>
          <div class="text-left">
            <div class="font-extrabold text-emerald-700 text-sm leading-tight">${fmtSypVal(netUnit)}</div>
            <div class="text-[11px] font-bold text-emerald-600/80">${fmtUsdVal(netUnit)}</div>
          </div>
        </div>
        <div class="mt-2 space-y-1 text-xs font-semibold text-slate-600">
          <div class="flex justify-between"><span>سعر الطرد (${m.piecesPerBox} علبة):</span><span class="font-bold text-slate-800">${fmtCur(m.boxPrice)}</span></div>
          ${(m.discountPct > 0 || m.hasBonus) ? `<div class="flex justify-between"><span>الطرد الفعلي بعد الخصم/العرض:</span><span class="font-bold text-amber-700">${fmtCur(m.afterBonus)}</span></div>` : ''}
          ${toNum(p.consumerPrice) > 0 ? `<div class="flex justify-between"><span>سعر المستهلك المقترح:</span><span class="font-bold text-emerald-700">${fmtCur(p.consumerPrice)}</span></div>` : ''}
          ${marginHtml}
        </div>
      </div>
      <div class="pt-2.5 border-t border-slate-100 flex items-center gap-2">
        <button type="button" onclick="openCompanyProductModal(${idx})" class="flex-1 bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white border border-indigo-200 py-1.5 px-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1"><i class="fa-solid fa-pen"></i> تعديل</button>
        <button type="button" onclick="deleteCompanyProduct(${idx})" class="flex-1 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 py-1.5 px-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1"><i class="fa-solid fa-trash"></i> حذف</button>
      </div>
    </div>`;
  }).join('');
}
window.renderCompanyProducts = renderCompanyProducts;

function addProductDirectlyToCompany() {
  const c = state.companies.find(x => String(x.id) === String(state.activeCompanyId)); if (!c) return;
  if ($('cpModalTitle')) $('cpModalTitle').innerHTML = '<i class="fa-solid fa-plus-circle text-ashour-gold"></i> إضافة منتج للشركة';
  $('cpEditIdx').value = '';
  $('cpNameInput').value = '';
  $('cpBoxPriceInput').value = '';
  $('cpPiecesPerBoxInput').value = '12';
  if ($('cpDiscountPctInput')) $('cpDiscountPctInput').value = '0';
  if ($('cpBonusBuyInput')) $('cpBonusBuyInput').value = '0';
  if ($('cpBonusFreeInput')) $('cpBonusFreeInput').value = '0';
  $('cpPiecePriceInput').value = '';
  $('cpConsumerPriceInput').value = '';
  setCompanyProductCurrency(state.displayCurrency === 'USD' ? 'USD' : 'SYP');
  openModal('companyProductModal');
}
window.addProductDirectlyToCompany = addProductDirectlyToCompany;

function openCompanyProductModal(idx) {
  const c = state.companies.find(x => String(x.id) === String(state.activeCompanyId)); if (!c || !c.products?.[idx]) return;
  const p = c.products[idx];
  const cur = p.inputCurrency === 'USD' ? 'USD' : (state.displayCurrency === 'USD' ? 'USD' : 'SYP');
  const rate = getRate();
  if ($('cpModalTitle')) $('cpModalTitle').innerHTML = '<i class="fa-solid fa-pen text-ashour-gold"></i> تعديل منتج الشركة';
  $('cpEditIdx').value = idx;
  $('cpNameInput').value = p.name || '';
  $('cpBoxPriceInput').value = toNum(p.boxPrice) ? (cur === 'USD' && rate > 0 ? (toNum(p.boxPrice) / rate).toFixed(2) : roundMoney(toNum(p.boxPrice))) : '';
  $('cpPiecesPerBoxInput').value = Math.max(1, parseInt(p.piecesPerBox, 10) || 1);
  if ($('cpDiscountPctInput')) $('cpDiscountPctInput').value = toNum(p.discountPct) || 0;
  if ($('cpBonusBuyInput')) $('cpBonusBuyInput').value = toNum(p.bonusBuy) || 0;
  if ($('cpBonusFreeInput')) $('cpBonusFreeInput').value = toNum(p.bonusFree) || 0;
  $('cpConsumerPriceInput').value = toNum(p.consumerPrice) ? (cur === 'USD' && rate > 0 ? (toNum(p.consumerPrice) / rate).toFixed(2) : roundMoney(toNum(p.consumerPrice))) : '';
  setCompanyProductCurrency(cur);
  openModal('companyProductModal');
}
window.openCompanyProductModal = openCompanyProductModal;

async function saveCompanyProductEdit() {
  const c = state.companies.find(x => String(x.id) === String(state.activeCompanyId)); if (!c) return;
  const idxVal = $('cpEditIdx').value, editIndex = idxVal === '' ? -1 : parseInt(idxVal, 10), name = $('cpNameInput').value.trim();
  const previousProducts = JSON.parse(JSON.stringify(Array.isArray(c.products) ? c.products : []));
  const previousCompanyMeta = { updatedAt: c.updatedAt, _localTs: c._localTs, _isDirty: c._isDirty };
  if (!name) return warn('خطأ', 'أدخل اسم المنتج');
  const cur = $('cpInputCurrency')?.value === 'USD' ? 'USD' : 'SYP';
  const rawBox = Math.max(0, toNum($('cpBoxPriceInput').value));
  const rawCons = Math.max(0, toNum($('cpConsumerPriceInput').value));
  const boxSyp = cur === 'USD' ? usdToSyp(rawBox) : roundMoney(rawBox);
  const consSyp = cur === 'USD' ? usdToSyp(rawCons) : roundMoney(rawCons);
  const piecesPerBox = Math.max(1, parseInt($('cpPiecesPerBoxInput').value, 10) || 1);
  const discountPct = Math.min(99.99, Math.max(0, toNum($('cpDiscountPctInput')?.value)));
  const bonusBuy = Math.max(0, toNum($('cpBonusBuyInput')?.value));
  const bonusFree = Math.max(0, toNum($('cpBonusFreeInput')?.value));
  const m = calcCompanyProductMetrics({ boxPrice: boxSyp, piecesPerBox, discountPct, bonusBuy, bonusFree });

  if (!Array.isArray(c.products)) c.products = [];
  const existing = editIndex >= 0 ? c.products[editIndex] : null;
  const productUid = existing && existing.id ? existing.id : (existing ? stableCompanyProductId(c.id, editIndex, existing.name) : 'cp_new_' + (window.crypto && typeof window.crypto.randomUUID === 'function' ? window.crypto.randomUUID() : Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10)));
  const productTs = Date.now();
  const item = {
    id: productUid, sortOrder: existing && existing.sortOrder != null ? existing.sortOrder : (editIndex >= 0 ? editIndex : c.products.length),
    name,
    boxPrice: m.boxPrice,
    piecesPerBox: m.piecesPerBox,
    discountPct: m.discountPct,
    bonusBuy: m.bonusBuy,
    bonusFree: m.bonusFree,
    effectiveBoxPrice: m.afterBonus,
    piecePrice: m.netPiecePrice,
    consumerPrice: consSyp,
    inputCurrency: cur,
    updatedAt: productTs, _localTs: productTs
  };
  if (editIndex >= 0) c.products[editIndex] = item;
  else c.products.push(item);
  touchItem(c);
  const saved = await saveToStorage();
  if (!saved) {
    c.products = previousProducts;
    ['updatedAt','_localTs','_isDirty'].forEach(k => { if (previousCompanyMeta[k] === undefined) delete c[k]; else c[k] = previousCompanyMeta[k]; });
    return warn('تعذر الحفظ', 'لم يتم حفظ تعديل منتج الشركة. حاول مرة أخرى.', 'error');
  }
  closeModal('companyProductModal');
  renderCompanyProducts(c);
  renderCompaniesGrid();
  playSound('success');
  toast(idxVal !== '' ? 'تم تعديل المنتج' : 'تمت إضافة المنتج');
}
window.saveCompanyProductEdit = saveCompanyProductEdit;

async function deleteCompanyProduct(idx) {
  const c = state.companies.find(x => String(x.id) === String(state.activeCompanyId));
  if (!c || !c.products?.[idx]) return;
  const product = c.products[idx];
  const productId = String(product.id || stableCompanyProductId(c.id, idx, product.name));
  const r = await Swal.fire({
    title: 'أرشفة منتج الشركة؟',
    text: `هل تريد أرشفة «${product.name || 'هذا المنتج'}»؟ لن يُحذف من السجل.`,
    icon: 'warning', showCancelButton: true,
    confirmButtonColor: '#dc2626', cancelButtonColor: '#64748b',
    confirmButtonText: 'نعم، أرشفة', cancelButtonText: 'إلغاء'
  });
  if (!r.isConfirmed) return;
  const result = await requestSecureArchive('companies', c.id, {
    action: 'archive-company-product', productId, productIndex: idx,
    auditType: 'أرشفة منتج شركة', auditDetails: `${c.name || c.companyName || c.id}: ${product.name || productId}`
  });
  if (result && result.ok) {
    renderCompanyProducts(c); renderCompaniesGrid();
    toast('تمت أرشفة منتج الشركة');
  }
}
window.deleteCompanyProduct = deleteCompanyProduct;

function openCompanyPaymentModal() {
  const c = state.companies.find(x => String(x.id) === String(state.activeCompanyId)); if (!c) return;
  const debt = getCompanyDebt(c.id);
  if ($('payCompanyNameLabel')) $('payCompanyNameLabel').textContent = c.name;
  if ($('payCompanyCurrentDebt')) $('payCompanyCurrentDebt').textContent = fmtCur(debt);
  if ($('payCompanyCurrencyLabel')) $('payCompanyCurrencyLabel').textContent = state.displayCurrency === 'USD' ? '$' : 'ل.س.ج';
  if ($('payCompanyAmount')) $('payCompanyAmount').value = '';
  if ($('payCompanyNotes')) $('payCompanyNotes').value = '';
  if ($('payCompanyMethod')) $('payCompanyMethod').value = 'نقدي';
  updateCompanyPaymentPreview();
  openModal('companyPaymentModal');
}
window.openCompanyPaymentModal = openCompanyPaymentModal;

function fillCompanyPaymentAmount(fraction) {
  const c = state.companies.find(x => String(x.id) === String(state.activeCompanyId)); if (!c) return;
  const debtSyp = getCompanyDebt(c.id) * Math.max(0, toNum(fraction));
  const rate = getRate();
  const val = state.displayCurrency === 'USD' && rate > 0 ? Number((debtSyp / rate).toFixed(2)) : roundMoney(debtSyp);
  if ($('payCompanyAmount')) $('payCompanyAmount').value = val > 0 ? val : '';
  updateCompanyPaymentPreview();
}
window.fillCompanyPaymentAmount = fillCompanyPaymentAmount;

function updateCompanyPaymentPreview() {
  const c = state.companies.find(x => String(x.id) === String(state.activeCompanyId));
  const rawDebt = c ? getCompanyRawBalance(c.id) : 0;
  const raw = Math.max(0, toNum($('payCompanyAmount')?.value));
  const amtSyp = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  const rem = roundMoney(rawDebt - amtSyp);
  const el = $('payCompanyAfterVal');
  if (el) {
    if (rem < 0) {
      el.textContent = `رصيد دائن لكم: ${fmtCur(Math.abs(rem))}`;
      el.className = 'font-extrabold text-emerald-700 text-sm num-tabular';
    } else {
      el.textContent = fmtCur(rem);
      el.className = rem > 0 ? 'font-extrabold text-rose-600 text-sm num-tabular' : 'font-extrabold text-slate-600 text-sm num-tabular';
    }
  }
}
window.updateCompanyPaymentPreview = updateCompanyPaymentPreview;

async function recordCompanyPayment() {
  const compId = state.activeCompanyId; const c = state.companies.find(x => String(x.id) === String(compId)); if (!c) return;
  const raw = toNum($('payCompanyAmount').value);
  const amt = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  if (!(amt > 0)) return warn('خطأ', 'أدخل مبلغاً صحيحاً');
  const prevDebt = getCompanyRawBalance(compId);
  const balAfter = roundMoney(prevDebt - amt);
  const payMethod = $('payCompanyMethod')?.value || 'نقدي';
  const notes = ($('payCompanyNotes')?.value || '').trim() || 'تسديد للشركة';
  const rate = getRate();
  const cpNow = Date.now();
  const cp = touchItem({
    id: 'cp_' + cpNow + '_' + (typeof getDeviceCode === 'function' ? getDeviceCode() : 'X') + '_' + Math.random().toString(36).slice(2, 6),
    ts: cpNow,
    date: nowStr(),
    companyId: compId,
    companyName: c.name,
    amount: amt,
    method: payMethod,
    balanceBefore: prevDebt,
    balanceAfter: balAfter,
    notes,
    exchangeRate: rate
  });
  state.companyPayments.push(cp);
  logAudit('تسديد شركة', `${c.name}: ${fmtCur(amt)}`);
  const ok = await saveToStorage();
  if (!ok) { state.companyPayments.pop(); return; }
  closeModal('companyPaymentModal');
  openCompanyDetail(compId);
  renderCompaniesGrid();
  playSound('success');
  toast('تم تسجيل التسديد بنجاح');
  showPaymentReceiptModal({
    kind: 'company',
    id: cp.id,
    date: cp.date,
    partyName: c.name,
    partyPhone: c.phone || '',
    distributorName: c.distributorName || '',
    method: payMethod,
    prevBalance: prevDebt,
    paidAmount: amt,
    remBalance: balAfter,
    notes
  });
}
window.recordCompanyPayment = recordCompanyPayment;

// ==================== إضافة دين وسجل معاملات الشركة ====================
function openCompanyDebtModal() {
  const c = state.companies.find(x => String(x.id) === String(state.activeCompanyId)); if (!c) return;
  const debt = getCompanyDebt(c.id);
  if ($('debtCompanyNameLabel')) $('debtCompanyNameLabel').textContent = c.name;
  if ($('debtCompanyCurrentDebt')) $('debtCompanyCurrentDebt').textContent = fmtCur(debt);
  if ($('debtCompanyCurrencyLabel')) $('debtCompanyCurrencyLabel').textContent = state.displayCurrency === 'USD' ? '$' : 'ل.س.ج';
  if ($('debtCompanyAmount')) $('debtCompanyAmount').value = '';
  if ($('debtCompanyNotes')) $('debtCompanyNotes').value = '';
  updateCompanyDebtPreview();
  openModal('companyDebtModal');
}
window.openCompanyDebtModal = openCompanyDebtModal;

function updateCompanyDebtPreview() {
  const c = state.companies.find(x => String(x.id) === String(state.activeCompanyId));
  const debt = c ? getCompanyDebt(c.id) : 0;
  const raw = Math.max(0, toNum($('debtCompanyAmount')?.value));
  const amtSyp = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  const after = roundMoney(debt + amtSyp);
  if ($('debtCompanyAfterVal')) $('debtCompanyAfterVal').textContent = fmtCur(after);
}
window.updateCompanyDebtPreview = updateCompanyDebtPreview;

async function recordCompanyDebt() {
  const compId = state.activeCompanyId;
  const c = state.companies.find(x => String(x.id) === String(compId)); if (!c) return;
  const raw = toNum($('debtCompanyAmount')?.value);
  const amt = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  if (!(amt > 0)) return warn('خطأ', 'أدخل مبلغ دين صحيحاً');
  const notes = ($('debtCompanyNotes')?.value || '').trim() || 'دين مضاف على الحساب';
  const pur = {
    id: 'pur_d_' + Date.now(),
    ts: Date.now(),
    date: nowStr(),
    companyId: compId,
    companyName: c.name,
    items: [],
    total: amt,
    paid: 0,
    remaining: amt,
    notes,
    isManualDebt: true,
    exchangeRate: getRate(),
    _isDirty: true,
    _localTs: Date.now()
  };
  if (!Array.isArray(state.purchases)) state.purchases = [];
  state.purchases.push(pur);
  logAudit('إضافة دين شركة', `${c.name}: ${fmtCur(amt)}`);
  const ok = await saveToStorage();
  if (!ok) { state.purchases.pop(); return; }
  closeModal('companyDebtModal');
  openCompanyDetail(compId);
  renderCompaniesGrid();
  playSound('success');
  toast('تمت إضافة الدين بنجاح');
}
window.recordCompanyDebt = recordCompanyDebt;

function setCompanyTxFilter(filter) {
  state.companyTxFilter = filter || 'all';
  const btns = {
    all: $('compTxFilterAll'),
    debts: $('compTxFilterDebts'),
    payments: $('compTxFilterPayments')
  };
  Object.keys(btns).forEach(k => {
    const el = btns[k];
    if (!el) return;
    if (k === state.companyTxFilter) {
      el.className = 'px-3 py-1.5 rounded-xl text-xs font-extrabold bg-ashour text-white transition';
    } else {
      el.className = 'px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 transition';
    }
  });
  renderCompanyTransactions();
}
window.setCompanyTxFilter = setCompanyTxFilter;

function renderCompanyTransactions(compArg) {
  const c = compArg || state.companies.find(x => String(x.id) === String(state.activeCompanyId));
  const box = $('companyTransactionsList');
  if (!c || !box) return;
  const same = (id) => String(id) === String(c.id);
  const filter = state.companyTxFilter || 'all';

  const rows = [];
  if (toNum(c.openingDebt) > 0) {
    rows.push({
      kind: 'debt',
      ts: 0,
      date: 'افتتاحي',
      badge: 'رصيد افتتاحي',
      badgeCls: 'bg-slate-200 text-slate-700',
      title: 'رصيد افتتاحي للشركة',
      subtitle: '',
      amount: toNum(c.openingDebt),
      sign: '+',
      amtCls: 'text-rose-600'
    });
  }
  (state.purchases || []).filter(p => !p.isDeleted && same(p.companyId)).forEach(p => {
    const isManual = !!p.isManualDebt;
    const totalAmt = p.total != null ? toNum(p.total) : toNum(p.remaining);
    const paidAmt = toNum(p.paid);
    const subParts = [];
    if (p.notes) subParts.push(p.notes);
    if (!isManual && Array.isArray(p.items) && p.items.length) subParts.push(`${p.items.length} صنف`);
    if (paidAmt > 0) subParts.push(`مدفوع مع الفاتورة: ${fmtCur(paidAmt)}`);
    rows.push({
      kind: 'debt',
      id: p.id,
      isManual,
      ts: toNum(p.ts),
      date: p.date || '',
      badge: isManual ? 'دين مضاف' : 'فاتورة شراء',
      badgeCls: isManual ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800',
      title: isManual ? (p.notes || 'دين على الحساب') : `فاتورة شراء #${String(p.id).slice(-6)}`,
      subtitle: subParts.join(' • '),
      amount: totalAmt,
      sign: '+',
      amtCls: 'text-rose-600',
      canDelete: true
    });
  });
  (state.companyPayments || []).filter(cp => !cp.isDeleted && same(cp.companyId)).forEach(cp => {
    const subParts = [cp.method || 'نقدي'];
    if (cp.notes) subParts.push(cp.notes);
    if (cp.balanceAfter != null) subParts.push(`المتبقي بعد الدفع: ${fmtCur(cp.balanceAfter)}`);
    rows.push({
      kind: 'payment',
      id: cp.id,
      ts: toNum(cp.ts),
      date: cp.date || '',
      badge: 'دفعة تسديد',
      badgeCls: 'bg-emerald-100 text-emerald-800',
      title: `تسديد للشركة #${String(cp.id).slice(-6)}`,
      subtitle: subParts.join(' • '),
      amount: toNum(cp.amount),
      sign: '−',
      amtCls: 'text-emerald-700',
      canPrint: true,
      canDelete: true
    });
  });

  // حساب الرصيد التراكمي بعد كل حركة بالترتيب الزمني
  const chron = rows.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0));
  let running = 0;
  chron.forEach(r => {
    if (r.kind === 'debt') {
      const pObj = r.id ? (state.purchases || []).find(p => String(p.id) === String(r.id)) : null;
      const paidHere = pObj ? toNum(pObj.paid) : 0;
      const remHere = pObj ? toNum(pObj.remaining) : toNum(r.amount);
      r.colDebt = toNum(r.amount);
      r.colPaid = paidHere;
      running = roundMoney(running + remHere);
    } else {
      r.colDebt = 0;
      r.colPaid = toNum(r.amount);
      running = roundMoney(running - toNum(r.amount));
    }
    r.balAfter = running;
  });

  const filtered = chron
    .filter(r => filter === 'all' || (filter === 'debts' && r.kind === 'debt') || (filter === 'payments' && r.kind === 'payment'))
    .reverse();

  if (!filtered.length) {
    box.innerHTML = `<div class="p-8 text-center text-slate-400 text-sm font-bold"><i class="fa-solid fa-receipt text-3xl mb-2 block opacity-40"></i>لا توجد معاملات مسجّلة حتى الآن</div>`;
    return;
  }

  box.innerHTML = filtered.map(r => {
    const actions = [];
    if (r.canPrint) {
      actions.push(`<button type="button" onclick="reprintCompanyPaymentReceipt('${esc(r.id)}')" class="bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200 px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1" title="طباعة وصل التسديد"><i class="fa-solid fa-print"></i> وصل</button>`);
    }
    if (r.canDelete) {
      const fn = r.kind === 'payment' ? `deleteCompanyPayment('${esc(r.id)}')` : `deleteCompanyPurchaseDebt('${esc(r.id)}')`;
      actions.push(`<button type="button" onclick="${fn}" class="bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white border border-rose-200 px-2 py-1.5 rounded-lg text-xs font-bold transition" title="حذف"><i class="fa-solid fa-trash"></i></button>`);
    }
    return `<div class="p-3 bg-white hover:bg-slate-50 transition space-y-2">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-1.5 mb-0.5">
            <span class="px-2 py-0.5 rounded-md text-[10.5px] font-extrabold ${r.badgeCls}">${esc(r.badge)}</span>
            <span class="text-[11px] font-semibold text-slate-400">${esc(r.date)}</span>
          </div>
          <div class="text-sm font-extrabold text-slate-800 truncate">${esc(r.title)}</div>
          ${r.subtitle ? `<div class="text-xs text-slate-500 font-semibold mt-0.5">${esc(r.subtitle)}</div>` : ''}
        </div>
        <div class="flex items-center gap-1.5 shrink-0">${actions.join('')}</div>
      </div>
      <div class="grid grid-cols-3 gap-1.5 text-center text-[11px] font-bold">
        <div class="bg-rose-50/70 border border-rose-100 rounded-lg py-1 px-1.5"><span class="text-slate-500 block text-[10px]">دين / فاتورة</span><span class="${r.colDebt > 0 ? 'text-rose-600 font-extrabold' : 'text-slate-400'}">${r.colDebt > 0 ? fmtCur(r.colDebt) : '—'}</span></div>
        <div class="bg-emerald-50/70 border border-emerald-100 rounded-lg py-1 px-1.5"><span class="text-slate-500 block text-[10px]">المدفوع</span><span class="${r.colPaid > 0 ? 'text-emerald-700 font-extrabold' : 'text-slate-400'}">${r.colPaid > 0 ? fmtCur(r.colPaid) : '—'}</span></div>
        <div class="bg-slate-50 border border-slate-200 rounded-lg py-1 px-1.5"><span class="text-slate-500 block text-[10px]">الرصيد بعدها</span><span class="${r.balAfter > 0 ? 'text-rose-700 font-extrabold' : 'text-emerald-700 font-extrabold'}">${fmtCur(r.balAfter)}</span></div>
      </div>
    </div>`;
  }).join('');
}
window.renderCompanyTransactions = renderCompanyTransactions;

function reprintCompanyPaymentReceipt(cpId) {
  const cp = (state.companyPayments || []).find(x => String(x.id) === String(cpId) && !x.isDeleted);
  if (!cp) return warn('تنبيه', 'لم يتم العثور على الدفعة');
  const c = (state.companies || []).find(x => String(x.id) === String(cp.companyId));
  const rem = cp.balanceAfter != null ? toNum(cp.balanceAfter) : getCompanyRawBalance(cp.companyId);
  const prev = cp.balanceBefore != null ? toNum(cp.balanceBefore) : roundMoney(rem + toNum(cp.amount));
  showPaymentReceiptModal({
    kind: 'company',
    id: cp.id,
    date: cp.date || '',
    partyName: cp.companyName || (c ? c.name : ''),
    partyPhone: c ? (c.phone || '') : '',
    distributorName: c ? (c.distributorName || '') : '',
    method: cp.method || 'نقدي',
    prevBalance: prev,
    paidAmount: toNum(cp.amount),
    remBalance: rem,
    notes: cp.notes || ''
  });
}
window.reprintCompanyPaymentReceipt = reprintCompanyPaymentReceipt;

async function deleteCompanyPayment(cpId) {
  const cp = (state.companyPayments || []).find(x => String(x.id) === String(cpId) && !x.isDeleted);
  if (!cp) return;
  const r = await Swal.fire({
    title: 'حذف الدفعة؟',
    text: `تأكيد أرشفة دفعة بقيمة ${fmtCur(cp.amount)}؟ سيُعاد احتساب رصيد الشركة تلقائياً.`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#dc2626',
    cancelButtonColor: '#64748b',
    confirmButtonText: 'نعم، حذف',
    cancelButtonText: 'إلغاء'
  });
  if (!r.isConfirmed) return;
  const result = await requestSecureArchive('companyPayments', cpId, { auditType: 'أرشفة دفعة شركة', auditDetails: `${cp.companyName}: ${fmtCur(cp.amount)}` });
  if (result && result.ok) { openCompanyDetail(cp.companyId); renderCompaniesGrid(); toast('تمت أرشفة الدفعة'); }
}
window.deleteCompanyPayment = deleteCompanyPayment;

async function deleteCompanyPurchaseDebt(purId) {
  const pur = (state.purchases || []).find(x => String(x.id) === String(purId) && !x.isDeleted);
  if (!pur) return;
  const label = pur.isManualDebt ? 'الدين' : 'فاتورة الشراء';
  const r = await Swal.fire({
    title: `حذف ${label}؟`,
    text: `تأكيد أرشفة ${label} بقيمة ${fmtCur(pur.total != null ? pur.total : pur.remaining)}؟ سيُعاد احتساب رصيد الشركة تلقائياً (إن وُجدت دفعات مسددة لهذه الشركة فتأكد من مراجعة رصيدها بعد الحذف).`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#dc2626',
    cancelButtonColor: '#64748b',
    confirmButtonText: 'نعم، حذف',
    cancelButtonText: 'إلغاء'
  });
  if (!r.isConfirmed) return;
  const result = await requestSecureArchive('purchases', purId, { auditType: 'أرشفة دين/مشتريات شركة', auditDetails: `${pur.companyName}: ${fmtCur(pur.total != null ? pur.total : pur.remaining)}` });
  if (result && result.ok) { openCompanyDetail(pur.companyId); renderCompaniesGrid(); toast(`تمت أرشفة ${label}`); }
}
window.deleteCompanyPurchaseDebt = deleteCompanyPurchaseDebt;

// ==================== وصل التسديد الحراري المشترك (شركات + زبائن) ====================
function showPaymentReceiptModal(data) {
  if (!data) return;
  state.currentPaymentReceipt = data;
  const isCompany = data.kind === 'company';

  if ($('prPrevBalance')?.previousElementSibling) $('prPrevBalance').previousElementSibling.textContent = 'الرصيد السابق:';
  if ($('prPaidAmount')?.previousElementSibling) $('prPaidAmount').previousElementSibling.textContent = 'المبلغ المدفوع:';
  if ($('prRemBalance')?.previousElementSibling) $('prRemBalance').previousElementSibling.textContent = 'الرصيد المتبقي:';
  if ($('prTitle')) $('prTitle').textContent = isCompany ? 'وصل تسديد دفعة — شركة' : 'وصل تسديد دفعة — زبون';
  if ($('prNum')) $('prNum').textContent = String(data.id || '').slice(-8);
  if ($('prDate')) $('prDate').textContent = data.date || nowStr();
  if ($('prPartyLabel')) $('prPartyLabel').textContent = isCompany ? 'اسم الشركة:' : 'اسم الزبون:';
  if ($('prPartyName')) $('prPartyName').textContent = data.partyName || '-';
  if ($('prMethod')) $('prMethod').textContent = data.method || 'نقدي';
  if ($('prPrevBalance')) {
    const previous = toNum(data.prevBalance);
    if (!isCompany && previous < 0) {
      if ($('prPrevBalance').previousElementSibling) $('prPrevBalance').previousElementSibling.textContent = 'رصيد دائن سابق:';
      $('prPrevBalance').textContent = fmtSypVal(Math.abs(previous));
      $('prPrevBalance').style.color = '#047857';
    } else {
      $('prPrevBalance').textContent = fmtSypVal(previous);
      $('prPrevBalance').style.color = '';
    }
  }
  if ($('prPaidAmount')) $('prPaidAmount').textContent = fmtSypVal(data.paidAmount || 0);
  if ($('prRemBalance')) {
    const rb = toNum(data.remBalance);
    if (rb < 0) {
      if ($('prRemBalance').previousElementSibling) $('prRemBalance').previousElementSibling.textContent = isCompany ? 'رصيد دائن لكم:' : 'رصيد دائن للزبون:';
      $('prRemBalance').textContent = fmtSypVal(Math.abs(rb));
      $('prRemBalance').style.color = '#047857';
    } else {
      $('prRemBalance').textContent = fmtSypVal(rb);
      $('prRemBalance').style.color = '';
    }
  }
  if ($('prNotesRow') && $('prNotes')) {
    if (data.notes) {
      $('prNotes').textContent = data.notes;
      $('prNotesRow').classList.remove('hidden');
    } else {
      $('prNotesRow').classList.add('hidden');
    }
  }
  const compSig = $('prCompanySigRow'), cliSig = $('prClientSigRow');
  if (compSig && cliSig) {
    if (isCompany) {
      // ترك اسم المندوب فارغاً للكتابة يدوياً بالقلم بجانب توقيع المستلم
      if ($('prDistributorName')) $('prDistributorName').innerHTML = '&nbsp;';
      compSig.classList.remove('hidden');
      cliSig.classList.add('hidden');
    } else {
      compSig.classList.add('hidden');
      cliSig.classList.remove('hidden');
    }
  }
  openModal('paymentReceiptModal');
}
window.showPaymentReceiptModal = showPaymentReceiptModal;

function reprintClientPaymentReceipt(payId) {
  const p = (state.payments || []).find(x => String(x.id) === String(payId) && !x.isDeleted);
  if (!p) return warn('تنبيه', 'لم يتم العثور على الدفعة');
  const c = (state.clients || []).find(x => String(x.id) === String(p.clientId));
  const rem = p.balanceAfter != null ? toNum(p.balanceAfter) : getClientRawBalance(p.clientId);
  const prev = p.balanceBefore != null ? toNum(p.balanceBefore) : roundMoney(rem + toNum(p.amount));
  showPaymentReceiptModal({
    kind: 'client',
    id: p.id,
    date: p.date || '',
    partyName: p.clientName || (c ? c.name : ''),
    partyPhone: c ? (c.phone || '') : '',
    method: p.method || 'نقدي',
    prevBalance: prev,
    paidAmount: toNum(p.amount),
    remBalance: rem,
    notes: p.notes || ''
  });
}
window.reprintClientPaymentReceipt = reprintClientPaymentReceipt;

function printPaymentReceiptThermal(forceLocal = false, onDone, onFail) {
  const d = state.currentPaymentReceipt;
  if (!d) return warn('خطأ', 'لا يوجد وصل تسديد للطباعة');

  const isMobile = !forceLocal && isMobilePrintDevice();
  if (isMobile) {
    const job = {
      id: 'pr_' + (d.id || Date.now()),
      ts: Date.now(),
      date: d.date || nowStr(),
      clientName: (d.kind === 'company' ? 'شركة: ' : 'زبون: ') + (d.partyName || ''),
      total: toNum(d.paidAmount || 0),
      isPaymentReceipt: true,
      paymentReceiptData: { ...d }
    };
    dispatchPrintJob(job).then(sent => {
      Swal.fire({
        title: sent ? 'تم إرسال طلب الطباعة' : 'تعذّر الوصول إلى اللابتوب',
        text: sent
          ? 'أُرسل وصل التسديد إلى طابور طباعة اللابتوب. تأكد من بقاء النظام مفتوحاً واتصال الطابعة.'
          : 'لم يصل الطلب إلى اللابتوب. بقي محفوظاً في قائمة الطلبات المعلّقة ويمكن إعادة إرساله لاحقاً.',
        icon: sent ? 'success' : 'warning',
        confirmButtonText: 'حسناً',
        confirmButtonColor: '#0F5C4E'
      });
    });
    return;
  }

  if (_isPrinting) return;
  _isPrinting = true;
  document.body.classList.add('printing-payment-receipt');
  let completed = false;
  const cleanup = (ok) => {
    if (completed) return;
    completed = true;
    document.body.classList.remove('printing-payment-receipt');
    _isPrinting = false;
    if (ok && typeof onDone === 'function') onDone();
    if (!ok && typeof onFail === 'function') onFail();
  };
  window.addEventListener('afterprint', () => cleanup(true), { once: true });
  setTimeout(() => {
    try { window.print(); } catch (_) { cleanup(false); }
  }, 80);
  setTimeout(() => { if (!completed) cleanup(false); }, 180000);
}
window.printPaymentReceiptThermal = printPaymentReceiptThermal;

function sharePaymentReceiptWhatsApp() {
  const d = state.currentPaymentReceipt;
  if (!d) return;
  const isCompany = d.kind === 'company';
  const lines = [
    isCompany ? '📄 *وصل تسديد دفعة — شركة*' : '📄 *وصل تسديد دفعة — زبون*',
    `رقم الوصل: ${String(d.id || '').slice(-8)}`,
    `التاريخ والوقت: ${d.date || ''}`,
    `${isCompany ? 'اسم الشركة' : 'اسم الزبون'}: ${d.partyName || '-'}`,
    `طريقة الدفع: ${d.method || 'نقدي'}`,
    '------------------',
    `الرصيد السابق: ${fmtSypVal(d.prevBalance || 0)}`,
    `✅ *المبلغ المدفوع: ${fmtSypVal(d.paidAmount || 0)}*`,
    `الرصيد المتبقي: ${fmtSypVal(d.remBalance || 0)}`,
    d.notes ? `ملاحظات: ${d.notes}` : '',
    isCompany && d.distributorName ? `اسم المندوب: ${d.distributorName}` : ''
  ].filter(Boolean).join('\n');
  const phone = String(d.partyPhone || '').replace(/[^0-9]/g, '');
  const url = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(lines)}` : `https://wa.me/?text=${encodeURIComponent(lines)}`;
  window.open(url, '_blank');
}
window.sharePaymentReceiptWhatsApp = sharePaymentReceiptWhatsApp;

/* ---------- المشتريات ---------- */
function populatePurchaseCompanySelect() {
  const sel = $('purCompanySelect'), flt = $('purchaseCompanyFilter');
  const opts = state.companies.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  if (sel) sel.innerHTML = `<option value="">-- اختر شركة --</option>` + opts;
  if (flt) { const cur = flt.value; flt.innerHTML = `<option value="">كل الشركات</option>` + opts; flt.value = cur; }
}
async function quickAddCompanyForPurchase() {
  const { value: name } = await Swal.fire({ title: 'إضافة شركة', input: 'text', inputPlaceholder: 'اسم الشركة', showCancelButton: true, confirmButtonColor: '#0F5C4E', cancelButtonColor: '#64748b', confirmButtonText: 'إضافة', cancelButtonText: 'إلغاء' });
  if (!name || !name.trim()) return;
  const nc = touchItem({ id: 'comp_' + Date.now(), name: name.trim(), phone: '', address: '', distributorName: '', cycle: '', openingDebt: 0, products: [] });
  state.companies.push(nc); await saveToStorage(); populatePurchaseCompanySelect(); $('purCompanySelect').value = nc.id; onPurchaseCompanyChange(); toast('تمت الإضافة');
}
window.quickAddCompanyForPurchase = quickAddCompanyForPurchase;

function generatePurchaseCode() {
  const existing = new Set(state.purchases.map(p => String(p.code || '')));
  let code = '';
  for (let i = 0; i < 20; i++) { code = String(Math.floor(100000 + Math.random() * 900000)); if (!existing.has(code)) return code; }
  return String(Date.now()).slice(-6);
}
function openPurchaseModal() {
  populatePurchaseCompanySelect();
  if ($('purPreviewCode')) $('purPreviewCode').textContent = generatePurchaseCode();
  $('purCompanySelect').value = state.companies[0]?.id || '';
  tempPurchaseItems = [];
  if ($('purTotalAmount')) $('purTotalAmount').value = '';
  if ($('purPaidAmount')) $('purPaidAmount').value = '';
  if ($('purNotes')) $('purNotes').value = '';
  onPurchaseCompanyChange(); updatePurchaseCalc(); openModal('purchaseModal');
  setTimeout(() => { if ($('purTotalAmount')) $('purTotalAmount').focus(); }, 120);
}
window.openPurchaseModal = openPurchaseModal;

function onPurchaseCompanyChange() {
  const cid = $('purCompanySelect')?.value || '', info = $('purCompanyDebtInfo'); if (!info) return;
  if (!cid) { info.classList.add('hidden'); updatePurchaseCalc(); return; }
  const c = state.companies.find(x => String(x.id) === String(cid));
  info.textContent = `دين الشركة الحالي: ${fmtCur(getCompanyDebt(cid))}${c?.distributorName ? ` • الموزع: ${c.distributorName}` : ''}`;
  info.classList.remove('hidden'); updatePurchaseCalc();
}
window.onPurchaseCompanyChange = onPurchaseCompanyChange;

function addPurchaseItemRow() {
  const pid = $('purAddItemSelect')?.value; if (!pid) return warn('تنبيه', 'اختر منتجاً أولاً');
  const p = state.products.find(x => x.id === pid); if (!p) return;
  const existing = tempPurchaseItems.find(x => x.productId === pid);
  if (existing) existing.qty = roundMoney(toNum(existing.qty) + 1);
  else tempPurchaseItems.push({ productId: p.id, name: p.name, qty: 1, costPrice: toNum(p.cost) });
  renderPurchaseItemsList();
}
window.addPurchaseItemRow = addPurchaseItemRow;

function renderPurchaseItemsList() {
  const c = $('purItemsList'); if (!c) return;
  if (!tempPurchaseItems.length) { c.innerHTML = `<div class="text-center py-6 text-slate-400 text-xs font-bold">لم يتم إضافة أصناف بعد</div>`; updatePurchaseCalc(); return; }
  c.innerHTML = tempPurchaseItems.map((it, idx) => `<div class="grid grid-cols-12 gap-2 items-center py-1.5 border-b border-slate-100 text-xs font-bold">
    <div class="col-span-6 truncate text-slate-800">${esc(it.name)}</div>
    <div class="col-span-2"><input type="number" step="any" min="0.01" value="${it.qty}" onchange="updatePurchaseItemRow(${idx}, 'qty', this.value)" class="w-full bg-slate-50 border rounded-lg px-2 py-1 text-center font-bold"></div>
    <div class="col-span-3"><input type="number" step="any" min="0" value="${roundMoney(it.costPrice)}" onchange="updatePurchaseItemRow(${idx}, 'costPrice', this.value)" class="w-full bg-slate-50 border rounded-lg px-2 py-1 text-center font-bold num-tabular" title="التكلفة بالليرة السورية الجديدة">${state.displayCurrency === 'USD' ? `<div class="text-[10px] text-center text-slate-400">≈ $${(toNum(it.costPrice)/getRate()).toFixed(2)}</div>` : ''}</div>
    <div class="col-span-1 text-center"><button type="button" onclick="removePurchaseItemRow(${idx})" class="text-rose-500 hover:text-rose-700"><i class="fa-solid fa-trash"></i></button></div>
  </div>`).join('');
  updatePurchaseCalc();
}
function updatePurchaseItemRow(idx, field, val) {
  const it = tempPurchaseItems[idx]; if (!it) return;
  if (field === 'qty') it.qty = Math.max(0.01, roundMoney(toNum(val)));
  else if (field === 'costPrice') { const n = Math.max(0, toNum(val)); it.costPrice = roundMoney(n); }
  renderPurchaseItemsList();
}
function removePurchaseItemRow(idx) { tempPurchaseItems.splice(idx, 1); renderPurchaseItemsList(); }
window.updatePurchaseItemRow = updatePurchaseItemRow;
window.removePurchaseItemRow = removePurchaseItemRow;

function calcPurchaseItemsTotal() {
  return roundMoney(sumList(tempPurchaseItems || [], it => calcLineTotal(it.costPrice, it.qty)));
}
window.calcPurchaseItemsTotal = calcPurchaseItemsTotal;
function updatePurchaseCalc() {
  const hasItems = Array.isArray(tempPurchaseItems) && tempPurchaseItems.length > 0;
  const itemsTotal = calcPurchaseItemsTotal();
  const totalEl = $('purTotalAmount');
  if (hasItems && totalEl) {
    totalEl.readOnly = true;
    totalEl.value = state.displayCurrency === 'USD' ? (itemsTotal / getRate()).toFixed(2) : itemsTotal;
  } else if (totalEl) {
    totalEl.readOnly = false;
  }
  const total = hasItems ? itemsTotal : parseEnteredSyp(totalEl?.value, 0);
  const paidEntered = parseEnteredSyp($('purPaidAmount')?.value, 0);
  const paidEffective = Math.max(0, roundMoney(paidEntered));
  const paidOnInvoice = Math.min(paidEffective, total);
  const excessPayment = Math.max(0, roundMoney(paidEffective - total));
  const rem = Math.max(0, roundMoney(total - paidOnInvoice));
  const cid = $('purCompanySelect')?.value || '';
  const curBalance = cid ? getCompanyRawBalance(cid) : 0;
  const afterBalance = roundMoney(curBalance + rem - excessPayment);
  const box = $('purDebtAfterInfo');
  if (box) {
    box.innerHTML = `<div class="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center num-tabular">
      <div class="bg-white border border-slate-200 rounded-xl p-2"><div class="text-[11px] text-slate-500">إجمالي الفاتورة</div><div class="text-sm font-extrabold text-slate-900 mt-0.5">${fmtCur(total)}</div></div>
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2"><div class="text-[11px] text-emerald-700">المدفوع من الفاتورة</div><div class="text-sm font-extrabold text-emerald-800 mt-0.5">${fmtCur(paidOnInvoice)}</div></div>
      <div class="bg-sky-50 border border-sky-200 rounded-xl p-2"><div class="text-[11px] text-sky-700">فائض سداد دين سابق</div><div class="text-sm font-extrabold text-sky-800 mt-0.5">${fmtCur(excessPayment)}</div></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-2"><div class="text-[11px] text-rose-700">المتبقي على الشركة</div><div class="text-sm font-extrabold text-rose-800 mt-0.5">${fmtCur(rem)}</div></div>
      <div class="bg-amber-50 border border-amber-200 rounded-xl p-2"><div class="text-[11px] text-amber-800">رصيد الشركة بعد العملية</div><div class="text-sm font-extrabold text-amber-900 mt-0.5">${cid ? (afterBalance >= 0 ? 'دين ' + fmtCur(afterBalance) : 'رصيد دائن ' + fmtCur(Math.abs(afterBalance))) : '—'}</div></div>
    </div>`;
  }
}
window.updatePurchaseCalc = updatePurchaseCalc;

async function savePurchase() {
  const cid = $('purCompanySelect').value; if (!cid) return warn('خطأ', 'اختر الشركة');
  const comp = state.companies.find(x => String(x.id) === String(cid));
  const hasItems = Array.isArray(tempPurchaseItems) && tempPurchaseItems.length > 0;
  const total = hasItems ? calcPurchaseItemsTotal() : parseEnteredSyp($('purTotalAmount')?.value, 0);
  if (!(total > 0)) return warn('خطأ', 'أدخل إجمالي الفاتورة أو أضف أصنافاً بأسعار صحيحة');
  const paidEntered = parseEnteredSyp($('purPaidAmount').value, 0);
  if (paidEntered < 0) return warn('مبلغ غير صحيح', 'لا يمكن أن يكون المدفوع سالباً.', 'error');
  const paid = roundMoney(Math.min(paidEntered, total));
  const excess = Math.max(0, roundMoney(paidEntered - total));
  const rem = roundMoney(total - paid);
  const notes = ($('purNotes')?.value || '').trim();
  const purTs = Date.now();
  const purId = 'pur_' + purTs + '_' + Math.random().toString(36).slice(2, 8);
  const code = ($('purPreviewCode')?.textContent || '').trim() || generatePurchaseCode();
  const itemsCopy = tempPurchaseItems.map(it => ({ ...it, total: calcLineTotal(it.costPrice, it.qty) }));
  const prevProductStates = state.products.map(p => ({
    product: p, cost: p.cost, localTs: p._localTs, isDirty: p._isDirty, updatedAt: p.updatedAt
  }));
  const auditLength = Array.isArray(state.auditLog) ? state.auditLog.length : 0;
  itemsCopy.forEach(it => {
    const prod = state.products.find(p => p.id === it.productId);
    if (!prod) return;
    if (toNum(it.costPrice) > 0) prod.cost = roundMoney(it.costPrice);
    prod._localTs = Date.now();
    prod._isDirty = true;
  });
  const pur = touchItem({ id: purId, code, ts: purTs, date: nowStr(), companyId: cid, companyName: comp ? comp.name : '', items: itemsCopy, total, paid, remaining: rem, notes, isManualDebt: itemsCopy.length === 0, exchangeRate: getRate() });
  state.purchases.push(pur);
  let excessCompanyPayment = null;
  if (excess > 0) {
    const balanceBeforeExcess = getCompanyRawBalance(cid);
    const paymentTs = Date.now();
    excessCompanyPayment = touchItem({
      id: 'cp_ex_' + purId + '_' + paymentTs + '_' + Math.random().toString(36).slice(2, 8),
      ts: paymentTs, date: nowStr(), companyId: cid, companyName: comp ? comp.name : '',
      amount: excess, method: 'نقدي (فائض فاتورة شراء)',
      balanceBefore: balanceBeforeExcess, balanceAfter: roundMoney(balanceBeforeExcess - excess),
      notes: 'سداد فائض فاتورة الشراء #' + code, purchaseId: purId, exchangeRate: getRate()
    });
    state.companyPayments.push(excessCompanyPayment);
    logAudit('تسديد دين شركة من فائض فاتورة شراء', `${pur.companyName}: ${fmtCur(excess)}`);
  }
  logAudit('فاتورة شراء', `فاتورة شراء #${code} من ${pur.companyName} بقيمة ${fmtCur(total)} — متبقٍ ${fmtCur(rem)}`);
  const ok = await saveToStorage();
  if (!ok) {
    state.purchases = state.purchases.filter(x => x !== pur);
    if (excessCompanyPayment) state.companyPayments = state.companyPayments.filter(x => x !== excessCompanyPayment);
    prevProductStates.forEach(s => {
      s.product.cost = s.cost;
      if (s.localTs === undefined) delete s.product._localTs; else s.product._localTs = s.localTs;
      if (s.isDirty === undefined) delete s.product._isDirty; else s.product._isDirty = s.isDirty;
      if (s.updatedAt === undefined) delete s.product.updatedAt; else s.product.updatedAt = s.updatedAt;
    });
    if (Array.isArray(state.auditLog)) state.auditLog.splice(auditLength);
    return;
  }
  tempPurchaseItems = []; closeModal('purchaseModal'); renderPurchases(); renderCompaniesGrid(); renderAll(); playSound('success'); toast('تم حفظ فاتورة الشراء');
}
window.savePurchase = savePurchase;
let _savePurchaseBusy = false;
const _savePurchaseUnlocked = savePurchase;
savePurchase = async function () {
  if (_savePurchaseBusy) return;
  _savePurchaseBusy = true;
  try { return await _savePurchaseUnlocked.apply(this, arguments); }
  finally { _savePurchaseBusy = false; }
};
window.savePurchase = savePurchase;

function renderPurchases() {
  populatePurchaseCompanySelect();
  const cid = $('purchaseCompanyFilter')?.value || '';
  const f = $('purchaseFromDate')?.value ? new Date($('purchaseFromDate').value + 'T00:00:00').getTime() : 0;
  const t = $('purchaseToDate')?.value ? new Date($('purchaseToDate').value + 'T23:59:59').getTime() : Infinity;
  const list = state.purchases.filter(p => !p.isDeleted && (!cid || p.companyId === cid) && (p.ts||0) >= f && (p.ts||0) <= t);
  const allocCache = new Map();
  const getEff = (p) => {
    const cidKey = String(p.companyId);
    if (!allocCache.has(cidKey)) allocCache.set(cidKey, getCompanyPurchaseDisplayMap(cidKey));
    const info = allocCache.get(cidKey).get(String(p.id));
    if (info) return info;
    return { total: p.total != null ? toNum(p.total) : toNum(p.remaining), effPaid: toNum(p.paid), effRem: toNum(p.remaining) };
  };
  if ($('purchasesSummaryStrip')) {
    const sumTot = sumList(list, p => getEff(p).total);
    const sumPaid = sumList(list, p => getEff(p).effPaid);
    const sumRem = sumList(list, p => getEff(p).effRem);
    $('purchasesSummaryStrip').innerHTML = `
      <div class="bg-slate-50 border rounded-xl p-2.5"><span class="block text-xs text-slate-500">الإجمالي</span><span class="font-bold text-slate-800">${fmtCur(sumTot)}</span></div>
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5"><span class="block text-xs text-emerald-700">المدفوع (شامل التسديد)</span><span class="font-bold text-emerald-800">${fmtCur(sumPaid)}</span></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-2.5"><span class="block text-xs text-rose-700">المتبقي</span><span class="font-bold text-rose-700">${fmtCur(sumRem)}</span></div>`;
  }
  $('purchasesTableBody').innerHTML = list.slice().reverse().map(p => {
    const ef = getEff(p);
    return `<tr class="hover:bg-slate-50 border-b border-slate-100">
    <td class="p-3 font-bold text-ashour">${esc(p.code||p.id)}</td>
    <td class="p-3 text-xs text-slate-500">${esc(p.date)}</td>
    <td class="p-3 font-bold text-slate-800">${esc(p.companyName)}${p.notes ? `<div class="text-[11px] font-semibold text-slate-400">${esc(p.notes)}</div>` : ''}</td>
    <td class="p-3 font-bold text-ashour">${fmtCur(ef.total)}</td>
    <td class="p-3 text-emerald-700 font-bold">${fmtCur(ef.effPaid)}</td>
    <td class="p-3 font-bold ${ef.effRem>0?'text-rose-600':'text-slate-600'}">${fmtCur(ef.effRem)}</td>
    <td class="p-3 text-center"><div class="flex items-center justify-center gap-1"><button onclick="printPurchaseReceipt('${esc(p.id)}')" class="bg-slate-100 text-slate-700 hover:bg-slate-200 px-2.5 py-1 rounded text-xs font-bold" title="طباعة فاتورة الشراء"><i class="fa-solid fa-print"></i></button><button onclick="deletePurchase('${esc(p.id)}')" class="bg-rose-100 text-rose-700 hover:bg-rose-600 hover:text-white px-2.5 py-1 rounded text-xs font-bold"><i class="fa-solid fa-trash"></i></button></div></td>
  </tr>`;
  }).join('') || `<tr><td colspan="7" class="p-6 text-center text-slate-400 text-sm">لا توجد فواتير شراء</td></tr>`;
}
function printPurchaseReceipt(id) {
  const p = (state.purchases || []).find(x => String(x.id) === String(id) && !x.isDeleted);
  if (!p) return warn('غير موجودة', 'لم يتم العثور على فاتورة الشراء.', 'warning');
  const data = { ...p, code: p.code || p.id, clientName: p.companyName || '',
    items: (p.items || []).map(x => ({ ...x })),
    total: Number(p.total) || 0, paid: Number(p.paid) || 0, remaining: Number(p.remaining) || 0 };
  if (!window.AshourPrinter) return warn('إعدادات الطابعة غير جاهزة', 'أعد تحميل النظام ثم حاول مرة أخرى.', 'warning');
  if (isMobilePrintDevice()) {
    window.AshourPrinter.dispatch('purchase', data);
  } else {
    logPrintJob(data, 'out', 'printing');
    window.AshourPrinter.printOnLaptop('purchase', data,
      () => setPrintJobStatus(p.id, 'out', 'dialog_closed'),
      () => warn('تعذرت الطباعة', 'تحقق من نافذة الطباعة والطابعة المتصلة.', 'error'));
  }
}
window.printPurchaseReceipt = printPurchaseReceipt;

function deletePurchase(id) {
  confirmArchive('أرشفة فاتورة الشراء؟').then(async r => {
    if (!r.isConfirmed) return;
    if (await softDeleteItem('purchases', id, 'أرشفة فاتورة شراء', p => '#' + (p.code || p.id))) { renderPurchases(); renderCompaniesGrid(); renderAll(); toast('تمت الأرشفة'); }
  });
}
window.deletePurchase = deletePurchase;

/* ---------- ديون الأشخاص ---------- */
function switchDebtTab(type) {
  currentDebtTab = type === 'give' ? 'give' : 'take';
  const isTake = currentDebtTab === 'take';
  $('debtTabTake').className = isTake ? 'px-5 py-2 rounded-xl text-sm font-bold bg-emerald-600 text-white' : 'px-5 py-2 rounded-xl text-sm font-bold bg-slate-100 text-slate-700 hover:bg-slate-200';
  $('debtTabGive').className = !isTake ? 'px-5 py-2 rounded-xl text-sm font-bold bg-rose-600 text-white' : 'px-5 py-2 rounded-xl text-sm font-bold bg-slate-100 text-slate-700 hover:bg-slate-200';
  $('debtSummaryTake')?.classList.toggle('hidden', !isTake);
  $('debtSummaryGive')?.classList.toggle('hidden', isTake);
  $('debtAddBtnLabel').textContent = isTake ? 'لي' : 'له';
  $('debtTableHead').className = isTake ? 'bg-emerald-700 text-white font-bold' : 'bg-rose-700 text-white font-bold';
  renderPersonDebts();
}
window.switchDebtTab = switchDebtTab;
function openPersonDebtModal() {
  $('debtPersonName').value = ''; $('debtPersonPhone').value = ''; $('debtPersonAmount').value = ''; $('debtPersonNotes').value = '';
  document.querySelectorAll('input[name="debtTypeRadio"]').forEach(r => r.checked = (r.value === currentDebtTab));
  openModal('personDebtModal');
}
window.openPersonDebtModal = openPersonDebtModal;
function stableCompanyProductId(companyId, index, name) {
  const hash = (value) => {
    let h = 2166136261;
    for (const ch of String(value || '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  };
  return 'cp_' + hash(companyId) + '_' + Math.max(0, Number(index) || 0) + '_' + hash(normalizeArabic(String(name || '').trim()));
}
window.stableCompanyProductId = stableCompanyProductId;

function mergeCompanyProductArrays(localArr, remoteArr, companyId, preferRemote) {
  const map = new Map();
  const add = (arr, isPreferred) => {
    (Array.isArray(arr) ? arr : []).forEach((raw, index) => {
      if (!raw || typeof raw !== 'object') return;
      const item = { ...raw };
      if (item.id == null) item.id = stableCompanyProductId(companyId, index, item.name);
      if (item.sortOrder == null) item.sortOrder = index;
      const key = String(item.id);
      const prev = map.get(key);
      if (!prev) { map.set(key, item); return; }
      const pt = Math.max(toNum(prev.updatedAt), toNum(prev._localTs), toNum(prev.deletedAt));
      const it = Math.max(toNum(item.updatedAt), toNum(item._localTs), toNum(item.deletedAt));
      const chosen = it > pt || (it === pt && isPreferred) ? item : prev;
      const merged = { ...chosen };
      if (prev.isDeleted || item.isDeleted) {
        merged.isDeleted = true;
        merged.deletedAt = Math.max(toNum(prev.deletedAt), toNum(item.deletedAt));
      }
      map.set(key, merged);
    });
  };
  add(localArr, !preferRemote);
  add(remoteArr, !!preferRemote);
  return Array.from(map.values()).sort((a, b) =>
    (toNum(a.sortOrder) - toNum(b.sortOrder)) ||
    (toNum(a.createdAt) - toNum(b.createdAt)) || String(a.id).localeCompare(String(b.id))
  );
}

function mergeSyncedRecord(local, remote, collectionName, preferRemote) {
  if (!local || !remote || !collectionName) return null;
  const base = preferRemote ? remote : local;
  if (collectionName === 'companies') {
    const products = mergeCompanyProductArrays(local.products, remote.products, local.id || remote.id, preferRemote);
    const archivedProductIds = Array.from(new Set([...(Array.isArray(local.archivedProductIds) ? local.archivedProductIds : []), ...(Array.isArray(remote.archivedProductIds) ? remote.archivedProductIds : [])].map(String)));
    const fields = { products, archivedProductIds };
    const changed = JSON.stringify(fields) !== JSON.stringify({ products: Array.isArray(base.products) ? base.products : [], archivedProductIds: Array.isArray(base.archivedProductIds) ? base.archivedProductIds.map(String) : [] });
    return { fields, changed };
  }
  if (collectionName === 'personDebts') {
    const byId = new Map();
    [...(Array.isArray(local.history) ? local.history : []), ...(Array.isArray(remote.history) ? remote.history : [])].forEach((event, index) => {
      if (!event || typeof event !== 'object') return;
      const key = event.id != null ? String(event.id) : ['legacy', event.ts, event.kind, event.amount, event.note, index].join('_');
      const prev = byId.get(key);
      if (!prev || toNum(event.updatedAt || event.ts) >= toNum(prev.updatedAt || prev.ts)) byId.set(key, { ...event, id: event.id != null ? event.id : key });
    });
    let history = Array.from(byId.values()).sort((a, b) => toNum(a.ts) - toNum(b.ts) || String(a.id).localeCompare(String(b.id)));
    const openingCandidates = history.filter(h => h.isOpeningBalance === true || String(h.id || '').startsWith('pdh_init_'));
    const opening = (openingCandidates.length ? openingCandidates : history).slice().sort((a, b) => toNum(a.ts) - toNum(b.ts))[0] || null;
    let openingAmount = base.openingAmount != null ? toNum(base.openingAmount) :
      (local.openingAmount != null ? toNum(local.openingAmount) :
      (remote.openingAmount != null ? toNum(remote.openingAmount) : (opening ? toNum(opening.amount) : toNum(base.amount) - toNum(base.creditBalance))));
    if (opening) {
      opening.isOpeningBalance = true;
      history = history.filter(h => !(h.isOpeningBalance === true || String(h.id || '').startsWith('pdh_init_')) || String(h.id) === String(opening.id));
    }
    let net = openingAmount;
    history.forEach(event => {
      if (opening && String(event.id) === String(opening.id)) return;
      if (event.kind === 'add') net += toNum(event.amount);
      else if (event.kind === 'pay') net -= toNum(event.amount);
    });
    net = roundMoney(net);
    const fields = { openingAmount: roundMoney(openingAmount), history, amount: Math.max(0, net), creditBalance: Math.max(0, roundMoney(-net)) };
    const baseFields = { openingAmount: base.openingAmount, history: Array.isArray(base.history) ? base.history : [], amount: toNum(base.amount), creditBalance: toNum(base.creditBalance) };
    return { fields, changed: JSON.stringify(fields) !== JSON.stringify(baseFields) };
  }
  return null;
}
window.mergeSyncedRecord = mergeSyncedRecord;

function personDebtNetAmount(d) { return roundMoney(toNum(d && d.amount) - toNum(d && d.creditBalance)); }

async function savePersonDebt() {
  const name = $('debtPersonName').value.trim(), phone = $('debtPersonPhone').value.trim();
  const type = document.querySelector('input[name="debtTypeRadio"]:checked')?.value || 'take';
  const raw = toNum($('debtPersonAmount').value);
  const amount = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  const notes = $('debtPersonNotes').value.trim();
  if (!name) return warn('خطأ', 'أدخل الاسم');
  if (!(amount > 0)) return warn('خطأ', 'أدخل مبلغاً');
  const now = Date.now(), date = nowStr();
  const debtRecord = touchItem({
    id: 'pd_' + now + '_' + Math.random().toString(36).slice(2, 6), ts: now, date, name, phone, type, amount, creditBalance: 0, openingAmount: amount, notes, exchangeRate: getRate(),
    history: [{ id: 'pdh_' + now, ts: now, date, kind: 'add', amount, isOpeningBalance: true, note: notes || 'رصيد بداية' }]
  });
  const auditLength = Array.isArray(state.auditLog) ? state.auditLog.length : 0;
  state.personDebts.push(debtRecord);
  logAudit('دين شخصي', (type === 'take' ? 'لي' : 'له') + ' — ' + name + ': ' + fmtCur(amount));
  const saved = await saveToStorage();
  if (!saved) {
    state.personDebts = state.personDebts.filter(x => x !== debtRecord);
    if (Array.isArray(state.auditLog)) state.auditLog.splice(auditLength);
    return;
  }
  closeModal('personDebtModal'); switchDebtTab(type); playSound('success'); toast('تم الحفظ');
}
window.savePersonDebt = savePersonDebt;

function openAdjustPersonDebtModal(id, kind) {
  const d = (state.personDebts || []).find(x => String(x.id) === String(id) && !x.isDeleted);
  if (!d) return;
  const isPay = kind === 'pay';
  if ($('pdAdjId')) $('pdAdjId').value = d.id;
  if ($('pdAdjKind')) $('pdAdjKind').value = isPay ? 'pay' : 'add';
  if ($('pdAdjTitle')) {
    $('pdAdjTitle').innerHTML = isPay
      ? '<i class="fa-solid fa-money-bill-wave text-emerald-600"></i> تسديد جزئي / كامل'
      : '<i class="fa-solid fa-plus-circle text-ashour"></i> زيادة مبلغ الدين';
  }
  if ($('pdAdjName')) $('pdAdjName').textContent = `${d.name} (${d.type === 'take' ? 'لي' : 'له'})`;
  if ($('pdAdjCurrentBal')) { const net = personDebtNetAmount(d); $('pdAdjCurrentBal').textContent = net >= 0 ? fmtCur(net) : 'رصيد دائن ' + fmtCur(Math.abs(net)); }
  if ($('pdAdjCurLabel')) $('pdAdjCurLabel').textContent = state.displayCurrency === 'USD' ? '$' : 'ل.س.ج';
  if ($('pdAdjAmount')) $('pdAdjAmount').value = '';
  if ($('pdAdjNote')) $('pdAdjNote').value = '';
  const qBtns = $('pdAdjQuickBtns');
  if (qBtns) qBtns.classList.toggle('hidden', !isPay);
  const saveBtn = $('pdAdjSaveBtn');
  if (saveBtn) {
    saveBtn.textContent = isPay ? 'تسجيل التسديد' : 'إضافة المبلغ';
    saveBtn.className = isPay
      ? 'flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl font-extrabold text-sm'
      : 'flex-1 bg-ashour hover:bg-ashour-dark text-white py-2.5 rounded-xl font-extrabold text-sm';
  }
  updatePersonDebtAdjustPreview();
  openModal('personDebtAdjustModal');
}
window.openAdjustPersonDebtModal = openAdjustPersonDebtModal;

function fillPersonDebtAdjust(fraction) {
  const id = $('pdAdjId')?.value;
  const d = (state.personDebts || []).find(x => String(x.id) === String(id) && !x.isDeleted);
  if (!d) return;
  const syp = Math.max(0, personDebtNetAmount(d)) * Math.max(0, toNum(fraction));
  const rate = getRate();
  const val = state.displayCurrency === 'USD' && rate > 0 ? Number((syp / rate).toFixed(2)) : roundMoney(syp);
  if ($('pdAdjAmount')) $('pdAdjAmount').value = val > 0 ? val : '';
  updatePersonDebtAdjustPreview();
}
window.fillPersonDebtAdjust = fillPersonDebtAdjust;

function updatePersonDebtAdjustPreview() {
  const id = $('pdAdjId')?.value;
  const kind = $('pdAdjKind')?.value || 'add';
  const d = (state.personDebts || []).find(x => String(x.id) === String(id) && !x.isDeleted);
  const cur = d ? personDebtNetAmount(d) : 0;
  const raw = Math.max(0, toNum($('pdAdjAmount')?.value));
  const delta = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  const after = kind === 'pay' ? roundMoney(cur - delta) : roundMoney(cur + delta);
  const el = $('pdAdjAfterVal');
  if (el) {
    el.textContent = after >= 0 ? fmtCur(after) : 'رصيد دائن ' + fmtCur(Math.abs(after));
    el.className = after <= 0 ? 'font-extrabold text-emerald-700 text-sm' : 'font-extrabold text-slate-800 text-sm';
  }
}
window.updatePersonDebtAdjustPreview = updatePersonDebtAdjustPreview;

async function savePersonDebtAdjustment() {
  const id = $('pdAdjId')?.value;
  const kind = $('pdAdjKind')?.value === 'pay' ? 'pay' : 'add';
  const d = (state.personDebts || []).find(x => String(x.id) === String(id) && !x.isDeleted);
  if (!d) return;
  const raw = toNum($('pdAdjAmount')?.value);
  const delta = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  if (!(delta > 0)) return warn('خطأ', 'أدخل مبلغاً صحيحاً');
  const currentNet = personDebtNetAmount(d);
  if (kind === 'pay' && delta > Math.max(0, currentNet)) {
    return warn('تنبيه', 'المبلغ المدفوع (' + fmtCur(delta) + ') أكبر من الرصيد الحالي (' + fmtCur(Math.max(0, currentNet)) + ')');
  }
  const note = ($('pdAdjNote')?.value || '').trim() || (kind === 'pay' ? 'تسديد دفعة' : 'زيادة دين');
  const now = Date.now(), date = nowStr();
  const previous = JSON.parse(JSON.stringify(d));
  const auditLength = Array.isArray(state.auditLog) ? state.auditLog.length : 0;
  if (!Array.isArray(d.history)) d.history = [];
  if (d.openingAmount == null) {
    const orderedHistory = d.history.slice().sort((a, b) => toNum(a.ts) - toNum(b.ts));
    const opening = orderedHistory.find(h => h && (h.isOpeningBalance === true || String(h.id || '').startsWith('pdh_init_'))) || orderedHistory[0];
    d.openingAmount = opening ? toNum(opening.amount) : currentNet;
    if (opening) opening.isOpeningBalance = true;
  }
  if (!d.history.some(h => h && h.isOpeningBalance === true)) {
    d.history.unshift({ id: 'pdh_init_' + now, ts: toNum(d.ts) || now, date: d.date || date, kind: 'add', amount: toNum(d.openingAmount), isOpeningBalance: true, note: d.notes || 'الرصيد السابق' });
  }
  const opUid = window.crypto && typeof window.crypto.randomUUID === 'function' ? window.crypto.randomUUID() : now.toString(36) + '_' + Math.random().toString(36).slice(2, 12);
  d.history.push({ id: 'pdh_' + opUid, ts: now, date, kind, amount: delta, note, ...(kind === 'pay' ? { cashMovement: true, cashDirection: d.type === 'take' ? 'in' : 'out' } : {}) });
  const nextNet = kind === 'pay' ? roundMoney(currentNet - delta) : roundMoney(currentNet + delta);
  d.amount = Math.max(0, nextNet);
  d.creditBalance = Math.max(0, roundMoney(-nextNet));
  d.notes = note;
  touchItem(d);
  logAudit(kind === 'pay' ? 'تسديد دين شخصي' : 'زيادة دين شخصي', d.name + ': ' + (kind === 'pay' ? '-' : '+') + fmtCur(delta) + ' → المتبقي ' + fmtCur(d.amount));
  const saved = await saveToStorage();
  if (!saved) {
    Object.keys(d).forEach(key => { if (!(key in previous)) delete d[key]; });
    Object.assign(d, previous);
    if (Array.isArray(state.auditLog)) state.auditLog.splice(auditLength);
    renderPersonDebts();
    return;
  }
  closeModal('personDebtAdjustModal');
  renderPersonDebts();
  playSound('success');
  toast(kind === 'pay' ? 'تم تسجيل التسديد نقداً من الدرج' : 'تمت زيادة الدين');
}
window.savePersonDebtAdjustment = savePersonDebtAdjustment;

function viewPersonDebtHistory(id) {
  const d = (state.personDebts || []).find(x => String(x.id) === String(id) && !x.isDeleted);
  if (!d) return;
  const hist = Array.isArray(d.history) && d.history.length
    ? d.history.slice().reverse()
    : [{ date: d.date || '-', kind: 'add', amount: toNum(d.amount), note: d.notes || 'رصيد حالي' }];
  const rowsHtml = hist.map(h => {
    const isPay = h.kind === 'pay';
    return `<div class="flex items-center justify-between border-b border-slate-100 py-2 text-xs">
      <div class="text-right">
        <div class="font-bold text-slate-800">${esc(h.note || (isPay ? 'تسديد' : 'زيادة دين'))}</div>
        <div class="text-[10.5px] text-slate-400">${esc(h.date || '')}</div>
      </div>
      <div class="font-extrabold ${isPay ? 'text-emerald-700' : 'text-rose-600'} whitespace-nowrap">${isPay ? '−' : '+'} ${fmtCur(h.amount)}</div>
    </div>`;
  }).join('');
  Swal.fire({
    title: `سجل حركات: ${esc(d.name)}`,
    html: `<div class="text-right mb-2 text-xs font-bold text-slate-600">الرصيد الحالي: <b class="text-ashour">${personDebtNetAmount(d) >= 0 ? fmtCur(personDebtNetAmount(d)) : 'رصيد دائن ' + fmtCur(Math.abs(personDebtNetAmount(d)))}</b></div><div class="max-h-64 overflow-y-auto">${rowsHtml}</div>`,
    confirmButtonText: 'إغلاق',
    confirmButtonColor: '#0F5C4E'
  });
}
window.viewPersonDebtHistory = viewPersonDebtHistory;

function renderPersonDebts() {
  const takeList = state.personDebts.filter(d => !d.isDeleted && d.type === 'take');
  const giveList = state.personDebts.filter(d => !d.isDeleted && d.type === 'give');
  if ($('debtSumTake')) $('debtSumTake').textContent = fmtCur(sumList(takeList, d => Math.max(0, personDebtNetAmount(d))));
  if ($('debtSumGive')) $('debtSumGive').textContent = fmtCur(sumList(giveList, d => Math.max(0, personDebtNetAmount(d))));
  const activeList = currentDebtTab === 'give' ? giveList : takeList;
  $('personDebtsTableBody').innerHTML = activeList.map(d => {
    const cnt = Array.isArray(d.history) ? d.history.length : 1;
    const idEsc = esc(d.id);
    return `<tr class="hover:bg-slate-50 border-b border-slate-100">
      <td class="p-3 font-bold text-slate-800">${esc(d.name)}</td>
      <td class="p-3 text-xs text-slate-500">${esc(d.phone||'-')}</td>
      <td class="p-3 font-extrabold ${personDebtNetAmount(d) < 0 ? 'text-sky-700' : (d.type==='take'?'text-emerald-700':'text-rose-600')}">${personDebtNetAmount(d) >= 0 ? fmtCur(personDebtNetAmount(d)) : 'رصيد دائن ' + fmtCur(Math.abs(personDebtNetAmount(d)))}</td>
      <td class="p-3 text-xs text-slate-600">${esc(d.notes||'-')}${cnt > 1 ? ` <span class="text-[10px] text-slate-400">(${cnt} حركات)</span>` : ''}</td>
      <td class="p-3 text-center whitespace-nowrap">
        <button type="button" onclick="openAdjustPersonDebtModal('${idEsc}', 'add')" class="bg-amber-50 text-amber-800 hover:bg-amber-500 hover:text-white border border-amber-200 px-2 py-1 rounded-lg text-xs font-bold ml-1" title="زيادة الدين"><i class="fa-solid fa-plus"></i> زيادة</button>
        <button type="button" onclick="openAdjustPersonDebtModal('${idEsc}', 'pay')" class="bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white border border-emerald-200 px-2 py-1 rounded-lg text-xs font-bold ml-1" title="تسديد جزئي أو كامل"><i class="fa-solid fa-minus"></i> تسديد</button>
        <button type="button" onclick="viewPersonDebtHistory('${idEsc}')" class="bg-slate-100 text-slate-700 hover:bg-slate-200 px-2 py-1 rounded-lg text-xs font-bold ml-1" title="سجل الحركات"><i class="fa-solid fa-clock-rotate-left"></i></button>
        <button type="button" onclick="deletePersonDebt('${idEsc}')" class="bg-rose-50 text-rose-700 hover:bg-rose-600 hover:text-white px-2 py-1 rounded-lg text-xs font-bold" title="أرشفة"><i class="fa-solid fa-trash"></i></button>
      </td>
    </tr>`;
  }).join('') || `<tr><td colspan="5" class="p-6 text-center text-slate-400 text-sm">لا توجد سجلات</td></tr>`;
}
function deletePersonDebt(id) {
  confirmArchive('أرشفة السجل؟').then(async r => {
    if (!r.isConfirmed) return;
    if (await softDeleteItem('personDebts', id, 'أرشفة دين شخصي', d => `${d.name}: ${fmtCur(d.amount)}`)) { renderPersonDebts(); toast('تمت الأرشفة'); }
  });
}
window.deletePersonDebt = deletePersonDebt;

/* ---------- المبيعات والفاتورة ---------- */
function renderInvoicesTable() {
  const q = normalizeArabic(($('invoiceSearchInput')?.value || '').trim());
  const sf = $('invoiceStatusFilter')?.value || 'all';
  const f = $('invoiceFromDate')?.value ? new Date($('invoiceFromDate').value + 'T00:00:00').getTime() : 0;
  const t = $('invoiceToDate')?.value ? new Date($('invoiceToDate').value + 'T23:59:59').getTime() : Infinity;
  const activeInvoices = state.invoices.filter(i => !i.isDeleted);
  const list = activeInvoices.filter(inv => {
    const isC = inv.status === 'cancelled';
    if (sf === 'cancelled' && !isC) return false;
    if (sf !== 'cancelled' && isC) return false;
    if (sf === 'cash' && invOutstanding(inv) > 0) return false;
    if (sf === 'debt' && !(invOutstanding(inv) > 0 && toNum(inv.paid) <= 0)) return false;
    if (sf === 'partial' && !(invOutstanding(inv) > 0 && toNum(inv.paid) > 0)) return false;
    if ((inv.ts||0) < f || (inv.ts||0) > t) return false;
    if (q && !(normalizeArabic(inv.id).includes(q) || normalizeArabic(inv.clientName).includes(q))) return false;
    return true;
  });
  const active = list.filter(i => i.status === 'active');
  if ($('invoicesSummaryStrip')) {
    $('invoicesSummaryStrip').innerHTML = `
      <div class="bg-slate-50 border rounded-xl p-2.5"><span class="block text-xs text-slate-500">الفواتير</span><span class="font-bold text-slate-800">${fmt(active.length)}</span></div>
      <div class="bg-ashour/10 border border-ashour/30 rounded-xl p-2.5"><span class="block text-xs text-ashour">المبيعات</span><span class="font-bold text-ashour">${fmtCur(sumList(active, i => i.total))}</span></div>
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5"><span class="block text-xs text-emerald-700">الربح</span><span class="font-bold text-emerald-800">${fmtCur(sumList(active, i => i.profit))}</span></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-2.5"><span class="block text-xs text-rose-700">المتبقي</span><span class="font-bold text-rose-700">${fmtCur(sumList(active, i => invOutstanding(i)))}</span></div>`;
  }
  $('invoicesTableBody').innerHTML = list.slice().reverse().map(inv => {
    const isC = inv.status === 'cancelled';
    const badge = isC
      ? '<span class="px-2 py-0.5 rounded text-[11px] font-bold badge-cancelled">ملغاة</span>'
      : (invOutstanding(inv) <= 0
        ? '<span class="px-2 py-0.5 rounded text-[11px] font-bold badge-paid">مدفوع</span>'
        : ((toNum(inv.paid) > 0 || toNum(inv.settled) > 0)
          ? '<span class="px-2 py-0.5 rounded text-[11px] font-bold badge-partial">جزئي</span>'
          : '<span class="px-2 py-0.5 rounded text-[11px] font-bold badge-debt">آجل</span>'));
    return `<tr class="hover:bg-slate-50 border-b border-slate-100 ${isC?'opacity-60':''}">
      <td class="p-3 font-bold text-ashour">${esc(inv.id)}</td>
      <td class="p-3 text-xs text-slate-500">${esc(inv.date)}</td>
      <td class="p-3 font-bold text-slate-800">${esc(inv.clientName)}</td>
      <td class="p-3 font-bold text-ashour">${fmtCurAt(inv.total, inv.exchangeRate)}</td>
      <td class="p-3 text-emerald-700 font-bold">${fmtCurAt(inv.paid, inv.exchangeRate)}</td>
      <td class="p-3 font-bold ${invOutstanding(inv)>0?'text-rose-600':'text-slate-600'}">${fmtCurAt(invOutstanding(inv), inv.exchangeRate)}</td>
      <td class="p-3 text-emerald-800 font-bold">${isC?'-':fmtCurAt(inv.profit, inv.exchangeRate)}</td>
      <td class="p-3">${badge}</td>
      <td class="p-3 text-center"><div class="flex justify-center gap-1">
        <button onclick="reprintInvoice('${esc(inv.id)}')" class="bg-slate-100 text-slate-700 hover:bg-ashour hover:text-white px-2.5 py-1 rounded text-xs font-bold"><i class="fa-solid fa-print"></i></button>
        ${!isC?`<button onclick="deleteInvoice('${esc(inv.id)}')" title="أرشفة الفاتورة" class="bg-rose-100 text-rose-700 hover:bg-rose-600 hover:text-white px-2.5 py-1 rounded text-xs font-bold"><i class="fa-solid fa-box-archive"></i></button>`:''}
      </div></td>
    </tr>`;
  }).join('') || `<tr><td colspan="9" class="p-6 text-center text-slate-400 text-sm">لا توجد فواتير</td></tr>`;
}

function reprintInvoice(invId) { const inv = state.invoices.find(x => String(x.id) === String(invId) && !x.isDeleted); if (inv) printInvoice(inv); }
window.reprintInvoice = reprintInvoice;

async function returnInvoiceToCart(invoiceId) {
  if (state.displayCurrency === 'USD') {
    return warn('بدّل العملة', 'حوّل عرض العملة إلى الليرة السورية قبل تعديل الفاتورة.', 'warning');
  }
  const inv = state.invoices.find(i => String(i.id) === String(invoiceId));
  if (!inv || inv.isDeleted || inv.status !== 'active') return warn('غير متاحة', 'لا يمكن تعديل هذه الفاتورة', 'error');
  if (state.editingInvoiceId && String(state.editingInvoiceId) !== String(inv.id) && state.cart.length) {
    return warn('تعديل جارٍ', 'احفظ الفاتورة المعدّلة الحالية أو أفرغ السلة أولاً.', 'info');
  }

  // تعديل فاتورة يعني استبدالها بالكامل؛ الدمج مع سلة أخرى قد يخلط زبوناً
  // أو خصماً أو دفعة بفاتورة مختلفة ويؤدي إلى رصيد غير صحيح.
  let mergeWithCurrentCart = false;
  let existingCartSnapshot = [];
  if (state.cart.length > 0) {
    const r = await Swal.fire({
      title: 'استبدال السلة الحالية؟',
      text: 'يمكنك دمج أصناف الفاتورة مع الأصناف الموجودة حالياً في السلة أو استبدالها بالكامل. الفاتورة الأصلية لن تتغير حتى تحفظ التعديل.',
      icon: 'warning',
      showCancelButton: true,
      showDenyButton: true,
      confirmButtonText: 'استبدال السلة وتعديل الفاتورة',
      denyButtonText: 'دمج مع السلة الحالية',
      cancelButtonText: 'إلغاء',
      confirmButtonColor: '#0F5C4E',
      denyButtonColor: '#d97706',
      cancelButtonColor: '#64748b'
    });
    if (r.isDenied) {
      mergeWithCurrentCart = true;
      existingCartSnapshot = JSON.parse(JSON.stringify(state.cart || []));
    } else if (!r.isConfirmed) {
      return;
    }
  } else {
    const r = await Swal.fire({
      title: 'تعديل الفاتورة ' + inv.id,
      text: 'ستُنقل أصناف الفاتورة إلى السلة، ولن تُؤرشف الفاتورة الأصلية إلا بعد نجاح حفظ النسخة المعدّلة.',
      icon: 'question', showCancelButton: true,
      confirmButtonText: 'نعم، تعديل',
      cancelButtonText: 'إلغاء',
      confirmButtonColor: '#0F5C4E'
    });
    if (!r.isConfirmed) return;
  }

  // اختيار الزبون قبل وضع الأصناف في السلة؛ تغيير الزبون يمسح الأسعار المخصصة.
  if (inv.clientId && state.clients.some(c => String(c.id) === String(inv.clientId))) {
    selectClientById(inv.clientId, true);
  }
  state.cart = mergeWithCurrentCart ? existingCartSnapshot : [];
  state.posPriceOverride = null;
  state.loadedOrderId = null;

  // طرح الكميات المُرتجعة مسبقاً (غير المحذوفة) لهذه الفاتورة كي لا يُعاد تحميل الزبون ثمن بضاعة أرجعها.
  const returnedPool = (state.returns || [])
    .filter(ret => ret && !ret.isDeleted && String(ret.invoiceId) === String(inv.id))
    .map(ret => ({
      productId: String(ret.productId || ''),
      price: toNum(ret.unitPrice != null ? ret.unitPrice : ret.netUnitPrice),
      left: Math.max(0, toNum(ret.qty))
    }));
  let deductedReturnedQty = 0;

  // الأسعار داخل الأصناف محفوظة بالفعل بالقيمة المعتمدة وقت البيع.
  (inv.items || []).forEach((it, idx) => {
    let netQty = Math.max(0, toNum(it.qty));
    if (!it.isQuickOnly && netQty > 0) {
      const itemPrice = toNum(it.price);
      for (const r of returnedPool) {
        if (r.left <= 0 || netQty <= 0) continue;
        if (r.productId !== String(it.productId)) continue;
        if (Math.abs(r.price - itemPrice) >= 0.001) continue;
        const take = Math.min(netQty, r.left);
        netQty = roundMoney(Math.max(0, netQty - take));
        r.left = roundMoney(Math.max(0, r.left - take));
        deductedReturnedQty = roundMoney(deductedReturnedQty + take);
      }
    }
    if (netQty <= 0) return;
    if (it.isQuickOnly) {
      state.cart.push({
        isQuickOnly: true,
        quickId: 'q_' + Date.now() + '_' + idx + Math.random().toString(36).slice(2, 5),
        name: it.name, price: toNum(it.price), cost: toNum(it.cost), qty: netQty
      });
      return;
    }
    const itemPrice = toNum(it.price);
    const existing = state.cart.find(c => !c.isQuickOnly &&
      String(c.productId) === String(it.productId) &&
      Math.abs(toNum(c.customPrice) - itemPrice) < 0.001);
    if (existing) existing.qty = roundMoney(toNum(existing.qty) + netQty);
    else state.cart.push({ productId: it.productId, qty: netQty, customPrice: itemPrice });
  });
  if (deductedReturnedQty > 0 && typeof toast === 'function') {
    toast('تم خصم ' + fmt(deductedReturnedQty) + ' قطعة مُرتجعة سابقاً من أصناف الفاتورة');
  }

  // manualDiscount هو الخصم النقدي الذي يُطرح من مجموع الأسعار المخزنة.
  // عند وجود مرتجعات سابقة على الفاتورة: نوزّع الخصم بالتناسب على المجموع المتبقي
  // (مثال: قطعتان × 100 وخصم 20 = 180، أُرجعت قطعة ← المتبقي 100 وخصم نسبي 10 = 90).
  const manualDiscountSyp = inv.manualDiscount != null
    ? Math.max(0, toNum(inv.manualDiscount))
    : Math.max(0, toNum(inv.discount) - toNum(inv.priceDiscount));
  const originalSubtotal = roundMoney(sumList(inv.items || [], it => calcLineTotal(it.price, it.qty)));
  const remainingSubtotal = roundMoney(sumList(state.cart || [], it => it.isQuickOnly ? calcLineTotal(it.price, it.qty) : calcLineTotal(it.customPrice, it.qty)));
  const effectiveManualDiscount = (deductedReturnedQty > 0 && originalSubtotal > 0)
    ? roundMoney(manualDiscountSyp * (remainingSubtotal / originalSubtotal))
    : manualDiscountSyp;
  // طرح المرتجعات النقدية (cashOut) المستردة سابقاً من المدفوع حتى لا يُطلب إرجاعها مرتين
  // أو تُخصم خطأً من دين قديم للزبون.
  const cashRefundedOnInv = roundMoney(sumList(
    (state.returns || []).filter(ret => ret && !ret.isDeleted && ret.refundType === 'cash' && String(ret.invoiceId) === String(inv.id)),
    ret => ret.cashOut != null ? toNum(ret.cashOut) : Math.max(0, toNum(ret.amount != null ? ret.amount : ret.total) - toNum(ret.debtApplied))
  ));
  const effectivePaid = roundMoney(Math.max(0, toNum(inv.paid) - cashRefundedOnInv));
  state.editingInvoiceId = inv.id;
  $('posDiscount').value = effectiveManualDiscount > 0 ? effectiveManualDiscount : '';
  $('posPaidAmount').value = effectivePaid;

  updatePosPriceUI(); renderCart(); autoSaveCart();
  closeModal('receiptModal');
  switchTab('pos');
  toast((mergeWithCurrentCart ? 'تم دمج أصناف الفاتورة مع السلة الحالية. ' : 'الأصناف في السلة. ') + 'احفظ لاستبدال الفاتورة ' + inv.id, 'info');
}
window.returnInvoiceToCart = returnInvoiceToCart;

// أرشفة المرتجعات المرتبطة بفاتورة تُحذف/تُلغى حتى لا تبقى خصومات معلقة في رصيد الزبون
function archiveReturnsForInvoice(inv, reason = 'invoice_archived') {
  const changes = [];
  if (!inv || inv.id == null) return changes;
  (state.returns || []).forEach(r => {
    if (!r || r.isDeleted || String(r.invoiceId) !== String(inv.id)) return;
    changes.push({
      ret: r,
      prev: {
        isDeleted: r.isDeleted,
        deletedAt: r.deletedAt,
        deletedReason: r.deletedReason,
        _isDirty: r._isDirty,
        _localTs: r._localTs
      }
    });
    const now = Date.now();
    r.isDeleted = true;
    r.deletedAt = now;
    r.deletedReason = reason;
    r._isDirty = true;
    r._localTs = now;
  });
  return changes;
}
function restoreArchivedReturns(changes) {
  (changes || []).forEach(({ ret, prev }) => {
    if (!ret || !prev) return;
    if (prev.isDeleted === undefined) delete ret.isDeleted; else ret.isDeleted = prev.isDeleted;
    if (prev.deletedAt === undefined) delete ret.deletedAt; else ret.deletedAt = prev.deletedAt;
    if (prev.deletedReason === undefined) delete ret.deletedReason; else ret.deletedReason = prev.deletedReason;
    if (prev._isDirty === undefined) delete ret._isDirty; else ret._isDirty = prev._isDirty;
    if (prev._localTs === undefined) delete ret._localTs; else ret._localTs = prev._localTs;
  });
}
function archiveExcessPaymentsForInvoice(inv, reason = 'invoice_archived') {
  const changes = [];
  if (!inv || inv.id == null) return changes;
  (state.payments || []).forEach(p => {
    if (!p || p.isDeleted || String(p.invoiceId) !== String(inv.id)) return;
    const isExcess = String(p.method || '').includes('فائض فاتورة') || String(p.notes || '').includes('فائض الفاتورة');
    if (!isExcess) return;
    changes.push({ pay: p, prev: { isDeleted: p.isDeleted, deletedAt: p.deletedAt, deletedReason: p.deletedReason, _isDirty: p._isDirty, _localTs: p._localTs } });
    const now = Date.now();
    p.isDeleted = true; p.deletedAt = now; p.deletedReason = reason; p._isDirty = true; p._localTs = now;
  });
  return changes;
}
function restoreArchivedExcessPayments(changes) {
  (changes || []).forEach(({ pay, prev }) => {
    if (!pay || !prev) return;
    ['isDeleted','deletedAt','deletedReason','_isDirty','_localTs'].forEach(k => {
      if (prev[k] === undefined) delete pay[k]; else pay[k] = prev[k];
    });
  });
}
window.archiveExcessPaymentsForInvoice = archiveExcessPaymentsForInvoice;
window.restoreArchivedExcessPayments = restoreArchivedExcessPayments;
window.archiveReturnsForInvoice = archiveReturnsForInvoice;
window.restoreArchivedReturns = restoreArchivedReturns;

async function deleteInvoice(invId) {
  const inv = state.invoices.find(x => x.id === invId);
  if (!inv || inv.isDeleted) return;
  const _iBalBefore = inv.clientId ? getClientRawBalance(inv.clientId) : 0;
  let _iBalAfter = _iBalBefore;
  if (inv.clientId) {
    const _simLinked = (state.returns || []).filter(r => r && !r.isDeleted && String(r.invoiceId) === String(inv.id));
    const _prevInvDel = inv.isDeleted;
    const _prevRetDels = _simLinked.map(r => r.isDeleted);
    inv.isDeleted = true;
    _simLinked.forEach(r => { r.isDeleted = true; });
    try { _iBalAfter = getClientRawBalance(inv.clientId); } finally {
      inv.isDeleted = _prevInvDel;
      _simLinked.forEach((r, idx) => { r.isDeleted = _prevRetDels[idx]; });
    }
  }
  const _creditNote = _iBalAfter < 0
    ? `<div style="margin-top:4px;font-size:12px;color:#0369a1;font-weight:800">سيبقى للزبون رصيد دائن قدره ${fmtCur(Math.abs(_iBalAfter))} لأن التسديدات لا تُحذف.</div>`
    : '';
  const _okDel = await confirmArchiveDeletion(
    'حذف (أرشفة) الفاتورة',
    `<div>رقم الفاتورة: <b>${esc(inv.id)}</b></div>
     <div>الزبون: <b>${esc(inv.clientName || '-')}</b></div>
     <div>قيمة الفاتورة: <b>${fmtCur(inv.total)}</b></div>
     <div style="margin-top:6px;padding:8px;background:#fff1f2;border-radius:10px;border:1px solid #fecdd3">
       رصيد الزبون: <b>${fmtCur(_iBalBefore)}</b> ← <b style="color:#059669">${fmtCur(_iBalAfter)}</b>
       ${_creditNote}
     </div>
     <p style="margin:6px 0 0;color:#64748b;font-size:12px">ستؤرشف الفاتورة وأي مرتجعات مرتبطة بها، وتبقى محفوظة في الأرشيف.</p>`
  );
  if (!_okDel) return;
  const returnChanges = typeof archiveReturnsForInvoice === 'function' ? archiveReturnsForInvoice(inv, 'invoice_archived') : [];
  const excessPaymentChanges = typeof archiveExcessPaymentsForInvoice === 'function' ? archiveExcessPaymentsForInvoice(inv, 'invoice_archived') : [];
  const now = Date.now();
  inv.isDeleted = true; inv.deletedAt = now; inv._localTs = now; inv.updatedAt = now; inv._isDirty = true;
  if (typeof recalculateClientAllocations === 'function') recalculateClientAllocations(inv.clientId);
  logAudit('أرشفة فاتورة', `${inv.id} (${fmtCur(inv.total)})`);
  const saved = await saveToStorage();
  if (!saved) {
    delete inv.isDeleted; delete inv.deletedAt;
    if (typeof restoreArchivedReturns === 'function') restoreArchivedReturns(returnChanges);
    if (typeof restoreArchivedExcessPayments === 'function') restoreArchivedExcessPayments(excessPaymentChanges);
    if (typeof recalculateClientAllocations === 'function') recalculateClientAllocations(inv.clientId);
    return;
  }
  renderAll(); Swal.fire('تم', 'تم حذف الفاتورة (أُرشفت)', 'success');
}
window.deleteInvoice = deleteInvoice;

async function cancelInvoice(invId) {
  const invoice = state.invoices.find(x => x.id === invId); if (!invoice || invoice.status === 'cancelled') return;
  const r = await Swal.fire({ title: `إلغاء ${invoice.id}؟`, text: 'ستُعلَّم الفاتورة كملغاة ولن تُحسب في الديون.', icon: 'warning', showCancelButton: true, confirmButtonColor: '#d33', cancelButtonColor: '#3085d6', confirmButtonText: 'نعم', cancelButtonText: 'إلغاء' });
  if (!r.isConfirmed) return;
  const result = await requestSecureArchive('invoices', invId, { action: 'cancel', auditType: 'إلغاء فاتورة', auditDetails: `${invoice.id} (${fmtCur(invoice.total)})` });
  if (result && result.ok) { renderAll(); playSound('success'); toast('تم إلغاء الفاتورة وحفظ التغيير'); }
}
window.cancelInvoice = cancelInvoice;

/* ---------- عرض الفاتورة ---------- */
function showReceiptModal(inv) {
  state.currentReceiptInv = inv;
  const info = state.storeInfo || {};
  $('recStoreName').textContent = info.name || 'مركز عاشور';

  const taxInfoEl = $('recTaxInfo');
  if (taxInfoEl) {
    if (info.showTaxInInvoice) {
      taxInfoEl.classList.remove('hidden');
      if ($('recTaxNumber')) $('recTaxNumber').textContent = info.taxNumber || '—';
      if ($('recBranchNumber')) $('recBranchNumber').textContent = info.branchNumber || '—';
    } else {
      taxInfoEl.classList.add('hidden');
    }
  }

  $('recStorePhone').textContent = info.phone ? `هاتف: ${info.phone}` : '';
  $('recStoreAddress').textContent = info.address || '';
  if ($('recFooterTagline')) $('recFooterTagline').textContent = info.phone ? `هاتف: ${info.phone}` : '';
  const when = inv.ts ? new Date(inv.ts) : null;
  const dateText = when && !Number.isNaN(when.getTime())
    ? when.toLocaleDateString('ar-EG-u-nu-latn') + ' ' + when.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' })
    : String(inv.date || '')
        .replace(/(\d{1,2}:\d{2}):\d{2}/, '$1')
        .replace(/[٠-٩۰-۹]/g, digit => String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) % 10));
  if ($('recTimestamp')) $('recTimestamp').textContent = dateText || nowStr();

  $('recNum').textContent = inv.id || '';
  $('recDate').textContent = dateText;
  $('recClient').textContent = inv.clientName || '';
  const rem = toNum(inv.remaining), paid = toNum(inv.paid), tot = toNum(inv.total);
  $('recPaymentType').textContent = rem <= 0 ? 'نقدي' : (paid > 0 ? 'جزئي' : 'آجل');

  $('recItemsBody').innerHTML = (inv.items||[]).map(it => {
    const lineTot = it.total != null ? toNum(it.total) : calcLineTotal(it.price, it.qty);
    return `<tr>
      <td class="p-1 text-right font-bold" style="border: 1px solid #444;">${esc(it.name)}</td>
      <td class="p-1 text-center font-bold" style="border: 1px solid #444;">${fmt(it.qty)}</td>
      <td class="p-1 text-center font-bold" style="border: 1px solid #444;">${fmt(it.price)}</td>
      <td class="p-1 text-center font-bold" style="border: 1px solid #444;">${fmt(lineTot)}</td>
    </tr>`;
  }).join('');

  const sub = sumList(inv.items||[], it => it.total != null ? toNum(it.total) : calcLineTotal(it.price, it.qty));
  // إظهار الخصم اليدوي فقط ليتوازن (مجموع الفاتورة − الخصم = الصافي) لأن أسعار الأسطر تتضمن تعديل السعر أصلاً
  const disc = inv.manualDiscount != null ? toNum(inv.manualDiscount) : toNum(inv.discount);
  const prevBal = inv.clientBalanceSnapshot != null ? toNum(inv.clientBalanceSnapshot) : (typeof getClientRawBalance === 'function' ? getClientRawBalance(inv.clientId || 'c1') : 0);
  const debtPaid = toNum(inv.debtPaidFromExcess);
  const fullPaidShown = roundMoney(paid + debtPaid);
  const currBal = roundMoney(prevBal + rem - debtPaid);

  const invRate = inv.exchangeRate;
  if ($('recPrevBalance')) $('recPrevBalance').textContent = fmtCurAt(prevBal, invRate);
  if ($('recSubtotal')) $('recSubtotal').textContent = fmtCurAt(sub, invRate);
  if (disc > 0) { $('recDiscountRow')?.classList.remove('hidden'); if ($('recDiscount')) $('recDiscount').textContent = fmtCurAt(disc, invRate); }
  else $('recDiscountRow')?.classList.add('hidden');
  if ($('recTotal')) $('recTotal').textContent = fmtCurAt(tot, invRate);
  if ($('recPaid')) $('recPaid').textContent = fmtCurAt(fullPaidShown, invRate);
  if ($('recRemaining')) $('recRemaining').textContent = fmtCurAt(rem, invRate);
  if ($('recCurrentBalance')) $('recCurrentBalance').textContent = fmtCurAt(currBal, invRate);

  applyPrinterWidth(state.printerWidth || 80);
  openModal('receiptModal');
}
window.showReceiptModal = showReceiptModal;

function applyPrinterWidth(w) { const r = $('printableReceipt'); if (!r) return; r.style.maxWidth = Number(w) === 58 ? '49mm' : '67mm'; r.style.fontSize = Number(w) === 58 ? '10px' : '11px'; r.setAttribute('dir', 'rtl'); }
async function savePrinterWidth() { state.printerWidth = Number($('setPrinterWidth').value) || 80; applyPrinterWidth(state.printerWidth); if (window.AshourPrinter && typeof window.AshourPrinter.apply === 'function') window.AshourPrinter.apply(); await saveToStorage(); toast('تم حفظ عرض الورق'); }
window.savePrinterWidth = savePrinterWidth;

async function generateReceiptCanvas() {
  const el = $('printableReceipt'); if (!el) return null;
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  return await html2canvas(el, { scale: 2, backgroundColor: '#ffffff', useCORS: true });
}
async function saveReceiptAsImage() {
  try {
    const canvas = await generateReceiptCanvas(); if (!canvas) return;
    const link = document.createElement('a');
    link.download = `${(state.currentReceiptInv?.id || 'فاتورة')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click(); toast('تم حفظ الصورة');
  } catch (e) { warn('خطأ', e.message, 'error'); }
}
async function shareReceiptImage() {
  try {
    const canvas = await generateReceiptCanvas(); if (!canvas) return;
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const file = new File([blob], `${(state.currentReceiptInv?.id || 'فاتورة')}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'فاتورة' });
      else saveReceiptAsImage();
    });
  } catch (_) { saveReceiptAsImage(); }
}
function shareReceiptWhatsApp() {
  const inv = state.currentReceiptInv; if (!inv) return;
  const msg = `فاتورة رقم ${inv.id} — ${state.storeInfo.name}\nالزبون: ${inv.clientName}\nالإجمالي: ${fmtCurAt(inv.total, inv.exchangeRate)}\nالمدفوع: ${fmtCurAt(inv.paid, inv.exchangeRate)}\nالمتبقي: ${fmtCurAt(inv.remaining, inv.exchangeRate)}`;
  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
}
// تم حذف طباعة PDF A4 نهائياً

/* ---------- التقارير ---------- */
function setQuickReportRange(range) {
  const today = new Date();
  const from = new Date();
  const to = new Date();
  if (range === 'yesterday') {
    from.setDate(today.getDate() - 1);
    to.setDate(today.getDate() - 1);
  } else if (range === 'week') {
    const day = today.getDay();
    const diff = day === 0 ? 6 : day - 1;
    from.setDate(today.getDate() - diff);
  } else if (range === 'month') {
    from.setDate(1);
  }
  if ($('repFrom')) $('repFrom').value = dayKey(from.getTime());
  if ($('repTo')) $('repTo').value = dayKey(to.getTime());
  renderReports();
}
window.setQuickReportRange = setQuickReportRange;


function renderReports() {
  if ($('repFrom') && !$('repFrom').value) $('repFrom').value = dayKey(Date.now());
  if ($('repTo') && !$('repTo').value) $('repTo').value = dayKey(Date.now());
  const f = $('repFrom')?.value ? new Date($('repFrom').value + 'T00:00:00').getTime() : 0;
  const t = $('repTo')?.value ? new Date($('repTo').value + 'T23:59:59').getTime() : Infinity;

  const resetTs = (state.settings && toNum(state.settings.reportsResetTs)) || 0;
  const effFrom = Math.max(f, resetTs);
  const invs = state.invoices.filter(i => !i.isDeleted && i.status === 'active' && (i.ts||0) >= effFrom && (i.ts||0) <= t);
  const dSales = (state.directSales||[]).filter(s => s && !s.isDeleted && (s.ts||0) >= effFrom && (s.ts||0) <= t);
  const exps = (state.dailyCloses || []).filter(x => x && !x.isDeleted && x.type === 'expense' && (x.ts || 0) >= effFrom && (x.ts || 0) <= t);

  const periodReturns = (state.returns || []).filter(r => !r.isDeleted && (r.ts || 0) >= effFrom && (r.ts || 0) <= t);
  const totalReturns = sumList(periodReturns, r => r.amount != null ? r.amount : r.total);
  const returnsProfit = sumList(periodReturns, r => {
    if (r.profit != null) return r.profit;
    return calcLineTotal(toNum(r.unitPrice) - toNum(r.unitCost), r.qty);
  });
  const salesTotal = roundMoney(sumList(invs, i => i.total) + sumList(dSales, s => s.total) - totalReturns);
  const grossProfit = roundMoney(sumList(invs, i => i.profit) + sumList(dSales, s => s.profit) - returnsProfit);
  const expTotal = sumList(exps, e => e.amount);
  const netProfit = roundMoney(grossProfit - expTotal);

  const allClientsDebt = roundMoney(sumList((state.clients || []).filter(c => c && !c.isDeleted), c => getClientDebt(c.id)));
  const allCompaniesPaid = roundMoney(
    sumList((state.purchases || []).filter(p => p && !p.isDeleted && (p.ts || 0) >= resetTs), p => p.paid || 0)
    + sumList((state.companyPayments || []).filter(cp => cp && !cp.isDeleted && (cp.ts || 0) >= resetTs), cp => cp.amount)
  );
  const resetBanner = $('reportsResetBanner');
  if (resetBanner) {
    if (resetTs > 0) {
      const rDate = new Date(resetTs).toLocaleString('ar-EG');
      resetBanner.className = 'bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-3 py-2 text-xs font-bold flex flex-wrap items-center justify-between gap-2';
      resetBanner.innerHTML = `<span><i class="fa-solid fa-circle-info"></i> تم تصفير عدادات الأرباح والمبيعات والمدفوع للشركات بتاريخ: <b>${esc(rDate)}</b> (الديون والفواتير محفوظة بالكامل)</span><button type="button" onclick="undoResetReportsCounters()" class="bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 px-3 py-1 rounded-lg font-extrabold">عرض الكل (إلغاء التصفير)</button>`;
    } else {
      resetBanner.className = 'hidden';
      resetBanner.innerHTML = '';
    }
  }
  const allCompaniesDebt = roundMoney(sumList((state.companies || []).filter(c => c && !c.isDeleted), c => getCompanyDebt(c.id)));

  const marginPct = salesTotal > 0 ? ((grossProfit / salesTotal) * 100).toFixed(1) : '0.0';
  const invCount = invs.length + dSales.length;
  const avgInv = invCount > 0 ? roundMoney(salesTotal / invCount) : 0;
  const pTake = sumList((state.personDebts || []).filter(d => !d.isDeleted && d.type === 'take'), d => Math.max(0, typeof personDebtNetAmount === 'function' ? personDebtNetAmount(d) : toNum(d.amount)));
  const pGive = sumList((state.personDebts || []).filter(d => !d.isDeleted && d.type === 'give'), d => Math.max(0, typeof personDebtNetAmount === 'function' ? personDebtNetAmount(d) : toNum(d.amount)));
  const netPosition = roundMoney((allClientsDebt + pTake) - (allCompaniesDebt + pGive));

  if ($('reportCards')) {
    $('reportCards').innerHTML = `
      <div class="bg-ashour/10 border border-ashour/30 rounded-xl p-3"><span class="block text-xs text-ashour">إجمالي المبيعات (الفترة)</span><span class="font-bold text-ashour">${fmtCur(salesTotal)}</span><span class="block text-[10px] text-slate-500 mt-0.5">${invCount} فاتورة • متوسط ${fmtCur(avgInv)}</span></div>
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-3"><span class="block text-xs text-emerald-700">إجمالي الربح (الفترة)</span><span class="font-bold text-emerald-800">${fmtCur(grossProfit)}</span><span class="block text-[10px] text-emerald-600 mt-0.5">هامش ${marginPct}%</span></div>
      <div class="bg-rose-50/70 border border-rose-200 rounded-xl p-3"><span class="block text-xs text-rose-700">المصاريف النقدية (الفترة)</span><span class="font-bold text-rose-700">${fmtCur(expTotal)}</span></div>
      <div class="bg-indigo-50 border border-indigo-200 rounded-xl p-3"><span class="block text-xs text-indigo-700">صافي الربح (بعد المصاريف)</span><span class="font-bold ${netProfit>=0?'text-indigo-800':'text-rose-700'}">${fmtCur(netProfit)}</span></div>
      <div class="bg-sky-50 border border-sky-200 rounded-xl p-3"><span class="block text-xs text-sky-700">ذمم الزبائن (لنا — الكل)</span><span class="font-bold text-sky-800">${fmtCur(allClientsDebt)}</span></div>
      <div class="bg-teal-50 border border-teal-200 rounded-xl p-3"><span class="block text-xs text-teal-700">المدفوع للشركات (الكل)</span><span class="font-bold text-teal-800">${fmtCur(allCompaniesPaid)}</span></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-3"><span class="block text-xs text-rose-700">ذمم الشركات (علينا — الكل)</span><span class="font-bold text-rose-700">${fmtCur(allCompaniesDebt)}</span></div>
      <div class="bg-amber-50 border border-amber-200 rounded-xl p-3"><span class="block text-xs text-amber-800">صافي الموقف المالي</span><span class="font-bold ${netPosition>=0?'text-emerald-700':'text-rose-700'}">${fmtCur(netPosition)}</span></div>`;
  }

  const expBox = $('expensesListBox');
  if (expBox) {
    if (exps.length) {
      expBox.classList.remove('hidden');
      expBox.innerHTML = `<div class="flex items-center justify-between"><h4 class="font-extrabold text-sm text-rose-700"><i class="fa-solid fa-wallet"></i> المصاريف النقدية في الفترة (${exps.length})</h4><span class="text-xs font-extrabold text-rose-700">${fmtCur(expTotal)}</span></div>
        <div class="divide-y divide-slate-100">${exps.slice().reverse().map(e => `<div class="py-1.5 flex items-center justify-between text-xs">
          <div><b class="text-slate-800">${esc(e.category || 'مصروف')}</b>${e.notes ? ` — <span class="text-slate-500">${esc(e.notes)}</span>` : ''}<span class="text-[10px] text-slate-400 mr-2">${esc(e.date || '')}</span></div>
          <div class="flex items-center gap-2"><b class="text-rose-600">-${fmtCur(e.amount)}</b><button type="button" onclick="deleteExpense('${esc(e.id)}')" class="text-rose-500 hover:text-rose-700 px-1"><i class="fa-solid fa-trash"></i></button></div>
        </div>`).join('')}</div>`;
    } else {
      expBox.classList.add('hidden');
      expBox.innerHTML = '';
    }
  }

  const prodMap = new Map();
  invs.forEach(inv => (inv.items||[]).forEach(it => {
    const k = it.productId || it.name;
    if (!prodMap.has(k)) prodMap.set(k, { name: it.name, qty: 0, total: 0 });
    const row = prodMap.get(k);
    row.qty = roundMoney(row.qty + toNum(it.qty));
    row.total = roundMoney(row.total + calcLineTotal(it.price, it.qty));
  }));
  periodReturns.forEach(r => {
    const k = r.productId || r.productName;
    if (!prodMap.has(k)) return;
    const row = prodMap.get(k);
    row.qty = Math.max(0, roundMoney(row.qty - toNum(r.qty)));
    row.total = Math.max(0, roundMoney(row.total - toNum(r.amount != null ? r.amount : r.total)));
  });
  const top = [...prodMap.values()].sort((a, b) => b.total - a.total).slice(0, 10);
  if ($('topProductsBody')) {
    $('topProductsBody').innerHTML = top.map((r, i) => `<tr><td class="p-2.5 text-slate-500 font-bold">#${i+1}</td><td class="p-2.5 font-bold text-slate-800">${esc(r.name)}</td><td class="p-2.5 text-slate-600">${fmt(r.qty)}</td><td class="p-2.5 font-bold text-ashour">${fmtCur(r.total)}</td></tr>`).join('') || `<tr><td colspan="4" class="p-4 text-center text-slate-400">لا توجد مبيعات</td></tr>`;
  }

  if ($('auditLogBody')) {
    $('auditLogBody').innerHTML = (state.auditLog||[]).slice(0, 40).map(a => `<tr><td class="p-2 text-slate-400 whitespace-nowrap">${esc(a.date)}</td><td class="p-2 font-bold text-ashour whitespace-nowrap">${esc(a.type)}</td><td class="p-2 text-slate-700">${esc(a.details)}</td></tr>`).join('') || `<tr><td colspan="3" class="p-4 text-center text-slate-400">لا يوجد سجل</td></tr>`;
  }
  renderDebtAgingReport();
  if (typeof renderWeeklyReconciliationReport === 'function') renderWeeklyReconciliationReport();
}

// ==================== تقرير المطابقة الأسبوعي والنسخ الاحتياطي ====================
function computeWeeklyReconciliation() {
  const clients = (state.clients || []).filter(c => c && c.id !== 'c1' && !c.isDeleted);
  const clientIds = new Set(clients.map(c => String(c.id)));
  const sumOpening = sumList(clients, c => toNum(c.openingDebt));
  const activeInvoices = (state.invoices || []).filter(i => i && !i.isDeleted && i.status === 'active' && clientIds.has(String(i.clientId)));
  const activeDirectSales = (state.directSales || []).filter(s => s && !s.isDeleted && clientIds.has(String(s.clientId)));
  const activePayments = (state.payments || []).filter(p => p && !p.isDeleted && clientIds.has(String(p.clientId)));
  const activeReturns = (state.returns || []).filter(r => r && !r.isDeleted && clientIds.has(String(r.clientId)));
  const sumCreditInvoices = sumList(activeInvoices, i => toNum(i.remaining));
  const sumDirectSales = sumList(activeDirectSales, s => toNum(s.remaining));
  const sumPayments = sumList(activePayments, p => toNum(p.amount));
  const sumReturnDebtAdjustments = sumList(activeReturns, r => r.refundType === 'cash' ? toNum(r.debtApplied) : toNum(r.amount));
  const expectedTotal = roundMoney(sumOpening + sumCreditInvoices + sumDirectSales - sumPayments - sumReturnDebtAdjustments);
  const actualSumBalances = roundMoney(sumList(clients, c => getClientRawBalance(c.id)));
  const diff = roundMoney(actualSumBalances - expectedTotal);

  // فحص مستقل لسلامة بيانات التوزيع المخزنة، وليس مجرد إعادة حساب الرصيد بالمعادلة نفسها.
  const allocatedPayments = new Map();
  const allocatedReturns = new Map();
  let missingAllocationRecords = 0;
  const addAllocation = (map, key, amount) => {
    if (!key) return;
    map.set(key, roundMoney((map.get(key) || 0) + toNum(amount)));
  };
  const collectAllocations = (records, targetMap, shouldCountMissing) => {
    records.forEach(record => {
      if (!Array.isArray(record.allocations)) {
        if (shouldCountMissing) missingAllocationRecords++;
        return;
      }
      record.allocations.forEach(a => {
        if (!a) return;
        if (a.openingDebt === true) addAllocation(targetMap, 'openingDebt:' + String(a.clientId), a.amount);
        else if (a.invoiceId != null) addAllocation(targetMap, 'invoice:' + String(a.invoiceId), a.amount);
        else if (a.directSaleId != null) addAllocation(targetMap, 'directSale:' + String(a.directSaleId), a.amount);
      });
    });
  };
  collectAllocations(activePayments, allocatedPayments, true);
  collectAllocations(
    activeReturns.filter(r => r.refundType !== 'cash' || toNum(r.debtApplied) > 0),
    allocatedReturns,
    true
  );

  let allocationMismatchCount = 0;
  const checkAllocation = (key, record) => {
    const paid = allocatedPayments.get(key) || 0;
    const returned = allocatedReturns.get(key) || 0;
    const total = roundMoney(paid + returned);
    if (
      Math.abs(roundMoney(toNum(record.settled) - total)) >= 0.01 ||
      Math.abs(roundMoney(toNum(record.paymentSettled) - paid)) >= 0.01 ||
      Math.abs(roundMoney(toNum(record.returnSettled) - returned)) >= 0.01
    ) allocationMismatchCount++;
  };
  activeInvoices.forEach(inv => checkAllocation('invoice:' + String(inv.id), inv));
  activeDirectSales.forEach(sale => checkAllocation('directSale:' + String(sale.id), sale));
  clients.forEach(client => {
    const key = 'openingDebt:' + String(client.id);
    const paid = allocatedPayments.get(key) || 0;
    const returned = allocatedReturns.get(key) || 0;
    const total = roundMoney(paid + returned);
    if (
      Math.abs(roundMoney(toNum(client.openingDebtSettled) - total)) >= 0.01 ||
      Math.abs(roundMoney(toNum(client.openingDebtPaymentSettled) - paid)) >= 0.01 ||
      Math.abs(roundMoney(toNum(client.openingDebtReturnSettled) - returned)) >= 0.01
    ) allocationMismatchCount++;
  });

  const balanced = Math.abs(diff) < 0.01 && missingAllocationRecords === 0 && allocationMismatchCount === 0;
  return {
    sumOpening,
    sumCreditSales: roundMoney(sumCreditInvoices + sumDirectSales),
    sumPayments,
    sumReturnDebtAdjustments,
    expectedTotal,
    actualSumBalances,
    diff,
    allocationMismatchCount,
    missingAllocationRecords,
    balanced
  };
}
window.computeWeeklyReconciliation = computeWeeklyReconciliation;

function renderWeeklyReconciliationReport() {
  const box = $('weeklyReconciliationBox');
  if (!box) return;
  const rec = computeWeeklyReconciliation();
  box.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
      <h3 class="text-sm font-bold text-ashour"><i class="fa-solid fa-scale-balanced ${rec.balanced ? 'text-emerald-600' : 'text-rose-600'}"></i> تقرير المطابقة الأسبوعي لحسابات الزبائن</h3>
      <span class="text-xs font-extrabold px-2.5 py-1 rounded-lg border ${rec.balanced ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-rose-50 border-rose-300 text-rose-700'}">
        ${rec.missingAllocationRecords > 0
          ? `⚠️ تعذر فحص توزيع ${rec.missingAllocationRecords} حركة قديمة`
          : rec.allocationMismatchCount > 0
            ? `⚠️ اختلاف في توزيع ${rec.allocationMismatchCount} سجل`
            : (Math.abs(rec.diff) >= 0.01 ? `⚠️ يوجد فرق مالي: ${fmtCur(rec.diff)}` : 'مطابق حسابياً وتوزيعاً ✓')}
      </span>
    </div>
    <div class="grid grid-cols-2 md:grid-cols-6 gap-2 text-center text-xs font-bold num-tabular">
      <div class="bg-slate-50 border rounded-xl p-2"><span class="block text-slate-500">الافتتاحي</span><span>${fmtCur(rec.sumOpening)}</span></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-2"><span class="block text-rose-700">+ المبيعات الآجلة</span><span>${fmtCur(rec.sumCreditSales)}</span></div>
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2"><span class="block text-emerald-700">− القبض</span><span>${fmtCur(rec.sumPayments)}</span></div>
      <div class="bg-amber-50 border border-amber-200 rounded-xl p-2"><span class="block text-amber-700">− خصم الدين من المرتجعات</span><span>${fmtCur(rec.sumReturnDebtAdjustments)}</span></div>
      <div class="bg-indigo-50 border border-indigo-200 rounded-xl p-2"><span class="block text-indigo-700">= المتوقع</span><span>${fmtCur(rec.expectedTotal)}</span></div>
      <div class="bg-slate-100 border rounded-xl p-2"><span class="block text-slate-700">مجموع أرصدة الزبائن</span><span>${fmtCur(rec.actualSumBalances)}</span></div>
    </div>`;
}
window.renderWeeklyReconciliationReport = renderWeeklyReconciliationReport;

function downloadBackupJSON() {
  try {
    const payload = JSON.stringify({ exportedAt: new Date().toISOString(), version: 'v213', state }, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ashour-pos-backup-${dayKey(Date.now())}.json`;
    a.click();
    try { localStorage.setItem('ashour_last_backup_day', dayKey(Date.now())); } catch (_) {}
    toast('تم تنزيل النسخة الاحتياطية بنجاح');
  } catch (e) {
    warn('خطأ', 'تعذّر إنشاء النسخة الاحتياطية');
  }
}
window.downloadBackupJSON = downloadBackupJSON;

function checkDailyAutoBackup() {
  try {
    const today = dayKey(Date.now());
    const last = localStorage.getItem('ashour_last_backup_day') || '';
    if (last === today) return;
    if (typeof Swal !== 'undefined') {
      Swal.fire({
        toast: true, position: 'bottom-start', icon: 'info',
        title: 'تذكير النسخ الاحتياطي اليومي',
        text: 'لم يتم أخذ نسخة احتياطية اليوم بعد.',
        showConfirmButton: true, confirmButtonText: 'تنزيل نسخة الآن', timer: 9000
      }).then(res => { if (res.isConfirmed) downloadBackupJSON(); });
    }
  } catch (_) {}
}
window.addEventListener('DOMContentLoaded', () => { setTimeout(checkDailyAutoBackup, 6000); });


// 3.11 تقرير أعمار الديون (30 / 60 / 90 يوم)
function computeDebtAging() {
  const now = Date.now();
  const buckets = { d30: 0, d60: 0, d90: 0, d90p: 0, unclassified: 0, total: 0, overdueTotal: 0, clients: [] };
  (state.clients || []).filter(c => c && c.id !== 'c1' && !c.isDeleted).forEach(c => {
    const rawBal = getClientRawBalance(c.id);
    if (!(rawBal > 0)) return;

    const receivables = [];
    const openingOutstanding = Math.max(0, roundMoney(toNum(c.openingDebt) - toNum(c.openingDebtSettled)));
    if (openingOutstanding > 0) {
      const parsedOpeningTs = Number(c.openingDebtTs) || (c.openingDebtDate ? new Date(c.openingDebtDate).getTime() : 0);
      receivables.push({ amount: openingOutstanding, ts: Number.isFinite(parsedOpeningTs) && parsedOpeningTs > 0 ? parsedOpeningTs : null });
    }

    (state.invoices || []).filter(i =>
      i && !i.isDeleted && i.status === 'active' &&
      String(i.clientId) === String(c.id) && invOutstanding(i) > 0
    ).forEach(inv => {
      const ts = Number(inv.ts);
      receivables.push({ amount: invOutstanding(inv), ts: Number.isFinite(ts) && ts > 0 ? ts : null });
    });

    (state.directSales || []).filter(s =>
      s && !s.isDeleted && String(s.clientId) === String(c.id) && directSaleOutstanding(s) > 0
    ).forEach(sale => {
      const ts = Number(sale.ts);
      receivables.push({ amount: directSaleOutstanding(sale), ts: Number.isFinite(ts) && ts > 0 ? ts : null });
    });

    // السجلات بلا تاريخ تُخصّص أولاً إلى خانة غير مصنّف، ثم تُرتّب السجلات المؤرخة من الأقدم.
    receivables.sort((a, b) => {
      if (a.ts == null && b.ts == null) return 0;
      if (a.ts == null) return -1;
      if (b.ts == null) return 1;
      return a.ts - b.ts;
    });

    let rem = rawBal;
    let c30 = 0, c60 = 0, c90 = 0, c90p = 0, cUnclass = 0, maxAge = 0;
    receivables.forEach(item => {
      if (rem <= 0) return;
      const take = Math.min(rem, item.amount);
      if (!(take > 0)) return;
      if (item.ts == null) {
        cUnclass = roundMoney(cUnclass + take);
      } else {
        const days = Math.max(0, Math.floor((now - item.ts) / 86400000));
        if (days > maxAge) maxAge = days;
        if (days <= 30) c30 = roundMoney(c30 + take);
        else if (days <= 60) c60 = roundMoney(c60 + take);
        else if (days <= 90) c90 = roundMoney(c90 + take);
        else c90p = roundMoney(c90p + take);
      }
      rem = roundMoney(rem - take);
    });
    if (rem > 0) cUnclass = roundMoney(cUnclass + rem);

    buckets.d30 = roundMoney(buckets.d30 + c30);
    buckets.d60 = roundMoney(buckets.d60 + c60);
    buckets.d90 = roundMoney(buckets.d90 + c90);
    buckets.d90p = roundMoney(buckets.d90p + c90p);
    buckets.unclassified = roundMoney(buckets.unclassified + cUnclass);
    buckets.total = roundMoney(buckets.total + rawBal);
    const overdue = roundMoney(c60 + c90 + c90p);
    buckets.overdueTotal = roundMoney(buckets.overdueTotal + overdue);
    buckets.clients.push({ id: c.id, name: c.name, total: rawBal, overdue, maxAge, c30, c60, c90, c90p, cUnclass });
  });
  buckets.clients.sort((a, b) => b.overdue - a.overdue || b.total - a.total);
  return buckets;
}

function renderDebtAgingReport() {
  const box = $('debtAgingReportBox');
  if (!box) return;
  const ag = computeDebtAging();
  box.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
      <h3 class="text-sm font-bold text-ashour"><i class="fa-solid fa-hourglass-half text-amber-500"></i> تقرير الديون وأعمارها (30 / 60 / 90 يوم)</h3>
      <span class="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-lg">إجمالي الديون: ${fmtCur(ag.total)} • المتأخرة (+30 يوم): ${fmtCur(ag.overdueTotal)}</span>
    </div>
    <div class="grid grid-cols-2 md:grid-cols-5 gap-2 text-center text-xs font-bold num-tabular">
      <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2"><span class="block text-emerald-700">0–30 يوم</span><span class="text-sm text-emerald-900">${fmtCur(ag.d30)}</span></div>
      <div class="bg-amber-50 border border-amber-200 rounded-xl p-2"><span class="block text-amber-700">31–60 يوم</span><span class="text-sm text-amber-900">${fmtCur(ag.d60)}</span></div>
      <div class="bg-orange-50 border border-orange-200 rounded-xl p-2"><span class="block text-orange-700">61–90 يوم</span><span class="text-sm text-orange-900">${fmtCur(ag.d90)}</span></div>
      <div class="bg-rose-50 border border-rose-200 rounded-xl p-2"><span class="block text-rose-700">+90 يوم</span><span class="text-sm text-rose-900">${fmtCur(ag.d90p)}</span></div>
      <div class="bg-slate-100 border border-slate-300 rounded-xl p-2"><span class="block text-slate-700">غير مصنّف</span><span class="text-sm text-slate-900">${fmtCur(ag.unclassified)}</span></div>
    </div>
    ${ag.clients.length ? `<div class="overflow-x-auto max-h-64 overflow-y-auto border border-slate-200 rounded-xl"><table class="w-full text-right text-xs"><thead class="bg-slate-100 text-slate-700 font-bold"><tr><th class="p-2">الزبون</th><th class="p-2">إجمالي الدين</th><th class="p-2">المتأخر (+30 يوم)</th><th class="p-2">أقدم مستحق مؤرخ</th></tr></thead><tbody class="divide-y divide-slate-100">${ag.clients.slice(0, 20).map(cl => `<tr class="hover:bg-slate-50 cursor-pointer" onclick="openClientLedger('${esc(cl.id)}')"><td class="p-2 font-bold text-ashour underline">${esc(cl.name)}</td><td class="p-2 font-bold">${fmtCur(cl.total)}</td><td class="p-2 font-bold ${cl.overdue > 0 ? 'text-rose-600' : 'text-slate-400'}">${fmtCur(cl.overdue)}</td><td class="p-2 text-slate-500">${cl.maxAge} يوم</td></tr>`).join('')}</tbody></table></div>` : `<div class="text-center text-xs text-slate-400 py-2">لا توجد ديون مفتوحة حالياً</div>`}`;
}

// 3.10 تنبيهات الديون المتأخرة عند فتح التطبيق
let _overdueAlertShown = false;
function checkOverdueDebtsOnStartup() {
  if (_overdueAlertShown) return;
  _overdueAlertShown = true;
  const ag = computeDebtAging();
  const overdueClients = ag.clients.filter(c => c.overdue > 0);
  if (!overdueClients.length) return;
  setTimeout(() => {
    if (typeof Swal !== 'undefined') {
      Swal.fire({
        toast: true,
        position: 'bottom-end',
        icon: 'warning',
        title: `تنبيه: ${overdueClients.length} زبون لديهم ديون متأخرة (+30 يوم)`,
        text: `الإجمالي المتأخر: ${fmtCur(ag.overdueTotal)}`,
        showConfirmButton: true,
        confirmButtonText: 'تقرير الديون',
        timer: 7000
      }).then(res => {
        if (res.isConfirmed && typeof switchTab === 'function') switchTab('reports');
      });
    }
  }, 2200);
}
window.addEventListener('DOMContentLoaded', () => { setTimeout(checkOverdueDebtsOnStartup, 2500); });

function exportReportCSV() {
  const f = $('repFrom')?.value ? new Date($('repFrom').value + 'T00:00:00').getTime() : 0;
  const t = $('repTo')?.value ? new Date($('repTo').value + 'T23:59:59').getTime() : Infinity;
  const invs = state.invoices.filter(i => !i.isDeleted && i.status === 'active' && (i.ts || 0) >= f && (i.ts || 0) <= t);
  const dSales = (state.directSales || []).filter(s => s && !s.isDeleted && (s.ts || 0) >= f && (s.ts || 0) <= t);
  const escapeCSV = (v) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    if (/[",\r\n;]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  let csv = '\uFEFFtype,id,date,client,total,paid,returns,remaining,profit\n';
  invs.forEach(i => {
    csv += [
      escapeCSV('فاتورة'), escapeCSV(i.id), escapeCSV(i.date), escapeCSV(i.clientName),
      toNum(i.total), invoicePaidTotal(i), toNum(i.returnSettled), invOutstanding(i), toNum(i.profit)
    ].join(',') + '\n';
  });
  dSales.forEach(s => {
    csv += [
      escapeCSV('بيع مباشر'), escapeCSV(s.id), escapeCSV(s.date), escapeCSV(s.clientName),
      toNum(s.total), directSalePaidTotal(s), toNum(s.returnSettled), directSaleOutstanding(s), toNum(s.profit)
    ].join(',') + '\n';
  });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `sales_report_${dayKey(Date.now())}.csv`; a.click();
}
window.exportReportCSV = exportReportCSV;

/* ---------- إغلاق الصندوق اليومي ---------- */
function openExpenseModal() {
  if ($('expCurLabel')) $('expCurLabel').textContent = state.displayCurrency === 'USD' ? '$' : 'ل.س.ج';
  if ($('expAmount')) $('expAmount').value = '';
  if ($('expNotes')) $('expNotes').value = '';
  openModal('expenseModal');
}
window.openExpenseModal = openExpenseModal;

async function saveExpense() {
  const raw = toNum($('expAmount')?.value);
  const amount = state.displayCurrency === 'USD' ? usdToSyp(raw) : roundMoney(raw);
  if (!(amount > 0)) return warn('خطأ', 'أدخل مبلغ المصروف');
  const category = $('expCategory')?.value || 'مصاريف أخرى';
  const notes = ($('expNotes')?.value || '').trim();
  const now = Date.now();
  const expObj = { id: 'exp_' + now, ts: now, date: nowStr(), day: dayKey(now), type: 'expense', category, amount, notes, _isDirty: true, _localTs: now };
  if (!Array.isArray(state.dailyCloses)) state.dailyCloses = [];
  state.dailyCloses.push(expObj);
  logAudit('مصروف نقدي', `${category}: ${fmtCur(amount)}${notes ? ' — ' + notes : ''}`);
  const ok = await saveToStorage();
  if (!ok) { state.dailyCloses.pop(); return; }
  closeModal('expenseModal');
  renderReports();
  playSound('success');
  toast('تم تسجيل المصروف');
}
window.saveExpense = saveExpense;

async function deleteExpense(id) {
  const e = (state.dailyCloses || []).find(x => String(x.id) === String(id) && x.type === 'expense' && !x.isDeleted);
  if (!e) return;
  const r = await confirmArchive('حذف هذا المصروف؟');
  if (!r.isConfirmed) return;
  const result = await requestSecureArchive('dailyCloses', id, { auditType: 'أرشفة مصروف', auditDetails: `${e.title || e.description || 'مصروف'} — ${fmtCur(e.amount)}` });
  if (result && result.ok) { renderReports(); toast('تمت أرشفة المصروف'); }
}
window.deleteExpense = deleteExpense;

function isCashPaymentMethod(m) {
  const s = String(m || 'cash').trim().toLowerCase();
  if (!s) return true;
  if (/حوال|تحويل|transfer|بنك|bank|شام كاش|شيك|cheque|check|credit|آجل|دين/.test(s)) return false;
  return true;
}
window.isCashPaymentMethod = isCashPaymentMethod;

function getOpeningCashForDay(dayStr) {
  const list = (state.dailyCloses || []).filter(x => x && !x.isDeleted);
  const shiftToday = list.filter(x => x.type === 'shift_open' && x.day === dayStr).slice(-1)[0];
  if (shiftToday) return roundMoney(toNum(shiftToday.openingCash));
  const lastClose = list.filter(x => x.type === 'close' && x.day && x.day < dayStr).sort((a, b) => (a.ts || 0) - (b.ts || 0)).slice(-1)[0];
  if (lastClose && lastClose.actualCash != null) return roundMoney(toNum(lastClose.actualCash));
  return 0;
}

async function openCashShiftModal() {
  const today = dayKey(Date.now());
  const suggested = getOpeningCashForDay(today);
  const r = await Swal.fire({
    title: 'فتح الوردية / رصيد الدرج الافتتاحي',
    html: `<div class="text-right text-sm space-y-2"><p class="text-slate-600">أدخل النقد الفعلي المعدود داخل الدرج الآن لليوم (${today}):</p></div>`,
    input: 'number',
    inputValue: suggested,
    inputAttributes: { min: 0, step: 'any' },
    showCancelButton: true,
    confirmButtonText: 'تأكيد فتح الوردية',
    cancelButtonText: 'إلغاء',
    confirmButtonColor: '#0F5C4E'
  });
  if (!r.isConfirmed) return;
  const openingCash = Math.max(0, roundMoney(toNum(r.value)));
  const now = Date.now();
  const obj = { id: 'sh_' + now, ts: now, date: nowStr(), day: today, type: 'shift_open', openingCash, _isDirty: true, _localTs: now };
  if (!Array.isArray(state.dailyCloses)) state.dailyCloses = [];
  state.dailyCloses.push(obj);
  logAudit('فتح وردية صندوق', `${today} — رصيد افتتاحي: ${fmtCur(openingCash)}`);
  await saveToStorage();
  toast(`تم فتح الوردية برصيد ${fmtCur(openingCash)}`);
}
window.openCashShiftModal = openCashShiftModal;

function _calcDailyCloseData(dayStr) {
  const today = dayStr || dayKey(Date.now());
  const openingCash = getOpeningCashForDay(today);
  // استخدام تاريخ القبض الأصلي originalCashTs إن وُجد (حتى لا ينقل تعديل فاتورة قديمة كاش الأمس لليوم)
  const invs = state.invoices.filter(i => !i.isDeleted && i.status === 'active' && dayKey(i.originalCashTs || i.ts || 0) === today);
  const dSales = (state.directSales||[]).filter(s => s && !s.isDeleted && dayKey(s.ts||0) === today);
  const pays = state.payments.filter(p => !p.isDeleted && dayKey(p.ts||0) === today);
  const purToday = (state.purchases||[]).filter(p => !p.isDeleted && dayKey(p.ts||0) === today);
  const compPaysToday = (state.companyPayments||[]).filter(cp => !cp.isDeleted && dayKey(cp.ts||0) === today);
  const expToday = (state.dailyCloses||[]).filter(x => x && !x.isDeleted && x.type === 'expense' && dayKey(x.ts||0) === today);
  const cashRetToday = (state.returns||[]).filter(r => !r.isDeleted && r.refundType === 'cash' && dayKey(r.ts||0) === today);
  // Cash differences created by editing an invoice are booked on the edit day.
  // The original-day cash amount remains represented by cashPaidAtOriginal.
  const cashAdjustments = (state.invoices || [])
    .filter(i => i && !i.isDeleted && i.status === 'active')
    .flatMap(i => (Array.isArray(i.cashAdjustments) ? i.cashAdjustments : [])
      .filter(a => a && dayKey(a.ts || 0) === today)
      .map(a => toNum(a.amount)));
  const cashAdjustmentsIn = roundMoney(sumList(cashAdjustments.filter(a => a > 0), a => a));
  const cashAdjustmentsOut = roundMoney(sumList(cashAdjustments.filter(a => a < 0), a => Math.abs(a)));
  // Count only explicitly tagged new personal-debt settlements; never rewrite historical drawer closes.
  const personalDebtCashMoves = (state.personDebts || []).filter(d => d && !d.isDeleted).flatMap(d =>
    (Array.isArray(d.history) ? d.history : []).filter(h => h && h.cashMovement === true && h.kind === 'pay' && dayKey(h.ts || 0) === today)
      .map(h => ({ amount: toNum(h.amount), direction: h.cashDirection || (d.type === 'take' ? 'in' : 'out') }))
  );
  const personalDebtCashIn = roundMoney(sumList(personalDebtCashMoves.filter(h => h.direction === 'in'), h => h.amount));
  const personalDebtCashOut = roundMoney(sumList(personalDebtCashMoves.filter(h => h.direction === 'out'), h => h.amount));

  const cashPays = pays.filter(p => isCashPaymentMethod(p.method));
  const nonCashPaysArr = pays.filter(p => !isCashPaymentMethod(p.method));
  const cashCompPays = compPaysToday.filter(cp => isCashPaymentMethod(cp.method));
  const nonCashCompPaysArr = compPaysToday.filter(cp => !isCashPaymentMethod(cp.method));
  const cashInvs = invs.filter(i => isCashPaymentMethod(i.paymentMethod));
  const nonCashInvs = invs.filter(i => !isCashPaymentMethod(i.paymentMethod));

  const cashInSales = roundMoney(sumList(cashInvs, i => i.cashPaidAtOriginal != null ? i.cashPaidAtOriginal : i.paid) + sumList(dSales.filter(s => isCashPaymentMethod(s.paymentMethod)), s => s.paid));
  const nonCashSales = roundMoney(sumList(nonCashInvs, i => i.paid) + sumList(dSales.filter(s => !isCashPaymentMethod(s.paymentMethod)), s => s.paid));
  const cashInPays = roundMoney(sumList(cashPays, p => p.amount));
  const nonCashPays = roundMoney(sumList(nonCashPaysArr, p => p.amount));
  const cashIn = roundMoney(cashInSales + cashInPays + personalDebtCashIn + cashAdjustmentsIn);

  const cashOutPurchases = roundMoney(sumList(purToday.filter(p => isCashPaymentMethod(p.paymentMethod)), p => p.paid));
  const cashOutCompany = roundMoney(sumList(cashCompPays, cp => cp.amount));
  const nonCashCompany = roundMoney(sumList(nonCashCompPaysArr, cp => cp.amount));
  const cashOutExpenses = roundMoney(sumList(expToday, e => e.amount));
  const cashOutReturns = roundMoney(sumList(cashRetToday, r => r.cashOut != null ? toNum(r.cashOut) : Math.max(0, toNum(r.amount != null ? r.amount : r.total) - toNum(r.debtApplied))));
  const cashOut = roundMoney(cashOutPurchases + cashOutCompany + cashOutExpenses + cashOutReturns + personalDebtCashOut + cashAdjustmentsOut);

  const expectedCash = roundMoney(openingCash + cashIn - cashOut);
  return {
    today, openingCash, cashInSales, cashInPays, cashIn,
    cashOutPurchases, cashOutCompany, cashOutExpenses, cashOutReturns, cashOut,
    nonCashSales, nonCashPays, nonCashCompany, personalDebtCashIn, personalDebtCashOut,
    cashAdjustmentsIn, cashAdjustmentsOut, expectedCash
  };
}

function updateDailyCloseDiff() {
  const d = state._curDailyCloseData || _calcDailyCloseData();
  const actual = roundMoney(toNum($('dailyCloseActualCash')?.value));
  const diff = roundMoney(actual - d.expectedCash);
  const box = $('dailyCloseDiffBox'), val = $('dailyCloseDiffVal');
  if (!box || !val) return;
  if (Math.abs(diff) < 0.01) {
    val.textContent = 'مطابق ✓ (0)';
    box.className = 'rounded-xl p-2.5 flex justify-between items-center text-xs font-extrabold border bg-emerald-50 border-emerald-200 text-emerald-700';
  } else if (diff < 0) {
    val.textContent = `عجز ${fmtCur(Math.abs(diff))}`;
    box.className = 'rounded-xl p-2.5 flex justify-between items-center text-xs font-extrabold border bg-rose-50 border-rose-200 text-rose-700';
  } else {
    val.textContent = `زيادة +${fmtCur(diff)}`;
    box.className = 'rounded-xl p-2.5 flex justify-between items-center text-xs font-extrabold border bg-amber-50 border-amber-200 text-amber-800';
  }
}
window.updateDailyCloseDiff = updateDailyCloseDiff;

function openDailyCloseModal() {
  const d = _calcDailyCloseData();
  state._curDailyCloseData = d;
  $('dailyCloseDate').textContent = `تاريخ اليوم: ${d.today}`;
  $('dailyCloseSummary').innerHTML = `
    <div class="bg-indigo-50 border border-indigo-200 rounded-xl p-2 flex justify-between"><span>الرصيد الافتتاحي للدرج:</span><span class="text-indigo-800 font-extrabold">${fmtCur(d.openingCash || 0)}</span></div>
    <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2 flex justify-between"><span>النقد الداخل (مبيعات كاش فقط):</span><span class="text-emerald-800">${fmtCur(d.cashInSales)}</span></div>
    <div class="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2 flex justify-between"><span>تسديدات الزبائن:</span><span class="text-emerald-800">${fmtCur(d.cashInPays)}</span></div>
    ${d.cashAdjustmentsIn > 0 ? `<div class="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2 flex justify-between"><span>زيادة نقدية بسبب تعديل فاتورة سابقة:</span><span class="text-emerald-800">+${fmtCur(d.cashAdjustmentsIn)}</span></div>` : ''}
    ${d.personalDebtCashIn > 0 ? `<div class="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2 flex justify-between"><span>قبض ديون شخصية نقداً:</span><span class="text-emerald-800">${fmtCur(d.personalDebtCashIn)}</span></div>` : ''}
    <div class="bg-rose-50 border border-rose-200 rounded-xl p-2 flex justify-between"><span>المشتريات النقدية:</span><span class="text-rose-700">-${fmtCur(d.cashOutPurchases)}</span></div>
    <div class="bg-rose-50/70 border border-rose-200 rounded-xl p-2 flex justify-between"><span>تسديدات الشركات:</span><span class="text-rose-700">-${fmtCur(d.cashOutCompany)}</span></div>
    <div class="bg-rose-50/70 border border-rose-200 rounded-xl p-2 flex justify-between"><span>المصاريف النقدية:</span><span class="text-rose-700">-${fmtCur(d.cashOutExpenses)}</span></div>
    <div class="bg-amber-50 border border-amber-200 rounded-xl p-2 flex justify-between"><span>مرتجع كاش من الصندوق:</span><span class="text-amber-800">-${fmtCur(d.cashOutReturns)}</span></div>
    ${d.cashAdjustmentsOut > 0 ? `<div class="bg-rose-50/70 border border-rose-200 rounded-xl p-2 flex justify-between"><span>إخراج نقدي بسبب تعديل فاتورة سابقة:</span><span class="text-rose-700">-${fmtCur(d.cashAdjustmentsOut)}</span></div>` : ''}
    ${d.personalDebtCashOut > 0 ? `<div class="bg-rose-50/70 border border-rose-200 rounded-xl p-2 flex justify-between"><span>دفع ديون شخصية نقداً:</span><span class="text-rose-700">-${fmtCur(d.personalDebtCashOut)}</span></div>` : ''}
    ${(d.nonCashSales + d.nonCashPays + d.nonCashCompany) > 0 ? `<div class="bg-slate-50 border border-slate-200 rounded-xl p-2 text-[11px] text-slate-600 flex justify-between"><span>حركات غير نقدية (تحويل/شيك — خارج الدرج):</span><span>داخل ${fmtCur((d.nonCashSales||0)+(d.nonCashPays||0))} | خارج ${fmtCur(d.nonCashCompany||0)}</span></div>` : ''}
    <div class="bg-slate-100 border rounded-xl p-2.5 flex justify-between"><span>النقد المتوقع في الدرج الآن:</span><span class="text-ashour font-extrabold">${fmtCur(d.expectedCash)}</span></div>`;
  $('dailyCloseActualCash').value = roundMoney(d.expectedCash);
  $('dailyCloseNotes').value = '';
  updateDailyCloseDiff();
  openModal('dailyCloseModal');
}
window.openDailyCloseModal = openDailyCloseModal;

async function saveDailyClose() {
  const d = state._curDailyCloseData || _calcDailyCloseData();
  const actualCash = roundMoney(toNum($('dailyCloseActualCash').value));
  const diff = roundMoney(actualCash - d.expectedCash);
  const notes = $('dailyCloseNotes').value.trim();
  const closeObj = { id: 'dc_' + Date.now(), ts: Date.now(), date: nowStr(), day: d.today, type: 'close', frozen: true, openingCash: d.openingCash || 0, expectedCash: d.expectedCash, actualCash, diff, breakdown: { ...d }, notes, _isDirty: true, _localTs: Date.now() };
  state.dailyCloses.push(closeObj);
  logAudit('إغلاق صندوق', `${d.today} — متوقع: ${fmtCur(d.expectedCash)} • فعلي: ${fmtCur(actualCash)} • فرق: ${fmtCur(diff)}`);
  const ok = await saveToStorage();
  if (!ok) {
    const i = state.dailyCloses.indexOf(closeObj);
    if (i > -1) state.dailyCloses.splice(i, 1);
    return;
  }
  closeModal('dailyCloseModal'); playSound('success'); toast('تم حفظ إغلاق الصندوق');
}
window.saveDailyClose = saveDailyClose;

function printDailyCloseThermal() {
  const d = state._curDailyCloseData || _calcDailyCloseData();
  const actual = roundMoney(toNum($('dailyCloseActualCash')?.value));
  const diff = roundMoney(actual - d.expectedCash);
  const notes = ($('dailyCloseNotes')?.value || '').trim();
  showPaymentReceiptModal({
    kind: 'company',
    id: 'DC-' + d.today,
    date: nowStr(),
    partyName: 'تقرير إغلاق الصندوق',
    method: `مبيعات: ${fmtSypVal(d.cashInSales)} | زبائن: ${fmtSypVal(d.cashInPays)}`,
    prevBalance: d.cashIn,
    paidAmount: d.cashOut,
    remBalance: d.expectedCash,
    notes: `مشتريات: ${fmtSypVal(d.cashOutPurchases)} | شركات: ${fmtSypVal(d.cashOutCompany)} | مصاريف: ${fmtSypVal(d.cashOutExpenses)} | مرتجع كاش: ${fmtSypVal(d.cashOutReturns)} | فعلي: ${fmtSypVal(actual)} | فرق: ${fmtSypVal(diff)}${notes ? ' | ' + notes : ''}`
  });
  if ($('prTitle')) $('prTitle').textContent = `إغلاق الصندوق — ${d.today}`;
  if ($('prPartyLabel')) $('prPartyLabel').textContent = 'البيان:';
  if ($('prPrevBalance')?.previousElementSibling) $('prPrevBalance').previousElementSibling.textContent = 'إجمالي الداخل:';
  if ($('prPaidAmount')?.previousElementSibling) $('prPaidAmount').previousElementSibling.textContent = 'إجمالي الخارج:';
  if ($('prRemBalance')?.previousElementSibling) $('prRemBalance').previousElementSibling.textContent = 'المتوقع بالصندوق:';
  closeModal('dailyCloseModal');
}
window.printDailyCloseThermal = printDailyCloseThermal;

function viewLastDailyClose() {
  const closes = (state.dailyCloses || []).filter(x => x && !x.isDeleted && x.type !== 'expense');
  const last = closes.slice(-1)[0];
  if (!last) return warn('لا يوجد', 'لم يتم تسجيل إغلاق صندوق سابق', 'info');
  Swal.fire({ icon: 'info', title: `آخر إغلاق (${last.day})`, html: `<div class="text-right text-sm space-y-1"><div>التاريخ: <b>${esc(last.date)}</b></div>${last.expectedCash != null ? `<div>النقد المتوقع: <b>${fmtCur(last.expectedCash)}</b></div>` : ''}<div>النقد الفعلي: <b>${fmtCur(last.actualCash)}</b></div>${last.diff != null ? `<div>الفرق: <b>${fmtCur(last.diff)}</b></div>` : ''}<div>ملاحظات: <b>${esc(last.notes||'-')}</b></div></div>`, confirmButtonColor: '#0F5C4E' });
}
window.viewLastDailyClose = viewLastDailyClose;

/* ---------- الإعدادات والتخزين ---------- */
function loadStoreInfoToSettings() {
  const deviceSel = $('settingsDeviceCodeSelect');
  if (deviceSel) {
    const code = getDeviceCode();
    if (!Array.from(deviceSel.options).some(o => o.value === code)) {
      const opt = document.createElement('option');
      opt.value = code; opt.textContent = code;
      deviceSel.appendChild(opt);
    }
    deviceSel.value = code;
  }
  const info = state.storeInfo || {};
  if ($('setStoreName')) $('setStoreName').value = info.name || '';
  if ($('setStorePhone')) $('setStorePhone').value = info.phone || '';
  if ($('setStoreAddress')) $('setStoreAddress').value = info.address || '';
  if ($('setTaxNumber')) $('setTaxNumber').value = info.taxNumber || '';
  if ($('setBranchNumber')) $('setBranchNumber').value = info.branchNumber || '';
  if ($('setShowTaxInInvoice')) $('setShowTaxInInvoice').checked = !!info.showTaxInInvoice;
  if ($('setExchangeRate')) $('setExchangeRate').value = getRate();
  if ($('setPrinterWidth')) $('setPrinterWidth').value = String(state.printerWidth || 80);
}
async function saveStoreSettings() {
  state.storeInfo = {
    ...(state.storeInfo || {}),
    name: ($('setStoreName')?.value || '').trim() || 'مركز عاشور',
    phone: ($('setStorePhone')?.value || '').trim(),
    address: ($('setStoreAddress')?.value || '').trim()
  };
  if ($('headerStoreName')) $('headerStoreName').textContent = state.storeInfo.name;
  logAudit('تحديث بيانات المتجر', state.storeInfo.name);
  await saveToStorage(); toast('تم حفظ البيانات');
}
async function saveTaxSettings() {
  state.storeInfo = {
    ...(state.storeInfo || {}),
    taxNumber: ($('setTaxNumber')?.value || '').trim(),
    branchNumber: ($('setBranchNumber')?.value || '').trim(),
    showTaxInInvoice: !!$('setShowTaxInInvoice')?.checked
  };
  logAudit('تحديث إعدادات الضريبة', state.storeInfo.showTaxInInvoice ? 'ظاهرة' : 'مخفية');
  await saveToStorage(); toast('تم حفظ إعدادات الضريبة');
}
async function saveExchangeRateSetting() {
  const r = toNum($('setExchangeRate')?.value);
  if (!(r > 0)) return warn('خطأ', 'أدخل سعر صرف صحيحاً');
  state.exchangeRate = r;
  logAudit('تحديث سعر الصرف', `1$ = ${fmt(r)} ل.س.ج`);
  await saveToStorage(); renderAll(); toast('تم حفظ سعر الصرف');
}
async function changePinCode() {
  const oldPin = ($('oldPinInput')?.value || '').trim();
  const newPin = ($('newPinInput')?.value || '').trim();
  if (!/^\d{4}$/.test(newPin)) return warn('رمز غير صالح', 'يجب أن يتكون رمز PIN من 4 أرقام');
  try {
    if (state.pinHash && state.pinSalt) {
      if (!oldPin) return warn('أدخل الرمز الحالي', 'يرجى إدخال رمز PIN الحالي لتغييره.');
      const checkHash = await hashPin(oldPin, state.pinSalt);
      if (checkHash !== state.pinHash) return warn('خطأ', 'رمز PIN الحالي غير صحيح.', 'error');
    }
    state.pinSalt = generateSalt();
    state.pinHash = await hashPin(newPin, state.pinSalt);
    state.pinLength = 4; state.pinChangedByUser = true;
    state.pinAttempts = 0; state.pinLockUntil = 0;
    await saveToStorage({ touchTime: false });
    if ($('oldPinInput')) $('oldPinInput').value = '';
    if ($('newPinInput')) $('newPinInput').value = '';
    if ($('pinOverlay')) $('pinOverlay').classList.add('hidden');
    resetAutoLock();
    playSound('success'); toast('تم تغيير رمز الحماية محلياً بنجاح');
  } catch (e) {
    console.error('changePinCode', e);
    warn('تعذر تغيير الرمز', (e && e.message) || 'تعذر حفظ رمز الحماية.', 'error');
  }
}

window.saveStoreSettings = saveStoreSettings;
window.saveTaxSettings = saveTaxSettings;
window.saveExchangeRateSetting = saveExchangeRateSetting;
window.changePinCode = changePinCode;

async function refreshStorageStatus() {
  const el = $('storageStatus'); if (!el || !window.AshourDB) return;
  const st = await AshourDB.getStatus();
  if (!st || !st.ok) { el.innerHTML = `<div class="text-rose-600">تعذر قراءة حالة التخزين</div>`; return; }
  const est = st.estimate;
  const bar = est ? `<div class="w-full bg-slate-200 rounded-full h-2.5 mt-2"><div class="bg-emerald-600 h-2.5 rounded-full" style="width:${Math.min(100, est.percent || 0)}%"></div></div>
    <div class="flex justify-between"><span>المستخدم:</span><span>${(est.usage / (1024 * 1024)).toFixed(2)} MB من ${(est.quota / (1024 * 1024)).toFixed(2)} MB (${est.percent}%)</span></div>` : '';
  el.innerHTML = `
    <div class="flex justify-between"><span>التخزين الأساسي:</span><span class="text-ashour">${esc(st.mode || 'IndexedDB')}</span></div>
    ${bar}
    <div class="flex justify-between"><span>حجم localStorage:</span><span>${((st.localStorageSize || 0) / 1024).toFixed(2)} KB</span></div>
    <div class="flex justify-between"><span>المنتجات:</span><span>${fmt(state.products.length)}</span></div>
    <div class="flex justify-between"><span>الفواتير:</span><span>${fmt(state.invoices.length)}</span></div>
    <div class="flex justify-between"><span>آخر تحديث:</span><span class="text-xs text-slate-500">${state.lastUpdated ? new Date(state.lastUpdated).toLocaleString('ar-SY') : '-'}</span></div>`;
}
async function testStorageCapacity() {
  if (!window.AshourDB || typeof AshourDB.testCapacity !== 'function') {
    return Swal.fire('خطأ', 'دالة فحص الذاكرة غير متوفرة في db.js', 'error');
  }
  Swal.fire({ title: 'جاري فحص الذاكرة...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    const res = await AshourDB.testCapacity();
    Swal.fire({
      title: 'نتيجة الفحص',
      html: `
        <div class="text-right">
          <p><b>المساحة المطلوبة:</b> ${res.sizeKB} كيلوبايت</p>
          <p><b>الوقت المستغرق:</b> ${res.ms} مللي ثانية</p>
          <p><b>النتيجة:</b> <span class="${res.ok ? 'text-emerald-600' : 'text-rose-600'} font-bold">${res.ok ? 'نجح' : 'فشل'}</span></p>
          ${res.error ? '<p class="text-rose-600 text-sm">' + esc(res.error) + '</p>' : ''}
        </div>
      `,
      icon: res.ok ? 'success' : 'error'
    });
  } catch (e) {
    Swal.fire('خطأ', 'حدث خطأ أثناء الفحص: ' + (e && e.message ? e.message : e), 'error');
  }
}
window.testStorage = testStorageCapacity;
window.refreshStorageStatus = refreshStorageStatus;
window.testStorageCapacity = testStorageCapacity;

/* ---------- النسخ الاحتياطي وتصفير السجلات ---------- */
function exportDataBackup() {
  const safeState = JSON.parse(JSON.stringify(state));
  if (safeState.settings) {
    delete safeState.settings.pinHash;
    delete safeState.settings.pinSalt;
  }
  delete safeState.pinHash;
  delete safeState.pinSalt;
  const dataStr = JSON.stringify(safeState, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ashour_backup_${dayKey(Date.now())}.json`;
  a.click();
  logAudit('تصدير نسخة احتياطية', 'تم تنزيل ملف النسخة الاحتياطية');
  toast('تم تصدير النسخة الاحتياطية');
}
function triggerImportBackup() { const i = $('importBackupFile'); if (!i) return; i.value = ''; i.click(); }
function importDataBackup(ev) {
  const file = ev.target.files?.[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = async function(e) {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.products)) return warn('ملف غير صالح', 'تأكد من اختيار ملف نسخة احتياطية صحيح', 'error');
      const r = await Swal.fire({
        title: 'استعادة نسخة احتياطية',
        html: 'اختر طريقة الاستعادة:<br><small><b>الدمج الآمن</b> يضيف البيانات غير الموجودة دون مسح مبيعات الأجهزة الأخرى.</small>',
        icon: 'warning', showDenyButton: true, showCancelButton: true,
        confirmButtonColor: '#0F5C4E', denyButtonColor: '#d33', cancelButtonColor: '#64748b',
        confirmButtonText: 'دمج آمن (موصى به)', denyButtonText: 'استبدال كامل', cancelButtonText: 'إلغاء'
      });
      if (!r.isConfirmed && !r.isDenied) return;
      const isFullReplace = !!r.isDenied;
      Swal.fire({ title: 'جاري الاستعادة...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });

      const prevPinHash = state.pinHash, prevPinSalt = state.pinSalt, prevPinLen = state.pinLength, prevPinChanged = state.pinChangedByUser;
      const prevEpoch = Number(state.cloudEpoch) || 0;
      if (!isFullReplace && window.FireSync && typeof window.FireSync._mergeById === 'function') {
        CLOUD_SYNC_KEYS.forEach(k => {
          if (Array.isArray(parsed[k])) state[k] = window.FireSync._mergeById(state[k] || [], parsed[k], k);
        });
      } else {
        state = deepMerge(defaultState(), parsed);
        state.cloudEpoch = prevEpoch + 1;
        state.tombstones = [];
      }
      if (prevPinHash) {
        state.pinHash = prevPinHash; state.pinSalt = prevPinSalt;
        state.pinLength = prevPinLen; state.pinChangedByUser = prevPinChanged;
      }
      ['products','clients','invoices','payments','returns','purchases','companyPayments','orders','personDebts','companies','directSales','noInvoiceItems','heldInvoices','refunds','dailyCloses','tombstones'].forEach(k => { if (!Array.isArray(state[k])) state[k] = []; });
      if (!state.clients.some(c => String(c.id) === 'c1')) {
        state.clients.unshift({ id: 'c1', name: 'زبون نقدي مباشر', type: 'retail', phone: '-', address: '-', openingDebt: 0, customPrices: {}, creditLimit: 0 });
      }
      // تعليم كل السجلات المستعادة ليتم رفعها للسحابة وتحديث كل الأجهزة
      const now = Date.now();
      CLOUD_SYNC_KEYS.forEach(k => (state[k] || []).forEach(it => { if (it && typeof it === 'object') { it._isDirty = true; it._localTs = now; } }));
      state.lastUpdated = now;

      const ok = await saveToStorage();
      if (!ok) return;
      try {
        if (!window.FireSync || !window.FireSync.currentUser) {
          await Swal.fire('تم الحفظ محلياً فقط', 'لم يتم تسجيل الدخول إلى المزامنة السحابية؛ بقيت النسخة على هذا الجهاز فقط. لا تعتمد على الأجهزة الأخرى قبل إتمام المزامنة.', 'warning');
          return;
        }
        let cloudResult = false;
        if (isFullReplace && typeof window.FireSync.pushFullReplace === 'function') {
          cloudResult = await window.FireSync.pushFullReplace(state);
        } else if (typeof window.FireSync.saveToCloud === 'function') {
          cloudResult = await window.FireSync.saveToCloud(state);
        }
        if (cloudResult === false || (cloudResult && cloudResult.ok === false)) {
          await Swal.fire('الاستعادة محلية فقط', 'تم حفظ البيانات على هذا الجهاز، لكن لم يؤكد الخادم اكتمال المزامنة. لا تستخدم الأجهزة الأخرى حتى تنجح المزامنة. أعد المحاولة بعد التحقق من الاتصال.', 'warning');
          return;
        }
      } catch (cloudErr) {
        await Swal.fire('تعذرت المزامنة السحابية', 'تم حفظ النسخة على هذا الجهاز، لكن رفعها إلى السحابة فشل: ' + esc(cloudErr && cloudErr.message ? cloudErr.message : cloudErr), 'error');
        return;
      }
      Swal.fire('تمت الاستعادة', 'تم حفظ البيانات محلياً وتأكيد رفعها إلى السحابة.', 'success').then(() => location.reload());
    } catch (err) { warn('خطأ في القراءة', err.message, 'error'); }
  };
  reader.readAsText(file);
}

window.exportDataBackup = exportDataBackup;
window.triggerImportBackup = triggerImportBackup;
window.importDataBackup = importDataBackup;

/* ---------- تحديث الواجهة والبدء ---------- */
function renderAll() {
  if (typeof invalidateSearchIndex === 'function') invalidateSearchIndex();
  if ($('headerStoreName')) $('headerStoreName').textContent = state.storeInfo?.name || 'مركز عاشور';
  const curLabel = state.displayCurrency === 'USD' ? 'USD' : 'ل.س.ج';
  if ($('currencyToggleBtn')) $('currencyToggleBtn').textContent = curLabel;
  if ($('currencyToggleBtnDesktop')) $('currencyToggleBtnDesktop').textContent = curLabel;
  updateOrdersBadge();
  updateHeldInvoicesBadge();
  populatePosClients();
  updatePosPriceUI();
  renderPosProducts();
  renderCart();
  renderOrders();
  renderInvoicesTable();
  renderPurchases();
  renderProductsTable();
  renderClientsGrid();
  renderCompaniesGrid();
  renderPersonDebts();
  renderReports();
}
window.renderAll = renderAll;


function toggleMobileCart(force) {
  const cart = document.querySelector('.pos-v2-cart');
  if (!cart) return;
  if (!window.matchMedia('(max-width: 1024px)').matches) return;
  const wasOpen = cart.classList.contains('mobile-cart-open');
  const open = force === true ? true : force === false ? false : !wasOpen;
  const layout = cart.closest('.pos-v2-layout');
  if (layout) layout.classList.toggle('pos-mobile-split', open);
  cart.classList.toggle('mobile-cart-open', open);
  if (open && !wasOpen && typeof pushNavStep === 'function') pushNavStep('mobileCart');
  let backdrop = document.getElementById('mobileCartBackdrop');
  if (open) {
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'mobileCartBackdrop';
      backdrop.onclick = () => toggleMobileCart(false);
      document.body.appendChild(backdrop);
    }
  } else if (backdrop) {
    backdrop.remove();
  }
}
window.toggleMobileCart = toggleMobileCart;

function cleanOldDeletedItems() {
  // معطّل: الفواتير المؤرشفة تبقى محفوظة في الأرشيف والسحابة ولا تُحذف تلقائياً
  return;
}
window.cleanOldDeletedItems = cleanOldDeletedItems;

let _recentlyPrinted = new Set();
window._recentlyPrinted = window._recentlyPrinted || _recentlyPrinted;

function printInvoiceByRemoteJob(invoiceData, onSuccess, onFail) {
  if (!invoiceData || !invoiceData.id) return;

  if (invoiceData.isAshourDocument && window.AshourPrinter) {
    logPrintJob(invoiceData, 'in', 'printing');
    window.AshourPrinter.printOnLaptop(
      invoiceData.printDocumentType,
      invoiceData.printDocumentData || {},
      () => {
        setPrintJobStatus(invoiceData.id, 'in', 'dialog_closed');
        if (typeof onSuccess === 'function') onSuccess();
      },
      () => {
        setPrintJobStatus(invoiceData.id, 'in', 'failed');
        if (typeof onFail === 'function') onFail();
      }
    );
    return;
  }

  // دعم طباعة وصولات التسديد (شركات وزبائن) القادمة من الهاتف على طابعة الابتوب بدون إضافتها لقائمة فواتير المبيعات
  if (invoiceData.isPaymentReceipt && invoiceData.paymentReceiptData) {
    try {
      logPrintJob(invoiceData, 'in', 'printing');
      showPaymentReceiptModal(invoiceData.paymentReceiptData);
      let triesPr = 0;
      const runPr = () => {
        if (_isPrinting && triesPr < 8) { triesPr += 1; setTimeout(runPr, 200); return; }
        printPaymentReceiptThermal(true, () => {
          setPrintJobStatus(invoiceData.id, 'in', 'dialog_closed');
          if (typeof onSuccess === 'function') onSuccess();
        }, () => {
          setPrintJobStatus(invoiceData.id, 'in', 'failed');
          if (typeof onFail === 'function') onFail();
        });
      };
      setTimeout(runPr, 250);
    } catch (e) {
      if (typeof onFail === 'function') onFail(e);
    }
    return;
  }



  if (!state.invoices.find(i => String(i.id) === String(invoiceData.id))) {
    state.invoices.push(invoiceData);
    if (window.AshourDB) window.AshourDB.save(state);
    if (typeof renderInvoicesTable === 'function') renderInvoicesTable();
  }

  // تسجيل الطلب الوارد في أيقونة الطباعة
  logPrintJob(invoiceData, 'in', 'printing');

  // نسخة واحدة فقط. إذا كانت طباعة أخرى جارية ننتظرها ثم نطبع هذه الفاتورة مرة واحدة.
  let tries = 0;
  const runPrint = () => {
    if (_isPrinting && tries < 8) {
      tries += 1;
      setTimeout(runPrint, 200);
      return;
    }
    if (_isPrinting) {
      setPrintJobStatus(invoiceData.id, 'in', 'failed');
      if (typeof onFail === 'function') onFail();
      return;
    }
    _isPrinting = true;
    if (typeof showReceiptModal === 'function') showReceiptModal(invoiceData);
    let finished = false;
    let fallbackTimer = null;
    const finish = (ok) => {
      if (finished) return;
      finished = true;
      window.removeEventListener('afterprint', afterPrint);
      clearTimeout(fallbackTimer);
      _isPrinting = false;
      if (ok) {
        setPrintJobStatus(invoiceData.id, 'in', 'dialog_closed');
        if (typeof onSuccess === 'function') onSuccess();
      } else {
        setPrintJobStatus(invoiceData.id, 'in', 'failed');
        if (typeof onFail === 'function') onFail();
      }
    };
    const afterPrint = () => finish(true);
    window.addEventListener('afterprint', afterPrint, { once: true });
    setTimeout(() => {
      try {
        window.print();
        // لا نعتبر استدعاء window.print نجاحاً؛ ننتظر إغلاق نافذة الطباعة فعلياً.
        fallbackTimer = setTimeout(() => finish(false), 180000);
      } catch (_) {
        finish(false);
      }
    }, 120);
  };
  runPrint();
}
window.printInvoiceByRemoteJob = printInvoiceByRemoteJob;

document.addEventListener('DOMContentLoaded', async () => {
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().then((granted) => {
      console.log(granted ? 'تم منح التخزين الدائم' : 'لم يتم منح التخزين الدائم');
    });
  }
  await loadFromStorage();
  if (window.AshourDB && typeof AshourDB.loadCart === 'function') {
    try {
      const savedCart = await AshourDB.loadCart();
      if (savedCart && savedCart.updatedAt && savedCart.updatedAt >= (state.lastUpdated || 0)) {
        if (Array.isArray(savedCart.cart)) state.cart = savedCart.cart;
        if (savedCart.posPriceOverride !== undefined) state.posPriceOverride = savedCart.posPriceOverride;
        if (savedCart.editingInvoiceId !== undefined) state.editingInvoiceId = savedCart.editingInvoiceId;
        if (savedCart.loadedOrderId !== undefined) state.loadedOrderId = savedCart.loadedOrderId;
        if (savedCart.clientId && $('posClientSelect')) $('posClientSelect').value = savedCart.clientId;
        if (savedCart.discount !== undefined && $('posDiscount')) $('posDiscount').value = savedCart.discount;
        if (savedCart.paid !== undefined && $('posPaidAmount')) $('posPaidAmount').value = savedCart.paid;
      }
    } catch (_) {}
  }
  cleanOldDeletedItems();
  refreshCategoryWidgets();
  renderAll();
  updatePinDots();
  if (window.FireSync && typeof window.FireSync.init === 'function') {
    window.FireSync.init();
  }
  ensurePrintQueueButtons();
  updatePrintQueueBadge();
  flushLocalPrintQueue();
});
/* ================= أدوات الصيانة والتنظيف ================= */
const DEDUPE_KEYS = ['invoices', 'payments', 'returns', 'purchases',  'orders', 'personDebts', 'companyPayments', 'clients', 'products', 'companies'];
function _dedupeById(arr) {
  const out = [], pos = new Map(), dirty = new Set();
  const ts = (x) => Math.max(Number(x._localTs) || 0, Number(x.deletedAt) || 0, Number(x.ts) || 0);
  (arr || []).forEach((it) => {
    if (!it || it.id == null) { out.push(it); return; }
    const k = String(it.id);
    if (pos.has(k)) { const i = pos.get(k); if (ts(it) > ts(out[i])) out[i] = it; dirty.add(k); }
    else { pos.set(k, out.length); out.push(it); }
  });
  return { out, removed: (arr || []).length - out.length, dirty };
}
async function cleanDuplicateInvoicesUI() {
  const total = DEDUPE_KEYS.reduce((n, k) => n + _dedupeById(state[k]).removed, 0);
  if (!total) return Swal.fire('لا يوجد مكرر', 'لم يُعثر على سجلات مكررة بنفس الرقم.', 'success');
  const c = await Swal.fire({ icon: 'warning', title: 'حذف المكرر', html: `وُجد <b>${total}</b> سجل مكرر بنفس الرقم.<br><small>تُبقى النسخة الأحدث من كل سجل.</small>`, showCancelButton: true, confirmButtonText: 'نعم، احذف', cancelButtonText: 'إلغاء', confirmButtonColor: '#d97706' });
  if (!c.isConfirmed) return;
  DEDUPE_KEYS.forEach((k) => {
    const r = _dedupeById(state[k]);
    if (!r.removed) return;
    r.out.forEach((it) => { if (it && it.id != null && r.dirty.has(String(it.id))) { it._isDirty = true; it._localTs = Date.now(); } });
    state[k] = r.out;
  });
  logAudit('حذف المكرر', `${total} سجل`);
  if (await saveToStorage()) { renderAll(); playSound('success'); toast(`تم حذف ${total} سجل مكرر`); }
}
function _pendingUploads() {
  if (window.FireSync && typeof FireSync._pendingUploadCount === 'function') return FireSync._pendingUploadCount();
  return CLOUD_SYNC_KEYS.reduce((n, k) => n + (state[k] || []).filter((it) => it && it._isDirty).length, 0);
}
async function cancelUploadQueueUI() {
  const n = _pendingUploads();
  if (!n) return Swal.fire('لا يوجد طابور', 'لا توجد تغييرات معلّقة للرفع.', 'info');
  const r = await Swal.fire({
    icon: 'warning', title: 'طابور الرفع المعلّق',
    html: `يوجد <b>${n}</b> سجل لم يُرفع للسحابة.<br><small style="color:#e11d48;font-weight:700">الإلغاء يُبقي هذه التغييرات على هذا الجهاز فقط ولن تصل للأجهزة الأخرى.</small>`,
    showCancelButton: true, showDenyButton: true,
    confirmButtonText: 'إلغاء الطابور', denyButtonText: 'أعد المحاولة الآن', cancelButtonText: 'رجوع',
    confirmButtonColor: '#d33', denyButtonColor: '#0F5C4E'
  });
  if (r.isDenied) {
    if (window.FireSync && FireSync.currentUser) { await FireSync.saveToCloud(state); toast('تمت محاولة الرفع', 'info'); }
    else warn('غير مسجّل', 'سجّل الدخول من الإعدادات لرفع البيانات.', 'info');
    return;
  }
  if (!r.isConfirmed) return;
  const now = Date.now();
  CLOUD_SYNC_KEYS.forEach((k) => (state[k] || []).forEach((it) => {
    if (!it || !it._isDirty) return;
    delete it._isDirty; delete it._cloudFail;
    it._mirroredAt = Math.max(now, Number(it._localTs) || 0, Number(it.ts) || 0, Number(it.deletedAt) || 0);
  }));
  captureCloudFingerprint();
  if (window.FireSync) {
    FireSync._pendingSave = null; FireSync._hasPendingUpload = false;
    clearTimeout(FireSync._retryTimer); FireSync._retryDelay = 4000; FireSync._lastError = '';
    FireSync._updateLoginUI(FireSync.currentUser);
  }
  logAudit('إلغاء طابور الرفع', `${n} سجل`);
  await AshourDB.save(state);
  toast('تم إلغاء طابور الرفع', 'info');
}
async function cleanAuditLogUI() {
  const c = await Swal.fire({ icon: 'warning', title: 'مسح سجل التدقيق', text: 'يُمسح السجل من هذا الجهاز فقط. لا يُرفع ولا يُقرأ من السحابة.', showCancelButton: true, confirmButtonText: 'نعم، امسح', cancelButtonText: 'إلغاء', confirmButtonColor: '#d33' });
  if (!c.isConfirmed) return;
  state.auditLog = [];
  logAudit('مسح سجل التدقيق', 'تم مسح السجل السابق على هذا الجهاز');
  await saveToStorage({ touchTime: false });
  renderReports();
  Swal.fire('تم', 'تم مسح سجل التدقيق من هذا الجهاز.', 'success');
}
async function openPrintQueueModal() {
  const list = $('printQueueList'); if (!list) return;
  openModal('printQueueModal');
  const user = window.FireSync && FireSync.currentUser;
  if (!user || !window.firebaseDB) { list.innerHTML = '<div class="text-center text-rose-500 font-bold p-4">سجّل الدخول بحساب Google من الإعدادات أولاً.</div>'; return; }
  if (!navigator.onLine) { list.innerHTML = '<div class="text-center text-amber-600 font-bold p-4">لا يوجد اتصال بالإنترنت.</div>'; return; }
  list.innerHTML = '<div class="text-center text-slate-500 py-4"><i class="fa-solid fa-spinner fa-spin text-2xl"></i></div>';
  try {
    const snap = await window.firebaseDB.collection('users').doc(user.uid).collection('print_queue').orderBy('createdAt', 'desc').limit(50).get();
    if (snap.empty) { list.innerHTML = '<div class="text-center text-slate-500 p-4">لا يوجد سجل طباعة.</div>'; return; }
    list.innerHTML = snap.docs.map((d) => {
      const x = d.data() || {}, pending = x.status === 'pending';
      const when = x.createdAt ? new Date(x.createdAt).toLocaleString('ar-EG') : '';
      return `<div class="flex items-center justify-between gap-2 p-3 rounded-xl border ${pending ? 'bg-amber-50 border-amber-200' : 'bg-emerald-50 border-emerald-200'}">
        <div class="min-w-0">
          <div class="font-bold text-sm ${pending ? 'text-amber-800' : 'text-emerald-800'}"><i class="fa-solid ${pending ? 'fa-clock' : 'fa-circle-check'}"></i> ${pending ? 'معلّقة' : 'تمت الطباعة'}</div>
          <div class="text-xs text-slate-500 mt-1">فاتورة: <b>${esc((x.invoiceData && x.invoiceData.id) || d.id)}</b></div>
          <div class="text-[10px] text-slate-400">${esc(when)}</div>
        </div>
        ${pending ? `<button type="button" onclick="deletePrintJob('${esc(d.id)}')" class="bg-rose-100 text-rose-600 px-3 py-1.5 rounded-lg text-xs font-bold"><i class="fa-solid fa-trash"></i> إلغاء</button>` : ''}
      </div>`;
    }).join('');
  } catch (e) { list.innerHTML = `<div class="text-center text-rose-500 p-4">خطأ: ${esc((e && e.message) || e)}</div>`; }
}
async function deletePrintJob(docId) {
  const r = await Swal.fire({ icon: 'question', title: 'إلغاء أمر الطباعة؟', showCancelButton: true, confirmButtonText: 'نعم', cancelButtonText: 'رجوع', confirmButtonColor: '#d33' });
  if (!r.isConfirmed) return;
  try {
    await window.firebaseDB.collection('users').doc(FireSync.currentUser.uid).collection('print_queue').doc(docId).delete();
    toast('تم إلغاء الأمر');
    openPrintQueueModal();
  } catch (e) { warn('خطأ', (e && e.message) || String(e), 'error'); }
}


// ==================== تصفير عدادات التقارير (آمن — لا يحذف الديون أو الفواتير) ====================
async function resetReportsCounters() {
  const r = await Swal.fire({
    icon: 'warning',
    title: 'تصفير الأرباح وإجمالي المبيعات؟',
    html: `<div class="text-right text-sm leading-relaxed">
      سيتم تصفير عرض: <b>إجمالي المبيعات، إجمالي الربح، صافي الربح، والمدفوع للشركات</b> بدءاً من الآن.<br>
      <span class="text-emerald-700 font-bold">✓ لن تُحذف أي فاتورة أو دفعة أو دين زبون أو دين شركة</span> (يمكنك دائماً إلغاء التصفير وعرض السجل الكامل).
    </div>`,
    input: 'text',
    inputPlaceholder: 'اكتب كلمة «تصفير» للتأكيد',
    inputAttributes: { autocomplete: 'off', autocapitalize: 'off' },
    showCancelButton: true,
    confirmButtonText: 'نعم، صفّر العدادات',
    cancelButtonText: 'إلغاء',
    confirmButtonColor: '#d97706',
    preConfirm: (v) => {
      if (String(v || '').trim() !== 'تصفير') {
        Swal.showValidationMessage('اكتب كلمة «تصفير» بالحرف للتأكيد');
        return false;
      }
      return true;
    }
  });
  if (!r.isConfirmed) return;
  if (!state.settings) state.settings = {};
  state.settings.reportsResetTs = Date.now();
  logAudit('تصفير عدادات التقارير', 'تم تصفير عرض الأرباح والمبيعات والمدفوع للشركات (البيانات الأصلية محفوظة)');
  await saveToStorage();
  renderReports();
  playSound('success');
  toast('تم تصفير عدادات الأرباح والمبيعات والمدفوع للشركات');
}
window.resetReportsCounters = resetReportsCounters;

async function undoResetReportsCounters() {
  if (!state.settings) return;
  delete state.settings.reportsResetTs;
  logAudit('إلغاء تصفير التقارير', 'إعادة عرض جميع المبيعات والأرباح والمدفوع للشركات');
  await saveToStorage();
  renderReports();
  toast('تمت إعادة عرض كامل السجل');
}
window.undoResetReportsCounters = undoResetReportsCounters;


/* =========================================================================
   v207 — الميزات الجديدة:
   1) سلة المرتجعات الشاملة لصفحة الزبون (تجميع حسب الفاتورة + طباعة/حذف الدفعات)
   2) دمج سلة الكاشير في آخر فاتورة نشطة للزبون (mergeCartIntoLastInvoice)
   3) زر مرتجع مباشر من سلة الكاشير (returnCartFromPOS)
   4) نافذة التسديد السريع (ربع / نصف / كامل الدين)
   ========================================================================= */

window._clientReturnCart = window._clientReturnCart || {};
window._clientReturnCartClientId = window._clientReturnCartClientId || null;

function _getReturnCartQty(rowKey) {
  return toNum((window._clientReturnCart || {})[rowKey] || 0);
}

function updateClientReturnCartSummary(clientId) {
  const bar = $('clientReturnCartStickyBar');
  if (!bar) return;
  const rows = typeof getClientReturnableRows === 'function' ? getClientReturnableRows(clientId) : [];
  let total = 0, qtySum = 0, count = 0;
  rows.forEach(r => {
    const _rk = r.key || `${r.invoiceId}::${r.productId}::${r.unitPrice}::${r.itemIndex || 0}`;
    const q = Math.min(toNum(r.availQty != null ? r.availQty : r.availableQty), Math.max(0, _getReturnCartQty(_rk)));
    if (q > 0) {
      const ratio = r.grossTotal > 0 ? (r.netTotal / r.grossTotal) : 1;
      total = roundMoney(total + roundMoney(calcLineTotal(r.unitPrice, q) * ratio));
      qtySum = roundMoney(qtySum + q);
      count++;
    }
  });
  const curBal = getClientRawBalance(clientId);
  const afterBal = roundMoney(curBal - total);
  const totalEl = $('retCartTotalVal');
  const countEl = $('retCartCountVal');
  const curEl = $('retCartCurBalVal');
  const afterEl = $('retCartAfterBalVal');
  const btn = $('retCartSubmitBtn');
  if (totalEl) totalEl.textContent = fmtCur(total);
  if (countEl) countEl.textContent = `${count} صنف (${fmt(qtySum)})`;
  if (curEl) curEl.textContent = fmtCur(curBal);
  if (afterEl) afterEl.textContent = fmtCur(afterBal);
  if (btn) btn.disabled = !(total > 0);
}
window.updateClientReturnCartSummary = updateClientReturnCartSummary;

function setClientReturnCartQty(rowKey, maxQty, newVal, clientId) {
  const v = Math.min(Math.max(0, roundMoney(toNum(newVal))), Math.max(0, toNum(maxQty)));
  if (v > 0) window._clientReturnCart[rowKey] = v;
  else delete window._clientReturnCart[rowKey];
  const inp = document.querySelector(`[data-retcart-input="${CSS.escape(rowKey)}"]`);
  if (inp && Number(inp.value) !== v) inp.value = v > 0 ? String(v) : '0';
  updateClientReturnCartSummary(clientId);
}
window.setClientReturnCartQty = setClientReturnCartQty;

function stepClientReturnCartQty(rowKey, maxQty, delta, clientId) {
  const cur = _getReturnCartQty(rowKey);
  setClientReturnCartQty(rowKey, maxQty, roundMoney(cur + toNum(delta)), clientId);
}
window.stepClientReturnCartQty = stepClientReturnCartQty;

function clearClientReturnCart(clientId) {
  window._clientReturnCart = {};
  if (typeof renderClientReturnsTab === 'function') renderClientReturnsTab(clientId);
}
window.clearClientReturnCart = clearClientReturnCart;

async function submitClientReturnCart(clientId, forcedRefundType = null) {
  const cid = String(clientId || state.currentLedgerClientId || '');
  if (!cid || cid === 'c1') return warn('تنبيه', 'اختر زبوناً مسجلاً أولاً');
  const client = (state.clients || []).find(c => String(c.id) === cid);
  if (!client) return;
  const rows = typeof getClientReturnableRows === 'function' ? getClientReturnableRows(cid) : [];
  const picked = [];
  rows.forEach(r => {
    const q = Math.min(toNum(r.availQty != null ? r.availQty : r.availableQty), Math.max(0, _getReturnCartQty(r.key)));
    if (q > 0) {
      const ratio = r.grossTotal > 0 ? (r.netTotal / r.grossTotal) : 1;
      const maxAvail = toNum(r.availQty != null ? r.availQty : r.availableQty);
      const alreadyRetAmt = roundMoney(sumList(
        (state.returns || []).filter(ret => ret && !ret.isDeleted && String(ret.invoiceId) === String(r.invoiceId) && String(ret.productId) === String(r.productId) && Math.abs(toNum(ret.unitPrice) - toNum(r.unitPrice)) < 0.001),
        ret => ret.amount != null ? ret.amount : ret.total
      ));
      const remLineNet = Math.max(0, roundMoney(toNum(r.netTotal) - alreadyRetAmt));
      const isLastQty = q >= maxAvail - 0.0001;
      const rawAmt = roundMoney(calcLineTotal(r.unitPrice, q) * ratio);
      const amt = isLastQty ? remLineNet : Math.min(remLineNet, rawAmt);
      picked.push({ ...r, takeQty: q, ratio, netUnitPrice: roundMoney(r.unitPrice * ratio), amount: amt });
    }
  });
  if (!picked.length) return warn('السلة فارغة', 'اختر صنفاً واحداً على الأقل لإرجاعه');

  const totalAmt = roundMoney(sumList(picked, x => x.amount));
  const curBal = getClientRawBalance(cid);
  // حساب الجزء غير المسدد من الفواتير المرتبطة لاستخدامه بدقة في حالة الكاش
  const invDebtMap = {};
  picked.forEach(p => {
    const k = String(p.invoiceId);
    if (invDebtMap[k] == null) {
      const inv = (state.invoices || []).find(i => i && String(i.id) === k && !i.isDeleted);
      invDebtMap[k] = inv ? invOutstanding(inv) : 0;
    }
  });
  let totalCashDebtApplied = 0;
  const invDebtLeftCopy = { ...invDebtMap };
  picked.forEach(p => {
    const k = String(p.invoiceId);
    const take = Math.min(p.amount, invDebtLeftCopy[k] || 0);
    invDebtLeftCopy[k] = roundMoney(Math.max(0, (invDebtLeftCopy[k] || 0) - take));
    totalCashDebtApplied = roundMoney(totalCashDebtApplied + take);
  });
  const totalCashOut = Math.max(0, roundMoney(totalAmt - totalCashDebtApplied));

  const res = await Swal.fire({
    icon: 'question',
    title: 'تأكيد سلة المرتجع',
    html: `<div style="text-align:right;font-size:13px">
      <div style="max-height:140px;overflow-y:auto;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:8px;margin-bottom:8px">
        ${picked.map(p => `<div style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;font-weight:700"><span>${fmt(p.takeQty)} × ${esc(p.name)} <small style="color:#64748b">(${esc(p.invoiceId)})</small></span><span>${fmtCur(p.amount)}</span></div>`).join('')}
      </div>
      <div style="display:flex;justify-content:space-between;font-weight:900;font-size:16px;margin-bottom:10px"><span>قيمة المرتجع:</span><span>${fmtCur(totalAmt)}</span></div>
      <div style="font-weight:800;margin-bottom:6px">اختر طريقة التسوية:</div>
      <div style="display:grid;gap:8px">
        <label style="display:flex;align-items:flex-start;gap:8px;padding:10px;border:2px solid #0F5C4E;background:#ecfdf5;border-radius:12px;cursor:pointer">
          <input type="radio" name="rcRefundType" value="debt" ${(forcedRefundType !== 'cash') ? 'checked' : ''} style="margin-top:3px">
          <span><b>خصم من الدين</b><br><small style="color:#475569">الصندوق لا يتغير • الدين ينقص ${fmtCur(totalAmt)} • الزائد يصبح رصيداً دائناً</small></span>
        </label>
        <label style="display:flex;align-items:flex-start;gap:8px;padding:10px;border:1px solid #fcd34d;background:#fffbeb;border-radius:12px;cursor:pointer">
          <input type="radio" name="rcRefundType" value="cash" ${(forcedRefundType === 'cash') ? 'checked' : ''} style="margin-top:3px">
          <span><b>كاش من الصندوق</b><br><small style="color:#475569">ينقص الصندوق ${fmtCur(totalCashOut)} فقط • يُخفض الدين ${fmtCur(totalCashDebtApplied)} فقط</small></span>
        </label>
      </div>
      <select id="rcReasonSel" style="width:100%;margin-top:10px;padding:10px;border:1px solid #cbd5e1;border-radius:10px;font-weight:700;min-height:44px">
        <option value="مرتجع زبون">مرتجع زبون</option>
        <option value="تالف">تالف / عيب مصنعي</option>
        <option value="خطأ في الطلب">خطأ في الطلب</option>
        <option value="تبديل صنف">تبديل صنف</option>
        <option value="انتهاء صلاحية">انتهاء صلاحية</option>
        <option value="أخرى">أخرى</option>
      </select>
      <div id="rcPreviewBox" style="margin-top:8px;padding:8px 10px;border-radius:10px;background:#f1f5f9;font-size:12px;font-weight:700">
        ${forcedRefundType === 'cash'
          ? `سيُخصم <b>${fmtCur(totalCashDebtApplied)}</b> من الدين ويخرج <b>${fmtCur(totalCashOut)}</b> من الصندوق`
          : `سيُخصم <b>${fmtCur(totalAmt)}</b> من الدين (الصندوق لا يتغير)`}
        <br>الدين الآن: <b>${fmtCur(curBal)}</b> ← بعد المرتجع: <b style="color:#059669">${fmtCur(roundMoney(curBal - (forcedRefundType === 'cash' ? totalCashDebtApplied : totalAmt)))}</b>
      </div>
    </div>`,
    didOpen: () => {
      const box = Swal.getHtmlContainer();
      if (!box) return;
      const pv = box.querySelector('#rcPreviewBox');
      box.querySelectorAll('input[name="rcRefundType"]').forEach(inp => {
        inp.addEventListener('change', () => {
          if (!pv) return;
          if (inp.value === 'cash') {
            pv.innerHTML = `كاش من الصندوق: ينقص الصندوق <b>${fmtCur(totalCashOut)}</b> فقط • الدين <b>${fmtCur(curBal)}</b> ← <b style="color:#059669">${fmtCur(roundMoney(curBal - totalCashDebtApplied))}</b>`;
          } else {
            pv.innerHTML = `خصم من الدين: الصندوق لا يتغير • الدين <b>${fmtCur(curBal)}</b> ← <b style="color:#059669">${fmtCur(roundMoney(curBal - totalAmt))}</b>`;
          }
        });
      });
    },
    preConfirm: () => {
      const box = Swal.getHtmlContainer();
      const rt = box?.querySelector('input[name="rcRefundType"]:checked')?.value || 'debt';
      const reason = box?.querySelector('#rcReasonSel')?.value || 'مرتجع زبون';
      return { refundType: rt, reason };
    },
    showCancelButton: true,
    confirmButtonText: 'حفظ المرتجع',
    cancelButtonText: 'رجوع',
    confirmButtonColor: '#d97706',
    cancelButtonColor: '#64748b'
  });
  if (!res.isConfirmed || !res.value) return;

  const { refundType, reason } = res.value;
  const ts = Date.now();
  const batchId = 'retb_' + ts;
  const debtLeft = { ...invDebtMap };
  const added = picked.map((p, i) => {
    const k = String(p.invoiceId);
    let debtApplied = p.amount;
    let cashOut = 0;
    if (refundType === 'cash') {
      debtApplied = Math.min(p.amount, debtLeft[k] || 0);
      debtLeft[k] = roundMoney(Math.max(0, (debtLeft[k] || 0) - debtApplied));
      cashOut = roundMoney(Math.max(0, p.amount - debtApplied));
    }
    return {
      id: 'ret_' + ts + '_' + i,
      batchId,
      ts,
      date: nowStr(),
      clientId: client.id,
      clientName: client.name,
      invoiceId: p.invoiceId,
      productId: p.productId,
      productName: p.name,
      qty: p.takeQty,
      unitPrice: p.unitPrice,
      netUnitPrice: p.netUnitPrice,
      discountRatio: p.ratio,
      unitCost: p.unitCost,
      amount: p.amount,
      total: p.amount,
      debtApplied,
      cashOut,
      profit: roundMoney(p.amount - calcLineTotal(p.unitCost, p.takeQty)),
      refundType,
      reason,
      exchangeRate: getRate(),
      _isDirty: true,
      _localTs: ts
    };
  });

  added.forEach(x => state.returns.push(x));
  if (typeof recalculateClientAllocations === 'function') recalculateClientAllocations(client.id);
  logAudit('سلة مرتجع زبون', `${client.name} — ${added.length} صنف (${refundType === 'cash' ? 'كاش' : 'خصم دين'} | ${reason}) بقيمة ${fmtCur(totalAmt)}`);
  const ok = await saveToStorage();
  if (!ok) {
    added.forEach(x => { const idx = state.returns.indexOf(x); if (idx > -1) state.returns.splice(idx, 1); });
    if (typeof recalculateClientAllocations === 'function') recalculateClientAllocations(client.id);
    return warn('خطأ', 'تعذر حفظ المرتجع');
  }
  window._clientReturnCart = {};
  const newBal = getClientRawBalance(client.id);
  renderClientReturnsTab(client.id);
  renderClientLedger(client.id);
  renderClientsGrid();
  renderAll();
  playSound('success');
  const printRes = await Swal.fire({
    icon: 'success',
    title: 'تم حفظ المرتجع بنجاح',
    html: `قيمة المرتجع: <b>${fmtCur(totalAmt)}</b><br>رصيد الزبون الجديد: <b style="color:#0F5C4E">${fmtCur(newBal)}</b>`,
    showCancelButton: true,
    confirmButtonText: 'طباعة الإيصال',
    cancelButtonText: 'إغلاق',
    confirmButtonColor: '#0F5C4E'
  });
  if (printRes.isConfirmed && typeof printReturnReceipt === 'function') printReturnReceipt(batchId);
}
window.submitClientReturnCart = submitClientReturnCart;

// إعادة تعريف renderClientReturnsTab لتصبح سلة مرتجعات كاملة + أزرار طباعة وحذف في السجل
const _origRenderClientReturnsTab = typeof renderClientReturnsTab === 'function' ? renderClientReturnsTab : null;
renderClientReturnsTab = function (clientId) {
  const listEl = $('clientReturnableItemsList');
  const histEl = $('clientReturnsHistoryList');
  if (!listEl) return;
  const cid = String(clientId || state.currentLedgerClientId || '');
  if (window._clientReturnCartClientId !== cid) {
    window._clientReturnCart = {};
    window._clientReturnCartClientId = cid;
  }
  const rows = typeof getClientReturnableRows === 'function'
    ? getClientReturnableRows(cid).filter(r => toNum(r.availQty != null ? r.availQty : r.availableQty) > 0)
    : [];

  if (!rows.length) {
    listEl.innerHTML = `<div class="p-6 text-center text-slate-400 font-bold bg-slate-50 rounded-2xl border border-dashed border-slate-200">لا توجد أصناف قابلة للإرجاع حالياً</div>`;
  } else {
    const groups = new Map();
    rows.forEach(r => {
      const k = String(r.invoiceId);
      if (!groups.has(k)) groups.set(k, { invoiceId: r.invoiceId, date: r.invoiceDate || '', items: [] });
      groups.get(k).items.push(r);
    });
    const htmlGroups = [...groups.values()].reverse().map(g => {
      const lines = g.items.map(r => {
        const netUnit = r.grossTotal > 0 ? roundMoney(r.unitPrice * (r.netTotal / r.grossTotal)) : r.unitPrice;
        const curQty = _getReturnCartQty(r.key);
        const safeKey = esc(r.key).replace(/'/g, "\\'");
        return `<div class="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-white border border-slate-200 rounded-xl">
          <div class="min-w-0 flex-1">
            <div class="font-extrabold text-sm text-slate-800">${esc(r.name)}</div>
            <div class="text-xs text-slate-500 font-bold">السعر: ${fmtCur(netUnit)} • المتاح: <span class="text-amber-700">${fmt(r.availableQty)}</span></div>
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button" onclick="stepClientReturnCartQty('${safeKey}', ${toNum(r.availQty != null ? r.availQty : r.availableQty)}, -1, '${esc(cid)}')" class="w-11 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-lg font-black flex items-center justify-center">−</button>
            <input type="number" inputmode="decimal" min="0" max="${toNum(r.availQty != null ? r.availQty : r.availableQty)}" step="any" data-retcart-input="${esc(r.key)}" value="${curQty > 0 ? curQty : 0}" onchange="setClientReturnCartQty('${safeKey}', ${toNum(r.availQty != null ? r.availQty : r.availableQty)}, this.value, '${esc(cid)}')" class="w-16 h-11 text-center border border-slate-300 rounded-xl font-extrabold text-sm">
            <button type="button" onclick="stepClientReturnCartQty('${safeKey}', ${toNum(r.availQty != null ? r.availQty : r.availableQty)}, 1, '${esc(cid)}')" class="w-11 h-11 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-lg font-black flex items-center justify-center">+</button>
          </div>
        </div>`;
      }).join('');
      return `<div class="bg-slate-50 border border-slate-200 rounded-2xl p-2.5 space-y-2">
        <div class="flex justify-between items-center text-xs font-extrabold text-[#0F5C4E] px-1">
          <span><i class="fa-solid fa-file-invoice"></i> فاتورة ${esc(g.invoiceId)}</span>
          <span class="text-slate-500">${esc(g.date)}</span>
        </div>
        ${lines}
      </div>`;
    }).join('');

    listEl.innerHTML = htmlGroups + `
      <div id="clientReturnCartStickyBar" class="sticky bottom-2 z-20 mt-3 bg-slate-900 text-white rounded-2xl p-3 shadow-xl space-y-2 num-tabular">
        <div class="flex flex-wrap justify-between items-center gap-2 text-xs font-bold">
          <span id="retCartCountVal" class="text-amber-300">0 صنف (0)</span>
          <span>الدين الآن: <b id="retCartCurBalVal">${fmtCur(getClientRawBalance(cid))}</b> ← بعد الخصم: <b id="retCartAfterBalVal" class="text-emerald-300">${fmtCur(getClientRawBalance(cid))}</b></span>
        </div>
        <div class="flex items-center justify-between gap-2">
          <div class="text-base font-black">قيمة المرتجع: <span id="retCartTotalVal" class="text-amber-300">${fmtCur(0)}</span></div>
          <div class="flex gap-1.5">
            <button type="button" onclick="clearClientReturnCart('${esc(cid)}')" class="bg-slate-700 hover:bg-slate-600 text-white font-bold px-3 min-h-[44px] rounded-xl text-xs">مسح</button>
            <button type="button" id="retCartSubmitBtn" onclick="submitClientReturnCart('${esc(cid)}')" disabled class="bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-white font-extrabold px-4 min-h-[44px] rounded-xl text-sm">تأكيد المرتجع</button>
          </div>
        </div>
      </div>`;
    updateClientReturnCartSummary(cid);
  }

  if (histEl) {
    const clientRets = (state.returns || []).filter(r => r && !r.isDeleted && String(r.clientId) === cid);
    const byBatch = new Map();
    clientRets.forEach(r => {
      const bk = typeof getReturnBatchKey === 'function' ? getReturnBatchKey(r) : String(r.batchId || r.id);
      if (!byBatch.has(bk)) byBatch.set(bk, []);
      byBatch.get(bk).push(r);
    });
    const sorted = [...byBatch.entries()].sort((a, b) => toNum(b[1][0]?.ts) - toNum(a[1][0]?.ts));
    if (!sorted.length) {
      histEl.innerHTML = `<div class="text-xs text-slate-400 text-center py-3">لا توجد مرتجعات مسجلة لهذا الزبون</div>`;
    } else {
      histEl.innerHTML = sorted.map(([bk, items]) => {
        const first = items[0] || {};
        const tot = sumList(items, x => x.amount != null ? x.amount : x.total);
        const isCash = items.some(x => x.refundType === 'cash');
        const names = items.map(x => `${fmt(x.qty)} × ${esc(x.productName)}`).join('، ');
        return `<div class="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl p-2.5">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 text-xs font-extrabold">
              <span class="${isCash ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'} px-2 py-0.5 rounded-full">${isCash ? 'كاش من الصندوق' : 'خصم من الدين'}</span>
              <span class="text-slate-500">${esc(first.date || '')}</span>
            </div>
            <div class="text-xs text-slate-700 font-bold mt-1">${names}</div>
            <div class="text-sm font-black text-rose-700 mt-0.5">${fmtCur(tot)}</div>
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button" onclick="printReturnReceipt('${esc(bk)}')" class="min-w-[40px] min-h-[40px] bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold" title="طباعة الإيصال"><i class="fa-solid fa-print"></i></button>
            <button type="button" onclick="deleteReturnBatch('${esc(bk)}', '${esc(cid)}')" class="min-w-[40px] min-h-[40px] bg-rose-100 hover:bg-rose-200 text-rose-700 rounded-xl text-xs font-bold" title="حذف المرتجع"><i class="fa-solid fa-trash"></i></button>
          </div>
        </div>`;
      }).join('');
    }
  }
};
window.renderClientReturnsTab = renderClientReturnsTab;

// ================= دمج سلة الكاشير في آخر فاتورة للزبون =================
function getClientLastActiveInvoice(clientId) {
  const cid = String(clientId || '');
  if (!cid || cid === 'c1') return null;
  const list = (state.invoices || [])
    .filter(i => i && !i.isDeleted && i.status === 'active' && String(i.clientId) === cid)
    .sort((a, b) => toNum(b.ts) - toNum(a.ts));
  return list[0] || null;
}

function updatePosExtraActionButtons() {
  const clientId = String($('posClientSelect')?.value || 'c1');
  const hasCart = Array.isArray(state.cart) && state.cart.length > 0;
  const isEditing = !!state.editingInvoiceId;
  const canMerge = clientId !== 'c1' && hasCart && !isEditing && !!getClientLastActiveInvoice(clientId);
  const canReturn = clientId !== 'c1' && hasCart && !isEditing;
  const mergeBtn = $('posMergeLastInvBtn');
  if (mergeBtn) mergeBtn.classList.toggle('hidden', !canMerge);
  const retBtn = $('posCartReturnBtn');
  if (retBtn) retBtn.classList.toggle('hidden', !canReturn);
}
window.updatePosExtraActionButtons = updatePosExtraActionButtons;

async function mergeCartIntoLastInvoice() {
  const clientId = String($('posClientSelect')?.value || 'c1');
  if (!clientId || clientId === 'c1') return warn('اختر زبوناً', 'لا يمكن الدمج مع الزبون النقدي الافتراضي.');
  if (state.editingInvoiceId) return warn('وضع التعديل نشط', 'أنهِ تعديل الفاتورة الحالية أولاً.');
  if (!Array.isArray(state.cart) || !state.cart.length) return warn('السلة فارغة', 'أضف أصنافاً للسلة أولاً.');
  const inv = getClientLastActiveInvoice(clientId);
  if (!inv) return warn('لا توجد فاتورة', 'لا توجد فاتورة سابقة نشطة لهذا الزبون.');

  const client = (state.clients || []).find(c => String(c.id) === clientId);
  const resolvedCart = state.cart
    .map(it => {
      const info = typeof getCartItemInfo === 'function' ? getCartItemInfo(it) : null;
      if (!info) return null;
      return { raw: it, info, qty: Math.max(0, toNum(it.qty)), price: roundMoney(info.unitPrice), cost: roundMoney(info.unitCost) };
    })
    .filter(x => x && x.qty > 0);
  if (!resolvedCart.length) return warn('السلة فارغة', 'لم يتم العثور على أصناف صالحة للدمج.');
  const cartSubtotal = roundMoney(sumList(resolvedCart, x => calcLineTotal(x.price, x.qty)));
  const rawMergeDisc = Math.max(0, toNum($('posDiscount')?.value));
  const discSyp = state.displayCurrency === 'USD' ? usdToSyp(rawMergeDisc) : roundMoney(rawMergeDisc);
  const cartDiscount = Math.min(cartSubtotal, Math.max(0, discSyp));
  const cartNetAdd = roundMoney(Math.max(0, cartSubtotal - cartDiscount));
  const rawPaidStr = String($('posPaidAmount')?.value ?? '').trim();
  const extraPaid = rawPaidStr ? Math.max(0, parseEnteredSyp(rawPaidStr, 0)) : 0;

  const oldTotal = roundMoney(toNum(inv.total));
  const oldPaid = roundMoney(toNum(inv.paid));
  const oldRem = Math.max(0, roundMoney(inv.remaining != null ? toNum(inv.remaining) : (oldTotal - oldPaid)));
  const newTotal = roundMoney(oldTotal + cartNetAdd);
  const cartCostAdd = roundMoney(sumList(resolvedCart, x => calcLineTotal(x.cost, x.qty)));
  const cartProfitAdd = roundMoney(cartNetAdd - cartCostAdd);
  const maxForThisInv = roundMoney(oldRem + cartNetAdd);
  const applyToInv = Math.min(extraPaid, maxForThisInv);
  const excessPaid = Math.max(0, roundMoney(extraPaid - maxForThisInv));
  const newPaid = roundMoney(oldPaid + applyToInv);

  const linkedReturnsTotal = roundMoney(sumList(
    (state.returns || []).filter(r => r && !r.isDeleted && String(r.invoiceId) === String(inv.id)),
    r => r.amount != null ? r.amount : r.total
  ));
  if (newTotal < linkedReturnsTotal) {
    return warn('تعذر الدمج', `الإجمالي الجديد (${fmtCur(newTotal)}) أقل من قيمة المرتجعات المرتبطة بالفاتورة (${fmtCur(linkedReturnsTotal)}).`, 'error');
  }

  const balBefore = getClientRawBalance(clientId);
  const balAfter = roundMoney(balBefore + cartNetAdd - extraPaid);

  const conf = await Swal.fire({
    icon: 'question',
    title: `دمج في فاتورة ${esc(inv.id)}؟`,
    html: `<div style="text-align:right;font-size:13px;line-height:1.8">
      <div>الزبون: <b>${esc(client?.name || inv.clientName || '-')}</b></div>
      <div>إجمالي الفاتورة القديمة: <b>${fmtCur(oldTotal)}</b></div>
      <div>إضافة السلة الحالية: <b style="color:#059669">+ ${fmtCur(cartNetAdd)}</b>${cartDiscount > 0 ? ` <small>(بعد خصم ${fmtCur(cartDiscount)})</small>` : ''}</div>
      <div style="font-size:15px;font-weight:900;color:#0F5C4E">الإجمالي الجديد: ${fmtCur(newTotal)}</div>
      <div>دفعة إضافية الآن: <b>${fmtCur(extraPaid)}</b> (تبقى فارغة = الزيادة دين)</div>
      <div style="margin-top:6px;padding:8px;background:#f8fafc;border-radius:10px;border:1px solid #e2e8f0">
        الدين: <b>${fmtCur(balBefore)}</b> ← <b style="color:#be123c">${fmtCur(balAfter)}</b>
      </div>
      <small style="color:#64748b">تحذير: لا تدمج نفس الفاتورة من جهازين في نفس اللحظة.</small>
    </div>`,
    showCancelButton: true,
    confirmButtonText: 'نعم، ادمج الآن',
    cancelButtonText: 'إلغاء',
    confirmButtonColor: '#4f46e5',
    cancelButtonColor: '#64748b'
  });
  if (!conf.isConfirmed) return;

  // نسخة احتياطية كاملة للتراجع عند فشل الحفظ
  const snap = JSON.parse(JSON.stringify(inv));
  let addedExcessPaymentId = null;
  try {
    const mergedItems = Array.isArray(inv.items) ? inv.items.map(x => ({ ...x })) : [];
    const origItemsLen = mergedItems.length;
    const oldSubForNet = roundMoney(sumList(mergedItems, x => toNum(x.total || calcLineTotal(x.price, x.qty))));
    const oldDiscForNet = roundMoney(toNum(inv.manualDiscount));
    const addedRatio = cartSubtotal > 0 ? (cartNetAdd / cartSubtotal) : 1;
    // تثبيت صافي السطور القديمة أولاً قبل دمج أي كمية جديدة
    mergedItems.forEach(oldIt => {
      if (oldIt.lineNet == null) {
        const g = toNum(oldIt.total || calcLineTotal(oldIt.price, oldIt.qty));
        const share = oldSubForNet > 0 ? roundMoney(oldDiscForNet * g / oldSubForNet) : 0;
        oldIt.lineNet = Math.max(0, roundMoney(g - share));
      }
    });
    resolvedCart.forEach(({ raw, info, qty, price, cost }) => {
      const addedGross = roundMoney(calcLineTotal(price, qty));
      const addedLineNet = Math.max(0, roundMoney(addedGross * addedRatio));
      const existing = mergedItems.find(m =>
        !m.isQuickOnly && !info.isQuickOnly &&
        String(m.productId) === String(info.productId) &&
        Math.abs(roundMoney(m.price) - price) < 0.001
      );
      if (existing) {
        existing.qty = roundMoney(toNum(existing.qty) + qty);
        existing.total = roundMoney(calcLineTotal(existing.price, existing.qty));
        existing.lineNet = roundMoney(toNum(existing.lineNet) + addedLineNet);
      } else {
        const entry = {
          productId: info.productId,
          name: info.name,
          qty,
          price,
          cost,
          total: addedGross,
          lineNet: addedLineNet
        };
        if (info.isQuickOnly) {
          entry.isQuickOnly = true;
          entry.quickId = raw.quickId || info.key;
        }
        mergedItems.push(entry);
      }
    });

    const now = Date.now();
    inv.items = mergedItems;
    inv.subtotal = roundMoney(toNum(inv.subtotal) + cartSubtotal);
    inv.manualDiscount = roundMoney(toNum(inv.manualDiscount) + cartDiscount);
    inv.discount = roundMoney(toNum(inv.discount) + cartDiscount);
    inv.total = newTotal;
    inv.paid = newPaid;
    inv.remaining = Math.max(0, roundMoney(oldRem + cartNetAdd - applyToInv));
    inv.profit = roundMoney(toNum(inv.profit) + cartProfitAdd);
    inv.itemsUpdatedAt = now;
    if (!Array.isArray(inv.cashAdjustments)) inv.cashAdjustments = [];
    if (applyToInv > 0) {
      inv.cashAdjustments.push({ ts: now, date: nowStr(), amount: applyToInv, reason: 'merge_payment' });
    }
    // المبلغ الزائد لا يضيع أبداً: يُسجَّل كدفعة مستقلة (تخفض الدين الأقدم أو تصبح رصيداً دائناً)
    if (excessPaid > 0) {
      if (!Array.isArray(state.payments)) state.payments = [];
      addedExcessPaymentId = 'pay_m_' + now;
      state.payments.push({
        id: addedExcessPaymentId,
        ts: now,
        date: nowStr(),
        clientId: client.id,
        clientName: client.name,
        amount: excessPaid,
        notes: `دفعة زائدة عن دمج فاتورة ${inv.id}`,
        _isDirty: true, _localTs: now, updatedAt: now
      });
    }
    inv.updatedAt = now;
    inv._localTs = now;
    inv._isDirty = true;

    if (typeof recalculateClientAllocations === 'function') recalculateClientAllocations(clientId);
    logAudit('دمج في فاتورة', `${inv.id} — ${client?.name || ''} (+${fmtCur(cartNetAdd)}) | دفعة إضافية: ${fmtCur(extraPaid)}`);
    const ok = await saveToStorage();
    if (!ok) throw new Error('تعذر حفظ التعديلات');

    state.cart = [];
    if ($('posDiscount')) $('posDiscount').value = '';
    if ($('posPaidAmount')) $('posPaidAmount').value = '';
    if (typeof renderCart === 'function') renderCart();
    if (typeof updatePosExtraActionButtons === 'function') updatePosExtraActionButtons();
    renderAll();
    playSound('success');
    toast(`تم الدمج بنجاح في فاتورة ${inv.id}`);
  } catch (e) {
    Object.keys(inv).forEach(k => delete inv[k]);
    Object.assign(inv, snap);
    if (addedExcessPaymentId && Array.isArray(state.payments)) {
      state.payments = state.payments.filter(p => !p || String(p.id) !== String(addedExcessPaymentId));
    }
    if (typeof recalculateClientAllocations === 'function') recalculateClientAllocations(clientId);
    warn('فشل الدمج', (e && e.message) || 'تم التراجع عن الفاتورة كما كانت قبل الدمج.', 'error');
  }
}
window.mergeCartIntoLastInvoice = mergeCartIntoLastInvoice;

// ================= زر مرتجع مباشر من سلة الكاشير =================
async function returnCartFromPOS() {
  const clientId = String($('posClientSelect')?.value || 'c1');
  if (!clientId || clientId === 'c1') return warn('اختر زبوناً', 'اختر زبوناً مسجلاً لتسجيل المرتجع المرتبط بفواتيره.');
  if (!Array.isArray(state.cart) || !state.cart.length) return warn('السلة فارغة', 'أضف الأصناف المرتجعة إلى السلة أولاً.');
  const client = (state.clients || []).find(c => String(c.id) === clientId);
  if (!client) return;

  const returnableRows = (typeof getClientReturnableRows === 'function' ? getClientReturnableRows(clientId) : [])
    .slice()
    .sort((a, b) => toNum(b.ts) - toNum(a.ts)); // من الأحدث إلى الأقدم
  if (!returnableRows.length) {
    return warn('لا توجد أصناف قابلة للإرجاع', 'لا توجد فواتير نشطة بكميات متاحة للإرجاع لهذا الزبون.', 'info');
  }

  const availLeft = new Map();
  returnableRows.forEach(r => availLeft.set(r.key, toNum(r.availQty)));
  const matchedCart = {};
  const missing = [];

  for (const it of state.cart) {
    const info = typeof getCartItemInfo === 'function' ? getCartItemInfo(it) : null;
    if (!info) continue;
    let need = Math.max(0, toNum(it.qty));
    if (need <= 0) continue;
    const candidates = returnableRows.filter(r => String(r.productId) === String(info.productId));
    for (const r of candidates) {
      if (need <= 0) break;
      const canTake = toNum(availLeft.get(r.key) || 0);
      if (canTake <= 0) continue;
      const take = Math.min(need, canTake);
      matchedCart[r.key] = roundMoney(toNum(matchedCart[r.key] || 0) + take);
      availLeft.set(r.key, roundMoney(canTake - take));
      need = roundMoney(need - take);
    }
    if (need > 0.0001) {
      missing.push(`${info.name} (ناقص ${fmt(need)} عن المتاح في فواتير الزبون)`);
    }
  }

  if (missing.length) {
    return warn(
      'الكمية تتجاوز المباع للزبون',
      `لا يمكن إرجاع أصناف غير متوفرة في فواتير ${client.name}:\n• ${missing.join('\n• ')}`,
      'error'
    );
  }
  if (!Object.keys(matchedCart).length) {
    return warn('لا توجد مطابقة', 'لم يتم العثور على أصناف مطابقة في فواتير الزبون.', 'info');
  }

  window._clientReturnCart = matchedCart;
  window._clientReturnCartClientId = clientId;
  await submitClientReturnCart(clientId, null);
  // إذا تم مسح سلة المرتجع بعد الحفظ الناجح نفرّغ سلة الكاشير أيضاً
  if (!Object.keys(window._clientReturnCart || {}).length) {
    state.cart = [];
    if (typeof renderCart === 'function') renderCart();
    if (typeof updatePosExtraActionButtons === 'function') updatePosExtraActionButtons();
    renderPosProducts();
  }
}
window.returnCartFromPOS = returnCartFromPOS;

// ================= نافذة التسديد السريع (ربع / نصف / كامل الدين) =================
async function openQuickPayModal(clientId) {
  const cid = String(clientId || state.currentLedgerClientId || '');
  const client = (state.clients || []).find(c => String(c.id) === cid);
  if (!client) return;
  const bal = getClientRawBalance(cid);
  const q25 = Math.max(0, roundMoney(bal * 0.25));
  const q50 = Math.max(0, roundMoney(bal * 0.5));
  const q100 = Math.max(0, roundMoney(bal));
  const res = await Swal.fire({
    title: `تسديد سريع — ${esc(client.name)}`,
    html: `<div style="text-align:right;font-size:13px" class="num-tabular">
      <div style="margin-bottom:8px">الدين الحالي: <b style="color:#be123c">${fmtCur(bal)}</b></div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:10px">
        <button type="button" id="qpBtn25" style="padding:10px;border-radius:10px;background:#f1f5f9;font-weight:800;border:1px solid #cbd5e1">ربع<br><small>${fmt(q25)}</small></button>
        <button type="button" id="qpBtn50" style="padding:10px;border-radius:10px;background:#fef3c7;font-weight:800;border:1px solid #fcd34d">نصف<br><small>${fmt(q50)}</small></button>
        <button type="button" id="qpBtn100" style="padding:10px;border-radius:10px;background:#d1fae5;font-weight:800;border:1px solid #6ee7b7">كامل<br><small>${fmt(q100)}</small></button>
      </div>
      <input id="qpAmtInput" type="number" inputmode="decimal" step="any" placeholder="أدخل مبلغ التسديد..." style="width:100%;padding:12px;border:2px solid #0F5C4E;border-radius:12px;font-size:16px;font-weight:800">
      <input id="qpNoteInput" type="text" placeholder="ملاحظة (اختيارية)..." style="width:100%;margin-top:8px;padding:10px;border:1px solid #cbd5e1;border-radius:12px;font-size:13px">
      <div id="qpAfterPreview" style="margin-top:8px;font-weight:800;color:#475569">الرصيد بعد التسديد: —</div>
    </div>`,
    didOpen: () => {
      const box = Swal.getHtmlContainer();
      const inp = box.querySelector('#qpAmtInput');
      const pv = box.querySelector('#qpAfterPreview');
      const upd = () => {
        const v = toNum(inp.value);
        pv.innerHTML = v > 0 ? `الرصيد بعد التسديد: <b style="color:#059669">${fmtCur(roundMoney(bal - v))}</b>` : 'الرصيد بعد التسديد: —';
      };
      inp.addEventListener('input', upd);
      box.querySelector('#qpBtn25').onclick = () => { inp.value = q25; upd(); };
      box.querySelector('#qpBtn50').onclick = () => { inp.value = q50; upd(); };
      box.querySelector('#qpBtn100').onclick = () => { inp.value = q100; upd(); };
    },
    preConfirm: () => {
      const box = Swal.getHtmlContainer();
      const amt = toNum(box.querySelector('#qpAmtInput').value);
      const note = String(box.querySelector('#qpNoteInput').value || '').trim();
      if (!(amt > 0)) { Swal.showValidationMessage('أدخل مبلغاً أكبر من صفر'); return false; }
      return { amt, note };
    },
    showCancelButton: true,
    confirmButtonText: 'تأكيد التسديد',
    cancelButtonText: 'إلغاء',
    confirmButtonColor: '#0F5C4E'
  });
  if (!res.isConfirmed || !res.value) return;
  if ($('payDebtAmount')) $('payDebtAmount').value = String(res.value.amt);
  if (typeof recordDebtPayment === 'function') await recordDebtPayment();
}
window.openQuickPayModal = openQuickPayModal;

// ربط تحديث أزرار الدمج والمرتجع في الكاشير مع renderCart و onPosClientChange
(function bindPosV207Hooks() {
  const _origRenderCart = window.renderCart;
  if (typeof _origRenderCart === 'function') {
    window.renderCart = function () {
      const r = _origRenderCart.apply(this, arguments);
      updatePosExtraActionButtons();
      return r;
    };
  }
  const _origClientChange = window.onPosClientChange;
  if (typeof _origClientChange === 'function') {
    window.onPosClientChange = function () {
      const r = _origClientChange.apply(this, arguments);
      updatePosExtraActionButtons();
      return r;
    };
  }
})();

/* =========================================================================
   v208 — تحسينات الهاتف والسرعة والاختيار الاحترافي
   1) decrementProductFromCard — زر طرح الكمية (−) على بطاقة المنتج
   2) openClientPickerModal — نافذة بحث واختيار الزبون الجميلة
   3) openQuickPayPickerModal — تسديد سريع مباشر من شاشة الكاشير
   4) openStatusFilterPicker & syncStatusFilterBtn — قائمة حالات أنيقة بدل أندرويد الافتراضية
   5) openClientReturnCart — سلة مرتجع كاملة كنافذة مستقلة عند الضغط على «سلة المرتجع»
   ========================================================================= */
function decrementProductFromCard(ev, productId) {
  if (ev) { ev.preventDefault(); ev.stopPropagation(); }
  const pid = String(productId);
  if (!Array.isArray(state.cart) || !state.cart.length) return;
  let idx = -1;
  for (let i = state.cart.length - 1; i >= 0; i--) {
    const it = state.cart[i];
    if (it && !it.isQuickOnly && String(it.productId) === pid) { idx = i; break; }
  }
  if (idx === -1) return;
  const item = state.cart[idx];
  const nextQty = roundMoney(toNum(item.qty) - 1);
  if (nextQty <= 0) {
    state.cart.splice(idx, 1);
  } else {
    item.qty = nextQty;
  }
  try { if (typeof playSound === 'function') playSound('click'); } catch (_) {}
  renderPosProducts();
  renderCart();
  if (typeof autoSaveCart === 'function') autoSaveCart();
  if (typeof updatePosExtraActionButtons === 'function') updatePosExtraActionButtons();
}
window.decrementProductFromCard = decrementProductFromCard;

function openClientPickerModal(selectedId, onSelect, opts) {
  opts = opts || {};
  const includeCash = opts.includeCash !== false;
  const title = opts.title || 'بحث واختيار الزبون';
  const curId = String(selectedId || '');
  const list = (state.clients || []).filter(c => c && !c.isDeleted && (includeCash || String(c.id) !== 'c1'));
  if (!list.length) return warn('لا يوجد زبائن', 'أضف زبوناً أولاً من صفحة الزبائن.', 'info');

  const existing = document.getElementById('ashourClientPickerModal');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'ashourClientPickerModal';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,.55);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:14px';
  overlay.innerHTML = `
    <div style="width:100%;max-width:480px;max-height:85vh;background:#fff;border-radius:20px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.22);direction:rtl">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 16px;background:linear-gradient(135deg,#0f5c4e,#147a67);color:#fff">
        <div style="font-weight:900;font-size:16px"><i class="fa-solid fa-users" style="margin-left:6px"></i>${esc(title)}</div>
        <button type="button" id="cpCloseBtn" style="width:36px;height:36px;border-radius:10px;border:0;background:rgba(255,255,255,.18);color:#fff;font-size:20px;font-weight:800;cursor:pointer">&times;</button>
      </div>
      <div style="padding:12px 14px;border-bottom:1px solid #e2e8f0;background:#f8fafc">
        <div style="position:relative">
          <i class="fa-solid fa-magnifying-glass" style="position:absolute;right:12px;top:50%;transform:translateY(-50%);color:#64748b;font-size:13px"></i>
          <input id="cpSearchInput" type="search" placeholder="ابحث باسم الزبون أو رقم الهاتف..." autocomplete="off" style="width:100%;padding:11px 36px 11px 12px;border:1.5px solid #cbd5e1;border-radius:12px;font-size:14px;font-weight:700;outline:none;background:#fff">
        </div>
      </div>
      <div id="cpListBody" style="overflow-y:auto;padding:10px 12px 24px;display:flex;flex-direction:column;gap:8px;flex:1;-webkit-overflow-scrolling:touch"></div>
    </div>`;
  document.body.appendChild(overlay);

  const searchEl = overlay.querySelector('#cpSearchInput');
  const bodyEl = overlay.querySelector('#cpListBody');
  const close = () => { try { overlay.remove(); } catch (_) {} };
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  overlay.querySelector('#cpCloseBtn').onclick = close;

  function draw(q) {
    const norm = (typeof normalizeArabic === 'function' ? normalizeArabic(q || '') : String(q || '').toLowerCase()).trim();
    const matches = list.filter(c => {
      if (!norm) return true;
      const hay = (typeof normalizeArabic === 'function'
        ? normalizeArabic((c.name || '') + ' ' + (c.phone || ''))
        : ((c.name || '') + ' ' + (c.phone || '')).toLowerCase());
      return norm.split(' ').filter(Boolean).every(tok => hay.includes(tok));
    });
    if (!matches.length) {
      bodyEl.innerHTML = '<div style="text-align:center;color:#94a3b8;font-weight:700;padding:28px 0">لا توجد نتائج مطابقة</div>';
      return;
    }
    bodyEl.innerHTML = matches.map(c => {
      const isActive = String(c.id) === curId;
      const isCash = String(c.id) === 'c1';
      const bal = isCash ? 0 : getClientRawBalance(c.id);
      const badge = isCash ? 'نقدي' : (c.priceType === 'wholesale' ? 'جملة' : 'تجزئة');
      const badgeBg = isCash ? '#f1f5f9' : (c.priceType === 'wholesale' ? '#ede9fe' : '#e0f2fe');
      const badgeColor = isCash ? '#334155' : (c.priceType === 'wholesale' ? '#6d28d9' : '#0369a1');
      return `<button type="button" data-cp-id="${esc(c.id)}" style="width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px;border-radius:14px;border:1.5px solid ${isActive ? '#0f5c4e' : '#e2e8f0'};background:${isActive ? '#ecfdf5' : '#fff'};cursor:pointer;text-align:right;transition:all .12s">
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span style="font-weight:900;font-size:14px;color:#0f172a">${esc(c.name)}</span>
            <span style="font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;background:${badgeBg};color:${badgeColor}">${badge}</span>
            ${isActive ? '<i class="fa-solid fa-circle-check" style="color:#0f5c4e;font-size:14px"></i>' : ''}
          </div>
          ${c.phone ? `<div style="font-size:11px;color:#64748b;margin-top:2px" dir="ltr">${esc(c.phone)}</div>` : ''}
        </div>
        ${!isCash ? `<div style="text-align:left;flex-shrink:0" class="num-tabular"><div style="font-size:10px;color:#64748b;font-weight:700">${bal > 0 ? 'دين' : (bal < 0 ? 'دائن' : 'صافي')}</div><div style="font-size:13px;font-weight:900;color:${bal > 0 ? '#be123c' : (bal < 0 ? '#0369a1' : '#0f5c4e')}">${fmtCur(Math.abs(bal))}</div></div>` : ''}
      </button>`;
    }).join('');
    bodyEl.querySelectorAll('[data-cp-id]').forEach(btn => {
      btn.onclick = () => {
        const picked = btn.getAttribute('data-cp-id');
        close();
        if (typeof onSelect === 'function') onSelect(picked);
      };
    });
  }

  searchEl.oninput = () => draw(searchEl.value);
  draw('');
  setTimeout(() => { try { searchEl.focus(); } catch (_) {} }, 120);
}
window.openClientPickerModal = openClientPickerModal;

function openQuickPayPickerModal() {
  openClientPickerModal('', (clientId) => {
    if (clientId && typeof openQuickPayModal === 'function') {
      openQuickPayModal(clientId);
    }
  }, { includeCash: false, title: 'تسديد سريع — اختر الزبون' });
}
window.openQuickPayPickerModal = openQuickPayPickerModal;

function syncStatusFilterBtn(selectId, btnId) {
  const sel = $(selectId);
  const btn = $(btnId);
  if (!sel || !btn) return;
  const opt = sel.options[sel.selectedIndex];
  const label = opt ? opt.text : 'كل الحالات';
  const span = btn.querySelector('span');
  if (span) span.textContent = label;
}
window.syncStatusFilterBtn = syncStatusFilterBtn;

function openStatusFilterPicker(selectId, btnId) {
  const sel = $(selectId);
  if (!sel) return;
  const curVal = String(sel.value || 'all');
  const existing = document.getElementById('ashourStatusPickerModal');
  if (existing) existing.remove();

  const icons = {
    all: 'fa-layer-group',
    debt: 'fa-clock',
    partial: 'fa-circle-half-stroke',
    paid: 'fa-circle-check',
    cash: 'fa-circle-check',
    cancelled: 'fa-ban'
  };
  const colors = {
    all: '#0f5c4e',
    debt: '#be123c',
    partial: '#b45309',
    paid: '#047857',
    cash: '#047857',
    cancelled: '#64748b'
  };

  const overlay = document.createElement('div');
  overlay.id = 'ashourStatusPickerModal';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,.5);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:14px';
  const optsHtml = Array.from(sel.options).map(o => {
    const val = String(o.value);
    const active = val === curVal;
    const ic = icons[val] || 'fa-filter';
    const col = colors[val] || '#0f5c4e';
    return `<button type="button" data-st-val="${esc(val)}" style="width:100%;display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-radius:14px;border:1.5px solid ${active ? col : '#e2e8f0'};background:${active ? '#f0fdf9' : '#fff'};font-size:15px;font-weight:800;color:#0f172a;cursor:pointer">
      <span style="display:flex;align-items:center;gap:10px"><i class="fa-solid ${ic}" style="color:${col};width:20px;text-align:center"></i>${esc(o.text)}</span>
      ${active ? `<i class="fa-solid fa-circle-check" style="color:${col};font-size:18px"></i>` : '<span style="width:18px;height:18px;border-radius:50%;border:2px solid #cbd5e1;display:inline-block"></span>'}
    </button>`;
  }).join('');

  overlay.innerHTML = `
    <div style="width:100%;max-width:420px;background:#fff;border-radius:20px;padding:16px 14px 18px;box-shadow:0 20px 50px rgba(0,0,0,.22);direction:rtl">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
        <span style="font-size:16px;font-weight:900;color:#0f5c4e">تصفية حسب الحالة</span>
        <button type="button" id="stCloseBtn" style="width:34px;height:34px;border-radius:10px;border:0;background:#f1f5f9;color:#334155;font-size:18px;font-weight:800;cursor:pointer">&times;</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px">${optsHtml}</div>
    </div>`;
  document.body.appendChild(overlay);
  const close = () => { try { overlay.remove(); } catch (_) {} };
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  overlay.querySelector('#stCloseBtn').onclick = close;
  overlay.querySelectorAll('[data-st-val]').forEach(btn => {
    btn.onclick = () => {
      sel.value = btn.getAttribute('data-st-val');
      syncStatusFilterBtn(selectId, btnId);
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      close();
    };
  });
}
window.openStatusFilterPicker = openStatusFilterPicker;

function openClientReturnCart(clientId) {
  const cid = String(clientId || state.currentLedgerClientId || '');
  if (!cid || cid === 'c1') return warn('اختر زبوناً أولاً', 'سلة المرتجع متاحة للزبائن المسجلين.', 'info');
  const client = (state.clients || []).find(c => String(c.id) === cid);
  const rows = typeof getClientReturnableRows === 'function' ? getClientReturnableRows(cid) : [];
  if (!rows.length) {
    return Swal.fire({ icon: 'info', title: 'لا توجد أصناف قابلة للإرجاع', text: 'تم إرجاع كامل كميات الفواتير السابقة أو لا توجد فواتير نشطة لهذا الزبون.', confirmButtonColor: '#0F5C4E' });
  }

  const existing = document.getElementById('ashourReturnCartModal');
  if (existing) existing.remove();

  const qtyMap = new Map();
  const byInv = new Map();
  rows.forEach(r => {
    const k = String(r.invoiceId || '');
    if (!byInv.has(k)) byInv.set(k, []);
    byInv.get(k).push(r);
  });
  const curBal = getClientRawBalance(cid);

  const overlay = document.createElement('div');
  overlay.id = 'ashourReturnCartModal';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:10040;background:rgba(15,23,42,.58);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:12px';
  overlay.innerHTML = `
    <div style="width:100%;max-width:540px;max-height:92vh;background:#f8fafc;border-radius:20px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.25);direction:rtl" class="num-tabular">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 16px;background:linear-gradient(135deg,#b45309,#d97706);color:#fff">
        <div>
          <div style="font-weight:900;font-size:16px"><i class="fa-solid fa-rotate-left" style="margin-left:6px"></i>سلة المرتجع — ${esc(client ? client.name : '')}</div>
          <div style="font-size:11px;opacity:.92">الدين الحالي: <b>${fmtCur(curBal)}</b></div>
        </div>
        <button type="button" id="rcmCloseBtn" style="width:36px;height:36px;border-radius:10px;border:0;background:rgba(255,255,255,.2);color:#fff;font-size:20px;font-weight:800;cursor:pointer">&times;</button>
      </div>
      <div id="rcmBody" style="overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px;flex:1;-webkit-overflow-scrolling:touch"></div>
      <div style="background:#fff;border-top:1.5px solid #cbd5e1;padding:12px 14px 18px;box-shadow:0 -4px 16px rgba(0,0,0,.06)">
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;text-align:center;margin-bottom:10px">
          <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:6px"><div style="font-size:10px;color:#9a3412;font-weight:700">قيمة المرتجع</div><div id="rcmTotal" style="font-size:14px;font-weight:900;color:#c2410c">${fmtCur(0)}</div></div>
          <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:6px"><div style="font-size:10px;color:#991b1b;font-weight:700">الدين الآن</div><div style="font-size:14px;font-weight:900;color:#be123c">${fmtCur(curBal)}</div></div>
          <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;padding:6px"><div style="font-size:10px;color:#065f46;font-weight:700">الدين بعد الخصم</div><div id="rcmAfter" style="font-size:14px;font-weight:900;color:#0f5c4e">${fmtCur(curBal)}</div></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <button type="button" id="rcmCreditBtn" disabled style="min-height:46px;border-radius:12px;border:0;background:#0f5c4e;color:#fff;font-weight:900;font-size:13.5px;opacity:.45;cursor:pointer"><i class="fa-solid fa-file-invoice-dollar"></i> خصم من الدين</button>
          <button type="button" id="rcmCashBtn" disabled style="min-height:46px;border-radius:12px;border:0;background:#d97706;color:#fff;font-weight:900;font-size:13.5px;opacity:.45;cursor:pointer"><i class="fa-solid fa-money-bill-wave"></i> كاش من الصندوق</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const bodyEl = overlay.querySelector('#rcmBody');
  const totalEl = overlay.querySelector('#rcmTotal');
  const afterEl = overlay.querySelector('#rcmAfter');
  const creditBtn = overlay.querySelector('#rcmCreditBtn');
  const cashBtn = overlay.querySelector('#rcmCashBtn');
  const close = () => { try { overlay.remove(); } catch (_) {} };
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  overlay.querySelector('#rcmCloseBtn').onclick = close;

  function rowKey(r) { return r.key || (String(r.invoiceId) + '::' + String(r.productId) + '::' + String(r.unitPrice) + '::' + String(r.itemIndex || 0)); }
  function calcSum() {
    let s = 0;
    rows.forEach(r => {
      const q = toNum(qtyMap.get(rowKey(r)) || 0);
      if (q > 0) s = roundMoney(s + q * toNum(r.effectiveUnitPrice != null ? r.effectiveUnitPrice : r.netUnitPrice));
    });
    return s;
  }
  function updateBar() {
    const sum = calcSum();
    totalEl.textContent = fmtCur(sum);
    afterEl.textContent = fmtCur(roundMoney(curBal - sum));
    const dis = !(sum > 0);
    creditBtn.disabled = dis;
    cashBtn.disabled = dis;
    creditBtn.style.opacity = dis ? '.45' : '1';
    cashBtn.style.opacity = dis ? '.45' : '1';
  }

  let htmlParts = '';
  byInv.forEach((invRows, invId) => {
    const dt = invRows[0]?.invoiceDate || '';
    htmlParts += `<div style="background:#fff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden">
      <div style="background:#f1f5f9;padding:8px 12px;display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:800;color:#334155">
        <span><i class="fa-solid fa-receipt" style="color:#0f5c4e;margin-left:5px"></i>${esc(invId)}</span>
        <span style="color:#64748b;font-weight:600">${esc(dt)}</span>
      </div>
      <div style="padding:8px 10px;display:flex;flex-direction:column;gap:8px">`;
    invRows.forEach(r => {
      const rk = rowKey(r);
      htmlParts += `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:6px;border-bottom:1px dashed #e2e8f0">
        <div style="min-width:0;flex:1">
          <div style="font-size:13.5px;font-weight:800;color:#0f172a">${esc(r.name || r.productName || 'صنف')}</div>
          <div style="font-size:11px;color:#64748b">السعر بعد الخصم: <b style="color:#0f5c4e">${fmtCur(r.effectiveUnitPrice != null ? r.effectiveUnitPrice : r.netUnitPrice)}</b> • المتاح: <b>${fmt(r.availQty)}</b></div>
        </div>
        <div style="display:flex;align-items:center;gap:4px;flex-shrink:0">
          <button type="button" data-rcm-dec="${esc(rk)}" style="width:40px;height:40px;border-radius:10px;border:1px solid #fecaca;background:#fef2f2;color:#be123c;font-size:18px;font-weight:900;cursor:pointer">−</button>
          <input type="number" inputmode="decimal" min="0" max="${r.availQty}" step="any" data-rcm-inp="${esc(rk)}" value="0" style="width:52px;height:40px;text-align:center;border:1.5px solid #cbd5e1;border-radius:10px;font-size:14px;font-weight:900">
          <button type="button" data-rcm-inc="${esc(rk)}" data-rcm-max="${r.availQty}" style="width:40px;height:40px;border-radius:10px;border:1px solid #a7f3d0;background:#ecfdf5;color:#0f5c4e;font-size:18px;font-weight:900;cursor:pointer">+</button>
        </div>
      </div>`;
    });
    htmlParts += `</div></div>`;
  });
  bodyEl.innerHTML = htmlParts;

  const setQty = (rk, val) => {
    const r = rows.find(x => rowKey(x) === rk);
    if (!r) return;
    const clamped = Math.max(0, Math.min(toNum(r.availQty), roundMoney(toNum(val))));
    qtyMap.set(rk, clamped);
    const inp = bodyEl.querySelector(`[data-rcm-inp="${CSS.escape(rk)}"]`);
    if (inp) inp.value = clamped;
    updateBar();
  };
  bodyEl.querySelectorAll('[data-rcm-inc]').forEach(b => {
    b.onclick = () => { const rk = b.getAttribute('data-rcm-inc'); setQty(rk, (qtyMap.get(rk) || 0) + 1); };
  });
  bodyEl.querySelectorAll('[data-rcm-dec]').forEach(b => {
    b.onclick = () => { const rk = b.getAttribute('data-rcm-dec'); setQty(rk, (qtyMap.get(rk) || 0) - 1); };
  });
  bodyEl.querySelectorAll('[data-rcm-inp]').forEach(inp => {
    inp.oninput = () => setQty(inp.getAttribute('data-rcm-inp'), inp.value);
  });

  async function submitMode(refundType) {
    const selected = rows.map(r => ({ row: r, qty: toNum(qtyMap.get(rowKey(r)) || 0) })).filter(x => x.qty > 0);
    if (!selected.length) return;
    // Sync into global window._clientReturnCart so submitClientReturnCart uses exact validated accounting
    window._clientReturnCart = {};
    window._clientReturnCartClientId = cid;
    selected.forEach(x => {
      window._clientReturnCart[rowKey(x.row)] = x.qty;
    });
    close();
    if (typeof submitClientReturnCart === 'function') {
      await submitClientReturnCart(cid, refundType);
    }
  }
  creditBtn.onclick = () => submitMode('credit');
  cashBtn.onclick = () => submitMode('cash');
}
window.openClientReturnCart = openClientReturnCart;

/* =========================================================================
   v209 — التحديث الفوري لزر الطرح (−) ومنتقي التاريخ العربي الأنيق
   ========================================================================= */
function syncPosCardQtyInstant(productId) {
  const pid = String(productId || '');
  if (!pid) return;
  const grid = document.getElementById('posProductsGrid');
  if (!grid) return;
  const card = grid.querySelector(`[data-pos-product-id="${CSS.escape(pid)}"]`);
  if (!card) return;
  const qty = roundMoney(sumList(
    (state.cart || []).filter(it => it && !it.isQuickOnly && String(it.productId) === pid),
    it => toNum(it.qty)
  ));
  const inCart = qty > 0;
  const badge = card.querySelector('[data-pos-qty-badge]');
  if (badge) {
    badge.textContent = '×' + fmt(qty);
    badge.classList.toggle('hidden', !inCart);
  }
  const minusBtn = card.querySelector('[data-pos-minus-btn]');
  if (minusBtn) minusBtn.classList.toggle('hidden', !inCart);
  const plusBtn = card.querySelector('.pos-card-plus');
  if (plusBtn) {
    plusBtn.classList.toggle('bg-[#0F5C4E]', inCart);
    plusBtn.classList.toggle('text-white', inCart);
  }
  card.classList.toggle('border-[#0F5C4E]', inCart);
  card.classList.toggle('ring-2', inCart);
  card.classList.toggle('bg-emerald-50/35', inCart);
}
window.syncPosCardQtyInstant = syncPosCardQtyInstant;

function syncDatePickerBtn(inputId, btnId) {
  const inp = $(inputId);
  const btn = $(btnId);
  if (!inp || !btn) return;
  const span = btn.querySelector('[data-dp-val]');
  if (!span) return;
  const v = String(inp.value || '').trim();
  span.textContent = v ? v.replace(/-/g, '/') : (inputId.startsWith('invoice') ? 'الكل' : 'اختر التاريخ');
}
window.syncDatePickerBtn = syncDatePickerBtn;

function openArabicDatePicker(inputId, btnId, title) {
  const inp = $(inputId);
  if (!inp) return;
  const existing = document.getElementById('ashourDatePickerModal');
  if (existing) existing.remove();

  const today = new Date();
  const curParts = String(inp.value || '').split('-').map(Number);
  let viewYear = curParts[0] || today.getFullYear();
  let viewMonth = (curParts[1] ? curParts[1] - 1 : today.getMonth());
  const selectedIso = String(inp.value || '');

  const monthsAr = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  const daysAr = ['ح','ن','ث','ر','خ','ج','س'];
  const pad2 = (n) => String(n).padStart(2, '0');
  const toIso = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`;

  const overlay = document.createElement('div');
  overlay.id = 'ashourDatePickerModal';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:10060;background:rgba(15,23,42,.55);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:14px';
  overlay.innerHTML = `
    <div style="width:100%;max-width:340px;background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.25);direction:rtl" class="num-tabular">
      <div style="padding:12px 14px;background:linear-gradient(135deg,#0f5c4e,#147a67);color:#fff;display:flex;align-items:center;justify-content:space-between">
        <span style="font-weight:900;font-size:15px"><i class="fa-regular fa-calendar" style="margin-left:6px"></i>${esc(title || 'اختر التاريخ')}</span>
        <button type="button" id="dpClose" style="width:32px;height:32px;border-radius:9px;border:0;background:rgba(255,255,255,.2);color:#fff;font-size:18px;font-weight:800;cursor:pointer">&times;</button>
      </div>
      <div style="padding:10px 12px 6px;display:flex;flex-wrap:wrap;gap:6px;background:#f8fafc;border-bottom:1px solid #e2e8f0">
        <button type="button" data-dp-preset="today" style="flex:1;padding:6px 8px;border-radius:9px;border:1px solid #a7f3d0;background:#ecfdf5;color:#0f5c4e;font-size:11.5px;font-weight:800;cursor:pointer">اليوم</button>
        <button type="button" data-dp-preset="yesterday" style="flex:1;padding:6px 8px;border-radius:9px;border:1px solid #cbd5e1;background:#fff;color:#334155;font-size:11.5px;font-weight:800;cursor:pointer">أمس</button>
        <button type="button" data-dp-preset="month" style="flex:1;padding:6px 8px;border-radius:9px;border:1px solid #cbd5e1;background:#fff;color:#334155;font-size:11.5px;font-weight:800;cursor:pointer">بداية الشهر</button>
        <button type="button" data-dp-preset="clear" style="padding:6px 10px;border-radius:9px;border:1px solid #fecaca;background:#fef2f2;color:#be123c;font-size:11.5px;font-weight:800;cursor:pointer">مسح</button>
      </div>
      <div style="padding:10px 12px 14px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <button type="button" id="dpPrev" style="width:34px;height:34px;border-radius:10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:900;cursor:pointer">›</button>
          <span id="dpMonthLabel" style="font-size:14px;font-weight:900;color:#0f172a"></span>
          <button type="button" id="dpNext" style="width:34px;height:34px;border-radius:10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:900;cursor:pointer">‹</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center;font-size:11px;font-weight:800;color:#64748b;margin-bottom:4px">
          ${daysAr.map(d => `<div>${d}</div>`).join('')}
        </div>
        <div id="dpGrid" style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px"></div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const close = () => { try { overlay.remove(); } catch (_) {} };
  const applyIso = (iso) => {
    inp.value = iso;
    syncDatePickerBtn(inputId, btnId);
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    close();
  };
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  overlay.querySelector('#dpClose').onclick = close;
  overlay.querySelectorAll('[data-dp-preset]').forEach(b => {
    b.onclick = () => {
      const p = b.getAttribute('data-dp-preset');
      if (p === 'clear') return applyIso('');
      const d = new Date();
      if (p === 'yesterday') d.setDate(d.getDate() - 1);
      if (p === 'month') d.setDate(1);
      applyIso(toIso(d.getFullYear(), d.getMonth(), d.getDate()));
    };
  });

  const gridEl = overlay.querySelector('#dpGrid');
  const labelEl = overlay.querySelector('#dpMonthLabel');
  const drawCal = () => {
    labelEl.textContent = `${monthsAr[viewMonth]} ${viewYear}`;
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const todayIso = toIso(today.getFullYear(), today.getMonth(), today.getDate());
    let html = '';
    for (let i = 0; i < firstDay; i++) html += '<div></div>';
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = toIso(viewYear, viewMonth, d);
      const isSel = iso === selectedIso;
      const isToday = iso === todayIso;
      html += `<button type="button" data-dp-iso="${iso}" style="height:36px;border-radius:10px;border:${isToday && !isSel ? '1.5px solid #0f5c4e' : '0'};background:${isSel ? '#0f5c4e' : '#f8fafc'};color:${isSel ? '#fff' : '#0f172a'};font-weight:${isSel || isToday ? '900' : '700'};font-size:13px;cursor:pointer">${d}</button>`;
    }
    gridEl.innerHTML = html;
    gridEl.querySelectorAll('[data-dp-iso]').forEach(b => {
      b.onclick = () => applyIso(b.getAttribute('data-dp-iso'));
    });
  };
  overlay.querySelector('#dpPrev').onclick = () => {
    viewMonth--; if (viewMonth < 0) { viewMonth = 11; viewYear--; } drawCal();
  };
  overlay.querySelector('#dpNext').onclick = () => {
    viewMonth++; if (viewMonth > 11) { viewMonth = 0; viewYear++; } drawCal();
  };
  drawCal();
}
window.openArabicDatePicker = openArabicDatePicker;
