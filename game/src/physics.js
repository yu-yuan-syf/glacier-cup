// Glacier Cup — stone physics: ice friction, rotation curl, sweeping, collisions, scoring.
// Curl/friction/collision model adapted from the GPT "module 1" delivery (arc-length
// deceleration, curvature growing as the stone slows, tangential collision impulse with
// spin transfer), calibrated to this sheet's pixel scale. Pure functions over plain stone
// objects so the same code runs in the game, the AI verifier and node tests.
import { SHEET, STONE_RADIUS, PHYSICS } from './config.js';

const clip = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function makeStone(team, x, y) {
  return { team, x, y, vx: 0, vy: 0, spin: 0, omega: 0, phi: 0, moving: false,
           out: false, touched: false, delivered: false, fade: 1, trail: [] };
}

export function stoneSpeed(stone) { return Math.hypot(stone.vx, stone.vy); }

export function launchStone(stone, angle, weight, spin) {
  stone.vx = Math.cos(angle) * weight;
  stone.vy = Math.sin(angle) * weight;
  stone.spin = clip(spin, -1, 1);
  stone.omega = PHYSICS.spinOmega * stone.spin;
  stone.moving = true;
  stone.delivered = true;
  stone.touched = false;
}

// Advance one stone by dt. `sweep` is sweeping intensity 0..1 (true counts as 1) and
// only helps the delivered stone while it slides. Glide integrates the GPT curvature
// model analytically over the step: turn is the integral of curvature over arc length,
// displacement follows the midpoint direction.
export function stepStone(stone, dt, sweep) {
  if (!stone.moving || stone.out) return;
  const s = sweep === true ? 1 : clip(sweep || 0, 0, 1);
  const v = stoneSpeed(stone);
  if (v <= PHYSICS.stopSpeed) { stone.vx = 0; stone.vy = 0; stone.omega = 0; stone.moving = false; return; }
  const a = PHYSICS.friction, L = PHYSICS.curlL;
  const f = 1 - PHYSICS.sweepFrictionCut * s;
  const t = Math.min(dt, v / (a * f));
  const u = Math.max(0, v - a * f * t);
  const ds = (v + u) * t / 2;
  const spinNorm = clip(stone.omega / PHYSICS.spinOmega, -1, 1);
  const turn = PHYSICS.curlK * L * (1 - PHYSICS.sweepCurlCut * s) * spinNorm *
    (Math.exp(-u * u / (2 * a * L)) - Math.exp(-v * v / (2 * a * L)));
  const heading = Math.atan2(stone.vy, stone.vx);
  const mid = heading + turn / 2;
  stone.x += ds * Math.cos(mid);
  stone.y += ds * Math.sin(mid);
  // Handle rotation eases off at low speed so the stone does not spin in place.
  const omegaNext = stone.omega * Math.min(1, u / Math.min(v, 22));
  stone.phi += (stone.omega + omegaNext) * t / 2;
  stone.omega = omegaNext;
  stone.vx = u * Math.cos(heading + turn);
  stone.vy = u * Math.sin(heading + turn);
  if (u <= PHYSICS.stopSpeed) { stone.vx = 0; stone.vy = 0; stone.omega = 0; stone.moving = false; }
}

// Equal-mass disc collision (GPT module 1): normal impulse with restitution 0.94 plus a
// capped tangential impulse that transfers rotation. Returns closing speed (0 = no hit).
export function collideStones(a, b) {
  if (a.out || b.out) return 0;
  const dx = b.x - a.x, dy = b.y - a.y;
  const dist = Math.hypot(dx, dy), minDist = STONE_RADIUS * 2;
  if (dist >= minDist) return 0;
  const nx = dist ? dx / dist : 1, ny = dist ? dy / dist : 0;
  const overlap = Math.max(0, minDist - dist) / 2;
  a.x -= nx * overlap; a.y -= ny * overlap;
  b.x += nx * overlap; b.y += ny * overlap;
  const relX = a.vx - b.vx, relY = a.vy - b.vy;
  const vn = relX * nx + relY * ny;
  if (vn <= 1e-9) return 0;
  const jn = (1 + PHYSICS.restitution) / 2 * vn;
  // Tangential impulse from contact-point slip, capped at 3.5% of the normal impulse.
  const slip = relX * ny - relY * nx + STONE_RADIUS * (a.omega + b.omega);
  const jt = clip(slip / 6, -0.035 * jn, 0.035 * jn);
  const ix = jn * nx + jt * ny, iy = jn * ny - jt * nx;
  a.vx -= ix; a.vy -= iy; b.vx += ix; b.vy += iy;
  a.omega -= 2 * jt / STONE_RADIUS;
  b.omega -= 2 * jt / STONE_RADIUS;
  a.spin = clip(a.omega / PHYSICS.spinOmega, -1, 1);
  b.spin = clip(b.omega / PHYSICS.spinOmega, -1, 1);
  a.moving = stoneSpeed(a) > PHYSICS.stopSpeed;
  b.moving = stoneSpeed(b) > PHYSICS.stopSpeed;
  a.touched = true; b.touched = true;
  return vn;
}

export function anyMoving(stones) { return stones.some(s => s.moving && !s.out); }

// ---- one boundary geometry for preview, sliding, rest and labels ----
// Sidelines: touching one is out. Back line: the whole stone must pass it.
// Hog line: an untouched delivery counts only once fully across (x - R > hog).
export function crossedHog(pos) { return pos.x - STONE_RADIUS > SHEET.hogLineX; }
export function isOutOfBounds(pos) {
  return pos.y - STONE_RADIUS <= SHEET.sideTop || pos.y + STONE_RADIUS >= SHEET.sideBottom ||
    pos.x - STONE_RADIUS > SHEET.backLineX || pos.x + STONE_RADIUS < SHEET.left;
}
// Dead stones stop dead: no residual speed, no lingering fade ghost.
export function markOut(stone) {
  stone.out = true; stone.moving = false;
  stone.vx = 0; stone.vy = 0; stone.omega = 0; stone.fade = 0;
  return stone;
}

// Immediate out-of-play while sliding: the moment a stone touches a sideline
// or fully passes the back line it is dead — no waiting for it to grind to a
// stop off-screen. Returns how many were marked.
export function markEarlyOuts(stones) {
  let marked = 0;
  for (const s of stones) {
    if (s.out || !s.moving) continue;
    if (isOutOfBounds(s)) { markOut(s); marked++; }
  }
  return marked;
}

// Camera home is the identity transform (centre 480,360 at scale 1). During a
// slide the camera pushes in gently but is clamped so the hack (x=148) never
// leaves the frame; in every other phase it eases home and snaps exactly to
// identity, so aiming always happens on the fixed top-down sheet.
export const CAM_HOME = { scale: 1, x: 480, y: 360 };
export function updateCamera(cam, phase, delivered) {
  if (phase === 'slide' && delivered && delivered.moving) {
    cam.scale += (1.08 - cam.scale) * 0.03;
    cam.x += (clip(delivered.x, 460, 560) - cam.x) * 0.04;
    cam.y += (clip(delivered.y, 320, 400) - cam.y) * 0.04;
  } else {
    cam.scale += (CAM_HOME.scale - cam.scale) * 0.12;
    cam.x += (CAM_HOME.x - cam.x) * 0.12;
    cam.y += (CAM_HOME.y - cam.y) * 0.12;
    if (Math.abs(cam.scale - 1) < 0.002 && Math.abs(cam.x - CAM_HOME.x) < 2 &&
        Math.abs(cam.y - CAM_HOME.y) < 2) {
      cam.scale = CAM_HOME.scale; cam.x = CAM_HOME.x; cam.y = CAM_HOME.y;
    }
  }
  return cam;
}
export function hackScreenX(cam) {
  return 480 + (SHEET.hack.x - cam.x) * cam.scale;
}

// Weight label from the predicted resting place (no sweeping), judged with
// the same boundary functions as settlement: out first, then hog, then
// house / guard / through. GUARD WEIGHT only shows when the stone really
// fully crosses the hog line and stops short of the house.
export function weightLabelFor(rest, hit, weight) {
  if (hit) return weight >= 340 ? 'TAKE-OUT WEIGHT' : 'HIT WEIGHT';
  if (isOutOfBounds(rest)) return 'OUT OF PLAY';
  if (!crossedHog(rest)) return 'HOG RISK — SWEEP!';
  const d = Math.hypot(rest.x - SHEET.house.x, rest.y - SHEET.house.y);
  if (d <= SHEET.house.radii[0] + STONE_RADIUS) return 'DRAW WEIGHT';
  if (rest.x < SHEET.house.x) return 'GUARD WEIGHT';
  return 'THROUGH THE HOUSE';
}

// Challenge 3 target zone: a marked patch in front of the house, narrower
// than the generic guard definition so the drill keeps its difficulty now
// that the hog line sits at 600. Drawn on the ice during the challenge.
// Shifted left (652-682) so every marked point is a real guard stop: the
// old 668-698 patch overlapped the house, and a third of its area looked
// in-zone yet failed isGuardStop's !inHouse condition.
export const GUARD_ZONE = { xMin: 652, xMax: 682, y: 330, halfH: 26 };
export function isGuardStop(stone) {
  return !stone.out && !stone.touched && crossedHog(stone) &&
    stone.x >= GUARD_ZONE.xMin && stone.x <= GUARD_ZONE.xMax &&
    Math.abs(stone.y - GUARD_ZONE.y) <= GUARD_ZONE.halfH && !inHouse(stone);
}

// Broadcast calls, two honest stages. While stones move, a hard hit on a
// distinct opposing stone is only a HIT (DOUBLE HIT for the second); the
// TAKE-OUT wording is confirmed at settlement, once out-of-play and any
// free-guard-zone rollback are settled, from how many opposing stones
// newly left play on this shot.
export function impactCall(impact, shooterTeam, struckTeam, priorHardHits) {
  if (impact <= 80 || shooterTeam === struckTeam) return null;
  return priorHardHits >= 1 ? 'DOUBLE HIT!' : 'HIT!';
}
export function settlementCall(newlyOutOpponents) {
  if (newlyOutOpponents >= 2) return 'DOUBLE TAKE-OUT!';
  if (newlyOutOpponents === 1) return 'TAKE-OUT!';
  return null;
}

// Out-of-play rules at rest: same boundaries as while sliding, plus the
// hog line for an untouched delivery that never fully crossed.
export function applyOutRules(stones, deliveredStone) {
  for (const s of stones) {
    if (s.out || s.moving) continue;
    if (isOutOfBounds(s)) markOut(s);
  }
  if (deliveredStone && !deliveredStone.out && !deliveredStone.moving &&
      !deliveredStone.touched && !crossedHog(deliveredStone)) {
    markOut(deliveredStone); // burned: never fully crossed the hog line
    return 'hogged';
  }
  return null;
}

export function distanceToButton(stone) {
  return Math.hypot(stone.x - SHEET.house.x, stone.y - SHEET.house.y);
}

export function inHouse(stone) {
  return !stone.out && distanceToButton(stone) <= SHEET.house.radii[0] + STONE_RADIUS;
}

// A guard: live, outside the house, in front of the tee and fully across
// the hog line. Stones knocked back in front of the hog line after contact
// still count (free-guard-zone protection follows the stone).
export function isGuard(stone) {
  return !stone.out && !inHouse(stone) && stone.x < SHEET.house.x &&
    (crossedHog(stone) || stone.touched);
}

// End scoring: the team holding shot rock scores one per stone closer than the rival's
// best. Equal closest stones blank the end; ties for extra points count only strictly
// closer stones (GPT module 4 boundary rules).
export function scoreEnd(stones) {
  const live = stones.filter(inHouse).sort((a, b) => distanceToButton(a) - distanceToButton(b));
  if (!live.length) return { team: -1, points: 0, shot: null };
  const winner = live[0].team;
  const rivalBest = live.find(s => s.team !== winner);
  const limit = rivalBest ? distanceToButton(rivalBest) : Infinity;
  if (rivalBest && Math.abs(distanceToButton(live[0]) - limit) < 1e-9)
    return { team: -1, points: 0, shot: live[0] }; // tied shot rock: blank
  const points = live.filter(s => s.team === winner && distanceToButton(s) < limit - 1e-9).length;
  return { team: winner, points, shot: live[0] };
}

// Simulate the delivery line for the aim preview; stops at the first stone
// it would meet and truncates at the same boundaries that judge the real
// stone. options.freeRun keeps the untruncated glide endpoint the AI
// reverse-solve needs (its target is in bounds; truncating would skew aim).
export function predictPath(angle, weight, spin, stones, options = {}) {
  const ghost = makeStone(-1, SHEET.hack.x, SHEET.hack.y);
  launchStone(ghost, angle, weight, spin);
  const points = [{ x: ghost.x, y: ghost.y }];
  let hit = null;
  for (let i = 0; i < 2400 && ghost.moving; i++) {
    stepStone(ghost, 1 / 120, 0);
    if (i % 12 === 0) points.push({ x: ghost.x, y: ghost.y });
    for (const s of stones) {
      if (!s.out && Math.hypot(s.x - ghost.x, s.y - ghost.y) < STONE_RADIUS * 2) { hit = s; break; }
    }
    if (hit || (!options.freeRun && isOutOfBounds(ghost))) break;
  }
  points.push({ x: ghost.x, y: ghost.y });
  return { points, rest: { x: ghost.x, y: ghost.y }, hit };
}

// Full-shot simulation on cloned stones (GPT module 2 candidate verification): delivers
// one stone and runs the same 120 Hz physics to rest, then applies out rules.
export function simulateShot(stones, team, angle, weight, spin, sweep = 0) {
  const sim = stones.filter(s => !s.out).map(s => ({ ...s, vx: 0, vy: 0, moving: false, trail: [] }));
  const delivered = makeStone(team, SHEET.hack.x, SHEET.hack.y);
  launchStone(delivered, angle, weight, spin);
  sim.push(delivered);
  let hits = 0;
  for (let i = 0; i < 120 * 25 && anyMoving(sim); i++) {
    for (const s of sim) stepStone(s, 1 / 120, s === delivered ? sweep : 0);
    for (let a = 0; a < sim.length; a++)
      for (let b = a + 1; b < sim.length; b++)
        if (collideStones(sim[a], sim[b]) > 0) hits++;
    markEarlyOuts(sim);
  }
  const hogged = applyOutRules(sim, delivered);
  return { stones: sim, delivered, hits, hogged };
}

// Delivery speed that stops at a target distance on clean ice (draw weight helper).
export function weightForDistance(distance) {
  return Math.sqrt(2 * PHYSICS.friction * Math.max(0, distance));
}
