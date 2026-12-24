/* The main list screen: the old screen's markup and rendering code, fed by server-side search and paging. */
var itemsPerPage = 25, currentPage = 1, viewMode = "table", isSearching = false, currentSortField = "final-number", exchangeRate = 48.0215;
var _listType = 'cash', _listPages = 1, _listSummary = null, _listTemplate = null;

function toListInvoice(r) {
  return {
    'final-number': r.finalNumber, 'draft-number': r.draftNumber, 'finalized-date': r.finalizedDate, created: r.created,
    currency: r.currency, 'payee-customer-id': r.payeeCustomer, 'contract-customer-id': r.contractCustomer,
    'key-word1': r.vessel, 'key-word2': r.blNumber, 'invoice-type-id': r.invoiceType, 'flex-string-06': window.oldRate(r.exRate, r.finalNumber, r.currency), 'flex-date-02': r.voyage,
    'total-total': Number(r.total) || 0, 'total-taxes': Number(r.taxes) || 0, 'total-charges': Number(r.charges) || 0, 'total-owed': Number(r.owed) || 0, _viewed: !!r.viewed, charges: null,
  };
}
const _v = (id) => (document.getElementById(id)?.value || '').trim();

window.mountList = async function (type) {
  _listType = type;
  if (!_listTemplate) _listTemplate = await fetch('list-template.html').then((r) => r.text());
  document.getElementById('view').innerHTML = (window.statCardsHTML ? window.statCardsHTML() : '') + _listTemplate;
  fillCustomerList();
  currentUser = curUser();
  { const me = window.DCHC && window.DCHC.me; const admin = !!(me && me.userType === 'admin'); const w = document.getElementById('searchFileWrap'); if (w) w.style.display = admin ? '' : 'none'; const xa = document.getElementById('exportAllBtn'); if (xa) xa.style.display = admin ? '' : 'none'; }
  currentPage = 1; clearSelectedInvoices();
  if (type) { const t = document.getElementById('searchInvoiceType'); if (t) t.value = ''; }
  await loadListPage();
};

function listParams() {
  const p = {
    type: _v('searchInvoiceType') || _listType, page: currentPage, perPage: itemsPerPage,
    final: _v('searchFinalNumber'), draft: _v('searchDraftNumber'), customer: _v('searchCustomer'), vessel: _v('searchVessel'),
    bl: _v('searchBlNumber'), file: _v('searchFile'), from: _v('searchDateFrom'), to: _v('searchDateTo'), status: _v('searchStatus'),
    sort: _v('sortSelect') || 'final-number', dir: sortOrder,
  };
  const list = containerListState.set && containerListState.set.size ? [...containerListState.set] : (() => { const t = parseContainerTokens(_v('searchContainer')); return t.length > 1 ? t : null; })();
  if (list) p.containers = list.join(','); else p.container = _v('searchContainer');
  return p;
}

async function loadListPage() {
  const box = document.getElementById('dataViewContainer');
  if (box) box.innerHTML = '<div style="text-align:center;padding:40px;"><i class="fas fa-spinner fa-spin"></i> جاري التحميل...</div>';
  try {
    const res = await DCHC.api.invoices(listParams());
    _listPages = res.pages; _listSummary = res.summary;
    window.__newMax = res.maxId == null ? window.__newMax : res.maxId; window.dispatchEvent(new Event('dchc:list-loaded'));
    filteredInvoices = res.rows.map(toListInvoice);
    invoicesData = filteredInvoices;
    filteredInvoices.forEach((i) => { const k = getInvoiceKey(i); if (i._viewed) viewedInvoices.add(k); else viewedInvoices.delete(k); });
    clearSelectedInvoices();
    renderData();
  } catch (e) { if (box) box.innerHTML = '<div class="no-data">تعذر التحميل: ' + e.message + '</div>'; }
}

/* ---- admin only: every invoice matching the current filter into ONE Excel file.
   The list is paged (the Worker answers at most 500 rows per request), so this walks the pages. ---- */
function isAdminUser() { const me = window.DCHC && window.DCHC.me; return !!(me && me.userType === 'admin'); }
function excelAoaFromList(list) {
  const rows = [['تقرير الفواتير المحددة'], ['تاريخ التقرير: ' + new Date().toLocaleDateString('ar-EG')], ['عدد الفواتير: ' + list.length], [],
    ['Draft Nbr', 'Final Nbr', 'Finalized Date', 'Payee', 'Invoice Type', 'Currency', 'Total Charges', 'Taxes', 'Martyr (5 EGP)', 'Key Word 1', 'Key Word 2']];
  let tc = 0, tx = 0, mt = 0;
  list.forEach((inv) => {
    const finalNum = inv['final-number'] || '';
    const currency = inv.currency || 'EGP';
    const martyr = !(String(finalNum).toUpperCase().startsWith('P') && currency === 'USAD');
    const charges = Number(inv['total-charges']) || 0, taxes = Number(inv['total-taxes']) || 0;
    tc += charges; tx += taxes; mt += martyr ? 5 : 0;
    rows.push([inv['draft-number'] || '', finalNum,
      inv['finalized-date'] ? new Date(inv['finalized-date']).toLocaleDateString('ar-EG') : '',
      inv['payee-customer-id'] || '', inv['invoice-type-id'] || '', currency,
      charges.toFixed(2), taxes.toFixed(2), martyr ? '5.00' : '0.00', inv['key-word1'] || '', inv['key-word2'] || '']);
  });
  rows.push([], ['ملخص'], ['إجمالي الفواتير:', list.length], ['إجمالي المصاريف:', tc.toFixed(2)],
    ['إجمالي الضرائب:', tx.toFixed(2)], ['إجمالي طابع الشهيد:', mt.toFixed(2)], ['الإجمالي النهائي:', (tc + tx + mt).toFixed(2)]);
  return rows;
}
window.exportAllResultsExcel = async function () {
  if (!isAdminUser()) return; // admin only: managers keep the current export and its 200 limit
  const p = listParams();
  const PER = 500; // the Worker's own per-request cap
  showProgress('جاري تجهيز الفواتير...', 3);
  try {
    const first = await DCHC.api.invoices({ ...p, page: 1, perPage: PER });
    const total = first.total || 0, pages = first.pages || 1;
    if (!total) { hideProgress(); showNotification('لا توجد فواتير مطابقة للفلتر', 'warning'); return; }
    let list = (first.rows || []).map(toListInvoice);
    for (let page = 2; page <= pages; page++) {
      showProgress(`جاري تجميع ${list.length} من ${total}...`, Math.min(80, 5 + Math.round((list.length / total) * 75)));
      const r = await DCHC.api.invoices({ ...p, page, perPage: PER });
      list = list.concat((r.rows || []).map(toListInvoice));
    }
    showProgress('جاري إنشاء ملف Excel...', 90);
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(excelAoaFromList(list));
    ws['!cols'] = [{ wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 30 }, { wch: 20 }, { wch: 10 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 20 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, ws, 'الفواتير المحددة');
    const from = _v('searchDateFrom'), to = _v('searchDateTo');
    const label = from || to ? `${from || 'البداية'}_${to || 'الآن'}` : new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `فواتير-${label}-${list.length}.xlsx`);
    hideProgress();
    showNotification(`تم تصدير ${list.length} فاتورة في ملف واحد`, 'success');
  } catch (e) {
    hideProgress();
    showNotification('تعذر التصدير: ' + (e && e.message ? e.message : ''), 'error');
  }
};

function renderData() {
  const box = document.getElementById('dataViewContainer');
  if (!box) return;
  if (!filteredInvoices.length) {
    box.innerHTML = '<div class="no-data"><i class="fas fa-inbox fa-3x"></i><p>لا توجد بيانات مطابقة</p></div>';
    updateSummary(); document.getElementById('pagination').innerHTML = ''; return;
  }
  if (viewMode === 'table') renderTableView(filteredInvoices); else renderCardsView(filteredInvoices);
  updateSummary();
  renderPagination(_listPages);
}

function updateSummary() {
  const s = _listSummary || { count: 0, totalEGP: 0, taxEGP: 0, egpWithoutTax: 0, totalUSD: 0, martyr: 0, customers: 0, vessels: 0 };
  const set = (id, v, f) => { const e = document.getElementById(id); if (e) e.textContent = f ? Number(v).toFixed(2) : v; };
  set('invoiceCount', s.count); set('totalSum', s.totalEGP, 1); set('taxSum', s.taxEGP, 1); set('totalEGPWithoutTax', s.egpWithoutTax, 1);
  set('totalUSD', s.totalUSD, 1); set('totalMartyr', s.martyr, 1);
  const sub = document.getElementById('pageSubtitle');
  if (sub) sub.innerHTML = `إجمالي: <strong>${s.count}</strong> فاتورة | <strong>${s.customers}</strong> عميل | <strong>${s.vessels}</strong> سفينة`;
  const info = document.getElementById('dataViewInfo');
  if (info) info.textContent = `الصفحة ${currentPage} من ${_listPages}`;
}

function renderPagination(totalPages) {
  const el = document.getElementById('pagination');
  if (totalPages <= 1) { el.innerHTML = ''; return; }
  let html = `<button class="pagination-btn" onclick="changePage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button>`;
  const maxPages = 5;
  let start = Math.max(1, currentPage - 2), end = Math.min(totalPages, start + maxPages - 1);
  if (end - start + 1 < maxPages) start = Math.max(1, end - maxPages + 1);
  if (start > 1) { html += `<button class="pagination-btn" onclick="changePage(1)">1</button>`; if (start > 2) html += `<span class="pagination-btn disabled">...</span>`; }
  for (let i = start; i <= end; i++) html += `<button class="pagination-btn ${i === currentPage ? 'active' : ''}" onclick="changePage(${i})">${i}</button>`;
  if (end < totalPages) { if (end < totalPages - 1) html += `<span class="pagination-btn disabled">...</span>`; html += `<button class="pagination-btn" onclick="changePage(${totalPages})">${totalPages}</button>`; }
  html += `<button class="pagination-btn" onclick="changePage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>`;
  el.innerHTML = html;
}
window.changePage = function (p) { if (p >= 1 && p <= _listPages) { currentPage = p; loadListPage(); } };
window.toggleSortOrder = function () {
  sortOrder = sortOrder === 'asc' ? 'desc' : 'asc';
  const icon = document.querySelector('#sortToggle i'); if (icon) icon.className = sortOrder === 'asc' ? 'fas fa-sort-amount-down-alt' : 'fas fa-sort-amount-up-alt';
  currentPage = 1; loadListPage();
};
window.changeItemsPerPage = function () {
  const v = document.getElementById('itemsPerPage').value; itemsPerPage = v === 'all' ? 500 : parseInt(v); currentPage = 1; loadListPage();
};
window.setViewMode = function (mode) {
  viewMode = mode;
  document.querySelectorAll('.card-header .tabs .tab').forEach((b, i) => b.classList.toggle('active', (i === 0 && mode === 'table') || (i === 1 && mode === 'cards')));
  renderData();
};
window.applyAdvancedSearch = async function () {
  currentPage = 1;
  await loadListPage();
  const set = containerListState.set;
  if (set && set.size) {
    try {
      const r = await DCHC.api.containerLookup([...set]);
      containerListState.missing = r.missing || [];
      showNotification(`حاويات القائمة: وُجد ${r.found} من ${set.size}` + (r.missing?.length ? ` - غير موجودة ${r.missing.length} (افتح 📋 لنسخها)` : ''), r.missing?.length ? 'warning' : 'success');
    } catch {}
  } else showNotification(`تم العثور على ${_listSummary ? _listSummary.count : 0} فاتورة`, 'success');
};
window.resetAdvancedSearch = function () {
  document.querySelectorAll('#advancedSearchBody input, #advancedSearchBody select').forEach((e) => (e.value = ''));
  containerListState.set = null; containerListState.missing = [];
  currentPage = 1; loadListPage();
};
document.addEventListener('change', (e) => { if (e.target && e.target.id === 'sortSelect') { currentPage = 1; loadListPage(); } });
window.addEventListener('dchc:refresh-list', () => { if (document.getElementById('dataViewContainer') && document.getElementById('advancedSearch')) loadListPage(); });

/* ---- opening an invoice from the list ---- */
async function hydrate(idx) {
  const row = invoicesData[idx];
  if (!row || Array.isArray(row.charges)) return row;
  const d = await DCHC.api.invoice(row['final-number']);
  const full = toLegacyInvoice(d);
  Object.assign(row, { ...full, _viewed: row._viewed });
  return row;
}
async function hydrateSelected() {
  const idx = [...selectedInvoices];
  if (idx.length > 200) { showNotification('يمكن تصدير 200 فاتورة كحد أقصى في المرة الواحدة', 'warning'); throw new Error('too many'); }
  showProgress('جاري تجهيز الفواتير...');
  for (let i = 0; i < idx.length; i += 8) await Promise.all(idx.slice(i, i + 8).map(hydrate));
}
function markViewedLocal(inv, on = true) {
  const k = getInvoiceKey(inv);
  if (on) viewedInvoices.add(k); else viewedInvoices.delete(k);
  inv._viewed = on;
  document.querySelectorAll(`tr[data-key="${CSS.escape(k)}"] .viewed-checkbox`).forEach((c) => (c.checked = on));
}
window.openFromList = async function (index) {
  const row = await hydrate(index);
  if (!row) return;
  window.showInvoiceDetails(index);
  // the old code never marked an invoice as viewed by opening it: only the checkbox does
};
/* Any caller (cards view, prev/next, table row): a light list row has no charges yet, so load the full invoice first. Never crash on a missing charges list. */
const _showInvoiceOrig = window.showInvoiceDetails;
window.showInvoiceDetails = function (index) {
  const row = invoicesData[index];
  if (row && !Array.isArray(row.charges)) {
    hydrate(index).then(() => { if (invoicesData[index] === row) _showInvoiceOrig(index); }).catch((e) => showNotification('تعذر فتح الفاتورة: ' + (e && e.message ? e.message : ''), 'error'));
    return;
  }
  return _showInvoiceOrig(index);
};
window.handleRowClick = function (index, event) { if (event.target.type === 'checkbox') return; window.openFromList(index); };
window.navigateInvoice = async function (dir) {
  if (window.__standalone) { const L = window.__listNumbers || []; const k = L.indexOf(invoicesData[0]['final-number']); const t = k + (dir === 'prev' ? -1 : 1); if (k < 0 || t < 0 || t >= L.length) { showNotification(dir === 'prev' ? 'هذه أول فاتورة' : 'هذه آخر فاتورة', 'info'); return; } window.__openByNumber(L[t]); return; }
  const t = selectedInvoiceIndex + (dir === 'prev' ? -1 : 1);
  if (selectedInvoiceIndex < 0 || t < 0 || t >= invoicesData.length) { showNotification(dir === 'prev' ? 'هذه أول فاتورة' : 'هذه آخر فاتورة', 'info'); return; }
  window.openFromList(t);
};
window.toggleInvoiceViewed = async function (key, isChecked) {
  const inv = invoicesData.find((i) => getInvoiceKey(i) === key);
  if (inv) markViewedLocal(inv, isChecked);
  try { await DCHC.api.setViewed([key], !isChecked); } catch (e) { showNotification('تعذر حفظ حالة المعاينة', 'error'); }
};
/* standalone opening (from containers page etc.) keeps the list arrays intact */
window.openLegacyInvoice = function (d) {
  window.__standalone = true;
  window.__saved = { invoicesData, filteredInvoices, selectedInvoiceIndex };
  const inv = toLegacyInvoice(d); invoicesData = [inv]; filteredInvoices = [inv];
  window.showInvoiceDetails(0);
};
const _closeOrig = window.closeModal;
window.closeModal = function () {
  _closeOrig();
  if (window.__standalone && window.__saved) { ({ invoicesData, filteredInvoices, selectedInvoiceIndex } = window.__saved); window.__saved = null; }
  window.__standalone = false;
};

/* bulk exports need the charge lines: fetch them for the selected rows first */
['exportSelectedInvoices', 'exportSelectedContainers'].forEach((n) => {
  const o = window[n]; if (!o) return;
  window[n] = async function (...a) { try { await hydrateSelected(); } catch { return; } hideProgress(); return o.apply(this, a); };
});
/* Excel export: an admin exports straight from the list rows, which already carry every column the sheet needs,
   so no per-invoice fetch and no 200 cap. Every other role keeps the old path exactly as it was. */
(function () {
  const o = window.exportSelectedInvoicesExcel; if (!o) return;
  window.exportSelectedInvoicesExcel = async function (...a) {
    if (isAdminUser()) return o.apply(this, a);
    try { await hydrateSelected(); } catch { return; }
    hideProgress(); return o.apply(this, a);
  };
})();

window.loadLogoFromDrive = () => window.loadLogo();
window.loadCreditDataFromDrive = async () => { try { const r = await DCHC.api.credits(); creditData = r.credits || []; [...viewedInvoices].forEach((k) => { if (String(k).startsWith('credit_')) viewedInvoices.delete(k); }); (r.viewedKeys || []).forEach((k) => viewedInvoices.add(k)); } catch { creditData = []; } };
const _hs = window.hydrateSelected;
window.exportSelectedReport = (function (o) { return async function () { if (!selectedInvoices.size) { showNotification('لم يتم تحديد أي فواتير', 'warning'); return; } try { await hydrateSelected(); } catch { return; } hideProgress(); return o.apply(this, arguments); }; })(window.exportSelectedReport);

/** Customer picker of the advanced search: typeahead list of all accounts (one innerHTML write, so it stays fast with thousands). */
async function fillCustomerList() {
  try {
    const list = await accountList();
    const dl = document.getElementById('searchCustomerList'); if (!dl) return;
    const e = (x) => String(x).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    dl.innerHTML = list.map((c) => `<option value="${e(c)}"></option>`).join('');
  } catch (e) {}
}
