/* News bar, ported from the old site. Text comes from news.txt in the GitHub repo revenudchc-boop/DCHC (read-only fetch). */
function escapeHtmlNews(str) {
    if (!str) return '';
    return str
        .replace(/[&<>]/g, function(m) {
            if (m === '&') return '&amp;';
            if (m === '<') return '&lt;';
            if (m === '>') return '&gt;';
            return m;
        })
        .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, function(c) {
            return c; // الحفاظ على الرموز التعبيرية (Emoji)
        });
}

// تهيئة شريط الأخبار (يتم استدعاؤها بعد تسجيل الدخول)
function initNewsBar() {
    const newsBar = document.getElementById('newsBar');
    const newsContent = document.getElementById('newsTickerContent');
    
    if (!newsBar && !newsContent) {
        console.warn('⚠️ عناصر شريط الأخبار غير موجودة، تجاهل التحميل');
        return;
    }

    const newsUrl = (window.DCHC_NEWS_URL || 'https://raw.githubusercontent.com/revenudchc-boop/DCHC/main/news.txt') + '?t=' + Date.now();

    try {
        if (newsContent) {
            newsContent.innerHTML = '<div class="news-item"><i class="fas fa-spinner fa-spin"></i> جاري تحميل الأخبار...</div>';
        }
        if (newsBar) {
            newsBar.style.display = 'flex';
        }
        
        // Text comes from the database (edited by the admin); if none was ever saved, the old news.txt in GitHub is used.
        const fromGitHub = () => fetch(newsUrl).then(response => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.text();
        });
        const newsText = () => (window.DCHC && window.DCHC.api ? window.DCHC.api.call('/api/news') : Promise.reject(new Error('no api')))
            .then(r => {
                const en = window.DCHC_i18n && window.DCHC_i18n.lang === 'en' && r.en && r.en.trim();
                if (en) return r.en;
                if (r.ar != null && String(r.ar).trim()) return r.ar;
                return fromGitHub();
            })
            .catch(() => fromGitHub());
        newsText()
            .then(content => {
                let newsItems = content.split(/\r?\n/).filter(line => line.trim() !== '');
                if (newsItems.length === 0) newsItems = ['مرحباً بك في نظام الفواتير المتقدم'];
                
                let html = '';
                for (let repeat = 0; repeat < 3; repeat++) {
                    newsItems.forEach((item, idx) => {
                        let icon = 'fas fa-star';
                        if (item.includes('عاجل') || item.includes('هام')) icon = 'fas fa-bolt';
                        else if (item.includes('تحديث')) icon = 'fas fa-sync-alt';
                        else if (item.includes('جديد')) icon = 'fas fa-gift';
                        else if (item.includes('🎉')) icon = 'fas fa-party-horn';
                        
                        html += `<div class="news-item"><i class="${icon} news-icon"></i><span>${escapeHtmlNews(item)}</span></div>`;
                        if (idx < newsItems.length - 1) html += `<span class="news-separator">✦</span>`;
                    });
                    if (repeat < 2) html += `<span class="news-separator" style="margin:0 25px;">◆ ◆ ◆</span>`;
                }
                
                if (newsContent) {
                    newsContent.innerHTML = html;
                }
                
                const ticker = document.querySelector('.news-ticker');
                if (ticker) {
                    ticker.style.animation = 'none';
                    ticker.offsetHeight;
                    const contentWidth = newsContent ? newsContent.scrollWidth : 1000;
                    const duration = Math.max(30, Math.min(80, contentWidth / 40));
                    // start half way through the cycle so the text is already in view when the page opens (it used to start off-screen and look empty)
                    ticker.style.animation = `tickerScroll ${duration}s linear -${duration / 2}s infinite`;
                }
            })
            .catch(error => {
                console.error('خطأ في تحميل الأخبار:', error);
                if (newsContent) {
                    newsContent.innerHTML = '<div class="news-item">⚠️ تعذر تحميل الأخبار</div>';
                }
            });
            
    } catch (error) {
        console.error('خطأ في تهيئة شريط الأخبار:', error);
    }
}

// دالة إعادة ضبط سرعة الشريط (اختيارية - يمكن استدعاؤها يدوياً)

window.initNewsBar = initNewsBar;


// عرض مرفقات السداد
