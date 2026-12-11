/* Driftlight game: modes, the fork loop, scoring, HUD, input, and the reading shown after a walk. Loaded last. */
(function(DL){
'use strict';
const $ = s => document.querySelector(s);
const rnd = Math.random, clamp = DL.clamp, lerp = DL.lerp;
const reduce = DL.reduced;
function sfx(n, o){ try{ if(DL.audio) DL.audio.sfx(n, o); }catch(e){} }
function music(n){ try{ if(DL.audio) DL.audio.music(n); }catch(e){} }
function intensity(x){ try{ if(DL.audio) DL.audio.intensity(clamp(x, 0, 1)); }catch(e){} }
function icon(n, s){ try{ if(DL.art && DL.art.icon) return DL.art.icon(n, s) || ''; }catch(e){} return ''; }

/* ---------- canvas, layout, scene ---------- */
const cv = $('#cv'), ctx = cv.getContext('2d');
let W = 320, H = 200, cx = 160, hy = 72, sy = 80, R = 50, forkY = 152, ty0 = 190;
let geo = null, scene = null, biome = 'meadow';
function layout(){
  const box = $('#screen'), cw = box.clientWidth || 640, ch = box.clientHeight || 400;
  /* The picture covers its box. Pick a pixel size that keeps the canvas inside what the scenes are drawn for
     (160 to 380 wide, 150 to 300 tall); where the box is taller or wider than that allows, keep its shape as far
     as the limits go and let the canvas be cropped a little at the edges (object-fit: cover). */
  const S = Math.max(2, Math.min(Math.floor(cw / 256), Math.floor(ch / 150)));
  let w = cw / S, h = ch / S;
  if(h > 300){ w *= 300 / h; h = 300; }
  if(w > 380){ h *= 380 / w; w = 380; }
  W = clamp(Math.floor(w), 160, 380); H = clamp(Math.floor(h), 150, 300);
  cv.width = W; cv.height = H; ctx.imageSmoothingEnabled = false;
  cx = W >> 1; hy = Math.floor(H * .36); sy = Math.round(H * .40); R = Math.round(Math.min(W * .25, H * .26));
  forkY = Math.round(H * .76); ty0 = Math.round(H * .95);
  geo = { W, H, cx, hy, sy, R, forkY, ty0 };
  scene = null; mkScene(biome, sceneProgress()); initDots();
}
function mkScene(b, progress){
  biome = b;
  if(!DL.art || !geo) return;
  try{ scene = DL.art.makeScene(b, geo, rnd, scene, progress || 0); }catch(e){ scene = null; try{ console.error('[driftlight] makeScene', e); }catch(_){} }
}
function px(x, y, w, h, c){ ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
function disc(x, y, r, c){ ctx.fillStyle = c; x = Math.round(x); y = Math.round(y); r = Math.round(r); for(let dy = -r; dy <= r; dy++){ const w = Math.floor(Math.sqrt(r * r - dy * dy)); ctx.fillRect(x - w, y + dy, 2 * w + 1, 1); } }
/* Plain stand-in when the art module is missing, so the game still runs. */
const FB = { meadow:['#74c4e6','#bfe6f2','#6db35a','#4c9a4f'], wood:['#f2b46a','#f7d9a0','#4f8f4a','#2e6b45'], hollow:['#1c2f55','#2b3f78','#1d3a40','#16302f'], dawn:['#f2a08f','#ffd9a0','#5a9a5a','#3f7d4c'], rain:['#8fa7a8','#b5c7c4','#4f7f5a','#35604a'], snow:['#bcd3e6','#e6f0f6','#dfe9ee','#b9cfdc'] };
function fallbackBack(fx){
  const p = FB[biome] || FB.meadow;
  px(0, 0, W, hy, p[0]); px(0, hy * .6, W, hy * .4 + 1, p[1]); px(0, hy, W, H - hy, p[2]); px(0, hy + (H - hy) * .5, W, H, p[3]);
  disc(cx, sy, R + 6, '#12302f');
  const road = (x0, y0, x1, y1, w0, w1, c) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) | 0; ctx.fillStyle = c; for(let i = 0; i <= n; i++){ const t = i / n, w = lerp(w0, w1, t); ctx.fillRect(Math.round(lerp(x0, x1, t) - w / 2), Math.round(lerp(y0, y1, t)), Math.round(w), 2); } };
  const col = d => fx.ok === null || fx.chosen !== d ? '#e3c98a' : fx.ok ? '#ffe9a8' : '#7f9aa0';
  road(cx, forkY, cx - W * .46, H * .52, 14, 6, col(-1)); road(cx, forkY, cx + W * .46, H * .52, 14, 6, col(1)); road(cx, H, cx, forkY, 24, 14, '#e3c98a');
}
function fallbackFront(fx){ if(fx.threat != null){ const hh = fx.threat * H * .36 + 4; px(0, H - hh, W, hh, '#2a1a4a'); } }

/* ---------- the swarm (the stimulus; kept identical in every biome) ---------- */
let dots = [], stepAcc = 0, parts = [], evBuf = [];
const STEP = .05;
/* The swarm draws from its own generator. During a fork it is seeded per fork (sseed, saved in the trace) and
   used for nothing else, so every light's path can be regenerated offline. */
let drnd = Math.random;
function spawn(d){ const a = drnd() * 6.283, r = Math.sqrt(drnd()) * R; d.x = Math.cos(a) * r; d.y = Math.sin(a) * r; return d; }
function initDots(){ const n = clamp(Math.round(Math.PI * R * R * .0085), 40, 120); dots = []; for(let i = 0; i < n; i++) dots.push(spawn({ ph: Math.random() * 6.28 })); stepAcc = 0; }
function stepDots(c, dir){
  const st = Math.max(1.6, R * .045); let net = 0;
  for(const d of dots){
    if(drnd() < .04){ spawn(d); continue; }
    if(drnd() < c){ d.x += dir * st; net += dir; } else { const a = drnd() * 6.283, dx = Math.cos(a); d.x += dx * st; d.y += Math.sin(a) * st; net += dx; }
    if(d.x * d.x + d.y * d.y > R * R){ d.x = -d.x * .96; d.y = -d.y * .96; }
  }
  return net / dots.length;
}
function drawDots(now){
  ctx.globalCompositeOperation = 'lighter';
  for(const d of dots){ const x = Math.round(cx + d.x), y = Math.round(sy + d.y); const on = Math.sin(now * 3 + d.ph) > -.5;
    if(on){ ctx.fillStyle = 'rgba(255,200,90,.42)'; ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3); }
    ctx.fillStyle = '#fff3b8'; ctx.fillRect(x, y, 1, 1); }
  ctx.globalCompositeOperation = 'source-over';
}

/* ---------- rules ---------- */
const COHS = DL.model.COHS;
const DEEP_C = [.64, .4, .25, .16, .1, .064, .04];
const DAILY_W = { '0.8':1, '0.4':1, '0.2':1.2, '0.1':1.5, '0.05':2 };
const HRATE = .34, FLAT = 2.5;   /* flat pay: set so a typical simulated walker earns about the same under either rule */
const PHX = (DL.LEGEND_RULES && DL.LEGEND_RULES.PHOENIX && DL.LEGEND_RULES.PHOENIX.forks) || 40, DRG = (DL.LEGEND_RULES && DL.LEGEND_RULES.DRAGON && DL.LEGEND_RULES.DRAGON.wrong) || 0, FLY_S = 3.6;
const ST = {
  learn: { name:'THE MEADOW',       biome:'meadow', music:'meadow', fb:.5,  pre:[.38, .42] },
  calm:  { name:'THE QUIET WOOD',   biome:'wood',   music:'wood',   fb:.5,  pre:[.38, .42] },
  chase: { name:'THE HOLLOW WAKES', biome:'hollow', music:'chase',  fb:.5,  pre:[.38, .42] },
  deep:  { name:'THE DEEP WOOD',    biome:null,     music:'deep',   fb:.4,  pre:[.32, .36] },
  daily: { name:"TODAY'S PATH",     biome:null,     music:'daily',  fb:.4,  pre:[.34, .4] }
};
const INTRO = {
  learn: { kick:'FIRST STEPS', title:'The Meadow', body:['At each fork a swarm of lights drifts left or right. Some of them wander, so judge which way most are going, then turn that way.', 'Every right turn catches lights. Catch as many as you can. Five easy forks to start: press A or D, the arrow keys, or tap a side of the picture.'], btn:'Start walking' },
  calm:  { kick:'FIRST WOOD', title:'The Quiet Wood', body:['Thirty forks. Nothing is chasing you, so look as long as you like. Tonight right turns in a row multiply your catch, up to five times.', 'Every wrong turn snuffs one of your three flames. Lose all three and fifteen lights slip out of the jar. At dawn the wood tells you which creature you decide like.'], btn:'Walk in' },
  chase: { kick:'NIGHTFALL', title:'The Hollow Wakes', body:['Thirty forks with the dark behind you. It gains on you while you stand and look.', 'A right turn drives it back. A wrong turn does nothing. Faster right turns catch more lights.'], btn:'Run' },
  deep:  { kick:'NO WAY BACK', title:'The Deep Wood', body:['The dark is behind you from the first step, and the swarm grows fainter the further you go.', 'A wrong turn costs a flame, and so does being caught. Fainter swarms pay more. Every ten forks a flame comes back.'], btn:'Go' },
  daily: { kick:'ONE PATH, EVERY WALKER', title:"Today's Path", body:['Twenty-four forks, the same for everyone today. You have three seconds at each one.', 'Right and fast pays best. Your first walk of the day is the one that counts. After that it is practice.'], btn:'Begin' }
};

const G = { mode:'boot', phase:'idle', pt:0, onset:0, fade:0, shake:0, flash:0, chosen:0, ok:null, tx:0, ty:0, walk:0, titleDir:1, titleT:0, dawn:0, threatT:0 };
let RUN = null, S = null, cur = null, lastResult = null, cardGo = null, inputKind = 'key';

function bestOf(mode){ try{ if(DL.meta && DL.meta.best) return DL.meta.best(mode) || 0; }catch(e){} return DL.save.get().runs.filter(r => r.mode === mode).reduce((a, r) => Math.max(a, r.score || 0), 0); }
function emit(n, p){ if(RUN && RUN.quiet) return; DL.emit(n, p); }
function mult(){ if(!S || S.id === 'learn' || S.id === 'daily') return 1; if(RUN.pay === 'flat') return FLAT; return Math.min(5, 1 + Math.floor(RUN.streak / 4)); }
function stageName(id){ return id === 'chase' && RUN && RUN.order === 'chase-first' ? 'THE DARK COMES FIRST' : ST[id].name; }
function threat(){ if(!S || G.mode === 'hub') return null; if(S.id !== 'chase' && S.id !== 'deep') return null; return clamp(1 - S.gap, 0, 1); }
function sceneProgress(){ if(!S || !RUN) return 0; if(S.id === 'deep') return clamp(RUN.forks / 40, 0, 1); return S.total ? clamp(S.idx / S.total, 0, 1) : 0; }

/* ---------- the shadow: a fitted model walking the same forks ---------- */
/* The reading of the player pools the last five counted walks. One walk is sixty forks, which pins the four
   numbers loosely; five walks is where they settle. Walks the player has left out are skipped. */
let rdKey = null, rdVal = null;
function reading(){
  const w = DL.save.get().runs.filter(r => r.mode === 'walk' && !r.x && Array.isArray(r.cells) && r.cells.length).slice(-5);
  if(!w.length) return null;
  const key = w.map(r => (r.id || r.t) + ':' + r.cells.length).join(',');
  if(key === rdKey) return rdVal;
  let out = null;
  try{ const cells = DL.model.pool(w.map(r => r.cells)), f = DL.model.fitCells(cells);
    if(f) out = { walks: w.length, forks: cells.reduce((a, q) => a + q.n, 0), firm: w.length >= 5, beast: DL.model.beastOf(f), fit: { k: +f.k.toFixed(3), A1: +f.A1.toFixed(3), A2: +f.A2.toFixed(3), tR: +f.tR.toFixed(3) } }; }catch(e){ out = null; }
  rdKey = key; rdVal = out; return out;
}
function lastFit(){
  const rd = reading(); if(rd) return { k: rd.fit.k, A1: rd.fit.A1, A2: rd.fit.A2, tR: rd.fit.tR, beast: rd.beast };
  const w = DL.save.get().runs; for(let i = w.length - 1; i >= 0; i--){ const r = w[i]; if(r.mode === 'walk' && !r.x && r.k && r.A1 && r.A2 && r.tR) return { k: +r.k, A1: +r.A1, A2: +r.A2, tR: +r.tR, beast: r.beast || null }; } return null;
}
/* After the first, a Long Walk is one of four kinds: which wood comes first, by how right turns are paid. Each
   player meets all four in every four counted walks, in a shuffled order kept in the save. */
const KINDS = [['calm-first', 'streak'], ['calm-first', 'flat'], ['chase-first', 'streak'], ['chase-first', 'flat']];
function nextWalk(){
  const s = DL.save.get(), walks = s.runs.filter(r => r.mode === 'walk');
  if(!walks.length) return { first: true, order: 'calm-first', pay: 'streak' };
  const done = walks.filter(r => r.ord && !r.first).length, cyc = Math.floor(done / 4);
  let plan = s.settings.plan;
  if(!plan || plan.c !== cyc || !Array.isArray(plan.p) || plan.p.length !== 4){ plan = { c: cyc, p: DL.shuffle([0, 1, 2, 3]) }; DL.save.update(v => { v.settings.plan = plan; }); }
  const k = KINDS[plan.p[done % 4]] || KINDS[0];
  return { first: false, order: k[0], pay: k[1] };
}
/* Leaving a run out: it keeps its lights and missions, and is skipped by the reading, the shadow and the record. */
function saveRun(id){ return DL.save.get().runs.find(r => r.id === id) || null; }
function excludeRun(id, on){
  if(!id) return false; let hit = false;
  if(saveRun(id)){ DL.save.update(s => { const r = s.runs.find(q => q.id === id); if(r){ if(on) r.x = 1; else delete r.x; } }); hit = true; }
  try{ if(DL.trace && DL.trace.exclude && DL.trace.exclude(id, !!on)) hit = true; }catch(e){}
  rdKey = null; DL.emit('data:change', {}); return hit;
}
function deleteRun(id){
  if(!id) return false; let hit = false;
  if(saveRun(id)){ DL.save.update(s => { const r = s.runs.find(q => q.id === id); if(r) r.x = 1; }); hit = true; }
  try{ if(DL.trace && DL.trace.remove && DL.trace.remove(id)) hit = true; }catch(e){}
  rdKey = null; DL.emit('data:change', {}); return hit;
}
function isExcluded(id){ const r = saveRun(id); if(r) return !!r.x; try{ const t = DL.trace.list().find(q => q.id === id); return !!(t && t.excluded); }catch(e){ return false; } }
function makerMark(){ try{ const m = DL.maker && DL.maker.mark && DL.maker.mark(); return m && m.fit ? m : null; }catch(e){ return null; } }
const GUIDES = DL.GUIDES || {};
function shadowInfo(){
  const st = DL.save.get().settings, you = lastFit(), mk = makerMark(), options = [];
  if(you) options.push('you'); if(mk) options.push('maker'); options.push('guide', 'off');
  const guide = GUIDES[st.guide] ? st.guide : 'STAG';
  let who = st.shadow || 'you';
  if(options.indexOf(who) < 0) who = who === 'maker' && you ? 'you' : 'off';
  let p = null, form = null;
  if(who === 'you'){ p = you; form = DL.CREATURES[st.shadowForm] ? st.shadowForm : (you.beast || 'STAG'); }
  else if(who === 'maker'){ p = mk.fit; form = mk.beast || 'STAG'; }
  else if(who === 'guide'){ p = GUIDES[guide]; form = guide; }
  return Object.assign({ who, options, form, guide }, p ? { k: p.k, A1: p.A1, A2: p.A2, tR: p.tR } : {});
}
function setShadow(who, g){ if(['you', 'maker', 'guide', 'off'].indexOf(who) < 0) return; DL.save.update(v => { v.settings.shadow = who; if(g && GUIDES[g]) v.settings.guide = g; }); }
function setShadowForm(id){ DL.save.update(v => { v.settings.shadowForm = DL.CREATURES[id] ? id : null; }); }
function shadowName(sh){ return sh.who === 'guide' && DL.CREATURES[sh.guide] ? DL.CREATURES[sh.guide].name.toUpperCase() : sh.who === 'maker' ? "MAKER'S SHADOW" : 'SHADOW'; }
/* The shadow answers each fork once, when the swarm first appears, with one simulated decision. What it did is
   shown only after the player has answered, so it never gives the direction away. */
function shadowAnswer(){
  const sh = RUN.shadow; if(!sh || sh.out || S.id === 'learn' || cur.retry || cur.sh) return;
  cur.sh = true;
  const id = S.id, A = id === 'calm' ? sh.p.A1 : id === 'daily' ? (sh.p.A1 + sh.p.A2) / 2 : sh.p.A2;
  const o = DL.model.simOne(sh.p.k, A, sh.p.tR, cur.c, sh.rnd), late = o.rt > cur.avail, ok = o.ok && !late;
  let pts = 0; sh.forks++;
  if(ok){
    sh.streak++; sh.right++;
    const m = id === 'daily' ? 1 : (RUN.pay === 'flat' && (id === 'calm' || id === 'chase')) ? FLAT : Math.min(5, 1 + Math.floor(sh.streak / 4)), sp = speed(o.rt, 1.5);
    pts = id === 'calm' ? 10 * m : id === 'chase' ? Math.round((6 + 10 * sp) * m) : id === 'deep' ? Math.round((6 + 4 * cur.level) * (1 + sp) * m) : Math.round((30 + 70 * sp) * (DAILY_W[String(cur.c)] || 1));
  } else {
    sh.streak = 0;
    if(id === 'calm'){ if(--sh.flames <= 0){ pts = -15; sh.flames = 3; } }
    else if(id === 'chase'){ if(late) pts = -12; }
    else if(id === 'deep'){ if(--sh.flames <= 0){ sh.out = true; sh.fell = RUN.forks + 1; } }
  }
  if(id === 'deep' && !sh.out && sh.forks % 10 === 0 && sh.flames < 3) sh.flames++;
  sh.score = Math.max(0, sh.score + pts); sh.dir = late ? 0 : (o.ok ? cur.dir : -cur.dir);
  /* When it decided. The spirit shows this moment (never the direction) so its tempo can be followed. */
  cur.shRt = late ? null : o.rt; cur.shCued = false;
}
function shadowReveal(){
  const sh = RUN.shadow; if(!sh) return;
  sh.shown = sh.score;
  if(sh.out && !sh.told){ sh.told = true; pop(sh.who === 'guide' ? shadowName(sh) + ' FELL' : sh.who === 'maker' ? "THE MAKER'S SHADOW FELL" : 'YOUR SHADOW FELL', .5, .14, 'big'); }
}

function buildQueue(id){
  if(id === 'learn') return [.8, .8, .4, .4, .2].map((c, i) => ({ c, dir: i % 2 ? 1 : -1 }));
  if(id === 'daily'){ const r = RUN.rng, q = []; [[.05, 4], [.1, 5], [.2, 6], [.4, 5], [.8, 4]].forEach(([c, n]) => { for(let i = 0; i < n; i++) q.push({ c, dir: i % 2 ? 1 : -1 }); }); DL.shuffle(q, r); for(const t of q) if(r() < .5) t.dir = -t.dir; return q; }
  /* Six forks at each strength. Each direction is its own coin flip, so the last fork says nothing about the next. */
  const q = []; for(const c of COHS) for(let r = 0; r < 6; r++) q.push({ c, dir: rnd() < .5 ? -1 : 1 }); return DL.shuffle(q);
}
function genDeep(){
  const base = Math.min(6, Math.floor(RUN.forks / 6)); const level = clamp(base - (S.mercy > 0 ? 1 : 0), 0, 6);
  if(S.mercy > 0) S.mercy--;
  return { c: DEEP_C[level], dir: rnd() < .5 ? -1 : 1, level };
}

/* ---------- run control ---------- */
/* A run that is left early is still kept in the local record, marked as not completed. */
function endTraceEarly(){ if(!DL.trace || !DL.trace.active()) return; if(RUN && !RUN.quiet) DL.trace.end({ score: RUN.score, forks: RUN.forks, right: RUN.right, completed: false, aborted: true, fit: null, beast: null }); else DL.trace.drop(); }
function start(mode, opts){
  opts = opts || {};
  if(!ST[mode] && mode !== 'walk') mode = 'walk';
  endTraceEarly();
  const save = DL.save.get();
  let practice = false; try{ practice = mode === 'daily' && !!(DL.meta && DL.meta.dailyDone && DL.meta.dailyDone()); }catch(e){}
  const seed = mode === 'daily' ? DL.hash('driftlight-daily-' + DL.todayKey()) : ((rnd() * 4294967296) >>> 0);
  const firstWalk = !save.runs.some(r => r.mode === 'walk');
  const kind = mode !== 'walk' ? null : (opts.order || opts.pay) ? { first: false, order: opts.order || 'calm-first', pay: opts.pay || 'streak' } : (firstWalk || opts.teach) ? { first: true, order: 'calm-first', pay: 'streak' } : nextWalk();
  const stages = mode === 'walk' ? ((firstWalk || opts.teach) ? ['learn'] : []).concat(kind.order === 'chase-first' ? ['chase', 'calm'] : ['calm', 'chase']) : [mode];
  const recorded = !opts.quiet && !!DL.trace && (!DL.trace.enabled || DL.trace.enabled());
  let id = null; try{ id = DL.trace && DL.trace.newId ? DL.trace.newId() : null; }catch(e){} if(!id) id = Math.random().toString(36).slice(2, 12);
  RUN = { id, recorded, order: kind ? kind.order : null, pay: kind ? kind.pay : null, firstWalk: !!(kind && kind.first), idleN: 0, idleSnap: null,
          mode, seed, practice, quiet: !!opts.quiet, stages, si: -1, score: 0, forks: 0, right: 0, streak: 0, bestStreak: 0, maxMult: 1, lastM: 1,
          flamesLost: 0, caught: 0, fastRight: 0, hardRight: 0, calmWrong: 0, perfectCalm: false, t0: performance.now(), trials: [], grid: [],
          prevBest: bestOf(mode), bestFlag: false, rng: DL.rng(seed), early: 0, coreWrong: 0, lowAt: null, phx: false, shadow: null };
  let sp = opts.shadow || null, swho = (sp && sp.who) || 'you', sform = (sp && sp.form) || 'STAG', sguide = (sp && sp.guide) || null;
  if(!sp && !opts.quiet){ const si = shadowInfo(); if(si.who !== 'off'){ sp = { k: si.k, A1: si.A1, A2: si.A2, tR: si.tR }; swho = si.who; sform = si.form; sguide = si.who === 'guide' ? si.guide : null; } }
  if(sp) RUN.shadow = { who: swho, form: sform, guide: sguide, p: { k: sp.k, A1: sp.A1, A2: sp.A2, tR: sp.tR }, score: 0, shown: 0, streak: 0, right: 0, forks: 0, flames: 3, out: false, fell: null, told: false, dir: 0, rnd: DL.rng((seed ^ 0x5bd1e995) >>> 0) };
  demoBtn(0); G.att = 0;
  S = null; cur = null; lastResult = null; parts = []; G.dawn = 0; G.flash = 0; G.shake = 0; G.fever = false; G.fly = null; G.glimpse = null; G.shFlare = 0; setCine(false);
  $('#pops').innerHTML = ''; hideCard();
  try{ if(DL.meta) DL.meta.hide(); }catch(e){}
  if(!RUN.quiet && DL.trace) DL.trace.begin({ mode, seed, practice, order: RUN.order, pay: RUN.pay, W, H, S: Math.round(($('#screen').clientWidth || W) / W), dpr: +(window.devicePixelRatio || 1).toFixed(2), hz: hzN > 20 ? Math.round(hzN / hzSum) : null, R, ndots: dots.length, st: +Math.max(1.6, R * .045).toFixed(3), stepMs: STEP * 1000, respawn: .04, gen: 'dots/1', device: coarse() ? 'touch' : 'desktop', touch: ('ontouchstart' in window), reduced: !!reduce, sound: !save.settings.muted, shadow: RUN.shadow ? Object.assign({ who: RUN.shadow.who, form: RUN.shadow.form, guide: RUN.shadow.guide }, RUN.shadow.p) : null }, RUN.id);
  emit('run:start', { mode, seed, practice });
  if(!RUN.quiet) sfx('start');
  if(!RUN.quiet && !reduce && mode === 'walk' && (opts.intro || !(save.settings.seen || {}).intro)) beginIntro(nextStage); else nextStage();
}
/* ---------- the opening: a dragon overhead, a start, and a run up the path toward the hollow ----------
   Played once, before a player's first Long Walk from this version on, and again on request from How to Play.
   It runs before the first stage begins, so no fork is on screen and nothing in it is timed or recorded.
   Any key or tap skips it. With reduced motion it is not shown at all. */
const INTRO_S = 3.9, GLIMPSE_S = 1;
let introAfter = null;
function setCine(on){ try{ $('#screen').classList.toggle('cine', !!on); }catch(e){} }
function beginIntro(after){
  introAfter = after; G.mode = 'intro'; G.phase = 'idle'; G.it = 0; G.fade = 1; G.ok = null; G.chosen = 0; G.imove = true; G.ibang = 0; G.idust = 0; G.fly = null; G.glimpse = null;
  G.tx = cx; G.ty = H + 12; enableBtns(false); hideCard(); $('#pops').innerHTML = ''; parts = []; setCine(true);
  scene = null; mkScene('meadow', 0); music('meadow'); $('#stage-name').textContent = ''; $('#pips').innerHTML = '';
}
function endIntro(){
  if(G.mode !== 'intro') return; const f = introAfter; introAfter = null; setCine(false); G.fly = null; G.imove = false; G.fade = 0; G.mode = 'card'; parts = [];
  try{ DL.save.update(s => { s.settings.seen = Object.assign({}, s.settings.seen, { intro: true }); }); }catch(e){}
  if(f) f();
}
function skipIntro(){ if(G.mode === 'intro' && G.it > .45) G.it = Math.max(G.it, INTRO_S - .3); }
function stepIntro(dt){
  G.it += dt; const t = G.it, y0 = ty0, yRun = forkY + 3, tRun = 1.75, tOut = INTRO_S - .3;
  G.fade = t < .3 ? 1 - t / .3 : t > tOut ? clamp((t - tOut) / .3, 0, 1) : 0;
  if(t > .2 && !G.fly && t < 1) G.fly = { id: 'DRAGON', t: 0, a: 1, s: tOut - .3 };
  if(t < 1.05){ G.imove = true; G.walk += dt * 7; G.ty = lerp(H + 12, y0, t / 1.05); }                          /* strolls in */
  else if(t < tRun){ G.imove = false; const u = (t - 1.05) / (tRun - 1.05); G.ty = y0 - Math.sin(Math.min(1, u / .55) * Math.PI) * 8;   /* sees it: a jump */
    if(!G.ibang){ G.ibang = 1; pop('A DRAGON!', .5, .24, 'best'); sfx('newBest');
      for(let i = 0; i < 12; i++){ const a = -Math.PI * (i + .5) / 12; parts.push({ k: 'i', x: cx + Math.cos(a) * 8, y: y0 - 14 + Math.sin(a) * 6, vx: Math.cos(a) * 52, vy: Math.sin(a) * 52, t: 0, d: .5 }); } } }
  else if(t < tOut){ G.imove = true; G.walk += dt * 22; const u = clamp((t - tRun) / (tOut - tRun), 0, 1); G.ty = lerp(y0, yRun, u * u * (3 - 2 * u));   /* and runs after it */
    G.idust -= dt; if(G.idust <= 0){ G.idust = .07; parts.push({ k: 'd', x: cx + (rnd() - .5) * 6, y: G.ty + 1, vx: (rnd() - .5) * 16, vy: 12 + rnd() * 12, t: 0, d: .32 }); } }
  if(t >= INTRO_S) endIntro();
}
function playIntro(){ if(G.mode !== 'hub' || reduce) return false; try{ if(DL.meta) DL.meta.hide(); }catch(e){} demoBtn(0); G.att = 0; beginIntro(hub); return true; }
function coarse(){ try{ return matchMedia('(pointer: coarse)').matches; }catch(e){ return false; } }
function stageBiome(id){
  if(ST[id].biome) return ST[id].biome;
  if(id === 'daily') return ['meadow', 'wood', 'rain', 'snow'][RUN.seed % 4];
  let b = 'wood'; try{ b = (DL.meta && DL.meta.equipped && DL.meta.equipped().biome) || 'wood'; }catch(e){}
  return (DL.art && DL.art.BIOMES && DL.art.BIOMES.indexOf(b) < 0) ? 'wood' : b;
}
function nextStage(){
  RUN.si++;
  if(RUN.si >= RUN.stages.length){ finishRun(true); return; }
  const id = RUN.stages[RUN.si], save = DL.save.get(), seen = save.settings.seen || {};
  G.mode = 'card'; G.phase = 'idle'; G.fade = 0; G.tx = cx; G.ty = ty0; G.ok = null; G.chosen = 0; enableBtns(false);
  S = { id, queue: [], idx: -1, total: 0, flames: 3, gap: .75, right: 0, mercy: 0 };
  scene = RUN.si === 0 ? scene : null; mkScene(stageBiome(id), 0); initDots();
  $('#stage-name').textContent = stageName(id); $('#pips').innerHTML = ''; hud();
  if(!RUN.quiet) music(ST[id].music);
  if(!seen[id] && !RUN.quiet){
    const o = INTRO[id];
    showCard({ kick: o.kick, title: o.title, body: o.body, btn: o.btn, go: () => { DL.save.update(s => { s.settings.seen = Object.assign({}, s.settings.seen, { [id]: true }); }); beginStage(id); } });
  } else beginStage(id);
}
function beginStage(id){
  S.queue = id === 'deep' ? [] : buildQueue(id); S.total = id === 'deep' ? 0 : S.queue.length; S.idx = -1;
  if(id === 'deep') S.gap = .85;
  if(RUN.shadow) RUN.shadow.flames = 3;
  G.mode = 'play'; hideCard(); enableBtns(true); buildPips();
  emit('stage:start', { mode: RUN.mode, stage: id, forks: S.total });
  if(!RUN.quiet && (DL.save.get().settings.seen || {})[id] && RUN.forks === 0 && id !== 'learn') pop(stageName(id), .5, .2, 'big');
  /* Say how tonight pays, once, as the first of the two woods begins. */
  if(!RUN.quiet && RUN.mode === 'walk' && !RUN.firstWalk && !RUN.payTold && (id === 'calm' || id === 'chase')){ RUN.payTold = true; pop(RUN.pay === 'flat' ? 'STEADY LIGHTS TONIGHT' : 'STREAKS COUNT TONIGHT', .5, .32); }
  nextTrial(true);
}
function nextTrial(first){
  S.idx++;
  if(S.id === 'deep') cur = genDeep();
  else { if(S.idx >= S.queue.length){ endStage(); return; } cur = S.queue[S.idx]; }
  const p = ST[S.id].pre; cur.pre = p[0] + rnd() * p[1];
  mkScene(biome, sceneProgress()); initDots();
  G.tx = cx; G.ty = ty0; G.chosen = 0; G.ok = null; G.phase = first ? 'pre' : 'in'; G.pt = 0; if(first) G.fade = 0;
  cur.early = 0; cur.soon = []; cur.restarts = 0; hud();
}
function endStage(){
  emit('stage:end', { mode: RUN.mode, stage: S.id, right: S.right, total: S.total, score: RUN.score });
  if(S.id === 'calm') RUN.perfectCalm = RUN.calmWrong === 0;
  nextStage();
}
function requeue(){ if(S.id !== 'deep' && !cur.retry) S.queue.push({ c: cur.c, dir: cur.dir, retry: true }); }
function deepRate(){ return Math.min(.6, .3 + .005 * RUN.forks); }
function speed(rt, span){ return clamp(1 - rt / span, 0, 1); }

function choose(dir, ts, kind){
  if(G.mode !== 'play' || !cur || G.paused) return;
  if(kind) inputKind = kind;
  flashBtn(dir);
  if(G.phase === 'pre' || G.phase === 'in'){
    G.pt = Math.min(G.pt, 0); cur.pre = .5 + rnd() * .3; cur.early++; RUN.early++;
    if(G.phase === 'pre'){ pop('WAIT FOR THE SWARM', .5, .3, 'big'); sfx('early'); emit('miss', { kind: 'early' }); }
    return;
  }
  if(G.phase !== 'stim') return;
  const rtMs = (ts && ts < 1e12 ? ts : performance.now()) - G.onset;
  if(rtMs < 150){ pop('TOO SOON', .5, .3, 'big'); sfx('early'); cur.soon.push([Math.round(rtMs) / 1000, dir]); RUN.early++; emit('miss', { kind: 'early' }); G.phase = 'pre'; G.pt = 0; cur.pre = .5 + rnd() * .3; return; }
  G.clock = (ts && ts < 1e12) ? 'event' : 'now';
  RUN.idleN = 0; RUN.idleSnap = null;
  resolve({ choice: dir, ok: dir === cur.dir, rt: rtMs / 1000, outcome: dir === cur.dir ? 'right' : 'wrong' });
}
function setMult(){
  const m = mult();
  if(m !== RUN.lastM){
    if(m > RUN.lastM){ sfx('multUp', { m }); const el = $('#mult'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    RUN.lastM = m; RUN.maxMult = Math.max(RUN.maxMult, m); emit('mult', { m });
    const fev = m >= 5; if(fev !== G.fever){ G.fever = fev; emit('fever', { on: fev }); if(fev){ sfx('fever'); pop('FEVER', .5, .22, 'best'); } }
  }
}
function resolve(o){
  const id = S.id, score0 = RUN.score, sidex = .5 + (o.choice || cur.dir) * .24; let pts = 0;
  shadowReveal();
  RUN.forks++; G.chosen = o.choice; G.ok = o.ok;
  if(!o.ok && (id === 'calm' || id === 'chase')) RUN.coreWrong++;
  if(o.ok){
    RUN.right++; S.right++; RUN.streak++; RUN.bestStreak = Math.max(RUN.bestStreak, RUN.streak);
    const m = mult();
    if(id === 'learn') pts = 5;
    else if(id === 'calm') pts = 10 * m;
    else if(id === 'chase'){ pts = Math.round((6 + 10 * speed(o.rt, 1.5)) * m); S.gap = Math.min(1, S.gap + .22); }
    else if(id === 'deep'){ pts = Math.round((6 + 4 * cur.level) * (1 + speed(o.rt, 1.5)) * m); S.gap = Math.min(1, S.gap + .2); }
    else if(id === 'daily') pts = Math.round((30 + 70 * speed(o.rt, 1.5)) * (DAILY_W[String(cur.c)] || 1));
    if(o.rt < .6) RUN.fastRight++;
    if(cur.c <= .1) RUN.hardRight++;
    RUN.score += pts; pop('+' + pts, sidex, .5); catchFx(pts); sfx('right', { streak: RUN.streak });
    setMult();
    /* Eight right in a row: the dragon crosses low, once a run. It starts as the answer lands and lasts one second; the next
       swarm cannot appear for at least 1.04 s (the walk-off, two fades and the wait), so it is never on screen during a fork. */
    if(RUN.streak === 8 && !RUN.glimpsed && !RUN.quiet && !reduce && id !== 'learn'){ RUN.glimpsed = true; G.glimpse = { t: 0 }; pop('THE DRAGON IS NEAR', .5, .2, 'best'); }
  } else {
    RUN.streak = 0; G.shake = reduce ? 0 : .22; splashFx(o.choice || cur.dir); sfx(o.outcome === 'timeout' ? 'timeout' : 'wrong');
    setMult();
    if(id === 'calm'){
      S.flames--; RUN.flamesLost++; RUN.calmWrong++; emit('flame', { flames: Math.max(0, S.flames) });
      if(S.flames <= 0){ RUN.score = Math.max(0, RUN.score - 15); S.flames = 3; pop('LANTERN OUT  -15', .5, .32, 'bad'); sfx('flameOut'); emit('flame', { flames: 3 }); }
      else pop('WRONG TURN', sidex, .5, 'bad');
    } else if(id === 'deep'){
      S.flames--; RUN.flamesLost++; S.mercy = 2; emit('flame', { flames: Math.max(0, S.flames) });
      if(S.flames === 1 && RUN.lowAt == null) RUN.lowAt = RUN.forks;
      if(S.flames <= 0){ S.ending = true; pop('LAST FLAME OUT', .5, .32, 'bad'); sfx('flameOut'); } else pop('WRONG TURN', sidex, .5, 'bad');
    } else if(id === 'daily') pop(o.outcome === 'timeout' ? 'TOO LATE' : 'WRONG TURN', o.outcome === 'timeout' ? .5 : sidex, o.outcome === 'timeout' ? .3 : .5, 'bad');
    else pop(id === 'learn' ? 'THE OTHER WAY' : 'WRONG TURN', sidex, .5, 'bad');
  }
  if(id === 'deep' && !S.ending && RUN.forks % 10 === 0 && S.flames < 3){ S.flames++; pop('A FLAME RETURNS', .5, .22, 'big'); sfx('flameBack'); emit('flame', { flames: S.flames }); }
  if(id === 'deep' && !S.ending && !RUN.phx && RUN.lowAt != null && RUN.lowAt < PHX && RUN.forks >= PHX){ RUN.phx = true; G.fly = { id: 'PHOENIX', t: 0, a: 1 }; pop('THE PHOENIX RISES', .5, .2, 'best'); sfx('newBest'); }
  if(id === 'calm' || id === 'chase') RUN.trials.push({ s: id, c: cur.c, ok: o.ok, rt: o.rt });
  if(id === 'daily') RUN.grid.push(o.ok ? (o.rt < .7 ? 2 : 1) : 0);
  const m = mult();
  emit('fork', { mode: RUN.mode, stage: id, n: RUN.forks, c: cur.c, dir: cur.dir, choice: o.choice, ok: o.ok, rt: o.rt, pts, streak: RUN.streak, mult: m, flames: S.flames, gap: S.gap, score: RUN.score, shadow: RUN.shadow ? RUN.shadow.shown : null });
  record(o, RUN.score - score0, score0);
  if(!RUN.bestFlag && RUN.prevBest > 0 && RUN.score > RUN.prevBest && !RUN.practice){ RUN.bestFlag = true; pop('NEW BEST', .5, .14, 'best'); sfx('newBest'); }
  G.phase = 'fb'; G.pt = 0; hud();
}
function record(o, pts, score0){
  if(RUN.quiet || !DL.trace) return;
  DL.trace.fork({ n: RUN.forks, stage: S.id, c: cur.c, dir: cur.dir, retry: cur.retry, sseed: cur.sseed, t0: cur.t0, pre: cur.pre, avail: cur.avail,
    outcome: o.outcome, choice: o.choice, rt: o.rt, early: cur.early, soon: cur.soon, restarts: cur.restarts, ev: evBuf.slice(), frames: G.frames | 0, fmax: G.fmax,
    streak0: cur.streak0, flames0: cur.flames0, gapOn: cur.gapOn, score0, pts, sh: cur.sh0, shrt: cur.shCued ? cur.shRt : null, input: inputKind, clock: o.choice ? G.clock : null });
}
/* Two forks in a row with no answer means the player has gone. The walk pauses, those forks are flagged in the
   record, and what they cost (lights, flames, the gap, the streak) is given back. */
function idleMark(){ if(RUN.quiet) return; if(!RUN.idleN) RUN.idleSnap = { score: RUN.score, streak: RUN.streak, flames: S.flames, gap: cur.gapOn == null ? S.gap : cur.gapOn, flamesLost: RUN.flamesLost, caught: RUN.caught, lowAt: RUN.lowAt, mercy: S.mercy }; RUN.idleN++; }
function idleCheck(restore){
  if(RUN.quiet || RUN.idleN < 2) return;
  const q = RUN.idleSnap;
  if(restore && q){ RUN.score = q.score; RUN.streak = q.streak; S.flames = q.flames; S.gap = Math.max(q.gap, .6); RUN.flamesLost = q.flamesLost; RUN.caught = q.caught; RUN.lowAt = q.lowAt; S.mercy = q.mercy; S.ending = false;
    const m = mult(); if(m !== RUN.lastM){ RUN.lastM = m; emit('mult', { m }); const fev = m >= 5; if(fev !== G.fever){ G.fever = fev; emit('fever', { on: fev }); } }
    emit('flame', { flames: S.flames }); }
  try{ if(DL.trace && DL.trace.markIdle) DL.trace.markIdle(RUN.idleN); }catch(e){}
  RUN.idleN = 0; RUN.idleSnap = null; hud(); pause('idle');
}
function timeout(){
  if(S.id === 'daily'){ if(!RUN.quiet) RUN.idleN++; resolve({ choice: 0, ok: false, rt: 3, outcome: 'timeout' }); idleCheck(false); return; }
  idleMark();
  shadowReveal(); RUN.streak = 0; setMult(); pop('THE SWARM SCATTERED', .5, .3, 'big'); sfx('timeout'); emit('miss', { kind: 'timeout' });
  record({ outcome: 'timeout', choice: 0, ok: false, rt: null }, 0, RUN.score);
  requeue(); G.chosen = 0; G.ok = null; G.phase = 'out'; G.pt = 0; hud();
  idleCheck(true);
}
function caught(){
  idleMark();
  const score0 = RUN.score;
  shadowReveal(); RUN.streak = 0; setMult(); RUN.caught++; G.shake = reduce ? 0 : .5; G.flash = reduce ? .3 : .8; sfx('caught'); emit('miss', { kind: 'caught' });
  if(S.id === 'deep'){
    S.flames--; RUN.flamesLost++; S.mercy = 2; S.gap = .7; emit('flame', { flames: Math.max(0, S.flames) });
    if(S.flames === 1 && RUN.lowAt == null) RUN.lowAt = RUN.forks;
    if(S.flames <= 0){ S.ending = true; pop('THE DARK HAS YOU', .5, .4, 'vio'); } else pop('IT CAUGHT YOU', .5, .4, 'vio');
  } else { RUN.score = Math.max(0, RUN.score - 12); S.gap = .6; pop('IT CAUGHT YOU  -12', .5, .4, 'vio'); requeue(); }
  record({ outcome: 'caught', choice: 0, ok: false, rt: null }, RUN.score - score0, score0);
  G.chosen = 0; G.ok = null; G.phase = 'caught'; G.pt = 0; hud();
  idleCheck(true);
}
function finishRun(completed){
  RUN.completed = completed; G.mode = 'ending'; enableBtns(false); G.pt = 0; $('#timer').style.width = '0';
  if(RUN.mode === 'walk'){ G.phase = 'dusk'; $('#stage-name').textContent = 'DAWN'; if(!RUN.quiet){ music('dawn'); sfx('dawn'); } intensity(0); }
  else { G.phase = 'wind'; intensity(0); }
}
function dragonEarned(r){ return r.mode === 'walk' && !!r.completed && r.coreWrong <= DRG && r.caught === 0 && r.trials.length >= 60; }
function conclude(){
  setCine(false);
  const r = RUN; let fit = null, beast = null;
  if(r.mode === 'walk'){ fit = DL.model.fit(r.trials); if(fit) beast = DL.model.beastOf(fit); }
  const legend = r.practice ? null : dragonEarned(r) ? 'DRAGON' : (r.mode === 'deep' && r.phx) ? 'PHOENIX' : null;
  const sh = r.shadow, shadow = sh ? { who: sh.who, form: sh.form, guide: sh.guide, matched: sh.who === 'guide' && r.mode === 'walk' ? (beast ? beast === sh.guide : null) : null, score: sh.score, beat: r.score > sh.score, fell: sh.fell } : null;
  const cells = r.mode === 'walk' ? DL.model.pack(DL.model.cellsOf(r.trials)) : null;
  const result = { id: r.id, recorded: !!r.recorded, order: r.order, pay: r.pay, reading: null, mode: r.mode, seed: r.seed, practice: r.practice, completed: !!r.completed, score: r.score, forks: r.forks, right: r.right, bestStreak: r.bestStreak, maxMult: r.maxMult,
    flamesLost: r.flamesLost, caught: r.caught, fastRight: r.fastRight, hardRight: r.hardRight, perfectCalm: r.perfectCalm, durationS: Math.round((performance.now() - r.t0) / 100) / 10,
    fit: fit ? { k: +fit.k.toFixed(3), A1: +fit.A1.toFixed(3), A2: +fit.A2.toFixed(3), tR: +fit.tR.toFixed(3) } : null, beast, legend, shadow, prevBest: r.prevBest, grid: r.grid.slice() };
  lastResult = result; G.mode = 'done'; G.phase = 'idle';
  if(r.quiet){ result.full = fit; return; }
  if(!r.practice) DL.save.update(s => { s.runs.push({ id: r.id, ord: r.order || undefined, pay: r.pay || undefined, first: r.firstWalk ? 1 : undefined, cells: cells && cells.length ? cells : undefined, t: Date.now(), mode: r.mode, score: r.score, forks: r.forks, right: r.right, k: fit ? +fit.k.toFixed(2) : null, A1: fit ? +fit.A1.toFixed(3) : null, A2: fit ? +fit.A2.toFixed(3) : null, tR: fit ? +fit.tR.toFixed(3) : null, beast, legend }); s.runs = s.runs.slice(-40); });
  rdKey = null; if(r.mode === 'walk') result.reading = reading();
  if(DL.trace) DL.trace.end({ score: r.score, forks: r.forks, right: r.right, completed: !!r.completed, fit: result.fit, beast, legend, shadow });
  if(r.mode === 'walk') showResults(Object.assign({ score: r.score, beast, legend, guide: shadow && shadow.who === 'guide' ? shadow.guide : null, reading: result.reading }, fit || {}), true);
  DL.emit('run:end', result);
  if(r.mode !== 'walk') music('title');
  hud();
  let shown = false; try{ if(DL.meta && DL.meta.showSummary){ DL.meta.showSummary(result); shown = true; } }catch(e){ try{ console.error('[driftlight] summary', e); }catch(_){} }
  if(!shown) showCard({ kick: r.mode === 'walk' ? 'DAWN' : 'THE END OF THE PATH', title: r.mode === 'walk' ? 'You made it out.' : DL.fmt(r.score) + ' lights', body: [r.mode === 'walk' ? DL.fmt(r.score) + ' lights in the jar. The wood has been watching how you choose.' : 'You walked ' + r.forks + ' forks and turned right at ' + r.right + ' of them.'], btn: 'Go again', go: () => start(r.mode) });
}

/* ---------- hub ---------- */
function hubBiome(){ const h = new Date().getHours(); return h >= 5 && h < 7 ? 'dawn' : h < 16 && h >= 7 ? 'meadow' : h < 20 && h >= 16 ? 'wood' : 'hollow'; }
function hub(){
  endTraceEarly();
  RUN = null; S = null; cur = null; drnd = Math.random; G.paused = false; G.mode = 'hub'; G.phase = 'idle'; G.fade = 0; G.ok = null; G.chosen = 0; G.dawn = 0; G.tx = cx; G.ty = ty0; G.fever = false; G.titleT = 0; G.att = 0; G.fly = null; G.glimpse = null; G.hubFly = 5; G.shFlare = 0; setCine(false);
  hideCard(); enableBtns(false); $('#stage-name').textContent = 'DRIFTLIGHT'; $('#pips').innerHTML = ''; $('#sub').textContent = ''; $('#timer').style.width = '0';
  scene = null; mkScene(hubBiome(), .3); initDots(); hud(); music('title'); intensity(0);
  let shown = false; try{ if(DL.meta && DL.meta.showHub){ DL.meta.showHub(); shown = true; } }catch(e){ try{ console.error('[driftlight] hub', e); }catch(_){} }
  if(!shown) showCard({ kick: 'A WALK THROUGH THE VALLEY', title: 'Driftlight', body: ['The lights know the way. At each fork, turn the way the swarm is drifting. At dawn the wood tells you how you decide.'], btn: 'Start walking', go: () => start('walk') });
}

/* ---------- fx ---------- */
function catchFx(pts){ const n = clamp(3 + Math.round(pts / 5), 4, 14); for(let i = 0; i < n; i++){ const a = rnd() * 6.28, r = rnd() * R * .8; parts.push({ k: 'c', x0: cx + Math.cos(a) * r, y0: sy + Math.sin(a) * r, t: -i * .02, d: .45 + rnd() * .2 }); } }
function splashFx(dir){ const bx = cx + dir * W * .25, by = H * .63; for(let i = 0; i < 12; i++) parts.push({ k: 's', x: bx + (rnd() - .5) * 8, y: by, vx: (rnd() - .5) * 50, vy: -30 - rnd() * 50, t: 0, d: .5 }); }
function pop(text, fx, fy, cls){ if(RUN && RUN.quiet) return; const el = document.createElement('span'); el.className = 'pop' + (cls ? ' ' + cls : ''); el.textContent = text; el.style.left = (fx * 100) + '%'; el.style.top = (fy * 100) + '%'; $('#pops').appendChild(el); setTimeout(() => el.remove(), 1500); $('#live').textContent = text; }

/* ---------- hud ---------- */
function buildPips(){ const p = $('#pips'); p.innerHTML = ''; if(!S || !S.total) return; for(let i = 0; i < S.total; i++) p.appendChild(document.createElement('i')); }
function hud(){
  paintMenu();
  const playing = G.mode === 'play' || G.mode === 'ending' || G.mode === 'card';
  $('#jar').textContent = DL.fmt(RUN ? RUN.score : 0);
  const m = RUN ? mult() : 1, me = $('#mult'); me.textContent = 'x' + m; me.classList.toggle('on', m > 1 && G.mode === 'play'); me.classList.toggle('fever', m >= 5);
  const pips = $('#pips').children;
  if(S && S.id === 'daily'){ for(let i = 0; i < pips.length; i++){ const g = RUN.grid[i]; pips[i].className = g == null ? '' : g ? 'on' : 'bad'; } }
  else if(S) for(let i = 0; i < pips.length; i++) pips[i].classList.toggle('on', i < Math.min(S.idx, S.total));
  const sub = $('#sub');
  if(RUN && playing){ const b = RUN.prevBest; let t = S && S.id === 'deep' ? 'FORK ' + (RUN.forks + (G.phase === 'fb' || G.mode !== 'play' ? 0 : 1)) : ''; if(RUN.practice) t += (t ? '  ' : '') + 'PRACTICE'; else if(b > 0) t += (t ? '  ' : '') + (RUN.score > b ? '<b>NEW BEST</b>' : 'BEST ' + DL.fmt(b));
    const sh = RUN.shadow; if(sh && S && S.id !== 'learn') t += (t ? '  ' : '') + '<span class="sh ' + (RUN.score >= sh.shown ? 'up' : 'dn') + '">' + (icon('shadow', 2) || '') + shadowName(sh) + ' ' + DL.fmt(sh.shown) + (sh.told ? ' FELL' : '') + '</span>';
    sub.innerHTML = t; }
  else sub.textContent = '';
  const r = $('#hud-r'); let s = '';
  if(G.mode === 'play' && S && (S.id === 'calm' || S.id === 'deep')){ const fo = icon('flame', 3), fx = icon('flameOut', 3) || fo; for(let i = 0; i < 3; i++) s += '<span class="flame' + (i < S.flames ? '' : ' out') + '">' + ((i < S.flames ? fo : fx) || '<i style="display:inline-block;width:10px;height:14px;background:#de5a3c"></i>') + '</span>'; }
  if(G.mode === 'play' && S && (S.id === 'chase' || S.id === 'deep')){ const k = Math.round((1 - S.gap) * 10); s += (S.id === 'chase' ? '<span class="lab">HOLLOW</span>' : '') + '<span class="hmeter">'; for(let i = 0; i < 10; i++) s += '<i class="' + (i < k ? 'on' : '') + '"></i>'; s += '</span>'; r.dataset.k = k; }
  r.innerHTML = s;
}
function hudHollow(){ const k = Math.round((1 - S.gap) * 10), r = $('#hud-r'); if(r.dataset.k != k) hud(); }
function enableBtns(on){ $('#btnL').disabled = !on; $('#btnR').disabled = !on; if(on) demoBtn(0); }
function demoBtn(dir){ $('#btnL').classList.toggle('demo', dir < 0); $('#btnR').classList.toggle('demo', dir > 0); }
function flashBtn(dir){ const b = dir < 0 ? $('#btnL') : $('#btnR'); b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 110); }

/* ---------- cards ---------- */
function showCard(o){
  const el = $('#card-in');
  el.innerHTML = (o.kick ? '<p class="kick">' + DL.esc(o.kick) + '</p>' : '') + '<h2>' + DL.esc(o.title) + '</h2>' + o.body.map(b => '<p>' + DL.esc(b) + '</p>').join('') + '<button class="btn primary" id="card-go" type="button">' + DL.esc(o.btn) + '</button>';
  cardGo = o.go; $('#card').hidden = false;
  $('#card-go').addEventListener('click', () => { unlockAudio(); sfx('ui'); const g = cardGo; cardGo = null; if(g) g(); });
  try{ $('#card-go').focus({ preventScroll: true }); }catch(e){}
}
function hideCard(){ $('#card').hidden = true; cardGo = null; }

/* ---------- loop ---------- */
let last = 0;
let hzN = 0, hzSum = 0;
function frame(ms){ const now = ms / 1000; const raw = now - last || .016; const dt = Math.min(.05, raw); last = now; G.rawDt = raw; if(raw > .002 && raw < .1 && hzN < 600){ hzN++; hzSum += raw; } update(dt, ms);
  /* Mission and rank banners stay up for 2.6 s and sit just under the score bar, over the top of the hollow. They are hidden for as long as a swarm is showing, so nothing covers it. */
  const stimOn = G.mode === 'play' && G.phase === 'stim' && !G.paused; if(stimOn !== G.stimCls){ G.stimCls = stimOn; $('#screen').classList.toggle('stim', stimOn); }
  draw(now); requestAnimationFrame(frame); }
function update(dt, ms){
  if(G.shake > 0) G.shake = Math.max(0, G.shake - dt);
  if(G.flash > 0) G.flash = Math.max(0, G.flash - dt);
  for(const p of parts){ p.t += dt; if(p.k === 's'){ p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 220 * dt; } else if(p.k === 'i' || p.k === 'd'){ p.x += p.vx * dt; p.y += p.vy * dt; } }
  if(parts.length) parts = parts.filter(p => p.t < p.d);
  let c = 0, dir = 1, live = false;
  if(G.fly){ G.fly.t += dt; if(G.fly.t > (G.fly.s || FLY_S)) G.fly = null; }
  if(G.glimpse){ G.glimpse.t += dt; if(G.glimpse.t > GLIMPSE_S) G.glimpse = null; }
  if(G.mode === 'intro'){ stepIntro(dt); return; }
  if(G.shFlare > 0) G.shFlare = Math.max(0, G.shFlare - dt * 1.5);
  if(G.mode === 'hub' || G.mode === 'boot'){
    /* The title plays itself: the swarm drifts, the walker takes the lit path, the scene resets the other way. */
    G.titleT += dt; const t = G.titleT; c = .6; dir = G.titleDir; live = true;
    if(reduce){ if(t > 3.2){ G.titleT = 0; G.titleDir *= -1; } }
    else if(t < 2.2){ G.tx = cx; G.ty = ty0; G.chosen = 0; G.ok = null; G.fade = Math.max(0, .45 - t * 1.5); if(G.att !== 1){ G.att = 1; demoBtn(0); DL.emit('attract', { step: 'watch', dir: G.titleDir }); } }
    else if(t < 3.5){ const u = (t - 2.2) / 1.3; G.chosen = G.titleDir; G.ok = true; G.walk += dt * 10; c = 1; if(G.att !== 2){ G.att = 2; demoBtn(G.titleDir); DL.emit('attract', { step: 'go', dir: G.titleDir }); }
      if(u < .4){ G.tx = cx; G.ty = lerp(ty0, forkY + 4, u / .4); } else { const v = (u - .4) / .6 * .55; G.tx = lerp(cx, cx + G.titleDir * W * .46, v); G.ty = lerp(forkY + 4, H * .52 + 6, v); } }
    else if(t < 3.8){ G.fade = (t - 3.5) / .3 * .45; c = 1; }
    else { G.titleT = 0; G.titleDir *= -1; G.chosen = 0; G.ok = null; G.tx = cx; G.ty = ty0; G.att = 0; demoBtn(0); initDots(); }
    if(!reduce && !G.fly){ G.hubFly -= dt; if(G.hubFly <= 0){ G.hubFly = 19; G.fly = { id: 'DRAGON', t: 0, a: .7 }; } }
  }
  else if(G.phase === 'stim'){ c = cur.c; dir = cur.dir; live = true; }
  else if(cur && (G.phase === 'fb' || G.phase === 'caught')){ c = 1; dir = cur.dir; live = true; }
  if(live){ stepAcc += dt; while(stepAcc >= STEP){ stepAcc -= STEP; const e = stepDots(c, dir); if(G.phase === 'stim' && evBuf.length < 200) evBuf.push(e); } }
  if(G.mode === 'hub' || G.mode === 'boot' || G.mode === 'done' || G.mode === 'card' || G.paused) return;
  G.pt += dt;
  switch(G.phase){
    case 'in': G.fade = Math.max(0, 1 - G.pt / .16); if(G.pt >= .16){ G.phase = 'pre'; G.pt = 0; } break;
    case 'pre': if(G.pt >= cur.pre){ G.phase = 'stim'; G.pt = 0; G.onset = ms; G.frames = 0; G.fmax = 0; evBuf = [];
      cur.sseed = (rnd() * 4294967296) >>> 0; drnd = DL.rng(cur.sseed); initDots();
      cur.t0 = (ms - RUN.t0) / 1000; cur.gapOn = S.gap; cur.streak0 = RUN.streak; cur.flames0 = S.flames;
      cur.avail = S.id === 'chase' ? S.gap / HRATE : S.id === 'deep' ? S.gap / deepRate() : S.id === 'daily' ? 3 : 6;
      cur.sh0 = RUN.shadow ? RUN.shadow.shown : null; shadowAnswer(); } break;
    case 'stim': {
      G.frames++; G.fmax = Math.max(G.fmax || 0, (G.rawDt || dt) * 1000);
      if(cur.sh && !cur.shCued && cur.shRt != null && G.pt >= cur.shRt){ cur.shCued = true; G.shFlare = 1; if(!RUN.quiet) sfx('cue'); }
      if(S.id === 'chase' || S.id === 'deep'){
        const rate = S.id === 'deep' ? deepRate() : HRATE;
        S.gap -= rate * dt; hudHollow();
        const th = 1 - S.gap; intensity(Math.max((mult() - 1) / 4 * .6, th));
        if(th > .7){ G.threatT -= dt; if(G.threatT <= 0){ G.threatT = .5; if(!RUN.quiet) sfx('threat'); } }
        if(S.gap <= 0){ caught(); break; }
      } else {
        const lim = S.id === 'daily' ? 3 : 6;
        if(S.id === 'daily'){ const f = clamp(1 - G.pt / lim, 0, 1), tm = $('#timer'); tm.style.width = (f * 100) + '%'; tm.classList.toggle('low', f < .34); }
        else intensity((mult() - 1) / 4 * .7);
        if(G.pt > lim) timeout();
      }
    } break;
    case 'fb': { const d = ST[S.id].fb, u = clamp(G.pt / (d - .04), 0, 1); G.walk += dt * 10; if(S.id === 'daily') $('#timer').style.width = '0';
      const side = G.chosen || 0;
      if(u < .4 || !side){ G.tx = cx; G.ty = lerp(ty0, forkY + 4, Math.min(1, u / .4)); } else { const v = (u - .4) / .6 * .55; G.tx = lerp(cx, cx + side * W * .46, v); G.ty = lerp(forkY + 4, H * .52 + 6, v); }
      if(G.pt >= d){ if(S.ending){ finishRun(false); } else { G.phase = 'out'; G.pt = 0; } } } break;
    case 'caught': if(G.pt >= .8){ if(S.ending) finishRun(false); else { G.phase = 'out'; G.pt = 0; } } break;
    case 'out': G.fade = Math.min(1, G.pt / .16); if(G.pt >= .16) nextTrial(false); break;
    case 'dusk': G.fade = Math.min(1, G.pt / .35); if(G.pt >= .35){ scene = null; mkScene('dawn', 0); G.tx = cx; G.ty = ty0; G.ok = null; G.chosen = 0; S = null; cur = null; G.phase = 'dawn'; G.pt = 0; hud(); setCine(true);
      if(!RUN.practice && dragonEarned(RUN)){ G.fly = { id: 'DRAGON', t: 0, a: 1 }; pop('A DRAGON OVER THE VALLEY', .5, .3, 'best'); if(!RUN.quiet) sfx('newBest'); } } break;
    case 'dawn': G.fade = Math.max(0, 1 - G.pt / .5); G.dawn = clamp(G.pt / 1.8, 0, 1); if(G.pt >= (G.fly ? FLY_S : 2.1)){ conclude(); } break;
    case 'wind': G.fade = Math.min(.55, G.pt / .6 * .55); if(G.pt >= .7){ conclude(); } break;
  }
}
function draw(now){
  ctx.save();
  if(G.shake > 0) ctx.translate(Math.round((rnd() - .5) * 4), Math.round((rnd() - .5) * 4));
  const hubby = G.mode === 'hub' || G.mode === 'boot';
  const fx = { chosen: G.chosen || 0, ok: (G.phase === 'fb' || hubby) ? G.ok : null, threat: threat(), fever: G.fever && G.mode === 'play' ? 1 : 0, dawn: G.dawn || 0 };
  let drawn = false;
  if(DL.art && scene){ try{ DL.art.drawBack(ctx, scene, now, fx); drawn = true; }catch(e){ drawn = false; } }
  if(!drawn) fallbackBack(fx);
  if(G.fly && DL.art && DL.art.drawLegend){ try{ const u = G.fly.t / (G.fly.s || FLY_S), d = G.fly.id === 'PHOENIX' ? -1 : 1; DL.art.drawLegend(ctx, G.fly.id, Math.round(d > 0 ? lerp(-36, W + 36, u) : lerp(W + 36, -36, u)), Math.round(Math.max(10, Math.min(H * .13, sy - R - 19)) + Math.sin(G.fly.t * 2.4) * 2), now, { flip: d < 0, alpha: G.fly.a }); }catch(e){} }
  if(G.glimpse && DL.art && DL.art.drawLegend){ try{ const u = G.glimpse.t / GLIMPSE_S; DL.art.drawLegend(ctx, 'DRAGON', Math.round(lerp(-36, W + 36, u)), Math.round(sy + R + (forkY - sy - R) * .5), now, { alpha: .8 * Math.sin(u * Math.PI) }); }catch(e){} }
  const showSwarm = G.mode === 'hub' || G.mode === 'boot' || G.phase === 'stim' || (cur && (G.phase === 'fb' || G.phase === 'caught'));
  if(showSwarm) drawDots(now);
  else if(G.phase === 'pre' || G.phase === 'in'){ ctx.fillStyle = 'rgba(255,216,107,.55)'; const b = (now * 3 | 0) % 2; ctx.fillRect(cx - 1 + b, sy, 1, 1); ctx.fillRect(cx + 2 - b, sy + 2, 1, 1); }
  const moving = G.phase === 'fb' || (hubby && G.ok === true) || (G.mode === 'intro' && G.imove);
  let eq = null; try{ eq = DL.meta && DL.meta.equipped ? DL.meta.equipped() : null; }catch(e){}
  const glow = S && S.id === 'calm' ? .4 + .6 * S.flames / 3 : S && S.id === 'deep' ? .4 + .6 * S.flames / 3 : 1;
  const sh = RUN && RUN.shadow;
  if(sh && !sh.told && S && S.id !== 'learn' && G.mode === 'play' && DL.art && scene){
    const fy = forkY + 6, up = cur && cur.shCued; let gx = cx - 14, gy = ty0, walking = moving, flipS = false;
    if(up && G.phase === 'stim'){ const u = clamp((G.pt - cur.shRt) / .3, 0, 1); gy = lerp(ty0, fy, u); walking = u < 1; }
    else if(G.phase === 'fb' && cur){ const side = cur.sh ? sh.dir : (G.chosen || 0), u = clamp(G.pt / (ST[S.id].fb - .04), 0, 1), y0 = up ? fy : ty0;
      gy = y0; flipS = side < 0;
      if(side){ if(u < .4) gy = lerp(y0, forkY + 4, u / .4); else { const v = (u - .4) / .6 * .55; gx = lerp(cx, cx + side * W * .46, v) - 14; gy = lerp(forkY + 4, H * .52 + 6, v) + 2; } } }
    else if(up) gy = fy;
    const col = DL.TIERS[DL.tierOf(sh.form)].color, fr = walking ? (((G.walk | 0) + 1) % 2) : 0, fl = G.shFlare || 0;
    try{
      if(DL.art.drawSpirit) DL.art.drawSpirit(ctx, sh.form, Math.round(gx), Math.round(gy), now, { color: col, flare: fl, moving: walking, frame: fr, flip: flipS });
      else { ctx.globalAlpha = .28 + .5 * fl; disc(gx, gy - 7, 9 + fl * 4, col); ctx.globalAlpha = DL.art.drawLegend ? 1 : .45; DL.art.drawWalker(ctx, Math.round(gx), Math.round(gy), fr, { moving: walking, ghost: true, glow: 0 }); ctx.globalAlpha = 1; }
    }catch(e){ ctx.globalAlpha = 1; }
  }
  let wdrawn = false;
  if(DL.art && scene){ try{ DL.art.drawWalker(ctx, Math.round(G.tx), Math.round(G.ty), moving ? ((G.walk | 0) % 2) : 0, { moving, cloak: eq && eq.cloak, lantern: eq && eq.lantern, glow }); wdrawn = true; }catch(e){} }
  if(!wdrawn){ px(G.tx - 3, G.ty - 12, 6, 12, '#de5a3c'); px(G.tx - 2, G.ty - 16, 4, 4, '#f2d2a8'); px(G.tx + 4, G.ty - 8, 2, 2, '#fff3b8'); }
  if(G.mode === 'intro' && G.ibang && G.it < 1.95){ const bx = Math.round(G.tx), by = Math.round(G.ty) - 30; px(bx - 2, by - 1, 4, 8, '#3a2a1e'); px(bx - 2, by + 7, 4, 4, '#3a2a1e'); px(bx - 1, by, 2, 6, '#ffd86b'); px(bx - 1, by + 8, 2, 2, '#ffd86b'); }
  if(drawn){ try{ DL.art.drawFront(ctx, scene, now, fx); }catch(e){} } else fallbackFront(fx);
  for(const p of parts){ if(p.t < 0) continue;
    if(p.k === 'c'){ const u = p.t / p.d, e = u * u; const x = lerp(p.x0, 8, e), y = lerp(p.y0, 4, e) - Math.sin(u * 3.14) * 10; ctx.fillStyle = '#fff3b8'; ctx.fillRect(x | 0, y | 0, 1, 1); ctx.fillStyle = 'rgba(255,200,90,.5)'; ctx.fillRect((x | 0) - 1, y | 0, 3, 1); }
    else if(p.k === 'i'){ ctx.fillStyle = p.t < .25 ? '#fff3b8' : '#ffd86b'; ctx.fillRect(p.x | 0, p.y | 0, p.t < .3 ? 2 : 1, p.t < .3 ? 2 : 1); }
    else if(p.k === 'd'){ ctx.fillStyle = 'rgba(243,220,160,' + (.7 * (1 - p.t / p.d)).toFixed(2) + ')'; ctx.fillRect(p.x | 0, p.y | 0, 2, 1); }
    else { ctx.fillStyle = p.t < .25 ? '#bfe6f2' : '#74c4e6'; ctx.fillRect(p.x | 0, p.y | 0, 2, 2); } }
  if(G.flash > 0){ ctx.globalAlpha = .35 * Math.min(1, G.flash / .8); px(0, 0, W, H, '#8f6ad8'); ctx.globalAlpha = 1; }
  if(G.fade > 0){ ctx.globalAlpha = G.fade; px(-4, -4, W + 8, H + 8, '#10231f'); ctx.globalAlpha = 1; }
  ctx.restore();
}

/* ---------- the reading (after a walk) ---------- */
let lastRes = null, engineRun = 0;
const pct = v => Math.round(v * 100) + '%';
function creatureArt(id, scale){ try{ if(DL.art && DL.art.creatureSVG) return DL.art.creatureSVG(id, scale) || ''; }catch(e){} return ''; }
function showResults(res, fresh){
  lastRes = res; const sec = $('#results'); sec.hidden = false;
  $('#r-head').textContent = 'You walked out with ' + DL.fmt(res.score) + ' lights.';
  if(!res.beast){
    $('#r-tier').innerHTML = ''; $('#r-legend').hidden = true;
    $('#r-art').innerHTML = icon('jar', 12); $('#r-name').textContent = 'UNREAD'; $('#r-line').textContent = 'The walk was too short to read you. Walk again and answer more forks.'; $('#r-score').textContent = ''; $('#r-stats').innerHTML = '';
    $('#r-read').innerHTML = '<p>The model needs answers at several swarm strengths in both woods before it can say anything.</p>'; $('#engine').parentNode.hidden = true; $('#ch-acc').innerHTML = ''; $('#ch-rt').innerHTML = ''; return;
  }
  $('#engine').parentNode.hidden = false;
  const B = DL.CREATURES[res.beast], T = DL.TIERS[DL.tierOf(res.beast)], lg = $('#r-legend');
  $('#r-tier').innerHTML = '<span class="tier-chip" style="background:' + T.color + ';color:' + T.ink + '">' + T.name.toUpperCase() + '</span>';
  if(res.legend && DL.CREATURES[res.legend]){ const L = DL.CREATURES[res.legend]; lg.hidden = false; const la = creatureArt(res.legend, 7); lg.innerHTML = (la ? '<div class="lg-art">' + la + '</div>' : '') + '<div><p class="lg-kick">LEGENDARY</p><p class="lg-name">' + DL.esc(L.name) + '</p><p class="lg-line">' + DL.esc(L.line) + '</p></div>'; }
  else { lg.hidden = true; lg.innerHTML = ''; }
  $('#r-art').innerHTML = creatureArt(res.beast, 9); $('#r-name').textContent = B.name.toUpperCase(); $('#r-line').textContent = B.line; $('#r-score').textContent = DL.fmt(res.score) + ' LIGHTS';
  const walks = DL.save.get().runs.filter(r => r.mode === 'walk' && r.beast);
  const prev = walks.length > (fresh ? 1 : 0) ? walks[walks.length - (fresh ? 2 : 1)] : null;
  const w = (v, lo, hi) => clamp((v - lo) / (hi - lo), .04, 1) * 100;
  $('#r-stats').innerHTML =
    '<div class="stat"><div class="h"><span>SIGHT</span><b>' + res.k.toFixed(1) + '</b></div><div class="bar"><i style="width:' + w(res.k, 0, 30) + '%"></i></div><p>How fast evidence builds for you. Higher means you need fewer lights agreeing before you can tell.</p></div>' +
    '<div class="stat"><div class="h"><span>PATIENCE</span><b>' + res.A1.toFixed(2) + ' &rarr; ' + res.A2.toFixed(2) + '</b></div><div class="bar"><i style="width:' + w(res.A1, .2, 1.6) + '%"></i></div><div class="bar v"><i style="width:' + w(res.A2, .2, 1.6) + '%"></i></div><p>How much evidence you ask for before you commit. Gold is the quiet wood, violet is the chase.</p></div>' +
    '<div class="stat"><div class="h"><span>REFLEX</span><b>' + Math.round(res.tR * 1000) + ' ms</b></div><div class="bar"><i style="width:' + w(.75 - res.tR, 0, .6) + '%"></i></div><p>The part of every answer that is seeing and pressing. A longer bar is a quicker reflex.</p></div>';
  const read = [];
  read.push(res.c80a < 1 ? 'In the quiet wood you needed about <strong>' + pct(res.c80a) + '</strong> of the swarm agreeing to be right four times in five.' : 'Even a strong swarm was hard to read this time.');
  const d = Math.round((res.calm.med - res.chase.med) * 1000), flex = 1 - res.A2 / res.A1, same = pct(res.calm.acc) === pct(res.chase.acc);
  if(flex >= .1) read.push('When the Hollow woke you lowered your bar by <strong>' + pct(flex) + '</strong>. Your typical answer came ' + Math.abs(d) + ' ms ' + (d >= 0 ? 'faster' : 'slower') + ', and you ' + (same ? 'stayed at ' + pct(res.calm.acc) + ' right' : 'went from ' + pct(res.calm.acc) + ' right to ' + pct(res.chase.acc)) + '.');
  else if(flex <= -.1) read.push('Chased, you raised your bar by <strong>' + pct(-flex) + '</strong> instead of lowering it. Most people speed up and get sloppier. You got more careful: ' + pct(res.calm.acc) + ' right in the quiet wood, ' + pct(res.chase.acc) + ' in the chase.');
  else read.push('The Hollow barely changed you. Your bar stayed where it was: ' + pct(res.calm.acc) + ' right in the quiet wood, ' + pct(res.chase.acc) + ' in the chase.');
  read.push('About <strong>' + Math.round(res.tR * 1000) + ' ms</strong> of each answer was seeing and pressing. The rest was deciding.');
  if(res.guide && DL.CREATURES[res.guide]){
    const gn = DL.CREATURES[res.guide].name.toLowerCase(), gi = DL.CREATURE_ORDER.indexOf(res.guide), bi = DL.CREATURE_ORDER.indexOf(res.beast);
    if(res.guide === res.beast) read.push('You walked with ' + gn + ', and the wood read you as <strong>' + gn + '</strong>. You kept its tempo.');
    else if(gi >= 0 && bi >= 0){ const tips = [], gr = gi / 3 | 0, br = bi / 3 | 0, gc = gi % 3, bc = bi % 3;
      if(gr < br) tips.push('look longer before you turn in the quiet wood'); else if(gr > br) tips.push('turn sooner in the quiet wood');
      if(gc < bc) tips.push('let the chase hurry you more than it did'); else if(gc > bc) tips.push(gc === 2 ? 'slow down when the Hollow wakes, more than feels safe' : 'hold your quiet-wood pace when the Hollow wakes');
      read.push('You walked with ' + gn + ', but the wood read you as ' + B.name.toLowerCase() + '. To walk like ' + gn + ', ' + tips.join(', and ') + '.'); }
  }
  const rd = res.reading;
  if(rd && DL.CREATURES[rd.beast]){
    const rn = DL.CREATURES[rd.beast].name.toLowerCase(), nums = ' (sight ' + rd.fit.k.toFixed(1) + ', patience ' + rd.fit.A1.toFixed(2) + ' calm and ' + rd.fit.A2.toFixed(2) + ' chased)';
    if(rd.walks <= 1) read.push('One walk is a first sketch: sixty forks pin these numbers only loosely. The wood pools your last five walks, and its reading of you steadies there. This was walk 1 of 5.');
    else if(!rd.firm) read.push('Pooling your last ' + rd.walks + ' walks, the wood reads you as <strong>' + rn + '</strong>' + nums + '. That is ' + rd.walks + ' of 5, so it is still taking shape.');
    else read.push('Pooling your last five walks, the wood reads you as <strong>' + rn + '</strong>' + nums + '. Five walks is as steady as this reading gets: on simulated walkers it names the right creature about 7 times in 10. This is the reading your shadow walks with.');
  }
  if(prev && prev.beast && DL.CREATURES[prev.beast]) read.push('Last time the wood read you as ' + DL.CREATURES[prev.beast].name.toLowerCase() + ', with patience ' + (+prev.A1).toFixed(2) + ' and sight ' + (+prev.k).toFixed(1) + '.');
  $('#r-read').innerHTML = read.map(s => '<p>' + s + '</p>').join('');
  $('#sharebox').hidden = true; $('#copy').textContent = 'Copy my result';
  startEngine(res); chart($('#ch-acc'), 'acc', res); chart($('#ch-rt'), 'rt', res);
}
function shareText(r){ return r.beast ? (r.legend && DL.CREATURES[r.legend] ? 'I met ' + DL.CREATURES[r.legend].name.toLowerCase() + ' in Driftlight. ' : '') + 'Driftlight read me as ' + DL.CREATURES[r.beast].name.toLowerCase() + ' (' + DL.TIERS[DL.tierOf(r.beast)].name.toLowerCase() + '). Sight ' + r.k.toFixed(1) + ', patience ' + r.A1.toFixed(2) + ' calm and ' + r.A2.toFixed(2) + ' chased, reflex ' + Math.round(r.tR * 1000) + ' ms, ' + DL.fmt(r.score) + ' lights.' : 'I walked Driftlight and came out with ' + DL.fmt(r.score) + ' lights.'; }
$('#copy').addEventListener('click', e => { if(!lastRes) return; const t = shareText(lastRes), b = e.currentTarget, box = $('#sharebox'); const fall = () => { box.hidden = false; box.value = t; box.focus(); box.select(); b.textContent = 'Select and copy below'; };
  try{ navigator.clipboard.writeText(t).then(() => { b.textContent = 'Copied'; }, fall); }catch(err){ fall(); } });
$('#again').addEventListener('click', () => { unlockAudio(); engineRun++; $('#screen').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }); start('walk'); });

const NIGHT = '#16263a', GOLD = '#f2b134', VIO = '#b79cf0';
function startEngine(res){
  const run = ++engineRun, c = $('#engine'), x = c.getContext('2d'), EW = 300, EH = 120, mid = EH / 2, sc = 46 / Math.max(res.A1, res.A2), C = .2;
  c.width = EW; c.height = EH; x.fillStyle = NIGHT; x.fillRect(0, 0, EW, EH);
  const lanes = [{ A: res.A1, x0: 8, w: 136, col: GOLD, el: $('#eng-a'), ok: 0, no: 0, p: null, wait: 0 }, { A: res.A2, x0: 156, w: 136, col: VIO, el: $('#eng-b'), ok: 0, no: 0, p: null, wait: 10 }];
  const bars = () => { for(const L of lanes){ const b = Math.round(L.A * sc); x.fillStyle = L.col; for(let i = L.x0; i < L.x0 + L.w; i += 4){ x.fillRect(i, mid - b, 2, 1); x.fillRect(i, mid + b, 2, 1); } x.fillStyle = '#2f4a66'; for(let i = L.x0; i < L.x0 + L.w; i += 6) x.fillRect(i, mid, 1, 1); } };
  const label = L => { L.el.textContent = L.ok + ' right, ' + L.no + ' wrong'; };
  const stepLane = L => { if(!L.p){ if(--L.wait <= 0) L.p = { t: 0, e: 0 }; return; }
    for(let s = 0; s < 2; s++){ const dt = 1 / 120; L.p.e += res.k * C * dt + Math.sqrt(dt) * DL.gauss(); L.p.t += dt; const X = L.x0 + L.p.t * 52, Y = mid - L.p.e * sc; x.fillStyle = '#fff3b8'; x.fillRect(X | 0, clamp(Y, 1, EH - 2) | 0, 1, 1);
      if(Math.abs(L.p.e) >= L.A || X > L.x0 + L.w - 2){ if(Math.abs(L.p.e) >= L.A){ const up = L.p.e > 0, b = Math.round(L.A * sc); up ? L.ok++ : L.no++; x.fillStyle = up ? '#fff6c9' : '#ff9a85'; x.fillRect((X | 0) - 2, up ? mid - b - 2 : mid + b, 5, 3); label(L); } L.p = null; L.wait = 14; return; } } };
  lanes.forEach(label);
  if(reduce){ for(const L of lanes){ for(let i = 0; i < 10; i++){ L.p = { t: 0, e: 0 }; let g = 0; while(L.p && g++ < 2000) stepLane(L); L.wait = 0; } } bars(); return; }
  (function tick(){ if(run !== engineRun) return; x.fillStyle = 'rgba(22,38,58,.08)'; x.fillRect(0, 0, EW, EH); lanes.forEach(stepLane); bars(); requestAnimationFrame(tick); })();
}
function chart(el, kind, res){
  const X = c => 50 + Math.log2(c / .05) * 58, y0 = 150, yh = 128; let Y, ticks, fmt;
  if(kind === 'acc'){ Y = v => y0 - (v - .4) / .6 * yh; ticks = [.5, .75, 1]; fmt = v => Math.round(v * 100) + '%'; }
  else { const mx = Math.max(1, Math.max.apply(null, res.cells.map(q => q.mrt))) * 1.15; Y = v => y0 - v / mx * yh; ticks = [0, mx / 2, mx]; fmt = v => v.toFixed(1) + ' s'; }
  let s = '<svg viewBox="0 0 310 190" shape-rendering="crispEdges" role="img" aria-label="' + (kind === 'acc' ? 'Share of right turns' : 'Time to choose') + ' by swarm strength">';
  for(const t of ticks){ s += '<rect x="44" y="' + (Y(t) | 0) + '" width="256" height="1" fill="#2f4a66"/><text x="38" y="' + ((Y(t) | 0) + 4) + '" text-anchor="end" font-family="Jersey 20,monospace" font-size="13" fill="#9db4c4">' + fmt(t) + '</text>'; }
  for(const c of DL.model.COHS) s += '<text x="' + X(c) + '" y="168" text-anchor="middle" font-family="Jersey 20,monospace" font-size="13" fill="#9db4c4">' + Math.round(c * 100) + '%</text>';
  s += '<text x="172" y="184" text-anchor="middle" font-family="Jersey 20,monospace" font-size="12" fill="#7f97a8">SHARE OF THE SWARM AGREEING</text>';
  [[GOLD, res.A1, 0], [VIO, res.A2, 1]].forEach(([col, A, si]) => {
    let pts = ''; for(let i = 0; i <= 40; i++){ const c = .04 * Math.pow(1 / .04, i / 40), m = DL.model.predict(res.k, A, res.tR, c); pts += X(c).toFixed(1) + ',' + Y(kind === 'acc' ? m.P : m.T).toFixed(1) + ' '; }
    s += '<polyline points="' + pts + '" fill="none" stroke="' + col + '" stroke-width="2" shape-rendering="auto" opacity=".8"/>';
    for(const q of res.cells.filter(q => q.s === si)){ const v = kind === 'acc' ? q.r / q.n : q.mrt; s += '<rect x="' + ((X(q.c) - 4 + (si ? 3 : -3)) | 0) + '" y="' + ((clamp(Y(v), 8, y0) - 4) | 0) + '" width="8" height="8" fill="' + col + '" stroke="' + NIGHT + '" stroke-width="1"/>'; }
  });
  el.innerHTML = s + '</svg>';
}

/* ---------- input ---------- */
let audioReady = false;
function unlockAudio(){ try{ if(!DL.audio) return; DL.audio.unlock(); if(audioReady) return; audioReady = true; const st = DL.save.get().settings; DL.audio.volume({ music: st.music, sfx: st.sfx }); DL.audio.mute(!!st.muted); }catch(e){} }
addEventListener('pointerdown', unlockAudio, { passive: true });
addEventListener('keydown', e => {
  if(e.repeat || e.metaKey || e.ctrlKey || e.altKey) return; unlockAudio(); const k = e.key;
  if(G.mode === 'play'){ if(k === 'ArrowLeft' || k === 'a' || k === 'A'){ e.preventDefault(); choose(-1, e.timeStamp, 'key'); } else if(k === 'ArrowRight' || k === 'd' || k === 'D'){ e.preventDefault(); choose(1, e.timeStamp, 'key'); } else if(k === ' ') e.preventDefault(); }
  else if((k === 'Enter' || k === ' ') && !$('#card').hidden && (document.activeElement === document.body || document.activeElement === $('#card-go'))){ e.preventDefault(); const b = $('#card-go'); if(b) b.click(); }
});
addEventListener('keydown', e => { if(!e.repeat) skipIntro(); });
$('#screen').addEventListener('pointerdown', skipIntro);
const ptype = e => e.pointerType === 'touch' ? 'touch' : e.pointerType === 'pen' ? 'pen' : 'mouse';
$('#btnL').addEventListener('pointerdown', e => { e.preventDefault(); choose(-1, e.timeStamp, ptype(e)); });
$('#btnR').addEventListener('pointerdown', e => { e.preventDefault(); choose(1, e.timeStamp, ptype(e)); });
$('#btnL').addEventListener('click', e => { if(e.detail === 0) choose(-1, 0, 'key'); });
$('#btnR').addEventListener('click', e => { if(e.detail === 0) choose(1, 0, 'key'); });
cv.addEventListener('pointerdown', e => { if(G.mode !== 'play') return; const r = cv.getBoundingClientRect(); choose(e.clientX < r.left + r.width / 2 ? -1 : 1, e.timeStamp, ptype(e)); });
let rz = 0; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(layout, 120); });
document.addEventListener('visibilitychange', () => { if(document.hidden && G.mode === 'play' && RUN && !RUN.quiet && !G.paused) pause('away'); });

/* Pausing: the Pause button, Escape or P. The game also pauses itself when the tab is hidden or the player stops
   answering. From the card the player carries on (the current fork starts again with a fresh swarm) or stops and
   discards the walk: nothing is counted and nothing is recorded. */
const menuBtn = $('#menu');
function paintMenu(){ menuBtn.hidden = !(RUN && !RUN.quiet && G.mode === 'play'); }
function pause(reason){
  if(!RUN || RUN.quiet || G.paused || G.mode !== 'play') return;
  reason = reason === 'idle' || reason === 'away' ? reason : 'user';
  G.paused = true; enableBtns(false); $('#timer').style.width = '0'; intensity(0);
  const head = reason === 'idle' ? 'Still there?' : reason === 'away' ? 'You stepped away.' : 'Take your time.';
  const body = reason === 'idle' ? 'You stopped answering, so the walk stopped too. The forks that went by without you were not counted, and what they cost you has been given back.' : 'The walk waits for you. When you carry on, this fork starts again with a fresh swarm.';
  const el = $('#card-in');
  el.innerHTML = '<p class="kick">PAUSED</p><h2>' + head + '</h2><p>' + body + '</p><p>Stop and discard throws this walk away: no lights are counted and it is not added to your data.</p><div style="display:flex;gap:14px;flex-wrap:wrap"><button class="btn primary" id="card-go" type="button">Keep walking</button><button class="btn" id="card-leave" type="button">Stop and discard</button></div>';
  $('#card').hidden = false;
  cardGo = () => { $('#card').hidden = true; G.paused = false; enableBtns(true); if(G.phase === 'stim'){ G.phase = 'pre'; G.pt = 0; cur.pre = .6; cur.restarts++; } DL.emit('resume', {}); };
  $('#card-go').addEventListener('click', () => { const g = cardGo; cardGo = null; if(g) g(); });
  $('#card-leave').addEventListener('click', () => { const mode = RUN.mode; G.paused = false; cardGo = null; try{ if(DL.trace) DL.trace.drop(); }catch(e){} DL.emit('run:abort', { mode, discarded: true }); hub(); });
  try{ $('#card-go').focus({ preventScroll: true }); }catch(e){}
  DL.emit('pause', { reason });
}
menuBtn.addEventListener('click', () => pause('user'));
addEventListener('keydown', e => {
  if(G.mode !== 'play' || !RUN || RUN.quiet || e.repeat) return;
  if(e.key !== 'Escape' && e.key !== 'p' && e.key !== 'P') return;
  e.preventDefault();
  if(G.paused){ const g = cardGo; cardGo = null; if(g) g(); } else pause('user');
});

const muteBtn = $('#mute');
function paintMute(){ const m = !!DL.save.get().settings.muted; muteBtn.innerHTML = (icon(m ? 'noteOff' : 'note', 2) || '') + '<span>' + (m ? 'SOUND OFF' : 'SOUND ON') + '</span>'; muteBtn.setAttribute('aria-pressed', m ? 'true' : 'false'); }
muteBtn.addEventListener('click', () => { const s = DL.save.update(v => { v.settings.muted = !v.settings.muted; }); unlockAudio(); try{ if(DL.audio) DL.audio.mute(!!s.settings.muted); }catch(e){} paintMute(); });

/* ---------- test hooks: a simulated walker with known numbers ---------- */
function autoplay(mode, p, opts){
  p = Object.assign({ k: 12, A1: 1, A2: .6, tR: .33 }, p || {}); opts = opts || {};
  start(mode || 'walk', { quiet: opts.quiet !== false, teach: !!opts.teach, shadow: opts.shadow, order: opts.order, pay: opts.pay });
  let ms = performance.now(), plan = null, guard = 0;
  while(G.mode !== 'done' && guard++ < 900000){
    if(cardGo){ const g = cardGo; cardGo = null; g(); continue; }
    ms += 16.7; update(.0167, ms);
    if(G.mode === 'play' && G.phase === 'stim'){
      if(!plan){ const A = (S.id === 'chase' || S.id === 'deep') ? p.A2 : S.id === 'daily' ? (p.A1 + p.A2) / 2 : p.A1; const r = DL.model.simOne(p.k, A, p.tR, cur.c); plan = { rt: r.rt * 1000, dir: r.ok ? cur.dir : -cur.dir }; }
      if(ms - G.onset >= plan.rt){ choose(plan.dir, ms, 'sim'); plan = null; if(opts.stopAt && opts.stopAt(G, S, RUN)){ for(let i = 0; i < (opts.frames || 8); i++){ ms += 16.7; update(.0167, ms); } draw(ms / 1000); return { stopped: true, score: RUN.score, forks: RUN.forks }; } }
    } else plan = null;
  }
  draw(ms / 1000); return lastResult;
}
function calibrate(mode, p, n){ const sc = [], fk = []; for(let i = 0; i < (n || 15); i++){ const r = autoplay(mode, p); sc.push(r.score); fk.push(r.forks); } hub(); sc.sort((a, b) => a - b); fk.sort((a, b) => a - b); return { med: sc[sc.length >> 1], lo: sc[0], hi: sc[sc.length - 1], forks: fk[fk.length >> 1] }; }

DL.game = { start, hub, intro: playIntro, autoplay, calibrate, shadowInfo, setShadow, setShadowForm, pause, reading, nextWalk, excludeRun, deleteRun, isExcluded, showReading(){ const s = $('#results'); if(!s.hidden) s.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); }, get state(){ return { G, RUN, S, cur, lastResult }; } };

/* ---------- boot ---------- */
(function boot(){
  $('#jar-ico').innerHTML = icon('jar', 3);
  paintMute();
  layout();
  try{ if(DL.meta && DL.meta.init) DL.meta.init({ overlay: $('#overlay'), toasts: $('#toasts') }); }catch(e){ try{ console.error('[driftlight] meta.init', e); }catch(_){} }
  hub();
  requestAnimationFrame(frame);
})();
})(window.DL = window.DL || {});
