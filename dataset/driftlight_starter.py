#!/usr/bin/env python3
"""Driftlight starter: read your own runs and fit your own decision model.

    python3 driftlight_starter.py my_runs.jsonl      (or --selftest to check the script)

Get the file in the game: menu, "Your data", COPY MY RUNS, paste into a plain text file
and save. This runs on your computer with Python 3.9 or later and sends nothing anywhere.

The model is the one the game fits after a Long Walk (js/model.js): a drift-diffusion
model after Palmer, Huk and Shadlen (2005), "The effect of stimulus strength on the speed
and accuracy of a perceptual decision", Journal of Vision 5. Evidence for the true side
builds at a rate k * c (c is the swarm strength) until it reaches a bound A on one side
or the other. Four numbers describe a player:

    k    sight: how fast evidence builds
    A1   patience in the quiet wood: how much evidence you ask for before turning
    A2   patience in the chase
    tR   reflex: the seconds of every answer spent seeing and pressing

    share of right turns  = 1 / (1 + exp(-2 * A * k * c))
    mean time to answer   = tR + (A / (k * c)) * tanh(A * k * c)

Walks from game version 2.3 and early 2.4 could start with either wood ("order") and could pay
by streak or flat ("pay"). Every walk now starts with the quiet wood and pays by streak. When
your file holds both kinds, the script also shows them side by side.
Forks that went by while you were away (flagged "idle") are never used.
"""
import json
import math
import random
import statistics
import sys

STRENGTHS = (0.05, 0.1, 0.2, 0.4, 0.8)      # share of the swarm that drifts together
STAGES = ("calm", "chase")                  # the quiet wood and the chase
PARTS = ("k", "A1", "A2", "tR")
KINDS = (("order", ("calm-first", "chase-first")), ("pay", ("streak", "flat")))
ENOUGH_WALKS = 5                            # fewer than this on a side is too few to compare

def pick_forks(lines, walks=None):
    """Answered quiet-wood and chase forks as (stage, strength, was_right, seconds, run id), and
    the number of record lines seen. Forks flagged idle and runs marked excluded are left out.
    If walks is a dict it is filled with one entry per Long Walk:
    {run id: {"order", "pay", "meadow", "done"}}."""
    forks, records, left_out = [], [], set()
    walks = {} if walks is None else walks
    for ln in lines:
        try:
            rec = json.loads(ln)
        except ValueError:
            continue                            # not a record line; skip it
        if isinstance(rec, dict):
            records.append(rec)
    for rec in records:                         # first the run and end lines: what kind of walk each run was
        run = rec.get("id") if rec.get("type") == "run" else rec.get("run")
        if rec.get("excluded") is True:
            left_out.add(run)                   # a run you left out; the game does not export these
        if rec.get("type") == "run" and rec.get("mode") == "walk":
            walks[run] = {"order": rec.get("order"), "pay": rec.get("pay"), "meadow": False, "done": False}
        if rec.get("type") == "end" and run in walks:
            walks[run]["done"] = rec.get("completed") is True
    for rec in records:                         # then the forks
        run = rec.get("run")
        if rec.get("type") != "fork" or run in left_out or rec.get("idle") is True:
            continue
        if rec.get("stage") == "learn" and run in walks:
            walks[run]["meadow"] = True
        if (rec.get("stage") in STAGES and rec.get("c") in STRENGTHS
                and rec.get("outcome") in ("right", "wrong") and isinstance(rec.get("rt"), (int, float))):
            forks.append((rec["stage"], rec["c"], rec["outcome"] == "right", rec["rt"], run))
    for run in left_out:
        walks.pop(run, None)
    return forks, len(records)

def read_forks(path, walks=None):
    """The forks of pick_forks, read from a file, with a plain message when the file is no use."""
    try:
        with open(path, encoding="utf-8-sig", errors="replace") as fh:
            lines = [ln.strip() for ln in fh if ln.strip()]
    except OSError as err:
        sys.exit("Cannot open %s (%s)." % (path, err.strerror or err))
    if not lines:
        sys.exit("%s is empty. In the game: menu, Your data, COPY MY RUNS, then paste and save." % path)
    forks, records = pick_forks(lines, walks)
    if records == 0:
        sys.exit("%s does not look like a Driftlight export. Paste your runs into a plain text file." % path)
    if not forks:
        sys.exit("No Long Walk forks in %s. Use COPY MY RUNS (not COPY MY MODEL) after a Long Walk." % path)
    return forks

def group_forks(forks):
    """Sort the forks into piles, one per (stage number, strength)."""
    keys = sorted({(STAGES.index(f[0]), f[1]) for f in forks})
    return {key: [f for f in forks if (STAGES.index(f[0]), f[1]) == key] for key in keys}

def cell(key, pile):
    """Summary of one pile: (stage number, strength, forks, right turns, mean time)."""
    return (key[0], key[1], len(pile), sum(f[2] for f in pile), sum(f[3] for f in pile) / len(pile))

def predict(k, A, tR, c):
    """What the model expects at strength c: share right, mean time, spread of the decision time."""
    m, x = k * c, A * k * c
    share = 1 / (1 + math.exp(-2 * x))
    th = math.tanh(x)
    mean_time = A * A if m < 1e-6 else (A / m) * th
    var = (2 / 3) * A ** 4 if m < 1e-3 else (A * th - A * x * (1 - th * th)) / m ** 3
    return share, tR + mean_time, max(var, 1e-5)

def misfit(p, cells):
    """How badly p = [log k, log A1, log A2, tR] explains the cells. Lower is better."""
    k, A1, A2, tR = [math.exp(min(v, 9)) for v in p[:3]] + [p[3]]     # min() only stops exp() overflowing
    if not (0.08 <= tR <= 1.2 and 0.3 <= k <= 150 and 0.12 <= A1 <= 3 and 0.12 <= A2 <= 3):
        return 1e9                                         # outside the range the game allows
    total = 0.0
    for stage, c, n, right, mean_rt in cells:
        share, t, var = predict(k, (A1, A2)[stage], tR, c)
        share = min(0.98, max(0.02, share))
        total -= right * math.log(share) + (n - right) * math.log(1 - share)     # the choices
        v = (var + 0.01) / n
        total += (mean_rt - t) ** 2 / (2 * v) + 0.5 * math.log(v)                # the mean time
    return total

def nelder_mead(f, start, steps, iters):
    """A small downhill search: move a cloud of five guesses toward lower f."""
    n = len(start)
    pts = [list(start)] + [[v + (steps[i] if i == j else 0) for j, v in enumerate(start)] for i in range(n)]
    vals = [f(p) for p in pts]
    for _ in range(iters):
        order = sorted(range(n + 1), key=lambda i: vals[i])
        pts, vals = [pts[i] for i in order], [vals[i] for i in order]
        if abs(vals[n] - vals[0]) < 1e-7:
            break
        mid = [sum(pts[i][j] for i in range(n)) / n for j in range(n)]      # centre of the best four
        def along(t):                                                       # a point on the line from mid to the worst
            return [mid[j] + t * (pts[n][j] - mid[j]) for j in range(n)]
        reflect = along(-1)
        fr = f(reflect)
        if fr < vals[0]:                        # better than the best: try twice as far
            stretch = along(-2)
            fs = f(stretch)
            pts[n], vals[n] = (stretch, fs) if fs < fr else (reflect, fr)
        elif fr < vals[n - 1]:
            pts[n], vals[n] = reflect, fr
        else:                                   # no luck: step halfway back, or pull every guess toward the best
            inside = along(0.5)
            fi = f(inside)
            if fi < vals[n]:
                pts[n], vals[n] = inside, fi
            else:
                for i in range(1, n + 1):
                    pts[i] = [pts[0][j] + 0.5 * (pts[i][j] - pts[0][j]) for j in range(n)]
                    vals[i] = f(pts[i])
    return pts[0], vals[0]

def fit(cells, start=None):
    """Best [log k, log A1, log A2, tR] for the cells, or None when there is too little to go on."""
    if len(cells) < 6 or {c[0] for c in cells} != {0, 1}:
        return None
    if start is not None:                       # a quick refit near a known answer (for the bootstrap)
        best = nelder_mead(lambda p: misfit(p, cells), start, (0.12, 0.12, 0.12, 0.03), 300)
    else:                                       # the game's twelve starting guesses
        fastest, best = min(c[4] for c in cells), None
        for k0 in (4, 10, 22):
            for a0 in (0.55, 0.95):
                for t0 in (fastest * 0.45, fastest * 0.75):
                    guess = [math.log(k0), math.log(a0), math.log(a0 * 0.8), min(1.0, max(0.12, t0))]
                    r = nelder_mead(lambda p: misfit(p, cells), guess, (0.35, 0.35, 0.35, 0.08), 500)
                    if best is None or r[1] < best[1]:
                        best = r
    return best[0] if best[1] < 1e8 else None

def numbers(p):
    return {"k": math.exp(p[0]), "A1": math.exp(p[1]), "A2": math.exp(p[2]), "tR": p[3]}

def bootstrap(groups, best, draws=200, seed=1):
    """Rough 95% ranges: redraw each pile of forks with replacement, refit, and repeat."""
    rng = random.Random(seed)
    found = {name: [] for name in PARTS}
    for _ in range(draws):
        cells = [cell(key, [pile[int(rng.random() * len(pile))] for _ in pile]) for key, pile in groups.items()]
        p = fit(cells, start=best)
        if p is not None:
            for name, v in numbers(p).items():
                found[name].append(v)
    for name, vals in found.items():
        vals.sort()
        last = len(vals) - 1
        found[name] = (vals[int(0.025 * last)], vals[math.ceil(0.975 * last)]) if last >= 19 else None
    return found

def creature(A1, A2):
    """The game's nine creatures: patience in the quiet wood, by what the chase did to it."""
    flex = 1 - A2 / A1
    col = 0 if flex >= 0.18 else 2 if flex <= -0.1 else 1
    row = 0 if A1 >= 0.85 else 2 if A1 < 0.6 else 1
    return (("Cat", "Owl", "Tortoise"), ("Otter", "Stag", "Heron"), ("Hare", "Fox", "Sparrow"))[row][col]

def side_by_side(forks, walks, field, values):
    """Results for each value of a run-header field ("order" or "pay"), or None when the
    file does not hold both. Only finished walks from version 2.3 on are used, and not the
    first walk (the one with the meadow): that one is always calm-first with streak pay."""
    rows = []
    for value in values:
        runs = {run for run, w in walks.items() if w[field] == value and w["done"] and not w["meadow"]}
        mine = [f for f in forks if f[4] in runs]
        row = {"value": value, "walks": len(runs), "fit": None}
        for stage in STAGES:
            pile = [f for f in mine if f[0] == stage]
            row[stage] = (len(pile), sum(f[2] for f in pile) / len(pile), statistics.median(f[3] for f in pile)) if pile else None
        best = fit([cell(key, pile) for key, pile in group_forks(mine).items()]) if mine else None
        if best is not None:
            row["fit"] = numbers(best)
        rows.append(row)
    return rows if all(r["walks"] for r in rows) else None

def print_side_by_side(field, rows):
    print("\nBy %s:" % field)
    print("  %-12s %5s  %-27s %-22s %6s %6s %6s %7s" % ("", "walks", "quiet wood: right, median", "chase: right, median", "k", "A1", "A2", "tR"))
    for r in rows:
        parts = ["%3.0f%%, %.3f s" % (100 * r[st][1], r[st][2]) if r[st] else "none" for st in STAGES]
        got = "%6.1f %6.2f %6.2f %7.3f" % tuple(r["fit"][name] for name in PARTS) if r["fit"] else "  not enough to fit"
        print("  %-12s %5d  %-27s %-22s %s" % (r["value"], r["walks"], parts[0], parts[1], got))
    if min(r["walks"] for r in rows) < ENOUGH_WALKS:
        print("  Too few walks to compare: %d and %d. It takes about %d of each before a difference in these numbers"
              % (rows[0]["walks"], rows[1]["walks"], ENOUGH_WALKS))
        print("  means anything. With two walks on a side, the same simulated player differs from itself by a fifth one time in ten.")
    else:
        print("  With %d or more walks on each side a difference in A1 or A2 of about an eighth can still be chance." % ENOUGH_WALKS)

def simulate(k, A1, A2, tR, per_cell, rng):
    """Forks from a player with known numbers (the same method as the game's test walker)."""
    forks, dt = [], 0.002
    for stage, A in (("calm", A1), ("chase", A2)):
        for c in STRENGTHS:
            for _ in range(per_cell):
                e = t = 0.0
                while abs(e) < A and t < 6:
                    e += k * c * dt + math.sqrt(dt) * rng.gauss(0, 1)
                    t += dt
                forks.append((stage, c, e > 0, max(0.16, t + tR + rng.gauss(0, 0.03))))
    return forks

def selftest():
    """Make 300 forks (about five walks) from known numbers and check the fit finds them again."""
    true = {"k": 12.0, "A1": 1.0, "A2": 0.6, "tR": 0.33}
    forks = simulate(per_cell=30, rng=random.Random(7), **true)
    got = numbers(fit([cell(key, pile) for key, pile in group_forks(forks).items()]))
    ok = creature(got["A1"], got["A2"]) == "Cat"
    for name, limit in (("k", 0.30), ("A1", 0.25), ("A2", 0.25), ("tR", 0.06)):     # allowed: 30%, 25%, 25%, 60 ms
        error = abs(got[name] - true[name]) if name == "tR" else abs(got[name] / true[name] - 1)
        ok = ok and error <= limit
        print("  %-2s true %6.3f  fitted %6.3f  %s" % (name, true[name], got[name], "ok" if error <= limit else "FAIL"))
    # Version 2.3: a fork flagged idle and a run marked excluded must not be used.
    run = {"type": "run", "id": "a", "mode": "walk", "order": "chase-first", "pay": "flat"}
    fork = {"type": "fork", "run": "a", "stage": "chase", "c": 0.2, "outcome": "right", "rt": 0.5}
    lines = [run, fork, dict(fork, idle=True), {"type": "end", "run": "a", "completed": True},
             dict(run, id="b", excluded=True), dict(fork, run="b")]
    walks = {}
    picked, _ = pick_forks([json.dumps(rec) for rec in lines], walks)
    skips = len(picked) == 1 and list(walks) == ["a"] and walks["a"] == {"order": "chase-first", "pay": "flat", "meadow": False, "done": True}
    print("  idle forks and excluded runs are skipped  %s" % ("ok" if skips else "FAIL"))
    # Side by side: four finished walks, two of each order, made from the same known numbers.
    walks, pooled = {}, []
    for i, order in enumerate(("calm-first", "chase-first", "calm-first", "chase-first")):
        walks[i] = {"order": order, "pay": "streak", "meadow": False, "done": True}
        pooled += [f + (i,) for f in simulate(per_cell=6, rng=random.Random(20 + i), **true)]
    rows = side_by_side(pooled, walks, "order", KINDS[0][1])
    sides = bool(rows) and [r["walks"] for r in rows] == [2, 2] and all(r["fit"] for r in rows) and side_by_side(pooled, walks, "pay", KINDS[1][1]) is None
    print("  walks are split by order, and not by pay when only one pay rule is there  %s" % ("ok" if sides else "FAIL"))
    ok = ok and skips and sides
    print("self-test " + ("passed" if ok else "FAILED"))
    return 0 if ok else 1

def main(argv):
    if argv == ["--selftest"]:
        return selftest()
    if len(argv) != 1 or argv[0].startswith("-"):
        sys.exit("Usage: python3 driftlight_starter.py my_runs.jsonl")
    walks = {}
    forks = read_forks(argv[0], walks)
    groups = group_forks(forks)
    print("%d answered Long Walk forks went in." % len(forks))
    print("\n%-11s %8s %6s %7s %12s" % ("stage", "strength", "forks", "right", "median time"))
    for (stage, c), pile in groups.items():
        print("%-11s %7.0f%% %6d %6.0f%% %10.3f s" % (("quiet wood", "chase")[stage], c * 100, len(pile),
              100 * sum(f[2] for f in pile) / len(pile), statistics.median(f[3] for f in pile)))
    best = fit([cell(key, pile) for key, pile in groups.items()])
    if best is None:
        print("\nNot enough to fit yet: the model needs several strengths in both stages. Finish a Long Walk.")
        return 1
    got, ranges = numbers(best), bootstrap(groups, best)
    print("\nYour four numbers, with a rough 95% range from 200 bootstrap redraws:")
    for name, label, fmt in zip(PARTS, ("sight", "patience, quiet wood", "patience, chase", "reflex, seconds"),
                                ("%.1f", "%.2f", "%.2f", "%.3f")):
        r = ranges[name]
        print("  %-2s %-21s %s%s" % (name, label, fmt % got[name], ("   [" + fmt + " to " + fmt + "]") % r if r else ""))
    print("\nThat reads as the %s." % creature(got["A1"], got["A2"]))
    if len(forks) < 250:
        print("One walk (60 forks) pins these numbers only loosely. Five walks pooled is much steadier.")
    for field, values in KINDS:
        rows = side_by_side(forks, walks, field, values)
        if rows:
            print_side_by_side(field, rows)
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
