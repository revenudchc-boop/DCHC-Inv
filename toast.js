/* Notifications: one clean toast style for the whole app. Replaces showNotification / showProgress / hideProgress.
   - success / info / warn / error, auto-dismiss, close button, max 4 on screen
   - progress: ONE toast per operation that updates in place (bar + text), never stacks
   - RTL/LTR, dark mode, small screens */
(function () {
  const css = `
#toastBox{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:100000000;display:flex;flex-direction:column;gap:8px;width:min(94vw,420px);pointer-events:none;right:auto;margin:0}
.tst{pointer-events:auto;position:relative;display:flex;align-items:flex-start;gap:10px;background:#fff;color:#1e293b;border:1px solid #e2e8f0;border-inline-start:5px solid var(--tc,#4361ee);border-radius:12px;box-shadow:0 8px 24px rgba(15,23,42,.16);padding:11px 12px;font-size:14px;line-height:1.45;overflow:hidden;animation:tstIn .22s ease-out}
.tst.out{animation:tstOut .2s ease-in forwards}
.tst .ti{flex:0 0 auto;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--tc,#4361ee);color:#fff;font-size:13px;margin-top:1px}
.tst .tb{flex:1 1 auto;min-width:0}
.tst .tm{word-break:break-word;font-weight:600}
.tst .tx{flex:0 0 auto;border:0;background:transparent;color:#94a3b8;font-size:18px;line-height:1;cursor:pointer;padding:0 2px}
.tst .tx:hover{color:#475569}
.tst .tp{margin-top:8px;height:6px;border-radius:6px;background:#e2e8f0;overflow:hidden}
.tst .tp i{display:block;height:100%;width:0;background:var(--tc,#4361ee);border-radius:6px;transition:width .3s ease}
.tst .tp.ind i{width:40%;animation:tstInd 1.1s ease-in-out infinite}
.tst .tn{margin-top:4px;font-size:12px;color:#64748b;font-weight:600}
.tst.success{--tc:#10b981}.tst.error{--tc:#ef4444}.tst.warn{--tc:#f59e0b}.tst.info,.tst.progress{--tc:#4361ee}
.dark-mode .tst{background:#1e293b;color:#e2e8f0;border-color:#334155}
.dark-mode .tst .tp{background:#334155}.dark-mode .tst .tn{color:#94a3b8}
@keyframes tstIn{from{opacity:0;transform:translateY(-10px)}to{opacity:1;transform:none}}
@keyframes tstOut{to{opacity:0;transform:translateY(-8px)}}
@keyframes tstInd{0%{margin-inline-start:-40%}100%{margin-inline-start:100%}}
@media (prefers-reduced-motion:reduce){.tst,.tst.out,.tst .tp.ind i{animation:none}}
@media print{#toastBox{display:none}}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const ICON = { success: 'fa-check', error: 'fa-exclamation', warn: 'fa-exclamation', info: 'fa-info', progress: 'fa-spinner fa-spin' };
  const LIFE = { success: 3500, info: 3500, warn: 5500, error: 7000 };
  const MAX = 4;
  function host() {
    let b = document.getElementById('toastBox');
    if (!b) { b = document.createElement('div'); b.id = 'toastBox'; b.setAttribute('aria-live', 'polite'); document.body.appendChild(b); }
    b.removeAttribute('style'); return b;
  }
  function kill(el) {
    if (!el || el._dead) return; el._dead = 1; clearTimeout(el._t);
    el.classList.add('out'); setTimeout(() => el.remove(), 210);
  }
  function arm(el, ms) { clearTimeout(el._t); el._t = setTimeout(() => kill(el), ms); }
  function build(type) {
    const el = document.createElement('div'); el.className = 'tst ' + type; el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = `<span class="ti"><i class="fas ${ICON[type] || ICON.info}"></i></span><div class="tb"><div class="tm"></div></div><button class="tx" type="button" aria-label="close">&times;</button>`;
    el.querySelector('.tx').onclick = () => kill(el);
    return el;
  }
  function notify(msg, type) {
    type = type === 'warning' ? 'warn' : (['success', 'error', 'warn', 'info'].includes(type) ? type : 'info');
    const h = host();
    const text = String(msg == null ? '' : msg);
    // a finished operation replaces its progress toast
    if (type !== 'info') kill(h.querySelector('.tst.progress'));
    const same = [...h.querySelectorAll('.tst:not(.progress):not(.out)')].find((e) => e._msg === text && e.classList.contains(type));
    if (same) { arm(same, LIFE[type]); return same; }
    const el = build(type); el._msg = text; el.querySelector('.tm').textContent = text;
    h.appendChild(el); arm(el, LIFE[type]);
    const live = [...h.querySelectorAll('.tst:not(.progress):not(.out)')];
    while (live.length > MAX) kill(live.shift());
    return el;
  }
  function progress(msg, pct) {
    const h = host();
    let el = h.querySelector('.tst.progress:not(.out)');
    if (!el) {
      el = build('progress'); el.classList.add('progress');
      el.querySelector('.tb').insertAdjacentHTML('beforeend', '<div class="tp ind"><i></i></div><div class="tn" style="display:none"></div>');
      h.insertBefore(el, h.firstChild);
    }
    el.querySelector('.tm').textContent = String(msg == null ? '' : msg);
    const bar = el.querySelector('.tp'), n = el.querySelector('.tn');
    const p = Number(pct);
    if (pct != null && isFinite(p)) {
      bar.classList.remove('ind'); bar.firstChild.style.width = Math.max(3, Math.min(100, p)) + '%';
      n.style.display = ''; n.textContent = Math.round(Math.max(0, Math.min(100, p))) + '%';
    } else { bar.classList.add('ind'); bar.firstChild.style.width = ''; n.style.display = 'none'; }
    // safety net: if the operation never says it is done, the toast leaves 25 s after the last update
    arm(el, p >= 100 ? 1500 : 25000);
    return el;
  }
  function done() { document.querySelectorAll('#toastBox .tst.progress').forEach((e) => { clearTimeout(e._t); e._t = setTimeout(() => kill(e), 250); }); }
  window.showNotification = notify;
  window.showProgress = progress;
  window.hideProgress = done;
  window.DCHC_toast = { notify, progress, done };
})();
