/**
 * DCHC-Inv — browser-side XML parser and import client.
 *
 * Parses a Navis N4 ARGO export (datatxt_Q*.txt) in the admin's browser and
 * pushes it to the Worker in small batches. Mirrors tools/convert.py exactly:
 * same columns, same normalisation, same tax handling.
 *
 * Works in the browser and in Node (for tests) — no DOM APIs.
 */

const DEC = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function xmlDecode(s) {
  if (!s || s.indexOf('&') === -1) return s;
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, ent) => {
    if (ent[0] === '#') {
      const code = ent[1] === 'x' || ent[1] === 'X' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return DEC[ent] ?? m;
  });
}

const ATTR_RE = /([a-zA-Z][a-zA-Z0-9_-]*)="([^"]*)"/g;
function attrs(str) {
  const out = {};
  let m;
  ATTR_RE.lastIndex = 0;
  while ((m = ATTR_RE.exec(str)) !== null) out[m[1]] = xmlDecode(m[2]);
  return out;
}

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const d10 = (v) => (v && v.length >= 10 ? v.slice(0, 10) : v ?? null);
export const normContainer = (v) => (v ? String(v).toUpperCase().replace(/[^A-Z0-9]/g, '') || null : null);

const TAX_RATE_RE = /<tax-rate\s+([^>]*?)\/?>/g;
const TAX_RE = /<tax\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/tax>)/g;
const CHARGE_RE = /<charge\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/charge>)/g;
const PARAM_RE = /<parameter\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/parameter>)/g;

function parseCharges(inner) {
  const charges = [];
  let m;
  CHARGE_RE.lastIndex = 0;
  while ((m = CHARGE_RE.exec(inner)) !== null) {
    const c = attrs(m[1]);
    const body = m[2] || '';
    const taxes = [];
    // invoice-level <tax> elements are duplicates of charge-level tax: only take ones inside this charge
    TAX_RE.lastIndex = 0;
    let t;
    while ((t = TAX_RE.exec(body)) !== null) {
      const rec = attrs(t[1]);
      const trBody = t[2] || '';
      let rate = null, taxId = null, eff = null;
      TAX_RATE_RE.lastIndex = 0;
      const tr = TAX_RATE_RE.exec(trBody);
      if (tr) {
        const a = attrs(tr[1]);
        rate = num(a.rate);
        taxId = a['tax-id'] ?? null;
        eff = a['effective-date'] ?? null;
      }
      taxes.push({
        amount: num(rec.amount),
        taxId,
        rate,
        effectiveDate: eff,
        created: rec.created ?? null,
        creator: rec.creator ?? null,
      });
    }
    const qb = num(c['quantity-billed']);
    charges.push({
      lineNo: charges.length + 1,
      eventType: c['event-type-id'] ?? null,
      containerRaw: c['entity-id'] ?? null,
      containerNorm: normContainer(c['entity-id']),
      description: c.description ?? null,
      eventFrom: c['event-performed-from'] ?? null,
      eventTo: c['event-performed-to'] ?? null,
      tariff: c['tariff-id'] ?? null,
      rateBilled: num(c['rate-billed']),
      quantityBilled: qb === null ? 1 : qb,
      amount: num(c.amount),
      exchRate: num(c['exchange-rate']),
      isFlatRate: c['is-flat-rate'] ?? null,
      flatRateAmount: num(c['flat-rate-amount']),
      quantity: num(c.quantity),
      quantityUnit: c['quantity-unit'] ?? null,
      storageDays: Math.max(1, Math.round(qb || 1)),
      extractGkey: c['extract-gkey'] ?? null,
      created: c.created ?? null,
      creator: c.creator ?? null,
      changed: c.changed ?? null,
      changer: c.changer ?? null,
      notes: c.notes ?? null,
      paidThruDay: c['paid-thru-day'] ?? null,
      prevPaidThruDay: c['prev-paid-thru-day'] ?? null,
      rateMin: num(c['rate-min-amount']),
      rateMax: num(c['rate-max-amount']),
      qtyDivisor: num(c['qty-divisor']),
      taxes,
    });
  }
  return charges;
}

/** Parse the whole XML text into invoice objects (schema-shaped). */
export function parseXmlText(text, sourceName = '') {
  const invoices = [];
  const dates = [];
  // top-level invoice elements only (a <invoice> never nests inside another)
  const INV_RE = /<invoice\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/invoice>)/g;
  let m;
  while ((m = INV_RE.exec(text)) !== null) {
    const a = attrs(m[1]);
    const fn = a['final-number'];
    if (!fn) continue;
    const inner = m[2] || '';
    const charges = parseCharges(inner);
    const params = [];
    PARAM_RE.lastIndex = 0;
    let p;
    while ((p = PARAM_RE.exec(inner)) !== null) {
      const pa = attrs(p[1]);
      params.push({ metafieldId: pa['metafield-id'] ?? null, label: pa['reportable-field'] ?? null, value: pa.value ?? null });
    }
    const containers = [...new Set(charges.map((c) => c.containerNorm).filter(Boolean))];
    const finalized = d10(a['finalized-date']);
    if (finalized) dates.push(finalized);
    invoices.push({
      finalNumber: fn,
      draftNumber: a['draft-number'] ?? null,
      finalizedDate: finalized,
      status: a.status ?? null,
      isMerged: a['is-merged'] ?? null,
      invoiceType: a['invoice-type-id'] ?? null,
      currency: a.currency ?? null,
      payeeCustomer: a['payee-customer-id'] ?? null,
      payeeNorm: (a['payee-customer-id'] || '').toLowerCase(),
      payeeRole: a['payee-customer-role'] ?? null,
      contractCustomer: a['contract-customer-id'] ?? null,
      contractNorm: (a['contract-customer-id'] || '').toLowerCase(),
      contractRole: a['contract-customer-role'] ?? null,
      totalCharges: num(a['total-charges']),
      totalDiscounts: num(a['total-discounts']),
      totalTaxes: num(a['total-taxes']),
      totalTotal: num(a['total-total']),
      totalCredits: num(a['total-credits']),
      totalCreditTaxes: num(a['total-credit-taxes']),
      totalPaid: num(a['total-paid']),
      totalOwed: num(a['total-owed']),
      vessel: a['key-word1'] ?? null,
      blNumber: a['key-word2'] ?? null,
      lineOperator: a['key-word3'] ?? null,
      facilityId: a['facility-id'] ?? null,
      facilityName: a['facility-name'] ?? null,
      exRate: num(a['flex-string-06']),
      flexS02: a['flex-string-02'] ?? null, flexS03: a['flex-string-03'] ?? null,
      flexS04: a['flex-string-04'] ?? null, flexS05: a['flex-string-05'] ?? null,
      flexS07: a['flex-string-07'] ?? null, flexS08: a['flex-string-08'] ?? null,
      flexS09: a['flex-string-09'] ?? null, flexS10: a['flex-string-10'] ?? null,
      flexD01: a['flex-date-01'] ?? null, flexD02: a['flex-date-02'] ?? null, flexD03: a['flex-date-03'] ?? null,
      flexLong03: a['flex-long-03'] ?? null,
      created: a.created ?? null,
      changed: a.changed ?? null,
      creator: a.creator ?? null,
      changer: a.changer ?? null,
      isPostponed: /^p/i.test(fn) ? 1 : 0,
      isCash: /^c/i.test(fn) ? 1 : 0,
      sourceFile: sourceName,
      charges,
      parameters: params,
      containers,
    });
  }
  dates.sort();
  return { invoices, firstDate: dates[0] || null, lastDate: dates[dates.length - 1] || null };
}

export async function sha256Hex(bytes) {
  const buf = bytes instanceof ArrayBuffer ? bytes : bytes.buffer ?? bytes;
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* ------------------------------------------------------------------ API */

export class Api {
  constructor(base = '') {
    this.base = base;
    this.cookie = null; // only used outside the browser; browsers send the cookie themselves
  }

  _tok() { try { return (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('dchc_tok')) || ''; } catch { return ''; } }
  _setTok(t) { try { if (typeof sessionStorage === 'undefined') return; t ? sessionStorage.setItem('dchc_tok', t) : sessionStorage.removeItem('dchc_tok'); } catch {} }

  async call(path, { method = 'GET', body, raw = false } = {}) {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (this.cookie) headers.Cookie = this.cookie;
    const tok = this._tok();
    if (tok) headers.Authorization = 'Bearer ' + tok;
    const res = await fetch(this.base + path, {
      method,
      credentials: 'include',
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const data = raw ? await res.text() : await res.json().catch(() => ({}));
    if (path === '/api/login' || path === '/api/guest') { if (res.ok && data && data.token) this._setTok(data.token); }
    if (path === '/api/logout') this._setTok('');
    if (!res.ok) {
      const disabled = data?.error === 'disabled';
      const err = new Error(disabled ? (data.message || 'تم إيقاف حسابك. يرجى التواصل مع إدارة النظام.') : (data?.error || `HTTP ${res.status}`));
      err.status = res.status;
      err.code = data?.error || null;
      if (disabled) {
        this._setTok('');
        try { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('dchc:disabled', { detail: err.message })); } catch {}
      }
      throw err;
    }
    return data;
  }

  login(username, password) { return this.call('/api/login', { method: 'POST', body: { username, password } }); }
  guest(taxNumber, blNumber) { return this.call('/api/guest', { method: 'POST', body: { taxNumber, blNumber } }); }
  setViewed(keys, remove = false) { return this.call('/api/viewed', { method: 'POST', body: { keys, remove } }); }
  containerLookup(list) { return this.call('/api/containers/lookup', { method: 'POST', body: { list } }); }
  changePassword(current, next) { return this.call('/api/change-password', { method: 'POST', body: { current, next } }); }
  unviewed() { return this.call('/api/unviewed'); }
  me() { return this.call('/api/me'); }
  logout() { return this.call('/api/logout'); }
  invoicesNew(since, type) { return this.call(`/api/invoices-new?since=${encodeURIComponent(since)}&type=${encodeURIComponent(type || '')}`); }
  invoices(params) {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined));
    return this.call(`/api/invoices?${q}`);
  }
  async publicInvoice(token) {
    const res = await fetch(this.base + `/api/public-invoice?t=${encodeURIComponent(token)}`, { credentials: 'omit' });
    if (!res.ok) throw new Error('not found');
    return res.json();
  }
  invoiceToken(finalNumber) { return this.call(`/api/invoices/${encodeURIComponent(finalNumber)}/public-token`, { method: 'POST' }); }
  invoice(finalNumber) { return this.call(`/api/invoices/${encodeURIComponent(finalNumber)}`); }
  containers(number) { return this.call(`/api/containers/${encodeURIComponent(number)}`); }
  containerLookup(list) { return this.call('/api/containers/lookup', { method: 'POST', body: { list } }); }
  reports(type, from, to) { return this.call(`/api/reports?type=${type}&from=${from || ''}&to=${to || ''}`); }
  statement(account, from, to) {
    const q = new URLSearchParams({ account, from: from || '', to: to || '' });
    return this.call(`/api/statement?${q}`);
  }
  markViewed(keys) { return this.call('/api/viewed', { method: 'POST', body: { keys } }); }

  me() { return this.call('/api/me'); }
  accounts() { return this.call('/api/accounts'); }
  credits() { return this.call('/api/credits'); }
  statementData(account) { return this.call('/api/statement-data?account=' + encodeURIComponent(account)); }
  payments(customer) { return this.call('/api/payments' + (customer ? '?customer=' + encodeURIComponent(customer) : '')); }
  paymentAction(body) { return this.call('/api/payments', { method: 'POST', body }); }
  paymentFiles(paymentId, fileId) { return this.call('/api/payment-files?payment=' + encodeURIComponent(paymentId) + (fileId ? '&file=' + encodeURIComponent(fileId) : '')); }
  async importCredits(credits, { chunkSize = 100 } = {}) {
    const t = { new: 0, changed: 0, unchanged: 0, skipped: 0 };
    for (let i = 0; i < credits.length; i += chunkSize) {
      const r = await this.call('/api/admin/credits', { method: 'POST', body: { credits: credits.slice(i, i + chunkSize) } });
      t.new += r.new || 0; t.changed += r.changed || 0; t.unchanged += r.unchanged || 0; t.skipped += r.skipped || 0;
    }
    return { credits: credits.length, ...t };
  }
  // admin
  files() { return this.call('/api/admin/files'); }
  importReport() { return this.call('/api/admin/import-report'); }
  retryIndex() { return this.call('/api/admin/import-retry-index', { method: 'POST', body: {} }); }
  users() { return this.call('/api/admin/users'); }
  saveUser(user) { return this.call('/api/admin/users', { method: 'POST', body: user }); }
  importUsers(users, mode, overwritePasswords) { return this.call('/api/admin/users/import', { method: 'POST', body: { users, mode, overwritePasswords } }); }
  deleteUser(id) { return this.call(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }); }

  /**
   * Upload one parsed file in batches. Calls onProgress({done, total, invoices}).
   * Returns the server's summary.
   */
  async importFile(meta, invoices0, { chunkSize = 25, onProgress, signal, startChunk = 0 } = {}) {
    // same invoice number twice inside one file: keep the LAST copy (what ends up stored anyway), count it once, report the number
    const lastOf = new Map(), times = new Map();
    for (const iv of invoices0) { lastOf.set(iv.finalNumber, iv); times.set(iv.finalNumber, (times.get(iv.finalNumber) || 0) + 1); }
    const invoices = []; const seenN = new Set();
    for (const iv of invoices0) { if (!seenN.has(iv.finalNumber)) { seenN.add(iv.finalNumber); invoices.push(lastOf.get(iv.finalNumber)); } }
    const dupList = [...times].filter(([, n]) => n > 1);
    const dups = dupList.length ? { n: dupList.length, extra: dupList.reduce((s, [, n]) => s + n - 1, 0), nums: dupList.slice(0, 500).map(([k, n]) => k + (n > 2 ? ' x' + n : '')) } : null;
    const chunks = Math.ceil(invoices.length / chunkSize);
    let done = startChunk;
    const totals = { new: 0, changed: 0, unchanged: 0, moved: 0 };
    const rateWarnings = [];
    for (let i = startChunk * chunkSize; i < invoices.length; i += chunkSize) {
      if (signal?.aborted) throw new Error('cancelled');
      const slice = invoices.slice(i, i + chunkSize);
      let res;
      try {
        res = await this.call('/api/admin/import', {
          method: 'POST',
          body: { file: meta, chunk: { index: done, total: chunks }, invoices: slice, last: i + chunkSize >= invoices.length, ...(dups ? { dups } : {}) },
        });
      } catch (e) { e.failedChunk = done; e.totalChunks = chunks; throw e; }
      done++;
      if (res && res.skipped !== true) { if (Array.isArray(res.rateWarnings)) rateWarnings.push(...res.rateWarnings); totals.new += res.new || 0; totals.changed += res.changed || 0; totals.unchanged += res.unchanged || 0; totals.moved += res.moved || 0; totals.pendingIndex = (totals.pendingIndex || 0) + (res.pendingIndex || 0); }
      onProgress?.({ done, total: chunks, totals, invoices: Math.min(i + chunkSize, invoices.length), server: res });
    }
    return { chunks: done, invoices: invoices.length, dupInFile: dups ? dups.n : 0, ...totals, rateWarnings, pendingIndex: totals.pendingIndex || 0 };
  }
}


/** Credit notes file (creditdata.txt) -> same objects the old site built from it. Works in the browser and in Node. */
export function parseCreditXml(text) {
  const attrs = (s) => {
    const o = {};
    for (const m of s.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) o[m[1]] = m[2].replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    return o;
  };
  const out = [];
  for (const m of text.matchAll(/<credit\s([^>]*?)(?:\/>|>([\s\S]*?)<\/credit>)/g)) {
    const a = attrs(m[1]);
    const body = m[2] || '';
    const rawItems = [...body.matchAll(/<credit-item\s([^>]*?)(?:\/>|>)/g)].map((x) => attrs(x[1]));
    const currency = a.currency || 'EGP';
    const totalCredit = parseFloat(a['total-credit'] || 0);
    const totalTax = parseFloat(a['total-tax-credit'] || 0);
    let ex = null;
    const okRate = (v) => v && v !== 'N/A' && !isNaN(parseFloat(v));
    if (okRate(a['exchange-rate'])) ex = parseFloat(a['exchange-rate']);
    else if (rawItems[0] && okRate(rawItems[0]['exchange-rate'])) ex = parseFloat(rawItems[0]['exchange-rate']);
    if (ex === null) ex = 1;
    const conv = currency === 'USAD' && ex !== 1 && ex !== 0;
    const draft = a['draft-number'] || '';
    const fin = a['final-number'] || '';
    const items = rawItems.map((it) => {
      const ac = parseFloat(it['amount-credited'] || 0);
      const tc = parseFloat(it['tax-credited'] || 0);
      return {
        amountCredited: ac, quantity: parseFloat(it.quantity || 0), rateCredited: parseFloat(it['rate-credited'] || 0), exchangeRate: ex,
        invoiceDraftNumber: it['invoice-draft-number'] || '', invoiceFinalNumber: it['invoice-final-number'] || '', taxCredited: tc,
        displayAmount: conv ? ac / ex : ac, displayTax: conv ? tc / ex : tc,
      };
    });
    out.push({
      serial: draft || fin || Math.random().toString(36).slice(2, 10), customer: a['customer-name'] || '', customerId: a['customer-id'] || '',
      draftNumber: draft, finalNumber: fin, invoiceFinalNumber: a['invoice-final-number'] || (rawItems[0] && rawItems[0]['invoice-final-number']) || '',
      date: a.date ? a.date.split('T')[0] : '', currency, amount: totalCredit, displayAmount: conv ? totalCredit / ex : totalCredit,
      tax: totalTax, displayTax: conv ? totalTax / ex : totalTax, exchangeRate: ex, status: a.status || '', notes: a.notes || '',
      items, preparedBy: 'النظام', reviewedBy: 'النظام',
    });
  }
  return out;
}
