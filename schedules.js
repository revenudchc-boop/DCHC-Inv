/* Admin screen: scheduled emails of a saved invoice filter. Sending is OFF in this build; runs are recorded as dry runs. */
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const REL = { none: 'تواريخ ثابتة (من/إلى)', today: 'فواتير اليوم', yesterday: 'فواتير أمس', last_7_days: 'آخر 7 أيام', this_month: 'الشهر الحالي' };
  const FIELDS = [['final', 'الرقم النهائي'], ['draft', 'رقم المسودة'], ['customer', 'العميل'], ['vessel', 'السفينة'], ['bl', 'البوليصة'], ['contract', 'خط الملاحة / العقد'], ['container', 'حاوية'], ['from', 'من تاريخ', 'date'], ['to', 'إلى تاريخ', 'date']];
  const api = () => window.DCHC.api;
  const call = (p, o) => api().call('/api/admin/schedules' + p, o);

  window.renderAdminSchedules = async function () {
    const view = document.getElementById('view');
    view.innerHTML = `<div class="card"><div class="card-header"><h3><i class="fas fa-envelope"></i> الإرسال المجدول بالبريد</h3><button class="btn btn-primary btn-sm" id="schNew"><i class="fas fa-plus"></i> جدول جديد</button></div>
      <div class="card-body"><div id="schBanner" style="padding:10px;border-radius:8px;background:rgba(245,158,11,.15);margin-bottom:12px"><i class="fas fa-ban"></i> الإرسال متوقف: لن يُرسل أي بريد. التشغيل بيسجل فقط ما كان سيُرسل (تجريبي).</div>
      <div id="schList"><div class="no-data">جارٍ التحميل…</div></div></div></div>
      <div class="card" style="margin-top:14px"><div class="card-header"><h3>سجل التشغيل</h3></div><div class="card-body" id="schOutbox"></div></div>`;
    document.getElementById('schNew').onclick = () => form(null);
    view.insertAdjacentHTML('beforeend', `<div class="card" style="margin-top:14px"><div class="card-header"><h3><i class="fas fa-bell"></i> إشعارات الفواتير الجديدة (تجربة فقط)</h3></div><div class="card-body">
      <div style="padding:10px;border-radius:8px;background:rgba(245,158,11,.15);margin-bottom:12px"><i class="fas fa-lock"></i> الإرسال متوقف. هذه معاينة لما <b>كان سيُرسل</b> للعملاء وللإدارة عند وصول فواتير أو إشعارات خصم جديدة. لا يتم إرسال أي شيء.</div>
      <button class="btn btn-primary" id="ntRun"><i class="fas fa-play"></i> فحص الآن (تجربة)</button> <span id="ntMsg" style="margin-inline-start:10px"></span>
      <div id="ntList" style="margin-top:12px"></div></div></div>`);
    document.getElementById('ntRun').onclick = async () => { const m = document.getElementById('ntMsg'); m.textContent = '...'; try { const r = await api().call('/api/admin/notify/run', { method: 'POST' }); m.textContent = `تم: ${r.customerEmails} رسالة عميل مجهزة، لم يُرسل شيء`; ntLoad(); } catch (e) { m.textContent = e.message; } };
    await load();
    ntLoad();
  };

  const KIND = { invoice_customer: 'فواتير جديدة للعميل (بريد)', credit_customer: 'إشعار خصم للعميل (بريد)', invoice_admin_email: 'تقرير الفواتير للإدارة (بريد)', credit_admin_email: 'تقرير الخصم للإدارة (بريد)', invoice_admin_telegram: 'ملخص الفواتير (تيليجرام)', credit_admin_telegram: 'ملخص الخصم (تيليجرام)' };
  async function ntLoad() {
    const r = await api().call('/api/admin/notify');
    const box = document.getElementById('ntList');
    if (!box) return;
    box.innerHTML = r.rows.length ? `<div class="table-responsive"><table class="data-table"><thead><tr><th>الوقت</th><th>النوع</th><th>المستخدم</th><th>إلى</th><th>العدد</th><th>الحالة</th></tr></thead><tbody>${r.rows.map((x) => `<tr><td>${esc(new Date(x.createdAt).toLocaleString('ar-EG'))}</td><td>${esc(KIND[x.kind] || x.kind)}</td><td>${esc(x.username || '')}</td><td>${esc(x.recipients.join(', '))}</td><td>${esc(x.payload.count != null ? x.payload.count : x.payload.total)}</td><td>لم يُرسل (تجربة)</td></tr>`).join('')}</tbody></table></div>` : '<div class="no-data">لا توجد إشعارات بعد. اضغط فحص الآن. التشغيل الأول يحفظ آخر رقم فقط.</div>';
  }

  async function load() {
    const [s, o] = await Promise.all([call(''), call('/outbox')]);
    const list = document.getElementById('schList');
    list.innerHTML = s.schedules.length ? `<div class="table-responsive"><table class="data-table"><thead><tr><th>الاسم</th><th>الفلتر</th><th>المستلمون</th><th>الوقت</th><th>الصيغة</th><th>مفعّل</th><th>آخر تشغيل</th><th></th></tr></thead><tbody>${s.schedules.map((x) => `<tr>
      <td>${esc(x.name)}</td><td>${esc(x.relative !== 'none' ? REL[x.relative] : '')} ${esc(Object.entries(x.params).filter(([k]) => x.relative === 'none' || (k !== 'from' && k !== 'to')).map(([k, v]) => k + ': ' + String(v).slice(0, 30)).join(' | '))}</td>
      <td>${esc(x.recipients.join(', '))}</td><td>${esc(x.time)}</td><td>${x.format === 'pdf' ? 'PDF' : 'Excel'}</td><td>${x.enabled ? 'نعم' : 'لا'}</td><td>${esc(x.lastRunDate || '-')} ${esc(x.lastStatus || '')}</td>
      <td><button class="btn btn-outline btn-sm" data-e="${esc(x.id)}">تعديل</button> <button class="btn btn-outline btn-sm" data-r="${esc(x.id)}">تشغيل تجريبي</button> <button class="btn btn-outline btn-sm" data-d="${esc(x.id)}">حذف</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="no-data">لا توجد جداول بعد</div>';
    list.querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => form(s.schedules.find((x) => x.id === b.dataset.e))));
    list.querySelectorAll('[data-r]').forEach((b) => (b.onclick = async () => { const r = await call('/run/' + b.dataset.r, { method: 'POST' }); showNotification(`تشغيل تجريبي: ${r.count} فاتورة، لم يُرسل شيء`, 'info'); load(); }));
    list.querySelectorAll('[data-d]').forEach((b) => (b.onclick = async () => { if (confirm('حذف هذا الجدول؟')) { await call('?id=' + encodeURIComponent(b.dataset.d), { method: 'DELETE' }); load(); } }));
    document.getElementById('schOutbox').innerHTML = o.rows.length ? `<div class="table-responsive"><table class="data-table"><thead><tr><th>الوقت</th><th>الموضوع</th><th>المستلمون</th><th>عدد الفواتير</th><th>الحالة</th><th>ملاحظة</th></tr></thead><tbody>${o.rows.map((x) => `<tr><td>${esc(x.createdAt.slice(0, 16).replace('T', ' '))}</td><td>${esc(x.subject)}</td><td>${esc(x.recipients)}</td><td>${x.count}</td><td>${esc(x.status)}</td><td>${esc(x.note)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="no-data">لا يوجد سجل</div>';
  }

  function form(x) {
    x = x || { name: '', params: {}, relative: 'today', recipients: [], format: 'xlsx', time: '08:00', enabled: false };
    document.getElementById('schDlg')?.remove();
    const d = document.createElement('div'); d.id = 'schDlg'; d.className = 'modal'; d.style.display = 'block';
    d.innerHTML = `<div class="modal-content" style="max-width:720px;margin:5vh auto;"><div class="modal-header"><h2>${x.id ? 'تعديل' : 'جدول جديد'}</h2><div class="modal-actions"><span class="close-button" id="schX">&times;</span></div></div>
      <div class="modal-body" style="padding:18px;max-height:78vh;overflow:auto">
      <div class="search-field"><label>الاسم</label><input id="fName" value="${esc(x.name)}"></div>
      <div class="search-grid">${FIELDS.map(([k, l, t]) => `<div class="search-field"><label>${l}</label><input id="f_${k}" type="${t || 'text'}" value="${esc(x.params[k] || '')}"></div>`).join('')}
        <div class="search-field"><label>نوع الفاتورة</label><select id="f_type"><option value="">الكل</option><option value="cash">نقدي</option><option value="postponed">آجل</option></select></div></div>
      <div class="search-field"><label>التاريخ</label><select id="fRel">${Object.entries(REL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      ${window.DCHC_chips.html('fRec', x.recipients, 'الإيميلات (اكتب ثم Enter)', 'name@example.com', '')}
      <div class="search-grid"><div class="search-field"><label>الساعة (توقيت القاهرة)</label><input id="fTime" type="time" value="${esc(x.time)}"></div>
        <div class="search-field"><label>الصيغة</label><select id="fFmt"><option value="xlsx">Excel</option><option value="pdf">PDF</option></select></div></div>
      <label style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" id="fOn" ${x.enabled ? 'checked' : ''}> مفعّل (لن يُرسل شيء طالما الإرسال متوقف)</label>
      <div id="fPrev" style="min-height:22px;margin:6px 0"></div><div id="fErr" style="color:#ef4444;min-height:20px"></div>
      <button class="btn btn-outline" id="fPre">معاينة عدد الفواتير</button> <button class="btn btn-primary" id="fSave">حفظ</button></div></div>`;
    document.body.appendChild(d);
    d.querySelector('#f_type').value = x.params.type || ''; d.querySelector('#fRel').value = x.relative; d.querySelector('#fFmt').value = x.format;
    d.querySelector('#schX').onclick = () => d.remove();
    window.DCHC_chips.wire('fRec');
    const collect = () => {
      const params = {}; [...FIELDS.map((f) => f[0]), 'type'].forEach((k) => { const v = d.querySelector('#f_' + k).value.trim(); if (v) params[k] = v; });
      return { id: x.id, name: d.querySelector('#fName').value, params, relative: d.querySelector('#fRel').value, recipients: window.DCHC_chips.get('fRec'), format: d.querySelector('#fFmt').value, time: d.querySelector('#fTime').value, enabled: d.querySelector('#fOn').checked };
    };
    d.querySelector('#fPre').onclick = async () => {
      const c = collect(); const box = d.querySelector('#fPrev'); box.textContent = '...';
      try { const r = await call('/preview', { method: 'POST', body: { params: c.params, relative: c.relative } }); box.innerHTML = `عدد الفواتير المطابقة الآن: <strong>${r.count}</strong>${r.range ? ' (' + r.range[0] + ' إلى ' + r.range[1] + ')' : ''}`; } catch (e) { box.textContent = e.message; }
    };
    d.querySelector('#fSave').onclick = async () => {
      try { await call('', { method: 'POST', body: collect() }); d.remove(); load(); } catch (e) { d.querySelector('#fErr').textContent = e.message; }
    };
  }
})();
