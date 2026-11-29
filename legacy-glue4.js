/* Credit notes screen wiring (#credits): same list layout as invoices, in credit mode. */
window.__creditMode = false;
function filterCreditByUser(arr) { return [...arr]; } // the Worker already returns only the notes the user may see
window.mountCredits = async function () {
  if (!window._listTemplate_c) window._listTemplate_c = await fetch('list-template.html').then((r) => r.text());
  window.__creditMode = true; currentDisplayType = 'credit'; currentInvoiceType = 'credit';
  document.getElementById('view').innerHTML = (window.statCardsHTML ? window.statCardsHTML() : '') + window._listTemplate_c;
  buildCreditSearchUI();
  const sel = document.getElementById('sortSelect');
  if (sel) sel.innerHTML = '<option value="date">التاريخ</option><option value="finalNumber">رقم الإشعار</option><option value="customer">العميل</option><option value="displayAmount">المبلغ</option>';
  currentCreditSortField = 'date'; currentCreditSortOrder = 'desc'; currentCreditPage = 1; viewModeCredit = 'table';
  selectedCreditNotes = new Set();
  document.getElementById('dataViewContainer').innerHTML = '<div style="text-align:center;padding:40px;"><i class="fas fa-spinner fa-spin"></i></div>';
  try { const r = await DCHC.api.credits(); creditData = r.credits || []; [...viewedInvoices].forEach((k) => { if (String(k).startsWith('credit_')) viewedInvoices.delete(k); }); (r.viewedKeys || []).forEach((k) => viewedInvoices.add(k)); } catch (e) { creditData = []; showNotification('تعذر تحميل إشعارات الخصم', 'error'); }
  filterCreditData();
  setViewMode('table');
};
window.leaveCredits = function () { window.__creditMode = false; currentDisplayType = 'invoice'; currentInvoiceType = ''; };
(function () {
  const wrap = (name, creditFn) => { const o = window[name]; window[name] = function (...a) { return window.__creditMode ? creditFn.apply(this, a) : o && o.apply(this, a); }; };
  wrap('changeItemsPerPage', function () { const v = document.getElementById('itemsPerPage').value; itemsPerPageCredit = v === 'all' ? 500 : parseInt(v); currentCreditPage = 1; renderCreditData(); });
  wrap('setViewMode', function (mode) {
    viewModeCredit = mode;
    document.querySelectorAll('.card-header .tabs .tab').forEach((b, i) => b.classList.toggle('active', (i === 0 && mode === 'table') || (i === 1 && mode === 'cards')));
    renderCreditData();
  });
  wrap('toggleSortOrder', function () {
    currentCreditSortOrder = currentCreditSortOrder === 'asc' ? 'desc' : 'asc';
    const icon = document.querySelector('#sortToggle i'); if (icon) icon.className = currentCreditSortOrder === 'asc' ? 'fas fa-sort-amount-down-alt' : 'fas fa-sort-amount-up-alt';
    renderCreditData();
  });
  wrap('changePage', function (p) { changeCreditPage(p); });
  document.addEventListener('change', (e) => { if (window.__creditMode && e.target && e.target.id === 'sortSelect') { currentCreditSortField = e.target.value; renderCreditData(); } }, true);
})();
(function () {
  const o = window.updateCreditSummary || updateCreditSummary;
  window.updateCreditSummary = updateCreditSummary = function () {
    o();
    const s = document.getElementById('pageSubtitle');
    if (s) s.innerHTML = `إجمالي: <strong>${filteredCreditData.length}</strong> إشعار خصم | <strong>${new Set(filteredCreditData.map((i) => i.customer)).size}</strong> عميل`;
  };
})();
