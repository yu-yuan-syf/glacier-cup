// Glacier Cup — Skip Nova, the AI opponent.
// Strategy adapted from the GPT "module 2" delivery: generate candidate shots
// (draw / take-out / guard / freeze), verify the best few with the same 120 Hz physics
// the game uses, reject free-guard-zone fouls, then apply Gaussian execution error
// by difficulty. Club = draw only, Pro = draw + take-out, Champion = full playbook.
import { SHEET, STONE_RADIUS, PHYSICS } from './config.js';
import { distanceToButton, inHouse, isGuard, weightForDistance, predictPath,
         simulateShot, scoreEnd } from './physics.js';

// Reverse-solve a delivery that rests on `target` (extraWeight leaves residual speed
// for take-outs). Iterates the aim line against the real curl model, like GPT solve().
function solveShot(target, spin, extraWeight = 0) {
  const hack = SHEET.hack;
  const dist = Math.hypot(target.x - hack.x, target.y - hack.y);
  const weight = Math.min(PHYSICS.maxWeight, weightForDistance(dist) + extraWeight);
  let angle = Math.atan2(target.y - hack.y, target.x - hack.x) - spin * 0.045;
  for (let i = 0; i < 4; i++) {
    const rest = predictPath(angle, weight, spin, [], { freeRun: true }).rest;
    const err = rest.y - target.y;
    if (Math.abs(err) < 1.5) break;
    angle -= Math.atan2(err, Math.max(120, dist));
  }
  return { angle, weight, spin };
}

function assess(stones, team) {
  const live = stones.filter(s => !s.out);
  const mine = live.filter(s => s.team === team && inHouse(s))
    .sort((a, b) => distanceToButton(a) - distanceToButton(b));
  const theirs = live.filter(s => s.team !== team && inHouse(s))
    .sort((a, b) => distanceToButton(a) - distanceToButton(b));
  const score = scoreEnd(stones);
  const lead = score.team === team ? score.points : score.team === -1 ? 0 : -score.points;
  return { live, mine, theirs, lead, guards: live.filter(isGuard) };
}

// Choose a shot for `team`. Returns { angle, weight, spin, call } with error applied.
// options: { shotNo (1..16, for free-guard-zone), level ('club'|'pro'|'champion') }
export function chooseAiShot(stones, team, stonesLeft, difficulty, rng = Math.random, options = {}) {
  const level = options.level || 'pro';
  const shotNo = options.shotNo || 16;
  const { mine, theirs, lead, guards } = assess(stones, team);
  const house = SHEET.house;
  const candidates = [];
  const offer = (call, target, spins, merit, extraWeight = 0, mark = null) => {
    for (const spin of spins)
      candidates.push({ call, target, merit: merit - Math.abs(spin) * 0.4,
                        aim: solveShot(target, spin, extraWeight), mark });
  };

  const foe = theirs[0];
  if (level !== 'club' && foe && lead <= 0) {
    if (level === 'champion' && foe.x > house.x + 10 && stonesLeft > 2)
      offer('Freeze', { x: foe.x - STONE_RADIUS * 2 - 2, y: foe.y }, [0, 1, -1], 10, 6, foe);
    offer('Take-out', { x: foe.x, y: foe.y }, [0, 0.6, -0.6], stonesLeft <= 1 ? 11 : 9, 118, foe);
  }
  if (level === 'champion' && lead > 0 && mine.length && stonesLeft > 2 &&
      !guards.some(g => g.team === team && Math.abs(g.y - mine[0].y) < STONE_RADIUS * 2)) {
    // Guard on the line to our shot rock, with real margin past the hog
    // line: fully across needs centre > hog + R, and Champion weight error
    // moves the rest ~16px (1 sigma), so hog + 52 keeps burns rare while
    // staying well short of the house.
    const gx = SHEET.hogLineX + 52;
    const gy = house.y + (mine[0].y - house.y) * (gx - SHEET.hack.x) / (mine[0].x - SHEET.hack.x);
    offer('Guard', { x: gx, y: gy }, [0.35, -0.35, 0], 9);
  }
  const blocked = guards.some(g => Math.abs(g.y - house.y) < STONE_RADIUS * 2);
  offer(mine.length ? 'Draw for two' : 'Draw', { x: house.x, y: house.y },
        blocked ? [1, -1] : [0.5, -0.5], 7);
  for (const side of [-1, 1])
    for (const off of [26, 52, 92])
      offer('Draw', { x: house.x - 8, y: house.y + side * off },
            level === 'champion' ? [-side, side * 0.5] : [side * 0.4], 6.7 - off / 60);

  candidates.sort((a, b) => b.merit - a.merit);
  // Indices into the live-stone list survive simulateShot cloning (order preserved).
  const liveList = stones.filter(s => !s.out);
  const oppGuardIdx = liveList.map((s, i) => isGuard(s) && s.team !== team ? i : -1)
    .filter(i => i >= 0);
  let pick = null, pickValue = -Infinity, tries = 0;
  for (const c of candidates) {
    if (tries >= 4 || (pick && c.merit + 1.5 < pickValue)) break;
    const sim = simulateShot(stones, team, c.aim.angle, c.aim.weight, c.aim.spin);
    tries++;
    // Free guard zone: first five shots may not knock an opposing guard out of play.
    if (shotNo <= 5 && oppGuardIdx.some(i => sim.stones[i] && sim.stones[i].out))
      continue; // would knock an opposing guard out of play: foul, skip candidate
    // A guard that burns on the hog line or slides into the house is not a guard.
    if (c.call === 'Guard' && (sim.delivered.out || inHouse(sim.delivered))) continue;
    const success = c.call === 'Take-out'
      ? !sim.stones.some(s => s.team !== team && inHouse(s) &&
          Math.hypot(s.x - c.mark.x, s.y - c.mark.y) < 1)
      : !sim.delivered.out &&
        Math.hypot(sim.delivered.x - c.target.x, sim.delivered.y - c.target.y) < 42;
    const endScore = scoreEnd(sim.stones);
    const gain = endScore.team === team ? endScore.points
      : endScore.team === -1 ? 0 : -endScore.points;
    const value = c.merit + (success ? 0 : -6) + Math.max(-3, Math.min(3, gain)) * 0.5;
    if (value > pickValue) { pick = c; pickValue = value; }
    if (success && !stones.filter(s => !s.out).length) break;
  }
  if (!pick) { // crowded sheet: conservative short draw, never a deliberate foul
    const aim = solveShot({ x: SHEET.hogLineX + 60, y: house.y }, 0);
    pick = { call: 'Draw', aim };
  }

  // Gaussian execution error (Box-Muller), sigma from difficulty (GPT module 2).
  const normal = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, rng()))) *
    Math.cos(2 * Math.PI * rng());
  const angle = pick.aim.angle + normal() * difficulty.aiAngleErr;
  const weight = Math.max(PHYSICS.minWeight, Math.min(PHYSICS.maxWeight,
    pick.aim.weight + normal() * difficulty.aiWeightErr));
  return { angle, weight, spin: pick.aim.spin, call: pick.call };
}

// A one-line read of the end for the scoreboard ticker.
export function describeEnd(stones, hammerTeam) {
  const live = stones.filter(inHouse).sort((a, b) => distanceToButton(a) - distanceToButton(b));
  if (!live.length) return 'House is open — first stone sets the end.';
  const leader = live[0].team === 0 ? 'Ruby' : 'Gold';
  const hammer = hammerTeam === 0 ? 'Ruby' : 'Gold';
  return `${leader} holds shot rock · hammer with ${hammer}.`;
}
