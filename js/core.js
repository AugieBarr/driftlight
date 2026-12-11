/* Driftlight core: event bus, seeded rng, save store, shared constants. Loaded first. */
(function(DL){
'use strict';

/* ---------- bus ---------- */
const subs = {};
DL.on = function(name, fn){ (subs[name] = subs[name] || []).push(fn); return () => { const a = subs[name]; const i = a.indexOf(fn); if(i >= 0) a.splice(i, 1); }; };
DL.emit = function(name, payload){ const a = subs[name]; if(!a) return; for(const fn of a.slice()){ try{ fn(payload); }catch(e){ try{ console.error('[driftlight] listener for ' + name, e); }catch(_){} } } };

/* ---------- small maths ---------- */
DL.clamp = (v, a, b) => v < a ? a : v > b ? b : v;
DL.lerp = (a, b, t) => a + (b - a) * t;
DL.rng = function(seed){ let a = (seed >>> 0) || 0x9e3779b9; return function(){ a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
DL.hash = function(str){ let h = 2166136261 >>> 0; for(let i = 0; i < str.length; i++){ h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
DL.gauss = function(r){ r = r || Math.random; let u = 0; while(!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.2831853 * r()); };
DL.shuffle = function(a, r){ r = r || Math.random; for(let i = a.length - 1; i > 0; i--){ const j = (r() * (i + 1)) | 0; const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
DL.esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
DL.fmt = n => Math.round(n).toLocaleString('en-US');

DL.reduced = false;
try{ DL.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches; }catch(e){}

DL.todayKey = function(d){ d = d || new Date(); const p = n => (n < 10 ? '0' : '') + n; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };

/* ---------- save ---------- */
const KEY = 'driftlight.v2', OLD = 'driftlight.v1';
function fresh(){ return { v:2, settings:{ music:.6, sfx:.8, muted:false }, runs:[], meta:{} }; }
let cache = null;
function read(){
  let s = null;
  try{ s = JSON.parse(localStorage.getItem(KEY)); }catch(e){ s = null; }
  if(!s || typeof s !== 'object' || s.v !== 2){
    s = fresh();
    try{ const o = JSON.parse(localStorage.getItem(OLD)); if(o && Array.isArray(o.runs)) s.runs = o.runs.map(r => ({ t:r.t, mode:'walk', score:r.score || 0, forks:65, right:null, k:r.k, A1:r.A1, A2:r.A2, tR:r.tR, beast:r.beast })); }catch(e){}
  }
  const f = fresh();
  s.settings = Object.assign(f.settings, s.settings || {});
  if(!Array.isArray(s.runs)) s.runs = [];
  if(!s.meta || typeof s.meta !== 'object') s.meta = {};
  return s;
}
DL.save = {
  get(){ return cache || (cache = read()); },
  update(fn){ const s = DL.save.get(); try{ fn(s); }catch(e){ try{ console.error('[driftlight] save.update', e); }catch(_){} } try{ localStorage.setItem(KEY, JSON.stringify(s)); }catch(e){} return s; },
  reset(){ cache = fresh(); try{ localStorage.removeItem(KEY); }catch(e){} return cache; },
  /* True when this browser really keeps data: a probe is written and read back. */
  ok(){ try{ const k = 'driftlight.probe', v = String(Date.now() % 100000); localStorage.setItem(k, v); const got = localStorage.getItem(k) === v; localStorage.removeItem(k); return got; }catch(e){ return false; } },
  bytes(){ let n = 0; try{ for(const k of [KEY, 'driftlight.traces.v1']){ const v = localStorage.getItem(k); if(v) n += v.length; } }catch(e){} return n; }
};

/* ---------- shared content ---------- */
DL.MODES = {
  walk:  { name:'The Long Walk',  blurb:'Meadow, wood and hollow. About three minutes, and the wood reads how you decide.' },
  deep:  { name:'The Deep Wood',  blurb:'No end and no rest. Three flames. How far can you get?' },
  daily: { name:"Today's Path",   blurb:'Twenty-four forks, the same for everyone today. Your first try is the one that counts.' }
};

/* Rows are patience in the calm wood, columns are what the chase did to the bar. */
DL.CREATURES = {
  CAT:      { tier:'common', name:'The Cat',      line:'Patient while the wood is quiet. Quick the moment it is not.',      hint:'Take your time in the quiet wood, then let the chase speed you up.' },
  OWL:      { tier:'common', name:'The Owl',      line:'Waits for certainty, even with the dark at its heels.',             hint:'Take your time in the quiet wood and refuse to be hurried in the chase.' },
  TORTOISE: { tier:'epic', name:'The Tortoise', line:'Careful in the calm and more careful still when chased.',           hint:'Take your time in the quiet wood, then look even longer in the chase.' },
  OTTER:    { tier:'common', name:'The Otter',    line:'Easy going in the calm, quick and playful once the chase begins.',  hint:'Keep an even pace in the quiet wood, then speed up in the chase.' },
  STAG:     { tier:'common', name:'The Stag',     line:'The same steady stride, calm or chased.',                           hint:'Keep one even pace through both woods.' },
  HERON:    { tier:'rare', name:'The Heron',    line:'Unhurried in the calm. Goes very still when something follows.',    hint:'Keep an even pace in the quiet wood, then slow down in the chase.' },
  HARE:     { tier:'rare', name:'The Hare',     line:'Quick in the calm, quicker in the chase.',                          hint:'Answer fast in the quiet wood and faster in the chase.' },
  FOX:      { tier:'rare', name:'The Fox',      line:'Commits on a glimpse and rarely looks back.',                       hint:'Answer on your first impression, calm or chased.' },
  SPARROW:  { tier:'epic', name:'The Sparrow',  line:'Darts about in the calm, but looks twice when it matters.',         hint:'Answer fast in the quiet wood, then take more care in the chase.' }
};
DL.CREATURE_ORDER = ['CAT','OWL','TORTOISE','OTTER','STAG','HERON','HARE','FOX','SPARROW'];

/* Legends are earned by a feat, not read from the fit. The reading is still made and shown beside them. */
DL.CREATURES.DRAGON  = { tier:'legendary', legend:true, mode:'walk', name:'The Dragon',  line:'Sixty forks and barely a wrong step. The wood has no more to teach you.', hint:'Walk the whole Long Walk with no more than one wrong turn, and never let the Hollow catch you.' };
DL.CREATURES.PHOENIX = { tier:'legendary', legend:true, mode:'deep', name:'The Phoenix', line:'Down to one flame, and still it flew.', hint:'In the Deep Wood, fall to your last flame and still reach fork 40.' };
DL.LEGENDS = ['DRAGON', 'PHOENIX'];
/* Set from simulated players: a strong, patient one earns the Dragon about once in forty walks and the Phoenix
   about once in thirty-five runs; a typical one almost never. Not yet tuned on real people. */
DL.LEGEND_RULES = { DRAGON: { mode:'walk', wrong: 1 }, PHOENIX: { mode:'deep', forks: 40 } };
DL.CODEX_ORDER = DL.CREATURE_ORDER.concat(DL.LEGENDS);

/* Tiers say how uncommon a reading is. The nine are ranked by how often simulated diffusion players land on each
   (four in five land on a common one, about one in fourteen on an epic one). Not yet measured on real people. */
DL.TIERS = {
  common:    { name:'Common',    color:'#6f8f4e', ink:'#fff8e6' },
  rare:      { name:'Rare',      color:'#3d8fc9', ink:'#fff8e6' },
  epic:      { name:'Epic',      color:'#8f6ad8', ink:'#fff8e6' },
  legendary: { name:'Legendary', color:'#e39a1f', ink:'#3a2a1e' }
};
DL.TIER_ORDER = ['common', 'rare', 'epic', 'legendary'];
DL.tierOf = function(id){ const c = DL.CREATURES[id]; return c && DL.TIERS[c.tier] ? c.tier : 'common'; };

/* Score thresholds per mode: bronze, silver, gold, moon. Set from simulated diffusion players
   (DL.game.calibrate): bronze sits under a slow novice's median, silver near a typical player's,
   gold near an expert's, moon above the expert's median. Not yet tuned against real people. */
DL.MEDALS = { walk:[800, 1300, 1900, 2600], deep:[800, 1600, 2600, 3800], daily:[1200, 1700, 2050, 2350] };
DL.MEDAL_NAMES = ['Bronze','Silver','Gold','Moon'];
DL.medalFor = function(mode, score){ const t = DL.MEDALS[mode]; if(!t) return -1; let m = -1; for(let i = 0; i < t.length; i++) if(score >= t[i]) m = i; return m; };

/* Guides: one typical walker per grid creature, for the player to follow. Each sits in the middle of its cell.
   In simulation a walker with these numbers is read as its own creature 51 to 95 times in 100 (the middle
   column, "held", is the hardest to hit). The time a walker takes on a faint swarm is close to the square of
   its bar whatever its sight, which is why matching a guide's tempo moves your reading toward it. */
DL.GUIDES = {
  CAT:      { k:13, A1:1.12, A2:.69,  tR:.33 }, OWL:   { k:13, A1:1.12, A2:1.09, tR:.33 }, TORTOISE: { k:13, A1:1.0,  A2:1.32, tR:.33 },
  OTTER:    { k:13, A1:.72,  A2:.45,  tR:.33 }, STAG:  { k:13, A1:.72,  A2:.70,  tR:.33 }, HERON:    { k:13, A1:.72,  A2:.95,  tR:.33 },
  HARE:     { k:13, A1:.44,  A2:.27,  tR:.33 }, FOX:   { k:13, A1:.44,  A2:.43,  tR:.33 }, SPARROW:  { k:13, A1:.44,  A2:.58,  tR:.33 }
};

DL.VERSION = '2.3';
})(window.DL = window.DL || {});
