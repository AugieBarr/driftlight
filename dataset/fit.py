#!/usr/bin/env python3
"""Fit your own decision model to Driftlight run records.

This fits the same four-parameter drift-diffusion model the game fits at the end of a
Long Walk (js/model.js, after Palmer, Huk and Shadlen 2005):

    k    how fast evidence builds, per unit of swarm strength ("sight" in the game)
    A1   the bound in the calm stage: how much evidence you ask for before you turn
    A2   the bound in the chase
    tR   non-decision time in seconds: seeing and pressing

    chance of a right turn   = 1 / (1 + exp(-2 A k c))
    mean reaction time       = tR + (A / (k c)) tanh(A k c)

Only answered forks of the calm and chase stages are used, as in the game. Forks
flagged "idle" (the player was away; game version 2.3) are skipped everywhere. The fit
works on summaries: for each stage and swarm strength, the number of forks, the number
right and the mean reaction time. The functions predict, cells_of, nll, nelder and
fit_trials are line-by-line ports of js/model.js (predict, cellsOf, nll, nelder and
fitCells there).

Since version 2.3 a walk says which stage came first ("order") and how right turns
were paid ("pay"). When a player's walks hold both kinds, the results are also shown
side by side by order and by pay, with a plain statement when there are too few walks
to compare.

--avail adds a fifth number, u: how the chase bound depends on the time the player
had when the swarm appeared ("avail"). See "The time-available term" below in this
file and in README.md, and read the caution it prints.

Usage:
    python3 fit.py export.jsonl                     one fit per player, with intervals
    python3 fit.py export.jsonl --by run            one fit per Long Walk
    python3 fit.py pooled.jsonl --csv players.csv   also write a table
    python3 fit.py export.jsonl --avail             also fit the time-available term
    python3 fit.py sample/synthetic-v2.jsonl        synthetic runs: compares with the truth
    python3 fit.py --recovery                       simulate known players and refit them
    python3 fit.py --avail-recovery                 test the time-available term on simulated players
    python3 fit.py --selftest

A "player" is a contributor code when the file was pooled by merge.py, a simulated
player when the run carries the synthetic marker, and otherwise one input file (one
export is one browser).

The intervals are rough. They come from a bootstrap that redraws forks within each
stage and strength and refits. That treats forks as independent and the player as
unchanging, so the intervals are too narrow when a player changes between walks.

Standard library only. Python 3.9 or later. No network.
"""
from __future__ import annotations

import argparse
import csv
import math
import os
import random
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate  # noqa: E402

COHS = (0.05, 0.1, 0.2, 0.4, 0.8)
FIT_STAGES = ("calm", "chase")
PARAMS = ("k", "A1", "A2", "tR")

# Stated tolerance for parameter recovery, checked by --selftest and --recovery against
# the simulator in simulate.py. With five Long Walks pooled (about 300 answered forks),
# all four fitted values are within these limits of the values that made the data for
# at least RECOVERY_SHARE of simulated players. One walk alone does not meet this, and
# two biases remain however many walks are pooled; see README.md.
RECOVERY_WALKS = 5
RECOVERY_TOL = {"k": 0.30, "A1": 0.25, "A2": 0.25}      # relative
RECOVERY_TOL_TR = 0.06                                   # seconds
RECOVERY_SHARE = 0.85
RECOVERY_PLAYERS = 20                                    # players drawn by --selftest
STARTER_TOL = 1e-9            # driftlight_starter.py and this script must agree to this relative difference


# ------------------------------------------------------------------ the model (js/model.js)

def clamp(v, a, b):
    return a if v < a else b if v > b else v


def predict(k, A, tR, c):
    """Chance of a right turn, mean reaction time, and variance of the decision time."""
    m = k * c
    x = A * m
    P = 1.0 / (1.0 + math.exp(-2.0 * x))
    th = math.tanh(x)
    T = A * A if m < 1e-6 else (A / m) * th
    V = (2.0 / 3.0) * A ** 4 if m < 1e-3 else (A * th - A * x * (1.0 - th * th)) / (m * m * m)
    return P, tR + T, max(V, 1e-5)


def cells_of(trials):
    """trials: [(stage, c, ok, rt)]. One cell per stage and strength that has forks:
    (stage index, c, n, number right, mean rt)."""
    cells = []
    for si, s in enumerate(FIT_STAGES):
        for c in COHS:
            t = [q for q in trials if q[0] == s and q[1] == c]
            if not t:
                continue
            cells.append((si, c, len(t), sum(1 for q in t if q[2]), sum(q[3] for q in t) / len(t)))
    return cells


def nll(p, cells):
    k = math.exp(p[0]) if p[0] < 700 else float("inf")
    A = (math.exp(p[1]) if p[1] < 700 else float("inf"), math.exp(p[2]) if p[2] < 700 else float("inf"))
    tR = p[3]
    if tR < 0.08 or tR > 1.2 or k < 0.3 or k > 150 or A[0] < 0.12 or A[0] > 3 or A[1] < 0.12 or A[1] > 3:
        return 1e9
    L = 0.0
    for si, c, n, r, mrt in cells:
        P, T, V = predict(k, A[si], tR, c)
        P = clamp(P, 0.02, 0.98)
        L -= r * math.log(P) + (n - r) * math.log(1.0 - P)
        v = (V + 0.01) / n
        L += (mrt - T) ** 2 / (2.0 * v) + 0.5 * math.log(v)
    return L


def nelder(f, x0, steps=(0.35, 0.35, 0.35, 0.08), iters=500):
    n = len(x0)
    S = [list(x0)]
    for i in range(n):
        x = list(x0)
        x[i] += steps[i]
        S.append(x)
    F = [f(x) for x in S]
    for _ in range(iters):
        o = sorted(range(n + 1), key=lambda i: F[i])
        S = [S[i] for i in o]
        F = [F[i] for i in o]
        if abs(F[n] - F[0]) < 1e-7:
            break
        c = [sum(S[i][j] for i in range(n)) / n for j in range(n)]

        def at(t):
            return [c[j] + t * (S[n][j] - c[j]) for j in range(n)]
        xr = at(-1.0)
        fr = f(xr)
        if fr < F[0]:
            xe = at(-2.0)
            fe = f(xe)
            if fe < fr:
                S[n], F[n] = xe, fe
            else:
                S[n], F[n] = xr, fr
        elif fr < F[n - 1]:
            S[n], F[n] = xr, fr
        else:
            xc = at(0.5)
            fc = f(xc)
            if fc < F[n]:
                S[n], F[n] = xc, fc
            else:
                for i in range(1, n + 1):
                    S[i] = [S[0][j] + 0.5 * (S[i][j] - S[0][j]) for j in range(n)]
                    F[i] = f(S[i])
    return S[0], F[0]


def fit_cells(cells, start=None):
    """Best (x, f) for the cells, or None. With start, one short search from there
    (used by the bootstrap); otherwise the game's twelve starting points."""
    if len(cells) < 6 or not any(q[0] == 0 for q in cells) or not any(q[0] == 1 for q in cells):
        return None

    def f(p):
        return nll(p, cells)
    if start is not None:
        x, v = nelder(f, start, steps=(0.12, 0.12, 0.12, 0.03), iters=300)
        return (x, v) if v < 1e8 else None
    min_rt = min(q[4] for q in cells)
    best = None
    for k0 in (4, 10, 22):
        for a0 in (0.55, 0.95):
            for t0 in (min_rt * 0.45, min_rt * 0.75):
                r = nelder(f, [math.log(k0), math.log(a0), math.log(a0 * 0.8), clamp(t0, 0.12, 1.0)])
                if best is None or r[1] < best[1]:
                    best = r
    if best is None or best[1] >= 1e8:
        return None
    return best


def fit_trials(trials):
    """The game's fit. Returns {"k","A1","A2","tR","nll","x","cells"} or None when there
    are fewer than six cells or a stage is missing."""
    cells = cells_of(trials)
    best = fit_cells(cells)
    if best is None:
        return None
    x, v = best
    return {"k": math.exp(x[0]), "A1": math.exp(x[1]), "A2": math.exp(x[2]), "tR": x[3],
            "nll": v, "x": x, "cells": cells}


def beast_of(r):
    """The nine creatures: patience in the calm stage by what the chase did to the bound."""
    flex = 1.0 - r["A2"] / r["A1"]
    col = 0 if flex >= 0.18 else 2 if flex <= -0.1 else 1
    row = 0 if r["A1"] >= 0.85 else 2 if r["A1"] < 0.6 else 1
    return (("CAT", "OWL", "TORTOISE"), ("OTTER", "STAG", "HERON"), ("HARE", "FOX", "SPARROW"))[row][col]


# ------------------------------------------------------------------ data

def trials_of(forks):
    """Answered calm and chase forks as (stage, c, ok, rt), the game's own selection.
    A fork flagged idle is never used."""
    return [(f["stage"], f["c"], f["outcome"] == "right", f["rt"]) for f in forks
            if f["stage"] in FIT_STAGES and f["outcome"] in ("right", "wrong") and not validate.is_idle(f)]


def bootstrap(trials, x0, n_boot, rng):
    """Percentile intervals (2.5 and 97.5) from redrawing forks within each stage and
    strength. Returns {param: (lo, hi)} and the number of refits that worked."""
    groups = {}
    for t in trials:
        if t[1] in COHS:
            groups.setdefault((FIT_STAGES.index(t[0]), t[1]), []).append(t)
    keys = sorted(groups)
    draws = {p: [] for p in PARAMS}
    for _ in range(n_boot):
        cells = []
        for si, c in keys:
            g = groups[(si, c)]
            pick = [g[int(rng.random() * len(g))] for _ in g]
            cells.append((si, c, len(pick), sum(1 for q in pick if q[2]), sum(q[3] for q in pick) / len(pick)))
        r = fit_cells(cells, start=x0)
        if r is None:
            continue
        x = r[0]
        for p, v in zip(PARAMS, (math.exp(x[0]), math.exp(x[1]), math.exp(x[2]), x[3])):
            draws[p].append(v)
    out = {}
    for p in PARAMS:
        d = sorted(draws[p])
        if len(d) < 20:
            out[p] = (float("nan"), float("nan"))
        else:
            out[p] = (d[int(0.025 * (len(d) - 1))], d[int(math.ceil(0.975 * (len(d) - 1)))])
    return out, len(draws["k"])


def stage_summary(trials, stage):
    t = [q for q in trials if q[0] == stage]
    if not t:
        return 0, float("nan"), float("nan")
    return len(t), sum(1 for q in t if q[2]) / len(t), statistics.median(q[3] for q in t)


def group_runs(loaded, by):
    """loaded: [(path, runs, leftovers)] from validate.load. Returns an ordered list of
    (label, [runs]) for valid runs, and the number of invalid runs skipped. Labels never
    contain a file name: files are numbered in the order given."""
    groups, order, skipped = {}, [], 0
    many_files = len(loaded) > 1
    for fi, (_, runs, _) in enumerate(loaded, 1):
        for r in runs:
            if not r.valid:
                skipped += 1
                continue
            h = r.header
            if by == "all":
                label = "all"
            elif by == "run":
                label = h["id"]
            else:
                base = h.get("contrib") or ("file%d" % fi if many_files or "synthetic" not in h else "")
                syn = h["synthetic"]["player"] if "synthetic" in h else ""
                label = "/".join(x for x in (base, syn) if x) or "file%d" % fi
            if label not in groups:
                groups[label] = []
                order.append(label)
            groups[label].append(r)
    return [(g, groups[g]) for g in order], skipped


def fit_group(label, runs, n_boot, rng):
    forks = [f for r in runs for _, f in r.forks]
    trials = trials_of(forks)
    row = {"player": label, "runs": len(runs)}
    for s in FIT_STAGES:
        n, acc, med = stage_summary(trials, s)
        row["forks_" + s], row["acc_" + s], row["median_rt_" + s] = n, acc, med
    fit = fit_trials(trials)
    row["fitted"] = fit is not None
    truth = {tuple(sorted(r.header["synthetic"]["params"].items())) for r in runs if "synthetic" in r.header}
    all_syn = all("synthetic" in r.header for r in runs)
    row["synthetic"] = any("synthetic" in r.header for r in runs)
    if all_syn and len(truth) == 1:
        for p, v in dict(next(iter(truth))).items():
            row["true_" + p] = v
    if fit is None:
        return row
    for p in PARAMS:
        row[p] = fit[p]
    row["flex"] = 1.0 - fit["A2"] / fit["A1"]
    row["beast"] = beast_of(fit)
    row["nll"] = fit["nll"]
    if n_boot > 0:
        ci, ok = bootstrap(trials, fit["x"], n_boot, rng)
        row["boot_ok"] = ok
        for p in PARAMS:
            row[p + "_lo"], row[p + "_hi"] = ci[p]
    return row


CSV_COLUMNS = ["player", "runs", "forks_calm", "forks_chase", "acc_calm", "acc_chase",
               "median_rt_calm", "median_rt_chase", "fitted",
               "k", "k_lo", "k_hi", "A1", "A1_lo", "A1_hi", "A2", "A2_lo", "A2_hi", "tR", "tR_lo", "tR_hi",
               "flex", "beast", "nll", "synthetic", "true_k", "true_A1", "true_A2", "true_tR"]


def write_csv(path, rows):
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(CSV_COLUMNS)
        for r in rows:
            w.writerow([_cell(r.get(c, "")) for c in CSV_COLUMNS])


def _cell(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float):
        return "" if math.isnan(v) else "%.4f" % v
    return v


def _iv(row, p, fmt):
    if p not in row:
        return "-"
    s = fmt % row[p]
    if p + "_lo" in row and not math.isnan(row[p + "_lo"]):
        s += (" [" + fmt + ", " + fmt + "]") % (row[p + "_lo"], row[p + "_hi"])
    return s


def print_rows(rows, out=sys.stdout):
    print("%-16s %4s %5s %5s  %-22s %-20s %-20s %-22s %6s  %s"
          % ("player", "runs", "calm", "chase", "k", "A1 (calm bound)", "A2 (chase bound)", "tR seconds", "flex", "creature"), file=out)
    for r in rows:
        if not r["fitted"]:
            print("%-16s %4d %5d %5d  not fitted: needs answers at several strengths in both stages"
                  % (r["player"], r["runs"], r["forks_calm"], r["forks_chase"]), file=out)
            continue
        print("%-16s %4d %5d %5d  %-22s %-20s %-20s %-22s %6.2f  %s"
              % (r["player"], r["runs"], r["forks_calm"], r["forks_chase"], _iv(r, "k", "%.1f"),
                 _iv(r, "A1", "%.2f"), _iv(r, "A2", "%.2f"), _iv(r, "tR", "%.3f"), r["flex"], r["beast"]), file=out)


def recovery_stats(rows):
    """Compare fits with the values that made the data. rows need true_* fields."""
    rows = [r for r in rows if r.get("fitted") and "true_k" in r]
    if not rows:
        return None
    st = {"n": len(rows)}
    for p in PARAMS:
        if p == "tR":
            err = [r[p] - r["true_" + p] for r in rows]
        else:
            err = [r[p] / r["true_" + p] - 1.0 for r in rows]
        st[p] = {"median_abs": statistics.median(abs(e) for e in err), "bias": statistics.median(err),
                 "worst": max(abs(e) for e in err)}
        lim = RECOVERY_TOL_TR if p == "tR" else RECOVERY_TOL[p]
        st[p]["within"] = sum(1 for e in err if abs(e) <= lim) / len(err)
        if all(p + "_lo" in r and not math.isnan(r[p + "_lo"]) for r in rows):
            st[p]["covered"] = sum(1 for r in rows if r[p + "_lo"] <= r["true_" + p] <= r[p + "_hi"]) / len(rows)
    st["all_within"] = sum(1 for r in rows if within_tolerance(r)) / len(rows)
    return st


def within_tolerance(r):
    return all(abs(r[p] / r["true_" + p] - 1.0) <= RECOVERY_TOL[p] for p in RECOVERY_TOL) and \
        abs(r["tR"] - r["true_tR"]) <= RECOVERY_TOL_TR


def print_recovery(st, out=sys.stdout):
    print("Recovery against the values in the synthetic marker (%d simulated players):" % st["n"], file=out)
    print("  %-3s %12s %12s %12s %16s %s" % ("", "median error", "median bias", "worst", "within tolerance", "interval covers truth"), file=out)
    for p in PARAMS:
        s = st[p]
        cov = ("%.0f%%" % (100 * s["covered"])) if "covered" in s else "-"
        if p == "tR":
            print("  %-3s %9.0f ms %9.0f ms %9.0f ms %15.0f%% %s"
                  % (p, 1000 * s["median_abs"], 1000 * s["bias"], 1000 * s["worst"], 100 * s["within"], cov), file=out)
        else:
            print("  %-3s %11.1f%% %+11.1f%% %11.1f%% %15.0f%% %s"
                  % (p, 100 * s["median_abs"], 100 * s["bias"], 100 * s["worst"], 100 * s["within"], cov), file=out)
    print("  all four within tolerance: %.0f%% of players (tolerance: k %.0f%%, A1 %.0f%%, A2 %.0f%%, tR %.0f ms)"
          % (100 * st["all_within"], 100 * RECOVERY_TOL["k"], 100 * RECOVERY_TOL["A1"], 100 * RECOVERY_TOL["A2"], 1000 * RECOVERY_TOL_TR), file=out)


# ------------------------------------------------------------------ by order and by pay (version 2.3)

KIND_KEYS = (("order", validate.ORDERS, "which stage came first"), ("pay", validate.PAYS, "how right turns were paid"))
# Fewer walks than this on either side and the comparison is called too thin. Five is
# where the recovery tolerance at the top of this file starts to hold.
COMPARE_MIN_WALKS = 5
# How far apart two fits of the SAME simulated player land by chance, with this many
# walks on each side: the difference in a bound that 9 in 10 chance differences stay
# under, in percent, for (A1, A2). Measured with kind_noise() below; see README.md.
CHANCE_DIFF = {2: (22, 23), 5: (12, 14), 10: (8, 9), 20: (7, 7)}


def has_meadow(run):
    return any(f["stage"] == "learn" for _, f in run.forks)


def side_row(label, runs):
    """Accuracy, median reaction time and the four-number fit for one set of walks."""
    trials = trials_of([f for r in runs for _, f in r.forks])
    row = {"value": label, "walks": len(runs)}
    for s in FIT_STAGES:
        n, acc, med = stage_summary(trials, s)
        row["forks_" + s], row["acc_" + s], row["median_rt_" + s] = n, acc, med
    fit = fit_trials(trials) if runs else None
    row["fitted"] = fit is not None
    if fit:
        for p in PARAMS:
            row[p] = fit[p]
    return row


def compare_kinds(runs):
    """Side-by-side results by "order" and by "pay" for one player's runs. Returns one
    entry per header field that has both of its values among the usable walks. Usable
    means: a Long Walk from version 2.3 or later (it carries the field), walked to the
    end, and not the first walk (the one with the meadow), which is always calm-first
    with streak pay and is practice as much as measurement."""
    out = []
    for key, values, what in KIND_KEYS:
        tagged = [r for r in runs if r.header.get("mode") == "walk" and r.header.get(key) in values]
        use = [r for r in tagged if r.end[1]["completed"] and not has_meadow(r)]
        other = "pay" if key == "order" else "order"
        sides = []
        for v in values:
            rs = [r for r in use if r.header[key] == v]
            row = side_row(v, rs)
            mix = {}
            for r in rs:
                mix[r.header.get(other)] = mix.get(r.header.get(other), 0) + 1
            row["mix"] = ", ".join("%d %s" % (n, o) for o, n in sorted(mix.items(), key=lambda kv: str(kv[0])))
            sides.append(row)
        if all(sd["walks"] > 0 for sd in sides):
            out.append({"key": key, "what": what, "sides": sides, "left_out": len(tagged) - len(use),
                        "enough": min(sd["walks"] for sd in sides) >= COMPARE_MIN_WALKS})
    return out


def chance_diff(walks):
    """The CHANCE_DIFF entry for the largest measured walk count not above walks."""
    best = None
    for n in sorted(CHANCE_DIFF):
        if n <= walks:
            best = n
    return best, CHANCE_DIFF.get(best)


def print_kinds(label, comps, out=sys.stdout):
    for comp in comps:
        a, b = comp["sides"]
        print("\n%s, by %s (%s):" % (label, comp["key"], comp["what"]), file=out)
        print("  %-12s %5s  %-28s %-28s %6s %6s %6s %7s"
              % ("", "walks", "calm: forks, right, median", "chase: forks, right, median", "k", "A1", "A2", "tR"), file=out)
        for sd in comp["sides"]:
            cells = []
            for st in FIT_STAGES:
                cells.append("%4d  %3.0f%%  %.3f s" % (sd["forks_" + st], 100 * sd["acc_" + st], sd["median_rt_" + st])
                             if sd["forks_" + st] else "   0")
            fitted = ("%6.1f %6.2f %6.2f %7.3f" % (sd["k"], sd["A1"], sd["A2"], sd["tR"])) if sd["fitted"] else "  not fitted"
            print("  %-12s %5d  %-28s %-28s %s" % (sd["value"], sd["walks"], cells[0], cells[1], fitted), file=out)
        other = "pay" if comp["key"] == "order" else "order"
        print("  The other rule (%s) on each side: %s; %s." % (other, a["mix"], b["mix"]), file=out)
        if comp["left_out"]:
            print("  Left out: %d walk%s with the meadow or not walked to the end." % (comp["left_out"], "" if comp["left_out"] == 1 else "s"), file=out)
        low = min(a["walks"], b["walks"])
        n, lim = chance_diff(low)
        if not comp["enough"]:
            print("  Too few walks to compare: %d %s and %d %s. This needs at least %d on each side."
                  % (a["walks"], a["value"], b["walks"], b["value"], COMPARE_MIN_WALKS), file=out)
            if lim:
                print("  Two fits of the same simulated player, %d walks each, differ by more than %d%% in A1 and %d%% in A2"
                      % ((n,) + lim), file=out)
                print("  one time in ten by chance alone. A difference between the two rows may be nothing.", file=out)
            else:
                print("  One walk does not pin a bound, so a difference between the two rows may be nothing.", file=out)
        else:
            print("  Each side has at least %d walks. Two fits of the same simulated player, %d walks each, differ by more than"
                  % (low, n), file=out)
            print("  %d%% in A1 and %d%% in A2 one time in ten by chance alone. A smaller difference here shows nothing."
                  % lim, file=out)
        if comp["key"] == "pay":
            print("  Lights are not compared: the two rules pay differently by design.", file=out)


def kind_noise(n_players, walks_per_side, seed):
    """For simulated players, who do not react to order or pay: fit two separate sets of
    walks of the same player and return the 90th percentile of the absolute difference
    in A1 and in A2, in percent of their mean."""
    import simulate
    rng = random.Random(seed)
    d1, d2 = [], []
    for _ in range(n_players):
        p = simulate.draw_player(rng)
        fits = []
        for _side in range(2):
            trials = []
            for w in range(walks_per_side):
                kind = simulate.env_mod.WALK_KINDS[w % 4]
                _, forks, _ = simulate.simulate_walk(p, random.Random(rng.getrandbits(48)), with_fit=False,
                                                     order=kind[0], pay=kind[1])
                trials.extend(trials_of(forks))
            fits.append(fit_trials(trials))
        if fits[0] and fits[1]:
            d1.append(200 * abs(fits[0]["A1"] - fits[1]["A1"]) / (fits[0]["A1"] + fits[1]["A1"]))
            d2.append(200 * abs(fits[0]["A2"] - fits[1]["A2"]) / (fits[0]["A2"] + fits[1]["A2"]))
    d1.sort()
    d2.sort()
    i = int(math.ceil(0.9 * (len(d1) - 1)))
    return d1[i], d2[i]


# ------------------------------------------------------------------ recovery against the simulator

def simulate_rows(n_players, walks, seed, n_boot=0, params=None):
    """Simulate players with simulate.py and refit each from its pooled walks."""
    import simulate
    rng = random.Random(seed)
    rows = []
    for i in range(n_players):
        p = params[i % len(params)] if params else simulate.draw_player(rng)
        trials = []
        for w in range(walks):
            _, forks, _ = simulate.simulate_walk(p, random.Random(rng.getrandbits(48)), with_fit=False)
            trials.extend(trials_of(forks))
        row = {"player": "p%03d" % (i + 1), "runs": walks, "fitted": False}
        row.update({"true_" + k: v for k, v in p.items()})
        fit = fit_trials(trials)
        if fit:
            row.update({k: fit[k] for k in PARAMS})
            row["fitted"] = True
            if n_boot:
                ci, _ = bootstrap(trials, fit["x"], n_boot, rng)
                for k in PARAMS:
                    row[k + "_lo"], row[k + "_hi"] = ci[k]
        rows.append(row)
    return rows


def run_recovery(n_players, walk_counts, seed, out=sys.stdout):
    print("Simulating %d players from the distributions in simulate.py (seed %d) and refitting." % (n_players, seed), file=out)
    for w in walk_counts:
        rows = simulate_rows(n_players, w, seed)
        st = recovery_stats(rows)
        print("\n%d Long Walk%s per player (about %d answered forks):" % (w, "" if w == 1 else "s", 60 * w), file=out)
        if st is None:
            print("  no player could be fitted", file=out)
            continue
        if st["n"] < n_players:
            print("  %d of %d players could not be fitted" % (n_players - st["n"], n_players), file=out)
        print_recovery(st, out)
    return 0


# ------------------------------------------------------------------ the time-available term (--avail)
#
# In the chase the dark closes in while the swarm is shown, so every fork has its own
# deadline. "avail" is the time the player had when the swarm appeared: the gap divided
# by 0.34, from near 0 to 2.94 seconds, about 1.8 on a typical simulated fork. The game
# fits one bound for the whole chase. This option lets the bound depend on avail:
#
#     chase bound at a fork = A2 x exp(u x (avail - AVAIL_REF))
#
# A2 is then the bound with 2 seconds available, and u is the change per second on a
# log scale: u = +0.2 means a bound about 18 percent lower for each second less. u = 0
# is the game's model. The form is a slope on the log of the bound, not on the bound
# itself, because the fit already searches log A2, the bound cannot go negative, and u
# then reads as a share, as the game's "flex" does. For small u the two forms agree.
#
# How it is fitted. The calm stage keeps the game's cells. The chase is fitted fork by
# fork, because u is about differences between forks inside a cell. Three things are
# scored for each chase fork: the choice, the reaction time against its expected value,
# and whether the fork ended in being caught. The last two use the decision time of the
# model cut off at the deadline (cut_off below), because a fork ends when the dark
# arrives: slow answers on short forks are missing, and a fit that ignores this sees
# short forks as fast forks and reports a slope that is not there. The spread of each
# fork's reaction time is taken from a first fit with u = 0 and then held fixed, so u
# is judged from how mean time, accuracy and catches move with avail and not from
# changes in spread. "2 x gain" is twice the drop in misfit from letting u move. With
# no real slope it was above 3.84 for 2 to 6 simulated players in 100, at every number
# of walks from 1 to 40 (--avail-recovery; the table is in README.md).

AVAIL_REF = 2.0               # seconds; must equal AVAIL_REF in env/driftlight_env.py
AVAIL_MIN_FORKS = 20          # chase forks needed before the term is tried at all
AVAIL_MIN_SPREAD = 0.15       # ... and this much standard deviation of avail, in seconds
AVAIL_LOOKS = 3.84            # 2 x gain above this is called "looks non-zero"
U_LIMIT = 1.5
_PI2_8 = math.pi ** 2 / 8.0


def cut_off(m, A, T, V, d):
    """Decision time of a diffusion with drift m between bounds +A and -A, cut off d
    seconds after it starts. T and V are its mean and variance with no cut-off (from
    predict, without tR). Returns (chance that no bound is reached by d, mean of the
    decision time when one is, variance of the decision time when one is).
    The chance of no decision by time t is a sum over odd n of
        (-1)^((n-1)/2) x pi n cosh(mA) / (2 A^2 L_n) x exp(-L_n t),  L_n = m^2/2 + n^2 pi^2 / (8 A^2),
    and the cut-off mean and variance follow by integrating it term by term."""
    if d <= 0.0:
        return 1.0, 0.0, 1e-5
    a2 = A * A
    if (0.5 * m * m + _PI2_8 / a2) * d > 30.0:           # the cut-off is too far away to matter
        return 0.0, T, V
    base = math.pi * math.cosh(min(m * A, 300.0)) / (2.0 * a2)
    s0 = s1 = s2 = 0.0
    n, sign = 1, 1.0
    while n < 400:
        lam = 0.5 * m * m + n * n * _PI2_8 / a2
        ld = lam * d
        if ld > 40.0:
            break
        e = sign * base * n * math.exp(-ld) / lam
        s0 += e
        s1 += e / lam
        s2 += e * 2.0 * (1.0 + ld) / (lam * lam)
        n += 2
        sign = -sign
    s0 = clamp(s0, 0.0, 1.0)
    done = 1.0 - s0
    if done < 1e-9:
        return 1.0, 0.0, 1e-5
    mean = clamp((T - s1 - d * s0) / done, 0.0, d)
    second = (V + T * T - s2 - d * d * s0) / done
    return s0, mean, max(second - mean * mean, 1e-5)


def avail_data(forks):
    """What the term is fitted to: the game's calm cells, and every chase fork that was
    answered or caught as (c, avail, ok, rt), with ok and rt None for a caught fork.
    Idle forks and strengths the game does not use are left out."""
    calm = [q for q in cells_of(trials_of(forks)) if q[0] == 0]
    chase = []
    for f in forks:
        if f["stage"] != "chase" or validate.is_idle(f) or f["c"] not in COHS:
            continue
        if f["outcome"] in ("right", "wrong"):
            chase.append((f["c"], f["avail"], f["outcome"] == "right", f["rt"]))
        elif f["outcome"] == "caught":
            chase.append((f["c"], f["avail"], None, None))
    return calm, chase


def _fork_terms(k, A, tR, c, avail, censor):
    """(chance of a right turn, expected reaction time, its variance, chance of being
    caught) for one chase fork. With censor off the cut-off is ignored."""
    P, T, V = predict(k, A, 0.0, c)
    if not censor:
        return P, tR + T, V + 0.01, 0.0
    s0, T, V = cut_off(k * c, A, T, V, avail - tR)
    return P, tR + T, V + 0.01, s0


def avail_nll(p, calm, chase, censor=True, spread=None):
    """Misfit of p = [log k, log A1, log A2, tR, u]. The calm part is the game's nll.
    spread, when given, is one fixed reaction-time variance per chase fork."""
    if max(abs(p[0]), abs(p[1]), abs(p[2])) > 20:
        return 1e9
    k, A1, A2, tR, u = math.exp(p[0]), math.exp(p[1]), math.exp(p[2]), p[3], p[4]
    if tR < 0.08 or tR > 1.2 or k < 0.3 or k > 150 or A1 < 0.12 or A1 > 3 or A2 < 0.12 or A2 > 3 or abs(u) > U_LIMIT:
        return 1e9
    L = 0.0
    for _, c, n, r, mrt in calm:
        P, T, V = predict(k, A1, tR, c)
        P = clamp(P, 0.02, 0.98)
        L -= r * math.log(P) + (n - r) * math.log(1.0 - P)
        v = (V + 0.01) / n
        L += (mrt - T) ** 2 / (2.0 * v) + 0.5 * math.log(v)
    for i, (c, avail, ok, rt) in enumerate(chase):
        A = clamp(A2 * math.exp(u * (avail - AVAIL_REF)), 0.12, 3.0)
        P, T, v, s0 = _fork_terms(k, A, tR, c, avail, censor)
        if censor:
            s0 = clamp(s0, 0.005, 0.995)
            if ok is None:
                L -= math.log(s0)
                continue
            L -= math.log(1.0 - s0)
        elif ok is None:
            continue
        P = clamp(P, 0.02, 0.98)
        L -= math.log(P) if ok else math.log(1.0 - P)
        if spread is not None:
            L += (rt - T) ** 2 / (2.0 * spread[i])
        else:
            L += (rt - T) ** 2 / (2.0 * v) + 0.5 * math.log(v)
    return L


def fit_avail(forks, censor=True, interval=False):
    """Fit the time-available term. Returns None when the game's fit fails or the chase
    forks are too few or too alike in avail; otherwise a dict with u, the other four
    numbers, "gain2" (2 x the drop in misfit against u = 0) and counts. censor=False
    ignores the cut-off and is there only to measure what ignoring it does."""
    base = fit_trials(trials_of(forks))
    calm, chase = avail_data(forks)
    answered = [q for q in chase if q[2] is not None]
    if base is None or len(answered) < AVAIL_MIN_FORKS:
        return None
    av = [q[1] for q in chase]
    if statistics.pstdev(av) < AVAIL_MIN_SPREAD:
        return None
    # 1. constant chase bound, fork by fork
    x1, _ = nelder(lambda q: avail_nll(list(q) + [0.0], calm, chase, censor), list(base["x"]),
                   steps=(0.12, 0.12, 0.12, 0.03), iters=400)
    k, A2, tR = math.exp(x1[0]), math.exp(x1[2]), x1[3]
    spread = [_fork_terms(k, A2, tR, c, avail, censor)[2] for c, avail, _, _ in chase]
    # 2. the same with each fork's spread held fixed; then let u move
    x0, v0 = nelder(lambda q: avail_nll(list(q) + [0.0], calm, chase, censor, spread), list(x1),
                    steps=(0.06, 0.06, 0.06, 0.015), iters=400)
    best = None
    for u0 in (0.0, 0.25, -0.25):
        r = nelder(lambda q: avail_nll(q, calm, chase, censor, spread), list(x0) + [u0],
                   steps=(0.12, 0.12, 0.12, 0.03, 0.15), iters=600)
        if best is None or r[1] < best[1]:
            best = r
    x, v = best
    if v >= 1e8:
        return None
    av.sort()
    out = {"u": x[4], "k": math.exp(x[0]), "A1": math.exp(x[1]), "A2": math.exp(x[2]), "tR": x[3],
           "gain2": max(0.0, 2.0 * (v0 - v)), "A2_flat": math.exp(x0[2]), "base": base,
           "forks_chase": len(answered), "caught": len(chase) - len(answered), "censor": censor,
           "avail_lo": av[int(0.05 * (len(av) - 1))], "avail_hi": av[int(math.ceil(0.95 * (len(av) - 1)))]}
    out["looks_nonzero"] = out["gain2"] > AVAIL_LOOKS
    if interval:
        out["u_lo"], out["u_hi"] = _avail_interval(calm, chase, censor, spread, x, v)
    return out


def _avail_interval(calm, chase, censor, spread, x, v):
    """Rough 95% range for u: the values of u whose best misfit is within 3.84 / 2 of
    the overall best (a profile). Walks outward from the estimate in growing steps."""
    ends = []
    for direction in (-1.0, 1.0):
        u, step, start, prev_u, prev_d, end = x[4], 0.04, list(x[:4]), x[4], 0.0, direction * U_LIMIT
        for _ in range(40):
            u += direction * step
            if abs(u) >= U_LIMIT:
                break
            xs, vs = nelder(lambda q: avail_nll(list(q) + [u], calm, chase, censor, spread), start,
                            steps=(0.05, 0.05, 0.05, 0.012), iters=250)
            d = 2.0 * (vs - v)
            if d >= AVAIL_LOOKS:
                end = prev_u + (u - prev_u) * (AVAIL_LOOKS - prev_d) / (d - prev_d) if d > prev_d else u
                break
            start, prev_u, prev_d = xs, u, d
            step *= 1.35
        ends.append(end)
    return ends[0], ends[1]


def print_avail(rows, out=sys.stdout):
    """rows: [(label, number of runs, fit_avail result or None)]."""
    print("\nThe time-available term: chase bound = A2 x exp(u x (avail - %.0f s)); u = 0 is the game's fixed bound." % AVAIL_REF, file=out)
    print("%-16s %4s %6s %6s  %-14s %-26s %8s %8s  %s"
          % ("player", "runs", "chase", "caught", "avail 5%-95%", "u per second [rough 95%]", "A2 at 2s", "2 x gain", ""), file=out)
    for label, n_runs, r in rows:
        if r is None:
            print("%-16s %4d  not fitted: needs the four-number fit, %d answered chase forks and some spread in avail"
                  % (label, n_runs, AVAIL_MIN_FORKS), file=out)
            continue
        u = "%+.2f" % r["u"]
        if "u_lo" in r:
            u += " [%+.2f, %+.2f]" % (r["u_lo"], r["u_hi"])
        print("%-16s %4d %6d %6d  %-14s %-26s %8.2f %8.1f  %s"
              % (label, n_runs, r["forks_chase"], r["caught"], "%.1f to %.1f s" % (r["avail_lo"], r["avail_hi"]), u,
                 r["A2"], r["gain2"], "too few forks to say" if r["forks_chase"] + r["caught"] < AVAIL_FEW_FORKS
                 else "looks non-zero" if r["looks_nonzero"] else "no clear slope"), file=out)
    print(AVAIL_CAUTION, file=out)


AVAIL_CAUTION = """Read this before believing a slope. Measured on simulated players (python3 fit.py --avail-recovery; table in README.md):
  - With no real slope, "looks non-zero" came up for 2 to 6 players in 100.
  - A real slope of 0.2 per second had the right sign 9 times in 10 from 2 walks on. A slope of 0.1 needed about 7 walks,
    and a slope of 0.05 about 20. To also "look non-zero" 9 times in 10 took 10 to 20 walks at 0.2 and a little over 40 at 0.1.
  - One walk is not enough. With one walk and no real slope the fitted slope ran from -0.4 to +0.6.
  - A slope says the bound moved with the time available from fork to fork. It does not say why. The time available follows
    from the player's own earlier answers, and a bound that falls while the player looks would show up here as well.
  - People were not tested. There is no data from people."""
AVAIL_FEW_FORKS = 50          # under this many chase forks (about two walks) no verdict is printed


# ------------------------------------------------------------------ testing the term against the simulator

def _avail_task(task):
    """One simulated player: simulate the largest number of walks once, then fit the
    first w of them for every w asked for. Runs in a worker process."""
    seed, u, tau, walk_counts, naive, interval = task
    import simulate
    rng = random.Random(seed)
    p = simulate.draw_player(rng)
    if u:
        p["u"] = u
    if tau:
        p["tau"] = tau
    plan = simulate.env_mod.walk_plan(max(walk_counts), rng)
    per_walk = []
    for w, (order, pay) in enumerate(plan):
        _, forks, _ = simulate.simulate_walk(p, random.Random(rng.getrandbits(48)), with_fit=False,
                                             with_learn=(w == 0), order=order, pay=pay)
        per_walk.append(forks)
    out = {}
    for w in walk_counts:
        forks = [f for fw in per_walk[:w] for f in fw]
        r = fit_avail(forks, censor=True, interval=interval)
        n = fit_avail(forks, censor=False) if naive else None
        out[w] = (None if r is None else (r["u"], r["gain2"], r.get("u_lo"), r.get("u_hi"), r["A2"] / p["A2"] - 1.0,
                                           r["base"]["A2"] / p["A2"] - 1.0, r["caught"] / float(r["caught"] + r["forks_chase"])),
                  None if n is None else (n["u"], n["gain2"]))
    return out


def avail_recovery(n_players, walk_counts, slopes, seed, jobs=1, tau=None, naive=True, interval=False):
    """Simulate players whose chase bound depends on avail with slope u (0 for no
    dependence), refit, and count. Returns {(u, walks): stats}. tau instead makes the
    bound fall within each fork, to see what the term reports when its form is wrong."""
    results = {}
    pool = None
    if jobs > 1:
        import multiprocessing
        pool = multiprocessing.Pool(jobs)
    try:
        for u in slopes:
            tasks = [(seed * 100003 + i, u, tau, tuple(walk_counts), naive, interval) for i in range(n_players)]
            done = pool.map(_avail_task, tasks, chunksize=2) if pool else [_avail_task(t) for t in tasks]
            for w in walk_counts:
                results[(u, w)] = _avail_stats([d[w] for d in done], u)
    finally:
        if pool:
            pool.close()
            pool.join()
    return results


def _avail_stats(pairs, u_true):
    fits = [a for a, _ in pairs if a is not None]
    st = {"players": len(pairs), "fitted": len(fits)}
    if not fits:
        return st
    us = sorted(f[0] for f in fits)
    n = len(us)
    st.update({
        "median": us[n // 2], "lo": us[int(0.05 * (n - 1))], "hi": us[int(math.ceil(0.95 * (n - 1)))],
        "positive": sum(1 for x in us if x > 0) / n, "negative": sum(1 for x in us if x < 0) / n,
        "looks": sum(1 for f in fits if f[1] > AVAIL_LOOKS) / n,
        "looks_right_sign": sum(1 for f in fits if f[1] > AVAIL_LOOKS and f[0] * u_true > 0) / n,
        "A2_bias": statistics.median(f[4] for f in fits), "A2_bias_game": statistics.median(f[5] for f in fits),
        "caught": statistics.fmean(f[6] for f in fits),
    })
    st["sign_right"] = st["positive"] if u_true > 0 else st["negative"] if u_true < 0 else float("nan")
    if all(f[2] is not None for f in fits):
        st["covered"] = sum(1 for f in fits if f[2] <= u_true <= f[3]) / n
    naive = [b for _, b in pairs if b is not None]
    if naive:
        nu = sorted(b[0] for b in naive)
        st["naive_median"] = nu[len(nu) // 2]
        st["naive_looks"] = sum(1 for b in naive if b[1] > AVAIL_LOOKS) / len(naive)
        st["naive_positive"] = sum(1 for x in nu if x > 0) / len(nu)
    return st


def run_avail_recovery(n_players, walk_counts, slopes, seed, jobs, tau=None, interval=False, out=sys.stdout):
    what = ("a chase bound that falls within each fork (tau %.2f s)" % tau) if tau else "the slopes below"
    print("Simulating %d players per row from the distributions in simulate.py (seed %d), with %s, and fitting the term."
          % (n_players, seed, what), file=out)
    print("u is per second. 'sign right' counts fitted slopes with the sign of the true one. 'looks non-zero' is 2 x gain above %.2f."
          % AVAIL_LOOKS, file=out)
    res = avail_recovery(n_players, walk_counts, slopes, seed, jobs, tau, naive=True, interval=interval)
    print("\n%6s %6s %7s %9s %20s %11s %15s %9s | %s"
          % ("true u", "walks", "fitted", "median u", "5th to 95th", "sign right", "looks non-zero", "covered", "ignoring the cut-off: median u, looks non-zero"), file=out)
    for u in slopes:
        for w in walk_counts:
            st = res[(u, w)]
            if not st["fitted"]:
                print("%+6.2f %6d %7d  no fit" % (u, w, 0), file=out)
                continue
            sign = "    -" if u == 0 else "%4.0f%%" % (100 * st["sign_right"])
            cov = "%4.0f%%" % (100 * st["covered"]) if "covered" in st else "    -"
            naive = "%+.3f, %3.0f%%" % (st["naive_median"], 100 * st["naive_looks"]) if "naive_median" in st else "-"
            print("%+6.2f %6d %7d %+9.3f %9s to %+.3f %11s %14.0f%% %9s | %s"
                  % (u, w, st["fitted"], st["median"], "%+.3f" % st["lo"], st["hi"], sign, 100 * st["looks"], cov, naive), file=out)
        last = res[(u, walk_counts[-1])]
        if last["fitted"]:
            print("       at %d walks: %.0f%% of chase forks end in being caught; A2 (the bound at %.0f s) reads %+.0f%% from the truth with the term,"
                  % (walk_counts[-1], 100 * last["caught"], AVAIL_REF, 100 * last["A2_bias"]), file=out)
            print("       and the game's four-number A2 reads %+.0f%%" % (100 * last["A2_bias_game"]), file=out)
        print(file=out)
    print("For true u = 0, 'looks non-zero' is the false-alarm rate. 'covered' is how often the rough 95% range holds the true u (only with --interval).", file=out)
    return 0


# ------------------------------------------------------------------ self-test

def _selftest():
    passed = failed = 0

    def check(name, cond):
        nonlocal passed, failed
        passed += bool(cond)
        failed += not cond
        print("  %-78s %s" % (name, "ok" if cond else "FAIL"))

    P, T, V = predict(10, 0.8, 0.3, 0.2)
    check("predict: accuracy 1/(1+exp(-2Akc)) at k=10, A=0.8, c=0.2", abs(P - 1 / (1 + math.exp(-3.2))) < 1e-12)
    check("predict: mean time tR + (A/kc) tanh(Akc)", abs(T - (0.3 + 0.4 * math.tanh(1.6))) < 1e-12)
    P0, T0, _ = predict(10, 0.8, 0.3, 0)
    check("predict: zero strength gives chance and A squared", P0 == 0.5 and abs(T0 - 0.94) < 1e-12)

    # Exact expected data: the fit must return the parameters that made the summaries.
    true = (12.0, 1.0, 0.6, 0.33)
    cells = []
    for si, A in enumerate(true[1:3]):
        for c in COHS:
            P, T, _ = predict(true[0], A, true[3], c)
            cells.append((si, c, 600, round(600 * P), T))
    x, _ = fit_cells(cells)
    got = (math.exp(x[0]), math.exp(x[1]), math.exp(x[2]), x[3])
    check("fit returns the generating values from noise-free summaries (within 2%)",
          all(abs(g / t - 1) < 0.02 for g, t in zip(got, true)))
    check("fit needs both stages", fit_cells([q for q in cells if q[0] == 0]) is None)
    check("fit needs six cells", fit_cells(cells[:3] + cells[5:7]) is None)
    check("creature grid: patient and flexible is the cat", beast_of({"A1": 1.0, "A2": 0.6}) == "CAT")
    check("creature grid: quick and steady is the fox", beast_of({"A1": 0.5, "A2": 0.5}) == "FOX")
    xs, v = nelder(lambda p: (p[0] - 1) ** 2 + (p[1] + 2) ** 2 + (p[2] - 0.5) ** 2 + (p[3] - 0.1) ** 2, [0, 0, 0, 0])
    check("nelder finds the minimum of a bowl", v < 1e-6 and abs(xs[0] - 1) < 1e-2 and abs(xs[1] + 2) < 1e-2)

    # Recovery against the simulator, at the stated tolerance.
    walker = {"k": 12.0, "A1": 1.0, "A2": 0.6, "tR": 0.33}          # the game's own test walker
    r = simulate_rows(1, RECOVERY_WALKS, 7, params=[walker])[0]
    got = "k %.1f A1 %.2f A2 %.2f tR %.3f" % (r["k"], r["A1"], r["A2"], r["tR"]) if r["fitted"] else "no fit"
    check("recovers the game's test walker (k 12, A1 1.00, A2 0.60, tR 0.33) from %d walks: %s" % (RECOVERY_WALKS, got),
          r["fitted"] and within_tolerance(r))
    rows = simulate_rows(RECOVERY_PLAYERS, RECOVERY_WALKS, 7)
    st = recovery_stats(rows)
    check("%d drawn players, %d walks each: all four within tolerance for %.0f%% (stated: at least %.0f%%)"
          % (RECOVERY_PLAYERS, RECOVERY_WALKS, 100 * st["all_within"], 100 * RECOVERY_SHARE),
          st["n"] == RECOVERY_PLAYERS and st["all_within"] >= RECOVERY_SHARE)
    check("median errors: k %.0f%%, A1 %.0f%%, A2 %.0f%%, tR %.0f ms (limits 15%%, 15%%, 15%%, 45 ms)"
          % (100 * st["k"]["median_abs"], 100 * st["A1"]["median_abs"], 100 * st["A2"]["median_abs"], 1000 * st["tR"]["median_abs"]),
          st["k"]["median_abs"] < 0.15 and st["A1"]["median_abs"] < 0.15 and st["A2"]["median_abs"] < 0.15
          and st["tR"]["median_abs"] < 0.045)

    # Bootstrap and the file path, on a small simulated export.
    import simulate
    text = simulate.generate(players=2, walks=3, seed=5, with_fit=False)
    runs, left = validate.parse(text)
    for r in runs:
        validate.check_run(r)
    groups, skipped = group_runs([("x", runs, left)], "player")
    check("synthetic runs group by simulated player", [g for g, _ in groups] == ["p001", "p002"] and skipped == 0)
    row = fit_group(groups[0][0], groups[0][1], 40, random.Random(1))
    check("bootstrap interval brackets the estimate", row["fitted"] and row["k_lo"] <= row["k"] <= row["k_hi"]
          and row["tR_lo"] <= row["tR"] <= row["tR_hi"])
    check("the truth from the marker is carried into the row", "true_k" in row and row["synthetic"])
    by_run, _ = group_runs([("x", runs, left)], "run")
    check("--by run gives one group per run", len(by_run) == 6)
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "t.csv")
        write_csv(path, [row])
        got = list(csv.reader(open(path, encoding="utf-8")))
    check("CSV has a header and one row per player", got[0] == CSV_COLUMNS and len(got) == 2 and got[1][0] == "p001")

    # Version 2.3: idle forks, and results by order and by pay.
    one = {"stage": "calm", "c": 0.2, "outcome": "right", "rt": 0.7}
    check("a fork flagged idle is never used, even if it carries an answer",
          len(trials_of([one, dict(one, idle=True), dict(one, stage="chase", idle=False)])) == 2)
    text = simulate.generate(players=1, walks=13, seed=5, with_fit=False)
    runs13, _ = validate.parse(text)
    for r in runs13:
        validate.check_run(r)
    comps = compare_kinds(runs13[:5])
    check("five walks: results by order and by pay, two walks a side, the meadow walk left out, called too few",
          [c["key"] for c in comps] == ["order", "pay"] and all([sd["walks"] for sd in c["sides"]] == [2, 2] for c in comps)
          and all(c["left_out"] == 1 and not c["enough"] for c in comps)
          and all(sd["fitted"] and sd["forks_calm"] == 60 for c in comps for sd in c["sides"]))
    import io
    buf = io.StringIO()
    print_kinds("p001", comps, buf)
    check("the printed comparison says plainly that there are too few walks",
          buf.getvalue().count("Too few walks to compare: 2 ") == 2 and "calm-first" in buf.getvalue() and "flat" in buf.getvalue())
    comps = compare_kinds(runs13)
    buf = io.StringIO()
    print_kinds("p001", comps, buf)
    check("thirteen walks: six a side, enough to compare, and the chance difference is stated",
          all([sd["walks"] for sd in c["sides"]] == [6, 6] and c["enough"] for c in comps)
          and "Too few" not in buf.getvalue() and "by chance alone" in buf.getvalue())
    for r in runs13[:5]:
        del r.header["order"], r.header["pay"]
    check("walks from before 2.3 (no order, no pay) give no comparison", compare_kinds(runs13[:5]) == [])
    one_kind = [r for r in runs13[5:] if r.header["order"] == "calm-first"]
    check("walks of one order only give no comparison by order", [c["key"] for c in compare_kinds(one_kind)] == ["pay"])

    # The time-available term.
    check("the reference time is the simulator's (%.1f s)" % AVAIL_REF, simulate.env_mod.AVAIL_REF == AVAIL_REF)
    s0, mean, var = cut_off(0.0, 1.0, 1.0, 2.0 / 3.0, 1.0)
    want = (4 / math.pi) * sum((-1) ** j / (2 * j + 1) * math.exp(-(2 * j + 1) ** 2 * math.pi ** 2 / 8) for j in range(30))
    check("cut_off: chance of no decision by 1 s at zero drift and bound 1 matches the textbook series (%.4f)" % want,
          abs(s0 - want) < 1e-9 and 0.37 < s0 < 0.372)
    P, T, V = predict(10, 0.7, 0.0, 0.08)
    check("cut_off: a far cut-off changes nothing", cut_off(0.8, 0.7, T, V, 60.0) == (0.0, T, V))
    check("cut_off: no time at all means no decision", cut_off(0.8, 0.7, T, V, 0.0)[0] == 1.0)
    d, steps = 0.6, 3000
    area = sum(cut_off(0.8, 0.7, T, V, d * (i + 0.5) / steps)[0] for i in range(steps)) * d / steps      # integral of the survival curve
    s0, mean, var = cut_off(0.8, 0.7, T, V, d)
    check("cut_off: the cut-off mean agrees with integrating the survival curve (%.4f s against %.4f s)"
          % (mean, (area - d * s0) / (1 - s0)), abs(mean - (area - d * s0) / (1 - s0)) < 2e-4 and 0 < mean < min(d, T))
    check("cut_off: a nearer cut-off means more forks lost and faster answers among the rest",
          cut_off(0.8, 0.7, T, V, 0.3)[0] > s0 > cut_off(0.8, 0.7, T, V, 1.2)[0] and cut_off(0.8, 0.7, T, V, 0.3)[1] < mean)
    # An independent check: walk 3,000 simulated decisions in 1 ms steps and count. Stepping
    # in time makes the bound look farther away by 0.583 x sqrt(step), a standard correction.
    mc, m_, A_, d_, dt = random.Random(11), 1.0, 0.7, 0.6, 0.001
    late, times = 0, []
    for _ in range(3000):
        e = t = 0.0
        while abs(e) < A_ and t < d_:
            e += m_ * dt + math.sqrt(dt) * mc.gauss(0, 1)
            t += dt
        if abs(e) < A_:
            late += 1
        else:
            times.append(t)
    A_eff = A_ + 0.583 * math.sqrt(dt)
    _, T_, V_ = predict(m_, A_eff, 0.0, 1.0)
    s0_, mean_, var_ = cut_off(m_, A_eff, T_, V_, d_)
    check("cut_off agrees with 3,000 decisions simulated step by step (undecided %.3f against %.3f; mean %.3f s against %.3f s)"
          % (late / 3000.0, s0_, statistics.fmean(times), mean_),
          abs(late / 3000.0 - s0_) < 0.03 and abs(statistics.fmean(times) - mean_) < 0.012
          and abs(statistics.pvariance(times) - var_) < 0.2 * var_)
    cf = {"stage": "chase", "c": 0.2, "avail": 1.5, "outcome": "right", "rt": 0.6}
    calm_c, chase_c = avail_data([one, cf, dict(cf, outcome="caught", rt=None), dict(cf, outcome="caught", rt=None, idle=True)])
    check("avail_data: answered and caught chase forks go in, idle ones do not",
          len(calm_c) == 1 and chase_c == [(0.2, 1.5, True, 0.6), (0.2, 1.5, None, None)])
    check("the term is not fitted on a handful of forks", fit_avail([one, cf]) is None)
    res = avail_recovery(6, [10], [0.0, 0.3], seed=3, jobs=1)
    zero, slope = res[(0.0, 10)], res[(0.3, 10)]
    check("six simulated players with a true slope of +0.3, 10 walks each: every fitted slope is positive (median %+.2f)" % slope["median"],
          slope["fitted"] == 6 and slope["sign_right"] == 1.0 and 0.15 < slope["median"] < 0.45 and slope["looks"] >= 0.5)
    check("six with no slope: the fitted slope stays near zero (median %+.2f)" % zero["median"],
          zero["fitted"] == 6 and abs(zero["median"]) < 0.12)
    check("ignoring the cut-off pushes the slope up (median %+.2f against %+.2f with no true slope)" % (zero["naive_median"], zero["median"]),
          zero["naive_median"] > zero["median"])
    r = fit_avail([f for run in runs13 for _, f in run.forks], interval=True)
    check("the rough 95%% range brackets the estimate (u %+.2f, range %+.2f to %+.2f; this player has no slope)" % (r["u"], r["u_lo"], r["u_hi"]),
          r["u_lo"] < r["u"] < r["u_hi"] and r["u_lo"] < 0 < r["u_hi"] and not r["looks_nonzero"])
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "t.jsonl")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(simulate.generate(players=1, walks=5, seed=5, with_fit=False))
        import subprocess
        done = subprocess.run([sys.executable, os.path.abspath(__file__), path, "--boot", "0", "--avail"],
                              capture_output=True, text=True)
        code, printed = done.returncode, done.stdout
    check("the command line prints the four numbers, both comparisons and the time-available term with its caution",
          code == 0 and "by order" in printed and "by pay" in printed and "u per second" in printed and "Read this before believing" in printed)

    # The single-file starter must give the same answer as this script (stated tolerance: 1e-9 relative).
    import driftlight_starter as starter
    sample = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sample", "synthetic-v2.jsonl")
    if os.path.exists(sample):
        groups, _ = group_runs(validate.load([sample]), "all")
        row = fit_group("all", groups[0][1], 40, random.Random(1))
        walks = {}
        sforks = starter.read_forks(sample, walks)
        piles = starter.group_forks(sforks)
        best = starter.fit([starter.cell(key, pile) for key, pile in piles.items()])
        got, ranges = starter.numbers(best), starter.bootstrap(piles, best, draws=40, seed=1)
        worst = max([abs(got[q] / row[q] - 1) for q in PARAMS] + [abs(ranges[q][0] / row[q + "_lo"] - 1) for q in PARAMS]
                    + [abs(ranges[q][1] / row[q + "_hi"] - 1) for q in PARAMS])
        check("driftlight_starter.py matches this script on the pooled sample (largest difference %.1e, allowed 1e-9)" % worst,
              worst <= STARTER_TOL and sum(len(v) for v in piles.values()) == row["forks_calm"] + row["forks_chase"]
              and starter.creature(got["A1"], got["A2"]).upper() == row["beast"])
        comps = {c["key"]: c for c in compare_kinds(groups[0][1])}
        worst, same_walks = 0.0, True
        for key, values in starter.KINDS:
            for mine, theirs in zip(comps[key]["sides"], starter.side_by_side(sforks, walks, key, values)):
                same_walks = same_walks and mine["walks"] == theirs["walks"] and mine["value"] == theirs["value"]
                worst = max([worst] + [abs(theirs["fit"][q] / mine[q] - 1) for q in PARAMS]
                            + [abs(theirs[st][1] - mine["acc_" + st]) + abs(theirs[st][2] - mine["median_rt_" + st]) for st in FIT_STAGES])
        check("the starter's tables by order and by pay match this script's on the sample (largest difference %.1e)" % worst,
              worst <= STARTER_TOL and same_walks and set(comps) == {"order", "pay"})
    else:
        check("driftlight_starter.py matches this script (sample file not found)", False)

    print("fit.py self-test: %d passed, %d failed" % (passed, failed))
    return 1 if failed else 0


def main(argv=None):
    ap = argparse.ArgumentParser(description="Fit the game's four-parameter decision model to run records.")
    ap.add_argument("paths", nargs="*", help="exported or pooled .jsonl files, or - for standard input")
    ap.add_argument("--by", choices=("player", "run", "all"), default="player", help="what one fit covers (default: player)")
    ap.add_argument("--boot", type=int, default=200, help="bootstrap redraws per fit; 0 turns intervals off (default 200)")
    ap.add_argument("--seed", type=int, default=1, help="seed for the bootstrap (default 1)")
    ap.add_argument("--csv", help="write one row per player to this file")
    ap.add_argument("--kinds", choices=("auto", "each", "off"), default="auto",
                    help="results by order and by pay: auto prints them for up to 3 players (default), each for every player, off never")
    ap.add_argument("--avail", action="store_true",
                    help="also fit the time-available term: how the chase bound depends on the time the player had")
    ap.add_argument("--recovery", action="store_true", help="simulate known players, refit them, print the errors")
    ap.add_argument("--avail-recovery", action="store_true",
                    help="simulate players with and without a time-available slope, fit the term, print how often it is right")
    ap.add_argument("--players", type=int, default=None, help="players for --recovery (default 40) and --avail-recovery (default 100)")
    ap.add_argument("--walks", default=None, help="walks per player for --recovery (default 1,5,20) and --avail-recovery (default 1,5,10,20)")
    ap.add_argument("--slopes", default="0,0.1,0.2", help="true slopes u for --avail-recovery (default 0,0.1,0.2)")
    ap.add_argument("--tau", type=float, default=None,
                    help="for --avail-recovery: simulate a chase bound that falls within each fork with this time constant, in seconds")
    ap.add_argument("--interval", action="store_true", help="for --avail-recovery: also compute the rough 95%% range and its coverage (slow)")
    ap.add_argument("--jobs", type=int, default=1, help="worker processes for --avail-recovery (default 1)")
    ap.add_argument("--selftest", action="store_true", help="run the built-in checks and exit")
    a = ap.parse_args(argv)
    if a.selftest:
        return _selftest()
    if a.recovery:
        return run_recovery(a.players or 40, [int(x) for x in (a.walks or "1,5,20").split(",")], a.seed)
    if a.avail_recovery:
        return run_avail_recovery(a.players or 100, [int(x) for x in (a.walks or "1,5,10,20").split(",")],
                                  [float(x) for x in a.slopes.split(",")], a.seed, max(1, a.jobs), a.tau, a.interval)
    if not a.paths:
        ap.error("give at least one file, or --recovery, --avail-recovery or --selftest")
    try:
        loaded = validate.load(a.paths)
    except (OSError, UnicodeDecodeError) as err:
        print("cannot read input (%s)" % err, file=sys.stderr)
        return 2
    groups, skipped = group_runs(loaded, a.by)
    if skipped:
        print("skipped %d invalid run%s (run validate.py to see why)" % (skipped, "" if skipped == 1 else "s"))
    if not groups:
        print("no valid runs to fit")
        return 1
    rng = random.Random(a.seed)
    rows = [fit_group(label, runs, a.boot, rng) for label, runs in groups]
    print_rows(rows)
    if a.boot:
        print("Square brackets: rough 95%% intervals from %d bootstrap redraws of forks." % a.boot)
    n_idle = sum(1 for _, runs in groups for r in runs for _, f in r.forks if validate.is_idle(f))
    if n_idle:
        print("Skipped %d fork%s flagged idle (the player was away)." % (n_idle, "" if n_idle == 1 else "s"))
    st = recovery_stats(rows)
    if st:
        print()
        print_recovery(st)
    if a.kinds != "off" and a.by != "run":
        comps = [(label, compare_kinds(runs)) for label, runs in groups]
        comps = [(label, c) for label, c in comps if c]
        if comps and (a.kinds == "each" or len(comps) <= 3):
            for label, c in comps:
                print_kinds(label, c)
        elif comps:
            print("\n%d players have walks of both orders or both pay rules. --kinds each prints them side by side for every player;"
                  % len(comps))
            print("--by all pools everyone into one comparison.")
    if a.avail:
        print_avail([(label, len(runs), fit_avail([f for r in runs for _, f in r.forks], interval=True)) for label, runs in groups])
    if a.csv:
        write_csv(a.csv, rows)
        print("wrote %d row%s to %s" % (len(rows), "" if len(rows) == 1 else "s", a.csv))
    return 0 if any(r["fitted"] for r in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
