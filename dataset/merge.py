#!/usr/bin/env python3
"""Pool exported Driftlight run records into one clean file.

What it does, in order:
  1. Reads each input file and checks every run with validate.py.
  2. Drops invalid runs and lines that belong to no run. A run marked "excluded" (one
     the player left out) is dropped and counted apart. The game does not export such
     runs, so this only matters for files made some other way.
  3. Strips every field that is not in the schema (dataset/SCHEMA.md).
  4. Removes exact duplicates: runs with the same run id and the same content.
     When two runs share an id but differ, the first is kept and the rest are dropped.
  5. Gives each input file a contributor code, written into every run header as
     "contrib". The code is "c" plus six characters from the operating system's random
     source. It is not computed from the file's name, path, contents or position.
  6. Writes the pooled .jsonl and a manifest.json with counts.

Nothing else is changed. No value is rounded, shifted or coarsened. Forks flagged
"idle" (game version 2.3: the player was away) stay in the pooled file with their
flag, because the run's fork counts depend on them; the manifest counts them, and
fit.py and the other analyses skip them.

What never reaches the output: file names, paths, the order the files were given in
(runs are written sorted by the random contributor code), and anything stored in a
field the schema does not have. Every string field in the schema is a fixed word list
or a fixed pattern, and the validator enforces that, so a name cannot ride along in a
schema field either. The console report numbers the inputs and does not name them.

Three cases where "one file, one code" is refined, so that a code keeps meaning one
contributor:
  * Two files that contain the same run (same id, same content) come from the same
    browser, so they share one code.
  * A file that was already pooled keeps its grouping: each old contributor code in it
    gets one new random code. The old code is not reused.
  * Synthetic runs are grouped by their simulated player.

Usage:
    python3 merge.py export1.jsonl export2.jsonl --out pooled/pooled.jsonl
    python3 merge.py exports/*.jsonl --out pooled/pooled.jsonl --manifest pooled/manifest.json
    python3 merge.py --selftest

Standard library only. Python 3.9 or later. Writes two local files; no network.
"""
from __future__ import annotations

import argparse
import json
import os
import secrets
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate  # noqa: E402

KIT = "driftlight-dataset-kit/2"           # /2: the manifest gained order, pay, idle and excluded counts
CODE_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"


def new_code(taken):
    while True:
        code = "c" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        if code not in taken:
            taken.add(code)
            return code


def _find(parent, x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]
        x = parent[x]
    return x


def merge(texts, strict=False):
    """texts: one string per input file. Returns (output lines, manifest, per-input report).
    Takes file contents only, so no file name can reach the output."""
    kept = []                 # [group key, header, forks, end, order]
    seen_exact = {}           # (id, canonical content) -> group key of the first copy
    seen_id = set()
    parent = {}               # union-find over group keys
    report = []
    dropped = {"invalid_runs": 0, "excluded_runs": 0, "duplicate_runs": 0, "id_conflicts": 0, "leftover_lines": 0}
    stripped = 0
    for fi, text in enumerate(texts):
        runs, leftovers = validate.parse(text, "input %d" % (fi + 1))
        rep = {"runs": len(runs), "kept": 0, "invalid": 0, "excluded": 0, "duplicate": 0, "id_conflict": 0,
               "leftover_lines": len(leftovers)}
        dropped["leftover_lines"] += len(leftovers)
        for r in runs:
            if not validate.check_run(r, strict):
                if validate.is_excluded(r):
                    rep["excluded"] += 1
                else:
                    rep["invalid"] += 1
                continue
            h, forks, e, n_stripped = validate.clean_run(r)
            old = h.pop("contrib", None)
            syn = h["synthetic"]["player"] if "synthetic" in h else None
            group = (fi, old, syn)
            parent.setdefault(group, group)
            canon = json.dumps([h, forks, e], sort_keys=True, separators=(",", ":"))
            first = seen_exact.get((h["id"], canon))
            if first is not None:
                rep["duplicate"] += 1
                parent[_find(parent, group)] = _find(parent, first)     # same run, same browser
                continue
            if h["id"] in seen_id:
                rep["id_conflict"] += 1
                continue
            seen_exact[(h["id"], canon)] = group
            seen_id.add(h["id"])
            stripped += n_stripped
            kept.append([group, h, forks, e, len(kept)])
            rep["kept"] += 1
        dropped["invalid_runs"] += rep["invalid"]
        dropped["excluded_runs"] += rep["excluded"]
        dropped["duplicate_runs"] += rep["duplicate"]
        dropped["id_conflicts"] += rep["id_conflict"]
        report.append(rep)

    codes, taken = {}, set()
    for item in kept:
        root = _find(parent, item[0])
        if root not in codes:
            codes[root] = new_code(taken)
        item[0] = codes[root]
    kept.sort(key=lambda it: (it[0], it[1]["day"], it[1]["nth"], it[4]))

    lines = []
    for code, h, forks, e, _ in kept:
        out_h = {}
        for k, v in h.items():                      # put the code right after the kit-neutral fields
            if k == "synthetic":
                out_h["contrib"] = code
            out_h[k] = v
        out_h.setdefault("contrib", code)
        lines.extend(validate.run_lines(out_h, forks, e))
    return lines, _manifest(kept, texts, dropped, stripped, strict), report


def _manifest(kept, texts, dropped, stripped, strict):
    by_mode = {m: 0 for m in validate.MODES}
    by_stage = {s: 0 for s in validate.STAGES}
    by_order = {o: 0 for o in validate.ORDERS}
    by_pay = {p: 0 for p in validate.PAYS}
    versions, days = {}, []
    answered = n_forks = completed = synthetic = walker = idle = 0
    for _, h, forks, e, _ in kept:
        by_mode[h["mode"]] += 1
        if h.get("order") in by_order:                  # absent before version 2.3; such walks are not counted here
            by_order[h["order"]] += 1
        if h.get("pay") in by_pay:
            by_pay[h["pay"]] += 1
        versions[h["version"]] = versions.get(h["version"], 0) + 1
        days.append(h["day"])
        completed += e["completed"]
        n_forks += len(forks)
        is_syn = "synthetic" in h
        synthetic += is_syn
        walker += (not is_syn) and any(f["input"] == "sim" for f in forks)
        for f in forks:
            by_stage[f["stage"]] += 1
            answered += f["outcome"] in ("right", "wrong")
            idle += validate.is_idle(f)
    return {
        "kit": KIT,
        "schema": validate.SCHEMA,
        "strict": bool(strict),
        "runs": len(kept),
        "runs_by_mode": by_mode,
        "walks_by_order": by_order,
        "walks_by_pay": by_pay,
        "runs_completed": completed,
        "runs_by_game_version": dict(sorted(versions.items())),
        "runs_synthetic": synthetic,
        "runs_from_test_walker": walker,
        "runs_from_players": len(kept) - synthetic - walker,
        "fork_lines": n_forks,
        "fork_lines_by_stage": by_stage,
        "forks_answered": answered,
        "fork_lines_idle": idle,
        "contributors": len({k[0] for k in kept}),
        "input_files": len(texts),
        "day_first": min(days) if days else None,
        "day_last": max(days) if days else None,
        "dropped": dropped,
        "fields_stripped": stripped,
    }


def print_report(report, manifest, out=None):
    out = out or sys.stdout
    for i, r in enumerate(report, 1):
        print("input %d: %d runs, %d kept, %d invalid, %d excluded, %d duplicate, %d id conflict, %d leftover lines"
              % (i, r["runs"], r["kept"], r["invalid"], r["excluded"], r["duplicate"], r["id_conflict"], r["leftover_lines"]), file=out)
    m = manifest
    print("pooled: %d runs (%d walk, %d deep, %d daily), %d fork lines, %d contributors, days %s to %s, %d fields stripped"
          % (m["runs"], m["runs_by_mode"]["walk"], m["runs_by_mode"]["deep"], m["runs_by_mode"]["daily"],
             m["fork_lines"], m["contributors"], m["day_first"], m["day_last"], m["fields_stripped"]), file=out)
    if m["fork_lines_idle"]:
        print("note: %d fork lines are flagged idle (the player was away); they are kept in the file and every analysis must skip them"
              % m["fork_lines_idle"], file=out)
    if m["runs_synthetic"] or m["runs_from_test_walker"]:
        print("note: %d synthetic runs and %d runs from the game's test walker are in the pool; neither is a person"
              % (m["runs_synthetic"], m["runs_from_test_walker"]), file=out)


# ------------------------------------------------------------------ self-test

def _selftest():
    import re
    import tempfile
    import simulate
    passed = failed = 0

    def check(name, cond):
        nonlocal passed, failed
        passed += bool(cond)
        failed += not cond
        print("  %-78s %s" % (name, "ok" if cond else "FAIL"))

    def as_player(text):
        """Make simulated runs look like a real export: no marker, keyboard input."""
        out = []
        for line in text.splitlines():
            rec = json.loads(line)
            rec.pop("synthetic", None)
            if rec["type"] == "fork":
                rec["input"] = "key"
            out.append(validate.dump(rec))
        return "\n".join(out) + "\n"

    a = as_player(simulate.generate(players=1, walks=3, seed=101, with_fit=False))
    b = as_player(simulate.generate(players=1, walks=2, seed=202, with_fit=False, day0="2026-12-14"))
    lines_a = a.splitlines()
    n_first = next(i for i, ln in enumerate(lines_a) if '"type":"end"' in ln) + 1

    # File 1: player A with a name planted in three places the schema does not have.
    recs = [json.loads(ln) for ln in lines_a]
    recs[0]["player_name"] = "Robin Example"
    recs[0]["email"] = "robin@example.org"
    recs[1]["note"] = "robin was here"
    recs[1]["ctx"]["who"] = "Robin"
    file1 = "\n".join(validate.dump(r) for r in recs) + "\n"
    # File 2: a second export from the same browser, overlapping file 1 by one run.
    file2 = "\n".join(lines_a[:n_first]) + "\n"
    # File 3: player B, one run broken, plus a stray line.
    recs_b = [json.loads(ln) for ln in b.splitlines()]
    recs_b[3]["rt"] = 0.01
    file3 = "\n".join(validate.dump(r) for r in recs_b) + "\n" + '{"type":"fork","run":"zzzzzzzzzz"}\n'
    # File 4: free text pushed into a schema field, and a clashing copy of a run id.
    recs4 = [json.loads(ln) for ln in lines_a[:n_first]]
    recs4[0]["device"] = "Robin's phone"
    recs5 = [json.loads(ln) for ln in lines_a[:n_first]]
    recs5[0]["hour"] = (recs5[0]["hour"] + 1) % 24
    file4 = "\n".join(validate.dump(r) for r in recs4 + recs5) + "\n"

    lines, man, rep = merge([file1, file2, file3, file4])
    text = "\n".join(lines) + "\n"
    blob = (text + json.dumps(man)).lower()
    check("three runs kept from input 1, none new from its overlapping second export",
          rep[0]["kept"] == 3 and rep[1]["kept"] == 0 and rep[1]["duplicate"] == 1)
    check("invalid run dropped and stray line counted", rep[2]["invalid"] == 1 and rep[2]["kept"] == 1 and rep[2]["leftover_lines"] == 1)
    check("free text in a schema field makes the run invalid", rep[3]["invalid"] == 1)
    check("same id with different content is dropped as a conflict", rep[3]["id_conflict"] == 1)
    check("planted name, email and note are gone from the output", not any(w in blob for w in ("robin", "example", "@")))
    check("stripped fields are counted", man["fields_stripped"] == 4)
    runs, left = validate.parse(text)
    check("pooled file passes validate.py --strict", all(validate.check_run(r, True) for r in runs) and not left and len(runs) == 4)
    codes = [r.header["contrib"] for r in runs]
    check("contributor codes look like c plus six characters", all(re.match(r"^c[a-z0-9]{6}$", c) for c in codes))
    check("two exports from one browser share a code; the other player has another",
          len(set(codes)) == 2 and man["contributors"] == 2)
    check("manifest counts add up", man["runs"] == 4 and man["runs_by_mode"]["walk"] == 4 and man["input_files"] == 4
          and man["fork_lines"] == sum(len(r.forks) for r in runs) == sum(man["fork_lines_by_stage"].values())
          and man["dropped"] == {"invalid_runs": 2, "excluded_runs": 0, "duplicate_runs": 1, "id_conflicts": 1, "leftover_lines": 1})
    check("manifest date range is by day", man["day_first"] == "2026-12-11" and man["day_last"] == "2026-12-14")
    check("manifest holds only counts, days and fixed words",
          all(isinstance(v, (int, bool, dict)) or v is None or re.match(r"^[\d-]+$|^driftlight-dataset-kit/2$", str(v))
              for v in man.values()))
    check("manifest counts walks by order and by pay (version 2.3)",
          sum(man["walks_by_order"].values()) == 4 and sum(man["walks_by_pay"].values()) == 4
          and set(man["walks_by_order"]) == set(validate.ORDERS) and set(man["walks_by_pay"]) == set(validate.PAYS)
          and man["walks_by_order"] == {o: sum(r.header["order"] == o for r in runs) for o in validate.ORDERS})
    check("runs are written sorted by contributor code", codes == sorted(codes))
    lines2, _, _ = merge([file1, file2, file3, file4])
    codes2 = {json.loads(ln)["contrib"] for ln in lines2 if '"type":"run"' in ln}
    check("codes are random: a second merge of the same files gives different codes", not (codes2 & set(codes)))

    def strip_codes(ls):
        return sorted(validate.dump({k: v for k, v in json.loads(ln).items() if k != "contrib"}) for ln in ls)
    check("apart from the codes, the two merges are identical", strip_codes(lines) == strip_codes(lines2))
    kept_first = next(json.loads(ln) for ln in lines if json.loads(ln).get("id") == json.loads(lines_a[0])["id"])
    orig = json.loads(lines_a[0])
    check("nothing else is changed: a kept header equals the original plus the code",
          {k: v for k, v in kept_first.items() if k != "contrib"} == orig)
    orig_forks = [ln for ln in a.splitlines() + b.splitlines() if '"type":"fork"' in ln]
    check("fork lines are byte-for-byte the originals",
          all(ln in set(orig_forks) for ln in lines if '"type":"fork"' in ln))

    # Pooling a pooled file keeps contributors apart and issues new codes.
    lines3, man3, _ = merge([text])
    codes3 = [json.loads(ln)["contrib"] for ln in lines3 if '"type":"run"' in ln]
    check("re-pooling keeps two contributors and reuses no old code",
          man3["contributors"] == 2 and not (set(codes3) & set(codes)) and man3["runs"] == 4)

    # Version 2.3: a run marked excluded is dropped and counted apart; idle forks are kept with their flag.
    recs_x = [json.loads(ln) for ln in b.splitlines()]
    ends = [i for i, r in enumerate(recs_x) if r["type"] == "end"]
    recs_x[0]["excluded"] = True                                    # the first of player B's two runs
    second = recs_x[ends[0] + 1:]
    def plain(r):
        return r["type"] == "fork" and r["stage"] == "calm" and r["outcome"] in ("right", "wrong") and not r["retry"]
    j = next(i for i in range(len(second) - 1) if plain(second[i]) and plain(second[i + 1]))
    first, nxt = second[j], second[j + 1]
    # Two forks go by unanswered while the player is away; the game then asks both again (retry) and gives the streak back.
    ghosts = [dict(q, outcome="timeout", choice=0, rt=None, clock=None, idle=True, n=first["n"] - 1, t0=first["t0"], ev=[],
                   ctx=dict(q["ctx"], pts=0, score0=first["ctx"]["score0"], streak0=first["ctx"]["streak0"] if q is first else 0))
              for q in (first, nxt)]
    first["retry"] = nxt["retry"] = True
    second[j:j] = ghosts
    file_x = "\n".join(validate.dump(r) for r in recs_x[:ends[0] + 1] + second) + "\n"
    lines_x, man_x, rep_x = merge([file_x])
    kept_x = validate.parse("\n".join(lines_x) + "\n")[0]
    check("a run marked excluded is dropped and counted apart from invalid runs",
          rep_x[0]["excluded"] == 1 and rep_x[0]["invalid"] == 0 and rep_x[0]["kept"] == 1 and man_x["dropped"]["excluded_runs"] == 1
          and '"excluded"' not in "\n".join(lines_x))
    check("idle forks stay in the pooled file with their flag, pass --strict, and are counted in the manifest",
          man_x["fork_lines_idle"] == 2 and sum(validate.is_idle(f) for _, f in kept_x[0].forks) == 2
          and validate.check_run(kept_x[0], True) and not kept_x[0].warnings)

    # Files from before version 2.3 (no order, no pay) pool with newer ones.
    old_recs = [json.loads(ln) for ln in lines_a[:n_first]]
    old_recs[0].update(version="2.2", id="old0000001")
    del old_recs[0]["order"], old_recs[0]["pay"]
    for r in old_recs[1:]:
        r["run"] = "old0000001"
    lines_o, man_o, rep_o = merge(["\n".join(validate.dump(r) for r in old_recs) + "\n", b])
    check("a version 2.2 file pools with a 2.3 file; its walk is not counted under any order or pay",
          rep_o[0]["kept"] == 1 and man_o["runs"] == 3 and man_o["runs_by_game_version"] == {"2.2": 1, "2.3": 2}
          and sum(man_o["walks_by_order"].values()) == 2 and sum(man_o["walks_by_pay"].values()) == 2)

    syn = simulate.generate(players=2, walks=2, seed=5, with_fit=False)
    lines4, man4, _ = merge([syn])
    check("synthetic runs keep their marker, are counted apart, and group by simulated player",
          man4["runs_synthetic"] == 4 and man4["runs_from_players"] == 0 and man4["contributors"] == 2
          and all("synthetic" in json.loads(ln) for ln in lines4 if '"type":"run"' in ln))

    # The command line: a path full of names must not reach either output file.
    with tempfile.TemporaryDirectory() as d:
        src_dir = os.path.join(d, "robin-example-downloads")
        os.makedirs(src_dir)
        src = os.path.join(src_dir, "robin_example_export.jsonl")
        with open(src, "w", encoding="utf-8") as fh:
            fh.write(file1)
        out = os.path.join(d, "pool", "pooled.jsonl")
        with open(os.devnull, "w") as quiet:
            old, sys.stdout = sys.stdout, quiet
            try:
                code = main([src, "--out", out])
            finally:
                sys.stdout = old
        both = open(out, encoding="utf-8").read() + open(os.path.join(d, "pool", "manifest.json"), encoding="utf-8").read()
        check("command line writes pooled.jsonl and manifest.json with no trace of the input path",
              code == 0 and "robin" not in both.lower() and "export" not in both.lower() and d not in both)
        with open(os.devnull, "w") as quiet:
            old_err, sys.stderr = sys.stderr, quiet
            try:
                code = main([src, "--out", src])
            finally:
                sys.stderr = old_err
        check("refuses to write over an input file", code == 2 and open(src, encoding="utf-8").read() == file1)

    print("merge.py self-test: %d passed, %d failed" % (passed, failed))
    return 1 if failed else 0


def main(argv=None):
    ap = argparse.ArgumentParser(description="Pool exported Driftlight runs into one clean file plus a manifest.")
    ap.add_argument("paths", nargs="*", help="exported .jsonl files")
    ap.add_argument("--out", help="pooled .jsonl file to write")
    ap.add_argument("--manifest", help="manifest file to write (default: manifest.json next to --out)")
    ap.add_argument("--strict", action="store_true", help="treat runs with fields outside the schema as invalid instead of stripping the fields")
    ap.add_argument("--selftest", action="store_true", help="run the built-in checks and exit")
    a = ap.parse_args(argv)
    if a.selftest:
        return _selftest()
    if not a.paths or not a.out:
        ap.error("give input files and --out")
    out = os.path.abspath(a.out)
    manifest_path = os.path.abspath(a.manifest) if a.manifest else os.path.join(os.path.dirname(out), "manifest.json")
    inputs = [os.path.abspath(p) for p in a.paths]
    if out in inputs or manifest_path in inputs or out == manifest_path:
        print("refusing to write over an input file", file=sys.stderr)
        return 2
    texts = []
    for i, p in enumerate(inputs, 1):
        try:
            with open(p, encoding="utf-8") as fh:
                texts.append(fh.read())
        except (OSError, UnicodeDecodeError) as err:
            print("input %d cannot be read (%s)" % (i, type(err).__name__), file=sys.stderr)
            return 2
    lines, manifest, report = merge(texts, a.strict)
    print_report(report, manifest)
    if not lines:
        print("no valid runs; nothing written", file=sys.stderr)
        return 1
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")
    with open(manifest_path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2)
        fh.write("\n")
    print("wrote %s and %s" % (a.out, a.manifest or os.path.join(os.path.dirname(a.out), "manifest.json")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
