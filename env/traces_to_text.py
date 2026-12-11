#!/usr/bin/env python3
"""Turn Driftlight traces (JSON Lines) into text transcripts.

Input: the text the game's "Copy" button produces (DL.trace.exportText() in
js/trace.js): one {"type":"run", ...} line, then that run's {"type":"fork", ...}
lines, then an {"type":"end", ...} line. Two versions of the fork record are read:

  schema 1  what js/trace.js wrote on 2026-12-10.
  schema 2  schema 1 plus the fields proposed in research/trace-design.md. Agent
            traces from driftlight_env.py are schema 2.

Game version 2.3 adds three things, all handled here:
  * a fork flagged "idle" (the player was away; the game gave back what it cost) is
    left out of the transcript, as it is left out of every analysis;
  * a run marked "excluded" (the player left it out) is skipped. The game does not
    export such runs, so this only matters for files made some other way;
  * the run header says how right turns were paid ("pay"). The transcript states it
    in one line, because the game tells the player too. The two woods come in the
    order they were walked ("order"), which the fork lines already carry.

Where schema 1 lacks a field, it is rebuilt as far as it can be:
  * the streak and flames BEFORE a fork (schema 1 stores them after the outcome) are
    taken from the previous fork; the streak carries across stages within a run and
    flames restart at 3 with each stage, as in js/game.js;
  * the time available at onset is ctx.limit in the calm and daily stages; in the
    chase it is (ctx.gap0 + 0.34 * rt) / 0.34, because gap0 is read when the player
    answers; for caught forks and the deep wood it is left out.

Output: one transcript per run. The player's actions are wrapped in << and >>, the
convention of the Psych-101 dataset, so a language model can be trained or scored on
those tokens only.

Two layouts:
  steps  one decision per 50 ms step: "<<wait>>" until the turn, then "<<left>>" or
         "<<right>>". Reaction time is the number of waits, so choice and timing are
         both predicted from a three-word vocabulary, and an agent can be driven by
         the very same prompt. Recommended for the experiment.
  trial  one line per fork: "You wait <<14>> steps and turn <<left>>." Shorter.

Three ways to show the swarm:
  ev     the recorded net drift per step, in thousandths (-1000 all left, +1000 all
         right). What an ideal observer of the dots would see.
  coh    the strength of the swarm as a percentage, stated once per fork. This tells
         the model something the player was never told.
  none   nothing about the swarm; for ablations (how far do context and history go?).

Usage:
    python3 traces_to_text.py traces.jsonl [--format steps|trial] [--stim ev|coh|none]
                                           [--no-ctx] [--out transcripts.txt]
    python3 traces_to_text.py            (self-test)
"""
from __future__ import annotations

import argparse
import json
import sys

STEP_S = 0.05
CHASE_RATE = 0.34          # gap lost per second in the chase stage (js/game.js HRATE)
SEP = "\n\n=====\n\n"

INTRO = {
    "steps": (
        "You are walking a forest path. At each fork a swarm of lights drifts left or right, "
        "and you turn the way it drifts. Time passes in steps of 50 ms. After each step you "
        "choose wait, left or right."
    ),
    "trial": (
        "You are walking a forest path. At each fork a swarm of lights drifts left or right, "
        "and you turn the way it drifts. Time passes in steps of 50 ms. At each fork you wait "
        "some number of steps and then turn left or right."
    ),
}
STIM_NOTE = {
    "ev": " Each number is the net drift of the swarm in that step, from -1000 (every light moving left) to 1000 (every light moving right).",
    "coh": " The strength of the swarm is given as a percentage; a faint swarm is harder to read.",
    "none": "",
}
STAGE_NOTE = {
    "learn": "Stage: the meadow. A few practice forks.",
    "calm": "Stage: the quiet wood. Nothing is chasing you. A wrong turn snuffs one of your flames.",
    "chase": "Stage: the hollow. Something follows and gains on you while you wait. A right turn drives it back, and faster right turns catch more lights.",
    "deep": "Stage: the deep wood. Something follows from the first fork, and the swarm grows fainter as you go. A wrong turn or being caught costs a flame.",
    "daily": "Stage: today's path. Three seconds at every fork.",
}
PAY_NOTE = {
    "streak": "Pay tonight: streaks count. Right turns in a row are worth more.",
    "flat": "Pay tonight: steady. Every right turn is worth the same, and a streak adds nothing.",
}
SIDE = {-1: "left", 1: "right"}
FLAME_STAGES = ("calm", "deep")


def load_runs(text: str):
    """Parse JSON Lines into [(header, [forks])], forks in file order within a run
    (ordered by n; equal n keeps file order). Forks flagged idle and runs marked
    excluded are dropped. "end" lines are read only for that mark; unknown types are
    ignored; forks whose header is missing get a minimal one."""
    headers, forks, order, left_out = {}, {}, [], set()
    for lineno, line in enumerate(text.splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        try:
            rec = json.loads(line)
        except json.JSONDecodeError as e:
            raise ValueError("line %d is not JSON: %s" % (lineno, e)) from None
        kind = rec.get("type")
        run = rec.get("id") if kind == "run" else rec.get("run")
        if kind in ("run", "end") and rec.get("excluded") is True:
            left_out.add(run)
        if kind not in ("run", "fork") or run is None:
            continue
        if kind == "fork" and rec.get("idle") is True:
            continue
        if run not in forks:
            forks[run] = []
            order.append(run)
        if kind == "run":
            headers[run] = rec
        else:
            forks[run].append(rec)
    return [(headers.get(r, {"type": "run", "id": r}), sorted(forks[r], key=lambda f: f.get("n", 0)))
            for r in order if r not in left_out]


def answered(fork) -> bool:
    return fork.get("outcome") in ("right", "wrong") and fork.get("choice") in SIDE


def steps_shown(fork) -> int:
    """How many 50 ms steps of motion the player saw before the fork ended."""
    if fork.get("ev") is not None:
        return len(fork["ev"])
    if fork.get("rt") is not None:
        return int(fork["rt"] / STEP_S + 1e-9)
    return 0


def time_available(fork):
    """Seconds the player had at onset, or None when the trace cannot say."""
    if fork.get("avail") is not None:                       # schema 2
        return fork["avail"]
    ctx = fork.get("ctx") or {}
    if ctx.get("limit") is not None:                        # calm, learn, daily
        return ctx["limit"]
    if fork.get("stage") == "chase" and ctx.get("gap0") is not None and fork.get("rt") is not None \
            and fork.get("outcome") != "timeout":
        return (ctx["gap0"] + CHASE_RATE * fork["rt"]) / CHASE_RATE
    return None


def with_context_before(forks):
    """Yield (fork, streak_before, flames_before). Schema 2 stores both; schema 1
    stores the values after the outcome, so they are carried from the previous fork."""
    prev_stage, streak, flames = None, 0, 3
    for f in forks:
        ctx = f.get("ctx") or {}
        if f.get("stage") != prev_stage:
            prev_stage, flames = f.get("stage"), 3
        s0 = ctx.get("streak0", streak)
        f0 = ctx.get("flames0", flames)
        yield f, s0, f0
        streak = ctx.get("streak", streak) if "streak0" not in ctx else streak
        flames = ctx.get("flames", flames) if "flames0" not in ctx else flames


def _context(fork, streak0, flames0, stim, ctx_on) -> str:
    parts = ["Fork %d." % fork.get("n", 0)]
    if stim == "coh":
        parts.append("Swarm strength %g%%." % (fork["c"] * 100))
    if ctx_on:
        avail = time_available(fork)
        if avail is not None:
            parts.append("Time available %.1f s." % avail)
        parts.append("Streak %d." % streak0)
        if fork.get("stage") in FLAME_STAGES:
            parts.append("Flames %d." % flames0)
    soon = fork.get("soon")
    early = fork.get("early") or 0
    n_soon = len(soon) if isinstance(soon, list) else 0
    n_early = len(early) if isinstance(early, list) else int(early)
    if n_early + n_soon:
        parts.append("You pressed too soon %d time%s." % (n_early + n_soon, "" if n_early + n_soon == 1 else "s"))
    return " ".join(parts)


def _feedback(fork) -> str:
    out = fork.get("outcome")
    pts = (fork.get("ctx") or {}).get("pts")
    tail = "" if not pts else " %+d lights." % pts
    if out == "timeout":
        return "The swarm scattered."
    if out == "caught":
        return "It caught you." + tail
    return ("Right turn." if out == "right" else "Wrong turn.") + tail


def fork_to_text(fork, streak0=0, flames0=3, fmt="steps", stim="ev", ctx_on=True) -> str:
    n = steps_shown(fork)
    ans = answered(fork)
    ev = fork.get("ev") or []
    head = _context(fork, streak0, flames0, stim, ctx_on)
    if fmt == "trial":
        body = ""
        if stim == "ev" and ev:
            body = " Drift: " + " ".join(str(v) for v in ev) + "."
        if ans:
            act = " You wait <<%d>> steps and turn <<%s>>." % (n, SIDE[fork["choice"]])
        else:
            act = " You wait <<%d>> steps and do not turn." % n
        return head + body + act + " " + _feedback(fork)
    cells = []
    for i in range(n):
        action = SIDE[fork["choice"]] if (ans and i == n - 1) else "wait"
        seen = str(ev[i]) if (stim == "ev" and i < len(ev)) else "."
        cells.append("%s <<%s>>" % (seen, action))
    if ans and n == 0:                            # answered before any step was logged
        cells.append(". <<%s>>" % SIDE[fork["choice"]])
    return head + "\n" + " ".join(cells) + "\n" + _feedback(fork)


def run_to_text(header, forks, fmt="steps", stim="ev", ctx_on=True) -> str:
    if fmt not in INTRO or stim not in STIM_NOTE:
        raise ValueError("fmt must be steps or trial; stim must be ev, coh or none")
    blocks = [INTRO[fmt] + STIM_NOTE[stim]]
    if header.get("pay") in PAY_NOTE:
        blocks.append(PAY_NOTE[header["pay"]])
    stage = None
    for f, s0, f0 in with_context_before(forks):
        text = fork_to_text(f, s0, f0, fmt, stim, ctx_on)
        if f.get("stage") != stage:
            stage = f.get("stage")
            text = STAGE_NOTE.get(stage, "Stage: %s." % stage) + "\n" + text
        blocks.append(text)
    return "\n\n".join(blocks)


def convert(text: str, fmt="steps", stim="ev", ctx_on=True) -> str:
    return SEP.join(run_to_text(h, f, fmt, stim, ctx_on) for h, f in load_runs(text))


# ---------------------------------------------------------------- self-test

# Schema 1, shaped exactly like js/trace.js output: run header with "id", fork lines
# with "run", streak and flames stored AFTER the outcome, gap0 read at the answer.
_SAMPLE_V1 = "\n".join(json.dumps(r) for r in [
    {"type": "run", "id": "demo000001", "t": "2026-12-10T21:04:11.512Z", "version": "2.0", "schema": 1,
     "mode": "walk", "seed": 5, "practice": False, "W": 320, "H": 200, "R": 50, "ndots": 67,
     "stepMs": 50, "dpr": 2, "touch": False},
    {"type": "fork", "run": "demo000001", "n": 1, "stage": "calm", "c": 0.4, "dir": 1, "pre": 0.612,
     "outcome": "right", "choice": 1, "ok": True, "rt": 0.512, "early": 0,
     "ev": [410, 322, 398, 455, 290, 371, 402, 366, 349, 420], "frames": 31,
     "ctx": {"streak": 1, "mult": 1, "flames": 3, "gap0": None, "gap1": None, "score0": 0, "pts": 10, "limit": 6},
     "input": "key"},
    {"type": "fork", "run": "demo000001", "n": 2, "stage": "calm", "c": 0.05, "dir": -1, "pre": 0.44,
     "outcome": "right", "choice": -1, "ok": True, "rt": 0.431, "early": 1,
     "ev": [-61, 12, -140, 88, -23, 31, -90, 55], "frames": 26,
     "ctx": {"streak": 2, "mult": 1, "flames": 3, "gap0": None, "gap1": None, "score0": 10, "pts": 10, "limit": 6},
     "input": "key"},
    {"type": "fork", "run": "demo000001", "n": 3, "stage": "chase", "c": 0.1, "dir": 1, "pre": 0.5,
     "outcome": "right", "choice": 1, "ok": True, "rt": 0.68, "early": 0,
     "ev": [102, -15, 160, 44, 71, 130, 96, -12, 150, 88, 40, 119, 77], "frames": 41,
     "ctx": {"streak": 3, "mult": 1, "flames": 3, "gap0": 0.519, "gap1": 0.739, "score0": 20, "pts": 11, "limit": None},
     "input": "touch"},
    {"type": "fork", "run": "demo000001", "n": 4, "stage": "chase", "c": 0.05, "dir": -1, "pre": 0.41,
     "outcome": "caught", "choice": 0, "ok": False, "rt": None, "early": 0,
     "ev": [10, -75, 31, -9, 44], "frames": 16,
     "ctx": {"streak": 0, "mult": 1, "flames": 3, "gap0": -0.004, "gap1": 0.6, "score0": 31, "pts": 0, "limit": None},
     "input": "touch"},
    {"type": "end", "run": "demo000001", "score": 19, "forks": 4, "right": 3, "completed": False},
])

# Schema 2, as driftlight_env.py writes it.
_SAMPLE_V2 = "\n".join(json.dumps(r) for r in [
    {"type": "run", "schema": 2, "id": "demo000002", "version": "env-1", "mode": "env:chase"},
    {"type": "fork", "run": "demo000002", "n": 1, "stage": "chase", "c": 0.2, "dir": -1, "retry": False,
     "sseed": 99, "t0": 0.61, "pre": 0.45, "avail": 2.206, "outcome": "right", "choice": -1, "rt": 0.55,
     "early": 0, "soon": [[0.1, 1]], "ev": [-210, -150, -260, -90, -305, -180, -240, -200, -170, -260, -220],
     "ctx": {"streak0": 5, "flames0": 3, "gapOn": 0.75, "score0": 310, "pts": 24}, "input": "agent"},
])


def _selftest() -> int:
    ok_all = True

    def check(name, cond):
        nonlocal ok_all
        ok_all = ok_all and bool(cond)
        print("    %-66s %s" % (name, "ok" if cond else "FAIL"))

    runs = load_runs(_SAMPLE_V1 + "\n\n" + _SAMPLE_V2)
    check("two runs read; end records ignored", [len(f) for _, f in runs] == [4, 1])
    steps = convert(_SAMPLE_V1, "steps", "ev")
    trial = convert(_SAMPLE_V1, "trial", "coh")
    bare = convert(_SAMPLE_V1, "steps", "none", ctx_on=False)
    v2 = convert(_SAMPLE_V2, "steps", "ev")
    check("steps layout has one action per step shown (10 + 8 + 13 + 5)", steps.count("<<") == 36)
    check("steps layout: 33 waits, 2 right turns, 1 left turn",
          steps.count("<<wait>>") == 33 and steps.count("<<right>>") == 2 and steps.count("<<left>>") == 1)
    check("trial layout: two answers per answered fork, one otherwise", trial.count("<<") == 7)
    check("coh layout states strength and hides the evidence", "Swarm strength 5%." in trial and "-61" not in trial)
    check("none layout shows neither strength, evidence nor context",
          "strength" not in bare.split("\n\n", 1)[1] and "410" not in bare and "Streak" not in bare)
    check("schema 1: streak before the fork is rebuilt from the fork before",
          "Fork 1. Time available 6.0 s. Streak 0. Flames 3." in steps
          and "Fork 2. Time available 6.0 s. Streak 1. Flames 3." in steps)
    check("schema 1: the streak carries into the next stage", "Fork 3. Time available 2.2 s. Streak 2." in steps)
    check("schema 1: chase time available is rebuilt from gap0 and rt (0.519 + 0.34*0.68)/0.34",
          abs(time_available(runs[0][1][2]) - 2.2065) < 1e-3)
    check("schema 1: caught fork has no time available and no points", "Fork 4. Streak 3.\n" in steps and "It caught you.\n" not in steps and steps.endswith("It caught you."))
    check("schema 2: avail, streak0 and soon are used directly",
          "Fork 1. Time available 2.2 s. Streak 5. You pressed too soon 1 time." in v2 and v2.count("<<left>>") == 1)
    check("stage notes appear once per stage change", steps.count("Stage:") == 2)
    # Game version 2.3: chase first, flat pay, two idle forks, and a run the player left out.
    v23 = [json.loads(ln) for ln in _SAMPLE_V2.splitlines()]
    v23[0].update(id="demo000003", version="2.3", mode="walk", order="chase-first", pay="flat")
    fork = dict(v23[1], run="demo000003")
    away = dict(fork, outcome="caught", choice=0, rt=None, idle=True, ev=[-210, -150], ctx=dict(fork["ctx"], pts=-12))
    calm = dict(fork, n=2, stage="calm", avail=6, ctx=dict(fork["ctx"], streak0=6, score0=335, pts=25))
    text23 = "\n".join(json.dumps(r) for r in [v23[0], away, dict(away, sseed=100), fork, calm,
                                                {"type": "end", "run": "demo000003", "score": 360, "completed": False}])
    t23 = convert(text23, "steps", "ev")
    check("2.3: forks flagged idle are left out", [len(f) for _, f in load_runs(text23)] == [2] and "caught" not in t23 and "-12" not in t23)
    check("2.3: flat pay is stated once, after the introduction", t23.count("Pay tonight: steady.") == 1 and "Pay tonight" not in steps)
    check("2.3: a walk that starts in the hollow keeps that order", t23.index("Stage: the hollow") < t23.index("Stage: the quiet wood"))
    check("2.3: streak pay is stated when the header says so",
          "Pay tonight: streaks count." in convert(text23.replace('"pay": "flat"', '"pay": "streak"')))
    out_h = text23.replace('"mode": "walk"', '"mode": "walk", "excluded": true')
    out_e = text23.replace('"completed": false', '"completed": false, "excluded": true')
    check("2.3: a run marked excluded is skipped, whichever line carries the mark",
          load_runs(out_h) == [] and load_runs(out_e) == [] and len(load_runs(out_h + "\n" + _SAMPLE_V2)) == 1)
    try:
        load_runs("{not json")
        check("bad JSON raises ValueError", False)
    except ValueError:
        check("bad JSON raises ValueError", True)
    print("\n--- schema 1, steps / ev ---\n" + steps)
    print("\n--- schema 1, trial / coh ---\n" + trial)
    print("\n--- schema 2, steps / ev ---\n" + v2.split("\n\n", 1)[1])
    print("\nSELF-TEST " + ("PASSED" if ok_all else "FAILED"))
    return 0 if ok_all else 1


def main(argv=None) -> int:
    if argv is None:
        argv = sys.argv[1:]
    if not argv or argv == ["--selftest"]:
        return _selftest()
    ap = argparse.ArgumentParser(description="Driftlight traces (JSON Lines) to text transcripts.")
    ap.add_argument("path", help="trace file, or - for standard input")
    ap.add_argument("--format", choices=("steps", "trial"), default="steps")
    ap.add_argument("--stim", choices=("ev", "coh", "none"), default="ev")
    ap.add_argument("--no-ctx", action="store_true", help="leave out time available, streak and flames")
    ap.add_argument("--out", help="write here instead of standard output")
    a = ap.parse_args(argv)
    raw = sys.stdin.read() if a.path == "-" else open(a.path, encoding="utf-8").read()
    text = convert(raw, a.format, a.stim, not a.no_ctx)
    if a.out:
        with open(a.out, "w", encoding="utf-8") as fh:
            fh.write(text + "\n")
    else:
        print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
