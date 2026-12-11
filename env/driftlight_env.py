#!/usr/bin/env python3
"""Driftlight reference environment (standard library only).

A step/observe/act version of the Driftlight fork task, built so that an agent's
trace and a human player's trace have the same shape and can be compared directly.

What is mirrored from js/game.js at game version 2.3 (read on 2026-12-11; the stimulus
and the stage numbers are unchanged since dev/v1-prototype.html):
  * the stimulus: every 50 ms each dot respawns with probability 0.04, otherwise it is
    a signal dot with probability c (moves one step horizontally in the trial
    direction) or a noise dot (moves one step in a uniformly random direction);
    dots that leave the disc re-enter on the far side (stepDots, initDots, spawn);
  * the calm stage: 6 s timeout, 10 x multiplier lights for a right turn, a wrong turn
    costs a flame, three lost flames cost 15 lights;
  * the chase stage: the gap shrinks at 0.34 per second while the swarm is shown, a
    right turn restores 0.22 and pays more when fast, gap <= 0 means caught (-12);
  * answers faster than 150 ms are rejected and the fork restarts;
  * version 2.3: each fork's direction is an independent coin flip while every strength
    still comes up six times per stage (dirs="coin"; dirs="balanced" gives the older
    three left and three right);
  * version 2.3: pay is "streak" (the rules above) or "flat": every right turn pays
    RULES["flat_mult"] (2.5) times the base and streaks multiply nothing. The base is 10
    lights in the calm stage and 6 + 10 x speed in the chase. Penalties do not change;
  * version 2.3: a Long Walk after the first is one of four kinds, order ("calm-first"
    or "chase-first") by pay, taken in a shuffled cycle of four (walk_plan below).

What is NOT mirrored: rendering, the foreperiod as something the agent experiences,
the pause and the "idle" flag (an agent is never away), and the deep wood and the
daily path.

Interface (Gymnasium-shaped, but nothing is imported):
    env = DriftlightEnv(stage="chase", seed=1)
    obs, info = env.reset()
    obs, reward, terminated, truncated, info = env.step(action)   # WAIT, LEFT or RIGHT

One env step is one 50 ms stimulus step. An episode is one stage (a queue of forks).
obs["ev"] is the net signed horizontal motion of the swarm in the step just shown,
in [-1, 1], right positive: sum of each moved dot's horizontal displacement divided
by (number of dots x step length). Respawned dots count as zero. Its expected value
is 0.96 * c * dir.

Traces are written with the field names of the game's own recorder (js/trace.js:
"type", "outcome", "rt" in seconds, "ev" in thousandths, "ctx", "input") plus the
fields proposed as schema 2 in research/trace-design.md ("sseed", "t0", "avail",
"soon", "ctx.streak0", "ctx.flames0", "ctx.gapOn").

Run `python3 driftlight_env.py` for the self-test.
"""
from __future__ import annotations

import json
import math
import random
import statistics

WAIT, LEFT, RIGHT = 0, 1, 2
ACTION_NAMES = {WAIT: "wait", LEFT: "left", RIGHT: "right"}

STEP_S = 0.05          # stimulus step, seconds
RESPAWN = 0.04         # per-dot respawn probability per step
COHS = (0.05, 0.1, 0.2, 0.4, 0.8)
TRACE_SCHEMA = 2
ORDERS = ("calm-first", "chase-first")
PAYS = ("streak", "flat")
WALK_KINDS = tuple((o, p) for o in ORDERS for p in PAYS)      # KINDS in js/game.js, same order
AVAIL_REF = 2.0        # seconds; where a time-dependent chase bound equals the agent's A (see DDMAgent)

RULES = {              # copied from js/game.js
    "hrate": 0.34,         # gap lost per second of stimulus in the chase
    "gain": 0.22,          # gap restored by a right turn in the chase
    "gap0": 0.75,          # gap at the start of the chase stage
    "gap_caught": 0.6,     # gap after being caught
    "timeout_ms": 6000,    # calm-stage timeout
    "min_rt_ms": 150,      # faster answers are rejected ("too soon")
    "flames": 3,
    "lantern_penalty": 15,
    "caught_penalty": 12,
    "flat_mult": 2.5,      # FLAT in js/game.js: what a right turn pays, times the base, on a flat walk
}


def js_round(x: float) -> int:
    """Math.round: halves go up."""
    return math.floor(x + 0.5)


def n_dots_for(R: float) -> int:
    return max(40, min(120, js_round(math.pi * R * R * 0.0085)))


def step_px_for(R: float) -> float:
    return max(1.6, R * 0.045)


def mult_for(streak: int) -> int:
    return min(5, 1 + streak // 4)


def walk_stages(order="calm-first", first=False):
    """Stage names of one Long Walk, in the order they are walked."""
    if order not in ORDERS:
        raise ValueError("order must be 'calm-first' or 'chase-first'")
    two = ["chase", "calm"] if order == "chase-first" else ["calm", "chase"]
    return (["learn"] if first else []) + two


def walk_plan(n_walks: int, rng: random.Random):
    """(order, pay) for a player's walks 1..n, as nextWalk in js/game.js deals them: the
    first walk is calm first with streak pay; after it, the four kinds in a freshly
    shuffled order for every four walks."""
    plan = [("calm-first", "streak")] if n_walks > 0 else []
    while len(plan) < n_walks:
        cycle = list(WALK_KINDS)
        rng.shuffle(cycle)
        plan.extend(cycle)
    return plan[:n_walks]


# ---------------------------------------------------------------- stimulus

def ev_moments(c: float, n: int) -> tuple[float, float]:
    """Analytic mean (for dir=+1) and standard deviation of one step of ev."""
    live = 1.0 - RESPAWN
    mean = live * c
    second = live * (c + (1.0 - c) * 0.5)      # E[dx^2] per dot, in step units
    return mean, math.sqrt((second - mean * mean) / n)


def k_stimulus_limit(n: int, c: float = 0.05) -> float:
    """Drift-rate constant k (per unit coherence, unit diffusion) of an observer that
    integrates ev perfectly with no internal noise. Human k far below this means the
    player's own noise, not the dots, limits accuracy."""
    mean, sd = ev_moments(c, n)
    return (mean / sd) * math.sqrt(1.0 / STEP_S) / c


def sample_ev(c: float, direction: int, n: int, rng: random.Random) -> float:
    """One step of ev, exact in distribution, without tracking dot positions."""
    s = 0.0
    rnd = rng.random
    for _ in range(n):
        if rnd() < RESPAWN:
            continue
        if rnd() < c:
            s += direction
        else:
            s += math.cos(rnd() * 6.283)
    return s / n


class DotSwarm:
    """Position-level copy of spawn / initDots / stepDots. Use it when the dots
    themselves are needed; the environment uses sample_ev by default."""

    def __init__(self, R: float, rng: random.Random):
        self.R = R
        self.rng = rng
        self.n = n_dots_for(R)
        self.st = step_px_for(R)
        self.dots = [self._spawn() for _ in range(self.n)]
        self.wraps = 0

    def _spawn(self) -> list[float]:
        a = self.rng.random() * 6.283
        r = math.sqrt(self.rng.random()) * self.R
        return [math.cos(a) * r, math.sin(a) * r]

    def step(self, c: float, direction: int) -> float:
        rnd, st, R2 = self.rng.random, self.st, self.R * self.R
        s = 0.0
        self.wraps = 0
        for i, d in enumerate(self.dots):
            if rnd() < RESPAWN:
                self.dots[i] = self._spawn()
                continue
            if rnd() < c:
                dx, dy = direction * st, 0.0
            else:
                a = rnd() * 6.283
                dx, dy = math.cos(a) * st, math.sin(a) * st
            d[0] += dx
            d[1] += dy
            s += dx
            if d[0] * d[0] + d[1] * d[1] > R2:
                d[0] *= -0.96
                d[1] *= -0.96
                self.wraps += 1
        return s / (self.n * st)


# ---------------------------------------------------------------- environment

class DriftlightEnv:
    """One stage of forks.

    stage          "calm" or "chase"
    queue          optional list of {"c", "dir"} dicts (plus optional "ev": recorded
                   evidence in thousandths, which is replayed step for step; steps
                   past the end of a recording are sampled fresh). Default: 2 x n_reps
                   forks at each of the 5 strengths, shuffled.
    dirs           "coin" (version 2.3: each direction is an independent coin flip) or
                   "balanced" (before 2.3: n_reps left and n_reps right per strength).
    pay            "streak" or "flat" (see the top of this file).
    nondecision_s  seconds added to every answer's reaction time, standing in for a
                   player's sensory and motor delay. The chase gap keeps shrinking
                   during it, as it does for a person.
    obs_noise      standard deviation of Gaussian noise added to obs["ev"], standing
                   in for a player's internal noise (for agents with none of their own).
    step_cost      reward subtracted for every WAIT (0 in the game).
    full_dots      simulate dot positions (slower; same ev statistics).
    """

    def __init__(self, stage="chase", n_reps=3, R=50, seed=0, queue=None,
                 nondecision_s=0.0, obs_noise=0.0, step_cost=0.0,
                 full_dots=False, cohs=COHS, src="agent", rules=None,
                 pay="streak", dirs="coin"):
        if stage not in ("calm", "chase"):
            raise ValueError("stage must be 'calm' or 'chase'")
        if pay not in PAYS:
            raise ValueError("pay must be 'streak' or 'flat'")
        if dirs not in ("coin", "balanced"):
            raise ValueError("dirs must be 'coin' or 'balanced'")
        self.pay, self.dirs = pay, dirs
        self.stage, self.n_reps, self.R, self.seed = stage, n_reps, R, seed
        self.user_queue = queue
        self.nondecision_s, self.obs_noise, self.step_cost = nondecision_s, obs_noise, step_cost
        self.full_dots, self.cohs, self.src = full_dots, tuple(cohs), src
        self.rules = dict(RULES, **(rules or {}))
        self.n_dots = n_dots_for(R)
        self.step_px = step_px_for(R)
        self.done = True

    # -- public API

    def reset(self, seed=None):
        if seed is not None:
            self.seed = seed
        self.rng = random.Random(self.seed)
        if self.user_queue is not None:
            self.queue = [dict(q) for q in self.user_queue]
        elif self.dirs == "balanced":
            self.queue = [{"c": c, "dir": d} for c in self.cohs for d in (-1, 1)
                          for _ in range(self.n_reps)]
            self.rng.shuffle(self.queue)
        else:                                               # buildQueue in js/game.js, version 2.3
            self.queue = [{"c": c, "dir": -1 if self.rng.random() < 0.5 else 1}
                          for c in self.cohs for _ in range(2 * self.n_reps)]
            self.rng.shuffle(self.queue)
        self.score, self.streak = 0, 0
        self.flames = self.rules["flames"]
        self.gap = self.rules["gap0"]
        self.clock_ms = 0.0
        self.idx = -1
        self.forks = []
        self.header = {
            "type": "run", "schema": TRACE_SCHEMA, "id": "%010x" % self.rng.getrandbits(40),
            "version": "env-2", "src": self.src, "mode": "env:" + self.stage, "seed": self.seed,
            "pay": self.pay, "dirs": self.dirs if self.user_queue is None else "queue",
            "R": self.R, "ndots": self.n_dots, "st": round(self.step_px, 3),
            "stepMs": int(STEP_S * 1000), "respawn": RESPAWN, "gen": "dots/1",
            "rules": dict(self.rules),
            "agent": {"nondecision": self.nondecision_s, "obs_noise": self.obs_noise},
        }
        self.done = False
        self._begin_fork(new_fork=True)
        return self._obs(0.0), {"event": "start"}

    def step(self, action):
        if self.done:
            raise RuntimeError("episode is over; call reset()")
        if action not in (WAIT, LEFT, RIGHT):
            raise ValueError("action must be WAIT, LEFT or RIGHT")
        chase = self.stage == "chase"
        hrate = self.rules["hrate"]

        if action == WAIT:
            self.n += 1
            t = self.n * STEP_S
            if chase and self.gap_on - hrate * t <= 0:
                return self._end("caught", None, None, -self.step_cost)
            if not chase and t * 1000 > self.rules["timeout_ms"]:
                return self._end("timeout", None, None, -self.step_cost)
            ev = self._next_ev()
            self.ev_log.append(ev)
            return self._obs(ev), -self.step_cost, False, False, {"event": "step"}

        choice = -1 if action == LEFT else 1
        rt = self.n * STEP_S + self.nondecision_s
        if rt * 1000 < self.rules["min_rt_ms"]:              # "too soon": fork restarts
            self.soon.append([round(rt, 3), choice])
            if chase:
                self.gap -= hrate * rt
            self.clock_ms += rt * 1000
            self._begin_fork(new_fork=False)
            return self._obs(0.0), 0.0, False, False, {"event": "soon"}
        # The swarm keeps moving during the non-decision time, so log those steps too:
        # a trace then holds floor(rt / 50 ms) steps of evidence, as a human trace does.
        late = (chase and self.gap_on - hrate * rt <= 0) or \
               (not chase and rt * 1000 > self.rules["timeout_ms"])
        shown_ms = self._deadline_ms() if late else rt * 1000
        while len(self.ev_log) < int(shown_ms / (STEP_S * 1000) + 1e-9):
            self.n += 1
            self.ev_log.append(self._next_ev())
        if late:
            return self._end("caught" if chase else "timeout", None, None, 0.0)
        return self._end("right" if choice == self.cur["dir"] else "wrong", choice, rt, 0.0)

    def trace_records(self):
        return [self.header] + self.forks

    def trace_jsonl(self) -> str:
        return "\n".join(json.dumps(r, separators=(",", ":")) for r in self.trace_records()) + "\n"

    # -- internals

    def _begin_fork(self, new_fork: bool):
        if new_fork:
            self.idx += 1
            self.cur = self.queue[self.idx]
            self.soon = []
            self.pre_ms = round(380 + self.rng.random() * 420)
        else:
            self.pre_ms = round(500 + self.rng.random() * 300)
        self.clock_ms += 160 + self.pre_ms
        self.t0 = round(self.clock_ms)
        self.sseed = self.rng.getrandbits(31)
        self.stim_rng = random.Random(self.sseed)
        self.noise_rng = random.Random(self.sseed ^ 0x5EED)
        self.swarm = DotSwarm(self.R, self.stim_rng) if self.full_dots else None
        self.n = 0
        self.ev_log = []
        self.gap_on = self.gap

    def _next_ev(self) -> float:
        rec = self.cur.get("ev")
        if rec is not None and self.n <= len(rec):
            return rec[self.n - 1] / 1000.0
        if self.swarm is not None:
            return self.swarm.step(self.cur["c"], self.cur["dir"])
        return sample_ev(self.cur["c"], self.cur["dir"], self.n_dots, self.stim_rng)

    def _deadline_ms(self) -> int:
        if self.stage == "chase":
            return round(self.gap_on / self.rules["hrate"] * 1000)
        return self.rules["timeout_ms"]

    def _obs(self, ev: float) -> dict:
        chase = self.stage == "chase"
        if self.obs_noise and self.n > 0:
            ev = ev + self.noise_rng.gauss(0.0, self.obs_noise)
        elapsed = self.n * STEP_S
        return {
            "ev": ev,                       # 0.0 at onset (nothing has moved yet)
            "t": self.n,                    # stimulus steps shown so far in this fork
            "stage": self.stage,
            "time_left_s": self._deadline_ms() / 1000.0 - elapsed,
            "gap": (self.gap_on - self.rules["hrate"] * elapsed) if chase else None,
            "streak": self.streak, "flames": self.flames, "score": self.score,
        }

    def _end(self, outcome, choice, rt, reward0):
        r, chase = self.rules, self.stage == "chase"
        ctx = {"streak0": self.streak, "flames0": self.flames,
               "gapOn": round(self.gap_on, 4) if chase else None, "score0": self.score}
        before = self.score
        if outcome in ("right", "wrong"):
            if chase:
                self.gap = self.gap_on - r["hrate"] * rt
            if outcome == "right":
                self.streak += 1                 # still counted on a flat walk; it just pays nothing
                m = r["flat_mult"] if self.pay == "flat" else mult_for(self.streak)
                if chase:
                    self.score += js_round((6 + 10 * max(0.0, min(1.0, 1 - rt / 1.5))) * m)
                    self.gap = min(1.0, self.gap + r["gain"])
                else:
                    self.score += js_round(10 * m)
            else:
                self.streak = 0
                if not chase:
                    self.flames -= 1
                    if self.flames <= 0:
                        self.score = max(0, self.score - r["lantern_penalty"])
                        self.flames = r["flames"]
            dur = rt * 1000 + 500
        else:
            self.streak = 0
            if outcome == "caught":
                self.score = max(0, self.score - r["caught_penalty"])
                self.gap = r["gap_caught"]
                dur = self._deadline_ms() + 800
            else:
                dur = r["timeout_ms"]
            if not self.cur.get("retry"):
                self.queue.append({"c": self.cur["c"], "dir": self.cur["dir"], "retry": True})
        pts = self.score - before
        ctx["pts"] = pts
        rec = {
            "type": "fork", "run": self.header["id"], "n": len(self.forks) + 1,
            "stage": self.stage, "c": self.cur["c"], "dir": self.cur["dir"],
            "retry": bool(self.cur.get("retry")),
            "sseed": self.sseed, "t0": round(self.t0 / 1000, 3), "pre": round(self.pre_ms / 1000, 3),
            "avail": round(self._deadline_ms() / 1000, 3),
            "outcome": outcome, "choice": choice or 0, "rt": None if rt is None else round(rt, 3),
            "early": 0, "soon": self.soon,
            "ev": [round(e * 1000) for e in self.ev_log],
            "ctx": ctx, "input": "agent",
        }
        self.forks.append(rec)
        self.clock_ms += dur + 160
        info = {"event": outcome, "fork": rec}
        if self.idx + 1 >= len(self.queue):
            self.done = True
            return self._obs(0.0), reward0 + pts, True, False, info
        self._begin_fork(new_fork=True)
        return self._obs(0.0), reward0 + pts, False, False, info


# ---------------------------------------------------------------- agents

class RandomAgent:
    """Commits with a fixed per-step probability, to a random side."""

    def __init__(self, hazard=0.08, seed=0):
        self.hazard, self.rng = hazard, random.Random(seed)

    def act(self, obs):
        if obs["t"] >= 1 and self.rng.random() < self.hazard:
            return LEFT if self.rng.random() < 0.5 else RIGHT
        return WAIT


class DDMAgent:
    """Drift-diffusion baseline in the game's own parameters.

    k is the drift per unit swarm strength and A the bound, with unit diffusion and a
    start at zero, exactly as in the game's fit (accuracy 1/(1+exp(-2Akc)), mean
    decision time (A/kc) tanh(Akc)). The agent adds its own Gaussian noise to each
    step of ev so that stimulus noise plus internal noise equals unit diffusion.
    If k is above what the dots allow (k_stimulus_limit) no noise is added and the
    agent is simply as good as the stimulus permits.

    A may be a number or a dict by stage, e.g. {"calm": 1.0, "chase": 0.6}.
    The bound is lowered by 0.583*sqrt(dt) to offset the overshoot of 50 ms steps.

    Two optional ways for the chase bound to depend on time. Both are for testing
    analyses; neither is a claim about people.
      u    the bound is set once per fork from the time available when the swarm
           appeared: A x exp(u x (avail - ref)), ref in seconds. u = 0 is a fixed bound.
      tau  the bound falls within a fork as the dark closes in:
           A x (1 - exp(-time_left / tau)), tau in seconds. None is no fall.
    """

    def __init__(self, k=10.0, A=0.8, n_dots=67, seed=0, u=0.0, ref=AVAIL_REF, tau=None):
        self.k, self.A, self.rng = k, A, random.Random(seed)
        self.u, self.ref, self.tau = u, ref, tau
        self.scale = 1.0
        self.gain = k * STEP_S / (1.0 - RESPAWN)             # ev -> accumulator units
        total_sd = math.sqrt(STEP_S) / self.gain             # needed sd of ev per step
        stim_sd = ev_moments(0.0, n_dots)[1]
        self.noise_sd = math.sqrt(max(0.0, total_sd ** 2 - stim_sd ** 2))
        self.x = 0.0

    def bound(self, stage, time_left=None):
        A = self.A[stage] if isinstance(self.A, dict) else self.A
        if stage == "chase":
            A *= self.scale
            if self.tau and time_left is not None:
                A *= 1.0 - math.exp(-max(0.0, time_left) / self.tau)
        return max(0.02, A - 0.583 * math.sqrt(STEP_S))

    def act(self, obs):
        if obs["t"] == 0:
            self.x = 0.0
            self.scale = math.exp(self.u * (obs["time_left_s"] - self.ref)) if self.u else 1.0
            return WAIT
        self.x += self.gain * (obs["ev"] + self.rng.gauss(0.0, self.noise_sd))
        b = self.bound(obs["stage"], obs["time_left_s"])
        if self.x >= b:
            return RIGHT
        if self.x <= -b:
            return LEFT
        return WAIT


def ddm_predict(k, A, c, tR=0.0):
    """Closed-form accuracy and mean reaction time, as in the game's model."""
    m = k * c
    x = A * m
    p = 1.0 / (1.0 + math.exp(-2.0 * x))
    t = A * A if m < 1e-6 else (A / m) * math.tanh(x)
    return p, tR + t


def run_episode(env, agent, seed=None):
    obs, _ = env.reset(seed=seed)
    total, done = 0.0, False
    while not done:
        obs, reward, done, _, _ = env.step(agent.act(obs))
        total += reward
    return env.forks, total


def summarize(forks):
    ans = [f for f in forks if f["outcome"] in ("right", "wrong")]
    rts = [f["rt"] * 1000 for f in ans]
    return {
        "forks": len(forks), "answered": len(ans),
        "acc": sum(f["outcome"] == "right" for f in ans) / len(ans) if ans else float("nan"),
        "mean_rt_ms": statistics.fmean(rts) if rts else float("nan"),
        "median_rt_ms": statistics.median(rts) if rts else float("nan"),
        "caught": sum(f["outcome"] == "caught" for f in forks),
        "timeout": sum(f["outcome"] == "timeout" for f in forks),
        "soon": sum(len(f["soon"]) for f in forks),
        "score": (forks[-1]["ctx"]["score0"] + forks[-1]["ctx"]["pts"]) if forks else 0,
    }


# ---------------------------------------------------------------- self-test

def _selftest():
    ok_all = True

    def check(name, cond):
        nonlocal ok_all
        ok_all = ok_all and bool(cond)
        print("    %-58s %s" % (name, "ok" if cond else "FAIL"))

    n = n_dots_for(50)
    print("1. Stimulus statistics (R=50: %d dots, step %.2f px, 4000 steps each)" % (n, step_px_for(50)))
    print("    c     mean ev: analytic  dots   fast   | sd ev: analytic  dots   fast   | wraps/step")
    for c in (0.05, 0.2, 0.8):
        m, sd = ev_moments(c, n)
        swarm = DotSwarm(50, random.Random(11))
        a, wraps = [], 0
        for _ in range(4000):
            a.append(swarm.step(c, 1))
            wraps += swarm.wraps
        rng = random.Random(12)
        b = [sample_ev(c, 1, n, rng) for _ in range(4000)]
        print("    %.2f           %.4f    %.4f %.4f |         %.4f    %.4f %.4f | %.2f"
              % (c, m, statistics.fmean(a), statistics.fmean(b), sd,
                 statistics.pstdev(a), statistics.pstdev(b), wraps / 4000))
        se = sd / math.sqrt(4000)
        check("c=%.2f means within 4 standard errors" % c,
              abs(statistics.fmean(a) - m) < 4 * se and abs(statistics.fmean(b) - m) < 4 * se)
        check("c=%.2f standard deviations within 6 percent" % c,
              abs(statistics.pstdev(a) / sd - 1) < 0.06 and abs(statistics.pstdev(b) / sd - 1) < 0.06)

    print("2. How good is a perfect integrator of ev? (k it could reach, by dot count)")
    for nd in (40, 67, 120):
        print("    %3d dots: k_limit = %5.1f   accuracy after 1 s at c=0.05: %.3f"
              % (nd, k_stimulus_limit(nd), 0.5 * (1 + math.erf(k_stimulus_limit(nd) * 0.05 / math.sqrt(2)))))
    print("    A player with k=10 therefore carries about %.0f times the stimulus noise variance."
          % ((k_stimulus_limit(67) / 10) ** 2))

    print("3. Drift-diffusion agent against the closed form (k=10, A=0.8, 600 forks per strength)")
    print("    c     acc: sim   model | decision time s: sim   model")
    for c in COHS:
        q = [{"c": c, "dir": (-1, 1)[i % 2]} for i in range(600)]
        env = DriftlightEnv(stage="calm", queue=q, seed=3, nondecision_s=0.3)
        forks, _ = run_episode(env, DDMAgent(k=10, A=0.8, n_dots=env.n_dots, seed=4))
        s = summarize(forks)
        p, t = ddm_predict(10, 0.8, c)
        dt_sim = s["mean_rt_ms"] / 1000 - 0.3
        print("    %.2f       %.3f  %.3f |                  %.3f  %.3f" % (c, s["acc"], p, dt_sim, t))
        check("c=%.2f accuracy within 0.05 and time within 0.06 s" % c,
              abs(s["acc"] - p) < 0.05 and abs(dt_sim - t) < 0.06)

    print("4. The chase as a speed-accuracy problem (k=10, 0.35 s non-decision time, 40 stages of 30 forks)")
    print("    agent            acc    median RT ms   caught/stage   lights/stage")
    rows = []
    for A in (0.2, 0.4, 0.6, 0.9, 1.3):
        accs, rts, caught, score = [], [], [], []
        for s_ in range(40):
            env = DriftlightEnv(stage="chase", seed=100 + s_, nondecision_s=0.35)
            forks, _ = run_episode(env, DDMAgent(k=10, A=A, n_dots=env.n_dots, seed=200 + s_))
            s = summarize(forks)
            accs.append(s["acc"]); rts.append(s["median_rt_ms"]); caught.append(s["caught"]); score.append(s["score"])
        rows.append((A, statistics.fmean(score)))
        print("    DDM A=%.1f        %.3f  %8.0f       %6.2f        %7.1f"
              % (A, statistics.fmean(accs), statistics.fmean(rts), statistics.fmean(caught), statistics.fmean(score)))
    accs, caught, score = [], [], []
    for s_ in range(40):
        env = DriftlightEnv(stage="chase", seed=100 + s_, nondecision_s=0.35)
        forks, _ = run_episode(env, RandomAgent(hazard=0.08, seed=s_))
        s = summarize(forks)
        accs.append(s["acc"]); caught.append(s["caught"]); score.append(s["score"])
    rand_score = statistics.fmean(score)
    print("    random           %.3f                  %6.2f        %7.1f"
          % (statistics.fmean(accs), statistics.fmean(caught), rand_score))
    best = max(rows, key=lambda r: r[1])
    check("an interior bound earns the most (best A=%.1f)" % best[0], best[0] not in (0.2, 1.3))
    check("every drift-diffusion agent beats the random agent", min(r[1] for r in rows) > rand_score)
    check("random agent is near 50 percent correct", abs(statistics.fmean(accs) - 0.5) < 0.06)

    print("5. How noisy is one Long Walk? (synthetic player: k=10, A calm 1.0, A chase 0.6, tR 0.35; 120 walks)")
    d_rt, d_acc = [], []
    for w in range(120):
        agent = DDMAgent(k=10, A={"calm": 1.0, "chase": 0.6}, seed=900 + w)
        calm, _ = run_episode(DriftlightEnv(stage="calm", seed=500 + w, nondecision_s=0.35), agent)
        chase, _ = run_episode(DriftlightEnv(stage="chase", seed=700 + w, nondecision_s=0.35), agent)
        a, b = summarize(calm), summarize(chase)
        d_rt.append(a["mean_rt_ms"] - b["mean_rt_ms"])
        d_acc.append(a["acc"] - b["acc"])
    print("    calm minus chase, mean RT: %.0f ms (sd across walks %.0f)   accuracy: %.3f (sd %.3f)"
          % (statistics.fmean(d_rt), statistics.pstdev(d_rt), statistics.fmean(d_acc), statistics.pstdev(d_acc)))
    print("    signal-to-noise of one walk: RT shift %.1f, accuracy shift %.1f"
          % (statistics.fmean(d_rt) / statistics.pstdev(d_rt), statistics.fmean(d_acc) / statistics.pstdev(d_acc)))

    print("6. Trace round trip and replay")
    env = DriftlightEnv(stage="chase", seed=42, nondecision_s=0.35)
    forks, _ = run_episode(env, DDMAgent(k=10, A=0.6, seed=43))
    text = env.trace_jsonl()
    recs = [json.loads(line) for line in text.splitlines()]
    check("JSONL parses back to header plus forks", recs[0]["type"] == "run" and len(recs) == len(forks) + 1)
    fork_bytes = [len(line) for line in text.splitlines()[1:]]
    print("    %d forks, %d bytes total, %.0f bytes per fork (mean), header %d bytes"
          % (len(forks), len(text), statistics.fmean(fork_bytes), len(text.splitlines()[0])))
    answered = [f for f in forks if f["outcome"] in ("right", "wrong")]
    check("ev holds floor(rt / 50 ms) steps, as a human trace would",
          all(len(f["ev"]) == int(f["rt"] / STEP_S + 1e-9) for f in answered))
    replay = DriftlightEnv(stage="chase", seed=7, queue=[{"c": f["c"], "dir": f["dir"], "ev": f["ev"]} for f in answered[:5]])
    obs, _ = replay.reset()
    obs, *_ = replay.step(WAIT)
    check("replay returns the recorded first step", abs(obs["ev"] - answered[0]["ev"][0] / 1000) < 1e-9)
    a1 = DriftlightEnv(stage="calm", seed=9); f1, _ = run_episode(a1, DDMAgent(seed=1))
    a2 = DriftlightEnv(stage="calm", seed=9); f2, _ = run_episode(a2, DDMAgent(seed=1))
    check("same seeds give the same trace", a1.trace_jsonl() == a2.trace_jsonl())
    try:
        import traces_to_text
        runs = traces_to_text.load_runs(text)
        sample = traces_to_text.run_to_text(*runs[0], fmt="steps", stim="ev")
        check("traces_to_text converts the env trace", sample.count("<<") >= len(forks))
        print("    first fork as text: " + sample.split("\n\n")[1].replace("\n", " / ")[:230])
    except ImportError:
        print("    traces_to_text.py not importable; skipped the text conversion check")

    print("7. Version 2.3 rules: coin-flip directions, flat pay, walk kinds, time-dependent bounds")
    coin = [DriftlightEnv(stage="calm", seed=s_) for s_ in range(300)]
    for e in coin:
        e.reset()
    check("coin: every stage still has six forks at each strength",
          all(sum(1 for q in e.queue if q["c"] == c) == 6 for e in coin for c in COHS))
    rights = [sum(1 for q in e.queue if q["dir"] == 1) for e in coin]
    share = sum(rights) / (30.0 * len(coin))
    check("coin: directions are a fair coin (share right %.3f over 9000 forks)" % share, abs(share - 0.5) < 0.02)
    check("coin: stages are not forced to 15 left and 15 right (%d of 300 are)" % sum(r == 15 for r in rights),
          sum(r == 15 for r in rights) < 80 and min(rights) < 12 and max(rights) > 18)
    bal = DriftlightEnv(stage="calm", seed=1, dirs="balanced")
    bal.reset()
    check("balanced: the older three left and three right per strength is still available",
          all(sum(1 for q in bal.queue if q["c"] == c and q["dir"] == d) == 3 for c in COHS for d in (-1, 1)))
    pays = {}
    for pay in PAYS:
        for stage in ("calm", "chase"):
            env = DriftlightEnv(stage=stage, seed=31, nondecision_s=0.35, pay=pay)
            forks, _ = run_episode(env, DDMAgent(k=10, A=0.7, n_dots=env.n_dots, seed=32))
            pays[(pay, stage)] = forks
    same = all([(f["c"], f["dir"], f["outcome"], f["rt"]) for f in pays[("flat", st)]]
               == [(f["c"], f["dir"], f["outcome"], f["rt"]) for f in pays[("streak", st)]] for st in ("calm", "chase"))
    check("pay changes the lights and nothing else (same forks, answers and times)", same)
    check("flat, calm: every right turn pays 25 lights whatever the streak",
          all(f["ctx"]["pts"] == 25 for f in pays[("flat", "calm")] if f["outcome"] == "right" and f["ctx"]["flames0"] > 0)
          and any(f["ctx"]["streak0"] >= 4 for f in pays[("flat", "calm")] if f["outcome"] == "right"))
    check("flat, chase: every right turn pays round((6 + 10 x speed) x 2.5)",
          all(f["ctx"]["pts"] == js_round((6 + 10 * max(0.0, min(1.0, 1 - f["rt"] / 1.5))) * 2.5)
              for f in pays[("flat", "chase")] if f["outcome"] == "right"))
    check("streak, calm: a right turn pays 10 x the streak multiplier, as before",
          all(f["ctx"]["pts"] == 10 * mult_for(f["ctx"]["streak0"] + 1) for f in pays[("streak", "calm")] if f["outcome"] == "right"))
    check("flat: penalties are unchanged (a caught fork still costs up to 12)",
          all(f["ctx"]["pts"] == -min(12, f["ctx"]["score0"]) for f in pays[("flat", "chase")] if f["outcome"] == "caught"))
    plan = walk_plan(9, random.Random(5))
    check("walk plan: first walk calm-first with streak pay, then all four kinds in every four walks",
          plan[0] == ("calm-first", "streak") and set(plan[1:5]) == set(WALK_KINDS) and set(plan[5:9]) == set(WALK_KINDS))
    check("walk plan: the cycle is shuffled (plans differ between players)",
          len({tuple(walk_plan(5, random.Random(s_))[1:]) for s_ in range(40)}) > 6)
    check("walk stages: chase-first puts the hollow before the quiet wood, the meadow first of all",
          walk_stages("chase-first") == ["chase", "calm"] and walk_stages("calm-first", first=True) == ["learn", "calm", "chase"])
    by_u = {}
    for u in (0.0, 0.5):
        short, long_ = [], []
        for s_ in range(30):
            env = DriftlightEnv(stage="chase", seed=400 + s_, nondecision_s=0.35)
            forks, _ = run_episode(env, DDMAgent(k=10, A=0.7, n_dots=env.n_dots, seed=600 + s_, u=u))
            for f in forks:
                if f["rt"] is not None and f["c"] <= 0.1:
                    (short if f["avail"] < AVAIL_REF else long_).append(f["rt"])
        by_u[u] = statistics.fmean(long_) - statistics.fmean(short)
    print("    faint forks, mean RT with more than %.0f s available minus with less: u=0 %.0f ms, u=0.5 %.0f ms"
          % (AVAIL_REF, 1000 * by_u[0.0], 1000 * by_u[0.5]))
    check("an agent with u > 0 slows down when it has more time, more than a fixed-bound agent does",
          by_u[0.5] > by_u[0.0] + 0.05)
    env = DriftlightEnv(stage="chase", seed=8, nondecision_s=0.35)
    f_fix, _ = run_episode(env, DDMAgent(k=10, A=0.9, n_dots=env.n_dots, seed=9))
    env = DriftlightEnv(stage="chase", seed=8, nondecision_s=0.35)
    f_tau, _ = run_episode(env, DDMAgent(k=10, A=0.9, n_dots=env.n_dots, seed=9, tau=1.0))
    check("an agent whose bound falls as the dark nears is caught less often than one with a fixed bound",
          sum(f["outcome"] == "caught" for f in f_tau) < sum(f["outcome"] == "caught" for f in f_fix))

    print("SELF-TEST " + ("PASSED" if ok_all else "FAILED"))
    return 0 if ok_all else 1


if __name__ == "__main__":
    raise SystemExit(_selftest())
