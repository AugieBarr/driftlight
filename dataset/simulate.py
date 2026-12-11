#!/usr/bin/env python3
"""Generate a synthetic Driftlight dataset in schema 2.

Nothing this script writes comes from a person. It runs simulated drift-diffusion
players through the game's Long Walk and writes the records in the same JSON Lines
format the game exports, so the rest of the kit can be tried before any real export
exists.

How a run is made:
  * The rules come from env/driftlight_env.py, which is imported, not copied: the
    stimulus (67 to 72 lights, 50 ms steps, 4 percent respawn), the calm stage (6 s
    limit, 10 lights times the streak multiplier, a flame per wrong turn, 15 lights
    when the third flame goes) and the chase (gap 0.75, falling 0.34 per second,
    +0.22 per right turn, caught at zero for 12 lights, pay rising with speed).
  * A walk is two stages of 30 forks each, six at each of five strengths, shuffled,
    every direction an independent coin flip (game version 2.3). Score and streak
    carry from one stage to the next, as in js/game.js.
  * A simulated player's first walk is the meadow (five practice forks), the calm stage,
    then the chase, with streak pay, as a real player's first walk is. Every later walk
    is one of four kinds: order ("calm-first" or "chase-first") by pay ("streak" or
    "flat"), dealt in a shuffled cycle of four, so walks 2 to 5 hold each kind once.
    The run header says which in "order" and "pay".
  * Flat pay: every right turn in the two stages pays 2.5 times the base (25 lights in
    the calm stage, (6 + 10 x speed) x 2.5 in the chase) and streaks multiply nothing.
  * The player is the environment's drift-diffusion agent with four numbers: k, A1
    (calm bound), A2 (chase bound) and tR (non-decision time). They are drawn once per
    player from the distributions in POPULATION below and do not change between walks.
    Pay and order do not change how a simulated player decides.
  * With --u the chase bound also depends on the time available at each fork:
    A2 x exp(u x (avail - 2 s)). The default is u = 0, a fixed chase bound.

Every run header carries a "synthetic" object that says so and names the generator,
the release, the seed, the simulated player and that player's four numbers.

What the synthetic records do not have: the deep wood and the daily path, runs left
early, early presses, restarts, pauses, forks flagged "idle", slow frames, touch input,
a shadow, learning, fatigue, lapses, any reaction to how a walk pays or which stage
comes first, or any difference between people beyond the four numbers. Reaction times sit
on a 50 ms grid plus tR. "sseed" seeds this script's Python generator; it does not
regenerate "ev" through the game's own dot code.

Usage:
    python3 simulate.py --out sample/synthetic-v2.jsonl    the sample (40 players x 5 walks)
    python3 simulate.py --players 10 --walks 8 --seed 3 --out my.jsonl
    python3 simulate.py --players 10 --walks 9 --u 0.2 --out slope.jsonl
    python3 simulate.py --pay-calibration                  lights per walk under each pay rule
    python3 simulate.py --describe                         print the distributions
    python3 simulate.py --selftest

Standard library only. Python 3.9 or later. No network.
"""
from __future__ import annotations

import argparse
import datetime
import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "env"))
import driftlight_env as env_mod  # noqa: E402
import validate  # noqa: E402

GENERATOR = "dataset/simulate.py"
RELEASE = "synthetic-v2"
DEFAULT_SEED = 20261210
DEFAULT_PLAYERS, DEFAULT_WALKS = 40, 5
GAME_VERSION = "2.3"          # the game version whose record layout is written
DRAGON_MAX_WRONG = 1          # the game's rule since 2.2: at most one wrong turn (DL.LEGEND_RULES)
CANVAS = {"W": 320, "H": 200, "S": 3, "dpr": 2, "hz": 60}
LEARN_QUEUE = [{"c": c, "dir": d} for c, d in ((0.8, -1), (0.8, 1), (0.4, -1), (0.4, 1), (0.2, -1))]
STAGE_GAP_S = 4.0             # nominal pause between stages, for t0 only

# Where the simulated players come from. These are round numbers chosen to span
# plausible play, with the game's own test walker (k 12, A1 1.0, A2 0.6, tR 0.33)
# near the middle. They are not estimates from people.
POPULATION = {
    "k":    {"dist": "lognormal", "median": 10.0, "sigma": 0.35, "clip": (4.0, 25.0)},
    "A1":   {"dist": "lognormal", "median": 0.90, "sigma": 0.25, "clip": (0.45, 1.60)},
    "flex": {"dist": "normal", "mean": 0.25, "sd": 0.15, "clip": (-0.15, 0.55)},   # A2 = A1 * (1 - flex), at least 0.30
    "tR":   {"dist": "normal", "mean": 0.36, "sd": 0.05, "clip": (0.25, 0.50)},
}


def _clip(v, lo_hi):
    return max(lo_hi[0], min(lo_hi[1], v))


def draw_player(rng):
    """Four numbers for one simulated player, rounded as they are stored in the marker."""
    P = POPULATION
    k = _clip(P["k"]["median"] * math.exp(rng.gauss(0.0, P["k"]["sigma"])), P["k"]["clip"])
    A1 = _clip(P["A1"]["median"] * math.exp(rng.gauss(0.0, P["A1"]["sigma"])), P["A1"]["clip"])
    flex = _clip(rng.gauss(P["flex"]["mean"], P["flex"]["sd"]), P["flex"]["clip"])
    tR = _clip(rng.gauss(P["tR"]["mean"], P["tR"]["sd"]), P["tR"]["clip"])
    return {"k": round(k, 3), "A1": round(A1, 3), "A2": round(max(0.30, A1 * (1.0 - flex)), 3), "tR": round(tR, 3)}


def describe():
    lines = ["Simulated players (release %s). Not estimated from people." % RELEASE]
    for name, d in POPULATION.items():
        if d["dist"] == "lognormal":
            lines.append("  %-4s lognormal, median %.2f, sigma %.2f, clipped to %.2f..%.2f"
                         % (name, d["median"], d["sigma"], d["clip"][0], d["clip"][1]))
        else:
            lines.append("  %-4s normal, mean %.2f, sd %.2f, clipped to %.2f..%.2f"
                         % (name, d["mean"], d["sd"], d["clip"][0], d["clip"][1]))
    lines.append("  A2   A1 * (1 - flex), at least 0.30")
    lines.append("  Each player keeps the same four numbers for every walk.")
    lines.append("  Walk 1: meadow, calm, chase, streak pay. Later walks: the four kinds (order by pay) in a shuffled cycle.")
    lines.append("  Flat pay is %.1f times the base. Directions are coin flips; six forks per strength per stage."
                 % env_mod.RULES["flat_mult"])
    return "\n".join(lines)


def _num(x, nd=3):
    """A number as JSON.stringify would show it: 6, not 6.0."""
    r = round(x, nd)
    return int(r) if r == int(r) else r


def _rid(rng):
    return "syn" + "".join("abcdefghijklmnopqrstuvwxyz0123456789"[int(rng.random() * 36)] for _ in range(7))


def simulate_walk(params, rng, nth=1, day="2026-12-10", hour=12, with_learn=False, with_fit=True,
                  player="p001", gen_seed=0, order="calm-first", pay="streak", flat_mult=None):
    """One Long Walk by one simulated player. Returns (header, forks, end) as dicts.
    params holds k, A1, A2, tR and optionally u (chase bound x exp(u x (avail - 2 s)))
    or tau (chase bound falling within a fork; for testing only). flat_mult overrides
    the game's 2.5 and is used only by the pay calibration."""
    rules = {} if flat_mult is None else {"flat_mult": flat_mult}
    R = validate.js_round(min(CANVAS["W"] * 0.25, CANVAS["H"] * 0.26))
    n_dots = env_mod.n_dots_for(R)
    rid = _rid(rng)
    header = {
        "type": "run", "schema": validate.SCHEMA, "id": rid, "version": GAME_VERSION, "day": day, "hour": hour,
        "nth": nth, "mode": "walk", "seed": rng.getrandbits(32), "practice": False, "order": order, "pay": pay,
        "W": CANVAS["W"], "H": CANVAS["H"], "S": CANVAS["S"], "dpr": CANVAS["dpr"], "hz": CANVAS["hz"],
        "R": R, "ndots": n_dots, "st": _num(env_mod.step_px_for(R)), "stepMs": int(env_mod.STEP_S * 1000),
        "respawn": env_mod.RESPAWN, "gen": "dots/1", "device": "desktop", "touch": False, "reduced": False,
        "sound": False, "shadow": None,
        "synthetic": {"is_synthetic": True, "generator": GENERATOR, "release": RELEASE, "seed": gen_seed,
                      "player": player, "model": "ddm5" if params.get("u") or params.get("tau") else "ddm4",
                      "params": dict(params)},
    }
    agent = env_mod.DDMAgent(k=params["k"], A={"calm": params["A1"], "chase": params["A2"]},
                             n_dots=n_dots, seed=rng.getrandbits(32),
                             u=params.get("u", 0.0), tau=params.get("tau"))
    forks, score, streak, answered, right, t_off = [], 0, 0, 0, 0, 0.0
    core_wrong = caught = core_answered = 0
    for stage in env_mod.walk_stages(order, first=with_learn):
        learn = stage == "learn"
        env = env_mod.DriftlightEnv(
            stage="chase" if stage == "chase" else "calm", R=R, seed=rng.getrandbits(32),
            nondecision_s=params["tR"], src="synthetic", pay="streak" if learn else pay,
            queue=[dict(q) for q in LEARN_QUEUE] if learn else None,
            rules={"lantern_penalty": 0} if learn else rules)   # the meadow has no flames to lose
        obs, _ = env.reset()
        env.score, env.streak = score, streak                   # both carry across stages in the game
        done = False
        while not done:
            obs, _, done, _, _ = env.step(agent.act(obs))
        for f in env.forks:
            out = f["outcome"]
            ans = out in ("right", "wrong")
            answered += ans
            right += out == "right"
            if learn:                                           # 5 lights per right turn, no multiplier
                score0, pts = score, 5 if out == "right" else 0
                score += pts
            else:                                               # the game leaves the lantern penalty out of pts
                score0, pts = f["ctx"]["score0"], 0 if out == "wrong" else f["ctx"]["pts"]
                core_wrong += out == "wrong"
                caught += out == "caught"
                core_answered += ans
            shown = f["rt"] if ans else f["avail"]
            forks.append({
                "type": "fork", "run": rid, "n": answered, "stage": stage, "c": f["c"], "dir": f["dir"],
                "retry": f["retry"], "sseed": f["sseed"], "t0": _num(t_off + f["t0"]), "pre": _num(f["pre"]),
                "avail": _num(f["avail"]), "outcome": out, "choice": f["choice"],
                "rt": _num(f["rt"]) if ans else None, "early": 0, "soon": [list(p) for p in f["soon"]],
                "restarts": 0, "ev": list(f["ev"]), "frames": int(shown * CANVAS["hz"]), "fmax": 17,
                "ctx": {"streak0": f["ctx"]["streak0"], "flames0": 3 if learn else f["ctx"]["flames0"],
                        "gapOn": _num(f["ctx"]["gapOn"]) if stage == "chase" else 0.75,
                        "score0": score0, "pts": pts, "sh": None, "shrt": None},
                "input": "sim", "clock": "event" if ans else None,
            })
        if not learn:
            score = env.score
        streak = env.streak
        t_off += env.clock_ms / 1000.0 + STAGE_GAP_S
    fit = beast = None
    if with_fit:
        import fit as fit_mod
        r = fit_mod.fit_trials(fit_mod.trials_of(forks))
        if r:
            fit = {p: round(r[p], 3) for p in fit_mod.PARAMS}
            beast = fit_mod.beast_of(r)
    legend = "DRAGON" if core_wrong <= DRAGON_MAX_WRONG and caught == 0 and core_answered >= 60 else None
    end = {"type": "end", "run": rid, "score": score, "forks": answered, "right": right, "completed": True,
           "fit": fit, "beast": beast, "legend": legend, "shadow": None}
    return header, forks, end


def generate(players=DEFAULT_PLAYERS, walks=DEFAULT_WALKS, seed=DEFAULT_SEED, with_fit=True, day0="2026-12-11", u=0.0):
    """The whole dataset as JSON Lines text. Player i's runs depend only on the seed and i.
    Walk 1 is calm first with streak pay and has the meadow; later walks take the four
    kinds in a shuffled cycle (env.walk_plan), as the game deals them."""
    prng = random.Random(seed)
    base = datetime.date.fromisoformat(day0)
    lines = []
    for i in range(1, players + 1):
        params = draw_player(prng)
        if u:
            params["u"] = u
        rng = random.Random(seed * 1000003 + i)
        # The kinds of walk come from their own stream, so asking for more walks adds
        # walks and changes none of the earlier ones.
        plan = env_mod.walk_plan(walks, random.Random("driftlight walk plan %d %d" % (seed, i)))
        for w in range(1, walks + 1):
            day = (base + datetime.timedelta(days=(w - 1) // 2)).isoformat()     # two walks a day
            h, forks, e = simulate_walk(params, rng, nth=w, day=day, hour=8 + int(rng.random() * 15),
                                        with_learn=(w == 1), with_fit=with_fit,
                                        player="p%03d" % i, gen_seed=seed,
                                        order=plan[w - 1][0], pay=plan[w - 1][1])
            lines.extend(validate.run_lines(h, forks, e))
    return "\n".join(lines) + "\n"


# ------------------------------------------------------------------ pay calibration

TYPICAL = {"k": (8.0, 14.0), "A1": (0.6, 1.1)}       # "typical players" for the calibration: uniform in these ranges
WALKER = {"k": 12.0, "A1": 1.0, "A2": 0.6, "tR": 0.33}   # the game's own test walker (autoplay in js/game.js)


def draw_typical(rng):
    """k and the calm bound uniform in TYPICAL; flex and tR from POPULATION."""
    P = POPULATION
    k = rng.uniform(*TYPICAL["k"])
    A1 = rng.uniform(*TYPICAL["A1"])
    flex = _clip(rng.gauss(P["flex"]["mean"], P["flex"]["sd"]), P["flex"]["clip"])
    tR = _clip(rng.gauss(P["tR"]["mean"], P["tR"]["sd"]), P["tR"]["clip"])
    return {"k": round(k, 3), "A1": round(A1, 3), "A2": round(max(0.30, A1 * (1.0 - flex)), 3), "tR": round(tR, 3)}


def score_walk(forks, pay, flat_mult=None):
    """Total lights of a recorded walk if it had been paid by another rule. Pay does not
    change what a simulated player does, so the same forks can be scored both ways."""
    fm = env_mod.RULES["flat_mult"] if flat_mult is None else flat_mult
    score = 0
    for f in forks:
        out, stage = f["outcome"], f["stage"]
        if out == "right":
            if stage == "learn":
                score += 5
                continue
            m = fm if pay == "flat" else env_mod.mult_for(f["ctx"]["streak0"] + 1)
            base = 10 if stage == "calm" else 6 + 10 * max(0.0, min(1.0, 1 - f["rt"] / 1.5))
            score += validate.js_round(base * m)
        elif out == "wrong" and stage == "calm" and f["ctx"]["flames0"] == 1:
            score = max(0, score - env_mod.RULES["lantern_penalty"])
        elif out == "caught":
            score = max(0, score - env_mod.RULES["caught_penalty"])
    return score


def _quantile(sorted_vals, q):
    i = q * (len(sorted_vals) - 1)
    lo = int(i)
    hi = min(lo + 1, len(sorted_vals) - 1)
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (i - lo)


def pay_calibration(n_players=300, seed=23, players=None):
    """Simulate later walks (no meadow), half calm-first and half chase-first, and score
    every walk under streak pay and under flat pay at multipliers 1.0 to 4.0. Returns a
    dict of sorted score lists and the multiplier that makes the two medians equal."""
    rng = random.Random(seed)
    grid = [round(1.0 + 0.1 * j, 1) for j in range(31)]
    streak, flat = {o: [] for o in env_mod.ORDERS}, {g: [] for g in grid}
    for i in range(n_players):
        p = players[i % len(players)] if players else draw_typical(rng)
        for order in env_mod.ORDERS:
            _, forks, _ = simulate_walk(p, random.Random(rng.getrandbits(48)), with_fit=False, order=order)
            streak[order].append(score_walk(forks, "streak"))
            for g in grid:
                flat[g].append(score_walk(forks, "flat", g))
    all_streak = sorted(streak["calm-first"] + streak["chase-first"])
    med_s = _quantile(all_streak, 0.5)
    meds = {g: _quantile(sorted(flat[g]), 0.5) for g in grid}
    equal = None
    for a, b in zip(grid, grid[1:]):                      # the flat median rises with the multiplier
        if meds[a] <= med_s <= meds[b]:
            equal = a + (b - a) * (med_s - meds[a]) / (meds[b] - meds[a]) if meds[b] > meds[a] else a
            break
    return {"walks": len(all_streak), "streak": all_streak, "streak_by_order": {o: sorted(v) for o, v in streak.items()},
            "flat": {g: sorted(v) for g, v in flat.items()}, "equal": equal}


def print_pay_calibration(n_players, seed, out=sys.stdout):
    def line(label, v):
        print("  %-34s median %5.0f   middle half %5.0f to %5.0f   5th to 95th %5.0f to %5.0f"
              % (label, _quantile(v, 0.5), _quantile(v, 0.25), _quantile(v, 0.75), _quantile(v, 0.05), _quantile(v, 0.95)), file=out)
    game = env_mod.RULES["flat_mult"]
    for title, players in (("Typical players: k %.0f to %.0f, calm bound %.1f to %.1f, flex and tR as in --describe"
                            % (TYPICAL["k"] + TYPICAL["A1"]), None),
                           ("The game's test walker: k 12, A1 1.0, A2 0.6, tR 0.33", [WALKER])):
        r = pay_calibration(n_players, seed, players)
        print("%s (%d walks without the meadow, half calm-first, seed %d)" % (title, r["walks"], seed), file=out)
        print("Total lights per walk:", file=out)
        line("streak pay", r["streak"])
        for o in env_mod.ORDERS:
            line("  streak pay, %s only" % o, r["streak_by_order"][o])
        for g in sorted({2.0, game, round(r["equal"], 1) if r["equal"] else game}):
            line("flat pay x %.1f%s" % (g, " (the game)" if g == game else ""), r["flat"][g])
        med_s, med_g = _quantile(r["streak"], 0.5), _quantile(r["flat"][game], 0.5)
        if r["equal"] is None:
            print("  no multiplier from 1.0 to 4.0 makes the medians equal", file=out)
        else:
            print("  the medians are equal at a flat multiplier of %.2f; the game's %.1f is %+.0f%% from that, and at %.1f the flat median is %+.0f%% from the streak median"
                  % (r["equal"], game, 100 * (game / r["equal"] - 1), game, 100 * (med_g / med_s - 1)), file=out)
        print(file=out)
    print("The same simulated walks are scored under every rule. Simulated players do not react to pay.", file=out)
    return 0


# ------------------------------------------------------------------ self-test

def _selftest():
    passed = failed = 0

    def check(name, cond):
        nonlocal passed, failed
        passed += bool(cond)
        failed += not cond
        print("  %-78s %s" % (name, "ok" if cond else "FAIL"))

    text = generate(players=3, walks=5, seed=11, with_fit=True)
    runs, left = validate.parse(text)
    for r in runs:
        validate.check_run(r, strict=True)
    check("3 players x 5 walks gives 15 runs and no leftover lines", len(runs) == 15 and not left)
    check("every run passes validate.py --strict", all(r.valid for r in runs))
    check("no consistency warnings (score, streak and time arithmetic agree with the validator)",
          not any(r.warnings for r in runs))
    check("every run carries the synthetic marker with generator, release, seed and parameters",
          all(r.header.get("synthetic", {}).get("is_synthetic") is True
              and r.header["synthetic"]["generator"] == GENERATOR and r.header["synthetic"]["release"] == RELEASE
              and r.header["synthetic"]["seed"] == 11 and set(r.header["synthetic"]["params"]) == {"k", "A1", "A2", "tR"}
              for r in runs))
    check("every fork is marked input \"sim\"", all(f["input"] == "sim" for r in runs for _, f in r.forks))
    check("the same seed gives the same bytes", generate(players=3, walks=5, seed=11, with_fit=True) == text)
    check("another seed gives other data", generate(players=1, walks=1, seed=12, with_fit=False)
          != generate(players=1, walks=1, seed=11, with_fit=False))
    check("a player's runs do not depend on how many players are made",
          generate(players=1, walks=5, seed=11, with_fit=True) == "\n".join(text.splitlines()[:sum(len(r.forks) + 2 for r in runs[:5])]) + "\n")

    def stage_count(r, stage):
        return sum(1 for _, f in r.forks if f["stage"] == stage and not f["retry"])
    check("first walk has 5 meadow forks, later walks none; every walk has 30 calm and 30 chase",
          all(stage_count(r, "learn") == (5 if r.header["nth"] == 1 else 0) and stage_count(r, "calm") == 30
              and stage_count(r, "chase") == 30 for r in runs))
    check("strengths are the game's five, each 6 times per stage",
          all(sum(1 for _, f in r.forks if f["stage"] == s and not f["retry"] and f["c"] == c) == 6
              for r in runs for s in ("calm", "chase") for c in validate.COHS))

    # Version 2.3: the header says the game version, the order and the pay rule.
    check("every header is version 2.3 and carries order and pay",
          all(r.header["version"] == "2.3" and r.header["order"] in env_mod.ORDERS and r.header["pay"] in env_mod.PAYS for r in runs))
    check("a player's first walk is calm-first with streak pay",
          all((r.header["order"], r.header["pay"]) == ("calm-first", "streak") for r in runs if r.header["nth"] == 1))
    by_player = {}
    for r in runs:
        if r.header["nth"] > 1:
            by_player.setdefault(r.header["synthetic"]["player"], set()).add((r.header["order"], r.header["pay"]))
    check("walks 2 to 5 of every player hold each of the four kinds once",
          len(by_player) == 3 and all(v == set(env_mod.WALK_KINDS) for v in by_player.values()))
    check("the cycle is shuffled: players do not all meet the kinds in the same order",
          len({tuple((r.header["order"], r.header["pay"]) for r in runs2 if r.header["synthetic"]["player"] == "p%03d" % i)
               for runs2 in [validate.parse(generate(players=8, walks=5, seed=4, with_fit=False))[0]] for i in range(1, 9)}) > 2)

    def stage_seq(r):
        seq = []
        for _, f in r.forks:
            if not seq or seq[-1] != f["stage"]:
                seq.append(f["stage"])
        return seq
    check("the stages are walked in the order the header gives, the meadow first",
          all(stage_seq(r) == env_mod.walk_stages(r.header["order"], first=r.header["nth"] == 1) for r in runs))
    first_time = [f for r in runs for _, f in r.forks if f["stage"] in ("calm", "chase") and not f["retry"]]
    share = sum(f["dir"] == 1 for f in first_time) / len(first_time)
    per_stage = {}
    for r in runs:
        for _, f in r.forks:
            if f["stage"] in ("calm", "chase") and not f["retry"]:
                per_stage[(r.id, f["stage"])] = per_stage.get((r.id, f["stage"]), 0) + (f["dir"] == 1)
    check("directions are coin flips: share right %.2f, and stages are not all 15 and 15" % share,
          abs(share - 0.5) < 0.05 and len(set(per_stage.values())) > 3)
    check("score_walk rebuilds every end score from the fork lines under the walk's own pay rule",
          all(score_walk([f for _, f in r.forks], r.header["pay"]) == r.end[1]["score"] for r in runs))
    check("no simulated fork is flagged idle and no run is marked excluded",
          not any("idle" in f for r in runs for _, f in r.forks) and not any("excluded" in r.header for r in runs))
    slope = generate(players=1, walks=2, seed=11, with_fit=False, u=0.2)
    sruns, _ = validate.parse(slope)
    check("--u writes the slope into the marker (model ddm5) and the runs pass --strict",
          all(validate.check_run(r, True) and r.header["synthetic"]["params"]["u"] == 0.2
              and r.header["synthetic"]["model"] == "ddm5" for r in sruns) and len(sruns) == 2)
    cal = pay_calibration(n_players=20, seed=3)
    check("pay calibration: the flat median rises with the multiplier and crosses the streak median (at %.2f)" % (cal["equal"] or 0),
          cal["equal"] is not None and 1.0 < cal["equal"] < 4.0
          and _quantile(cal["flat"][1.0], 0.5) < _quantile(cal["flat"][2.0], 0.5) < _quantile(cal["flat"][3.0], 0.5))

    forks = [f for r in runs for _, f in r.forks]
    mult = env_mod.mult_for

    def want_pts(f, pay):
        m = 2.5 if pay == "flat" else mult(f["ctx"]["streak0"] + 1)
        if f["stage"] == "learn":
            return 5
        if f["stage"] == "calm":
            return validate.js_round(10 * m)
        return validate.js_round((6 + 10 * max(0.0, min(1.0, 1 - f["rt"] / 1.5))) * m)
    check("streak pay follows js/game.js: 5 in the meadow, 10 x multiplier calm, (6 + 10 x speed) x multiplier chased",
          all(f["ctx"]["pts"] == want_pts(f, "streak") for r in runs if r.header["pay"] == "streak"
              for _, f in r.forks if f["outcome"] == "right"))
    check("flat pay follows js/game.js: 25 calm, round((6 + 10 x speed) x 2.5) chased, whatever the streak",
          any(r.header["pay"] == "flat" for r in runs)
          and all(f["ctx"]["pts"] == want_pts(f, "flat") for r in runs if r.header["pay"] == "flat"
                  for _, f in r.forks if f["outcome"] == "right"))
    check("a caught fork costs 12 lights (less only when the jar is nearly empty)",
          all(f["ctx"]["pts"] == -min(12, f["ctx"]["score0"]) for f in forks if f["outcome"] == "caught"))
    check("ev holds floor(rt / 50 ms) steps on answered forks",
          all(len(f["ev"]) == int(f["rt"] / 0.05 + 1e-9) for f in forks if f["rt"] is not None))
    check("reaction time is never under the player's non-decision time",
          all(f["rt"] >= r.header["synthetic"]["params"]["tR"] for r in runs for _, f in r.forks if f["rt"] is not None))
    strong = [(sum(f["ev"]) / len(f["ev"]) / 1000.0) * f["dir"] for f in forks if f["c"] == 0.8 and f["ev"]]
    check("mean evidence at strength 0.8 is near 0.96 x 0.8 (got %.3f)" % (sum(strong) / len(strong)),
          abs(sum(strong) / len(strong) - 0.768) < 0.02)
    acc = {c: [f["outcome"] == "right" for f in forks if f["c"] == c and f["rt"] is not None] for c in (0.05, 0.8)}
    check("strong swarms are answered better than faint ones (%.2f against %.2f)"
          % (sum(acc[0.8]) / len(acc[0.8]), sum(acc[0.05]) / len(acc[0.05])),
          sum(acc[0.8]) / len(acc[0.8]) > sum(acc[0.05]) / len(acc[0.05]) + 0.1)
    check("end lines carry the game's own fit of that walk", all(r.end[1]["fit"] is not None for r in runs))

    try:
        import traces_to_text
        out = traces_to_text.convert(text, "steps", "ev")
        n_ans = sum(1 for f in forks if f["rt"] is not None)
        check("env/traces_to_text.py converts the output: one turn per answered fork",
              out.count("<<left>>") + out.count("<<right>>") == n_ans)
    except ImportError:
        print("  env/traces_to_text.py not importable; skipped the conversion check")

    rng = random.Random(5)
    draws = [draw_player(rng) for _ in range(2000)]
    med = sorted(d["k"] for d in draws)[1000]
    check("drawn players: median k near 10 (got %.1f), every value inside its stated range" % med,
          9 < med < 11 and all(4 <= d["k"] <= 25 and 0.45 <= d["A1"] <= 1.6 and d["A2"] >= 0.3
                               and 0.25 <= d["tR"] <= 0.5 for d in draws))

    sample = os.path.join(HERE, "sample", "synthetic-v2.jsonl")
    if os.path.exists(sample):
        first = generate(players=1, walks=1, seed=DEFAULT_SEED, with_fit=True)
        with open(sample, encoding="utf-8") as fh:
            head = "".join(fh.readline() for _ in range(first.count("\n")))
        check("sample/synthetic-v2.jsonl starts with the run the default seed regenerates", head == first)
        more = generate(players=2, walks=6, seed=77, with_fit=False)
        fewer = generate(players=1, walks=2, seed=77, with_fit=False)
        check("asking for more walks or players changes none of the earlier runs", more.startswith(fewer))
    else:
        print("  sample/synthetic-v2.jsonl not found; skipped the regeneration check")

    print("simulate.py self-test: %d passed, %d failed" % (passed, failed))
    return 1 if failed else 0


def main(argv=None):
    ap = argparse.ArgumentParser(description="Generate synthetic Driftlight runs (schema 2), clearly marked as synthetic.")
    ap.add_argument("--out", help="file to write (default: standard output)")
    ap.add_argument("--players", type=int, default=DEFAULT_PLAYERS, help="simulated players (default %d)" % DEFAULT_PLAYERS)
    ap.add_argument("--walks", type=int, default=DEFAULT_WALKS, help="Long Walks per player (default %d)" % DEFAULT_WALKS)
    ap.add_argument("--seed", type=int, default=DEFAULT_SEED, help="seed (default %d)" % DEFAULT_SEED)
    ap.add_argument("--day0", default="2026-12-11", help="day of each player's first walk (default 2026-12-11)")
    ap.add_argument("--u", type=float, default=0.0,
                    help="slope of the chase bound on time available: A2 x exp(u x (avail - 2 s)); default 0, a fixed bound")
    ap.add_argument("--pay-calibration", action="store_true",
                    help="print total lights per walk under streak pay and flat pay for simulated typical players, and exit")
    ap.add_argument("--no-fit", action="store_true", help="leave end.fit null (faster)")
    ap.add_argument("--describe", action="store_true", help="print the player distributions and exit")
    ap.add_argument("--selftest", action="store_true", help="run the built-in checks and exit")
    a = ap.parse_args(argv)
    if a.selftest:
        return _selftest()
    if a.describe:
        print(describe())
        return 0
    if a.pay_calibration:
        return print_pay_calibration(a.players if a.players != DEFAULT_PLAYERS else 300, a.seed if a.seed != DEFAULT_SEED else 23)
    if a.players < 1 or a.walks < 1 or a.seed < 0:
        ap.error("--players and --walks must be at least 1, --seed at least 0")
    if not -1.0 <= a.u <= 1.0:
        ap.error("--u must be between -1 and 1")
    text = generate(a.players, a.walks, a.seed, not a.no_fit, a.day0, a.u)
    if a.out:
        os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
        with open(a.out, "w", encoding="utf-8") as fh:
            fh.write(text)
        print("wrote %d synthetic runs (%d players x %d walks, seed %d, %d lines) to %s"
              % (a.players * a.walks, a.players, a.walks, a.seed, text.count("\n"), a.out))
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
