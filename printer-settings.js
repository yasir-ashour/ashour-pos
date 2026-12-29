/* Ashour POS — printer profiles and shared document printing */
(function () {
  'use strict';
  const TYPES = {
    sale: 'فاتورة البيع',
    purchase: 'فاتورة الشراء',
    payment: 'وصل التسديد',
    returns: 'إيصال المرتجع'
  };
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clone = (v) => JSON.parse(JSON.stringify(v));
  function defaults() {
    const make = (footer) => ({ fontSize: 13, showLogo: true, showContact: true, header: '', footer: footer });
    return {
      version: 1,
      templates: {
        sale: make('شكراً لتعاملكم معنا'),
        purchase: make('تم الاستلام — مركز عاشور'),
        payment: make('شكراً لتعاملكم معنا'),
        returns: make('شكراً لتعاملكم معنا')
      }
    };
  }
  function settings() {
    if (typeof state === 'undefined') return defaults();
    if (!state.printSettings || typeof state.printSettings !== 'object') state.printSettings = defaults();
    const d = defaults();
    Object.keys(TYPES).forEach((k) => {
      if (!state.printSettings.templates || typeof state.printSettings.templates !== 'object') state.printSettings.templates = {};
      state.printSettings.templates[k] = Object.assign({}, d.templates[k], state.printSettings.templates[k] || {});
      state.printSettings.templates[k].fontSize = Math.max(10, Math.min(22, Number(state.printSettings.templates[k].fontSize) || 13));
    });
    state.printSettings.version = 1;
    return state.printSettings;
  }
  let activeType = 'sale';
  function activeProfile() { return settings().templates[activeType] || settings().templates.sale; }
  function applyExistingProfiles() {
    const s = settings(), sale = s.templates.sale, pay = s.templates.payment;
    let style = $('ashourPrinterDynamicStyle');
    if (!style) { style = document.createElement('style'); style.id = 'ashourPrinterDynamicStyle'; document.head.appendChild(style); }
    const saleWidth = Number(state.printerWidth) === 58 ? '51mm' : '69mm';
    const payWidth = Number(state.printerWidth) === 58 ? '45mm' : '66mm';
    const payZoom = Math.max(.8, Math.min(1.7, Number(pay.fontSize || 13) / 13));
    style.textContent =
      '@media print {@page{size:' + (Number(state.printerWidth) === 58 ? '58mm' : '80mm') + ' auto;margin:0}' +
      '#printableReceipt{zoom:' + Math.max(.8, Math.min(1.7, Number(sale.fontSize || 13) / 13)) + '!important;font-size:' + Number(sale.fontSize || 13) + 'px!important;max-width:' + saleWidth + '!important;width:' + saleWidth + '!important;margin:0 auto!important;position:relative!important;left:-2mm!important;right:auto!important;transform:none!important;box-sizing:border-box!important;}' +
      '#printableReceipt img{display:' + (sale.showLogo ? 'block' : 'none') + '!important;}' +
      '#printablePaymentReceipt{zoom:' + payZoom + '!important;width:' + payWidth + '!important;max-width:' + payWidth + '!important;margin-left:auto!important;margin-right:auto!important;position:static!important;left:auto!important;right:auto!important;transform:none!important;box-sizing:border-box!important;}' +
      '#printablePaymentReceipt img{display:' + (pay.showLogo ? 'block' : 'none') + '!important;}' +
      '}';
    const sh = $('recCustomHeader'); if (sh) { sh.textContent = sale.header || ''; sh.classList.toggle('hidden', !sale.header); }
    const sf = $('recFooterTagline'); if (sf) sf.textContent = sale.footer || '';
    const pc = $('prStoreContact');
    if (pc) {
      const info = state.storeInfo || {};
      pc.textContent = pay.showContact ? [info.phone ? 'هاتف: ' + info.phone : '', info.address || ''].filter(Boolean).join(' • ') : '';
      pc.classList.toggle('hidden', !pay.showContact || !pc.textContent);
    }
    const ph = $('prCustomHeader'); if (ph) { ph.textContent = pay.header || ''; ph.classList.toggle('hidden', !pay.header); }
    const pf = $('prCustomFooter'); if (pf) { pf.textContent = pay.footer || ''; pf.classList.toggle('hidden', !pay.footer); }
    const contact = $('recStorePhone');
    const address = $('recStoreAddress');
    if (contact) contact.style.display = sale.showContact ? '' : 'none';
    if (address) address.style.display = sale.showContact ? '' : 'none';
  }
  function renderEditor() {
    const p = activeProfile();
    if ($('ashourPrintType')) $('ashourPrintType').value = activeType;
    if ($('ashourPrintFont')) $('ashourPrintFont').value = String(p.fontSize);
    if ($('ashourPrintLogo')) $('ashourPrintLogo').checked = !!p.showLogo;
    if ($('ashourPrintContact')) $('ashourPrintContact').checked = !!p.showContact;
    if ($('ashourPrintHeader')) $('ashourPrintHeader').value = p.header || '';
    if ($('ashourPrintFooter')) $('ashourPrintFooter').value = p.footer || '';
    renderPreview();
  }
  function renderPreview() {
    const p = activeProfile(), el = $('ashourPrintPreview');
    if (!el) return;
    el.style.fontSize = p.fontSize + 'px';
    el.innerHTML =
      '<div style="text-align:center;font-weight:900">' + esc((state.storeInfo && state.storeInfo.name) || 'مركز عاشور') + '</div>' +
      (p.header ? '<div style="text-align:center;border-block:1px dashed #888;padding:5px;margin:5px 0">' + esc(p.header) + '</div>' : '') +
      '<div style="text-align:center;font-weight:800;margin:8px 0">' + esc(TYPES[activeType]) + '</div>' +
      '<div style="display:flex;justify-content:space-between"><span>رقم المستند</span><b>000123</b></div>' +
      '<div style="display:flex;justify-content:space-between"><span>التاريخ</span><b>2026/12/27</b></div>' +
      '<hr style="border-top:1px dashed #888;margin:8px 0">' +
      '<div style="display:flex;justify-content:space-between"><span>صنف تجريبي</span><b>1 × 10</b></div>' +
      '<div style="display:flex;justify-content:space-between;font-weight:900;border-top:2px solid #222;margin-top:8px;padding-top:7px"><span>الإجمالي</span><b>10</b></div>' +
      (p.footer ? '<div style="text-align:center;border-top:1px dashed #888;margin-top:8px;padding-top:7px">' + esc(p.footer) + '</div>' : '');
  }
  async function saveProfile() {
    const p = activeProfile();
    p.fontSize = Math.max(10, Math.min(22, Number($('ashourPrintFont') && $('ashourPrintFont').value) || 13));
    p.showLogo = !!($('ashourPrintLogo') && $('ashourPrintLogo').checked);
    p.showContact = !!($('ashourPrintContact') && $('ashourPrintContact').checked);
    p.header = String($('ashourPrintHeader') && $('ashourPrintHeader').value || '').trim().slice(0, 100);
    p.footer = String($('ashourPrintFooter') && $('ashourPrintFooter').value || '').trim().slice(0, 140);
    if (typeof saveToStorage === 'function') {
      const ok = await saveToStorage();
      if (ok === false) return;
    } else if (window.FireSync && window.FireSync.currentUser) {
      await window.FireSync.saveToCloud(state);
    }
    applyExistingProfiles();
    renderPreview();
    if (typeof toast === 'function') toast('تم حفظ تصميم ' + TYPES[activeType] + ' ومزامنة الإعدادات');
  }
  function mountPanel() {
    const view = $('view-settings');
    if (!view || $('ashourPrinterSettings')) return;
    let printStyle = $('ashourDocumentPrintStyle');
    if (!printStyle) {
      printStyle = document.createElement('style');
      printStyle.id = 'ashourDocumentPrintStyle';
      printStyle.textContent = '#ashourPrintDocumentRoot{display:none}@media print{@page{size:80mm auto;margin:0}body.ashour-print-document-mode>*:not(#ashourPrintDocumentRoot){display:none!important}body.ashour-print-document-mode #ashourPrintDocumentRoot{display:block!important;position:static!important;width:100%!important;margin:0!important;padding:0!important;background:#fff!important;color:#000!important}.ashour-print-paper{display:block!important;box-sizing:border-box!important;width:70mm!important;max-width:70mm!important;margin:0 auto!important;padding:3mm 2.5mm 6mm!important;overflow:hidden!important;background:#fff!important;color:#000!important;font-family:Cairo,Tahoma,Arial,sans-serif!important;line-height:1.45!important;direction:rtl!important;text-align:right!important}.ashour-print-paper h2,.ashour-print-paper h3{text-align:center;font-weight:900;margin:5px 0}.ashour-print-logo{display:block;width:52mm;max-width:80%;height:auto;margin:0 auto 5px}.ashour-print-custom,.ashour-print-footer{text-align:center;font-weight:800;border-block:1px dashed #888;padding:5px;margin:6px 0}.ashour-print-meta{display:flex;flex-direction:row;direction:ltr;justify-content:space-between;gap:6px;padding:3px 0;border-bottom:1px dotted #999;font-weight:700;text-align:left}.ashour-print-meta>*{direction:rtl;text-align:right;min-width:0}.ashour-print-paper table{width:100%;border-collapse:collapse;margin:8px 0;table-layout:fixed;direction:ltr}.ashour-print-paper th,.ashour-print-paper td{border:1px solid #111;padding:4px 2px;text-align:center;direction:rtl;unicode-bidi:plaintext;overflow-wrap:anywhere;word-break:normal}.ashour-print-paper th{font-weight:900}.ashour-print-total{display:flex;flex-direction:row;direction:ltr;justify-content:space-between;border:2px solid #111;padding:7px;margin-top:8px;font-weight:900}.ashour-print-total>*{direction:rtl;text-align:right}.ashour-print-notes{margin-top:7px;font-weight:700;direction:rtl;text-align:right}}';
      document.head.appendChild(printStyle);
    }
    const panel = document.createElement('section');
    panel.id = 'ashourPrinterSettings';
    panel.className = 'bg-white p-4 md:p-5 rounded-2xl border shadow-sm space-y-4';
    panel.innerHTML =
      '<div class="flex items-center justify-between gap-2 flex-wrap"><div><h3 class="text-lg font-extrabold text-ashour">إعدادات الطابعة وتصميم المستندات</h3><p class="text-xs text-slate-500 mt-1">تُحفظ الإعدادات في الحساب وتظهر على الأجهزة المتزامنة.</p></div><span class="text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full px-3 py-1 font-bold">إعداد موحّد</span></div>' +
      '<div class="grid grid-cols-1 md:grid-cols-2 gap-3">' +
      '<div><label class="block text-sm font-bold mb-1">نوع المستند</label><select id="ashourPrintType" class="w-full border rounded-xl p-3 bg-slate-50 text-sm font-bold"><option value="sale">فاتورة البيع</option><option value="purchase">فاتورة الشراء</option><option value="payment">وصل التسديد</option><option value="returns">إيصال المرتجع</option></select></div>' +
      '<div><label class="block text-sm font-bold mb-1">حجم الخط</label><select id="ashourPrintFont" class="w-full border rounded-xl p-3 bg-slate-50 text-sm font-bold"><option value="10">صغير جداً</option><option value="11">صغير</option><option value="12">متوسط صغير</option><option value="13">متوسط</option><option value="14">واضح</option><option value="15">كبير</option><option value="16">كبير جداً</option><option value="18">ضخم</option><option value="20">ضخم جداً</option><option value="22">أقصى حجم</option></select></div>' +
      '</div>' +
      '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm font-bold">' +
      '<label class="flex items-center gap-2 p-3 bg-slate-50 border rounded-xl"><input id="ashourPrintLogo" type="checkbox" class="w-5 h-5 accent-emerald-600"> إظهار شعار المركز</label>' +
      '<label class="flex items-center gap-2 p-3 bg-slate-50 border rounded-xl"><input id="ashourPrintContact" type="checkbox" class="w-5 h-5 accent-emerald-600"> إظهار بيانات الاتصال</label>' +
      '</div>' +
      '<div><label class="block text-sm font-bold mb-1">عبارة أعلى المستند</label><input id="ashourPrintHeader" maxlength="100" class="w-full border rounded-xl p-3 text-sm" placeholder="اختياري"></div>' +
      '<div><label class="block text-sm font-bold mb-1">عبارة أسفل المستند</label><input id="ashourPrintFooter" maxlength="140" class="w-full border rounded-xl p-3 text-sm" placeholder="شكراً لتعاملكم معنا"></div>' +
      '<div class="grid grid-cols-1 md:grid-cols-2 gap-3 items-start"><div class="flex flex-wrap gap-2"><button id="ashourPrintSave" type="button" class="bg-ashour text-white rounded-xl px-5 py-3 text-sm font-bold">حفظ التصميم</button><button id="ashourPrintPreviewBtn" type="button" class="bg-slate-100 text-slate-700 border rounded-xl px-4 py-3 text-sm font-bold">تحديث المعاينة</button></div><div class="border rounded-xl bg-slate-50 p-3"><div class="text-xs text-slate-500 font-bold mb-2 text-center">معاينة تقريبية</div><div id="ashourPrintPreview" class="bg-white border border-dashed border-slate-400 mx-auto p-3 max-w-[250px] min-h-[190px] text-black leading-relaxed"></div></div></div>' +
      '<p class="text-[11px] text-slate-500">المعاينة تقريبية؛ النتيجة النهائية تعتمد على تعريف الطابعة وإعداد حجم الورق في المتصفح. الطباعة من الهاتف تُرسل إلى اللابتوب ولا تطبع من الهاتف.</p>';
    view.appendChild(panel);
    $('ashourPrintType').addEventListener('change', function () { activeType = this.value; renderEditor(); });
    $('ashourPrintSave').addEventListener('click', saveProfile);
    $('ashourPrintPreviewBtn').addEventListener('click', renderPreview);
    ['ashourPrintFont','ashourPrintLogo','ashourPrintContact','ashourPrintHeader','ashourPrintFooter'].forEach((id) => $(id).addEventListener('input', () => {
      const p = activeProfile();
      if (id === 'ashourPrintFont') p.fontSize = Number($(id).value) || 13;
      if (id === 'ashourPrintLogo') p.showLogo = !!$(id).checked;
      if (id === 'ashourPrintContact') p.showContact = !!$(id).checked;
      if (id === 'ashourPrintHeader') p.header = $(id).value;
      if (id === 'ashourPrintFooter') p.footer = $(id).value;
      renderPreview();
    }));
    renderEditor();
  }
  function fmt(v) {
    try { return typeof fmtCur === 'function' ? fmtCur(Number(v) || 0) : String(Number(v) || 0); }
    catch (_) { return String(Number(v) || 0); }
  }
  function documentHtml(type, data) {
    const p = settings().templates[type] || settings().templates.sale;
    const info = state.storeInfo || {};
    const title = TYPES[type] || 'مستند';
    const rows = Array.isArray(data.items) ? data.items : [];
    const rowsHtml = rows.length ? rows.map((it) => {
      const name = it.name || it.productName || 'صنف';
      const qty = Number(it.qty) || 0;
      const price = Number(it.costPrice != null ? it.costPrice : (it.netUnitPrice != null ? it.netUnitPrice : it.unitPrice || it.price)) || 0;
      const total = Number(it.total != null ? it.total : (it.amount != null ? it.amount : qty * price)) || 0;
      return '<tr><td>' + esc(name) + '</td><td>' + esc(qty) + '</td><td>' + esc(fmt(price)) + '</td><td>' + esc(fmt(total)) + '</td></tr>';
    }).join('') : '<tr><td colspan="4">لا توجد تفاصيل أصناف</td></tr>';
    const total = Number(data.total != null ? data.total : data.amount) || 0;
    const paid = Number(data.paid) || 0;
    const remaining = Number(data.remaining != null ? data.remaining : (total - paid)) || 0;
    return '<div class="ashour-print-paper" style="font-size:' + p.fontSize + 'px">' +
      (p.showLogo ? '<img class="ashour-print-logo" src="./logo.png" alt="">' : '') +
      '<h2>' + esc(info.name || 'مركز عاشور') + '</h2>' +
      (p.header ? '<div class="ashour-print-custom">' + esc(p.header) + '</div>' : '') +
      (p.showContact && info.phone ? '<div>هاتف: ' + esc(info.phone) + '</div>' : '') +
      (p.showContact && info.address ? '<div>' + esc(info.address) + '</div>' : '') +
      '<h3>' + esc(title) + '</h3>' +
      '<div class="ashour-print-meta"><span>الرقم: ' + esc(data.code || data.id || '-') + '</span><span>التاريخ: ' + esc(data.date || '') + '</span></div>' +
      '<div class="ashour-print-meta"><span>الطرف: ' + esc(data.companyName || data.clientName || data.partyName || '-') + '</span></div>' +
      (data.invoiceId ? '<div class="ashour-print-meta">الفاتورة الأصلية: ' + esc(data.invoiceId) + '</div>' : '') +
      (data.settlement ? '<div class="ashour-print-meta"><span>طريقة التسوية</span><b>' + esc(data.settlement) + '</b></div>' : '') +
      '<table><thead><tr><th>الصنف</th><th>العدد</th><th>السعر</th><th>المجموع</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>' +
      '<div class="ashour-print-total"><span>الإجمالي</span><b>' + esc(fmt(total)) + '</b></div>' +
      (type === 'purchase' || type === 'sale' ? '<div class="ashour-print-meta"><span>المدفوع: ' + esc(fmt(paid)) + '</span><span>المتبقي: ' + esc(fmt(remaining)) + '</span></div>' : '') +
      (data.balance != null ? '<div class="ashour-print-meta"><span>الرصيد الحالي</span><b>' + esc(fmt(data.balance)) + '</b></div>' : '') +
      (data.notes ? '<div class="ashour-print-notes">ملاحظات: ' + esc(data.notes) + '</div>' : '') +
      '<div class="ashour-print-footer">' + esc(p.footer || '') + '</div></div>';
  }
  function cleanupRoot() {
    document.body.classList.remove('ashour-print-document-mode');
    const root = $('ashourPrintDocumentRoot');
    if (root) root.remove();
  }
  function printOnLaptop(type, data, onSuccess, onFail) {
    try {
      const _isDesk = typeof window.isAshourDesktopPrintHost === 'function' ? window.isAshourDesktopPrintHost() : (window.matchMedia('(min-width: 1025px)').matches && !/Android|iPhone|iPad|iPod|Mobile/i.test(String(navigator.userAgent || ''))); if (!_isDesk) {
        if (typeof onFail === 'function') onFail(new Error('الطباعة المركزية متاحة على اللابتوب فقط'));
        return false;
      }
      cleanupRoot();
      const root = document.createElement('div');
      root.id = 'ashourPrintDocumentRoot';
      root.innerHTML = documentHtml(type, data || {});
      const paper = root.querySelector('.ashour-print-paper');
      if (paper) {
        const narrow = Number(state.printerWidth) === 58;
        paper.style.width = narrow ? '49mm' : '70mm';
        paper.style.maxWidth = narrow ? '49mm' : '70mm';
        const style = $('ashourDocumentPrintStyle');
        if (style) style.textContent = style.textContent.replace(/@page\{size:[^;]+;/, '@page{size:' + (narrow ? '58mm' : '80mm') + ' auto;');
      }
      document.body.appendChild(root);
      document.body.classList.add('ashour-print-document-mode');
      let finished = false;
      const done = (ok) => {
        if (finished) return;
        finished = true;
        window.removeEventListener('afterprint', after);
        cleanupRoot();
        if (ok) { if (typeof onSuccess === 'function') onSuccess(); }
        else if (typeof onFail === 'function') onFail(new Error('تعذر فتح نافذة الطباعة'));
      };
      const after = () => setTimeout(() => done(true), 250);
      window.addEventListener('afterprint', after, { once: true });
      setTimeout(() => {
        try { window.print(); } catch (e) { done(false); }
        setTimeout(() => done(false), 180000);
      }, 180);
      return true;
    } catch (e) {
      cleanupRoot();
      if (typeof onFail === 'function') onFail(e);
      return false;
    }
  }
  async function dispatch(type, data) {
    const job = {
      id: 'ashour_' + type + '_' + Date.now(),
      printJobId: 'ashour_' + type + '_' + Date.now(),
      ts: Date.now(),
      isAshourDocument: true,
      printDocumentType: type,
      printDocumentData: clone(data || {})
    };
    if (typeof logPrintJob === 'function') logPrintJob(job, 'out', 'queued');
    let sent = false;
    try {
      if (window.FireSync && typeof window.FireSync.sendPrintJobToCloud === 'function') {
        sent = !!(await window.FireSync.sendPrintJobToCloud(job));
      }
    } catch (_) { sent = false; }
    if (sent) {
      if (typeof setPrintJobStatus === 'function') setPrintJobStatus(job.id, 'out', 'sent');
    } else {
      if (typeof queueLocalPrintJob === 'function') {
        queueLocalPrintJob(job);
        if (typeof setPrintJobStatus === 'function') setPrintJobStatus(job.id, 'out', 'queued');
      } else if (typeof setPrintJobStatus === 'function') setPrintJobStatus(job.id, 'out', 'failed');
    }
    if (typeof Swal !== 'undefined') {
      await Swal.fire({
        title: sent ? 'تم إرسال طلب الطباعة' : 'حُفظ طلب الطباعة محلياً',
        text: sent
          ? 'تم إرسال الطلب عبر الاتصال المتاح. تأكد من ظهوره على اللابتوب وأنه متصل بالطابعة.'
          : 'لم يصل تأكيد استلام من اللابتوب خلال المهلة؛ بقي الطلب محفوظاً في قائمة الانتظار. اترك صفحة النظام مفتوحة على اللابتوب ثم أعد الإرسال من سجل الطباعة.',
        icon: sent ? 'success' : 'warning',
        confirmButtonText: 'حسناً',
        confirmButtonColor: '#0F5C4E'
      });
    }
    return sent;
  }
  window.AshourPrinter = {
    settings: settings,
    apply: applyExistingProfiles,
    dispatch: dispatch,
    printOnLaptop: printOnLaptop,
    renderPreview: renderPreview
  };
  window.addEventListener('load', function () {
    setTimeout(function () {
      mountPanel();
      applyExistingProfiles();
      const originalSale = window.showReceiptModal;
      if (typeof originalSale === 'function' && !originalSale.__ashourPrinterWrapped) {
        const wrappedSale = function () {
          const result = originalSale.apply(this, arguments);
          applyExistingProfiles();
          return result;
        };
        wrappedSale.__ashourPrinterWrapped = true;
        window.showReceiptModal = wrappedSale;
      }
      const originalPayment = window.showPaymentReceiptModal;
      if (typeof originalPayment === 'function' && !originalPayment.__ashourPrinterWrapped) {
        const wrappedPayment = function () {
          const result = originalPayment.apply(this, arguments);
          applyExistingProfiles();
          return result;
        };
        wrappedPayment.__ashourPrinterWrapped = true;
        window.showPaymentReceiptModal = wrappedPayment;
      }
    }, 500);
  });
})();
