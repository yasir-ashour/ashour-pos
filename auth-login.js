/* ==========================================================================
   auth-login.js — تسجيل الدخول بحساب Google (v91)
   يستبدل window.firebaseSignIn المعرّفة في index.html.

   طرق الدخول:
     1) زر Google الرسمي (FedCM على أندرويد = بدون تبويب جديد)
     2) الدخول عبر صفحة Google في نفس التبويب (OIDC implicit)
        لا يعتمد على نوافذ منبثقة ولا iframes ولا تخزين بين النطاقات
     3) نافذة Firebase التقليدية

   يسجّل أيضاً سجل تشخيص يظهر في النافذة، ويكتشف إعادة تحميل الصفحة أثناء الدخول.
   ========================================================================== */
(function () {
  'use strict';
  if (!window.firebase || !firebase.auth) return;

  var CLIENT_ID = '619934148936-c3sovf2ab81ku9mer5ecv9i7vhov2kta.apps.googleusercontent.com';
  var ALLOWED_EMAIL = 'ashour.ashour101010@gmail.com'; /* الحساب الوحيد المسموح له (نفس قواعد Firestore) */
  var LS_LOG = 'ashour_auth_log';
  var LS_PENDING = 'ashour_login_pending';
  var LS_OIDC = 'ashour_oidc_req';
  var PENDING_TTL = 10 * 60 * 1000;
  var OIDC_TTL = 15 * 60 * 1000;

  /* ---------- سجل التشخيص ---------- */
  var logLines = [];
  try { logLines = JSON.parse(localStorage.getItem(LS_LOG) || '[]') || []; } catch (e) { logLines = []; }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function stamp() { var d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
  function log(msg) {
    logLines.push(stamp() + ' ' + msg);
    if (logLines.length > 40) logLines = logLines.slice(-40);
    try { localStorage.setItem(LS_LOG, JSON.stringify(logLines)); } catch (e) {}
    try { console.log('[auth]', msg); } catch (e) {}
    var el = document.getElementById('auth_diag');
    if (el) { el.textContent = logLines.slice(-14).join('\n'); el.scrollTop = el.scrollHeight; }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function navType() {
    try { var e = performance.getEntriesByType('navigation')[0]; return e ? e.type : '?'; } catch (x) { return '?'; }
  }
  function onReady(fn) {
    if (document.readyState === 'complete') setTimeout(fn, 0);
    else window.addEventListener('load', function () { setTimeout(fn, 300); });
  }
  function setPending(on) {
    try { if (on) localStorage.setItem(LS_PENDING, String(Date.now())); else localStorage.removeItem(LS_PENDING); } catch (e) {}
  }
  function copyText(text, btn, doneLabel) {
    var label = btn ? btn.textContent : '';
    function done() { if (btn) { btn.textContent = doneLabel; setTimeout(function () { btn.textContent = label; }, 1500); } }
    function legacy() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
        done();
      } catch (e) {}
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, legacy);
    else legacy();
  }

  /* ---------- أدوات الرمز ---------- */
  function rand(bytes) {
    var a = new Uint8Array(bytes || 16);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function decodeJwt(token) {
    try {
      var part = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      while (part.length % 4) part += '=';
      var json = decodeURIComponent(Array.prototype.map.call(atob(part), function (c) {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(''));
      return JSON.parse(json);
    } catch (e) { return null; }
  }
  function redirectUri() { return location.origin + location.pathname.replace(/index\.html$/i, ''); }

  /* إن دخل المستخدم بحساب غير المسموح، نُظهر رسالة واضحة بدل فشل المزامنة بصمت */
  function guardAccount(res, via) {
    var u = res && res.user;
    var mail = String((u && u.email) || '').toLowerCase();
    if (!u || mail === ALLOWED_EMAIL) return res;
    log(via + ': حساب غير مسموح ' + mail + ' — تسجيل خروج');
    return firebase.auth().signOut().then(function () {
      var e = new Error('الحساب ' + mail + ' غير مسموح له. سجّل الدخول بالحساب ' + ALLOWED_EMAIL);
      e.code = 'auth/wrong-account';
      throw e;
    });
  }

  function signInWithIdToken(idToken, via) {
    log(via + ': signInWithCredential ...');
    var cred = firebase.auth.GoogleAuthProvider.credential(idToken);
    return firebase.auth().signInWithCredential(cred).then(function (res) {
      return guardAccount(res, via);
    }).then(function (res) {
      log(via + ': نجح الدخول ' + (res && res.user ? res.user.email : ''));
      return res;
    }, function (err) {
      log(via + ': فشل ' + (err && err.code) + ' | ' + (err && err.message));
      throw err;
    });
  }
  function wrapErr(err, hint) {
    var code = (err && err.code) || 'unknown';
    var raw = (err && err.message) || String(err || '');
    return { code: 'auth/google-signin-failed', message: (hint || 'فشل تسجيل الدخول') + ' [' + code + '] ' + raw };
  }

  /* ---------- الطريقة 2: صفحة Google في نفس التبويب ---------- */
  function startRedirectLogin() {
    var nonce = rand(16), state = rand(16), uri = redirectUri();
    try { localStorage.setItem(LS_OIDC, JSON.stringify({ nonce: nonce, state: state, t: Date.now(), uri: uri })); } catch (e) {}
    setPending(false);
    var q = [
      ['client_id', CLIENT_ID], ['redirect_uri', uri], ['response_type', 'id_token'],
      ['scope', 'openid email profile'], ['nonce', nonce], ['state', state], ['login_hint', ALLOWED_EMAIL]
    ].map(function (kv) { return kv[0] + '=' + encodeURIComponent(kv[1]); }).join('&');
    log('redirect: الذهاب إلى Google، رابط الرجوع ' + uri);
    window.location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q);
  }

  var returnedFromRedirect = false;
  log('--- فتح الصفحة --- wasDiscarded=' + (!!document.wasDiscarded) + ' nav=' + navType());

  (function handleReturn() {
    var h = location.hash || '';
    if (h.length < 2 || (h.indexOf('id_token=') === -1 && h.indexOf('error=') === -1)) return;
    var p;
    try { p = new URLSearchParams(h.replace(/^#/, '')); } catch (e) { return; }
    var idToken = p.get('id_token'), gErr = p.get('error');
    if (!idToken && !gErr) return;

    returnedFromRedirect = true;
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(LS_OIDC) || 'null'); localStorage.removeItem(LS_OIDC); } catch (e) {}
    try { history.replaceState(null, document.title, location.pathname + location.search); } catch (e) {}
    log('redirect: عدنا من Google ' + (gErr ? 'بخطأ ' + gErr : 'مع رمز'));

    function fail(msg) { return Promise.resolve({ error: msg }); }
    var outcome;
    if (gErr) {
      outcome = fail(gErr === 'access_denied' ? 'cancel' : gErr + (p.get('error_description') ? ': ' + p.get('error_description') : ''));
    } else if (!saved || saved.state !== p.get('state') || (Date.now() - (saved.t || 0)) > OIDC_TTL) {
      outcome = fail('انتهت صلاحية طلب الدخول أو لم يبدأ من هذا المتصفح. أعد المحاولة.');
    } else {
      var pl = decodeJwt(idToken) || {};
      if (pl.nonce !== saved.nonce) outcome = fail('رمز التحقق (nonce) غير مطابق.');
      else if (pl.aud !== CLIENT_ID) outcome = fail('الرمز صادر لتطبيق مختلف (aud).');
      else if (pl.exp && pl.exp * 1000 < Date.now()) outcome = fail('انتهت صلاحية الرمز، أعد المحاولة.');
      else outcome = signInWithIdToken(idToken, 'redirect').then(
        function (res) { return { ok: res }; },
        function (e) { return { error: wrapErr(e, 'رفض Firebase الرمز').message }; }
      );
    }

    onReady(function () {
      outcome.then(function (r) {
        if (!window.Swal) return;
        if (r.ok) {
          Swal.fire({
            icon: 'success', title: 'تم تسجيل الدخول',
            text: 'الحساب: ' + ((r.ok.user && r.ok.user.email) || '') + ' — أدخل رمز PIN للمتابعة.',
            confirmButtonText: 'حسناً', confirmButtonColor: '#0F5C4E'
          });
        } else if (r.error === 'cancel') {
          Swal.fire({ toast: true, position: 'top-end', icon: 'info', title: 'أُلغي تسجيل الدخول', showConfirmButton: false, timer: 2000 });
        } else {
          Swal.fire({ icon: 'error', title: 'فشل تسجيل الدخول', text: r.error, confirmButtonColor: '#0F5C4E' });
        }
      });
    });
  })();

  /* ---------- اكتشاف إعادة تحميل الصفحة أثناء الدخول ---------- */
  function showReloadNotice() {
    if (!window.Swal) return;
    Swal.fire({
      icon: 'info',
      title: 'لم يكتمل تسجيل الدخول',
      html: '<div style="font-size:13px;line-height:1.8;text-align:right">أُعيد تحميل الصفحة أثناء الدخول فضاعت النتيجة قبل وصولها للتطبيق (غالباً لأن Chrome أعاد تحميل التبويب الأصلي).<br>جرّب «الدخول عبر صفحة Google» فهي تعمل في نفس التبويب.</div>' +
        '<pre dir="ltr" style="text-align:left;font-size:10px;background:#f1f5f9;border-radius:8px;padding:8px;margin-top:10px;max-height:140px;overflow:auto;white-space:pre-wrap">' +
        esc(logLines.slice(-12).join('\n')) + '</pre>',
      showCancelButton: true,
      confirmButtonText: 'الدخول عبر صفحة Google',
      cancelButtonText: 'إغلاق',
      confirmButtonColor: '#0F5C4E'
    }).then(function (r) { if (r.isConfirmed) startRedirectLogin(); });
  }

  (function checkPending() {
    var ts = 0;
    try { ts = Number(localStorage.getItem(LS_PENDING)) || 0; } catch (e) {}
    if (!ts) return;
    setPending(false);
    if (returnedFromRedirect || (Date.now() - ts) > PENDING_TTL) return;
    var off = firebase.auth().onAuthStateChanged(function (u) {
      try { off(); } catch (e) {}
      if (!u) { log('تنبيه: أُعيد تحميل الصفحة أثناء الدخول'); onReady(showReloadNotice); }
    });
  })();

  try {
    firebase.auth().onAuthStateChanged(function (u) { log('حالة الحساب: ' + (u ? u.email : 'غير مسجّل')); });
  } catch (e) {}

  /* ---------- الطريقة 1: زر Google ---------- */
  var gisReady = false;
  var active = null;

  function onGisCredential(resp) {
    log('GIS: وصلت استجابة، credential=' + (resp && resp.credential ? 'نعم' : 'لا'));
    var cur = active;
    if (!resp || !resp.credential) {
      if (cur) cur.fail({ code: 'auth/gis-no-credential', message: 'لم يصل رمز التحقق من Google.' });
      return;
    }
    var st = document.getElementById('g_signin_status');
    if (st) st.textContent = 'جاري إتمام الدخول...';
    signInWithIdToken(resp.credential, 'GIS').then(function (res) {
      if (cur) cur.ok(res);
    }, function (e) {
      if (cur) cur.fail(wrapErr(e, 'فشل التحقق من Google'));
      else if (window.Swal) Swal.fire({ icon: 'error', title: 'فشل تسجيل الدخول', text: wrapErr(e).message, confirmButtonColor: '#0F5C4E' });
    });
  }

  function initGis() {
    if (gisReady) return true;
    if (!(window.google && google.accounts && google.accounts.id)) return false;
    try {
      google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: onGisCredential,
        auto_select: false,
        cancel_on_tap_outside: true,
        itp_support: true,
        use_fedcm_for_prompt: true,
        use_fedcm_for_button: true
      });
      gisReady = true;
      log('GIS: تمت التهيئة (FedCM للزر)');
      return true;
    } catch (e) {
      log('GIS: فشل التهيئة ' + (e && e.message));
      return false;
    }
  }

  /* ---------- نافذة الدخول ---------- */
  window.firebaseSignIn = function () {
    return new Promise(function (resolve, reject) {
      var settled = false;
      function ok(res) { if (settled) return; settled = true; setPending(false); active = null; try { Swal.close(); } catch (e) {} resolve(res); }
      function fail(err) { if (settled) return; settled = true; setPending(false); active = null; try { Swal.close(); } catch (e) {} reject(err); }

      if (!window.Swal) {
        return firebase.auth().signInWithPopup(window.googleProvider).then(ok, fail);
      }

      active = { ok: ok, fail: fail };
      setPending(true);
      log('فتح نافذة الدخول');

      var btnCss = 'width:100%;border-radius:10px;font-size:14px;cursor:pointer;';
      Swal.fire({
        title: 'تسجيل الدخول بـ Google',
        html:
          '<div style="font-size:13px;color:#475569;margin-bottom:6px">اختر طريقة الدخول:</div>' +
          '<div id="g_signin_btn_wrap" style="display:flex;justify-content:center;min-height:48px;margin:6px 0"></div>' +
          '<div id="g_signin_status" style="font-size:12px;color:#64748b;margin:4px 0 12px">جارٍ تحميل زر Google...</div>' +
          '<button type="button" id="g_redirect_btn" style="' + btnCss + 'background:#0F5C4E;color:#fff;border:0;padding:11px 12px;font-weight:700;margin-bottom:8px">الدخول عبر صفحة Google (نفس الصفحة)</button>' +
          '<button type="button" id="g_popup_fallback_btn" style="' + btnCss + 'background:#f1f5f9;color:#334155;border:1px solid #cbd5e1;padding:9px 12px;font-size:13px">النافذة التقليدية (Firebase)</button>' +
          '<details style="margin-top:12px;text-align:right">' +
            '<summary style="cursor:pointer;font-size:12px;color:#64748b">معلومات الإعداد والتشخيص</summary>' +
            '<div style="font-size:11px;color:#475569;margin:8px 0 4px">رابط الرجوع المطلوب تسجيله في Google Cloud (Authorized redirect URIs):</div>' +
            '<input id="g_redirect_uri" readonly dir="ltr" style="width:100%;font-size:11px;padding:6px;border:1px solid #cbd5e1;border-radius:8px;box-sizing:border-box">' +
            '<button type="button" id="g_copy_uri" style="' + btnCss + 'background:#e2e8f0;color:#334155;border:0;padding:6px;font-size:12px;margin:6px 0">نسخ الرابط</button>' +
            '<pre id="auth_diag" dir="ltr" style="text-align:left;font-size:10px;background:#f1f5f9;border-radius:8px;padding:8px;margin:6px 0;max-height:140px;overflow:auto;white-space:pre-wrap"></pre>' +
            '<button type="button" id="g_copy_log" style="' + btnCss + 'background:#e2e8f0;color:#334155;border:0;padding:6px;font-size:12px">نسخ السجل</button>' +
          '</details>',
        showConfirmButton: false,
        showCancelButton: true,
        cancelButtonText: 'إلغاء',
        allowOutsideClick: false,
        didOpen: function () {
          var statusEl = document.getElementById('g_signin_status');
          var wrap = document.getElementById('g_signin_btn_wrap');
          var uriEl = document.getElementById('g_redirect_uri');
          var diagEl = document.getElementById('auth_diag');
          if (uriEl) uriEl.value = redirectUri();
          if (diagEl) diagEl.textContent = logLines.slice(-14).join('\n');

          var rb = document.getElementById('g_redirect_btn');
          if (rb) rb.onclick = function () { settled = true; active = null; startRedirectLogin(); };

          var pb = document.getElementById('g_popup_fallback_btn');
          if (pb) pb.onclick = function () {
            log('popup: بدء signInWithPopup');
            try { window.googleProvider.setCustomParameters({ login_hint: ALLOWED_EMAIL }); } catch (e) {}
            firebase.auth().signInWithPopup(window.googleProvider).then(function (res) {
              return guardAccount(res, 'popup');
            }).then(function (res) {
              log('popup: نجح'); ok(res);
            }, function (err) {
              log('popup: فشل ' + (err && err.code));
              if (err && err.code === 'auth/popup-closed-by-user') {
                fail({ code: 'auth/cross-domain-blocked', message: 'أُغلقت النافذة قبل وصول الجلسة للتطبيق. استخدم «الدخول عبر صفحة Google (نفس الصفحة)».' });
              } else fail(err);
            });
          };

          var cu = document.getElementById('g_copy_uri');
          if (cu) cu.onclick = function () { copyText(redirectUri(), cu, 'تم النسخ ✓'); };
          var cl = document.getElementById('g_copy_log');
          if (cl) cl.onclick = function () { copyText(logLines.join('\n'), cl, 'تم النسخ ✓'); };

          var tries = 0;
          (function waitGis() {
            if (settled) return;
            if (initGis()) {
              try {
                google.accounts.id.renderButton(wrap, {
                  type: 'standard', theme: 'outline', size: 'large',
                  text: 'signin_with', shape: 'rectangular', width: 260, locale: 'ar'
                });
                if (statusEl) statusEl.textContent = 'اختر حسابك من الزر أعلاه، أو استخدم الطريقة التالية إن لم ينجح.';
                log('GIS: عُرض الزر');
              } catch (e) {
                if (statusEl) statusEl.textContent = 'تعذر عرض زر Google: ' + (e && e.message ? e.message : e);
                log('GIS: تعذر عرض الزر ' + (e && e.message));
              }
              return;
            }
            if (++tries > 40) {
              if (statusEl) statusEl.textContent = 'تعذر تحميل مكتبة Google. استخدم «الدخول عبر صفحة Google».';
              log('GIS: لم تُحمَّل المكتبة');
              return;
            }
            setTimeout(waitGis, 150);
          })();
        }
      }).then(function (result) {
        if (!settled && result && result.isDismissed) {
          log('أُغلقت نافذة الدخول');
          fail({ code: 'auth/modal-cancelled' });
        }
      });
    });
  };

  window.showAuthDiag = function () {
    if (!window.Swal) return;
    Swal.fire({
      title: 'سجل تسجيل الدخول',
      html: '<pre dir="ltr" style="text-align:left;font-size:11px;white-space:pre-wrap;max-height:50vh;overflow:auto">' + esc(logLines.join('\n')) + '</pre>',
      confirmButtonText: 'إغلاق', confirmButtonColor: '#0F5C4E'
    });
  };
  window.startGoogleRedirectLogin = startRedirectLogin;
})();
