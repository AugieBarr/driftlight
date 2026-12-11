/* Driftlight model: drift-diffusion fit after Palmer, Huk & Shadlen (2005), and the creature classifier.
   Drift = k*c, bounds +-A, P(right) = 1/(1+exp(-2Akc)), mean RT = tR + (A/(kc)) tanh(Akc).
   One k and one tR for the whole walk, one A for the quiet wood and one for the chase. */
(function(DL){
'use strict';
const clamp = DL.clamp;
const COHS = [.05, .1, .2, .4, .8];

function predict(k, A, tR, c){
  const m = k * c, x = A * m, P = 1 / (1 + Math.exp(-2 * x)), th = Math.tanh(x);
  const T = m < 1e-6 ? A * A : (A / m) * th;
  const V = m < 1e-3 ? (2 / 3) * Math.pow(A, 4) : (A * th - A * x * (1 - th * th)) / (m * m * m);
  return { P, T: tR + T, V: Math.max(V, 1e-5) };
}
/* trials: [{s:'calm'|'chase', c, ok, rt}] */
function cellsOf(trials){
  const cells = [];
  ['calm', 'chase'].forEach((s, si) => { for(const c of COHS){ const t = trials.filter(q => q.s === s && q.c === c); if(!t.length) continue; cells.push({ s: si, c, n: t.length, r: t.filter(q => q.ok).length, mrt: t.reduce((a, q) => a + q.rt, 0) / t.length }); } });
  return cells;
}
function nll(p, cells){
  const k = Math.exp(p[0]), A = [Math.exp(p[1]), Math.exp(p[2])], tR = p[3];
  if(tR < .08 || tR > 1.2 || k < .3 || k > 150 || A[0] < .12 || A[0] > 3 || A[1] < .12 || A[1] > 3) return 1e9;
  let L = 0;
  for(const q of cells){ const m = predict(k, A[q.s], tR, q.c), P = clamp(m.P, .02, .98); L -= q.r * Math.log(P) + (q.n - q.r) * Math.log(1 - P); const v = (m.V + .01) / q.n; L += Math.pow(q.mrt - m.T, 2) / (2 * v) + .5 * Math.log(v); }
  return L;
}
function nelder(f, x0){
  const n = x0.length; let S = [x0.slice()];
  for(let i = 0; i < n; i++){ const x = x0.slice(); x[i] += i === 3 ? .08 : .35; S.push(x); }
  let F = S.map(f);
  for(let it = 0; it < 500; it++){
    const o = F.map((v, i) => i).sort((a, b) => F[a] - F[b]); S = o.map(i => S[i]); F = o.map(i => F[i]);
    if(Math.abs(F[n] - F[0]) < 1e-7) break;
    const c = new Array(n).fill(0); for(let i = 0; i < n; i++) for(let j = 0; j < n; j++) c[j] += S[i][j] / n;
    const at = t => c.map((v, j) => v + t * (S[n][j] - v)); const xr = at(-1), fr = f(xr);
    if(fr < F[0]){ const xe = at(-2), fe = f(xe); if(fe < fr){ S[n] = xe; F[n] = fe; } else { S[n] = xr; F[n] = fr; } }
    else if(fr < F[n - 1]){ S[n] = xr; F[n] = fr; }
    else { const xc = at(.5), fc = f(xc); if(fc < F[n]){ S[n] = xc; F[n] = fc; } else { for(let i = 1; i <= n; i++){ S[i] = S[i].map((v, j) => S[0][j] + .5 * (v - S[0][j])); F[i] = f(S[i]); } } }
  }
  return { x: S[0], f: F[0] };
}
/* cells: [{s:0|1, c, n, r, mrt}], from one walk or pooled over several */
function fitCells(cells){
  if(!cells || cells.length < 6 || !cells.some(q => q.s === 0) || !cells.some(q => q.s === 1)) return null;
  const minRT = Math.min.apply(null, cells.map(q => q.mrt)); let best = null;
  for(const k0 of [4, 10, 22]) for(const a0 of [.55, .95]) for(const t0 of [minRT * .45, minRT * .75]){
    const r = nelder(p => nll(p, cells), [Math.log(k0), Math.log(a0), Math.log(a0 * .8), clamp(t0, .12, 1)]);
    if(!best || r.f < best.f) best = r;
  }
  if(!best || best.f >= 1e8) return null;
  const k = Math.exp(best.x[0]), A1 = Math.exp(best.x[1]), A2 = Math.exp(best.x[2]), tR = best.x[3];
  const agg = si => { const t = cells.filter(q => q.s === si), n = t.reduce((x, q) => x + q.n, 0); return { n, acc: n ? t.reduce((x, q) => x + q.r, 0) / n : 0, med: n ? t.reduce((x, q) => x + q.mrt * q.n, 0) / n : 0 }; };
  return { k, A1, A2, tR, cells, calm: agg(0), chase: agg(1), c80a: Math.log(4) / (2 * A1 * k), c80b: Math.log(4) / (2 * A2 * k) };
}
function fit(trials){
  const r = fitCells(cellsOf(trials)); if(!r) return null;
  const agg = s => { const t = trials.filter(q => q.s === s); const rts = t.map(q => q.rt).sort((a, b) => a - b); return { n: t.length, acc: t.length ? t.filter(q => q.ok).length / t.length : 0, med: rts.length ? rts[rts.length >> 1] : 0 }; };
  r.calm = agg('calm'); r.chase = agg('chase'); return r;
}
/* The compact form kept in the save, one row per cell: [s, c, n, r, mean RT in ms]. pool() adds several walks. */
function pack(cells){ return cells.map(q => [q.s, q.c, q.n, q.r, Math.round(q.mrt * 1000)]); }
function pool(list){
  const m = {};
  for(const rows of list) for(const q of rows || []){ const key = q[0] + '|' + q[1], o = m[key] || (m[key] = { s: q[0], c: q[1], n: 0, r: 0, t: 0 }); o.n += q[2]; o.r += q[3]; o.t += q[4] * q[2]; }
  return Object.keys(m).map(k => m[k]).filter(o => o.n > 0).map(o => ({ s: o.s, c: o.c, n: o.n, r: o.r, mrt: o.t / o.n / 1000 })).sort((x, y) => x.s - y.s || x.c - y.c);
}
/* Nine creatures: patience in calm (rows) by what the chase did to the bar (columns). */
function beastOf(r){
  const flex = 1 - r.A2 / r.A1;
  const col = flex >= .18 ? 0 : flex <= -.1 ? 2 : 1;
  const row = r.A1 >= .85 ? 0 : r.A1 < .6 ? 2 : 1;
  return [['CAT', 'OWL', 'TORTOISE'], ['OTTER', 'STAG', 'HERON'], ['HARE', 'FOX', 'SPARROW']][row][col];
}
/* One simulated decision by a diffusion player: returns {ok, rt}. */
function simOne(k, A, tR, c, rnd){
  let e = 0, t = 0; const dt = .002, sd = Math.sqrt(dt);
  while(Math.abs(e) < A && t < 6){ e += k * c * dt + sd * DL.gauss(rnd); t += dt; }
  return { ok: e > 0, rt: Math.max(.16, t + tR + DL.gauss(rnd) * .03) };
}
function simTrials(k, A1, A2, tR, reps){
  const out = []; reps = reps || 6;
  for(const s of ['calm', 'chase']) for(const c of COHS) for(let i = 0; i < reps; i++){ const r = simOne(k, s === 'calm' ? A1 : A2, tR, c); out.push({ s, c, ok: r.ok, rt: r.rt }); }
  return out;
}
DL.model = { COHS, predict, cellsOf, fit, fitCells, pack, pool, beastOf, simOne, simTrials,
  recover(k, A1, A2, tR, n){ const o = []; for(let i = 0; i < (n || 20); i++){ const r = fit(simTrials(k, A1, A2, tR)); if(r) o.push([r.k, r.A1, r.A2, r.tR]); } const med = j => o.map(v => v[j]).sort((a, b) => a - b)[o.length >> 1]; return { n: o.length, k: med(0), A1: med(1), A2: med(2), tR: med(3) }; }
};
})(window.DL = window.DL || {});
