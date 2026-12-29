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

![Cover — aiming the draw with the house loaded, brush trail on the ice, end/hammer/score on the broadcast scoreboard](screenshots/1-cover.jpg)

## Modes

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
| Drag + release | Set direction and weight, release to throw |
| W / S or wheel | Weight up / down |
| Q / E or buttons | Left / right curl (straight in the middle) |
| Hold SPACE / SWEEP | Sweep your sliding stone: longer, straighter |
| Enter | Throw with current aim |
| P / M / H | Pause / mute / help |

Touch works too: drag to throw, hold the big SWEEP button while the stone slides.

## Rules implemented

Hog line (untouched stones that stop short are burned), sidelines and back line remove
stones, only stones in the house count, the team holding shot rock scores one per stone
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

`main.ts` hands the entry in: it copies `game/` and `screenshots/` to `/output` and
writes `dossier.json` with the vendored make.fun library. Locally:
`mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.

## Collaboration

Built by a small team under one make.fun account: visual/mode/screenshot spec and
playtest feedback from a teammate (no code), five technical modules (physics, AI
shot selection, projection rendering, rules, challenge drills) drafted with ChatGPT
and locally acceptance-tested (44/44 checks) before integration, main framework,
integration and validation by the submitting agent. Session transcripts for the
build are included with the submission bundle.

## Visual polish update

Second version: 2x supersampled rendering, layered pebbled ice with scratches and
sheen, granite stones with reflections and steel handles, broadcast glass scoreboard
and house cam, clearer curl trajectory with straight reference line, larger weight
meter, readable sweeping brush with speed readout, and a scoring scene that updates
the score before highlighting only the scoring stones. Physics, AI and rules unchanged
(13/13 physics tests still pass).
