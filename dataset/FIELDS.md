# Driftlight run record: field guide

Your export is plain text, one JSON object per line. Each run is one `run` line, then one `fork` line per fork shown, then one `end` line. Times are in seconds unless a row says otherwise. This guide follows the recorder in `js/trace.js` at game version 2.3 (record format 2); `SCHEMA.md` has the full detail. Runs you chose to leave out are not in your export.

## The `run` line: one per run

| Field | Type | Meaning and unit |
|---|---|---|
| `type`, `schema`, `version` | text, whole number, text | Always `"run"` and `2`; then the game version that wrote the run, such as `"2.3"`. |
| `id` | text | Random 10-character id of this run. It is not tied to you or your browser. |
| `day`, `hour` | text, whole number | Local day (`YYYY-MM-DD`) and local hour (0 to 23) the run started. No minutes are kept. |
| `nth` | whole number | How many runs this browser had started, counting this one. |
| `mode` | text | `"walk"` (the Long Walk), `"deep"` (the Deep Wood) or `"daily"` (Today's Path). |
| `seed` | whole number | The run's random seed. On Today's Path it is the same for everyone that day. |
| `practice` | true or false | True for a repeat of Today's Path after the first try of the day. |
| `order` | text or null | On a Long Walk, which wood came first: `"calm-first"` or `"chase-first"`. Null in the other modes (2.3 and later). Since late 2.4 every walk is `"calm-first"`. |
| `pay` | text or null | On a Long Walk, how right turns were paid: `"streak"` (a longer streak pays more) or `"flat"` (every right turn pays 2.5 times the base, and a streak adds nothing). Null in the other modes (2.3 and later). Since late 2.4 every walk is `"streak"`. |
| `W`, `H`, `S`, `dpr` | numbers | Game picture width and height in its own pixels, screen pixels per game pixel, and the device pixel ratio. |
| `hz` | whole number or null | Screen refresh rate measured before the run, in frames per second. |
| `R`, `ndots`, `st` | numbers | The swarm: its radius in game pixels, the number of lights, and how far a light moves per step in game pixels. |
| `stepMs`, `respawn`, `gen` | numbers, text | Step length in milliseconds (50), the chance per step that a light is redrawn elsewhere (0.04), and the swarm generator's tag. |
| `device`, `touch`, `reduced` | text, true or false | `"touch"` or `"desktop"`, whether the browser has touch input, and whether reduced motion was asked for. |
| `sound` | true or false | True when sound was on at the start. |
| `shadow` | object or null | The shadow walker shown beside you, or null if there was none (2.1 and later). |
| `shadow.who` | text | `"you"` (your last read walk), `"maker"` (the game maker's published numbers) or `"guide"` (a creature you chose to follow; 2.2). |
| `shadow.form`, `shadow.guide` | text, text or null | The creature the shadow was drawn as, and the creature followed (null unless `who` is `"guide"`). Both 2.2. |
| `shadow.k`, `.A1`, `.A2`, `.tR` | numbers | The four model numbers the shadow played with (see `fit` below). |

## The `fork` line: one per fork shown

| Field | Type | Meaning and unit |
|---|---|---|
| `type`, `run` | text | Always `"fork"`; then the `id` of the run it belongs to. |
| `n` | whole number | Answered forks so far, counting this one if it was answered. It repeats on a timeout or a caught fork. |
| `stage` | text | `"learn"` (practice), `"calm"` (the quiet wood), `"chase"`, `"deep"` or `"daily"`. |
| `c` | number, 0 to 1 | Swarm strength: the share of lights that drift together. You are never shown it. |
| `dir` | -1 or 1 | The way the swarm drifted: -1 left, 1 right. In the two woods it is a fresh coin flip at every fork (2.3 and later). |
| `retry` | true or false | True when the fork is asked again after a timeout or after being caught. |
| `sseed` | whole number | Seed of this swarm. See the last section. |
| `t0`, `pre` | seconds | When the swarm appeared, counted from the start of the run; and the wait before it appeared. |
| `avail` | seconds | Time you had when the swarm appeared: 6 in `learn` and `calm`, 3 in `daily`, set by the gap in `chase` and `deep`. |
| `outcome` | text | `"right"`, `"wrong"`, `"timeout"` (no answer in time) or `"caught"` (the gap ran out). |
| `choice` | -1, 1 or 0 | The side you chose; 0 when you gave no answer. |
| `rt` | seconds or null | Time from the swarm appearing to your answer, to the millisecond. Null when you gave no answer. |
| `early`, `restarts` | whole numbers | Presses before the swarm appeared; and times the fork was shown again after a pause or a hidden tab. |
| `soon` | list | Answers under 0.15 s, each as `[seconds, side]`. They were rejected and the fork shown again. |
| `ev` | list of whole numbers | What the lights showed, one entry per 50 ms step: mean sideways movement in thousandths of a step (1000 is every light moving right). |
| `frames`, `fmax` | whole numbers | Frames drawn while the swarm was up, and the longest gap between two frames in milliseconds. |
| `ctx.streak0`, `ctx.flames0` | whole numbers | Right turns in a row before this fork, and flames left (1 to 3) when the swarm appeared. |
| `ctx.gapOn` | number, 0 to 1 | Distance to the dark when the swarm appeared; 0 means caught. 0.75 where there is no chase. |
| `ctx.score0`, `ctx.pts` | lights | Your score before this fork, and the lights it won or lost. After idle forks the score goes back to what it was before them. |
| `ctx.sh` | lights or null | The shadow's score as shown when the swarm appeared (2.1 and later). |
| `ctx.shrt` | seconds or null | When, after the swarm appeared, the shadow showed that it had decided. Null if it showed nothing on this fork (2.2). |
| `input` | text | `"key"`, `"touch"`, `"mouse"` or `"pen"`; `"sim"` marks a simulated walker, not a person. |
| `clock` | text or null | Where `rt` was read: `"event"` (the press's own timestamp) or `"now"` (when the press was handled). |
| `idle` | true, or absent | Present only on a fork that went by while you were away: two forks in a row with no answer. The game gave back what they cost. Leave these forks out of any analysis (2.3 and later). |

## The `end` line: one per run

| Field | Type | Meaning and unit |
|---|---|---|
| `type`, `run` | text | Always `"end"`; then the run's `id`. |
| `score` | lights | Final score. |
| `forks`, `right` | whole numbers | Answered forks, and right turns. |
| `completed`, `aborted` | true or false | `completed` is true when a Long Walk or Today's Path was walked to its end. `aborted` appears, as true, only when you left early. |
| `fit` | object or null | The model fitted to a Long Walk: `k` (sight), `A1` and `A2` (patience in the quiet wood and in the chase), `tR` (reflex, seconds). |
| `beast` | text or null | The creature read from `fit`, one of nine. Null when there is no fit. |
| `legend` | text or null | `"DRAGON"` or `"PHOENIX"` when the run earned that feat (2.1 and later). |
| `shadow` | object or null | How the shadow did: `who`, `form`, `guide`, `matched` (your reading equals your guide, or null), `score`, `beat` (you scored more), `fell` (the Deep Wood fork where it fell). |

## Rebuilding a swarm from `sseed`

Seed the game's generator (`DL.rng` in `js/core.js`) with `sseed` and place `ndots` lights, each at angle `rng() * 6.283` and radius `sqrt(rng()) * R`; then for every 50 ms step, for each light in order, redraw it the same way if `rng() < 0.04`, otherwise step it `dir * st` sideways if `rng() < c`, otherwise step it `st` at the new angle `rng() * 6.283`, and after a step flip a light that has left the circle to -0.96 times its position. The mean over the lights of the sideways step just taken (`dir`, the cosine of the new angle, or 0 for a redrawn light), multiplied by 1000 and rounded, should give that fork's `ev`: this recipe reproduces the game's own swarm code (`spawn`, `initDots` and `stepDots` in `js/game.js`) run outside the browser, has not yet been tested against a real export, and does not apply to simulated runs.
