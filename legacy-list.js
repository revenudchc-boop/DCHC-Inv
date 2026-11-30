/* Ported from the old DCHC-Inv script.js: list rendering, selection, bulk exports, container-list dialog. */
function formatContainerCountLabel(uniqueCount, periodsCount) {
    return periodsCount > uniqueCount ? `${uniqueCount} (${periodsCount} فترات)` : String(uniqueCount);
}

// ============================================
// [تعديل] البحث بقائمة حاويات (مئات/آلاف الأرقام)
// ============================================
const containerListState = { set: null, label: '', missing: [] };

// تقسيم نص إلى أرقام حاويات فريدة (مسافة / سطر / فاصلة / فاصلة منقوطة / |) بحروف كبيرة
function parseContainerTokens(text) {
    if (!text) return [];
    const out = new Set();
    const parts = String(text).split(/[\s,;،|]+/);
    for (let i = 0; i < parts.length; i++) {
        const t = parts[i].replace(/^["'`]+|["'`]+$/g, '').toUpperCase();
        if (t.length >= 4) out.add(t);
    }
    return Array.from(out);
}

// هل في الفاتورة أي حاوية من القائمة؟ (تطابق تام)
function matchContainerList(inv, list) {
    const cs = inv.containers;
    if (!cs) return false;
    for (let i = 0; i < cs.length; i++) {
        const c = cs[i];
        if (list.has(c)) return true;
        if (typeof c === 'string' && /[a-z]/.test(c) && list.has(c.toUpperCase())) return true;
    }
    return false;
}

// الحاويات من القائمة التي ظهرت في نتائج البحث
function collectFoundContainers(results, list) {
    const found = new Set();
    for (let r = 0; r < results.length; r++) {
        const cs = results[r].containers;
        if (!cs) continue;
        for (let i = 0; i < cs.length; i++) {
            const c = typeof cs[i] === 'string' ? cs[i].toUpperCase() : cs[i];
            if (list.has(c)) found.add(c);
        }
    }
    return found;
}

function clearContainerList() {
    containerListState.set = null;
    containerListState.label = '';
    containerListState.missing = [];
}
window.clearContainerList = clearContainerList;

// إذا عدّل المستخدم الحقل يدوياً تُلغى القائمة
document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'searchContainer' && containerListState.set && e.target.value !== containerListState.label) {
        clearContainerList();
    }
});

function _copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy') ? resolve() : reject(new Error('copy failed')); }
        catch (err) { reject(err); }
        finally { document.body.removeChild(ta); }
    });
}

window.openContainerListDialog = function () {
    if (document.getElementById('containerListOverlay')) return;
    const overlay = document.createElement('div');
    overlay.id = 'containerListOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:10050;display:flex;align-items:center;justify-content:center;background:var(--modal-overlay,rgba(0,0,0,.55));padding:12px;';
    const box = document.createElement('div');
    box.style.cssText = 'width:min(580px,94vw);max-height:92vh;overflow:auto;background:var(--bg-card,#fff);color:var(--text,#111);border:1px solid var(--border,#ddd);border-radius:16px;padding:18px;direction:rtl;font-family:inherit;box-shadow:0 10px 40px rgba(0,0,0,.35);';

    const title = document.createElement('h3');
    title.textContent = '📋 البحث بقائمة حاويات';
    title.style.cssText = 'margin:0 0 6px 0;font-size:18px;';
    const hint = document.createElement('p');
    hint.textContent = 'الصق الأرقام (سطر لكل حاوية، أو مفصولة بمسافة أو فاصلة). يُطابَق الرقم كاملاً بدون حساسية لحجم الحروف.';
    hint.style.cssText = 'margin:0 0 10px 0;font-size:13px;color:var(--text-muted,#666);line-height:1.6;';

    const ta = document.createElement('textarea');
    ta.rows = 10;
    ta.style.cssText = 'width:100%;box-sizing:border-box;direction:ltr;text-align:left;font-family:monospace;font-size:13px;padding:10px;border-radius:10px;border:1px solid var(--border,#ccc);background:var(--input-bg,#fff);color:var(--text,#111);resize:vertical;';
    ta.placeholder = 'MSCU1234567\nCMAU7654321\n...';
    if (containerListState.set) ta.value = Array.from(containerListState.set).join('\n');

    const counter = document.createElement('div');
    counter.style.cssText = 'margin:8px 0;font-size:13px;color:var(--text-muted,#666);';
    const updateCount = () => { counter.textContent = `عدد الحاويات الفريدة: ${formatNumberWithCommas(parseContainerTokens(ta.value).length)}`; };
    ta.addEventListener('input', updateCount);
    updateCount();

    const fileRow = document.createElement('div');
    fileRow.style.cssText = 'margin:0 0 12px 0;font-size:13px;';
    const fileLabel = document.createElement('span');
    fileLabel.textContent = 'أو استيراد من ملف (txt / csv): ';
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.txt,.csv,text/plain,text/csv';
    fileInput.addEventListener('change', async () => {
        const f = fileInput.files && fileInput.files[0];
        if (!f) return;
        try {
            const text = await f.text();
            ta.value = (ta.value ? ta.value + '\n' : '') + text;
            updateCount();
        } catch (err) { showNotification('تعذر قراءة الملف', 'error'); }
    });
    fileRow.appendChild(fileLabel);
    fileRow.appendChild(fileInput);

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;';
    const mkBtn = (text, primary) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.style.cssText = 'padding:9px 16px;border-radius:10px;border:1px solid var(--border,#ccc);cursor:pointer;font-family:inherit;font-size:14px;' +
            (primary ? 'background:var(--primary,#6366f1);color:#fff;border-color:var(--primary,#6366f1);' : 'background:transparent;color:var(--text,#111);');
        return b;
    };
    const close = () => { document.removeEventListener('keydown', onKey); overlay.remove(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);

    const applyBtn = mkBtn('تطبيق والبحث', true);
    applyBtn.addEventListener('click', () => {
        const tokens = parseContainerTokens(ta.value);
        if (tokens.length === 0) { showNotification('لا توجد أرقام حاويات صالحة', 'warning'); return; }
        containerListState.set = new Set(tokens);
        containerListState.label = `📋 قائمة: ${tokens.length} حاوية`;
        const input = document.getElementById('searchContainer');
        if (input) input.value = containerListState.label;
        close();
        if (typeof window.applyAdvancedSearch === 'function') window.applyAdvancedSearch();
    });
    const clearBtn = mkBtn('مسح القائمة', false);
    clearBtn.addEventListener('click', () => {
        clearContainerList();
        const input = document.getElementById('searchContainer');
        if (input) input.value = '';
        ta.value = '';
        updateCount();
    });
    const cancelBtn = mkBtn('إغلاق', false);
    cancelBtn.addEventListener('click', close);
    row.appendChild(applyBtn);
    row.appendChild(clearBtn);

    if (containerListState.missing && containerListState.missing.length > 0) {
        const missBtn = mkBtn(`نسخ غير الموجودة (${formatNumberWithCommas(containerListState.missing.length)})`, false);
        missBtn.addEventListener('click', () => {
            _copyText(containerListState.missing.join('\n'))
                .then(() => showNotification('تم نسخ الحاويات غير الموجودة', 'success'))
                .catch(() => showNotification('تعذر النسخ', 'error'));
        });
        row.appendChild(missBtn);
    }
    row.appendChild(cancelBtn);

    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    box.appendChild(title);
    box.appendChild(hint);
    box.appendChild(ta);
    box.appendChild(counter);
    box.appendChild(fileRow);
    box.appendChild(row);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    ta.focus();
};

let expandedContainers = new Set();
let db = null;
let autoSaveEnabled = true;
// أضف هذه الأسطر مع باقي المتغيرات العامة
let currentCreditData = null; // تخزين بيانات إشعار الخصم الحالي
// أضف هذا السطر مع المتغيرات العامة (قبل تعريف creditData)
let currentCreditSerial = null;
// بيانات إشعارات الخصم
let filteredCreditData = [];
let currentCreditPage = 1;
let itemsPerPageCredit = 25;
let currentCreditSortField = 'date';
let currentCreditSortOrder = 'desc';
let viewModeCredit = 'cards';
let selectedCreditNotes = new Set();
// متغير لتخزين الفواتير التي تمت معاينتها
const NEWS_VISIBLE_KEY = 'newsBarVisible';
// ============================================
// ذاكرة تخزين مؤقت للملفات المحملة
// ============================================
let loadedFilesCache = new Map(); // تخزين بيانات كل ملف تم تحميله
let allLoadedInvoices = []; // تخزين جميع الفواتير من جميع الملفات
let lastSearchDateRange = { from: null, to: null }; // تتبع نطاق التاريخ المطلوب

// ============================================
// إعدادات التحديث التلقائي (Auto Refresh)
// ============================================
let autoRefreshEnabled = false;      // هل التحديث التلقائي مفعل؟
let autoRefreshInterval = 5;         // الفاصل الزمني بالدقائق (الافتراضي 5 دقائق)
let autoRefreshTimer = null;         // معرف المؤقت

// نظام المستخدمين
let currentEditingUserId = null;

// إعدادات Google Drive
let driveConfig = {
  
};

// متغيرات التقارير
let currentReportType = 'daily';

// متغير لتخزين قائمة الملفات من Drive
window.driveFilesList = [];

// متغير لتخزين الفواتير المحددة

// ============================================
// إعدادات Web App للمزامنة
// ============================================
const SYNC_WEB_APP_URL = '';
// إعدادات التخزين السحابي لحالة المعاينة (Google Apps Script)
const VIEWED_CLOUD_URL = '';
// إعدادات نظام السدادات (Google Apps Script)
const PAYMENTS_API_URL = '';

// ============================================
// 
// ============================================
const SECRET_KEY = '';

// رابط Apps Script مع المفتاح المشفر
const USERS_SCRIPT_URL = '';

// ============================================
//
// ============================================


// رابط Google Apps Script مع المفتاح المشفر
const CREDIT_SCRIPT_URL = '';

// متغيرات نظام السدادات

function renderCardsView(data) {
    let html = '<div class="cards-container">';
    data.forEach(inv => {
        const idx = invoicesData.indexOf(inv);
        if (idx === -1) {
            console.warn('فاتورة غير موجودة في invoicesData:', inv);
            return;
        }
        const voyageDate = inv['flex-date-02'] ? new Date(inv['flex-date-02']).toLocaleDateString('ar-EG') : 'غير محدد';
        const finalNum = inv['final-number'] || '';
        const invoiceTypeDisplay = finalNum.startsWith('P') || finalNum.startsWith('p') ? 'أجل' : 'نقدي';
        const currency = inv['currency'] || 'EGP';
        const exRate = parseFloat(inv['flex-string-06']) || 48.0215;
        const totalOriginal = inv['total-total'] || 0;
        let displayAmount, displayCurrency;
        if (currency === 'USAD') {
            displayAmount = (totalOriginal / exRate).toFixed(2);
            displayCurrency = 'USAD';
        } else {
            displayAmount = totalOriginal.toFixed(2);
            displayCurrency = 'EGP';
        }
        const formattedDisplayAmount = formatNumberWithCommas(displayAmount);
        html += `
            <div class="invoice-card" onclick="window.showInvoiceDetails(${idx})" style="cursor: pointer;">
                <div class="card-header">
                    <h3>${inv['final-number'] || '-'} <span style="font-size:0.7em; background:rgba(255,255,255,0.2); padding:2px 6px; border-radius:4px;">${currency}</span></h3>
                    <span class="card-badge">${invoiceTypeDisplay}</span>
                </div>
                <div class="card-body">
                    <div class="card-row"><span class="card-label">العميل:</span><span class="card-value">${(inv['payee-customer-id'] || '-').substring(0, 25)}</span></div>
                    <div class="vessel-info">
                        <div class="vessel-info-row"><span>السفينة:</span><span><strong>${inv['key-word1'] || '-'}</strong></span></div>
                        <div class="vessel-info-row"><span>البوليصة:</span><span>${inv['key-word2'] || '-'}</span></div>
                        <div class="vessel-info-row"><span>تاريخ الرحله:</span><span class="voyage-date">${voyageDate}</span></div>
                    </div>
                    <div class="card-row"><span class="card-label">المسودة:</span><span class="card-value">${inv['draft-number'] || '-'}</span></div>
                    <div class="card-row"><span class="card-label">العملة:</span><span class="card-value">${currency}</span></div>
                    <div class="card-row"><span class="card-label">سعر الصرف:</span><span class="card-value">${exRate.toFixed(4)}</span></div>
                </div>
                <div class="card-footer">
                    <span>الإجمالي:</span>
                    <span class="card-total">${formattedDisplayAmount} ${displayCurrency}</span>
                </div>
            </div>`;
    });
    html += '</div>';
    document.getElementById('dataViewContainer').innerHTML = html;
}

window.handleRowClick = function(index, event) {
    console.log('handleRowClick called with index:', index);
    if (event.target.type === 'checkbox') return;
    window.showInvoiceDetails(index);
};

window.updateSelectedInvoices = function(index, isSelected) {
    if (isSelected) selectedInvoices.add(index);
    else selectedInvoices.delete(index);
    updateSelectedCount();
    updateSelectAllCheckbox();
    const row = document.querySelector(`tr:has(.invoice-checkbox[data-index="${index}"])`);
    if (row) row.classList.toggle('selected-row', isSelected);
};

window.selectAllInvoices = function() {
    document.querySelectorAll('.invoice-checkbox').forEach(cb => {
        cb.checked = true;
        const index = parseInt(cb.dataset.index);
        selectedInvoices.add(index);
        const row = document.querySelector(`tr:has(.invoice-checkbox[data-index="${index}"])`);
        if (row) row.classList.add('selected-row');
    });
    updateSelectedCount();
    const selectAll = document.getElementById('selectAllCheckbox');
    if (selectAll) selectAll.checked = true;
};

window.deselectAllInvoices = function() {
    document.querySelectorAll('.invoice-checkbox').forEach(cb => {
        cb.checked = false;
        const index = parseInt(cb.dataset.index);
        selectedInvoices.delete(index);
        const row = document.querySelector(`tr:has(.invoice-checkbox[data-index="${index}"])`);
        if (row) row.classList.remove('selected-row');
    });
    updateSelectedCount();
    const selectAll = document.getElementById('selectAllCheckbox');
    if (selectAll) selectAll.checked = false;
};

window.toggleAllCheckboxes = function(selectAllCheckbox) {
    document.querySelectorAll('.invoice-checkbox').forEach(cb => {
        cb.checked = selectAllCheckbox.checked;
        const index = parseInt(cb.dataset.index);
        if (selectAllCheckbox.checked) selectedInvoices.add(index);
        else selectedInvoices.delete(index);
        const row = document.querySelector(`tr:has(.invoice-checkbox[data-index="${index}"])`);
        if (row) row.classList.toggle('selected-row', selectAllCheckbox.checked);
    });
    updateSelectedCount();
};

function updateSelectedCount() {
    const count = selectedInvoices.size;
    const countSpan = document.getElementById('selectedCount');
    const pdfBtn = document.getElementById('exportSelectedBtn');
    const excelBtn = document.getElementById('exportSelectedExcelBtn');
    const containersBtn = document.getElementById('exportContainersBtn');
    if (countSpan) countSpan.textContent = count;
    if (pdfBtn) pdfBtn.disabled = count === 0;
    if (excelBtn) excelBtn.disabled = count === 0;
    if (containersBtn) containersBtn.disabled = count === 0;
}

function updateSelectAllCheckbox() {
    const checkboxes = document.querySelectorAll('.invoice-checkbox');
    const selectAll = document.getElementById('selectAllCheckbox');
    if (!selectAll || !checkboxes.length) return;
    const allChecked = Array.from(checkboxes).every(cb => cb.checked);
    selectAll.checked = allChecked;
    selectAll.indeterminate = !allChecked && Array.from(checkboxes).some(cb => cb.checked);
}

function clearSelectedInvoices() {
    selectedInvoices.clear();
    updateSelectedCount();
}

// ============================================
// دوال تجميع المصاريف
// ============================================

// ============================================
// [تعديل] سطر لكل (حاوية + فترة): يحافظ على الارتباط الصحيح بين الحاوية وتواريخها ومبلغها
// (كانت قائمة الحاويات تُلغى تكراراتها بينما قائمة التواريخ لا، فتنزاح التواريخ عن حاوياتها)
// ============================================
window.exportSelectedContainers = async function() {
    if (selectedInvoices.size === 0) {
        showNotification('لم يتم تحديد أي فواتير', 'warning');
        return;
    }
    
    const selectedIndices = Array.from(selectedInvoices).sort((a, b) => a - b);
    showProgress(`جاري تجهيز بيانات الحاويات من ${selectedIndices.length} فاتورة...`, 30);
    
    try {
        let allContainers = [];
        let containerCounter = 0;
        
        selectedIndices.forEach(index => {
            const inv = invoicesData[index];
            const finalNum = inv['final-number'] || '';
            const isPostponed = finalNum.startsWith('P') || finalNum.startsWith('p');
            const currency = inv['currency'] || 'EGP';
            const exRate = parseFloat(inv['flex-string-06']) || 48.0215;
            
            // ✅ استخدام الفواتير الأصلية مباشرة (بدون تجميع)
            // كل charge في XML يمثل حاوية واحدة بأيامها الفعلية
            inv.charges.forEach(charge => {
                if (!charge.containerNumbers || charge.containerNumbers.length === 0) return;
                
                const numContainersInCharge = charge.containerNumbers.length;
                
                // ✅ حساب المبلغ لكل حاوية من charge.amount الأصلي
                let amountInDisplayCurrency;
                if (isPostponed && currency === 'USAD') {
                    // charge.amount في XML بالجنيه، نحول للدولار
                    amountInDisplayCurrency = charge.amount / exRate;
                } else {
                    amountInDisplayCurrency = charge.amount;
                }
                
                // إذا كان نفس الـ charge يحتوي على أكثر من حاوية، نقسم بالتساوي
                const amountPerContainer = amountInDisplayCurrency / numContainersInCharge;
                
                const displayCurrency = (isPostponed && currency === 'USAD') ? 'USAD' : 'EGP';
                
                // ✅ تحديد عدد المنازل العشرية حسب العملة
                const decimals = (displayCurrency === 'EGP') ? 4 : 2;
                
                charge.containerNumbers.forEach((container) => {
                    allContainers.push({
                        'رقم': ++containerCounter,
                        'رقم الفاتورة': inv['final-number'] || '-',
                        'رقم المسودة': inv['draft-number'] || '-',
                        'العميل': inv['payee-customer-id'] || '-',
                        'السفينة': inv['key-word1'] || '-',
                        'البوليصة': inv['key-word2'] || '-',
                        'الوصف': charge.description || '-',
                        'نوع المصروف': charge['event-type-id'] || '-',
                        'رقم الحاوية': container,
                        'التاريخ من': (charge['event-performed-from'] || '-').split('T')[0],
                        'التاريخ إلى': (charge['event-performed-to'] || '-').split('T')[0],
                        'عدد الأيام': charge['storage-days'] || 1,
                        'سعر الوحدة': (charge['rate-billed'] || 0).toFixed(decimals),
                        'المبلغ': amountPerContainer.toFixed(decimals),
                        'العملة': displayCurrency
                    });
                });
            });
        });
        
        if (allContainers.length === 0) {
            showNotification('لا توجد حاويات في الفواتير المحددة', 'info');
            hideProgress();
            return;
        }
        
        showProgress('جاري إنشاء ملف Excel...', 70);
        
        // إنشاء بيانات Excel
        const excelData = [
            ['تقرير تفاصيل الحاويات'],
            ['تاريخ التقرير: ' + new Date().toLocaleDateString('ar-EG')],
            ['عدد الفواتير: ' + selectedIndices.length],
            ['عدد الحاويات: ' + allContainers.length],
            [],
            ['م', 'رقم الفاتورة', 'رقم المسودة', 'العميل', 'السفينة', 'البوليصة', 'الوصف', 'نوع المصروف', 'رقم الحاوية', 'التاريخ من', 'التاريخ إلى', 'عدد الأيام', 'سعر الوحدة', 'المبلغ', 'العملة']
        ];
        
        allContainers.forEach(c => {
            excelData.push([
                c['رقم'].toString(),
                c['رقم الفاتورة'],
                c['رقم المسودة'],
                c['العميل'],
                c['السفينة'],
                c['البوليصة'],
                c['الوصف'],
                c['نوع المصروف'],
                c['رقم الحاوية'],
                c['التاريخ من'],
                c['التاريخ إلى'],
                c['عدد الأيام'].toString(),
                c['سعر الوحدة'],
                c['المبلغ'],
                c['العملة']
            ]);
        });
        
        // إضافة ملخص
        excelData.push([]);
        excelData.push(['ملخص']);
        excelData.push(['إجمالي عدد الحاويات:', allContainers.length]);
        
        // ✅ حساب إجمالي المبالغ مع تحديد عدد المنازل حسب العملة
        const totalAmount = allContainers.reduce((sum, c) => sum + parseFloat(c['المبلغ']), 0);
        const firstCurrency = allContainers[0]?.['العملة'] || 'EGP';
        const totalDecimals = (firstCurrency === 'EGP') ? 4 : 2;
        excelData.push(['إجمالي المبالغ:', totalAmount.toFixed(totalDecimals)]);
        
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(excelData);
        
        // ضبط عرض الأعمدة
        ws['!cols'] = [
            { wch: 5 },   // م
            { wch: 15 },  // رقم الفاتورة
            { wch: 15 },  // رقم المسودة
            { wch: 25 },  // العميل
            { wch: 20 },  // السفينة
            { wch: 15 },  // البوليصة
            { wch: 30 },  // الوصف
            { wch: 15 },  // نوع المصروف
            { wch: 20 },  // رقم الحاوية
            { wch: 15 },  // التاريخ من
            { wch: 15 },  // التاريخ إلى
            { wch: 10 },  // عدد الأيام
            { wch: 15 },  // سعر الوحدة
            { wch: 15 },  // المبلغ
            { wch: 8 }    // العملة
        ];
        
        XLSX.utils.book_append_sheet(wb, ws, 'تفاصيل الحاويات');
        
        // اسم الملف
        let fileName;
        if (selectedIndices.length === 1) {
            fileName = `حاويات-${invoicesData[selectedIndices[0]]['final-number'] || 'فاتورة'}.xlsx`;
        } else {
            const firstNum = invoicesData[selectedIndices[0]]['final-number'] || 'بدون';
            const lastNum = invoicesData[selectedIndices[selectedIndices.length - 1]]['final-number'] || 'بدون';
            fileName = `حاويات-${firstNum}-إلى-${lastNum}.xlsx`;
        }
        
        XLSX.writeFile(wb, fileName);
        showNotification(`تم تصدير ${allContainers.length} حاوية بنجاح`, 'success');
        
    } catch (error) {
        console.error('خطأ في تصدير الحاويات:', error);
        showNotification('حدث خطأ في التصدير: ' + error.message, 'error');
    } finally {
        setTimeout(hideProgress, 1500);
    }
};

// ============================================
// دوال تصدير تفاصيل الحاويات (للفاتورة الواحدة)
// ============================================
window.exportSelectedInvoicesExcel = async function() {
    if (selectedInvoices.size === 0) {
        showNotification('لم يتم تحديد أي فواتير', 'warning');
        return;
    }
    
    const selectedIndices = Array.from(selectedInvoices).sort((a, b) => a - b);
    showProgress(`جاري تجهيز ${selectedIndices.length} فاتورة...`, 30);
    
    try {
        const excelData = [
            ['تقرير الفواتير المحددة'],
            ['تاريخ التقرير: ' + new Date().toLocaleDateString('ar-EG')],
            ['عدد الفواتير: ' + selectedIndices.length],
            [],
            ['Draft Nbr', 'Final Nbr', 'Finalized Date', 'Payee', 'Invoice Type', 'Currency', 'Total Charges', 'Taxes', 'Martyr (5 EGP)', 'Key Word 1', 'Key Word 2']
        ];
        
        selectedIndices.forEach(index => {
            const inv = invoicesData[index];
            const finalNum = inv['final-number'] || '';
            const isPostponed = finalNum.startsWith('P') || finalNum.startsWith('p');
            const currency = inv['currency'] || 'EGP';
            const applyMartyr = !(isPostponed && currency === 'USAD');
            
            excelData.push([
                inv['draft-number'] || '',
                inv['final-number'] || '',
                inv['finalized-date'] ? new Date(inv['finalized-date']).toLocaleDateString('ar-EG') : '',
                inv['payee-customer-id'] || '',
                inv['invoice-type-id'] || '',
                inv['currency'] || 'EGP',
                (inv['total-charges'] || 0).toFixed(2),
                (inv['total-taxes'] || 0).toFixed(2),
                applyMartyr ? '5.00' : '0.00',
                inv['key-word1'] || '',
                inv['key-word2'] || ''
            ]);
        });
        
        excelData.push([]);
        excelData.push(['ملخص']);
        excelData.push(['إجمالي الفواتير:', selectedIndices.length]);
        
        const totalCharges = selectedIndices.reduce((sum, idx) => sum + (invoicesData[idx]['total-charges'] || 0), 0);
        const totalTaxes = selectedIndices.reduce((sum, idx) => sum + (invoicesData[idx]['total-taxes'] || 0), 0);
        const totalMartyr = selectedIndices.reduce((sum, idx) => {
            const inv = invoicesData[idx];
            const finalNum = inv['final-number'] || '';
            const isPostponed = finalNum.startsWith('P') || finalNum.startsWith('p');
            const currency = inv['currency'] || 'EGP';
            return sum + (!(isPostponed && currency === 'USAD') ? 5 : 0);
        }, 0);
        
        excelData.push(['إجمالي المصاريف:', totalCharges.toFixed(2)]);
        excelData.push(['إجمالي الضرائب:', totalTaxes.toFixed(2)]);
        excelData.push(['إجمالي طابع الشهيد:', totalMartyr.toFixed(2)]);
        excelData.push(['الإجمالي النهائي:', (totalCharges + totalTaxes + totalMartyr).toFixed(2)]);
        
        showProgress('جاري إنشاء ملف Excel...', 70);
        
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(excelData);
        ws['!cols'] = [{ wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 30 }, { wch: 20 }, { wch: 10 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 20 }, { wch: 20 }];
        XLSX.utils.book_append_sheet(wb, ws, 'الفواتير المحددة');
        
        let fileName = selectedIndices.length === 1
            ? `فاتورة-${invoicesData[selectedIndices[0]]['final-number'] || 'غير معروف'}.xlsx`
            : `فواتير-${invoicesData[selectedIndices[0]]['final-number'] || 'بدون'}-إلى-${invoicesData[selectedIndices[selectedIndices.length - 1]]['final-number'] || 'بدون'}.xlsx`;
        
        XLSX.writeFile(wb, fileName);
        showNotification(`تم تصدير ${selectedIndices.length} فاتورة بنجاح`, 'success');
    } catch (error) {
        showNotification('حدث خطأ في التصدير: ' + error.message, 'error');
    } finally { setTimeout(hideProgress, 1500); }
};

// ============================================
// دوال تصدير PDF للفواتير المحددة
// ============================================
window.exportSelectedInvoices = async function() {
    if (selectedInvoices.size === 0) {
        showNotification('لم يتم تحديد أي فواتير', 'warning');
        return;
    }
    
    const selectedIndices = Array.from(selectedInvoices).sort((a, b) => a - b);
    
    if (selectedIndices.length === 1) {
        const index = selectedIndices[0];
        if (index >= 0 && index < invoicesData.length) {
            selectedInvoiceIndex = index;
            showInvoiceDetails(index);
            setTimeout(() => exportSingleInvoice(), 500);
        }
    } else {
        await exportMultipleInvoices(selectedIndices);
    }
};

window.toggleInvoiceViewed = async function(key, isChecked, finalNumber, draftNumber) {
    console.log('🔄 تغيير حالة المعاينة:', key, isChecked ? 'محدد' : 'غير محدد');
    
    if (isChecked) {
        if (!viewedInvoices.has(key)) {
            viewedInvoices.add(key);
        }
    } else {
        viewedInvoices.delete(key);
    }
    
    // حفظ محلياً
    saveViewedInvoices();
    
    // حفظ على Drive
    await saveViewedToDrive();
    
    // تحديث واجهة المستخدم (اختياري)
    const row = document.querySelector(`tr[data-key="${key}"]`);
    if (row) {
        const checkbox = row.querySelector('.viewed-checkbox');
        if (checkbox) checkbox.checked = isChecked;
    }
    
    console.log('✅ تم حفظ الحالة، عدد الفواتير المعاينة:', viewedInvoices.size);
};


// حفظ حالة المعاينة محلياً
function saveViewedInvoices() {
    try {
        const viewedArray = [...viewedInvoices];
        localStorage.setItem('viewedInvoices', JSON.stringify(viewedArray));
        console.log('💾 تم حفظ محلياً:', viewedArray.length, 'فاتورة');
    } catch (error) {
        console.error('❌ خطأ في الحفظ المحلي:', error);
    }
}

// تحميل حالة المعاينة من localStorage
function loadViewedInvoices() {
    try {
        const saved = localStorage.getItem('viewedInvoices');
        if (saved) {
            const viewedArray = JSON.parse(saved);
            viewedInvoices = new Set(viewedArray);
            console.log('📂 تم تحميل محلياً:', viewedInvoices.size, 'فاتورة');
        }
    } catch (error) {
        console.error('❌ خطأ في تحميل الحالة المحلية:', error);
    }
}

// ============================================
// تحميل حالة المعاينة من localStorage
// ============================================
function loadViewedInvoices() {
    const saved = localStorage.getItem('viewedInvoices');
    if (saved) {
        try {
            const viewedArray = JSON.parse(saved);
            viewedInvoices = new Set(viewedArray);
            console.log('📂 تم تحميل محلياً:', viewedInvoices.size, 'فاتورة');
        } catch(e) {
            console.error('خطأ في تحميل الحالة المحلية:', e);
        }
    }
}

// ============================================
// دوال نظام السدادات
// ============================================

// تحميل السدادات من السحابة
