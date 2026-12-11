/* Driftlight science panel: tabs of explanation shown from the menu and a small playable copy of the lab version
   of the task. Also the body of the menu's separate Your Model panel, which draws the player's own fitted numbers. The words live in index.html (#science-src) so they can be edited as plain HTML.
   The menu calls DL.science.html() for the sheet body and DL.science.mounted(root) once it is on screen.
   Nothing here records anything. */
(function(DL){
'use strict';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
let want = null, current = 'why', root = null;

/* History and uses are data, so each line carries its own source and the list can be checked in one place. */
const HISTORY = [
  ['1945', 'Abraham Wald publishes the sequential test: keep sampling evidence until it favours one answer strongly enough, then stop.'],
  ['1960', 'Mervyn Stone proposes the sequential test as a model of how long people take to choose between two responses.'],
  ['1978', 'Roger Ratcliff sets out the diffusion model in psychology, at first as a theory of how memories are retrieved.'],
  ['1988 to 1992', 'William Newsome and colleagues use moving dots of adjustable strength to tie monkeys\' judgments of motion to one area of the visual cortex: damage there impaired the judgments (1988), and single neurons there were about as sensitive as the animal (1992).'],
  ['2002', 'Jamie Roitman and Michael Shadlen record neurons in the parietal cortex whose firing climbs during the decision when the choice is the one the neuron favours, and climbs faster for stronger motion.'],
  ['2005', 'John Palmer, Alexander Huk and Michael Shadlen show in people that a diffusion model whose rate of evidence is proportional to motion strength explains both accuracy and speed. This is the model Driftlight fits.']
];
const USES = [
  ['Speed against accuracy.', 'When people are told to hurry, the model finds a lower bar: they ask for less evidence. Some studies find the quality of the evidence shifts as well.'],
  ['Sleep loss.', 'After 57 hours awake, one study found that evidence built about 30 percent more slowly, which is a different change from simply being less careful.'],
  ['Ageing.', 'In several tasks, older adults were slower mainly because they set a higher bar and took longer to see and press, while their evidence was as good as that of young adults. In other tasks their evidence was weaker too.']
];

function sections(){ const src = document.getElementById('science-src'); return src ? Array.from(src.querySelectorAll('section[data-tab]')) : []; }
function html(){
  const secs = sections(); if(!secs.length) return '<p>The explanation could not be loaded.</p>';
  if(want && secs.some(s => s.getAttribute('data-tab') === want)) current = want; want = null;
  if(!secs.some(s => s.getAttribute('data-tab') === current)) current = secs[0].getAttribute('data-tab');
  const tabs = secs.map(s => { const id = s.getAttribute('data-tab'), on = id === current;
    return '<button type="button" role="tab" class="sci-tab' + (on ? ' on' : '') + '" data-sci-tab="' + esc(id) + '" aria-selected="' + on + '">' + esc(s.getAttribute('data-label') || id) + '</button>'; }).join('');
  const panes = secs.map(s => { const id = s.getAttribute('data-tab');
    return '<div class="sci-pane" role="tabpanel" data-pane="' + esc(id) + '"' + (id === current ? '' : ' hidden') + '>' + s.innerHTML + '</div>'; }).join('');
  return '<div class="sci"><div class="sci-tabs" role="tablist" aria-label="Sections">' + tabs + '</div>' + panes + '</div>';
}
function fill(r){
  const h = r.querySelector('[data-history]'); if(h && !h.firstChild) h.innerHTML = HISTORY.map(x => '<li><b>' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></li>').join('');
  const u = r.querySelector('[data-uses]'); if(u && !u.firstChild) u.innerHTML = USES.map(x => '<li><strong>' + esc(x[0]) + '</strong> ' + esc(x[1]) + '</li>').join('');
  const f = r.querySelector('[data-fig="paths"]'); if(f && !f.firstChild) f.innerHTML = pathsSVG();
  const c = r.querySelector('[data-fig="coh"]'); if(c && !c.firstChild) c.innerHTML = cohSVG();
  const t = r.querySelector('[data-fig="trial"]'); if(t && !t.firstChild) t.innerHTML = trialSVG();
}
/* A small seeded generator, so the diagrams come out the same every time. */
function rng(seed){ let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/* Dots scattered in a circle, none too close to another. */
function scatter(rand, n, rad, gap){
  const pts = []; let guard = 0;
  while(pts.length < n && guard++ < 6000){ const a = rand() * 6.2832, r = Math.sqrt(rand()) * rad, x = Math.cos(a) * r, y = Math.sin(a) * r;
    if(pts.every(p => (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y) > gap * gap)) pts.push({ x, y }); }
  return pts;
}
function arrow(x, y, ang, len){
  const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len, h = 4.6, w = .5;
  const p = (a) => (x2 - Math.cos(ang + a) * h).toFixed(1) + ',' + (y2 - Math.sin(ang + a) * h).toFixed(1);
  return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="2.4" fill="#fff"/><line x1="' + x.toFixed(1) + '" y1="' + y.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '" stroke="#fff" stroke-width="1.3"/>' +
    '<polygon points="' + x2.toFixed(1) + ',' + y2.toFixed(1) + ' ' + p(w) + ' ' + p(-w) + '" fill="#fff"/>';
}
/* Three moments of the display at falling coherence. Dots that belong to the motion point right; the rest point anywhere. */
function cohSVG(){
  const W = 560, H = 214, RAD = 76, N = 32, sets = [[N, '100%', 'every dot moves right'], [N / 2, '50%', 'half of them do'], [2, '6%', 'two of them do']];
  let out = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" aria-hidden="true"><rect width="' + W + '" height="' + H + '" fill="#fff8e6"/>';
  sets.forEach((s, i) => {
    const rand = rng(41 + i * 7), cx = 96 + i * 184, cy = 86, pts = scatter(rand, N, RAD - 15, 17);
    const order = pts.map((p, k) => k).sort(() => rand() - .5), on = new Set(order.slice(0, s[0]));
    out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + RAD + '" fill="#141414"/>';
    pts.forEach((p, k) => { let ang = 0; if(!on.has(k)){ do { ang = rand() * 6.2832; } while(Math.cos(ang) > .8); } out += arrow(cx + p.x - (on.has(k) ? 6 : 0), cy + p.y, ang, 13); });
    out += '<text x="' + cx + '" y="' + (cy + RAD + 22) + '" text-anchor="middle" font-size="17" font-weight="700" fill="#3a2a1e">' + s[1] + '</text>' +
      '<text x="' + cx + '" y="' + (cy + RAD + 40) + '" text-anchor="middle" font-size="12.5" fill="#7a6650">' + s[2] + '</text>';
  });
  return out + '</svg>';
}
/* One trial as three frames: fixation, the dots, the answer. */
function trialSVG(){
  const W = 560, H = 150, fw = 148, fh = 100, y = 8, xs = [16, 206, 396], labels = ['1. Look at the cross', '2. Dots move until you answer', '3. Left or right'];
  let out = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" aria-hidden="true"><rect width="' + W + '" height="' + H + '" fill="#fff8e6"/>';
  const cross = (cx, cy, col) => '<rect x="' + (cx - 5) + '" y="' + (cy - 1) + '" width="11" height="2" fill="' + col + '"/><rect x="' + (cx - 1) + '" y="' + (cy - 5) + '" width="2" height="11" fill="' + col + '"/>';
  xs.forEach((x, i) => {
    const cx = x + fw / 2, cy = y + fh / 2;
    out += '<rect x="' + x + '" y="' + y + '" width="' + fw + '" height="' + fh + '" fill="#0a0a0a"/>';
    if(i === 0) out += cross(cx, cy, '#d33');
    if(i === 1){ const rand = rng(9); out += cross(cx, cy, '#d33'); scatter(rand, 26, 40, 9).forEach(p => { out += '<rect x="' + (cx + p.x - 1).toFixed(0) + '" y="' + (cy + p.y - 1).toFixed(0) + '" width="2.6" height="2.6" fill="#fff"/>'; }); }
    if(i === 2){ out += '<circle cx="' + (x + 22) + '" cy="' + cy + '" r="5" fill="none" stroke="#d33" stroke-width="2"/><circle cx="' + (x + fw - 22) + '" cy="' + cy + '" r="5" fill="#d33"/>' +
      '<text x="' + cx + '" y="' + (cy + 5) + '" text-anchor="middle" font-size="13" fill="#bbb">answer: right</text>'; }
    out += '<text x="' + cx + '" y="' + (y + fh + 22) + '" text-anchor="middle" font-size="12.5" fill="#3a2a1e">' + labels[i] + '</text>';
    if(i < 2) out += '<path d="M' + (x + fw + 10) + ' ' + cy + ' h26 m-7 -6 l7 6 l-7 6" fill="none" stroke="#3a2a1e" stroke-width="2.2"/>';
  });
  return out + '</svg>';
}
/* Three simulated decisions for the picture of the model: drift up with noise, stop at the first bar. */
function pathsSVG(){
  const W = 520, H = 150, top = 22, bot = H - 22, mid = (top + bot) / 2, half = (bot - top) / 2;
  const cols = ['#4c9a4f', '#de5a3c', '#6c5ca8'], drifts = [.9, .15, .45]; let out = '';
  for(let k = 0; k < 3; k++){
    let d = '';
    for(let tries = 0; tries < 40; tries++){
      let x = 0, t = 0; d = 'M24 ' + mid; let hit = 0;
      while(t < 230){ t++; x += drifts[k] * .012 + (Math.random() + Math.random() + Math.random() - 1.5) * .11; if(x >= 1){ x = 1; hit = 1; } else if(x <= -1){ x = -1; hit = -1; }
        d += ' L' + (24 + t * 2) + ' ' + (mid - x * half).toFixed(1); if(hit) break; }
      /* show one wrong answer: the weak-evidence line is redrawn until it ends at the lower bar */
      if((k === 1 && hit === -1 && t > 60) || (k !== 1 && hit === 1 && t > (k === 0 ? 25 : 70))) break;
    }
    out += '<path d="' + d + '" fill="none" stroke="' + cols[k] + '" stroke-width="2.5" stroke-linejoin="round"/>';
  }
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" aria-hidden="true"><rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#fff8e6"/>' +
    '<line x1="24" x2="' + (W - 10) + '" y1="' + top + '" y2="' + top + '" stroke="#3a2a1e" stroke-width="3"/><line x1="24" x2="' + (W - 10) + '" y1="' + bot + '" y2="' + bot + '" stroke="#3a2a1e" stroke-width="3"/>' +
    '<line x1="24" x2="' + (W - 10) + '" y1="' + mid + '" y2="' + mid + '" stroke="#c9b584" stroke-width="1" stroke-dasharray="4 5"/>' +
    '<text x="' + (W - 12) + '" y="' + (top - 7) + '" text-anchor="end" font-size="13" fill="#3a2a1e">right answer</text><text x="' + (W - 12) + '" y="' + (bot + 16) + '" text-anchor="end" font-size="13" fill="#3a2a1e">wrong answer</text>' +
    '<text x="24" y="' + (bot + 16) + '" font-size="13" fill="#7a6650">time</text>' + out + '</svg>';
}

function showTab(id){
  if(!root) return; const sci = root.querySelector('.sci'); if(!sci) return;
  current = id; lab.stop();
  sci.querySelectorAll('.sci-tab').forEach(b => { const on = b.getAttribute('data-sci-tab') === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  sci.querySelectorAll('.sci-pane').forEach(p => { p.hidden = p.getAttribute('data-pane') !== id; });
  const body = root.querySelector('.m-sheet-b'); if(body) body.scrollTop = 0;
  if(id === 'task') lab.attach(sci.querySelector('[data-pane="task"] [data-lab]'));
}
function mounted(r){ root = r; fill(r); if(current === 'task') lab.attach(r.querySelector('[data-pane="task"] [data-lab]')); }

/* ---------- the lab version: a plain random-dot display, ten trials, nothing kept ---------- */
const lab = (function(){
  const COHS = [.032, .064, .128, .256, .512], LIMIT = 3000, SETS = 3, PER = 6, STEP = 1000 / 60;
  let box = null, cv = null, ctx = null, raf = 0, st = 'idle', trials = [], ti = 0, t0 = 0, acc = 0, frame = 0, dots = [], res = [], last = 0;
  const R = 120, CX = 150, CY = 150, SPEED = 130;                      /* aperture radius and dot speed, in canvas pixels */
  function spot(){ const a = Math.random() * 6.2832, r = Math.sqrt(Math.random()) * R; return { x: Math.cos(a) * r, y: Math.sin(a) * r }; }
  function attach(el){ if(!el) return; box = el; cv = el.querySelector('canvas'); ctx = cv.getContext('2d'); st = 'idle'; draw(); ui(); }
  function stop(){ if(raf) cancelAnimationFrame(raf); raf = 0; st = 'idle'; }
  function say(t){ const o = box && box.querySelector('.lab-out'); if(o) o.textContent = t; }
  function ui(){ if(!box) return; const run = st === 'stim';
    box.querySelectorAll('[data-lab-act="left"],[data-lab-act="right"]').forEach(b => { b.disabled = !run; });
    const s = box.querySelector('[data-lab-act="start"]'); if(s){ s.disabled = st !== 'idle'; s.textContent = res.length && st === 'idle' ? 'RUN IT AGAIN' : 'START 10 TRIALS'; } }
  function start(){
    if(!box || st !== 'idle') return;
    trials = DL.shuffle ? DL.shuffle(COHS.concat(COHS).map(c => ({ c, dir: Math.random() < .5 ? -1 : 1 }))) : COHS.concat(COHS).map(c => ({ c, dir: Math.random() < .5 ? -1 : 1 }));
    ti = 0; res = []; say('Trial 1 of ' + trials.length + '. Which way are the dots moving?'); begin(); last = performance.now(); if(!raf) raf = requestAnimationFrame(loop);
  }
  function begin(){ st = 'fix'; t0 = performance.now(); dots = []; for(let s = 0; s < SETS; s++){ const set = []; for(let i = 0; i < PER; i++) set.push(spot()); dots.push(set); } frame = 0; acc = 0; ui(); }
  function answer(dir){
    if(st !== 'stim') return; const t = trials[ti], rt = (performance.now() - t0) / 1000;
    res.push({ ok: dir === t.dir, rt }); next();
  }
  function next(){
    ti++; if(ti >= trials.length){ finish(); return; }
    say('Trial ' + (ti + 1) + ' of ' + trials.length + '.'); begin();
  }
  function finish(){
    st = 'idle'; const done = res.filter(r => r.rt != null), right = res.filter(r => r.ok).length, mean = done.length ? done.reduce((a, r) => a + r.rt, 0) / done.length : 0;
    say('Done. ' + right + ' of ' + res.length + ' right' + (done.length ? ', ' + mean.toFixed(2) + ' seconds on average' : '') + '. Now picture several hundred more of these in one sitting.');
    draw(); ui();
  }
  function stepDots(){
    /* Three sets of dots take turns, one set per frame. When a set comes round again each of its dots either
       steps the way the motion goes, or is thrown somewhere new. The share that step is the coherence. */
    const t = trials[ti], set = dots[frame % SETS], dx = t.dir * SPEED * (STEP * SETS / 1000);
    if(frame >= SETS) for(const d of set){ if(Math.random() < t.c){ d.x += dx; if(d.x * d.x + d.y * d.y > R * R){ const n = spot(); d.x = -t.dir * Math.sqrt(Math.max(0, R * R - n.y * n.y)); d.y = n.y; } } else { const n = spot(); d.x = n.x; d.y = n.y; } }
    frame++;
  }
  function draw(){
    if(!ctx) return; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cv.width, cv.height);
    if(st === 'stim'){ ctx.fillStyle = '#fff'; for(const d of dots[(frame + SETS - 1) % SETS]) ctx.fillRect(Math.round(CX + d.x) - 1, Math.round(CY + d.y) - 1, 3, 3); }
    if(st === 'fix' || st === 'stim' || st === 'idle'){ ctx.fillStyle = st === 'idle' ? '#555' : '#d33'; ctx.fillRect(CX - 5, CY - 1, 11, 2); ctx.fillRect(CX - 1, CY - 5, 2, 11); }
  }
  function loop(now){
    raf = 0; if(!cv || !cv.isConnected || st === 'idle'){ st = 'idle'; return; }
    const dt = Math.min(100, now - last); last = now;
    if(st === 'fix' && now - t0 > 600){ st = 'stim'; t0 = now; acc = 0; ui(); }
    else if(st === 'stim'){
      acc += dt; while(acc >= STEP){ acc -= STEP; stepDots(); }
      if(now - t0 > LIMIT){ res.push({ ok: false, rt: null }); next(); }
    }
    draw(); if(st !== 'idle') raf = requestAnimationFrame(loop);
  }
  function key(e){
    if(st !== 'stim' || !cv || !cv.isConnected) return false;
    const k = e.key; if(k === 'ArrowLeft' || k === 'a' || k === 'A'){ answer(-1); return true; } if(k === 'ArrowRight' || k === 'd' || k === 'D'){ answer(1); return true; } return false;
  }
  return { attach, stop, start, answer, key, get state(){ return { st, ti, n: trials.length, res: res.slice() }; } };
})();

function copyCode(btn){
  const pre = btn.parentNode && btn.parentNode.querySelector('pre'); if(!pre) return; const text = pre.textContent, label = btn.dataset.label || (btn.dataset.label = btn.textContent);
  const done = () => { btn.textContent = 'COPIED'; setTimeout(() => { if(btn.isConnected) btn.textContent = label; }, 1800); };
  const reveal = () => { try{ const r = document.createRange(); r.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(r); pre.focus(); }catch(e){} btn.textContent = 'SELECTED: COPY IT'; setTimeout(() => { if(btn.isConnected) btn.textContent = label; }, 4000); };
  try{ if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, reveal); else reveal(); }catch(e){ reveal(); }
}
/* ---------- Your Model: the player's four numbers and a drawing of the drift-diffusion model they describe ----------
   The numbers are the game's own reading (the last five counted walks pooled). The drawing simulates decisions
   with those numbers at one swarm strength, once for the quiet wood and once for the chase, on the same scale. */
const EXAMPLE = { k: 10, A1: .9, A2: .65, tR: .38 };
const yours = { c: .1 };
function yourCells(){
  try{ const w = DL.save.get().runs.filter(r => r.mode === 'walk' && !r.x && Array.isArray(r.cells) && r.cells.length).slice(-5); return w.length ? DL.model.pool(w.map(r => r.cells)) : []; }catch(e){ return []; }
}
function modelSVG(f, A, Amax, c, tmax){
  const W = 320, H = 200, L = 34, R = 8, T = 16, B = 26, pw = W - L - R, ph = H - T - B, mid = T + ph / 2, ys = (ph / 2) / (Amax * 1.12);
  const X = t => L + t / tmax * pw, Y = e => mid - e * ys, dt = .004, sd = Math.sqrt(dt), m = f.k * c;
  let paths = '';
  for(let i = 0; i < 14; i++){
    let e = 0, t = 0, d = 'M' + X(f.tR).toFixed(1) + ' ' + mid.toFixed(1), n = 0;
    while(Math.abs(e) < A && f.tR + t < tmax){ e += m * dt + sd * DL.gauss(); t += dt; if(++n % 3 === 0 || Math.abs(e) >= A) d += ' L' + X(f.tR + t).toFixed(1) + ' ' + Y(Math.max(-A, Math.min(A, e))).toFixed(1); }
    paths += '<path d="' + d + '" fill="none" stroke="' + (e >= A ? '#4c9a4f' : e <= -A ? '#de5a3c' : '#9a8a70') + '" stroke-width="1.4" stroke-linejoin="round" opacity=".7"/>';
  }
  const tHit = m > 1e-6 ? Math.min(tmax - f.tR, A / m) : tmax - f.tR;
  let ticks = ''; for(let s = 0; s <= tmax + 1e-6; s += .5) ticks += '<line x1="' + X(s).toFixed(1) + '" x2="' + X(s).toFixed(1) + '" y1="' + (H - B) + '" y2="' + (H - B + 4) + '" stroke="#7a6650"/><text x="' + X(s).toFixed(1) + '" y="' + (H - B + 16) + '" text-anchor="middle" font-size="11" fill="#7a6650">' + (s % 1 ? s.toFixed(1) : s) + '</text>';
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Simulated decisions: evidence against time between two bars"><rect width="' + W + '" height="' + H + '" fill="#fff8e6"/>' +
    '<rect x="' + L + '" y="' + T + '" width="' + (X(f.tR) - L).toFixed(1) + '" height="' + ph + '" fill="#eadfbf"/><text x="' + ((L + X(f.tR)) / 2).toFixed(1) + '" y="' + (mid - 6) + '" text-anchor="middle" font-size="11" fill="#7a6650">reflex</text>' +
    '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + mid + '" y2="' + mid + '" stroke="#c9b584" stroke-dasharray="4 5"/>' +
    '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(A).toFixed(1) + '" y2="' + Y(A).toFixed(1) + '" stroke="#3a2a1e" stroke-width="3"/><line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(-A).toFixed(1) + '" y2="' + Y(-A).toFixed(1) + '" stroke="#3a2a1e" stroke-width="3"/>' +
    '<text x="' + (W - R - 2) + '" y="' + (Y(A) - 5).toFixed(1) + '" text-anchor="end" font-size="11" fill="#3a2a1e">right, +' + A.toFixed(2) + '</text><text x="' + (W - R - 2) + '" y="' + (Y(-A) - 5).toFixed(1) + '" text-anchor="end" font-size="11" fill="#3a2a1e">wrong, −' + A.toFixed(2) + '</text>' +
    paths + '<line x1="' + X(f.tR).toFixed(1) + '" y1="' + mid + '" x2="' + X(f.tR + tHit).toFixed(1) + '" y2="' + Y(Math.min(A, m * tHit)).toFixed(1) + '" stroke="#3a2a1e" stroke-width="2" stroke-dasharray="6 4"/>' +
    '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + (H - B) + '" y2="' + (H - B) + '" stroke="#7a6650"/>' + ticks +
    '<text x="' + (W - R) + '" y="' + (H - 1) + '" text-anchor="end" font-size="11" fill="#7a6650">seconds</text><text x="10" y="' + mid + '" font-size="11" fill="#7a6650" transform="rotate(-90 10 ' + mid + ')" text-anchor="middle">evidence</text></svg>';
}
function yoursHTML(){
  let rd = null; try{ rd = DL.game && DL.game.reading ? DL.game.reading() : null; }catch(e){ rd = null; }
  const f = rd ? rd.fit : EXAMPLE, cells = rd ? yourCells() : [], c = yours.c, pct = v => Math.round(v * 100) + '%';
  const from = rd ? 'From your last ' + (rd.walks === 1 ? 'walk' : rd.walks + ' walks') + ' (' + rd.forks + ' forks).' + (rd.firm ? '' : ' Still taking shape: it can change until you have five walks.')
                  : 'You have no reading yet, so these are the numbers of an example walker. Finish one Long Walk and yours appear here.';
  const num = (name, sym, v, what) => '<div class="ym-num pix-s"><i>' + name + '</i><b>' + v + '</b><small>' + sym + '. ' + what + '</small></div>';
  const pm = DL.model.predict, tmax = Math.min(4, Math.max(1.5, Math.ceil((f.tR + 2.6 * (pm(f.k, Math.max(f.A1, f.A2), 0, c).T) + .2) * 2) / 2)), Amax = Math.max(f.A1, f.A2);
  const fig = (title, A, si) => { const p = pm(f.k, A, f.tR, c), q = cells.filter(x => x.s === si && Math.abs(x.c - c) < 1e-6)[0];
    return '<figure class="ym-fig pix-s"><h4>' + title + '</h4>' + modelSVG(f, A, Amax, c, tmax) + '<p>The model expects ' + pct(p.P) + ' right, in ' + p.T.toFixed(2) + ' s on average.</p>' +
      (q ? '<p>Your ' + q.n + ' fork' + (q.n === 1 ? '' : 's') + ' at this strength: ' + pct(q.r / q.n) + ' right, in ' + q.mrt.toFixed(2) + ' s on average.</p>' : '') + '</figure>'; };
  return '<p class="ym-from">' + esc(from) + '</p><div class="ym-nums">' +
    num('SIGHT', 'Drift rate, <em>k</em>', f.k.toFixed(1), 'How fast evidence builds, per unit of swarm strength') +
    num('PATIENCE, CALM', 'Bound, <em>A</em>', f.A1.toFixed(2), 'How much evidence you ask for in the quiet wood') +
    num('PATIENCE, CHASED', 'Bound, <em>A</em>', f.A2.toFixed(2), 'How much you ask for in the chase') +
    num('REFLEX', 'Non-decision time, <em>t<sub>R</sub></em>', f.tR.toFixed(2) + ' s', 'Time to see the swarm and press') + '</div>' +
    '<div class="ym-pick"><span>Swarm strength</span>' + DL.model.COHS.map(v => '<button type="button" class="ym-c' + (v === c ? ' on' : '') + '" data-ym-c="' + v + '" aria-pressed="' + (v === c) + '">' + pct(v) + '</button>').join('') +
    '<button type="button" class="ym-c ym-again" data-ym-c="again">DRAW AGAIN</button></div>' +
    '<div class="ym-figs">' + fig('THE QUIET WOOD', f.A1, 0) + fig('THE CHASE', f.A2, 1) + '</div>';
}
let yroot = null;
function modelHTML(){ const src = document.getElementById('model-src'); return src ? '<div class="sci">' + src.innerHTML + '</div>' : ''; }
function modelMounted(r){ yroot = r; paintYours(); }
function paintYours(){ if(!yroot) return; const el = yroot.querySelector('[data-yours]'); if(!el) return; try{ el.innerHTML = yoursHTML(); }catch(e){ el.textContent = 'Your model could not be drawn.'; } }
document.addEventListener('click', e => {
  const t = e.target && e.target.closest ? e.target.closest('[data-sci-tab],[data-lab-act],[data-sci-act],[data-ym-c],[data-panel="science"]') : null; if(!t) return;
  if(t.hasAttribute('data-ym-c')){ const v = t.getAttribute('data-ym-c'); if(v !== 'again') yours.c = +v; paintYours(); return; }
  if(t.hasAttribute('data-sci-tab')){ showTab(t.getAttribute('data-sci-tab')); return; }
  if(t.hasAttribute('data-lab-act')){ const a = t.getAttribute('data-lab-act'); if(a === 'start') lab.start(); else lab.answer(a === 'left' ? -1 : 1); return; }
  if(t.getAttribute('data-sci-act') === 'copy-code'){ copyCode(t); return; }
  if(t.getAttribute('data-panel') === 'science' && t.getAttribute('data-tab')) want = t.getAttribute('data-tab');
}, true);
/* while a lab trial is up, its answer keys belong to it and not to the game underneath */
window.addEventListener('keydown', e => { if(lab.key(e)){ e.preventDefault(); e.stopPropagation(); } }, true);

DL.science = { html, mounted, modelHTML, modelMounted, tab(id){ want = id; }, lab };
})(window.DL = window.DL || {});
