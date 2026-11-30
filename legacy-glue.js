/* Globals the ported old-site code expects, plus the adapter from the new API shape to the old invoice shape. */
/* The old site turned the exchange rate into a number when it loaded an invoice: a valid number stays, otherwise 1 for a postponed EGP invoice and 48.0215 for the rest. The new API sends null, so do the same here and every old screen sees what it always saw. */
window.oldRate = function (rate, finalNumber, currency) {
  const n = parseFloat(rate);
  if (rate && rate !== 'N/A' && !isNaN(n)) return n;
  return (/^p/i.test(String(finalNumber || '')) && currency === 'EGP') ? 1 : 48.0215;
};
var invoicesData = [], filteredInvoices = [], selectedInvoiceIndex = -1, currentDisplayType = 'invoice';
var currentSortField = 'finalized-date', sortOrder = 'desc', viewedInvoices = new Set();
var currentUser = null, creditData = [], selectedInvoices = new Set();
window.__listNumbers = [];

function showNotification(msg, type) {
  let box = document.getElementById('toastBox');
  if (!box) { box = document.createElement('div'); box.id = 'toastBox'; box.style.cssText = 'position:fixed;top:16px;left:16px;z-index:99999'; document.body.appendChild(box); }
  const d = document.createElement('div');
  d.style.cssText = 'padding:10px 16px;margin-bottom:8px;border-radius:8px;color:#fff;font-size:14px;background:' + (type === 'error' ? '#e63946' : type === 'success' ? '#2a9d8f' : '#4361ee');
  d.textContent = msg; box.appendChild(d); setTimeout(() => d.remove(), 3500);
}
function showProgress(msg) { showNotification(msg, 'info'); }
function hideProgress() {}
function sortInvoices(list) { return list; }

/* API invoice (+charges) -> old-site invoice object */
window.toLegacyInvoice = function (d) {
  const i = d.invoice || {};
  const charges = (d.charges || []).map((c) => {
    const qb = c.quantityBilled == null ? 1 : Number(c.quantityBilled);
    return {
      'line-no': c.lineNo, 'event-type-id': c.eventType, description: c.description, 'entity-id': c.container,
      'event-performed-from': c.eventFrom, 'event-performed-to': c.eventTo, tariff: c.tariff,
      'rate-billed': Number(c.rateBilled) || 0, 'quantity-billed': qb, amount: Number(c.amount) || 0,
      quantity: qb, 'storage-days': Math.max(1, Math.round(qb)), 'exchange-rate': c.exchangeRate,
      'quantity-unit': c.quantityUnit, created: c.created, 'paid-thru-day': c.paidThruDay,
      containerNumbers: c.container ? [c.container] : [], taxes: [],
    };
  });
  const rate = window.oldRate(i.ex_rate, i.final_number, i.currency);
  return {
    'final-number': i.final_number, 'draft-number': i.draft_number, 'finalized-date': i.finalized_date, status: i.status,
    currency: i.currency, 'payee-customer-id': i.payee_customer, 'contract-customer-id': i.contract_customer,
    'key-word1': i.vessel, 'key-word2': i.bl_number, 'key-word3': i.line_operator, 'source-file': i.source_file || null,
    'flex-string-06': rate, 'flex-date-02': i.flex_d02,
    'total-charges': Number(i.total_charges) || 0, 'total-taxes': Number(i.total_taxes) || 0,
    'total-total': Number(i.total_total) || 0, 'total-paid': Number(i.total_paid) || 0, 'total-owed': Number(i.total_owed) || 0,
    'total-discounts': Number(i.total_discounts) || 0, 'facility-name': i.facility_name,
    created: i.created, creator: i.creator, changer: i.changer, 'invoice-type-id': i.invoice_type,
    charges, containers: charges.map((c) => c['entity-id']).filter(Boolean),
  };
};

window.openLegacyInvoice = function (d) {
  const inv = window.toLegacyInvoice(d);
  invoicesData = [inv]; filteredInvoices = [inv];
  window.showInvoiceDetails(0);
};

/* prev/next walk the numbers of the list currently on screen */
window.navigateInvoice = async function (dir) {
  const cur = invoicesData[0] && invoicesData[0]['final-number'];
  const L = window.__listNumbers || [];
  const k = L.indexOf(cur);
  const t = k + (dir === 'prev' ? -1 : 1);
  if (k < 0 || t < 0 || t >= L.length) { showNotification(dir === 'prev' ? 'هذه أول فاتورة' : 'هذه آخر فاتورة', 'info'); return; }
  window.__openByNumber && window.__openByNumber(L[t]);
};

var companyLogoBase64 = null;
window.loadLogo = function () {
  return fetch('logo.jpg').then((r) => r.blob()).then((b) => new Promise((res) => {
    const fr = new FileReader(); fr.onloadend = () => { companyLogoBase64 = fr.result; res(true); }; fr.readAsDataURL(b);
  })).catch(() => false);
};
window.loadLogo();
