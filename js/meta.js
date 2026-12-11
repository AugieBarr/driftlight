/* Driftlight meta: progression (missions, ranks, unlocks, medals, codex, daily, the maker's medal) and every
   screen that is not the run itself (title, hub, summary, codex, wardrobe, stats, settings, your data).
   Owns save.meta. Every call into a sibling module is guarded; this file works alone.
   2.1: tiers, legends, the shadow and the maker's mark all come from other modules and may be missing.
   2.2: the shadow is a creature (a spirit), any grid creature can be followed as a guide, and the run record
   is shown as the player's dataset. Each of these is read through a guard below and the screens simply leave
   that part out when it is missing.
   2.3: a finished run can be left out of the player's data or deleted, recording can be switched off, the
   Long Walk summary shows the reading pooled over up to five walks, and the hub says which kind of walk is
   next. All of it comes from DL.game and DL.trace through the guards in the "2.3" block below. */
(function(DL){
'use strict';

/* ---------- small helpers ---------- */
const E = s => DL.esc(s == null ? '' : s);
const F = n => DL.fmt(typeof n === 'number' && isFinite(n) ? n : 0);
const num = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : (d === undefined ? 0 : d);
const int = (v, d) => Math.max(0, Math.floor(num(v, d)));
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const MODES = ['walk', 'deep', 'daily'];
const FAST = 0.6;      /* run:end.fastRight counts right answers under this many seconds */
const FAINT = 0.1;     /* run:end.hardRight counts right answers at this strength or lower */
const MEDAL_ICON = ['medalBronze', 'medalSilver', 'medalGold', 'medalMoon'];
const MEDAL_COL = ['#b9791a', '#b8bdc9', '#f2b134', '#cfe0ff'];
const CREATURE_COL = { CAT:'#f2a08f', OWL:'#b9791a', TORTOISE:'#4c9a4f', OTTER:'#74c4e6', STAG:'#de5a3c', HERON:'#8f6ad8', HARE:'#f2b134', FOX:'#e07b39', SPARROW:'#6c5ca8', DRAGON:'#de5a3c', PHOENIX:'#f2b134' };
const TIER_ORDER = ['common', 'rare', 'epic', 'legendary'];
const FB_TIERS = { common:{ name:'Common', color:'#9aa89a', ink:'#1c2f2a' }, rare:{ name:'Rare', color:'#5aa9dc', ink:'#10243a' }, epic:{ name:'Epic', color:'#8f6ad8', ink:'#fff8e6' }, legendary:{ name:'Legendary', color:'#f2b134', ink:'#3a2208' } };
const HEX = /^#[0-9a-f]{3,8}$/i;
const DAYKEY = /^\d{4}-\d\d-\d\d$/;
const SHADOWS = ['you', 'maker', 'guide', 'off'];
const SHADOW_LABEL = { you:'YOUR SHADOW', maker:"THE MAKER'S SHADOW", guide:'A GUIDE', off:'NO SHADOW' };
const SHADOW_SHORT = { you:'YOURS', maker:"MAKER'S", guide:'GUIDE', off:'NONE' };
const GUIDE_NOTE = 'It walks beside you and flares the moment it decides. Match its tempo in both woods and the wood may read you as one.';
/* Dataset milestones: what that many forks are good for. The first two come from the dataset kit's recovery tests. */
const MILES = [[60, 'one walk: a first, rough fit'], [300, 'five walks: enough to pin your four numbers fairly well'], [1000, 'enough to compare mornings with nights, or phone with laptop'], [2400, 'a serious single-person dataset']];
const PIPS = [1, 3, 10];   /* meetings that fill the three mastery pips */
/* 2.3: the four kinds of Long Walk, in the words the hub (what comes) and the summary (what came) use */
const WALK_ORDER = { 'calm-first':{ next:'the quiet wood comes first', was:'The quiet wood came first.', short:'quiet wood first' }, 'chase-first':{ next:'the dark comes first', was:'The dark came first.', short:'the dark first' } };
const WALK_PAY = { streak:{ next:'Streak lights: right turns in a row pay more.', was:'Streak lights: right turns in a row paid more.', short:'streak lights' },
  flat:{ next:'Steady lights: every right turn pays the same, and streaks do nothing.', was:'Steady lights: every right turn paid the same, and streaks did nothing.', short:'steady lights' } };
const LEAVE_NOTE = 'A run left out keeps its lights and missions. Your reading and your dataset skip it.';
const REC_NOTE = 'Off means new runs are not written down. Nothing already kept is removed.';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function sfx(name, o){ try{ if(DL.audio && DL.audio.sfx) DL.audio.sfx(name, o); }catch(e){} }
function medalName(t){ return (DL.MEDAL_NAMES && DL.MEDAL_NAMES[t]) || ['Bronze', 'Silver', 'Gold', 'Moon'][t] || ''; }
function modeName(mode){ return (DL.MODES && DL.MODES[mode] && DL.MODES[mode].name) || mode; }
function creatures(){ return isObj(DL.CREATURES) ? DL.CREATURES : {}; }
function creatureOrder(){ return Array.isArray(DL.CREATURE_ORDER) ? DL.CREATURE_ORDER.filter(id => has(creatures(), id)) : Object.keys(creatures()); }
function today(){ try{ return DL.todayKey(); }catch(e){ return '1970-01-01'; } }

/* ---------- 2.1 guards: tiers, legends, shadow, maker ---------- */
function uniq(list){ const C = creatures(); return list.filter((id, i) => typeof id === 'string' && has(C, id) && isObj(C[id]) && list.indexOf(id) === i); }
function legendIds(){ const C = creatures(); return uniq(Array.isArray(DL.LEGENDS) ? DL.LEGENDS : Object.keys(C).filter(id => isObj(C[id]) && C[id].legend === true)); }
function isLegend(id){ return legendIds().indexOf(id) >= 0; }
function gridIds(){ const L = legendIds(); return creatureOrder().filter(id => L.indexOf(id) < 0); }
function codexIds(){ const base = gridIds().concat(legendIds()); if(!Array.isArray(DL.CODEX_ORDER)) return base; const o = uniq(DL.CODEX_ORDER); return o.concat(base.filter(id => o.indexOf(id) < 0)); }
function metCount(m, list){ let n = 0; for(const id of list) if(m.codex[id]) n++; return n; }
function tiersOn(){ if(isObj(DL.TIERS)) return true; const C = creatures(); return Object.keys(C).some(id => isObj(C[id]) && TIER_ORDER.indexOf(C[id].tier) >= 0); }
function tierKey(id){
  let t = null;
  try{ if(typeof DL.tierOf === 'function') t = DL.tierOf(id); }catch(e){ t = null; }
  if(TIER_ORDER.indexOf(t) < 0){ const c = creatures()[id]; t = isObj(c) ? c.tier : null; }
  if(TIER_ORDER.indexOf(t) < 0) t = isLegend(id) ? 'legendary' : 'common';
  return t;
}
function tierInfo(k){
  const fb = FB_TIERS[k] || FB_TIERS.common, t = (isObj(DL.TIERS) && isObj(DL.TIERS[k])) ? DL.TIERS[k] : {};
  return { key:k, name:(typeof t.name === 'string' && t.name) ? t.name : fb.name, color:HEX.test(t.color) ? t.color : fb.color, ink:HEX.test(t.ink) ? t.ink : fb.ink };
}
function tierVars(id){ const t = tierInfo(tierKey(id)); return '--tc:' + t.color + ';--ti:' + t.ink; }
function tierChip(id, cls){ if(!tiersOn()) return ''; const t = tierInfo(tierKey(id)); return '<span class="chip m-tier m-t-' + t.key + (cls ? ' ' + cls : '') + '" style="--tc:' + t.color + ';--ti:' + t.ink + '">' + E(t.name.toUpperCase()) + '</span>'; }

/* The maker's mark. Values are sanitised by the maker module; they are still treated as untrusted here. */
function makerMark(){ try{ if(DL.maker && typeof DL.maker.mark === 'function'){ const k = DL.maker.mark(); if(isObj(k) && isObj(k.best)) return k; } }catch(e){} return null; }
function isOwner(){ try{ return !!(DL.maker && typeof DL.maker.isOwner === 'function' && DL.maker.isOwner() === true); }catch(e){ return false; } }
function makerScore(mk, md){
  if(!mk) return 0;
  if(md === 'daily'){ const d = mk.best.daily; return (isObj(d) && d.day === today()) ? int(d.score) : 0; }   /* today's path only */
  return int(mk.best[md]);
}
function playerScore(m, md){ if(md === 'daily'){ const d = m.daily[today()]; return isObj(d) ? int(d.score) : 0; } return int(m.best[md]); }
/* Awards the maker's medal for every mode where the player is now above the mark. Returns the modes newly won. */
function checkMaker(m){
  const out = [];
  if(isOwner()){ if(Object.keys(m.makerBeat).length){ m.makerBeat = {}; out.cleared = true; } return out; }   /* the maker cannot beat the maker */
  const mk = makerMark(); if(!mk) return out;
  for(const md of MODES){
    const ms = makerScore(mk, md);
    if(ms > 0 && !m.makerBeat[md] && playerScore(m, md) > ms){ m.makerBeat[md] = md === 'daily' ? today() : true; out.push(md); }
  }
  return out;
}
function announceMaker(list, showToast){
  list.forEach(md => { DL.emit('maker:beat', { mode:md }); sfxLater('medal', { tier:3 }); if(showToast) toast("MAKER'S MEDAL", 'You passed the maker on ' + modeName(md) + '.', 'maker'); });
}

/* The shadow. DL.game.shadowInfo() gives {who:'you'|'maker'|'guide'|'off', options:[...], form, guide}; a 2.1 game
   gives null when there is no fit to race and has no form or guide.
   Returns null when the game has no shadow feature (say nothing), {none:true} when there is nothing to race yet. */
function hasFit(){ try{ return DL.save.get().runs.some(r => r && typeof r.k === 'number' && isFinite(r.k) && r.k > 0); }catch(e){ return false; } }
function shadowState(){
  const g = DL.game; if(!g || typeof g.shadowInfo !== 'function') return null;
  let info = null; try{ info = g.shadowInfo(); }catch(e){ return null; }
  if(!isObj(info)) return { none:true };
  if(typeof g.setShadow !== 'function') return null;
  const opts = Array.isArray(info.options) ? SHADOWS.filter(k => info.options.indexOf(k) >= 0) : SHADOWS.filter(k => k === info.who || k === 'off');
  if(opts.length < 2) return null;
  const sel = opts.indexOf(info.who) >= 0 ? info.who : opts[opts.length - 1];
  const guide = (typeof info.guide === 'string' && gridIds().indexOf(info.guide) >= 0) ? info.guide : null;
  let form = (typeof info.form === 'string' && has(creatures(), info.form) && isObj(creatures()[info.form])) ? info.form : null;
  if(sel === 'off') form = null; else if(sel === 'guide') form = guide || form;
  return { opts, sel, form, guide };
}
function guideOn(){ const sh = shadowState(); return !!(sh && !sh.none && sh.opts.indexOf('guide') >= 0); }
function canGuide(id){ return gridIds().indexOf(id) >= 0 && guideOn() && (!isObj(DL.GUIDES) || isObj(DL.GUIDES[id])); }
function canForm(){ return !!(DL.game && typeof DL.game.setShadowForm === 'function'); }
/* the form the player picked for their own shadow: a met creature, or null for "my latest reading" */
function curForm(m){ try{ const v = DL.save.get().settings.shadowForm; return (typeof v === 'string' && m.codex[v] && has(creatures(), v)) ? v : null; }catch(e){ return null; } }
function theName(id){ const c = creatures()[id]; return isObj(c) && typeof c.name === 'string' ? c.name.replace(/^The\b/, 'the') : 'a creature'; }
/* two grid creatures one cell apart, along a row or a column (the grid is three wide, in DL.CREATURE_ORDER) */
function oneStep(a, b){
  const g = gridIds(), i = g.indexOf(a), j = g.indexOf(b); if(i < 0 || j < 0 || g.length !== 9) return false;
  const dr = Math.abs(Math.floor(i / 3) - Math.floor(j / 3)), dc = Math.abs(i % 3 - j % 3);
  return dr + dc === 1;
}
function shadowOf(e){
  const s = e && e.shadow;
  if(!isObj(s) || SHADOWS.indexOf(s.who) < 0 || s.who === 'off' || typeof s.score !== 'number' || !isFinite(s.score)) return null;
  const C = creatures(), grid = gridIds(), ok = v => typeof v === 'string' && has(C, v) && isObj(C[v]);
  let guide = null, form = ok(s.form) ? s.form : null;
  if(s.who === 'guide'){
    guide = (ok(s.guide) && grid.indexOf(s.guide) >= 0) ? s.guide : (form && grid.indexOf(form) >= 0 ? form : null);
    if(!guide) return null;      /* a guide we cannot name: say nothing */
    form = guide;
  }
  return { who:s.who, score:Math.max(0, Math.round(s.score)), beat:s.beat === true, fell:(typeof s.fell === 'number' && isFinite(s.fell) && s.fell > 0) ? Math.floor(s.fell) : null,
    form, guide, matched:s.who === 'guide' ? (s.matched === true ? true : s.matched === false ? false : null) : null };
}

/* ---------- ranks ---------- */
/* Star thresholds start close together. Each rank after the first unlocks one thing.
   Cloak and lantern unlocks are slots: slot n is the nth entry of DL.art.CLOAKS / DL.art.LANTERNS. */
const RANKS = [
  { title:'Wanderer',             at:0,  unlock:null },
  { title:'Pathfinder',           at:2,  unlock:'lantern#1' },
  { title:'Lamplighter',          at:5,  unlock:'cloak#1' },
  { title:'Glade Runner',         at:9,  unlock:'lantern#2' },
  { title:'Swarm Reader',         at:14, unlock:'biome#rain' },
  { title:'Dusk Walker',          at:20, unlock:'cloak#2' },
  { title:'Night Scout',          at:27, unlock:'lantern#3' },
  { title:'Hollow Dodger',        at:35, unlock:'cloak#3' },
  { title:'Wood Warden',          at:44, unlock:'biome#snow' },
  { title:'Lightkeeper',          at:54, unlock:'lantern#4' },
  { title:'Dawn Bringer',         at:65, unlock:'cloak#4' },
  { title:'Keeper of the Valley', at:77, unlock:'lantern#5' }
];
const SLOT_RANK = {}; RANKS.forEach((r, i) => { if(r.unlock) SLOT_RANK[r.unlock] = i + 1; });
const MAX_SLOT = { cloak:4, lantern:5 };
const FB_ITEMS = {
  cloak: [ { id:'cloak0', name:'Moss cloak', swatch:'#4c9a4f' }, { id:'cloak1', name:'Poppy cloak', swatch:'#de5a3c' }, { id:'cloak2', name:'Dusk cloak', swatch:'#6c5ca8' }, { id:'cloak3', name:'Sky cloak', swatch:'#74c4e6' }, { id:'cloak4', name:'Gold cloak', swatch:'#f2b134' } ],
  lantern: [ { id:'lantern0', name:'Candle lantern', swatch:'#fff3b8' }, { id:'lantern1', name:'Firefly lantern', swatch:'#cfe86a' }, { id:'lantern2', name:'Rose lantern', swatch:'#f2a08f' }, { id:'lantern3', name:'Moon lantern', swatch:'#cfe0ff' }, { id:'lantern4', name:'Ember lantern', swatch:'#ff8a4a' }, { id:'lantern5', name:'Star lantern', swatch:'#e2ccff' } ]
};
const BIOME_FB = { wood:{ name:'Clear night', swatch:'#1d4a3f' }, rain:{ name:'Rain', swatch:'#5b8fb0' }, snow:{ name:'Snow', swatch:'#e8f1f5' } };
const DEEP_BIOMES = ['wood', 'rain', 'snow'];
const BASE_BIOMES = ['meadow', 'wood', 'hollow', 'dawn'];

const itemCache = {};
function items(kind){
  let src = null;
  try{ src = DL.art && (kind === 'cloak' ? DL.art.CLOAKS : DL.art.LANTERNS); }catch(e){}
  const hit = itemCache[kind];
  if(hit && hit.src === src) return hit.out;
  let out = [];
  if(Array.isArray(src)) for(const x of src){ if(x && x.id != null) out.push({ id:String(x.id), name:String(x.name || x.id), swatch:typeof x.swatch === 'string' ? x.swatch : '#c9b584' }); }
  if(!out.length) out = FB_ITEMS[kind];
  itemCache[kind] = { src, out };
  return out;
}
function biomeInfo(id){
  const fb = BIOME_FB[id] || { name:id, swatch:'#1d4a3f' };
  let name = fb.name, sw = fb.swatch;
  try{ const bi = DL.art && DL.art.BIOME_INFO && DL.art.BIOME_INFO[id]; if(bi && id !== 'wood'){ if(bi.name) name = String(bi.name); } }catch(e){}
  return { id, name, swatch:sw };
}
/* 'cloak#2' -> {id:'cloak:<real id>', kind:'cloak', name} */
function describe(key){
  const p = String(key).split('#'), kind = p[0], v = p[1];
  if(kind === 'mode') return { id:'mode:' + v, kind:'mode', name:modeName(v) };
  if(kind === 'biome') return { id:'biome:' + v, kind:'biome', name:biomeInfo(v).name };
  const list = items(kind), it = list[+v] || FB_ITEMS[kind][+v] || { id:kind + v, name:'A new ' + kind };
  return { id:kind + ':' + it.id, kind, name:it.name };
}
const KIND_WORD = { cloak:'A NEW CLOAK', lantern:'A NEW LANTERN', biome:'NEW WEATHER', mode:'A NEW PATH' };

/* ---------- missions ---------- */
/* Handlers see every game event while their mission is active.
   m is the active record {id, p, c}: p is progress toward goal, c is a per-run counter.
   run.d holds this event's deltas {forks, right, fast, hard, fever, lights}; fever counts right answers at x5. */
const EV = n => n === 'fork' || n === 'run:end';
function total(key, f){ return (m, n, e, run) => { if(EV(n) && (!f || f(run))) m.p += run.d[key]; }; }
function inRun(key, f){ return (m, n, e, run) => { if(EV(n) && (!f || f(run))){ m.c += run.d[key]; if(m.c > m.p) m.p = m.c; } }; }
function reach(fn){ return (m, n, e, run) => { const v = fn(n, e, run); if(typeof v === 'number' && v > m.p) m.p = v; }; }
function ends(fn){ return (m, n, e, run) => { if(n === 'run:end' && fn(e, run)) m.p += 1; }; }
const mode = id => run => run.mode === id;
const vStreak = (n, e, run) => n === 'fork' ? run.streak : n === 'run:end' ? num(e.bestStreak) : null;
const vMult = (n, e, run) => n === 'fork' ? num(e.mult) : n === 'mult' ? num(e.m) : n === 'fever' ? (e.on ? 5 : 0) : n === 'run:end' ? num(e.maxMult) : null;
const vScore = id => (n, e, run) => (run.mode === id && EV(n)) ? num(e.score) : null;
const vDeepFork = (n, e, run) => run.mode !== 'deep' ? null : n === 'fork' ? num(e.n) : n === 'run:end' ? num(e.forks) : null;
const vDeepClean = (n, e, run) => (run.mode === 'deep' && n === 'fork' && !run.lost) ? num(e.n) : null;
const vCalm = (n, e) => (n === 'stage:end' && e.stage === 'calm') ? num(e.right) : null;
const vCodex = (n, e, run) => n === 'run:end' ? run.codexCount : null;
const vMet = (n, e, run) => n === 'run:end' ? run.metCount : null;
const metTier = t => (e, run) => run.tiersMet.indexOf(t) >= 0;
const beatShadow = id => (e, run) => run.mode === id && run.shadowBeat;     /* your shadow or the maker's: whichever one raced you. A guide is not a race. */
const vMedal = (n, e, run) => n === 'run:end' ? run.medalTop + 1 : null;
function calmClean(m, n, e, run){
  if(n === 'stage:end' && e.stage === 'calm' && run.calmForks > 0 && run.calmWrong === 0) m.p = 1;
  else if(n === 'run:end' && e.perfectCalm === true) m.p = 1;
}
const codexOpen = meta => gridIds().some(id => !meta.codex[id]);
const tierOpen = t => () => gridIds().some(id => tierKey(id) === t);
const shadowOpen = meta => { const g = DL.game; if(!g || typeof g.shadowInfo !== 'function') return false; if(meta.stats.walks > 0 || hasFit()) return true; try{ const i = g.shadowInfo(); return isObj(i) && Array.isArray(i.options) && (i.options.indexOf('you') >= 0 || i.options.indexOf('maker') >= 0); }catch(e){ return false; } };
const makerOpen = () => !!makerMark() && !isOwner();
const guideOpen = () => guideOn();
const dailyOpen = meta => !meta.daily[today()];

/* tier 0 short (one run), 1 medium (a few runs or solid play), 2 long (many runs or expert play).
   Order inside a tier is the order they are handed out: easy and varied first. */
const POOL = [
  /* short */
  { id:'s01', tier:0, stars:1, goal:1,  text:'Finish a path', h:ends(e => !!e.completed) },
  { id:'s02', tier:0, stars:1, goal:6,  text:'Get 6 right in a row', h:reach(vStreak) },
  { id:'s03', tier:0, stars:1, goal:10, text:'Get 10 right under 0.6 s in one run', h:inRun('fast') },
  { id:'s04', tier:0, stars:1, goal:3,  text:'Reach a x3 multiplier', h:reach(vMult) },
  { id:'s05', tier:0, stars:1, goal:1,  text:"Walk today's path", ok:dailyOpen, h:ends((e, run) => run.mode === 'daily' && !!e.completed) },
  { id:'s06', tier:0, stars:1, goal:24, text:'Get 24 of 30 right in the quiet wood', h:reach(vCalm) },
  { id:'s07', tier:0, stars:1, goal:10, text:'Get 10 right on the faintest swarms in one run', h:inRun('hard') },
  { id:'s08', tier:0, stars:1, goal:15, text:'Reach fork 15 in the Deep Wood', req:'deep', h:reach(vDeepFork) },
  { id:'s09', tier:0, stars:1, goal:900, text:'Catch 900 lights in one Long Walk', h:reach(vScore('walk')) },
  { id:'s10', tier:0, stars:1, goal:10, text:'Get 10 right in a row', h:reach(vStreak) },
  { id:'s11', tier:0, stars:1, goal:600, text:'Catch 600 lights in one Deep Wood run', req:'deep', h:reach(vScore('deep')) },
  { id:'s12', tier:0, stars:1, goal:1300, text:"Catch 1,300 lights on today's path", ok:dailyOpen, h:reach(vScore('daily')) },
  { id:'s13', tier:0, stars:1, goal:5,  text:'Reach fever, a x5 multiplier', h:reach(vMult) },
  { id:'s14', tier:0, stars:2, goal:20, text:'Get 20 right under 0.6 s in one run', h:inRun('fast') },
  { id:'s15', tier:0, stars:2, goal:12, text:'Reach fork 12 in the Deep Wood without losing a flame', req:'deep', h:reach(vDeepClean) },
  /* medium */
  { id:'m01', tier:1, stars:1, goal:15, text:'Get 15 right answers in total', h:total('right') },
  { id:'m02', tier:1, stars:1, goal:1,  text:'Finish the Long Walk', h:ends((e, run) => run.mode === 'walk' && !!e.completed) },
  { id:'m03', tier:1, stars:2, goal:200, text:'Take 200 forks in total', h:total('forks') },
  { id:'m04', tier:1, stars:2, goal:2,  text:'Be read as 2 different creatures', h:reach(vCodex) },
  { id:'m05', tier:1, stars:2, goal:100, text:'Get 100 right under 0.6 s in total', h:total('fast') },
  { id:'m06', tier:1, stars:2, goal:25, text:'Reach fork 25 in the Deep Wood', req:'deep', h:reach(vDeepFork) },
  { id:'m07', tier:1, stars:2, goal:10000, text:'Catch 10,000 lights in total', h:total('lights') },
  { id:'m08', tier:1, stars:2, goal:1,  text:'Finish the Long Walk without being caught', h:ends((e, run) => run.mode === 'walk' && !!e.completed && !e.caught) },
  { id:'m09', tier:1, stars:2, goal:27, text:'Get 27 of 30 right in the quiet wood', h:reach(vCalm) },
  { id:'m10', tier:1, stars:2, goal:1500, text:'Catch 1,500 lights in one Long Walk', h:reach(vScore('walk')) },
  { id:'m11', tier:1, stars:2, goal:80, text:'Get 80 right on the faintest swarms in total', h:total('hard') },
  { id:'m12', tier:1, stars:2, goal:16, text:'Get 16 right in a row', h:reach(vStreak) },
  { id:'m13', tier:1, stars:2, goal:3,  text:'Finish 3 Long Walks', h:ends((e, run) => run.mode === 'walk' && !!e.completed) },
  { id:'m14', tier:1, stars:2, goal:2,  text:'Earn a silver medal on any path', h:reach(vMedal) },
  { id:'m15', tier:1, stars:2, goal:1400, text:'Catch 1,400 lights in one Deep Wood run', req:'deep', h:reach(vScore('deep')) },
  { id:'m16', tier:1, stars:2, goal:1800, text:"Catch 1,800 lights on today's path", ok:dailyOpen, h:reach(vScore('daily')) },
  { id:'m17', tier:1, stars:2, goal:10, text:'Get 10 right at x5 in one run', h:inRun('fever') },
  { id:'m18', tier:1, stars:2, goal:3,  text:'Meet 3 different creatures', h:reach(vMet) },
  { id:'m19', tier:1, stars:2, goal:1,  text:'Beat your shadow in the Long Walk', ok:shadowOpen, h:ends(beatShadow('walk')) },
  { id:'m20', tier:1, stars:2, goal:1,  text:'Meet a rare creature', ok:tierOpen('rare'), h:ends(metTier('rare')) },
  /* long */
  { id:'l01', tier:2, stars:2, goal:3000, text:'Catch 3,000 lights in total', h:total('lights') },
  { id:'l02', tier:2, stars:2, goal:1,  text:'Be read as a creature you have not met', ok:codexOpen, h:ends((e, run) => run.codexNew) },
  { id:'l20', tier:2, stars:3, goal:1,  text:'Be read as the creature you are following', ok:guideOpen, h:ends((e, run) => run.guideMatch) },
  { id:'l03', tier:2, stars:3, goal:500, text:'Get 500 right answers in total', h:total('right') },
  { id:'l04', tier:2, stars:3, goal:250, text:'Take 250 forks in the Deep Wood in total', req:'deep', h:total('forks', mode('deep')) },
  { id:'l05', tier:2, stars:3, goal:4,  text:'Be read as 4 different creatures', h:reach(vCodex) },
  { id:'l06', tier:2, stars:3, goal:20, text:'Get 20 right on the faintest swarms in one run', h:inRun('hard') },
  { id:'l07', tier:2, stars:3, goal:35, text:'Reach fork 35 in the Deep Wood', req:'deep', h:reach(vDeepFork) },
  { id:'l08', tier:2, stars:3, goal:40000, text:'Catch 40,000 lights in total', h:total('lights') },
  { id:'l09', tier:2, stars:3, goal:35, text:'Get 35 right under 0.6 s in one run', h:inRun('fast') },
  { id:'l10', tier:2, stars:3, goal:3,  text:'Earn a gold medal on any path', h:reach(vMedal) },
  { id:'l11', tier:2, stars:3, goal:2100, text:'Catch 2,100 lights in one Long Walk', h:reach(vScore('walk')) },
  { id:'l12', tier:2, stars:3, goal:25, text:'Get 25 right in a row', h:reach(vStreak) },
  { id:'l13', tier:2, stars:3, goal:6,  text:'Be read as 6 different creatures', h:reach(vCodex) },
  { id:'l14', tier:2, stars:3, goal:1,  text:'Finish the quiet wood without losing a flame', h:calmClean },
  { id:'l15', tier:2, stars:3, goal:2400, text:'Catch 2,400 lights in one Deep Wood run', req:'deep', h:reach(vScore('deep')) },
  { id:'l16', tier:2, stars:3, goal:5,  text:'Get 5 right on the faintest swarms in one Deep Wood run', req:'deep', h:inRun('hard', mode('deep')) },
  { id:'l17', tier:2, stars:3, goal:1,  text:'Beat your shadow in the Deep Wood', req:'deep', ok:shadowOpen, h:ends(beatShadow('deep')) },
  { id:'l18', tier:2, stars:3, goal:1,  text:'Meet an epic creature', ok:tierOpen('epic'), h:ends(metTier('epic')) },
  { id:'l19', tier:2, stars:3, goal:1,  text:"Beat the maker's mark in any mode", ok:makerOpen, h:ends((e, run) => run.makerAny) }
];
const BYID = {}; POOL.forEach(d => { BYID[d.id] = d; });

/* ---------- save.meta ---------- */
/* Shape (v1):
   { v:1, stars, rank, missions:[{id,p,c}|null x3], done:[id], unlocks:['mode#deep','lantern#1','cloak#1','biome#rain',...],
     equip:{cloak,lantern,biome}, best:{walk,deep,daily}, medals:{walk,deep,daily} (-1..3),
     codex:{ID:{n,first}}, stats:{runs,walks,forks,right,fast,hard,lights,bestStreak,days,lastDay,dailyDays},
     daily:{'YYYY-MM-DD':{score,right,forks,grid:[0|1|2],medal}}, lastMode, lastCore,
     makerBeat:{walk?:true, deep?:true, daily?:'YYYY-MM-DD'} }
   codex may hold legend ids (DRAGON, PHOENIX) like any other. Tiers are never stored: they are read from DL.CREATURES.
   Saves from 2.0 have no makerBeat and no legends; normalize() fills the gaps. */
function normalize(m){
  m.v = 1;
  m.stars = int(m.stars);
  if(!Array.isArray(m.done)) m.done = [];
  { const seen = {}; m.done = m.done.filter(id => typeof id === 'string' && has(BYID, id) && !seen[id] && (seen[id] = true)); }
  let rank = 1; for(let i = 1; i < RANKS.length; i++) if(m.stars >= RANKS[i].at) rank = i + 1;
  m.rank = rank;
  if(!Array.isArray(m.unlocks)) m.unlocks = [];
  m.unlocks = m.unlocks.filter(k => typeof k === 'string');
  for(let i = 1; i < rank; i++){ const k = RANKS[i].unlock; if(k && m.unlocks.indexOf(k) < 0) m.unlocks.push(k); }
  if(!isObj(m.equip)) m.equip = {};
  ['cloak', 'lantern', 'biome'].forEach(k => { if(typeof m.equip[k] !== 'string') m.equip[k] = null; });
  if(!isObj(m.best)) m.best = {};
  if(!isObj(m.medals)) m.medals = {};
  MODES.forEach(k => { m.best[k] = int(m.best[k]); const t = num(m.medals[k], -1); m.medals[k] = Math.max(-1, Math.min(3, Math.floor(t))); });
  if(!isObj(m.codex)) m.codex = {};
  for(const id of Object.keys(m.codex)){
    const c = m.codex[id];
    if(!has(creatures(), id) || !isObj(c)){ delete m.codex[id]; continue; }
    c.n = Math.max(1, int(c.n, 1)); if(typeof c.first !== 'string') c.first = '';
  }
  if(!isObj(m.stats)) m.stats = {};
  ['runs', 'walks', 'forks', 'right', 'fast', 'hard', 'lights', 'bestStreak', 'days', 'dailyDays'].forEach(k => { m.stats[k] = int(m.stats[k]); });
  if(typeof m.stats.lastDay !== 'string') m.stats.lastDay = '';
  if(!isObj(m.daily)) m.daily = {};
  { const b = isObj(m.makerBeat) ? m.makerBeat : {}, o = {};
    if(b.walk === true) o.walk = true; if(b.deep === true) o.deep = true; if(typeof b.daily === 'string' && DAYKEY.test(b.daily)) o.daily = b.daily;
    m.makerBeat = o; }
  if(MODES.indexOf(m.lastMode) < 0) m.lastMode = null;
  if(m.lastCore !== 'walk' && m.lastCore !== 'deep') m.lastCore = null;
  if(m.best.walk > 0 || m.stats.walks > 0){ if(m.unlocks.indexOf('mode#deep') < 0) m.unlocks.push('mode#deep'); }
  /* active missions (kept in place so references held during an event stay live) */
  if(!Array.isArray(m.missions)) m.missions = [];
  const act = m.missions, used = {};
  act.length = 3;
  m.done.forEach(id => { used[id] = true; });
  for(let i = 0; i < 3; i++){
    const a = act[i];
    if(isObj(a) && typeof a.id === 'string' && has(BYID, a.id) && !used[a.id]){ used[a.id] = true; a.p = Math.max(0, num(a.p)); a.c = Math.max(0, num(a.c)); }
    else act[i] = null;
  }
  fill(m);
  return m;
}
/* Normalised once per save.meta object: on load, after a reset, or after anything replaces it. */
let normed = null, ver = 0;
function st(){
  const s = DL.save.get();
  if(!isObj(s.meta)) s.meta = {};
  if(s.meta !== normed){
    normalize(s.meta);
    /* a save carried over from v1 already has finished walks */
    try{ if(Array.isArray(s.runs) && s.runs.some(r => r && r.mode === 'walk') && s.meta.unlocks.indexOf('mode#deep') < 0){ s.meta.unlocks.push('mode#deep'); fill(s.meta); } }catch(e){}
    normed = s.meta; ver++;
  }
  return s.meta;
}
function persist(){ ver++; try{ DL.save.update(() => {}); }catch(e){} }
function owns(m, key){ return m.unlocks.indexOf(key) >= 0; }

function pick(m, tier){
  const busy = {}; m.done.forEach(id => { busy[id] = true; }); m.missions.forEach(a => { if(a) busy[a.id] = true; });
  const order = tier === 0 ? [0, 1, 2] : tier === 1 ? [1, 0, 2] : [2, 1, 0];
  for(const t of order) for(const d of POOL){
    if(d.tier !== t || busy[d.id]) continue;
    if(d.req && !owns(m, 'mode#' + d.req)) continue;
    let ok = true; if(d.ok){ try{ ok = !!d.ok(m); }catch(e){ ok = false; } }
    if(ok) return { id:d.id, p:0, c:0 };
  }
  return null;
}
function fill(m){ for(let i = 0; i < 3; i++) if(!m.missions[i]) m.missions[i] = pick(m, i); }

/* ---------- run tracking ---------- */
let run = blankRun({});
let last = null;        /* what the last finished run changed, for the summary */
function blankRun(e){
  return { mode:MODES.indexOf(e.mode) >= 0 ? e.mode : 'walk', practice:e.practice === true, open:false, ended:false, sig:null, day:today(),
    n:0, right:0, fast:0, hard:0, banked:0, streak:0, lost:false, calmWrong:0, calmForks:0, grid:[], forksSeen:0,
    codexNew:false, codexCount:0, medalTop:-1, snap:null,
    legendNew:false, metCount:0, tiersMet:[], shadowBeat:false, makerAny:false, guideMatch:false,
    d:{ forks:0, right:0, fast:0, hard:0, fever:0, lights:0 }, log:{ missions:[], ranks:[], unlocks:[] } };
}
function sigOf(r){ return [r.mode, r.seed, r.score, r.forks, r.right, r.durationS].join('|'); }

function award(m, stars, live){
  m.stars += stars;
  while(m.rank < RANKS.length && m.stars >= RANKS[m.rank].at){
    m.rank++;
    const rk = RANKS[m.rank - 1], info = { rank:m.rank, title:rk.title };
    run.log.ranks.push(info);
    DL.emit('rank:up', info); sfxLater('rankUp');
    if(live) toast('RANK UP', rk.title, 'rank');
    if(rk.unlock) grant(m, rk.unlock, live);
  }
}
function grant(m, key, live){
  if(owns(m, key)) return;
  m.unlocks.push(key);
  const u = describe(key);
  run.log.unlocks.push(u);
  DL.emit('unlock', u); sfxLater('unlock');
  if(live) toast('UNLOCKED', u.name, 'unlock');
}
function stepMissions(m, n, e, live){
  const list = m.missions.slice();
  for(let i = 0; i < 3; i++){
    const a = list[i]; if(!a) continue;
    const def = BYID[a.id]; if(!def) continue;
    try{ def.h(a, n, e, run, def); }catch(err){}
    if(a.p >= def.goal){
      a.p = def.goal;
      m.done.push(def.id); m.missions[i] = null;
      const info = { id:def.id, text:def.text, stars:def.stars };
      run.log.missions.push(info);
      DL.emit('mission:done', info); sfxLater('mission');
      if(live) toast('MISSION DONE', def.text, 'mission', def.stars);
      award(m, def.stars, live);
      m.missions[i] = pick(m, i);
    }
  }
  fill(m);
}

function onEvent(n, e){
  e = isObj(e) ? e : {};
  if(n === 'run:start'){
    const m0 = st();
    run = blankRun(e); run.open = true;
    if(run.mode === 'daily' && m0.daily[run.day]) run.practice = true;
    if(!run.practice){ try{ run.snap = JSON.stringify(m0); }catch(err){ run.snap = null; } }
    fill(m0); m0.missions.forEach(a => { if(a) a.c = 0; });
    last = null;
    return;
  }
  if(n === 'run:abort'){ run = blankRun({}); persist(); return; }
  if(n === 'run:end'){ endRun(e); return; }
  if(run.practice || run.ended) return;
  const m = st(), d = run.d;
  d.forks = d.right = d.fast = d.hard = d.fever = d.lights = 0;
  if(n === 'stage:start'){ if(MODES.indexOf(e.mode) >= 0) run.mode = e.mode; }
  else if(n === 'fork'){
    if(MODES.indexOf(e.mode) >= 0) run.mode = e.mode;
    const ok = e.ok === true, rt = num(e.rt, 99), c = num(e.c, 1);
    d.forks = 1; d.right = ok ? 1 : 0; d.fast = ok && rt < FAST ? 1 : 0; d.hard = ok && c <= FAINT + 1e-9 ? 1 : 0; d.fever = ok && num(e.mult) >= 5 ? 1 : 0;
    const sc = num(e.score, run.banked + (ok ? Math.max(0, num(e.pts)) : 0));
    d.lights = Math.max(0, sc - run.banked); run.banked += d.lights;
    run.n = Math.max(run.n + 1, int(e.n)); run.forksSeen++; run.right += d.right; run.fast += d.fast; run.hard += d.hard;
    run.streak = typeof e.streak === 'number' ? e.streak : (ok ? run.streak + 1 : 0);
    if(e.stage === 'calm'){ run.calmForks++; if(!ok) run.calmWrong++; }
    if(run.mode === 'deep' && (!ok || num(e.flames, 3) < 3)) run.lost = true;
    if(run.mode === 'daily') run.grid.push(ok ? (rt < 0.7 ? 2 : 1) : 0);
    const s = m.stats; s.forks += 1; s.right += d.right; s.fast += d.fast; s.hard += d.hard; s.lights += d.lights;
    if(run.streak > s.bestStreak) s.bestStreak = run.streak;
  }
  else if(n === 'miss'){ if(e.kind !== 'early') run.streak = 0; if(e.kind === 'caught' && run.mode === 'deep') run.lost = true; }
  else if(n === 'flame'){ if(run.mode === 'deep' && num(e.flames, 3) < 3) run.lost = true; }
  const before = run.log.missions.length;
  stepMissions(m, n, e, true);
  if(n === 'stage:end' || run.log.missions.length !== before || (n === 'fork' && run.forksSeen % 4 === 0)) persist();
}

function endRun(e){
  const sig = sigOf(e);
  if(run.ended){ if(run.sig === sig) return; run = blankRun(e); }
  if(MODES.indexOf(e.mode) >= 0) run.mode = e.mode;
  const md = run.mode, score = int(e.score);
  let m = st();
  if(e.practice === true && !run.practice){
    /* The game says this was practice but we did not know at the start: put everything back. */
    run.practice = true;
    if(run.snap){ try{ DL.save.get().meta = JSON.parse(run.snap); m = st(); }catch(err){} }
  }
  run.ended = true; run.sig = sig; run.open = false;
  if(run.practice){
    persist();
    last = { result:e, sig, mode:md, practice:true, score, prev:m.best[md], newBest:false, tier:-1, medalNew:false,
      missions:[], ranks:[], unlocks:[], stars0:m.stars, stars1:m.stars, rank0:m.rank, rank1:m.rank, beast:null, codexNew:false, day:run.day,
      legend:null, legendNew:false, shadow:shadowOf(e), makerNew:[], makerToast:false };
    Object.assign(last, extras(e));
    return;
  }
  const d = run.d, s = m.stats;
  const stars0 = m.stars - run.log.missions.reduce((a, x) => a + x.stars, 0), rank0 = m.rank - run.log.ranks.length;
  d.forks = Math.max(0, int(e.forks) - run.forksSeen); d.right = Math.max(0, int(e.right) - run.right);
  d.fast = Math.max(0, int(e.fastRight) - run.fast); d.hard = Math.max(0, int(e.hardRight) - run.hard);
  d.lights = Math.max(0, score - run.banked);
  d.fever = 0;
  s.forks += d.forks; s.right += d.right; s.fast += d.fast; s.hard += d.hard; s.lights += d.lights;
  s.runs += 1; s.bestStreak = Math.max(s.bestStreak, int(e.bestStreak));
  if(md === 'walk' && e.completed) s.walks += 1;
  if(s.lastDay !== run.day){ s.days += 1; s.lastDay = run.day; }

  /* codex: the reading is one of the grid creatures; a legend is an extra earned by a feat */
  const beast = (typeof e.beast === 'string' && gridIds().indexOf(e.beast) >= 0) ? e.beast : null;
  const legend = (typeof e.legend === 'string' && isLegend(e.legend)) ? e.legend : null;
  if(beast){
    if(m.codex[beast]) m.codex[beast].n += 1;
    else { m.codex[beast] = { n:1, first:run.day }; run.codexNew = true; DL.emit('codex:new', { id:beast }); sfxLater('codex'); }
    run.tiersMet.push(tierKey(beast));
  }
  if(legend){
    if(m.codex[legend]) m.codex[legend].n += 1;
    else { m.codex[legend] = { n:1, first:run.day }; run.legendNew = true; DL.emit('codex:new', { id:legend }); sfxLater('codex'); }
    run.tiersMet.push(tierKey(legend));
  }
  run.codexCount = metCount(m, gridIds());
  run.metCount = metCount(m, codexIds());
  const shadow = shadowOf(e);
  run.shadowBeat = !!shadow && shadow.who !== 'guide' && shadow.beat;
  run.guideMatch = !!shadow && shadow.who === 'guide' && !!beast && beast === shadow.guide;

  /* best and medal */
  const prev = m.best[md], newBest = score > prev;
  if(newBest){ m.best[md] = score; DL.emit('best', { mode:md, score, prev }); sfxLater('newBest'); }
  let tier = -1; try{ tier = DL.medalFor(md, score); }catch(err){ tier = -1; }
  tier = num(tier, -1);
  const medalNew = tier > m.medals[md];
  if(medalNew){ m.medals[md] = tier; DL.emit('medal', { mode:md, tier }); sfxLater('medal', { tier }); }
  run.medalTop = Math.max(m.medals.walk, m.medals.deep, m.medals.daily);

  /* daily record: the first attempt of the day is the scored one */
  if(md === 'daily' && !m.daily[run.day]){
    const grid = Array.isArray(e.grid) && e.grid.length ? e.grid.map(v => v === 2 ? 2 : v === 1 ? 1 : 0) : run.grid.slice();
    m.daily[run.day] = { score, right:int(e.right), forks:int(e.forks), grid, medal:tier };
    s.dailyDays += 1;
    const keys = Object.keys(m.daily).sort(); while(keys.length > 400) delete m.daily[keys.shift()];
  }

  /* the Deep Wood opens when the first walk is finished */
  if(md === 'walk' && e.completed && !owns(m, 'mode#deep')) grant(m, 'mode#deep', false);

  /* the maker's medal: once per mode, the first time the player's best passes the maker's */
  const makerNew = checkMaker(m);
  announceMaker(makerNew, false);
  run.makerAny = Object.keys(m.makerBeat).length > 0;

  stepMissions(m, 'run:end', e, false);
  m.lastMode = md; if(md !== 'daily') m.lastCore = md;
  persist();
  last = { result:e, sig, mode:md, practice:false, score, prev, newBest, tier, medalNew,
    missions:run.log.missions.slice(), ranks:run.log.ranks.slice(), unlocks:run.log.unlocks.slice(),
    stars0, stars1:m.stars, rank0, rank1:m.rank, beast, codexNew:run.codexNew, day:run.day,
    legend, legendNew:run.legendNew, shadow, makerNew, makerToast:false };
  Object.assign(last, extras(e));
}

/* sounds from one moment are spaced out so they do not pile up */
let sfxQ = [], sfxT = 0;
function sfxLater(name, o){
  sfxQ.push([name, o]);
  if(sfxT) return;
  const tick = () => { const x = sfxQ.shift(); if(!x){ sfxT = 0; return; } sfx(x[0], x[1]); sfxT = setTimeout(tick, 260); };
  sfxT = setTimeout(tick, 0);
}

/* ---------- toasts (in-run) ---------- */
let elOverlay = null, elToasts = null, toastBox = null, toastQ = [], toastBusy = false;
const toastLog = [];      /* for the test page: toasts are timed, so it reads what was asked for here */
function toast(kick, text, kind, stars){
  toastLog.push({ kick, text, kind }); if(toastLog.length > 40) toastLog.shift();
  toastQ.push({ kick, text, kind, stars });
  if(!toastBusy) nextToast();
}
function nextToast(){
  const t = toastQ.shift();
  if(!t || !(elToasts || elOverlay)){ toastBusy = false; toastQ = []; return; }
  toastBusy = true;
  try{
    /* over a run the toasts sit in the game screen; when one of our screens is up they sit on top of it */
    const host = (elOverlay && !elOverlay.hidden && elOverlay.querySelector('.m-root')) || elToasts;
    if(!toastBox || !toastBox.isConnected || toastBox.parentNode !== host){ if(toastBox && toastBox.parentNode) toastBox.parentNode.removeChild(toastBox); toastBox = document.createElement('div'); toastBox.className = 'm-toasts'; toastBox.setAttribute('aria-live', 'polite'); host.appendChild(toastBox); }
    const el = document.createElement('div');
    el.className = 'm-toast pix-s m-toast-' + t.kind;
    el.innerHTML = '<b class="m-toast-k">' + E(t.kick) + '</b><span class="m-toast-t">' + E(t.text) + '</span>' + (t.stars ? '<span class="m-toast-s">+' + t.stars + starIcon() + '</span>' : '');
    toastBox.appendChild(el);
    while(toastBox.children.length > 2) toastBox.removeChild(toastBox.firstChild);
    setTimeout(() => { el.classList.add('m-out'); setTimeout(() => { if(el.parentNode) el.parentNode.removeChild(el); }, 320); }, 2600);
  }catch(e){}
  setTimeout(nextToast, 700);
}

/* ---------- art helpers (fall back to plain squares) ---------- */
/* Art hands back SVG strings at their own pixel size; give each a viewBox so CSS can size it to its slot. */
function svgFit(s){
  s = String(s || '');
  const open = /<svg\b[^>]*>/i.exec(s); if(!open) return '';
  let tag = open[0];
  if(!/viewBox=/i.test(tag)){ const w = /\swidth="([\d.]+)(?:px)?"/i.exec(tag), h = /\sheight="([\d.]+)(?:px)?"/i.exec(tag); if(w && h) tag = tag.replace(/<svg\b/i, '<svg viewBox="0 0 ' + w[1] + ' ' + h[1] + '"'); }
  return s.replace(open[0], tag);
}
function ico(name, scale, fb){
  try{ if(DL.art && DL.art.icon){ const s = svgFit(DL.art.icon(name, scale || 2)); if(s) return '<span class="m-ico m-ico-' + E(name) + '" aria-hidden="true">' + s + '</span>'; } }catch(e){}
  return '<i class="m-sq m-sq-' + E(name) + '" style="background:' + E(fb || '#f2b134') + '" aria-hidden="true"></i>';
}
function starIcon(off){ return ico(off ? 'starOff' : 'star', 2, off ? '#c9b584' : '#f2b134'); }
function starsHTML(n){ let s = ''; for(let i = 0; i < n; i++) s += starIcon(); return '<span class="m-stars" role="img" aria-label="' + n + (n === 1 ? ' star' : ' stars') + '">' + s + '</span>'; }
function medalHTML(t, scale){ return t >= 0 ? ico(MEDAL_ICON[t], scale || 2, MEDAL_COL[t]) : ''; }
function portrait(id, met, scale){
  let svg = '';
  try{ if(DL.art && DL.art.creatureSVG && (!Array.isArray(DL.art.CREATURE_IDS) || DL.art.CREATURE_IDS.indexOf(id) >= 0)) svg = svgFit(DL.art.creatureSVG(id, scale || 3)); }catch(e){ svg = ''; }
  if(svg) return '<span class="m-port' + (met ? '' : ' m-sil') + '" aria-hidden="true">' + svg + '</span>';
  return '<span class="m-port m-port-fb' + (met ? '' : ' m-sil') + '" style="background:' + (met ? (CREATURE_COL[id] || '#c9b584') : '#2a3b3a') + '" aria-hidden="true">' + (met ? '' : '?') + '</span>';
}

function pipsHTML(n, word){
  let s = ''; for(const at of PIPS) s += '<i' + (n >= at ? ' class="m-on"' : '') + '></i>';
  return '<span class="m-pips" role="img" aria-label="' + E((word || 'Met') + ' ' + F(n) + (n === 1 ? ' time' : ' times')) + '">' + s + '<b>x' + F(n) + '</b></span>';
}
function seal(){ return ico('maker', 2, '#de5a3c'); }
/* A shadow is shown as a creature spirit with an aura in its tier colour; without the spirit art, the portrait in a tier-coloured ring. */
function spirit(id, scale){
  if(typeof id !== 'string' || !has(creatures(), id)) return '';
  const t = tierInfo(tierKey(id));
  try{ if(DL.art && typeof DL.art.spiritSVG === 'function'){ const s = svgFit(DL.art.spiritSVG(id, scale || 2, { color:t.color })); if(s) return '<span class="m-spirit" aria-hidden="true">' + s + '</span>'; } }catch(e){}
  return '<span class="m-spirit m-spirit-ring" style="--tc:' + t.color + '" aria-hidden="true">' + portrait(id, true, scale || 2) + '</span>';
}

/* ---------- 2.3: leaving runs out, the recording switch, the pooled reading, the kind of walk ---------- */
const gameFn = k => !!(DL.game && typeof DL.game[k] === 'function');
const traceFn = k => !!(DL.trace && typeof DL.trace[k] === 'function');
const runId = v => (typeof v === 'string' && v.length > 0 && v.length <= 64) ? v : null;
/* the recording switch: true or false, or null when this recorder has no switch */
function recState(){ try{ if(traceFn('enabled') && traceFn('setEnabled')) return DL.trace.enabled() !== false; }catch(e){} return null; }
/* is this run left out: true or false, or null when the game cannot say */
function isOut(id){ try{ if(id && gameFn('isExcluded')) return DL.game.isExcluded(id) === true; }catch(e){} return null; }
function runOut(r){ return isObj(r) && (!!r.x || r.excluded === true); }      /* an entry in save.runs that is left out */
/* every stored run, newest first, cleaned; null when the recorder cannot list them */
function runList(){
  if(!traceFn('list')) return null;
  let raw; try{ raw = DL.trace.list(); }catch(e){ return null; }
  if(!Array.isArray(raw)) return null;
  const out = [];
  for(const r of raw){
    if(!isObj(r)) continue; const id = runId(r.id); if(!id) continue;
    out.push({ id, mode:MODES.indexOf(r.mode) >= 0 ? r.mode : null, day:(typeof r.day === 'string' && DAYKEY.test(r.day)) ? r.day : null,
      hour:(typeof r.hour === 'number' && r.hour >= 0 && r.hour < 24) ? Math.floor(r.hour) : null, forks:int(r.forks),
      score:(typeof r.score === 'number' && isFinite(r.score)) ? Math.max(0, Math.round(r.score)) : null, aborted:r.aborted === true, excluded:r.excluded === true });
  }
  return out;
}
/* the reading pooled over the last counted walks: {walks 1..5, firm, beast}, or null */
function readingOf(v){
  if(!isObj(v)) return null;
  const walks = Math.floor(num(v.walks, 0)), beast = (typeof v.beast === 'string' && gridIds().indexOf(v.beast) >= 0) ? v.beast : null;
  if(walks < 1 || !beast) return null;
  return { walks:Math.min(5, walks), firm:typeof v.firm === 'boolean' ? v.firm : walks >= 5, beast };
}
function kindOf(v){ return (isObj(v) && typeof v.order === 'string' && typeof v.pay === 'string' && has(WALK_ORDER, v.order) && has(WALK_PAY, v.pay)) ? { order:v.order, pay:v.pay } : null; }
/* the walk that would start now; null on a first walk, or when the game does not say */
function nextKind(){ try{ if(gameFn('nextWalk')){ const w = DL.game.nextWalk(); if(isObj(w) && w.first !== true && w.fixed !== true) return kindOf(w); } }catch(e){} return null; }
/* what a run:end payload adds in 2.3, kept with the summary */
function extras(e){ const id = runId(e.id); return { id, out:isOut(id) === true, recorded:e.recorded !== false, reading:e.mode === 'walk' ? readingOf(e.reading) : null, kind:(e.mode === 'walk' && e.fixed !== true) ? kindOf(e) : null }; }
function dayText(day, hour){
  if(!day) return '';
  let s = day === today() ? 'Today' : (MONTHS[+day.slice(5, 7) - 1] || '') + ' ' + (+day.slice(8, 10));
  if(hour != null) s += ', ' + (hour % 12 || 12) + (hour < 12 ? ' am' : ' pm');
  return s.trim();
}

/* ---------- screens ---------- */
let screen = null, shownAt = 0, codexSel = null, codexPick = false, armed = {}, fullMenu = false, capT = 0;
function mount(html, name){
  if(!elOverlay) elOverlay = document.getElementById('overlay');
  if(!elOverlay) return;
  screen = name; shownAt = Date.now(); armed = {};
  toastQ = []; if(toastBox){ try{ toastBox.innerHTML = ''; }catch(e){} }
  elOverlay.innerHTML = '<div class="m-root" data-screen="' + E(name) + '">' + html + '</div>';
  elOverlay.hidden = false;
  try{ elOverlay.scrollTop = 0; }catch(e){}
  const f = elOverlay.querySelector('[data-focus]') || elOverlay.querySelector('[data-primary]');
  if(f){ try{ f.focus({ preventScroll:true }); }catch(e){} }
}
function primaryMode(m){
  let md = m.lastMode || 'walk';
  if(md === 'daily' && m.daily[today()]) md = m.lastCore || 'walk';
  if(md === 'deep' && !owns(m, 'mode#deep')) md = 'walk';
  return md;
}
function shortName(md){ return String(modeName(md)).replace(/^The\s+/i, ''); }

function rankBlock(m, from, up){
  const rk = RANKS[m.rank - 1], next = RANKS[m.rank];
  const span = next ? next.at - rk.at : 1, f1 = next ? Math.max(0, Math.min(1, (m.stars - rk.at) / span)) : 1;
  const f0 = from == null ? f1 : from;
  let nextHTML;
  if(next){
    const need = next.at - m.stars, u = next.unlock ? describe(next.unlock) : null;
    const what = u ? (KIND_WORD[u.kind] || 'SOMETHING NEW') : 'A NEW RANK';
    nextHTML = '<div class="m-next" title="' + E(need + (need === 1 ? ' more star' : ' more stars')) + '"><span class="m-lockbox" aria-hidden="true">?</span><span class="m-next-t">' + E(what) + ' IN ' + need + (need === 1 ? ' STAR' : ' STARS') + '</span></div>';
  } else nextHTML = '<div class="m-next"><span class="m-next-t">EVERY RANK EARNED</span></div>';
  return '<div class="m-rank panel pix-s" role="group" aria-label="Rank">' +
    '<div class="m-rank-t">' + (up ? '<span class="chip m-chip-new m-rank-up">RANK UP</span>' : '<span class="m-rank-n">RANK ' + m.rank + '</span>') + '<b class="m-rank-name">' + E(rk.title.toUpperCase()) + '</b></div>' +
    '<div class="m-rank-b"><div class="meter-bar m-starbar"><i data-fill="' + (f1 * 100).toFixed(1) + '" style="width:' + (f0 * 100).toFixed(1) + '%"></i></div>' +
    '<span class="m-rank-c">' + starIcon() + F(m.stars) + (next ? '/' + F(next.at) : '') + '</span></div>' + nextHTML + '</div>';
}
function missionRow(a, doneInfo){
  if(doneInfo) return '<li class="m-mis m-mis-done"><span class="m-mis-check">' + ico('check', 2, '#4c9a4f') + '</span><span class="m-mis-t">' + E(doneInfo.text) + '</span><span class="m-mis-n">+' + doneInfo.stars + starIcon() + '</span></li>';
  if(!a) return '';
  const def = BYID[a.id]; if(!def) return '';
  const f = Math.max(0, Math.min(1, a.p / def.goal));
  return '<li class="m-mis"><i class="m-mis-fill" style="width:' + (f * 100).toFixed(1) + '%"></i>' + starsHTML(def.stars) +
    '<span class="m-mis-t">' + E(def.text) + '</span>' + (def.goal > 1 ? '<span class="m-mis-n">' + F(Math.min(a.p, def.goal)) + '/' + F(def.goal) + '</span>' : '') + '</li>';
}

/* A player with no finished run sees the title, not the hub. */
function isNew(m){
  if(m.stats.runs > 0 || MODES.some(k => m.best[k] > 0) || Object.keys(m.codex).length || Object.keys(m.daily).length) return false;
  try{ if(DL.save.get().runs.length) return false; }catch(e){}
  return true;
}
const COUNT_WORD = { 9:'NINE', 10:'TEN', 11:'ELEVEN', 12:'TWELVE' };
function stripHTML(){
  const rank = id => TIER_ORDER.indexOf(tierKey(id));
  const grid = gridIds().map((id, i) => [id, i]).sort((a, b) => (rank(a[0]) - rank(b[0])) || (a[1] - b[1])).map(x => x[0]), leg = legendIds(), n = grid.length + leg.length;
  if(!n) return '';
  const cell = id => '<span class="m-scell m-t-' + tierKey(id) + '" style="' + tierVars(id) + '">' + portrait(id, false, 2) + '</span>';
  return '<div class="m-strip" style="--n:' + n + '">' +
    '<p class="m-strip-cap" style="grid-column:span ' + grid.length + '">' + (COUNT_WORD[n] || n) + ' CREATURES. WHICH ONE ARE YOU?</p>' +
    (leg.length ? '<p class="m-strip-leg" style="grid-column:span ' + leg.length + '">LEGENDARY</p>' : '') +
    grid.map(cell).join('') + leg.map(cell).join('') + '</div>';
}
function titleHTML(){
  const step = (k, n, word, rest) => '<li data-step="' + k + '"><b class="m-step-n">' + n + '</b><span><strong>' + word + '</strong> ' + rest + '</span></li>';
  return '<div class="m-screen m-title">' +
    '<div class="m-title-top"><h1 class="m-logo">DRIFTLIGHT</h1>' +
    '<p class="m-hook"><span>Build your own drift-diffusion model,</span> <span>just by playing.</span> <span>Then race it.</span></p>' +
    '<ol class="m-steps" aria-label="How to play">' + step('watch', 1, 'WATCH', 'the lights') + step('go', 2, 'TURN', 'the way they drift') + step('catch', 3, 'CATCH', 'more by being right, and fast') + '</ol>' +
    '<button type="button" class="m-menulink m-howlink" data-act="open" data-panel="how">HOW TO PLAY</button>' +
    '<button type="button" class="m-menulink" data-act="fullmenu">MENU</button></div>' +
    ((DL.science && DL.science.html) ? '<button type="button" class="m-scilink" data-act="open" data-panel="science">WHAT IS THIS? THE SCIENCE</button>' : '') +
    '<div class="m-title-gap" aria-hidden="true"><p class="m-cap" hidden></p></div>' +
    '<div class="m-title-low"><button type="button" class="btn primary m-play" data-act="play" data-mode="walk" data-primary>PLAY</button>' + stripHTML() + '</div></div>';
}
/* The title plays itself and the game says what the demo is doing: a caption over the scene puts the rule into words. */
function onAttract(e){
  if(screen !== 'title' || !elOverlay || elOverlay.hidden || !isObj(e)) return;
  const cap = elOverlay.querySelector('.m-cap'); if(!cap) return;
  const dir = e.dir === -1 ? 'LEFT' : e.dir === 1 ? 'RIGHT' : null, step = e.step === 'watch' || e.step === 'go' ? e.step : null;
  if(!dir || !step) return;
  cap.textContent = step === 'watch' ? 'THE LIGHTS DRIFT ' + dir : 'SO GO ' + dir;
  cap.className = 'm-cap m-cap-' + step; cap.hidden = false;
  elOverlay.querySelectorAll('.m-steps li').forEach(li => li.classList.toggle('m-step-on', li.getAttribute('data-step') === step));
  clearTimeout(capT);
  capT = setTimeout(() => { if(!cap.isConnected) return; cap.hidden = true; elOverlay.querySelectorAll('.m-steps li').forEach(li => li.classList.remove('m-step-on')); }, step === 'go' ? 1500 : 6000);
}
function howHTML(){
  const n = codexIds().length, word = (COUNT_WORD[n] || String(n)).toLowerCase(), legs = legendIds().length > 0;
  const sec = (h, p) => '<div class="m-how-s"><h3 class="m-sub">' + h + '</h3><p>' + p + '</p></div>';
  return sheet('How to play', '<div class="m-how' + (gameFn('pause') ? ' m-how-4' : '') + '">' +
    sec('THE RULE', 'Some lights wander at random. Judge which way <b>most</b> are going, then press that side: <b>A</b> and <b>D</b>, the arrow keys, or tap a side.') +
    sec('THE GOAL', 'Catch as many lights as you can. Right answers in a row multiply your catch, up to <b>x5</b>. In the chase and the Deep Wood, faster right answers catch more.') +
    sec('COME BACK FOR', 'Beat your best, and your shadow. At dawn the wood tells you which creature you decide like. There are ' + E(word) + ' to collect' + (tiersOn() ? ', and the rare ones take a different way of playing.' : '.') ) +
    (gameFn('pause') ? sec('PAUSE OR STOP', 'Press <b>PAUSE</b> at the top, or <b>Escape</b> or <b>P</b>. The game also pauses itself if you stop answering. <b>Stop and discard</b> on the pause card throws a walk away.' +
      (gameFn('excludeRun') ? ' A finished run can be left out of your data, from its summary or Your dataset.' : '')).replace('m-how-s', 'm-how-s m-how-x') : '') +
    '<div class="m-how-a"><button type="button" class="btn primary m-how-play" data-act="play" data-mode="walk" data-primary>PLAY</button>' + (gameFn('intro') && !DL.reduced ? '<button type="button" class="m-link m-linkb" data-act="intro">Watch the opening again</button>' : '') + '</div></div>', 'm-sheet-how');
}

function traceForks(){ try{ if(DL.trace && typeof DL.trace.forks === 'function') return int(DL.trace.forks()); }catch(e){} return null; }
function datasetChip(){
  const f = traceForks(); if(f == null) return '';
  return '<button type="button" class="m-dchip pix-s" data-act="open" data-panel="data">' + ico('save', 2, '#4c9a4f') + '<span><span class="m-wide">YOUR </span>DATASET <b>' + F(f) + '</b> ' + (f === 1 ? 'FORK' : 'FORKS') + '</span>' + (recState() === false ? '<i class="m-dchip-off">REC OFF</i>' : '') + '</button>';
}
/* The race row: who walks beside you (as a creature), and the size of the dataset. */
function raceHTML(){
  const sh = shadowState(), chip = datasetChip();
  let seg = '', who = '';
  if(sh && sh.none) seg = '<p class="m-race m-race-none">Finish a Long Walk and the wood will send your shadow to race you.</p>';
  else if(sh){
    seg = '<div class="m-race" role="group" aria-label="Race"><span class="m-race-l">RACE</span>' +
      sh.opts.map(k => '<button type="button" class="m-seg pix-s' + (k === sh.sel ? ' m-seg-on' : '') + '" data-act="shadow" data-who="' + k + '" aria-pressed="' + (k === sh.sel ? 'true' : 'false') + '"><span class="m-lw">' + E(SHADOW_LABEL[k]) + '</span><span class="m-ln">' + E(SHADOW_SHORT[k]) + '</span></button>').join('') + '</div>';
    if(sh.form) who = '<span class="m-racing-w">' + spirit(sh.form, 2) + '<span class="m-racing-t"><span class="m-racing-p">' + (sh.sel === 'guide' ? 'Guide: ' : 'Racing: ') + '</span>' + E(theName(sh.form)) + (tiersOn() ? '<span class="m-racing-x">, ' + E(tierInfo(tierKey(sh.form)).name.toLowerCase()) + '</span>' : '') + '</span></span>';
  }
  if(!seg && !chip) return '';
  /* with nothing walking beside you the chip shares the selector's row */
  if(sh && !sh.none && !who && chip) return seg.replace(/<\/div>$/, chip + '</div>');
  return seg + ((who || chip) ? '<div class="m-racing">' + who + chip + '</div>' : '');
}
function hubHTML(){
  const m = st(); fill(m);
  const pm = primaryMode(m), day = m.daily[today()], mk = makerMark(), own = isOwner();
  /* which kind of Long Walk comes next takes the place of the goal line (nothing on a first walk) */
  const kind = pm === 'walk' ? nextKind() : null;
  const under = kind ? '<p class="m-tonight"><span class="m-tn-w">Tonight ' + WALK_ORDER[kind.order].next + '. ' + WALK_PAY[kind.pay].next + '</span><span class="m-tn-n">Tonight: ' + WALK_ORDER[kind.order].short + ', ' + WALK_PAY[kind.pay].short + '.</span></p>'
    : '<p class="m-goal">Turn the way the lights drift. Be right, and fast, to catch more.</p>';
  let tiles = '';
  for(const md of MODES){
    const open = md !== 'deep' || owns(m, 'mode#deep'), best = m.best[md], med = m.medals[md];
    let big, cap;
    if(!open){ big = ico('lock', 3, '#7a6650'); cap = 'FINISH THE LONG WALK TO OPEN'; }
    else if(md === 'daily' && day){ big = medalHTML(num(day.medal, -1), 2) + '<b>' + F(day.score) + '</b>'; cap = 'WALKED TODAY'; }
    else if(md === 'daily'){ big = best > 0 ? medalHTML(med, 2) + '<b>' + F(best) + '</b>' : '<b class="m-dim">NEW</b>'; cap = 'OPEN TODAY'; }
    else { big = best > 0 ? medalHTML(med, 2) + '<b>' + F(best) + '</b>' : '<b class="m-dim">NEW</b>'; cap = best > 0 ? 'BEST' + (med >= 0 ? ' · ' + medalName(med).toUpperCase() : '') : (md === 'walk' ? 'START HERE' : 'NO RUN YET'); }
    /* the maker's mark sits under the player's own best */
    const ms = open ? makerScore(mk, md) : 0, won = !own && !!m.makerBeat[md];
    let mline = '';
    if(ms > 0) mline = '<span class="m-tile-m' + (won ? ' m-tile-won' : '') + '">' + (won ? seal() : '') + (own ? 'YOUR MARK ' : 'MAKER ') + E(F(ms)) + (won ? '<span class="sr"> beaten</span>' : '') + '</span>';
    else if(won) mline = '<span class="m-tile-m m-tile-won">' + seal() + "MAKER'S MEDAL</span>";
    tiles += '<button type="button" class="m-tile pix-s' + (open ? '' : ' m-locked') + (md === pm ? ' m-tile-on' : '') + '" data-act="play" data-mode="' + md + '"' + (open ? '' : ' disabled') + '>' +
      '<span class="m-tile-n">' + E(shortName(md).toUpperCase()) + '</span><span class="m-tile-b">' + big + '</span><span class="m-tile-c">' + E(cap) + '</span>' + mline + '</button>';
  }
  let rows = m.missions.map(a => missionRow(a)).join('');
  if(!rows) rows = '<li class="m-mis m-mis-none"><span class="m-mis-t">Every mission is done. The valley is yours.</span></li>';
  else if(m.missions.some(x => !x)) rows += '<li class="m-mis m-mis-none"><span class="m-mis-t">Every other mission is done.</span></li>';
  const race = raceHTML(), nav = [['how', 'HOW TO<span class="m-xs-hide"> PLAY</span>'], ['science', '<span class="m-wide">THE </span>SCIENCE'], ['codex', 'CODEX'], ['wardrobe', 'WARDROBE'], ['stats', 'STATS'], ['settings', 'SETTINGS'], ['model', '<span class="m-wide">YOUR </span>MODEL'], ['data', '<span class="m-wide">YOUR </span>DATA']].filter(x => (x[0] !== 'science' || (DL.science && DL.science.html)) && (x[0] !== 'model' || (DL.science && DL.science.modelHTML)))
    .map(x => '<button type="button" class="btn small m-navb" data-act="open" data-panel="' + x[0] + '">' + x[1] + '</button>').join('');
  return '<div class="m-screen m-hub">' +
    '<div class="m-top"><div class="m-brand"><h1 class="m-logo">DRIFTLIGHT</h1></div>' + rankBlock(m) + '</div>' +
    '<div class="m-mid"><button type="button" class="btn primary m-play" data-act="play" data-mode="' + pm + '" data-primary>PLAY<small>' + E(String(modeName(pm)).toUpperCase()) + '</small></button>' +
    under + '</div>' +
    '<div class="m-low"><div class="m-lowl"><div class="m-modes">' + tiles + '</div>' + race + '</div>' +
    '<div class="m-missions panel pix-s"><h2 class="m-h">MISSIONS</h2><ul>' + rows + '</ul></div></div>' +
    '<div class="m-nav' + (race.indexOf('m-dchip') >= 0 ? ' m-nav-chip' : '') + '" role="navigation" aria-label="More">' + nav + '</div></div>';
}

function shareText(day, rec){
  let s = 'Driftlight ' + day + '  ' + F(rec.score);
  const g = Array.isArray(rec.grid) ? rec.grid : [];
  for(let i = 0; i < g.length; i += 8) s += '\n' + g.slice(i, i + 8).map(v => v === 2 ? '🟨' : v === 1 ? '🟩' : '⬛').join('');
  return s;
}
function gridHTML(rec){
  const g = Array.isArray(rec.grid) ? rec.grid : []; if(!g.length) return '';
  let fast = 0, right = 0; g.forEach(v => { if(v === 2) fast++; if(v >= 1) right++; });
  return '<div class="m-grid" role="img" aria-label="' + right + ' of ' + g.length + ' right, ' + fast + ' of them fast">' + g.map(v => '<i class="m-g' + (v === 2 ? 2 : v === 1 ? 1 : 0) + '"></i>').join('') + '</div>';
}
function copyRow(key, label){
  return '<button type="button" class="btn small" data-act="copy" data-what="' + key + '">' + label + '</button>';
}
function copyBox(){ return '<div class="m-copybox" hidden><p class="m-note">Copying is blocked here. Select the text and copy it by hand.</p><textarea class="m-ta" readonly rows="4" aria-label="Text to copy"></textarea></div>'; }

function shadowLine(L){
  const sh = L.shadow; if(!sh) return '';
  let Who = 'Your shadow', who = 'your shadow';
  if(sh.who === 'maker'){ Who = "The maker's shadow"; who = "the maker's shadow"; }
  else if(sh.who === 'guide'){
    /* a guide is followed, not raced: say how the reading came out. With no reading, compare the scores. */
    who = theName(sh.guide); Who = who.charAt(0).toUpperCase() + who.slice(1);
    const read = (typeof L.beast === 'string' && gridIds().indexOf(L.beast) >= 0) ? L.beast : null;
    const mt = sh.matched == null ? null : (read ? read === sh.guide : sh.matched);
    if(mt === true) return 'You walked with ' + who + ', and the wood read you as ' + who + '.';
    if(mt === false && read) return 'You walked with ' + who + '. The wood read you as ' + theName(read) + '.' + (oneStep(sh.guide, read) ? ' One step away.' : '');
  }
  const d = Math.abs(L.score - sh.score);
  if(L.mode === 'deep' && sh.fell != null)
    return Who + ' fell at fork ' + F(sh.fell) + '. ' + (sh.beat ? (d > 0 ? 'You beat it by ' + F(d) + '.' : 'You beat it.') : d > 0 ? 'It still won by ' + F(d) + '.' : 'You finished level.');
  if(sh.beat) return 'You beat ' + who + (d > 0 ? ' by ' + F(d) : '') + '.';
  return d > 0 ? Who + ' won by ' + F(d) + '.' : 'You and ' + who + ' finished level.';
}
/* 2.3: the reading pooled over up to five walks, shown under the walk's own creature */
function walksMeter(n){
  let s = ''; for(let i = 1; i <= 5; i++) s += '<i' + (i <= n ? ' class="m-on"' : '') + '></i>';
  return '<span class="m-walks" role="img" aria-label="' + n + ' of 5 walks"><span class="m-walks-p">' + s + '</span><b>' + n + ' OF 5 WALKS</b></span>';
}
function poolHTML(L){
  if(!L || L.mode !== 'walk' || !L.reading) return '';
  const rd = L.pool === undefined ? L.reading : L.pool;      /* L.pool: read again after the run was left out or put back */
  if(!rd) return L.out ? '<div class="m-pool m-pool-none">This walk is left out of your reading.</div>' : '';
  const c = creatures()[rd.beast];
  return '<div class="m-pool' + (rd.firm ? ' m-pool-firm' : '') + '" style="' + tierVars(rd.beast) + '">' +
    '<span class="m-pool-t">' + (rd.firm ? 'Your five-walk reading: ' : '<span class="m-wide">Your reading so far: </span><span class="m-narrow">So far: </span>') + '<b>' + E(c.name) + '</b></span>' + tierChip(rd.beast) + walksMeter(rd.walks) +
    '<span class="m-pool-x">' + (rd.firm ? 'It rests on your last five walks.' : 'Still taking shape. It can change until you have five walks.') + (L.out ? ' This walk is left out.' : '') + '</span></div>';
}
/* 2.3: leave this run out of the reading and the dataset, or put it back */
function leaveHTML(L){
  if(!L || !L.id || !gameFn('excludeRun')) return '';
  return '<div class="m-leave' + (L.out ? ' m-leave-on' : '') + '"><button type="button" class="btn small m-leave-b" data-act="leave" aria-pressed="' + (L.out ? 'true' : 'false') + '">' + (L.out ? 'LEFT OUT. PUT IT BACK' : 'LEAVE THIS RUN OUT OF MY DATA') + '</button>' +
    '<p class="m-note m-leave-n">' + LEAVE_NOTE + '</p></div>';
}
/* the summary stays up while the run is left out or put back: only the button and the reading change */
function syncLeave(){
  const L = last; if(!L || screen !== 'summary' || !elOverlay) return;
  const q = isOut(L.id); if(q != null) L.out = q;
  if(L.mode === 'walk' && L.reading){
    if(gameFn('reading')){ try{ L.pool = readingOf(DL.game.reading()); }catch(e){} }        /* a reading that cannot be read again stays as it was */
    else L.pool = L.out ? null : undefined;
  }
  const box = elOverlay.querySelector('.m-leave');
  if(box){ const had = box.contains(document.activeElement); box.outerHTML = leaveHTML(L); if(had) refocus('[data-act="leave"]'); }
  const pw = elOverlay.querySelector('.m-pool-w'); if(pw) pw.innerHTML = poolHTML(L);
}
function summaryHTML(){
  const L = last, m = st(), r = L.result || {}, md = L.mode, day = m.daily[L.day] || null;
  /* head */
  let chip = '';
  if(L.practice) chip = '<span class="chip m-chip-dim">PRACTICE</span>';
  else if(L.tier >= 0) chip = '<span class="chip m-medal' + (L.medalNew ? ' m-chip-new' : '') + '">' + medalHTML(L.tier, 2) + E((L.medalNew ? 'NEW ' : '') + medalName(L.tier).toUpperCase() + ' MEDAL') + '</span>';
  /* score against best */
  let flag = '', line;
  if(L.practice) line = "Practice. Today's score stays as it is." + (day ? ' Your scored walk today was ' + F(day.score) + '.' : '');
  else if(L.newBest){ flag = '<span class="m-flag">NEW BEST</span>'; line = L.prev > 0 ? 'Up ' + F(L.score - L.prev) + ' on your old best of ' + F(L.prev) + '.' : 'Your first mark on this path.'; }
  else if(L.prev <= 0) line = 'Nothing in the jar this time.';
  else if(L.score === L.prev) line = 'Level with your best of ' + F(L.prev) + '.';
  else line = F(L.prev - L.score) + ' short of your best of ' + F(L.prev) + '.';
  const bits = [];
  if(md === 'deep') bits.push('Reached fork ' + F(int(r.forks)));
  if(typeof r.right === 'number' && typeof r.forks === 'number' && r.forks > 0) bits.push(F(r.right) + ' of ' + F(r.forks) + ' right');
  if(int(r.bestStreak) > 1) bits.push('best streak ' + F(r.bestStreak));
  if(!L.practice){ const t = DL.MEDALS && DL.MEDALS[md]; if(Array.isArray(t) && L.tier < t.length - 1) bits.push(medalName(L.tier + 1) + ' at ' + F(t[L.tier + 1])); }
  if(L.recorded === false) bits.push('not recorded');
  /* which kind of Long Walk this was */
  const kline = L.kind ? WALK_ORDER[L.kind.order].was + ' ' + WALK_PAY[L.kind.pay].was : '';
  /* the race against the shadow, in one line */
  const sline = shadowLine(L);
  /* news */
  let news = '';
  L.unlocks.forEach(u => { news += '<span class="chip m-chip-leaf">' + (u.kind === 'mode' ? 'OPEN: ' : 'NEW: ') + E(String(u.name).toUpperCase()) + '</span>'; });
  /* the maker's medal */
  let mkline = '';
  if(L.makerNew && L.makerNew.length){
    const ms = makerScore(makerMark(), md);
    const full = L.makerNew.indexOf(md) >= 0 && ms > 0;
    mkline = '<p class="m-sum-maker">' + seal() + "<b>MAKER'S MEDAL</b><span>" + (full ? '<span class="m-wide">You passed the maker\'s mark of ' + E(F(ms)) + '.</span><span class="m-narrow">Past the maker\'s ' + E(F(ms)) + '.</span>' : "You passed the maker's mark.") + '</span></p>';
  }
  /* creature: a legend first when one was earned, then the reading with its tier */
  let read = '';
  if(L.legend){ const c = creatures()[L.legend]; read += '<div class="m-legend m-t-legendary" style="' + tierVars(L.legend) + '">' + portrait(L.legend, true, 3) +
    '<div class="m-legend-x"><span class="m-legend-k">LEGENDARY' + (L.legendNew ? '<span class="chip m-chip-new">NEW IN CODEX</span>' : '') + '</span><b class="m-legend-n">' + E(c.name) + '</b><span class="m-legend-l">' + E(c.line) + '</span></div></div>'; }
  if(L.beast){ const c = creatures()[L.beast]; read += '<div class="m-read">' + portrait(L.beast, true, 2) + '<span class="m-read-t">' + (L.reading ? '<span class="m-wide">This walk read as </span><span class="m-narrow">This walk: </span>' : '<span class="m-wide">The wood read you as </span><span class="m-narrow">Read as </span>') + '<b>' + E(c.name) + '</b>.</span>' + tierChip(L.beast) + (L.codexNew ? '<span class="chip m-chip-new">NEW<span class="m-wide"> IN CODEX</span></span>' : '') + '</div>'; }
  if(md === 'walk' && L.reading) read += '<div class="m-pool-w">' + poolHTML(L) + '</div>';
  /* missions: done this run first, then what is still open */
  let rows = '', shown = 0;
  const done = L.missions, cap = L.legend ? 2 : 3;
  for(let i = 0; i < done.length && shown < (done.length > cap ? cap - 1 : cap); i++, shown++) rows += missionRow(null, done[i]);
  if(done.length > shown){ const rest = done.slice(shown); rows += '<li class="m-mis m-mis-done"><span class="m-mis-check">' + ico('check', 2, '#4c9a4f') + '</span><span class="m-mis-t">and ' + rest.length + ' more missions done</span><span class="m-mis-n">+' + rest.reduce((a, x) => a + x.stars, 0) + starIcon() + '</span></li>'; shown++; }
  for(let i = 0; i < 3 && shown < cap; i++){ const a = m.missions[i]; if(a){ rows += missionRow(a); shown++; } }
  /* rank bar, filling from where it was */
  let from = null;
  if(!L.practice && L.stars1 !== L.stars0){
    if(L.rank1 !== L.rank0) from = 0;
    else { const rk = RANKS[m.rank - 1], next = RANKS[m.rank]; from = next ? Math.max(0, Math.min(1, (L.stars0 - rk.at) / (next.at - rk.at))) : 1; }
  }
  /* daily */
  let daily = '';
  if(md === 'daily' && day){
    daily = '<div class="m-daily">' + gridHTML(day) + '<div class="m-daily-r"><span class="m-note">' + (L.practice ? "Today's scored walk" : 'Paths walked: ' + F(m.stats.dailyDays)) + '</span>' + copyRow('daily', 'COPY RESULT') + '</div></div>' + copyBox();
  }
  /* buttons */
  let pm = md, plabel;
  if(md === 'daily' && !L.practice){ pm = m.lastCore || 'walk'; if(pm === 'deep' && !owns(m, 'mode#deep')) pm = 'walk'; plabel = 'PLAY ' + String(modeName(pm)).toUpperCase(); }
  else plabel = L.practice ? 'PRACTICE AGAIN' : md === 'walk' ? 'WALK AGAIN' : 'GO AGAIN';
  const btns = '<div class="m-sum-acts"><button type="button" class="btn primary m-again" data-act="play" data-mode="' + pm + '" data-primary>' + E(plabel) + '</button>' +
    '<div class="m-sum-sec"><button type="button" class="btn small" data-act="menu">MENU</button>' +
    (md === 'walk' ? '<button type="button" class="btn small" data-act="reading">SEE YOUR READING</button>' : '') + '</div>' + leaveHTML(L) + '</div>';
  return '<div class="m-screen m-sumwrap"><div class="m-sum panel pix' + (L.newBest ? ' m-sum-best' : '') + '">' +
    '<div class="m-sum-a"><div class="m-sum-head"><span class="m-kick">' + E(String(modeName(md)).toUpperCase()) + '</span>' + chip + '</div>' +
    '<div class="m-sum-score"><b class="m-score">' + F(L.score) + '</b><span class="m-score-l">LIGHTS</span>' + flag + '</div>' +
    '<p class="m-sum-line">' + E(line) + '</p>' + (bits.length ? '<p class="m-sum-sub">' + E(bits.join(' · ')) + '</p>' : '') + (kline ? '<p class="m-sum-kind">' + E(kline) + '</p>' : '') +
    (sline ? '<p class="m-sum-shadow">' + ((L.shadow.form && spirit(L.shadow.form, 2)) || ico('shadow', 2, '#6c5ca8')) + '<span>' + E(sline) + '</span></p>' : '') + mkline +
    (news ? '<div class="m-news">' + news + '</div>' : '') + read + daily + '</div><div class="m-sum-b">' +
    (L.practice ? '' : (rows ? '<ul class="m-sum-mis">' + rows + '</ul>' : '') + rankBlock(m, from, L.ranks.length > 0)) +
    btns + '</div></div></div>';
}

function sheet(title, body, cls){
  return '<div class="m-screen m-sheetwrap"><div class="m-sheet panel pix ' + (cls || '') + '" role="dialog" aria-label="' + E(title) + '">' +
    '<div class="m-sheet-h"><h2 class="m-sheet-t">' + E(title.toUpperCase()) + '</h2><button type="button" class="btn small" data-act="back" data-focus>BACK</button></div>' +
    '<div class="m-sheet-b">' + body + '</div></div></div>';
}

function codexHTML(){
  const m = st(), grid = gridIds(), legs = legendIds(), all = codexIds(), C = creatures();
  if(!codexSel || all.indexOf(codexSel) < 0) codexSel = all.find(id => m.codex[id]) || all[0] || null;
  const short = id => E(String(C[id].name).replace(/^The\s+/i, '').toUpperCase());
  const open = (id, cls) => { const met = m.codex[id], on = id === codexSel;
    return '<button type="button" class="m-cell m-t-' + tierKey(id) + (cls ? ' ' + cls : '') + (met ? '' : ' m-unmet') + (on ? ' m-cell-on' : '') + '" style="' + tierVars(id) + '" data-act="codex" data-id="' + E(id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">'; };
  let cells = '';
  for(const id of grid){
    const met = m.codex[id];
    cells += open(id) + portrait(id, !!met, 3) + '<span class="m-cell-n">' + (met ? short(id) : '???') + '</span>' +
      '<span class="m-cell-f">' + tierChip(id) + (met ? pipsHTML(met.n) : '') + '</span></button>';
  }
  /* legends: earned by a feat, so the way to earn each one is always on show */
  let lrow = '';
  for(const id of legs){
    const met = m.codex[id];
    lrow += open(id, 'm-lcell') + portrait(id, !!met, 3) + '<span class="m-lcell-x"><span class="m-lcell-t"><span class="m-cell-n">' + (met ? short(id) : '???') + '</span>' + tierChip(id) + (met ? pipsHTML(met.n, 'Earned') : '') + '</span>' +
      '<span class="m-lcell-h"><span class="m-hint-k">' + (met ? 'HOW YOU EARNED IT' : 'HOW TO EARN IT') + '</span> ' + E(C[id].hint) + '</span></span></button>';
  }
  let det = '';
  if(codexSel){
    const c = C[codexSel], met = m.codex[codexSel], leg = legs.indexOf(codexSel) >= 0, word = leg ? 'Earned' : 'Met';
    const nextAt = met ? PIPS.find(at => met.n < at) : null;
    /* any grid creature can be followed, met or not; a legend is a feat, so it can only be worn */
    let acts = '';
    if(!leg && canGuide(codexSel)){
      const sh = shadowState(), on = !!sh && sh.sel === 'guide' && sh.guide === codexSel;
      acts = '<div class="m-det-a"><button type="button" class="btn small m-guide-b' + (on ? ' m-on' : '') + '" data-act="guide" data-id="' + E(codexSel) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + spirit(codexSel, 2) + '<span>' + (on ? 'WALKING WITH ' : 'WALK WITH ') + E(String(c.name).toUpperCase()) + '</span></button>' +
        '<p class="m-note">' + GUIDE_NOTE + '</p></div>';
    } else if(leg && met && canForm()){
      const on = curForm(m) === codexSel;
      acts = '<div class="m-det-a"><button type="button" class="btn small m-guide-b' + (on ? ' m-on' : '') + '" data-act="form" data-id="' + E(codexSel) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + spirit(codexSel, 2) + '<span>' + (on ? 'WORN AS MY SHADOW' : 'WEAR AS MY SHADOW') + '</span></button></div>';
    }
    det = '<div class="m-det">' + portrait(codexSel, !!met, 5) +
      '<div class="m-det-x"><h3 class="m-det-n">' + (met ? E(c.name) : (leg ? 'Not earned yet' : 'Not met yet')) + '</h3>' + (tiersOn() ? '<div class="m-det-t">' + tierChip(codexSel) + '</div>' : '') +
      (met ? '<p>' + E(c.line) + '</p><p class="m-note">' + word + ' ' + F(met.n) + (met.n === 1 ? ' time' : ' times') + (met.first ? ', first on ' + E(met.first) : '') + '.' + (nextAt ? ' The next pip fills at ' + nextAt + '.' : ' Every pip is full.') + '</p>' : '') +
      (leg ? (met ? '' : '<p class="m-note">A legend is earned by a feat. It comes on top of your reading, not in place of it.</p>')
           : '<p class="m-hint"><span class="m-hint-k">' + (met ? 'HOW YOU MET' : 'HOW TO MEET') + '</span> ' + E(c.hint) + '</p>') + acts + '</div></div>';
  }
  const lead = '<p class="m-note m-lead"><b class="m-count">' + metCount(m, all) + ' of ' + all.length + ' met.</b> ' +
    (codexPick && guideOn() ? 'Pick a guide. Any of the nine will walk with you, met or not.'
      : 'Rows are how long you look in the quiet wood. Columns are what the chase does to that.' + (tiersOn() ? ' Rarity is how seldom simulated walkers land there.' : '')) + '</p>';
  return sheet('Codex', lead + '<div class="m-codex"><div class="m-codex-l"><div class="m-cgrid">' + cells + '</div>' +
    (lrow ? '<h3 class="m-sub">LEGENDS</h3><div class="m-lgrid">' + lrow + '</div>' : '') + '</div>' + det + '</div>', 'm-sheet-codex');
}

function wardrobeHTML(){
  const m = st(), eq = equippedOf(m);
  function group(kind, label, list){
    let h = '<h3 class="m-sub">' + label + '</h3><div class="m-items">';
    list.forEach((it, i) => {
      const key = kind === 'biome' ? (it.id === 'wood' ? null : 'biome#' + it.id) : (i === 0 ? null : (i > MAX_SLOT[kind] ? null : kind + '#' + i));
      const open = kind === 'biome' ? (!key || owns(m, key)) : (i === 0 || (i > MAX_SLOT[kind] ? m.rank >= RANKS.length : owns(m, key)));
      const on = eq[kind] === it.id;
      const need = key ? SLOT_RANK[key] : RANKS.length;
      if(open) h += '<button type="button" class="m-item pix-s' + (on ? ' m-item-on' : '') + '" data-act="equip" data-kind="' + kind + '" data-id="' + E(it.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '"><i class="m-sw" style="background:' + E(it.swatch) + '"></i><span class="m-item-n">' + E(it.name) + '</span>' + (on ? '<span class="m-item-s">' + (kind === 'biome' ? 'CHOSEN' : 'WORN') + '</span>' : '') + '</button>';
      else h += '<button type="button" class="m-item pix-s m-item-lock" disabled><i class="m-sw m-sw-lock">?</i><span class="m-item-n">???</span><span class="m-item-s">RANK ' + need + '</span></button>';
    });
    return h + '</div>';
  }
  /* the creature the player's own shadow walks as: the latest reading, or any creature they have met */
  let forms = '';
  if(canForm()){
    const cur = curForm(m);
    const item = (id, name, on) => '<button type="button" class="m-item pix-s m-item-form' + (on ? ' m-item-on' : '') + '" data-act="form" data-id="' + E(id || '') + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
      (id ? spirit(id, 2) : '<i class="m-sw m-sw-latest">' + ico('shadow', 2, '#6c5ca8') + '</i>') + '<span class="m-item-n">' + E(name) + '</span>' + (on ? '<span class="m-item-s">WORN</span>' : '') + '</button>';
    forms = '<h3 class="m-sub">SHADOW FORM</h3><div class="m-items">' + item(null, 'My latest reading', !cur) +
      codexIds().filter(id => m.codex[id]).map(id => item(id, creatures()[id].name, cur === id)).join('') + '</div>' +
      '<p class="m-note">The creature your own shadow walks as. It still decides the way you do.</p>';
  }
  const canPrev = !!(DL.art && DL.art.drawWalker);
  return sheet('Wardrobe', '<div class="m-wardtop">' + (canPrev ? '<div class="m-prev"><canvas class="m-walker" width="24" height="24" aria-hidden="true"></canvas></div>' : '') +
    '<p class="m-note m-lead">Unlocked at each rank.</p></div>' +
    group('cloak', 'CLOAKS', items('cloak')) + group('lantern', 'LANTERNS', items('lantern')) +
    group('biome', 'DEEP WOOD WEATHER', DEEP_BIOMES.map(biomeInfo)) + forms, 'm-sheet-ward');
}
function drawPreview(){
  try{
    const cv = elOverlay && elOverlay.querySelector('.m-walker'); if(!cv || !DL.art || !DL.art.drawWalker) return;
    const ctx = cv.getContext('2d'), eq = M.equipped(); ctx.clearRect(0, 0, 24, 24);
    DL.art.drawWalker(ctx, 11, 21, 0, { moving:false, cloak:eq.cloak, lantern:eq.lantern, glow:1 });
  }catch(e){ const p = elOverlay && elOverlay.querySelector('.m-prev'); if(p) p.hidden = true; }
}

function sightChart(runs){
  const pts = (Array.isArray(runs) ? runs : []).filter(r => r && typeof r.k === 'number' && isFinite(r.k) && r.k > 0 && !runOut(r)).slice(-24);
  if(pts.length < 2) return '<p class="m-note">Finish two Long Walks and your sight shows up here, walk by walk.</p>';
  const W = 240, H = 84, n = pts.length, max = Math.max.apply(null, pts.map(p => p.k)) * 1.12, bw = Math.max(3, Math.min(12, Math.floor((W - 34) / n) - 2)), step = (W - 34) / n;
  let s = '<svg class="m-chart-svg" viewBox="0 0 ' + W + ' ' + H + '" shape-rendering="crispEdges" role="img" aria-label="Sight over your last ' + n + ' walks, from ' + pts[0].k.toFixed(1) + ' to ' + pts[n - 1].k.toFixed(1) + '">';
  for(let g = 0; g <= 2; g++){ const y = 8 + g * (H - 24) / 2; s += '<rect x="28" y="' + Math.round(y) + '" width="' + (W - 32) + '" height="1" fill="#2a4460"/>'; }
  s += '<text x="24" y="13" text-anchor="end" font-family="Jersey 20,monospace" font-size="11" fill="#9db4c4">' + max.toFixed(0) + '</text><text x="24" y="' + (H - 14) + '" text-anchor="end" font-family="Jersey 20,monospace" font-size="11" fill="#9db4c4">0</text>';
  pts.forEach((p, i) => {
    const h = Math.max(2, Math.round((p.k / max) * (H - 24))), x = Math.round(30 + i * step + (step - bw) / 2), y = H - 16 - h;
    s += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + h + '" fill="' + (i === n - 1 ? '#fff3b8' : '#f2b134') + '"/><rect x="' + x + '" y="' + y + '" width="' + bw + '" height="2" fill="#fff3b8"/>';
  });
  s += '<text x="30" y="' + (H - 3) + '" font-family="Jersey 20,monospace" font-size="11" fill="#9db4c4">OLDER</text><text x="' + (W - 4) + '" y="' + (H - 3) + '" text-anchor="end" font-family="Jersey 20,monospace" font-size="11" fill="#fff3b8">LATEST ' + pts[n - 1].k.toFixed(1) + '</text></svg>';
  return s;
}
function statsHTML(){
  const m = st(), s = m.stats, day = m.daily[today()], mk = makerMark(), own = isOwner(), all = codexIds();
  const acc = s.forks > 0 ? Math.round(100 * s.right / s.forks) + '%' : 'none yet';
  const box = (v, l) => '<div class="m-stat"><b>' + v + '</b><span>' + l + '</span></div>';
  let bests = '';
  for(const md of MODES){
    const b = m.best[md], t = m.medals[md], th = DL.MEDALS && DL.MEDALS[md];
    const nxt = Array.isArray(th) && t < th.length - 1 ? medalName(t + 1) + ' at ' + F(th[t + 1]) : 'Every medal earned';
    const ms = makerScore(mk, md), won = !own && !!m.makerBeat[md];
    const mline = (ms > 0 ? (own ? 'Your mark ' : (md === 'daily' ? 'Maker today ' : 'Maker ')) + F(ms) + '. ' : '') + (won ? "Maker's medal earned" + (md === 'daily' ? ' on ' + m.makerBeat.daily : '') + '.' : '');
    bests += '<div class="m-best"><span class="m-best-n">' + E(shortName(md).toUpperCase()) + '</span><span class="m-best-v">' + medalHTML(t, 2) + (b > 0 ? F(b) : 'no run yet') + (won ? seal() : '') + '</span><span class="m-note">' + E(md === 'deep' && !owns(m, 'mode#deep') ? 'Locked' : nxt) + (mline ? '<span class="m-best-m">' + E(mline) + '</span>' : '') + '</span></div>';
  }
  let runs = []; try{ runs = DL.save.get().runs; }catch(e){}
  return sheet('Stats',
    '<div class="m-statgrid">' + box(F(s.lights), 'LIGHTS CAUGHT') + box(F(s.forks), 'FORKS TAKEN') + box(acc, 'RIGHT TURNS') + box(F(s.bestStreak), 'BEST STREAK') +
      box(F(s.walks), 'WALKS FINISHED') + box(F(s.days), 'DAYS PLAYED') + box(m.done.length + '/' + POOL.length, 'MISSIONS DONE') + box(metCount(m, all) + '/' + all.length, 'CREATURES MET') + '</div>' +
    '<h3 class="m-sub">PERSONAL BESTS</h3><div class="m-bests">' + bests + '</div>' +
    '<h3 class="m-sub">SIGHT OVER TIME</h3><div class="m-chart pix-s">' + sightChart(runs) + '</div><p class="m-note">Sight is how fast the evidence builds for you, as fitted on each Long Walk. It moves with your screen, your hand and your sleep.</p>' +
    '<h3 class="m-sub">TODAY\'S PATH</h3>' + (day ? '<div class="m-daily">' + gridHTML(day) + '<div class="m-daily-r"><span class="m-note">Today ' + F(day.score) + '. Paths walked: ' + F(s.dailyDays) + '</span>' + copyRow('daily', 'COPY RESULT') + '</div></div>' + copyBox()
      : '<p class="m-note">Not walked today. Paths walked so far: ' + F(s.dailyDays) + '. A missed day costs nothing.</p>'), 'm-sheet-stats');
}
function settingsHTML(){
  let s = { music:.6, sfx:.8 }; try{ s = DL.save.get().settings; }catch(e){}
  const row = (k, l) => '<label class="m-set"><span class="m-set-l">' + l + '</span><input type="range" min="0" max="100" step="5" value="' + Math.round(Math.max(0, Math.min(1, num(s[k], .7))) * 100) + '" data-set="' + k + '"><span class="m-set-v" data-val="' + k + '">' + Math.round(num(s[k], .7) * 100) + '</span></label>';
  return sheet('Settings', row('music', 'MUSIC') + row('sfx', 'EFFECTS') +
    '<p class="m-note">Sound starts after your first click or key press. The sound button above the game mutes everything.</p>' +
    (recState() != null ? '<h3 class="m-sub">YOUR DATA</h3>' + recHTML() : '') +
    '<h3 class="m-sub">START OVER</h3><p class="m-note">Clearing your runs and resetting your progress both live in Your dataset.</p>' +
    '<div class="m-row"><button type="button" class="btn small" data-act="open" data-panel="data">YOUR DATASET</button></div>', 'm-sheet-set');
}
/* The latest fitted model as one line of JSON: the four numbers, the creature it read as, and the game version. */
function fitJSON(){
  let runs = []; try{ runs = DL.save.get().runs; }catch(e){}
  const fin = v => typeof v === 'number' && isFinite(v);
  /* 2.3: the player's model is the reading pooled over the last counted walks, when the game has one */
  try{ if(gameFn('reading')){ const rd = DL.game.reading(), f = isObj(rd) && isObj(rd.fit) ? rd.fit : null;
    if(f && fin(f.k) && f.k > 0 && fin(f.A1) && fin(f.A2) && fin(f.tR))
      return JSON.stringify({ game:'driftlight', version:String(DL.VERSION || ''), creature:(typeof rd.beast === 'string' && has(creatures(), rd.beast)) ? rd.beast : null, walks:int(rd.walks), k:f.k, A1:f.A1, A2:f.A2, tR:f.tR }); } }catch(e){}
  for(let i = (Array.isArray(runs) ? runs.length : 0) - 1; i >= 0; i--){
    const r = runs[i];
    if(runOut(r)) continue;
    if(isObj(r) && fin(r.k) && r.k > 0 && fin(r.A1) && fin(r.A2) && fin(r.tR))
      return JSON.stringify({ game:'driftlight', version:String(DL.VERSION || ''), creature:(typeof r.beast === 'string' && has(creatures(), r.beast)) ? r.beast : null, k:r.k, A1:r.A1, A2:r.A2, tR:r.tR });
  }
  return '';
}
function sizeText(b){ return b < 1024 ? F(b) + ' B' : b < 102400 ? (b / 1024).toFixed(1) + ' KB' : b < 1048576 ? F(b / 1024) + ' KB' : (b / 1048576).toFixed(1) + ' MB'; }
/* How far the dataset has grown, against what each size is good for. */
function milesHTML(forks){
  const next = MILES.find(x => forks < x[0]), top = MILES[MILES.length - 1];
  const f = next ? Math.max(0, Math.min(1, forks / next[0])) : 1;
  const head = next ? '<b>' + F(forks) + ' of ' + F(next[0]) + ' forks.</b> ' + (forks === 0 ? 'One Long Walk makes the first sixty.' : F(next[0] - forks) + ' to go.')
                    : '<b>' + F(forks) + ' forks.</b> Past ' + F(top[0]) + ': ' + E(top[1]) + '.';
  return '<div class="m-mile"><p class="m-mile-h">' + head + '</p><div class="meter-bar m-mile-bar" role="img" aria-label="' + E(next ? F(forks) + ' of ' + F(next[0]) + ' forks' : F(forks) + ' forks') + '"><i style="width:' + (f * 100).toFixed(1) + '%"></i></div>' +
    '<ul class="m-mile-l">' + MILES.map(x => { const done = forks >= x[0], cur = x === next;
      return '<li class="' + (done ? 'm-mile-done' : cur ? 'm-mile-next' : '') + '"><span class="m-mile-c">' + (done ? ico('check', 2, '#4c9a4f') : '') + '</span><b>' + F(x[0]) + '</b><span>' + E(x[1]) + (done ? '<span class="sr"> (reached)</span>' : cur ? '<span class="sr"> (next)</span>' : '') + '</span></li>'; }).join('') + '</ul></div>';
}
/* 2.3: the recording switch. A button, not a checkbox, so the pixel kit styles it and nothing here is a form. */
function recHTML(){
  const on = recState(); if(on == null) return '';
  return '<div class="m-rec' + (on ? '' : ' m-rec-off') + '"><div class="m-rec-r"><span class="m-set-l" id="m-rec-l">RECORD MY RUNS</span>' +
    '<button type="button" class="m-switch pix-s' + (on ? ' m-switch-on' : '') + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-labelledby="m-rec-l" data-act="record"><i aria-hidden="true"></i><b>' + (on ? 'ON' : 'OFF') + '</b></button></div>' +
    '<p class="m-note">' + REC_NOTE + '</p></div>';
}
/* 2.3: every stored run, newest first, each with leave out / put back and delete */
function runsHTML(list){
  if(!list) return '';
  const canOut = gameFn('excludeRun'), canDel = gameFn('deleteRun'), outN = list.filter(r => r.excluded).length;
  const head = '<h3 class="m-sub">YOUR RUNS</h3>';
  if(!list.length) return head + '<p class="m-note m-runs-c">No runs stored yet. ' + (recState() === false ? 'Recording is off.' : 'Finish a run and it shows up here.') + '</p>';
  const rows = list.map((r, i) => {
    const bits = [dayText(r.day, r.hour), F(r.forks) + (r.forks === 1 ? ' fork' : ' forks')]; if(r.score != null) bits.push(F(r.score) + (r.score === 1 ? ' light' : ' lights'));
    return '<li class="m-run' + (r.excluded ? ' m-run-out' : '') + '" data-run="' + E(r.id) + '"><span class="m-run-t" id="m-run-' + i + '"><b class="m-run-n">' + E(r.mode ? shortName(r.mode).toUpperCase() : 'RUN') + '</b>' +
      (r.aborted ? '<span class="chip m-chip-dim">LEFT EARLY</span>' : '') + (r.excluded ? '<span class="chip m-chip-out">LEFT OUT</span>' : '') + '<span class="m-run-m">' + E(bits.filter(Boolean).join(' · ')) + '</span></span>' +
      ((canOut || canDel) ? '<span class="m-run-a">' +
        (canOut ? '<button type="button" class="btn small m-run-b" data-act="runout" data-id="' + E(r.id) + '" aria-describedby="m-run-' + i + '">' + (r.excluded ? 'PUT BACK' : 'LEAVE OUT') + '</button>' : '') +
        (canDel ? '<button type="button" class="btn small m-run-b" data-act="rundel" data-id="' + E(r.id) + '" aria-describedby="m-run-' + i + '">DELETE</button>' : '') + '</span>' : '') + '</li>';
  }).join('');
  return head + '<p class="m-note m-runs-c"><b>' + F(list.length) + (list.length === 1 ? ' run' : ' runs') + ' stored, newest first.' + (outN ? ' ' + F(outN) + ' left out.' : '') + '</b>' +
    (canOut ? ' ' + LEAVE_NOTE : '') + (canDel ? ' Deleting a run cannot be undone.' : '') + '</p>' +
    '<div class="m-runs-w"><ul class="m-runs" tabindex="0" aria-label="Stored runs">' + rows + '</ul></div>';     /* the wrapper keeps the grid row open: a scrolling box alone would be sized to nothing */
}
function dataHTML(){
  let n = null, forks = null, kept = null, bytes = null, perRun = false;
  try{ if(DL.trace && DL.trace.count) n = int(DL.trace.count()); }catch(e){ n = null; }
  try{ if(n != null && DL.trace.forks) forks = int(DL.trace.forks()); }catch(e){ forks = null; }
  try{ if(typeof DL.save.ok === 'function') kept = DL.save.ok() === true; }catch(e){ kept = false; }
  try{ if(typeof DL.save.bytes === 'function'){ const b = DL.save.bytes(); if(typeof b === 'number' && isFinite(b) && b >= 0) bytes = b; } }catch(e){ bytes = null; }
  try{ if(n > 0) perRun = String(DL.trace.exportText()).split('\n').length <= n; }catch(e){ perRun = false; }
  const model = fitJSON(), list = runList(), stored = list ? list.length : n;       /* stored counts left-out runs too */
  const box = (v, l) => '<div class="m-stat"><b>' + v + '</b><span>' + l + '</span></div>';
  const status = kept == null ? '' : kept
    ? '<p class="m-save m-save-ok">' + ico('save', 2, '#4c9a4f') + '<span>Saved in this browser.</span></p>'
    : '<p class="m-save m-save-no">' + ico('save', 2, '#de5a3c') + '<span>This browser is not keeping data here. Progress will be lost when you close the page.</span></p>';
  const where = (kept === false
    ? '<p>When it can, Driftlight keeps your progress and the run record in this browser only, on this device. Nothing is sent anywhere.</p>'
    : '<p>Your progress and the run record are kept in this browser only, on this device, and are not sent anywhere. Clearing site data or switching device starts fresh.</p>') +
    (isOwner() ? "<p>You are the maker here, so your best scores, your model and your creature are published as the maker's mark for visitors to race.</p>" : '');
  const counts = '<div class="m-statgrid m-statgrid-3">' + box(n == null ? '0' : F(n), n === 1 ? 'RUN RECORDED' : 'RUNS RECORDED') + (forks != null ? box(F(forks), forks === 1 ? 'FORK RECORDED' : 'FORKS RECORDED') : '') + (bytes != null ? box(E(sizeText(bytes)), 'KEPT HERE') : '') + '</div>' +
    (n == null ? '<p class="m-note">The run recorder is not loaded, so no runs are being recorded.</p>' : '');
  const btns = '<div class="m-row m-data-acts">' +
    '<button type="button" class="btn small" data-act="copy" data-what="trace"' + (n ? '' : ' disabled') + '>COPY MY RUNS</button>' +
    '<button type="button" class="btn small" data-act="copy" data-what="model"' + (model ? '' : ' disabled') + '>COPY MY MODEL</button>' +
    '<button type="button" class="btn small" data-act="cleartrace"' + (stored ? '' : ' disabled') + '>CLEAR MY RUNS</button>' +
    '<button type="button" class="btn small" data-act="reset">RESET ALL PROGRESS</button></div>' + copyBox() +
    '<p class="m-note">' + (model ? '' : 'Your model appears after your first finished Long Walk. ') + 'Clearing and resetting cannot be undone.</p>';
  /* what the record is good for, and where the page explains more (only when the page has that section) */
  let guide = false; try{ guide = !!(DL.science && DL.science.html); }catch(e){ guide = false; }
  const uses = '<h3 class="m-sub">WHAT YOU CAN DO WITH IT</h3><ul class="m-uses">' +
    '<li>Fit your own model outside the game, with error bars.</li>' +
    '<li>Test yourself: rested against tired, morning against night, coffee against none. See which of your four numbers moves.</li>' +
    '<li>Swap files with a friend and compare.</li>' +
    '<li>Replay the exact swarm you saw on any fork. Every fork stores the seed that made it.</li>' +
    '<li>Train a small program to predict your next choice and time, or run an AI agent through the same forks and see how human its trade-off between speed and accuracy looks.</li></ul>' +
    (guide ? '<p class="m-note"><button type="button" class="m-link m-linkb" data-act="open" data-panel="science" data-tab="data">The field guide and a starter script are in The Science, under Your Data.</button></p>' : '');
  const format = '<p class="m-note">The record is plain JSON Lines, ' + (perRun ? 'one line per run' : 'one line for each run and one for each fork in it') + ', and the format is described in the project\'s notes. ' +
    'This browser keeps the most recent 60 runs at most, and no more than about 2,900 forks, so copy the record out now and then if you want all of it.</p>';
  return sheet('Your dataset', status + where + recHTML() + counts + (forks != null ? milesHTML(forks) : '') + btns + runsHTML(list) + uses + format, 'm-sheet-data');
}
function scienceHTML(){ let body = ''; try{ body = DL.science && DL.science.html ? DL.science.html() : ''; }catch(e){ body = ''; } return sheet('The science', body || '<p>The explanation could not be loaded.</p>', 'm-sheet-sci'); }
function modelHTML(){ let body = ''; try{ body = DL.science && DL.science.modelHTML ? DL.science.modelHTML() : ''; }catch(e){ body = ''; } return sheet('Your model', body || '<p>Your model could not be loaded.</p>', 'm-sheet-sci'); }
const PANELS = { how:howHTML, codex:codexHTML, wardrobe:wardrobeHTML, stats:statsHTML, settings:settingsHTML, data:dataHTML, science:scienceHTML, model:modelHTML };

function show(name){
  try{
    if(name === 'hub'){
      const m = st(); let won = [];
      if(!run.open){ won = checkMaker(m); if(won.length || won.cleared) persist(); }     /* the mark may have loaded since the last run */
      if(isNew(m) && !fullMenu) mount(titleHTML(), 'title'); else mount(hubHTML(), 'hub');
      announceMaker(won, true);
    }
    else if(name === 'summary'){
      mount(summaryHTML(), 'summary'); fitSummary();
      if(last && last.makerNew.length && !last.makerToast){ last.makerToast = true; last.makerNew.forEach(md => toast("MAKER'S MEDAL", 'You passed the maker on ' + modeName(md) + '.', 'maker')); }
    }
    else if(PANELS[name]){ mount(PANELS[name](), name); if(name === 'wardrobe') drawPreview(); if(name === 'science'){ try{ if(DL.science && DL.science.mounted) DL.science.mounted(elOverlay); }catch(e){} } if(name === 'model'){ try{ if(DL.science && DL.science.modelMounted) DL.science.modelMounted(elOverlay); }catch(e){} } }
    if(name === 'summary') requestFill();
  }catch(e){ try{ console.error('[driftlight] meta screen ' + name, e); }catch(_){} }
}
/* A run that earns everything at once can be taller than a phone screen. Drop the least important lines,
   one step at a time, until the buttons are back in view. */
function fitSummary(){
  try{
    const sc = elOverlay.querySelector('.m-sumwrap'), sum = sc && sc.querySelector('.m-sum'); if(!sum) return;
    for(const c of ['m-tight1', 'm-tight2', 'm-tight3', 'm-tight4']){ if(sc.scrollHeight <= sc.clientHeight + 1) break; sum.classList.add(c); }
  }catch(e){}
}
function requestFill(){
  const go = () => { if(!elOverlay) return; elOverlay.querySelectorAll('[data-fill]').forEach(i => { i.style.width = i.getAttribute('data-fill') + '%'; }); };
  try{ requestAnimationFrame(() => requestAnimationFrame(go)); }catch(e){ go(); }
  setTimeout(go, 120);
}

/* ---------- input ---------- */
function copyText(text, btn){
  const root = btn.closest('.m-sheet, .m-sum') || elOverlay;
  const reveal = () => { const box = root.querySelector('.m-copybox'); if(!box) return; box.hidden = false; const ta = box.querySelector('textarea'); ta.value = text; try{ ta.focus(); ta.select(); }catch(e){} };
  const done = () => { const old = btn.textContent; btn.textContent = 'COPIED'; setTimeout(() => { if(btn.isConnected) btn.textContent = old; }, 1400); };
  try{
    if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, reveal);
    else reveal();
  }catch(e){ reveal(); }
}
function startMode(md){
  if(MODES.indexOf(md) < 0) md = 'walk';
  if(md === 'deep' && !M.unlocked('mode:deep')) return;
  fullMenu = false;
  try{ if(DL.audio && DL.audio.unlock) DL.audio.unlock(); }catch(e){}
  if(DL.game && DL.game.start){ DL.game.start(md); M.hide(); }
}
function twoStep(btn, key, ask, fn){
  if(armed[key]){ armed[key] = false; fn(); return; }
  armed[key] = true; const old = btn.textContent; btn.textContent = ask; btn.classList.add('m-warn');
  setTimeout(() => { if(armed[key]){ armed[key] = false; if(btn.isConnected){ btn.textContent = old; btn.classList.remove('m-warn'); } } }, 4000);
}
/* re-rendering a screen should not move a keyboard user: remember which control had focus and give it back */
function focusKey(){
  const a = document.activeElement; if(!a || !elOverlay || !elOverlay.contains(a) || !a.getAttribute) return null;
  let sel = ''; ['data-act', 'data-mode', 'data-panel', 'data-who', 'data-id'].forEach(k => { const v = a.getAttribute(k); if(v && /^[\w-]+$/.test(v)) sel += '[' + k + '="' + v + '"]'; });
  return sel || null;
}
function refocus(sel){ if(!sel || !elOverlay) return; try{ const b = elOverlay.querySelector(sel); if(b) b.focus({ preventScroll:true }); }catch(e){} }
/* 2.3: the data changed (a run left out, put back or deleted, the recording switch): redraw what shows it and
   keep the player where they were. dataSeen lets a click know the game already told us. */
let dataSeen = false;
function redraw(){
  if(!elOverlay || elOverlay.hidden) return;
  if(screen === 'data' || screen === 'settings' || screen === 'stats'){
    const k = focusKey(), y = sheetY(), b = elOverlay.querySelector('.m-runs'), y2 = b ? b.scrollTop : 0;
    show(screen); sheetY(y); const b2 = elOverlay.querySelector('.m-runs'); if(b2) b2.scrollTop = y2; refocus(k);
  }
  else if(screen === 'hub'){ const k = focusKey(); show('hub'); refocus(k); }
  else if(screen === 'summary') syncLeave();
}
function runBtn(act, id){ return Array.from(elOverlay.querySelectorAll('[data-act="' + act + '"]')).find(b => b.getAttribute('data-id') === id) || null; }
function resetAll(){
  let keep = null; try{ keep = Object.assign({}, DL.save.get().settings); }catch(e){}
  try{ if(typeof DL.save.reset === 'function') DL.save.reset(); else { const s = DL.save.get(); s.meta = {}; s.runs = []; } }catch(e){}
  try{ DL.save.update(s => { if(keep && isObj(s.settings)) Object.assign(s.settings, keep); }); }catch(e){}
  normed = null; st(); persist(); run = blankRun({}); last = null; fullMenu = false; show('hub');
}
/* the scroll position of an open sheet: read it, or put it back after a redraw */
function sheetY(y){ const box = elOverlay && elOverlay.querySelector('.m-sheet-b'); if(!box) return 0; if(typeof y === 'number') box.scrollTop = y; return box.scrollTop || 0; }
/* codex: stay where the player was, then bring the detail into view if it is below the fold */
function revealDetail(y){
  const box = elOverlay && elOverlay.querySelector('.m-sheet-b'), det = elOverlay && elOverlay.querySelector('.m-det'); if(!box) return;
  box.scrollTop = y || 0;
  try{ if(det){ const br = box.getBoundingClientRect(), dr = det.getBoundingClientRect(); if(dr.top > br.bottom - 96) box.scrollTop += Math.min(dr.bottom - br.bottom + 6, dr.top - br.top - 6); } }catch(e){}
}
function onClick(ev){
  const btn = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
  if(!btn || btn.disabled || !elOverlay.contains(btn)) return;
  const act = btn.getAttribute('data-act');
  if(screen === 'summary' && act !== 'copy' && Date.now() - shownAt < 350) return;   /* a stray tap from the run must not skip the results */
  if(act !== 'play') sfx('ui');
  if(act === 'play') startMode(btn.getAttribute('data-mode'));
  else if(act === 'open'){ codexPick = false; show(btn.getAttribute('data-panel')); }
  else if(act === 'back'){ codexPick = false; show('hub'); }
  else if(act === 'intro'){ try{ DL.game.intro(); }catch(e){} }
  else if(act === 'fullmenu'){ fullMenu = true; show('hub'); }
  else if(act === 'shadow'){
    const who = btn.getAttribute('data-who');
    if(who === 'guide'){
      /* a guide is picked in the codex: open it on the creature being followed, or the one saved for next time */
      const sh = shadowState(); codexSel = (sh && sh.guide) || (gridIds().indexOf('STAG') >= 0 ? 'STAG' : gridIds()[0]) || null; codexPick = true;
      show('codex'); revealDetail(0);
      const gb = elOverlay.querySelector('.m-guide-b'); if(gb){ try{ gb.focus({ preventScroll:true }); }catch(e){} }
      return;
    }
    try{ if(SHADOWS.indexOf(who) >= 0 && DL.game && DL.game.setShadow) DL.game.setShadow(who); }catch(e){}
    show('hub'); refocus('[data-act="shadow"][data-who="' + (SHADOWS.indexOf(who) >= 0 ? who : 'off') + '"]');
  }
  else if(act === 'guide'){
    const id = btn.getAttribute('data-id'); let set = false;
    if(canGuide(id)){ try{ DL.game.setShadow('guide', id); const i = DL.game.shadowInfo(); set = isObj(i) && i.who === 'guide' && (i.guide == null || i.guide === id); }catch(e){ set = false; } }
    if(set){ const m = st(); m.lastMode = 'walk'; persist(); codexPick = false; show('hub'); toast('YOUR GUIDE', 'You will walk with ' + theName(id) + '.', 'guide'); }
    else { const y = sheetY(); show('codex'); sheetY(y); }
  }
  else if(act === 'form'){
    const id = btn.getAttribute('data-id') || null, m = st(), from = screen === 'codex' ? 'codex' : 'wardrobe';
    let set = false;
    if(canForm() && (id === null || m.codex[id])){ try{ DL.game.setShadowForm(id); set = curForm(m) === id; }catch(e){ set = false; } }
    const y = sheetY(); show(from); sheetY(y);
    const on = elOverlay.querySelector(from === 'codex' ? '.m-guide-b' : '.m-item-form.m-item-on'); if(on){ try{ on.focus({ preventScroll:true }); }catch(e){} }
    if(set && from === 'codex') toast('SHADOW FORM', 'Your shadow now walks as ' + theName(id) + '.', 'guide');
  }
  else if(act === 'dataset'){
    /* the page's own section about the dataset: scroll the page there */
    ev.preventDefault();
    try{ const el = document.getElementById('dataset'); if(el){ let calm = false; try{ calm = matchMedia('(prefers-reduced-motion: reduce)').matches; }catch(e){} el.scrollIntoView({ behavior:calm ? 'auto' : 'smooth', block:'start' }); } }catch(e){}
  }
  else if(act === 'menu'){ if(DL.game && DL.game.hub){ try{ DL.game.hub(); }catch(e){ show('hub'); } if(screen !== 'hub') show('hub'); } else show('hub'); }
  else if(act === 'reading'){ try{ if(DL.game && DL.game.showReading) DL.game.showReading(); }catch(e){} }
  else if(act === 'codex'){
    codexSel = btn.getAttribute('data-id');
    const y = sheetY();
    show('codex'); revealDetail(y);
    const b = elOverlay.querySelector('.m-cell-on');
    if(b){ try{ b.focus({ preventScroll:true }); }catch(e){} }
  }
  else if(act === 'equip'){
    const kind = btn.getAttribute('data-kind'), id = btn.getAttribute('data-id');
    if(M.unlocked(kind + ':' + id)){ const m = st(); m.equip[kind] = id; persist(); DL.emit('equip', M.equipped()); }
    const y = (elOverlay.querySelector('.m-sheet-b') || {}).scrollTop || 0;
    show('wardrobe'); const b2 = elOverlay.querySelector('.m-sheet-b'); if(b2) b2.scrollTop = y;
    const on = elOverlay.querySelector('[data-kind="' + kind + '"].m-item-on'); if(on){ try{ on.focus({ preventScroll:true }); }catch(e){} }
  }
  else if(act === 'copy'){
    let text = '';
    const what = btn.getAttribute('data-what');
    if(what === 'trace'){ try{ text = DL.trace.exportText(); }catch(e){ text = ''; } }
    else if(what === 'model') text = fitJSON();
    else { const m = st(), k = (last && screen === 'summary') ? last.day : today(), rec = m.daily[k] || m.daily[today()]; if(rec) text = shareText(m.daily[k] ? k : today(), rec); }
    if(text) copyText(text, btn);
  }
  else if(act === 'leave'){
    const L = last;
    if(L && L.id && gameFn('excludeRun')){ const want = !L.out; try{ DL.game.excludeRun(L.id, want); L.out = want; }catch(e){} syncLeave(); refocus('[data-act="leave"]'); }
  }
  else if(act === 'record'){
    const on = recState();
    if(on != null){ dataSeen = false; try{ DL.trace.setEnabled(!on); }catch(e){} if(!dataSeen) redraw(); refocus('[data-act="record"]'); }
  }
  else if(act === 'runout'){
    const id = btn.getAttribute('data-id'), r = (runList() || []).find(x => x.id === id);
    if(r && gameFn('excludeRun')){ dataSeen = false; try{ DL.game.excludeRun(id, !r.excluded); }catch(e){} if(!dataSeen) redraw(); const b = runBtn('runout', id); if(b){ try{ b.focus({ preventScroll:true }); }catch(e){} } }
  }
  else if(act === 'rundel'){
    const id = btn.getAttribute('data-id');
    twoStep(btn, 'del:' + id, 'TAP AGAIN', () => {
      if(!gameFn('deleteRun')) return;
      /* focus moves to the run that takes this one's place */
      const ids = (runList() || []).map(x => x.id), at = ids.indexOf(id), next = at < 0 ? null : (ids[at + 1] || ids[at - 1] || null);
      dataSeen = false; try{ DL.game.deleteRun(id); }catch(e){} if(!dataSeen) redraw();
      const b = (next && runBtn('rundel', next)) || elOverlay.querySelector('.m-runs') || elOverlay.querySelector('[data-act="back"]'); if(b){ try{ b.focus({ preventScroll:true }); }catch(e){} }
    });
  }
  else if(act === 'cleartrace') twoStep(btn, 'trace', 'TAP AGAIN TO CLEAR', () => { try{ DL.trace.clear(); }catch(e){} show('data'); });
  else if(act === 'reset') twoStep(btn, 'reset', 'TAP AGAIN TO ERASE', resetAll);
}
function onInput(ev){
  const t = ev.target; if(!t || !t.getAttribute) return;
  const k = t.getAttribute('data-set'); if(k !== 'music' && k !== 'sfx') return;
  const v = Math.max(0, Math.min(1, (+t.value || 0) / 100));
  const out = elOverlay.querySelector('[data-val="' + k + '"]'); if(out) out.textContent = Math.round(v * 100);
  try{ DL.save.update(s => { s.settings[k] = v; }); }catch(e){}
  try{ if(DL.audio && DL.audio.volume){ const s = DL.save.get().settings; DL.audio.volume({ music:s.music, sfx:s.sfx }); } }catch(e){}
  if(k === 'sfx' && ev.type === 'change') sfx('ui');
}
function onKey(ev){
  if(!elOverlay || elOverlay.hidden || !screen) return;
  if(ev.metaKey || ev.ctrlKey || ev.altKey) return;
  const k = ev.key, ae = document.activeElement, tag = ae && ae.tagName;
  if(k === 'Escape'){ if(screen !== 'hub' && screen !== 'summary' && screen !== 'title'){ ev.preventDefault(); show('hub'); } return; }
  if(tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return;
  const prim = elOverlay.querySelector('[data-primary]');
  if(k === 'Enter' || k === ' ' || k === 'Spacebar'){
    if((tag === 'BUTTON' || tag === 'A') && elOverlay.contains(ae)) return;      /* the focused button or link handles it itself */
    if(ev.repeat || !prim || prim.disabled) return;
    ev.preventDefault(); prim.click();
  } else if((k === 'r' || k === 'R') && screen === 'summary' && !ev.repeat && prim && !prim.disabled){ ev.preventDefault(); prim.click(); }
}

/* ---------- public API ---------- */
const M = DL.meta = {};
let inited = false;
function equippedOf(m){
  const out = {};
  ['cloak', 'lantern'].forEach(kind => { const list = items(kind), id = m.equip[kind]; out[kind] = (id && list.some(x => x.id === id) && M.unlocked(kind + ':' + id)) ? id : list[0].id; });
  const b = m.equip.biome; out.biome = (b && DEEP_BIOMES.indexOf(b) >= 0 && M.unlocked('biome:' + b)) ? b : 'wood';
  return out;
}
M.init = function(o){
  o = o || {};
  elOverlay = o.overlay || elOverlay || document.getElementById('overlay');
  elToasts = o.toasts || elToasts || document.getElementById('toasts');
  if(inited) return;
  inited = true;
  try{ st(); }catch(e){}
  ['run:start', 'stage:start', 'fork', 'miss', 'flame', 'mult', 'fever', 'stage:end', 'run:end', 'run:abort'].forEach(n => {
    DL.on(n, e => { try{ onEvent(n, e); }catch(err){ normed = null; try{ console.error('[driftlight] meta ' + n, err); }catch(_){} } });
  });
  /* the maker's mark arrives late and can change: redraw the screens that show it */
  DL.on('maker:ready', () => { try{ if(!elOverlay || elOverlay.hidden) return; if(screen === 'hub' || screen === 'title' || screen === 'stats'){ const k = focusKey(); show(screen === 'stats' ? 'stats' : 'hub'); refocus(k); } }catch(err){ try{ console.error('[driftlight] meta maker:ready', err); }catch(_){} } });
  DL.on('attract', e => { try{ onAttract(e); }catch(err){} });
  DL.on('data:change', () => { dataSeen = true; try{ redraw(); }catch(err){ try{ console.error('[driftlight] meta data:change', err); }catch(_){} } });
  if(elOverlay){ elOverlay.addEventListener('click', onClick); elOverlay.addEventListener('input', onInput); elOverlay.addEventListener('change', onInput); }
  document.addEventListener('keydown', onKey);
};
M.showHub = function(){ if(!inited) M.init(); show('hub'); };
M.showSummary = function(result){
  if(!inited) M.init();
  try{
    if(isObj(result) && (!last || last.sig !== sigOf(result))) onEvent('run:end', result);
    else if(isObj(result) && last && !last.id && runId(result.id)) Object.assign(last, extras(result));     /* the event came without the 2.3 fields */
  }catch(e){ try{ console.error('[driftlight] meta summary', e); }catch(_){} }
  if(last) show('summary'); else show('hub');
};
M.hide = function(){ if(!elOverlay) elOverlay = document.getElementById('overlay'); if(elOverlay){ elOverlay.hidden = true; elOverlay.innerHTML = ''; } screen = null; };
M.unlocked = function(id){
  try{
    const m = st(), s = String(id), i = s.indexOf(':'), kind = i < 0 ? s : s.slice(0, i), v = i < 0 ? '' : s.slice(i + 1);
    if(kind === 'mode') return v === 'deep' ? owns(m, 'mode#deep') : (v === 'walk' || v === 'daily');
    if(kind === 'cloak' || kind === 'lantern'){
      const n = items(kind).findIndex(x => x.id === v);
      if(n < 0) return false; if(n === 0) return true;
      return n > MAX_SLOT[kind] ? m.rank >= RANKS.length : owns(m, kind + '#' + n);
    }
    if(kind === 'biome') return (v === 'rain' || v === 'snow') ? owns(m, 'biome#' + v) : BASE_BIOMES.indexOf(v) >= 0;
  }catch(e){}
  return false;
};
let eqHit = null;
M.equipped = function(){
  try{
    const m = st(), ic = items('cloak'), il = items('lantern');      /* the game asks every frame, so this is cached */
    if(eqHit && eqHit.m === m && eqHit.ver === ver && eqHit.ic === ic && eqHit.il === il) return eqHit.val;
    eqHit = { m, ver, ic, il, val:equippedOf(m) };
    return eqHit.val;
  }catch(e){ return { cloak:FB_ITEMS.cloak[0].id, lantern:FB_ITEMS.lantern[0].id, biome:'wood' }; }
};
M.best = function(md){ try{ return int(st().best[md]); }catch(e){ return 0; } };
M.dailyDone = function(){ try{ return !!st().daily[today()]; }catch(e){ return false; } };

/* For the test page only. */
M._dev = {
  pool:POOL.map(d => ({ id:d.id, tier:d.tier, stars:d.stars, goal:d.goal, text:d.text, req:d.req || null })),
  ranks:RANKS.map(r => ({ title:r.title, at:r.at, unlock:r.unlock })),
  state(){ normed = null; return st(); },
  last(){ return last; },
  screen(){ return screen; },
  force(ids){ const m = st(); m.missions = ids.slice(0, 3).map(id => ({ id, p:0, c:0 })); m.done = m.done.filter(x => ids.indexOf(x) < 0); persist(); return st().missions.map(a => a && a.id); },
  shareText(day){ const m = st(), k = day || today(); return m.daily[k] ? shareText(k, m.daily[k]) : ''; },
  fitJSON, isNew(){ return isNew(st()); }, toasts(){ return toastLog.slice(); }, menu(v){ fullMenu = !!v; }, settle(){ shownAt = 0; },
  offered(id){ const d = BYID[id], m = st(); if(!d || (d.req && !owns(m, 'mode#' + d.req))) return false; try{ return d.ok ? !!d.ok(m) : true; }catch(e){ return false; } }, shadowLine(score, mode, shadow, beast){ return shadowLine({ score, mode, beast:beast || null, shadow:shadowOf({ shadow }) }); }, oneStep
};
})(window.DL = window.DL || {});
