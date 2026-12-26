/**
 * DCHC-Inv — واجهة النظام (تعمل مع Worker + Turso).
 * كل البيانات تُقرأ من الـ API؛ ملفات XML تُحلَّل في متصفح المدير ثم تُرفع على دفعات.
 */
import { Api, parseXmlText, sha256Hex, parseCreditXml } from './api.js';

const api = new Api(window.DCHC_API_BASE || '');
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n == null || n === '' || Number.isNaN(Number(n)) ? '' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const n0 = (n) => (n == null ? '' : Number(n).toLocaleString('en-US'));

let ME = null;
const state = { type: 'cash', page: 1, perPage: 25, filters: {}, rows: [], total: 0, pages: 1 };

/* ------------------------------------------------------------- login */

// A disabled user with an open session: the API answers 'disabled' on the next request, so drop them to the login screen with the admin's message.
window.addEventListener('dchc:disabled', (ev) => {
  ME = null;
  try { viewedInvoices.clear(); } catch {}
  try { closeModal(); } catch {}
  showLogin(String(ev.detail || 'تم إيقاف حسابك. يرجى التواصل مع إدارة النظام.'));
});

function showLogin(msg, kind = 'error') {
  $('#loginScreen').style.display = 'flex';
  $('#mainApp').style.display = 'none';
  const box = $('#loginMessage');
  box.textContent = msg || '';
  box.className = 'login-message' + (msg ? ' ' + kind : '');
}

function showApp() {
  window.DCHC = { api, me: ME };
  if (window.DCHC_i18n) window.DCHC_i18n.onMe(ME);
  if (window.initNewsBar) window.initNewsBar();
  window.dispatchEvent(new Event('dchc:app-ready'));
  $('#loginScreen').style.display = 'none';
  $('#mainApp').style.display = 'block';
  const isAdmin = ME.userType === 'admin';
  const isManager = ME.userType === 'manager'; // every invoice + invoice tools, no admin screen, no payment recording
  $('#sidebarName').textContent = ME.username || '-';
  $('#sidebarRole').textContent = ME.kind === 'guest' ? '● زائر' : isAdmin ? '● مدير عام' : isManager ? '● مدير فواتير' : '● عميل';
  $('#sidebarAvatar').textContent = (ME.username || 'م').slice(0, 1).toUpperCase();
  $('#adminSection').style.display = isAdmin ? '' : 'none';
  $$('[data-admin]').forEach((a) => (a.style.display = isAdmin ? '' : 'none'));
  $$('[data-user]').forEach((a) => (a.style.display = ME.kind === 'user' && !isManager ? '' : 'none'));
  route();
}

async function doLogin() {
  const username = $('#loginUsername').value.trim();
  const password = $('#loginPassword').value;
  if (!username || !password) return showLogin('أدخل اسم المستخدم وكلمة المرور');
  try {
    await api.login(username, password);
    ME = await api.me();
    showApp();
  } catch (e) {
    if (e.code === 'disabled') return showLogin(e.message);
    showLogin(e.message === 'invalid credentials' ? 'بيانات الدخول غير صحيحة' : /too many/.test(e.message) ? 'محاولات كثيرة خاطئة. حاول مرة أخرى بعد 15 دقيقة.' : 'تعذر تسجيل الدخول: ' + e.message);
  }
}

async function doGuest() {
  const taxNumber = $('#guestTaxNumber').value.trim();
  const blNumber = $('#guestBlNumber').value.trim();
  if (!taxNumber || !blNumber) return showLogin('لازم تدخل الرقم الضريبي ورقم البوليصة مع بعض');
  try {
    await api.guest(taxNumber, blNumber);
    ME = await api.me();
    showApp();
  } catch (e) {
    showLogin(e.message);
  }
}

async function logout() {
  try { await api.logout(); } catch {}
  ME = null;
  try { viewedInvoices.clear(); } catch {} // ticks belong to the signed-in user only; never carry them to the next login in the same page
  showLogin('', 'info');
}

/* ------------------------------------------------------------- router */

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || 'invoices?type=cash';
  const [path, qs] = raw.split('?');
  return { path, params: new URLSearchParams(qs || '') };
}

async function route() {
  if (!ME) return;
  const { path, params } = parseHash();
  $$('#sidebarNav a').forEach((a) => a.classList.remove('active'));
  const view = $('#view');
  view.innerHTML = '<div class="no-data">جارٍ التحميل…</div>';
  try {
    window.leaveCredits && window.leaveCredits();
    if (path === 'credits') {
      $('[data-nav="credits"]')?.classList.add('active');
      $('#pageTitle').textContent = 'إشعارات الخصم';
      await window.mountCredits();
    } else if (path === 'invoices') {
      state.type = params.get('type') || '';
      const nav = state.type === 'cash' ? 'cash' : state.type === 'postponed' ? 'postponed' : 'all';
      $(`#sidebarNav a[data-nav="${nav}"]`)?.classList.add('active');
      $('#pageTitle').textContent = state.type === 'cash' ? 'الفواتير النقدية' : state.type === 'postponed' ? 'الفواتير الآجلة' : 'كل الفواتير';
      await window.mountList(state.type);
    } else if (path === 'containers') {
      $('[data-nav="containers"]')?.classList.add('active');
      $('#pageTitle').textContent = 'بحث الحاويات';
      renderContainers();
    } else if (path === 'statement') {
      $('[data-nav="statement"]')?.classList.add('active');
      $('#pageTitle').textContent = 'كشف حساب';
      view.innerHTML = '<div class="card"><div class="card-body"><button class="btn btn-primary" onclick="openAccountStatement()"><i class="fas fa-file-invoice-dollar"></i> فتح كشف الحساب</button></div></div>';
      window.openAccountStatement();
    } else if (path === 'payments') {
      if (ME.kind !== 'user') { location.hash = '#invoices?type=cash'; return; }
      $('[data-nav="payments"]')?.classList.add('active');
      $('#pageTitle').textContent = 'السدادات';
      view.innerHTML = window.statCardsHTML() + `<div class="reports-container" id="reportsContainer" style="display:none"></div><div id="dataViewContainer"></div><div class="pagination" id="pagination"></div>`;
      window.currentUser = window.curUser(); $('#pageSubtitle').textContent = '';
      await window.openAllPaymentsView();
    } else if (path === 'reports') {
      $('[data-nav="reports"]')?.classList.add('active');
      $('#pageTitle').textContent = 'التقارير';
      await window.mountList('');
      await window.showReports('daily');
    } else if (path === 'admin/files') {
      $('[data-nav="admin-files"]')?.classList.add('active');
      $('#pageTitle').textContent = 'ملفات البيانات';
      await renderAdminFiles();
    } else if (path === 'admin/schedules') {
      $('[data-nav="admin-schedules"]')?.classList.add('active');
      $('#pageTitle').textContent = 'الإرسال المجدول';
      await window.renderAdminSchedules();
    } else if (path === 'admin/news') {
      if (ME.userType !== 'admin') { location.hash = '#invoices?type=cash'; return; }
      $('[data-nav="admin-news"]')?.classList.add('active');
      $('#pageTitle').textContent = 'شريط الأخبار';
      await renderAdminNews();
    } else if (path === 'admin/activity') {
      if (ME.userType !== 'admin') { location.hash = '#invoices?type=cash'; return; }
      $('[data-nav="admin-activity"]')?.classList.add('active');
      $('#pageTitle').textContent = 'نشاط المستخدمين';
      await renderAdminActivity();
    } else if (path === 'admin/invoice-delete') {
      if (ME.userType !== 'admin') { location.hash = '#invoices?type=cash'; return; }
      $('[data-nav="admin-invoice-delete"]')?.classList.add('active');
      $('#pageTitle').textContent = 'حذف فاتورة';
      await renderAdminInvoiceDelete();
    } else if (path === 'admin/users') {
      $('[data-nav="admin-users"]')?.classList.add('active');
      $('#pageTitle').textContent = 'المستخدمون';
      await renderAdminUsers();
    } else {
      location.hash = '#invoices?type=cash';
    }
  } catch (e) {
    view.innerHTML = `<div class="no-data">خطأ: ${esc(e.message)}</div>`;
  }
}

/* ------------------------------------------------------------- invoices */

function filterField(id, label, ph, val = '') {
  return `<div class="search-field"><label>${label}</label><input id="${id}" placeholder="${ph}" value="${esc(val)}"></div>`;
}

function renderInvoices() {
  const f = state.filters;
  $('#view').innerHTML = `
  <div class="card">
    <div class="card-header"><h3><i class="fas fa-search"></i> بحث</h3></div>
    <div class="card-body">
      <div class="search-grid">
        ${filterField('fFinal', 'رقم الفاتورة', 'مثال: C12345', f.final)}
        ${filterField('fDraft', 'الرقم المبدئي', 'الرقم المبدئي', f.draft)}
        ${filterField('fCustomer', 'العميل', 'اسم أو رقم العميل', f.customer)}
        ${filterField('fContract', 'رقم العقد', 'رقم العقد', f.contract)}
        ${filterField('fVessel', 'السفينة', 'اسم السفينة', f.vessel)}
        ${filterField('fBl', 'البوليصة', 'رقم البوليصة', f.bl)}
        ${filterField('fContainer', 'حاوية', 'رقم الحاوية (بحث جزئي)', f.container)}
        ${filterField('fFrom', 'من تاريخ', '', f.from)}
        ${filterField('fTo', 'إلى تاريخ', '', f.to)}
        ${ME.kind === 'user' ? `<div class="search-field"><label>حالة العرض</label>
          <select id="fStatus">
            <option value="">الكل</option>
            <option value="viewed" ${f.status === 'viewed' ? 'selected' : ''}>تمت مشاهدتها</option>
            <option value="not_viewed" ${f.status === 'not_viewed' ? 'selected' : ''}>لم تُشاهد</option>
          </select></div>` : ''}
      </div>
      <div class="search-actions">
        <button class="btn btn-primary" id="searchBtn"><i class="fas fa-search"></i> بحث</button>
        <button class="btn btn-outline" id="clearBtn"><i class="fas fa-times"></i> مسح</button>
        <button class="btn btn-outline" id="exportBtn"><i class="fas fa-file-export"></i> تصدير CSV</button>
      </div>
      <small class="form-text">التواريخ بصيغة YYYY-MM-DD. البحث بالحاويات: قيمة واحدة = بحث جزئي، عدة قيم مفصولة بفاصلة = مطابقة تامة.</small>
    </div>
  </div>
  <div class="card">
    <div class="card-header"><h3><i class="fas fa-file-invoice"></i> النتائج</h3><span class="card-badge" id="resultCount">-</span></div>
    <div class="card-body">
      <div class="table-responsive"><table class="data-table" id="invTable">
        <thead><tr>
          <th>رقم الفاتورة</th><th>التاريخ</th><th>العميل</th><th>العقد</th><th>السفينة</th><th>البوليصة</th>
          <th>الإجمالي</th><th>الضرائب</th><th>المتبقي</th><th></th>
        </tr></thead>
        <tbody><tr><td colspan="10" class="no-data">جارٍ التحميل…</td></tr></tbody>
      </table></div>
      <div class="pagination" id="pager"></div>
    </div>
  </div>`;

  $('#searchBtn').onclick = () => {
    state.filters = {
      final: $('#fFinal').value.trim(), draft: $('#fDraft').value.trim(), customer: $('#fCustomer').value.trim(),
      contract: $('#fContract').value.trim(), vessel: $('#fVessel').value.trim(), bl: $('#fBl').value.trim(),
      container: $('#fContainer').value.trim(), from: $('#fFrom').value.trim(), to: $('#fTo').value.trim(),
      status: $('#fStatus') ? $('#fStatus').value : '',
    };
    state.page = 1;
    loadInvoices();
  };
  $('#clearBtn').onclick = () => { state.filters = {}; state.page = 1; renderInvoices(); };
  $('#exportBtn').onclick = exportCsv;
  $('#invTable').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open]');
    if (btn) openInvoice(btn.dataset.open);
  });
  loadInvoices();
}

async function loadInvoices() {
  const f = state.filters;
  const params = {
    type: state.type, page: state.page, perPage: state.perPage,
    final: f.final, draft: f.draft, customer: f.customer, contract: f.contract, vessel: f.vessel,
    bl: f.bl, container: f.container, from: f.from, to: f.to, status: f.status,
  };
  const res = await api.invoices(params);
  state.rows = res.rows;
  state.total = res.total;
  state.pages = res.pages;
  const tb = $('#invTable tbody');
  if (!res.rows.length) {
    tb.innerHTML = '<tr><td colspan="10" class="no-data">لا توجد فواتير مطابقة</td></tr>';
  } else {
    tb.innerHTML = res.rows.map((r) => `
      <tr>
        <td><strong>${esc(r.finalNumber)}</strong>${r.draftNumber ? `<div class="form-text">${esc(r.draftNumber)}</div>` : ''}</td>
        <td>${esc(r.finalizedDate || '')}</td>
        <td>${esc(r.payeeCustomer || '')}</td>
        <td>${esc(r.contractCustomer || '')}</td>
        <td>${esc(r.vessel || '')}</td>
        <td>${esc(r.blNumber || '')}</td>
        <td class="currency-amount">${fmt(r.total)} ${esc(r.currency === 'USAD' ? 'USD' : (r.currency || ''))}</td>
        <td class="currency-amount">${fmt(r.taxes)}</td>
        <td class="currency-amount">${fmt(r.owed)}</td>
        <td><button class="btn btn-sm btn-outline" data-open="${esc(r.finalNumber)}"><i class="fas fa-eye"></i></button></td>
      </tr>`).join('');
  }
  $('#resultCount').textContent = `${n0(res.total)} فاتورة`;
  $('#pageSubtitle').textContent = `إجمالي ${n0(res.total)} فاتورة`;
  renderPager();
}

function renderPager() {
  const p = $('#pager');
  if (!p) return;
  const cur = state.page, pages = state.pages;
  if (pages <= 1) { p.innerHTML = ''; return; }
  const btn = (n, label = n, cls = '') => `<button class="pagination-btn ${cls}" data-page="${n}">${label}</button>`;
  const parts = [];
  parts.push(btn(cur - 1, '<i class="fas fa-chevron-right"></i>', cur <= 1 ? 'disabled' : ''));
  const start = Math.max(1, cur - 2), end = Math.min(pages, start + 4);
  if (start > 1) parts.push(btn(1));
  for (let i = start; i <= end; i++) parts.push(btn(i, i, i === cur ? 'active' : ''));
  if (end < pages) parts.push(btn(pages));
  parts.push(btn(cur + 1, '<i class="fas fa-chevron-left"></i>', cur >= pages ? 'disabled' : ''));
  p.innerHTML = parts.join('');
  p.onclick = (e) => {
    const b = e.target.closest('[data-page]');
    if (!b || b.classList.contains('disabled')) return;
    const n = Number(b.dataset.page);
    if (n >= 1 && n <= pages) { state.page = n; loadInvoices(); }
  };
}

function exportCsv() {
  const head = ['رقم الفاتورة', 'المبدئي', 'التاريخ', 'العميل', 'العقد', 'السفينة', 'البوليصة', 'العملة', 'الإجمالي', 'الضرائب', 'المتبقي'];
  const lines = [head.join(',')];
  for (const r of state.rows) {
    lines.push([r.finalNumber, r.draftNumber, r.finalizedDate, r.payeeCustomer, r.contractCustomer, r.vessel, r.blNumber, r.currency, r.total, r.taxes, r.owed]
      .map((v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`).join(','));
  }
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `invoices_${state.type || 'all'}_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ------------------------------------------------------------- invoice detail */

async function openInvoice(finalNumber) {
  try {
    const d = await api.invoice(finalNumber);
    const inv = d.invoice || {};
    if (ME.kind === 'user') api.markViewed([`${inv.final_number}|${inv.draft_number || ''}`]).catch(() => {});
    window.__listNumbers = (state.rows || []).map((r) => r.finalNumber);
    window.openLegacyInvoice(d);
  } catch (e) {
    openModal('الفاتورة ' + finalNumber, `<div class="no-data">تعذر تحميل الفاتورة: ${esc(e.message)}</div>`);
  }
}
window.__openByNumber = openInvoice;

/* ------------------------------------------------------------- containers */

function renderContainers() {
  $('#view').innerHTML = `
  <div class="card">
    <div class="card-header"><h3><i class="fas fa-box"></i> بحث بالحاوية</h3></div>
    <div class="card-body">
      <div class="search-grid">
        <div class="search-field"><label>رقم الحاوية</label><input id="cOne" placeholder="مثال: MSCU1234567"></div>
      </div>
      <div class="search-actions"><button class="btn btn-primary" id="cSearch"><i class="fas fa-search"></i> بحث</button></div>
      <div id="cResult"></div>
    </div>
  </div>
  <div class="card">
    <div class="card-header"><h3><i class="fas fa-list"></i> مطابقة قائمة حاويات</h3></div>
    <div class="card-body">
      <div class="form-group">
        <label>الصق قائمة الحاويات (كل حاوية في سطر أو مفصولة بفاصلة)</label>
        <textarea id="cList" rows="6" placeholder="MSCU1234567&#10;TGHU7654321"></textarea>
      </div>
      <div class="search-actions"><button class="btn btn-primary" id="cLookup"><i class="fas fa-check-double"></i> مطابقة</button></div>
      <div id="cLookupResult"></div>
    </div>
  </div>`;

  $('#cSearch').onclick = async () => {
    const v = $('#cOne').value.trim();
    if (!v) return;
    const box = $('#cResult');
    box.innerHTML = '<div class="no-data">جارٍ البحث…</div>';
    try {
      const r = await api.containers(v);
      if (!r.rows.length) return (box.innerHTML = '<div class="no-data">لا توجد فواتير لهذه الحاوية</div>');
      box.innerHTML = `<h4 class="section-title">${esc(r.container)} — ${r.count} فاتورة</h4>
        <div class="table-responsive"><table class="data-table">
        <thead><tr><th>رقم الفاتورة</th><th>التاريخ</th><th>العميل</th><th>السفينة</th><th>الإجمالي</th><th></th></tr></thead>
        <tbody>${r.rows.map((x) => `<tr><td>${esc(x[0])}</td><td>${esc(x[1] || '')}</td><td>${esc(x[2] || '')}</td><td>${esc(x[3] || '')}</td><td class="currency-amount">${fmt(x[4])}</td><td><button class="btn btn-sm btn-outline" data-open="${esc(x[0])}"><i class="fas fa-eye"></i></button></td></tr>`).join('')}</tbody>
        </table></div>`;
      box.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openInvoice(b.dataset.open)));
    } catch (e) {
      box.innerHTML = `<div class="no-data">خطأ: ${esc(e.message)}</div>`;
    }
  };

  $('#cLookup').onclick = async () => {
    const list = $('#cList').value.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    if (!list.length) return;
    const box = $('#cLookupResult');
    box.innerHTML = '<div class="no-data">جارٍ المطابقة…</div>';
    try {
      const r = await api.containerLookup(list);
      box.innerHTML = `<div class="stats-grid">
          <div class="stat-card"><div class="stat-value">${n0(r.requested)}</div><div class="stat-label">مطلوبة</div></div>
          <div class="stat-card"><div class="stat-value">${n0(r.found)}</div><div class="stat-label">موجودة</div></div>
          <div class="stat-card"><div class="stat-value">${n0(r.missing.length)}</div><div class="stat-label">غير موجودة</div></div>
        </div>
        ${r.missing.length ? `<h4 class="section-title">غير موجودة (${r.missing.length})</h4><div class="info-box">${r.missing.map(esc).join('، ')}</div>` : ''}
        ${r.invoices.length ? `<h4 class="section-title">فواتير الحاويات الموجودة</h4>
          <div class="table-responsive"><table class="data-table"><thead><tr><th>الحاوية</th><th>الفاتورة</th><th></th></tr></thead>
          <tbody>${r.invoices.slice(0, 500).map((x) => `<tr><td>${esc(x.container)}</td><td>${esc(x.finalNumber)}</td><td><button class="btn btn-sm btn-outline" data-open="${esc(x.finalNumber)}"><i class="fas fa-eye"></i></button></td></tr>`).join('')}</tbody></table></div>` : ''}`;
      box.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openInvoice(b.dataset.open)));
    } catch (e) {
      box.innerHTML = `<div class="no-data">خطأ: ${esc(e.message)}</div>`;
    }
  };
}

/* ------------------------------------------------------------- statement */

function renderStatement() {
  const account = ME.kind === 'guest' ? '' : ME.contractCustomerId || '';
  $('#view').innerHTML = `
  <div class="card">
    <div class="card-header"><h3><i class="fas fa-file-invoice-dollar"></i> كشف حساب</h3></div>
    <div class="card-body">
      <div class="search-grid">
        <div class="search-field"><label>الحساب (الرقم الضريبي / رقم العميل)</label><input id="stAccount" value="${esc(account)}"></div>
        <div class="search-field"><label>من تاريخ</label><input id="stFrom"></div>
        <div class="search-field"><label>إلى تاريخ</label><input id="stTo"></div>
      </div>
      <div class="search-actions"><button class="btn btn-primary" id="stBtn"><i class="fas fa-search"></i> عرض</button></div>
      <div id="stResult"></div>
    </div>
  </div>`;
  $('#stBtn').onclick = async () => {
    const box = $('#stResult');
    const accountVal = $('#stAccount').value.trim();
    if (!accountVal) return (box.innerHTML = '<div class="no-data">أدخل الحساب</div>');
    box.innerHTML = '<div class="no-data">جارٍ التحميل…</div>';
    try {
      const r = await api.statement(accountVal, $('#stFrom').value.trim(), $('#stTo').value.trim());
      box.innerHTML = `
        <div class="table-responsive"><table class="data-table">
        <thead><tr><th>التاريخ</th><th>المرجع</th><th>البيان</th><th>مدين</th><th>دائن</th><th>العملة</th></tr></thead>
        <tbody>${r.rows.map((x) => `<tr><td>${esc(x.date || '')}</td><td>${esc(x.ref)}</td><td>${esc(x.desc)}</td><td class="currency-amount">${fmt(x.debit)}</td><td class="currency-amount">${fmt(x.credit)}</td><td>${esc(x.currency)}</td></tr>`).join('') || '<tr><td colspan="6" class="no-data">لا توجد حركات</td></tr>'}</tbody>
        </table></div>
        <div class="summary-box"><div class="summary-row total-amount"><span>الرصيد</span><strong>${fmt(r.balance)}</strong></div></div>`;
    } catch (e) {
      box.innerHTML = `<div class="no-data">خطأ: ${esc(e.message)}</div>`;
    }
  };
}

/* ------------------------------------------------------------- reports */

function renderReports() {
  $('#view').innerHTML = `
  <div class="card">
    <div class="card-header"><h3><i class="fas fa-chart-line"></i> تقرير</h3></div>
    <div class="card-body">
      <div class="search-grid">
        <div class="search-field"><label>نوع التقرير</label>
          <select id="rpType">
            <option value="daily">يومي</option>
            <option value="monthly">شهري</option>
            <option value="customer">حسب العميل</option>
            <option value="vessel">حسب السفينة</option>
          </select></div>
        <div class="search-field"><label>من تاريخ</label><input id="rpFrom"></div>
        <div class="search-field"><label>إلى تاريخ</label><input id="rpTo"></div>
      </div>
      <div class="search-actions"><button class="btn btn-primary" id="rpBtn"><i class="fas fa-play"></i> تشغيل</button></div>
      <div id="rpResult"></div>
    </div>
  </div>`;
  $('#rpBtn').onclick = async () => {
    const box = $('#rpResult');
    box.innerHTML = '<div class="no-data">جارٍ التحميل…</div>';
    try {
      const r = await api.reports($('#rpType').value, $('#rpFrom').value.trim(), $('#rpTo').value.trim());
      const label = { daily: 'اليوم', monthly: 'الشهر', customer: 'العميل', vessel: 'السفينة' }[r.type];
      box.innerHTML = `<div class="table-responsive"><table class="data-table">
        <thead><tr><th>${label}</th><th>عدد الفواتير</th><th>الإجمالي</th><th>الضرائب</th></tr></thead>
        <tbody>${r.rows.map((x) => `<tr><td>${esc(x.key || '')}</td><td>${n0(x.count)}</td><td class="currency-amount">${fmt(x.total)}</td><td class="currency-amount">${fmt(x.taxes)}</td></tr>`).join('') || '<tr><td colspan="4" class="no-data">لا توجد بيانات</td></tr>'}</tbody>
        </table></div>`;
    } catch (e) {
      box.innerHTML = `<div class="no-data">خطأ: ${esc(e.message)}</div>`;
    }
  };
}

/* ------------------------------------------------------------- admin: data files */

async function renderAdminFiles() {
  $('#view').innerHTML = `
  <div class="card" style="margin-bottom:16px">
    <div class="card-header"><h3><i class="fas fa-robot"></i> الرفع التلقائي من الكمبيوتر</h3></div>
    <div class="card-body">
      <small class="form-text">رمز خاص يسمح برفع الملفات فقط (لا يقرأ أي بيانات). يظهر مرة واحدة عند الإنشاء. إنشاء رمز جديد يلغي القديم.</small>
      <div class="search-actions" style="margin-top:8px">
        <button class="btn btn-primary btn-sm" id="upTokCreate"><i class="fas fa-key"></i> إنشاء رمز رفع</button>
        <button class="btn btn-outline btn-sm" id="upTokRevoke"><i class="fas fa-ban"></i> إلغاء الرمز</button>
        <span id="upTokState" class="form-text"></span>
      </div>
      <div id="upTokShow" style="display:none;margin-top:8px"><code id="upTokVal" style="user-select:all;word-break:break-all"></code></div>
    </div>
  </div>

  <div class="card">
    <div class="card-header"><h3><i class="fas fa-upload"></i> رفع ملفات الفواتير (XML)</h3></div>
    <div class="card-body">
      <div class="form-group">
        <label>اختر ملفات الفواتير datatxt_Q*.txt (أي اسم)</label>
        <input type="file" id="fileInput" multiple accept=".txt,.xml,text/plain">
        <small class="form-text">يُحلَّل الملف داخل المتصفح ثم يُرفع على دفعات إلى الخادم. الملف المرفوع سابقًا (نفس البصمة) يُتجاهل تلقائيًا.</small>
      </div>
      <div class="search-actions">
        <button class="btn btn-primary" id="uploadBtn"><i class="fas fa-cloud-upload-alt"></i> تحليل ورفع</button>
        <label class="form-text" style="display:flex;align-items:center;gap:6px;margin:0;">
          <input type="checkbox" id="dryRun"> فحص فقط بدون رفع
        </label>
        <button class="btn btn-outline" id="uploadReportBtn"><i class="fas fa-clipboard-list"></i> تقرير الرفع</button>
      </div>
      <div id="uploadLog"></div>
    </div>
  </div>
  <div class="card">
    <div class="card-header"><h3><i class="fas fa-receipt"></i> رفع إشعارات الخصم (XML)</h3></div>
    <div class="card-body">
      <div class="form-group">
        <label>اختر ملف إشعارات الخصم (أي اسم)</label>
        <input type="file" id="creditInput" accept=".txt,.xml,text/plain">
        <small class="form-text">تُحفظ الإشعارات مباشرة في إشعارات الخصم. المكرر بنفس المحتوى يُتجاهل، ولا يُحذف شيء.</small>
      </div>
      <div class="search-actions">
        <button class="btn btn-primary" id="creditBtn"><i class="fas fa-cloud-upload-alt"></i> تحليل ورفع الإشعارات</button>
        <label class="form-text" style="display:flex;align-items:center;gap:6px;margin:0;">
          <input type="checkbox" id="creditDry"> فحص فقط بدون رفع
        </label>
      </div>
      <div id="creditLog"></div>
    </div>
  </div>
  <div class="card">
    <div class="card-header"><h3><i class="fas fa-database"></i> الملفات المحمّلة</h3><button class="btn btn-sm btn-outline" id="refreshFiles"><i class="fas fa-sync"></i> تحديث</button></div>
    <div class="card-body"><div id="filesBox"><div class="no-data">جارٍ التحميل…</div></div></div>
  </div>`;

  (async () => {
    const st = $('#upTokState');
    const refresh = async () => { try { const r = await api.call('/api/admin/upload-token', { method: 'POST', body: { action: 'status' } }); st.textContent = r.active ? 'الرمز مفعّل' : 'لا يوجد رمز'; } catch { st.textContent = ''; } };
    refresh();
    $('#upTokCreate').onclick = async () => {
      if (!confirm('إنشاء رمز جديد؟ سيتوقف الرمز القديم.')) return;
      const r = await api.call('/api/admin/upload-token', { method: 'POST', body: { action: 'create' } });
      $('#upTokVal').textContent = r.token; $('#upTokShow').style.display = 'block'; refresh();
    };
    $('#upTokRevoke').onclick = async () => { if (!confirm('إلغاء رمز الرفع؟')) return; await api.call('/api/admin/upload-token', { method: 'POST', body: { action: 'revoke' } }); $('#upTokShow').style.display = 'none'; refresh(); };
  })();
  $('#refreshFiles').onclick = loadFiles;
  $('#uploadBtn').onclick = doUpload;
  $('#uploadReportBtn').onclick = () => showUploadReport();
  $('#creditBtn').onclick = doCreditUpload;
  await loadFiles();
}

async function doCreditUpload() {
  const f = ($('#creditInput').files || [])[0];
  const clog = (m, c) => { const d = document.createElement('div'); d.className = 'login-message ' + (c || 'info'); d.textContent = m; $('#creditLog').appendChild(d); };
  if (!f) return clog('اختر ملفًا أولًا', 'error');
  const dry = $('#creditDry').checked;
  $('#creditBtn').disabled = true;
  try {
    const text = await f.text();
    if (!/<credit[\s>]/.test(text) || /<invoice[\s>]/.test(text)) {
      return clog(`${f.name}: ${/<invoice[\s>]/.test(text) ? 'هذا ملف فواتير وليس إشعارات خصم، استخدم مربع رفع الفواتير. لم يُكتب شيء.' : 'الملف لا يحتوي على إشعارات خصم. لم يُكتب شيء.'}`, 'error');
    }
    const list = parseCreditXml(text);
    if (!list.length) return clog(`${f.name}: لا توجد إشعارات خصم صالحة. لم يُكتب شيء.`, 'error');
    clog(`${f.name}: ${n0(list.length)} إشعار خصم`);
    if (dry) return clog('فحص فقط، لم يُرفع شيء', 'info');
    const rc = await api.importCredits(list);
    clog(`جديد ${rc.new}، معدّل ${rc.changed}، بدون تغيير ${rc.unchanged}` + (rc.skipped ? `، تم تخطي ${rc.skipped} (بدون رقم)` : '') + '. الإشعارات الموجودة سابقًا لا تُحذف ولا تتأثر.', 'success');
  } catch (e) { clog('فشل الرفع: ' + e.message, 'error'); }
  finally { $('#creditBtn').disabled = false; }
}

async function loadFiles() {
  const box = $('#filesBox');
  try {
    const r = await api.files();
    window.__filesRows = r.rows || [];
    if (!r.rows.length) return (box.innerHTML = '<div class="no-data">لا توجد ملفات محمّلة بعد</div>');
    const totInv = r.rows.reduce((s, x) => s + (x.inDb != null ? x.inDb : (x.invoices || 0)), 0);
    box.innerHTML = `
      <div class="search-field" style="margin:0 0 12px;max-width:520px"><label><i class="fas fa-search"></i> ابحث عن الملف الذي يحتوي رقم فاتورة</label>
        <div style="display:flex;gap:8px"><input type="text" id="fileFind" placeholder="مثال: C26-14715 أو 14715" style="flex:1"><button class="btn btn-primary btn-sm" id="fileFindBtn">بحث</button></div>
        <div id="fileFindOut" style="margin-top:8px;font-size:.9em"></div></div>
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-value">${n0(r.rows.length)}</div><div class="stat-label">ملف</div></div>
        <div class="stat-card"><div class="stat-value">${n0(totInv)}</div><div class="stat-label">فاتورة</div></div>
        <div class="stat-card"><div class="stat-value">${n0(r.rows.reduce((s, x) => s + (x.charges || 0), 0))}</div><div class="stat-label">بند رسوم</div></div>
      </div>
      <div class="table-responsive"><table class="data-table">
      <thead><tr><th>الملف</th><th>من</th><th>إلى</th><th>فواتير (الآن)</th><th>نطاق الأرقام</th><th>رسوم (آخر رفع)</th><th>تاريخ التحميل</th><th>البصمة</th></tr></thead>
      <tbody>${r.rows.map((x) => `<tr>
        <td><strong>${esc(x.name)}</strong></td><td>${esc(x.dateFrom || x.firstDate || '')}</td><td>${esc(x.dateTo || x.lastDate || '')}</td>
        <td><strong>${n0(x.inDb != null ? x.inDb : x.invoices)}</strong></td><td style="font-size:.8em;white-space:nowrap">${(x.ranges || []).map(esc).join('<br>')}</td><td>${n0(x.charges)}</td><td>${esc((x.loadedAt || '').slice(0, 19).replace('T', ' '))}</td>
        <td><code title="${esc(x.sha || '')}">${esc((x.sha || '').slice(0, 10))}</code></td>
      </tr>`).join('')}</tbody></table></div>`;
    const doFind = async () => {
      const out = box.querySelector('#fileFindOut'), v = box.querySelector('#fileFind').value.trim(); if (!v) return;
      try {
        const f = await api.call('/api/admin/files?find=' + encodeURIComponent(v));
        out.innerHTML = f.found.length ? f.found.map((x) => `<div><strong>${esc(x.finalNumber)}</strong> ← <code>${esc(x.file || 'غير معروف')}</code> <span style="opacity:.7">(${esc(x.date || '')})</span></div>`).join('') + '<div style="opacity:.7;margin-top:4px">الملف المعروض هو آخر ملف غيّر هذه الفاتورة.</div>' : 'لا توجد فاتورة بهذا الرقم';
      } catch (e) { out.textContent = e.message; }
    };
    box.querySelector('#fileFindBtn').onclick = doFind;
    box.querySelector('#fileFind').addEventListener('keydown', (e) => { if (e.key === 'Enter') doFind(); });
  } catch (e) {
    box.innerHTML = `<div class="no-data">خطأ: ${esc(e.message)}</div>`;
  }
}

// File delete button removed on purpose (owner decision); the Worker refuses DELETE /api/admin/files/<name>.

function log(msg, kind = 'info') {
  const box = $('#uploadLog');
  if (!box) return;
  const div = document.createElement('div');
  div.className = 'login-message ' + kind;
  div.textContent = msg;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

const lastUploads = new Map(); // file name -> { meta, invoices } kept in the page so failed batches can be retried without choosing the file again

/* While a file is uploading, warn before leaving the page (closing the tab, reloading, going to another page).
   Armed only while an upload is running, so normal navigation stays silent afterwards. */
let uploadRunning = false;
const guardBeforeUnload = (ev) => { ev.preventDefault(); ev.returnValue = ''; return ''; };
function setUploadRunning(on) {
  if (on === uploadRunning) return;
  uploadRunning = on;
  if (on) window.addEventListener('beforeunload', guardBeforeUnload);
  else window.removeEventListener('beforeunload', guardBeforeUnload);
}

/* A per-file upload panel: which file, how far it got (invoices sent out of the total),
   the state (جارٍ / تم / لم يكتمل), and where it stopped when it does not finish. */
function uploadStatusPanel(name, totalInvoices) {
  const box = document.createElement('div');
  box.setAttribute('dir', 'rtl');
  box.style.cssText = 'margin:10px 0;padding:12px 14px;border:1px solid var(--border);border-radius:12px;background:var(--bg-card2)';
  box.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
      <div style="font-weight:600;word-break:break-all" dir="auto"><i class="fas fa-file-upload" style="opacity:.7"></i> ${esc(name)}</div>
      <span class="status-badge up-badge" style="background:rgba(99,102,241,.15);color:var(--primary)">جارٍ</span>
    </div>
    <div style="margin-top:10px;height:14px;border-radius:99px;background:rgba(0,0,0,.14);overflow:hidden">
      <div class="up-bar" style="height:100%;width:0%;border-radius:99px;background:var(--primary);transition:width .25s ease"></div>
    </div>
    <div style="display:flex;justify-content:space-between;gap:10px;margin-top:6px;font-size:.85em;color:var(--text-muted)">
      <span class="up-count">0 من ${n0(totalInvoices)} فاتورة</span>
      <span class="up-pct">0%</span>
    </div>
    <div class="up-state" style="margin-top:4px;font-size:.92em;font-weight:600;color:var(--primary)">جارٍ الرفع…</div>`;
  const bar = box.querySelector('.up-bar'), badge = box.querySelector('.up-badge');
  const count = box.querySelector('.up-count'), pct = box.querySelector('.up-pct'), state = box.querySelector('.up-state');
  const paint = (sent) => {
    const p = totalInvoices ? Math.max(0, Math.min(100, Math.round((sent / totalInvoices) * 100))) : 0;
    bar.style.width = p + '%';
    count.textContent = `${n0(sent)} من ${n0(totalInvoices)} فاتورة`;
    pct.textContent = p + '%';
  };
  return {
    box,
    // the count comes from the chunks the server has actually answered, not from a timer
    progress(sent) { paint(sent); },
    done(sent, note) {
      paint(sent);
      bar.style.background = 'var(--success)';
      badge.textContent = 'تم'; badge.style.background = 'rgba(34,197,94,.15)'; badge.style.color = 'var(--success)';
      state.style.color = 'var(--success)';
      state.textContent = note || `تم رفع ${n0(sent)} من ${n0(totalInvoices)} فاتورة`;
    },
    fail(sent, chunkNo, chunks) {
      paint(sent);
      bar.style.background = 'var(--danger)';
      badge.textContent = 'لم يكتمل'; badge.style.background = 'rgba(239,68,68,.15)'; badge.style.color = 'var(--danger)';
      state.style.color = 'var(--danger)';
      state.textContent = `توقف عند الدفعة ${n0(chunkNo)} من ${n0(chunks)}: اتبعتت ${n0(sent)} من ${n0(totalInvoices)} فاتورة. المحفوظ قبلها سليم.`;
    },
  };
}

function addReportButton(name) {
  const box = $('#uploadLog'); if (!box) return;
  const b = document.createElement('button');
  b.className = 'btn btn-outline btn-sm'; b.style.margin = '4px 0';
  b.innerHTML = '<i class="fas fa-clipboard-list"></i> تقرير الرفع';
  b.onclick = () => showUploadReport(name);
  box.appendChild(b);
}

const runStatus = { done: ['تم', 'active'], done_pending: ['تم، والفهرس يكتمل', 'active'], running: ['جارٍ / لم يكتمل', ''], failed: ['فشل جزئي', 'inactive'], skipped: ['مكرر (تم تخطيه)', ''] };


const FIELD_AR = { status: 'الحالة', draft_number: 'رقم المسودة', finalized_date: 'تاريخ الإنهاء', is_merged: 'مدمجة', invoice_type: 'نوع الفاتورة', currency: 'العملة',
  payee_customer: 'العميل', payee_norm: 'العميل (موحّد)', payee_role: 'دور العميل', contract_customer: 'عميل العقد', contract_norm: 'عميل العقد (موحّد)', contract_role: 'دور عميل العقد',
  total_charges: 'إجمالي الرسوم', total_discounts: 'الخصومات', total_taxes: 'الضرائب', total_total: 'الإجمالي', total_credits: 'الدائن', total_credit_taxes: 'ضرائب الدائن',
  total_paid: 'المدفوع', total_owed: 'المتبقي', vessel: 'السفينة', bl_number: 'رقم البوليصة', line_operator: 'الخط الملاحي', facility_id: 'رقم المنشأة', facility_name: 'المنشأة',
  ex_rate: 'سعر الصرف', created: 'تاريخ الإنشاء', changed: 'تاريخ التعديل', is_postponed: 'آجلة', is_cash: 'نقدية',
  'charge lines': 'بنود الرسوم', taxes: 'ضرائب البنود', parameters: 'البارامترات', containers: 'الحاويات', 'creator/changer differ': 'المُنشئ/المُعدِّل (اختلف)' };
const arDiff = (t) => { const k = String(t).indexOf(': '); if (k < 1) return String(t); const f = t.slice(0, k); const a = FIELD_AR[f] || (/^flex_/.test(f) ? 'حقل إضافي ' + f.slice(5) : null); return a ? a + t.slice(k) : t; };
function uploadWarnings(name, parsed) {
  const w = [];
  const n = parsed.invoices.length;
  const seen = new Set(); let dup = 0;
  for (const i of parsed.invoices) { if (seen.has(i.finalNumber)) dup++; else seen.add(i.finalNumber); }
  if (dup) w.push(`فيه ${n0(dup)} فاتورة مكررة داخل الملف (هتتحسب مرة واحدة، وتتاخد آخر نسخة).`);
  const rows = (window.__filesRows || []).filter((x) => x.name !== name);
  if (rows.length) {
    const lastOf = (x) => x.dateTo || x.lastDate || '';
    const mx = rows.reduce((a, x) => (lastOf(x) > lastOf(a) ? x : a), rows[0]);
    if (parsed.lastDate && lastOf(mx) && parsed.lastDate < lastOf(mx)) w.push(`آخر تاريخ في الملف (${parsed.lastDate}) أقدم من آخر تاريخ محمّل بالفعل (${lastOf(mx)} في الملف ${mx.name}). تأكد إنه الملف الصحيح.`);
    const cnt = rows.slice().sort((a, b) => String(b.loadedAt || '').localeCompare(String(a.loadedAt || ''))).slice(0, 5).map((x) => (x.invoices != null ? x.invoices : x.inDb) || 0).sort((a, b) => a - b);
    const med = cnt[Math.floor(cnt.length / 2)] || 0;
    if (med >= 100 && n < med * 0.25) w.push(`عدد الفواتير في الملف (${n0(n)}) أقل بكتير من المعتاد (حوالي ${n0(med)} في آخر الملفات).`);
  }
  return w;
}
function confirmUpload(name, warns) {
  return new Promise((resolve) => {
    let done = false; const m = $('#modal');
    const obs = new MutationObserver(() => { if (!m.classList.contains('show')) fin(false); });
    const fin = (v) => { if (done) return; done = true; obs.disconnect(); resolve(v); };
    obs.observe(m, { attributes: true, attributeFilter: ['class'] });
    openModal('تنبيه قبل الرفع', `<div style="margin-bottom:8px"><strong dir="auto">${esc(name)}</strong></div>${warns.map((t) => `<div class="login-message error" style="margin:6px 0">${esc(t)}</div>`).join('')}<div style="margin-top:8px">ممكن تكمل الرفع عادي لو ده المقصود، أو تلغي وتراجع الملف. لا يُكتب شيء قبل ما تختار.</div>`,
      [{ label: 'متابعة الرفع', cls: 'btn-primary', onClick: () => { fin(true); closeModal(); } }, { label: 'إلغاء الرفع', onClick: () => { fin(false); closeModal(); } }]);
  });
}
function downloadRunCsv(x) {
  const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const lines = [['الملف', 'رقم الفاتورة', 'النوع', 'التفاصيل'].map(q).join(',')];
  for (const r of rowsOf(x)) lines.push([x.file, r[0], r[1].replace(/<[^>]*>/g, ''), (Array.isArray(r[2]) ? r[2].map(arDiff).join(' | ') : r[2])].map(q).join(','));
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'upload-report-' + String(x.file).replace(/[^\w.-]+/g, '_') + '.csv';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

  const kindCell = (t, col) => `<span class="status-badge" style="background:${col};color:#fff;white-space:nowrap;padding:2px 8px">${t}</span>`;
  const rowsOf = (x) => {
    const R = [];
    for (const n of x.newNums || []) R.push([n, kindCell('جديدة', '#16a34a'), '-']);
    for (const c of x.changes || []) R.push([c.n, kindCell('معدّلة', '#d97706'), (c.d && c.d.length) ? c.d : 'تغيير في البيانات الداخلية فقط']);
    for (const m of x.movedNums || []) { const k = m.indexOf(' ('); R.push([k > 0 ? m.slice(0, k) : m, kindCell('منقولة', '#2563eb'), k > 0 ? 'كانت على ملف: ' + m.slice(k + 2, -1) : '']); }
    if (x.dups && x.dups.n) for (const d of x.dups.nums) { const k = d.indexOf(' x'); R.push([k > 0 ? d.slice(0, k) : d, kindCell('مكررة', '#7c3aed'), k > 0 ? 'ظهرت ' + d.slice(k + 2) + ' مرات في الملف (أُخذت آخر نسخة)' : 'ظهرت مرتين في الملف (أُخذت آخر نسخة)']); }
    return R;
  };

async function showUploadReport(focusName) {
  let r;
  try { r = await api.importReport(); } catch (e) { return openModal('تقرير الرفع', `<div class="no-data">${esc(e.message)}</div>`, [{ label: 'إغلاق', onClick: closeModal }]); }
  // a failure the server could not record (e.g. the database was down) is still shown from this page's own memory
  for (const [name, c] of lastUploads) {
    if (!c.failed) continue;
    const run = r.runs.find((x) => x.file === name);
    if (run && (run.failed || []).some((f) => f.chunk === c.failed.chunk)) continue;
    const sl = c.invoices.slice(c.failed.chunk * 25, c.failed.chunk * 25 + 25);
    const entry = { chunk: c.failed.chunk, count: sl.length, invoices: sl.map((i) => i.finalNumber).slice(0, 60), error: c.failed.error };
    if (run) { run.failed = [...(run.failed || []), entry]; run.status = 'failed'; } else r.runs.unshift({ file: name, source: 'web', updated: new Date().toISOString(), total: c.failed.total, status: 'failed', new: 0, changed: 0, unchanged: 0, failed: [entry] });
  }
  const when = (t) => esc((t || '').slice(0, 19).replace('T', ' '));
  const rows = r.runs.map((x) => {
    const st = runStatus[x.status] || [x.status || '', ''];
    const failedN = (x.failed || []).reduce((s, f) => s + (f.count || 0), 0);
    return `<tr${x.file === focusName ? ' style="background:rgba(0,120,200,.08)"' : ''}><td><strong>${esc(x.file)}</strong><div style="font-size:.8em;opacity:.7">${x.source === 'pc' ? 'من جهاز الكمبيوتر' : 'من الموقع'}</div></td><td>${when(x.updated)}</td>
      <td><span class="status-badge ${st[1]}">${esc(st[0])}</span></td>
      <td>${n0(x.new)} / ${n0(x.changed)} / ${n0(x.unchanged)}</td>
      <td>${failedN ? `<span style="color:#c0392b">${n0(failedN)} فاتورة لم تُحفظ</span>` : ''}${(x.rateWarn && x.rateWarn.n) ? `<span style="color:#b7791f"> ⚠ ${n0(x.rateWarn.n)} سعر صرف مختلف</span>` : ''}${!failedN && !(x.rateWarn && x.rateWarn.n) && !hasDet(x) ? '-' : ''}${hasDet(x) ? ` <button class="btn btn-outline btn-sm" data-det="${esc(x.file)}">تفاصيل</button>` : ''}${x.healed ? `<div style="font-size:.8em">أُصلحت حاويات ${n0(x.healed)}</div>` : ''}</td></tr>`;
  }).join('');
  function hasDet(x) { return (x.newNums || []).length || (x.changes || []).length || (x.movedNums || []).length || (x.dups && x.dups.n); }
  const detailsHtml = '';
  const detailTable = (x) => {
    const R = rowsOf(x);
    const cut = [x.new > (x.newNums || []).length ? 'الجديدة' : '', x.changed > (x.changes || []).length ? 'المعدّلة' : '', x.moved > (x.movedNums || []).length ? 'المنقولة' : '', x.dups && x.dups.n > x.dups.nums.length ? 'المكررة' : ''].filter(Boolean);
    const th = 'position:sticky;top:0;z-index:1;background:#f1f5f9;padding:8px 10px;text-align:right;font-weight:600';
    const td = 'white-space:normal;padding:8px 10px;vertical-align:top;border-top:1px solid rgba(0,0,0,.07)';
    const chip = (t, v) => v ? `<span style="display:inline-block;margin:2px 4px;padding:2px 10px;border-radius:12px;background:#eef2f7;font-size:.9em">${t}: <strong>${n0(v)}</strong></span>` : '';
    const det = (q) => (Array.isArray(q) ? q.map(arDiff) : [q]).filter((t) => t !== '').map((t) => `<div dir="auto" style="white-space:normal;max-width:100%;text-align:right;padding:1px 0;word-break:break-word;overflow-wrap:anywhere">${esc(t)}</div>`).join('') || '-';
    return `<div style="margin-bottom:10px"><div style="font-weight:700;margin-bottom:4px;word-break:break-all" dir="auto">${esc(x.file)}</div>${chip('جديدة', x.new)}${chip('معدّلة', x.changed)}${chip('منقولة', x.moved)}${chip('مكررة', x.dups && x.dups.n)}${chip('بدون تغيير', x.unchanged)}</div>
      <div style="max-height:min(55vh,520px);overflow:auto;border:1px solid rgba(0,0,0,.12);border-radius:8px;-webkit-overflow-scrolling:touch"><table style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:.92em;line-height:1.5"><colgroup><col style="width:42%"><col></colgroup><thead><tr><th style="${th}">رقم الفاتورة / النوع</th><th style="${th}">التفاصيل</th></tr></thead><tbody>${R.map((q) => `<tr><td style="${td}"><a href="#" data-open-inv="${esc(q[0])}" dir="ltr" style="color:#2563eb;text-decoration:underline;font-weight:600;word-break:break-all;display:inline-block">${esc(q[0])}</a> <span style="display:inline-block;margin:2px 6px">${q[1]}</span></td><td style="${td};overflow:hidden">${det(q[2])}</td></tr>`).join('')}</tbody></table></div>${cut.length ? `<div style="font-size:.85em;opacity:.8;margin-top:6px">الجدول يعرض أول الأرقام فقط من: ${cut.join('، ')} (الباقي محسوب في الأعداد).</div>` : ''}<div style="font-size:.82em;opacity:.7;margin-top:4px">اضغط على رقم الفاتورة لفتحها.</div>`;
  };
  const failed = r.runs.filter((x) => (x.failed || []).length);
  const failedHtml = failed.map((x) => x.failed.map((f) => `<div class="login-message error" style="margin:6px 0">
      <strong>${esc(x.file)}</strong>: الدفعة ${f.chunk + 1} من ${x.total}، ${n0(f.count)} فاتورة لم تُحفظ (${esc((f.invoices || []).slice(0, 5).join('، '))}${(f.invoices || []).length > 5 ? '…' : ''})<br><small>${esc(f.error || '')}</small></div>`).join('')).join('');
  const body = `
    ${r.pendingIndex ? `<div class="login-message info" style="margin-bottom:10px">${n0(r.pendingIndex)} فاتورة محفوظة وفهرس حاوياتها لم يكتمل بعد (يكتمل تلقائيًا كل ٥ دقائق). ${esc(r.pendingList.slice(0, 5).join('، '))}</div>` : ''}
    ${failedHtml || (r.pendingIndex ? '' : '<div class="login-message success" style="margin-bottom:10px">لا توجد مشاكل: كل الفواتير المرفوعة محفوظة وحاوياتها مفهرسة.</div>')}
    <div class="table-responsive"><table class="data-table"><thead><tr><th>الملف</th><th>آخر تحديث</th><th>الحالة</th><th>جديد / معدّل / بدون تغيير</th><th>ملاحظات</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="no-data">لا توجد عمليات رفع مسجلة بعد</td></tr>'}</tbody></table></div>
    ${detailsHtml}
    <small class="form-text">الأرقام بعد آخر تحديث (وقت التسجيل). الدفعة الفاشلة لا يُحفظ منها شيء، وإعادة المحاولة آمنة (المحفوظ يُتخطى ولا يتكرر).</small>`;
  const actions = [];
  if (r.pendingIndex) actions.push({ label: 'إكمال الفهرس الآن', cls: 'btn-primary', onClick: async () => {
    try { const x = await api.retryIndex(); closeModal(); alert(`اكتمل فهرس ${x.completed} فاتورة، المتبقي ${x.remaining}`); showUploadReport(focusName); } catch (e) { alert('فشل: ' + e.message); } } });
  for (const x of failed) {
    const ctx = lastUploads.get(x.file); const first = Math.min(...x.failed.map((f) => f.chunk));
    actions.push({ label: ctx ? `إعادة رفع الفاشل (${x.file})` : `الملف ${x.file}: اختر نفس الملف وأعد الرفع`, cls: ctx ? 'btn-primary' : 'btn-outline', onClick: async () => {
      if (!ctx) { closeModal(); return; }
      closeModal();
      try {
        const res = await api.importFile(ctx.meta, ctx.invoices, { chunkSize: 25, startChunk: first });
        delete ctx.failed;
        log(`${x.file}: أُعيد رفع الدفعات من ${first + 1}: جديد ${res.new}، معدّل ${res.changed}، بدون تغيير ${res.unchanged}`, 'success');
      } catch (e) { log(`${x.file}: فشلت إعادة المحاولة عند الدفعة ${(e.failedChunk ?? 0) + 1}: ${e.message}`, 'error'); }
      await loadFiles(); showUploadReport(x.file);
    } });
  }
  actions.push({ label: 'إغلاق', onClick: closeModal });
  openModal('تقرير الرفع', body, actions);
  { const mb = $('#modalActions'); mb.style.justifyContent = 'center'; mb.style.flexWrap = 'wrap'; }
  document.querySelectorAll('#modalBody [data-det]').forEach((b) => b.addEventListener('click', () => {
    const x = r.runs.find((q) => q.file === b.getAttribute('data-det')); if (!x) return;
    openModal('تفاصيل الرفع', detailTable(x), [{ label: 'رجوع للتقرير', cls: 'btn-primary', onClick: () => showUploadReport(focusName) }, { label: 'تنزيل Excel/CSV', onClick: () => downloadRunCsv(x) }, { label: 'إغلاق', onClick: closeModal }]);
    { const mb = $('#modalActions'); mb.style.justifyContent = 'center'; mb.style.flexWrap = 'wrap'; }
    document.querySelectorAll('#modalBody [data-open-inv]').forEach((a) => a.addEventListener('click', (ev) => { ev.preventDefault(); openInvoice(a.getAttribute('data-open-inv')); }));
  }));
}

async function doUpload() {
    const input = $('#fileInput');
  const files = [...(input.files || [])];
  if (!files.length) return log('اختر ملفًا أولًا', 'error');
  const dry = $('#dryRun').checked;
  $('#uploadBtn').disabled = true;
  try {
    let prevMax = null;
    try { if (!dry) prevMax = (await api.invoicesNew(999999999, '')).maxId; } catch {}
    for (const f of files) {
      const started = Date.now();
      log(`— ${f.name}: قراءة (${(f.size / 1048576).toFixed(1)} MB)…`);
      const text = await f.text();
      const bytes = new TextEncoder().encode(text);
      const sha = await sha256Hex(bytes);
      if (!/<invoice[\s>]/.test(text)) {
        log(`${f.name}: ${/<credit[\s>]/.test(text) ? 'هذا ملف إشعارات خصم وليس فواتير، استخدم مربع رفع إشعارات الخصم. لم يُكتب شيء.' : 'الملف لا يحتوي على فواتير. لم يُكتب شيء.'}`, 'error'); continue;
      }
      const parsed = parseXmlText(text, f.name);
      const charges = parsed.invoices.reduce((s, i) => s + i.charges.length, 0);
      const taxes = parsed.invoices.reduce((s, i) => s + i.charges.reduce((m, c) => m + c.taxes.length, 0), 0);
      log(`${f.name}: ${n0(parsed.invoices.length)} فاتورة، ${n0(charges)} بند، ${n0(taxes)} ضريبة، ${parsed.firstDate || '-'} .. ${parsed.lastDate || '-'} (${((Date.now() - started) / 1000).toFixed(1)}ث)`);
      if (dry) continue;
      if (!parsed.invoices.length) { log(`${f.name}: لا توجد فواتير، تم التخطي`, 'error'); continue; }
      try { const w = uploadWarnings(f.name, parsed); if (w.length && !(await confirmUpload(f.name, w))) { log(`${f.name}: أُلغي الرفع بناءً على اختيارك. لم يُكتب شيء.`, 'info'); continue; } } catch (e) { /* the check must never block an upload */ }
      const meta = { name: f.name, sha, firstDate: parsed.firstDate, lastDate: parsed.lastDate, invoices: parsed.invoices.length, charges };
      // same dedupe as api.importFile (one invoice number twice = one invoice), so the total matches what is really sent
      const totalInvoices = new Set(parsed.invoices.map((i) => i.finalNumber)).size;
      const panel = uploadStatusPanel(f.name, totalInvoices);
      $('#uploadLog').appendChild(panel.box);
      lastUploads.set(f.name, { meta, invoices: parsed.invoices });
      let res, sent = 0, allSkipped = true;
      setUploadRunning(true);
      try {
      res = await api.importFile(meta, parsed.invoices, {
        chunkSize: 25,
        onProgress: ({ invoices, server }) => {
          sent = invoices;
          if (!server || server.skipped !== true) allSkipped = false;
          panel.progress(sent);
        },
      });
      } catch (e) {
        panel.fail(sent, (e.failedChunk ?? 0) + 1, e.totalChunks || '?');
        log(`${f.name}: توقف الرفع عند الدفعة ${(e.failedChunk ?? 0) + 1} من ${e.totalChunks || '?'}: ${e.message}. الفواتير المحفوظة قبلها سليمة، والدفعة التي فشلت لم يُحفظ منها شيء. افتح "تقرير الرفع" لإعادة المحاولة.`, 'error');
        const lu = lastUploads.get(f.name); if (lu) lu.failed = { chunk: e.failedChunk ?? 0, total: e.totalChunks || 1, error: e.message };
        addReportButton(f.name);
        continue;
      }
      panel.done(sent, allSkipped ? 'تم — الملف مرفوع قبل كده بنفس البصمة، لم يُكتب شيء' : '');
      if (res.skipped) log(`${f.name}: موجود مسبقًا بنفس البصمة (${res.file}) — تم التخطي`, 'info');
      else log(`${f.name}: جديد ${res.new}، معدّل ${res.changed}، بدون تغيير (تم تخطيه) ${res.unchanged}${res.moved ? `، انتقلت من ملف آخر إلى هذا الملف ${res.moved} (آخر رفع هو الأحدث)` : ''} — في ${((Date.now() - started) / 1000).toFixed(1)}ث`, 'success');
      if (res.rateWarnings && res.rateWarnings.length) log(`${f.name}: تحذير — ${res.rateWarnings.length} فاتورة سعر صرف سطورها مختلف عن سعر الفاتورة: ${res.rateWarnings.slice(0, 8).map((w) => `${w.n} (${w.lineRates.join('/')} مقابل ${w.invoiceRate})`).join('، ')}${res.rateWarnings.length > 8 ? '…' : ''}. اتحفظت زي ما هي، راجعها.`, 'error');
      if (res.pendingIndex) log(`${f.name}: ${res.pendingIndex} فاتورة محفوظة وفهرس حاوياتها سيكتمل تلقائيًا خلال دقائق (أو من تقرير الرفع).`, 'info');
      addReportButton(f.name);
    }
    await loadFiles();
    if (prevMax != null && window.__announceNew) window.__announceNew(prevMax);
  } catch (e) {
    log('فشل الرفع: ' + e.message, 'error');
  } finally {
    setUploadRunning(false);
    $('#uploadBtn').disabled = false;
  }
}

/* ------------------------------------------------------------- admin: users */

async function renderAdminUsers() {
  $('#view').innerHTML = `
  <div class="card">
    <div class="card-header"><h3><i class="fas fa-users"></i> المستخدمون</h3>
      <span><button class="btn btn-primary btn-sm" id="newUser"><i class="fas fa-plus"></i> مستخدم جديد</button></span></div>
    <div class="card-body"><div id="usersBox"><div class="no-data">جارٍ التحميل…</div></div></div>
  </div>`;
  $('#newUser').onclick = () => userForm(null);
  await loadUsers();
}

/** Import the old users file (JSON saved from Google Drive). The file is read in the browser and sent to the server 10 users at a time; nothing is shown except counts. */
function importUsersDialog() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json,.txt,application/json';
  inp.onchange = async () => {
    try {
      let users = JSON.parse(await inp.files[0].text());
      if (users && !Array.isArray(users) && Array.isArray(users.users)) users = users.users;
      if (!Array.isArray(users) || !users.length) throw new Error('الملف ليس قائمة مستخدمين');
      const update = confirm(`عدد المستخدمين في الملف: ${users.length}\nموافق = إنشاء الجدد وتحديث بيانات الموجودين (بدون تغيير كلمات مرورهم)\nإلغاء = إنشاء الجدد فقط`);
      const t = { created: 0, updated: 0, skipped: 0, invalid: 0, passwordsNeedReset: 0 };
      for (let i = 0; i < users.length; i += 10) {
        const r = await api.importUsers(users.slice(i, i + 10), update ? 'update' : 'create', false);
        for (const k of Object.keys(t)) t[k] += r[k] || 0;
      }
      alert(`تم: جديد ${t.created}، محدّث ${t.updated}، متجاهل ${t.skipped}، غير صالح ${t.invalid}، يحتاج إعادة تعيين كلمة المرور ${t.passwordsNeedReset}`);
      await loadUsers();
    } catch (e) { alert('فشل الاستيراد: ' + e.message); }
  };
  inp.click();
}

async function loadUsers() {
  const box = $('#usersBox');
  try {
    const r = await api.users();
    box.innerHTML = `<div class="table-responsive"><table class="data-table users-table">
      <thead><tr><th>المستخدم</th><th>البريد</th><th>الرقم الضريبي</th><th>عميل العقد</th><th>معرفات العملاء</th><th>النوع</th><th>الحالة</th><th>آخر دخول</th><th>الإجراءات</th></tr></thead>
      <tbody>${r.rows.map((u) => `<tr>
        <td><strong>${esc(u.username)}</strong></td><td>${esc(u.email || '')}</td>
        <td>${esc(u.taxNumber || '-')}</td><td>${esc(u.contractCustomerId || '-')}</td>
        <td>${esc((u.customerIds || []).join(', ') || '-')}</td>
        <td>${{ admin: 'مدير', accountant: 'محاسب', customer: 'عميل', manager: 'مدير فواتير' }[u.userType] || esc(u.userType)}</td>
        <td><span class="status-badge ${esc(u.status)}">${u.status === 'active' ? 'نشط' : 'غير نشط'}</span></td>
        <td>${u.lastLogin ? esc(new Date(u.lastLogin).toLocaleString('ar-EG')) : 'لم يسجل'}</td>
        <td>
          <button class="btn btn-sm btn-outline" data-edit="${esc(u.id)}"><i class="fas fa-pen"></i></button>
          <button class="btn btn-sm btn-outline" data-ureset="${esc(u.id)}" title="إعادة تعيين كلمة المرور"><i class="fas fa-key"></i></button>
          <button class="btn btn-sm btn-outline" data-udel="${esc(u.id)}"><i class="fas fa-trash"></i></button>
        </td></tr>`).join('')}</tbody></table></div>`;
    const byId = new Map(r.rows.map((u) => [u.id, u]));
    box.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => userForm(byId.get(b.dataset.edit))));
    box.querySelectorAll('[data-ureset]').forEach((b) => (b.onclick = () => resetUserPassword(byId.get(b.dataset.ureset))));
    box.querySelectorAll('[data-udel]').forEach((b) => (b.onclick = () => deleteUser(byId.get(b.dataset.udel))));
  } catch (e) {
    box.innerHTML = `<div class="no-data">خطأ: ${esc(e.message)}</div>`;
  }
}


/* ---- chips input: type or paste a value, Enter / comma / semicolon / "+" adds it, x removes it ---- */
const CHIPS = {};
function chipsHtml(id, values, label, placeholder, listId) {
  CHIPS[id] = [...new Set((values || []).map((x) => String(x).trim()).filter(Boolean))];
  return `<div class="search-field chips-field"><label>${label}</label>
    <div class="chips-box" id="${id}Box"><span id="${id}Chips"></span>
      <input id="${id}In" class="chips-in" placeholder="${placeholder}" ${listId ? `list="${listId}"` : ''} autocomplete="off">
      <button type="button" class="btn btn-outline btn-sm" id="${id}Add" title="إضافة">+ إضافة</button></div></div>`;
}
function chipsDraw(id) {
  const box = $('#' + id + 'Chips'); if (!box) return;
  box.innerHTML = CHIPS[id].map((v, i) => `<span class="chip">${esc(v)}<b data-rm="${i}" title="حذف">&times;</b></span>`).join('');
  box.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { CHIPS[id].splice(Number(b.dataset.rm), 1); chipsDraw(id); }));
}
function chipsAdd(id, text) {
  String(text || '').split(/[,;\n\t]+/).map((x) => x.trim()).filter(Boolean).forEach((v) => { if (!CHIPS[id].some((x) => x.toLowerCase() === v.toLowerCase())) CHIPS[id].push(v); });
  chipsDraw(id);
}
function chipsWire(id) {
  const inp = $('#' + id + 'In');
  const flush = () => { if (inp.value.trim()) { chipsAdd(id, inp.value); inp.value = ''; } };
  inp.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ',' || e.key === ';') { e.preventDefault(); flush(); } else if (e.key === 'Backspace' && !inp.value && CHIPS[id].length) { CHIPS[id].pop(); chipsDraw(id); } };
  inp.onchange = flush; inp.onpaste = () => setTimeout(flush, 0);
  $('#' + id + 'Add').onclick = () => { flush(); inp.focus(); };
  chipsDraw(id);
}
window.DCHC_chips = { html: (...x) => chipsHtml(...x), wire: (id) => chipsWire(id), get: (id) => chipsGet(id) };
function chipsGet(id) { const inp = $('#' + id + 'In'); if (inp && inp.value.trim()) { chipsAdd(id, inp.value); inp.value = ''; } return CHIPS[id].slice(); }

function userForm(u) {
  const isNew = !u;
  const v = (k, d = '') => esc(u && u[k] != null ? u[k] : d);
  openModal(isNew ? 'مستخدم جديد' : `تعديل: ${u.username}`, `
    <div class="search-grid">
      <div class="search-field"><label>اسم المستخدم *</label><input id="uName" value="${v('username')}"></div>
      <div class="search-field"><label>البريد الإلكتروني</label><input id="uEmail" value="${v('email')}"></div>
      <div class="search-field"><label>كلمة المرور ${isNew ? '*' : '(اتركها فارغة للإبقاء)'}</label><input id="uPass" type="password" autocomplete="new-password"></div>
      <div class="search-field"><label>النوع</label><select id="uType">
        <option value="customer" ${u && u.userType === 'customer' ? 'selected' : ''}>عميل</option>
        <option value="accountant" ${u && u.userType === 'accountant' ? 'selected' : ''}>محاسب</option>
        <option value="admin" ${u && u.userType === 'admin' ? 'selected' : ''}>مدير</option>
        <option value="manager" ${u && u.userType === 'manager' ? 'selected' : ''}>مدير فواتير (manager) — كل الفواتير بدون إدارة</option></select></div>
      <div class="search-field"><label>تاريخ بداية الكشف (YYYY-MM-DD)</label><input id="uStart" value="${v('startDate')}"></div>
      <div class="search-field"><label>معرّف تيليجرام (غير مفعّل)</label><input id="uTg" value="${v('telegramChatId')}"></div>
      <div class="search-field"><label>الحالة</label><select id="uStatus">
        <option value="active" ${!u || u.status === 'active' ? 'selected' : ''}>نشط</option>
        <option value="disabled" ${u && u.status === 'disabled' ? 'selected' : ''}>موقوف</option></select></div>
      <div class="search-field" style="grid-column:1/-1;"><label>رسالة الإيقاف (تظهر للمستخدم عند محاولة الدخول أو أثناء استخدامه)</label><input id="uDisabledMsg" maxlength="500" value="${v('disabledMessage')}" placeholder="اتركها فارغة لرسالة افتراضية: تم إيقاف حسابك، يرجى التواصل مع إدارة النظام"></div>
      <div class="search-field"><label>الرقم الضريبي</label><input id="uTax" value="${v('taxNumber')}"></div>
      <div class="search-field"><label>عميل العقد</label><input id="uContract" value="${v('contractCustomerId')}"></div>
      ${chipsHtml('uCustIds', u && u.customerIds, 'العملاء المرتبطون', 'ابحث أو اكتب ثم Enter', 'custList')}
      ${chipsHtml('uAddEmails', u && u.additionalEmails, 'بريد إضافي', 'أدخل بريدًا ثم Enter', '')}
    </div><datalist id="custList"></datalist>`, [
    { label: 'حفظ', cls: 'btn-primary', onClick: async () => {
      const body = {
        id: u ? u.id : undefined,
        username: $('#uName').value.trim(),
        email: $('#uEmail').value.trim() || null,
        password: $('#uPass').value || undefined,
        userType: $('#uType').value,
        status: $('#uStatus').value,
        disabledMessage: $('#uDisabledMsg').value.trim() || null,
        startDate: $('#uStart').value.trim() || null,
        telegramChatId: $('#uTg').value.trim(),
        language: (u && u.language) || null,
        taxNumber: $('#uTax').value.trim() || null,
        contractCustomerId: $('#uContract').value.trim() || null,
        customerIds: chipsGet('uCustIds'),
        additionalEmails: chipsGet('uAddEmails'),
      };
      if (!body.username) return alert('اسم المستخدم مطلوب');
      if (isNew && !body.password) return alert('كلمة المرور مطلوبة لمستخدم جديد');
      try {
        await api.saveUser(body);
        closeModal();
        await loadUsers();
      } catch (e) { alert('فشل الحفظ: ' + e.message); }
    } },
  ]);
  chipsWire('uCustIds'); chipsWire('uAddEmails');
  (async () => { try { const list = (await api.accounts()).accounts || []; const dl = $('#custList'); if (dl) dl.innerHTML = list.map((c) => `<option value="${esc(c)}">`).join(''); } catch {} })();
}

async function renderAdminNews() {
  const view = $('#view');
  let ar = '', en = '';
  try {
    const r = await api.call('/api/admin/news');
    ar = r.ar == null ? '' : r.ar; en = r.en == null ? '' : r.en;
    if (r.ar == null) { try { ar = (await (await fetch('https://raw.githubusercontent.com/revenudchc-boop/DCHC/main/news.txt?t=' + Date.now())).text()).split(/\r?\n/).filter((l) => l.trim()).join('\n'); } catch {} }
  } catch (e) { view.innerHTML = `<div class="no-data">خطأ: ${esc(e.message)}</div>`; return; }
  view.innerHTML = `<div class="card"><div class="card-header"><h3><i class="fas fa-newspaper"></i> شريط الأخبار</h3></div><div class="card-body">
    <p style="margin-bottom:10px;color:#64748b;">اكتب خبرًا في كل سطر. يظهر الشريط المتحرك لكل المستخدمين بعد تسجيل الدخول.</p>
    <div class="search-field"><label>النص العربي (يظهر في الواجهة العربية)</label><textarea id="newsAr" rows="8" style="width:100%;box-sizing:border-box;padding:10px;border-radius:10px;border:1px solid #cbd5e1;font-family:inherit;">${esc(ar)}</textarea></div>
    <div class="search-field"><label>English text (shown in the English view; if empty the Arabic text is shown)</label><textarea id="newsEn" rows="6" dir="ltr" style="width:100%;box-sizing:border-box;padding:10px;border-radius:10px;border:1px solid #cbd5e1;font-family:inherit;">${esc(en)}</textarea></div>
    <div style="margin-top:12px;display:flex;gap:10px;align-items:center;"><button class="btn btn-primary" id="newsSave"><i class="fas fa-save"></i> حفظ</button><span id="newsMsg" style="color:#16a34a;"></span></div></div></div>`;
  $('#newsSave').onclick = async () => {
    const msg = $('#newsMsg'); msg.textContent = '';
    try {
      await api.call('/api/admin/news', { method: 'POST', body: { ar: $('#newsAr').value, en: $('#newsEn').value } });
      msg.style.color = '#16a34a'; msg.textContent = 'تم الحفظ';
      window.initNewsBar && window.initNewsBar();
    } catch (e) { msg.style.color = '#dc2626'; msg.textContent = 'فشل الحفظ: ' + e.message; }
  };
}
async function resetUserPassword(u) {
  if (!u) return;
  const pw = prompt('أدخل كلمة المرور الجديدة');
  if (!pw) return;
  try {
    await api.saveUser({ id: u.id, username: u.username, email: u.email || null, password: pw, userType: u.userType, status: u.status, startDate: u.startDate || null, telegramChatId: u.telegramChatId || '', language: u.language || null, taxNumber: u.taxNumber || null, contractCustomerId: u.contractCustomerId || null, customerIds: u.customerIds || [], additionalEmails: u.additionalEmails || [] });
    await loadUsers();
    showNotification && showNotification('تم تغيير كلمة المرور', 'success');
  } catch (e) { alert('فشل التغيير: ' + e.message); }
}
async function deleteUser(u) {
  if (!u) return;
  if (!confirm(`حذف المستخدم ${u.username}؟`)) return;
  try {
    await api.deleteUser(u.id);
    await loadUsers();
  } catch (e) { alert('فشل الحذف: ' + e.message); }
}

/* ------------------------------------------------------------- modal */

function openModal(title, bodyHtml, actions = []) {
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = bodyHtml;
  const box = $('#modalActions');
  box.innerHTML = ''; box.style.justifyContent = ''; box.style.flexWrap = '';
  for (const a of actions) {
    const b = document.createElement('button');
    b.className = 'btn ' + (a.cls || 'btn-outline');
    b.textContent = a.label;
    b.onclick = a.onClick;
    box.appendChild(b);
  }
  $('#modal').classList.add('show');
}

function closeModal() { $('#modal').classList.remove('show'); }

/* ------------------------------------------------------------- boot */

$('#loginBtn').onclick = doLogin;
$('#guestBtn').onclick = doGuest;
$('#loginPassword').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
$('#logoutBtn').onclick = logout;
$('#modalClose').onclick = closeModal;
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
$('#menuToggle').onclick = () => $('#sidebar').classList.toggle('open');
$('#themeToggle').onclick = () => {
  const dark = document.body.classList.toggle('dark-mode');
  document.body.classList.toggle('light-mode', !dark);
  try { localStorage.setItem('dchc_theme', dark ? 'dark' : 'light'); } catch (e) {}
};
$$('[data-login-tab]').forEach((b) => (b.onclick = () => {
  $$('[data-login-tab]').forEach((x) => x.classList.remove('active'));
  b.classList.add('active');
  $('#loginForm').classList.toggle('active', b.dataset.loginTab === 'login');
  $('#guestForm').classList.toggle('active', b.dataset.loginTab === 'guest');
}));
window.addEventListener('hashchange', route);

async function bootQR(token) {
  document.body.classList.add('qr-mode');
  window.DCHC = { api, me: { kind: 'qr', userType: 'customer' } };
  window.__qrMode = true;
  $('#loginScreen').style.display = 'none';
  $('#mainApp').style.display = 'none';
  const sb = document.getElementById('sidebar'); if (sb) sb.style.display = 'none';
  try {
    const d = await api.publicInvoice(token);
    window.openLegacyInvoice(d);
    /* old QR page had a "تحميل PDF" button; same PDF export, shown as a floating button */
    if (!document.getElementById('qrPdfBtn')) document.body.insertAdjacentHTML('beforeend', '<button id="qrPdfBtn" type="button" onclick="exportInvoicePDF()" style="position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:2147483000;background:#4361ee;color:#fff;border:0;border-radius:30px;padding:12px 28px;font:600 15px Cairo,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.3)"><i class="fas fa-file-pdf"></i> تحميل PDF</button>');
  } catch (e) {
    document.body.insertAdjacentHTML('beforeend', '<div id="qrErr" style="position:fixed;inset:0;background:#f0f2f5;color:#222;padding:60px 20px;text-align:center;font-family:Cairo,sans-serif;z-index:2000000" dir="rtl"><h2>اللينك غير صالح</h2><p>اللينك ده مش شغال أو انتهى. اطلب من الشركة تبعتلك لينك جديد للفاتورة.</p></div>');
  }
}
function legacyLinkGone() {
  document.body.classList.add('qr-mode');
  document.body.insertAdjacentHTML('beforeend', '<div id="qrErr" style="position:fixed;inset:0;background:#f0f2f5;color:#222;padding:60px 20px;text-align:center;font-family:Cairo,sans-serif;z-index:2000000" dir="rtl"><h2>اللينك ده مابقاش شغال</h2><p>لينكات الفواتير القديمة اتقفلت خلاص. اطلب من الشركة تبعتلك لينك جديد للفاتورة.</p></div>');
}
(async function boot() {
  const qp = new URLSearchParams(location.search);
  if (qp.get('t')) return bootQR(qp.get('t'));
  if (qp.get('invoice') || qp.get('draft')) return legacyLinkGone();
  try {
    ME = await api.me();
    showApp();
  } catch {
    showLogin('', 'info');
  }
})();

/* ---- admin-only: delete ONE invoice (own screen: search -> details -> typed confirmation -> archive + delete) ---- */
/* amount the way the rest of the site shows it: a USAD invoice is stored in EGP, shown as EGP / rate in USAD (rate 48.0215 when missing), EGP beside it */
function idelAmt(total, currency, rate) {
  const W = (h) => `<span dir="ltr" style="unicode-bidi:isolate;display:inline-block;white-space:nowrap;">${h}</span>`; // one left-to-right unit inside the right-to-left page
  if (currency === 'USAD') { const r = Number(rate) || 48.0215; return W(`${fmt(Number(total) / r)} USD <small style="color:#64748b;">(${fmt(total)} EGP)</small>`); }
  return W(`${fmt(total)} ${esc(currency || 'EGP')}`);
}
/* ---- admin-only: delete invoices — one at a time (search) or many (filter + multi-select).
   Every delete still goes through the same per-invoice endpoint, so the archive and the
   server-side guards (self / permissions / last admin) apply exactly as before. ---- */
const DEL_PER_PAGE = 100;
let delState = { page: 1, total: 0, rows: [], sel: new Map(), busy: false, lastQ: null };

function delSelCount() { return delState.sel.size; }
function delWord(n) { if (n === 1) return 'فاتورة واحدة'; if (n === 2) return 'فاتورتين'; if (n >= 3 && n <= 10) return n0(n) + ' فواتير'; return n0(n) + ' فاتورة'; }

function delBarHtml() {
  const n = delSelCount();
  const all = delState.total;
  return `<div style="display:flex;flex-direction:column;align-items:center;gap:8px;padding:10px 12px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;margin-bottom:10px;">
    <div style="display:flex;gap:10px;align-items:center;">
      <span style="font-weight:600;">المطابق للفلتر: ${n0(all)}</span>
      <span style="color:#64748b;">|</span>
      <span style="font-weight:600;color:${n ? '#b45309' : '#64748b'};">المحدد: ${n0(n)}</span>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:center;">
      <button class="btn btn-outline btn-sm" id="delSelPage">تحديد الصفحة</button>
      <button class="btn btn-outline btn-sm" id="delSelAll">تحديد كل النتائج (${n0(all)})</button>
      <button class="btn btn-outline btn-sm" id="delSelNone">إلغاء التحديد</button>
      <button class="btn btn-danger btn-sm" id="delGo" ${n ? '' : 'disabled'}><i class="fas fa-trash"></i> حذف المحدد (${n0(n)})</button>
    </div>
  </div>`;
}

function delWireBar() {
  const $p = $('#delSelPage'), $a = $('#delSelAll'), $n = $('#delSelNone'), $g = $('#delGo');
  if ($p) $p.onclick = () => { delState.rows.forEach((r) => delState.sel.set(r.finalNumber, r)); delPaint(); };
  if ($n) $n.onclick = () => { delState.sel.clear(); delPaint(); };
  if ($a) $a.onclick = delSelectAllMatching;
  if ($g) $g.onclick = delConfirm;
}

function delPaint() {
  const bar = $('#idelBar');
  if (bar) { bar.innerHTML = delBarHtml(); delWireBar(); }
  const res = $('#idelRes');
  if (res && delState.rows.length) {
    res.querySelectorAll('[data-delrow]').forEach((cb) => {
      const n = cb.getAttribute('data-delrow');
      cb.checked = delState.sel.has(n);
      const tr = cb.closest('tr'); if (tr) tr.style.background = cb.checked ? 'rgba(180,83,9,.07)' : '';
    });
    const head = res.querySelector('#delAllPage');
    if (head) { head.checked = delState.rows.length > 0 && delState.rows.every((r) => delState.sel.has(r.finalNumber)); }
  }
}

function delRowsHtml() {
  const rows = delState.rows;
  return `<div style="overflow:auto;"><table class="data-table" style="width:100%;">
    <thead><tr>
      <th style="width:34px;"><input type="checkbox" id="delAllPage" title="تحديد الصفحة"></th>
      <th>رقم الفاتورة</th><th>التاريخ</th><th>النوع</th><th>العميل</th><th>الإجمالي</th><th>الملف المصدر</th><th>المعاينة</th><th></th>
    </tr></thead><tbody>
    ${rows.map((x) => `<tr>
      <td><input type="checkbox" data-delrow="${esc(x.finalNumber)}"></td>
      <td><b>${esc(x.finalNumber)}</b>${x.draftNumber ? `<div class="form-text">${esc(x.draftNumber)}</div>` : ''}</td>
      <td>${esc((x.finalizedDate || '').slice(0, 10))}</td>
      <td>${x.finalNumber.toUpperCase().startsWith('P') ? 'آجلة' : 'نقدية'}</td>
      <td style="max-width:180px;white-space:normal;word-break:break-word">${esc(x.payeeCustomer || '')}</td>
      <td>${idelAmt(x.total, x.currency, x.exRate)}</td>
      <td>${esc(x.sourceFile || '')}</td>
      <td>${x.viewedBy ? `تمت (${x.viewedBy})` : 'لم تتم'}</td>
      <td><button class="btn btn-outline btn-sm" data-idel="${esc(x.finalNumber)}"><i class="fas fa-eye"></i> مراجعة وحذف</button></td>
    </tr>`).join('')}</tbody></table></div>`;
}

function delPagerHtml() {
  const pages = Math.max(1, Math.ceil(delState.total / DEL_PER_PAGE));
  if (pages <= 1) return '';
  return `<div style="display:flex;gap:8px;align-items:center;justify-content:center;margin-top:10px;">
    <button class="btn btn-outline btn-sm" id="delPrev" ${delState.page <= 1 ? 'disabled' : ''}>السابق</button>
    <span style="color:#64748b;">صفحة ${delState.page} من ${pages}</span>
    <button class="btn btn-outline btn-sm" id="delNext" ${delState.page >= pages ? 'disabled' : ''}>التالي</button>
  </div>`;
}

async function renderAdminInvoiceDelete(keepMsg) {
  const view = $('#view');
  delState = { page: 1, total: 0, rows: [], sel: new Map(), busy: false, lastQ: null };
  view.innerHTML = `<div class="card"><div class="card-header"><h3><i class="fas fa-trash-alt"></i> حذف فاتورة</h3></div>
    <div class="card-body">
      <p style="color:#64748b;margin:0 0 10px;">فلتر بالتاريخ والنوع، علّم على اللي عايز تحذفه، واضغط «حذف المحدد». كل فاتورة بتتحفظ في الأرشيف قبل حذفها، ولو حصل خطأ في واحدة بيظهرلك سببها.</p>
      <div id="idelMsg">${keepMsg || ''}</div>
      <div class="search-grid" style="margin-bottom:10px;">
        <div class="search-field"><label>من تاريخ</label><input id="idelFrom" type="date"></div>
        <div class="search-field"><label>إلى تاريخ</label><input id="idelTo" type="date"></div>
        <div class="search-field"><label>النوع</label><select id="idelType"><option value="">الكل</option><option value="cash">نقدية</option><option value="postponed">آجلة</option></select></div>
        <div class="search-field"><label>رقم الفاتورة (كامل أو جزء)</label><input id="idelQ" placeholder="مثال: P26-5688 أو 5688" autocomplete="off"></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:center;margin-bottom:12px;">
        <button class="btn btn-primary" id="idelGo"><i class="fas fa-search"></i> بحث</button>
        <button class="btn btn-outline" id="idelClear">مسح</button>
      </div>
      <div id="idelBar"></div>
      <div id="idelRes"><div class="no-data">اختار فلتر واضغط بحث.</div></div>
    </div></div>`;
  $('#idelGo').onclick = () => delSearch(1);
  $('#idelClear').onclick = () => { $('#idelFrom').value = ''; $('#idelTo').value = ''; $('#idelType').value = ''; $('#idelQ').value = ''; delState.sel.clear(); delState.total = 0; delState.rows = []; $('#idelBar').innerHTML = ''; $('#idelRes').innerHTML = '<div class="no-data">اختار فلتر واضغط بحث.</div>'; };
  ['idelFrom', 'idelTo', 'idelType', 'idelQ'].forEach((id) => { const el = $('#' + id); if (el) el.onkeydown = (e) => { if (e.key === 'Enter') delSearch(1); }; });
  if (delState.lastQ) delSearch(1);
}

async function delSearch(page) {
  const box = $('#idelRes');
  const from = $('#idelFrom').value, to = $('#idelTo').value, type = $('#idelType').value, q = $('#idelQ').value.trim();
  delState.lastQ = { from, to, type, q };
  delState.page = page || 1;
  box.innerHTML = '<div class="no-data">جاري التحميل...</div>';
  try {
    const res = await api.invoices({ type, page: delState.page, perPage: DEL_PER_PAGE, final: q });
    delState.rows = res.rows || [];
    delState.total = res.total || 0;
    if (!delState.rows.length) { $('#idelBar').innerHTML = delBarHtml(); delWireBar(); box.innerHTML = '<div class="no-data">لا توجد فواتير مطابقة للفلتر.</div>'; return; }
    box.innerHTML = delRowsHtml() + delPagerHtml();
    const all = box.querySelector('#delAllPage');
    if (all) all.onchange = () => {
      if (all.checked) delState.rows.forEach((r) => delState.sel.set(r.finalNumber, r));
      else delState.rows.forEach((r) => delState.sel.delete(r.finalNumber));
      delPaint();
    };
    box.querySelectorAll('[data-delrow]').forEach((cb) => {
      cb.onchange = () => {
        const n = cb.getAttribute('data-delrow');
        const row = delState.rows.find((r) => r.finalNumber === n);
        if (cb.checked && row) delState.sel.set(n, row); else delState.sel.delete(n);
        delPaint();
      };
    });
    box.querySelectorAll('[data-idel]').forEach((b) => { b.onclick = () => openInvoiceDeletePreview(b.dataset.idel); });
    const prev = box.querySelector('#delPrev'), next = box.querySelector('#delNext');
    if (prev) prev.onclick = () => delSearch(delState.page - 1);
    if (next) next.onclick = () => delSearch(delState.page + 1);
    delPaint();
  } catch (e) { box.innerHTML = `<div class="no-data">خطأ: ${esc(e.message)}</div>`; }
}

/* «تحديد كل النتائج»: بيجيب أرقام كل الصفحات المطابقة للفلتر (مش الصفحة المعروضة بس) */
async function delSelectAllMatching() {
  if (delState.busy) return;
  const q = delState.lastQ || {};
  const total = delState.total;
  if (!total) return;
  delState.busy = true;
  const bar = $('#idelBar');
  const old = bar.innerHTML;
  bar.innerHTML = `<div class="login-message info" style="margin-bottom:10px;">جاري تجهيز قائمة ${n0(total)} فاتورة…</div>`;
  try {
    const perPage = 200;
    const pages = Math.ceil(total / perPage);
    for (let p = 1; p <= pages; p++) {
      const res = await api.invoices({ type: q.type || '', page: p, perPage, final: q.q || '' });
      (res.rows || []).forEach((r) => delState.sel.set(r.finalNumber, r));
      bar.innerHTML = `<div class="login-message info" style="margin-bottom:10px;">جاري تجهيز القائمة… ${n0(delState.sel.size)} من ${n0(total)}</div>`;
    }
  } catch (e) {
    showNotification('تعذّر تجهيز القائمة: ' + e.message, 'error');
  } finally {
    delState.busy = false;
    delPaint();
  }
}

function delConfirm() {
  const items = [...delState.sel.values()];
  const n = items.length;
  if (!n) return;
  const sample = items.slice(0, 12).map((x) => esc(x.finalNumber)).join('، ');
  const withPay = items.filter((x) => Number(x.owed) > 0).length;
  openModal(`حذف ${delWord(n)}؟`, `
    <p style="font-size:1.15em;font-weight:700;color:#991b1b;margin:0 0 10px;">هتحذف ${delWord(n)} نهائيًا من النظام.</p>
    <p style="margin:0 0 10px;">الأرقام: <span dir="auto">${sample}${n > 12 ? ' …' : ''}</span></p>
    <p style="color:#64748b;margin:0 0 10px;">كل فاتورة بتتحفظ نسخة كاملة منها (مع حاوياتها) في الأرشيف قبل الحذف، وينفع ترجعها. الحذف على قاعدة البيانات اللي أنت عليها بس، ورفع ملف لسه فيه الفاتورة يرجّعها كفاتورة جديدة.</p>
    ${withPay ? `<p style="color:#b45309;margin:0 0 10px;"><b>تنبيه:</b> ${n0(withPay)} من الفواتير المحددة عليها مبالغ متبقية. السدادات المرتبطة مش هتتحذف.</p>` : ''}
    <p style="color:#64748b;font-size:.9em;margin:0;">الحذف بيمشي ٣ فواتير في المرة، ولو واحدة فشلت بيتكتب سببها في الآخر.</p>`,
    [{ label: `حذف ${delWord(n)} نهائي`, cls: 'btn-primary', onClick: () => delRun(items) }, { label: 'إلغاء', cls: 'btn-outline', onClick: closeModal }]);
}

async function delRun(items) {
  const n = items.length;
  const ok = [], failed = [];
  openModal('جاري حذف الفواتير', `
    <div style="margin-bottom:10px;font-weight:600;" id="delProgTxt">0 من ${n0(n)}</div>
    <div style="height:10px;background:#e2e8f0;border-radius:6px;overflow:hidden;"><div id="delProgBar" style="height:100%;width:0;background:#4361ee;transition:width .2s;"></div></div>
    <div id="delProgFail" style="margin-top:10px;color:#dc2626;font-size:.92em;"></div>`, []);
  const paint = () => {
    const done = ok.length + failed.length;
    const t = document.getElementById('delProgTxt'), b = document.getElementById('delProgBar'), f = document.getElementById('delProgFail');
    if (t) t.textContent = `${n0(done)} من ${n0(n)} — تم ${n0(ok.length)}، فشل ${n0(failed.length)}`;
    if (b) b.style.width = Math.round((done / n) * 100) + '%';
    if (f && failed.length) f.textContent = 'فشل: ' + failed.slice(-3).map((x) => x.n).join('، ');
  };
  const CONC = 3;
  let i = 0;
  const worker = async () => {
    while (i < n) {
      const it = items[i++];
      try {
        const p = await api.call('/api/admin/invoice-delete-preview?finalNumber=' + encodeURIComponent(it.finalNumber));
        if (!p || !p.id) throw new Error('الفاتورة مش موجودة');
        await api.call('/api/admin/invoice-delete', { method: 'POST', body: { id: p.id, finalNumber: p.finalNumber } });
        ok.push(it.finalNumber);
      } catch (e) {
        failed.push({ n: it.finalNumber, why: e.message || 'خطأ غير معروف' });
      }
      paint();
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONC, n) }, worker));
  ok.forEach((x) => delState.sel.delete(x));
  failed.forEach((f) => delState.sel.delete(f.n));
  delResult(ok, failed, n);
}

function delResult(ok, failed, total) {
  const failRows = failed.map((f) => `<tr><td dir="ltr" style="font-weight:600;">${esc(f.n)}</td><td style="color:#991b1b;">${esc(f.why)}</td></tr>`).join('');
  const allOk = failed.length === 0;
  openModal('نتيجة الحذف', `
    <div style="background:${allOk ? '#dcfce7' : '#fef3c7'};color:${allOk ? '#166534' : '#92400e'};border-radius:10px;padding:12px;margin-bottom:12px;">
      <b>${allOk ? `تم حذف ${delWord(ok.length)} كلها.` : `تم حذف ${n0(ok.length)} من ${n0(total)} — ${n0(failed.length)} فشلت.`}</b>
      ${allOk ? ' كل واحدة اتحفظت في الأرشيف قبل الحذف.' : ' اللي فشل لسه موجود زي ما هو، والسبب تحت.'}
    </div>
    ${failed.length ? `<div style="max-height:45vh;overflow:auto;"><table class="data-table" style="width:100%;"><thead><tr><th>الفاتورة</th><th>سبب الفشل</th></tr></thead><tbody>${failRows}</tbody></table></div>` : ''}`,
    [{ label: 'تحديث القائمة', cls: 'btn-primary', onClick: () => { closeModal(); delSearch(delState.page); } }, { label: 'إغلاق', cls: 'btn-outline', onClick: closeModal }]);
}

async function openInvoiceDeletePreview(fn) {
  let p;
  try { p = await api.call('/api/admin/invoice-delete-preview?finalNumber=' + encodeURIComponent(fn)); } catch (e) { openModal('حذف فاتورة', `<div class="no-data">خطأ: ${esc(e.message)}</div>`, [{ label: 'إغلاق', cls: 'btn-outline', onClick: closeModal }]); return; }
  const row = (l, v) => `<tr><td style="color:#64748b;width:42%;">${l}</td><td><b>${v}</b></td></tr>`;
  openModal('مراجعة الفاتورة قبل الحذف', `
    <table class="data-table" style="width:100%;">
      ${row('رقم الفاتورة', esc(p.finalNumber))}${row('الحالة', esc(p.status || '-'))}${row('العميل', esc(p.customer || '-'))}
      ${row('الإجمالي', idelAmt(p.total, p.currency, p.exRate))}${row('تاريخ الفاتورة', esc(p.date || '-'))}${row('الملف المصدر', esc(p.sourceFile || '-'))}
      ${row('عدد الحاويات (المحذوفة معها)', p.containerRows)}${row('عدد من عاينها', p.viewedBy)}
    </table>
    ${p.linkedPayments ? `<p style="color:#b45309;margin-top:10px;"><b>تنبيه:</b> مرتبطة بـ ${p.linkedPayments} سداد. السدادات لن تُحذف.</p>` : ''}
    <p style="color:#991b1b;margin-top:10px;">ستحذف الفاتورة <b>${esc(p.finalNumber)}</b> نهائيًا من النظام. تبقى نسخة في الأرشيف للاسترجاع.</p><p style="color:#991b1b;margin-top:6px;">الحذف على قاعدة البيانات اللي أنت عليها فقط (حذف الأساسي لا يمسحها من الاحتياطية). ورفع ملف لسه فيه الفاتورة يرجّعها كفاتورة جديدة.</p><div id="idelErr" style="color:#dc2626;margin-top:6px;"></div>`,
    [{ label: 'حذف نهائي', cls: 'btn-primary', onClick: () => doInvoiceDelete(p) }, { label: 'إلغاء', cls: 'btn-outline', onClick: closeModal }]);
}
async function doInvoiceDelete(p) {
  const err = $('#idelErr'); if (err) err.textContent = 'جاري الحذف...';
  try {
    const r = await api.call('/api/admin/invoice-delete', { method: 'POST', body: { id: p.id, finalNumber: p.finalNumber } });
    closeModal();
    renderAdminInvoiceDelete(`<div style="background:#dcfce7;color:#166534;border-radius:10px;padding:12px;margin-bottom:12px;"><b>تم حذف الفاتورة ${esc(r.finalNumber)}.</b> حاويات محذوفة: ${r.removed.containers}، علامات معاينة: ${r.removed.viewed}. النسخة المحفوظة في الأرشيف رقم <span dir="ltr">${esc(r.archiveId)}</span>.</div>`);
  } catch (e) { if (err) err.textContent = 'تعذّر الحذف: ' + e.message; }
}
/* ---- admin-only activity screen ---- */
const ACT_EV = { login: 'دخول', guest_login: 'دخول زائر', invoice: 'فتح فاتورة', statement: 'كشف حساب', report: 'تقرير', export: 'تصدير', payment: 'سداد', invoice_delete: 'حذف فاتورة' };
const actFmt = (t) => t ? new Date(t).toLocaleString('ar-EG') : '-';
const actAgo = (t) => { if (!t) return '-'; const m = Math.max(0, Math.round((Date.now() - Date.parse(t)) / 60000)); return m < 1 ? 'الآن' : m < 60 ? `منذ ${m} د` : m < 1440 ? `منذ ${Math.round(m / 60)} س` : `منذ ${Math.round(m / 1440)} يوم`; };
const actTh = (a) => `<tr>${a.map((x) => `<th>${x}</th>`).join('')}</tr>`;
const actTd = (a) => `<tr>${a.map((x) => `<td>${x}</td>`).join('')}</tr>`;
const actOk = (ok) => ok ? '<span style="color:#16a34a;">نجح</span>' : '<span style="color:#dc2626;">فشل</span>';
async function renderAdminActivity(tab) {
  const view = $('#view');
  let d;
  try { d = await api.call('/api/admin/activity'); } catch (e) { view.innerHTML = `<div class="no-data">خطأ: ${esc(e.message)}</div>`; return; }
  tab = tab || 'users';
  const online = new Set(d.activeNow.map((x) => x.username.toLowerCase()));
  const tabBtn = (k, t) => `<button class="btn ${tab === k ? 'btn-primary' : 'btn-outline'}" data-acttab="${k}">${t}</button>`;
  let body = '';
  if (tab === 'users') {
    body = `<div style="overflow:auto;"><table class="data-table" style="width:100%;">
      ${actTh(['المستخدم', 'النوع', 'الحالة', 'آخر دخول', 'آخر ظهور', ''])}
      ${d.users.map((u) => { const on = online.has(String(u.username).toLowerCase()); return actTd([esc(u.username), ({ admin: 'مدير', accountant: 'محاسب', customer: 'عميل' }[u.userType] || esc(u.userType)),
        on ? '<span style="background:#dcfce7;color:#166534;border-radius:12px;padding:2px 10px;">● متصل</span>' : '<span style="background:#f1f5f9;color:#64748b;border-radius:12px;padding:2px 10px;">○ غير متصل</span>',
        actFmt(u.lastLogin), u.lastSeen ? actAgo(u.lastSeen) : '-',
        `<button class="btn btn-outline" data-actuser="${esc(u.username)}"><i class="fas fa-eye"></i> تفاصيل</button>`]); }).join('')}
    </table></div>`;
  } else if (tab === 'attempts') {
    body = `<div style="overflow:auto;max-height:560px;"><table class="data-table" style="width:100%;">${actTh(['الوقت', 'المستخدم', 'النوع', 'النتيجة', 'IP (مختصر)'])}
      ${d.attempts.map((a) => actTd([actFmt(a.ts), esc(a.username || '-'), ACT_EV[a.event] || a.event, actOk(a.ok), esc(a.ip || '')])).join('') || actTd(['لا يوجد بعد', '', '', '', ''])}</table></div>`;
  } else {
    body = `<div style="overflow:auto;max-height:560px;"><table class="data-table" style="width:100%;">${actTh(['الوقت', 'المستخدم', 'النشاط', 'المرجع'])}
      ${d.events.map((a) => actTd([actFmt(a.ts), esc(a.username || '-'), ACT_EV[a.event] || a.event, esc(a.ref || '')])).join('') || actTd(['لا يوجد بعد', '', '', ''])}</table></div>`;
  }
  view.innerHTML = `<div class="card"><div class="card-header"><h3><i class="fas fa-chart-line"></i> نشاط المستخدمين <small style="font-weight:normal;">(متصل الآن: ${d.activeNow.length} من ${d.users.length})</small></h3><button class="btn btn-secondary" id="actRefresh"><i class="fas fa-sync"></i> تحديث</button></div>
    <div class="card-body"><div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;">${tabBtn('users', 'المستخدمون')}${tabBtn('attempts', 'سجل محاولات الدخول')}${tabBtn('events', 'آخر النشاط')}</div>${body}
    <p style="margin-top:10px;color:#64748b;font-size:12px;">متصل = ظهر خلال آخر 5 دقائق. السجلات تُحفظ 90 يومًا. لا تُحفظ كلمات المرور ولا نصوص البحث.</p></div></div>`;
  $('#actRefresh').onclick = () => renderAdminActivity(tab);
  view.querySelectorAll('[data-acttab]').forEach((b) => { b.onclick = () => renderAdminActivity(b.dataset.acttab); });
  view.querySelectorAll('[data-actuser]').forEach((b) => { b.onclick = () => openActivityUser(b.dataset.actuser, d); });
}
async function openActivityUser(name, d) {
  const u = (d.users || []).find((x) => x.username === name) || {};
  let r;
  try { r = await api.call('/api/admin/activity?user=' + encodeURIComponent(name)); } catch (e) { openModal(name, `<div class="no-data">خطأ: ${esc(e.message)}</div>`); return; }
  const on = (d.activeNow || []).some((x) => String(x.username).toLowerCase() === name.toLowerCase());
  const box = (l, v) => `<div style="flex:1;min-width:110px;background:#f8fafc;border-radius:10px;padding:10px;text-align:center;"><div style="font-size:20px;font-weight:700;">${v}</div><div style="color:#64748b;font-size:12px;">${l}</div></div>`;
  openModal('تفاصيل: ' + name, `
    <p>${on ? '<b style="color:#166534;">● متصل الآن</b>' : '○ غير متصل'} &nbsp; | &nbsp; آخر دخول: ${actFmt(u.lastLogin)} &nbsp; | &nbsp; آخر ظهور: ${u.lastSeen ? actAgo(u.lastSeen) : '-'}</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0;">${box('مرات الدخول (30 يوم)', u.logins || 0)}${box('دخول فاشل', u.failedLogins || 0)}${box('فواتير فُتحت', u.invoices || 0)}${box('كشوف/تقارير', u.statements || 0)}${box('تصدير', u.exports || 0)}${box('سداد', u.payments || 0)}</div>
    <h4 style="margin:12px 0 6px;">آخر النشاط</h4><div style="overflow:auto;max-height:200px;"><table class="data-table" style="width:100%;">${actTh(['الوقت', 'النشاط', 'المرجع'])}
      ${r.events.map((a) => actTd([actFmt(a.ts), ACT_EV[a.event] || a.event, esc(a.ref || '')])).join('') || actTd(['لا يوجد بعد', '', ''])}</table></div>
    <h4 style="margin:12px 0 6px;">محاولات الدخول</h4><div style="overflow:auto;max-height:200px;"><table class="data-table" style="width:100%;">${actTh(['الوقت', 'النتيجة', 'IP (مختصر)'])}
      ${r.attempts.map((a) => actTd([actFmt(a.ts), actOk(a.ok), esc(a.ip || '')])).join('') || actTd(['لا يوجد بعد', '', ''])}</table></div>`,
    [{ label: 'إغلاق', cls: 'btn-outline', onClick: closeModal }]);
}
/* every Excel/PDF export tells the server once (kind only, no file name, no content) */
(function hookExports() {
  let tries = 0;
  const ping = (kind) => { try { api.call('/api/activity-ping', { method: 'POST', body: { kind } }).catch(() => {}); } catch {} };
  const t = setInterval(() => {
    tries++;
    const x = window.XLSX, J = window.jspdf && window.jspdf.jsPDF;
    if (x && x.writeFile && !window.__actX) { window.__actX = 1; const o = x.writeFile.bind(x); x.writeFile = function () { ping('xlsx'); return o.apply(this, arguments); }; }
    if (J && J.API && J.API.save && !window.__actP) { window.__actP = 1; const o = J.API.save; J.API.save = function () { ping('pdf'); return o.apply(this, arguments); }; }
    if (tries > 60) clearInterval(t);
  }, 1000);
})();
