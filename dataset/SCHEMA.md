# Driftlight run record, schema 2

This file describes the record the game keeps of each run, field by field.

## Source of truth

The source of truth is the game code, not this file:

- `js/trace.js` is the recorder. It fixes the field names, the rounding and the export format.
- `js/game.js` supplies the values, in the three places that call `DL.trace.begin`, `DL.trace.fork` and `DL.trace.end`.

This description was derived from those two files as they stood on 2026-12-11 at 11:34 local time (SHA-1 `854bd9c1` for `js/trace.js`, `10fde41f` for `js/game.js`, game version string `2.3`). Both files were still being edited that day. If the code and this file disagree, the code is right and this file and `validate.py` need updating.

The version 2.3 fields (`order`, `pay`, `idle`, `excluded`) were read from the code and from the "Version 2.3 contract" section of `DESIGN.md`. They have not been checked against a real export from version 2.3, because none was available.

`validate.py` is the machine-checkable copy of this file. Its self-test checks every example line below.

## File layout

An export is plain text in JSON Lines: one JSON object per line, no spaces, in this order for each run:

1. one `{"type":"run"}` line, the header;
2. one `{"type":"fork"}` line for each fork that was shown and ended;
3. one `{"type":"end"}` line, the summary.

Runs follow each other, oldest first. The game keeps at most 60 runs and at most 1,200,000 characters, and drops the oldest runs first. A run is saved only when it ends and has at least one fork line, so every exported run has all three kinds of line.

Times are in seconds unless a field says milliseconds. Numbers written by the recorder as seconds are rounded to three decimals.

## The run header

| Field | Type | Values and units | Meaning |
|---|---|---|---|
| `type` | string | `"run"` | Marks the header line. |
| `schema` | integer | `2` | Record format number. |
| `id` | string | 10 characters, `a-z` and `0-9` | Random run id, made new for each run. It is not tied to a person or a browser. |
| `version` | string | such as `"2.3"` | Game version that wrote the run. |
| `day` | string | `YYYY-MM-DD` | Local calendar day the run started. |
| `hour` | integer | 0 to 23 | Local hour the run started. No minutes or seconds are kept. |
| `nth` | integer | 1 or more | Count of runs started in this browser, including this one. Clearing the record does not reset it. |
| `mode` | string | `"walk"`, `"deep"`, `"daily"` | The Long Walk, the Deep Wood, or Today's Path. |
| `seed` | integer | 0 to 4294967295 | Run seed. On Today's Path it is the same for every player on the same day. In the other modes it is random. |
| `practice` | boolean | | True for a repeat of Today's Path after the first try of the day. |
| `order` | string or null | `"calm-first"`, `"chase-first"` | Since version 2.3. Which of the two woods of a Long Walk came first. Null outside the Long Walk. Absent before version 2.3, when the calm stage always came first. |
| `pay` | string or null | `"streak"`, `"flat"` | Since version 2.3. How right turns were paid in the two woods of a Long Walk. See "Order and pay" below. Null outside the Long Walk. Absent before version 2.3, when pay was always by streak. |
| `W`, `H` | integer | 160 to 380, 150 to 300, canvas pixels | Size of the game picture in its own pixels. |
| `S` | integer | 1 or more | Screen pixels per canvas pixel, rounded. |
| `dpr` | number | greater than 0 | Device pixel ratio reported by the browser, two decimals. |
| `hz` | integer or null | 10 to 500, frames per second | Refresh rate measured from frame times before the run. Null when too few frames had been timed. |
| `R` | integer | 39 to 78, canvas pixels | Radius of the swarm. |
| `ndots` | integer | 40 to 120 | Number of lights in the swarm. |
| `st` | number | 1.6 or more, canvas pixels | Distance a light moves in one step. |
| `stepMs` | integer | `50`, milliseconds | Length of one stimulus step. |
| `respawn` | number | `0.04` | Chance per step that a light is redrawn somewhere else in the swarm instead of moving. |
| `gen` | string | `"dots/1"` | Version tag of the swarm generator. |
| `device` | string | `"touch"`, `"desktop"` | `"touch"` when the browser reports a coarse pointer. |
| `touch` | boolean | | True when the browser has touch events. |
| `reduced` | boolean | | True when the system asks for reduced motion. |
| `sound` | boolean | | True when sound was not muted at the start of the run. In the chase a sound warns that the dark is close. |
| `shadow` | object or null | see below | Since version 2.1. The model of the shadow walker shown beside the player, or null when there was none. Absent in version 2.0 exports. |

`shadow`, when it is an object:

| Field | Type | Meaning |
|---|---|---|
| `who` | string | `"you"`: the shadow plays the model fitted to this player's last read Long Walk. `"maker"`: it plays the published model of the person who made the game. `"guide"` (since version 2.2): it plays the typical numbers of one of the nine creatures, which the player chose to follow. |
| `form` | string | Since version 2.2. The creature the shadow was drawn as: one of the nine creature ids, or `"DRAGON"` or `"PHOENIX"`. For a guide it is the guide. It changes the picture only. |
| `guide` | string or null | Since version 2.2. The creature followed, one of the nine creature ids. Null unless `who` is `"guide"`. |
| `k`, `A1`, `A2`, `tR` | number | The four model numbers the shadow plays with (see `end.fit`). |

Version 2.2 writes the keys in the order `who`, `form`, `guide`, `k`, `A1`, `A2`, `tR`. Version 2.1 exports have no `form` and no `guide`.

The shadow answers each fork once, when the swarm first appears, with one simulated decision. It does not answer in the meadow (`learn`), on a fork asked a second time (`retry` true), or after it has lost its last flame in the Deep Wood. Since version 2.2 the player sees the moment the shadow decides (a flare and a step toward the fork, with a sound when sound is on) but sees which way it went only after answering.

### Order and pay (since version 2.3)

A player's first Long Walk is the meadow, then the quiet wood, then the hollow, with streak pay. Its header says `"order":"calm-first"` and `"pay":"streak"`. Every later walk is one of four kinds: calm first or chase first, with streak pay or flat pay. The four kinds come in a shuffled cycle, so four walks in a row after the first hold each kind once. From the second walk on, the game tells the player the pay rule as the first wood begins.

With streak pay, a right turn is worth more the longer the streak: the base times 1, 2, 3, 4 or 5, one step up for every four right turns in a row. With flat pay, every right turn in the two woods is worth 2.5 times the base and the streak changes nothing. The streak is still counted and still recorded in `ctx.streak0`. The base is 10 lights in the calm stage. In the chase it is 6 lights plus up to 10 for speed. So on a flat walk a right turn in the calm stage always has `pts` 25.

The value 2.5 was chosen so that a typical simulated walker earns about the same under both rules. `README.md` gives the measured numbers. Lights from a streak walk and from a flat walk should not be compared as if they were the same scale.

## A fork line

| Field | Type | Values and units | Meaning |
|---|---|---|---|
| `type` | string | `"fork"` | Marks a fork line. |
| `run` | string | the run's `id` | Which run the fork belongs to. |
| `n` | integer | 0 or more | Number of answered forks in the run so far, counting this one if it was answered. See "How the lines fit together". |
| `stage` | string | `"learn"`, `"calm"`, `"chase"`, `"deep"`, `"daily"` | The meadow (practice), the quiet wood, the hollow, the Deep Wood, Today's Path. A Long Walk has `learn` (first walk only), then `calm` and `chase` in the order the header's `order` gives. Before version 2.3 `calm` always came first. |
| `c` | number | 0 to 1 | Swarm strength: the share of lights that move together. `calm`, `chase` and `daily` use 0.05, 0.1, 0.2, 0.4, 0.8. `learn` uses 0.8, 0.4, 0.2. `deep` uses 0.64, 0.4, 0.25, 0.16, 0.1, 0.064, 0.04. The player is never told it. |
| `dir` | integer | `-1` left, `1` right | The way the swarm drifts. Since version 2.3 each fork of `calm` and `chase` gets its direction from its own coin flip. Before that, each strength had three forks to the left and three to the right in each wood. |
| `retry` | boolean | | True when this fork is asked a second time because its first showing ended in a timeout or in being caught. |
| `sseed` | integer | 0 to 4294967295 | Seed of the swarm for this showing. The lights are drawn from a generator seeded with it and used for nothing else. |
| `t0` | number | seconds | Time from the start of the run to the moment the swarm appeared. |
| `pre` | number | seconds | The wait before the swarm appeared. Usually 0.32 to 0.80, depending on the stage. |
| `avail` | number | seconds | Time the player had when the swarm appeared. 6 in `learn` and `calm`, 3 in `daily`. In `chase` it is the gap divided by 0.34. In `deep` it is the gap divided by a rate that grows from 0.30 to 0.60 with the fork count. |
| `outcome` | string | `"right"`, `"wrong"`, `"timeout"`, `"caught"` | How the fork ended. `timeout`: no answer in time (`learn`, `calm`, `daily`). `caught`: the gap ran out (`chase`, `deep`). |
| `choice` | integer | `-1`, `1`, or `0` | The side chosen. 0 when there was no answer. |
| `rt` | number or null | seconds, 0.15 or more | Time from the swarm appearing to the answer. Null on a timeout or a caught fork. |
| `early` | integer | 0 or more | Presses made before the swarm appeared. Each one restarts the wait. |
| `soon` | list | pairs `[seconds, direction]` | Answers given under 150 ms after the swarm appeared. Each was rejected and the fork was shown again with a new swarm. |
| `restarts` | integer | 0 or more | Times the fork was shown again because the game was paused or the tab was hidden. |
| `ev` | list of integers | -1000 to 1000, at most 200 entries | Evidence shown, one entry per 50 ms step. Each entry is the mean signed sideways movement of the lights in that step, in thousandths of one step: 1000 means every light moved right. Redrawn lights count as zero, so the expected value is 960 x `c` x `dir`. |
| `frames` | integer | | Screen frames drawn while the swarm was up. |
| `fmax` | integer | milliseconds | Longest gap between two frames while the swarm was up. |
| `ctx` | object | see below | What the player faced when the swarm appeared, and the lights won or lost. |
| `input` | string | `"key"`, `"touch"`, `"mouse"`, `"pen"`, `"sim"` | How the most recent answer was given. `"sim"` is the game's built-in test walker and the simulator in this folder, not a person. |
| `clock` | string or null | `"event"`, `"now"` | Where `rt` was read: the input event's own timestamp, or the clock at the time the event was handled. Null when there was no answer. |
| `idle` | boolean | `true` | Since version 2.3. Present, as true, only on a fork that went by while the player was away. Written last on the line. See "Idle forks" below. Every analysis must skip these forks. |

`ctx`:

| Field | Type | Values and units | Meaning |
|---|---|---|---|
| `streak0` | integer | 0 or more | Right turns in a row before this fork. The streak carries from one stage to the next. |
| `flames0` | integer | 1 to 3 | Flames left when the swarm appeared. Always 3 in stages without flames (`learn`, `chase`, `daily`). |
| `gapOn` | number | 0 to 1 | Distance to the dark when the swarm appeared, where 0 means caught. Always 0.75 in stages with no chase. |
| `score0` | integer | lights | Score before this fork was scored. |
| `pts` | integer | lights | Lights gained on a right turn; 0 on a wrong turn or a timeout; 0 to -12 when caught. On an idle fork it is what the fork cost at the time, which the game then gave back. |
| `sh` | integer or null | lights | Since version 2.1. The shadow's score as shown to the player when the swarm appeared. Null with no shadow. Absent in version 2.0 exports. |
| `shrt` | number or null | seconds, three decimals | Since version 2.2. The time after the swarm appeared at which the shadow's "it has decided" cue showed. It is the shadow's simulated decision time; the cue is drawn on the first frame at or after it. Null when no cue showed on this fork: there was no shadow, the shadow did not answer this fork (see the header), its decision took longer than `avail`, or the fork ended first. Absent before version 2.2. |

## The end line

| Field | Type | Values and units | Meaning |
|---|---|---|---|
| `type` | string | `"end"` | Marks the end line. |
| `run` | string | the run's `id` | |
| `score` | integer | lights | Final score. |
| `forks` | integer | | Answered forks: right turns, wrong turns, and timeouts on Today's Path. |
| `right` | integer | | Right turns. |
| `completed` | boolean | | True when a Long Walk or Today's Path was walked to its end. Always false for the Deep Wood, which ends when the last flame goes. |
| `aborted` | boolean | `true` | Present only when the player left the run early. Such a line has no `legend` and no `shadow`. |
| `fit` | object or null | `k`, `A1`, `A2`, `tR` | The model the game fitted to this Long Walk, three decimals: `k` drift per unit strength, `A1` bound in the calm stage, `A2` bound in the chase, `tR` non-decision time in seconds. Null outside the Long Walk and when the walk was too short to fit. |
| `beast` | string or null | one of nine creature ids | The creature read from `fit`. Null when `fit` is null. |
| `legend` | string or null | `"DRAGON"`, `"PHOENIX"` | Since version 2.1. A feat earned in this run, or null. In version 2.2 the Dragon is a completed Long Walk with at most one wrong turn in `calm` and `chase` and no caught fork; the Phoenix is earned in the Deep Wood. Always null on a practice run. |
| `shadow` | object or null | see below | Since version 2.1. The shadow's result, or null when there was none. |

`end.shadow`, when it is an object:

| Field | Type | Meaning |
|---|---|---|
| `who` | string | As in the header. |
| `form` | string | Since version 2.2. As in the header. |
| `guide` | string or null | Since version 2.2. As in the header. |
| `matched` | boolean or null | Since version 2.2. True when `who` is `"guide"`, the run is a Long Walk and `end.beast` equals the guide; false when the walk was read as another creature. Null when the walk could not be read, the run is not a Long Walk, or the shadow is not a guide. |
| `score` | integer | The shadow's final score, in lights. |
| `beat` | boolean | True when the player's score was higher than the shadow's. |
| `fell` | integer or null | In the Deep Wood, the fork at which the shadow lost its last flame. Null otherwise. |

Version 2.2 writes the keys in the order `who`, `form`, `guide`, `matched`, `score`, `beat`, `fell`.

## Idle forks (since version 2.3)

When two forks in a row end with no answer (a timeout or being caught), the game takes the player to be away. It pauses, and it does three things to the record and the run:

- Both fork lines get `"idle":true`.
- What those forks cost is given back: the score, the streak and the flames return to what they were before the first of them. In the chase the gap returns to what it was then, or to 0.6 if that is larger.
- In a Long Walk both forks are asked again later in the stage with `retry` true, as after any timeout or caught fork.

An idle fork line still shows what happened on screen: `outcome` is `timeout` or `caught`, `rt` is null, and `pts` is the cost at the time (for example -12). The next fork line starts from the restored score and streak, so `score0` does not follow from the idle fork before it.

On Today's Path a timeout counts as an answered fork. Two in a row are flagged idle there too, but nothing is given back and they still count in `n` and in `end.forks`.

One unanswered fork alone is not flagged. A single timeout or caught fork is ordinary play.

The built-in test walker is never flagged.

## Runs the player left out

Since version 2.3 a player can mark a run as left out, and put it back. The mark is `excluded: true` on the stored run in the browser. It is not a field of any exported line: the game's export skips such runs entirely. So a correct export never contains the word.

The kit still guards against it. If a file made some other way carries `"excluded":true` on a run's header or end line, `validate.py` reports the run as invalid, `merge.py` drops it and counts it apart, and `fit.py`, `driftlight_starter.py` and `env/traces_to_text.py` do not use it.

## How the lines fit together

- `n` counts answered forks, not lines. A right or wrong turn, or a timeout on Today's Path, takes the next number. A timeout elsewhere, or a caught fork, repeats the number of the fork before it (0 if it comes first), and that fork is then asked once more with `retry` true.
- `end.forks` equals the number of fork lines that count as answered. `end.right` equals the number of lines with outcome `right`.
- A completed Long Walk has 30 first-time forks in `calm`, 30 in `chase`, and 0 or 5 in `learn`. A completed Today's Path has 24 fork lines.
- In a Long Walk the `learn` forks come first. Then all forks of one wood come before any fork of the other, in the order the header's `order` gives. A header with no `order` means calm first.
- `score0` of a fork equals `score0 + pts` of the fork before it, with two exceptions. In `calm`, a wrong turn on the last flame (`flames0` 1) costs 15 lights, never below zero, and `pts` stays 0. After a row of idle forks, `score0` and `streak0` equal those of the first fork of that row.
- When a fork is shown again (`soon` or `restarts`), `sseed`, `t0`, `pre`, `avail`, `ev`, `frames`, `fmax` and `ctx` describe the last showing only. The one exception is `ctx.shrt`: the shadow decides once per fork, so its cue may have shown during an earlier showing.
- `rt` is measured on the wall clock. `ev` and the gap run on the game clock, which never advances more than 50 ms per frame. After a slow frame `rt` runs ahead of 50 ms x the length of `ev`. `fmax` shows when that happened.
- `input` on a fork with no answer holds the last input used earlier, not anything about this fork.

`validate.py` treats the first four points as errors. The score rule, the streak rule and the order of `t0` are reported as warnings, because they depend on scoring rules that could change without the schema number changing. For the version 2.3 fields: `idle` true on an answered fork is an error, and so is a run marked `excluded`. One idle fork with no idle neighbour is a warning. `order` or `pay` set outside the Long Walk, or one of the two present without the other, is a warning. The validator does not check that `pts` matches the pay rule. A shadow with `who` `"guide"` and no `guide` is an error. A header shadow and an end shadow that disagree, a `matched` that does not follow from `guide` and `end.beast`, and `ctx.sh` or `ctx.shrt` set in a run with no shadow are warnings.

## Two fields this kit adds

The game never writes these. They appear only in files made by the scripts in this folder, and the validator accepts them in the run header.

| Field | Type | Written by | Meaning |
|---|---|---|---|
| `contrib` | string, `c` plus 6 characters | `merge.py` | Random code for the contributor a run came from. Not derived from any file name or content. |
| `synthetic` | object | `simulate.py` | Says the run is simulated. Fields: `is_synthetic` (always true), `generator`, `release`, `seed`, `player` (simulated player code), `model`, and `params` with the `k`, `A1`, `A2`, `tR` that made the run. When the simulated player's chase bound depends on the time available, `model` is `"ddm5"` and `params` also has `u` (the slope per second, see `README.md`) or `tau`. |

In synthetic runs `input` is `"sim"`, `hz`, `frames` and `fmax` are nominal values for a 60 Hz screen, and `sseed` seeds the simulator's own generator, so it does not regenerate `ev` through the game's swarm code.

## What is not in the record

No name, account, email, address, location, IP address, browser name, operating system, language, time zone or free text. No identifier that links runs to a person or a browser: an export groups one browser's runs only because they are in one file. Every string field is a fixed word list or a fixed pattern, and the validator rejects anything else.

## Example: a Long Walk left after two forks, following the Heron

```json
{"type":"run","schema":2,"id":"k3x9q2m7ab","version":"2.3","day":"2026-12-10","hour":16,"nth":7,"mode":"walk","seed":123456789,"practice":false,"order":"calm-first","pay":"streak","W":320,"H":200,"S":3,"dpr":2,"hz":60,"R":52,"ndots":72,"st":2.34,"stepMs":50,"respawn":0.04,"gen":"dots/1","device":"desktop","touch":false,"reduced":false,"sound":true,"shadow":{"who":"guide","form":"HERON","guide":"HERON","k":13,"A1":0.72,"A2":0.95,"tR":0.33}}
{"type":"fork","run":"k3x9q2m7ab","n":1,"stage":"calm","c":0.2,"dir":-1,"retry":false,"sseed":3871229041,"t0":0.702,"pre":0.544,"avail":6,"outcome":"right","choice":-1,"rt":0.731,"early":0,"soon":[],"restarts":0,"ev":[-56,-177,-42,-241,-99,-127,-319,-173,-236,-223,-83,-263,-255,-166],"frames":43,"fmax":17,"ctx":{"streak0":0,"flames0":3,"gapOn":0.75,"score0":0,"pts":10,"sh":0,"shrt":0.655},"input":"key","clock":"event"}
{"type":"fork","run":"k3x9q2m7ab","n":2,"stage":"calm","c":0.05,"dir":1,"retry":false,"sseed":912204877,"t0":2.598,"pre":0.682,"avail":6,"outcome":"wrong","choice":-1,"rt":0.964,"early":1,"soon":[],"restarts":0,"ev":[246,139,82,49,76,-81,58,54,-85,122,-126,-66,-3,22,98,154,53,41,117],"frames":57,"fmax":17,"ctx":{"streak0":1,"flames0":3,"gapOn":0.75,"score0":10,"pts":0,"sh":10,"shrt":null},"input":"key","clock":"event"}
{"type":"end","run":"k3x9q2m7ab","score":10,"forks":2,"right":1,"completed":false,"aborted":true,"fit":null,"beast":null}
```

## Example: a short Deep Wood run on a phone, racing the maker's shadow

```json
{"type":"run","schema":2,"id":"t7w0c4hm2z","version":"2.3","day":"2026-12-11","hour":21,"nth":12,"mode":"deep","seed":2718281828,"practice":false,"order":null,"pay":null,"W":195,"H":150,"S":2,"dpr":3,"hz":60,"R":39,"ndots":41,"st":1.755,"stepMs":50,"respawn":0.04,"gen":"dots/1","device":"touch","touch":true,"reduced":false,"sound":false,"shadow":{"who":"maker","form":"CAT","guide":null,"k":12.4,"A1":0.98,"A2":0.66,"tR":0.34}}
{"type":"fork","run":"t7w0c4hm2z","n":1,"stage":"deep","c":0.64,"dir":1,"retry":false,"sseed":1550772316,"t0":2.871,"pre":0.512,"avail":2.833,"outcome":"right","choice":1,"rt":0.48,"early":0,"soon":[],"restarts":0,"ev":[624,479,315,711,493,557,546,707,493],"frames":28,"fmax":18,"ctx":{"streak0":0,"flames0":3,"gapOn":0.85,"score0":0,"pts":10,"sh":0,"shrt":0.452},"input":"touch","clock":"event"}
{"type":"fork","run":"t7w0c4hm2z","n":2,"stage":"deep","c":0.64,"dir":-1,"retry":false,"sseed":40913365,"t0":4.512,"pre":0.447,"avail":2.97,"outcome":"wrong","choice":1,"rt":0.41,"early":0,"soon":[],"restarts":0,"ev":[-635,-495,-738,-631,-538,-587,-535,-608],"frames":24,"fmax":18,"ctx":{"streak0":1,"flames0":3,"gapOn":0.906,"score0":10,"pts":0,"sh":11,"shrt":null},"input":"touch","clock":"event"}
{"type":"fork","run":"t7w0c4hm2z","n":3,"stage":"deep","c":0.64,"dir":-1,"retry":false,"sseed":3266489917,"t0":6.795,"pre":0.633,"avail":2.407,"outcome":"wrong","choice":1,"rt":0.385,"early":0,"soon":[[0.112,1]],"restarts":0,"ev":[-590,-550,-696,-392,-667,-481,-427],"frames":23,"fmax":18,"ctx":{"streak0":0,"flames0":2,"gapOn":0.746,"score0":10,"pts":0,"sh":23,"shrt":null},"input":"touch","clock":"event"}
{"type":"fork","run":"t7w0c4hm2z","n":4,"stage":"deep","c":0.64,"dir":1,"retry":false,"sseed":2204418930,"t0":8.214,"pre":0.398,"avail":1.99,"outcome":"wrong","choice":-1,"rt":0.52,"early":0,"soon":[],"restarts":0,"ev":[771,626,559,781,739,683,507,723,562,550],"frames":31,"fmax":18,"ctx":{"streak0":0,"flames0":1,"gapOn":0.627,"score0":10,"pts":0,"sh":23,"shrt":0.498},"input":"touch","clock":"event"}
{"type":"end","run":"t7w0c4hm2z","score":10,"forks":4,"right":1,"completed":false,"fit":null,"beast":null,"legend":null,"shadow":{"who":"maker","form":"CAT","guide":null,"matched":null,"score":35,"beat":false,"fell":null}}
```

## Example: a flat-pay walk that starts in the hollow, with two idle forks

```json
{"type":"run","schema":2,"id":"h5c8d1x0qe","version":"2.3","day":"2026-12-11","hour":20,"nth":9,"mode":"walk","seed":3141592653,"practice":false,"order":"chase-first","pay":"flat","W":320,"H":200,"S":3,"dpr":2,"hz":60,"R":52,"ndots":72,"st":2.34,"stepMs":50,"respawn":0.04,"gen":"dots/1","device":"desktop","touch":false,"reduced":false,"sound":true,"shadow":null}
{"type":"fork","run":"h5c8d1x0qe","n":1,"stage":"chase","c":0.4,"dir":1,"retry":false,"sseed":2947106533,"t0":0.912,"pre":0.5,"avail":2.206,"outcome":"right","choice":1,"rt":0.52,"early":0,"soon":[],"restarts":0,"ev":[362,427,365,357,305,366,479,420,472,405],"frames":31,"fmax":17,"ctx":{"streak0":0,"flames0":3,"gapOn":0.75,"score0":0,"pts":31,"sh":null,"shrt":null},"input":"key","clock":"event"}
{"type":"fork","run":"h5c8d1x0qe","n":1,"stage":"chase","c":0.05,"dir":-1,"retry":false,"sseed":771204918,"t0":2.604,"pre":0.471,"avail":2.333,"outcome":"caught","choice":0,"rt":null,"early":0,"soon":[],"restarts":0,"ev":[-14,-32,-190,25,-5,-6,-192,-196,-124,-88,-22,-52,-4,-103,-22,-14,-104,98,-1,54,-101,-111,-77,-57,6,-27,-86,-129,-92,56,-117,-27,-12,-175,-44,63,-219,-75,-57,-117,-6,-53,-172,22,9,32],"frames":140,"fmax":17,"ctx":{"streak0":1,"flames0":3,"gapOn":0.793,"score0":31,"pts":-12,"sh":null,"shrt":null},"input":"key","clock":null,"idle":true}
{"type":"fork","run":"h5c8d1x0qe","n":1,"stage":"chase","c":0.2,"dir":1,"retry":false,"sseed":1650338127,"t0":6.371,"pre":0.598,"avail":1.765,"outcome":"caught","choice":0,"rt":null,"early":0,"soon":[],"restarts":0,"ev":[314,223,202,82,244,140,154,84,110,147,302,19,68,212,315,241,31,-22,222,129,97,275,286,205,213,229,327,245,236,239,59,301,273,237,24],"frames":106,"fmax":17,"ctx":{"streak0":0,"flames0":3,"gapOn":0.6,"score0":19,"pts":-12,"sh":null,"shrt":null},"input":"key","clock":null,"idle":true}
{"type":"fork","run":"h5c8d1x0qe","n":2,"stage":"chase","c":0.8,"dir":-1,"retry":false,"sseed":388512046,"t0":9.527,"pre":0.544,"avail":2.333,"outcome":"right","choice":-1,"rt":0.41,"early":0,"soon":[],"restarts":0,"ev":[-822,-696,-922,-784,-681,-879,-631,-721],"frames":25,"fmax":17,"ctx":{"streak0":1,"flames0":3,"gapOn":0.793,"score0":31,"pts":33,"sh":null,"shrt":null},"input":"key","clock":"event"}
{"type":"end","run":"h5c8d1x0qe","score":64,"forks":2,"right":2,"completed":false,"aborted":true,"fit":null,"beast":null}
```

All three examples were written by hand to follow the game's rules. They are not anyone's play. In the first, the Heron decided 0.655 s into fork 1, before the player answered at 0.731 s, so the cue showed. On fork 2 the player answered before the Heron did, so `shrt` is null.

In the third, the first right turn pays 31 lights: 6 plus 6.5 for speed, times 2.5, rounded. Then the player looks away. Two forks end in being caught, each costing 12 lights, and both are flagged idle. The fourth line starts again from 31 lights, a streak of 1 and a gap of 0.793, which is the state before the first idle fork. The player then left the walk early.

## Where the code differs from the older notes

`research/trace-design.md`, section 3, proposed schema 2 before the recorder was finished. The recorder differs from it in these ways:

1. `clock` is a field of each fork line. The notes put it in the run header.
2. The recorder keeps up to 60 runs and 1,200,000 characters. The notes say 30 runs and 450,000 characters.
3. `n` is not a running line number. It repeats on timeouts and caught forks, as described above. The notes' example suggests one number per line.
4. A run left early carries `"aborted": true` as well as `"completed": false`. The notes mention only `completed`. Every Deep Wood run has `"completed": false`, so `completed` alone does not mean the player quit.
5. A caught fork now records the 12 lights lost in `pts`. The 15 lights lost with the last flame in the calm stage are still not in `pts`.
6. Version 2.1 added `shadow` to the header, `ctx.sh` to the fork and `legend` and `shadow` to the end line. Version 2.2 added the `"guide"` shadow, `form` and `guide` inside both shadow objects, `matched` inside the end one, and `ctx.shrt`. Version 2.3 added `order` and `pay` to the header and `idle` to the fork. The schema number stayed 2 each time. The notes have none of these.
7. The notes' example header (`W` 320, `H` 200, `R` 50, `ndots` 67) cannot occur. The game's layout gives `R` 52 and 72 lights for that canvas.

`env/driftlight_env.py` writes a record that is close to schema 2 but not the same: its `n` numbers every line, its `pts` includes the 15-light penalty, its `gapOn` is null in the calm stage, and it has no `restarts`, `frames`, `fmax`, `clock`, `day`, `hour` or display fields. It has `pay` and `dirs` in its header and no `order`, because it runs one stage at a time. `simulate.py` converts its output to the game's layout and writes `order` and `pay` as the game does. The opening comment of `env/traces_to_text.py` calls the game's current output "schema 1"; the recorder now writes schema 2, which that converter also reads.
