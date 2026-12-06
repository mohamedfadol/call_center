(() => {
  'use strict';
  window.__bevatelPersistentShell = true;
  const frame = document.getElementById('bv-dashboard-frame');
  const progress = document.getElementById('bv-shell-progress');
  const initialToken = localStorage.getItem('bevatel_token');
  let leaving = false;
  let timeout;
  function loading() { progress.hidden = false; clearTimeout(timeout); timeout = setTimeout(() => { progress.hidden = true; }, 15000); }
  function sync() {
    try {
      const source = document.getElementById('bv-global-phone-trigger');
      const target = frame.contentDocument?.getElementById('bv-global-phone-trigger');
      if (!source || !target) return;
      target.dataset.status = source.dataset.status || 'DISCONNECTED';
      target.dataset.call = source.dataset.call || '';
      target.querySelector('#bv-global-phone-label').textContent = source.querySelector('#bv-global-phone-label').textContent;
    } catch (_) { /* frame is navigating */ }
  }
  window.BevatelPersistentPhone = { sync, toggle() { if (!localStorage.getItem('bevatel_token')) return; const panel = document.getElementById('bv-global-phone-panel'); if (panel) panel.hidden = !panel.hidden; } };
  function sessionChanged() {
    if (leaving || localStorage.getItem('bevatel_token') === initialToken) return;
    leaving = true;
    // Never reuse a phone initialized for a different authenticated session.
    location.replace('/admin/conversations');
  }
  window.addEventListener('storage', event => { if (event.key === 'bevatel_token' || event.key === null) sessionChanged(); });
  frame.addEventListener('load', () => {
    clearTimeout(timeout); progress.hidden = true;
    sessionChanged();
    if (leaving) return;
    try {
      const child = frame.contentWindow;
      const url = new URL(child.location.href);
      if (url.origin !== location.origin || !/^\/admin(?:\/|$)/.test(url.pathname)) return;
      history.replaceState(null, '', url.pathname + url.search + url.hash);
      document.title = child.document.title || 'Bevatel';
      child.addEventListener('pagehide', loading, {once:true});
      child.addEventListener('pageshow', () => { progress.hidden = true; history.replaceState(null, '', child.location.pathname + child.location.search + child.location.hash); sync(); });
      sync();
    } catch (_) { /* do not inspect external documents */ }
  });
  window.addEventListener('beforeunload', event => {
    if (leaving || window.BevatelIndependentPhone) return;
    const call = document.getElementById('bv-global-phone-trigger')?.dataset.call;
    if (['INCOMING','OUTGOING','IN_CALL'].includes(call)) { event.preventDefault(); event.returnValue = ''; }
  });
  loading();
  frame.src = frame.dataset.initialPath;
})();
