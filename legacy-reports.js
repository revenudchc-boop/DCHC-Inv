/* Report tabs (daily, monthly, customer, vessel) from server-side groups; PDF and Excel export as in the old site. */
// ============================================
window.showReports = function(type) {
    currentReportType = type;

    document.querySelectorAll('.report-tab').forEach(t => t.classList.remove('active'));
    const _t = (typeof event !== 'undefined' && event && event.target && event.target.classList && event.target.classList.contains('report-tab')) ? event.target : document.querySelector('.report-tab[onclick*="' + type + '"]');
    if (_t) _t.classList.add('active');
    document.getElementById('dataViewContainer').style.display = 'none';
    document.getElementById('reportsContainer').style.display = 'block';
    document.getElementById('pagination').style.display = 'none';
    if (type === 'daily') generateDailyReport();
    else if (type === 'monthly') generateMonthlyReport();
    else if (type === 'customer') generateCustomerReport();
    else generateVesselReport();
};

window.closeReports = function() {
    document.getElementById('reportsContainer').style.display = 'none';
    document.getElementById('dataViewContainer').style.display = 'block';
    document.getElementById('pagination').style.display = 'flex';
};


function __cur(x, m) { const c = m.cur || (m.cur = {}); const e = c[x.currency] || (c[x.currency] = { count: 0, total: 0, taxes: 0 }); e.count += x.count; e.total += x.total; e.taxes += x.taxes; m.count = (m.count || 0) + x.count; }
function __fmt(m, f) { const parts = ['EGP', 'USAD'].filter(k => m.cur && m.cur[k]).map(k => formatNumberWithCommas(f(m.cur[k]).toFixed(2)) + ' ' + (k === 'USAD' ? 'USD' : k)); return parts.length ? parts.join('<br>') : '-'; }
function __tot(map) { const t = {}; map.forEach(m => Object.keys(m.cur || {}).forEach(k => { t[k] = (t[k] || 0) + m.cur[k].total; })); return ['EGP', 'USAD'].filter(k => t[k] != null).map(k => formatNumberWithCommas(t[k].toFixed(2)) + ' ' + (k === 'USAD' ? 'USD' : k)).join(' + ') || '0'; }
function __rank(m) { const e = m.cur || {}; return (e.EGP ? e.EGP.total : 0) + (e.USAD ? e.USAD.total * 48.0215 : 0); } // ordering only, never shown
async function generateDailyReport() {
    const __g = await window.__reportGroups('daily');
    { const __t = document.getElementById('reportTitle'); if (!__t) return; __t.textContent = 'التقارير اليومية'; }
    if (!__g.length) { document.getElementById('reportContent').innerHTML = '<div class="no-data">لا توجد بيانات</div>'; return; }
    const daily = new Map();
    __g.forEach(x => { const f = x.key ? new Date(x.key).toLocaleDateString('ar-EG') : 'غير محدد'; const m = daily.get(f) || {}; __cur(x, m); daily.set(f, m); });
    const sorted = Array.from(daily.entries()).sort((a,b) => new Date(b[0]) - new Date(a[0]));
    const totalAmount = 0;
    let html = `<div class="report-card"><h3><i class="fas fa-calendar-day"></i> إحصائيات يومية</h3>
        <div class="report-stats">${[['عدد الأيام',sorted.length],['إجمالي الفواتير',__g.reduce((a,x)=>a+x.count,0)],['إجمالي المبالغ',__tot(daily)]].map(([l,v])=>`<div class="stat-item"><div class="stat-label">${l}</div><div class="stat-value">${v}</div></div>`).join('')}</div>`;
    html += '<h4>تفاصيل يومية</h4><table class="report-table"><thead><tr><th>التاريخ</th><th>عدد الفواتير</th><th>إجمالي المبالغ</th><th>الضرائب</th><th>المتوسط</th></tr></thead><tbody>';
    sorted.forEach(([date,data]) => html += `<tr><td>${date}</td><td>${data.count}</td><td>${__fmt(data,e=>e.total)}</td><td>${__fmt(data,e=>e.taxes)}</td><td>${__fmt(data,e=>e.total/e.count)}</td></tr>`);
    html += '</tbody></table></div>';
    document.getElementById('reportContent').innerHTML = html;
}

async function generateMonthlyReport() {
    const __g = await window.__reportGroups('monthly');
    { const __t = document.getElementById('reportTitle'); if (!__t) return; __t.textContent = 'التقارير الشهرية'; }
    if (!__g.length) { document.getElementById('reportContent').innerHTML = '<div class="no-data">لا توجد بيانات</div>'; return; }
    const monthly = new Map();
    __g.forEach(x => { const d = x.key ? new Date(x.key + '-01') : new Date(); const m = monthly.get(x.key || '-') || { name: d.toLocaleDateString('ar-EG', { year:'numeric', month:'long' }) }; __cur(x, m); monthly.set(x.key || '-', m); });
    const sorted = Array.from(monthly.entries()).sort((a,b) => b[0].localeCompare(a[0]));
    const totalAmount = 0;
    let html = `<div class="report-card"><h3><i class="fas fa-calendar-alt"></i> إحصائيات شهرية</h3>
        <div class="report-stats">${[['عدد الأشهر',sorted.length],['إجمالي الفواتير',__g.reduce((a,x)=>a+x.count,0)],['إجمالي المبالغ',__tot(monthly)]].map(([l,v])=>`<div class="stat-item"><div class="stat-label">${l}</div><div class="stat-value">${v}</div></div>`).join('')}</div>`;
    html += '<table class="report-table"><thead><tr><th>الشهر</th><th>عدد الفواتير</th><th>إجمالي المبالغ</th><th>الضرائب</th><th>المتوسط</th></tr></thead><tbody>';
    sorted.forEach(([_,data]) => html += `<tr><td>${data.name}</td><td>${data.count}</td><td>${__fmt(data,e=>e.total)}</td><td>${__fmt(data,e=>e.taxes)}</td><td>${__fmt(data,e=>e.total/e.count)}</td></tr>`);
    html += '</tbody></table></div>';
    document.getElementById('reportContent').innerHTML = html;
}

async function generateCustomerReport() {
    const __g = await window.__reportGroups('customer');
    { const __t = document.getElementById('reportTitle'); if (!__t) return; __t.textContent = 'تقارير العملاء'; }
    if (!__g.length) { document.getElementById('reportContent').innerHTML = '<div class="no-data">لا توجد بيانات</div>'; return; }
    const cust = new Map();
    __g.forEach(x => { const k = x.key || 'غير معروف'; const m = cust.get(k) || {}; __cur(x, m); cust.set(k, m); });
    const sorted = Array.from(cust.entries()).sort((a,b) => __rank(b[1]) - __rank(a[1]));
    const totalAmount = 0;
    let html = `<div class="report-card"><h3><i class="fas fa-users"></i> إحصائيات العملاء</h3>
        <div class="report-stats">${[['عدد العملاء',sorted.length],['إجمالي الفواتير',__g.reduce((a,x)=>a+x.count,0)],['أعلى عميل',sorted.length?sorted[0][0].substring(0,20):'لا يوجد'],['إجمالي المبالغ',__tot(cust)]].map(([l,v])=>`<div class="stat-item"><div class="stat-label">${l}</div><div class="stat-value">${v}</div></div>`).join('')}</div>`;
    html += '<table class="report-table"><thead><tr><th>العميل</th><th>عدد الفواتير</th><th>إجمالي المبالغ</th><th>الضرائب</th><th>المتوسط</th></tr></thead><tbody>';
    sorted.forEach(([customer,data]) => html += `<tr><td>${customer.substring(0,30)}</td><td>${data.count}</td><td>${__fmt(data,e=>e.total)}</td><td>${__fmt(data,e=>e.taxes)}</td><td>${__fmt(data,e=>e.total/e.count)}</td></tr>`);
    html += '</tbody></table></div>';
    document.getElementById('reportContent').innerHTML = html;
}

async function generateVesselReport() {
    const __g = await window.__reportGroups('vessel');
    { const __t = document.getElementById('reportTitle'); if (!__t) return; __t.textContent = 'تقارير السفن'; }
    if (!__g.length) { document.getElementById('reportContent').innerHTML = '<div class="no-data">لا توجد بيانات</div>'; return; }
    const vessel = new Map();
    __g.forEach(x => { const k = x.key || 'غير معروف'; const m = vessel.get(k) || {}; __cur(x, m); vessel.set(k, m); });
    const sorted = Array.from(vessel.entries()).sort((a,b) => __rank(b[1]) - __rank(a[1]));
    const totalAmount = 0;
    let html = `<div class="report-card"><h3><i class="fas fa-ship"></i> إحصائيات السفن</h3>
        <div class="report-stats">${[['عدد السفن',sorted.length],['إجمالي الفواتير',__g.reduce((a,x)=>a+x.count,0)],['أكثر سفينة',sorted.length?sorted[0][0]:'لا يوجد'],['إجمالي المبالغ',__tot(vessel)]].map(([l,v])=>`<div class="stat-item"><div class="stat-label">${l}</div><div class="stat-value">${v}</div></div>`).join('')}</div>`;
    html += '<table class="report-table"><thead><tr><th>السفينة</th><th>عدد الفواتير</th><th>إجمالي المبالغ</th><th>الضرائب</th><th>المتوسط</th></tr></thead><tbody>';
    sorted.forEach(([vessel,data]) => html += `<tr><td>${vessel}</td><td>${data.count}</td><td>${__fmt(data,e=>e.total)}</td><td>${__fmt(data,e=>e.taxes)}</td><td>${__fmt(data,e=>e.total/e.count)}</td></tr>`);
    html += '</tbody></table></div>';
    document.getElementById('reportContent').innerHTML = html;
}

// ============================================
// دوال تصدير التقارير
// ============================================
window.exportReportPDF = function() {
    const content = document.getElementById('reportContent');
    if (!content?.innerHTML.trim()) return alert('لا يوجد تقرير');
    const loading = document.body.appendChild(document.createElement('div'));
    Object.assign(loading.style, { position:'fixed', top:'50%', left:'50%', transform:'translate(-50%,-50%)', background:'#4361ee', color:'white', padding:'15px 30px', borderRadius:'8px', zIndex:10000 });
    loading.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري إنشاء PDF...';
    html2canvas(content, { scale:2 }).then(canvas => {
        loading.remove();
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({ orientation:'portrait', unit:'mm', format:'a4' });
        pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, pdf.internal.pageSize.getWidth(), (canvas.height * pdf.internal.pageSize.getWidth()) / canvas.width);
        pdf.save(`تقرير_${document.getElementById('reportTitle').textContent.replace(/\s/g,'_')}_${new Date().toLocaleDateString('ar-EG')}.pdf`);
    }).catch(() => { loading.remove(); alert('حدث خطأ'); });
};

window.exportReportExcel = function() {
    const content = document.getElementById('reportContent');
    if (!content) return alert('لا يوجد تقرير');
    const tables = content.querySelectorAll('table');
    if (!tables.length) return alert('لا توجد جداول');
    const html = `<html><head><meta charset="UTF-8"><title>تقرير - ${document.getElementById('reportTitle').textContent}</title><style>body{font-family:"Segoe UI",sans-serif;direction:rtl}table{border-collapse:collapse;width:100%}th{background:#4361ee;color:white;padding:10px}td{border:1px solid #ddd;padding:8px}</style></head><body><h2>${document.getElementById('reportTitle').textContent}</h2>${content.innerHTML}</body></html>`;
    const blob = new Blob([html], { type:'application/vnd.ms-excel' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `تقرير_${document.getElementById('reportTitle').textContent.replace(/\s/g,'_')}_${new Date().toLocaleDateString('ar-EG')}.xlsx`;
    link.click();
};


window.__reportGroups = async function (kind) {
  const p = listParams(); delete p.page; delete p.perPage; delete p.sort; delete p.dir; p.agg = kind;
  Object.keys(p).forEach((k) => (p[k] === '' || p[k] == null) && delete p[k]);
  const r = await DCHC.api.call('/api/invoices?' + new URLSearchParams(p).toString());
  return r.groups || [];
};
