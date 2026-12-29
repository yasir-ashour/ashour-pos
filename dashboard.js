/* Ashour POS — daily dashboard and local backup history */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = v => { try { return typeof fmtCur === 'function' ? fmtCur(Number(v)||0) : String(Number(v)||0); } catch (_) { return String(Number(v)||0); } };
  const sum = (a,f) => (a||[]).reduce((n,x)=>n+(Number(f(x))||0),0);
  const startOf = d => { const x=new Date(d);x.setHours(0,0,0,0);return x.getTime(); };
  const endOf = d => { const x=new Date(d);x.setHours(23,59,59,999);return x.getTime(); };
  function renderDashboard() {
    const root=$('dashboardContent'); if(!root || typeof state==='undefined') return;
    const s=startOf(Date.now()), e=endOf(Date.now());
    const today=a=>(a||[]).filter(x=>!x.isDeleted && Number(x.ts||0)>=s && Number(x.ts||0)<=e);
    const inv=today(state.invoices).filter(x=>x.status!=='cancelled'), direct=today(state.directSales);
    const pays=today(state.payments), companyPays=today(state.companyPayments), purchases=today(state.purchases), returns=today(state.returns);
    const sales=sum(inv,x=>x.total)+sum(direct,x=>x.total), returned=sum(returns,x=>x.amount!=null?x.amount:x.total);
    const invRem=x=>(typeof invOutstanding==='function'?invOutstanding(x):(Number(x&&x.remaining)||0));
    const dsRem=x=>(typeof directSaleOutstanding==='function'?directSaleOutstanding(x):(Number(x&&x.remaining)||0));
    const outstanding=sum(inv,invRem)+sum(direct,dsRem);
    const paid=sum(inv,x=>x.paid)+sum(direct,x=>x.paid)+sum(pays,x=>x.amount);
    const bought=sum(purchases,x=>x.total), paidCompanies=sum(companyPays,x=>x.amount);
    const days=[];
    for(let i=6;i>=0;i--){
      const d=new Date();d.setDate(d.getDate()-i);const a=startOf(d),b=endOf(d);
      const is=(state.invoices||[]).filter(x=>!x.isDeleted&&x.status!=='cancelled'&&Number(x.ts||0)>=a&&Number(x.ts||0)<=b);
      const ds=(state.directSales||[]).filter(x=>!x.isDeleted&&Number(x.ts||0)>=a&&Number(x.ts||0)<=b);
      days.push({label:d.toLocaleDateString('ar',{weekday:'short'}),total:sum(is,x=>x.total)+sum(ds,x=>x.total)});
    }
    const max=Math.max(1,...days.map(x=>x.total));
    const top=new Map();inv.concat(direct).forEach(v=>(v.items||[]).forEach(it=>{const k=String(it.productId||it.name||'x'),o=top.get(k)||{name:it.name||'صنف',qty:0};o.qty+=Number(it.qty)||0;top.set(k,o);}));
    const best=[...top.values()].sort((a,b)=>b.qty-a.qty).slice(0,5);
    const recent=inv.slice().sort((a,b)=>(b.ts||0)-(a.ts||0)).slice(0,5);
    const card=(label,value,sub,ico)=>'<div class="bg-white border rounded-2xl p-3 md:p-4 shadow-sm min-w-0"><div class="flex items-center justify-between gap-2"><span class="text-xs md:text-sm text-slate-500 font-bold">'+label+'</span><i class="fa-solid '+ico+' text-ashour"></i></div><div class="text-lg md:text-2xl font-extrabold text-slate-800 num-tabular mt-2 break-words">'+value+'</div><div class="text-[10px] md:text-xs text-slate-400 mt-1">'+sub+'</div></div>';
    root.innerHTML='<div class="grid grid-cols-2 xl:grid-cols-4 gap-2">'+
      card('مبيعات اليوم',money(sales),(inv.length+direct.length)+' عملية بيع','fa-cash-register')+
      card('صافي المبيعات',money(sales-returned),'بعد خصم المرتجعات','fa-chart-line')+
      card('المقبوضات',money(paid),'المدفوع عند البيع ودفعات الزبائن','fa-money-bill-wave')+
      card('المتبقي على الزبائن',money(outstanding),'من الفواتير والمبيعات المباشرة','fa-hourglass-half')+
      card('مشتريات اليوم',money(bought),purchases.length+' فاتورة شراء','fa-cart-flatbed')+
      card('المرتجعات اليوم',money(returned),returns.length+' حركة مرتجع','fa-rotate-left')+
      card('تسديدات الشركات',money(paidCompanies),companyPays.length+' عملية تسديد','fa-building')+
      card('عدد فواتير البيع',String(inv.length),'الفواتير النشطة اليوم','fa-receipt')+'</div>'+
      '<div class="grid grid-cols-1 xl:grid-cols-3 gap-3"><section class="xl:col-span-2 bg-white border rounded-2xl p-4 shadow-sm"><h3 class="font-extrabold text-slate-800 mb-3">حركة المبيعات — آخر 7 أيام</h3><div class="flex items-end gap-2 h-40">'+days.map(x=>'<div class="flex-1 flex flex-col items-center justify-end h-full gap-1 min-w-0"><span class="text-[9px] text-slate-500">'+(x.total?esc(money(x.total)):'—')+'</span><div class="w-full rounded-t-lg bg-emerald-600/85" style="height:'+Math.max(3,Math.round(x.total/max*100))+'%"></div><span class="text-[10px] font-bold text-slate-500">'+esc(x.label)+'</span></div>').join('')+'</div></section>'+
      '<section class="bg-white border rounded-2xl p-4 shadow-sm"><h3 class="font-extrabold text-slate-800 mb-3">الأكثر بيعاً اليوم</h3>'+(best.length?best.map((x,i)=>'<div class="flex justify-between gap-2 py-2 border-b last:border-0 text-sm"><span class="font-bold truncate">'+(i+1)+'. '+esc(x.name)+'</span><b class="text-ashour">'+esc(x.qty)+'</b></div>').join(''):'<p class="text-xs text-slate-400">لا توجد مبيعات أصناف اليوم.</p>')+'</section></div>'+
      '<section class="bg-white border rounded-2xl p-4 shadow-sm"><div class="flex justify-between items-center mb-3"><h3 class="font-extrabold text-slate-800">أحدث فواتير اليوم</h3><button onclick="switchTab(\'invoices\')" class="text-xs font-bold text-ashour">سجل المبيعات</button></div>'+(recent.length?'<div class="overflow-x-auto"><table class="w-full text-sm text-right"><thead><tr class="text-slate-500 border-b"><th class="p-2">رقم الفاتورة</th><th class="p-2">الزبون</th><th class="p-2">الإجمالي</th></tr></thead><tbody>'+recent.map(x=>'<tr class="border-b last:border-0"><td class="p-2 font-bold text-ashour">'+esc(x.id)+'</td><td class="p-2">'+esc(x.clientName||'-')+'</td><td class="p-2 font-bold">'+esc(money(x.total))+'</td></tr>').join('')+'</tbody></table></div>':'<p class="text-xs text-slate-400">لا توجد فواتير بيع اليوم.</p>')+'</section>';
    if($('dashboardDate')) $('dashboardDate').textContent=new Date().toLocaleDateString('ar',{weekday:'long',year:'numeric',month:'long',day:'numeric'});
  }
  async function renderBackupHistory() {
    const box=$('ashourBackupHistoryList');if(!box||!window.AshourDB||!AshourDB.listBackups)return;
    box.innerHTML='<p class="text-xs text-slate-400">جارٍ تحميل السجل...</p>';
    const rows=await AshourDB.listBackups();
    if(!rows.length){box.innerHTML='<p class="text-xs text-slate-400">لا توجد نسخ محفوظة بعد.</p>';return;}
    box.innerHTML=rows.slice(0,15).map(r=>'<div class="flex items-center justify-between gap-2 py-2 border-b last:border-0"><div><b class="text-xs">'+esc(new Date(r.ts).toLocaleString('ar'))+'</b><p class="text-[10px] text-slate-500">منتجات '+r.products+' • فواتير '+r.invoices+' • زبائن '+r.clients+'</p></div><button onclick="downloadAshourBackup('+r.ts+')" class="bg-slate-100 border rounded-lg px-3 py-2 text-xs font-bold">تنزيل</button></div>').join('');
  }
  async function downloadAshourBackup(ts) {
    const row=await AshourDB.getBackup(ts);if(!row||!row.state)return;
    const data=JSON.parse(JSON.stringify(row.state));delete data.pinHash;delete data.pinSalt;
    if(data.settings){delete data.settings.pinHash;delete data.settings.pinSalt;}
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='ashour_backup_'+ts+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  function mountBackupHistory(){
    const view=$('view-settings');if(!view||$('ashourBackupHistory'))return;
    const p=document.createElement('section');p.id='ashourBackupHistory';p.className='bg-white p-4 rounded-2xl border shadow-sm space-y-3';
    p.innerHTML='<div class="flex items-center justify-between gap-2"><div><h3 class="font-extrabold">سجل النسخ الاحتياطية التلقائية</h3><p class="text-xs text-slate-500 mt-1">نسخ محلية على هذا الجهاز كل 5 دقائق.</p></div><button id="ashourBackupRefresh" class="bg-slate-100 border rounded-xl px-3 py-2 text-xs font-bold">تحديث</button></div><div id="ashourBackupHistoryList"></div><p class="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2">النسخ التلقائية محلية لكل جهاز وليست بديلاً عن تنزيل نسخة خارجية والاحتفاظ بها في مكان آمن.</p>';
    view.appendChild(p);$('ashourBackupRefresh').addEventListener('click',renderBackupHistory);renderBackupHistory();
  }
  window.renderDashboard=renderDashboard;window.renderAshourBackupHistory=renderBackupHistory;window.downloadAshourBackup=downloadAshourBackup;
  window.addEventListener('load',()=>setTimeout(()=>{
    mountBackupHistory();
    const old=window.switchTab;
    if(old&&!old.__ashourDash){const next=function(tab){const r=old.apply(this,arguments);if(tab==='dashboard')renderDashboard();if(tab==='settings')renderBackupHistory();return r;};next.__ashourDash=true;window.switchTab=next;}
    window.addEventListener('ashour:backup-updated',renderBackupHistory);
  },700));
})();
