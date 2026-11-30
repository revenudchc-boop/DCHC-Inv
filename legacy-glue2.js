/* Data layer for the ported payments / statement / opening-balance code: every cloud call goes to the Worker, which checks the session. */
var paymentsData = [], filteredPayments = [], currentPaymentPage = 1, itemsPerPagePayments = 25, isQuickPayment = false;
var exchangeRate = 48.0215, users = [];
window.DCHC = window.DCHC || {}; // set by app.js: { api, me }

function openModal(id) { const m = document.getElementById(id); if (m) { m.style.display = 'flex'; m.classList.add('show'); } }
function getInvoiceKey(inv) { return `${inv['final-number'] || ''}|${inv['draft-number'] || ''}`; }
function loadCreditDataFromDrive() { return Promise.resolve(); }
function updatePageTitle(t) { const el = document.getElementById('pageTitle'); if (el && t) el.textContent = t; }
function updateSidebarActive() {}

function lightInvoice(r) {
  return {
    'final-number': r.finalNumber, 'draft-number': r.draftNumber, 'finalized-date': r.finalizedDate, created: r.created,
    currency: r.currency, 'payee-customer-id': r.payee, 'contract-customer-id': r.contract, 'flex-string-06': window.oldRate(r.exRate, r.finalNumber, r.currency),
    'flex-date-02': r.voyage, 'key-word1': r.vessel, 'total-total': Number(r.total) || 0,
  };
}
function curUser() {
  const m = DCHC.me || {};
  return { username: m.username, userType: m.userType, customerIds: m.customerIds || [], contractCustomerId: m.contractCustomerId, taxNumber: m.taxNumber, isGuest: m.kind === 'guest' };
}

/* ---- payments: cloud -> Worker ---- */
async function loadPaymentsFromCloud() {
  currentUser = curUser();
  try { const d = await DCHC.api.payments(); paymentsData = d.payments || []; return true; } catch (e) { showNotification('تعذر تحميل السدادات: ' + e.message, 'error'); return false; }
}
async function savePaymentToCloud(data) {
  try { return await DCHC.api.paymentAction({ action: 'create', ...data }); } catch (e) { showNotification('فشل حفظ السداد: ' + e.message, 'error'); return null; }
}
async function confirmPaymentInCloud(id) {
  try { const r = await DCHC.api.paymentAction({ action: 'confirm', paymentId: id }); showNotification('✅ تم تأكيد السداد بنجاح', 'success'); return r; } catch (e) { showNotification('❌ ' + e.message, 'error'); return null; }
}
async function rejectPaymentInCloud(id, reason) {
  try { const r = await DCHC.api.paymentAction({ action: 'reject', paymentId: id, rejectionReason: reason }); showNotification('تم رفض السداد', 'info'); return r; } catch (e) { showNotification('❌ ' + e.message, 'error'); return null; }
}
async function cancelPaymentInCloud(id) {
  try { const r = await DCHC.api.paymentAction({ action: 'cancel', paymentId: id }); showNotification('تم إلغاء السداد', 'info'); return r; } catch (e) { showNotification('❌ ' + e.message, 'error'); return null; }
}
async function uploadPaymentAttachments(paymentId, files) {
  for (const file of Array.from(files).slice(0, 3)) {
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.type) || file.size > 5 * 1024 * 1024) { showNotification('ملف غير مدعوم أو أكبر من 5MB: ' + file.name, 'warning'); continue; }
    const b64 = (await fileToBase64(file)).split(',')[1];
    try { await DCHC.api.paymentAction({ action: 'upload_attachment', paymentId, fileName: file.name, fileContent: b64, mimeType: file.type }); } catch (e) { showNotification('فشل رفع المرفق: ' + e.message, 'error'); }
  }
}
window.viewAttachments = async function (paymentId) {
  const p = paymentsData.find((x) => x.id === paymentId);
  if (!p || !p.attachmentCount) { showNotification('لا توجد مرفقات لهذا السداد', 'info'); return; }
  const { files } = await DCHC.api.paymentFiles(paymentId);
  let html = `<div style="padding:10px;"><h4>مرفقات السداد: ${paymentId}</h4><div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:10px;">`;
  files.forEach((f) => { html += `<div style="border:1px solid #ddd;border-radius:8px;padding:10px;text-align:center;width:150px;"><div style="font-size:2em;">${f.mimeType === 'application/pdf' ? '📄' : '🖼️'}</div><div style="font-size:.75em;word-break:break-all;">${f.fileName}</div><a href="#" onclick="openPaymentFile('${paymentId}','${f.id}');return false;" style="font-size:.7em;color:#4361ee;">فتح</a></div>`; });
  document.getElementById('invBody').innerHTML = html + '</div></div>';
  document.getElementById('invTitle').textContent = 'مرفقات السداد';
  document.getElementById('invoiceModal').style.display = 'block';
};
window.openPaymentFile = async function (pid, fid) {
  const f = await DCHC.api.paymentFiles(pid, fid);
  const bin = atob(f.content); const arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  window.open(URL.createObjectURL(new Blob([arr], { type: f.mimeType })), '_blank');
};

/* ---- account pickers and per-customer data ---- */
var _acctP = null;
async function accountList() { if (!_acctP) _acctP = DCHC.api.accounts().then((d) => d.accounts || []).catch(() => { _acctP = null; return []; }); return _acctP; }
async function loadCustomerData(account) {
  const d = await DCHC.api.statementData(account);
  invoicesData = d.invoices.map(lightInvoice);
  paymentsData = d.payments;
  creditData = d.credits;
  users = [{ customerIds: [account], startDate: d.startDate }];
  return d;
}
async function loadPaymentCustomers() {
  currentUser = curUser();
  const select = document.getElementById('paymentCustomer');
  select.innerHTML = '<option value="">اختر العميل...</option>';
  const list = await accountList();
  const _e = (x) => String(x).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  select.insertAdjacentHTML('beforeend', list.map((c) => `<option value="${_e(c)}">${_e(c)}</option>`).join(''));
  if (currentUser.userType !== 'admin' && list.length) { select.value = list[0]; onPaymentCustomerChange(); }
}
window.onPaymentCustomerChange = async function () {
  const c = document.getElementById('paymentCustomer').value;
  if (!c) { loadUnpaidInvoicesForPayment(); return; }
  await loadCustomerData(c);
  loadUnpaidInvoicesForPayment();
};
var _openPaymentModalOrig = window.openPaymentModal;
window.openPaymentModal = function () {
  currentUser = curUser();
  isQuickPayment = false;
  document.getElementById('linkedInvoicesContainer').innerHTML = '<p style="color:var(--text-muted);">اختر العميل أولاً لعرض فواتيره</p>';
  _openPaymentModalOrig();
};
/* the original starts loadPaymentsFromCloud().then(loadUnpaidInvoicesForPayment), harmless: it re-reads the empty customer state */

window.openAccountStatement = async function (customerId) {
  currentUser = curUser();
  const list = await accountList();
  if (!customerId) customerId = list[0] || '';
  if (!customerId) { showNotification('لا يمكن تحديد العميل', 'error'); return; }
  openModal('accountStatementModal');
  const select = document.getElementById('statementAccount');
  select.innerHTML = '<option value="">اختر الحساب...</option>' + list.map((id) => `<option value="${id}">${id}</option>`).join('');
  select.value = customerId;
  const today = new Date().toISOString().slice(0, 10);
  const fd = new Date(); fd.setDate(1);
  document.getElementById('statementBody').innerHTML = `
    <div class="filter-section" style="padding:12px;background:var(--bg-hover);border-radius:8px;margin-bottom:15px;border:1px solid var(--border-light);">
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
        <label style="font-size:.9em;font-weight:600;color:var(--text-muted);">من تاريخ:</label>
        <input type="date" id="statementDateFrom" value="${fd.toISOString().slice(0, 10)}" style="padding:6px 10px;border-radius:6px;border:1px solid var(--border);">
        <label style="font-size:.9em;font-weight:600;color:var(--text-muted);">إلى تاريخ:</label>
        <input type="date" id="statementDateTo" value="${today}" style="padding:6px 10px;border-radius:6px;border:1px solid var(--border);">
        <button class="btn btn-primary" onclick="updateStatement()" style="padding:6px 18px;"><i class="fas fa-sync-alt"></i> عرض</button>
      </div></div>
    <div class="content-section" style="min-height:150px;"><div style="text-align:center;padding:40px;color:var(--text-muted);"><p>اختر الفترة ثم اضغط على "عرض"</p></div></div>`;
};
window.updateStatement = async function () {
  const acc = document.getElementById('statementAccount').value;
  if (!acc) { showNotification('الرجاء اختيار الحساب', 'warning'); return; }
  const from = document.getElementById('statementDateFrom')?.value || '';
  const to = document.getElementById('statementDateTo')?.value || '';
  const sec = document.querySelector('#statementBody .content-section');
  sec.innerHTML = '<div style="text-align:center;padding:50px;"><i class="fas fa-spinner fa-spin"></i> جاري التحميل...</div>';
  try {
    await loadCustomerData(acc);
    const confirmed = paymentsData.filter((p) => p.status === 'confirmed' || p.isOpeningBalance);
    await buildAccountStatement(invoicesData, confirmed, acc, from, to);
  } catch (e) { sec.innerHTML = '<div class="no-data">تعذر تحميل كشف الحساب: ' + e.message + '</div>'; }
};

/* ---- opening balance (admin) ---- */
var _openingOrig = window.openOpeningBalanceModal;
window.openOpeningBalanceModal = async function () {
  currentUser = curUser();
  if (currentUser.userType !== 'admin') { showNotification('غير مصرح', 'error'); return; }
  _openingOrig();
  const select = document.getElementById('openingCustomer');
  const list = await accountList();
  select.innerHTML = '<option value="">اختر العميل...</option>' + list.map((c) => `<option value="${c}">${c}</option>`).join('');
  select.onchange = async function () {
    const id = this.value; if (!id) return;
    const d = await DCHC.api.payments(id);
    const ex = (d.payments || []).find((p) => p.isOpeningBalance);
    if (ex) {
      document.getElementById('openingAmount').value = ex.amount; document.getElementById('openingCurrency').value = ex.currency || 'EGP';
      document.getElementById('openingDate').value = ex.date || ''; document.getElementById('openingNotes').value = ex.notes || '';
      document.getElementById('openingType').value = ex.balanceType || 'credit';
      showOpeningMessage('⚠️ يوجد رصيد افتتاحي سابق. سيتم تحديثه.', 'info');
    } else { document.getElementById('openingAmount').value = ''; document.getElementById('openingNotes').value = ''; document.getElementById('openingMessage').style.display = 'none'; }
  };
};
window.saveOpeningBalance = async function () {
  const customerId = document.getElementById('openingCustomer').value;
  const amount = parseFloat(document.getElementById('openingAmount').value);
  const date = document.getElementById('openingDate').value;
  if (!customerId) return showOpeningMessage('اختر العميل', 'error');
  if (!amount || amount <= 0) return showOpeningMessage('أدخل مبلغ صحيح', 'error');
  if (!date) return showOpeningMessage('اختر التاريخ', 'error');
  showOpeningMessage('جاري الحفظ...', 'info');
  try {
    await DCHC.api.paymentAction({ action: 'opening_balance', customerId, amount, currency: document.getElementById('openingCurrency').value, date,
      notes: document.getElementById('openingNotes').value || 'رصيد افتتاحي', balanceType: document.getElementById('openingType').value });
    showOpeningMessage('✅ تم إضافة الرصيد الافتتاحي', 'success');
    setTimeout(() => closeOpeningBalanceModal(), 1500);
  } catch (e) { showOpeningMessage('❌ فشل: ' + e.message, 'error'); }
};

function filterInvoicesByUser() { window.dispatchEvent(new Event('dchc:refresh-list')); }
function filterInvoicesByGuest() { window.dispatchEvent(new Event('dchc:refresh-list')); }
var currentInvoiceType = 'all';
var INVOICE_TYPES = { CASH: 'cash', POSTPONED: 'postponed', CREDIT: 'credit' };

window.statCardsHTML = () => `<div class="stats-grid" id="summaryCards">
  <div class="stat-card"><div class="stat-icon indigo"><i class="fas fa-file-invoice"></i></div><div class="stat-value" id="invoiceCount">0</div><div class="stat-label">إجمالي الفواتير</div></div>
  <div class="stat-card"><div class="stat-icon emerald"><i class="fas fa-coins"></i></div><div class="stat-value" id="totalSum">0.00</div><div class="stat-label">إجمالي (EGP)</div></div>
  <div class="stat-card"><div class="stat-icon amber"><i class="fas fa-percent"></i></div><div class="stat-value" id="taxSum">0.00</div><div class="stat-label">الضرائب (EGP)</div></div>
  <div class="stat-card"><div class="stat-icon cyan"><i class="fas fa-file-invoice-dollar"></i></div><div class="stat-value" id="totalEGPWithoutTax">0.00</div><div class="stat-label">إجمالي بدون ضريبة</div></div>
  <div class="stat-card"><div class="stat-icon rose"><i class="fas fa-dollar-sign"></i></div><div class="stat-value" id="totalUSD">0.00</div><div class="stat-label">الدولار (USD)</div></div>
  <div class="stat-card"><div class="stat-icon red"><i class="fas fa-stamp"></i></div><div class="stat-value" id="totalMartyr">0.00</div><div class="stat-label">طابع الشهيد</div></div>
</div>`;
