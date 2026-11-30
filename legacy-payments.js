/* Ported from the old DCHC-Inv script.js: payments, statement, opening balance. Cloud calls are replaced in legacy-glue.js. */
window.openPaymentModal = function() {
    if (!currentUser) {
        showNotification('يرجى تسجيل الدخول أولاً', 'warning');
        return;
    }
    
    // ✅ إعداد التاريخ الافتراضي (اليوم)
    document.getElementById('paymentDate').value = new Date().toISOString().slice(0, 10);
    
    // ✅ تفريغ جميع الحقول
    document.getElementById('paymentAmount').value = '';
    document.getElementById('paymentReference').value = '';
    document.getElementById('paymentNotes').value = '';
    document.getElementById('paymentBankName').value = '';
    document.getElementById('paymentChequeNumber').value = '';
    document.getElementById('paymentChequeDate').value = '';
    document.getElementById('paymentChequeBank').value = '';
    document.getElementById('paymentCardLast4').value = '';
    document.getElementById('paymentCurrency').value = 'EGP';
    document.getElementById('paymentMethod').value = 'bank_transfer';
    document.getElementById('paymentMessage').style.display = 'none';
    
    // ✅ إظهار/إخفاء الحقول حسب طريقة السداد
    onPaymentMethodChange();
    
    // ✅ تحميل قائمة العملاء في القائمة المنسدلة
    loadPaymentCustomers();
    
    // ✅ تحميل السدادات ثم الفواتير غير المسددة
    //    لكن فقط إذا لم يكن سداداً سريعاً
    if (!isQuickPayment) {
        loadPaymentsFromCloud(currentUser.username).then(() => {
            loadUnpaidInvoicesForPayment();
        });
    }
    
    // ✅ إظهار النافذة
openModal('paymentModal');
};

// إغلاق نافذة السداد
window.closePaymentModal = function() {
    const modal = document.getElementById('paymentModal');
    if (modal) {
        modal.style.display = 'none';
        modal.classList.remove('show');
    }
};

// تغيير طريقة السداد - إظهار/إخفاء الحقول المناسبة
window.onPaymentMethodChange = function() {
    const method = document.getElementById('paymentMethod').value;
    
    document.getElementById('bankFields').style.display = (method === 'bank_transfer' || method === 'direct_deposit' || method === 'postal_order') ? 'block' : 'none';
    document.getElementById('chequeFields').style.display = (method === 'cheque') ? 'block' : 'none';
    document.getElementById('cardFields').style.display = (method === 'credit_card') ? 'block' : 'none';
};

// تغيير العميل - تحديث الفواتير المرتبطة
window.onPaymentCustomerChange = async function() {
    await loadPaymentsFromCloud(currentUser.username);
    loadUnpaidInvoicesForPayment();
};

// تحميل قائمة العملاء في نافذة السداد
function loadPaymentCustomers() {
    const select = document.getElementById('paymentCustomer');
    select.innerHTML = '<option value="">اختر العميل...</option>';
    
    if (currentUser?.userType === 'admin') {
        const customers = [...new Set(invoicesData.map(inv => {
            return inv['payee-customer-id'] || inv['contract-customer-id'] || '';
        }).filter(c => c))];
        customers.sort();
        customers.forEach(c => {
            select.insertAdjacentHTML('beforeend', `<option value="${c}">${c}</option>`);
        });
    } else {
        // ✅ استخدام customerIds الخاصة بالمستخدم
        if (currentUser.customerIds && currentUser.customerIds.length > 0) {
            currentUser.customerIds.forEach(id => {
                select.insertAdjacentHTML('beforeend', `<option value="${id}">${id}</option>`);
            });
            select.value = currentUser.customerIds[0];
        } else if (currentUser.contractCustomerId) {
            select.insertAdjacentHTML('beforeend', `<option value="${currentUser.contractCustomerId}">${currentUser.contractCustomerId}</option>`);
            select.value = currentUser.contractCustomerId;
        } else if (currentUser.taxNumber) {
            select.insertAdjacentHTML('beforeend', `<option value="${currentUser.taxNumber}">${currentUser.taxNumber}</option>`);
            select.value = currentUser.taxNumber;
        }
    }
}

// تحميل الفواتير غير المسددة للربط
function loadUnpaidInvoicesForPayment() {
    const container = document.getElementById('linkedInvoicesContainer');
    const customerId = document.getElementById('paymentCustomer').value;
    
    if (!customerId) {
        container.innerHTML = '<p style="color:var(--text-muted);">اختر العميل أولاً لعرض فواتيره</p>';
        return;
    }
    
    const customerInvoices = invoicesData.filter(inv => {
        const payee = inv['payee-customer-id'] || '';
        const contract = inv['contract-customer-id'] || '';
        return payee.includes(customerId) || contract.includes(customerId);
    });
    
    // ✅ تصفية حسب تاريخ الفاتورة (finalized-date)
    const dateFrom = document.getElementById('paymentDateFrom')?.value;
    const dateTo = document.getElementById('paymentDateTo')?.value;
    
    let filteredByDate = customerInvoices;
    if (dateFrom || dateTo) {
        filteredByDate = customerInvoices.filter(inv => {
            const invDate = (inv['finalized-date'] || inv['created'] || '').slice(0, 10);
            if (!invDate) return true;
            if (dateFrom && invDate < dateFrom) return false;
            if (dateTo && invDate > dateTo) return false;
            return true;
        });
    }
    
    if (filteredByDate.length === 0) {
        container.innerHTML = '<p style="color:var(--text-muted);">لا توجد فواتير لهذا العميل في هذه الفترة</p>';
        return;
    }
    
    // ✅ جمع المبالغ المدفوعة والمعلقة لكل فاتورة
    const invoicePaidAmounts = {};
    const invoiceHasPending = {};
    
    paymentsData.forEach(p => {
        if (p.linkedInvoices && Array.isArray(p.linkedInvoices)) {
            p.linkedInvoices.forEach(key => {
                if (p.status === 'confirmed' || p.isOpeningBalance) {
                    const amountPerInvoice = paymentShareForInvoice(p, key);
                    if (!invoicePaidAmounts[key]) invoicePaidAmounts[key] = 0;
                    invoicePaidAmounts[key] += amountPerInvoice;
                }
                if (p.status === 'pending') {
                    invoiceHasPending[key] = true;
                }
            });
        }
    });
    
    // ✅ تصفية الفواتير
    const unpaidInvoices = [];
    filteredByDate.forEach(inv => {
        const key = getInvoiceKey(inv);
        
        // ✅ الفاتورة التي لها سداد معلق لا تظهر
        if (invoiceHasPending[key]) return;
        
        // ✅ حساب المبلغ بالعملة الأصلية
        const currency = inv['currency'] || 'EGP';
        const exRate = inv['flex-string-06'] || 48.0215;
        const originalTotal = inv['total-total'] || 0;
        const martyr = (inv['final-number'] || '').startsWith('P') ? 0 : 5;
        
        let invoiceTotal, displayCurrency;
        if (currency === 'USAD') {
            invoiceTotal = (originalTotal + martyr) / exRate;
            displayCurrency = 'USD';
        } else {
            invoiceTotal = originalTotal + martyr;
            displayCurrency = 'EGP';
        }
        
        const paid = invoicePaidAmounts[key] || 0;
        const remaining = invoiceTotal - paid;
        
        // ✅ الفاتورة المسددة كلياً لا تظهر
        if (remaining <= 0.01) return;
        
        unpaidInvoices.push({
            invoice: inv,
            key: key,
            total: invoiceTotal,
            currency: displayCurrency,
            paid: paid,
            remaining: remaining
        });
    });
    
    // ✅ ترتيب الفواتير تنازلياً حسب الرقم التسلسلي
    unpaidInvoices.sort((a, b) => {
        const getNum = (finalNumber) => {
            if (!finalNumber) return 0;
            const parts = finalNumber.split('-');
            if (parts.length > 1) {
                return parseInt(parts[parts.length - 1]) || 0;
            }
            return 0;
        };
        const numA = getNum(a.invoice['final-number']);
        const numB = getNum(b.invoice['final-number']);
        return numB - numA;
    });
    
    if (unpaidInvoices.length === 0) {
        container.innerHTML = '<p style="color:#4ade80;">✅ جميع فواتير هذا العميل تم سدادها أو لها سداد قيد الانتظار</p>';
        return;
    }
    
    let html = `<p style="font-size:0.8em; color:var(--text-muted); margin-bottom:8px;">
        ${unpaidInvoices.length} فاتورة متاحة للسداد من أصل ${filteredByDate.length}
    </p>`;
    html += '<table style="width:100%; font-size:0.8em;">';
    html += '<thead><tr><th>تحديد</th><th>رقم الفاتورة</th><th>التاريخ</th><th>السفينة</th><th>تاريخ الرحلة</th><th>الإجمالي</th><th>العملة</th><th>الحالة</th></tr></thead><tbody>';
    
    unpaidInvoices.forEach(item => {
        const invDate = (item.invoice['finalized-date'] || item.invoice['created'] || '').slice(0, 10);
        const voyageDate = item.invoice['flex-date-02'] ? item.invoice['flex-date-02'].slice(0, 10) : '-';
        
        html += `<tr>
            <td><input type="checkbox" class="link-invoice-check" value="${item.key}" onchange="updateLinkedTotal()" data-remaining="${item.remaining.toFixed(2)}"></td>
            <td>${item.invoice['final-number'] || item.invoice['draft-number'] || '-'}</td>
            <td>${invDate || '-'}</td>
            <td>${item.invoice['key-word1'] || '-'}</td>
            <td>${voyageDate}</td>
            <td>${formatNumberWithCommas(item.total.toFixed(2))}</td>
            <td>${item.currency}</td>
            <td>${item.paid > 0 ? '<span style="background:rgba(245,158,11,0.15); color:#fbbf24; padding:2px 8px; border-radius:4px; font-size:0.7em; font-weight:600;">مسدد جزئياً</span>' : '-'}</td>
        </tr>`;
    });
    
    html += '</tbody></table>';
    container.innerHTML = html;
}

// تحديث إجمالي الفواتير المرتبطة
function updateLinkedTotal() {
    const checks = document.querySelectorAll('.link-invoice-check:checked');
    let total = 0;
    let currency = null;
    
    checks.forEach(cb => {
        const row = cb.closest('tr');
        const cells = row?.querySelectorAll('td');
        const currencyCell = cells?.[cells.length - 1];
        const rowCurrency = currencyCell?.textContent?.trim();
        
        // ✅ تحديث العملة لكل فاتورة محددة (وليس فقط الأولى)
        if (rowCurrency && (rowCurrency === 'USD' || rowCurrency === 'EGP')) {
            currency = rowCurrency;
        }
        
        total += parseFloat(cb.dataset.remaining) || 0;
    });
    
    document.getElementById('paymentAmount').value = total > 0 ? total.toFixed(2) : '';
    if (currency) {
        document.getElementById('paymentCurrency').value = currency;
    }
}

// إرسال السداد للحفظ
window.submitPayment = async function() {
    const customerId = document.getElementById('paymentCustomer').value;
    const amount = parseFloat(document.getElementById('paymentAmount').value);
    const currency = document.getElementById('paymentCurrency').value;
    const date = document.getElementById('paymentDate').value;
    const method = document.getElementById('paymentMethod').value;
    const reference = document.getElementById('paymentReference').value;
    const notes = document.getElementById('paymentNotes').value;
    
    // التحقق من الحقول المطلوبة
    if (!customerId) {
        showPaymentMessage('الرجاء اختيار العميل', 'error');
        return;
    }
    if (!amount || amount <= 0) {
        showPaymentMessage('الرجاء إدخال مبلغ صحيح', 'error');
        return;
    }
    if (!date) {
        showPaymentMessage('الرجاء إدخال تاريخ السداد', 'error');
        return;
    }
    
    // جمع الفواتير المرتبطة
    const linkedChecks = document.querySelectorAll('.link-invoice-check:checked');
    const linkedInvoices = [];
    const invoiceAmounts = {};
    let totalRemaining = 0;
    
    linkedChecks.forEach(cb => {
        linkedInvoices.push(cb.value);
        const remaining = parseFloat(cb.dataset.remaining) || parseFloat(cb.dataset.total) || 0;
        invoiceAmounts[cb.value] = remaining;
        totalRemaining += remaining;
    });
    
    // تحديد هل هو سداد جزئي أم كلي
    const isPartial = linkedInvoices.length > 0 && amount < totalRemaining;
    
    // تجهيز بيانات السداد
    const paymentData = {
        customerId: customerId,
        username: currentUser.username,
        amount: amount,
        currency: currency,
        exchangeRate: currency === 'USD' ? (exchangeRate || 48.0215) : 1,
        date: date,
        method: method,
        reference: reference,
        bankName: document.getElementById('paymentBankName').value,
        chequeNumber: document.getElementById('paymentChequeNumber').value,
        chequeDate: document.getElementById('paymentChequeDate').value,
        chequeBank: document.getElementById('paymentChequeBank').value,
        cardType: document.getElementById('paymentCardType').value,
        cardLast4: document.getElementById('paymentCardLast4').value,
        notes: notes,
        linkedInvoices: linkedInvoices,
        partialPayment: isPartial,
        invoiceAmounts: invoiceAmounts,
        status: currentUser?.userType === 'admin' ? 'confirmed' : 'pending',
        createdBy: currentUser.username
    };
    
    showPaymentMessage('جاري حفظ السداد...', 'info');
    
    const result = await savePaymentToCloud(paymentData);
    
    if (result?.success) {
        const paymentId = result.payment.id;
        
        // ✅ رفع المرفقات إن وجدت
        const attachmentInput = document.getElementById('paymentAttachment');
        if (attachmentInput && attachmentInput.files.length > 0) {
            await uploadPaymentAttachments(paymentId, attachmentInput.files);
        }
        
        // ✅ تحديث فوري للسدادات
        await loadPaymentsFromCloud(currentUser.username);
        
        const statusText = isPartial ? 'سداد جزئي' : (linkedInvoices.length > 0 ? 'سداد كلي' : 'سداد بدون فواتير');
        showPaymentMessage(`✅ تم تسجيل ${statusText} بنجاح!`, 'success');
        setTimeout(() => closePaymentModal(), 1500);
        
        // ✅ تحديث عرض السدادات إذا كان التبويب مفتوحاً
        if (document.querySelector('.type-tab.active')?.textContent?.includes('السدادات')) {
            filteredPayments = [...paymentsData];
            renderPaymentsView();
        }
        
        // ✅ تحديث عرض الفواتير فوراً (حالة السداد)
        if (currentUser?.isGuest) {
            filterInvoicesByGuest(currentUser.taxNumber, currentUser.blNumber);
        } else {
            filterInvoicesByUser();
        }
    } else {
        showPaymentMessage('❌ فشل حفظ السداد', 'error');
    }
};

// ✅ دالة جديدة: رفع مرفقات السداد
async function uploadPaymentAttachments(paymentId, files) {
    const maxFiles = 3;
    const fileCount = Math.min(files.length, maxFiles);
    
    for (let i = 0; i < fileCount; i++) {
        const file = files[i];
        
        // التحقق من نوع الملف
        const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf'];
        if (!allowedTypes.includes(file.type)) {
            console.warn(`⚠️ نوع ملف غير مدعوم: ${file.name}`);
            continue;
        }
        
        // التحقق من حجم الملف (أقصى 5MB)
        if (file.size > 5 * 1024 * 1024) {
            console.warn(`⚠️ حجم الملف كبير جداً: ${file.name}`);
            continue;
        }
        
        try {
            // تحويل الملف إلى Base64
            const base64 = await fileToBase64(file);
            
            showPaymentMessage(`جاري رفع المرفق ${i + 1} من ${fileCount}...`, 'info');
            
            // إرسال المرفق إلى Apps Script
            const response = await fetch(PAYMENTS_API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain' },
                body: JSON.stringify({
                    action: 'upload_attachment',
                    paymentId: paymentId,
                    fileName: `${paymentId}_${file.name}`,
                    fileContent: base64.split(',')[1], // إزالة رأس data:image/...;base64,
                    mimeType: file.type
                })
            });
            
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            
            if (data.success) {
                console.log(`✅ تم رفع المرفق: ${file.name}`);
            } else {
                console.error(`❌ فشل رفع المرفق: ${data.error}`);
            }
        } catch (error) {
            console.error(`❌ خطأ في رفع المرفق ${file.name}:`, error);
        }
    }
}

// ✅ دالة مساعدة: تحويل File إلى Base64
function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => resolve(reader.result);
        reader.onerror = error => reject(error);
    });
}

// عرض رسالة في نافذة السداد
function showPaymentMessage(msg, type) {
    const div = document.getElementById('paymentMessage');
    div.textContent = msg;
    div.className = `login-message ${type}`;
    div.style.display = 'block';
}

// ============================================
// دوال كشف الحساب
// ============================================

// فتح كشف الحساب


// إغلاق كشف الحساب
window.closeStatementModal = function() {
    const modal = document.getElementById('accountStatementModal');
    if (modal) {
        modal.style.display = 'none';
        modal.classList.remove('show');
    }
};

// ============================================
// فتح كشف الحساب
// ============================================
// ============================================
// فتح كشف الحساب
// ============================================
window.openAccountStatement = async function(customerId) {
    if (!customerId && currentUser) {
        customerId = currentUser.taxNumber || currentUser.contractCustomerId || 
                    (currentUser.customerIds && currentUser.customerIds.length > 0 ? currentUser.customerIds[0] : '');
    }
    if (!customerId) {
        showNotification('لا يمكن تحديد العميل', 'error');
        return;
    }
    
    openModal('accountStatementModal');
    updatePageTitle('كشف حساب', '', '');
    updateSidebarActive('statement');
    
    // ملء قائمة الحسابات
    const select = document.getElementById('statementAccount');
    if (select && select.options.length <= 1) {
        select.innerHTML = '<option value="">اختر الحساب...</option>';
        if (currentUser?.userType === 'admin') {
            const allCustomers = [...new Set(invoicesData.map(inv => 
                inv['payee-customer-id'] || inv['contract-customer-id'] || ''
            ).filter(c => c))];
            allCustomers.sort();
            allCustomers.forEach(id => {
                select.insertAdjacentHTML('beforeend', `<option value="${id}" ${id === customerId ? 'selected' : ''}>${id}</option>`);
            });
        } else if (currentUser.customerIds && currentUser.customerIds.length > 0) {
            currentUser.customerIds.forEach(id => {
                select.insertAdjacentHTML('beforeend', `<option value="${id}" ${id === customerId ? 'selected' : ''}>${id}</option>`);
            });
        } else if (currentUser.contractCustomerId) {
            select.insertAdjacentHTML('beforeend', `<option value="${currentUser.contractCustomerId}" selected>${currentUser.contractCustomerId}</option>`);
        } else {
            select.insertAdjacentHTML('beforeend', `<option value="${currentUser.taxNumber}" selected>${currentUser.taxNumber}</option>`);
        }
    }
    
    // تحميل السدادات (مرة واحدة)
    await loadPaymentsFromCloud(currentUser?.username);
    
    // تعيين الحساب المحدد
    if (customerId) {
        select.value = customerId;
    }
    
    // بناء واجهة الفلترة + منطقة المحتوى
    const statementBody = document.getElementById('statementBody');
    const today = new Date().toISOString().slice(0,10);
    
    // حساب تاريخ بداية الشهر (ليكون افتراضياً)
    const firstDay = new Date();
    firstDay.setDate(1);
    const firstDayStr = firstDay.toISOString().slice(0,10);
    
    statementBody.innerHTML = `
        <div class="filter-section" style="padding: 12px; background: var(--bg-hover); border-radius: 8px; margin-bottom: 15px; border: 1px solid var(--border-light);">
            <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center;">
                <label style="font-size:0.9em; font-weight:600; color:var(--text-muted);">من تاريخ:</label>
                <input type="date" id="statementDateFrom" value="${firstDayStr}" style="padding: 6px 10px; border-radius: 6px; border: 1px solid var(--border); background: var(--input-bg); color: var(--text); font-family: 'Cairo', sans-serif;">
                <label style="font-size:0.9em; font-weight:600; color:var(--text-muted);">إلى تاريخ:</label>
                <input type="date" id="statementDateTo" value="${today}" style="padding: 6px 10px; border-radius: 6px; border: 1px solid var(--border); background: var(--input-bg); color: var(--text); font-family: 'Cairo', sans-serif;">
                <button class="btn btn-primary" onclick="updateStatement()" style="padding: 6px 18px;">
                    <i class="fas fa-sync-alt"></i> عرض
                </button>
            </div>
        </div>
        <div class="content-section" style="min-height: 150px;">
            <div style="text-align:center; padding: 40px; color: var(--text-muted);">
                <i class="fas fa-info-circle" style="font-size: 2.5em; opacity:0.5;"></i>
                <p style="margin-top:10px; font-size:1.1em;">اختر الفترة ثم اضغط على "عرض"</p>
            </div>
        </div>
    `;
};

// ============================================
// تحديث كشف الحساب (عند الضغط على زر عرض)
// ============================================
window.updateStatement = async function() {
    const accountId = document.getElementById('statementAccount').value;
    if (!accountId) {
        showNotification('الرجاء اختيار الحساب', 'warning');
        return;
    }
    
    const dateFrom = document.getElementById('statementDateFrom')?.value || '';
    const dateTo = document.getElementById('statementDateTo')?.value || '';
    
    const statementBody = document.getElementById('statementBody');
    const contentSection = statementBody.querySelector('.content-section');
    if (!contentSection) return;
    
    // عرض رسالة تحميل
    contentSection.innerHTML = '<div style="text-align:center; padding: 50px;"><i class="fas fa-spinner fa-spin" style="font-size:2em;"></i><p style="margin-top:10px;">جاري تحميل كشف الحساب...</p></div>';
    
    // تصفية فواتير هذا الحساب
    const customerInvoices = invoicesData.filter(inv => {
        const payee = (inv['payee-customer-id'] || '').toLowerCase();
        const contract = (inv['contract-customer-id'] || '').toLowerCase();
        const acc = accountId.toLowerCase();
        return payee.includes(acc) || contract.includes(acc);
    });
    
    // تصفية سدادات هذا الحساب
    const customerPayments = paymentsData.filter(p => 
        p.customerId && p.customerId.toLowerCase() === accountId.toLowerCase() && 
        (p.status === 'confirmed' || p.isOpeningBalance)
    );
    
    // بناء كشف الحساب
    await buildAccountStatement(customerInvoices, customerPayments, accountId, dateFrom, dateTo);
};

// ============================================
// بناء كشف الحساب (النسخة النهائية مع تثبيت الرصيد الافتتاحي والمرحل)
// ============================================
async function buildAccountStatement(invoices, payments, accountId, dateFrom, dateTo) {
    let transactions = [];
    
    // تأكد من تحميل بيانات إشعارات الخصم
    if (typeof creditData !== 'undefined' && creditData.length === 0) {
        await loadCreditDataFromDrive();
    }
    
    const targetId = accountId.toLowerCase();
    
    // ============================================
    // الحصول على تاريخ بداية العميل (startDate)
    // ============================================
    let userStartDate = null;
    const user = users.find(u => 
        (u.customerIds && u.customerIds.some(id => id.toLowerCase() === targetId)) ||
        (u.contractCustomerId && u.contractCustomerId.toLowerCase() === targetId) ||
        (u.taxNumber && u.taxNumber.toLowerCase() === targetId)
    );
    if (user && user.startDate) {
        userStartDate = user.startDate;
        console.log(`📅 تاريخ بداية العميل ${accountId}: ${userStartDate}`);
    }
    
    // ============================================
    // البحث عن الرصيد الافتتاحي
    // ============================================
    const openingBalanceRecord = paymentsData.find(p => 
        p.customerId && p.customerId.toLowerCase() === targetId && 
        p.isOpeningBalance === true && 
        p.status === 'confirmed'
    );
    
    let openingBalanceAmount = 0;
    let openingBalanceCurrency = 'EGP';
    let openingBalanceType = 'credit';
    let openingBalanceDate = '1900-01-01';
    let hasOpeningBalance = false;
    
    if (openingBalanceRecord) {
        openingBalanceAmount = openingBalanceRecord.amount;
        openingBalanceCurrency = openingBalanceRecord.currency || 'EGP';
        openingBalanceType = openingBalanceRecord.balanceType || 'credit';
        openingBalanceDate = openingBalanceRecord.date || '1900-01-01';
        hasOpeningBalance = true;
        console.log('✅ تم العثور على الرصيد الافتتاحي:', openingBalanceAmount, openingBalanceCurrency);
    } else {
        console.log('⚠️ لا يوجد رصيد افتتاحي لهذا العميل');
    }
    
    // ============================================
    // جمع الحركات (مع فلترة التاريخ)
    // ============================================
    
    // 1. الفواتير (نطاق التاريخ)
    invoices.forEach(inv => {
        const invDate = (inv['finalized-date'] || inv['created'] || '').slice(0, 10);
        if (dateFrom && invDate < dateFrom) return;
        if (dateTo && invDate > dateTo) return;
        
        const currency = inv['currency'] || 'EGP';
        const exRate = inv['flex-string-06'] || 48.0215;
        const total = (inv['total-total'] || 0) + ((inv['final-number'] || '').startsWith('P') ? 0 : 5);
        let amount = (currency === 'USAD') ? total / exRate : total;
        let curr = (currency === 'USAD') ? 'USD' : 'EGP';
        
        transactions.push({
            date: invDate,
            desc: `فاتورة ${inv['final-number'] || inv['draft-number']}`,
            ref: getInvoiceKey(inv),
            debit: amount,
            credit: 0,
            currency: curr,
            isOpening: false
        });
    });
    
    // 2. إشعارات الخصم (نطاق التاريخ)
    if (typeof creditData !== 'undefined' && creditData.length > 0) {
        const customerCredits = creditData.filter(c => {
            if (!c.customerId) return false;
            return c.customerId.toLowerCase() === targetId;
        });
        customerCredits.forEach(c => {
            const creditDate = c.date ? c.date.slice(0,10) : '';
            if (dateFrom && creditDate < dateFrom) return;
            if (dateTo && creditDate > dateTo) return;
            
            const amount = c.displayAmount + c.displayTax;
            const currency = c.currency === 'USAD' ? 'USD' : 'EGP';
            transactions.push({
                date: creditDate,
                desc: `إشعار خصم: ${c.finalNumber || c.draftNumber || c.serial || '-'}`,
                ref: c.serial,
                debit: 0,
                credit: amount,
                currency: currency,
                isOpening: false
            });
        });
    }
    
    // 3. السدادات (باستثناء الرصيد الافتتاحي، نطاق التاريخ)
    payments.forEach(p => {
        if (p.isOpeningBalance) return;
        const payDate = p.date || '';
        if (dateFrom && payDate < dateFrom) return;
        if (dateTo && payDate > dateTo) return;
        
        transactions.push({
            date: payDate,
            desc: `سداد - ${getPaymentMethodName(p.method)}`,
            ref: p.id,
            debit: 0,
            credit: p.amount,
            currency: p.currency,
            isOpening: false
        });
    });
    
    // ترتيب الحركات حسب التاريخ
    transactions.sort((a, b) => new Date(a.date) - new Date(b.date));
    
    // ============================================
    // حساب الرصيد المرحل (فقط إذا كان dateFrom > userStartDate)
    // ============================================
    let carryForwardBalance = 0;
    let carryForwardCurrency = 'EGP';
    let hasCarryForward = false;
    
    if (dateFrom && userStartDate && dateFrom > userStartDate) {
        // جمع جميع الحركات من userStartDate إلى dateFrom (غير شامل)
        const allInvoices = invoicesData.filter(inv => {
            const payee = (inv['payee-customer-id'] || '').toLowerCase();
            const contract = (inv['contract-customer-id'] || '').toLowerCase();
            return payee.includes(targetId) || contract.includes(targetId);
        });
        
        const allPayments = paymentsData.filter(p => 
            p.customerId && p.customerId.toLowerCase() === targetId && 
            (p.status === 'confirmed' || p.isOpeningBalance)
        );
        
        let tempBalance = 0;
        let tempCurrency = 'EGP';
        
        // نبدأ من الرصيد الافتتاحي (إن وجد)
        if (hasOpeningBalance) {
            const isCredit = openingBalanceType !== 'debit';
            tempBalance = isCredit ? openingBalanceAmount : -openingBalanceAmount;
            tempCurrency = openingBalanceCurrency;
        } else {
            tempBalance = 0;
            tempCurrency = 'EGP';
        }
        
        // نضيف الفواتير من userStartDate إلى dateFrom (غير شامل)
        allInvoices.forEach(inv => {
            const invDate = (inv['finalized-date'] || inv['created'] || '').slice(0, 10);
            if (invDate && invDate >= userStartDate && invDate < dateFrom) {
                const currency = inv['currency'] || 'EGP';
                const exRate = inv['flex-string-06'] || 48.0215;
                const total = (inv['total-total'] || 0) + ((inv['final-number'] || '').startsWith('P') ? 0 : 5);
                let amount = (currency === 'USAD') ? total / exRate : total;
                tempBalance -= amount;
                tempCurrency = (currency === 'USAD') ? 'USD' : 'EGP';
            }
        });
        
        // نضيف إشعارات الخصم من userStartDate إلى dateFrom (غير شامل)
        if (typeof creditData !== 'undefined' && creditData.length > 0) {
            const customerCredits = creditData.filter(c => {
                if (!c.customerId) return false;
                return c.customerId.toLowerCase() === targetId;
            });
            customerCredits.forEach(c => {
                const creditDate = c.date ? c.date.slice(0,10) : '';
                if (creditDate && creditDate >= userStartDate && creditDate < dateFrom) {
                    const amount = c.displayAmount + c.displayTax;
                    tempBalance += amount;
                    tempCurrency = (c.currency === 'USAD') ? 'USD' : 'EGP';
                }
            });
        }
        
        // نضيف السدادات (غير الافتتاحية) من userStartDate إلى dateFrom (غير شامل)
        allPayments.forEach(p => {
            if (p.isOpeningBalance) return;
            const payDate = p.date || '';
            if (payDate && payDate >= userStartDate && payDate < dateFrom) {
                tempBalance += p.amount;
                tempCurrency = p.currency || 'EGP';
            }
        });
        
        carryForwardBalance = tempBalance;
        carryForwardCurrency = tempCurrency;
        hasCarryForward = true;
    }
    
    // ============================================
    // بناء الجدول
    // ============================================
    let balance = 0;
    let totalDebit = 0;
    let totalCredit = 0;
    
    let html = `
        <h3>كشف حساب: ${accountId}</h3>
        <p>تاريخ التقرير: ${new Date().toLocaleDateString('ar-EG')}</p>
        ${dateFrom || dateTo ? `<p>الفترة: ${dateFrom || 'البداية'} إلى ${dateTo || 'النهاية'}</p>` : ''}
        <table class="data-table" style="width:100%; margin-top:15px;">
            <thead><tr>
                <th>التاريخ</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th><th>نوع الرصيد</th>
            </tr></thead><tbody>`;
    
    // ✅ عرض الرصيد الافتتاحي (دائماً في الأعلى إذا كان موجوداً)
    if (hasOpeningBalance) {
        const isCredit = openingBalanceType !== 'debit';
        const openingAmount = openingBalanceAmount;
        const openingCurrency = openingBalanceCurrency;
        
        balance = isCredit ? openingAmount : -openingAmount;
        if (isCredit) {
            totalCredit += openingAmount;
        } else {
            totalDebit += openingAmount;
        }
        
        const balanceType = balance >= 0 ? 'دائن' : 'مدين';
        const balanceColor = balance >= 0 ? 'green' : 'red';
        html += `<tr style="background: rgba(99,102,241,0.08); font-weight:600;">
            <td>${openingBalanceDate}</td>
            <td>رصيد افتتاحي</td>
            <td>${!isCredit ? formatNumberWithCommas(openingAmount.toFixed(2)) + ' ' + openingCurrency : '-'}</td>
            <td>${isCredit ? formatNumberWithCommas(openingAmount.toFixed(2)) + ' ' + openingCurrency : '-'}</td>
            <td>${formatNumberWithCommas(Math.abs(balance).toFixed(2))} ${openingCurrency}</td>
            <td style="color:${balanceColor}; font-weight:bold;">${balanceType}</td>
        </tr>`;
    } else {
        // إذا لم يوجد رصيد افتتاحي، نبدأ بصفر
        balance = 0;
        html += `<tr style="background: rgba(99,102,241,0.05); font-weight:600;">
            <td>-</td>
            <td>بداية الرصيد</td>
            <td>-</td>
            <td>-</td>
            <td>0.00</td>
            <td style="color:gray;">محايد</td>
        </tr>`;
    }
    
    // ✅ عرض الرصيد المرحل إذا تم حسابه (فقط إذا كان dateFrom > userStartDate)
    if (hasCarryForward) {
        // تحديث الرصيد الحالي إلى قيمة الرصيد المرحل
        balance = carryForwardBalance;
        const balanceType = balance >= 0 ? 'دائن' : 'مدين';
        const balanceColor = balance >= 0 ? 'green' : 'red';
        html += `<tr style="background: rgba(255,215,0,0.15); font-weight:700; border-top: 2px solid var(--border);">
            <td>${dateFrom}</td>
            <td>رصيد مرحل</td>
            <td>${balance < 0 ? formatNumberWithCommas(Math.abs(balance).toFixed(2)) + ' ' + carryForwardCurrency : '-'}</td>
            <td>${balance > 0 ? formatNumberWithCommas(balance.toFixed(2)) + ' ' + carryForwardCurrency : '-'}</td>
            <td>${formatNumberWithCommas(Math.abs(balance).toFixed(2))} ${carryForwardCurrency}</td>
            <td style="color:${balanceColor}; font-weight:bold;">${balanceType}</td>
        </tr>`;
    }
    
    // ✅ عرض الحركات (ضمن النطاق الزمني)
    transactions.forEach(t => {
        // تحديث الرصيد
        balance = balance - t.debit + t.credit;
        totalDebit += t.debit;
        totalCredit += t.credit;
        
        let rowStyle = '';
        if (t.desc.startsWith('سداد')) {
            rowStyle = 'background: rgba(34,197,94,0.06);';
        }
        const balanceType = balance >= 0 ? 'دائن' : 'مدين';
        const balanceColor = balance >= 0 ? 'green' : 'red';
        
        html += `<tr style="${rowStyle}">
            <td>${t.date}</td>
            <td>${t.desc}</td>
            <td>${t.debit > 0 ? formatNumberWithCommas(t.debit.toFixed(2)) + ' ' + t.currency : '-'}</td>
            <td>${t.credit > 0 ? formatNumberWithCommas(t.credit.toFixed(2)) + ' ' + t.currency : '-'}</td>
            <td style="font-weight:700;">${formatNumberWithCommas(Math.abs(balance).toFixed(2))} ${t.currency}</td>
            <td style="color:${balanceColor}; font-weight:bold;">${balanceType}</td>
        </tr>`;
    });
    
    // ✅ إضافة صف الإجمالي
    const totalCurrency = (transactions.length > 0) ? transactions[0].currency : 'EGP';
    html += `<tr style="background: rgba(255,215,0,0.15); font-weight:bold; border-top: 2px solid var(--border);">
        <td>-</td>
        <td style="font-weight:bold;">الإجمالي</td>
        <td>${totalDebit > 0 ? formatNumberWithCommas(totalDebit.toFixed(2)) + ' ' + totalCurrency : '-'}</td>
        <td>${totalCredit > 0 ? formatNumberWithCommas(totalCredit.toFixed(2)) + ' ' + totalCurrency : '-'}</td>
        <td>-</td>
        <td>-</td>
    </tr>`;
    
    // ✅ الرصيد النهائي
    const finalBalanceType = balance >= 0 ? 'دائن (لصالحك)' : 'مدين (عليك)';
    const finalBalanceColor = balance >= 0 ? 'green' : 'red';
    html += `</tbody></table>
        <div style="margin-top:15px; padding:12px; background:${balance >= 0 ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.1)'}; border-radius:8px; text-align:center;">
            <strong style="color:${finalBalanceColor};">الرصيد النهائي: ${formatNumberWithCommas(Math.abs(balance).toFixed(2))} ${finalBalanceType}</strong>
            <br><span style="font-size:0.9em; color:var(--text-muted);">
                إجمالي المدين: ${formatNumberWithCommas(totalDebit.toFixed(2))} | 
                إجمالي الدائن: ${formatNumberWithCommas(totalCredit.toFixed(2))}
            </span>
        </div>`;
    
    // ✅ تحديث القسم المخصص للمحتوى
    const statementBody = document.getElementById('statementBody');
    let contentSection = statementBody.querySelector('.content-section');
    if (!contentSection) {
        contentSection = document.createElement('div');
        contentSection.className = 'content-section';
        statementBody.appendChild(contentSection);
    }
    contentSection.innerHTML = html;
}

// الحصول على اسم طريقة السداد بالعربية
function getPaymentMethodName(method) {
    const names = {
        'bank_transfer': 'تحويل بنكي',
        'cash': 'نقدي',
        'cheque': 'شيك',
        'credit_card': 'بطاقة ائتمان',
        'direct_deposit': 'إيداع مباشر',
        'postal_order': 'حوالة بريدية',
        'other': 'أخرى',
        'opening_balance': 'رصيد افتتاحي'
    };
    return names[method] || method;
}

// تصدير كشف الحساب PDF
window.exportStatementPDF = function() {
    const content = document.getElementById('statementBody');
    if (!content || !content.innerHTML.trim()) return;
    
    showNotification('جاري تصدير كشف الحساب PDF...', 'info');
    // يمكن استخدام نفس تقنية html2canvas + jsPDF
    if (typeof html2canvas !== 'undefined' && typeof jspdf !== 'undefined') {
        html2canvas(content).then(canvas => {
            const { jsPDF } = window.jspdf;
            const pdf = new jsPDF('p', 'mm', 'a4');
            const imgData = canvas.toDataURL('image/png');
            const imgWidth = 190;
            const imgHeight = (canvas.height * imgWidth) / canvas.width;
            pdf.addImage(imgData, 'PNG', 10, 10, imgWidth, imgHeight);
            pdf.save(`كشف_حساب_${new Date().toISOString().slice(0,10)}.pdf`);
            showNotification('✅ تم التصدير بنجاح', 'success');
        }).catch(() => {
            showNotification('❌ فشل التصدير', 'error');
        });
    } else {
        showNotification('مكتبات PDF غير متوفرة', 'error');
    }
};

// تصدير كشف الحساب Excel
window.exportStatementExcel = function() {
    const table = document.querySelector('#statementBody table');
    if (!table) return;
    
    const wb = XLSX.utils.table_to_book(table, { sheet: 'كشف حساب' });
    XLSX.writeFile(wb, `كشف_حساب_${new Date().toISOString().slice(0,10)}.xlsx`);
    showNotification('✅ تم التصدير بنجاح', 'success');
};


// ============================================
// عرض كل السدادات (للمدير فقط)
// ============================================

window.openAllPaymentsView = async function() {
    if (!currentUser) {
        showNotification('يرجى تسجيل الدخول', 'error');
        return;
    }
    
    // تحديث مظهر التبويب
    document.querySelectorAll('.type-tab').forEach(tab => tab.classList.remove('active'));
    const paymentsTab = document.querySelector('[onclick="openAllPaymentsView()"]');
    if (paymentsTab) paymentsTab.classList.add('active');
	    updateSidebarActive('payments');
    
    // إخفاء التقارير
    document.getElementById('reportsContainer').style.display = 'none';
    document.getElementById('dataViewContainer').style.display = 'block';
    document.getElementById('pagination').style.display = 'flex';
    
    // إظهار رسالة تحميل
    document.getElementById('dataViewContainer').innerHTML = '<div style="text-align:center; padding: 50px;"><i class="fas fa-spinner fa-spin"></i> جاري تحميل السدادات...</div>';
    document.getElementById('pagination').innerHTML = '';
    
    // تحميل السدادات
    await loadPaymentsFromCloud(currentUser.username);
	    updatePageTitle('السدادات', filteredPayments.length, document.getElementById('totalSum')?.textContent);
    
    // فلترة حسب صلاحيات المستخدم
    if (currentUser.userType !== 'admin') {
        // جمع معرفات المستخدم (رقم ضريبي، رقم عقد، customerIds)
        let userCustomerIds = [];
        if (currentUser.taxNumber) userCustomerIds.push(currentUser.taxNumber.toLowerCase());
        if (currentUser.contractCustomerId) userCustomerIds.push(currentUser.contractCustomerId.toLowerCase());
        if (currentUser.customerIds && Array.isArray(currentUser.customerIds)) {
            currentUser.customerIds.forEach(id => userCustomerIds.push(id.toLowerCase()));
        }
        userCustomerIds = [...new Set(userCustomerIds)]; // إزالة التكرار
        
        console.log('🔍 معرفات المستخدم:', userCustomerIds);
        console.log('📋 إجمالي السدادات قبل الفلترة:', paymentsData.length);
        
        filteredPayments = paymentsData.filter(p => {
            // السداد الذي سجله المستخدم بنفسه
            if (p.createdBy === currentUser.username) return true;
            
            // السداد المرتبط بأحد معرفات العميل (مطابقة كاملة أو جزئية)
            const paymentCustomer = (p.customerId || '').toLowerCase();
            for (const id of userCustomerIds) {
                if (paymentCustomer.includes(id) || id.includes(paymentCustomer)) {
                    return true;
                }
            }
            return false;
        });
        
        console.log('📋 السدادات بعد الفلترة:', filteredPayments.length);
    } else {
        // المدير يرى كل السدادات
        filteredPayments = [...paymentsData];
    }
    
    currentPaymentPage = 1;
    renderPaymentsView();
};

// عرض السدادات كجدول
function renderPaymentsView() {
    if (filteredPayments.length === 0) {
        document.getElementById('dataViewContainer').innerHTML = '<div class="no-data"><i class="fas fa-inbox"></i><p>لا توجد سدادات</p></div>';
        document.getElementById('pagination').innerHTML = '';
        updatePaymentsSummary();
        return;
    }
    
    // ترتيب حسب التاريخ (الأحدث أولاً)
    filteredPayments.sort((a, b) => new Date(b.date) - new Date(a.date));
    
    // ترقيم الصفحات
    const totalPages = itemsPerPagePayments === Infinity ? 1 : Math.ceil(filteredPayments.length / itemsPerPagePayments);
    const start = itemsPerPagePayments === Infinity ? 0 : (currentPaymentPage - 1) * itemsPerPagePayments;
    const end = itemsPerPagePayments === Infinity ? filteredPayments.length : Math.min(start + itemsPerPagePayments, filteredPayments.length);
    const pageData = filteredPayments.slice(start, end);
    
    let html = `
        <div class="table-container">
            <div class="table-toolbar" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px; padding:10px; background:#f8f9fa; border-radius:8px;">
                <div>
                    <button class="btn btn-primary" onclick="openPaymentModal()"><i class="fas fa-plus"></i> سداد جديد</button>
                    <button class="btn btn-info" onclick="openAllPaymentsView()" style="background:#4cc9f0;"><i class="fas fa-sync-alt"></i> تحديث</button>
                </div>
                <div>
                    <span>إجمالي السدادات: <strong>${filteredPayments.length}</strong></span>
                </div>
            </div>
            <table class="data-table pay-table">
                <thead>
                    <tr>
                        <th>رقم السداد</th>
                        <th>العميل</th>
                        <th>المبلغ</th>
                        <th>العملة</th>
                        <th>الطريقة</th>
                        <th>التاريخ</th>
                        <th>الحالة</th>
                        <th>مرفقات</th>
                        <th>إجراءات</th>
                    </tr>
                </thead>
                <tbody>`;
    
    pageData.forEach(p => {
        const statusLabels = { 'pending': '⏳ قيد الانتظار', 'confirmed': '✅ مؤكد', 'rejected': '❌ مرفوض', 'cancelled': '🚫 ملغي' };
        const statusColors = { 'pending': '#f39c12', 'confirmed': '#27ae60', 'rejected': '#e74c3c', 'cancelled': '#95a5a6' };
        const hasInvoices = p.linkedInvoices && p.linkedInvoices.length > 0;
        
        html += `<tr onclick="togglePaymentInvoices('${p.id}')" style="cursor:pointer;">
            <td style="cursor:pointer; color:#4361ee; font-weight:600;">
                ${p.id}
                ${hasInvoices ? ` <i class="fas fa-chevron-down" id="paymentIcon-${p.id}" style="font-size:0.7em; color:#999;"></i>` : ''}
            </td>
            <td>${p.customerId || '-'}</td>
            <td>${formatNumberWithCommas(p.amount.toFixed(2))}</td>
            <td>${p.currency}</td>
            <td>${getPaymentMethodName(p.method)}</td>
            <td>${p.date}</td>
            <td><span style="background:${statusColors[p.status]}; color:white; padding:3px 10px; border-radius:50px; font-size:0.85em;">${statusLabels[p.status] || p.status}</span></td>
            <td style="text-align:center;">
                ${(p.attachmentCount || (p.attachments || []).length) > 0 ? 
                    `<button class="action-btn" onclick="event.stopPropagation(); viewAttachments('${p.id}')" title="عرض المرفقات (${p.attachmentCount || p.attachments.length})" style="background:#4361ee; color:white; width:auto; padding:4px 10px; border-radius:8px; font-weight:700;">
                        <i class="fas fa-paperclip"></i> ${p.attachmentCount || p.attachments.length}
                    </button>` : 
                    '<span style="font-size:0.9em; color:#888;">-</span>'}
            </td>
            <td>
                ${p.status === 'pending' && currentUser?.userType === 'admin' ? `
                    <button class="action-btn edit" onclick="event.stopPropagation(); confirmPaymentInCloud('${p.id}')" title="تأكيد"><i class="fas fa-check"></i></button>
                    <button class="action-btn delete" onclick="event.stopPropagation(); rejectPaymentPrompt('${p.id}')" title="رفض"><i class="fas fa-times"></i></button>
                ` : ''}
                ${p.status === 'pending' && currentUser?.userType !== 'admin' && p.createdBy === currentUser?.username ? `
                    <button class="action-btn delete" onclick="event.stopPropagation(); cancelPaymentInCloud('${p.id}')" title="حذف"><i class="fas fa-trash"></i></button>
                ` : ''}
                ${p.status === 'confirmed' || p.status === 'rejected' ? `
                    <button class="action-btn" onclick="event.stopPropagation(); viewAttachments('${p.id}')" title="عرض"><i class="fas fa-eye"></i></button>
                ` : ''}
            </td>
        </tr>`;
        
        // ✅ صف فرعي للفواتير المرتبطة (مخفي افتراضياً)
        if (hasInvoices) {
            html += `<tr id="paymentInvoices-${p.id}" style="display:none; background:var(--bg-hover);">
                <td colspan="10" style="padding:15px;">
                    <div style="background:var(--bg-card); border-radius:8px; padding:12px; border:1px solid var(--border);">
                        <h4 style="margin-bottom:10px; color:var(--primary);">الفواتير المرتبطة بالسداد</h4>
                        <table style="width:100%; font-size:0.8em;">
                            <thead><tr>
                                <th>رقم الفاتورة</th>
                                <th>التاريخ</th>
                                <th>السفينة</th>
                                <th>${currentInvoiceType === INVOICE_TYPES.POSTPONED ? 'IB/OB ID' : 'البوليصة'}</th>
                                <th>تاريخ الرحلة</th>
                                <th>الإجمالي</th>
                            </tr></thead>
                            <tbody>
                                ${p.linkedInvoices.map(key => {
                                    const inv = findLinkedInvoice(key);
                                    if (inv) {
                                        const currency = inv['currency'] || 'EGP';
                                        const exRate = inv['flex-string-06'] || 48.0215;
                                        const total = (inv['total-total'] || 0) + ((inv['final-number'] || '').startsWith('P') ? 0 : 5);
                                        const invDate = (inv['finalized-date'] || inv['created'] || '').slice(0, 10);
                                        const voyageDate = inv['flex-date-02'] ? inv['flex-date-02'].slice(0, 10) : '-';
                                        
                                        let displayTotal, displayCurrency;
                                        if (currency === 'USAD') {
                                            displayTotal = (total / exRate).toFixed(2);
                                            displayCurrency = 'USD';
                                        } else {
                                            displayTotal = total.toFixed(2);
                                            displayCurrency = 'EGP';
                                        }
                                        
                                        return `<tr>
                                            <td><strong>${inv['final-number'] || inv['draft-number'] || key}</strong></td>
                                            <td>${invDate}</td>
                                            <td>${inv['key-word1'] || '-'}</td>
                                            <td>${inv['key-word2'] || '-'}</td>
                                            <td>${voyageDate}</td>
                                            <td style="font-weight:600;">${formatNumberWithCommas(displayTotal)} ${displayCurrency}</td>
                                        </tr>`;
                                    }
                                    return `<tr><td>${key}</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td></tr>`;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                </td>
            </tr>`;
        }
    });
    
    html += `</tbody></table></div>`;
    
    document.getElementById('dataViewContainer').innerHTML = html;
    
    // ترقيم الصفحات
    renderPaymentsPagination(totalPages);
    updatePaymentsSummary();
}

// ترقيم صفحات السدادات
function renderPaymentsPagination(totalPages) {
    if (itemsPerPagePayments === Infinity || totalPages <= 1) {
        document.getElementById('pagination').innerHTML = '';
        return;
    }
    
    let html = '';
    html += `<button class="pagination-btn" onclick="changePaymentPage(${currentPaymentPage - 1})" ${currentPaymentPage === 1 ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button>`;
    
    for (let i = 1; i <= totalPages; i++) {
        html += `<button class="pagination-btn ${i === currentPaymentPage ? 'active' : ''}" onclick="changePaymentPage(${i})">${i}</button>`;
    }
    
    html += `<button class="pagination-btn" onclick="changePaymentPage(${currentPaymentPage + 1})" ${currentPaymentPage === totalPages ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>`;
    
    document.getElementById('pagination').innerHTML = html;
}

// تغيير صفحة السدادات
function changePaymentPage(page) {
    const totalPages = itemsPerPagePayments === Infinity ? 1 : Math.ceil(filteredPayments.length / itemsPerPagePayments);
    if (page >= 1 && page <= totalPages) {
        currentPaymentPage = page;
        renderPaymentsView();
    }
}

// تحديث ملخص السدادات
function updatePaymentsSummary() {
    let totalConfirmed = 0;
    let totalPending = 0;
    
    filteredPayments.forEach(p => {
        if (p.status === 'confirmed' || p.isOpeningBalance) {
            totalConfirmed += p.amount;
        } else if (p.status === 'pending') {
            totalPending += p.amount;
        }
    });
    
    document.getElementById('invoiceCount').textContent = filteredPayments.length;
    document.getElementById('totalSum').innerHTML = totalConfirmed.toFixed(2);
    document.getElementById('taxSum').innerHTML = totalPending.toFixed(2);
    document.getElementById('totalUSD').innerHTML = '0.00';
    document.getElementById('totalEGPWithoutTax').innerHTML = '0.00';
    document.getElementById('totalMartyr').innerHTML = '0.00';
}

// طلب سبب الرفض
window.rejectPaymentPrompt = function(paymentId) {
    const reason = prompt('أدخل سبب الرفض:');
    if (reason !== null && reason.trim() !== '') {
        rejectPaymentInCloud(paymentId, reason).then(result => {
            if (result?.success) {
                openAllPaymentsView(); // تحديث العرض
            }
        });
    }
};

// ============================================
// إضافة رصيد افتتاحي (للمدير فقط)
// ============================================
window.openOpeningBalanceModal = function() {
    if (currentUser?.userType !== 'admin') {
        showNotification('غير مصرح', 'error');
        return;
    }
    
    document.getElementById('openingDate').value = new Date().toISOString().slice(0, 10);
    document.getElementById('openingAmount').value = '';
    document.getElementById('openingNotes').value = '';
    document.getElementById('openingMessage').style.display = 'none';
    
    // ملء قائمة العملاء
    const select = document.getElementById('openingCustomer');
    select.innerHTML = '<option value="">اختر العميل...</option>';
    
    if (currentUser?.userType === 'admin') {
        const customers = [...new Set(invoicesData.map(inv => 
            inv['payee-customer-id'] || inv['contract-customer-id'] || ''
        ).filter(c => c))];
        customers.sort();
        customers.forEach(c => {
            select.insertAdjacentHTML('beforeend', `<option value="${c}">${c}</option>`);
        });
    }
    
    // ✅ عند تغيير العميل، تحميل رصيده الحالي
    select.onchange = async function() {
        const customerId = this.value;
        if (!customerId) return;
        
        await loadPaymentsFromCloud(currentUser.username);
        
        const existing = paymentsData.find(p => 
            p.isOpeningBalance === true && p.customerId === customerId
        );
        
        if (existing) {
            document.getElementById('openingAmount').value = existing.amount;
            document.getElementById('openingCurrency').value = existing.currency || 'EGP';
            document.getElementById('openingDate').value = existing.date || '';
            document.getElementById('openingNotes').value = existing.notes || '';
            document.getElementById('openingType').value = existing.balanceType || 'credit';
            showOpeningMessage('⚠️ يوجد رصيد افتتاحي سابق. سيتم تحديثه.', 'info');
        } else {
            document.getElementById('openingAmount').value = '';
            document.getElementById('openingNotes').value = '';
            document.getElementById('openingMessage').style.display = 'none';
        }
    };
    
    document.getElementById('openingBalanceModal').style.display = 'block';
};

window.closeOpeningBalanceModal = function() {
    document.getElementById('openingBalanceModal').style.display = 'none';
};

// عرض سداداته (للعميل والمحاسب)
window.openMyPayments = async function() {
    if (!currentUser) return;
    
    document.getElementById('dataViewContainer').innerHTML = '<div style="text-align:center; padding: 50px;"><i class="fas fa-spinner fa-spin"></i> جاري تحميل سدادتك...</div>';
    document.getElementById('pagination').innerHTML = '';
    
    await loadPaymentsFromCloud(currentUser.username);
    filteredPayments = [...paymentsData];
    currentPaymentPage = 1;
    renderPaymentsView();
};

// فتح تبويب السدادات (حسب الصلاحية)
window.openPaymentsTab = async function() {
    if (!currentUser) return;
    
    // تحديث مظهر التبويب
    document.querySelectorAll('.type-tab').forEach(tab => tab.classList.remove('active'));
    const paymentsTab = document.querySelector('[onclick="openPaymentsTab()"]');
    if (paymentsTab) paymentsTab.classList.add('active');
    
    // إخفاء تقارير الفواتير إن كانت ظاهرة
    document.getElementById('reportsContainer').style.display = 'none';
    document.getElementById('dataViewContainer').style.display = 'block';
    document.getElementById('pagination').style.display = 'flex';
    
    document.getElementById('dataViewContainer').innerHTML = '<div style="text-align:center; padding: 50px;"><i class="fas fa-spinner fa-spin"></i> جاري تحميل السدادات...</div>';
    document.getElementById('pagination').innerHTML = '';
    
    // تحميل السدادات
    await loadPaymentsFromCloud(currentUser.username);
    
    if (currentUser.userType === 'admin') {
        // المدير يرى كل السدادات
        filteredPayments = [...paymentsData];
    } else {
        // باقي المستخدمين يرون سدادتهم فقط
        // جمع معرفات المستخدم
        let userCustomerIds = [];
        if (currentUser.taxNumber) userCustomerIds.push(currentUser.taxNumber.toLowerCase());
        if (currentUser.contractCustomerId) userCustomerIds.push(currentUser.contractCustomerId.toLowerCase());
        if (currentUser.customerIds && Array.isArray(currentUser.customerIds)) {
            currentUser.customerIds.forEach(id => userCustomerIds.push(id.toLowerCase()));
        }
        userCustomerIds = [...new Set(userCustomerIds)]; // إزالة التكرار
        
        console.log('🔍 معرفات المستخدم:', userCustomerIds);
        console.log('📋 إجمالي السدادات قبل الفلترة:', paymentsData.length);
        
        filteredPayments = paymentsData.filter(p => {
            // السداد الذي سجله المستخدم بنفسه
            if (p.createdBy === currentUser.username) return true;
            
            // السداد المرتبط بأحد معرفات العميل
            const paymentCustomer = (p.customerId || '').toLowerCase();
            for (const id of userCustomerIds) {
                if (paymentCustomer.includes(id) || id.includes(paymentCustomer)) {
                    return true;
                }
            }
            return false;
        });
        
        console.log('📋 السدادات بعد الفلترة:', filteredPayments.length);
    }
    
    currentPaymentPage = 1;
    renderPaymentsView();
};


window.viewAttachments = function(paymentId) {
    const payment = paymentsData.find(p => p.id === paymentId);
    if (!payment || !payment.attachments || payment.attachments.length === 0) {
        showNotification('لا توجد مرفقات لهذا السداد', 'info');
        return;
    }
    
    let html = '<div style="padding:10px;">';
    html += `<h4>مرفقات السداد: ${payment.id}</h4>`;
    html += '<div style="display:flex; flex-wrap:wrap; gap:10px; margin-top:10px;">';
    
    payment.attachments.forEach((att, i) => {
        const isImage = att.name.match(/\.(jpg|jpeg|png|gif)$/i);
        const isPDF = att.name.match(/\.pdf$/i);
        
        html += `<div style="border:1px solid #ddd; border-radius:8px; padding:10px; text-align:center; width:150px;">
            ${isImage ? 
                `<img src="https://drive.google.com/thumbnail?id=${att.id}" style="width:100%; height:100px; object-fit:cover; border-radius:4px;" onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%22100%22 height=%22100%22><rect fill=%22%23ddd%22 width=%22100%22 height=%22100%22/><text x=%2250%22 y=%2255%22 text-anchor=%22middle%22 fill=%22%23999%22>📄</text></svg>'">` : 
                `<div style="width:100%; height:100px; background:#f0f0f0; border-radius:4px; display:flex; align-items:center; justify-content:center; font-size:2em;">📄</div>`}
            <div style="font-size:0.75em; margin-top:5px; word-break:break-all;">${att.name}</div>
            <a href="${att.url}" target="_blank" style="font-size:0.7em; color:#4361ee;">فتح</a>
        </div>`;
    });
    
    html += '</div></div>';
    
    document.getElementById('modalBody').innerHTML = html;
    document.getElementById('modalTitle').textContent = 'مرفقات السداد';
    document.getElementById('invoiceModal').style.display = 'block';
};

// سداد سريع من جدول الفواتير
window.quickPayInvoice = async function(invoiceKey, customerId, totalAmount, currency) {
    if (!currentUser) {
        showNotification('يرجى تسجيل الدخول', 'warning');
        return;
    }
    
    // ✅ تصحيح العملة - USAD تصبح USD
    let correctedCurrency = currency || 'EGP';
    if (correctedCurrency === 'USAD') correctedCurrency = 'USD';
    
    // ✅ تحميل السدادات من السحابة لحساب المبلغ المدفوع
    await loadPaymentsFromCloud(currentUser.username);
    
    // ✅ المبلغ المرسل هو المتبقي بالفعل، لا نحتاج لخصم المدفوع مرة أخرى
    const remaining = totalAmount;
    
    // ✅ لكن نحتاج حساب المدفوع للعرض فقط
    let totalPaid = 0;
    paymentsData.forEach(p => {
        if (p.status === 'confirmed' || p.isOpeningBalance) {
            if (p.linkedInvoices && Array.isArray(p.linkedInvoices) && p.linkedInvoices.includes(invoiceKey)) {
                const amountPerInvoice = paymentShareForInvoice(p, invoiceKey);
                totalPaid += amountPerInvoice;
            }
        }
    });
    
    // ✅ إذا تم السداد كلياً، لا داعي لفتح النافذة
    if (remaining <= 0.01) {
        showNotification('✅ هذه الفاتورة مسددة بالكامل', 'success');
        return;
    }
    
    // ✅ تحديد العميل الصحيح
    let finalCustomerId = customerId;
    if (currentUser?.userType === 'admin') {
        finalCustomerId = customerId;
    } else if (currentUser && currentUser.customerIds && currentUser.customerIds.length > 0) {
        const customerLower = customerId.toLowerCase();
        const matched = currentUser.customerIds.find(id => 
            customerLower.includes(id.toLowerCase()) || 
            id.toLowerCase().includes(customerLower)
        );
        if (matched) {
            finalCustomerId = matched;
        } else {
            finalCustomerId = currentUser.customerIds[0];
        }
    } else if (currentUser && currentUser.contractCustomerId) {
        finalCustomerId = currentUser.contractCustomerId;
    }
    
    // ✅ تفعيل مؤشر السداد السريع - يمنع openPaymentModal من تحميل الفواتير
    isQuickPayment = true;
    
    // ✅ فتح النافذة (لن تحمل الفواتير بسبب isQuickPayment = true)
    openPaymentModal();
    
    // ✅ انتظار فتح النافذة بالكامل
    await new Promise(resolve => setTimeout(resolve, 300));
    
    // ✅ تعبئة الحقول تلقائياً
    document.getElementById('paymentCustomer').value = finalCustomerId;
    document.getElementById('paymentAmount').value = remaining.toFixed(2);
    document.getElementById('paymentCurrency').value = correctedCurrency;
    document.getElementById('paymentDate').value = new Date().toISOString().slice(0, 10);
    
    // ✅ البحث عن بيانات الفاتورة للعرض
    const inv = invoicesData.find(i => getInvoiceKey(i) === invoiceKey);
    const invNum = inv ? (inv['final-number'] || inv['draft-number'] || invoiceKey) : invoiceKey;
    
    // ✅ عرض الفاتورة المحددة فقط (وليس كل الفواتير)
    const container = document.getElementById('linkedInvoicesContainer');
    container.innerHTML = `
        <table style="width:100%; font-size:0.85em;">
            <thead><tr><th>تحديد</th><th>رقم الفاتورة</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th></tr></thead>
            <tbody>
                <tr>
                    <td><input type="checkbox" class="link-invoice-check" value="${invoiceKey}" checked onchange="updateLinkedTotal()" data-remaining="${remaining.toFixed(2)}"></td>
                    <td><strong>${invNum}</strong></td>
					<td>${formatNumberWithCommas((totalAmount + totalPaid).toFixed(2))} ${correctedCurrency}</td>
                    <td style="color:var(--success);">${formatNumberWithCommas(totalPaid.toFixed(2))} ${correctedCurrency}</td>
                    <td style="color:var(--danger); font-weight:700;">${formatNumberWithCommas(remaining.toFixed(2))} ${correctedCurrency}</td>
                </tr>
            </tbody>
        </table>
    `;
    
    // ✅ تحديث إجمالي المبلغ
    updateLinkedTotal();
    
    // ✅ إعادة تعيين المؤشر بعد الانتهاء
    isQuickPayment = false;
};

/* How much of a confirmed payment belongs to ONE linked invoice.
 * The payment stores what each invoice needed when it was paid (invoiceAmounts). Use that: paying several invoices together at full value marks each of them fully paid.
 * If the payment covers less than the sum (a partial payment) every invoice gets the same share of its own amount.
 * Old records without invoiceAmounts keep the old equal split. */
function paymentShareForInvoice(p, key) {
    const ia = p && p.invoiceAmounts;
    const mine = ia && typeof ia === 'object' ? parseFloat(ia[key]) : NaN;
    if (mine > 0) {
        const sum = Object.values(ia).reduce((a, v) => a + (parseFloat(v) || 0), 0);
        const ratio = sum > 0 ? Math.min(1, (parseFloat(p.amount) || 0) / sum) : 1;
        return mine * ratio;
    }
    return p.linkedInvoices && p.linkedInvoices.length > 0 ? p.amount / p.linkedInvoices.length : p.amount;
}

// حساب حالة السداد لفاتورة
function getInvoicePaymentStatus(invoiceKey, customerId) {
    if (!paymentsData || paymentsData.length === 0) {
        return { status: 'unpaid', paid: 0, hasPending: false, hasRejected: false };
    }
    
    let totalPaid = 0;
    let hasPending = false;
    let hasRejected = false;
    
    paymentsData.forEach(p => {
        if (p.linkedInvoices && Array.isArray(p.linkedInvoices) && p.linkedInvoices.includes(invoiceKey)) {
            if (p.status === 'confirmed' || p.isOpeningBalance) {
                const amountPerInvoice = paymentShareForInvoice(p, invoiceKey);
                totalPaid += amountPerInvoice;
            } else if (p.status === 'pending') {
                hasPending = true;
            } else if (p.status === 'rejected') {
                hasRejected = true;
            }
        }
    });
    
    return { paid: totalPaid, status: totalPaid <= 0 ? 'unpaid' : 'partial', hasPending: hasPending, hasRejected: hasRejected };
}

// عرض الفواتير المرتبطة بالسداد
window.showPaymentInvoices = function(paymentId) {
    const payment = paymentsData.find(p => p.id === paymentId);
    if (!payment) {
        showNotification('السداد غير موجود', 'error');
        return;
    }
    
    if (!payment.linkedInvoices || payment.linkedInvoices.length === 0) {
        showNotification('هذا السداد غير مرتبط بأي فواتير', 'info');
        return;
    }
    
    // بناء قائمة الفواتير المرتبطة
    let html = `
        <div style="padding:10px;">
            <h4>فواتير السداد: ${payment.id}</h4>
            <p style="color:var(--text-muted); font-size:0.85em;">العميل: ${payment.customerId} | المبلغ: ${formatNumberWithCommas(payment.amount.toFixed(2))} ${payment.currency} | الحالة: ${payment.status}</p>
            <table class="data-table" style="margin-top:10px;">
                <thead><tr><th>رقم الفاتورة</th><th>الإجمالي</th></tr></thead>
                <tbody>`;
    
    payment.linkedInvoices.forEach(key => {
        const inv = findLinkedInvoice(key);
        if (inv) {
            const total = (inv['total-total'] || 0) + ((inv['final-number'] || '').startsWith('P') ? 0 : 5);
            html += `<tr>
                <td>${inv['final-number'] || inv['draft-number'] || key}</td>
                <td>${formatNumberWithCommas(total.toFixed(2))}</td>
            </tr>`;
        } else {
            html += `<tr><td>${key}</td><td>-</td></tr>`;
        }
    });
    
    html += '</tbody></table></div>';
    
    document.getElementById('modalBody').innerHTML = html;
    document.getElementById('modalTitle').textContent = 'فواتير السداد';
    document.getElementById('invoiceModal').style.display = 'block';
};

// إظهار/إخفاء الفواتير المرتبطة بالسداد
window.togglePaymentInvoices = function(paymentId) {
    const row = document.getElementById('paymentInvoices-' + paymentId);
    const icon = document.getElementById('paymentIcon-' + paymentId);
    
    if (row) {
        if (row.style.display === 'none' || row.style.display === '') {
            row.style.display = 'table-row';
            if (icon) {
                icon.className = 'fas fa-chevron-up';
            }
        } else {
            row.style.display = 'none';
            if (icon) {
                icon.className = 'fas fa-chevron-down';
            }
        }
    }
};



window.saveOpeningBalance = async function() {
    const customerId = document.getElementById('openingCustomer').value;
    const amount = parseFloat(document.getElementById('openingAmount').value);
    const currency = document.getElementById('openingCurrency').value;
    const date = document.getElementById('openingDate').value;
    const type = document.getElementById('openingType').value;
    const notes = document.getElementById('openingNotes').value;
    
    if (!customerId) return showOpeningMessage('اختر العميل', 'error');
    if (!amount || amount <= 0) return showOpeningMessage('أدخل مبلغ صحيح', 'error');
    if (!date) return showOpeningMessage('اختر التاريخ', 'error');
    
    showOpeningMessage('جاري الحفظ...', 'info');
    
    const body = {
        action: 'opening_balance',
        customerId: customerId,
        username: 'admin',
        amount: amount,
        currency: currency,
        exchangeRate: currency === 'USD' ? 48.0215 : 1,
        date: date,
        notes: notes || 'رصيد افتتاحي',
        createdBy: currentUser.username,
        balanceType: type
    };
    
    try {
        const response = await fetch(PAYMENTS_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: JSON.stringify(body)
        });
        const data = await response.json();
        if (data.success) {
            showOpeningMessage('✅ تم إضافة الرصيد الافتتاحي', 'success');
            setTimeout(() => closeOpeningBalanceModal(), 1500);
        } else {
            showOpeningMessage('❌ فشل: ' + data.error, 'error');
        }
    } catch (e) {
        showOpeningMessage('❌ خطأ في الاتصال', 'error');
    }
};

function showOpeningMessage(msg, type) {
    const div = document.getElementById('openingMessage');
    div.textContent = msg;
    div.className = `login-message ${type}`;
    div.style.display = 'block';
}

