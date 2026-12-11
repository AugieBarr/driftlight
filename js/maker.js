/* Driftlight maker's mark: the owner's best scores and fitted model, kept in the artifact database so every
   signed-in visitor has a real mark to beat. Only the owner's page ever writes. Visitors only read.
   Everything here is optional: with no database (a local copy, a signed-out visitor) the module stays silent. */
(function(DL){
'use strict';
const PATH = 'maker/mark', DAY = /^\d{4}-\d{2}-\d{2}$/;
let db = null, ref = null, mark = null, owner = false, confirmed = false, writing = false, again = false, state = 'none';

const num = (v, lo, hi) => { v = +v; return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0; };
const int = v => Math.round(num(v, 0, 999999));
/* Whatever comes back from the database is treated as untrusted: numbers are clamped, ids must be known. */
function clean(d){
  if(!d || typeof d !== 'object') return null;
  const b = d.best && typeof d.best === 'object' ? d.best : {};
  const out = { best: { walk: int(b.walk), deep: int(b.deep), daily: null }, fit: null, beast: null, legends: [], day: null };
  if(b.daily && typeof b.daily === 'object' && DAY.test(b.daily.day) && int(b.daily.score) > 0) out.best.daily = { day: b.daily.day, score: int(b.daily.score) };
  const f = d.fit;
  if(f && typeof f === 'object'){ const k = num(f.k, .3, 150), A1 = num(f.A1, .12, 3), A2 = num(f.A2, .12, 3), tR = num(f.tR, .08, 1.2); if(+f.k > 0 && +f.A1 > 0 && +f.A2 > 0 && +f.tR > 0) out.fit = { k, A1, A2, tR }; }
  if(typeof d.beast === 'string' && DL.CREATURES[d.beast] && !DL.CREATURES[d.beast].legend) out.beast = d.beast;
  if(Array.isArray(d.legends)) out.legends = d.legends.filter(x => (DL.LEGENDS || []).indexOf(x) >= 0).slice(0, 4);
  if(DAY.test(d.day)) out.day = d.day;
  return (out.best.walk || out.best.deep || out.best.daily || out.fit) ? out : null;
}

function localBest(mode){ try{ if(DL.meta && DL.meta.best) return DL.meta.best(mode) || 0; }catch(e){} return DL.save.get().runs.filter(r => r.mode === mode).reduce((a, r) => Math.max(a, r.score || 0), 0); }
/* What the owner's own browser says the mark should be, merged with what is already stored so that playing on a
   second device never lowers it. */
function desired(){
  const s = DL.save.get(), runs = s.runs || [], today = DL.todayKey(), m = mark || { best: { walk: 0, deep: 0, daily: null }, fit: null, beast: null, legends: [] };
  const out = { v: 1, best: { walk: Math.max(m.best.walk, localBest('walk')), deep: Math.max(m.best.deep, localBest('deep')) }, legends: m.legends.slice(), day: today };
  const daily = runs.filter(r => r.mode === 'daily' && DL.todayKey(new Date(r.t)) === today)[0];
  if(daily && daily.score > 0) out.best.daily = { day: today, score: daily.score };
  else if(m.best.daily && m.best.daily.day === today) out.best.daily = m.best.daily;
  let fit = m.fit, beast = m.beast;
  let rdg = null; try{ rdg = DL.game && DL.game.reading ? DL.game.reading() : null; }catch(e){}
  if(rdg && rdg.fit){ fit = { k: +rdg.fit.k, A1: +rdg.fit.A1, A2: +rdg.fit.A2, tR: +rdg.fit.tR }; beast = rdg.beast || beast; }
  else for(let i = runs.length - 1; i >= 0; i--){ const r = runs[i]; if(r.mode === 'walk' && !r.x && r.k && r.A1 && r.A2 && r.tR){ fit = { k: +r.k, A1: +r.A1, A2: +r.A2, tR: +r.tR }; beast = r.beast || beast; break; } }
  if(fit) out.fit = fit; if(beast) out.beast = beast;
  for(const r of runs) if(r.legend && out.legends.indexOf(r.legend) < 0) out.legends.push(r.legend);
  return out;
}
const sig = d => { const c = clean(d); return c ? JSON.stringify([c.best, c.fit, c.beast, c.legends]) : ''; };

function maybeWrite(){
  if(!owner || !ref || !confirmed) return;
  if(writing){ again = true; return; }
  const want = desired();
  if(!sig(want) || sig(want) === (mark ? JSON.stringify([mark.best, mark.fit, mark.beast, mark.legends]) : '')) return;
  writing = true;
  ref.set(want).then(() => { writing = false; if(again){ again = false; maybeWrite(); } }, () => { writing = false; again = false; });
}
function announce(){ try{ DL.emit('maker:ready', { mark }); }catch(e){} }

DL.maker = {
  mark(){ return mark; },
  isOwner(){ return owner; },
  state(){ return state; },
  beaten(mode){
    if(!mark || owner) return false;
    if(mode === 'daily'){ const d = mark.best.daily; if(!d || d.day !== DL.todayKey()) return false; const mine = DL.save.get().runs.filter(r => r.mode === 'daily' && DL.todayKey(new Date(r.t)) === d.day)[0]; return !!mine && mine.score > d.score; }
    const m = mark.best[mode]; return m > 0 && localBest(mode) > m;
  }
};

(function init(){
  let c = null; try{ c = window.claude; }catch(e){}
  if(!c || typeof c.use !== 'function') return;
  state = 'loading';
  const giveUp = setTimeout(() => { if(state === 'loading'){ state = 'none'; announce(); } }, 10000);
  Promise.resolve().then(() => c.use('db')).then(d => {
    if(!d){ clearTimeout(giveUp); state = 'none'; return; }
    db = d; ref = db.doc(PATH);
    ref.onSnapshot(snap => {
      if(!snap.metadata || !snap.metadata.fromCache){ confirmed = true; clearTimeout(giveUp); }
      mark = snap.exists ? clean(snap.data()) : null; state = 'ready'; announce(); maybeWrite();
    }, () => { clearTimeout(giveUp); state = 'none'; announce(); });
  }).catch(() => { state = 'none'; });
  Promise.resolve().then(() => c.use('user')).then(u => u ? u.isOwner() : false).then(v => { owner = !!v; if(owner){ announce(); maybeWrite(); } }).catch(() => {});
  /* After a run the hub and summary update the save first; the mark follows a moment later. */
  DL.on('run:end', r => { if(r && !r.practice) setTimeout(maybeWrite, 400); });
})();
})(window.DL = window.DL || {});
