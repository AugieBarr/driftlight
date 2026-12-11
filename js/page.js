/* Driftlight: the page around the game. Fits the stage to the window, and runs the full-screen button. Lead-owned. */
(function(){
'use strict';
const DL = window.DL; if(!DL) return;
const $ = s => document.querySelector(s);
const BASE = 880;                                   /* the width the game column is designed at */
let pending = 0, mine = false, lastBox = '';
/* Lay the stage out at its design width, measure how tall that makes it, then zoom it so that width and height
   both fit the window. Zoom scales the type and the buttons with the picture, and keeps clicks where they look. */
function fit(){
  const st = $('#stage'); if(!st) return;
  let vw = 0, vh = 0; try{ vw = document.documentElement.clientWidth; vh = window.innerHeight; }catch(e){}
  if(!vw || !vh) return;
  const canZoom = !window.CSS || !CSS.supports || CSS.supports('zoom', '1');
  const sc = $('#screen'); if(sc){ sc.style.height = ''; sc.style.aspectRatio = ''; }
  st.style.zoom = '1'; const w = Math.min(BASE, vw); st.style.width = w + 'px'; st.style.maxWidth = 'none';
  let h = st.getBoundingClientRect().height; if(!h) return;
  /* a tall narrow window (a phone held upright) has height to spare: give it to the picture, up to 1.65 times its width */
  if(sc && vh / h > vw / w){
    const sw = sc.clientWidth, sh = sc.clientHeight, spare = vh * (w / vw) - h, max = Math.round(sw * 1.65);
    if(spare > 8 && sh < max){ sc.style.aspectRatio = 'auto'; sc.style.height = Math.min(max, Math.floor(sh + spare)) + 'px'; h = st.getBoundingClientRect().height; }
  }
  if(!canZoom){ tell(); return; }
  let z = Math.min(vw / w, vh / h); z = Math.max(.35, Math.min(3, z));
  st.style.zoom = String(Math.floor(z * 1000) / 1000);
  tell();
}
/* the game sizes its picture from the screen box on a resize event: send one when the box has changed */
function tell(){ const sc = $('#screen'); if(!sc) return; const k = sc.clientWidth + 'x' + sc.clientHeight; if(k === lastBox) return; lastBox = k; mine = true; try{ window.dispatchEvent(new Event('resize')); }catch(e){} mine = false; }
function soon(){ if(mine || pending) return; pending = requestAnimationFrame(() => { pending = 0; fit(); }); }
function fsOn(){ return !!(document.fullscreenElement || document.webkitFullscreenElement); }
function paintFs(){ const b = $('#fs'); if(!b) return; const on = fsOn(); b.textContent = on ? 'EXIT FULL SCREEN' : 'FULL SCREEN'; b.setAttribute('aria-pressed', String(on)); }
function init(){
  fit();
  window.addEventListener('resize', soon); window.addEventListener('orientationchange', soon);
  try{ if(document.fonts && document.fonts.ready) document.fonts.ready.then(fit); }catch(e){}
  setTimeout(fit, 300);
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
