/* Credit notes screen, ported from the old site's script.js (list, cards, table, details, exports, print, search). */
function filterCreditData() {
    console.log('=== filterCreditData ===');
    if (!creditData.length) {
        filteredCreditData = [];
        renderCreditData();
        return;
    }
    
    // تطبيق تصفية حسب صلاحيات المستخدم
    let temp = filterCreditByUser(creditData);
    
    // تطبيق أي تصفية إضافية من البحث (إذا كانت هناك معايير بحث مخزنة)
    // سنقوم بتطبيقها داخل applyCreditSearch، لذا نكتفي بالتصفية الأساسية هنا
    filteredCreditData = temp;
    console.log('filteredCreditData.length بعد التصفية:', filteredCreditData.length);
    renderCreditData();
}

function renderCreditData() {
    console.log('=== renderCreditData ===');
    console.log('filteredCreditData.length:', filteredCreditData.length);
    if (filteredCreditData.length === 0) {
        document.getElementById('dataViewContainer').innerHTML = '<div class="no-data"><i class="fas fa-inbox fa-3x"></i><p>لا توجد إشعارات خصم</p></div>';
        updateCreditSummary();
        document.getElementById('pagination').innerHTML = '';
        return;
    }

    const sorted = sortCreditData(filteredCreditData, currentCreditSortField, currentCreditSortOrder);
    const totalPages = itemsPerPageCredit === Infinity ? 1 : Math.ceil(sorted.length / itemsPerPageCredit);
    const start = itemsPerPageCredit === Infinity ? 0 : (currentCreditPage - 1) * itemsPerPageCredit;
    const end = itemsPerPageCredit === Infinity ? sorted.length : Math.min(start + itemsPerPageCredit, sorted.length);
    const pageData = sorted.slice(start, end);

    console.log('عرض', pageData.length, 'إشعار من أصل', filteredCreditData.length);
    if (viewModeCredit === 'table') renderCreditTableView(pageData);
    else renderCreditCardsView(pageData);

    updateCreditSummary();
    renderCreditPagination(totalPages);
}

function sortCreditData(data, field, order) {
    return [...data].sort((a, b) => {
        let va = a[field] || '';
        let vb = b[field] || '';
        
        // إذا كان الحقل رقميًا
        if (typeof va === 'number' && typeof vb === 'number') {
            return order === 'asc' ? va - vb : vb - va;
        }
        
        // تحويل إلى نص للمقارنة النصية
        va = String(va).toLowerCase();
        vb = String(vb).toLowerCase();
        return order === 'asc' 
            ? va.localeCompare(vb, 'ar') 
            : vb.localeCompare(va, 'ar');
    });
}

function updateCreditSummary() {
    const count = filteredCreditData.length;
    let totalNet = 0;
    let totalTax = 0;
    let totalGross = 0;

    filteredCreditData.forEach(item => {
        totalNet += item.displayAmount;
        totalTax += item.displayTax;
        totalGross += (item.displayAmount + item.displayTax);
    });

    const invoiceCount = document.getElementById('invoiceCount');
    const totalSum = document.getElementById('totalSum');
    const taxSum = document.getElementById('taxSum');
    const totalUSDEl = document.getElementById('totalUSD');
    const totalEGPWithoutTaxEl = document.getElementById('totalEGPWithoutTax');
    const totalMartyrEl = document.getElementById('totalMartyr');
    const totalInvoicesHeader = document.getElementById('totalInvoicesHeader');
    const totalCustomers = document.getElementById('totalCustomers');
    const totalVessels = document.getElementById('totalVessels');

    if (invoiceCount) invoiceCount.textContent = count;
    if (totalSum) totalSum.innerHTML = totalNet.toFixed(2);
    if (taxSum) taxSum.innerHTML = totalTax.toFixed(2);
    if (totalUSDEl) totalUSDEl.innerHTML = totalGross.toFixed(2);
    if (totalEGPWithoutTaxEl) totalEGPWithoutTaxEl.innerHTML = '0.00';
    if (totalMartyrEl) totalMartyrEl.innerHTML = '0.00';
    if (totalInvoicesHeader) totalInvoicesHeader.textContent = count;
    if (totalCustomers) totalCustomers.textContent = new Set(filteredCreditData.map(i => i.customer)).size;
    if (totalVessels) totalVessels.textContent = '-';
}

function renderCreditCardsView(data) {
    let html = '<div class="cards-container">';
    data.forEach(item => {
        const net = item.displayAmount;                 // صافي إشعار الخصم
        const tax = item.displayTax;                    // إجمالي الضرائب
        const total = net + tax;                        // إجمالي الإشعار بعد الضريبة
        const currencySymbol = item.currency === 'USAD' ? 'USAD' : 'EGP';

        html += `
            <div class="invoice-card" onclick="showCreditDetails('${item.serial}')" style="cursor: pointer;">
                <div class="card-header">
                    <h3>إشعار خصم: ${item.finalNumber || item.draftNumber || '-'} 
                        ${item.draftNumber ? `<span style="font-size:0.7em;"> (مسودة: ${item.draftNumber})</span>` : ''}
                    </h3>
                    <span class="card-badge">خصم</span>
                </div>
                <div class="card-body">
                    <div class="card-row"><span class="card-label">العميل:</span><span class="card-value">${item.customer || '-'}</span></div>
                    <div class="card-row"><span class="card-label">رقم الفاتورة الأصلية:</span><span class="card-value">${item.invoiceFinalNumber || '-'}</span></div>
                    <div class="card-row"><span class="card-label">صافي إشعار الخصم:</span><span class="card-value">${formatNumberWithCommas(net.toFixed(2))} ${currencySymbol}</span></div>
                    <div class="card-row"><span class="card-label">إجمالي الضرائب:</span><span class="card-value">${formatNumberWithCommas(tax.toFixed(2))} ${currencySymbol}</span></div>
                    <div class="card-row"><span class="card-label">إجمالي الإشعار بعد الضريبة:</span><span class="card-value">${formatNumberWithCommas(total.toFixed(2))} ${currencySymbol}</span></div>
                    <div class="card-row"><span class="card-label">سعر الصرف:</span><span class="card-value">${(Number(item.exchangeRate) || 1).toFixed(4)}</span></div>
                    <div class="card-row"><span class="card-label">التاريخ:</span><span class="card-value">${item.date || '-'}</span></div>
                    ${item.notes ? `<div class="card-row"><span class="card-label">ملاحظات:</span><span class="card-value">${item.notes}</span></div>` : ''}
                </div>
            </div>`;
    });
    html += '</div>';
    document.getElementById('dataViewContainer').innerHTML = html;
}

function renderCreditTableView(data) {
    let html = `
        <div class="table-container">
            <div class="table-toolbar" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px; padding:10px; background:#f8f9fa; border-radius:8px; flex-wrap: wrap; gap: 10px;">
                <div>
                    <button class="btn btn-secondary" onclick="selectAllCredit()" style="margin-left:10px;"><i class="fas fa-check-double"></i> تحديد الكل</button>
                    <button class="btn btn-secondary" onclick="deselectAllCredit()"><i class="fas fa-times"></i> إلغاء الكل</button>
                </div>
                <div class="export-buttons">
                    <span id="selectedCreditCount" style="margin-left:15px; font-weight:bold;">0</span> إشعار محدد
                    <button class="btn btn-primary" onclick="exportSelectedCreditPDF()" id="exportSelectedCreditPDFBtn" disabled><i class="fas fa-file-pdf"></i> PDF</button>
                    <button class="btn btn-success" onclick="exportSelectedCreditExcel()" id="exportSelectedCreditExcelBtn" disabled><i class="fas fa-file-excel"></i> Excel</button>
                </div>
            </div>
            <table class="data-table">
                <thead>
                    <tr>
                        <th style="width:40px;"><input type="checkbox" onclick="toggleAllCreditCheckboxes(this)" id="selectAllCreditCheckbox"></th>
                        <th style="width:50px;">معاينة</th>
                        <th>رقم الإشعار</th>
                        <th>رقم المسودة</th>
                        <th>رقم الفاتورة الأصلية</th>
                        <th>العميل</th>
                        <th>صافي إشعار الخصم</th>
                        <th>إجمالي الضرائب</th>
                        <th>إجمالي الإشعار بعد الضريبة</th>
                        <th>العملة</th>
                        <th>سعر الصرف</th>
                        <th>التاريخ</th>
                        <th>ملاحظات</th>
                    </tr>
                </thead>
                <tbody>`;

    data.forEach(item => {
        const net = item.displayAmount;
        const tax = item.displayTax;
        const total = net + tax;
        const currencySymbol = item.currency === 'USAD' ? 'USAD' : 'EGP';
        const isSelected = selectedCreditNotes.has(item.serial);
        const selectedClass = isSelected ? 'selected-row' : '';

        const viewKey = 'credit_' + (item.serial || item.draftNumber || item.finalNumber);
        const isViewed = viewedInvoices.has(viewKey) ? 'checked' : '';

        html += `<tr onclick="showCreditDetails('${item.serial}')" class="${selectedClass}" data-serial="${item.serial}" style="cursor: pointer;">
            <td onclick="event.stopPropagation()"><input type="checkbox" class="credit-checkbox" data-serial="${item.serial}" ${isSelected ? 'checked' : ''} onchange="updateSelectedCredit('${item.serial}', this.checked)"></td>
            <td class="viewed-cell" onclick="event.stopPropagation()">
                <input type="checkbox" class="viewed-checkbox" data-key="${viewKey}" ${isViewed} 
                       onchange="toggleInvoiceViewed('${viewKey}', this.checked)">
            </td>
            <td>${item.finalNumber || '-'}${item.draftNumber ? `<br><small>مسودة: ${item.draftNumber}</small>` : ''}</td>
            <td>${item.draftNumber || '-'}</td>
            <td>${item.invoiceFinalNumber || '-'}</td>
            <td>${item.customer || '-'}</td>
            <td>${formatNumberWithCommas(net.toFixed(2))}</td>
            <td>${formatNumberWithCommas(tax.toFixed(2))}</td>
            <td>${formatNumberWithCommas(total.toFixed(2))}</td>
            <td>${currencySymbol}</td>
            <td>${(Number(item.exchangeRate) || 1).toFixed(4)}</td>
            <td>${item.date || '-'}</td>
            <td>${item.notes || '-'}</td>
        </tr>`;
    });

    html += `</tbody></table></div>`;
    document.getElementById('dataViewContainer').innerHTML = html;
    updateSelectedCreditCount();
}

function updateSelectedCreditCount() {
    const count = selectedCreditNotes.size;
    const countSpan = document.getElementById('selectedCreditCount');
    const pdfBtn = document.getElementById('exportSelectedCreditPDFBtn');
    const excelBtn = document.getElementById('exportSelectedCreditExcelBtn');
    if (countSpan) countSpan.textContent = count;
    if (pdfBtn) pdfBtn.disabled = count === 0;
    if (excelBtn) excelBtn.disabled = count === 0;
}

function updateSelectedCredit(serial, isSelected) {
    if (isSelected) selectedCreditNotes.add(serial);
    else selectedCreditNotes.delete(serial);
    updateSelectedCreditCount();
    
    // تحديث حالة الصف
    const row = document.querySelector(`tr[data-serial="${serial}"]`);
    if (row) row.classList.toggle('selected-row', isSelected);
    
    // تحديث checkbox الرئيسي (تحديد الكل)
    const allCheckboxes = document.querySelectorAll('.credit-checkbox');
    const selectAll = document.getElementById('selectAllCreditCheckbox');
    if (selectAll) {
        const allChecked = Array.from(allCheckboxes).every(cb => cb.checked);
        selectAll.checked = allChecked;
        selectAll.indeterminate = !allChecked && Array.from(allCheckboxes).some(cb => cb.checked);
    }
}

function selectAllCredit() {
    document.querySelectorAll('.credit-checkbox').forEach(cb => {
        cb.checked = true;
        const serial = cb.dataset.serial;
        selectedCreditNotes.add(serial);
        const row = document.querySelector(`tr[data-serial="${serial}"]`);
        if (row) row.classList.add('selected-row');
    });
    updateSelectedCreditCount();
    const selectAll = document.getElementById('selectAllCreditCheckbox');
    if (selectAll) selectAll.checked = true;
}

function deselectAllCredit() {
    document.querySelectorAll('.credit-checkbox').forEach(cb => {
        cb.checked = false;
        const serial = cb.dataset.serial;
        selectedCreditNotes.delete(serial);
        const row = document.querySelector(`tr[data-serial="${serial}"]`);
        if (row) row.classList.remove('selected-row');
    });
    updateSelectedCreditCount();
    const selectAll = document.getElementById('selectAllCreditCheckbox');
    if (selectAll) selectAll.checked = false;
}


function changeCreditPage(page) {
    const totalPages = itemsPerPageCredit === Infinity ? 1 : Math.ceil(filteredCreditData.length / itemsPerPageCredit);
    if (page >= 1 && page <= totalPages) {
        currentCreditPage = page;
        renderCreditData();
    }
}

function showCreditDetails(serial) {
    const item = creditData.find(d => d.serial == serial);
    if (!item) return;
    
    // التحقق من صلاحية المستخدم
    const allowed = filterCreditByUser([item]);
    if (allowed.length === 0) {
        showNotification('غير مصرح لك بعرض هذا الإشعار', 'error');
        return;
    }
    
    currentDisplayType = 'credit';
    currentCreditData = item;
    currentCreditSerial = serial;
    // ... باقي الكود

		currentDisplayType = 'credit';
		currentCreditData = item;
		currentCreditSerial = serial;
    const net = item.displayAmount;
    const tax = item.displayTax;
    const total = net + tax;
    const currencySymbol = item.currency === 'USAD' ? 'USAD' : 'EGP';
    const logoSrc = companyLogoBase64 ? companyLogoBase64 : '';

    // جدول البنود بدون عمود "رقم الفاتورة الأصلية"
    let itemsHtml = '';
    if (item.items && item.items.length > 0) {
        itemsHtml = `
            <div style="margin: 15px 0;">
                <h4 style="color: #f72585;">تفاصيل البنود:</h4>
                <table class="charges-table" style="width:100%; font-size:0.85em;">
                    <thead>
                        <tr>
                            <th>الكمية</th>
                            <th>السعر</th>
                            <th>المبلغ بعد سعر الصرف</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${item.items.map(i => `
                            <tr>
                                <td>${i.quantity}</td>
                                <td>${i.rateCredited.toFixed(2)}</td>
                                <td>${formatNumberWithCommas(i.displayAmount.toFixed(2))} ${currencySymbol}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
    }

    // بقية الكود كما هو مع التأكد من وجود رقم الفاتورة الأصلية في بيانات الفاتورة
    const html = `
        <div class="invoice-container" id="creditPrint" style="max-width: 1100px; margin: 0 auto; background: white; padding: 20px; border-radius: 12px; box-shadow: 0 5px 20px rgba(0,0,0,0.1);">
            <style>
                /* نفس الاستايلات السابقة */
                .credit-detail-header { background: #fed8e9; color: #1a1a1a; border: 2px solid #f72585; padding: 15px 20px; border-radius: 10px; margin-bottom: 15px; display: flex; align-items: center; justify-content: space-between; }
                .credit-detail-title { background: #fff; color: #1a1a1a; border: 2px solid #f72585; padding: 12px; text-align: center; border-radius: 8px; margin-bottom: 15px; }
                .credit-detail-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 15px; }
                .credit-info-box { background: #f8f9fa; padding: 12px; border-radius: 8px; border-right: 4px solid #f72585; }
                .credit-summary-box { width: 320px; background: #f8f9fa; padding: 12px; border-radius: 8px; margin-right: auto; }
                .credit-summary-row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #dee2e6; }
                .credit-summary-row.total { border-bottom: none; font-weight: bold; color: #f72585; font-size: 1.1em; }
                .company-logo-container { width: 70px; height: 70px; background: white; border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 3px solid #ffd700; overflow: hidden; }
                .company-logo-image { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; }
                .notes-box { margin: 15px 0; padding: 10px; background: #fff3cd; border-right: 4px solid #ffc107; border-radius: 5px; }
            </style>
            
            <div class="credit-detail-header">
                <div style="display: flex; align-items: center; gap: 15px;">
                    <div class="company-logo-container">
                        ${logoSrc ? `<img src="${logoSrc}" alt="DCHC Logo" class="company-logo-image">` : '<i class="fas fa-ship" style="font-size: 2em; color: #1e3c72;"></i>'}
                    </div>
                    <div>
                        <h2 style="color: #b5179e; margin: 0;">${COMPANY_INFO.name}</h2>
                        <p style="margin: 3px 0; font-size: 0.8em;">${COMPANY_INFO.nameEn}</p>
                    </div>
                </div>
            </div>
            
            <div class="credit-detail-title">
                <h2 style="font-size: 1.2em; margin: 0;">
                    إشعار خصم: ${item.finalNumber || item.draftNumber || '-'}
                    ${item.draftNumber ? `<span style="font-size:0.7em;"> (مسودة: ${item.draftNumber})</span>` : ''}
                </h2>
                <p style="margin: 5px 0 0; font-size: 0.9em;">التاريخ: ${item.date || 'غير محدد'}</p>
            </div>
            
            <div class="credit-detail-grid">
                <div class="credit-info-box">
                    <h4 style="color: #f72585; margin-bottom: 8px;"><i class="fas fa-user"></i> بيانات العميل</h4>
                    <div><strong>الاسم:</strong> ${item.customer || '-'}</div>
                    <div><strong>الرقم الضريبي:</strong> ${item.customerId || '-'}</div>
                </div>
                <div class="credit-info-box">
                    <h4 style="color: #f72585; margin-bottom: 8px;"><i class="fas fa-file-invoice"></i> بيانات الفاتورة</h4>
                    <div><strong>رقم الفاتورة الأصلية:</strong> ${item.invoiceFinalNumber || '-'}</div>
                    <div><strong>رقم المسودة:</strong> ${item.draftNumber || '-'}</div>
                    <div><strong>رقم الإشعار النهائي:</strong> ${item.finalNumber || '-'}</div>
                </div>
                <div class="credit-info-box">
                    <h4 style="color: #f72585; margin-bottom: 8px;"><i class="fas fa-coins"></i> المبالغ</h4>
                    <div><strong>العملة:</strong> ${currencySymbol}</div>
                    <div><strong>سعر الصرف:</strong> ${(Number(item.exchangeRate) || 1).toFixed(4)}</div>
                    <div><strong>الحالة:</strong> ${item.status || '-'}</div>
                </div>
            </div>
            
            ${itemsHtml}
            
            <div style="display: flex; justify-content: flex-end; margin: 20px 0;">
                <div class="credit-summary-box">
                    <div class="credit-summary-row">
                        <span>صافي إشعار الخصم:</span>
                        <span>${formatNumberWithCommas(net.toFixed(2))} ${currencySymbol}</span>
                    </div>
                    <div class="credit-summary-row">
                        <span>إجمالي الضرائب:</span>
                        <span>${formatNumberWithCommas(tax.toFixed(2))} ${currencySymbol}</span>
                    </div>
                    <div class="credit-summary-row total">
                        <span>إجمالي إشعار الخصم بعد الضريبة:</span>
                        <span>${formatNumberWithCommas(total.toFixed(2))} ${currencySymbol}</span>
                    </div>
                </div>
            </div>
            
            ${item.notes ? `<div class="notes-box"><strong>ملاحظات:</strong> ${item.notes}</div>` : ''}
            
            <div class="signature-section" style="display: flex; justify-content: space-around; margin: 20px 0 15px; padding: 10px 0; border-top: 2px dashed #dee2e6;">
                <div style="text-align: center;">
                    <div style="color: #f72585; font-weight: bold;">معد الإشعار</div>
                    <div>${item.preparedBy || 'النظام'}</div>
                    <div style="font-size: 0.7em;">${new Date().toLocaleDateString('ar-EG')}</div>
                </div>
                <div style="text-align: center;">
                    <div style="color: #f72585; font-weight: bold;">المراجع</div>
                    <div>${item.reviewedBy || 'النظام'}</div>
                </div>
                <div style="text-align: center;">
                    <div style="color: #f72585; font-weight: bold;">الختم</div>
                    <div style="font-size: 2em; opacity: 0.5;"><i class="fas fa-certificate"></i></div>
                </div>
            </div>
            
            <div class="invoice-footer" style="text-align: center; padding: 10px; border-top: 2px solid #e9ecef; color: #6c757d; font-size: 0.7em;">
                <p>شكراً لتعاملكم مع ${COMPANY_INFO.name}</p>
                <p>تم إنشاء هذا الإشعار إلكترونياً</p>
                <p>تاريخ الطباعة: ${new Date().toLocaleDateString('ar-EG')}</p>
            </div>
        </div>
    `;

    document.getElementById('invBody').innerHTML = html;
    document.getElementById('invTitle').innerHTML = `إشعار خصم: ${item.finalNumber || item.draftNumber || item.serial}`;
    document.getElementById('invoiceModal').style.display = 'block';
}

function exportSelectedCreditExcel() {
    if (selectedCreditNotes.size === 0) {
        showNotification('لم يتم تحديد أي إشعارات', 'warning');
        return;
    }
    
    const allSelected = creditData.filter(item => selectedCreditNotes.has(item.serial));
    const allowedItems = filterCreditByUser(allSelected);
    
    if (allowedItems.length === 0) {
        showNotification('لا توجد إشعارات مصرح بها للتصدير', 'error');
        return;
    }
    
    const excelData = [
        ['إشعارات الخصم المحددة'],
        ['تاريخ التقرير: ' + new Date().toLocaleDateString('ar-EG')],
        [],
        ['رقم الإشعار', 'رقم المسودة', 'رقم الفاتورة الأصلية', 'العميل', 'صافي إشعار الخصم', 'إجمالي الضرائب', 'إجمالي الإشعار بعد الضريبة', 'العملة', 'سعر الصرف', 'التاريخ', 'الحالة', 'ملاحظات']
    ];

    allowedItems.forEach(item => {
        const net = item.displayAmount;
        const tax = item.displayTax;
        const total = net + tax;
        const currencySymbol = item.currency === 'USAD' ? 'USAD' : 'EGP';

        excelData.push([
            item.finalNumber || '',
            item.draftNumber || '',
            item.invoiceFinalNumber || '',
            item.customer || '',
            net.toFixed(2),
            tax.toFixed(2),
            total.toFixed(2),
            currencySymbol,
            (Number(item.exchangeRate) || 1).toFixed(4),
            item.date || '',
            item.status || '',
            item.notes || ''
        ]);
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(excelData);
    ws['!cols'] = [{ wch: 18 }, { wch: 15 }, { wch: 18 }, { wch: 30 }, { wch: 18 }, { wch: 18 }, { wch: 22 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 25 }];
    XLSX.utils.book_append_sheet(wb, ws, 'إشعارات الخصم');

    const fileName = `إشعارات_خصم_${new Date().toLocaleDateString('ar-EG').replace(/\//g, '-')}.xlsx`;
    XLSX.writeFile(wb, fileName);
    showNotification(`تم تصدير ${allowedItems.length} إشعار بنجاح`, 'success');
}

async function exportSelectedCreditPDF() {
    if (selectedCreditNotes.size === 0) {
        showNotification('لم يتم تحديد أي إشعارات', 'warning');
        return;
    }

    const selectedItems = creditData.filter(item => selectedCreditNotes.has(item.serial));
    const allowedItems = filterCreditByUser(selectedItems);
    
    if (allowedItems.length === 0) {
        showNotification('لا توجد إشعارات مصرح بها للتصدير', 'error');
        return;
    }
    
    // التحقق من وجود المكتبات المطلوبة
    if (typeof window.jspdf === 'undefined' || typeof window.html2canvas === 'undefined') {
        showNotification('جاري تحميل مكتبات PDF...', 'info');
        return;
    }

    showProgress(`جاري تجهيز ${allowedItems.length} إشعار...`, 10);

    try {
        const { jsPDF } = window.jspdf;
        
        // إنشاء PDF جديد
        const pdf = new jsPDF({
            orientation: 'portrait',
            unit: 'mm',
            format: 'a4',
            compress: true
        });

        let currentPage = 0;

        for (let i = 0; i < allowedItems.length; i++) {
            const item = allowedItems[i];
            
            showProgress(`جاري تجهيز الإشعار ${i + 1} من ${allowedItems.length}...`, Math.round((i / allowedItems.length) * 100));
            
            // ✅ إنشاء HTML كامل للإشعار (بدون استخدام iframe)
            const printHtml = generateCreditPrintHTML(item);
            
            // ✅ إنشاء عنصر مؤقت في الذاكرة (ليس في DOM المرئي)
            const tempContainer = document.createElement('div');
            tempContainer.style.position = 'absolute';
            tempContainer.style.left = '-9999px';
            tempContainer.style.top = '-9999px';
            tempContainer.style.width = '1100px';
            tempContainer.style.backgroundColor = '#ffffff';
            tempContainer.style.padding = '20px';
            tempContainer.style.direction = 'rtl';
            tempContainer.innerHTML = printHtml;
            
            // إضافة العنصر إلى DOM (مؤقتاً)
            document.body.appendChild(tempContainer);
            
            // ✅ انتظار تحميل العنصر بالكامل
            await new Promise(resolve => setTimeout(resolve, 300));
            
            try {
                // ✅ تحويل العنصر إلى Canvas
                const canvas = await html2canvas(tempContainer, {
                    scale: 1.5,
                    backgroundColor: '#ffffff',
                    logging: false,
                    useCORS: true,
                    allowTaint: false,
                    imageTimeout: 0,
                    windowWidth: tempContainer.scrollWidth,
                    windowHeight: tempContainer.scrollHeight
                });
                
                // إضافة صفحة جديدة إذا لم تكن الصفحة الأولى
                if (currentPage > 0) {
                    pdf.addPage();
                }
                
                // إضافة الصورة إلى PDF
                const imgData = canvas.toDataURL('image/jpeg', 0.85);
                const pdfWidth = pdf.internal.pageSize.getWidth();
                const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
                
                pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
                currentPage++;
                
            } catch (err) {
                console.error('خطأ في تصدير الإشعار:', err);
                showNotification(`خطأ في تصدير الإشعار ${item.serial}: ${err.message}`, 'error');
            } finally {
                // ✅ إزالة العنصر المؤقت من DOM
                if (tempContainer && tempContainer.parentNode) {
                    document.body.removeChild(tempContainer);
                }
            }
        }
        
        showProgress('جاري حفظ الملف...', 100);
        
        // تحديد اسم الملف
        let fileName;
        if (allowedItems.length === 1) {
            fileName = `إشعار_خصم_${allowedItems[0].serial}.pdf`;
        } else {
            fileName = `إشعارات_خصم_${new Date().toLocaleDateString('ar-EG').replace(/\//g, '-')}.pdf`;
        }
        
        // حفظ PDF
        pdf.save(fileName);
        showNotification(`تم تصدير ${allowedItems.length} إشعار بنجاح`, 'success');
        
    } catch (error) {
        console.error('خطأ في تصدير PDF:', error);
        showNotification('حدث خطأ في تصدير PDF: ' + error.message, 'error');
    } finally {
        setTimeout(hideProgress, 1500);
    }
}

function toggleAllCreditCheckboxes(selectAllCheckbox) {
    document.querySelectorAll('.credit-checkbox').forEach(cb => {
        cb.checked = selectAllCheckbox.checked;
        const serial = cb.dataset.serial;
        if (selectAllCheckbox.checked) selectedCreditNotes.add(serial);
        else selectedCreditNotes.delete(serial);
        const row = document.querySelector(`tr[data-serial="${serial}"]`);
        if (row) row.classList.toggle('selected-row', selectAllCheckbox.checked);
    });
    updateSelectedCreditCount();
}

function renderCreditPagination(totalPages) {
    if (itemsPerPageCredit === Infinity || totalPages <= 1) {
        document.getElementById('pagination').innerHTML = '';
        return;
    }
    
    let html = `<button class="pagination-btn" onclick="changeCreditPage(${currentCreditPage - 1})" ${currentCreditPage === 1 ? 'disabled' : ''}>
                    <i class="fas fa-chevron-right"></i>
                </button>`;
    
    const maxPages = 5;
    let start = Math.max(1, currentCreditPage - Math.floor(maxPages / 2));
    let end = Math.min(totalPages, start + maxPages - 1);
    
    if (end - start + 1 < maxPages) start = Math.max(1, end - maxPages + 1);
    
    if (start > 1) {
        html += `<button class="pagination-btn" onclick="changeCreditPage(1)">1</button>`;
        if (start > 2) html += `<span class="pagination-btn disabled">...</span>`;
    }
    
    for (let i = start; i <= end; i++) {
        html += `<button class="pagination-btn ${i === currentCreditPage ? 'active' : ''}" onclick="changeCreditPage(${i})">${i}</button>`;
    }
    
    if (end < totalPages) {
        if (end < totalPages - 1) html += `<span class="pagination-btn disabled">...</span>`;
        html += `<button class="pagination-btn" onclick="changeCreditPage(${totalPages})">${totalPages}</button>`;
    }
    
    html += `<button class="pagination-btn" onclick="changeCreditPage(${currentCreditPage + 1})" ${currentCreditPage === totalPages ? 'disabled' : ''}>
                <i class="fas fa-chevron-left"></i>
            </button>`;
    
    document.getElementById('pagination').innerHTML = html;
}

function generateCreditPrintHTML(item) {
    const net = item.displayAmount;
    const tax = item.displayTax;
    const total = net + tax;
    const currencySymbol = item.currency === 'USAD' ? 'USAD' : 'EGP';
    const logoSrc = companyLogoBase64 ? companyLogoBase64 : '';

    let itemsHtml = '';
    if (item.items && item.items.length > 0) {
        itemsHtml = `
            <table class="print-items-table" style="width:100%; border-collapse: collapse; margin: 15px 0;">
                <thead>
                    <tr>
                        <th style="border:1px solid #ddd; padding:8px; background:#f72585; color:white;">الكمية</th>
                        <th style="border:1px solid #ddd; padding:8px; background:#f72585; color:white;">السعر</th>
                        <th style="border:1px solid #ddd; padding:8px; background:#f72585; color:white;">المبلغ بعد سعر الصرف</th>
                    </tr>
                </thead>
                <tbody>
                    ${item.items.map(i => `
                        <tr>
                            <td style="border:1px solid #ddd; padding:8px; text-align:center;">${i.quantity}</td>
                            <td style="border:1px solid #ddd; padding:8px; text-align:center;">${i.rateCredited.toFixed(2)}</td>
                            <td style="border:1px solid #ddd; padding:8px; text-align:center;">${formatNumberWithCommas(i.displayAmount.toFixed(2))} ${currencySymbol}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
    }

    return `<!DOCTYPE html>
    <html dir="rtl">
    <head>
        <meta charset="UTF-8">
        <title>طباعة إشعار خصم - ${item.finalNumber || item.draftNumber}</title>
        <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/all.min.css">
        <style>
            @page { size: A4; margin: 1cm; }
            body {
                font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                direction: rtl;
                background: white;
                padding: 0;
                margin: 0;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
            }
            .print-container {
                max-width: 1000px;
                margin: 0 auto;
                background: white;
                padding: 20px;
            }
            .header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                margin-bottom: 20px;
                padding: 12px 18px;
                background: #fed8e9;
                border: 2px solid #f72585;
                border-radius: 8px;
                -webkit-print-color-adjust: exact; print-color-adjust: exact;
            }
            .logo-area {
                display: flex;
                align-items: center;
                gap: 15px;
            }
            .logo {
                width: 70px;
                height: 70px;
                background: #f0f0f0;
                border-radius: 50%;
                display: flex;
                align-items: center;
                justify-content: center;
                overflow: hidden;
                border: 2px solid #ffd700;
            }
            .logo img { width: 100%; height: 100%; object-fit: cover; }
            .company-info h2 { margin: 0; color: #b5179e; }
            .company-info p { margin: 5px 0; font-size: 0.8em; color: #555; }
            .title {
                background: #fff;
                border: 2px solid #f72585;
                color: #1a1a1a;
                padding: 10px;
                text-align: center;
                border-radius: 8px;
                margin-bottom: 20px;
            }
            .info-grid {
                display: grid;
                grid-template-columns: repeat(3, 1fr);
                gap: 15px;
                margin-bottom: 20px;
            }
            .info-box {
                background: #f8f9fa;
                padding: 12px;
                border-radius: 8px;
                border-right: 4px solid #f72585;
            }
            .info-box h4 { margin: 0 0 8px; color: #f72585; }
            .summary-box {
                width: 280px;
                background: #f8f9fa;
                padding: 12px;
                border-radius: 8px;
                margin-right: auto;
                margin-top: 20px;
            }
            .summary-row {
                display: flex;
                justify-content: space-between;
                padding: 5px 0;
                border-bottom: 1px solid #ddd;
            }
            .summary-row.total {
                font-weight: bold;
                color: #f72585;
                border-bottom: none;
            }
            .footer {
                text-align: center;
                margin-top: 30px;
                padding-top: 10px;
                border-top: 1px solid #ddd;
                font-size: 0.8em;
                color: #777;
            }
            .notes-box {
                background: #fff3cd;
                padding: 10px;
                border-right: 4px solid #ffc107;
                margin-top: 15px;
            }
        </style>
    </head>
    <body>
        <div class="print-container">
            <div class="header">
                <div class="logo-area">
                    <div class="logo">
                        ${logoSrc ? `<img src="${logoSrc}" alt="Logo">` : '<i class="fas fa-ship" style="font-size: 2em;"></i>'}
                    </div>
                    <div class="company-info">
                        <h2>${COMPANY_INFO.name}</h2>
                        <p>${COMPANY_INFO.nameEn}</p>
                        <p>${COMPANY_INFO.address} | هاتف: ${COMPANY_INFO.phone}</p>
                    </div>
                </div>
            </div>
            
            <div class="title">
                <h2>إشعار خصم: ${item.finalNumber || item.draftNumber || '-'} ${item.draftNumber ? `(مسودة: ${item.draftNumber})` : ''}</h2>
                <p>التاريخ: ${item.date || 'غير محدد'}</p>
            </div>
            
            <div class="info-grid">
                <div class="info-box">
                    <h4>بيانات العميل</h4>
                    <div><strong>الاسم:</strong> ${item.customer || '-'}</div>
                    <div><strong>الرقم الضريبي:</strong> ${item.customerId || '-'}</div>
                </div>
                <div class="info-box">
                    <h4>بيانات الفاتورة</h4>
                    <div><strong>رقم الفاتورة الأصلية:</strong> ${item.invoiceFinalNumber || '-'}</div>
                    <div><strong>رقم المسودة:</strong> ${item.draftNumber || '-'}</div>
                    <div><strong>رقم الإشعار النهائي:</strong> ${item.finalNumber || '-'}</div>
                </div>
                <div class="info-box">
                    <h4>المبالغ</h4>
                    <div><strong>العملة:</strong> ${currencySymbol}</div>
                    <div><strong>سعر الصرف:</strong> ${(Number(item.exchangeRate) || 1).toFixed(4)}</div>
                    <div><strong>الحالة:</strong> ${item.status || '-'}</div>
                </div>
            </div>
            
            ${itemsHtml}
            
            <div class="summary-box">
                <div class="summary-row"><span>صافي إشعار الخصم:</span><span>${formatNumberWithCommas(net.toFixed(2))} ${currencySymbol}</span></div>
                <div class="summary-row"><span>إجمالي الضرائب:</span><span>${formatNumberWithCommas(tax.toFixed(2))} ${currencySymbol}</span></div>
                <div class="summary-row total"><span>إجمالي الإشعار بعد الضريبة:</span><span>${formatNumberWithCommas(total.toFixed(2))} ${currencySymbol}</span></div>
            </div>
            
            ${item.notes ? `<div class="notes-box"><strong>ملاحظات:</strong> ${item.notes}</div>` : ''}
            
            <div class="footer">
                <p>شكراً لتعاملكم مع ${COMPANY_INFO.name}</p>
                <p>تم إنشاء هذا الإشعار إلكترونياً - تاريخ الطباعة: ${new Date().toLocaleDateString('ar-EG')}</p>
            </div>
        </div>
    </body>
    </html>`;
}

/**
 * طباعة إشعار الخصم
 */
window.printCreditNote = function() {
    console.log('تم استدعاء printCreditNote');
    
    let item = null;
    if (currentCreditData) {
        item = currentCreditData;
    } else if (currentCreditSerial) {
        item = creditData.find(d => d.serial == currentCreditSerial);
    }
    
    if (!item) {
        showNotification('لا توجد بيانات للإشعار', 'error');
        return;
    }
    
    const printWindow = window.open('', '_blank', 'width=1100,height=800');
    if (!printWindow) {
        showNotification('الرجاء السماح للنوافذ المنبثقة', 'error');
        return;
    }
    
    const printHtml = generateCreditPrintHTML(item);
    printWindow.document.write(printHtml);
    printWindow.document.close();
    printWindow.focus();
    
    setTimeout(() => {
        printWindow.print();
    }, 500);
};

window.exportCreditNotePDF = async function() {
    console.log('تم استدعاء exportCreditNotePDF');
    
    let item = null;
    if (currentCreditData) {
        item = currentCreditData;
    } else if (currentCreditSerial) {
        item = creditData.find(d => d.serial == currentCreditSerial);
    }
    
    if (!item) {
        showNotification('لا توجد بيانات للإشعار', 'error');
        return;
    }
    
    // محاولة العثور على عنصر الطباعة في النافذة الحالية
    let element = document.getElementById('creditPrint');
    let isTempElement = false;
    
    if (!element) {
        // إذا لم يكن موجوداً، نقوم بإنشاء نسخة مؤقتة
        const tempDiv = document.createElement('div');
        tempDiv.style.position = 'absolute';
        tempDiv.style.left = '-9999px';
        tempDiv.style.top = '-9999px';
        tempDiv.innerHTML = generateCreditPrintHTML(item);
        document.body.appendChild(tempDiv);
        element = tempDiv.firstChild;
        isTempElement = true;
    }
    
    if (typeof window.jspdf === 'undefined' || typeof window.html2canvas === 'undefined') {
        showNotification('جاري تحميل مكتبات PDF...', 'info');
        if (isTempElement && element && element.parentElement) element.parentElement.remove();
        return;
    }
    
    const loading = document.createElement('div');
    loading.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:#4361ee;color:white;padding:15px 30px;border-radius:8px;z-index:10000;';
    loading.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري إنشاء PDF...';
    document.body.appendChild(loading);
    
    try {
        const canvas = await html2canvas(element, {
            scale: 1.5,
            backgroundColor: '#ffffff',
            logging: false,
            useCORS: true,
            imageTimeout: 0
        });
        
        const imgData = canvas.toDataURL('image/jpeg', 0.85);
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({
            orientation: 'portrait',
            unit: 'mm',
            format: 'a4',
            compress: true
        });
        
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
        
        pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
        pdf.save(`إشعار_خصم_${item.finalNumber || item.draftNumber || item.serial}.pdf`);
        
        showNotification('تم التصدير بنجاح', 'success');
        
    } catch (error) {
        console.error('خطأ في إنشاء PDF:', error);
        showNotification('حدث خطأ في إنشاء PDF: ' + error.message, 'error');
    } finally {
        loading.remove();
        // ✅ إزالة العنصر المؤقت فقط إذا تم إنشاؤه، وليس العنصر الأصلي
        if (isTempElement && element && element.parentElement) {
            element.parentElement.remove();
        }
        // ✅ لا نغلق النافذة المنبثقة
        // ✅ لا نعدل على modalBody أو أي شيء آخر
    }
};

window.exportCreditNoteExcel = function() {
    console.log('تم استدعاء exportCreditNoteExcel');
    
    let item = null;
    if (currentCreditData) {
        item = currentCreditData;
    } else if (currentCreditSerial) {
        item = creditData.find(d => d.serial == currentCreditSerial);
    }
    
    if (!item) {
        showNotification('لا توجد بيانات للإشعار', 'error');
        return;
    }
    
    const net = item.displayAmount;
    const tax = item.displayTax;
    const total = net + tax;
    const currencySymbol = item.currency === 'USAD' ? 'USAD' : 'EGP';
    
    const excelData = [
        ['إشعار خصم'],
        [`رقم الإشعار: ${item.finalNumber || item.draftNumber || '-'}`],
        [`رقم المسودة: ${item.draftNumber || '-'}`],
        [`رقم الفاتورة الأصلية: ${item.invoiceFinalNumber || '-'}`],
        [`العميل: ${item.customer || '-'}`],
        [`الرقم الضريبي: ${item.customerId || '-'}`],
        [`التاريخ: ${item.date || '-'}`],
        [`العملة: ${currencySymbol}`],
        [`سعر الصرف: ${(Number(item.exchangeRate) || 1).toFixed(4)}`],
        [`الحالة: ${item.status || '-'}`],
        [],
        ['الكمية', 'السعر', 'المبلغ بعد سعر الصرف']
    ];
    
    if (item.items && item.items.length > 0) {
        item.items.forEach(i => {
            excelData.push([
                i.quantity,
                i.rateCredited.toFixed(2),
                `${i.displayAmount.toFixed(2)} ${currencySymbol}`
            ]);
        });
    } else {
        excelData.push(['لا توجد بنود', '', '']);
    }
    
    excelData.push([], ['ملخص']);
    excelData.push(['صافي إشعار الخصم:', `${net.toFixed(2)} ${currencySymbol}`]);
    excelData.push(['إجمالي الضرائب:', `${tax.toFixed(2)} ${currencySymbol}`]);
    excelData.push(['إجمالي الإشعار بعد الضريبة:', `${total.toFixed(2)} ${currencySymbol}`]);
    
    if (item.notes) {
        excelData.push(['ملاحظات:', item.notes]);
    }
    
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(excelData);
    ws['!cols'] = [{ wch: 25 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, ws, 'إشعار خصم');
    
    XLSX.writeFile(wb, `إشعار_خصم_${item.finalNumber || item.draftNumber || item.serial}.xlsx`);
    showNotification('تم تصدير Excel بنجاح', 'success');
};

// بناء واجهة البحث للفواتير
function buildCreditSearchUI() {
    const advancedSearch = document.querySelector('.advanced-search');
    if (!advancedSearch) return;
    const searchBody = advancedSearch.querySelector('.search-body');
    if (!searchBody) return;
    searchBody.innerHTML = `
        <div class="search-grid">
            <div class="search-field">
                <label><i class="fas fa-hashtag"></i> رقم الإشعار</label>
                <input type="text" id="creditSearchSerial" placeholder="رقم الإشعار أو رقم المسودة">
            </div>
            <div class="search-field">
                <label><i class="fas fa-user"></i> اسم العميل</label>
                <input type="text" id="creditSearchCustomer" placeholder="اسم العميل...">
            </div>
            <div class="search-field">
                <label><i class="fas fa-file-invoice"></i> رقم الفاتورة الأصلية</label>
                <input type="text" id="creditSearchInvoiceNumber" placeholder="رقم الفاتورة الأصلية...">
            </div>
            <div class="search-field">
                <label><i class="fas fa-calendar"></i> من تاريخ الإشعار</label>
                <input type="date" id="creditSearchDateFrom">
            </div>
            <div class="search-field">
                <label><i class="fas fa-calendar"></i> إلى تاريخ الإشعار</label>
                <input type="date" id="creditSearchDateTo">
            </div>
            <div class="search-field">
                <label><i class="fas fa-tag"></i> الحالة</label>
                <select id="creditSearchStatus">
                    <option value="">الكل</option>
                    <option value="FINAL">نهائي</option>
                    <option value="DRAFT">مسودة</option>
                </select>
            </div>
        </div>
        <div class="search-actions">
            <button class="btn btn-primary" onclick="applyCreditSearch()"><i class="fas fa-filter"></i> تطبيق البحث</button>
            <button class="btn btn-secondary" onclick="resetCreditSearch()"><i class="fas fa-undo"></i> إعادة ضبط</button>
        </div>
    `;
    // فتح جسم البحث تلقائيًا
    if (!searchBody.classList.contains('show')) {
        searchBody.classList.add('show');
        const icon = advancedSearch.querySelector('#searchToggleIcon');
        if (icon) icon.style.transform = 'rotate(180deg)';
    }
}

// تطبيق البحث على إشعارات الخصم
window.applyCreditSearch = function() {
    const serial = document.getElementById('creditSearchSerial')?.value.trim().toLowerCase() || '';
    const customer = document.getElementById('creditSearchCustomer')?.value.trim().toLowerCase() || '';
    const invoiceNumber = document.getElementById('creditSearchInvoiceNumber')?.value.trim().toLowerCase() || '';
    const dateFrom = document.getElementById('creditSearchDateFrom')?.value;
    const dateTo = document.getElementById('creditSearchDateTo')?.value;
    const status = document.getElementById('creditSearchStatus')?.value;

    // الخطوة 1: تصفية حسب صلاحيات المستخدم (بدون البحث)
    let filtered = filterCreditByUser(creditData);
    
    // الخطوة 2: تطبيق معايير البحث الإضافية
    if (serial) {
        filtered = filtered.filter(c => 
            (c.serial && c.serial.toLowerCase().includes(serial)) || 
            (c.draftNumber && c.draftNumber.toLowerCase().includes(serial)) ||
            (c.finalNumber && c.finalNumber.toLowerCase().includes(serial))
        );
    }
    if (customer) {
        filtered = filtered.filter(c => (c.customer || '').toLowerCase().includes(customer));
    }
    if (invoiceNumber) {
        filtered = filtered.filter(c => (c.invoiceFinalNumber || '').toLowerCase().includes(invoiceNumber));
    }
    if (dateFrom) {
        const fromDate = new Date(dateFrom);
        fromDate.setHours(0,0,0,0);
        filtered = filtered.filter(c => {
            if (!c.date) return false;
            const d = new Date(c.date);
            return d >= fromDate;
        });
    }
    if (dateTo) {
        const toDate = new Date(dateTo);
        toDate.setHours(23,59,59,999);
        filtered = filtered.filter(c => {
            if (!c.date) return false;
            const d = new Date(c.date);
            return d <= toDate;
        });
    }
    if (status) {
        filtered = filtered.filter(c => c.status === status);
    }
    
    filteredCreditData = filtered;
    currentCreditPage = 1;
    renderCreditData();
    showNotification(`تم العثور على ${filtered.length} إشعار خصم`, filtered.length ? 'success' : 'info');
};

// إعادة ضبط البحث في إشعارات الخصم
window.resetCreditSearch = function() {
    document.getElementById('creditSearchSerial').value = '';
    document.getElementById('creditSearchCustomer').value = '';
    document.getElementById('creditSearchInvoiceNumber').value = '';
    document.getElementById('creditSearchDateFrom').value = '';
    document.getElementById('creditSearchDateTo').value = '';
    document.getElementById('creditSearchStatus').value = '';
    
    // إعادة تعيين إلى القائمة المصفاة حسب الصلاحيات (بدون بحث)
    filteredCreditData = filterCreditByUser(creditData);
    currentCreditPage = 1;
    renderCreditData();
    showNotification('تم إعادة ضبط البحث', 'info');
};

