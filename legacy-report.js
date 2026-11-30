/* Detailed report for selected invoices (preview, print, PDF). Ported from the old site. */
function parseFinalNumber(finalNumber) {
    if (!finalNumber) return { type: '', year: 0, number: 0 };
    
    // تحليل النمط: C25-22491 أو P25-12345
    const match = finalNumber.match(/^([CP])(\d+)-(\d+)$/i);
    
    if (match) {
        return {
            type: match[1].toUpperCase(), // C أو P
            year: parseInt(match[2], 10),  // السنة كرقم
            number: parseInt(match[3], 10) // الرقم التسلسلي كرقم
        };
    }
    
    // إذا لم يطابق النمط، نعيد القيم الافتراضية
    return { type: '', year: 0, number: 0 };
}


// استخراج الرقم التسلسلي من رقم الفاتورة النهائي (بغض النظر عن البادئة مثل C25- أو P25- أو C26-...)
function getInvoiceSerialNumber(finalNumber) {
    if (!finalNumber) return 0;
    // البحث عن الرقم بعد آخر شرطة (مثلاً C25-12345 → 12345)
    const parts = finalNumber.split('-');
    if (parts.length > 1) {
        const numStr = parts[parts.length - 1];
        const num = parseInt(numStr, 10);
        return isNaN(num) ? 0 : num;
    }
    return 0;
}


// دالة لتقسيم التقرير الطويل إلى صفحات متعددة مع تكرار الرأس
function splitReportIntoPages(reportHtml, rowsPerPage = 15) {
    // استخراج الـ footer (رسالة الشكر) من HTML الأصلي
    const footerMatch = reportHtml.match(/<div class="report-footer">[\s\S]*?<\/div>/);
    let footerHtml = '';
    let htmlWithoutFooter = reportHtml;
    if (footerMatch) {
        footerHtml = footerMatch[0];
        htmlWithoutFooter = reportHtml.replace(footerMatch[0], '');
    }
    
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = htmlWithoutFooter;
    const table = tempDiv.querySelector('.report-table');
    if (!table) return [{ html: reportHtml, pageTotal: null, pageNumber: 1, isLast: true }];
    
    const tbody = table.querySelector('tbody');
    const allRows = Array.from(tbody.querySelectorAll('tr'));
    
    // دالة لحساب إجمالي مجموعة من الصفوف
    function calculateRowsTotal(rows) {
        let usadCharges = 0, usadTaxes = 0, egpCharges = 0, egpTaxes = 0;
        rows.forEach(row => {
            const cells = row.querySelectorAll('td');
            if (cells.length >= 10) {
                usadCharges += parseFloat(cells[6]?.innerText.replace(/,/g, '')) || 0;
                usadTaxes   += parseFloat(cells[7]?.innerText.replace(/,/g, '')) || 0;
                egpCharges  += parseFloat(cells[8]?.innerText.replace(/,/g, '')) || 0;
                egpTaxes    += parseFloat(cells[9]?.innerText.replace(/,/g, '')) || 0;
            }
        });
        return { usadCharges, usadTaxes, egpCharges, egpTaxes };
    }
    
    const theadHtml = table.querySelector('thead').outerHTML;
    const beforeTableHtml = htmlWithoutFooter.split('<tbody>')[0] + '<tbody>';
    const afterTableHtml = '</tbody>' + htmlWithoutFooter.split('</tbody>')[1];
    
    // إذا كان عدد الصفوف أقل من أو يساوي الحد الأقصى (صفحة واحدة)
    if (allRows.length <= rowsPerPage) {
        // حساب الإجماليات للصفحة الواحدة
        const pageTotal = calculateRowsTotal(allRows);
        const pageBody = allRows.map(row => row.outerHTML).join('');
        
        // إضافة صف إجمالي الصفحة
        const totalRow = `<tr class="page-total-row" style="background-color: #e8f4f8; font-weight: bold;">
            <td colspan="6" style="text-align: left;">إجمالي الصفحة</td>
            <td>${pageTotal.usadCharges.toFixed(2)}</td>
            <td>${pageTotal.usadTaxes.toFixed(2)}</td>
            <td>${pageTotal.egpCharges.toFixed(2)}</td>
            <td>${pageTotal.egpTaxes.toFixed(2)}</td>
            <td>-</td>
        </tr>`;
        const pageBodyWithTotal = pageBody + totalRow;
        
        // إضافة صف الإجمالي الكلي (لأنها الصفحة الوحيدة والأخيرة)
        const grandTotalRow = `<tr class="grand-total-row" style="background-color: #d1ecf1; font-weight: bold;">
            <td colspan="6" style="text-align: left;">الإجمالي الكلي</td>
            <td>${pageTotal.usadCharges.toFixed(2)}</td>
            <td>${pageTotal.usadTaxes.toFixed(2)}</td>
            <td>${pageTotal.egpCharges.toFixed(2)}</td>
            <td>${pageTotal.egpTaxes.toFixed(2)}</td>
            <td>-</td>
        </tr>`;
        const finalBody = pageBodyWithTotal + grandTotalRow;
        
        let pageFullHtml = beforeTableHtml + finalBody + afterTableHtml;
        
        // إضافة رقم الصفحة (صفحة 1 من 1)
        const footerNote = `<div style="text-align: left; direction: ltr; font-size: 0.7em; margin-top: 15px; color: #666;">صفحة 1 من 1</div>`;
        pageFullHtml += footerNote;
        
        // إضافة رسالة الشكر (الـ footer) إذا وجدت
        if (footerHtml) pageFullHtml += footerHtml;
        
        return [{ html: pageFullHtml, pageTotal: pageTotal, pageNumber: 1, isLast: true }];
    }
    
    // ------------------------------------------------------------------
    // الحالة العادية: عدة صفحات (كما في الكود الأصلي)
    // ------------------------------------------------------------------
    const pages = [];
    let grandTotalUsadCharges = 0, grandTotalUsadTaxes = 0, grandTotalEgpCharges = 0, grandTotalEgpTaxes = 0;
    
    for (let i = 0; i < allRows.length; i += rowsPerPage) {
        const pageRows = allRows.slice(i, i + rowsPerPage);
        let pageBody = '';
        pageRows.forEach(row => pageBody += row.outerHTML);
        
        const pageTotal = calculateRowsTotal(pageRows);
        grandTotalUsadCharges += pageTotal.usadCharges;
        grandTotalUsadTaxes   += pageTotal.usadTaxes;
        grandTotalEgpCharges  += pageTotal.egpCharges;
        grandTotalEgpTaxes    += pageTotal.egpTaxes;
        
        // صف إجمالي الصفحة
        const totalRow = `<tr class="page-total-row" style="background-color: #e8f4f8; font-weight: bold;">
            <td colspan="6" style="text-align: left;">إجمالي الصفحة</td>
            <td>${pageTotal.usadCharges.toFixed(2)}</td>
            <td>${pageTotal.usadTaxes.toFixed(2)}</td>
            <td>${pageTotal.egpCharges.toFixed(2)}</td>
            <td>${pageTotal.egpTaxes.toFixed(2)}</td>
            <td>-</td>
        </tr>`;
        pageBody += totalRow;
        
        const pageNumber = Math.floor(i / rowsPerPage) + 1;
        const totalPages = Math.ceil(allRows.length / rowsPerPage);
        const isLast = (pageNumber === totalPages);
        
        // إضافة صف الإجمالي الكلي فقط للصفحة الأخيرة
        if (isLast) {
            const grandTotalRow = `<tr class="grand-total-row" style="background-color: #d1ecf1; font-weight: bold;">
                <td colspan="6" style="text-align: left;">الإجمالي الكلي</td>
                <td>${grandTotalUsadCharges.toFixed(2)}</td>
                <td>${grandTotalUsadTaxes.toFixed(2)}</td>
                <td>${grandTotalEgpCharges.toFixed(2)}</td>
                <td>${grandTotalEgpTaxes.toFixed(2)}</td>
                <td>-</td>
            </tr>`;
            pageBody += grandTotalRow;
        }
        
        let pageFullHtml = beforeTableHtml + pageBody + afterTableHtml;
        const footerNote = `<div style="text-align: left; direction: ltr; font-size: 0.7em; margin-top: 15px; color: #666;">صفحة ${pageNumber} من ${totalPages}</div>`;
        pageFullHtml += footerNote;
        if (isLast && footerHtml) pageFullHtml += footerHtml;
        
        pages.push({ html: pageFullHtml, pageTotal: pageTotal, pageNumber, isLast });
    }
    return pages;
}

// دالة إنشاء HTML للتقرير المفصل
function generateReportHTML(invoices, reportInfo, logoBase64) {
    const { fromDate, toDate, lineOperatorsText, totals, count } = reportInfo;
	    const credits = reportInfo.totals.credits || [];
    const currentDate = new Date().toISOString().slice(0,10).replace(/-/g, '/');
    
    const logoSrc = logoBase64 || '';
    const logoHtml = logoSrc 
        ? `<img src="${logoSrc}" style="width:100%; height:100%; object-fit: cover; border-radius: 50%;">`
        : '<i class="fas fa-ship" style="font-size: 2.5em; color: #1e3c72;"></i>';
    
    let rows = '';
    invoices.forEach((inv, idx) => {
        const finalNum = inv['final-number'] || '';
        const invoiceDate = (inv['finalized-date'] || inv['created'] || '').slice(0,10).replace(/-/g, '/');
        const vessel = inv['key-word1'] || '-';
        const voyageDate = (inv['flex-date-02'] || '').slice(0,10).replace(/-/g, '/');
        const currency = inv['currency'] || 'EGP';
        const exchangeRate = parseFloat(inv['flex-string-06']) || 48.0215;
        const martyr = finalNum.startsWith('P') ? 0 : 5;
        const total = (inv['total-total'] || 0) + martyr;
        
        let usadAmount = '-', usadTax = '-', egpAmount = '-', egpTax = '-', finalDisplay = '';
        if (currency === 'USAD') {
            usadAmount = ((inv['total-charges'] || 0) / exchangeRate).toFixed(2);
            usadTax = ((inv['total-taxes'] || 0) / exchangeRate).toFixed(2);
            finalDisplay = (total / exchangeRate).toFixed(2) + ' USAD';
        } else {
            egpAmount = (inv['total-charges'] || 0).toFixed(2);
            egpTax = (inv['total-taxes'] || 0).toFixed(2);
            finalDisplay = total.toFixed(2) + ' EGP';
        }
        
        rows += `<tr>
            <td>${idx+1}</td>
            <td>${finalNum}</td>
            <td>${invoiceDate}</td>
            <td>${vessel}</td>
            <td>${voyageDate}</td>
            <td>${currency}</td>
            <td>${usadAmount !== '-' ? usadAmount : '-'}</td>
            <td>${usadTax !== '-' ? usadTax : '-'}</td>
            <td>${egpAmount !== '-' ? egpAmount : '-'}</td>
            <td>${egpTax !== '-' ? egpTax : '-'}</td>
            <td>${finalDisplay}</td>
        </tr>`;
    });

    return `<!DOCTYPE html>
    <html dir="rtl">
    <head>
        <meta charset="UTF-8">
        <title>تقرير الفواتير المحددة</title>
		<style>
			body { font-family: 'Segoe UI', Tahoma, sans-serif; margin: 0; padding: 20px; direction: rtl; background: white; }
			.report-header { background: linear-gradient(135deg, #1e3c72, #2a5298) !important; color: white !important; padding: 20px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; }
			.report-header * { color: white !important; }
			.logo-area { display: flex; align-items: center; gap: 15px; }
			.logo-placeholder { width: 70px; height: 70px; background: white; border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 3px solid #ffd700; overflow: hidden; }
			.company-title h1 { font-size: 1.3em; margin: 0; }
			.company-title p { margin: 5px 0 0; font-size: 0.8em; }
			.tax-info { font-size: 0.9em; background: rgba(255,255,255,0.2); padding: 8px 15px; border-radius: 8px; }
			.report-info { background: #f8f9fa; padding: 12px 20px; display: flex; flex-wrap: wrap; gap: 15px; border-bottom: 1px solid #ddd; }
			.report-table { width: 100%; border-collapse: collapse; margin: 15px 0; font-size: 0.75em; }
			.report-table th, .report-table td { border: 1px solid #aaa; padding: 8px 4px; text-align: center; }
			.report-table th { background: #4361ee; color: white; }
			.total-row { background: #e8f4f8; }
			.page-total-row { background-color: #e8f4f8; }
			.grand-total-row { background-color: #d1ecf1; }
			.summary-section { display: flex; flex-wrap: wrap; gap: 20px; margin-top: 20px; }
			.summary-box { flex: 1; border-right: 4px solid #4361ee; background: #f8f9fa; padding: 12px; border-radius: 8px; }
			.summary-row { display: flex; justify-content: space-between; padding: 5px 0; border-bottom: 1px dashed #ccc; }
			.summary-row.total { color: #1e3c72; border-bottom: none; }
			.summary-row span:last-child { white-space: nowrap; direction: ltr; text-align: left; font-family: monospace; font-size: 0.85em; }
			.report-footer { text-align: center; margin-top: 20px; padding: 10px; background: #1e3c72; color: white; font-size: 0.7em; }
			@media print { body { padding: 0; } }
			
			/* ✅ جعل جميع الأرقام في الجدول عريضة */
			.report-table td {
				font-weight: bold;
			}
			
			/* ✅ جعل أرقام الملخص عريضة وأكبر قليلاً */
			.summary-box .summary-row span:last-child {
				font-weight: bold;
				font-size: 1.1em;
			}
		</style>
    </head>
    <body>
        <div class="report-header">
            <div class="logo-area">
                <div class="logo-placeholder">${logoHtml}</div>
                <div class="company-title">
                    <h1>شركة دمياط لتداول الحاويات و البضائع</h1>
                    <p>دمياط - المنطقة الحرة - ميناء دمياط | هاتف: 0572290103</p>
                </div>
            </div>
            <div class="tax-info"><i class="fas fa-building"></i> الرقم الضريبي: 100/221/823</div>
        </div>
        <div class="report-info">
            <span><strong>تقرير الفواتير المحددة</strong></span>
            <span><strong>الخط الملاحي:</strong> ${lineOperatorsText}</span>
            ${fromDate && toDate ? `<span><strong>الفترة:</strong> من ${fromDate} إلى ${toDate}</span>` : ''}
            <span><strong>تاريخ التقرير:</strong> ${currentDate}</span>
            <span><strong>عدد الفواتير:</strong> ${count}</span>
        </div>
        <table class="report-table">
            <thead><tr><th>م</th><th>رقم الفاتورة</th><th>تاريخ الفاتورة</th><th>اسم السفينة</th><th>تاريخ الرحلة</th><th>العملة</th><th>المبلغ (USAD)</th><th>الضريبة (USAD)</th><th>المبلغ (EGP)</th><th>الضريبة (EGP)</th><th>الإجمالي النهائي</th></tr></thead>
            <tbody>${rows}
            ${credits.map((c, i) => 
                '<tr style="background: rgba(247,37,133,0.05);">' +
                '<td>' + (invoices.length + i + 1) + '</td>' +
                '<td style="color:#f72585; font-weight:bold;">' + (c.finalNumber || c.draftNumber || c.serial || '-') + '</td>' +
                '<td>' + (c.date || '').replace(/-/g, '/') + '</td>' +
                '<td style="color:#f72585;">إشعار خصم</td>' +
                '<td>-</td>' +
                '<td>' + (c.currency || 'EGP') + '</td>' +
                '<td>' + (c.currency === 'USAD' ? (-c.displayAmount || 0).toFixed(2) : '-') + '</td>' +
                '<td>' + (c.currency === 'USAD' ? (-c.displayTax || 0).toFixed(2) : '-') + '</td>' +
                '<td>' + (c.currency !== 'USAD' ? (-c.displayAmount || 0).toFixed(2) : '-') + '</td>' +
                '<td>' + (c.currency !== 'USAD' ? (-c.displayTax || 0).toFixed(2) : '-') + '</td>' +
                '<td style="color:#f72585; font-weight:bold;">' + (-(c.displayAmount + c.displayTax) || 0).toFixed(2) + ' ' + (c.currency === 'USAD' ? 'USAD' : 'EGP') + '</td>' +
                '</tr>'
            ).join('')}
			</tbody>
        </table>
        
        <div class="summary-section">
            <div class="summary-box"><h4>📊 ملخص العملة USAD</h4>
				<div class="summary-row"><span>إجمالي المبلغ (USAD):</span><span style="font-weight: bold; font-size: 1.1em;">${totals.usadCharges.toFixed(2)} دولار</span></div>
				<div class="summary-row"><span>إجمالي الضريبة (USAD):</span><span style="font-weight: bold; font-size: 1.1em;">${totals.usadTaxes.toFixed(2)} دولار</span></div>
				<div class="summary-row total"><span>الإجمالي الكلي (USAD):</span><span style="font-weight: bold; font-size: 1.1em;">${totals.usadTotal.toFixed(2)} دولار</span></div>
            </div>
            <div class="summary-box"><h4>📊 ملخص العملة EGP</h4>
				<div class="summary-row"><span>إجمالي المبلغ (EGP):</span><span style="font-weight: bold; font-size: 1.1em;">${totals.egpCharges.toFixed(2)} جنيه</span></div>
				<div class="summary-row"><span>إجمالي الضريبة (EGP):</span><span style="font-weight: bold; font-size: 1.1em;">${totals.egpTaxes.toFixed(2)} جنيه</span></div>
				<div class="summary-row total"><span>الإجمالي الكلي (EGP):</span><span style="font-weight: bold; font-size: 1.1em;">${totals.egpTotal.toFixed(2)} جنيه</span></div>
            </div>
        </div>
        
        <div class="report-footer">
            <p>شكراً لتعاملكم مع شركة دمياط لتداول الحاويات و البضائع</p>
            <p>تم إنشاء هذا التقرير إلكترونياً - تاريخ الطباعة: ${currentDate}</p>
        </div>
    </body>
    </html>`;
}

// ============================================
// تصدير تقرير مفصل للفواتير المحددة
// ============================================
async function exportSelectedReport() {
    if (selectedInvoices.size === 0) {
        showNotification('لم يتم تحديد أي فواتير', 'warning');
        return;
    }

    const selectedInvoicesData = [];
    for (let idx of selectedInvoices) {
        if (idx >= 0 && idx < invoicesData.length) {
            selectedInvoicesData.push(invoicesData[idx]);
        }
    }

    if (selectedInvoicesData.length === 0) {
        showNotification('لا توجد بيانات للفواتير المحددة', 'error');
        return;
    }

    // ترتيب الفواتير حسب الرقم التسلسلي الفعلي
    selectedInvoicesData.sort((a, b) => {
        const numA = getInvoiceSerialNumber(a['final-number']);
        const numB = getInvoiceSerialNumber(b['final-number']);
        return numA - numB;
    });

    const dateFromElem = document.getElementById('searchDateFrom');
    const dateToElem = document.getElementById('searchDateTo');
    let fromDate = dateFromElem?.value || '';
    let toDate = dateToElem?.value || '';
    if (fromDate && toDate) {
        fromDate = fromDate.replace(/-/g, '/');
        toDate = toDate.replace(/-/g, '/');
    }

    const lineOperators = [...new Set(selectedInvoicesData.map(inv => inv['contract-customer-id']).filter(op => op))];
    const lineOperatorsText = lineOperators.length ? lineOperators.join(', ') : 'الكل';

    let totals = {
        usadCharges: 0, usadTaxes: 0, usadTotal: 0,
        egpCharges: 0, egpTaxes: 0, egpTotal: 0,
        grandTotal: 0
    };

    selectedInvoicesData.forEach(inv => {
        const currency = inv['currency'] || 'EGP';
        const exchangeRate = parseFloat(inv['flex-string-06']) || 48.0215;
        const martyr = (inv['final-number'] || '').startsWith('P') ? 0 : 5;
        const total = (inv['total-total'] || 0) + martyr;

        if (currency === 'USAD') {
            totals.usadCharges += (inv['total-charges'] || 0) / exchangeRate;
            totals.usadTaxes += (inv['total-taxes'] || 0) / exchangeRate;
            totals.usadTotal += total / exchangeRate;
        } else {
            totals.egpCharges += (inv['total-charges'] || 0);
            totals.egpTaxes += (inv['total-taxes'] || 0);
            totals.egpTotal += total;
        }
        totals.grandTotal += total;
    });

    // التأكد من تحميل الشعار
    if (!companyLogoBase64) {
        await loadLogoFromDrive();
    }
	
	    // ✅ تجميع إشعارات الخصم لنفس العملاء
    let creditItems = [];

    // ✅ ترتيب إشعارات الخصم حسب التاريخ (الأقدم أولاً)
    creditData.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

    if (typeof creditData !== 'undefined' && creditData.length === 0) {
        await loadCreditDataFromDrive();
    }

    if (typeof creditData !== 'undefined' && creditData.length > 0) {
        // جمع معرفات العملاء من الفواتير المحددة
        const customerIds = [...new Set(selectedInvoicesData.map(inv =>
            (inv['payee-customer-id'] || '').toLowerCase()
        ).filter(id => id))];

        // ✅ تحديد نطاق التاريخ من الفواتير المحددة
        const invDates = selectedInvoicesData.map(inv => 
            (inv['finalized-date'] || inv['created'] || '').slice(0, 10)
        ).filter(d => d);
        const minDate = invDates.length ? invDates.sort()[0] : '';
        const maxDate = invDates.length ? invDates.sort()[invDates.length - 1] : '';

        // فلترة إشعارات الخصم (حسب العميل + حسب التاريخ)
        creditItems = creditData.filter(c => {
            if (!c.customerId) return false;
            const matchCustomer = customerIds.some(cid => c.customerId.toLowerCase().includes(cid));
            if (!matchCustomer) return false;
            
            // فلترة حسب التاريخ إن وجد
            const creditDate = (c.date || '').slice(0, 10);
            if (!creditDate) return true; // إذا لم يكن له تاريخ، يظهر
            if (minDate && creditDate < minDate) return false;
            if (maxDate && creditDate > maxDate) return false;
            return true;
        });
    }

    // إنشاء HTML الكامل (مع بطاقات الإجماليات)
    // ✅ إضافة creditItems إلى كائن totals
    totals.credits = creditItems;
	
	    // ✅ تحديث الإجماليات بعد خصم إشعارات الخصم
    creditItems.forEach(c => {
        const amount = c.displayAmount || 0;
        const tax = c.displayTax || 0;
        const total = amount + tax;
        
        if (c.currency === 'USAD') {
            totals.usadCharges -= amount;
            totals.usadTaxes -= tax;
            totals.usadTotal -= total;
        } else {
            totals.egpCharges -= amount;
            totals.egpTaxes -= tax;
            totals.egpTotal -= total;
        }
        totals.grandTotal -= total;
    });

    const reportHtmlWithSummary = generateReportHTML(selectedInvoicesData, {
        fromDate, toDate,
        lineOperatorsText,
        totals,
        count: selectedInvoicesData.length
    }, companyLogoBase64);

    // إنشاء HTML بدون بطاقات الإجماليات (لـ PDF فقط)
    let reportHtmlWithoutSummary = reportHtmlWithSummary;
    reportHtmlWithoutSummary = reportHtmlWithoutSummary.replace(/<div class="summary-section">[\s\S]*?<\/div>\s*<\/div>\s*<div class="report-footer">/, '<div class="report-footer">');

    // عرض المعاينة مع النسخة الكاملة (لشاشة المعاينة والطباعة)
    showReportPreview(reportHtmlWithSummary, reportHtmlWithoutSummary);
}

// ============================================
// عرض التقرير في نافذة معاينة (Modal)
// ============================================
// ============================================
// عرض التقرير في نافذة معاينة (Modal)
// ============================================
function showReportPreview(reportHtmlWithSummary, reportHtmlWithoutSummary) {
    // إزالة أي نافذة معاينة سابقة
    const existingModal = document.getElementById('reportPreviewModal');
    if (existingModal) {
        existingModal.remove();
    }

    // إنشاء النافذة المنبثقة الرئيسية
    const modal = document.createElement('div');
    modal.id = 'reportPreviewModal';
    modal.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0,0,0,0.7);
        z-index: 99999;
        display: flex;
        justify-content: center;
        align-items: center;
        direction: rtl;
    `;
    
    // إنشاء محتوى النافذة الداخلي
    const modalContent = document.createElement('div');
    modalContent.id = 'reportPreviewModalContent';
    modalContent.style.cssText = `
        background: white;
        width: 90%;
        max-width: 1200px;
        height: 90%;
        border-radius: 12px;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        box-shadow: 0 10px 30px rgba(0,0,0,0.3);
        position: relative;
    `;
    
    // إنشاء رأس النافذة
    const modalHeader = document.createElement('div');
    modalHeader.style.cssText = `
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 12px 20px;
        background: #1e3c72;
        color: white;
        border-bottom: 1px solid #2a5298;
    `;
    modalHeader.innerHTML = `
        <h3 style="margin:0;"><i class="fas fa-file-pdf"></i> معاينة التقرير</h3>
        <div>
            <button id="printReportBtn" class="btn-preview" style="background:#10b981; margin-left:10px;"><i class="fas fa-print"></i> طباعة</button>
            <button id="downloadReportPdfBtn" class="btn-preview" style="background:#4361ee; margin-left:10px;"><i class="fas fa-download"></i> تحميل PDF</button>
            <button id="closePreviewBtn" class="btn-preview" style="background:#e63946;"><i class="fas fa-times"></i> إغلاق</button>
        </div>
    `;
    
    // إضافة الأنماط للأزرار
    const style = document.createElement('style');
    style.textContent = `
        .btn-preview {
            border: none;
            color: white;
            padding: 8px 16px;
            border-radius: 6px;
            cursor: pointer;
            font-size: 0.85em;
            transition: all 0.2s;
        }
        .btn-preview:hover {
            transform: scale(1.02);
            opacity: 0.9;
        }
        .report-content {
            flex: 1;
            overflow: auto;
            padding: 20px;
            background: #f0f2f5;
        }
        .report-content > div {
            max-width: 1100px;
            margin: 0 auto;
            background: white;
            box-shadow: 0 2px 8px rgba(0,0,0,0.1);
        }
    `;
    modalContent.appendChild(style);
    
    // إنشاء منطقة عرض التقرير
    const contentArea = document.createElement('div');
    contentArea.className = 'report-content';
    contentArea.innerHTML = reportHtmlWithSummary;
    
    // تجميع النافذة
    modalContent.appendChild(modalHeader);
    modalContent.appendChild(contentArea);
    modal.appendChild(modalContent);
    document.body.appendChild(modal);
    
    // إضافة شريط تقدم مخصص داخل النافذة (وليس في body)
    let progressContainer = null;
    let progressMessage = null;
    
    function showProgressInsideModal(message, percentage) {
        if (!progressContainer) {
            progressContainer = document.createElement('div');
            progressContainer.id = 'modalProgressContainer';
            progressContainer.style.cssText = `
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 4px;
                background: #e0e0e0;
                z-index: 1000;
                display: none;
            `;
            
            const progressBar = document.createElement('div');
            progressBar.id = 'modalProgressBar';
            progressBar.style.cssText = `
                height: 100%;
                background: linear-gradient(90deg, #0F9D58, #0B7D44);
                width: 0%;
                transition: width 0.3s ease;
            `;
            progressContainer.appendChild(progressBar);
            
            progressMessage = document.createElement('div');
            progressMessage.id = 'modalProgressMessage';
            progressMessage.style.cssText = `
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                background: rgba(0,0,0,0.85);
                color: white;
                padding: 15px 30px;
                border-radius: 50px;
                z-index: 1001;
                display: none;
                font-size: 1em;
                white-space: nowrap;
                box-shadow: 0 5px 20px rgba(0,0,0,0.3);
            `;
            
            modalContent.appendChild(progressContainer);
            modalContent.appendChild(progressMessage);
        }
        
        progressContainer.style.display = 'block';
        progressMessage.style.display = 'block';
        progressContainer.querySelector('#modalProgressBar').style.width = percentage + '%';
        progressMessage.innerHTML = `<i class="fas fa-spinner fa-spin"></i> ${message}`;
        
        if (percentage >= 100) {
            setTimeout(() => {
                if (progressContainer) progressContainer.style.display = 'none';
                if (progressMessage) progressMessage.style.display = 'none';
            }, 1500);
        }
    }
    
    function hideProgressInsideModal() {
        if (progressContainer) progressContainer.style.display = 'none';
        if (progressMessage) progressMessage.style.display = 'none';
    }
    
    // إغلاق النافذة
    document.getElementById('closePreviewBtn').onclick = () => {
        modal.remove();
    };
    
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            modal.remove();
        }
    });
    
    // طباعة
    document.getElementById('printReportBtn').onclick = () => {
        const printWindow = window.open('', '_blank', 'width=1100,height=800');
        printWindow.document.write(reportHtmlWithSummary);
        printWindow.document.close();
        printWindow.focus();
        setTimeout(() => printWindow.print(), 500);
    };
    
    // تصدير PDF
    document.getElementById('downloadReportPdfBtn').onclick = async () => {
        if (typeof window.jspdf === 'undefined' || typeof window.html2canvas === 'undefined') {
            showNotification('مكتبات PDF غير متوفرة، يرجى تحديث الصفحة', 'error');
            return;
        }
        
        showProgressInsideModal('جاري إنشاء التقرير...', 10);
        
        try {
            const pages = splitReportIntoPages(reportHtmlWithoutSummary, 15);
            if (pages.length === 0) {
                showNotification('لا توجد بيانات للتقرير', 'error');
                return;
            }
            
            const { jsPDF } = window.jspdf;
            const pdf = new jsPDF({
                orientation: 'landscape',
                unit: 'mm',
                format: 'a4',
                compress: true
            });
            
            const margin = 10;
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const contentWidth = pdfWidth - (margin * 2);
            
            for (let idx = 0; idx < pages.length; idx++) {
                const pageHtml = pages[idx].html;
                
                const tempDiv = document.createElement('div');
                tempDiv.style.position = 'absolute';
                tempDiv.style.left = '-9999px';
                tempDiv.style.top = '-9999px';
                tempDiv.style.width = '1100px';
                tempDiv.style.background = 'white';
                tempDiv.style.padding = '20px';
                tempDiv.style.direction = 'rtl';
                tempDiv.innerHTML = pageHtml;
                document.body.appendChild(tempDiv);
                
                await new Promise(resolve => setTimeout(resolve, 150));
                
                const canvas = await html2canvas(tempDiv, {
                    scale: 2.2,
                    backgroundColor: '#ffffff',
                    logging: false,
                    useCORS: true,
                    windowWidth: tempDiv.scrollWidth,
                    windowHeight: tempDiv.scrollHeight
                });
                
                const imgData = canvas.toDataURL('image/jpeg', 0.9);
                const imgHeight = (canvas.height * contentWidth) / canvas.width;
                
                if (idx > 0) pdf.addPage();
                pdf.addImage(imgData, 'JPEG', margin, margin, contentWidth, imgHeight);
                
                document.body.removeChild(tempDiv);
                
                showProgressInsideModal(`جاري إنشاء الصفحة ${idx + 1} من ${pages.length}...`, Math.round(((idx + 1) / pages.length) * 100));
            }
            
            const fileName = `تقرير_فواتير_${new Date().toISOString().slice(0,19).replace(/:/g, '-')}.pdf`;
            pdf.save(fileName);
            showNotification(`تم تصدير التقرير (${pages.length} صفحات) بنجاح`, 'success');
            
        } catch (err) {
            console.error(err);
            showNotification('حدث خطأ في تصدير PDF', 'error');
        } finally {
            hideProgressInsideModal();
        }
    };
}
async function exportReportAsProfessionalPDF(reportHtml, reportTitle) {
    const pages = splitReportIntoPages(reportHtml, 15);
    if (pages.length === 0) {
        showNotification('لا توجد بيانات للتقرير', 'error');
        return;
    }
    if (typeof window.jspdf === 'undefined' || typeof window.html2canvas === 'undefined') {
        showNotification('مكتبات PDF غير متوفرة', 'error');
        return;
    }
    showProgress('جاري إنشاء التقرير...', 10);
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
    const margin = 10;
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const contentWidth = pdfWidth - (margin * 2);
    
    try {
        for (let idx = 0; idx < pages.length; idx++) {
            const pageHtml = pages[idx].html;
            const tempDiv = document.createElement('div');
            tempDiv.style.position = 'absolute';
            tempDiv.style.left = '-9999px';
            tempDiv.style.top = '-9999px';
            tempDiv.style.width = '1100px';
            tempDiv.style.background = 'white';
            tempDiv.style.padding = '20px';
            tempDiv.style.direction = 'rtl';
            tempDiv.innerHTML = pageHtml;
            document.body.appendChild(tempDiv);
            
            await new Promise(resolve => setTimeout(resolve, 150));
            const canvas = await html2canvas(tempDiv, {
                scale: 2.2,
                backgroundColor: '#ffffff',
                logging: false,
                useCORS: true,
                windowWidth: tempDiv.scrollWidth,
                windowHeight: tempDiv.scrollHeight
            });
            
            const imgData = canvas.toDataURL('image/jpeg', 0.9);
            const imgHeight = (canvas.height * contentWidth) / canvas.width;
            if (idx > 0) pdf.addPage();
            pdf.addImage(imgData, 'JPEG', margin, margin, contentWidth, imgHeight);
            document.body.removeChild(tempDiv);
        }
        const fileName = `${reportTitle}_${new Date().toISOString().slice(0,19).replace(/:/g, '-')}.pdf`;
        pdf.save(fileName);
        showNotification(`تم تصدير التقرير (${pages.length} صفحات) بنجاح`, 'success');
    } catch (err) {
        console.error(err);
        showNotification('حدث خطأ في تصدير PDF', 'error');
    } finally {
        hideProgress();
    }
}


async function exportDirectPDF() {
    if (selectedInvoices.size === 0) {
        showNotification('لم يتم تحديد أي فواتير', 'warning');
        return;
    }
    // جمع الفواتير المحددة وبناء HTML (نفس الكود الموجود في exportSelectedReport)
    // ... (انسخ الكود من exportSelectedReport حتى إنشاء reportHtmlWithoutSummary)
    // ثم:
    await exportReportAsProfessionalPDF(reportHtmlWithoutSummary, 'تقرير_فواتير');
}

// ============================================
// نظام التحديث التلقائي (Auto Refresh)
// ============================================

// ========== دوال التحديث التلقائي (النسخة النهائية الموحدة) ==========
let refreshIntervalId = null;
let currentRefreshEnabled = false;
let currentRefreshMinutes = 30;

// تحديث واجهة الحالة داخل النافذة
