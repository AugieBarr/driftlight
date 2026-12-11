/* Driftlight live model strip: the four numbers of the player's drift-diffusion model along the bottom of the
   window, refitted after every fork of a Long Walk. The estimate pools the walk in progress with the player's
   last counted walks (up to four), the same way the game's own reading does, so it is steady enough to read and
   still moves as the forks come in. Outside a Long Walk it shows the standing reading. Reads only; saves nothing. */
(function(DL){
'use strict';
const bar = document.getElementById('model-bar'); if(!bar || !DL || !DL.on) return;
const cell = k => bar.querySelector('[data-k="' + k + '"] b'), note = bar.querySelector('.mb-s');
const FMT = { k: v => v.toFixed(1), A1: v => v.toFixed(2), A2: v => v.toFixed(2), tR: v => v.toFixed(2) + ' s' };
let base = null, baseFor = null, pending = 0;
function prior(n){ try{ return DL.save.get().runs.filter(r => r.mode === 'walk' && !r.x && Array.isArray(r.cells) && r.cells.length).slice(-n).map(r => r.cells); }catch(e){ return []; } }
function standing(){ try{ return DL.game && DL.game.reading ? DL.game.reading() : null; }catch(e){ return null; } }
function paint(f, text, live){
  ['k', 'A1', 'A2', 'tR'].forEach(key => { const el = cell(key); if(!el) return;
    if(!f){ el.textContent = '—'; return; }
    let mark = ''; if(live && base && base[key] && FMT[key](f[key]) !== FMT[key](base[key])) mark = f[key] > base[key] ? ' ▲' : ' ▼';
    el.textContent = FMT[key](f[key]) + mark; });
  bar.classList.toggle('live', !!live); if(note) note.textContent = text;
}
function rest(){
  const rd = standing(); base = null; baseFor = null;
  if(rd) paint(rd.fit, 'from your last ' + (rd.walks === 1 ? 'walk' : rd.walks + ' walks') + ' (' + rd.forks + ' forks)', false);
  else paint(null, 'walk the Long Walk to get your numbers', false);
}
function live(){
  pending = 0; let st = null; try{ st = DL.game.state; }catch(e){ st = null; }
  const run = st && st.RUN; if(!run || run.quiet){ rest(); return; }
  if(run.mode !== 'walk' || run.practice){ const rd = standing(); if(rd) paint(rd.fit, 'from your last ' + (rd.walks === 1 ? 'walk' : rd.walks + ' walks') + '; this mode is not fitted', false); else paint(null, 'only the Long Walk is fitted', false); return; }
  const mine = run.trials || [], old = prior(4); let f = null;
  /* the arrows compare against the same earlier walks without this one, so they show what this walk has moved */
  if(baseFor !== run){ baseFor = run; base = null; if(old.length){ try{ base = DL.model.fitCells(DL.model.pool(old)); }catch(e){ base = null; } } }
  try{ f = DL.model.fitCells(DL.model.pool(old.concat([DL.model.pack(DL.model.cellsOf(mine))]))); }catch(e){ f = null; }
  const n = mine.length, with_ = old.length ? ' + your last ' + (old.length === 1 ? 'walk' : old.length + ' walks') : '';
  if(f) paint(f, 'live: this walk (' + n + ' fork' + (n === 1 ? '' : 's') + ')' + with_, true);
  else paint(null, 'live once you have walked in both woods (' + n + ' fork' + (n === 1 ? '' : 's') + ' so far)', true);
}
function soon(){ if(pending) return; pending = setTimeout(live, 60); }
DL.on('run:start', soon);
DL.on('fork', soon); DL.on('stage:start', soon);
['run:end', 'run:abort', 'data:change'].forEach(n => DL.on(n, () => setTimeout(rest, 80)));
rest();
DL.live = { refresh: live, rest };
})(window.DL);
