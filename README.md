# Glacier Cup — Championship Curling

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/yu-yuan-syf/glacier-cup/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/yu-yuan-syf/glacier-cup/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

An original, complete curling game that plays offline in a desktop browser from static
files — no build step, no network requests, no external assets. You skip the Ruby stones
against Skip Nova's Gold team at the Aurora Iceworks: draw to the button, lay guards,
freeze onto shot rock and call take-outs, with real rotation curl, ice friction,
stone-on-stone collisions and sweeping that visibly stretches the slide and straightens
the line.

![Cover — sweeping the last rock of end 4, Ruby down 3:4 with hammer, brush trail on the ice, per-end score strip and broadcast scoreboard](screenshots/1-cover.jpg)

The four screenshots tell one last-rock story — the same real shot advanced
through the physics, not hand-placed frames: sweep the final stone home
(2 TO WIN), aim the double take-out at 3:4 down, both Gold stones fly out,
and Ruby counts two to win the cup 5:4, with the real stone trajectories,
numbered counters and the DOUBLE TAKE-OUT badge on the result frame. It is
Last Rock position 3, staged through exactly the code a player enters.

## Modes

- **Last Rock** — three one-stone comeback positions (Bend the line, Raise
  the guard, The comeback): end 4, hammer in hand, one stone to win. Winning
  is judged on the real score; a tactical badge (clean draw / raise / double
  take-out) rewards the harder line — in The comeback, sweeping is what turns
  a plain win into the double-clear badge. The result frame replays the shot
  as on-ice trajectories (solid Ruby, dashed Gold, crosses where stones left
  play, numbered counters), hideable with HIDE PATHS. SAME LINE rethrows the
  identical launch so only sweeping changes, beside a NO SWEEP SIM readout of
  the same launch unswept; sweeping itself is stepped on the 120 Hz physics
  clock, so refresh rate cannot change the result. Two top-down sweepers work
  the brush in front of a sliding stone, falling back to the simple brush near
  stones, lines and the house.
- **Quick Match** — 4 ends, 8 stones per team per end, hammer advantage, blank ends,
  three AI difficulties (Club / Pro / Champion). Skip Nova reads the house and calls
  draws, guards, freezes and take-outs.
- **Shot Challenges** — five famous shots: draw to the button, the take-out, lay a
  guard, the freeze, and the double take-out.
- **30-second tutorial** — aim, weight, curl and sweeping on one screen.

## How to play

Open `game/index.html` in a desktop browser (or serve this folder and open `/game/`).

| Input | Action |
| --- | --- |
| Mouse move | Aim (the dotted line bends with your curl) |
| Click / tap ice | Lock the aim line (click again to re-aim), then THROW |
| Drag + release | Set direction and weight, release to throw |
| W / S or wheel | Weight up / down |
| Q / E or buttons | Left / right curl (straight in the middle) |
| Hold SPACE / SWEEP | Sweep your sliding stone: longer, straighter |
| Enter | Throw with current aim |
| P / M / H | Pause / mute / help |

Touch works too: tap the ice to lock your line, drag to throw, hold the big SWEEP button while the stone slides.

## Rules implemented

Hog line (an untouched delivery must fully cross it or it is burned), sidelines
(touching one removes the stone) and back line (whole stone past it) remove
stones — one boundary geometry judges the aim preview, the slide and the
settlement alike. Only stones in the house count, the team holding shot rock scores one per stone
closer than the rival's best, hammer passes to the team that did not score, blank ends
keep the hammer. Free guard zone: in the first five shots an opposing guard may not be
knocked out of play — the sheet is restored and the delivered stone removed. The AI
verifies its candidate shots with the same physics before throwing. Collision slow-motion, house-cam inset, synthesized rink audio
(sliding rumble, granite clacks, sweeping, score chimes) — all generated in code.

## Source layout

- `game/src/config.js` — sheet geometry and tuning constants
- `game/src/physics.js` — friction, curl, sweeping, collisions, out rules, scoring, aim prediction
- `game/src/ai.js` — Skip Nova's shot selection (draw / guard / freeze / take-out)
- `game/src/render.js` — arena, ice, house, granite stones, brush trail, scoreboard
- `game/src/audio.js` — WebAudio rink sounds, no audio files
- `game/src/main.js` — game flow, input, modes, challenges, camera
- `game/src/lastRock.js` — the three Last Rock positions and outcome/badge reading
- `game/src/iceReport.js` — broadcast ribbon, trajectory sampling and replay drawing
- `game/src/sweepLab.js` — same-line rethrow and no-sweep comparison
- `game/src/crew.js` — top-down two-sweeper crew drawing with brush fallback

`main.ts` hands the entry in: it copies `game/` and `screenshots/` to `/output` and
writes `dossier.json` with the vendored make.fun library. Locally:
`mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.

## Collaboration

Built by a small team under one make.fun account: visual/mode/screenshot spec and
playtest feedback from a teammate (no code), five technical modules (physics, AI
shot selection, projection rendering, rules, challenge drills) drafted with ChatGPT
and locally acceptance-tested (44/44 checks) before integration; the Last Rock /
Ice Report modules were likewise drafted with ChatGPT, isolated-acceptance-tested
(positions / flow / full-match scripts) and merged per-function onto the previous
version, main framework,
integration and validation by the submitting agent. Session transcripts for the
build are included with the submission bundle.

## Visual polish update

Second version: 2x supersampled rendering, layered pebbled ice with scratches and
sheen, granite stones with reflections and steel handles, broadcast glass scoreboard
and house cam, clearer curl trajectory with straight reference line, larger weight
meter, readable sweeping brush with speed readout, and a scoring scene that updates
the score before highlighting only the scoring stones.

Third version (playtest fixes): the camera always settles back to the fixed
top-down sheet for aiming (the hack never leaves the frame), guard challenge
stops must finish short of the house and the weight label is read off the
predicted resting place (too soft warns HOG RISK), TAKE-OUT / DOUBLE HIT
banners and flight arrows now fire from real collisions in live play, stones
fully past the back or side line are dead immediately instead of sliding for
seconds off-screen, the top boards show the per-end score record, and ice
noise is toned down so the stones read first. 19/19 headless tests pass,
including regressions for all four fixes.

Fourth version (acceptance-list fixes): the four screenshots are one real
last-rock shot advanced through the physics (legal per-end scores, stones
deducted as thrown, RUBY WINS 5–4); the hog line moved so a centre guard
can exist, with one boundary geometry shared by the weight label, guard
definition, AI guard target (with burn margin) and settlement, and a
marked target zone for the guard challenge; broadcast calls are honest in
two stages — HIT / DOUBLE HIT while stones move, TAKE-OUT confirmed only
at settlement from opposing stones that newly left play, arrows drawn in
sheet coordinates; sweeping releases reliably wherever the pointer lets
go, aiming only follows inside the sheet, pause/help intercept input and
timers, and the match-end banner stays up. 35/35 headless tests and a
16-check real-play browser run pass with zero console errors.

Broadcast design pass: one type scale (display 44 / title 26 / headline 17 /
body 15 / label 12 / caption 11, nothing smaller), tracked uppercase labels,
tabular score numerals, and computed contrast above 4.5:1 for every text
pair (ink on panel 15.7:1, secondary 10.1:1, muted 6.9:1, gold 8.4:1).
Colour is restrained — deep navy arena, paler desaturated ice, calibrated
ruby/gold team colours, graphite sheet frame — and a single glass material
(translucent dark fill, hairline border, top highlight, soft shadow) is
shared by the scoreboard, house cam, buttons, pills and banners, on the
functional layer only. Radii follow one system (8/14/16/20), buttons are
52px tall on an 8px spacing grid, and banners fade out smoothly. Gameplay,
physics and the four screenshot frames are unchanged; 35/35 tests and the
16-check browser run still pass.

Sixth version (Last Rock + Ice Report): three playable one-stone comeback
positions with win/draw/loss on the real scoreboard and optional tactical
badges, plus a broadcast ribbon and static on-ice trajectory replay sampled
from the live physics (no second simulation, no score writes). The four
screenshots are re-staged through the same position and code path. 41/41
headless tests (36 previous + 5 new) and a 27-check real-play browser run
pass with zero console errors; physics, AI, vendor library and the top-down
sheet are unchanged.

Seventh version (sweep clock + same line + crew): sweeping strength moved onto
the 120 Hz physics step (648 launch/sweep combinations now agree across
30/60/120 Hz, was 10 disagreeing), SAME LINE rethrows the exact launch with a
NO SWEEP SIM comparison, and two animated sweepers replace the abstract brush
where space allows. Screenshots 1 and 4 re-staged, 2 and 3 unchanged. 41/41
headless tests, the four ChatGPT acceptance scripts and a 27-check browser run
pass with zero console errors.
