# Driftlight

Driftlight is a browser game built on a standard decision-science experiment. You play it, it fits a drift-diffusion model to your choices and reaction times, and then you race a shadow that decides the way your model says you do.

**Play it: https://augiebarr.github.io/driftlight/**

![A pixel-art valley with a swarm of lights above a fork in a path](thumb.jpg)

## Run it locally

The game is plain HTML, CSS and JavaScript. It has no build step and no dependencies.

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000`. Any static file server works.

## The task underneath

The experiment is the random-dot motion task. A cloud of dots appears. Some share of the dots move together to the left or to the right, and the rest move at random. The person says which way the cloud is moving. The share that moves together sets how hard the trial is.

In Driftlight the dots are a swarm of lights at a fork in a path, and the answer is the way you turn. The swarm comes in five strengths: 5, 10, 20, 40 and 80 percent of the lights drifting together.

A Long Walk has two scored stages of 30 forks each:

- **The quiet wood.** Nothing hurries you. You can look for up to 6 seconds.
- **The chase.** Something follows you and gains ground while you look. Waiting for more evidence now has a price.

Comparing the two stages shows how you trade speed for accuracy.

## The model

After a Long Walk the game fits four numbers to your accuracy and mean reaction time at each strength, in each stage. The fit follows the proportional-rate diffusion model of Palmer, Huk and Shadlen (2005).

| Number | In the game | Meaning |
|---|---|---|
| `k` | sight | How fast evidence builds for you at a given swarm strength |
| `A1` | patience, calm | How much evidence you ask for before you turn, in the quiet wood |
| `A2` | patience, chased | The same, in the chase |
| `tR` | hands | The part of each answer that is seeing and pressing, in seconds |

One walk is 60 forks, which pins these numbers loosely. The game pools your last five walks (300 forks) and calls the pooled reading settled only at five. Your shadow is a simulated walker that uses the pooled numbers.

A check on simulated walkers with known numbers (36 parameter sets, 40 repeats each, run on 11 December 2026): one walk put the walker in the right one of the nine creature profiles 56 percent of the time, and five pooled walks 70 percent.
## How it differs from the lab version

Lab studies of this task use 800 to 2,800 trials per person and 100 to 200 per fitted condition. Driftlight collects 60 per walk. Treat a single walk as a sketch.

| Feature | Lab norm | Driftlight |
|---|---|---|
| Trials per person | 800 to 2,800 | 60 per walk; 300 in the pooled reading |
| Practice | 240 to 400 trials | 5 teaching forks, first walk only |
| Order of conditions | Counterbalanced or interleaved | First walk fixed; later walks cycle through both orders |
| Speed pressure | A fixed cue or deadline | A pursuer whose distance depends on your own answers |
| Pay | Flat | Streak multipliers on some walks, flat pay on others; the record says which |
| Timing | Lab hardware | Any browser; expect tens of milliseconds of added, device-specific delay |
| Fit | Often full reaction-time distributions | Mean reaction time and accuracy per condition |

Known limits:

- The chase cuts off slow answers, and its deadline moves with the player. The in-game model uses one constant bound for the chase. A fit that uses the time available on each fork is in `dataset/fit.py`.
- Non-decision time includes device delay. Compare it within one person on one device, not between people.
- The game has not been validated against a lab session with the same people.
- Controlled studies of game-style tasks have mostly found that people enjoy them more and that the data neither improve nor get worse (Hawkins et al. 2013; Kucina et al. 2023). Driftlight claims the first part only.

## Your data

Everything stays in your browser. The game makes no network requests with your play data and has no server.

- The game records every fork: stimulus, choice, reaction time, the time that was available, and the state of the game around it.
- From the menu, under **Your data**, you can copy the record out as text, leave single runs out, delete runs, switch recording off, or clear everything.
- The game pauses when you stop answering. Forks that went by without you are flagged and not counted.

`dataset/` holds tools for the exported record: a schema, a validator, a merger, a simulator, and fitting scripts with intervals. `dataset/driftlight_starter.py` is one file that runs on your own export with no other dependency. The sample file in `dataset/sample/` is simulated. No person played those runs.

## Layout

| Path | Contents |
|---|---|
| `index.html` | The page, and the text of the five explanation tabs |
| `js/core.js` | Shared state, save file, events |
| `js/model.js` | The diffusion model: prediction, fitting, simulation |
| `js/game.js` | The task, the stages, pausing, scoring |
| `js/trace.js` | The local run recorder |
| `js/meta.js` | Menus, missions, ranks, the dataset screen |
| `js/science.js` | The Science panel: tabs, diagrams, and a ten-trial copy of the lab display |
| `js/page.js` | Scales the layer drawn over the picture; the full-screen button |
| `js/live.js` | The strip along the bottom: your four model numbers, refitted after every fork |
| `img/history/` | Four pictures of how the task has been run, each under its own licence (see below) |
| `js/art.js`, `js/audio.js` | Pixel art and music, both generated in code |
| `dataset/`, `env/` | Tools for exported records, and a simulation environment |
| `dev/` | Self-test pages and the page build script |
| `DESIGN.md` | The build contract the modules were written against |

`js/maker.js` reads and writes an owner's best score when the page is hosted as a Claude artifact. Anywhere else it does nothing.

## How it was built

The game was built on 10 and 11 December 2026 by one person directing Claude Code. Several agents worked in parallel on separate files against the contract in `DESIGN.md`. The art and music are generated by code in this repository. No outside assets are used, apart from two fonts loaded from Google Fonts.

## References

- Palmer J, Huk AC, Shadlen MN (2005). The effect of stimulus strength on the speed and accuracy of a perceptual decision. *Journal of Vision* 5(5):1. https://doi.org/10.1167/5.5.1
- Hawkins GE, Rae B, Nesbitt KV, Brown SD (2013). Gamelike features might not improve data. *Behavior Research Methods* 45:301-318. https://doi.org/10.3758/s13428-012-0264-3
- Kucina T, Wells L, Lewis I, et al. (2023). Calibration of cognitive tests to address the reliability paradox for decision-conflict tasks. *Nature Communications* 14. https://doi.org/10.1038/s41467-023-37777-2
- Lerche V, Voss A, Nagler M (2017). How many trials are required for parameter estimation in diffusion modeling? A comparison of different optimization criteria. *Behavior Research Methods* 49:513-537. https://doi.org/10.3758/s13428-016-0740-2
- Anwyl-Irvine A, Dalmaijer ES, Hodges N, Evershed JK (2021). Realistic precision and accuracy of online experiment platforms, web browsers, and devices. *Behavior Research Methods* 53:1407-1425. https://doi.org/10.3758/s13428-020-01501-5

## Contact

Questions, ideas, or places where this breaks: augiebarreirinhas7@gmail.com

## Licence

The code and everything drawn for the game are MIT. See `LICENSE`.

The four pictures in `img/history/` are not mine and keep their own terms:

- `wundt-research-group.jpg`: Wilhelm Wundt's research group, Leipzig. Photographer unknown. Wikimedia Commons. Public domain.
- `hipp-chronoscope-1890.jpg`: Hipp chronoscope, about 1890, Museum of Science and Industry, Chicago. Photograph by Daderot, 2014. Wikimedia Commons. CC0. Resized.
- `task-monkey-hanks-2014.jpg`: Figure 1 of Hanks T, Kiani R, Shadlen MN (2014), eLife 3:e02260, doi:10.7554/eLife.02260. Resized. Copyright 2014 Hanks et al., CC BY 3.0.
- `task-human-vandenberg-2016.jpg`: Figure 1, panel A, of van den Berg R, Anandalingam K, Zylberberg A, Kiani R, Shadlen MN, Wolpert DM (2016), eLife 5:e12192, doi:10.7554/eLife.12192. Copyright 2016 van den Berg et al., CC BY 4.0.
