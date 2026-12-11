/* Driftlight: the page around the game. The picture fills the window by CSS; this scales the layer drawn over it
   (score bar, buttons, cards, menus) so it reads the same on a laptop and a large monitor, hides the score bar and
   the two buttons while a menu is up, and runs the full-screen button. Lead-owned. */
(function(){
'use strict';
const DL = window.DL; if(!DL) return;
const $ = s => document.querySelector(s);
const BW = 880, BH = 550;                           /* the size the menus and cards are designed at */
let pending = 0;
/* The layer keeps its design size and is scaled up to cover the picture. It is never scaled down: on a small
   window it is laid out at the window's own size, and the menus' own rules for small boxes take over. */
function fit(){
  const sc = $('#screen'), ui = $('#ui'); if(!sc || !ui) return;
  /* the rail grows with a large window, by less than the layer does */
  try{ const st = $('#stage'), rz = Math.max(1, Math.min(1.6, Math.min(window.innerWidth / 920, window.innerHeight / BH))); if(st) st.style.setProperty('--rz', rz.toFixed(3)); }catch(e){}
  const bw = sc.clientWidth, bh = sc.clientHeight; if(!bw || !bh) return;
  const z = Math.max(1, Math.min(bw / BW, bh / BH));
  ui.style.width = (bw / z).toFixed(2) + 'px'; ui.style.height = (bh / z).toFixed(2) + 'px';
  ui.style.transform = z > 1.001 ? 'scale(' + z.toFixed(4) + ')' : 'none';
  const hud = ui.querySelector('.hud'); if(hud) ui.style.setProperty('--hudh', (hud.offsetHeight + 6) + 'px');
}
function soon(){ if(pending) return; pending = requestAnimationFrame(() => { pending = 0; fit(); }); }
function menuState(){
  const sc = $('#screen'), ov = $('#overlay'); if(!sc || !ov) return;
  sc.classList.toggle('menu', !ov.hidden && ov.children.length > 0);
}
function fsOn(){ return !!(document.fullscreenElement || document.webkitFullscreenElement); }
function paintFs(){ const b = $('#fs'); if(!b) return; const on = fsOn(); b.textContent = on ? 'EXIT FULL SCREEN' : 'FULL SCREEN'; b.setAttribute('aria-pressed', String(on)); }
function init(){
  fit(); menuState();
  window.addEventListener('resize', soon); window.addEventListener('orientationchange', soon);
  try{ new ResizeObserver(soon).observe($('#screen')); }catch(e){}
  try{ new MutationObserver(menuState).observe($('#overlay'), { childList:true, attributes:true, attributeFilter:['hidden'] }); }catch(e){}
  try{ if(document.fonts && document.fonts.ready) document.fonts.ready.then(fit); }catch(e){}
  /* true full screen, where the browser and the host page allow it */
  const b = $('#fs'), el = document.documentElement, ask = el.requestFullscreen || el.webkitRequestFullscreen;
  if(b && ask && (document.fullscreenEnabled || document.webkitFullscreenEnabled)){
    b.hidden = false;
    b.addEventListener('click', () => { try{ if(fsOn()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); else { const p = ask.call(el); if(p && p.catch) p.catch(() => {}); } }catch(e){} });
    ['fullscreenchange', 'webkitfullscreenchange'].forEach(n => document.addEventListener(n, () => { paintFs(); soon(); }));
  }
}
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
DL.page = { fit };
})();
