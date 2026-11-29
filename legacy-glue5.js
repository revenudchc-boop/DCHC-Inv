/* App-wide extras from the old site: notification bell (invoices not yet viewed), change password, auto-refresh. */
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  function dialog(title, bodyHtml) {
    document.getElementById('xDlg')?.remove();
    const d = document.createElement('div');
    d.id = 'xDlg'; d.className = 'modal'; d.style.display = 'block';
    d.innerHTML = `<div class="modal-content" style="max-width:560px;margin:8vh auto;"><div class="modal-header"><h2>${title}</h2><div class="modal-actions"><span class="close-button" id="xDlgClose">&times;</span></div></div><div class="modal-body" style="padding:18px;">${bodyHtml}</div></div>`;
    document.body.appendChild(d);
    d.querySelector('#xDlgClose').onclick = () => d.remove();
    d.addEventListener('click', (e) => { if (e.target === d) d.remove(); });
    return d;
  }

  /* ---- change password ---- */
  window.showChangePassword = function () {
    const d = dialog('تغيير كلمة المرور', `
      <div class="search-field"><label>كلمة المرور الحالية</label><input type="password" id="cpCur" autocomplete="current-password"></div>
      <div class="search-field"><label>كلمة المرور الجديدة (8 أحرف على الأقل)</label><input type="password" id="cpNew" autocomplete="new-password"></div>
      <div class="search-field"><label>تأكيد كلمة المرور الجديدة</label><input type="password" id="cpNew2" autocomplete="new-password"></div>
      <div id="cpMsg" style="color:#ef4444;margin:8px 0;min-height:20px;"></div>
      <button class="btn btn-primary" id="cpSave">حفظ</button>`);
    d.querySelector('#cpSave').onclick = async () => {
      const cur = d.querySelector('#cpCur').value, n = d.querySelector('#cpNew').value, n2 = d.querySelector('#cpNew2').value, msg = d.querySelector('#cpMsg');
      if (!cur || !n || !n2) return (msg.textContent = 'أدخل كل الحقول');
      if (n !== n2) return (msg.textContent = 'كلمتا المرور غير متطابقتين');
      if (n.length < 8) return (msg.textContent = 'كلمة المرور الجديدة أقل من 8 أحرف');
      try { await DCHC.api.changePassword(cur, n); d.remove(); showNotification('تم تغيير كلمة المرور', 'success'); }
      catch (e) { msg.textContent = /wrong/.test(e.message) ? 'كلمة المرور الحالية غير صحيحة' : e.message; }
    };
  };

  /* ---- bell ---- */
  async function refreshBell() {
    const b = document.getElementById('bellCount'); if (!b) return;
    try { const r = await DCHC.api.unviewed(); b.textContent = r.count > 99 ? '99+' : r.count; b.style.display = r.count ? 'inline-block' : 'none'; window.__unviewed = r; } catch {}
  }
  window.showUnviewed = async function () {
    await refreshBell();
    const r = window.__unviewed || { count: 0, rows: [] };
    const rows = r.rows.map((x) => `<tr style="cursor:pointer" onclick="document.getElementById('xDlg').remove();DCHC_open('${esc(x.finalNumber)}')"><td>${esc(x.finalNumber)}</td><td>${esc((x.date || '').slice(0, 10))}</td><td>${esc(x.customer)}</td><td>${Number(x.total || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${esc(x.currency)}</td></tr>`).join('');
    const d = dialog('فواتير لم تتم معاينتها', r.count ? `<p>عدد الفواتير: <strong>${r.count}</strong>${r.count > r.rows.length ? ` (أحدث ${r.rows.length})` : ''}</p>
      <div style="max-height:50vh;overflow:auto"><table class="report-table"><thead><tr><th>الفاتورة</th><th>التاريخ</th><th>العميل</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div style="margin-top:12px"><button class="btn btn-outline btn-sm" id="markAllV">تحديد المعروضة كمعاينة</button></div>` : '<p>كل الفواتير تمت معاينتها ✅</p>');
    d.querySelector('#markAllV')?.addEventListener('click', async () => {
      const keys = r.rows.map((x) => x.finalNumber + '|' + (x.draftNumber || ''));
      await DCHC.api.setViewed(keys); d.remove(); refreshBell(); showNotification('تم التحديد', 'success');
      window.dispatchEvent(new Event('dchc:refresh-list'));
    });
  };
  window.DCHC_open = async (n) => { const d = await DCHC.api.invoice(n); window.openLegacyInvoice(d); };

  /* ---- auto-refresh (off by default, minimum 5 minutes) ---- */
  let timer = null;
  function applyRefresh() {
    clearInterval(timer); timer = null;
    const s = JSON.parse(localStorage.getItem('autoRefresh') || '{"on":false,"min":5}');
    if (s.on) timer = setInterval(() => { if (document.visibilityState === 'visible') { window.dispatchEvent(new Event('dchc:refresh-list')); refreshBell(); } }, Math.max(5, s.min) * 60000);
  }
  window.openRefreshSettings = function () {
    const s = JSON.parse(localStorage.getItem('autoRefresh') || '{"on":false,"min":5}');
    const d = dialog('التحديث التلقائي', `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="arOn" ${s.on ? 'checked' : ''}> تفعيل التحديث التلقائي للقائمة</label>
      <div class="search-field" style="margin-top:10px"><label>كل كم دقيقة (5 أو أكثر)</label><input type="number" id="arMin" min="5" value="${s.min}"></div>
      <p style="opacity:.7;font-size:.85em">كل تحديث بيقرأ من قاعدة البيانات، فالحد الأدنى 5 دقائق للحفاظ على الحصة.</p>
      <button class="btn btn-primary" id="arSave">حفظ</button>`);
    d.querySelector('#arSave').onclick = () => {
      localStorage.setItem('autoRefresh', JSON.stringify({ on: d.querySelector('#arOn').checked, min: Math.max(5, parseInt(d.querySelector('#arMin').value) || 5) }));
      applyRefresh(); d.remove(); showNotification('تم حفظ إعداد التحديث', 'success');
    };
  };

  /* ---- install the buttons once the app is shown ---- */
  window.addEventListener('dchc:app-ready', () => {
    const bar = document.querySelector('.topbar-right');
    if (bar && !document.getElementById('bellBtn')) {
      bar.insertAdjacentHTML('afterbegin', `<button class="btn btn-outline btn-sm" id="bellBtn" onclick="showUnviewed()" title="فواتير لم تُعاين"><i class="fas fa-bell"></i> <span id="bellCount" style="display:none;background:#ef4444;color:#fff;border-radius:10px;padding:0 6px;font-size:.75em"></span></button>
        <button class="btn btn-outline btn-sm" onclick="openRefreshSettings()" title="التحديث التلقائي"><i class="fas fa-sync-alt"></i></button>
        <button class="btn btn-outline btn-sm" onclick="showChangePassword()" title="تغيير كلمة المرور"><i class="fas fa-key"></i></button>`);
    }
    const me = window.DCHC && window.DCHC.me;
    if (me && me.kind !== 'user') ['bellBtn'].forEach((id) => document.getElementById(id)?.remove());
    if (me && me.kind !== 'user') document.querySelector('[onclick="showChangePassword()"]')?.remove();
    refreshBell(); applyRefresh();
  });
})();

window.printStatement = function () {
  const content = document.getElementById('statementBody');
  if (!content || !content.innerHTML.trim()) { showNotification('لا يوجد كشف حساب للطباعة', 'error'); return; }
  const g = (id) => (document.getElementById(id) || {}).value || '';
  const accountId = g('statementAccount'), from = g('statementDateFrom'), to = g('statementDateTo');
  const w = window.open('', '_blank', 'width=1100,height=800');
  if (!w) return;
  w.document.write(`<html dir="rtl"><head><meta charset="UTF-8"><title>كشف حساب - ${accountId}</title>
<style>body{font-family:Cairo,Arial,sans-serif;padding:20px;direction:rtl}table{width:100%;border-collapse:collapse;margin-top:10px}th{background:#1e3c72;color:#fff;padding:10px;text-align:right}td{padding:8px;border-bottom:1px solid #ddd}h3,h4{color:#1e3c72}.footer{margin-top:20px;text-align:center;font-size:.8em;color:#666}@media print{body{padding:0}}</style></head><body>
<h3>شركة دمياط لتداول الحاويات و البضائع</h3><h4>كشف حساب: ${accountId}</h4>
<p>تاريخ التقرير: ${new Date().toLocaleDateString('ar-EG')}</p>
${from || to ? `<p>الفترة: ${from || 'البداية'} إلى ${to || 'النهاية'}</p>` : ''}
${content.innerHTML}
<div class="footer"><p>شكراً لتعاملكم مع شركة دمياط لتداول الحاويات و البضائع</p></div>
<script>window.onload=function(){window.print()}<\/script></body></html>`);
  w.document.close();
};

window.toggleAdvancedSearch = function () {
  const body = document.getElementById('advancedSearchBody');
  const icon = document.getElementById('searchToggleIcon');
  if (!body) return;
  const open = body.classList.contains('show');
  body.classList.toggle('show', !open);
  body.style.display = open ? 'none' : 'block';
  if (icon) icon.style.transform = open ? 'rotate(0)' : 'rotate(180deg)';
};

/* Esc closes the top-most open dialog (extra: the old site only did it for a few overlays) */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const xd = document.getElementById('xDlg'); if (xd) { xd.remove(); return; }
  const open = [...document.querySelectorAll('.modal')].filter((m) => m.id !== 'xDlg' && getComputedStyle(m).display !== 'none' && (m.classList.contains('show') || m.style.display === 'flex' || m.style.display === 'block'));
  const m = open[open.length - 1]; if (!m) return;
  if (m.id === 'modal') { document.getElementById('modal').classList.remove('show'); return; }
  const c = m.querySelector('.close-button'); if (c) c.click(); else { m.style.display = 'none'; m.classList.remove('show'); }
});

/* linked invoices of a payment may not be in the loaded list (other type / page): fetch them by number and cache */
window.__linkCache = window.__linkCache || {};
window.findLinkedInvoice = function (key) {
  return invoicesData.find((i) => getInvoiceKey(i) === key) || window.__linkCache[key] || null;
};
(function () {
  const orig = window.renderPaymentsView; if (!orig) return;
  let busy = false;
  window.renderPaymentsView = function () {
    const r = orig.apply(this, arguments);
    try {
      const keys = new Set();
      (paymentsData || []).forEach((p) => (p.linkedInvoices || []).forEach((k) => { if (!window.findLinkedInvoice(k) && !(k in window.__linkCache)) keys.add(k); }));
      if (keys.size && !busy) {
        busy = true;
        Promise.all([...keys].slice(0, 60).map(async (k) => {
          try { window.__linkCache[k] = window.toLegacyInvoice(await DCHC.api.invoice(k.split('|')[0])); }
          catch { window.__linkCache[k] = null; }
        })).then(() => { busy = false; try { orig.apply(window, []); } catch {} });
      }
    } catch {}
    return r;
  };
})();

/* QR landing page: the qr-mode CSS hides the page clone html2canvas makes, so the PDF came out blank. Swap the class while exporting. */
(function () {
  const orig = window.exportSingleInvoice; if (typeof orig !== 'function') return;
  window.exportSingleInvoice = async function () {
    const q = document.body.classList.contains('qr-mode');
    if (q) { document.body.classList.remove('qr-mode'); document.body.classList.add('qr-exporting'); }
    try { return await orig.apply(this, arguments); }
    finally { if (q) { document.body.classList.remove('qr-exporting'); document.body.classList.add('qr-mode'); } }
  };
})();

/* Optional first-login password prompt. The server only sets me.pwPrompt when the admin switch is on and this user has not answered yet. */
(function () {
  window.addEventListener('dchc:app-ready', () => {
    const me = window.DCHC && window.DCHC.me;
    if (!me || !me.pwPrompt || me.kind !== 'user') return;
    const mark = (action) => window.DCHC.api.call('/api/pwprompt-seen', { method: 'POST', body: { action } }).catch(() => {});
    setTimeout(() => {
      const ov = document.createElement('div');
      ov.id = 'pwPromptDlg'; ov.className = 'modal'; ov.style.display = 'block';
      ov.innerHTML = `<div class="modal-content" style="max-width:420px;margin:15vh auto;text-align:center;"><div class="modal-body" style="padding:24px;">
        <h2 style="margin-bottom:18px;">تحب تغير الباسورد؟</h2>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <button class="btn btn-primary" id="pwpChange">تغيير</button>
          <button class="btn btn-secondary" id="pwpLater">ذكرني لاحقا</button>
          <button class="btn btn-secondary" id="pwpSkip">تخطي</button></div></div></div>`;
      document.body.appendChild(ov);
      ov.querySelector('#pwpChange').onclick = async () => { await mark('done'); ov.remove(); window.showChangePassword && window.showChangePassword(); };
      ov.querySelector('#pwpLater').onclick = async () => { await mark('later'); ov.remove(); };
      ov.querySelector('#pwpSkip').onclick = async () => { await mark('done'); ov.remove(); };
    }, 600);
  });
})();
