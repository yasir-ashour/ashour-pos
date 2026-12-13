/* updates.js — نسخة تلقائية خارج المتصفح (حُذف resetpin نهائياً) */
(function () {
  'use strict';
  // ⚠️ حُذف كود إعادة PIN نهائياً — التغيير فقط من الإعدادات.

  const AUTO_BACKUP_DAY_KEY = 'ashour_last_auto_export';
  const AUTO_BACKUP_PROMPT_KEY = 'ashour_backup_prompt_next';
  const DAY = 24 * 60 * 60 * 1000;

  async function saveAutoBackupToDisk() {
    if (typeof state !== 'object' || !state || !state.products) return;
    try {
      const obj = { ...state, _autoBackupAt: Date.now(), _autoBackupType: 'auto' };
      delete obj.pinHash; delete obj.pinSalt;
      const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
      const fname = `ashour_auto_backup_${new Date().toISOString().slice(0, 10)}.json`;

      if (window.showSaveFilePicker) {
        try {
          const handle = await window.showSaveFilePicker({ suggestedName: fname, types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }] });
          const w = await handle.createWritable();
          await w.write(blob); await w.close();
          localStorage.setItem(AUTO_BACKUP_DAY_KEY, String(Date.now()));
          if (typeof toast === 'function') toast('✅ نُسخ احتياطياً خارج المتصفح', 'success');
          return true;
        } catch (e) { if (e.name === 'AbortError') return false; }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = fname;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      localStorage.setItem(AUTO_BACKUP_DAY_KEY, String(Date.now()));
      if (typeof toast === 'function') toast('💾 تم تنزيل نسخة احتياطية', 'success');
      return true;
    } catch (err) { console.error('auto export error:', err); return false; }
  }

  function checkDailyAutoBackup() {
    const last = parseInt(localStorage.getItem(AUTO_BACKUP_DAY_KEY) || '0', 10);
    const nextPrompt = parseInt(localStorage.getItem(AUTO_BACKUP_PROMPT_KEY) || '0', 10);
    if (Date.now() < nextPrompt) return;
    if (Date.now() - last < DAY) return;
    if (typeof state !== 'object' || !state || !state.products) return;

    if (typeof AshourDB !== 'undefined' && AshourDB.saveBackup) AshourDB.saveBackup(state).catch(() => {});

    setTimeout(() => {
      if ((typeof Swal !== 'undefined' && Swal.isVisible()) || (state.cart && state.cart.length > 0)) return;
      Swal.fire({
        icon: 'info', title: '💾 نسخة احتياطية خارجية',
        html: `بياناتك محفوظة داخل المتصفح فقط.<br>لحماية من مسح البيانات أو تعطّل الجهاز:<br><b>نزّل نسخة الآن</b> (يُنصح بحفظها على Drive أو USB).<br><small class="text-slate-500">سنُذكّرك يومياً.</small>`,
        showCancelButton: true, confirmButtonText: 'تنزيل نسخة', cancelButtonText: 'تذكير لاحقاً (ساعة)',
        confirmButtonColor: '#0F5C4E', cancelButtonColor: '#64748b'
      }).then(r => {
        if (r.isConfirmed) saveAutoBackupToDisk();
        else localStorage.setItem(AUTO_BACKUP_PROMPT_KEY, String(Date.now() + 60 * 60 * 1000));
      });
    }, 5000);
  }

  const waitData = setInterval(() => {
    if (typeof state === 'object' && state && state.products) { clearInterval(waitData); checkDailyAutoBackup(); setInterval(checkDailyAutoBackup, 60 * 60 * 1000); }
  }, 1000);

  window.manualExternalBackup = saveAutoBackupToDisk;
})();
