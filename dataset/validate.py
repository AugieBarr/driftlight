#!/usr/bin/env python3
"""Validate Driftlight run records (JSON Lines, schema 2).

The record format is defined by the game's recorder, js/trace.js, and by the three
places in js/game.js that call it (DL.trace.begin, DL.trace.fork, DL.trace.end).
dataset/SCHEMA.md describes it field by field. This file is the machine-checkable
copy of that description, and the other scripts in this folder import it.

Usage:
    python3 validate.py export.jsonl [more.jsonl ...]   check files
    python3 validate.py -                               check standard input
    python3 validate.py --strict export.jsonl           also reject unknown fields
    python3 validate.py --warnings export.jsonl         also print consistency warnings
    python3 validate.py --selftest

A run is one {"type":"run"} line, its {"type":"fork"} lines and one {"type":"end"}
line. Problems are reported per run with line numbers. The exit status is 0 when
every run is valid and no line is left over, 1 otherwise, and 2 for a file that
cannot be read.

Errors make a run invalid: a missing field, a wrong type, a value out of range, or
fork counts that disagree with the end line. Warnings do not: they mark records that
are well formed but inconsistent with the game's rules as read on 2026-12-11 (score
arithmetic, streak arithmetic, time order), and they are counted in the summary.

Game version 2.3 added three optional fields: "order" and "pay" in the run header and
"idle" on a fork the player was away for. Exports from versions 2.0 to 2.2 lack them
and still pass. A run marked "excluded" (left out by the player) is never exported by
the game; if one turns up it is reported as invalid, so no script in this folder uses it.

Standard library only. Python 3.9 or later. Reads files; writes nothing; no network.
"""
from __future__ import annotations

import argparse
import datetime
import json
import math
import os
import re
import sys

SCHEMA = 2
STEP_S = 0.05
MODES = ("walk", "deep", "daily")
STAGES = ("learn", "calm", "chase", "deep", "daily")
STAGES_BY_MODE = {"walk": ("learn", "calm", "chase"), "deep": ("deep",), "daily": ("daily",)}
OUTCOMES = ("right", "wrong", "timeout", "caught")
INPUTS = ("key", "touch", "mouse", "pen", "sim")
CLOCKS = ("event", "now")
BEASTS = ("CAT", "OWL", "TORTOISE", "OTTER", "STAG", "HERON", "HARE", "FOX", "SPARROW")
LEGENDS = ("DRAGON", "PHOENIX")
SHADOWS = ("you", "maker", "guide")              # "guide" since version 2.2
FORMS = BEASTS + LEGENDS                        # what a shadow can be drawn as
COHS = (0.05, 0.1, 0.2, 0.4, 0.8)
ORDERS = ("calm-first", "chase-first")           # since version 2.3
PAYS = ("streak", "flat")                        # since version 2.3
STAGE_COHS = {"learn": (0.8, 0.4, 0.2), "calm": COHS, "chase": COHS, "daily": COHS,
              "deep": (0.64, 0.4, 0.25, 0.16, 0.1, 0.064, 0.04)}
TIME_LIMIT = {"learn": 6, "calm": 6, "daily": 3}      # seconds; chase and deep depend on the gap
CHASE_RATE = 0.34
WALK_FORKS = {"calm": 30, "chase": 30}
LEARN_FORKS, DAILY_FORKS = 5, 24
UINT32 = 4294967295


# ------------------------------------------------------------------ field checks
# A check takes a value and returns None when it is fine, or a short "expected ..." text.

def is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def t_int(lo=None, hi=None):
    want = "an integer" + _range_text(lo, hi)

    def chk(v):
        if not is_int(v) or (lo is not None and v < lo) or (hi is not None and v > hi):
            return want
    return chk


def t_num(lo=None, hi=None):
    want = "a number" + _range_text(lo, hi)

    def chk(v):
        if not is_num(v) or (lo is not None and v < lo) or (hi is not None and v > hi):
            return want
    return chk


def _range_text(lo, hi):
    if lo is not None and hi is not None:
        return " from %s to %s" % (lo, hi)
    if lo is not None:
        return " of at least %s" % lo
    if hi is not None:
        return " of at most %s" % hi
    return ""


def t_bool(v):
    if not isinstance(v, bool):
        return "true or false"


def t_enum(*vals):
    want = "one of " + ", ".join(json.dumps(x) for x in vals)

    def chk(v):
        if isinstance(v, bool) or not any(v == x and type(v) is type(x) for x in vals):
            return want
    return chk


def t_const(val):
    def chk(v):
        if isinstance(v, bool) != isinstance(val, bool) or v != val:
            return json.dumps(val)
    return chk


def t_re(pattern, what):
    rx = re.compile(pattern)

    def chk(v):
        if not isinstance(v, str) or not rx.match(v):
            return what
    return chk


def t_null_or(inner):
    def chk(v):
        if v is not None:
            msg = inner(v)
            if msg:
                return msg + " or null"
    return chk


def t_day(v):
    if not isinstance(v, str) or not re.match(r"^\d{4}-\d{2}-\d{2}$", v):
        return "a day as YYYY-MM-DD"
    try:
        datetime.date.fromisoformat(v)
    except ValueError:
        return "a real calendar day as YYYY-MM-DD"


def t_soon(v):
    want = "a list of [seconds under 0.15, direction -1 or 1] pairs"
    if not isinstance(v, list) or len(v) > 1000:
        return want
    for p in v:
        if not (isinstance(p, list) and len(p) == 2 and is_num(p[0]) and 0 <= p[0] < 0.15
                and is_int(p[1]) and p[1] in (-1, 1)):
            return want


def t_ev(v):
    if not isinstance(v, list) or len(v) > 200:
        return "a list of at most 200 integers"
    for x in v:
        if not is_int(x) or x < -1000 or x > 1000:
            return "a list of integers from -1000 to 1000"


def t_obj(v):
    if not isinstance(v, dict):
        return "an object"


# Field tables: (name, check). The order is the order the game writes, and the order
# merge.py writes. Every string field is a fixed word list or a fixed pattern, so no
# field in the schema can carry free text.
HEADER_FIELDS = [
    ("type", t_const("run")),
    ("schema", t_const(SCHEMA)),
    ("id", t_re(r"^[a-z0-9]{10}$", "10 characters from a-z and 0-9")),
    ("version", t_re(r"^[0-9]{1,3}(\.[0-9]{1,3}){1,2}$", "a version such as \"2.0\"")),
    ("day", t_day),
    ("hour", t_int(0, 23)),
    ("nth", t_int(1, 10 ** 7)),
    ("mode", t_enum(*MODES)),
    ("seed", t_int(0, UINT32)),
    ("practice", t_bool),
    ("W", t_int(160, 380)),
    ("H", t_int(150, 300)),
    ("S", t_int(1, 64)),
    ("dpr", t_num(0.1, 16)),
    ("hz", t_null_or(t_int(10, 500))),
    ("R", t_int(39, 78)),
    ("ndots", t_int(40, 120)),
    ("st", t_num(1.6, 4)),
    ("stepMs", t_const(50)),
    ("respawn", t_const(0.04)),
    ("gen", t_re(r"^[a-z]{1,12}/[0-9]{1,4}$", "a generator tag such as \"dots/1\"")),
    ("device", t_enum("touch", "desktop")),
    ("touch", t_bool),
    ("reduced", t_bool),
    ("sound", t_bool),
]
# Fields added in game versions 2.1 to 2.3. The schema number stayed 2, so they are
# optional: an export from an older version lacks them.
HEADER_OPTIONAL_FIELDS = [
    ("shadow", t_null_or(t_obj)),                # since version 2.1
    ("order", t_null_or(t_enum(*ORDERS))),       # since version 2.3; null outside the Long Walk
    ("pay", t_null_or(t_enum(*PAYS))),           # since version 2.3; null outside the Long Walk
    ("excluded", t_bool),                        # never exported by the game; true makes the run invalid here
]
HEADER_SHADOW_FIELDS = [
    ("who", t_enum(*SHADOWS)),
    ("k", t_num(0.1, 200)), ("A1", t_num(0.05, 5)), ("A2", t_num(0.05, 5)), ("tR", t_num(0, 2)),
]
SHADOW_OPTIONAL_FIELDS = [                                         # since version 2.2
    ("form", t_enum(*FORMS)),
    ("guide", t_null_or(t_enum(*BEASTS))),      # the creature followed; null unless who is "guide"
]
# Two header fields that the game never writes and this kit adds (see SCHEMA.md).
HEADER_KIT_FIELDS = [
    ("contrib", t_re(r"^c[a-z0-9]{6}$", "a contributor code: c and 6 characters")),
    ("synthetic", t_obj),
]
SYNTHETIC_FIELDS = [
    ("is_synthetic", t_const(True)),
    ("generator", t_re(r"^[A-Za-z0-9_./-]{1,64}$", "a generator name")),
    ("release", t_re(r"^[A-Za-z0-9_.-]{1,32}$", "a release tag")),
    ("seed", t_int(0, 2 ** 63)),
    ("player", t_re(r"^p[0-9]{1,6}$", "a simulated player code such as \"p007\"")),
    ("model", t_re(r"^[a-z0-9-]{1,16}$", "a model tag")),
    ("params", t_obj),
]
SYNTHETIC_PARAM_FIELDS = [
    ("k", t_num(0.3, 150)), ("A1", t_num(0.12, 3)), ("A2", t_num(0.12, 3)), ("tR", t_num(0.08, 1.2)),
]
SYNTHETIC_PARAM_OPTIONAL_FIELDS = [
    ("u", t_num(-1, 1)),          # chase bound = A2 x exp(u x (avail - 2 s)); absent means 0
    ("tau", t_num(0.05, 20)),     # chase bound falling within a fork, seconds; for tests only
]
FORK_FIELDS = [
    ("type", t_const("fork")),
    ("run", t_re(r"^[a-z0-9]{10}$", "the run id")),
    ("n", t_int(0, 100000)),
    ("stage", t_enum(*STAGES)),
    ("c", t_num(0.001, 1)),
    ("dir", t_enum(-1, 1)),
    ("retry", t_bool),
    ("sseed", t_int(0, UINT32)),
    ("t0", t_num(0, 86400)),
    ("pre", t_num(0, 5)),
    ("avail", t_num(0, 6)),
    ("outcome", t_enum(*OUTCOMES)),
    ("choice", t_enum(-1, 0, 1)),
    ("rt", t_null_or(t_num(0.15, 30))),
    ("early", t_int(0, 10000)),
    ("soon", t_soon),
    ("restarts", t_int(0, 10000)),
    ("ev", t_ev),
    ("frames", t_int(0, 100000)),
    ("fmax", t_int(0, 3600000)),
    ("ctx", t_obj),
    ("input", t_enum(*INPUTS)),
    ("clock", t_null_or(t_enum(*CLOCKS))),
]
FORK_OPTIONAL_FIELDS = [
    ("idle", t_bool),             # since version 2.3; written, as true, only on forks the player was away for
]
CTX_FIELDS = [
    ("streak0", t_int(0, 100000)),
    ("flames0", t_int(1, 3)),
    ("gapOn", t_num(0, 1)),
    ("score0", t_int(0, 10 ** 8)),
    ("pts", t_int(-12, 100000)),
]
CTX_OPTIONAL_FIELDS = [
    ("sh", t_null_or(t_int(0, 10 ** 8))),       # since version 2.1
    ("shrt", t_null_or(t_num(0, 6))),           # since version 2.2
]
END_FIELDS = [
    ("type", t_const("end")),
    ("run", t_re(r"^[a-z0-9]{10}$", "the run id")),
    ("score", t_int(0, 10 ** 8)),
    ("forks", t_int(0, 100000)),
    ("right", t_int(0, 100000)),
    ("completed", t_bool),
    ("fit", t_null_or(t_obj)),
    ("beast", t_null_or(t_enum(*BEASTS))),
]
END_OPTIONAL_FIELDS = [
    ("aborted", t_const(True)),                    # written only when a run is left early
    ("legend", t_null_or(t_enum(*LEGENDS))),       # since version 2.1, not on runs left early
    ("shadow", t_null_or(t_obj)),                  # since version 2.1, not on runs left early
    ("excluded", t_bool),                          # never exported by the game; true makes the run invalid here
]
END_SHADOW_FIELDS = [
    ("who", t_enum(*SHADOWS)),
    ("score", t_int(0, 10 ** 8)),
    ("beat", t_bool),
    ("fell", t_null_or(t_int(1, 100000))),
]
END_SHADOW_OPTIONAL_FIELDS = SHADOW_OPTIONAL_FIELDS + [            # since version 2.2
    ("matched", t_null_or(t_bool)),             # did the reading equal the guide; null when unread or no guide
]
FIT_FIELDS = [
    ("k", t_num(0.3, 150)), ("A1", t_num(0.12, 3)), ("A2", t_num(0.12, 3)), ("tR", t_num(0.08, 1.2)),
]


def check_fields(obj, required, optional, where, strict, errors, notes):
    """Check one object against a field table. Appends messages; returns True when clean."""
    before = len(errors)
    known = set()
    for name, chk in required:
        known.add(name)
        if name not in obj:
            errors.append("%s.%s is missing" % (where, name))
            continue
        msg = chk(obj[name])
        if msg:
            errors.append("%s.%s: expected %s, got %s" % (where, name, msg, _show(obj[name])))
    for name, chk in optional:
        known.add(name)
        if name in obj:
            msg = chk(obj[name])
            if msg:
                errors.append("%s.%s: expected %s, got %s" % (where, name, msg, _show(obj[name])))
    for name in obj:
        if name not in known:
            (errors if strict else notes).append("%s.%s is not a schema field" % (where, name))
    return len(errors) == before


def _show(v):
    s = json.dumps(v, ensure_ascii=True)
    return s if len(s) <= 40 else s[:37] + "..."


def clean_fields(obj, required, optional=()):
    """Copy only schema fields, keeping their order. Returns (copy, number of fields dropped)."""
    known = {name for name, _ in list(required) + list(optional)}
    out = {k: v for k, v in obj.items() if k in known}
    return out, len(obj) - len(out)


# ------------------------------------------------------------------ reading

class Run:
    """One run as read from a file: header, fork lines and end line, with line numbers."""

    def __init__(self, src, line, header):
        self.src, self.line, self.header = src, line, header
        self.forks = []          # [(line number, record)]
        self.end = None          # (line number, record)
        self.errors = []         # [(line number, message)]
        self.warnings = []       # [(line number, message)]
        self.unknown = []        # [(line number, message)] unknown fields when not strict
        self.checked = False

    @property
    def id(self):
        v = self.header.get("id")
        return v if isinstance(v, str) else None

    @property
    def valid(self):
        return self.checked and not self.errors


def _no_constants(name):
    raise ValueError("%s is not allowed" % name)


def parse(text, src="input"):
    """Split JSON Lines text into runs. Returns (runs, leftovers); leftovers is a list
    of (line number, message) for lines that belong to no run."""
    runs, leftovers, latest, current = [], [], {}, None
    if text.startswith("﻿"):
        text = text[1:]
    for lineno, line in enumerate(text.splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        problem = None
        try:
            rec = json.loads(line, parse_constant=_no_constants)
        except ValueError as e:
            rec, problem = None, "not JSON (%s)" % str(e)[:60]
        if problem is None and not isinstance(rec, dict):
            problem = "not a JSON object"
        if problem is None and rec.get("type") not in ("run", "fork", "end"):
            problem = "type is %s, expected \"run\", \"fork\" or \"end\"" % _show(rec.get("type"))
        if problem:
            if current is not None and current.end is None:
                current.errors.append((lineno, "line inside this run is " + problem))
            else:
                leftovers.append((lineno, problem))
            continue
        if rec["type"] == "run":
            current = Run(src, lineno, rec)
            runs.append(current)
            if current.id is not None:
                latest[current.id] = current
            continue
        owner = latest.get(rec.get("run")) if isinstance(rec.get("run"), str) else None
        if owner is None:
            leftovers.append((lineno, "%s line for a run with no header line before it (run %s)"
                              % (rec["type"], _show(rec.get("run")))))
            continue
        if rec["type"] == "fork":
            if owner.end is not None:
                owner.errors.append((lineno, "fork line after the end line"))
            owner.forks.append((lineno, rec))
        elif owner.end is not None:
            owner.errors.append((lineno, "second end line"))
        else:
            owner.end = (lineno, rec)
    return runs, leftovers


# ------------------------------------------------------------------ checking

def js_round(x):
    return math.floor(x + 0.5)


def is_idle(fork):
    """True for a fork that went by while the player was away (version 2.3). The game
    flags two unanswered forks in a row this way and gives back what they cost. Every
    analysis must skip these forks."""
    return fork.get("idle") is True


def is_excluded(run):
    """True for a run the player left out. The game never exports one."""
    return run.header.get("excluded") is True or (run.end is not None and run.end[1].get("excluded") is True)


def walk_stage_order(header):
    """Stage names of a Long Walk in the order they are walked. Before version 2.3, and
    when "order" is absent or null, the calm stage comes first."""
    if header.get("order") == "chase-first":
        return ("learn", "chase", "calm")
    return ("learn", "calm", "chase")


def counts_as_answered(fork):
    """True for the forks the game counts in the end line's "forks": every right or
    wrong turn, and a timeout on the daily path. Other timeouts and caught forks are
    recorded but not counted, and the game asks them again."""
    return fork.get("outcome") in ("right", "wrong") or \
        (fork.get("stage") == "daily" and fork.get("outcome") == "timeout")


def _check_guide(shadow, where):
    """A shadow that follows a guide must say which creature (version 2.2)."""
    if shadow["who"] == "guide" and shadow.get("guide") is None:
        return ['%s.who is "guide" but %s.guide is missing or null' % (where, where)]
    return []


def _shadow_warnings(hs, es, end, mode):
    """Odd but usable: the header's shadow and the end line's shadow should tell one story."""
    out = []
    for key in ("who", "form", "guide"):
        if key in hs and key in es and hs[key] != es[key]:
            out.append("end.shadow.%s (%s) differs from run.shadow.%s (%s)" % (key, es[key], key, hs[key]))
    for where, sh in (("run.shadow", hs), ("end.shadow", es)):
        if sh["who"] != "guide" and sh.get("guide") is not None:
            out.append('%s.guide is set but %s.who is "%s"' % (where, where, sh["who"]))
        if sh["who"] == "guide" and "form" in sh and sh["form"] != sh["guide"]:
            out.append("%s.form (%s) is not the guide (%s)" % (where, sh["form"], sh["guide"]))
    if "matched" in es:
        read = es["who"] == "guide" and mode == "walk" and end.get("beast") is not None
        want = (end["beast"] == es["guide"]) if read else None
        if es["matched"] is not want:
            out.append("end.shadow.matched is %s, but who, guide and end.beast give %s"
                       % (json.dumps(es["matched"]), json.dumps(want)))
    return out


def check_run(run, strict=False):
    """Fill run.errors and run.warnings. Returns True when the run is valid."""
    E, W = run.errors, run.warnings

    def add(line, msgs, to=E):
        to.extend((line, m) for m in msgs)

    h, errs, notes = run.header, [], []
    header_ok = check_fields(h, HEADER_FIELDS, HEADER_OPTIONAL_FIELDS + HEADER_KIT_FIELDS, "run", strict, errs, notes)
    if isinstance(h.get("shadow"), dict):
        if check_fields(h["shadow"], HEADER_SHADOW_FIELDS, SHADOW_OPTIONAL_FIELDS, "run.shadow", strict, errs, notes):
            errs.extend(_check_guide(h["shadow"], "run.shadow"))
    if isinstance(h.get("synthetic"), dict):
        syn = h["synthetic"]
        if check_fields(syn, SYNTHETIC_FIELDS, (), "run.synthetic", True, errs, notes):
            check_fields(syn["params"], SYNTHETIC_PARAM_FIELDS, SYNTHETIC_PARAM_OPTIONAL_FIELDS,
                         "run.synthetic.params", True, errs, notes)
    if is_excluded(run):
        errs.append("run is marked excluded: the player left it out, the game does not export such runs, "
                    "and it must not be analysed")
    header_ok = header_ok and not errs
    add(run.line, errs)
    add(run.line, notes, run.unknown)
    if header_ok:
        r = js_round(min(h["W"] * 0.25, h["H"] * 0.26))
        nd = max(40, min(120, js_round(math.pi * h["R"] ** 2 * 0.0085)))
        if h["R"] != r:
            W.append((run.line, "run.R is %d but W and H give %d" % (h["R"], r)))
        if h["ndots"] != nd:
            W.append((run.line, "run.ndots is %d but R gives %d" % (h["ndots"], nd)))
        if abs(h["st"] - max(1.6, h["R"] * 0.045)) > 0.0011:
            W.append((run.line, "run.st is %s but R gives %.3f" % (h["st"], max(1.6, h["R"] * 0.045))))
        if h["practice"] and h["mode"] != "daily":
            W.append((run.line, "run.practice is true outside the daily path"))
        for key in ("order", "pay"):
            if h.get(key) is not None and h["mode"] != "walk":
                W.append((run.line, "run.%s is set outside the Long Walk" % key))
        if h["mode"] == "walk" and ("order" in h) != ("pay" in h):
            W.append((run.line, "run.order and run.pay should appear together"))

    mode = h.get("mode") if h.get("mode") in MODES else None
    if not run.forks:
        E.append((run.line, "run has no fork lines"))
    if run.end is None:
        E.append((run.line, "run has no end line"))

    good = []                                   # fork records whose own fields are all fine
    for line, f in run.forks:
        errs, notes = [], []
        ok = check_fields(f, FORK_FIELDS, FORK_OPTIONAL_FIELDS, "fork", strict, errs, notes)
        if isinstance(f.get("ctx"), dict):
            ok = check_fields(f["ctx"], CTX_FIELDS, CTX_OPTIONAL_FIELDS, "fork.ctx", strict, errs, notes) and ok
        if ok:
            errs.extend(_check_fork_logic(f, mode))
            ok = not errs
        add(line, errs)
        add(line, notes, run.unknown)
        if ok:
            good.append((line, f))
            W.extend((line, m) for m in _fork_warnings(f))

    if len(good) == len(run.forks) and good:
        _check_sequence(run, good, mode)
        for i, (line, f) in enumerate(good):
            if is_idle(f) and not (i > 0 and is_idle(good[i - 1][1])) and not (i + 1 < len(good) and is_idle(good[i + 1][1])):
                W.append((line, "fork.idle is set on one fork alone; the game flags two unanswered forks in a row"))

    if run.end is not None:
        line, e = run.end
        errs, notes = [], []
        ok = check_fields(e, END_FIELDS, END_OPTIONAL_FIELDS, "end", strict, errs, notes)
        if isinstance(e.get("fit"), dict):
            ok = check_fields(e["fit"], FIT_FIELDS, (), "end.fit", strict, errs, notes) and ok
        if isinstance(e.get("shadow"), dict):
            if check_fields(e["shadow"], END_SHADOW_FIELDS, END_SHADOW_OPTIONAL_FIELDS, "end.shadow", strict, errs, notes):
                errs.extend(_check_guide(e["shadow"], "end.shadow"))
            ok = ok and not errs
        if ok:
            has_shadow = isinstance(h.get("shadow"), dict)
            if isinstance(e.get("shadow"), dict) != has_shadow and "shadow" in e and "shadow" in h:
                W.append((line, "end.shadow and run.shadow disagree about whether a shadow walked this run"))
            for key in ("sh", "shrt"):
                if not has_shadow and any(isinstance(f.get("ctx"), dict) and f["ctx"].get(key) is not None for _, f in run.forks):
                    W.append((line, "fork.ctx.%s is set but run.shadow is null or absent" % key))
            if has_shadow and isinstance(e.get("shadow"), dict):
                W.extend((line, m) for m in _shadow_warnings(h["shadow"], e["shadow"], e, mode))
            if e["right"] > e["forks"]:
                errs.append("end.right (%d) is more than end.forks (%d)" % (e["right"], e["forks"]))
            if e.get("aborted") and e["completed"]:
                errs.append("end.aborted and end.completed are both true")
            if e["fit"] is not None and mode is not None and mode != "walk":
                errs.append("end.fit is set but only the Long Walk is fitted")
            if line < max([run.line] + [ln for ln, _ in run.forks]):
                errs.append("end line comes before one of the run's other lines")
        if ok and not errs and len(good) == len(run.forks) and good:
            _check_totals(run, good, e, mode, errs)
        add(line, errs)
        add(line, notes, run.unknown)

    run.checked = True
    E.sort(key=lambda p: p[0])
    W.sort(key=lambda p: p[0])
    return not E


def _check_fork_logic(f, mode):
    errs = []
    stage, out, choice, rt = f["stage"], f["outcome"], f["choice"], f["rt"]
    if mode is not None and stage not in STAGES_BY_MODE[mode]:
        errs.append("fork.stage %s does not belong to mode %s" % (stage, mode))
    if out in ("right", "wrong"):
        if choice == 0 or rt is None:
            errs.append("fork.outcome is %s but choice is %s and rt is %s" % (out, choice, _show(rt)))
        elif (choice == f["dir"]) != (out == "right"):
            errs.append("fork.outcome is %s but choice %d and dir %d say otherwise" % (out, choice, f["dir"]))
        if f["clock"] is None:
            errs.append("fork.clock is null on an answered fork")
        if out == "right" and f["ctx"]["pts"] < 1:
            errs.append("fork.ctx.pts is %d on a right turn" % f["ctx"]["pts"])
        if out == "wrong" and f["ctx"]["pts"] != 0:
            errs.append("fork.ctx.pts is %d on a wrong turn, expected 0" % f["ctx"]["pts"])
    else:
        if choice != 0 or rt is not None:
            errs.append("fork.outcome is %s but choice is %s and rt is %s (expected 0 and null)" % (out, choice, _show(rt)))
        if f["clock"] is not None:
            errs.append("fork.clock is set on a fork with no answer")
        if out == "timeout" and stage not in TIME_LIMIT:
            errs.append("fork.outcome timeout cannot happen in stage %s" % stage)
        if out == "caught" and stage not in ("chase", "deep"):
            errs.append("fork.outcome caught cannot happen in stage %s" % stage)
        if out == "timeout" and f["ctx"]["pts"] != 0:
            errs.append("fork.ctx.pts is %d on a timeout, expected 0" % f["ctx"]["pts"])
        if out == "caught" and f["ctx"]["pts"] > 0:
            errs.append("fork.ctx.pts is %d on a caught fork" % f["ctx"]["pts"])
    if is_idle(f) and out in ("right", "wrong"):
        errs.append("fork.idle is true on an answered fork; only a timeout or a caught fork can be idle")
    if stage in TIME_LIMIT and f["avail"] != TIME_LIMIT[stage]:
        errs.append("fork.avail is %s in stage %s, expected %d" % (f["avail"], stage, TIME_LIMIT[stage]))
    if f["retry"] and stage == "deep":
        errs.append("fork.retry is true in the deep wood, which never asks a fork again")
    return errs


def _fork_warnings(f):
    out = []
    stage = f["stage"]
    if not any(abs(f["c"] - c) < 1e-9 for c in STAGE_COHS[stage]):
        out.append("fork.c %s is not one of the strengths stage %s uses" % (f["c"], stage))
    if stage == "chase" and abs(f["avail"] - f["ctx"]["gapOn"] / CHASE_RATE) > 0.004:
        out.append("fork.avail %s does not match gapOn / 0.34 = %.3f" % (f["avail"], f["ctx"]["gapOn"] / CHASE_RATE))
    if f["rt"] is not None and f["rt"] > f["avail"] + 0.25:
        out.append("fork.rt %s is longer than the time available (%s)" % (f["rt"], f["avail"]))
    if f["rt"] is not None and abs(f["rt"] - STEP_S * len(f["ev"])) > 0.15:
        out.append("fork.rt %s and %d evidence steps disagree by more than 150 ms (slow frames; fmax %d ms)"
                   % (f["rt"], len(f["ev"]), f["fmax"]))
    return out


def _check_sequence(run, good, mode):
    """Fork numbering and stage order (errors); score, streak and time order (warnings)."""
    E, W = run.errors, run.warnings
    answered, order, prev = 0, -1, None
    stages = walk_stage_order(run.header)
    idle_first = None            # first fork of the current unbroken row of idle forks
    for line, f in good:
        if counts_as_answered(f):
            answered += 1
        if f["n"] != answered:
            E.append((line, "fork.n is %d, expected %d (n counts answered forks; a timeout "
                            "or a caught fork repeats the count before it)" % (f["n"], answered)))
        if f["run"] != run.id:
            E.append((line, "fork.run does not match the run id"))
        if mode == "walk":
            pos = stages.index(f["stage"]) if f["stage"] in stages else order
            if pos < order:
                E.append((line, "fork.stage %s comes after stage %s, but run.order is %s (the stages go %s)"
                          % (f["stage"], stages[order], json.dumps(run.header.get("order")),
                             ", ".join(stages))))
            order = max(order, pos)
        if prev is not None:
            pl, p = prev
            if f["t0"] + 1e-9 < p["t0"]:
                W.append((line, "fork.t0 %s is earlier than the fork before it (%s)" % (f["t0"], p["t0"])))
            # After forks flagged idle the game gives back what they cost: the score and
            # the streak return to what they were when the first of them appeared.
            back = idle_first if is_idle(p) else None
            if f["ctx"]["score0"] != score_after(p) and not (back and f["ctx"]["score0"] == back["ctx"]["score0"]):
                W.append((line, "fork.ctx.score0 is %d but the fork before it leaves %d"
                          % (f["ctx"]["score0"], score_after(p))))
            want = p["ctx"]["streak0"] + 1 if p["outcome"] == "right" else 0
            if f["ctx"]["streak0"] != want and not (back and f["ctx"]["streak0"] == back["ctx"]["streak0"]):
                W.append((line, "fork.ctx.streak0 is %d but the fork before it leaves %d" % (f["ctx"]["streak0"], want)))
        if not is_idle(f):
            idle_first = None
        elif idle_first is None:
            idle_first = f
        prev = (line, f)


def score_after(f):
    """Score once this fork is scored. ctx.pts leaves out one thing: in the calm stage a
    wrong turn on the last flame costs 15 lights (never below zero) and pts stays 0."""
    s = f["ctx"]["score0"] + f["ctx"]["pts"]
    if f["stage"] == "calm" and f["outcome"] == "wrong" and f["ctx"]["flames0"] == 1:
        s = max(0, s - 15)
    return max(0, s)


def _check_totals(run, good, e, mode, errs):
    answered = sum(1 for _, f in good if counts_as_answered(f))
    right = sum(1 for _, f in good if f["outcome"] == "right")
    if e["forks"] != answered:
        errs.append("end.forks is %d but the run has %d answered fork lines" % (e["forks"], answered))
    if e["right"] != right:
        errs.append("end.right is %d but the run has %d right turns" % (e["right"], right))
    first_time = {}
    for _, f in good:
        if not f["retry"]:
            first_time[f["stage"]] = first_time.get(f["stage"], 0) + 1
    if e["completed"] and mode == "walk":
        for stage, want in WALK_FORKS.items():
            if first_time.get(stage, 0) != want:
                errs.append("end.completed is true but stage %s has %d first-time forks, expected %d"
                            % (stage, first_time.get(stage, 0), want))
        if first_time.get("learn", 0) not in (0, LEARN_FORKS):
            errs.append("end.completed is true but stage learn has %d first-time forks, expected 0 or %d"
                        % (first_time.get("learn", 0), LEARN_FORKS))
    if e["completed"] and mode == "daily" and len(good) != DAILY_FORKS:
        errs.append("end.completed is true but the daily path has %d forks, expected %d" % (len(good), DAILY_FORKS))
    for stage, lines in first_time.items():
        limit = {"calm": 30, "chase": 30, "learn": LEARN_FORKS, "daily": DAILY_FORKS}.get(stage)
        if limit is not None and lines > limit:
            errs.append("stage %s has %d first-time forks, more than its %d" % (stage, lines, limit))
    if e["completed"] and mode == "deep":
        run.warnings.append((run.end[0], "end.completed is true for the deep wood, which the game never writes"))
    last = good[-1][1]
    back = None
    if is_idle(last):                                # the cost of trailing idle forks was given back
        i = len(good) - 1
        while i > 0 and is_idle(good[i - 1][1]):
            i -= 1
        back = good[i][1]["ctx"]["score0"]
    if e["score"] != score_after(last) and e["score"] != back:
        run.warnings.append((run.end[0], "end.score is %d but the last fork leaves %d" % (e["score"], score_after(last))))


def clean_run(run):
    """The run with every field outside the schema removed, in schema order.
    Returns (header, forks, end, number of fields removed). Call on valid runs only."""
    dropped = 0
    h, d = clean_fields(run.header, HEADER_FIELDS, HEADER_OPTIONAL_FIELDS + HEADER_KIT_FIELDS)
    dropped += d
    if isinstance(h.get("shadow"), dict):
        h["shadow"], d = clean_fields(h["shadow"], HEADER_SHADOW_FIELDS, SHADOW_OPTIONAL_FIELDS)
        dropped += d
    if "synthetic" in h:
        syn, d = clean_fields(h["synthetic"], SYNTHETIC_FIELDS)
        syn["params"], d2 = clean_fields(syn["params"], SYNTHETIC_PARAM_FIELDS, SYNTHETIC_PARAM_OPTIONAL_FIELDS)
        h["synthetic"] = syn
        dropped += d + d2
    forks = []
    for _, f in run.forks:
        g, d = clean_fields(f, FORK_FIELDS, FORK_OPTIONAL_FIELDS)
        g["ctx"], d2 = clean_fields(f["ctx"], CTX_FIELDS, CTX_OPTIONAL_FIELDS)
        g["soon"] = [[p[0], p[1]] for p in f["soon"]]
        g["ev"] = list(f["ev"])
        forks.append(g)
        dropped += d + d2
    e, d = clean_fields(run.end[1], END_FIELDS, END_OPTIONAL_FIELDS)
    dropped += d
    if e["fit"] is not None:
        e["fit"], d = clean_fields(e["fit"], FIT_FIELDS)
        dropped += d
    if isinstance(e.get("shadow"), dict):
        e["shadow"], d = clean_fields(e["shadow"], END_SHADOW_FIELDS, END_SHADOW_OPTIONAL_FIELDS)
        dropped += d
    return h, forks, e, dropped


def dump(obj):
    """One record as the game writes it: compact JSON, no spaces."""
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=True)


def run_lines(header, forks, end):
    return [dump(header)] + [dump(f) for f in forks] + [dump(end)]


def read_source(path):
    """Text of a file, or of standard input for "-"."""
    if path == "-":
        return sys.stdin.read()
    with open(path, encoding="utf-8") as fh:
        return fh.read()


def load(paths, strict=False):
    """Read and check files. Returns [(path, runs, leftovers)]."""
    out = []
    for p in paths:
        runs, leftovers = parse(read_source(p), p)
        for r in runs:
            check_run(r, strict)
        out.append((p, runs, leftovers))
    return out


# ------------------------------------------------------------------ report

def report(path, runs, leftovers, show_warnings=False, quiet=False, out=sys.stdout):
    """Print the result for one input. Returns True when it is clean."""
    bad = [r for r in runs if not r.valid]
    n_warn = sum(len(r.warnings) for r in runs)
    n_unknown = sum(len(r.unknown) for r in runs)
    seen, repeats = set(), 0
    for r in runs:
        repeats += r.id in seen
        seen.add(r.id)
    label = "standard input" if path == "-" else path
    print("%s: %d runs, %d valid, %d invalid, %d fork lines, %d leftover lines, %d warnings"
          % (label, len(runs), len(runs) - len(bad), len(bad), sum(len(r.forks) for r in runs),
             len(leftovers), n_warn), file=out)
    if not quiet:
        for r in runs:
            if r.valid and not (show_warnings and (r.warnings or r.unknown)):
                continue
            print("  run %s (line %d): %s" % (r.id or "with no usable id", r.line,
                                              "valid" if r.valid else "INVALID"), file=out)
            for line, msg in r.errors:
                print("    line %d: %s" % (line, msg), file=out)
            if show_warnings:
                for line, msg in r.warnings + r.unknown:
                    print("    line %d: warning: %s" % (line, msg), file=out)
        for line, msg in leftovers:
            print("  line %d: %s" % (line, msg), file=out)
    if repeats:
        print("  note: %d run id%s appear more than once in this input (merge.py removes exact copies)"
              % (repeats, "" if repeats == 1 else "s"), file=out)
    n_idle = sum(1 for r in runs if r.valid for _, f in r.forks if is_idle(f))
    n_excl = sum(1 for r in runs if is_excluded(r))
    if n_idle:
        print("  note: %d fork line%s flagged idle (the player was away); every analysis must skip them, and the scripts here do"
              % (n_idle, " is" if n_idle == 1 else "s are"), file=out)
    if n_excl:
        print("  note: %d run%s marked excluded and counted as invalid; the game does not export such runs"
              % (n_excl, " is" if n_excl == 1 else "s are"), file=out)
    if n_unknown and not show_warnings:
        print("  note: %d field%s outside the schema (ignored; --strict rejects them, merge.py strips them)"
              % (n_unknown, "" if n_unknown == 1 else "s"), file=out)
    if not runs and not leftovers:
        print("  no run records found", file=out)
    return not bad and not leftovers and bool(runs)


# ------------------------------------------------------------------ self-test

def example_run(**over):
    """A small valid run built by hand, shaped like a real export of a walk left early."""
    rid = "k3x9q2m7ab"
    header = {"type": "run", "schema": 2, "id": rid, "version": "2.3", "day": "2026-12-11", "hour": 16,
              "nth": 7, "mode": "walk", "seed": 123456789, "practice": False, "order": "calm-first", "pay": "streak",
              "W": 320, "H": 200, "S": 3,
              "dpr": 2, "hz": 60, "R": 52, "ndots": 72, "st": 2.34, "stepMs": 50, "respawn": 0.04,
              "gen": "dots/1", "device": "desktop", "touch": False, "reduced": False, "sound": True,
              "shadow": {"who": "you", "form": "CAT", "guide": None, "k": 11.2, "A1": 0.94, "A2": 0.61, "tR": 0.36}}
    def fork(n, stage, c, d, outcome, choice, rt, t0, avail, ev, streak0, score0, pts, sh=0, shrt=None, **kw):
        f = {"type": "fork", "run": rid, "n": n, "stage": stage, "c": c, "dir": d, "retry": False,
             "sseed": 3871229041 + n, "t0": t0, "pre": 0.612, "avail": avail, "outcome": outcome,
             "choice": choice, "rt": rt, "early": 0, "soon": [], "restarts": 0, "ev": ev,
             "frames": 44, "fmax": 18,
             "ctx": {"streak0": streak0, "flames0": 3, "gapOn": 0.75, "score0": score0, "pts": pts,
                     "sh": sh, "shrt": shrt},
             "input": "key", "clock": "event" if choice else None}
        f.update(kw)
        return f
    forks = [
        fork(1, "calm", 0.4, 1, "right", 1, 0.512, 1.204, 6, [410, 322, 398, 455, 290, 371, 402, 366, 349, 420], 0, 0, 10, shrt=0.471),
        fork(1, "calm", 0.05, -1, "timeout", 0, None, 3.9, 6, [-61, 12, -140, 88], 1, 10, 0),
        fork(2, "calm", 0.1, -1, "wrong", 1, 0.731, 11.52, 6, [102, -15, 160, 44, 71, 130, 96, -12, 150, 88, 40, 119, 77, 3], 0, 10, 0, sh=10),
    ]
    end = {"type": "end", "run": rid, "score": 10, "forks": 2, "right": 1, "completed": False,
           "aborted": True, "fit": None, "beast": None}
    header.update(over)
    return header, forks, end


def _text(header, forks, end):
    return "\n".join(run_lines(header, forks, end)) + "\n"


def _selftest():
    passed = failed = 0

    def check(name, cond):
        nonlocal passed, failed
        passed += bool(cond)
        failed += not cond
        print("  %-74s %s" % (name, "ok" if cond else "FAIL"))

    def run_of(header, forks, end, strict=False):
        runs, left = parse(_text(header, forks, end))
        for r in runs:
            check_run(r, strict)
        return runs, left

    def errs_of(mut, strict=False):
        h, f, e = example_run()
        mut(h, f, e)
        runs, left = run_of(h, f, e, strict)
        return [m for r in runs for _, m in r.errors] + [m for _, m in left]

    def warns_of(mut, strict=False):
        """(is the changed example still valid, its warnings)"""
        h, f, e = example_run()
        mut(h, f, e)
        r = run_of(h, f, e, strict)[0][0]
        return r.valid, [m for _, m in r.warnings]

    h, f, e = example_run()
    runs, left = run_of(h, f, e)
    check("hand-built run is valid", len(runs) == 1 and runs[0].valid and not left)
    check("hand-built run has no warnings", not runs[0].warnings)
    check("strict mode accepts it too", run_of(h, f, e, True)[0][0].valid)
    check("clean_run returns it unchanged", run_lines(*clean_run(runs[0])[:3]) == run_lines(h, f, e))

    def drop(obj, key):
        del obj[key]
    check("missing header field is an error", any("run.hz is missing" in m for m in errs_of(lambda h, f, e: drop(h, "hz"))))
    check("hz may be null", not errs_of(lambda h, f, e: h.update(hz=None)))
    check("wrong type is an error (hour as text)", any("run.hour" in m for m in errs_of(lambda h, f, e: h.update(hour="16"))))
    check("true is not accepted as a number", any("run.S" in m for m in errs_of(lambda h, f, e: h.update(S=True))))
    check("out of range is an error (hour 24)", any("run.hour" in m for m in errs_of(lambda h, f, e: h.update(hour=24))))
    check("impossible day is an error", any("run.day" in m for m in errs_of(lambda h, f, e: h.update(day="2026-02-30"))))
    check("schema 1 is rejected", any("run.schema" in m for m in errs_of(lambda h, f, e: h.update(schema=1))))
    check("free text in a string field is rejected", any("run.device" in m for m in errs_of(lambda h, f, e: h.update(device="Sam's laptop"))))
    check("missing fork field is an error", any("fork.sseed is missing" in m for m in errs_of(lambda h, f, e: drop(f[0], "sseed"))))
    check("missing ctx field is an error", any("fork.ctx.gapOn is missing" in m for m in errs_of(lambda h, f, e: drop(f[0]["ctx"], "gapOn"))))
    check("rt under 150 ms is an error", any("fork.rt" in m for m in errs_of(lambda h, f, e: f[0].update(rt=0.09))))
    check("ev outside -1000..1000 is an error", any("fork.ev" in m for m in errs_of(lambda h, f, e: f[0].update(ev=[1200]))))
    check("right turn with the wrong choice is an error", any("say otherwise" in m for m in errs_of(lambda h, f, e: f[0].update(choice=-1))))
    check("timeout with a reaction time is an error", any("expected 0 and null" in m for m in errs_of(lambda h, f, e: f[1].update(rt=3))))
    check("caught in the calm stage is an error", any("caught cannot happen" in m for m in errs_of(lambda h, f, e: f[1].update(outcome="caught"))))
    check("calm fork with avail 3 is an error", any("fork.avail" in m for m in errs_of(lambda h, f, e: f[0].update(avail=3))))
    check("stage from another mode is an error", any("does not belong" in m for m in errs_of(lambda h, f, e: f[0].update(stage="daily", avail=3))))
    check("fork numbering is checked", any("fork.n is 3" in m for m in errs_of(lambda h, f, e: f[2].update(n=3))))
    check("end.forks must match the fork lines", any("end.forks is 5" in m for m in errs_of(lambda h, f, e: e.update(forks=5))))
    check("end.right must match the fork lines", any("end.right is 2" in m for m in errs_of(lambda h, f, e: e.update(right=2))))
    check("completed walk needs 30 calm and 30 chase forks", any("first-time forks" in m for m in errs_of(lambda h, f, e: (e.update(completed=True), drop(e, "aborted")))))
    check("missing end line is an error", any("no end line" in m for m in [m for r in parse("\n".join(run_lines(h, f, e)[:-1]))[0] if not check_run(r) for _, m in r.errors]))
    check("run with no forks is an error", any("no fork lines" in m for m in errs_of(lambda h, f, e: (f.clear(), e.update(forks=0, right=0, score=0)))))
    check("unknown field passes by default", not errs_of(lambda h, f, e: h.update(note="x")))
    check("unknown field fails with --strict", any("run.note is not a schema field" in m for m in errs_of(lambda h, f, e: h.update(note="x"), True)))
    check("unknown ctx field fails with --strict", any("fork.ctx.mult" in m for m in errs_of(lambda h, f, e: f[0]["ctx"].update(mult=2), True)))
    marker = {"is_synthetic": True, "generator": "dataset/simulate.py", "release": "synthetic-v1", "seed": 1,
              "player": "p001", "model": "ddm4", "params": {"k": 10, "A1": 0.9, "A2": 0.6, "tR": 0.35}}
    check("synthetic marker is accepted, also with --strict", not errs_of(lambda h, f, e: h.update(synthetic=dict(marker)), True))
    check("synthetic marker with extra text is rejected", any("run.synthetic" in m for m in errs_of(lambda h, f, e: h.update(synthetic=dict(marker, author="x")))))
    check("contributor code is accepted with --strict", not errs_of(lambda h, f, e: h.update(contrib="c4k9x2p"), True))
    check("malformed contributor code is rejected", any("run.contrib" in m for m in errs_of(lambda h, f, e: h.update(contrib="sam"))))

    # Fields added in game versions 2.1 to 2.3 (optional: older exports lack them).
    def as_v22(h, f, e):
        h.update(version="2.2")
        drop(h, "order")
        drop(h, "pay")
    def as_v21(h, f, e):
        as_v22(h, f, e)
        h.update(version="2.1")
        drop(h["shadow"], "form")
        drop(h["shadow"], "guide")
        for x in f:
            drop(x["ctx"], "shrt")
    def as_v20(h, f, e):
        as_v22(h, f, e)
        h.update(version="2.0")
        drop(h, "shadow")
        for x in f:
            drop(x["ctx"], "sh")
            drop(x["ctx"], "shrt")
    check("a version 2.2 export without order and pay passes --strict with no warning", warns_of(as_v22, True) == (True, []))
    check("a version 2.1 export without form, guide and ctx.shrt passes --strict", not errs_of(as_v21, True))
    check("a version 2.0 export without shadow and ctx.sh passes --strict", not errs_of(as_v20, True))
    check("run.shadow may be null", not errs_of(lambda h, f, e: h.update(shadow=None), True))
    check("run.shadow.who must be you, maker or guide", any("run.shadow.who" in m for m in errs_of(lambda h, f, e: h["shadow"].update(who="sam"))))
    check("run.shadow needs its four numbers", any("run.shadow.tR is missing" in m for m in errs_of(lambda h, f, e: drop(h["shadow"], "tR"))))
    check("fork.ctx.sh must be a whole number or null", any("fork.ctx.sh" in m for m in errs_of(lambda h, f, e: f[0]["ctx"].update(sh=-3))))
    def guide(g="HERON", form="HERON"):
        return lambda h, f, e: h.update(shadow=dict(h["shadow"], who="guide", form=form, guide=g))
    check("a guide shadow with its creature passes --strict", not errs_of(guide(), True))
    check("a guide shadow must name its guide", any("run.shadow.guide is missing or null" in m for m in errs_of(guide(None))))
    check("a legend cannot be a guide", any("run.shadow.guide" in m for m in errs_of(guide("DRAGON"))))
    check("a legend can be a form", not errs_of(lambda h, f, e: h["shadow"].update(form="PHOENIX"), True))
    check("run.shadow.form must be a creature", any("run.shadow.form" in m for m in errs_of(lambda h, f, e: h["shadow"].update(form="GHOST"))))
    check("an unknown field inside run.shadow fails --strict", errs_of(lambda h, f, e: h["shadow"].update(name="x"), True)
          and not errs_of(lambda h, f, e: h["shadow"].update(name="x")))
    check("fork.ctx.shrt must be seconds or null", any("fork.ctx.shrt" in m for m in errs_of(lambda h, f, e: f[0]["ctx"].update(shrt=-0.2)))
          and any("fork.ctx.shrt" in m for m in errs_of(lambda h, f, e: f[0]["ctx"].update(shrt="soon"))))
    ok, warns = warns_of(lambda h, f, e: h.update(shadow=None))
    check("ctx.shrt without a shadow is a warning", ok and any("fork.ctx.shrt is set" in m for m in warns))
    done = {"legend": "DRAGON", "shadow": {"who": "you", "score": 1510, "beat": True, "fell": None}}
    def walked(shadow, beast="HERON"):
        def change(h, f, e):
            h["shadow"].update(who=shadow["who"], form=shadow["form"], guide=shadow["guide"])
            drop(e, "aborted")
            e.update(legend=None, beast=beast, shadow=shadow)
        return change
    g22 = {"who": "guide", "form": "HERON", "guide": "HERON", "matched": True, "score": 1320, "beat": False, "fell": None}
    check("a 2.2 end.shadow for a guide passes --strict with no warning", warns_of(walked(g22), True) == (True, []))
    ok, warns = warns_of(walked(dict(g22, matched=False)))
    check("end.shadow.matched that contradicts end.beast is a warning", ok and any("end.shadow.matched" in m for m in warns))
    ok, warns = warns_of(walked(dict(g22, matched=None), beast=None))
    check("end.shadow.matched is null when the walk was not read", ok and not warns)
    check("end.shadow.matched must be true, false or null", any("end.shadow.matched" in m for m in errs_of(walked(dict(g22, matched="yes")))))
    def other_end(h, f, e):
        walked(g22)(h, f, e)
        e["shadow"] = dict(g22, who="you", guide=None, matched=None)
    ok, warns = warns_of(other_end)
    check("end.shadow.who that differs from run.shadow.who is a warning", ok and any("end.shadow.who" in m for m in warns))
    check("end.legend and end.shadow are accepted with --strict", not errs_of(lambda h, f, e: e.update(done), True))
    check("end.legend must be a known legend", any("end.legend" in m for m in errs_of(lambda h, f, e: e.update(legend="UNICORN"))))
    check("end.shadow.beat must be true or false", any("end.shadow.beat" in m for m in errs_of(lambda h, f, e: e.update(shadow=dict(done["shadow"], beat="yes")))))
    check("a legend is not accepted as end.beast", any("end.beast" in m for m in errs_of(lambda h, f, e: e.update(beast="DRAGON"))))

    # Version 2.3: order, pay, idle forks, excluded runs.
    check("run.order must be calm-first, chase-first or null", any("run.order" in m for m in errs_of(lambda h, f, e: h.update(order="hollow-first")))
          and not errs_of(lambda h, f, e: h.update(order=None, pay=None), True))
    check("run.pay must be streak, flat or null", any("run.pay" in m for m in errs_of(lambda h, f, e: h.update(pay="double"))))
    check("flat pay and chase-first are accepted with --strict", not errs_of(lambda h, f, e: h.update(pay="flat"), True))
    def deep(h, f, e):
        h.update(mode="deep")
        del f[1]
        for x in f:
            x.update(stage="deep")
    ok, warns = warns_of(deep)
    check("order and pay set outside the Long Walk are a warning", ok and any("run.order is set outside" in m for m in warns)
          and any("run.pay is set outside" in m for m in warns))
    def swap(h, f, e):
        f[0].update(stage="chase", avail=2.206)
    check("chase before calm is an error when run.order is calm-first", any("comes after stage chase" in m for m in errs_of(swap)))
    check("chase before calm is fine when run.order is chase-first",
          not errs_of(lambda h, f, e: (swap(h, f, e), h.update(order="chase-first")), True))
    check("calm before chase is an error when run.order is chase-first",
          any("comes after stage calm" in m for m in errs_of(lambda h, f, e: (h.update(order="chase-first"), f[2].update(stage="chase", avail=2.206)))))
    check("a chase-first walk with no order field (before 2.3) is an error",
          any("comes after stage chase" in m for m in errs_of(lambda h, f, e: (as_v22(h, f, e), swap(h, f, e)))))
    def idle_pair(h, f, e):
        """Forks 2 and 3 go by unanswered while the player is away; fork 4 shows the cost was given back."""
        f[2:] = [dict(f[1], t0=10.4, ctx=dict(f[1]["ctx"], streak0=0), idle=True), dict(f[2], t0=18.1, n=2)]
        f[1]["idle"] = True
        f[3]["ctx"].update(score0=10, streak0=1)
    check("two idle forks in a row pass --strict", not errs_of(idle_pair, True))
    check("after idle forks the score and streak may return to what they were, with no warning", warns_of(idle_pair) == (True, []))
    def idle_bad_restore(h, f, e):
        idle_pair(h, f, e)
        f[3]["ctx"].update(score0=55)
    check("a score after idle forks that matches neither rule is still a warning",
          any("score0" in m for m in warns_of(idle_bad_restore)[1]))
    check("fork.idle on an answered fork is an error", any("fork.idle is true on an answered fork" in m for m in errs_of(lambda h, f, e: f[0].update(idle=True))))
    check("fork.idle must be true or false", any("fork.idle" in m for m in errs_of(lambda h, f, e: f[1].update(idle="yes"))))
    ok, warns = warns_of(lambda h, f, e: f[1].update(idle=True))
    check("one idle fork alone is a warning", ok and any("one fork alone" in m for m in warns))
    def idle_ctx(h, f, e):
        idle_pair(h, f, e)
        f[1]["ctx"]["idle"] = True
    check("idle inside ctx is not a schema field", any("fork.ctx.idle" in m for m in errs_of(idle_ctx, True)))
    hh, ff, ee = example_run()
    idle_pair(hh, ff, ee)
    rr = run_of(hh, ff, ee)[0][0]
    check("is_idle marks exactly the flagged forks", [is_idle(x) for _, x in rr.forks] == [False, True, True, False])
    check("clean_run keeps the idle flag", [x.get("idle") for x in clean_run(rr)[1]] == [None, True, True, None])
    check("a run marked excluded in its header is invalid", any("marked excluded" in m for m in errs_of(lambda h, f, e: h.update(excluded=True)))
          and any("marked excluded" in m for m in errs_of(lambda h, f, e: h.update(excluded=True), True)))
    check("a run marked excluded in its end line is invalid", any("marked excluded" in m for m in errs_of(lambda h, f, e: e.update(excluded=True))))
    check("excluded false is harmless", not errs_of(lambda h, f, e: h.update(excluded=False), True))
    slope = dict(marker, model="ddm5", params=dict(marker["params"], u=0.2))
    check("a synthetic marker may carry the slope u", not errs_of(lambda h, f, e: h.update(synthetic=slope), True)
          and any("run.synthetic.params.u" in m for m in errs_of(lambda h, f, e: h.update(synthetic=dict(slope, params=dict(slope["params"], u=3))))))
    import io
    buf = io.StringIO()
    report("x", [rr], [], out=buf)
    check("the report says how many forks are flagged idle", "2 fork lines are flagged idle" in buf.getvalue())

    h, f, e = example_run()
    text = _text(h, f, e)
    lines = text.splitlines()
    runs, left = parse("\n".join(lines[:2] + ["{broken"] + lines[2:]))
    check_run(runs[0])
    check("bad JSON inside a run is reported with its line number", (3, True) in [(ln, "not JSON" in m) for ln, m in runs[0].errors])
    runs, left = parse(lines[1] + "\n" + text)
    check("fork line with no header is a leftover line", len(left) == 1 and left[0][0] == 1 and len(runs) == 1)
    runs, left = parse(text.replace("0.04", "NaN", 1))
    check("NaN is not accepted as JSON", not runs and left)
    runs, left = parse("﻿" + text.replace("\n", "\r\n") + "\r\n\r\n")
    check("byte order mark, CRLF and blank lines are tolerated", len(runs) == 1 and check_run(runs[0]) and not left)

    f2 = [dict(x, ctx=dict(x["ctx"])) for x in f]
    f2[2]["ctx"]["score0"] = 99
    runs, _ = run_of(h, f2, e)
    check("score arithmetic that does not add up is a warning, not an error",
          runs[0].valid and any("score0" in m for _, m in runs[0].warnings))

    here = os.path.dirname(os.path.abspath(__file__))
    doc = os.path.join(here, "SCHEMA.md")
    if os.path.exists(doc):
        blocks = re.findall(r"```json\n(.*?)```", open(doc, encoding="utf-8").read(), re.S)
        text = "\n".join(b.strip() for b in blocks)
        runs, left = parse(text)
        for r in runs:
            check_run(r, True)
        check("every example line in SCHEMA.md passes --strict (%d runs)" % len(runs),
              runs and all(r.valid for r in runs) and not left)
    else:
        print("  SCHEMA.md not found next to this file; skipped the example check")

    print("validate.py self-test: %d passed, %d failed" % (passed, failed))
    return 1 if failed else 0


def main(argv=None):
    ap = argparse.ArgumentParser(description="Check Driftlight run records (JSON Lines, schema 2).")
    ap.add_argument("paths", nargs="*", help="exported .jsonl files, or - for standard input")
    ap.add_argument("--strict", action="store_true", help="also reject fields that are not in the schema")
    ap.add_argument("--warnings", action="store_true", help="also print consistency warnings and unknown fields")
    ap.add_argument("--quiet", action="store_true", help="print one summary line per input")
    ap.add_argument("--selftest", action="store_true", help="run the built-in checks and exit")
    a = ap.parse_args(argv)
    if a.selftest:
        return _selftest()
    if not a.paths:
        ap.error("give at least one file, or - for standard input")
    all_ok = True
    for p in a.paths:
        try:
            runs, leftovers = parse(read_source(p), p)
        except (OSError, UnicodeDecodeError) as err:
            print("%s: cannot read (%s)" % (p, err), file=sys.stderr)
            return 2
        for r in runs:
            check_run(r, a.strict)
        all_ok = report(p, runs, leftovers, a.warnings, a.quiet) and all_ok
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
