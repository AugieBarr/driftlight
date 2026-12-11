/* Driftlight trace recorder (schema 2). Keeps a detailed record of each run in this browser only.
   Nothing here sends data anywhere; the player can copy the record out, leave runs out of it, delete them, or
   switch recording off.
   Export format: JSON Lines. One {"type":"run"} line, one {"type":"fork"} line per fork, one {"type":"end"} line.
   Field notes and the reasoning behind them are in research/trace-design.md, section 3. */
(function(DL){
'use strict';
const KEY = 'driftlight.traces.v1', NTH = 'driftlight.traces.n', MAX_RUNS = 60, MAX_CHARS = 1200000;
let runs = null, cur = null;

function load(){ if(runs) return runs; try{ runs = JSON.parse(localStorage.getItem(KEY)) || []; }catch(e){ runs = []; } if(!Array.isArray(runs)) runs = []; return runs; }
function persist(){
  load();
  while(runs.length > MAX_RUNS) runs.shift();
  let s = JSON.stringify(runs);
  while(s.length > MAX_CHARS && runs.length > 1){ runs.shift(); s = JSON.stringify(runs); }
  try{ localStorage.setItem(KEY, s); }catch(e){ try{ runs.splice(0, Math.ceil(runs.length / 2)); localStorage.setItem(KEY, JSON.stringify(runs)); }catch(_){} }
}
function nextNth(){ let n = 0; try{ n = parseInt(localStorage.getItem(NTH), 10) || 0; }catch(e){} n++; try{ localStorage.setItem(NTH, String(n)); }catch(e){} return n; }
function rid(){ let s = ''; for(let i = 0; i < 10; i++) s += 'abcdefghijklmnopqrstuvwxyz0123456789'[(Math.random() * 36) | 0]; return s; }
const r3 = v => v == null ? null : Math.round(v * 1000) / 1000;
/* Runs the player has left out stay stored, so they can be put back, but are never counted or exported. */
const kept = () => load().filter(r => !r.excluded);
function on(){ try{ return DL.save.get().settings.record !== false; }catch(e){ return true; } }
function changed(){ try{ DL.emit('data:change', {}); }catch(e){} }

DL.trace = {
  /* header: mode, seed, practice, and the display facts the game measured. No person id, no precise timestamp. */
  newId: rid,
  /* The recording switch. Off means no new run is written down; nothing already kept is removed. */
  enabled: on,
  setEnabled(v){ try{ DL.save.update(s => { s.settings.record = !!v; }); }catch(e){} changed(); },
  begin(header, id){
    if(!on()){ cur = null; return null; }
    const d = new Date();
    cur = { run: Object.assign({ type:'run', schema: 2, id: id || rid(), version: DL.VERSION, day: DL.todayKey(d), hour: d.getHours(), nth: nextNth() }, header || {}), forks: [], end: null };
    return cur.run.id;
  },
  /* One fork. ev[i] is the mean signed horizontal step of the swarm in 50 ms step i, in thousandths of one
     dot step (+1000 means every light moved right; respawned lights count as zero). The context fields are
     what the player faced when the swarm appeared, not the state after the answer was scored. */
  fork(t){
    if(!cur) return;
    cur.forks.push({ type:'fork', n: t.n, stage: t.stage, c: t.c, dir: t.dir, retry: !!t.retry,
      sseed: t.sseed >>> 0, t0: r3(t.t0), pre: r3(t.pre || 0), avail: r3(t.avail),
      outcome: t.outcome, choice: t.choice || 0, rt: t.outcome === 'right' || t.outcome === 'wrong' ? r3(t.rt) : null,
      early: t.early || 0, soon: t.soon || [], restarts: t.restarts || 0,
      ev: (t.ev || []).map(v => Math.round(v * 1000)), frames: t.frames || 0, fmax: Math.round(t.fmax || 0),
      ctx: { streak0: t.streak0, flames0: t.flames0, gapOn: r3(t.gapOn), score0: t.score0, pts: t.pts, sh: t.sh == null ? null : t.sh, shrt: t.shrt == null ? null : r3(t.shrt) },
      input: t.input || null, clock: t.clock || null });
  },
  /* The last n forks went by while the player was away: flag them so no analysis counts them. */
  markIdle(n){ if(!cur) return; for(let i = cur.forks.length - 1, k = 0; i >= 0 && k < n; i--, k++) cur.forks[i].idle = true; },
  end(summary){
    if(!cur) return;
    cur.end = Object.assign({ type:'end' }, summary || {});
    if(cur.forks.length >= 1){ load().push(cur); persist(); }
    cur = null;
  },
  active(){ return !!cur; },
  drop(){ cur = null; },
  count(){ return kept().length; },
  forks(){ return kept().reduce((a, r) => a + r.forks.length, 0); },
  /* Every stored run, newest first, left-out ones included. */
  list(){ return load().slice().reverse().map(r => ({ id: r.run.id, mode: r.run.mode, day: r.run.day, hour: r.run.hour, nth: r.run.nth, forks: r.forks.length, score: r.end && r.end.score != null ? r.end.score : null, completed: !!(r.end && r.end.completed), aborted: !!(r.end && r.end.aborted), excluded: !!r.excluded })); },
  has(id){ return load().some(r => r.run.id === id); },
  exclude(id, v){ const r = load().find(q => q.run.id === id); if(!r) return false; if(v) r.excluded = true; else delete r.excluded; persist(); return true; },
  remove(id){ const i = load().findIndex(q => q.run.id === id); if(i < 0) return false; runs.splice(i, 1); persist(); return true; },
  exportText(){
    const out = [];
    for(const r of kept()){ out.push(JSON.stringify(r.run)); for(const f of r.forks) out.push(JSON.stringify(Object.assign({ type:'fork', run: r.run.id }, f))); if(r.end) out.push(JSON.stringify(Object.assign({ type:'end', run: r.run.id }, r.end))); }
    return out.join('\n');
  },
  clear(){ runs = []; try{ localStorage.removeItem(KEY); }catch(e){} }
};
})(window.DL = window.DL || {});
