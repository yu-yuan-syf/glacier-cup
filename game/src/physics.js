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

// Out-of-play rules: sidelines, back line, and the hog line for an untouched delivery.
export function applyOutRules(stones, deliveredStone) {
  for (const s of stones) {
    if (s.out || s.moving) continue;
    if (s.y < SHEET.sideTop - 2 || s.y > SHEET.sideBottom + 2) s.out = true;
    if (s.x - STONE_RADIUS > SHEET.backLineX) s.out = true;
    if (s.x + STONE_RADIUS < SHEET.left) s.out = true;
  }
  if (deliveredStone && !deliveredStone.out && !deliveredStone.moving &&
      !deliveredStone.touched && deliveredStone.x + STONE_RADIUS < SHEET.hogLineX) {
    deliveredStone.out = true; // burned: never crossed the hog line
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

// A guard: live, outside the house, between the hog line and the tee (GPT module 4,
// mapped to pixels). Stones knocked back in front of the hog line after contact count too.
export function isGuard(stone) {
  return !stone.out && !inHouse(stone) && stone.x < SHEET.house.x &&
    (stone.x > SHEET.hogLineX || stone.touched);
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

// Simulate the delivery line for the aim preview; stops at the first stone it would meet.
export function predictPath(angle, weight, spin, stones) {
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
    if (hit || ghost.y < SHEET.sideTop || ghost.y > SHEET.sideBottom) break;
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
  }
  const hogged = applyOutRules(sim, delivered);
  return { stones: sim, delivered, hits, hogged };
}

// Delivery speed that stops at a target distance on clean ice (draw weight helper).
export function weightForDistance(distance) {
  return Math.sqrt(2 * PHYSICS.friction * Math.max(0, distance));
}
