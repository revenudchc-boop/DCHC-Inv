/* manager = every invoice, no admin screen, no payment recording. The pay button shows the status but does nothing. */
function __dchcIsManager() { try { return !!(window.DCHC && window.DCHC.me && window.DCHC.me.userType === 'manager'); } catch (e) { return false; } }
/* Ported from the old DCHC-Inv script.js (invoice window, print, Excel, PDF, container details). Data comes from the API through legacy-glue.js. */
const COMPANY_INFO = {
    name: 'شركة دمياط لتداول الحاويات و البضائع',
    nameEn: 'Damietta Container & Cargo Handling Company',
    address: 'دمياط - المنطقة الحرة - ميناء دمياط',
    phone: '0572290103',
    email: 'revenue@dchc-egdam.com',
    taxNumber: '100/221/823',
    logo: '<i class="fas fa-ship"></i>',
    baseUrl: (window.DCHC_SITE_URL || (location.origin + location.pathname.replace(/[^/]*$/, '')))
};

function formatNumberWithCommas(number) {
    if (number === null || number === undefined || isNaN(number)) return '0';
    
    // تحويل الرقم إلى نص وتقسيمه إلى أجزاء
    let parts = number.toString().split('.');
    
    // إضافة فواصل الألف للجزء الصحيح
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    
    // إرجاع الرقم مع الفواصل
    return parts.join('.');
}
function _pushChargeLine(group, c, storageDays) {
    if (!c.containerNumbers || c.containerNumbers.length === 0) return;
    if (!group.lines) group.lines = [];
    group.lines.push({
        container: c.containerNumbers[0],
        from: c['event-performed-from'] || '-',
        to: c['event-performed-to'] || '-',
        days: storageDays,
        amount: c.amount || 0,
        rate: c['rate-billed'] || 0
    });
}

function _fmtDay(v) {
    return (v === undefined || v === null || v === '') ? '-' : String(v).split('T')[0];
}

// صفوف شاشة تفاصيل الحاويات: مرتبة بالحاوية ثم التاريخ (سطر لكل فترة)
function buildContainerDetails(charge, isPostponed) {
    // الفواتير الآجلة فقط: سطر لكل (حاوية + فترة). النقدية تبقى كما كانت تماماً
    if (isPostponed === true && charge.lines && charge.lines.length > 0) {
        const lines = charge.lines.slice().sort((a, b) =>
            String(a.container).localeCompare(String(b.container)) || String(a.from).localeCompare(String(b.from)));
        const rows = [];
        let i = 0;
        while (i < lines.length) {
            let j = i;
            while (j < lines.length && lines[j].container === lines[i].container) j++;
            for (let k = i; k < j; k++) {
                rows.push({ containerNumber: lines[k].container, eventFrom: _fmtDay(lines[k].from), eventTo: _fmtDay(lines[k].to), days: lines[k].days, amount: lines[k].amount, rate: lines[k].rate });
            }
            i = j;
        }
        return rows;
    }
    // السلوك الأصلي (النقدي، أو آجل بلا lines)
    return (charge.containerNumbers || []).map((container, idx) => {
        const dateInfo = charge.dates && charge.dates[idx] ? charge.dates[idx] : {
            from: charge['event-performed-from'] || '-',
            to: charge['event-performed-to'] || '-',
            days: charge['storage-days'] || 1
        };
        return { containerNumber: container, eventFrom: dateInfo.from, eventTo: dateInfo.to, days: dateInfo.days };
    });
}

// ============================================
// [وصف التعريفة] التعريفة اللي معلم عليها Full (زي DPAAMTRAN40F27) وصفها في بيانات 2027 متسجل empty
function _tariffFullDescription(c) {
    const desc = c.description || '';
    const tariff = String(c.tariff || '');
    if (/F\d{2}$/.test(tariff) && /empty/i.test(desc)) return desc.replace(/empty/i, 'Full');
    return desc;
}

// دوال تجميع المصاريف للفواتير النقدية (العدد = عدد البنود)
// ============================================
function groupCashCharges(charges) {
    const sortedCharges = [...charges].sort((a, b) => (a['event-type-id'] || '').localeCompare(b['event-type-id'] || ''));
    const grouped = [], map = new Map();
    
    sortedCharges.forEach(c => {
        const key = `${_tariffFullDescription(c)}-${c['event-type-id'] || ''}-${c['storage-days'] || 1}`;
        const storageDays = c['storage-days'] || 1;
        
        if (map.has(key)) {
            const ex = map.get(key);
            // ✅ لخدمة EMER_STORAGE نجمع الكميات الأصلية، وإلا نضيف 1
            if (c['event-type-id'] === 'EMER_STORAGE') {
                ex.quantity += (c.quantity || 1);
            } else {
                ex.quantity += 1;
            }
            ex.amount += (c.amount || 0);
            if (c.containerNumbers?.length) {
                c.containerNumbers.forEach(cont => {
                    if (!ex.containerNumbers.includes(cont)) ex.containerNumbers.push(cont);
                });
            }
            if (c['event-performed-from'] || c['event-performed-to']) {
                ex.dates.push({
                    from: c['event-performed-from'] || '-',
                    to: c['event-performed-to'] || '-',
                    days: storageDays
                });
            }
        } else {
            // ✅ تحديد الكمية الابتدائية: للـ EMER_STORAGE نستخدم الكمية الأصلية، وإلا 1
            let initialQuantity = 1;
            if (c['event-type-id'] === 'EMER_STORAGE') {
                initialQuantity = c.quantity || 1;
            }
            
            const newC = {
                ...c,
                quantity: initialQuantity,
                containerNumbers: [...(c.containerNumbers || [])],
                totalStorageDays: storageDays,
                dates: []
            };
            if (c['event-performed-from'] || c['event-performed-to']) {
                newC.dates.push({
                    from: c['event-performed-from'] || '-',
                    to: c['event-performed-to'] || '-',
                    days: storageDays
                });
            }
            map.set(key, newC);
            grouped.push(newC);
        }
    });
    return grouped;
}

// ============================================
// دوال تجميع المصاريف للفواتير الآجلة (العدد = مجموع الكميات)
// ============================================
function groupPostponedCharges(charges) {
    const sortedCharges = [...charges].sort((a, b) => (a['event-type-id'] || '').localeCompare(b['event-type-id'] || ''));
    const grouped = [], map = new Map();
    sortedCharges.forEach(c => {
        const key = `${_tariffFullDescription(c)}-${c['event-type-id'] || ''}`;
        const storageDays = c['storage-days'] || 1;
        if (map.has(key)) {
            const ex = map.get(key);
            _pushChargeLine(ex, c, storageDays);
            ex.quantity += c.quantity; // جمع الكميات الفعلية
            ex.totalStorageDays += storageDays;
            ex.amount += (c.amount || 0);
            if (c.containerNumbers?.length) c.containerNumbers.forEach(cont => { if (!ex.containerNumbers.includes(cont)) ex.containerNumbers.push(cont); });
            if (c['event-performed-from'] || c['event-performed-to']) ex.dates.push({ from: c['event-performed-from'] || '-', to: c['event-performed-to'] || '-', days: storageDays });
        } else {
            const newC = { ...c, containerNumbers: [...(c.containerNumbers || [])], totalStorageDays: storageDays, dates: [] };
            _pushChargeLine(newC, c, storageDays);
            if (c['event-performed-from'] || c['event-performed-to']) newC.dates.push({ from: c['event-performed-from'] || '-', to: c['event-performed-to'] || '-', days: storageDays });
            map.set(key, newC);
            grouped.push(newC);
        }
    });
    return grouped;
}
window.exportContainerDetails = async function(groupIndex) {
    const inv = invoicesData[selectedInvoiceIndex];
    if (!inv) return;
    const finalNum = inv['final-number'] || '';
    const isPostponed = finalNum.startsWith('P') || finalNum.startsWith('p');
    const grouped = isPostponed ? groupPostponedCharges(inv.charges || []) : groupCashCharges(inv.charges || []);
    const charge = grouped[groupIndex];
    if (!charge?.containerNumbers?.length) return;

    showProgress('جاري تجهيز بيانات التصدير...', 30);
    const exRate = inv['flex-string-06'] || 48.0215;
    const currency = inv['currency'] || 'EGP';
    const exportData = [
        ['تقرير تفاصيل الحاويات'],
        ['الفاتورة: ' + (inv['final-number'] || 'غير محدد')],
        ['الوصف: ' + (charge.description || 'بند غير محدد')],
        ['تاريخ التقرير: ' + new Date().toLocaleDateString('ar-EG')],
        [],
        ['معلومات الفاتورة:'],
        ['رقم الفاتورة:', inv['final-number'] || '-'],
        ['رقم المسودة:', inv['draft-number'] || '-'],
        ['العميل:', inv['payee-customer-id'] || '-'],
        ['السفينة:', inv['key-word1'] || '-'],
        ['رقم البوليصة:', inv['key-word2'] || '-'],
        ['سعر الصرف:', exRate.toFixed(4)],
        [],
        ['م', 'رقم الحاوية', 'التاريخ من', 'التاريخ إلى', 'عدد الأيام', 'سعر الوحدة', 'المبلغ', 'العملة']
    ];

    let totalAmount = 0;
    const _isUsd = isPostponed && currency === 'USAD';
    const _rate = Number(exRate) || 48.0215;
    if (isPostponed && charge.lines && charge.lines.length > 0) {
        // [تعديل] (آجل فقط) سطر لكل (حاوية + فترة) بمبلغه الفعلي
        buildContainerDetails(charge, true).forEach((r, idx) => {
            const line = { amount: r.amount, rate: r.rate };
            const amt = _isUsd ? (line.amount || 0) / _rate : (line.amount || 0);
            totalAmount += parseFloat(amt.toFixed(2));
            exportData.push([
                (idx + 1).toString(), r.containerNumber, r.eventFrom, r.eventTo, String(r.days),
                (line.rate || 0).toFixed(2), amt.toFixed(2), _isUsd ? 'USD' : 'EGP'
            ]);
        });
    } else {
        charge.containerNumbers.forEach((container, idx) => {
            const dateInfo = charge.dates?.[idx] || { from: charge['event-performed-from'] || '-', to: charge['event-performed-to'] || '-', days: charge['storage-days'] || 1 };
            let amountPerContainer;
            if (isPostponed && currency === 'USAD') amountPerContainer = (charge.amount / exRate / charge.containerNumbers.length).toFixed(2);
            else amountPerContainer = (charge.amount / charge.containerNumbers.length).toFixed(2);
            totalAmount += parseFloat(amountPerContainer);
            exportData.push([
                (idx + 1).toString(), container, dateInfo.from, dateInfo.to, dateInfo.days.toString(),
                (charge['rate-billed'] || 0).toFixed(2), amountPerContainer,
                (isPostponed && currency === 'USAD') ? 'USD' : 'EGP'
            ]);
        });
    }

    exportData.push([], ['الإجمالي', '', '', '', '', '', totalAmount.toFixed(2), (isPostponed && currency === 'USAD') ? 'USD' : 'EGP']);
    exportData.push([], ['ملخص البند:'], ['الوصف:', _tariffFullDescription(charge) || '-'], ['النوع:', charge['event-type-id'] || '-'], ['عدد الحاويات:', formatContainerCountLabel(charge.containerNumbers.length, (charge.lines && charge.lines.length) || charge.containerNumbers.length)], ['إجمالي المبلغ:', charge.amount.toFixed(2), 'جنيه']);
    if (isPostponed && currency === 'USAD') exportData.push(['المبلغ بعد سعر الصرف:', (charge.amount / exRate).toFixed(2), 'USD']);

    showProgress('جاري إنشاء ملف Excel...', 70);
    try {
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(exportData);
        ws['!cols'] = [{ wch: 5 }, { wch: 20 }, { wch: 15 }, { wch: 15 }, { wch: 12 }, { wch: 12 }, { wch: 15 }, { wch: 8 }];
        XLSX.utils.book_append_sheet(wb, ws, 'تفاصيل الحاويات');
        XLSX.writeFile(wb, `حاويات-${charge.description?.substring(0, 30) || 'بند'}-${inv['final-number']}.xlsx`);
        showNotification('تم تصدير تفاصيل الحاويات', 'success');
    } catch (error) {
        showNotification('حدث خطأ في التصدير: ' + error.message, 'error');
    } finally { setTimeout(hideProgress, 1500); }
};
async function exportSingleInvoice() {
    if (typeof window.jspdf === 'undefined' || typeof window.html2canvas === 'undefined') {
        showNotification('جاري تحميل مكتبات PDF...', 'info');
        return;
    }
    
    const element = document.getElementById('invoicePrint');
    if (!element) {
        showNotification('لا توجد فاتورة للطباعة', 'error');
        return;
    }
    
    const inv = invoicesData[selectedInvoiceIndex];
    if (!inv) {
        showNotification('لا توجد بيانات للفاتورة', 'error');
        return;
    }
    const invoiceNumber = inv['final-number'] || 'فاتورة';
    
    const loading = document.createElement('div');
    loading.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:#4361ee;color:white;padding:15px 30px;border-radius:8px;z-index:10000;';
    loading.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري إنشاء PDF...';
    document.body.appendChild(loading);
    
    try {
        // منع التفاف النص مؤقتاً
        element.classList.add('pdf-export-nowrap');
        await new Promise(r => setTimeout(r, 50));
        if (window.__lastQR) { try { await window.__lastQR; } catch {} }
        
        const fullCanvas = await html2canvas(element, {
            scale: 2.0,
            backgroundColor: '#ffffff',
            logging: false,
            useCORS: true,
            imageTimeout: 0,
            windowWidth: element.scrollWidth,
            windowHeight: element.scrollHeight
        });
        
        element.classList.remove('pdf-export-nowrap');
        
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
        const margin = 8;
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = pdf.internal.pageSize.getHeight();
        const contentWidth = pdfWidth - (margin * 2);
        const availableHeightMM = pdfHeight - (margin * 2);
        
        const imgWidth = fullCanvas.width;
        const imgHeight = fullCanvas.height;
        const scaleX = contentWidth / imgWidth;
        const pageHeightPx = availableHeightMM / scaleX;
        
        // عدد الصفحات المحسوب بدقة
        const totalPages = Math.ceil(imgHeight / pageHeightPx);
        
        showProgress(`تقسيم إلى ${totalPages} صفحات...`, 10);
        
        // تداخل 12 بكسل لتجنب قطع النص
        const overlapPx = 6;
        
        for (let i = 0; i < totalPages; i++) {
            if (i > 0) pdf.addPage();
            
            let startY = i * pageHeightPx;
            let endY = (i + 1) * pageHeightPx;
            
            // الصفحة الأخيرة تأخذ حتى نهاية الصورة
            if (i === totalPages - 1) {
                endY = imgHeight;
            }
            
            // نضيف تداخل في البداية (باستثناء الصفحة الأولى) لالتقاط الصف المقطوع
            if (i > 0) {
                startY = Math.max(0, startY - overlapPx);
            }
            // نضيف تداخل في النهاية (باستثناء الصفحة الأخيرة) لالتقاط الصف المقطوع في الأسفل
            if (i < totalPages - 1) {
                endY = Math.min(imgHeight, endY + overlapPx);
            }
            
            if (startY >= endY) continue;
            
            // قص الشريحة
            const sliceCanvas = document.createElement('canvas');
            sliceCanvas.width = imgWidth;
            sliceCanvas.height = endY - startY;
            const ctx = sliceCanvas.getContext('2d');
            ctx.drawImage(fullCanvas, 0, startY, imgWidth, sliceCanvas.height, 0, 0, sliceCanvas.width, sliceCanvas.height);
            
            const imgData = sliceCanvas.toDataURL('image/jpeg', 0.92);
            const sliceHeightMM = sliceCanvas.height * scaleX;
            pdf.addImage(imgData, 'JPEG', margin, margin, contentWidth, sliceHeightMM);
            
            showProgress(`صفحة ${i+1} من ${totalPages}`, Math.round(((i+1)/totalPages)*100));
        }
        
        pdf.save(`فاتورة-${invoiceNumber}.pdf`);
        showNotification(`تم التصدير (${totalPages} صفحات) بنجاح`, 'success');
        
    } catch (error) {
        console.error(error);
        showNotification('خطأ: ' + error.message, 'error');
    } finally {
        loading.remove();
        hideProgress();
    }
}

window.exportSingleInvoice = exportSingleInvoice;

async function exportMultipleInvoices(indices) {
    if (typeof window.jspdf === 'undefined' || typeof window.html2canvas === 'undefined') {
        showNotification('جاري تحميل مكتبات PDF...', 'info');
        return;
    }
    
    showProgress(`جاري تجهيز ${indices.length} فاتورة...`, 10);
    
    try {
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({
            orientation: 'portrait',
            unit: 'mm',
            format: 'a4',
            compress: true
        });
        
        let currentPage = 0;
        // توكنات كل الفواتير مرة واحدة بالتوازي: الـQR يتّرسم فورًا في كل صفحة والدفعة تفضل سريعة
        await Promise.all(indices.map(i => getInvoiceLink(invoicesData[i]['final-number']).catch(() => '')));
        
        for (let i = 0; i < indices.length; i++) {
            const index = indices[i];
            
            showProgress(`جاري تجهيز الفاتورة ${i + 1} من ${indices.length}...`, Math.round((i / indices.length) * 100));
            
            const modalBody = document.getElementById('modalBody');
            const originalContent = modalBody.innerHTML;
            const originalSelectedIndex = selectedInvoiceIndex;
            
            selectedInvoiceIndex = index;
            showInvoiceDetails(index);
            
            await new Promise(resolve => setTimeout(resolve, 300));
            // ننتظر رسم الـQR قبل أخذ الصورة (كان بيطلع بدون QR لما التوكن بيتأخر)
            if (window.__lastQR) { try { await Promise.race([window.__lastQR, new Promise(r => setTimeout(r, 5000))]); } catch {} }
            
            const invoiceElement = document.getElementById('invoicePrint');
            
            if (invoiceElement) {
                try {
                    const canvas = await html2canvas(invoiceElement, {
                        scale: 1.4,
                        backgroundColor: '#ffffff',
                        logging: false,
                        allowTaint: true,
                        useCORS: true,
                        imageTimeout: 0
                    });
                    
                    if (currentPage > 0) {
                        pdf.addPage();
                    }
                    
                    const imgData = canvas.toDataURL('image/jpeg', 0.7);
                    const pdfWidth = pdf.internal.pageSize.getWidth();
                    const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
                    
                    pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
                    currentPage++;
                    
                } catch (error) {
                    console.error(`خطأ في تصدير الفاتورة ${i + 1}:`, error);
                }
            }
            
            modalBody.innerHTML = originalContent;
            selectedInvoiceIndex = originalSelectedIndex;
        }
        
        showProgress('جاري حفظ الملف...', 100);
        
        let fileName;
        if (indices.length === 1) {
            fileName = `فاتورة-${invoicesData[indices[0]]['final-number'] || 'غير معروف'}.pdf`;
        } else {
            const firstNum = invoicesData[indices[0]]['final-number'] || 'بدون';
            const lastNum = invoicesData[indices[indices.length - 1]]['final-number'] || 'بدون';
            fileName = `فواتير-${firstNum}-إلى-${lastNum}.pdf`;
        }
        
        pdf.save(fileName);
        showNotification(`تم تصدير ${indices.length} فاتورة بنجاح`, 'success');

        
    } catch (error) {
        console.error('خطأ في التصدير:', error);
        showNotification('حدث خطأ في تصدير الفواتير: ' + error.message, 'error');
    } finally {
        setTimeout(hideProgress, 1500);
    }
	
	        // ✅ إغلاق نافذة الفاتورة بعد الانتهاء من التصدير
        closeModal();

}

window.exportInvoicePDF = function() {
    if (currentDisplayType === 'credit') {
        window.exportCreditNotePDF();
        return;
    }
    exportSingleInvoice();
};

// ============================================
// دوال الفاتورة والنموذج الفرعي - مع صورة الشعار المحسنة
// ============================================
window.showInvoiceDetails = function(index) {
    console.log('showInvoiceDetails called with index:', index);
    if (index < 0 || index >= invoicesData.length) {
        console.error('Index out of range!');
        return;
    }
    selectedInvoiceIndex = index;
	currentDisplayType = 'invoice';
    const inv = invoicesData[index];
    const finalNum = inv['final-number'] || '';
    const isPostponed = finalNum.startsWith('P') || finalNum.startsWith('p');
    const currency = inv['currency'] || 'EGP';
    
    // معالجة سعر الصرف - للفواتير الآجلة فقط
    let exRate = inv['flex-string-06'] || 48.0215;
    
    if (isPostponed) {
        // الفواتير الآجلة: نتحقق من صحة سعر الصرف
        const exRateAttr = inv['flex-string-06'];
        
        // إذا كان سعر الصرف غير صالح (N/A أو 0) والعملة EGP، نستخدم 1
        if ((exRateAttr === 'N/A' || exRateAttr === 0 || exRateAttr === '0' || !exRateAttr) && currency === 'EGP') {
            exRate = 1;
            console.log(`فاتورة آجلة ${finalNum}: لا يوجد سعر صرف صالح، عملة EGP → استخدام 1`);
        }
    }

// تعيين رقم الفاتورة مباشرة في عنوان النافذة (يتجنب مشكلة اختفاء span)
const modalTitle = document.getElementById('invTitle');
if (modalTitle) {
    modalTitle.innerHTML = `فاتورة رقم: ${inv['final-number'] || 'غير محدد'}`;
} else {
    console.error('❌ العنصر modalTitle غير موجود في DOM');
    showNotification('خطأ في عرض الفاتورة', 'error');
    return;
}  
    // استخدام finalized-date بدلاً من created
    const invoiceDate = inv['finalized-date'] || inv['created'] || '';
    const formattedDate = invoiceDate ? new Date(invoiceDate).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' }) : 'غير محدد';
    
    const voyageDate = inv['flex-date-02'] ? new Date(inv['flex-date-02']).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' }) : 'غير محدد';
    
    // استخدام دوال التجميع حسب نوع الفاتورة
    const grouped = isPostponed ? groupPostponedCharges(inv.charges || []) : groupCashCharges(inv.charges || []);
    
    const invoiceTypeText = isPostponed ? 'آجل' : 'نقدي';
    
    // تعديل طابع الشهيد: يطبق فقط على الفواتير النقدية
    let martyr = 0;
    let showMartyr = false;
    
    if (!isPostponed) {
        // فقط للفواتير النقدية
        showMartyr = true;
        martyr = 5;
    }
    
    const baseTotal = inv['total-total'] || 0;
    const adjustedTotal = baseTotal + martyr;
    
    let displayCurrency;
    let totalChargesDisplay, totalTaxesDisplay, displayTotal;
    
    if (isPostponed && currency === 'USAD') {
        displayCurrency = 'USD';
        totalChargesDisplay = (inv['total-charges'] || 0) / exRate;
        totalTaxesDisplay = (inv['total-taxes'] || 0) / exRate;
        displayTotal = adjustedTotal / exRate;
    } else {
        displayCurrency = 'EGP';
        totalChargesDisplay = inv['total-charges'] || 0;
        totalTaxesDisplay = inv['total-taxes'] || 0;
        displayTotal = adjustedTotal;
    }
    
    const preparer = inv['creator'] || 'غير محدد';
    const reviewer = inv['changer'] || inv['creator'] || 'غير محدد';
    const facilityDisplay = 'DCHC';

    let chargesRows = '';
    
    grouped.forEach((charge, idx) => {
        const amount = charge.amount;
        let amountDisplay = (amount / exRate).toFixed(2);
        const containerCount = charge.containerNumbers?.length || 0;

        let displayStorageDays;
if (isPostponed) {
    if (charge['event-type-id'] === 'REEFER' || charge['event-type-id'] === 'STORAGE') {
        displayStorageDays = charge.totalStorageDays;
    } else {
        displayStorageDays = 1;
    }
} else {
    // ✅ للفواتير النقدية: نستخدم storageDays الأصلي (من أول عنصر في المجموعة)
    // لأن totalStorageDays قد يكون مجموع عدة بنود
    displayStorageDays = charge['storage-days'] || 1;
}

        if (isPostponed) {
            // التحقق مما إذا كانت الخدمة من نوع REEFER أو STORAGE
            const isReeferOrStorage = charge['event-type-id'] === 'REEFER' || charge['event-type-id'] === 'STORAGE';
            // إذا كانت REEFER/STORAGE، اعرض 1، وإلا اعرض الكمية المجمعة
            const displayQuantity = isReeferOrStorage ? 1 : (charge.quantity || 1);
            
            chargesRows += `<tr onclick="toggleContainers(${idx})" style="cursor: pointer;">
                <td>${_tariffFullDescription(charge) || '-'}</td>
                <td>${charge['event-type-id'] || '-'}</td>
                <td><strong>${displayQuantity}</strong></td>
                <td>${displayStorageDays}</td>
                <td>${(charge['rate-billed'] || 0).toFixed(2)}</td>
                <td><strong>${formatNumberWithCommas(amountDisplay)}</strong></td>
                <td>${containerCount > 0 ? `<i id="icon-${idx}" class="fas fa-chevron-down"></i> <span style="font-size:0.8em;">${containerCount}</span>` : ''}</td>
            </tr>`;
                } else {
            // الفواتير النقدية
            const chargeDate = charge['paid-thru-day'] || charge['created'] || '';
            const formattedChargeDate = chargeDate ? new Date(chargeDate).toLocaleDateString('ar-EG') : '-';
            
            let quantityToShow = charge.quantity || 1;
            let storageDaysToShow = displayStorageDays;
            
            // ✅ فقط لخدمة EMER_STORAGE: نعرض الكمية الأصلية في أيام التخزين
            if (charge['event-type-id'] === 'EMER_STORAGE') {
                storageDaysToShow = charge.quantity || 1;  // الكمية الأصلية
                quantityToShow = 1;  // العدد يبقى 1
            }
            
            chargesRows += `<tr onclick="toggleContainers(${idx})" style="cursor: pointer;">
                <td>${_tariffFullDescription(charge) || '-'}</td>
                <td>${charge['event-type-id'] || '-'}</td>
                <td>${quantityToShow}</td>
                <td>${storageDaysToShow}</td>
                <td>${(charge['rate-billed'] || 0).toFixed(2)}</td>
                <td><strong>${formatNumberWithCommas(amountDisplay)}</strong></td>
                <td>${formattedChargeDate}</td>
                <td>${containerCount > 0 ? `<i id="icon-${idx}" class="fas fa-chevron-down"></i> <span style="font-size:0.8em;">${containerCount}</span>` : ''}</td>
            </tr>`;
        }

        if (containerCount > 0) {
            const containerDetails = buildContainerDetails(charge, isPostponed);
            
            chargesRows += `<tr id="containers-${idx}" style="display:none; background:#f8f9fa;">
                <td colspan="${isPostponed ? '7' : '8'}" style="padding:15px;">
                    <div style="background:white; border-radius:8px; padding:15px; border-right:3px solid #4cc9f0;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
                            <h4 style="color:#4cc9f0; margin:0;">
                                <i class="fas fa-container-storage"></i> تفاصيل الحاويات
                            </h4>
                            <button class="export-btn" onclick="exportContainerDetails(${idx})">
                                <i class="fas fa-file-excel"></i> تصدير Excel
                            </button>
                        </div>
                        <div style="overflow-x: auto;">
                            <table class="containers-detail-table">
                                <thead>
                                    <tr>
                                        <th>رقم الحاوية</th>
                                        <th>التاريخ من</th>
                                        <th>التاريخ إلى</th>
                                        <th>الأيام</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${containerDetails.map(detail => `
                                        <tr>
                                            <td class="container-number-cell">
                                                <i class="fas fa-box"></i> ${detail.containerNumber}
                                            </td>
                                            <td>${detail.eventFrom}</td>
                                            <td>${detail.eventTo}</td>
                                            <td>${detail.days}</td>
                                        </tr>
                                    `).join('')}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </td>
            </tr>`;
        }
    });

    // تعديل الملخص
    let summaryHtml = '';
    if (isPostponed) {
        // الفاتورة الآجلة: عرض بدون طابع الشهيد
        summaryHtml = `
            <div class="summary-box">
                <div class="summary-row"><span>إجمالي المصاريف:</span><span>${formatNumberWithCommas(totalChargesDisplay.toFixed(2))} ${displayCurrency}</span></div>
                <div class="summary-row"><span>إجمالي الضرائب:</span><span>${formatNumberWithCommas(totalTaxesDisplay.toFixed(2))} ${displayCurrency}</span></div>
                <div class="summary-row total"><span>الإجمالي النهائي:</span><span>${formatNumberWithCommas(displayTotal.toFixed(2))} ${displayCurrency}</span></div>
            </div>
        `;
    } else {
        // الفاتورة النقدية: عرض مع طابع الشهيد
        summaryHtml = `
            <div class="summary-box">
                <div class="summary-row"><span>إجمالي المصاريف:</span><span>${formatNumberWithCommas(totalChargesDisplay.toFixed(2))} ${displayCurrency}</span></div>
                <div class="summary-row"><span>إجمالي الضرائب:</span><span>${formatNumberWithCommas(totalTaxesDisplay.toFixed(2))} ${displayCurrency}</span></div>
                <div class="summary-row"><span>طابع الشهيد:</span><span>${formatNumberWithCommas(martyr.toFixed(2))} جنيه</span></div>
                <div class="summary-row total"><span>الإجمالي النهائي:</span><span>${formatNumberWithCommas(displayTotal.toFixed(2))} ${displayCurrency}</span></div>
            </div>
        `;
    }

    let exchangeRateRow = `<div class="info-row"><span>سعر الصرف:</span><span><strong>${exRate.toFixed(4)}</strong></span></div>`;

    // تحديث عناوين الجدول
    const tableHeaders = isPostponed ? 
        `<tr><th>الوصف</th><th>النوع</th><th>العدد / الكمية</th><th>أيام التخزين</th><th>سعر الوحدة</th><th>المبلغ/سعر الصرف</th><th></th></tr>` :
        `<tr><th>الوصف</th><th>النوع</th><th>العدد</th><th>أيام التخزين</th><th>سعر الوحدة</th><th>المبلغ/سعر الصرف</th><th>تاريخ الصرف</th><th></th></tr>`;

    // استايلات محسنة للطباعة مع تحسين الشعار
    const printStyles = `
        <style>
            @media print {
                @page {
                    size: A4;
                    margin: 0.5cm;
                }
                body {
                    -webkit-print-color-adjust: exact;
                    print-color-adjust: exact;
                }
                .invoice-container {
                    max-width: 100%;
                    padding: 10px !important;
                    font-size: 11pt;
                }
                .invoice-company-header {
                    padding: 12px !important;
                    margin-bottom: 10px !important;
                }
                .invoice-company-logo {
                    width: 80px !important;
                    height: 80px !important;
                }
                .invoice-header {
                    padding: 10px !important;
                    margin-bottom: 10px !important;
                }
                .invoice-info-grid {
                    gap: 8px !important;
                    margin-bottom: 10px !important;
                }
                .info-box {
                    padding: 8px !important;
                }
                .info-box h4 {
                    margin-bottom: 5px !important;
                    font-size: 0.95em !important;
                }
                .info-row {
                    padding: 3px 0 !important;
                    font-size: 0.85em !important;
                }
                .charges-section h3 {
                    margin-bottom: 8px !important;
                    font-size: 1em !important;
                }
                .charges-table th {
                    padding: 5px 3px !important;
                    font-size: 0.8em !important;
                }
                .charges-table td {
                    padding: 4px 3px !important;
                    font-size: 0.75em !important;
                }
                .summary-box {
                    width: 250px !important;
                    padding: 8px !important;
                }
                .summary-row {
                    padding: 3px 0 !important;
                    font-size: 0.8em !important;
                }
                .summary-row.total {
                    padding: 5px 0 !important;
                    font-size: 0.9em !important;
                }
                .signature-section {
                    margin: 15px 0 10px !important;
                    padding: 8px 0 !important;
                }
                .signature-box {
                    width: 130px !important;
                }
                .signature-name {
                    font-size: 0.9em !important;
                }
                .signature-date {
                    font-size: 0.7em !important;
                }
                .invoice-footer {
                    padding: 5px !important;
                    font-size: 0.7em !important;
                }
            }
            .invoice-number-bold {
                font-weight: bold;
                font-size: 1.2em;
            }
            .invoice-date-bold {
                font-weight: bold;
                font-size: 1.2em;
            }
            .company-logo-container {
                width: 80px;
                height: 80px;
                background: white;
                border-radius: 50%;
                display: flex;
                align-items: center;
                justify-content: center;
                border: 3px solid #ffd700;
                overflow: hidden;
                padding: 0;
                box-shadow: 0 4px 10px rgba(0,0,0,0.2);
            }
            .company-logo-image {
                width: 100%;
                height: 100%;
                object-fit: cover;
                border-radius: 50%;
            }
        </style>
    `;

    // استخدام الشعار من Drive إذا تم تحميله، وإلا استخدام الأيقونة الافتراضية
    const logoSrc = companyLogoBase64 ? companyLogoBase64 : '';

    // تعديل عنوان الفاتورة مع الشعار المحسن
    let html = `
        <div class="invoice-container" id="invoicePrint" style="max-width: 1100px; margin: 0 auto; background: white; padding: 20px; border-radius: 12px; box-shadow: 0 5px 20px rgba(0,0,0,0.1);">
            ${printStyles}
            
            <div class="invoice-company-header" style="display: flex; align-items: center; justify-content: space-between; background: #dde3fc; color: #1a1a1a; border: 2px solid #4361ee; padding: 15px 20px; border-radius: 10px; margin-bottom: 15px;">
                <div style="display: flex; align-items: center; gap: 15px;">
                    <div class="company-logo-container" style="width: 80px; height: 80px; background: white; border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 3px solid #ffd700; overflow: hidden; padding: 0; box-shadow: 0 4px 10px rgba(0,0,0,0.2);">
                        ${logoSrc ? 
                            `<img src="${logoSrc}" alt="DCHC Logo" class="company-logo-image" style="width: 100%; height: 100%; object-fit: cover; border-radius: 50%;">` : 
                            `<i class="fas fa-ship" style="font-size: 2.5em; color: #1e3c72;"></i>`
                        }
                    </div>
                    <div>
                        <h2 style="color: #2f3fb8; margin: 0 0 3px; font-size: 1.2em;">${COMPANY_INFO.name}</h2>
                        <p style="margin: 0 0 5px; opacity: 0.9; font-size: 0.8em;">${COMPANY_INFO.nameEn}</p>
                        <div style="display: flex; flex-wrap: wrap; gap: 10px; font-size: 0.7em;">
                            <span><i class="fas fa-map-marker-alt" style="color: #4361ee;"></i> ${COMPANY_INFO.address}</span>
                            <span><i class="fas fa-phone" style="color: #4361ee;"></i> ${COMPANY_INFO.phone}</span>
                            <span><i class="fas fa-building" style="color: #4361ee;"></i> ضريبي: ${COMPANY_INFO.taxNumber}</span>
                        </div>
                    </div>
                </div>
                
                <div id="qrcode-container-${inv['final-number']}" style="background: white; padding: 5px; border-radius: 8px; min-width: 110px; text-align: center;"></div>
            </div>
            
            <div class="invoice-header" style="background: #fff; color: #1a1a1a; border: 2px solid #4361ee; padding: 12px; text-align: center; border-radius: 8px; margin-bottom: 15px;">
                <h2 style="font-size: 1.1em; margin-bottom: 3px;"><i class="fas fa-file-invoice"></i> فاتورة رسمية - ${invoiceTypeText}</h2>
                <p style="font-size: 0.8em; margin-top: 3px; color: #333;"><i class="fas fa-tag"></i> ${inv['invoice-type-id'] || 'غير محدد'}</p>
                <p style="margin-top: 3px; font-size: 0.8em;">
                    <span class="invoice-number-bold">${inv['final-number'] || 'غير محدد'}</span>
                    ${inv['draft-number'] ? `| <span class="invoice-number-bold">${inv['draft-number']}</span>` : ''} 
                    | تاريخ: <span class="invoice-date-bold">${formattedDate}</span>
                </p>
            </div>
            
            <div class="invoice-info-grid" style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 15px;">
                <div class="info-box" style="background: #f8f9fa; padding: 12px; border-radius: 8px; border-right: 4px solid #4361ee;">
                    <h4 style="color: #4361ee; margin-bottom: 8px; font-size: 0.95em; display: flex; align-items: center; gap: 5px;"><i class="fas fa-building"></i> بيانات العميل</h4>
                    <div class="info-row" style="display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px dashed #dee2e6; font-size:0.85em;"><span>الاسم:</span><span>${inv['payee-customer-id'] || '-'}</span></div>
                    <div class="info-row" style="display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px dashed #dee2e6; font-size:0.85em;"><span>الدور:</span><span>${inv['payee-customer-role'] || '-'}</span></div>
                    <div class="info-row" style="display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px dashed #dee2e6; font-size:0.85em;"><span>رقم العقد:</span><span>${inv['contract-customer-id'] || '-'}</span></div>
                </div>
                <div class="info-box" style="background: #f8f9fa; padding: 12px; border-radius: 8px; border-right: 4px solid #4361ee;">
                    <h4 style="color: #4361ee; margin-bottom: 8px; font-size: 0.95em; display: flex; align-items: center; gap: 5px;"><i class="fas fa-ship"></i> بيانات الشحنة</h4>
                    <div class="info-row" style="display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px dashed #dee2e6; font-size:0.85em;"><span>السفينة:</span><span>${inv['key-word1'] || '-'}</span></div>
                    <div class="info-row" style="display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px dashed #dee2e6; font-size:0.85em;">
                        <span>${isPostponed ? 'IB ID / OB ID' : 'رقم البوليصة'}:</span>
                        <span>${inv['key-word2'] || '-'}</span>
                    </div>
                    <div class="info-row" style="display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px dashed #dee2e6; font-size:0.85em;"><span>الخط الملاحي:</span><span>${inv['key-word3'] || '-'}</span></div>
                    <div class="info-row" style="display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px dashed #dee2e6; font-size:0.85em;"><span>تاريخ الرحلة:</span><span><strong>${voyageDate}</strong></span></div>
                </div>
                <div class="info-box" style="background: #f8f9fa; padding: 12px; border-radius: 8px; border-right: 4px solid #4361ee;">
                    <h4 style="color: #4361ee; margin-bottom: 8px; font-size: 0.95em; display: flex; align-items: center; gap: 5px;"><i class="fas fa-info-circle"></i> معلومات إضافية</h4>
                    <div class="info-row" style="display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px dashed #dee2e6; font-size:0.85em;"><span>الحالة:</span><span>${inv['status'] || '-'}</span></div>
                    <div class="info-row" style="display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px dashed #dee2e6; font-size:0.85em;"><span>العملة:</span><span>${inv['currency'] === 'USAD' ? 'USD' : (inv['currency'] || '-')}</span></div>
                    <div class="info-row" style="display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px dashed #dee2e6; font-size:0.85em;"><span>المنشأة:</span><span>${facilityDisplay}</span></div>
                    ${exchangeRateRow}
                </div>
            </div>
            
            <div class="charges-section" style="margin-bottom: 15px;">
                <h3 style="color: #212529; margin-bottom: 8px; font-size: 1em; display: flex; align-items: center; gap: 5px;"><i class="fas fa-list"></i> تفاصيل المصاريف</h3>
                <table class="charges-table" style="width: 100%; border-collapse: collapse; background: white; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.05);">
                    <thead style="background: #4361ee; color: white; -webkit-print-color-adjust: exact; print-color-adjust: exact;">
                        ${tableHeaders}
                    </thead>
                    <tbody>
                        ${chargesRows}
                    </tbody>
                </table>
            </div>
            
            <div class="invoice-summary" style="display: flex; justify-content: flex-end; margin-top: 5px;">
                ${summaryHtml}
            </div>
            
            <div class="signature-section" style="display: flex; justify-content: space-around; margin: 15px 0 10px; padding: 8px 0; border-top: 2px dashed #dee2e6;">
                <div class="signature-box" style="text-align: center; width: 130px;">
                    <div class="signature-title" style="color: #4361ee; font-weight: bold; margin-bottom: 5px; font-size: 0.85em;">معد الفاتورة</div>
                    <div class="signature-name" style="font-size: 0.85em; margin-bottom: 3px; color: #212529; font-weight: 600;">${preparer}</div>
                    <div class="signature-line" style="height: 2px; background: #4361ee; width: 100%; margin: 3px 0;"></div>
                    <div class="signature-date" style="font-size: 0.7em; color: #666;">${new Date().toLocaleDateString('ar-EG')}</div>
                </div>
                <div class="signature-box" style="text-align: center; width: 130px;">
                    <div class="signature-title" style="color: #4361ee; font-weight: bold; margin-bottom: 5px; font-size: 0.85em;">المراجع</div>
                    <div class="signature-name" style="font-size: 0.85em; margin-bottom: 3px; color: #212529; font-weight: 600;">${reviewer}</div>
                    <div class="signature-line" style="height: 2px; background: #4361ee; width: 100%; margin: 3px 0;"></div>
                    <div class="signature-date" style="font-size: 0.7em; color: #666;">${new Date().toLocaleDateString('ar-EG')}</div>
                </div>
                <div class="signature-box" style="text-align: center; width: 130px;">
                    <div class="signature-title" style="color: #4361ee; font-weight: bold; margin-bottom: 5px; font-size: 0.85em;">الختم</div>
                    <div class="signature-stamp" style="font-size: 2em; color: #e63946; opacity: 0.5; transform: rotate(-15deg);"><i class="fas fa-certificate"></i></div>
                </div>
            </div>
            
            <div class="invoice-footer" style="text-align: center; padding: 8px; border-top: 2px solid #e9ecef; color: #6c757d; font-size: 0.7em;">
                <p style="margin: 2px 0;">شكراً لتعاملكم مع ${COMPANY_INFO.name}</p>
                <p style="margin: 2px 0;">تم إنشاء هذه الفاتورة إلكترونياً</p>
                <p style="margin: 2px 0;">تاريخ الطباعة: ${new Date().toLocaleDateString('ar-EG')}</p>
            </div>
        </div>
    `;

    document.getElementById('invBody').innerHTML = html;
    document.getElementById('invoiceModal').style.display = 'block';
    
    // نحتفظ بوعد رسم الـQR عشان مسار التصدير يستناه بدل ما ياخد الصورة قبل ما يتّرسم
    window.__lastQR = (async () => {
        await new Promise(r => setTimeout(r, 100));
        await generateQRCode(inv['final-number'], inv['draft-number'], `qrcode-container-${inv['final-number']}`, 100);
    })();
    
    // إعادة تعيين أحداث الأزرار لضمان عملها بشكل صحيح
    setTimeout(() => {
        const closeBtn = document.querySelector('#invoiceModal .close-button');
        if (closeBtn) {
            closeBtn.onclick = function() { window.closeModal(); };
        }
        
        const prevBtn = document.querySelector('[onclick="navigateInvoice(\'prev\')"]');
        const nextBtn = document.querySelector('[onclick="navigateInvoice(\'next\')"]');
        
        if (prevBtn) {
            prevBtn.onclick = function() { 
                window.navigateInvoice('prev'); 
            };
        }
        if (nextBtn) {
            nextBtn.onclick = function() { 
                window.navigateInvoice('next'); 
            };
        }
        
        const printBtn = document.querySelector('[onclick="printInvoice()"]');
        if (printBtn) {
            printBtn.onclick = function() { window.printInvoice(); };
        }
        
        const pdfBtn = document.querySelector('[onclick="exportInvoicePDF()"]');
        if (pdfBtn) {
            pdfBtn.onclick = function() { window.exportInvoicePDF(); };
        }
        
        const excelBtn = document.querySelector('[onclick="exportInvoiceExcel()"]');
        if (excelBtn) {
            excelBtn.onclick = function() { window.exportInvoiceExcel(); };
        }
    }, 100);
};

// ============================================
// دوال إضافية للتحكم في الأزرار - مع تعديل الطباعة
// ============================================
window.closeModal = function() {
    const modal = document.getElementById('invoiceModal');
    if (modal) modal.style.display = 'none';
};

window.navigateInvoice = function(direction) {
    if (selectedInvoiceIndex === -1) return;
    
    // الحصول على الفاتورة الحالية
    const currentInvoice = invoicesData[selectedInvoiceIndex];
    
    // ترتيب الفواتير المفلترة بنفس طريقة الترتيب في العرض
    const sortedFiltered = sortInvoices(filteredInvoices, currentSortField, sortOrder);
    
    // البحث عن الفهرس في القائمة المرتبة
    const currentSortedIndex = sortedFiltered.findIndex(inv => 
        inv['final-number'] === currentInvoice['final-number'] && 
        inv['draft-number'] === currentInvoice['draft-number']
    );
    
    if (currentSortedIndex === -1) return;
    
    // حساب الفهرس الجديد
    let newSortedIndex;
    if (direction === 'prev') {
        newSortedIndex = currentSortedIndex - 1;
    } else {
        newSortedIndex = currentSortedIndex + 1;
    }
    
    // التحقق من أن الفهرس الجديد ضمن الحدود
    if (newSortedIndex >= 0 && newSortedIndex < sortedFiltered.length) {
        // الحصول على الفاتورة المستهدفة من القائمة المرتبة
        const targetInvoice = sortedFiltered[newSortedIndex];
        
        // العثور على الفهرس الأصلي في invoicesData
        const newOriginalIndex = invoicesData.findIndex(inv => 
            inv['final-number'] === targetInvoice['final-number'] && 
            inv['draft-number'] === targetInvoice['draft-number']
        );
        
        if (newOriginalIndex !== -1) {
            showInvoiceDetails(newOriginalIndex);
        }
    } else {
        // إظهار رسالة مناسبة
        if (direction === 'prev') {
            showNotification('هذه أول فاتورة', 'info');
        } else {
            showNotification('هذه آخر فاتورة', 'info');
        }
    }
};

window.toggleContainers = function(index) {
    const container = document.getElementById(`containers-${index}`);
    const icon = document.getElementById(`icon-${index}`);
    if (container && icon) {
        if (container.style.display === 'none' || container.style.display === '') {
            container.style.display = 'table-row';
            icon.className = 'fas fa-chevron-up';
        } else {
            container.style.display = 'none';
            icon.className = 'fas fa-chevron-down';
        }
    }
};

// دالة الطباعة المعدلة
window.printInvoice = async function() {
    if (currentDisplayType === 'credit') {
        printCreditNote();
        return;
    }
    // الكود الأصلي لطباعة الفاتورة
    const content = document.getElementById('invoicePrint');
    if (!content) return alert('لا توجد فاتورة للطباعة');
    
    const inv = invoicesData[selectedInvoiceIndex];
    const invoiceNumber = inv['final-number'] || '';
    const draftNumber = inv['draft-number'] || '';
    const qrLink = await getInvoiceLink(invoiceNumber);
    
    const printWindow = window.open('', '_blank', 'width=1200,height=800');
    const contentHTML = content.outerHTML;
    const qrContainerId = `qrcode-container-${invoiceNumber}`;
    
    // استايلات محسنة للطباعة
    const printStyles = `
        <style>
            @page { size: A4; margin: 0.5cm; }
            body { 
                font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; 
                padding: 0; 
                margin: 0; 
                background: white; 
                direction: rtl; 
                -webkit-print-color-adjust: exact; 
                print-color-adjust: exact; 
            }
            .invoice-container { 
                max-width: 100%; 
                margin: 0 auto; 
                background: white; 
                padding: 15px; 
            }
            .invoice-company-header { 
                display: flex; 
                align-items: center; 
                justify-content: space-between;
                background: #dde3fc; 
                color: #1a1a1a; 
                border: 2px solid #4361ee; 
                padding: 15px 20px; 
                border-radius: 10px; 
                margin-bottom: 15px; 
            }
            .company-logo-container { 
                width: 80px; 
                height: 80px; 
                background: white; 
                border-radius: 50%; 
                display: flex; 
                align-items: center; 
                justify-content: center; 
                border: 3px solid #ffd700; 
                overflow: hidden; 
                padding: 0; 
                box-shadow: 0 4px 10px rgba(0,0,0,0.2);
            }
            .company-logo-image { 
                width: 100%; 
                height: 100%; 
                object-fit: cover; 
                border-radius: 50%; 
            }
            .invoice-header { 
                background: #fff; 
                color: #1a1a1a; 
                border: 2px solid #4361ee; 
                padding: 12px; 
                text-align: center; 
                border-radius: 8px; 
                margin-bottom: 15px; 
            }
            .invoice-info-grid { 
                display: grid; 
                grid-template-columns: repeat(3, 1fr); 
                gap: 12px; 
                margin-bottom: 15px; 
            }
            .info-box { 
                background: #f8f9fa; 
                padding: 12px; 
                border-radius: 8px; 
                border-right: 4px solid #4361ee; 
                font-size: 0.85em; 
            }
            .charges-table { 
                width: 100%; 
                border-collapse: collapse; 
                font-size: 0.8em; 
                background: white;
                border-radius: 8px;
                overflow: hidden;
                box-shadow: 0 2px 8px rgba(0,0,0,0.05);
            }
            .charges-table th { 
                background: #4361ee; 
                color: white; 
                padding: 8px 4px; 
                text-align: center;
            }
            .charges-table td { 
                padding: 6px 4px; 
                border-bottom: 1px solid #e9ecef; 
                text-align: center;
            }
            .summary-box { 
                width: 280px; 
                background: #f8f9fa; 
                padding: 12px; 
                border-radius: 8px; 
                font-size: 0.85em; 
            }
            .signature-section { 
                display: flex; 
                justify-content: space-around; 
                margin: 20px 0 15px; 
                padding: 10px 0; 
                border-top: 2px dashed #dee2e6; 
            }
            .invoice-footer { 
                text-align: center; 
                padding: 10px; 
                border-top: 2px solid #e9ecef; 
                color: #6c757d; 
                font-size: 0.75em; 
            }
            .invoice-number-bold, .invoice-date-bold { 
                font-weight: bold; 
                font-size: 1.1em; 
            }
            .containers-detail-table {
                width: 100%;
                border-collapse: collapse;
                background: white;
                border-radius: 8px;
                overflow: hidden;
                margin-top: 10px;
            }
            .containers-detail-table th {
                background: #4cc9f0;
                color: white;
                padding: 8px;
            }
            .containers-detail-table td {
                padding: 6px;
                border-bottom: 1px solid #e9ecef;
            }
        </style>
    `;
		

function printCreditNote() {
    if (!currentCreditSerial && !currentCreditData) {
        showNotification('لا توجد بيانات للطباعة', 'error');
        return;
    }
    
    const item = currentCreditData || creditData.find(d => d.serial == currentCreditSerial);
    if (!item) {
        showNotification('لا توجد بيانات للإشعار', 'error');
        return;
    }
    
    const printWindow = window.open('', '_blank', 'width=1100,height=800');
    const printHtml = generateCreditPrintHTML(item);
    
    printWindow.document.write(printHtml);
    printWindow.document.close();
    printWindow.focus();
    
    setTimeout(() => {
        printWindow.print();
    }, 500);
}


    // كتابة محتوى نافذة الطباعة مع تضمين مكتبة QR Code
    printWindow.document.write(`
        <html dir="rtl">
        <head>
            <title>طباعة الفاتورة - ${COMPANY_INFO.name}</title>
            <meta charset="UTF-8">
            <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/all.min.css">
            <script src="https://cdn.jsdelivr.net/npm/qrcode@1.5.1/build/qrcode.min.js"></script>
            ${printStyles}
        </head>
        <body>
            ${contentHTML}
            <script>
                // انتظار تحميل الصفحة ثم إنشاء QR code
                setTimeout(function() {
                    try {
                        const container = document.getElementById('${qrContainerId}');
                        if (container) {
                            // مسح محتوى الحاوية
                            container.innerHTML = '';
                            
                            // إنشاء canvas جديد
                            const canvas = document.createElement('canvas');
                            canvas.id = 'qrcode-${invoiceNumber}';
                            canvas.style.width = '100%';
                            canvas.style.height = 'auto';
                            canvas.style.maxWidth = '100px';
                            container.appendChild(canvas);
                            
                            // إنشاء QR code
                            QRCode.toCanvas(canvas, ${JSON.stringify(qrLink)}, {
                                width: 100,
                                margin: 1,
                                color: { dark: '#000000', light: '#ffffff' },
                                errorCorrectionLevel: 'H'
                            }, function(error) {
                                if (error) {
                                    console.error('خطأ في إنشاء QR Code في الطباعة:', error);
                                    container.innerHTML = '<div style="color:red; font-size:0.8em;">خطأ</div>';
                                } else {
                                    console.log('✅ تم إنشاء QR Code في نافذة الطباعة');
                                    const caption = document.createElement('div');
                                    caption.style.fontSize = '0.6em';
                                    caption.style.marginTop = '2px';
                                    caption.style.color = '#666';
                                    caption.textContent = 'امسح للوصول';
                                    container.appendChild(caption);
                                }
                            });
                        }
                    } catch (e) {
                        console.error('خطأ في إنشاء QR code:', e);
                    }
                }, 500);
            <\/script>
        </body>
        </html>
    `);
    
    printWindow.document.close();
    printWindow.focus();
    
    // انتظار تحميل المحتوى ثم الطباعة
    setTimeout(() => {
        printWindow.print();
        // إغلاق النافذة بعد الطباعة (اختياري)
        // printWindow.close();
    }, 1000);
};

window.exportInvoiceExcel = function() {
     if (currentDisplayType === 'credit') {
        exportCreditNoteExcel();
        return;
    }
	const inv = invoicesData[selectedInvoiceIndex];
    if (!inv) return;
    const exRate = inv['flex-string-06'] || 48.0215;
    const martyr = 5;
    const isPostponed = (inv['final-number'] || '').startsWith('P') || (inv['final-number'] || '').startsWith('p');
    const currency = inv['currency'] || 'EGP';
    const applyMartyr = !(isPostponed && currency === 'USAD');
    
    let csv = "الوصف,النوع,العدد,أيام التخزين,سعر الوحدة,المبلغ,العملة,تاريخ الصرف\n";
    inv.charges.forEach(c => {
        let amountDisplay = (isPostponed && currency === 'USAD') ? (c.amount / exRate).toFixed(2) : (c.amount).toFixed(2);
        const displayCurrency = (isPostponed && currency === 'USAD') ? 'USD' : 'EGP';
        const date = c['paid-thru-day'] || c['created'] || '';
        const fmtDate = date ? new Date(date).toLocaleDateString('ar-EG') : '-';
        csv += `"${xmlDecode(c.description)}","${c['event-type-id']}",${c.quantity},${c['storage-days']},${c['rate-billed']},${amountDisplay},"${displayCurrency}","${fmtDate}"\n`;
    });
    
    let totalCharges, totalTaxes, totalFinal;
    if (isPostponed && currency === 'USAD') {
        totalCharges = ((inv['total-charges'] || 0) / exRate).toFixed(2);
        totalTaxes = ((inv['total-taxes'] || 0) / exRate).toFixed(2);
        totalFinal = ((inv['total-total'] || 0) / exRate + (applyMartyr ? martyr : 0)).toFixed(2);
    } else {
        totalCharges = (inv['total-charges'] || 0).toFixed(2);
        totalTaxes = (inv['total-taxes'] || 0).toFixed(2);
        totalFinal = ((inv['total-total'] || 0) + (applyMartyr ? martyr : 0)).toFixed(2);
    }
    
    csv += `\nإجمالي المصاريف,${totalCharges},إجمالي الضرائب,${totalTaxes},طابع الشهيد,${applyMartyr ? martyr : 0},الإجمالي النهائي,${totalFinal}`;
    
    const blob = new Blob(["\uFEFF" + csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `فاتورة-${inv['final-number']}.csv`;
    link.click();
};

// ============================================
// دوال عرض الجدول مع Checkbox
// ============================================
function renderTableView(data) {
    if (!document.getElementById('table-style')) {
        const style = document.createElement('style');
        style.id = 'table-style';
        style.textContent = `
            .selected-row { background-color: #e3f2fd !important; border-left: 4px solid #2196f3; }
            .invoice-checkbox, #selectAllCheckbox { width: 18px; height: 18px; cursor: pointer; }
            .viewed-checkbox { width: 18px; height: 18px; cursor: pointer; }
            .viewed-cell { text-align: center; width: 50px; }
            .table-toolbar button:disabled { opacity: 0.5; cursor: not-allowed; }
            .data-table tbody tr:hover { background-color: #f5f5f5; }
            .export-buttons { display: flex; gap: 10px; flex-wrap: wrap; }
        `;
        document.head.appendChild(style);
    }
    
    let html = `
        <div class="table-container">
            <div class="table-toolbar" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px; padding:10px; background:#f8f9fa; border-radius:8px; flex-wrap: wrap; gap: 10px;">
                <div>
                    <button class="btn btn-secondary" onclick="selectAllInvoices()" style="margin-left:10px;"><i class="fas fa-check-double"></i> تحديد الكل</button>
                    <button class="btn btn-secondary" onclick="deselectAllInvoices()"><i class="fas fa-times"></i> إلغاء الكل</button>
                </div>
                <div class="export-buttons">
                    <span id="selectedCount" style="margin-left:15px; font-weight:bold;">0</span> فاتورة محددة
                    <button class="btn btn-primary" onclick="exportSelectedInvoices()" id="exportSelectedBtn" disabled><i class="fas fa-file-pdf"></i> PDF</button>
                    <button class="btn btn-success" onclick="exportSelectedInvoicesExcel()" id="exportSelectedExcelBtn" disabled><i class="fas fa-file-excel"></i> Excel</button>
                    <button class="btn btn-info" onclick="exportSelectedContainers()" id="exportContainersBtn" disabled style="background: #0e7490; color: white;">
                        <i class="fas fa-container-storage"></i> تصدير الحاويات
                    </button>
                    <button class="btn btn-secondary" onclick="exportSelectedReport()">
                        <i class="fas fa-file-invoice-dollar"></i> مطالبة تحصيل
                    </button>
                </div>
            </div>
            <table class="data-table">
                <thead>
                    <tr>
                        <th style="width:40px;"><input type="checkbox" onclick="toggleAllCheckboxes(this)" id="selectAllCheckbox"></th>
                        <th style="width:50px;">معاينة</th>
                        <th>الرقم النهائي</th>
                        <th>رقم المسودة</th>
                        <th>تاريخ الفاتورة</th>
                        <th>العميل</th>
                        <th>السفينة</th>
                        <th>${currentInvoiceType === INVOICE_TYPES.POSTPONED ? 'IB ID / OB ID' : 'رقم البوليصة'}</th>
                        <th>تاريخ الرحلة</th>
                        <th>الإجمالي (EGP)</th>
                        <th>المبلغ بالعملة</th>
                        <th>سداد</th>
                    </tr>
                </thead>
                <tbody>`;
    
    data.forEach(inv => {
        const idx = invoicesData.indexOf(inv);
        if (idx === -1) {
            console.warn('فاتورة غير موجودة في invoicesData:', inv);
            return;
        }
        const finalNum = inv['final-number'] || '';
        const draftNum = inv['draft-number'] || '';
        const invoiceTypeDisplay = finalNum.startsWith('P') || finalNum.startsWith('p') ? 'أجل' : 'نقدي';
        const currency = inv['currency'] || 'EGP';
        const exRate = inv['flex-string-06'] || 48.0215;
        const totalOriginal = inv['total-total'] || 0;
        let displayAmount, displayCurrency;
        if (currency === 'USAD') {
            displayAmount = (totalOriginal / exRate).toFixed(2);
            displayCurrency = 'USD';
        } else {
            displayAmount = totalOriginal.toFixed(2);
            displayCurrency = 'EGP';
        }
        const isSelected = selectedInvoices.has(idx) ? 'checked' : '';
        const selectedClass = isSelected ? 'selected-row' : '';
        
        const viewKey = getInvoiceKey(inv);
        const isViewed = viewedInvoices.has(viewKey) ? 'checked' : '';
        
        const invoiceDateRaw = inv['finalized-date'] || inv['created'] || '';
        const invoiceDate = invoiceDateRaw ? new Date(invoiceDateRaw).toLocaleDateString('ar-EG') : '-';
        
        // ✅ تحضير حالة السداد
        const key = getInvoiceKey(inv);
        const customer = inv['payee-customer-id'] || inv['contract-customer-id'] || '';
        const paymentStatus = getInvoicePaymentStatus(key, customer);
        const remainingOriginal = Math.max(0, parseFloat(displayAmount) - paymentStatus.paid);
        const paymentCurrency = displayCurrency;
        
        let paymentCell = '';
			if (remainingOriginal <= 0.01 && !paymentStatus.hasRejected) {
				// ✅ تم السداد بالكامل
				paymentCell = `<span style="background:rgba(34,197,94,0.2); color:#22c55e; padding:6px 12px; border-radius:20px; font-size:0.75em; font-weight:700; white-space:nowrap;">
					<i class="fas fa-check-circle"></i> تم السداد
				</span>`;
			} else if (paymentStatus.hasRejected) {
				// ❌ سداد مرفوض - إعادة السداد
				const fullAmount = parseFloat(displayAmount);
				paymentCell = `<button class="pay-btn" style="background:rgba(239,68,68,0.2); color:#ef4444; border:1px solid rgba(239,68,68,0.3);" onclick="event.stopPropagation(); quickPayInvoice('${key}', '${customer}', ${fullAmount.toFixed(2)}, '${displayCurrency}')" title="سداد مرفوض - اضغط لإعادة السداد">
					<i class="fas fa-exclamation-triangle"></i> سداد مرفوض
				</button>`;
			} else if (paymentStatus.hasPending) {
				// ⏳ في انتظار الموافقة
				paymentCell = `<span style="background:rgba(245,158,11,0.2); color:#f59e0b; padding:6px 12px; border-radius:20px; font-size:0.75em; font-weight:700; white-space:nowrap;">
					<i class="fas fa-hourglass-half"></i> بالانتظار
				</span>`;
			} else if (paymentStatus.paid > 0) {
				// 🟡 سداد جزئي
				paymentCell = `<div style="text-align:center;">
					<button class="pay-btn" style="background:rgba(59,130,246,0.2); color:#3b82f6; border:1px solid rgba(59,130,246,0.3); margin-bottom:3px;" onclick="event.stopPropagation(); quickPayInvoice('${key}', '${customer}', ${remainingOriginal.toFixed(2)}, '${displayCurrency}')" title="سداد المتبقي">
						<i class="fas fa-money-bill-wave"></i> سداد جزئي
					</button>
					<div style="font-size:0.65em; color:var(--text-muted);">متبقي: ${formatNumberWithCommas(remainingOriginal.toFixed(2))} ${displayCurrency}</div>
				</div>`;
			} else {
				// 🔵 لم يسدد بعد
				paymentCell = `<button class="pay-btn" style="background:rgba(99,102,241,0.2); color:#818cf8; border:1px solid rgba(99,102,241,0.3);" onclick="event.stopPropagation(); quickPayInvoice('${key}', '${customer}', ${remainingOriginal.toFixed(2)}, '${displayCurrency}')" title="سداد">
					<i class="fas fa-money-bill-wave"></i> سداد
				</button>`;
			}
        
        // manager: the payment status stays visible, the pay action does not fire
        if (__dchcIsManager()) paymentCell = paymentCell.replace(/\s*onclick="[^"]*quickPayInvoice[^"]*"/g, '').replace(/<button/g, '<button disabled style="cursor:default;"');
        html += `<tr onclick="window.handleRowClick(${idx}, event)" class="${selectedClass}" data-index="${idx}" data-key="${viewKey}">
            <td onclick="event.stopPropagation()"><input type="checkbox" class="invoice-checkbox" data-index="${idx}" ${isSelected} onchange="updateSelectedInvoices(${idx}, this.checked)"></td>
            <td class="viewed-cell" onclick="event.stopPropagation()">
                <input type="checkbox" class="viewed-checkbox" data-key="${viewKey}" ${isViewed} ${__dchcIsManager() ? 'disabled title="مدير فواتير — للعرض فقط"' : `onchange="toggleInvoiceViewed('${viewKey}', this.checked, '${finalNum}', '${draftNum}')"`}>
            </td>
            <td>${inv['final-number'] || '-'} (${invoiceTypeDisplay})</td>
            <td>${inv['draft-number'] || '-'}</td>
            <td>${invoiceDate}</td>
            <td>${(inv['payee-customer-id'] || '-').substring(0,20)}</td>
            <td>${inv['key-word1'] || '-'}</td>
            <td>${inv['key-word2'] || '-'}</td>
            <td>${inv['flex-date-02'] ? new Date(inv['flex-date-02']).toLocaleDateString('ar-EG') : '-'}</td>
            <td>${formatNumberWithCommas(totalOriginal.toFixed(2))}</td>
            <td>${formatNumberWithCommas(displayAmount)} ${displayCurrency}</td>
            <td>${paymentCell}</td>
        </tr>`;
    });
    
    html += '</tbody></table></div>';
    document.getElementById('dataViewContainer').innerHTML = html;
    updateSelectedCount();
}

// ============================================
// دوال نظام التقارير
// ============================================
window.showReports = function(type) {
    currentReportType = type;
	 updateSidebarActive('reports');
    document.querySelectorAll('.report-tab').forEach(t => t.classList.remove('active'));
    event.target.classList.add('active');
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
const __invoiceLinks = new Map();
async function getInvoiceLink(invoiceNumber) {
    if (!invoiceNumber) return '';
    if (__invoiceLinks.has(invoiceNumber)) return __invoiceLinks.get(invoiceNumber);
    try {
        const api = window.DCHC && window.DCHC.api;
        if (!api || !api.invoiceToken) return '';
        const r = await api.invoiceToken(invoiceNumber);
        const tok = r && r.token ? String(r.token) : '';
        if (!tok) return '';
        const url = `${COMPANY_INFO.baseUrl}?t=${encodeURIComponent(tok)}`;
        __invoiceLinks.set(invoiceNumber, url);
        return url;
    } catch (e) {
        console.error('تعذر إنشاء لينك الفاتورة:', e);
        return '';
    }
}
async function generateQRCode(invoiceNumber, draftNumber, containerId, size = 100) {
    const container = document.getElementById(containerId);
    if (!container) return;
    
    container.innerHTML = '';
    
    const canvas = document.createElement('canvas');
    canvas.id = `qrcode-${invoiceNumber}`;
    canvas.style.width = '100%';
    canvas.style.height = 'auto';
    canvas.style.maxWidth = size + 'px';
    container.appendChild(canvas);
    
    try {
        const link = await getInvoiceLink(invoiceNumber);
        if (!link) { container.innerHTML = ''; return; }
        await new Promise((resolve, reject) => QRCode.toCanvas(canvas, link, {
            width: size,
            margin: 1,
            color: {
                dark: '#000000',
                light: '#ffffff'
            },
            errorCorrectionLevel: 'H'
        }, function(error) {
            if (error) {
                console.error('❌ خطأ في إنشاء QR Code:', error);
                canvas.remove();
                container.innerHTML = `<div style="color:red; font-size:0.8em;">خطأ</div>`;
                reject(error);
            } else {
                console.log(`✅ تم إنشاء QR Code للفاتورة: ${invoiceNumber}`);
                
                const caption = document.createElement('div');
                caption.style.fontSize = '0.6em';
                caption.style.marginTop = '2px';
                caption.style.color = '#666';
                caption.textContent = 'امسح للوصول';
                container.appendChild(caption);
                resolve();
            }
        }));
    } catch (error) {
        console.error('❌ خطأ في إنشاء QR Code:', error);
        canvas.remove();
        container.innerHTML = `<div style="color:red; font-size:0.8em;">خطأ</div>`;
    }
}

/**
 * إنشاء HTML مبسط للفاتورة في نظام QR Code
 */
function xmlDecode(v) {
    if (typeof v !== 'string' || v.indexOf('&') === -1) return v;
    return v.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) => {
        switch (e) {
            case 'amp': return '&';
            case 'lt': return '<';
            case 'gt': return '>';
            case 'quot': return '"';
            case 'apos': return "'";
            default: {
                const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
                try { return String.fromCodePoint(code); } catch (err) { return m; }
            }
        }
    });
}

// كل تصدير Excel في البرنامج يمر عبر aoa_to_sheet/json_to_sheet، فنفك الرموز هناك مرة واحدة
function patchXlsxDecode() {
    if (typeof XLSX === 'undefined' || !XLSX.utils || XLSX.utils.__xmlDecodePatched) return;
    const u = XLSX.utils;
    const a2s = u.aoa_to_sheet;
    const j2s = u.json_to_sheet;
    u.aoa_to_sheet = function (data, opts) {
        const d = Array.isArray(data) ? data.map(r => Array.isArray(r) ? r.map(xmlDecode) : r) : data;
        return a2s.call(this, d, opts);
    };
    if (j2s) {
        u.json_to_sheet = function (data, opts) {
            const d = Array.isArray(data) ? data.map(o => {
                if (!o || typeof o !== 'object') return o;
                const n = {};
                Object.keys(o).forEach(k => { n[k] = xmlDecode(o[k]); });
                return n;
            }) : data;
            return j2s.call(this, d, opts);
        };
    }
    u.__xmlDecodePatched = true;
}
patchXlsxDecode();
window.addEventListener('load', patchXlsxDecode);

// عدد الحاويات للعرض في الملخصات: «3 (4 فترات)» إذا تكررت حاوية في أكثر من فترة
