
/* upgrade.js — ترقية واجهة مركز عاشور (v79)
   ملف مستقل يُحمَّل بعد app.js مباشرة. لا يغيّر منطق الحفظ والمزامنة الموجود،
   ويستبدل فقط الواجهات والدوال المذكورة أدناه.
   يُنفَّذ مرة واحدة فقط حتى لو وُجد أكثر من سطر تحميل في الصفحة. */
(function () {
  'use strict';
  if (window.__ashourUpgradeLock) return;
  window.__ashourUpgradeLock = 'v214';
  const g = window, BUILD = 'v214';
  const $1 = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const $id = (id) => document.getElementById(id);
  const mk = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; };
  const n0 = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const vib = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (_) {} };
  const mq = (q) => { try { return !!g.matchMedia(q).matches; } catch (_) { return false; } };
  const coarse = () => mq('(pointer:coarse)');

  /* ====================== الأنماط ====================== */
  const CSS = `
#abNav{display:none;position:fixed;left:0;right:0;bottom:0;z-index:55;background:#fff;border-top:1px solid #e2e8f0;padding:4px 6px calc(4px + env(safe-area-inset-bottom,0px));box-shadow:0 -8px 22px rgba(15,23,42,.1);justify-content:space-around;gap:2px}
#abNav button{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:56px;border:0;background:transparent;color:#64748b;font-weight:800;font-size:11.5px;border-radius:14px;transition:color .2s,background .2s,transform .12s}
#abNav button i{font-size:21px;transition:transform .25s cubic-bezier(.3,1.6,.5,1)}
#abNav button.on{color:#0F5C4E;background:rgba(15,92,78,.1)}
#abNav button.on i{transform:translateY(-2px) scale(1.14)}
#abNav button:active{transform:scale(.93)}
html.dark #abNav{background:#1e293b;border-color:#334155}
html.dark #abNav button.on{color:#34d399;background:rgba(16,185,129,.16)}
@media (max-width:1279px){#abNav{display:flex}body{padding-bottom:calc(70px + env(safe-area-inset-bottom,0px))!important}.mobile-cart-bar{bottom:calc(66px + env(safe-area-inset-bottom,0px))!important}}
@media (min-width:1025px) and (max-width:1279px){.pos-v2-products,.pos-v2-cart{max-height:calc(100dvh - 180px)!important}}
/* إصلاح قصّ الجانب الأيسر: شريط الاختصارات والفئات كانا يوسّعان عمود الكاشير فوق عرض الشاشة */
.pos-v2-layout{grid-template-columns:minmax(0,1fr)!important}
@media (min-width:1025px){.pos-v2-layout{grid-template-columns:minmax(0,1fr) minmax(0,1fr)!important}}
main,.tab-view,.pos-v2-layout>*,.pos-v2-products,.pos-v2-products>*{min-width:0!important}
.pos-v2-products>*{max-width:100%}
#posCategoryFilter,.pos-v2-products .overflow-x-auto{max-width:100%}

@media (max-width:1279px){
.pos-v2-cart #cartItemsList .cart-item-row{flex-wrap:wrap;row-gap:8px;padding:12px 8px!important}
.pos-v2-cart #cartItemsList .cart-item-heading .cart-select-check{min-width:34px;min-height:34px;width:34px;height:34px}
.pos-v2-cart #cartItemsList .cart-item-heading .cart-select-check i{font-size:24px!important}
.pos-v2-cart #cartItemsList .cart-item-info{min-width:0;width:100%}
.pos-v2-cart #cartItemsList .cart-item-heading{gap:9px}
.pos-v2-cart #cartItemsList .cart-item-heading h5{flex:0 1 auto;min-width:0}
.pos-v2-cart #cartItemsList .cart-item-qty{font-size:13px;padding:3px 8px}
.pos-v2-cart #cartItemsList .cart-item-qty-controls{gap:8px!important}
.pos-v2-cart #cartItemsList .cart-item-row h5{font-size:17px!important;line-height:1.4;white-space:normal!important}
.pos-v2-cart #cartItemsList .cart-item-row .font-semibold{font-size:15px!important}
.pos-v2-cart #cartItemsList .cart-item-row .flex-grow .flex span{font-size:15px!important}
.pos-v2-cart #cartItemsList .qty-btn{min-width:48px!important;min-height:48px!important;width:48px!important;height:48px!important;font-size:26px!important;border-radius:14px!important}
.pos-v2-cart #cartItemsList input[type=number]{width:66px!important;height:48px!important;font-size:19px!important;border-radius:12px!important}
.pos-v2-cart #cartItemsList .cart-line-total{font-size:17px!important;min-width:0!important}
.pos-v2-cart .pos-cart-footer{font-size:15px}
.pos-v2-cart #posDiscount,.pos-v2-cart #posPaidAmount{font-size:17px!important;min-height:48px}
.pos-v2-cart #cartTotal{font-size:26px!important}
.pos-v2-cart .pos-cart-footer button{min-height:54px!important;font-size:15px!important}
.pos-v2-cart>div:first-child button{min-height:44px!important;font-size:14px!important;padding:0 14px!important}
.pos-v2-cart .cart-hide-btn{font-size:14px!important}
}
.ab-scan{display:inline-flex;align-items:center;gap:8px;background:#fbbf24;color:#422006;font-weight:900;border:0;border-radius:12px;padding:0 14px;box-shadow:0 2px 8px rgba(0,0,0,.25)}
.ab-scan:active{transform:scale(.94)}
.ab-fly{position:fixed;z-index:1100;background:#059669;color:#fff;font-weight:900;padding:8px 14px;border-radius:99px;box-shadow:0 8px 20px rgba(5,150,105,.45);pointer-events:none;font-size:15px;white-space:nowrap}
.ab-bump{animation:abBump .5s ease}
@keyframes abBump{0%{transform:scale(1)}35%{transform:scale(1.07)}100%{transform:scale(1)}}
.ab-new{outline:2px solid #10b981;box-shadow:0 0 0 4px rgba(16,185,129,.18)}

.abm{display:none;position:fixed;inset:0;z-index:8000;background:rgba(2,6,23,.62);backdrop-filter:blur(3px);align-items:flex-end;justify-content:center}
.swal2-container{z-index:20000!important}
#barcodeScannerModal{z-index:15000!important}
.abm.show{display:flex;animation:abFade .18s ease}
.abm-card{background:#fff;color:#0f172a;width:100%;max-width:480px;border-radius:26px 26px 0 0;padding:18px 16px calc(16px + env(safe-area-inset-bottom,0px));box-shadow:0 -16px 48px rgba(0,0,0,.35);max-height:94dvh;overflow:auto;animation:abUp .28s cubic-bezier(.2,.9,.3,1.1)}
@media (min-width:640px){.abm{align-items:center;padding:16px}.abm-card{border-radius:26px}}
@keyframes abFade{from{opacity:0}to{opacity:1}}
@keyframes abUp{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}
html.dark .abm-card{background:#1e293b;color:#e2e8f0}
.cf-h{display:flex;align-items:center;justify-content:space-between;font-size:20px;font-weight:900;margin-bottom:8px}
.cf-h button{border:0;background:transparent;font-size:30px;line-height:1;color:#94a3b8;min-width:44px;min-height:44px}

.qp-name{font-size:21px;font-weight:900;line-height:1.35;text-align:center}
.qp-price{text-align:center;color:#0F5C4E;font-weight:800;font-size:16px;margin:2px 0 12px}
html.dark .qp-price{color:#34d399}
.qp-row{display:flex;align-items:center;gap:10px;margin-bottom:10px}
.qp-pm{width:76px;height:76px;border-radius:22px;border:0;font-size:40px;font-weight:900;line-height:1;background:#e2e8f0;color:#0f172a;transition:transform .1s,background .2s}
.qp-pm:active{transform:scale(.88);background:#cbd5e1}
#qpInput{flex:1;min-width:0;width:100%;height:76px;text-align:center;font-size:42px;font-weight:900;border:2px solid #0F5C4E;border-radius:22px;background:#f0fdf4;color:#064e3b;font-family:inherit}
html.dark #qpInput{background:#064e3b;color:#d1fae5}
.qp-chips{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-bottom:10px}
.qp-chips button{min-width:56px;height:48px;border-radius:14px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:800;font-size:18px;color:#0f172a}
.qp-chips button:active{background:#d1fae5}
.qp-total{text-align:center;font-weight:800;font-size:16px;color:#475569;margin-bottom:10px}
.qp-add,.cf-go{width:100%;height:64px;border:0;border-radius:18px;background:linear-gradient(135deg,#059669,#0F5C4E);color:#fff;font-size:20px;font-weight:900;display:flex;align-items:center;justify-content:center;gap:10px;box-shadow:0 8px 20px rgba(5,150,105,.35);transition:transform .1s,opacity .2s}
.qp-add:active,.cf-go:active{transform:scale(.97)}
.cf-go:disabled{opacity:.4;box-shadow:none}
.qp-sec,.cf-sec{display:flex;gap:8px;margin-top:10px}
.qp-sec button,.cf-sec button{flex:1;height:52px;border-radius:14px;border:0;background:#e2e8f0;color:#334155;font-weight:800;font-size:16px}

.cf-l{display:block;font-size:13px;font-weight:800;color:#64748b;margin:8px 0 4px}
#cfClient{width:100%;height:52px;font-size:17px;font-weight:800;border-radius:14px;border:1px solid #cbd5e1;padding:0 12px;background:#f8fafc;color:#0f172a}
.cf-seg{display:flex;gap:8px}
.cf-seg button{flex:1;height:50px;border-radius:14px;border:2px solid #cbd5e1;background:#f8fafc;font-weight:900;font-size:17px;color:#475569}
.cf-seg button.on{border-color:#0F5C4E;background:#0F5C4E;color:#fff}
.cf-items{max-height:26dvh;overflow:auto;margin:10px 0;border:1px solid #e2e8f0;border-radius:14px}
.cf-it{display:grid;grid-template-columns:1fr auto;gap:2px 10px;padding:10px 12px;border-bottom:1px solid #f1f5f9}
.cf-it:last-child{border-bottom:0}
.cf-n{font-weight:900;font-size:17px}.cf-q{color:#64748b;font-weight:700;font-size:14px}.cf-t{grid-row:1/3;grid-column:2;align-self:center;font-weight:900;font-size:17px;color:#0F5C4E}
.cf-sum{display:grid;gap:4px;font-weight:800;font-size:16px;margin-bottom:8px}
.cf-sum div{display:flex;justify-content:space-between}
.cf-sum .big{font-size:26px;color:#0F5C4E;font-weight:900;border-top:1px dashed #cbd5e1;padding-top:6px;margin-top:2px}
.cf-pay{display:grid;gap:6px}
.cf-pay label{font-weight:800;font-size:14px;color:#64748b}
#cfPaid{height:54px;font-size:22px;font-weight:900;text-align:center;border-radius:14px;border:2px solid #cbd5e1;width:100%;background:#fff;color:#0f172a}
.cf-pb{display:flex;gap:8px}
.cf-pb button{flex:1;height:48px;border-radius:12px;border:0;font-weight:900;font-size:16px;color:#fff}
#cfFull{background:#059669}#cfDebt{background:#e11d48}
.cf-res{margin:10px 0;padding:10px 12px;border-radius:14px;font-weight:900;font-size:17px;background:#f1f5f9;color:#0f172a}
.cf-res.debt{background:#ffe4e6;color:#9f1239}.cf-res.chg{background:#d1fae5;color:#065f46}
.cf-warn{margin:8px 0;padding:10px 12px;border-radius:14px;background:#fef3c7;color:#92400e;font-weight:800;font-size:15px}
.cf-warn.bad{background:#ffe4e6;color:#9f1239}
.cf-chk{display:flex;gap:10px;align-items:center;margin-top:6px;font-size:16px}
.cf-chk input{width:24px;height:24px}
html.dark #cfClient,html.dark #cfPaid,html.dark .cf-seg button,html.dark .qp-chips button{background:#0f172a;color:#e2e8f0;border-color:#334155}
html.dark .cf-seg button.on{background:#0F5C4E;color:#fff}
html.dark .qp-pm,html.dark .qp-sec button,html.dark .cf-sec button,html.dark .rt-c button{background:#334155;color:#e2e8f0}
html.dark .cf-res{background:#0f172a;color:#e2e8f0}

.rt-card{display:block;width:100%;text-align:right;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:12px 14px;margin-bottom:8px;color:#0f172a;transition:transform .1s}
.rt-card:active{transform:scale(.98)}.rt-card.dis{opacity:.5}
.rt-card .t{display:flex;justify-content:space-between;font-weight:900;font-size:16px}
.rt-card .m{color:#64748b;font-weight:700;font-size:14px;margin-top:2px}
.rt-card .b{color:#0F5C4E;font-weight:800;font-size:14px;margin-top:4px}
html.dark .rt-card{background:#1e293b;border-color:#334155;color:#e2e8f0}
.rt-sub{color:#64748b;font-weight:700;font-size:14px;margin-bottom:6px}
.rt-l{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid #e2e8f0}
.rt-n{font-weight:900;font-size:16px;flex:1;min-width:0}
.rt-n small{display:block;color:#64748b;font-weight:600;font-size:12.5px}
.rt-c{display:flex;align-items:center;gap:8px}
.rt-c button{width:48px;height:48px;border-radius:14px;border:0;background:#e2e8f0;font-size:24px;font-weight:900;color:#0f172a}
.rt-c b{min-width:34px;text-align:center;font-size:20px}
.rt-tot{margin:12px 0;font-weight:900;font-size:19px;display:flex;justify-content:space-between}

.ab-del{background:#fee2e2;color:#be123c;border:0;border-radius:10px;min-width:44px;min-height:40px}
.inv-cards{display:none}.inv-c{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:12px;margin-bottom:10px}
.inv-c.off{opacity:.6}.inv-h{display:flex;justify-content:space-between;align-items:center;font-size:17px}
.inv-h span{padding:2px 10px;border-radius:99px;font-size:12px;font-weight:800}
.inv-m{color:#64748b;font-weight:700;font-size:14px;margin:4px 0 8px}
.inv-n{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;text-align:center;font-weight:900;font-size:14px}
.inv-n small{display:block;color:#64748b;font-weight:700;font-size:11px}
.inv-b{display:flex;gap:8px;margin-top:10px}
.inv-b button{flex:1;height:46px;border-radius:12px;border:0;background:#e2e8f0;color:#334155;font-weight:800;font-size:14px}
.inv-b button.d{background:#fee2e2;color:#be123c}
.inv-empty{text-align:center;color:#94a3b8;font-weight:800;padding:18px}
html.dark .inv-c{background:#1e293b;border-color:#334155}
html.dark .inv-b button{background:#334155;color:#e2e8f0}
@media (max-width:1023px){.inv-table-wrap{display:none!important}.inv-cards{display:block}}
.ab-banner{position:fixed;left:12px;right:12px;top:calc(10px + env(safe-area-inset-top,0px));z-index:1200;background:#0F5C4E;color:#fff;border-radius:16px;padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;font-weight:800;box-shadow:0 10px 30px rgba(0,0,0,.35)}
.ab-banner button{background:#fff;color:#0F5C4E;border:0;border-radius:10px;font-weight:900;padding:8px 14px;min-height:40px}

#pinOverlay{position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;padding:0;overflow:hidden;background:radial-gradient(120% 90% at 50% 0%,#14806c 0%,#0A3F35 46%,#06241f 100%)}
#pinOverlay.hidden{display:none!important}
#pinOverlay.pn-out{animation:pnOut .3s ease forwards}
@keyframes pnOut{to{opacity:0;transform:scale(1.06)}}
.pn-bg i{position:absolute;border-radius:50%;filter:blur(40px);opacity:.5;animation:pnFloat 12s ease-in-out infinite}
.pn-b1{width:340px;height:340px;background:#10b981;top:-90px;right:-80px}
.pn-b2{width:300px;height:300px;background:#d4af37;bottom:-110px;left:-90px;opacity:.28!important;animation-delay:-4s!important}
.pn-b3{width:220px;height:220px;background:#38bdf8;top:42%;left:-80px;opacity:.2!important;animation-delay:-8s!important}
@keyframes pnFloat{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(28px,-34px) scale(1.12)}}
.pn-card{position:relative;z-index:1;width:100%;max-width:400px;padding:clamp(14px,3.4vh,34px) 20px calc(clamp(14px,3.4vh,34px) + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;align-items:center;animation:pnIn .55s cubic-bezier(.2,.9,.3,1.15)}
@keyframes pnIn{from{opacity:0;transform:translateY(24px) scale(.96)}to{opacity:1;transform:none}}
.pn-logo{width:clamp(64px,10vh,88px);height:clamp(64px,10vh,88px);border-radius:28px;display:flex;align-items:center;justify-content:center;font-size:clamp(28px,4.6vh,40px);color:#d4af37;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.22);box-shadow:0 10px 30px rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.2);animation:pnPulse 2.8s ease-in-out infinite}
@keyframes pnPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.07)}}
.pn-title{color:#fff;font-weight:900;font-size:clamp(22px,3.8vh,30px);margin:clamp(8px,1.8vh,16px) 0 0;text-align:center}
.pn-sub{color:rgba(255,255,255,.75);font-size:15px;font-weight:700;margin:2px 0 0}
.pn-dots{display:flex;gap:18px;margin-top:clamp(12px,2.6vh,24px);height:26px;align-items:center}
#pinOverlay .pin-dot{display:block;width:20px;height:20px;border-radius:50%;border:2px solid rgba(255,255,255,.55);background:transparent;transition:background .15s,border-color .15s,transform .15s,box-shadow .15s}
#pinOverlay .pin-dot.filled{background:#fff;border-color:#fff;box-shadow:0 0 14px rgba(255,255,255,.65);transform:scale(1.12)}
#pinOverlay .pin-dot.pop{animation:pnPop .3s cubic-bezier(.3,1.8,.5,1)}
@keyframes pnPop{0%{transform:scale(.4)}60%{transform:scale(1.4)}100%{transform:scale(1.12)}}
#pinOverlay .pin-dot.bad{background:#fb7185;border-color:#fb7185;box-shadow:0 0 14px rgba(251,113,133,.8)}
#pinOverlay .pin-dot.ok{background:#34d399;border-color:#34d399;box-shadow:0 0 16px rgba(52,211,153,.9)}
.pn-err{color:#fecaca;font-weight:800;font-size:14px;min-height:20px;margin:8px 0 0;text-align:center}
.pn-err.hidden{display:block!important;visibility:hidden}
.pn-pad{display:grid;direction:ltr;--k:clamp(60px,min(21vw,10.4vh),88px);grid-template-columns:repeat(3,var(--k));gap:clamp(10px,1.9vh,18px) clamp(14px,4vw,24px);margin-top:clamp(10px,2.4vh,22px)}
.pn-k{position:relative;width:var(--k);height:var(--k);border-radius:50%;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.12);color:#fff;font-size:calc(var(--k) * .4);font-weight:700;font-family:'Inter','IBM Plex Sans Arabic',sans-serif;backdrop-filter:blur(8px);overflow:hidden;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:transform .12s,background .2s;padding:0;min-height:0}
.pn-k.fn{font-size:calc(var(--k) * .28);background:rgba(255,255,255,.06)}
.pn-k:active,.pn-k.down{transform:scale(.88);background:rgba(255,255,255,.34)}
.rt-search{display:flex;align-items:center;gap:8px;background:#fff;border:2px solid #cbd5e1;border-radius:16px;padding:0 10px;margin-bottom:6px}
.rt-search:focus-within{border-color:#0F5C4E;box-shadow:0 0 0 4px rgba(15,92,78,.12)}
.rt-search i{color:#64748b;font-size:18px}
.rt-search input{flex:1;min-width:0;height:54px;border:0!important;outline:0;background:transparent!important;font-size:17px!important;font-weight:700;color:#0f172a}
.rt-search button{width:44px;height:44px;border:0;border-radius:12px;background:#e2e8f0;font-size:24px;line-height:1;color:#475569}
.rt-count{font-size:13px;font-weight:800;color:#64748b;margin:0 4px 8px}
.rt-card .m2{color:#334155;font-weight:700;font-size:14px;margin-top:4px;line-height:1.5}
html.dark .rt-search{background:#0f172a;border-color:#334155}html.dark .rt-search input{color:#e2e8f0}html.dark .rt-card .m2{color:#cbd5e1}

/* ===== تكبير ووضوح للجوال (حتى 1023 بكسل) ===== */
@media (max-width:1023px){
html:not(.dark) .text-slate-400{color:#64748b!important}
html:not(.dark) .text-slate-500{color:#475569!important}
button,select{touch-action:manipulation}
input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]),select,textarea{font-size:16px!important}
input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]),select{min-height:46px}
button{min-height:44px}
[class*="text-[9px]"]{font-size:12px!important}
[class*="text-[10px]"]{font-size:12.5px!important}
[class*="text-[11px]"]{font-size:13.5px!important}
.text-xs{font-size:14px!important}
.text-sm{font-size:15.5px!important}
.ab-kbbar{display:none!important}
header #headerStoreName{font-size:18px!important}
header button,header .theme-toggle{min-width:46px;min-height:46px}
header .theme-toggle{width:46px;height:46px}
#syncStatus,#saveStatusIndicator{font-size:12.5px!important}
.pos-v2-products button{min-height:48px}
#quickEntryInput,#posSearch{min-height:52px!important}
.pos-v2-products .flex-wrap>button{font-size:15px!important;padding:0 16px!important}
#posCategoryFilter{min-height:70px;padding:10px!important}
.pos-cat-btn{font-size:15px!important;padding:0 18px!important;min-height:48px!important;border-radius:14px!important}
#posProductsGrid{gap:10px!important}
#posProductsGrid>div{min-height:128px!important;padding:12px!important;border-radius:16px!important}
#posProductsGrid h4{font-size:17.5px!important;line-height:1.35!important}
#posProductsGrid .border-t{padding-top:8px!important}
#posProductsGrid .border-t span{font-size:16.5px!important;font-weight:900!important}
#posProductsGrid .border-t>div{width:40px!important;height:40px!important;border-radius:12px!important}
#posProductsGrid .border-t>div i{font-size:16px!important}
.mobile-cart-bar button{min-height:62px!important;font-size:18px!important;border-radius:18px!important}
#abNav button{font-size:12.5px}#abNav button i{font-size:23px}
#productsTableBody td,#personDebtsTableBody td,#expensesTableBody td,#purchasesTableBody td{padding-top:13px!important;padding-bottom:13px!important;font-size:15.5px!important}
#productsTableBody button{min-width:48px;min-height:48px}
#clientsGrid button,#companiesGrid button,#ordersGrid button{min-height:48px;font-size:14.5px!important}
.rt-card .t{font-size:17px}.rt-card .m{font-size:15px}.rt-card .b{font-size:15px}
.swal2-popup{font-size:1.05rem!important;width:min(94vw,32em)!important}
.swal2-styled{min-height:50px;font-size:16.5px!important}
.swal2-input,.swal2-select,.swal2-textarea{font-size:17px!important;min-height:3em}
}

.pn-k::after{content:'';position:absolute;inset:0;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.6) 0,transparent 62%);opacity:0}
.pn-k.down::after{animation:pnRip .5s ease-out}
@keyframes pnRip{0%{opacity:.9;transform:scale(.3)}100%{opacity:0;transform:scale(1.4)}}
@media (prefers-reduced-motion:reduce){.pn-bg i,.pn-logo,.pn-card{animation:none}}
`;
  const st = document.createElement('style'); st.id = 'ab-upgrade-css'; st.textContent = CSS; document.head.appendChild(st);

  /* ====================== الصوت ====================== */
  let _ctx = null;
  const ac = () => { try { if (!_ctx) _ctx = new (g.AudioContext || g.webkitAudioContext)(); if (_ctx.state === 'suspended') _ctx.resume(); } catch (_) { _ctx = null; } return _ctx; };
  function tone(f, at, dur, vol, type) {
    const c = ac(); if (!c) return;
    try {
      const t = c.currentTime + (at || 0), o = c.createOscillator(), o2 = c.createOscillator(), gn = c.createGain(), g2 = c.createGain(), lp = c.createBiquadFilter();
      o.type = type || 'sine'; o2.type = 'triangle'; o.frequency.value = f; o2.frequency.value = f * 2;
      g2.gain.value = 0.22; lp.type = 'lowpass'; lp.frequency.value = 5200;
      o.connect(gn); o2.connect(g2); g2.connect(gn); gn.connect(lp); lp.connect(c.destination);
      gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.012); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
    } catch (_) {}
  }
  const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];
  const sKey = (d) => { tone(SCALE[d] || 523.25, 0, 0.32, 0.22); tone((SCALE[d] || 523.25) / 2, 0, 0.12, 0.08); };
  const sDel = () => { tone(392, 0, 0.1, 0.13); tone(330, 0.05, 0.12, 0.1); };
  const sClear = () => { tone(440, 0, 0.1, 0.12); tone(330, 0.06, 0.1, 0.1); tone(262, 0.12, 0.16, 0.1); };
  const sOk = () => { [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => tone(f, i * 0.075, i === 4 ? 0.6 : 0.28, 0.2)); };
  const sBad = () => { tone(196, 0, 0.2, 0.2, 'sawtooth'); tone(147, 0.15, 0.32, 0.2, 'sawtooth'); };

  /* ====================== شاشة الرمز PIN ====================== */
  let pinBusy = false, pinTimer = 0;
  function brand() {
    const t = $id('pnTitle'); if (!t) return;
    let n = ''; try { n = (state && state.storeInfo && state.storeInfo.name) || ''; } catch (_) {}
    t.textContent = n || 'مركز عاشور';
  }
  function buildPin() {
    const ov = $id('pinOverlay'); if (!ov) return;
    const hid = ov.classList.contains('hidden');
    ov.className = hid ? 'hidden' : '';
    const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => '<button type="button" class="pn-k" data-k="' + n + '" aria-label="' + n + '">' + n + '</button>').join('') +
      '<button type="button" class="pn-k fn" data-k="clr" aria-label="مسح">مسح</button><button type="button" class="pn-k" data-k="0" aria-label="0">0</button><button type="button" class="pn-k fn" data-k="del" aria-label="حذف رقم"><i class="fa-solid fa-delete-left"></i></button>';
    ov.innerHTML = '<div class="pn-bg"><i class="pn-b1"></i><i class="pn-b2"></i><i class="pn-b3"></i></div>' +
      '<div class="pn-card" id="pnCard"><div class="pn-logo" id="pnLogo"><i class="fa-solid fa-lock"></i></div><h2 class="pn-title" id="pnTitle">مركز عاشور</h2><p class="pn-sub">أدخل رمز الدخول</p>' +
      '<div id="pinDots" class="pn-dots"></div><p id="pinError" class="pn-err hidden">رمز PIN غير صحيح</p><div class="pn-pad" id="pnPad">' + keys + '</div></div>';
    const pad = $id('pnPad');
    const onKey = (e) => {
      const b = e.target.closest ? e.target.closest('.pn-k') : null; if (!b) return;
      e.preventDefault();
      b.classList.remove('down'); void b.offsetWidth; b.classList.add('down'); setTimeout(() => b.classList.remove('down'), 450);
      const k = b.dataset.k;
      if (k === 'del') pinDel(); else if (k === 'clr') pinClr(); else g.pressPin(k);
    };
    pad.addEventListener(g.PointerEvent ? 'pointerdown' : 'click', onKey);
    g.updatePinDots(); brand();
  }
  function pinDel() { if (pinBusy || !enteredPin.length) return; enteredPin = enteredPin.slice(0, -1); g.updatePinDots(); sDel(); vib(8); }
  function pinClr() { if (pinBusy || !enteredPin.length) return; g.clearPin(); sClear(); vib(12); }
  g.updatePinDots = function () {
    const c = $id('pinDots'); if (!c) return;
    if (c.children.length !== 4) c.innerHTML = '<i class="pin-dot"></i><i class="pin-dot"></i><i class="pin-dot"></i><i class="pin-dot"></i>';
    const n = enteredPin.length;
    Array.from(c.children).forEach((d, i) => {
      d.classList.toggle('filled', i < n); d.classList.remove('bad', 'ok');
      if (i === n - 1 && n > 0) { d.classList.remove('pop'); void d.offsetWidth; d.classList.add('pop'); }
    });
  };
  g.pressPin = function (n) {
    if (pinBusy || enteredPin.length >= 4) return;
    enteredPin += String(n);
    g.updatePinDots(); sKey(Number(n)); vib(10);
    if (enteredPin.length === 4) pinTimer = setTimeout(() => g.submitPin(), 170);
  };
  function pinFail() {
    const d = $id('pinDots'); sBad(); vib([60, 40, 90]);
    if (d) {
      $$('.pin-dot', d).forEach((x) => x.classList.add('bad'));
      d.classList.remove('animate-shake'); void d.offsetWidth; d.classList.add('animate-shake');
      setTimeout(() => d.classList.remove('animate-shake'), 450);
    }
    setTimeout(() => { g.clearPin(); pinBusy = false; }, 650);
  }
  function pinOk() {
    sOk(); vib(25);
    const ov = $id('pinOverlay'), d = $id('pinDots'), ic = $1('#pnLogo i');
    if (d) $$('.pin-dot', d).forEach((x) => { x.classList.remove('bad'); x.classList.add('ok'); });
    if (ic) ic.className = 'fa-solid fa-lock-open';
    setTimeout(() => {
      if (ov) ov.classList.add('pn-out');
      setTimeout(() => {
        if (ov) { ov.classList.add('hidden'); ov.classList.remove('pn-out'); }
        g.clearPin();
        try { resetAutoLock(); } catch (_) {}
        const q = $id('quickEntryInput'); if (q && !coarse()) q.focus();
        pinBusy = false;
      }, 300);
    }, 260);
  }
  g.submitPin = async function () {
    clearTimeout(pinTimer);
    if (pinBusy) return;
    const errEl = $id('pinError'); if (!errEl) return;
    errEl.classList.add('hidden');
    if (state.pinLockUntil && Date.now() < state.pinLockUntil) {
      showPinErrorTemporary('محاولات كثيرة. انتظر ' + Math.ceil((state.pinLockUntil - Date.now()) / 1000) + ' ثانية.');
      pinBusy = true; pinFail(); return;
    }
    if (enteredPin.length !== 4) { showPinErrorTemporary('الرمز يجب أن يكون 4 أرقام'); return; }
    pinBusy = true;
    try {
      const h = await hashPin(enteredPin, state.pinSalt);
      if (h === state.pinHash) { state.pinAttempts = 0; pinOk(); saveToStorage({ touchTime: false }); return; }
      state.pinAttempts = n0(state.pinAttempts) + 1;
      if (state.pinAttempts >= 5) { state.pinLockUntil = Date.now() + 30000; state.pinAttempts = 0; showPinErrorTemporary('قفل 30 ثانية.'); }
      else showPinErrorTemporary('رمز PIN غير صحيح');
      pinFail();
      saveToStorage({ touchTime: false });
    } catch (e) { pinBusy = false; console.error('pin', e); }
  };
  const origLock = g.lockApp;
  g.lockApp = function () {
    const r = origLock ? origLock.apply(this, arguments) : undefined;
    const ov = $id('pinOverlay'), card = $id('pnCard'), ic = $1('#pnLogo i');
    if (ov) ov.classList.remove('hidden', 'pn-out');
    if (ic) ic.className = 'fa-solid fa-lock';
    if (card) { card.style.animation = 'none'; void card.offsetWidth; card.style.animation = ''; }
    pinBusy = false; brand(); g.updatePinDots();
    return r;
  };

  /* ====================== الشريط السفلي + التحديث ====================== */
  const NAV_MORE = ['orders', 'purchases', 'companies', 'company-detail', 'debts', 'reports', 'settings'];
  function setNavActive(tab) {
    const t = tab === 'client-detail' ? 'clients' : (NAV_MORE.indexOf(tab) > -1 ? 'more' : tab);
    $$('#abNav [data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  }
  function buildNav() {
    $$('nav').forEach((n) => { if (n.id !== 'abNav' && /bottom-0/.test(n.className)) n.remove(); });
    if ($id('abNav')) return;
    const items = [['pos', 'fa-cash-register', 'الكاشير'], ['products', 'fa-box', 'المنتجات'], ['clients', 'fa-users', 'الزبائن'], ['invoices', 'fa-file-invoice', 'المبيعات'], ['more', 'fa-bars', 'المزيد']];
    const nav = mk('<nav id="abNav" aria-label="التنقل السفلي">' + items.map((x) => '<button type="button" data-t="' + x[0] + '"><i class="fa-solid ' + x[1] + '"></i><span>' + x[2] + '</span></button>').join('') + '</nav>');
    nav.addEventListener('click', (e) => {
      const b = e.target.closest('[data-t]'); if (!b) return; vib(8);
      if (b.dataset.t === 'more') g.openMobileMenu(); else g.switchTab(b.dataset.t);
    });
    document.body.appendChild(nav); setNavActive('pos');
  }
  const origSwitch = g.switchTab;
  g.switchTab = function (tabId) { const r = origSwitch.apply(this, arguments); setNavActive(tabId); return r; };

  g.forceAppUpdate = async function () {
    if (!navigator.onLine) return warn('لا يوجد إنترنت', 'التحديث يحتاج اتصالاً. حاول عند عودة الإنترنت.', 'info');
    const r = await Swal.fire({ icon: 'question', title: 'تحديث التطبيق', html: 'سيُحمَّل أحدث إصدار من الإنترنت.<br><b>بياناتك لن تُمسح.</b>', showCancelButton: true, confirmButtonText: 'حدّث الآن', cancelButtonText: 'إلغاء', confirmButtonColor: '#0F5C4E' });
    if (!r.isConfirmed) return;
    Swal.fire({ title: 'جاري التحديث...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
    try { if (g.AshourDB) await AshourDB.save(state); } catch (_) {}
    try { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map((x) => x.unregister())); } catch (_) {}
    try { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); } catch (_) {}
    location.replace(location.pathname + '?r=' + Date.now());
  };
  function updateExtras() {
    const box = $1('#mobileMenuPanel .pt-3');
    if (box && !$1('.ab-upd', box)) box.insertAdjacentHTML('beforeend', '<button type="button" class="ab-upd w-full text-right px-3 py-3 rounded-lg bg-white/10 hover:bg-white/20 flex items-center gap-3 text-white mt-2" onclick="forceAppUpdate();closeMobileMenu()"><i class="fa-solid fa-rotate w-5 text-center"></i> تحديث التطبيق <span style="margin-right:auto;font-size:12px;opacity:.7">' + BUILD + '</span></button>');
    const h = $1('#view-settings h2');
    if (h && !$id('abUpdCard')) h.insertAdjacentHTML('afterend', '<div id="abUpdCard" class="flex items-center justify-between gap-3 bg-slate-50 border rounded-xl p-3"><div><div class="font-bold text-sm">تحديث التطبيق</div><div class="text-xs text-slate-500">الإصدار ' + BUILD + ' — استخدمه إذا اختلف شكل التطبيق بين جهازين</div></div><button type="button" onclick="forceAppUpdate()" class="bg-ashour text-white px-4 py-2 rounded-xl text-sm font-bold shrink-0"><i class="fa-solid fa-rotate"></i> حدّث</button></div>');
  }
  function swWatch() {
    if (!('serviceWorker' in navigator)) return;
    const had = !!navigator.serviceWorker.controller; let shown = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!had || shown) return; shown = true;
      const b = mk('<div class="ab-banner"><span>تم تنزيل تحديث جديد للتطبيق</span><button type="button">أعد التحميل</button></div>');
      b.querySelector('button').addEventListener('click', () => location.reload());
      document.body.appendChild(b);
    });
  }

  /* ====================== السلة + لوحة العدد ====================== */
  function cartExtras() {
    const head = $1('.pos-v2-cart > div:first-child'); if (!head || $1('.ab-scan', head)) return;
    const b = mk('<button type="button" class="ab-scan" aria-label="مسح باركود للسلة"><i class="fa-solid fa-barcode"></i> مسح</button>');
    b.addEventListener('click', () => {
      g.__reopenCart = true;
      try { if (typeof g.toggleMobileCart === 'function') g.toggleMobileCart(false); } catch (_) {}
      g.openBarcodeScanner('quickEntryInput');
    });
    head.insertBefore(b, $1('.cart-hide-btn', head) || head.lastElementChild);
  }
  let pad = null;
  const padEl = () => $id('abQty');
  const padQty = () => Math.max(0.01, roundMoney(n0($id('qpInput').value) || 1));
  function padTotal() { if (g.__abQtyPad) $id('qpTotal').textContent = 'الإجمالي: ' + fmtCur(calcLineTotal(g.__abQtyPad.price, padQty())); }
  function padSet(v) { const el = $id('qpInput'); if (!el) return; el.value = String(Math.max(0.01, roundMoney(v))); padTotal(); }
  function padClose() {
    const m = padEl(); if (m) m.classList.remove('show');
    pad = null; g.__abQtyPad = null;
    if (g.__reopenCart && typeof g.toggleMobileCart === 'function') {
      g.__reopenCart = false;
      try { g.toggleMobileCart(true); } catch (_) {}
    }
    if (!coarse()) { const q = $id('quickEntryInput'); if (q) q.focus(); }
  }
  function buildPad() {
    if (padEl()) return;
    const m = mk('<div id="abQty" class="abm" role="dialog" aria-modal="true"><div class="abm-card"><div class="qp-name" id="qpName"></div><div class="qp-price" id="qpPrice"></div>' +
      '<div class="qp-row"><button type="button" class="qp-pm" data-d="-1" aria-label="إنقاص">−</button><input id="qpInput" type="number" inputmode="decimal" step="any" min="0" value="1" aria-label="العدد"><button type="button" class="qp-pm" data-d="1" aria-label="زيادة">+</button></div>' +
      '<div class="qp-chips">' + [1, 2, 3, 5, 10, 12, 24].map((n) => '<button type="button" data-v="' + n + '">' + n + '</button>').join('') + '</div><div class="qp-total" id="qpTotal"></div>' +
      '<button type="button" class="qp-add" id="qpAdd"><i class="fa-solid fa-cart-plus"></i> أضف للسلة</button>' +
      '<div class="qp-sec"><button type="button" id="qpMore" style="display:none">منتج جديد آخر</button><button type="button" id="qpCancel">إلغاء</button></div></div></div>');
    document.body.appendChild(m);
    m.addEventListener('click', (e) => {
      if (e.target === m) return padClose();
      const pm = e.target.closest('.qp-pm'), ch = e.target.closest('.qp-chips button');
      if (pm) { vib(8); const d = Number(pm.dataset.d); padSet(Math.max(d < 0 ? 1 : 0.01, roundMoney(padQty() + d))); }
      else if (ch) { vib(8); padSet(Number(ch.dataset.v)); }
    });
    $id('qpInput').addEventListener('input', () => {
      const val = String($id('qpInput').value || '').trim();
      if (val.length >= 6 && typeof g.findProductByCode === 'function' && g.findProductByCode(val)) {
        const prev = g.__abQtyPad && g.__abQtyPad.product;
        $id('qpInput').value = '1';
        padClose();
        if (prev) addProductQty(prev, 1);
        if (typeof g.deliverScannedCode === 'function') g.deliverScannedCode(val);
        return;
      }
      padTotal();
    });
    $id('qpAdd').onclick = function (e) { e.preventDefault(); e.stopPropagation(); padConfirm(); };
    $id('qpCancel').onclick = function (e) { e.preventDefault(); padClose(); };
    $id('qpMore').onclick = function () {
      const cat = g.__abQtyPad && g.__abQtyPad.product ? g.__abQtyPad.product.category : '';
      padClose(); suppressUntil = 0; g.openProductModal();
      const c = $id('prodCatInput'); if (c && cat) c.value = cat;
    };
    if (!g.__abPadKeys) {
      g.__abPadKeys = true;
      document.addEventListener('keydown', (e) => {
        if (!g.__abQtyPad) return;
        if (e.key === 'Enter') { e.preventDefault(); padConfirm(); }
        else if (e.key === 'Escape') { e.preventDefault(); padClose(); }
      });
    }
  }
  function openQtyPad(product, opts) {
    if (!product) return;
    buildPad();
    if (g.__abQtyPad && String(g.__abQtyPad.product.id) === String(product.id) && !(opts && opts.force)) {
      padSet(padQty() + 1);
      padEl().classList.add('show');
      return;
    }
    const res = resolveProductPricing(product, getSelectedPosClient(), state.posPriceOverride);
    pad = { product, price: res.price, more: !!(opts && opts.more) };
    g.__abQtyPad = pad;
    $id('qpName').textContent = product.name;
    $id('qpPrice').textContent = 'السعر: ' + fmtCur(res.price) + (res.label ? ' (' + res.label + ')' : '');
    $id('qpMore').style.display = pad.more ? '' : 'none';
    padSet(opts && opts.qty ? opts.qty : 1);
    padEl().classList.add('show');
    setTimeout(() => { const i = $id('qpInput'); if (i) { try { i.focus(); i.select(); } catch (_) {} } }, 60);
  }
  g.openQtyPad = openQtyPad;
  function addProductQty(product, qty) {
    if (typeof g.commitCartQty === 'function') return g.commitCartQty(product, qty);
    const ex = state.cart.find((i) => String(i.productId) === String(product.id) && !i.isQuickOnly);
    if (ex) ex.qty = roundMoney(n0(ex.qty) + qty); else state.cart.push({ productId: product.id, qty });
    playSound('add'); markCartEdited(product.id, true); autoSaveCart();
  }
  function padConfirm() {
    const cur = g.__abQtyPad || pad;
    if (!cur || !cur.product) return;
    const rawVal = String(($id('qpInput') || {}).value || '').trim();
    if (rawVal.length >= 6 && typeof g.findProductByCode === 'function' && g.findProductByCode(rawVal)) {
      padClose();
      addProductQty(cur.product, 1);
      if (typeof g.deliverScannedCode === 'function') g.deliverScannedCode(rawVal);
      return;
    }
    const qty = padQty(); if (!(qty > 0)) return;
    if (qty > 10000) { warn('تنبيه', 'الكمية المدخلة كبيرة جداً (أكثر من 10,000). يرجى التأكد.'); return; }
    const p = cur.product, from = $id('qpAdd').getBoundingClientRect();
    pad = null; g.__abQtyPad = null;
    const m = padEl(); if (m) m.classList.remove('show');
    vib(15);
    addProductQty(p, qty);
    fly(from, '+' + fmt(qty) + ' ' + p.name);
    if (g.__reopenCart && typeof g.toggleMobileCart === 'function') {
      g.__reopenCart = false;
      try { g.toggleMobileCart(true); } catch (_) {}
    }
    if (typeof toast === 'function') toast('تمت إضافة ' + fmt(qty) + ' × ' + p.name);
    if (!coarse()) { const q = $id('quickEntryInput'); if (q) setTimeout(() => q.focus(), 50); }
  }
  g.__abPadConfirm = padConfirm;
  function cartTarget() {
    const drawer = $1('.pos-v2-cart'), open = drawer && (drawer.classList.contains('mobile-cart-open') || mq('(min-width:1025px)'));
    const cand = open ? $id('cartItemsList') : $1('.mobile-cart-bar button');
    return cand && cand.getBoundingClientRect().width > 0 ? cand : null;
  }
  function fly(from, label) {
    const tg = cartTarget(); if (!tg) return;
    const b = tg.getBoundingClientRect(), chip = mk('<div class="ab-fly"></div>');
    chip.textContent = label;
    chip.style.left = (from.left + from.width / 2 - 60) + 'px'; chip.style.top = (from.top + from.height / 2 - 18) + 'px';
    document.body.appendChild(chip);
    const dx = b.left + b.width / 2 - (from.left + from.width / 2), dy = b.top + Math.min(b.height / 2, 80) - (from.top + from.height / 2);
    const done = () => { chip.remove(); tg.classList.remove('ab-bump'); void tg.offsetWidth; tg.classList.add('ab-bump'); setTimeout(() => tg.classList.remove('ab-bump'), 520); };
    if (chip.animate) chip.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.35)', opacity: 0.25 }], { duration: 620, easing: 'cubic-bezier(.2,.8,.2,1)' }).onfinish = done;
    else done();
  }
  g.handleQuickEntry = async function (ev) {
    if (!ev || ev.key !== 'Enter') return;
    const input = ev.target, rawCode = input && input.value != null ? String(input.value) : '';
    if (!rawCode.trim()) return;
    const clean = (typeof g.normScanCode === 'function') ? g.normScanCode(rawCode) : rawCode.replace(/[\r\n\t\s]+/g, '').trim();
    let code = clean, qty = 1, explicit = false;
    if (clean.includes('*')) { const p = clean.split('*'); code = p[0].trim(); qty = Math.max(0.01, Number(p[1]) || 1); explicit = true; }
    const product = (typeof g.findProductByCode === 'function') ? g.findProductByCode(code) : state.products.find((p) => {
      if (!p || p.isDeleted) return false;
      return splitBarcodes(p.barcode).includes(code) || String(p.sku || '').trim() === code || String(p.id || '').trim() === code;
    });
    if (input) input.value = '';
    if (!product) { playSound('error'); Swal.fire('غير موجود', 'هذا الباركود غير مسجل أو غير مطابق', 'warning'); if (input && input.focus) input.focus(); return; }
    const res = resolveProductPricing(product, getSelectedPosClient(), state.posPriceOverride);
    if (!(res.price > 0)) {
      playSound('error');
      Swal.fire({ icon: 'info', title: 'السعر غير محدد', text: 'حدّد سعر ' + product.name + ' أولاً.', confirmButtonColor: '#0F5C4E' }).then(() => g.openProductModal(product.id));
      return;
    }
    playSound('scan');
    if (explicit) { addProductQty(product, qty); toast('تمت إضافة ' + qty + ' × ' + product.name); if (input && input.focus && !coarse()) input.focus(); return; }
    if (g.__abQtyPad) {
      if (String(g.__abQtyPad.product.id) === String(product.id)) padSet(padQty() + 1);
      else { padConfirm(); openQtyPad(product); }
      return;
    }
    openQtyPad(product);
  };

  /* ====================== شاشة تأكيد الفاتورة ====================== */
  const origCheckout = g.checkoutPOS;
  let cfRes = null, checkoutRunning = false;
  function buildConfirm() {
    let m = $id('abCf');
    if (!m) {
      m = mk('<div id="abCf" class="abm" role="dialog" aria-modal="true"><div class="abm-card"><div class="cf-h"><span>تأكيد الفاتورة</span><button type="button" id="cfX" aria-label="إغلاق">&times;</button></div>' +
        '<label class="cf-l">الزبون</label><select id="cfClient" style="display:none"></select><button type="button" id="cfClientBtn" style="width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:11px 12px;border-radius:12px;border:1.5px solid #0f5c4e33;background:#f0fdf9;color:#0f5c4e;font-weight:800;font-size:14px;cursor:pointer;margin-bottom:8px;text-align:right"><span style="display:flex;align-items:center;gap:8px;min-width:0"><i class="fa-solid fa-user-check" style="color:#0f5c4e"></i><span id="cfClientBtnName" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">نقدي مباشر</span></span><span style="display:inline-flex;align-items:center;gap:4px;font-size:11px;background:#0f5c4e;color:#fff;padding:4px 8px;border-radius:8px;flex-shrink:0"><i class="fa-solid fa-magnifying-glass"></i> بحث / تغيير</span></button><label class="cf-l">نوع السعر</label><div class="cf-seg" id="cfSeg"><button type="button" data-m="retail">تجزئة</button><button type="button" data-m="wholesale">جملة</button></div>' +
        '<div id="cfWarn"></div><div class="cf-items" id="cfItems"></div><div class="cf-sum" id="cfSum"></div>' +
        '<div class="cf-pay"><label for="cfPaid">المدفوع</label><input id="cfPaid" type="number" inputmode="decimal" step="any" min="0" placeholder="كامل الإجمالي"><div class="cf-pb"><button type="button" id="cfFull">نقد كامل</button><button type="button" id="cfDebt">آجل</button></div></div>' +
        '<div class="cf-res" id="cfRes"></div><button type="button" class="cf-go" id="cfPrint"><i class="fa-solid fa-print"></i> حفظ وطباعة</button><div class="cf-sec"><button type="button" id="cfSave">حفظ فقط</button><button type="button" id="cfBack">رجوع</button></div></div></div>');
      document.body.appendChild(m);
    }
    const done = (v) => {
      m.classList.remove('show');
      const r = g.__abCfRes || cfRes;
      cfRes = null; g.__abCfRes = null;
      if (r) r(v);
    };
    g.__abCfDone = done;
    m.onclick = (e) => { if (e.target === m) done(null); };
    $id('cfX').onclick = () => done(null);
    $id('cfBack').onclick = () => done(null);
    $id('cfPrint').onclick = () => { if (!$id('cfPrint').disabled) done('print'); };
    $id('cfSave').onclick = () => { if (!$id('cfSave').disabled) done('save'); };
    $id('cfClient').onchange = (e) => { g.selectClientById(e.target.value, true); renderConfirm(); };
    if ($id('cfClientBtn')) $id('cfClientBtn').onclick = () => {
      const cur = getSelectedPosClient();
      if (typeof g.openClientPickerModal === 'function') {
        g.openClientPickerModal(cur ? cur.id : 'c1', (pickedId) => {
          $id('cfClient').value = String(pickedId);
          g.selectClientById(pickedId, true);
          renderConfirm();
        }, { includeCash: true, title: 'اختيار الزبون للفاتورة' });
      }
    };
    $id('cfSeg').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; applyPriceMode(b.dataset.m); renderConfirm(); };
    $id('cfPaid').oninput = (e) => { $id('posPaidAmount').value = e.target.value; updatePaymentSummaryPreview(); renderConfirm(); };
    $id('cfFull').onclick = () => { $id('cfPaid').value = ''; $id('posPaidAmount').value = ''; updatePaymentSummaryPreview(); renderConfirm(); };
    $id('cfDebt').onclick = () => { $id('cfPaid').value = '0'; $id('posPaidAmount').value = 0; updatePaymentSummaryPreview(); renderConfirm(); };
    m.onchange = (e) => { if (e.target.id === 'cfDiscOk') renderConfirm(true); };
    if (!g.__abCfKeys) {
      g.__abCfKeys = true;
      document.addEventListener('keydown', (e) => {
        if (!g.__abCfRes) return;
        if (e.key === 'Escape') g.__abCfDone(null);
        else if (e.key === 'Enter' && e.target.tagName !== 'SELECT' && !$id('cfPrint').disabled) { e.preventDefault(); g.__abCfDone('print'); }
      });
    }
  }
  function applyPriceMode(next) {
    const client = getSelectedPosClient();
    state.cart.forEach((item) => {
      if (item.isQuickOnly) return;
      const p = state.products.find((x) => String(x.id) === String(item.productId)); if (!p) return;
      const r = resolveProductPricing(p, client, next); if (r.price > 0) item.customPrice = r.price;
    });
    state.posPriceOverride = next; updatePosPriceUI(); renderPosProducts(); renderCart(); autoSaveCart();
  }
  function renderConfirm(keepWarn) {
    const client = getSelectedPosClient(), t = cartTotals(), mode = getActivePriceType();
    $id('cfClient').innerHTML = state.clients.filter((c) => c && !c.isDeleted).map((c) => '<option value="' + esc(c.id) + '"' + (String(c.id) === String(client.id) ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('');
    if ($id('cfClientBtnName')) { const _bal = (client && String(client.id) !== 'c1') ? getClientRawBalance(client.id) : 0; $id('cfClientBtnName').textContent = (client ? client.name : 'نقدي مباشر') + (_bal > 0 ? ' • دين ' + fmtCur(_bal) : ''); }
    $$('#cfSeg button').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
    $id('cfItems').innerHTML = state.cart.map((item) => {
      const i = getCartItemInfo(item); if (!i) return '';
      return '<div class="cf-it"><div class="cf-n">' + esc(i.name) + '</div><div class="cf-q">' + fmt(item.qty) + ' × ' + fmtCur(i.unitPrice) + '</div><div class="cf-t">' + fmtCur(calcLineTotal(i.unitPrice, item.qty)) + '</div></div>';
    }).join('');
    $id('cfSum').innerHTML = '<div><span>المجموع</span><span>' + fmtCur(t.subtotal) + '</span></div>' + (t.discount > 0 ? '<div style="color:#be123c"><span>الخصم</span><span>- ' + fmtCur(t.discount) + '</span></div>' : '') + '<div class="big"><span>الإجمالي</span><span>' + fmtCur(t.total) + '</span></div>';
    const paid = parseEnteredSyp($id('posPaidAmount').value, t.total);
    const rem = roundMoney(Math.max(0, t.total - paid));
    const isReg = String(client.id) !== 'c1';
    const prevDebt = isReg ? getClientDebt(client.id) : 0;
    const excess = paid > t.total ? roundMoney(paid - t.total) : 0;
    const debtPay = (isReg && prevDebt > 0 && excess > 0) ? roundMoney(Math.min(excess, prevDebt)) : 0;
    const chg = roundMoney(Math.max(0, excess - debtPay));
    const res = $id('cfRes'); res.className = 'cf-res' + (rem > 0 ? ' debt' : (chg > 0 || debtPay > 0 ? ' chg' : ''));
    let txt = rem > 0
      ? 'المتبقي (دين): ' + fmtCur(rem)
      : (debtPay > 0 && chg > 0
          ? 'سداد دين سابق: ' + fmtCur(debtPay) + ' • الباقي للزبون: ' + fmtCur(chg)
          : (debtPay > 0
              ? 'مدفوعة بالكامل • سداد دين سابق: ' + fmtCur(debtPay)
              : (chg > 0 ? 'الباقي للزبون: ' + fmtCur(chg) : 'مدفوعة بالكامل')));
    if (isReg && (rem > 0 || debtPay > 0)) {
      const bal = getClientRawBalance(client.id);
      const newBal = roundMoney(bal + rem - debtPay);
      txt += '<div style="font-size:13px;font-weight:700;margin-top:4px">رصيد الزبون: ' + fmtCur(bal) + ' ← ' + fmtCur(newBal) + '</div>';
    }
    res.innerHTML = txt;
    const pct = n0(t.discountPct), highDisc = t.discount > 0 && pct >= 20, cashDebt = rem > 0 && String(client.id) === 'c1', overDisc = t.manualDiscount > t.subtotal;
    const was = !!($id('cfDiscOk') && $id('cfDiscOk').checked);
    let w = '';
    if (cashDebt) w += '<div class="cf-warn bad">الباقي دين لكن الزبون «نقدي مباشر». اختر زبوناً مسجّلاً أو اجعل المدفوع كاملاً.</div>';
    if (overDisc) w += '<div class="cf-warn bad">الخصم أكبر من إجمالي الفاتورة.</div>';
    if (highDisc) w += '<div class="cf-warn">خصم مرتفع جداً: ' + fmtCur(t.discount) + ' (' + pct + '%)<label class="cf-chk"><input type="checkbox" id="cfDiscOk"' + (was ? ' checked' : '') + '> أؤكد هذا الخصم</label></div>';
    $id('cfWarn').innerHTML = w;
    const ok = !cashDebt && !overDisc && (!highDisc || ($id('cfDiscOk') && $id('cfDiscOk').checked));
    $id('cfPrint').disabled = !ok; $id('cfSave').disabled = !ok; $id('cfSave').style.opacity = ok ? '' : '.4';
  }
  function showConfirm() {
    buildConfirm();
    return new Promise((resolve) => {
      cfRes = resolve; g.__abCfRes = resolve; $id('cfPaid').value = $id('posPaidAmount').value || '';
      renderConfirm(); $id('abCf').classList.add('show');
      if (typeof g.pushNavStep === 'function') g.pushNavStep('abCf');
    });
  }
  async function runOriginal(shouldPrint) {
    const orig = Swal.fire; let patched = false;
    try {
      Swal.fire = function (o) {
        if (o && typeof o === 'object' && (o.title === 'تأكيد نوع التسعيرة' || o.title === 'خصم مرتفع جداً!')) return Promise.resolve({ isConfirmed: true, isDenied: false, isDismissed: false, value: true });
        return orig.apply(Swal, arguments);
      };
      patched = true;
    } catch (_) {}
    try { return await origCheckout(shouldPrint); } finally { if (patched) { try { Swal.fire = orig; } catch (_) {} } }
  }
  g.checkoutPOS = async function (shouldPrint) {
    if (typeof shouldPrint !== 'boolean') shouldPrint = true;
    if (cfRes || checkoutRunning) return;
    if (!state.cart.length) return warn('السلة فارغة', 'أضف منتجات أولاً');
    for (const item of state.cart) {
      const info = getCartItemInfo(item);
      if (!info) return warn('منتج محذوف', 'أزل المنتجات المحذوفة', 'error');
      if (!(info.unitPrice > 0)) return warn('سعر غير محدد', info.name, 'error');
    }
    const choice = await showConfirm();
    if (!choice) return;
    checkoutRunning = true;
    try { await runOriginal(choice === 'print'); } finally { checkoutRunning = false; }
  };

  /* ====================== المرتجعات ====================== */
  let ret = null;
  function invNetRatio(inv) {
    if (!inv) return 1;
    const sub = sumList(inv.items || [], (it) => calcLineTotal(n0(it.price), n0(it.qty)));
    if (!(sub > 0)) return 1;
    const net = inv.total != null
      ? Math.max(0, Math.min(sub, n0(inv.total)))
      : Math.max(0, sub - Math.max(0, n0(inv.manualDiscount != null ? inv.manualDiscount : inv.discount)));
    return Math.max(0, Math.min(1, net / sub));
  }
  function returnable(inv) {
    const ratio = invNetRatio(inv);
    const map = new Map();
    (inv.items || []).forEach((it) => {
      const key = String(it.productId) + '|' + n0(it.price);
      if (!map.has(key)) map.set(key, { productId: it.productId, name: it.name, price: n0(it.price), netPrice: roundMoney(n0(it.price) * ratio), ratio, cost: n0(it.cost), sold: 0 });
      map.get(key).sold = roundMoney(map.get(key).sold + n0(it.qty));
    });
    return Array.from(map.values()).map((l) => {
      const same = (r) => String(r.productId) === String(l.productId) && (Math.abs(n0(r.unitPrice) - l.price) < 0.005 || Math.abs(n0(r.unitPrice) - l.netPrice) < 0.005);
      const here = sumList(state.returns.filter((r) => !r.isDeleted && r.invoiceId === inv.id && same(r)), (r) => r.qty);
      const soldAll = sumList(state.invoices.filter((i) => !i.isDeleted && i.status === 'active' && String(i.clientId) === String(inv.clientId)), (i) =>
        sumList((i.items || []).filter((it) => String(it.productId) === String(l.productId) && Math.abs(n0(it.price) - l.price) < 0.005), (it) => it.qty));
      const retAll = sumList(state.returns.filter((r) => !r.isDeleted && String(r.clientId) === String(inv.clientId) && same(r)), (r) => r.qty);
      return Object.assign(l, { returned: here, avail: Math.max(0, Math.min(roundMoney(l.sold - here), roundMoney(soldAll - retAll))), take: 0 });
    });
  }
  let rtQ = '', rtCid = null, rtTimer = 0;
  const digits = (x) => String(x == null ? '' : x).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  function ensureRtSearch() {
    const list = $id('clientReturnableItemsList'); if (!list || $id('rtSearchBox')) return;
    const box = mk('<div id="rtSearchBox"><div class="rt-search"><i class="fa-solid fa-magnifying-glass"></i><input id="rtSearch" type="search" placeholder="ابحث برقم الفاتورة أو الصنف أو التاريخ أو المبلغ" autocomplete="off" enterkeyhint="search"><button type="button" id="rtClear" aria-label="مسح البحث">&times;</button></div><div class="rt-count" id="rtCount"></div></div>');
    list.parentNode.insertBefore(box, list);
    const inp = $id('rtSearch'), clr = $id('rtClear');
    const go = () => { rtQ = inp.value; clr.style.display = rtQ ? '' : 'none'; if (state.currentLedgerClientId) g.renderClientReturnsTab(state.currentLedgerClientId); };
    inp.addEventListener('input', () => { clearTimeout(rtTimer); rtTimer = setTimeout(go, 120); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(rtTimer); go(); inp.blur(); } });
    clr.addEventListener('click', () => { inp.value = ''; go(); inp.focus(); });
    clr.style.display = 'none';
  }
  function invHay(inv) {
    let d = ''; try { const dt = new Date(inv.ts); d = dt.toLocaleDateString('en-GB') + ' ' + dt.toISOString().slice(0, 10); } catch (_) {}
    return normalizeArabic(digits([inv.id, inv.date, d, inv.total, inv.paid, (inv.items || []).map((x) => x.name).join(' ')].join(' ')));
  }
  g.renderClientReturnsTab = function (clientId) {
    const list = $id('clientReturnableItemsList'), hist = $id('clientReturnsHistoryList'); if (!list) return;
    ensureRtSearch();
    if (clientId !== rtCid) { rtCid = clientId; rtQ = ''; const i = $id('rtSearch'); if (i) i.value = ''; const c = $id('rtClear'); if (c) c.style.display = 'none'; }
    const q = normalizeArabic(digits(rtQ.trim()));
    const all = state.invoices.filter((i) => !i.isDeleted && String(i.clientId) === String(clientId) && i.status === 'active').sort((a, b) => (b.ts || 0) - (a.ts || 0));
    const shown = q ? all.filter((inv) => invHay(inv).includes(q)) : all;
    const cnt = $id('rtCount'); if (cnt) cnt.textContent = q ? 'نتائج البحث: ' + shown.length + ' من ' + all.length + ' فاتورة' : all.length + ' فاتورة';
    list.innerHTML = shown.map((inv) => {
      const n = returnable(inv).filter((l) => l.avail > 0).length, its = inv.items || [];
      const names = its.slice(0, 4).map((x) => esc(x.name)).join('، ') + (its.length > 4 ? '…' : '');
      return '<button type="button" class="rt-card' + (n ? '' : ' dis') + '" ' + (n ? 'onclick="openReturnCart(\'' + esc(clientId) + '\',\'' + esc(inv.id) + '\')"' : 'disabled') + '><div class="t"><span>' + esc(inv.id) + '</span><span>' + fmtCur(inv.total) + '</span></div><div class="m">' + esc(inv.date || '') + ' • ' + its.length + ' صنف</div><div class="m2">' + names + '</div><div class="b">' + (n ? 'قابل للإرجاع: ' + n + ' صنف ‹' : 'لا يوجد ما يُرجَع') + '</div></button>';
    }).join('') || '<div class="text-center py-6 text-slate-400 text-sm font-bold">' + (q ? 'لا توجد فاتورة مطابقة للبحث' : 'لا توجد فواتير لهذا الزبون') + '</div>';
    if (hist) {
      const rs = state.returns.filter((r) => !r.isDeleted && String(r.clientId) === String(clientId)).sort((a, b) => (b.ts || 0) - (a.ts || 0));
      const keyFn = typeof g.getReturnBatchKey === 'function' ? g.getReturnBatchKey : ((r) => r.batchId || r.id);
      const groupsMap = new Map();
      rs.forEach((r) => {
        const k = keyFn(r);
        if (!groupsMap.has(k)) groupsMap.set(k, { key: k, ts: r.ts || 0, date: r.date || '', invoiceId: r.invoiceId || '', items: [], total: 0 });
        const grp = groupsMap.get(k);
        grp.items.push(r);
        grp.total = roundMoney(grp.total + (r.amount != null ? Number(r.amount) : Number(r.total || 0)));
        if ((r.ts || 0) > grp.ts) grp.ts = r.ts || 0;
      });
      const groups = Array.from(groupsMap.values()).sort((a, b) => b.ts - a.ts);
      hist.innerHTML = groups.length ? groups.map((grp) => {
        const summary = grp.items.slice(0, 3).map((x) => esc(x.productName) + ' (' + fmt(x.qty) + ')').join('، ') + (grp.items.length > 3 ? '…' : '');
        const countBadge = '<span class="bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded text-[10px] font-extrabold">' + grp.items.length + (grp.items.length === 1 ? ' صنف' : ' أصناف') + '</span>';
        return '<div class="flex flex-wrap justify-between items-center gap-2 border-b border-slate-200/80 pb-2 pt-1">' +
          '<div class="min-w-0 flex-1"><div class="flex items-center gap-1.5 flex-wrap"><span class="text-xs font-extrabold text-slate-800">' + esc(grp.date) + '</span>' + (grp.invoiceId ? '<span class="text-[11px] font-bold text-slate-500">• ' + esc(grp.invoiceId) + '</span>' : '') + countBadge + '</div><div class="text-[11px] text-slate-600 font-bold truncate mt-0.5">' + summary + '</div></div>' +
          '<div class="flex items-center gap-1.5 shrink-0"><b class="text-emerald-700 text-xs num-tabular">-' + fmtCur(grp.total) + '</b>' +
          '<button type="button" onclick="printReturnReceipt(\'' + esc(grp.key) + '\')" class="bg-slate-800 hover:bg-slate-900 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold"><i class="fa-solid fa-print"></i> إيصال</button>' +
          '<button type="button" onclick="deleteReturnBatch(\'' + esc(grp.key) + '\',\'' + esc(clientId) + '\')" class="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-2 py-1 rounded-lg text-[11px] font-bold"><i class="fa-solid fa-trash"></i> حذف</button></div></div>';
      }).join('') : '<div class="text-slate-400 text-xs">لا توجد مرتجعات</div>';
    }
  };
  function buildRet() {
    if ($id('abRet')) return;
    const m = mk('<div id="abRet" class="abm" role="dialog" aria-modal="true"><div class="abm-card"><div class="cf-h"><span id="rtTitle">مرتجع</span><button type="button" id="rtX" aria-label="إغلاق">&times;</button></div><div class="rt-sub" id="rtSub"></div><div id="rtLines"></div><div class="rt-tot"><span>قيمة المرتجع</span><span id="rtSum">0</span></div>' +
      '<button type="button" class="cf-go" id="rtOk" disabled><i class="fa-solid fa-rotate-left"></i> تأكيد المرتجع</button><div class="cf-sec"><button type="button" id="rtAll">إرجاع الكل</button><button type="button" id="rtCancel">إلغاء</button></div></div></div>');
    document.body.appendChild(m);
    const close = () => { m.classList.remove('show'); ret = null; };
    m.addEventListener('click', (e) => { if (e.target === m) close(); });
    $id('rtX').addEventListener('click', close); $id('rtCancel').addEventListener('click', close);
    $id('rtLines').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-a]'); if (!b || !ret) return;
      const l = ret.lines[Number(b.closest('.rt-l').dataset.i)];
      l.take = b.dataset.a === '+' ? Math.min(l.avail, roundMoney(l.take + 1)) : Math.max(0, roundMoney(l.take - 1));
      vib(8); renderRet();
    });
    $id('rtAll').addEventListener('click', () => { if (!ret) return; ret.lines.forEach((l) => { l.take = l.avail; }); renderRet(); });
    $id('rtOk').addEventListener('click', confirmReturn);
  }
  function lineNetTotal(l, qty) {
    return roundMoney(calcLineTotal(l.price, qty) * (l.ratio != null ? l.ratio : 1));
  }
  function renderRet() {
    if (!ret) return;
    $id('rtLines').innerHTML = ret.lines.map((l, i) => '<div class="rt-l" data-i="' + i + '"><div class="rt-n">' + esc(l.name) + '<small>مباع ' + fmt(l.sold) + ' • متاح ' + fmt(l.avail) + ' • ' + (l.ratio < 1 ? 'الصافي بعد الخصم ' + fmtCur(l.netPrice) : 'السعر ' + fmtCur(l.price)) + '</small></div><div class="rt-c"><button type="button" data-a="-" aria-label="إنقاص">−</button><b>' + fmt(l.take) + '</b><button type="button" data-a="+" aria-label="زيادة">+</button></div></div>').join('');
    const sum = sumList(ret.lines, (l) => lineNetTotal(l, l.take));
    $id('rtSum').textContent = fmtCur(sum); $id('rtOk').disabled = !(sum > 0);
  }
  g.openReturnCart = function (clientId, invId) {
    const inv = state.invoices.find((i) => String(i.id) === String(invId)); if (!inv) return;
    buildRet();
    ret = { clientId, invId: inv.id, ratio: invNetRatio(inv), lines: returnable(inv).filter((l) => l.avail > 0) };
    if (!ret.lines.length) { ret = null; return warn('لا يوجد ما يُرجَع', 'كل أصناف هذه الفاتورة رُجِّعت سابقاً.', 'info'); }
    $id('rtTitle').textContent = 'مرتجع من فاتورة ' + inv.id; $id('rtSub').textContent = (inv.clientName || '') + ' • ' + (inv.date || '') + (ret.ratio < 1 ? ' (يشمل خصماً يدوياً)' : '');
    renderRet(); $id('abRet').classList.add('show');
  };
  async function confirmReturnUnlocked() {
    if (!ret) return;
    const picked = ret.lines.filter((l) => l.take > 0); if (!picked.length) return;
    const invoiceForReturn = (state.invoices || []).find(i => i && String(i.id) === String(ret.invId) && !i.isDeleted);
    const baseReturnAmounts = picked.map(l => lineNetTotal(l, l.take));
    const baseReturnTotal = sumList(baseReturnAmounts, x => x);
    const completesInvoice = ret.lines.every(l => toNum(l.take) >= toNum(l.avail) - 0.000001);
    const previousReturnsTotal = sumList((state.returns || []).filter(r => r && !r.isDeleted && String(r.invoiceId) === String(ret.invId)), r => r.amount != null ? r.amount : r.total);
    const sum = completesInvoice && invoiceForReturn && invoiceForReturn.total != null
      ? Math.max(0, roundMoney(toNum(invoiceForReturn.total) - previousReturnsTotal))
      : baseReturnTotal;
    const returnAmounts = baseReturnAmounts.slice();
    if (returnAmounts.length) returnAmounts[returnAmounts.length - 1] = roundMoney(returnAmounts[returnAmounts.length - 1] + sum - baseReturnTotal);
    const cashDebtAppliedPreview = invoiceForReturn ? Math.min(sum, invOutstanding(invoiceForReturn)) : 0;
    const bal = getClientRawBalance(ret.clientId);
    const r = await Swal.fire({
      icon: 'question', title: 'تأكيد المرتجع — اختر الطريقة والسبب',
      html: '<div style="text-align:right;font-size:13px">' +
        picked.map((l, i) => '<div style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;font-weight:800"><span>' + fmt(l.take) + ' × ' + esc(l.name) + '</span><span>' + fmtCur(returnAmounts[i]) + '</span></div>').join('') +
        '<hr style="margin:8px 0">' +
        '<div style="display:flex;justify-content:space-between;font-weight:900;font-size:17px"><span>القيمة الإجمالية</span><span>' + fmtCur(sum) + '</span></div>' +
        '<div style="margin-top:10px;font-weight:800">1) كيف يُعاد المبلغ للزبون؟ (إلزامي)</div>' +
        '<div style="display:grid;gap:6px;margin-top:6px">' +
        '<label style="display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid #cbd5e1;border-radius:10px;cursor:pointer;min-height:44px"><input type="radio" name="retRefundType" value="debt"> <span><b>خصم من الدين</b> (يُخفَّض رصيد الزبون ولا ينقص الدرج)</span></label>' +
        '<label style="display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid #fcd34d;background:#fffbeb;border-radius:10px;cursor:pointer;min-height:44px"><input type="radio" name="retRefundType" value="cash"> <span><b>كاش من الدرج</b> (ينقص الدرج ويُخصم من الدين غير المسدد بقدر المستحق)</span></label>' +
        '<label style="display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid #a7f3d0;background:#ecfdf5;border-radius:10px;cursor:pointer;min-height:44px"><input type="radio" name="retRefundType" value="wallet"> <span><b>رصيد دائن لاستخدام لاحق</b> (لا ينقص الدرج الآن)</span></label>' +
        '</div>' +
        '<div style="margin-top:10px;font-weight:800">2) سبب المرتجع (إلزامي)</div>' +
        '<select id="retReasonSelect" style="width:100%;margin-top:4px;padding:10px;border:1px solid #cbd5e1;border-radius:10px;font-weight:700;min-height:44px">' +
        '<option value="">— اختر السبب —</option>' +
        '<option value="تالف">تالف / عيب مصنعي</option>' +
        '<option value="خطأ في الطلب">خطأ في الطلب</option>' +
        '<option value="تبديل صنف">تبديل صنف</option>' +
        '<option value="انتهاء صلاحية">انتهاء صلاحية</option>' +
        '<option value="عدم رغبة الزبون">عدم رغبة الزبون</option>' +
        '<option value="أخرى">أخرى</option>' +
        '</select>' +
        '<div id="retPreviewHint" style="font-size:12px;color:#475569;margin-top:8px;background:#f8fafc;padding:6px 8px;border-radius:8px">الرصيد الحالي للزبون: <b>' + fmtCur(bal) + '</b></div>' +
        '</div>',
      didOpen: () => {
        const box = Swal.getHtmlContainer();
        if (!box) return;
        const hint = box.querySelector('#retPreviewHint');
        box.querySelectorAll('input[name="retRefundType"]').forEach((inp) => {
          inp.addEventListener('change', () => {
            if (!hint) return;
            if (inp.value === 'cash') { const _cashOutPrev = Math.max(0, roundMoney(sum - cashDebtAppliedPreview)); hint.innerHTML = 'إرجاع <b>كاش من الصندوق</b>: ينقص الصندوق <b>' + fmtCur(_cashOutPrev) + '</b> فقط (المبلغ − غير المسدد)، ويُخفض الدين غير المسدد بمقدار <b>' + fmtCur(cashDebtAppliedPreview) + '</b> فقط، ويصبح الرصيد <b>' + fmtCur(roundMoney(bal - cashDebtAppliedPreview)) + '</b>.'; }
            else if (inp.value === 'wallet') hint.innerHTML = '<b>رصيد دائن لاحق</b>: رصيد الزبون <b>' + fmtCur(bal) + ' ← ' + fmtCur(roundMoney(bal - sum)) + '</b>، والصندوق لا يتغير.';
            else hint.innerHTML = '<b>خصم من الدين</b>: رصيد الزبون <b>' + fmtCur(bal) + ' ← ' + fmtCur(roundMoney(bal - sum)) + '</b>، والصندوق لا يتغير.';
          });
        });
      },
      preConfirm: () => {
        const box = Swal.getHtmlContainer();
        const methodEl = box ? box.querySelector('input[name="retRefundType"]:checked') : null;
        const reasonEl = box ? box.querySelector('#retReasonSelect') : null;
        if (!methodEl) { Swal.showValidationMessage('يجب اختيار طريقة إرجاع المبلغ (دين / كاش / رصيد لاحق)'); return false; }
        if (!reasonEl || !reasonEl.value) { Swal.showValidationMessage('يجب اختيار سبب المرتجع'); return false; }
        return { refundType: methodEl.value, reason: reasonEl.value };
      },
      showCancelButton: true, confirmButtonText: 'نعم، سجّل المرتجع', cancelButtonText: 'رجوع', confirmButtonColor: '#d97706'
    });
    if (!r.isConfirmed || !r.value || !ret) return;
    const { refundType, reason } = r.value;
    const refundLabel = refundType === 'cash' ? 'كاش من الدرج' : (refundType === 'wallet' ? 'رصيد دائن لاحق' : 'خصم من الدين');
    const c = state.clients.find((x) => String(x.id) === String(ret.clientId)); if (!c) return;
    let cashDebtLeft = refundType === 'cash' ? cashDebtAppliedPreview : 0;
    const ts = Date.now(), batchId = 'retb_' + ts, added = picked.map((l, i) => {
      const amt = returnAmounts[i];
      const debtApplied = refundType === 'cash' ? Math.min(amt, cashDebtLeft) : amt;
      if (refundType === 'cash') cashDebtLeft = roundMoney(Math.max(0, cashDebtLeft - debtApplied));
      const cashOut = refundType === 'cash' ? roundMoney(Math.max(0, amt - debtApplied)) : 0;
      return { id: 'ret_' + ts + '_' + i, batchId, ts, date: nowStr(), clientId: c.id, clientName: c.name, invoiceId: ret.invId, productId: l.productId, productName: l.name, qty: l.take, unitPrice: l.price, netUnitPrice: l.netPrice, discountRatio: l.ratio, unitCost: l.cost, amount: amt, total: amt, debtApplied, cashOut, profit: roundMoney(amt - calcLineTotal(l.cost, l.take)), refundType, reason, exchangeRate: getRate(), _isDirty: true, _localTs: ts };
    });
    added.forEach((x) => state.returns.push(x));
    if (typeof g.recalculateClientAllocations === 'function') g.recalculateClientAllocations(c.id);
    logAudit('مرتجع زبون', c.name + ' — فاتورة ' + ret.invId + ' (' + refundLabel + ' | ' + reason + '): ' + added.map((x) => fmt(x.qty) + '×' + x.productName).join('، ') + ' بقيمة ' + fmtCur(sum));
    const ok = await saveToStorage();
    if (!ok) {
      added.forEach((x) => { const i = state.returns.indexOf(x); if (i > -1) state.returns.splice(i, 1); });
      if (typeof g.recalculateClientAllocations === 'function') g.recalculateClientAllocations(c.id);
      return;
    }
    const cid = c.id; $id('abRet').classList.remove('show'); ret = null;
    g.renderClientReturnsTab(cid); renderClientLedger(cid); renderClientsGrid(); renderAll(); playSound('success');
    Swal.fire({
      icon: 'success', title: 'تم تسجيل المرتجع',
      html: added.map((x) => esc(fmt(x.qty) + ' × ' + x.productName)).join('<br>') + '<br><b>' + fmtCur(sum) + '</b><br><small>الطريقة: ' + esc(refundLabel) + ' • السبب: ' + esc(reason) + '</small><br><small>رصيد الزبون الآن: ' + fmtCur(getClientRawBalance(cid)) + '</small>',
      showCancelButton: true, confirmButtonText: 'تم', cancelButtonText: 'طباعة إيصال المرتجع', confirmButtonColor: '#0F5C4E', cancelButtonColor: '#d97706'
    }).then((res) => { if (res.dismiss === Swal.DismissReason.cancel && typeof g.printReturnReceipt === 'function') g.printReturnReceipt(batchId); });
  }
  let _returnActionBusy = false;
  async function confirmReturn() {
    if (_returnActionBusy) return;
    _returnActionBusy = true;
    try { return await confirmReturnUnlocked(); }
    finally { _returnActionBusy = false; }
  }

  /* ====================== حذف زبون وحذف فاتورة ====================== */
  async function typedConfirm(title, html) {
    const r = await Swal.fire({
      icon: 'warning', title, html, input: 'text', inputPlaceholder: 'اكتب كلمة «حذف» للتأكيد', inputAttributes: { autocomplete: 'off', autocapitalize: 'off' },
      showCancelButton: true, confirmButtonText: 'حذف', cancelButtonText: 'إلغاء', confirmButtonColor: '#d33',
      preConfirm: (v) => { if (String(v || '').trim() !== 'حذف') { Swal.showValidationMessage('اكتب كلمة «حذف» بالحرف'); return false; } return true; }
    });
    return !!r.isConfirmed;
  }
  g.deleteClientUI = async function (id) {
    const c = state.clients.find((x) => String(x.id) === String(id)); if (!c || c.isDeleted) return;
    if (String(c.id) === 'c1') return Swal.fire('غير مسموح', 'الزبون النقدي المباشر لا يُحذف.', 'info');
    const bal = getClientRawBalance(c.id);
    const ok = await typedConfirm('حذف الزبون «' + esc(c.name) + '»', (bal > 0 ? '<div style="background:#ffe4e6;color:#9f1239;font-weight:900;border-radius:12px;padding:8px;margin-bottom:8px">عليه دين: ' + fmtCur(bal) + '</div>' : '') + '<small>يختفي من القوائم وتبقى فواتيره وسجلاته محفوظة (أرشفة) ولا يرجع من أي جهاز.</small>');
    if (!ok) return;
    const now = Date.now();
    c.isDeleted = true; c.deletedAt = now; c._localTs = now; c.updatedAt = now; c._isDirty = true;
    logAudit('حذف زبون', c.name + ' — الرصيد ' + fmtCur(bal));
    const saved = await saveToStorage();
    if (!saved) { delete c.isDeleted; delete c.deletedAt; return; }
    if ($id('posClientSelect') && $id('posClientSelect').value === c.id) g.selectClientById('c1', true);
    if (state.currentLedgerClientId === c.id) { state.currentLedgerClientId = null; g.switchTab('clients'); }
    renderAll(); toast('تم حذف الزبون');
  };
  g.deleteInvoice = async function (invId) {
    const inv = state.invoices.find((x) => String(x.id) === String(invId)); if (!inv || inv.isDeleted) return;
    const balBefore = inv.clientId && typeof g.getClientRawBalance === 'function' ? g.getClientRawBalance(inv.clientId) : 0;
    let balAfter = balBefore;
    if (inv.clientId && typeof g.getClientRawBalance === 'function') {
      const simLinked = (state.returns || []).filter((r) => r && !r.isDeleted && String(r.invoiceId) === String(inv.id));
      const prevInvDel = inv.isDeleted;
      const prevRetDels = simLinked.map((r) => r.isDeleted);
      inv.isDeleted = true;
      simLinked.forEach((r) => { r.isDeleted = true; });
      try { balAfter = g.getClientRawBalance(inv.clientId); } finally {
        inv.isDeleted = prevInvDel;
        simLinked.forEach((r, idx) => { r.isDeleted = prevRetDels[idx]; });
      }
    }
    const creditNote = balAfter < 0
      ? '<div style="margin-top:4px;font-size:12px;color:#0369a1;font-weight:800">سيبقى للزبون رصيد دائن قدره ' + fmtCur(Math.abs(balAfter)) + ' لأن التسديدات لا تُحذف.</div>'
      : '';
    const paidNote = Number(inv.paid || 0) > 0 && balAfter >= 0
      ? '<div style="margin-top:4px;font-size:11.5px;color:#0369a1;font-weight:700">ملاحظة: التسديدات المرتبطة بالحساب تبقى محفوظة وتُحسب كرصيد دائن للزبون.</div>'
      : '';
    const ok = await typedConfirm('حذف الفاتورة', '<div style="font-weight:800;line-height:1.9">فاتورة <b>' + esc(inv.id) + '</b><br>الزبون: ' + esc(inv.clientName) + '<br>المبلغ: <b>' + fmtCur(inv.total) + '</b><div style="margin-top:6px;padding:8px;background:#fff1f2;border-radius:10px;border:1px solid #fecdd3;font-size:13px">رصيد الزبون: <b>' + fmtCur(balBefore) + '</b> ← <b style="color:#059669">' + fmtCur(balAfter) + '</b>' + creditNote + paidNote + '</div></div><small>تُؤرشف وتبقى محفوظة في السجل والسحابة ولا تُحسب في الأرقام. وتُؤرشف مرتجعاتها المرتبطة تلقائياً.</small>');
    if (!ok) return;
    const returnChanges = typeof g.archiveReturnsForInvoice === 'function' ? g.archiveReturnsForInvoice(inv, 'invoice_archived') : [];
    const excessPaymentChanges = typeof g.archiveExcessPaymentsForInvoice === 'function' ? g.archiveExcessPaymentsForInvoice(inv, 'invoice_archived') : [];
    inv.isDeleted = true; inv.deletedAt = Date.now(); inv._localTs = Date.now(); inv._isDirty = true;
    if (typeof g.recalculateClientAllocations === 'function') g.recalculateClientAllocations(inv.clientId);
    logAudit('أرشفة فاتورة', inv.id + ' (' + fmtCur(inv.total) + ')');
    const saved = await saveToStorage();
    if (!saved) {
      delete inv.isDeleted; delete inv.deletedAt;
      if (typeof g.restoreArchivedReturns === 'function') g.restoreArchivedReturns(returnChanges);
      if (typeof g.restoreArchivedExcessPayments === 'function') g.restoreArchivedExcessPayments(excessPaymentChanges);
      if (typeof g.recalculateClientAllocations === 'function') g.recalculateClientAllocations(inv.clientId);
      return;
    }
    renderAll(); Swal.fire('تم', 'تم حذف الفاتورة (أُرشفت)', 'success');
  };
  const origRCG = g.renderClientsGrid;
  g.renderClientsGrid = function () {
    const r = origRCG.apply(this, arguments);
    try {
      $$('#clientsGrid button[onclick^="openClientLedger("]').forEach((b) => {
        const row = b.parentElement; if (!row || $1('.ab-del', row)) return;
        const m = /openClientLedger\('([^']*)'\)/.exec(b.getAttribute('onclick') || ''); if (!m) return;
        const d = mk('<button type="button" class="ab-del" title="حذف الزبون" aria-label="حذف الزبون"><i class="fa-solid fa-trash"></i></button>');
        d.addEventListener('click', () => g.deleteClientUI(m[1])); row.appendChild(d);
      });
    } catch (_) {}
    return r;
  };
  function clientDetailExtras() {
    const b = $$('#view-client-detail button').find((x) => /openClientModal/.test(x.getAttribute('onclick') || ''));
    if (!b || !b.parentElement || $1('.ab-del', b.parentElement)) return;
    const d = mk('<button type="button" class="ab-del" style="padding:0 14px" aria-label="حذف الزبون"><i class="fa-solid fa-trash"></i> حذف</button>');
    d.addEventListener('click', () => g.deleteClientUI(state.currentLedgerClientId)); b.parentElement.appendChild(d);
  }
  const hideDeleted = (fn) => function () {
    const real = state.clients;
    state.clients = real.filter((c) => !c.isDeleted);
    try { return fn.apply(this, arguments); } finally { state.clients = real; }
  };
  if (g.addCartToOrdersAndPrint) g.addCartToOrdersAndPrint = hideDeleted(g.addCartToOrdersAndPrint);

  /* ====================== بطاقات الفواتير للجوال ====================== */
  function ensureInvBox() {
    let box = $id('invCards'); if (box) return box;
    const body = $id('invoicesTableBody'); if (!body) return null;
    const wrap = body.closest('.overflow-x-auto'); if (!wrap) return null;
    wrap.classList.add('inv-table-wrap');
    box = mk('<div id="invCards" class="inv-cards"></div>'); wrap.parentNode.insertBefore(box, wrap);
    return box;
  }
  function invFiltered() {
    const q = normalizeArabic((($id('invoiceSearchInput') || {}).value || '').trim()), sf = ($id('invoiceStatusFilter') || {}).value || 'all';
    const fv = ($id('invoiceFromDate') || {}).value, tv = ($id('invoiceToDate') || {}).value;
    const f = fv ? new Date(fv + 'T00:00:00').getTime() : 0, t = tv ? new Date(tv + 'T23:59:59').getTime() : Infinity;
    return state.invoices.filter((i) => !i.isDeleted).filter((inv) => {
      const isC = inv.status === 'cancelled';
      if (sf === 'cancelled' && !isC) return false;
      if (sf !== 'cancelled' && isC) return false;
      if (sf === 'cash' && invOutstanding(inv) > 0) return false;
      if (sf === 'debt' && !(invOutstanding(inv) > 0 && n0(inv.paid) <= 0)) return false;
      if (sf === 'partial' && !(invOutstanding(inv) > 0 && n0(inv.paid) > 0)) return false;
      if ((inv.ts || 0) < f || (inv.ts || 0) > t) return false;
      if (q && !(normalizeArabic(inv.id).includes(q) || normalizeArabic(inv.clientName).includes(q))) return false;
      return true;
    });
  }
  function invCard(inv) {
    const isC = inv.status === 'cancelled', out = invOutstanding(inv);
    const s = isC ? ['ملغاة', 'badge-cancelled'] : out <= 0 ? ['مدفوع', 'badge-paid'] : n0(inv.paid) > 0 ? ['جزئي', 'badge-partial'] : ['آجل', 'badge-debt'];
    const id = esc(inv.id), r = inv.exchangeRate;
    return '<div class="inv-c' + (isC ? ' off' : '') + '"><div class="inv-h"><b>' + id + '</b><span class="' + s[1] + '">' + s[0] + '</span></div><div class="inv-m">' + esc(inv.clientName) + ' • ' + esc(inv.date || '') + '</div>' +
      '<div class="inv-n"><div><small>الإجمالي</small>' + fmtCurAt(inv.total, r) + '</div><div><small>المدفوع</small>' + fmtCurAt(inv.paid, r) + '</div><div><small>المتبقي</small>' + fmtCurAt(out, r) + '</div></div>' +
      '<div class="inv-b"><button type="button" onclick="reprintInvoice(\'' + id + '\')"><i class="fa-solid fa-print"></i> عرض</button>' + (isC ? '' : '<button type="button" onclick="returnInvoiceToCart(\'' + id + '\')"><i class="fa-solid fa-pen"></i> تعديل</button><button type="button" class="d" onclick="deleteInvoice(\'' + id + '\')"><i class="fa-solid fa-trash"></i> حذف</button>') + '</div></div>';
  }
  function renderInvCards() {
    const box = ensureInvBox(); if (!box) return;
    const list = invFiltered().slice().reverse();
    box.innerHTML = list.slice(0, 120).map(invCard).join('') || '<div class="inv-empty">لا توجد فواتير</div>';
    if (list.length > 120) box.insertAdjacentHTML('beforeend', '<div class="inv-empty">تظهر أحدث 120 فاتورة. استخدم البحث أو التاريخ لتضييق القائمة.</div>');
  }
  const origRIT = g.renderInvoicesTable;
  g.renderInvoicesTable = function () { const r = origRIT.apply(this, arguments); try { renderInvCards(); } catch (e) { console.error(e); } return r; };

  /* ====================== المنتج الجديد يظهر أولاً ====================== */
  const pinned = []; let suppressUntil = 0;
  const pinSave = () => { try { sessionStorage.setItem('ab_pinned', JSON.stringify(pinned)); } catch (_) {} };
  const origRPP = g.renderPosProducts;
  g.renderPosProducts = function () {
    let real = null;
    if (pinned.length && Array.isArray(state.products)) {
      real = state.products;
      const first = pinned.map((id) => real.find((p) => String(p.id) === id)).filter(Boolean);
      state.products = first.concat(real.filter((p) => pinned.indexOf(String(p.id)) < 0));
    }
    try { return origRPP.apply(this, arguments); }
    finally {
      if (real) state.products = real;
      try { $$('#posProductsGrid > div[onclick^="addToCart("]').forEach((d) => { const m = /addToCart\('([^']*)'/.exec(d.getAttribute('onclick') || ''); if (m && pinned.indexOf(m[1]) > -1) d.classList.add('ab-new'); }); } catch (_) {}
    }
  };
  const origSave = g.saveProduct;
  g.saveProduct = async function () {
    const editId = ($id('prodEditId') || {}).value, before = state.products.length;
    const r = await origSave.apply(this, arguments);
    if (!editId && state.products.length > before) {
      const p = state.products[state.products.length - 1];
      suppressUntil = Date.now() + 1500;
      pinned.unshift(String(p.id)); pinned.length = Math.min(pinned.length, 6); pinSave();
      renderPosProducts(); openQtyPad(p, { more: true });
    }
    return r;
  };
  const origOPM = g.openProductModal;
  g.openProductModal = function (id) { if (!id && Date.now() < suppressUntil) return; return origOPM.apply(this, arguments); };

  /* ====================== التشغيل ====================== */
  buildPin();
  function init() {
    try { const sp = JSON.parse(sessionStorage.getItem('ab_pinned') || '[]'); if (Array.isArray(sp)) sp.forEach((x) => pinned.push(String(x))); } catch (_) {}
    $$('.kbd-hint').forEach((k) => { const bar = k.closest('.overflow-x-auto'); if (bar && bar.closest('.pos-v2-products')) bar.classList.add('ab-kbbar'); });
    buildNav(); updateExtras(); cartExtras(); buildPad(); buildConfirm(); buildRet(); ensureInvBox(); clientDetailExtras(); swWatch(); brand();
    setTimeout(brand, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  g.AshourUpgrade = { build: BUILD };
})();

/* ====================== v198: inputmode تلقائي + مزامنة شارة الكمية على بطاقات المنتجات ====================== */
(function () {
  function applyInputModes(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('input[type="number"]:not([inputmode])').forEach(function (el) {
      el.setAttribute('inputmode', 'decimal');
    });
    root.querySelectorAll('input[type="tel"]:not([inputmode])').forEach(function (el) {
      el.setAttribute('inputmode', 'tel');
    });
  }
  function syncPosCardBadges() {
    if (typeof state === 'undefined' || !state || !Array.isArray(state.cart)) return;
    var map = {};
    state.cart.forEach(function (it) {
      if (!it || it.isQuickOnly) return;
      var k = String(it.productId);
      map[k] = (map[k] || 0) + (Number(it.qty) || 0);
    });
    document.querySelectorAll('#posProductsGrid [data-pos-product-id]').forEach(function (card) {
      var pid = String(card.getAttribute('data-pos-product-id') || '');
      var qty = map[pid] || 0;
      var badge = card.querySelector('[data-pos-qty-badge]');
      var plus = card.querySelector('.pos-card-plus');
      if (qty > 0) {
        if (badge) {
          badge.textContent = '×' + (typeof fmt === 'function' ? fmt(qty) : qty);
          badge.classList.remove('hidden');
        }
        card.classList.add('border-[#0F5C4E]', 'ring-2', 'ring-[#0F5C4E]/20', 'bg-emerald-50/35');
        card.classList.remove('border-slate-200/90', 'bg-white');
        if (plus) {
          plus.classList.add('bg-[#0F5C4E]', 'text-white');
          plus.classList.remove('bg-[#0F5C4E]/10', 'text-[#0F5C4E]');
        }
      } else {
        if (badge) badge.classList.add('hidden');
        card.classList.remove('border-[#0F5C4E]', 'ring-2', 'ring-[#0F5C4E]/20', 'bg-emerald-50/35');
        card.classList.add('border-slate-200/90', 'bg-white');
        if (plus) {
          plus.classList.remove('bg-[#0F5C4E]', 'text-white');
          plus.classList.add('bg-[#0F5C4E]/10', 'text-[#0F5C4E]');
        }
      }
    });
  }
  function bootV198() {
    applyInputModes(document);
    try {
      var mo = new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var added = muts[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            if (added[j] && added[j].nodeType === 1) applyInputModes(added[j]);
          }
        }
      });
      mo.observe(document.body, { childList: true, subtree: true });
    } catch (_) {}
    if (typeof window.renderCart === 'function' && !window.renderCart.__v198Wrapped) {
      var origRenderCart = window.renderCart;
      var wrapped = function () {
        var r = origRenderCart.apply(this, arguments);
        try { syncPosCardBadges(); } catch (_) {}
        return r;
      };
      wrapped.__v198Wrapped = true;
      window.renderCart = wrapped;
    }
    syncPosCardBadges();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootV198);
  else bootV198();
})();
