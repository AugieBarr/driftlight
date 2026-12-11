#!/usr/bin/env python3
"""Injects the dataset starter script and the field guide into index.html between their markers. Safe to re-run."""
import html, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def inline(t):
    t = html.escape(t, quote=False)
    t = re.sub(r"`([^`]+)`", r"<code>\1</code>", t)
    return re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", t)

def md(text):
    out, lines, i = [], text.splitlines(), 0
    while i < len(lines):
        ln = lines[i].rstrip()
        if not ln.strip(): i += 1; continue
        if ln.startswith("#"):
            out.append("<h4>%s</h4>" % inline(ln.lstrip("#").strip())); i += 1; continue
        if ln.lstrip().startswith("|"):
            rows = []
            while i < len(lines) and lines[i].lstrip().startswith("|"):
                cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
                if not all(re.fullmatch(r":?-{2,}:?", c) for c in cells): rows.append(cells)
                i += 1
            head, body = rows[0], rows[1:]
            out.append("<table><thead><tr>%s</tr></thead><tbody>%s</tbody></table>" % (
                "".join("<th>%s</th>" % inline(c) for c in head),
                "".join("<tr>%s</tr>" % "".join("<td>%s</td>" % inline(c) for c in r) for r in body)))
            continue
        para = []
        while i < len(lines) and lines[i].strip() and not lines[i].startswith("#") and not lines[i].lstrip().startswith("|"):
            para.append(lines[i].strip()); i += 1
        out.append("<p>%s</p>" % inline(" ".join(para)))
    return "\n".join(out)

def put(s, tag, body):
    a, b = "<!--%s:BEGIN-->" % tag, "<!--%s:END-->" % tag
    i, j = s.index(a) + len(a), s.index(b)
    return s[:i] + body + s[j:]

p = os.path.join(ROOT, "index.html"); s = open(p).read()
starter = open(os.path.join(ROOT, "dataset", "driftlight_starter.py")).read()
assert "</pre" not in starter.lower()
s = put(s, "STARTER", html.escape(starter, quote=False))
f = os.path.join(ROOT, "dataset", "FIELDS.md")
if os.path.exists(f): s = put(s, "FIELDS", md(open(f).read()))
else: print("no FIELDS.md yet", file=sys.stderr)
open(p, "w").write(s)
print("index.html", len(s), "bytes; starter", len(starter.splitlines()), "lines")
