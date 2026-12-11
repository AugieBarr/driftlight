# Driftlight dataset kit

**No data from other people has been collected. The sample in this folder, `sample/synthetic-v2.jsonl`, is simulated. No person played those runs.**

This folder holds the tools to check, pool, simulate and analyse the run records that Driftlight keeps in a player's own browser. It does not collect anything, and it makes no network calls. Whether records from other people are ever accepted is an open decision, listed at the end under "Not decided yet".

## The task

Driftlight is a playable version of the random-dot motion task from decision science. At each fork in a path a swarm of lights appears. Some share of the lights drift together to the left or to the right, and the rest move at random. The player turns the way the swarm drifts. A faint swarm (5 percent of lights agreeing) is hard to read and a strong one (80 percent) is easy.

A Long Walk has two scored stages of 30 forks each. In the calm stage nothing hurries the player. In the chase, something follows and gains ground while the player looks, so waiting for more evidence has a price. Comparing the two stages shows how a person trades speed for accuracy.

Since game version 2.3 either stage can come first, and right turns are paid in one of two ways: more for a longer streak, or the same every time. A player's first walk is always calm first with streak pay. Later walks take the four combinations in a shuffled cycle. The record says which a walk was (`order` and `pay` in its header).

At the end of a Long Walk the game fits a four-number drift-diffusion model to the player's choices and reaction times: how fast evidence builds (`k`), how much evidence the player asks for in the calm stage (`A1`) and in the chase (`A2`), and the part of each answer that is seeing and pressing (`tR`).

## What is in this folder

| File | What it does |
|---|---|
| `SCHEMA.md` | The record format, field by field, with example lines. |
| `FIELDS.md` | A one-page field guide: the short version of `SCHEMA.md`. |
| `driftlight_starter.py` | One file a player can copy and run on their own export: a table by swarm strength and the four-number fit. It needs no other file from this folder. |
| `validate.py` | Checks exported files against the schema. |
| `merge.py` | Pools many exports into one clean file with a manifest. |
| `simulate.py` | Makes a synthetic dataset from simulated players. |
| `fit.py` | Fits the game's model to exported runs, with rough intervals. Shows walks side by side by order and by pay. Can also fit how the chase bound depends on the time available. |
| `sample/synthetic-v2.jsonl` | 200 simulated Long Walks in the version 2.3 layout: 40 simulated players, 5 walks each, 12,624 fork lines, 5.5 MB. |

The scripts need Python 3.9 or later and nothing else. Run them from this folder. `simulate.py` imports the simulation environment in `../env/`.

## What is recorded

The game records each run in the browser it was played in, as JSON Lines ("schema 2"). `SCHEMA.md` has every field. In short, for each fork:

- what was shown: the swarm's strength and direction, and the net sideways movement of the lights in every 50 ms step;
- what the player did: the side chosen, the reaction time in milliseconds, presses made too early, and whether the answer came by key, touch, mouse or pen;
- what the player faced: the time available, the streak, flames left, the gap to the chaser, the score, and, if a shadow walker was shown, its score and the moment it showed that it had decided;
- how it ended: right, wrong, out of time, or caught, and the lights won or lost;
- whether the player was away: when two forks in a row go by with no answer, both are flagged `idle` (since version 2.3). Every analysis must leave these forks out, and every script here does.

For each run there is a header and a summary line with the final score and, for a Long Walk, the fitted model. Since version 2.3 the header of a Long Walk also says which stage came first (`order`) and how right turns were paid (`pay`).

### Fields that describe the device and the session

These are the only fields that say anything about where and when a run was played. They are all in the run header unless marked.

Device and display:

- `W`, `H`: size of the game picture in its own pixels, which follows the size of the browser window.
- `S`: screen pixels per game pixel.
- `dpr`: the browser's device pixel ratio.
- `hz`: measured refresh rate.
- `R`, `ndots`, `st`: swarm radius, number of lights and step length, all set by `W` and `H`.
- `device`: `"touch"` or `"desktop"`.
- `touch`: whether the browser has touch events.
- `reduced`: whether the system asks for reduced motion.
- `sound`: whether sound was on.
- `input` (each fork): key, touch, mouse or pen.
- `clock` (each fork): which browser clock timed the answer.
- `frames`, `fmax` (each fork): frames drawn and the longest gap between frames.

Session:

- `day`: local calendar day.
- `hour`: local hour, 0 to 23. Minutes and seconds are not kept.
- `nth`: how many runs this browser has started.
- `seed`: the run's random seed. On Today's Path it is the same for everyone that day.
- `t0` (each fork): seconds since the run started.
- `shadow`: when the player raced their own shadow, the model fitted to their previous Long Walk. When they raced the maker's shadow, the published model of the person who made the game. When they followed a guide (since version 2.2), the fixed numbers of the creature they chose. Since version 2.2 it also names the creature the shadow was drawn as, which the player can pick for their own shadow.

### What is not recorded

No name, no account, no email, no identifier for the person or the browser, no IP address, no location, no time zone, no browser or operating system name, no free text. The run `id` is random and new for every run. An export groups one browser's runs only because they sit in one file.

Two cautions. First, this does not make a shared file anonymous. Screen size, pixel ratio, refresh rate, day and hour together can narrow down a device, more so in a small pool. Second, whoever receives a file from someone knows who sent it. Privacy depends on how files are handled, not only on what is in them.

### Where the record goes

The game does not send the record anywhere. It stays in the browser's local storage until the player copies it out or clears it. Since version 2.1 the page reads one thing from outside, the maker's mark (the best scores and fitted model of the person who made the game), and the maker's own page publishes that mark. A visitor's page publishes nothing. This was read from the code comments and the page text on 2026-12-10 and not tested.

Since version 2.3 a player can switch the recorder off, leave a run out, or delete a run. A run that was left out is not exported, so it never reaches these scripts. This was read from `DESIGN.md` and `js/trace.js` on 2026-12-11 and not tested in a browser.

## How a player exports their runs

1. Open the game's menu and choose **Your data**.
2. The screen shows how many runs and forks are recorded. Press **COPY MY RUNS**.
3. Paste into a plain text editor and save the file with the ending `.jsonl`, for example `my-runs.jsonl`. Do not use a word processor: it may change the quotation marks.
4. If the browser blocks copying, a text box appears instead. Select all the text in it and copy by hand.

**COPY MY MODEL** copies something else: one line with the four fitted numbers. It is not a run record and `validate.py` will report it as a leftover line. **CLEAR MY RUNS** deletes the record from the browser and cannot be undone.

The browser keeps the last 60 runs, or fewer when they are long (the limit is 1,200,000 characters, roughly 40 Long Walks). Older runs are dropped. Copy the record out before then if you want to keep it.

## Validate

```
python3 validate.py my-runs.jsonl
python3 validate.py --strict my-runs.jsonl        # also reject fields the schema does not have
python3 validate.py --warnings my-runs.jsonl      # also list consistency warnings
python3 validate.py sample/synthetic-v2.jsonl
cat my-runs.jsonl | python3 validate.py -
```

The validator checks every run: required fields, types, ranges, that fork numbering and the end line's counts agree with the fork lines, and that a completed walk has the forks it should. Problems are listed per run with line numbers. The exit status is 0 when every run is valid and 1 otherwise.

Errors make a run invalid. Warnings do not. A warning marks a record that is well formed but does not add up under the game's scoring rules as read on 2026-12-11, for example a score that does not follow from the fork before it.

Exports from versions 2.0, 2.1 and 2.2 still pass, with `--strict` too. Every field added since is optional. The sample that shipped with version 2.2 was checked this way before it was replaced.

What is checked for version 2.3:

- `order` and `pay` must each be one of their two words, or null. Setting them outside the Long Walk is a warning.
- The forks of a Long Walk must come in the stage order its header gives.
- `idle` may be set only on a fork with no answer. The report counts the idle forks in a file.
- A run marked `excluded` is reported as invalid. The game does not export runs the player left out, so the mark means the file was made some other way.

Not checked: that the lights on each fork match the pay rule.

## Merge

```
python3 merge.py exports/*.jsonl --out pooled/pooled.jsonl
```

This writes `pooled/pooled.jsonl` and `pooled/manifest.json`. It validates every run, drops invalid ones, removes exact duplicates (same run id and same content), strips every field the schema does not have, and gives each input file a random contributor code such as `c4k9x2p`, stored in each run header as `contrib`.

What it guarantees:

- No file name, path or input order reaches either output file. Runs are written sorted by the random code. The console report says "input 1", "input 2" and does not print names.
- The contributor code comes from the operating system's random source. It is not computed from the file name or contents. Running the merge twice gives different codes.
- No value is rounded or coarsened. A fork line the game wrote comes out byte for byte as it went in, unless a field outside the schema had to be stripped from it.
- The manifest holds counts only: runs by mode, fork lines by stage, first and last day, schema number, game versions, how many runs were dropped and why. It also counts Long Walks by `order` and by `pay`, and fork lines flagged idle. Walks from before version 2.3 are in neither count.
- Fork lines flagged idle stay in the pooled file, with the flag. The run's fork counts depend on them. A run marked `excluded` is dropped and counted apart from invalid runs.

Three refinements keep one code meaning one contributor. Two files that contain the same run came from the same browser and share a code. A file that was already pooled keeps its contributors apart, each with a new code. Synthetic runs are grouped by simulated player.

What it does not do: it keeps no list of which code came from which file, so a contributor cannot later be found by their code. A contributor who still has their export can be found by its run ids, which are kept. It also does not coarsen the device and session fields listed above. Whether any of them should be coarsened or removed before a release is an open question below.

## Simulate

```
python3 simulate.py --describe
python3 simulate.py --out sample/synthetic-v2.jsonl             # rebuilds the sample exactly
python3 simulate.py --players 10 --walks 8 --seed 3 --out mine.jsonl
python3 simulate.py --players 10 --walks 8 --u 0.2 --out slope.jsonl   # chase bound depends on time available
python3 simulate.py --pay-calibration                           # lights per walk under streak pay and flat pay
```

The simulator runs drift-diffusion players through the Long Walk under the game's rules: the same stages, strengths, time limits, chase and scoring. The rules are imported from `../env/driftlight_env.py`.

It follows version 2.3. A simulated player's first walk has the meadow, then the calm stage, then the chase, with streak pay. Later walks take the four kinds (calm first or chase first, streak pay or flat pay) in a shuffled cycle of four. Each fork's direction is a coin flip, and each stage has six forks at each of the five strengths. Flat pay is 2.5 times the base. Every header carries `order` and `pay`.

Each simulated player has four numbers, drawn once:

| Number | Distribution |
|---|---|
| `k` | lognormal, median 10, sigma 0.35, clipped to 4 to 25 |
| `A1` | lognormal, median 0.90, sigma 0.25, clipped to 0.45 to 1.60 |
| `A2` | `A1` x (1 - flex), where flex is normal with mean 0.25 and sd 0.15, clipped to -0.15 to 0.55; `A2` is at least 0.30 |
| `tR` | normal, mean 0.36 s, sd 0.05 s, clipped to 0.25 to 0.50 |

These are round numbers chosen to span plausible play. They are not estimates from people.

Every synthetic run says so in its header:

```
"synthetic":{"is_synthetic":true,"generator":"dataset/simulate.py","release":"synthetic-v2","seed":20261210,"player":"p001","model":"ddm4","params":{"k":11.572,"A1":0.749,"A2":0.73,"tR":0.374}}
```

Run ids of synthetic runs start with `syn`, and every fork has `"input":"sim"`. The sample was made with seed 20261210 and produces the same bytes under Python 3.9 and 3.14 (SHA-256 beginning `a7f3aca1`). It is written in the layout of game version 2.3. Its release tag is `synthetic-v2`, because the rules it follows changed; files with the old tag `synthetic-v1` still validate.

With `--u` the chase bound of every simulated player depends on the time available, as described under "The time-available term" below. The marker then says `"model":"ddm5"` and carries `u`.

The synthetic players are much simpler than people. They never tire, learn, lapse, press early, pause, look away or quit, so the sample has no idle forks. They do not react to the order of the stages or to the pay rule. Their four numbers never change. Their reaction times fall on a 50 ms grid plus `tR`. The sample has Long Walks only, on one nominal 60 Hz desktop screen, with no shadow. It is for testing tools and rehearsing an analysis. It says nothing about how people play.

### How flat pay compares with streak pay

The game sets flat pay at 2.5 times the base so that a typical walker earns about the same under both rules. `python3 simulate.py --pay-calibration --players 1000 --seed 23` scores the same simulated walks under each rule. Total lights per walk, 2,000 walks per group, no meadow, half of them calm first:

| Players | Rule | Median | Middle half | 5th to 95th percentile |
|---|---|---|---|---|
| `k` 8 to 14, `A1` 0.6 to 1.1 | streak | 1,298 | 1,074 to 1,588 | 812 to 2,054 |
| | flat x 2.0 | 1,157 | 1,103 to 1,205 | 1,017 to 1,267 |
| | flat x 2.5 (the game) | 1,451 | 1,387 to 1,509 | 1,288 to 1,582 |
| The game's test walker (`k` 12, `A1` 1.0, `A2` 0.6, `tR` 0.33) | streak | 1,547 | 1,284 to 1,828 | 1,007 to 2,224 |
| | flat x 2.0 | 1,214 | 1,176 to 1,250 | 1,115 to 1,291 |
| | flat x 2.5 (the game) | 1,522 | 1,476 to 1,565 | 1,403 to 1,616 |

What this shows:

- For the game's test walker the medians are equal at a multiplier of 2.55, so 2.5 is right for that walker (2 percent low).
- For the wider group the medians are equal at 2.24. At 2.5 the flat median is 12 percent above the streak median.
- No single multiplier is right for everyone. Streak pay rewards skill more steeply. In a second, one-off run of 2,400 walks the equal-median multiplier ran from about 2.0 for the weakest players of this group (`k` under 10 and `A1` under 0.77) to about 2.6 for the strongest (`k` 12 or more and `A1` 0.93 or more).
- Order makes little difference to lights: 1,305 calm first against 1,292 chase first under streak pay.
- The spread differs a great deal. Streak pay gives a wide range of totals and flat pay a narrow one.

What it does not show: how people respond to either rule. Simulated players play the same way under both. Lights from the two rules are not on one scale, and `fit.py` does not compare them.

## Fit your own decision model

```
python3 fit.py my-runs.jsonl
python3 fit.py my-runs.jsonl --by run             # one fit per Long Walk
python3 fit.py pooled/pooled.jsonl --csv players.csv
python3 fit.py my-runs.jsonl --avail              # also fit the time-available term
python3 fit.py sample/synthetic-v2.jsonl
python3 fit.py --recovery
python3 fit.py --avail-recovery --jobs 8          # test the time-available term on simulated players
```

`fit.py` fits the same model the game fits, with the same method: it summarises the answered forks of the calm stage and the chase by strength, then finds the `k`, `A1`, `A2` and `tR` that best explain the share of right turns and the mean reaction time in each cell. The model is the standard drift-diffusion account of this task; the reference is in the first comment of `js/model.js`. The Python code was checked against the game's own code (`js/model.js` at version 2.3, run under Node) on the same forks: the 40 simulated players of the sample, the whole sample pooled, and 40 single walks. The largest relative difference was 4e-14, and the creature was the same every time.

Forks flagged `idle` are never used, and neither is a run marked `excluded`.

One difference from the game is deliberate. Since version 2.3 the game's reading of a player pools the last five walks from per-walk summaries, with each mean reaction time rounded to the millisecond. `fit.py` pools the forks themselves. On the sample the two differ by at most 0.13 percent.

`driftlight_starter.py` is the same fit in one short file with no imports from this folder, written to be read. It pools every Long Walk in one export and prints a table by swarm strength, the four numbers with rough intervals, and the creature. When the export holds walks of both orders or both pay rules it also prints them side by side. Run it with `python3 driftlight_starter.py my-runs.jsonl`. It must agree with `fit.py --by all --seed 1` to a relative difference of 1e-9, and `fit.py --selftest` checks that on the sample, for the pooled fit and for the tables by order and by pay. The measured difference is zero.

By default `fit.py` pools all of a player's Long Walks into one fit, which is steadier than a fit to one walk. It prints each number with a rough 95 percent interval from 200 bootstrap redraws, and `--csv` writes one row per player. The Deep Wood and Today's Path are not fitted.

### By order and by pay

When a player's walks include both orders, or both pay rules, `fit.py` prints the two side by side: the number of walks, the share of right turns and the median reaction time in each stage, and the four fitted numbers. By default it does this for up to three players. `--kinds each` prints it for every player, `--kinds off` for none, and `--by all` pools everyone into one comparison.

Three kinds of walk are left out of these tables:

- walks from before version 2.3, which do not say their order or pay;
- the first walk, the one with the meadow. It is always calm first with streak pay, and it is practice as much as measurement;
- walks not walked to the end.

Order and pay are crossed, so each side of a comparison by order holds walks of both pay rules, and the other way round. The script prints that mix under each table.

With fewer than five walks on either side the script prints "Too few walks to compare". The reason is measured. Take one simulated player, who does not react to order or pay at all. Fit two separate sets of that player's walks. The two fits still differ:

| Walks in each set | Difference in `A1` that 1 pair in 10 exceeds | The same for `A2` |
|---|---|---|
| 2 | 22% | 23% |
| 5 | 12% | 14% |
| 10 | 8% | 9% |
| 20 | 7% | 7% |

This is from 300 simulated players per row (`kind_noise` in `fit.py`, one player per call, seeds 9000 to 9299). The script prints the matching line under each table, so a reader can see how large a difference chance alone makes.

A player has five counted walks of each order, and of each pay rule, after eleven or twelve walks in all.

What this does not give: a test of whether a difference is real. The tables put numbers side by side and state how much chance moves them for a simulated player. People change from walk to walk and simulated players do not, so for people the chance differences are likely to be larger. That was not measured. Lights are not compared across pay rules, because the two rules pay differently by design.

### The time-available term (`fit.py --avail`)

In the chase the dark closes in while the swarm is shown, so every fork has its own deadline. The record keeps it as `avail`: the seconds the player had when the swarm appeared. In 300 simulated walks `avail` ran from 0.8 to 2.9 seconds (5th to 95th percentile), with a median of 1.8. The game fits one bound for the whole chase. `--avail` adds a fifth number, `u`, and lets the bound follow the time available:

```
chase bound at a fork = A2 x exp(u x (avail - 2 seconds))
```

`u` is the change in the bound per second of time available, on a log scale. `u` = +0.2 means a bound about 18 percent lower for each second less. `u` = 0 is the game's model. `A2` becomes the bound with 2 seconds available. All the chase forks of a player's walks are pooled, and `u` is fitted together with the other four numbers.

**Why this form.** The published work in the project's research notes (Katsimpokis and others 2020, Murphy and others 2016) describes two effects of time pressure. A deadline makes the bound fall during a decision. A cue about speed shifts its level. The record has one `avail` per fork and a few hundred chase forks per player at best. That is enough to ask whether the level follows `avail` from fork to fork. It is too little to see the bound fall within a fork, which the notes put at thousands of forks per person. So the term is a slope of the level on `avail`.

The slope is on the log of the bound, not on the bound itself, for three reasons. The fit already searches the log of `A2`. The bound can never go below zero. And `u` reads as a share, like the game's "flex". For small `u` the two forms agree. In a prototype test a linear slope found real slopes and false ones as often as this one did, so recovery did not decide between them.

**The cut-off.** A chase fork ends when the dark arrives. Slow decisions on short forks are missing from the reaction times, because they end as "caught". A fit that ignores this sees short forks as fast forks and reports a slope that is not there. `fit.py` uses, for each fork, the model's decision time cut off at that fork's deadline, and it counts each caught fork as evidence too. The self-test checks the cut-off formula against 3,000 decisions simulated step by step.

One more choice keeps false alarms down. The spread of each fork's reaction time is taken from a first fit with `u` = 0 and then held fixed. So `u` is judged from how mean time, accuracy and catches move with `avail`. When the spread was allowed to move with `u`, a prototype called a true zero non-zero for 13 percent of simulated players.

**What the simulator shows.** The players below have a known slope. The command is `python3 fit.py --avail-recovery --players 240 --walks 1,2,3,5,10,20,40 --slopes 0,0.05,0.1,0.2,-0.1 --seed 11 --jobs 9`, 240 simulated players per cell. It took about half an hour on ten cores.

How often the fitted slope has the right sign, and how often a true zero "looks non-zero" (the gain in fit passes the usual 1-in-20 line):

| Walks pooled | True 0: looks non-zero | True +0.05: sign right | True +0.1: sign right | True +0.2: sign right | True -0.1: sign right |
|---|---|---|---|---|---|
| 1 | 3% | 64% | 71% | 86% | 67% |
| 2 | 2% | 65% | 78% | 93% | 73% |
| 3 | 3% | 68% | 85% | 95% | 81% |
| 5 | 4% | 71% | 88% | 98% | 85% |
| 10 | 4% | 82% | 97% | 100% | 95% |
| 20 | 3% | 91% | 98% | 100% | 98% |
| 40 | 3% | 95% | 100% | 100% | 100% |

How often a real slope "looks non-zero", and how far the fitted slope strays when the true slope is zero:

| Walks pooled | True +0.05 | True +0.1 | True +0.2 | True -0.1 | True 0: fitted slope, 5th to 95th percentile |
|---|---|---|---|---|---|
| 1 | 5% | 5% | 16% | 6% | -0.43 to +0.58 |
| 5 | 8% | 20% | 64% | 15% | -0.14 to +0.15 |
| 10 | 16% | 35% | 85% | 34% | -0.11 to +0.10 |
| 20 | 19% | 58% | 99% | 62% | -0.07 to +0.07 |
| 40 | 35% | 88% | 100% | 86% | -0.04 to +0.06 |

For scale: across the usual range of `avail`, 0.8 to 2.9 seconds, a slope of 0.05 is a bound 10 percent lower at the short end than at the long end. A slope of 0.1 is 19 percent and 0.2 is 34 percent. A simulated player's chase bound is on average 25 percent below its calm bound.

What this shows:

- **One walk is not enough.** With one walk and no real slope the fitted slope runs from -0.4 to +0.6. Even a slope of 0.2 has the wrong sign one time in seven.
- **Walks needed for the right sign 9 times in 10:** 2 walks for a slope of 0.2, 6 to 8 for a slope of 0.1 in either direction, about 20 for 0.05.
- **Walks needed to tell a slope from zero in one player** are many more: between 10 and 20 for 0.2, a little over 40 for 0.1, and far more than 40 for 0.05. Forty walks is more than most people will play. A small slope cannot be shown in one player.
- **A true zero rarely looks non-zero:** 2 to 4 players in 100, at every number of walks. A second run of 120 players gave 5 and 6 in 100. The line is meant to give 5.
- **Ignoring the cut-off fakes a slope.** The same fit without the cut-off reads a true zero as +0.08 to +0.13. It then "looks non-zero" for 24 percent of players at 5 walks, 38 percent at 10 and 63 percent at 40. It reads a true -0.1 as zero.
- **The estimate is nearly unbiased with the cut-off.** From two walks on, the median fitted slope was within 0.03 of the truth in every cell. With no true slope the median was +0.02 at one to three walks and +0.01 at five. Pooling many players would not remove that, so a pooled slope under about 0.03 should not be read as real.
- **The 50 ms steps of the simulator are not the reason it works.** A one-off check with a simulator that steps every 2 ms gave the same picture at 10 walks: a false-alarm rate of 2 percent, and median fitted slopes of +0.20 and -0.20 for true slopes of +0.2 and -0.2.
- **The printed range is about right.** The rough 95 percent range for `u` held the true slope for 94 to 97 percent of simulated players (120 players, 5 and 10 walks, true slopes 0 and 0.2).
- **It also repairs `A2`.** With the term, `A2` read 1 percent low at 10 walks. The four-number fit read it 7 percent low on the same walks.

What the term measures: whether, across one player's chase forks, the bound was higher when more time was available.

What it does not measure:

- **Why.** Nobody sets `avail`. It follows from the player's own last answers: slow and wrong answers shorten the next fork. A player who has a careless stretch gets short forks and low bounds together, and that looks like a slope.
- **Whether the bound falls within a fork.** Simulated players whose bound has no slope of this kind, but falls toward zero as the dark arrives, were fitted with a median slope of +0.24 (time constant 1 second) and +0.15 (0.5 seconds) at 20 walks, and 92 and 75 percent of them "looked non-zero" (`--avail-recovery --tau 1.0`, 160 players). The term cannot tell the two apart.
- **Anything about people.** All of this is from simulated players, whose slope is exactly the form that is fitted. There is no data from people.
- **Other things that change with the time available.** The dark is drawn closer and a warning sound may play. If these change how well a player sees or how fast they press, the fit will put that into `u`.

`simulate.py --u 0.2` writes players with a known slope, for trying this out.

### How well it recovers known players

The simulator makes data from known numbers, so the fit can be checked. Stated tolerance: with five Long Walks pooled (about 300 answered forks), `k` within 30 percent, `A1` and `A2` within 25 percent, and `tR` within 60 ms, all four at once, for at least 85 percent of simulated players.

Measured with `python3 fit.py --recovery --players 60` (median error; median bias in brackets):

| Walks pooled | `k` | `A1` | `A2` | `tR` | All four within tolerance |
|---|---|---|---|---|---|
| 1 | 18% (+13%) | 12% (-7%) | 17% (-17%) | 52 ms (+52 ms) | 42% of players |
| 5 | 8% (+4%) | 5% (-1%) | 8% (-7%) | 28 ms (+28 ms) | 92% |
| 20 | 4% (+3%) | 2% (-1%) | 5% (-5%) | 22 ms (+22 ms) | 95% |

These were measured again on 2026-12-11 with the version 2.3 rules (walks of all four kinds, coin-flip directions).

On the sample in this folder (40 simulated players, 5 walks each): 6%, 4%, 9% and 31 ms, with 98 percent of players inside the tolerance.

What this shows:

- One walk is not enough. The fit from a single Long Walk is off by about 18 percent on `k`, 17 percent on `A2` and 52 ms on `tR` for a typical simulated player, and misses the tolerance more often than it meets it. This is why the game's reading of a player now pools the last five walks.
- Two biases do not go away with more walks. `A2` reads low, because the forks where the player was caught are the slowest decisions of the chase and the model never sees them. The time-available term, which takes those forks into account, read `A2` 1 percent low where the four-number fit read it 7 percent low. `tR` reads about 25 ms long, which matches half of one 50 ms step: the simulated player can only answer at the end of a step. In a one-off check with a simulator that steps every 2 ms the same fit read `tR` about 7 ms long, so most of this bias belongs to the simulator's grid. The first bias will apply to people too.
- The intervals are too narrow where there is bias. On the sample they contain the true value for 98 percent of players for `k`, 92 percent for `A1`, 62 percent for `A2` and 57 percent for `tR`. They also treat forks as independent and the player as unchanging, which real play will not satisfy.

Recovery was tested on simulated players only. It has not been tested on people, because there is no data from people.

## What the data is good for

- **Looking at your own play.** A player can fit their own model and see how their calm and chase bounds differ. Comparisons within one person on one device are the safest use, because the device's delays are the same on both sides.
- **Rehearsing an analysis before any human data exists.** The synthetic sample has known answers, so a pipeline that cannot recover them is broken.
- **A small evaluation study, if consented data ever exists.** A model or agent can be put through the same forks, with the same evidence and the same time pressure, and its stop-or-commit behaviour compared with a band of human behaviour and with the computable best policy. The comparison is of shape (does caution drop under pressure, and by how much), not of level.
- **Checking the stimulus.** The recorded evidence per step lets anyone confirm that the swarm behaved as designed, and replay the same evidence to another player or model.

## What it is not good for

- **Training data.** A two-choice task gives about one bit of choice and a few bits of timing per fork. Thirty players at 500 forks each is 15,000 forks. Four numbers per person capture most of the reliable structure.
- **Claims about people in general.** Players choose to play, choose when to stop, and choose whether to share. Nobody is sampled.
- **Estimates of one person from little data.** A Long Walk has 60 scored forks, 6 per strength and stage. See the recovery table above. The project's research notes estimate that one walk shows a large calm-to-chase change in reaction time at about three times its noise, and the matching change in accuracy at less than one times its noise.
- **Comparing reaction times or `tR` across people or devices.** Screens, input devices and browsers add different delays, and those land in `tR`. Touch and keyboard differ by tens of milliseconds.
- **Separating the chase from practice and fatigue with few walks.** Before version 2.3 the calm stage always came first, so every difference between the stages was also a difference between the first and second half of a walk. Since version 2.3 the order varies from the second walk on, and `fit.py` shows the two orders side by side. That comparison needs at least five walks of each order from one player before it means anything. A player's first walk is still always calm first, and the practice forks appear on that walk only.
- **Reading a time-available slope from a few walks.** One walk cannot show one, and a small slope needs more walks than most people will play. The table under "The time-available term" has the numbers.
- **Comparing lights between a streak walk and a flat walk.** The two rules pay on different scales. They were matched for one simulated walker, not for everyone.
- **Explaining single choices from the evidence.** At low strength the player's own noise is far larger than the noise in the lights (about 25 times the variance for a typical player, by the project's research notes), so the recorded evidence predicts little about any one answer.
- **Anything about health, ability or character.** Reaction-time patterns vary with age, tiredness and many other things. Nothing here is a test, and the creature a player is shown is a description of one walk.
- **Treating all runs as the same condition.** Some runs have a shadow walker on screen and some do not, sound may be on or off, a Long Walk can start in either wood and pay in either way, and the three modes have different rules. The record says which, and an analysis has to use it.

## Known limits of browser reaction-time data

- **The screen.** The picture changes only when the screen refreshes, every 16.7 ms at 60 Hz, and screens add their own delay, which the browser cannot see. The recorded onset is when the game drew the swarm, not when light reached the eye.
- **The input device.** Keyboards, mice and touch screens each add a delay that differs between devices and can reach tens of milliseconds. When `clock` is `"now"` the time was read when the browser handled the press, which adds more.
- **The browser.** Browsers round their clocks, and the recorder rounds to 1 ms. The project's research notes cite reports of an added lag of roughly 25 to 45 ms in online studies, with a trial-to-trial spread of 5 to 10 ms. Those figures were not checked for this kit.
- **Slow frames.** When a frame takes longer than 50 ms the game clock falls behind the wall clock, so the reaction time is longer than the evidence shown. `fmax` and the length of `ev` reveal these forks, and `validate.py --warnings` lists them.
- **Interruptions.** A fork interrupted by a pause or a hidden tab is shown again and counted in `restarts`. What the player saw before the interruption is not kept. Since version 2.3 two unanswered forks in a row pause the game, and both are flagged `idle`. One unanswered fork alone is not flagged, so a player who looks away for a single fork leaves an ordinary timeout or caught fork in the data.
- **Fast guesses.** Answers under 150 ms are rejected and logged in `soon`. Guesses slower than that are in the data as ordinary answers.
- **Cut-off decisions.** Decisions slower than the time available end as timeouts or as being caught and have no reaction time. The four-number fit ignores this, which is the source of the `A2` bias above. The time-available term (`fit.py --avail`) takes it into account.
- **The shadow and its cue.** From version 2.1 a run can show a shadow walker and its score beside the player. From version 2.2 the shadow also shows the moment it decides, with a flare, a step toward the fork and a sound, and a player can follow a guide in order to copy its tempo. Both can change when a player answers. An analysis of natural decision time should use runs whose header has `shadow` null, or model the cue using `ctx.shrt`, the time at which it showed on each fork.
- **The setting.** Nothing is known about attention, distance from the screen, lighting, or whether the same person played every run in a file.

## Not decided yet (needs the project owner's sign-off)

Nothing below has been decided or built. Each item is a question for the project owner. The legal points are from the project's research notes (`research/trace-design.md`, section 6), are partly recalled and not checked, and are not legal advice.

### 1. Whether to accept contributed runs at all, and where

The game has no upload and the design rule is that nothing leaves the browser. Any contribution would be a player choosing to send their own export.

- Option: do not accept runs. The kit then serves players looking at their own data and tests on synthetic data.
- Option: accept files handed over directly by people the owner knows. This is still collection. The receiver holds behavioural data from identifiable senders and needs consent wording even for ten friends.
- Option: accept files through a public route such as a form or a repository. This needs everything below, plus a named contact, a privacy notice, a way to delete, and a retention rule.

Open: which option; who receives files; where pooled data is stored; whether raw exports are deleted after pooling.

### 2. Consent wording

DRAFT. Not approved, not in use, not reviewed by a lawyer.

> **Sharing your Driftlight runs (DRAFT)**
>
> You are about to send a file of your Driftlight runs to [who is collecting, with a contact address].
>
> **What is in the file.** Every fork you walked: what the lights showed, which way you turned, how long you took to the millisecond, and your score, streak and flames at the time. Also the day and hour of each run, how many runs this browser has started, and facts about your screen and input: picture size, pixel ratio, refresh rate, touch or desktop, sound on or off. If you raced your shadow, the model fitted to your earlier walk is in the file too.
>
> **What is not in the file.** Your name, email, account, location or IP address. But we will know who sent it, and screen details with dates can narrow down a device.
>
> **What we would do with it.** Please agree to each use separately. You can agree to some and not others.
>
> - [ ] Research on how people make decisions under time pressure.
> - [ ] Training or testing machine-learning models.
> - [ ] Release as part of an open dataset under [licence], which anyone may download and use.
>
> **What cannot be undone.** Once data is released openly it cannot be recalled, and a model trained on it cannot be untrained. If you withdraw, we stop using your runs from then on and remove them from future releases.
>
> **How to withdraw.** Send [contact] the run ids from your file, or the file itself. We do not keep a list linking you to your runs, so we cannot find them without it. Keep a copy of your file.
>
> **Your choice.** Sharing is voluntary. The game is the same whether you share or not. There is no reward for sharing.
>
> **Age.** [Statement to be decided. See the age question below.]
>
> **How long we keep it.** [Retention period.]
>
> Consent text version: [version, to be stored with each contributed file].

Open: who the collector is; whether each of the three uses is wanted at all; whether to keep a private list so withdrawal does not depend on the contributor's own copy; how consent is recorded.

### 3. Licence for pooled data

No recommendation is made here.

**CC0.** The owner gives up all rights in the data as far as the law allows, and anyone may use it for any purpose without credit. It is the simplest for reuse and for combining with other datasets, since no credit chain has to be carried. It also means nobody is required to cite the project or to pass on this data card and its warnings. It cannot be withdrawn once given.

**CC BY 4.0.** Anyone may use, share and adapt the data for any purpose, including commercial use, if they give credit, link to the licence and say whether they changed it. The credit requirement keeps a trail back to the data card. It adds a small duty for every user, which can pile up when many datasets are combined. It cannot be withdrawn either.

Neither licence limits what the data is used for, including model training. Neither settles privacy or consent: a licence covers the owner's rights in the data, not the contributors' rights under data-protection law.

### 4. Age

The game's look, with creatures to collect and a pixel-art forest, will attract young players. Behavioural data from children needs a decision before any collection, because children's privacy rules in several places require a parent's verifiable consent below a set age (13 in some laws, up to 16 in others), and a self-declared "I am 18 or over" tick box is the practical route and a weak one.

Open: whether to accept contributions only from adults; how age is stated or checked; what happens to a file later found to come from a minor; whether the recorder itself needs a visible off switch for young players, separate from any collection.

### 5. What the hosting platform's terms allow

The game is published as a hosted page on a third-party platform, and since version 2.1 it reads the maker's mark from that platform's storage. Before anything is collected or released, someone needs to read the platform's terms and its rules for published pages and answer:

- Do the terms allow a published page to keep a research-grade record in the visitor's local storage, and does the page need to say more than it does now?
- Do they allow asking visitors to send data elsewhere, or linking to a collection form?
- Who can read the stored maker's mark, and is publishing a person's fitted model there within the terms?
- Do the terms set an age limit for visitors, and does it settle or complicate question 4?

This check has not been done.

### 6. Smaller open points

- Whether to coarsen or drop any device or session field (for example `hour`, `nth`, screen size, the `shadow` model) before a release. `merge.py` changes none of them.
- Whether runs that show the maker's shadow should be released at all, since each carries the maker's fitted model.
- Whether an ethics review applies. If the work is presented as research, or anyone involved is a student or employee of a university, that university's ethics board may have a say. The notes advise checking before collecting, not after.
- Whether to hold back part of any released data as a private test set.
