/* Driftlight: the page below the game. The "Your dataset" section: a live count and two copy buttons. Lead-owned. */
(function(){
'use strict';
const DL = window.DL; if(!DL) return;
const $ = s => document.querySelector(s);
const STEPS = [[60, 'a first, rough fit'], [300, 'enough to pin your four numbers fairly well'], [1000, 'enough to compare mornings with nights'], [2400, 'a serious one-person dataset']];
function count(){
  let n = 0; try{ n = DL.trace && DL.trace.forks ? DL.trace.forks() : 0; }catch(e){}
  const a = $('#ds-forks'), b = $('#ds-next'), c = $('#ds-copy'); if(!a) return;
  a.textContent = DL.fmt ? DL.fmt(n) : String(n);
  const next = STEPS.find(s => n < s[0]);
  if(b) b.textContent = !n ? 'One Long Walk makes the first sixty.' : next ? (next[0] - n) + ' more to ' + (DL.fmt ? DL.fmt(next[0]) : next[0]) + ': ' + next[1] + '.' : 'A serious one-person dataset. The browser holds about 2,900 forks, so copy it out and keep it safe.';
  if(c) c.disabled = !n;
}
/* Clipboard writes are only allowed inside a click. If the browser refuses, show the text selected so it can be copied by hand. */
function copy(text, btn){
  const label = btn.dataset.label || (btn.dataset.label = btn.textContent);
  const done = () => { btn.textContent = 'COPIED'; setTimeout(() => { btn.textContent = label; }, 1800); };
  const reveal = () => {
    let ta = btn.parentNode.querySelector('textarea.ds-fall');
    if(!ta){ ta = document.createElement('textarea'); ta.className = 'ds-fall'; ta.readOnly = true; ta.rows = 5; ta.setAttribute('aria-label', 'Copy this text'); btn.parentNode.appendChild(ta); }
    ta.value = text; ta.focus(); ta.select(); btn.textContent = 'SELECTED: COPY IT'; setTimeout(() => { btn.textContent = label; }, 4000);
  };
  try{ if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, reveal); else reveal(); }catch(e){ reveal(); }
}
function init(){
  count();
  const c = $('#ds-copy'), p = $('#ds-copy-py');
  if(c) c.addEventListener('click', () => { let t = ''; try{ t = DL.trace.exportText(); }catch(e){} if(t) copy(t, c); });
  if(p) p.addEventListener('click', () => { const pre = $('#ds-py'); if(pre) copy(pre.textContent, p); });
  ['run:end', 'run:abort', 'data:change'].forEach(n => { try{ DL.on(n, () => setTimeout(count, 0)); }catch(e){} });
  window.addEventListener('focus', count);
  document.addEventListener('click', e => { const t = e.target && e.target.closest && e.target.closest('[data-act]'); if(t) setTimeout(count, 50); });
}
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
DL.page = { count };
})();
