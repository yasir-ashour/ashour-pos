/* DUAL_SYNC_GUARD */
(function(){ window.__ashourLocalSyncDisabledWhenFirebase = function(){ return !!(window.FireSync && window.FireSync.currentUser); }; })();
/* local-sync.js — مزامنة وطباعة محلية فورية بدون إنترنت (Ashour POS LAN Hub) */
(function () {
  'use strict';

  const KEY_ENABLED = 'ashour_lan_enabled';
  const KEY_URL = 'ashour_lan_url';
  const KEY_LAST_SYNC = 'ashour_lan_last_sync';
  const COLLECTIONS = [
    'clients', 'products', 'invoices', 'payments', 'returns',
    'purchases', 'companyPayments', 'orders',
    'personDebts', 'companies', 'directSales',
    'noInvoiceItems', 'heldInvoices', 'refunds', 'dailyCloses',
    'tombstones'
  ];

  const LocalSync = {
    ws: null,
    connected: false,
    _reconnectTimer: null,
    _retryDelay: 1500,
    _pushTimer: null,
    _applyingRemote: false,
    _uiInjected: false,
    _sentFp: new Map(),

    isEnabled() {
      try { return localStorage.getItem(KEY_ENABLED) === '1'; } catch (_) { return false; }
    },

    getUrl() {
      try {
        return String(localStorage.getItem(KEY_URL) || 'https://192.168.1.50:8443').trim().replace(/\/+$/, '');
      } catch (_) {
        return 'https://192.168.1.50:8443';
      }
    },

    setConfig(enabled, url) {
      const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
      try {
        localStorage.setItem(KEY_ENABLED, enabled ? '1' : '0');
        if (cleanUrl) localStorage.setItem(KEY_URL, cleanUrl);
      } catch (_) {}
      this.disconnect();
      if (enabled && cleanUrl) this.connect();
      this._updateStatusUI();
    },

    _wsUrl() {
      const base = this.getUrl();
      if (!base) return '';
      if (/^wss?:\/\//i.test(base)) return base + '/ws';
      if (/^https:\/\//i.test(base)) return base.replace(/^https:\/\//i, 'wss://') + '/ws';
      if (/^http:\/\//i.test(base)) return base.replace(/^http:\/\//i, 'ws://') + '/ws';
      const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      return proto + base + '/ws';
    },

    _deviceId() {
      try {
        if (typeof getDeviceCode === 'function') return getDeviceCode();
        if (window.state && window.state.deviceCode) return String(window.state.deviceCode);
      } catch (_) {}
      return localStorage.getItem('ashour_device_code') || 'DEV';
    },

    _touched(item) {
      if (!item || typeof item !== 'object') return 0;
      return Math.max(
        Number(item.updatedAt) || 0,
        Number(item._localTs) || 0,
        Number(item.deletedAt) || 0,
        Number(item.ts) || 0
      );
    },

    _cleanItem(item) {
      const c = JSON.parse(JSON.stringify(item));
      delete c._isDirty;
      delete c._cloudFail;
      const ts = this._touched(item) || Date.now();
      c.updatedAt = Number(c.updatedAt) || ts;
      c._localTs = Number(c._localTs) || c.updatedAt;
      return c;
    },

    _fp(clean) {
      const s = JSON.stringify(clean);
      let h = 2166136261;
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      return (clean.updatedAt || 0) + '|' + (clean.deletedAt || 0) + '|' + (h >>> 0).toString(36);
    },

    _mergeCollection(localArr, remoteArr, collectionName) {
      const map = new Map();
      (Array.isArray(localArr) ? localArr : []).forEach((it) => {
        if (it && it.id != null) map.set(String(it.id), it);
      });
      let changed = false;
      let needsPush = false;
      (Array.isArray(remoteArr) ? remoteArr : []).forEach((rem) => {
        if (!rem || rem.id == null) return;
        const key = String(rem.id);
        const loc = map.get(key);
        if (!loc) {
          map.set(key, rem);
          changed = true;
          return;
        }
        const lt = this._touched(loc);
        const rt = this._touched(rem);
        const special = typeof window.mergeSyncedRecord === 'function'
          ? window.mergeSyncedRecord(loc, rem, collectionName, rt >= lt)
          : null;
        const chosen = rt > lt ? rem : loc;
        const merged = { ...chosen, ...(special ? special.fields : {}) };
        if (loc.isDeleted || rem.isDeleted) {
          merged.isDeleted = true;
          merged.deletedAt = Math.max(Number(loc.deletedAt) || 0, Number(rem.deletedAt) || 0);
        }
        if (special && special.changed) {
          needsPush = true;
          const mergeTs = Math.max(lt, rt) + 1;
          merged.updatedAt = mergeTs;
          merged._localTs = mergeTs;
          delete merged._mirroredAt;
        }
        if (rt > lt || (special && special.changed) || (loc.isDeleted !== merged.isDeleted)) {
          map.set(key, merged);
          changed = true;
        }
      });
      return { list: Array.from(map.values()), changed, needsPush };
    },

    connect() {
      if (!this.isEnabled()) return;
      const wsUrl = this._wsUrl();
      if (!wsUrl) return;
      if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;

      clearTimeout(this._reconnectTimer);
      try {
        const ws = new WebSocket(wsUrl);
        this.ws = ws;

        ws.onopen = () => {
          this.connected = true;
          this._retryDelay = 1500;
          this._sentFp.clear();
          this._updateStatusUI();
          this._send({
            type: 'hello',
            deviceId: this._deviceId(),
            since: Number(localStorage.getItem(KEY_LAST_SYNC) || 0)
          });
          if (!(window.AshourSync && window.AshourSync.currentUser)) this.pushNow(true);
        };

        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            this._handleMessage(msg);
          } catch (_) {}
        };

        ws.onclose = () => {
          this.connected = false;
          this.ws = null;
          this._updateStatusUI();
          this._scheduleReconnect();
        };

        ws.onerror = () => {
          try { ws.close(); } catch (_) {}
        };
      } catch (_) {
        this.connected = false;
        this._updateStatusUI();
        this._scheduleReconnect();
      }
    },

    disconnect() {
      clearTimeout(this._reconnectTimer);
      clearTimeout(this._pushTimer);
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
        this.ws = null;
      }
      this.connected = false;
      this._updateStatusUI();
    },

    _scheduleReconnect() {
      if (!this.isEnabled()) return;
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = setTimeout(() => {
        this.connect();
      }, this._retryDelay);
      this._retryDelay = Math.min(this._retryDelay * 1.4, 10000);
    },

    _send(payload) {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
      try {
        this.ws.send(JSON.stringify(payload));
        return true;
      } catch (_) {
        return false;
      }
    },

    schedulePush() {
      if (!this.isEnabled() || this._applyingRemote) return;
      clearTimeout(this._pushTimer);
      this._pushTimer = setTimeout(() => this.pushNow(false), 50);
    },

    pushNow(forceAll) {
      if (!this.isEnabled() || !this.connected || typeof state === 'undefined') return false;
      const delta = {};
      let count = 0;
      COLLECTIONS.forEach((col) => {
        if (!Array.isArray(state[col])) return;
        const changed = [];
        state[col].forEach((it) => {
          if (!it || it.id == null) return;
          const clean = this._cleanItem(it);
          const k = col + ':' + String(clean.id);
          const fp = this._fp(clean);
          if (forceAll || this._sentFp.get(k) !== fp) {
            changed.push(clean);
            this._sentFp.set(k, fp);
          }
        });
        if (changed.length) {
          delta[col] = changed;
          count += changed.length;
        }
      });
      if (!count) return false;
      return this._send({
        type: 'sync_push',
        deviceId: this._deviceId(),
        ts: Date.now(),
        data: delta
      });
    },

    sendPrintJob(inv) {
      if (!inv || !this.isEnabled() || !this.connected) return false;
      return this._send({
        type: 'print_job',
        deviceId: this._deviceId(),
        ts: Date.now(),
        invoice: this._cleanItem(inv)
      });
    },

    async _handleMessage(msg) {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'sync_data' && msg.data && typeof state !== 'undefined') {
        let anyChanged = false;
        let anyMerged = false;
        COLLECTIONS.forEach((col) => {
          if (!Array.isArray(msg.data[col])) return;
          msg.data[col].forEach((rem) => {
            if (rem && rem.id != null) {
              this._sentFp.set(col + ':' + String(rem.id), this._fp(rem));
            }
          });
          const res = this._mergeCollection(state[col], msg.data[col], col);
          if (res.changed) {
            state[col] = res.list;
            anyChanged = true;
          }
          if (res.needsPush) anyMerged = true;
        });
        try { localStorage.setItem(KEY_LAST_SYNC, String(msg.ts || Date.now())); } catch (_) {}
        if (anyChanged) {
          this._applyingRemote = true;
          try {
            if (typeof window.recalculateAllClientAllocationsLocal === 'function') {
              try { window.recalculateAllClientAllocationsLocal(); } catch (e) { console.error('recalculate LAN receivables', e); }
            }
            if (typeof window._origSaveToStorage === 'function') {
              await window._origSaveToStorage({ touchTime: false });
            }
            if (typeof renderAll === 'function') renderAll();
          } finally {
            this._applyingRemote = false;
          }
          if (anyMerged) setTimeout(() => this.pushNow(false), 0);
        }
      } else if (msg.type === 'print_job' && msg.invoice) {
        const isDesktop = window.matchMedia('(min-width: 1025px)').matches && !/Android|iPhone|iPod/i.test(String(navigator.userAgent || ''));
        if (isDesktop || localStorage.getItem('ashour_lan_print_host') === '1') {
          if (typeof printInvoiceByRemoteJob === 'function') {
            printInvoiceByRemoteJob(msg.invoice);
          } else if (typeof showReceiptModal === 'function') {
            showReceiptModal(msg.invoice);
            if (typeof printThermal === 'function') setTimeout(() => printThermal(), 300);
          }
        }
      }
    },

    async testConnection() {
      const urlEl = document.getElementById('lanHubUrlInput');
      const statusEl = document.getElementById('lanHubStatus');
      const target = String((urlEl && urlEl.value) || this.getUrl()).trim().replace(/\/+$/, '');
      if (statusEl) {
        statusEl.textContent = 'جاري الفحص...';
        statusEl.className = 'text-xs font-bold text-amber-600';
      }
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 3500);
        const res = await fetch(target + '/health', { signal: ctrl.signal });
        clearTimeout(t);
        if (res.ok) {
          const info = await res.json().catch(() => ({}));
          if (statusEl) {
            statusEl.textContent = 'متصل بالخادم المحلي جاهز ✓ (الأجهزة: ' + (info.clients ?? '?') + ')';
            statusEl.className = 'text-xs font-bold text-emerald-600';
          }
          if (typeof toast === 'function') toast('تم الوصول إلى الخادم المحلي بنجاح', 'success');
        } else {
          throw new Error('HTTP ' + res.status);
        }
      } catch (_) {
        this._updateStatusUI();
      }
    },

    _updateStatusUI() {
      const badge = document.getElementById('lanHubStatus');
      if (!badge) return;
      if (!this.isEnabled()) {
        badge.textContent = 'معطّل حالياً (يعمل التطبيق عبر Firebase كالمعتاد)';
        badge.className = 'text-xs font-bold text-slate-500';
      } else if (this.connected) {
        badge.textContent = 'متصل بالخادم المحلي (مزامنة وطباعة لحظية بدون نت) ✓';
        badge.className = 'text-xs font-bold text-emerald-600';
      } else {
        badge.textContent = 'مفعّل — بانتظار الاتصال بالخادم المحلي على اللابتوب...';
        badge.className = 'text-xs font-bold text-amber-600';
      }
    },

    injectSettingsCard() {
      if (this._uiInjected) return;
      const host = document.getElementById('view-settings');
      if (!host) return;
      this._uiInjected = true;

      const card = document.createElement('div');
      card.className = 'bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3';
      card.innerHTML = [
        '<div class="flex items-center justify-between gap-2">',
        '  <h3 class="font-bold text-sm text-ashour flex items-center gap-2"><i class="fa-solid fa-wifi text-sky-600"></i> المزامنة المحلية بدون إنترنت (لابتوب المحل)</h3>',
        '  <label class="inline-flex items-center gap-1.5 cursor-pointer text-xs font-bold">',
        '    <input type="checkbox" id="lanHubEnabledToggle" class="w-4 h-4 accent-sky-600">',
        '    <span>تفعيل</span>',
        '  </label>',
        '</div>',
        '<p class="text-[11px] text-slate-500 leading-relaxed">يتزامن الهاتفان واللابتوب فورياً عبر راوتر المحل (D-Link) بدون إنترنت مع إرسال طلبات الطباعة مباشرةً للابتوب.</p>',
        '<div class="flex flex-col sm:flex-row gap-2">',
        '  <input type="url" id="lanHubUrlInput" dir="ltr" placeholder="https://192.168.1.50:8443" class="flex-1 bg-slate-50 border rounded-xl px-3 py-2 text-xs font-mono">',
        '  <button type="button" id="lanHubSaveBtn" class="bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 rounded-xl text-xs font-bold">حفظ</button>',
        '  <button type="button" id="lanHubTestBtn" class="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-2 rounded-xl text-xs font-bold">اختبار</button>',
        '</div>',
        '<div id="lanHubStatus" class="text-xs font-bold text-slate-500"></div>'
      ].join('');

      host.appendChild(card);

      const toggle = document.getElementById('lanHubEnabledToggle');
      const urlInput = document.getElementById('lanHubUrlInput');
      const saveBtn = document.getElementById('lanHubSaveBtn');
      const testBtn = document.getElementById('lanHubTestBtn');

      if (toggle) toggle.checked = this.isEnabled();
      if (urlInput) urlInput.value = this.getUrl();

      if (saveBtn) {
        saveBtn.addEventListener('click', () => {
          this.setConfig(!!(toggle && toggle.checked), urlInput ? urlInput.value : '');
          if (typeof toast === 'function') toast('تم حفظ إعدادات المزامنة المحلية', 'success');
        });
      }
      if (toggle) {
        toggle.addEventListener('change', () => {
          this.setConfig(toggle.checked, urlInput ? urlInput.value : '');
        });
      }
      if (testBtn) {
        testBtn.addEventListener('click', () => this.testConnection());
      }

      this._updateStatusUI();
    },

    hookSave() {
      if (typeof window.saveToStorage !== 'function' || window._lanSaveHooked) return;
      window._lanSaveHooked = true;
      window._origSaveToStorage = window.saveToStorage;
      const orig = window.saveToStorage;
      window.saveToStorage = async function (options) {
        const res = await orig.apply(this, arguments);
        if (!window.__ashourLocalSyncDisabledWhenFirebase || !window.__ashourLocalSyncDisabledWhenFirebase()) {
          LocalSync.schedulePush();
        }
        return res;
      };
    },

    init() {
      this.hookSave();
      this.injectSettingsCard();
      if (this.isEnabled()) this.connect();

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.isEnabled() && !this.connected) {
          this.connect();
        }
      });
    }
  };

  window.LocalSync = LocalSync;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => LocalSync.init());
  } else {
    LocalSync.init();
  }
})();
