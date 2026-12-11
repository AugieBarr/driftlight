# Driftlight v2: design and module contract

Driftlight is a pixel-art browser game built on the random-dot motion task. A swarm of
lights drifts left or right; the player turns the way it drifts. Underneath, the game
fits a drift-diffusion model to the player's choices and reaction times.

v1 was a single-file prototype (kept at `dev/v1-prototype.html`). v2 is a full game:
three modes, missions, ranks, unlocks, a creature codex, a daily path, music, and a
local trace recorder. It ships as a multi-file Claude artifact (plain HTML, CSS and
classic scripts; no build step, no libraries).

## Hard rules for every module

- Classic scripts only. Each file is `(function(DL){ 'use strict'; ... })(window.DL = window.DL || {});`
  and attaches one namespace (`DL.art`, `DL.audio`, `DL.meta`, ...). No ES modules, no bundler,
  no external libraries, no network requests, no remote images or audio. Fonts come from the
  Google Fonts link already in `index.html`.
- The page runs in a sandboxed frame: no `alert/confirm/prompt`, no downloads, clipboard writes
  only inside a click handler with a caught failure, audio only after a click, `localStorage`
  may throw. Never navigate, never open windows.
- Own only your files (listed per module). Do not edit another module's files. If you need a
  change in someone else's file, say so in your final report.
- Every other module may be missing or half-built while you work. Guard every cross-module
  call (`DL.audio && DL.audio.sfx('x')`) so your module never throws when a sibling is absent.
- Original work only. Any reference to another game or film describes a mood at most: no copied
  characters, melodies, sprites, names or assets.
- No personal data, no analytics, nothing leaves the browser.
- Respect `prefers-reduced-motion` (no shake, no flashing, slower fades).
- Target 60 fps on a mid-range phone. The game canvas is low-resolution and scaled up with
  `image-rendering: pixelated`.
- Text on the page is plain and short. No em dashes. Sentence case for body text, caps for
  pixel-font labels.

## The game

### Modes

| id | Name | Shape | Ends when |
|---|---|---|---|
| `walk` | The Long Walk | 5 teaching forks (meadow), 30 calm forks (wood, three flames), 30 chased forks (hollow) | all forks done; gives the creature reading |
| `deep` | The Deep Wood | endless, chased from the first fork, three flames; the swarm gets one step fainter every 6 forks, a mistake eases it one step for the next 2 forks, and a flame returns every 10 forks | flames reach zero |
| `daily` | Today's Path | 24 forks, the same strengths and directions for everyone on that calendar day, 3 s per fork, no lives | all forks done; first attempt of the day is the scored one |

`deep` unlocks after the first finished `walk`. `walk` and `daily` are open from the start.

### Score

Lights caught. A right turn pays lights; streaks of 4 raise a multiplier up to x5; in chased
forks faster right turns pay more; in `deep` fainter swarms pay more. At x5 the run is in
"fever" (art and music respond).

### Creatures (the reading)

Nine creatures on a 3 by 3 grid: patience in calm (low, mid, high) by what the chase did to
the bar (lowered it, held it, raised it).

| | lowered | held | raised |
|---|---|---|---|
| high patience | CAT | OWL | TORTOISE |
| mid patience | OTTER | STAG | HERON |
| low patience | HARE | FOX | SPARROW |

Names, one-line descriptions and unlock hints live in `DL.CREATURES` (core.js).

### What brings a player back (design intent)

Mostly practitioner evidence, so treated as bets: three visible missions at a time; a rank
ladder with a visible next unlock whose content is a surprise; a best score shown during the
run; medals per mode; a daily path with a spoiler-free share string; a creature codex filled
by playing in different styles; one-key restart. Deliberately excluded: streaks that punish a
missed day, countdown offers, random loot, fake near-misses, guilt copy, fake other players.

## Files and owners

| File | Owner | Purpose |
|---|---|---|
| `index.html` | lead | shell markup, loads everything |
| `css/base.css` | lead | tokens, layout, HUD, shared UI kit, results page |
| `js/core.js` | lead | `DL` bus, rng, save store, constants, creature text |
| `js/model.js` | lead | drift-diffusion fit, creature classifier |
| `js/trace.js` | lead | local trace recorder and export |
| `js/game.js` | lead | modes, trial loop, scoring, HUD, input, results |
| `js/art.js` | art | palette, scenes, sprites, icons |
| `js/audio.js` | audio | music and sound effects |
| `js/meta.js`, `css/meta.css` | meta | missions, ranks, unlocks, codex, stats, daily, hub and summary screens |
| `js/science.js`, `css/science.css` | lead | The Science panel (2.4): five tabs whose text lives in `#science-src` in `index.html`, the diagrams, and the ten-trial lab copy. Exposes `DL.science = { html, mounted, tab, lab }`; meta shows it as `PANELS.science` and leaves it out when the module is absent. Records nothing. |
| `js/page.js` | lead | 2.4: the picture (`#screen`, canvas with `object-fit: cover`) fills the window by CSS. Everything drawn over it (score bar, the two answer buttons, pops, toasts, cards, menus) lives in `#ui`, which this file lays out at a design size of 880 by 550 and scales up with a transform on larger windows; it is never scaled down. It sets `#screen.menu` while the menu overlay has content (the score bar and answer buttons hide), sizes the control bar (`#rail`, a strip across the top at every size), and runs the full-screen button. `layout()` in `js/game.js` picks the canvas size to match the box within 160 to 380 by 150 to 300. |
| `dev/*` | anyone | test pages, one per module, named after the module |

### The opening and the dragon (2.4)

- `beginIntro(after)` in `js/game.js` plays a 3.9 second scene in the meadow: the walker strolls in, a dragon crosses the sky, the walker jumps with a mark over its head, then runs up the path to the fork and the picture fades. It runs once, before a player's first Long Walk from this version on (`settings.seen.intro`), and again from How to Play (`DL.game.intro()`). Any key or tap skips it; with reduced motion it is not shown.
- It plays before the first stage begins. No fork is on screen, nothing in it is timed, and nothing is recorded.
- Eight right in a row brings the dragon across low, once a run (`G.glimpse`, one second). It starts as the answer lands; the next swarm cannot appear for at least 1.04 s, so it is never on screen during a fork.
- One walk shape (late 2.4): `nextWalk()` always returns `{first, order:'calm-first', pay:'streak', fixed:true}`. The shuffled cycle of four kinds from the 2.3 contract below is gone, because nothing is collected across players. Cost: the chase always comes second, so a difference between the two patience numbers can be partly practice or tiredness. `start()` still takes `opts.order` and `opts.pay` for tests; the hub's "Tonight" line and the result card's order line show only for those. Record fields `order` and `pay` are still written.
- `#screen.stim` is set for as long as a swarm is showing and hides the mission and rank banners (`#toasts`), which last 2.6 s and would otherwise sit over the top of the hollow into the next fork. The longer pop banners last 1 s, under the shortest gap between forks (1.04 s).
- `#screen.cine` hides the score bar and answer buttons during the opening and the dawn, so the sky is clear for the dragon.

Script order in `index.html`: core, model, trace, maker, art, audio, science, meta, game, page.

## core (lead): what every module can rely on

```js
DL.on(name, fn)            // subscribe; returns an unsubscribe function
DL.emit(name, payload)     // synchronous; a throwing listener is caught and logged
DL.rng(seed)               // seeded generator: () => float in [0,1)
DL.save.get()              // the save object (see schema), never null
DL.save.update(fn)         // fn(save) mutates it; writes to localStorage (errors swallowed)
DL.reduced                 // boolean, prefers-reduced-motion
DL.CREATURES               // { OWL:{name:'The Owl', line:'...', hint:'...'}, ... } nine entries
DL.MODES                   // { walk:{name,blurb}, deep:{...}, daily:{...} }
DL.MEDALS                  // { walk:[bronze,silver,gold,moon], deep:[...], daily:[...] } score thresholds
DL.todayKey()              // 'YYYY-MM-DD' in the player's local time
```

### Save schema (`localStorage['driftlight.v2']`)

```js
{ v:2,
  settings:{ music:0.6, sfx:0.8, muted:false },                 // lead
  runs:[ {t,mode,score,forks,right,k,A1,A2,tR,beast} ],          // lead, last 40
  meta:{ /* everything in here belongs to the meta module */ }
}
```

The meta module owns `save.meta` entirely and defines its own shape inside it.
v1 data (`driftlight.v1`, `{runs:[...]}`) is migrated by core into `runs`.

### Events the game emits

| Event | Payload |
|---|---|
| `run:start` | `{mode, seed, practice}` (practice is true when today's scored daily attempt is already used) |
| `stage:start` | `{mode, stage, forks}` where stage is `learn`, `calm`, `chase`, `deep` or `daily` |
| `fork` | `{mode, stage, n, c, dir, choice, ok, rt, pts, streak, mult, flames, gap, score}` after every answered fork. `c` is swarm strength 0..1, `rt` in seconds, `n` counts from 1 in the run |
| `miss` | `{kind}` where kind is `timeout`, `caught` or `early` |
| `flame` | `{flames}` when a flame is lost or regained |
| `mult` | `{m}` when the multiplier changes |
| `fever` | `{on}` |
| `stage:end` | `{mode, stage, right, total, score}` |
| `run:end` | `{mode, seed, practice, grid, completed, score, forks, right, bestStreak, maxMult, flamesLost, caught, fastRight, hardRight, perfectCalm, durationS, fit, beast, prevBest}` where `fastRight` counts right answers under 0.6 s, `hardRight` counts right answers at strength 0.1 or lower, `fit` is `{k,A1,A2,tR}` or null, `beast` is a creature id or null, `prevBest` is the best score in that mode before this run, `grid` is the daily result per fork (2 right and under 0.7 s, 1 right, 0 wrong or too late; empty in other modes). In `daily` a fork that times out is emitted as a `fork` with `ok:false, choice:0, rt:3` |

### Events the meta module emits (others may listen)

`mission:done {id,text,stars}`, `rank:up {rank,title}`, `unlock {id,kind,name}`,
`medal {mode,tier}`, `best {mode,score,prev}`, `codex:new {id}`.

## art (`js/art.js`)

Mood: a long summer day in a green valley. Lush layered greens, big cumulus clouds in a
clear blue sky, warm cream light, golden hour, a deep blue night that is never black, a
pink and gold dawn. Painterly background feeling rendered as pixel art: hue-shifted ramps
(shadows lean blue-green, lights lean yellow), soft dithering between bands, big simple
shapes. Everything is drawn by code; there are no image files.

Geometry passed in by the game on every call:
`geo = {W,H,cx,hy,sy,R,forkY,ty0}` in canvas pixels. W is 160..380 and H is 150..300
(desktop is about 320x200, a phone is about 187x234). `hy` horizon, `(cx,sy)` swarm centre,
`R` swarm radius, `forkY` where the path forks, `ty0` where the walker stands.
The path runs from the bottom centre up to `(cx,forkY)`, then branches to
`(cx - .46W, .52H)` and `(cx + .46W, .52H)`. Keep that geometry; the walker animation uses it.

```js
DL.art.BIOMES    // ['meadow','wood','hollow','dawn','rain','snow'] with DL.art.BIOME_INFO[id] = {name, groveColor}
DL.art.makeScene(biome, geo, rng, prev, progress)
    // returns an opaque scene. Called at every fork, so scenery changes as the player walks.
    // prev is the previous scene or null: carry sky, clouds and far hills over so it reads as
    // one continuous journey. progress is 0..1 through the current stage: use it to move the
    // light (meadow: afternoon; wood: golden hour sliding to dusk; hollow: deepening night).
DL.art.drawBack(ctx, scene, t, fx)     // sky, clouds, hills, trees, ground, the grove, the forked path
DL.art.drawWalker(ctx, x, y, frame, o) // o = {moving, cloak, lantern, glow:0..1}; (x,y) is the feet
DL.art.drawFront(ctx, scene, t, fx)    // near foliage, weather, the Hollow rising from the bottom
DL.art.CLOAKS    // [{id,name,swatch}] at least 5, first is the default
DL.art.LANTERNS  // [{id,name,swatch}] at least 6, first is the default
DL.art.creatureSVG(id, scale)          // SVG string, crisp edges, for the nine creature ids
DL.art.icon(name, scale)               // SVG string. names: jar, flame, flameOut, star, starOff,
                                       // medalBronze, medalSilver, medalGold, medalMoon, lock, check,
                                       // lantern, leaf, sun, moon, note, noteOff, arrowL, arrowR, eye
DL.art.PAL                             // the master palette, name -> hex
```

`fx = {chosen:-1|0|1, ok:true|false|null, threat:0..1|null, fever:0..1, dawn:0..1}`.
`ok` is null outside feedback; when true, light the chosen branch warmly; when false, show the
chosen branch as the wrong way (cool, dim). `threat` is how close the Hollow is (null when no
chase): a tide of dark violet mist with small pale eyes rising from the bottom edge, covering
at most the bottom 40 percent at threat 1. `fever` warms and brightens the scene a little.

The grove is the one fairness rule. The swarm is drawn by the game, between `drawBack` and
`drawWalker`, as pale gold pixels (`#fff3b8` with a soft `rgba(255,200,90,.42)` cross).
`drawBack` must paint a dark, flat backdrop behind it in every biome: the shade under a great
tree. Within radius `R+2` of `(cx,sy)` use one colour (`scene.groveColor`, relative luminance
0.06 or lower, a deep green, teal or indigo) with no animation and no texture stronger than a
faint static dither. `drawFront` draws nothing inside radius `R+2` (rain and snow fall outside
the canopy). The grove should still look like part of the picture: a big tree whose canopy
shadow is the stage.

Performance: `makeScene` plus the first `drawBack` in 6 ms or less; later frames 2 ms or less.
Pre-render static layers to an offscreen canvas in `makeScene` and animate only cheap things
(cloud drift, grass shimmer, a few motes outside the grove).

Sprites: the walker is a small original figure carrying a lantern (about 13x15 px, two walk
frames). Creatures are original 16x16 to 24x24 portraits in one consistent style.

## audio (`js/audio.js`)

Style: bright, melodic, layered chip-synth adventure music in the spirit of 2D sandbox
adventure soundtracks: pulse and triangle leads, plucky arpeggios, a warm bass, light drums
from noise, a touch of delay. Original melodies only. Everything is synthesized with the Web
Audio API; no samples, no files.

```js
DL.audio.unlock()            // call from a click or key handler; creates/resumes the AudioContext
DL.audio.music(name)         // 'title','meadow','wood','chase','deep','daily','dawn' or null; crossfade about 0.6 s
DL.audio.intensity(x)        // 0..1; brings layers in and out (drums, arps) without restarting the track
DL.audio.sfx(name, o)        // see list
DL.audio.volume({music, sfx})// each 0..1
DL.audio.mute(bool)
DL.audio._render(name, seconds) // test hook: Promise<{peak, rms}> from an OfflineAudioContext
```

Sound effects: `ui`, `start`, `right {streak}` (pitch climbs with the streak), `wrong`,
`early`, `timeout`, `flameOut`, `flameBack`, `caught`, `multUp {m}`, `fever`, `threat`
(a low pulse when the Hollow is close; the game calls it at most twice a second),
`mission`, `rankUp`, `unlock`, `medal {tier:0..3}`, `newBest`, `dawn`, `codex`.

Tracks loop seamlessly and run at least 16 bars with two sections so they do not grate.
`title` and `meadow` are calm and sunny, `wood` is gentle with a little wonder, `chase` and
`deep` are faster and driving (deep can be a variation of chase), `daily` is light and
focused, `dawn` is a short warm resolution that loops softly. Use a lookahead scheduler,
pause when the tab is hidden, never clip (master limiter, peak under 0.9), and keep music
quiet enough that sound effects read clearly over it.

## meta (`js/meta.js`, `css/meta.css`)

Owns progression and every screen that is not the run itself.

```js
DL.meta.init({overlay, toasts})  // overlay: element covering the game screen for hub, summary and panels
                                 // toasts: element inside the game screen for in-run toasts
DL.meta.showHub()                // title, play buttons per mode with best and medal, three missions, rank bar
DL.meta.showSummary(result)      // result is the run:end payload
DL.meta.hide()
DL.meta.unlocked(id)             // boolean; ids include 'mode:deep', 'cloak:<id>', 'lantern:<id>', 'biome:<id>'
DL.meta.equipped()               // {cloak, lantern, biome}
DL.meta.best(mode)               // best score so far, 0 if none
DL.meta.dailyDone()              // true if today's scored attempt is used
```

The game provides `DL.game.start(mode)` and `DL.game.showReading()` (scrolls to the creature
reading below the game, only meaningful after a walk). The meta module calls these from its
buttons. The game calls `showHub()` at boot and `showSummary(result)` at the end of each run.

Screens: hub; end-of-run summary (score against best, new-best flag, medal, missions moved,
rank bar filling, then one primary button that starts the next run, with Menu and, after a
walk, See your reading as secondary); codex (nine creatures, silhouettes until met, how to
meet each as a hint); stats (totals, bests, sight over time from `save.runs`); wardrobe
(cloaks, lanterns, Deep Wood biomes); settings (music and effects volume, calls `DL.audio`);
your data (count of recorded runs from `DL.trace.count()`, a Copy button using
`DL.trace.exportText()`, a Clear button using `DL.trace.clear()`, and two sentences saying the
record stays in this browser unless the player copies it out).

Missions: three active at a time, mixed single-run and cumulative, worth 1 to 3 stars; stars
fill a rank bar; each rank has a title and unlocks one thing, shown as a locked silhouette
until earned. A new player should finish a mission and gain a rank in their first run.
Missions should push players toward different styles (fast, careful, long streaks, faint
swarms) because that is how the codex fills.

Daily: the share text has no link and no spoiler, for example
`Driftlight 2026-12-10  1,840` then three rows of eight squares (yellow for right and fast,
green for right, black for wrong). Count days walked; never punish a missed day.

## trace (`js/trace.js`)

Records each run in detail, locally: stimulus strength and direction, the evidence actually
shown at each 50 ms step, the answer, the reaction time, premature presses, and the game
state around the decision. Kept in `localStorage`, exported only when the player copies it.

```js
DL.trace.count(); DL.trace.exportText(); DL.trace.clear();
```

---

# Version 2.1 contract (added 2026-12-10)

Everything above still holds. This section adds to it, and wins where the two disagree.

## The hook

One sentence the first screen has to land: **"Build your own drift-diffusion model, just by playing. Then race it."** (changed 2026-12-10; before that: "The wood builds a model of how you decide. Then it races you.")
The model is the drift-diffusion fit the Long Walk already makes (four numbers). It is not an AI and is never called one.

## Creature tiers

`DL.TIERS = { common, rare, epic, legendary }`, each `{ name, color, ink }`. `DL.TIER_ORDER = ['common','rare','epic','legendary']`.
Every entry in `DL.CREATURES` has a `tier`. The nine grid creatures are the reading, tiered by how uncommon that
decision style is among simulated players (not real ones). Two more entries are **legends**, earned by a feat, not read:

| id | tier | how |
|---|---|---|
| `DRAGON` | legendary | A near-flawless Long Walk: at most `DL.LEGEND_RULES.DRAGON.wrong` (one) wrong turn across the quiet wood and the chase, never caught. |
| `PHOENIX` | legendary | In the Deep Wood, fall to your last flame and still reach the fork in `DL.LEGEND_RULES.PHOENIX.forks`. |

`DL.LEGENDS = ['DRAGON','PHOENIX']`. `DL.CREATURE_ORDER` stays the nine grid ids. `DL.CODEX_ORDER` is the nine then the legends.
Legend entries carry `{ name, line, hint, tier:'legendary', legend:true, mode }`. `DL.tierOf(id)` returns the tier key.
The grid reading is still made and shown when a legend is earned: `beast` is the reading, `legend` is the extra.

## The shadow

A simulated walker that plays the same forks as the player, using a fitted model. Sources: `'you'` (the fit from the
player's most recent finished Long Walk), `'maker'` (the maker's published fit, see below), `'off'`.
`save.settings.shadow` holds the choice, default `'you'`. With no fit available there is no shadow.
`DL.game.shadowInfo()` returns `null` or `{ who:'you'|'maker', k, A1, A2, tR, options:['you','maker','off'] (those available) }`.
`DL.game.setShadow(who)` saves the choice.
The game draws the shadow as a ghost walker and shows its score in the HUD. No shadow in the teaching stage.

## New and changed events

- `run:end` adds `legend` (`'DRAGON'|'PHOENIX'|null`) and `shadow` (`null` or `{ who, score, beat:boolean, fell:number|null }`).
- `fork` adds `shadow` (the shadow's running score, or null).
- `maker:ready` `{ mark }` is emitted by `DL.maker` when the maker's mark has loaded or changed. `mark` may be null.
- `maker:beat` `{ mode }` is emitted by meta the first time the player's best in a mode goes above the maker's.
- Meta has a `'title'` screen: shown in place of the hub for a player with no finished run.

## The maker's mark (`js/maker.js`, lead)

Stored in the artifact database at `maker/mark`, written only by the artifact's owner, readable by signed-in visitors.
`DL.maker.mark()` returns `null` or `{ best:{ walk, deep, daily:{ day, score } }, fit:{ k, A1, A2, tR }|null, beast, legends:[], day }`.
All values are sanitised numbers and known ids. `DL.maker.isOwner()` is a boolean (false until known).
`DL.maker.beaten(mode)` is true when the player's own best in that mode is above the maker's.
The module is absent or silent when there is no database: every caller guards it.

## Audio in 2.1

The score was reworked after the owner found the first one harsh. It replaces the style notes in the audio section above:
soft sources only (sine, triangle and one gentle wave, no raw square or saw), a shared reverb and delay, slower tempos
(60 to 120 bpm), 32-bar loops with at least five layers, and effects pitched to the track's key. The API and track ids are unchanged.

## Saving

`DL.save.ok()` is true when this browser really keeps data (a write was read back). `DL.save.bytes()` is the size of the save.
Progress lives in `localStorage['driftlight.v2']`, the run record in `localStorage['driftlight.traces.v1']`. Nothing else is stored
for a visitor. Only the owner's mark goes to the database.

## Save additions

`save.runs[]` entries add `legend`. `save.meta.codex` may hold `DRAGON` and `PHOENIX` like any other id.
`save.meta.makerBeat = { walk?:true, deep?:true, daily?:'YYYY-MM-DD' }` is owned by meta.

## Who owns what in 2.1

| file | owner |
|---|---|
| `js/core.js`, `js/model.js`, `js/trace.js`, `js/game.js`, `js/maker.js`, `index.html`, `css/base.css` | lead |
| `js/art.js`, `dev/art.html` | art agent |
| `js/meta.js`, `css/meta.css`, `dev/meta.html` | meta agent |
| `js/audio.js`, `dev/audio.html` | audio agent |
| `dataset/` | dataset agent |


---

# Version 2.2 contract (added 2026-12-10)

Adds to 2.1, and wins where the two disagree.

## Spirits: the shadow is a creature

The shadow is drawn as a small creature spirit with an aura in its tier colour. Which creature it is, its **form**:

| shadow | form |
|---|---|
| `'you'` | the creature of the player's latest read Long Walk, or the form the player picked in the wardrobe (`save.settings.shadowForm`, any creature they have met, legends included) |
| `'maker'` | the maker's creature (`DL.maker.mark().beast`) |
| `'guide'` | the creature being followed (`save.settings.guide`, one of the nine grid ids) |

**Guides.** Any of the nine grid creatures can be followed, met or not. A guide plays with that creature's typical numbers
(`DL.GUIDES[id] = { k, A1, A2, tR }`). Legends cannot be guides (they are feats, there is no style to copy); they are forms only.

**The commit cue.** Every shadow now shows *when* it decides: at the moment its simulated decision lands, its aura flares and it
steps up to the fork. It shows *which way* only after the player has answered. Copying the tempo is the point; the direction is never given away.

## API changes

- `DL.game.shadowInfo()` never returns null now. It returns `{ who, options, form, guide, k?, A1?, A2?, tR? }`.
  `who` is `'you'|'maker'|'guide'|'off'`. `options` lists what is available, always including `'guide'` and `'off'`.
  `form` is the creature id the shadow will wear (null when off). `guide` is the saved guide id (default `'STAG'`).
- `DL.game.setShadow(who, guideId?)`: `setShadow('guide', 'HERON')` follows the Heron.
- `DL.game.setShadowForm(id|null)`: the form of the player's own shadow; null means "my latest reading". Meta offers only met creatures.
- `DL.art.drawSpirit(ctx, id, x, y, t, opts)`: `(x, y)` is where the feet meet the ground, as for `drawWalker`.
  `opts`: `color` (aura colour, a `#rrggbb` tier colour), `flare` (0..1, the commit flash), `moving`, `frame`, `alpha`, `flip`.
  `DL.art.spiritSVG(id, scale, { color })` returns the same spirit with its aura as an SVG string for menus.
- `run:end` `shadow` gains `form`, and for a guide `guide` (the id) and `matched` (true when the reading equals the guide; null when unread).
- Trace: header `shadow.who` may be `'guide'` with `guide` and `form`; fork `ctx.shrt` is the time in seconds after the swarm appeared at which
  the shadow's commit cue showed (null when no shadow answered that fork).

## The player's dataset

The run record is presented as the player's own dataset. `DL.trace.forks()` is its size. The page (lead) explains what it can be
used for and ships a field guide and a starter script. Meta shows the size on the hub and in "Your data".
Honest numbers to use, from the dataset kit's recovery tests: one walk (60 forks) pins the four numbers only loosely
(43 in 100 simulated players within tolerance); five walks pooled (300 forks) pins them for about 9 in 10.

## Version 2.3 contract (2026-12-11)

Two groups of changes: control over a run and over what is kept (pause, stop, leave out, delete, recording
switch), and five changes that bring the Long Walk closer to how the task is run in a lab. Nothing leaves the
browser. Schema stays 2; every new field is optional.

### Pause and stop (game.js)

- The in-game button `#menu` reads PAUSE. Escape and P do the same. The card offers "Keep walking" (the current
  fork restarts with a fresh swarm) and "Stop and discard" (no lights counted, the run is not saved and not
  recorded).
- The game pauses by itself when the tab is hidden, and when two forks in a row end with no answer (a timeout or
  being caught). In the second case the unanswered forks are flagged `idle: true` in the record and their
  penalties (lights, flames, the gap) are given back.
- Events: `pause {reason: 'user'|'away'|'idle'}`, `resume {}`.
- `DL.game.pause()` opens the same card.

### Leaving runs out (game.js, trace.js)

- Every run has an id. `run:end` and `DL.meta.showSummary(result)` get `result.id` (string) and
  `result.recorded` (false when the recorder was off for that run).
- `DL.game.excludeRun(id, on)` marks a run as left out, in the save and in the record. `DL.game.deleteRun(id)`
  removes its record for good and marks the save entry left out. `DL.game.isExcluded(id)`. All emit
  `data:change {}`.
- A left-out run keeps its lights, missions and best score. It is skipped by the reading, by the shadow, by the
  maker's mark, by `DL.trace.count()`, `DL.trace.forks()` and `DL.trace.exportText()`.
- `DL.trace.list()` returns every stored run, newest first:
  `{id, mode, day, hour, nth, forks, score, completed, aborted, excluded}`.
- `DL.trace.enabled()` / `DL.trace.setEnabled(bool)`: the recording switch, kept in `settings.record`, on by
  default. Off means no new run is recorded; the reading still works. Emits `data:change {}`.

### The five measurement changes (game.js, model.js)

1. **Order.** The first Long Walk is meadow, quiet wood, hollow. Every later walk is one of four kinds, order
   (calm first or chase first) by pay (streak or flat), taken in a shuffled cycle of four so each player gets
   all four in every four counted walks. `result.order` is `'calm-first'` or `'chase-first'`, `result.pay` is
   `'streak'` or `'flat'`; both are null outside the Long Walk. Record header: `order`, `pay`.
   `DL.game.nextWalk()` returns `{first, order, pay}` for the walk that would start now.
2. **Reading.** Each walk still gets its own creature (`result.beast`, used by the codex, guides and missions as
   before). The reading of the player pools the last five counted walks: `result.reading` and
   `DL.game.reading()` are null or `{walks, forks, firm, beast, fit:{k,A1,A2,tR}}`, with `walks` 1 to 5 and
   `firm` true at 5. The shadow "you" and the maker's mark use it. Walks from before 2.3 cannot be pooled (their
   forks were not kept in the save) and count as zero.
3. **Time available.** The in-game fit keeps one bar for the chase: thirty forks cannot pin a slope. The term for
   time available is fitted in the dataset kit, from `avail` on pooled chase forks.
4. **Pay.** On a flat walk every right turn in the two woods pays 2.5 times the base and streaks do nothing
   (2.5 was set in the game on 2026-12-11: simulated typical walkers had a median of about 1,470 lights under
   streak pay and about 1,190 at a flat 2): no multiplier
   steps, no fever. The shadow is paid by the same rule. Lights from the two rules are meant to be roughly equal
   for a typical player; this is calibrated on simulated walkers.
5. **Directions.** In the two woods each fork's direction is an independent coin flip. Strengths stay balanced,
   six forks at each of five strengths per wood.

### Record fields added

Run header: `order`, `pay`. Fork: `idle` (true only when set). Stored run: `excluded` (true only when set; such
runs are not exported).

### Owners for 2.3

| Files | Owner |
|---|---|
| `js/game.js`, `js/model.js`, `js/trace.js`, `js/core.js`, `js/maker.js`, `js/page.js`, `index.html`, `css/base.css`, `DESIGN.md`, `dev/build_page.py` | lead |
| `js/meta.js`, `css/meta.css`, `dev/meta.html` | meta |
| `dataset/*`, `env/*` | dataset |

`dev/build_page.py` copies `dataset/driftlight_starter.py` and `dataset/FIELDS.md` into `index.html`. Only the
lead runs it.
