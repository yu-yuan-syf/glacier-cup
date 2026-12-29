// Glacier Cup — game flow: title/modes, aiming, delivery, sweeping, AI turns, ends, challenges.
// Physics, AI and rendering live in their own modules so each can be swapped independently.
import { VIEW, RENDER_SCALE, SHEET, STONE_RADIUS, STONES_PER_END, DEFAULT_ENDS, PHYSICS, TEAMS, DIFFICULTIES } from './config.js';
import { makeStone, launchStone, stepStone, collideStones, anyMoving, applyOutRules,
         predictPath, scoreEnd, distanceToButton, inHouse, isGuard, stoneSpeed } from './physics.js';
import { chooseAiShot, describeEnd } from './ai.js';
import { drawArena, drawSheet, drawStone, drawBrushTrail, drawSweepers, drawAimPreview,
         drawScoreboard, drawButton, wrapText } from './render.js';
import { initAudio, setSlideLevel, playClack, playRelease, playSweep, playScore, playWhistle, toggleMute, isMuted } from './audio.js';

const canvas = document.getElementById('game');
canvas.width = VIEW.width * RENDER_SCALE;
canvas.height = VIEW.height * RENDER_SCALE;
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = true;
ctx.imageSmoothingQuality = 'high';
const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';

// Shot challenges adapted from the GPT "module 5" drills (positions mapped from
// metres to pixels; pass checks judged on the simulated result, short shots fail).
const CHALLENGES = [
  { name: '1 · Draw to the Button', goal: 'Stop your stone inside the red ring.', stones: [],
    pass: s => { const r = s.stones.find(x => x.delivered); return r && !r.out && distanceToButton(r) <= 34; } },
  { name: '2 · Hit and Stay', goal: 'Knock the gold stone out of play and stay in the house.', stones: [[1, 790, 411]],
    pass: s => s.stones.filter(x => x.team === 1).every(x => x.out) &&
      inHouse(s.stones.find(x => x.delivered)) },
  { name: '3 · Lay a Guard', goal: 'Stop in the guard zone, short of the house, without touching your stone.', stones: [[0, 798, 326]],
    pass: s => { const r = s.stones.find(x => x.delivered);
      return r && !r.out && !r.touched && r.x > SHEET.hogLineX && r.x < 758 && Math.abs(r.y - 330) < 46; } },
  { name: '4 · Freeze Round the Guard', goal: 'Curl past the guard and freeze tight on the gold stone.', stones: [[1, 805, 382], [1, 698, 360]],
    pass: s => { const r = s.stones.find(x => x.delivered), g = s.stones[0], guard = s.stones[1];
      return r && g && guard && inHouse(r) && !guard.touched &&
        Math.hypot(r.x - g.x, r.y - g.y) <= STONE_RADIUS * 2 + 14; } },
  { name: '5 · Double Take-Out', goal: 'Clear both gold stones right out of play.', stones: [[1, 783, 328], [1, 811, 401]],
    pass: s => s.stones.filter(x => x.team === 1).every(x => x.out) },
];

const state = {
  phase: 'title', mode: 'match', difficulty: 'pro', paused: false, help: false,
  stones: [], end: 1, totalEnds: DEFAULT_ENDS, score: [0, 0], hammerTeam: 0, turnTeam: 1,
  stonesLeft: [STONES_PER_END, STONES_PER_END], thrown: [0, 0],
  aimAngle: 0, weight: 272, spin: 1, sweeping: false, sweepLevel: 0, delivered: null,
  beforeShot: null, shotNo: 1, physAcc: 0,
  message: 'Welcome to the Glacier Cup.', call: '', banner: '', bannerUntil: 0,
  particles: [], brushTrail: [], aiTimer: 0, endTimer: 0, slowMoUntil: 0,
  challengeIndex: 0, challengeResult: '', cam: { scale: 1, x: 0, y: 0 }, shotScene: null, scoringStones: [],
};

function resetMatch() {
  state.mode = 'match'; state.end = 1; state.score = [0, 0]; state.hammerTeam = 0;
  startEnd();
}
function startEnd() {
  state.stones = []; state.thrown = [0, 0];
  state.stonesLeft = [STONES_PER_END, STONES_PER_END];
  state.turnTeam = 1 - state.hammerTeam; // non-hammer throws first
  state.delivered = null; state.brushTrail = []; state.particles = [];
  state.phase = 'aim';
  state.message = `End ${state.end}. ${TEAMS[state.turnTeam].name} to throw, hammer with ${TEAMS[state.hammerTeam].name}.`;
  state.call = '';
  maybeAiTurn();
}
function startChallenge(index) {
  state.mode = 'challenge'; state.challengeIndex = index; state.challengeResult = '';
  const level = CHALLENGES[index];
  state.stones = level.stones.map(([team, x, y]) => makeStone(team, x, y));
  state.turnTeam = 0; state.hammerTeam = 0; state.end = index + 1; state.totalEnds = CHALLENGES.length;
  state.score = [0, 0]; state.stonesLeft = [1, 0]; state.delivered = null;
  state.brushTrail = []; state.particles = []; state.phase = 'aim';
  state.message = level.goal; state.call = level.name.toUpperCase();
}
function currentStone() {
  const s = makeStone(state.turnTeam, SHEET.hack.x, SHEET.hack.y);
  return s;
}
function throwStone(angle, weight, spin, callLabel) {
  // Snapshot for free-guard-zone settlement (GPT module 4).
  state.beforeShot = state.stones.map(s => ({ ...s, trail: [] }));
  state.shotNo = state.thrown[0] + state.thrown[1] + 1;
  state.sweepLevel = 0;
  const stone = currentStone();
  launchStone(stone, angle, weight, spin);
  state.stones.push(stone);
  state.delivered = stone;
  state.thrown[state.turnTeam]++;
  state.stonesLeft[state.turnTeam]--;
  state.brushTrail = [];
  state.phase = 'slide';
  state.call = callLabel || '';
  state.message = state.turnTeam === 0 ? 'Stone away — hold SPACE or the SWEEP button to sweep!' : 'Skip Nova delivers…';
  initAudio(); playRelease();
}
function maybeAiTurn() {
  if (state.mode === 'match' && state.phase === 'aim' && state.turnTeam === 1) {
    state.phase = 'aiWait'; state.aiTimer = performance.now() + DIFFICULTIES[state.difficulty].aiThinkMs;
    state.message = 'Skip Nova is reading the house…';
  }
}
function finishShot() {
  const hogged = applyOutRules(state.stones, state.delivered);
  // Free guard zone: in the first five shots, knocking an opposing guard out of play
  // is a foul — the delivered stone is removed and the sheet is restored.
  if (state.mode === 'match' && state.shotNo <= 5 && state.beforeShot) {
    const foul = state.beforeShot.some((b, i) =>
      b.team !== state.delivered.team && isGuard(b) && state.stones[i] && state.stones[i].out);
    if (foul) {
      state.stones = state.beforeShot;
      state.delivered = null; setSlideLevel(0, false);
      state.message = 'Free guard zone foul! The guard is restored and the stone is removed.';
      playWhistle();
      const totalThrown = state.thrown[0] + state.thrown[1];
      if (totalThrown >= STONES_PER_END * 2) { finishEnd(); return; }
      state.turnTeam = 1 - state.turnTeam; state.phase = 'aim'; maybeAiTurn();
      return;
    }
  }
  setSlideLevel(0, false);
  if (state.mode === 'challenge') {
    const level = CHALLENGES[state.challengeIndex];
    const passed = !!level.pass(state);
    state.challengeResult = passed ? '★ CHALLENGE COMPLETE!' : 'Not quite — try again.';
    state.message = passed ? 'Beautiful shot. Next challenge when ready.' : level.goal;
    state.phase = 'challengeDone';
    if (passed) playScore(2); else playWhistle();
    return;
  }
  if (hogged) { state.message = 'Hogged! The stone never crossed the hog line and is removed.'; playWhistle(); }
  const totalThrown = state.thrown[0] + state.thrown[1];
  if (totalThrown >= STONES_PER_END * 2) { finishEnd(); return; }
  state.turnTeam = 1 - state.turnTeam;
  state.phase = 'aim';
  if (!hogged) state.message = describeEnd(state.stones, state.hammerTeam);
  maybeAiTurn();
}
function finishEnd() {
  const result = scoreEnd(state.stones);
  state.phase = 'endScore'; state.endTimer = performance.now() + 3400;
  state.scoringStones = result.team === -1 ? [] :
    state.stones.filter(s => s.team === result.team && inHouse(s) &&
      distanceToButton(s) < Math.min(...state.stones.filter(o => o.team !== result.team && inHouse(o)).map(distanceToButton), Infinity));
  if (result.team === -1) {
    state.banner = `END ${state.end} — BLANKED`;
    state.message = 'No stones in the house. Hammer stays put.';
  } else {
    state.score[result.team] += result.points;
    state.banner = `${TEAMS[result.team].name} SCORES ${result.points}`;
    state.message = `${TEAMS[result.team].name} takes ${result.points} in end ${state.end}.`;
    state.hammerTeam = 1 - result.team;
    playScore(result.points);
  }
  state.bannerUntil = performance.now() + 3400;
}
function afterEnd() {
  if (state.end >= state.totalEnds) {
    state.phase = 'matchEnd';
    const [a, b] = state.score;
    state.banner = a === b ? 'MATCH DRAWN' : `${TEAMS[a > b ? 0 : 1].name} WINS THE GLACIER CUP!`;
    state.message = `Final score — Ruby ${a}, Gold ${b}.`;
    playScore(3);
  } else { state.end++; startEnd(); }
}

function stepPhysics(dt) {
  const delivered = state.delivered;
  for (const s of state.stones) {
    const sweeping = s === delivered && s.team === 0 ? state.sweepLevel : 0;
    stepStone(s, dt, sweeping);
    if (s.out && s.fade > 0) s.fade = Math.max(0, s.fade - dt * 0.7);
  }
  for (let i = 0; i < state.stones.length; i++)
    for (let j = i + 1; j < state.stones.length; j++) {
      const impact = collideStones(state.stones[i], state.stones[j]);
      if (impact > 18) {
        playClack(impact);
        spawnIceSpray((state.stones[i].x + state.stones[j].x) / 2, (state.stones[i].y + state.stones[j].y) / 2, impact);
        if (impact > 120) state.slowMoUntil = performance.now() + 420; // collision slow-motion
      }
    }
  if (delivered && delivered.moving) {
    setSlideLevel(stoneSpeed(delivered), state.sweeping);
    if (state.sweepLevel > 0.2 && delivered.team === 0) {
      state.brushTrail.push({ x: delivered.x, y: delivered.y });
      if (state.brushTrail.length > 240) state.brushTrail.shift();
      spawnIceSpray(delivered.x + 26, delivered.y, 26);
      if (Math.random() < 0.3) playSweep();
    }
  }
  state.particles = state.particles.filter(p => (p.life -= dt * 2.4) > 0);
  for (const p of state.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 130 * dt; }
  if (state.phase === 'slide' && !anyMoving(state.stones)) finishShot();
}
function spawnIceSpray(x, y, power) {
  const n = Math.min(30, 7 + Math.floor(power / 8));
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 30 + Math.random() * power * 0.55;
    state.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 26, r: 0.8 + Math.random() * 2.0, life: 0.55 + Math.random() * 0.45 });
  }
}

// ---------- staged scenes for screenshots (?shot=cover|sweep|collision|score) ----------
function stageScene(name) {
  state.shotScene = name; state.mode = 'match'; state.end = 3; state.totalEnds = 4;
  state.score = [4, 3]; state.hammerTeam = 0; state.turnTeam = 0;
  state.stonesLeft = [3, 3]; state.thrown = [5, 5]; state.scoringStones = [];
  state.cam = { scale: 1, x: 0, y: 0 };
  const put = (team, x, y, spin = 1) => { const s = makeStone(team, x, y); s.spin = spin; state.stones.push(s); return s; };
  state.stones = [];
  state.message = 'End 3 — Gold holds shot rock, hammer with Ruby.';
  if (name === 'cover') {
    put(1, 868, 284); put(0, 826, 420); put(1, 862, 392); put(1, 636, 286);
    state.phase = 'aim'; state.aimAngle = -0.075; state.weight = 280; state.spin = 1;
    state.call = 'DRAW FOR TWO';
    state.message = 'Ruby lies shot with hammer in hand — curl it onto the button.';
    state.brushTrail = [];
  } else if (name === 'sweep') {
    put(1, 852, 296); put(0, 826, 420); put(1, 862, 392);
    state.phase = 'slide'; state.sweeping = true; state.sweepLevel = 1; state.call = 'SWEEP! SWEEP!';
    const s = put(0, 512, 378); s.vx = 235; s.vy = -9; s.moving = true; s.delivered = true; state.delivered = s;
    state.brushTrail = Array.from({ length: 80 }, (_, i) => ({ x: 210 + i * 3.8, y: 398 - i * 0.26 + Math.sin(i / 6) * 2.5 }));
    for (let i = 0; i < 44; i++) state.particles.push({ x: 540 + Math.random() * 46, y: 356 + Math.random() * 44,
      vx: 40, vy: -20, r: 1.6 + Math.random() * 2.6, life: 0.9 });
    state.message = 'Sweeping stretches the slide and straightens the curl.';
  } else if (name === 'collision') {
    put(0, 826, 420); put(1, 862, 392);
    state.phase = 'slide'; state.call = 'TAKE-OUT!';
    const hit = put(0, 786, 356); hit.vx = 120; hit.vy = 34; hit.moving = true; hit.delivered = true; state.delivered = hit;
    const gold = put(1, 856, 302); gold.vx = 210; gold.vy = -88; gold.moving = true;
    state.impact = { x: 812, y: 332, dx: 0.82, dy: -0.57 };
    for (let i = 0; i < 64; i++) state.particles.push({ x: 812 + (Math.random() - 0.5) * 84, y: 332 + (Math.random() - 0.5) * 84,
      vx: 70, vy: -36, r: 2.0 + Math.random() * 3.6, life: 0.95 });
    state.brushTrail = [];
    state.message = 'Granite on granite — the take-out connects!';
  } else if (name === 'score') {
    const r1 = put(0, 794, 350), r2 = put(0, 824, 388);
    put(1, 850, 322); put(1, 756, 408); put(1, 636, 292);
    state.phase = 'endScore'; state.banner = 'RUBY SCORES 2'; state.bannerUntil = Infinity;
    state.score = [6, 3]; state.hammerTeam = 1; state.stonesLeft = [0, 0];
    state.scoringStones = [r1, r2];
    state.message = 'Ruby counts two. Hammer passes to Gold.';
    state.call = 'END 3 COMPLETE';
  }
}

// ---------- input ----------
const buttons = [];
function layoutButtons() {
  buttons.length = 0;
  const y = 646, h = 52;
  const add = (id, label, x, w, fontSize = 15) => buttons.push({ id, label, x, y, w, h, fontSize });
  if (state.phase === 'title') return;
  const aiming = state.phase === 'aim' && state.turnTeam === 0;
  if (aiming) {
    add('spinL', '↺ LEFT CURL', 36, 128); add('spin0', '— STRAIGHT', 172, 128); add('spinR', 'RIGHT CURL ↻', 308, 138);
    add('wDown', 'WEIGHT −', 462, 104); add('wUp', 'WEIGHT +', 574, 104);
  }
  if (state.phase === 'slide' && state.delivered && state.delivered.team === 0)
    add('sweep', '🧹 SWEEP! (hold)', aiming ? 694 : 36, aiming ? 242 : 420, 19);
  else if (state.phase === 'challengeDone')
    add('next', state.challengeResult.includes('COMPLETE') && state.challengeIndex < CHALLENGES.length - 1 ? 'NEXT CHALLENGE ▶' : 'RETRY ↻', 36, 420, 18);
  else if (state.phase === 'endScore')
    add('nextEnd', state.end >= state.totalEnds ? 'FINAL RESULT ▶' : 'NEXT END ▶', 36, 420, 19);
  else if (state.phase === 'matchEnd') add('again', 'PLAY AGAIN ▶', 36, 420, 18);
  else if (aiming) add('throw', 'THROW STONE ▶', 694, 242, 19);
  else add('wait', state.phase === 'aiWait' ? 'NOVA IS THINKING…' : 'STONE SLIDING…', 36, 420, 17);
  add('help', '? HELP', 958, 86); add('pause', state.paused ? '▶ RESUME' : '❚❚ PAUSE', 1052, 92);
  add('mute', isMuted() ? '🔇' : '🔊', 1152, 56); add('menu', 'MENU', 1216, 48, 13);
}
function pointerPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * VIEW.width / r.width, y: (e.clientY - r.top) * VIEW.height / r.height };
}
let drag = null;
canvas.addEventListener('pointerdown', e => {
  initAudio();
  const p = pointerPos(e);
  layoutButtons();
  const b = buttons.find(b => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
  if (b) { pressButton(b.id, true); canvas.setPointerCapture(e.pointerId); return; }
  if (state.phase === 'title') { titleClick(p); return; }
  if (state.help) { state.help = false; return; }
  drag = { start: p, now: p };
  if (state.phase === 'slide') state.sweeping = true;
});
canvas.addEventListener('pointermove', e => {
  const p = pointerPos(e);
  if (drag) {
    drag.now = p;
    const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    if (state.phase === 'aim' && state.turnTeam === 0 && Math.hypot(dx, dy) > 12) {
      state.aimAngle = Math.atan2(dy, Math.max(30, dx));
      state.weight = clampWeight(190 + Math.hypot(dx, dy) * 0.85);
    }
  } else if (state.phase === 'aim' && state.turnTeam === 0 && p.x > SHEET.hack.x + 40 && p.y < 640) {
    state.aimAngle = Math.atan2(p.y - SHEET.hack.y, p.x - SHEET.hack.x) - state.spin * 0.045;
  }
});
canvas.addEventListener('pointerup', e => {
  const p = pointerPos(e);
  layoutButtons();
  const b = buttons.find(b => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
  if (b && b.id === 'sweep') state.sweeping = false;
  if (drag && state.phase === 'aim' && state.turnTeam === 0) {
    const dx = drag.now.x - drag.start.x, dy = drag.now.y - drag.start.y;
    if (Math.hypot(dx, dy) > 55 && dx > 25) throwStone(state.aimAngle, state.weight, state.spin, 'YOUR SHOT');
  }
  drag = null;
  if (state.phase !== 'slide') state.sweeping = false;
});
canvas.addEventListener('wheel', e => {
  if (state.phase === 'aim') state.weight = clampWeight(state.weight + (e.deltaY < 0 ? 6 : -6));
  e.preventDefault();
}, { passive: false });
function clampWeight(w) { return Math.max(PHYSICS.minWeight, Math.min(PHYSICS.maxWeight, w)); }

function pressButton(id, down) {
  if (id === 'spinL') state.spin = -1;
  else if (id === 'spin0') state.spin = 0;
  else if (id === 'spinR') state.spin = 1;
  else if (id === 'wDown') state.weight = clampWeight(state.weight - 9);
  else if (id === 'wUp') state.weight = clampWeight(state.weight + 9);
  else if (id === 'throw' && state.phase === 'aim' && state.turnTeam === 0)
    throwStone(state.aimAngle, state.weight, state.spin, 'YOUR SHOT');
  else if (id === 'sweep') state.sweeping = down;
  else if (id === 'help') state.help = !state.help;
  else if (id === 'pause') state.paused = !state.paused;
  else if (id === 'mute') toggleMute();
  else if (id === 'menu') { state.phase = 'title'; state.cam = { scale: 1, x: 0, y: 0 }; }
  else if (id === 'nextEnd' && state.phase === 'endScore') { state.cam = { scale: 1, x: 0, y: 0 }; state.bannerUntil = 0; afterEnd(); }
  else if (id === 'again') { state.totalEnds = DEFAULT_ENDS; resetMatch(); }
  else if (id === 'next') {
    if (state.challengeResult.includes('COMPLETE') && state.challengeIndex < CHALLENGES.length - 1)
      startChallenge(state.challengeIndex + 1);
    else startChallenge(state.challengeIndex);
  }
}
const titleCards = [
  { id: 'match', x: 150, y: 430, w: 300, h: 150, title: 'QUICK MATCH', sub: '4 ends vs Skip Nova' },
  { id: 'challenge', x: 490, y: 430, w: 300, h: 150, title: 'SHOT CHALLENGES', sub: '5 famous curling shots' },
  { id: 'tutorial', x: 830, y: 430, w: 300, h: 150, title: '30-SECOND TUTORIAL', sub: 'Aim · weight · sweep' },
];
function titleClick(p) {
  for (const c of titleCards) {
    if (p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h) {
      if (c.id === 'match') { state.totalEnds = DEFAULT_ENDS; resetMatch(); }
      else if (c.id === 'challenge') startChallenge(0);
      else { state.help = true; state.totalEnds = DEFAULT_ENDS; resetMatch(); }
      return;
    }
  }
  if (p.y > 600 && p.y < 660) { // difficulty cycler
    const keys = Object.keys(DIFFICULTIES);
    state.difficulty = keys[(keys.indexOf(state.difficulty) + 1) % keys.length];
  }
}
window.addEventListener('keydown', e => {
  initAudio();
  const k = e.key.toLowerCase();
  if (k === ' ' && state.phase === 'slide') { state.sweeping = true; e.preventDefault(); }
  else if (k === 'enter' && state.phase === 'aim' && state.turnTeam === 0) throwStone(state.aimAngle, state.weight, state.spin, 'YOUR SHOT');
  else if (k === 'arrowleft' || k === 'a') state.aimAngle -= 0.006;
  else if (k === 'arrowright' || k === 'd') state.aimAngle += 0.006;
  else if (k === 'arrowup' || k === 'w') state.weight = clampWeight(state.weight + 6);
  else if (k === 'arrowdown' || k === 's') state.weight = clampWeight(state.weight - 6);
  else if (k === 'q') state.spin = -1;
  else if (k === 'e') state.spin = 1;
  else if (k === 'p') state.paused = !state.paused;
  else if (k === 'm') toggleMute();
  else if (k === 'h' || k === '?') state.help = !state.help;
  else if (k === 'escape') { state.help = false; state.paused = false; }
});
window.addEventListener('keyup', e => { if (e.key === ' ') state.sweeping = false; });

function fitCanvas() {
  const scale = Math.min(window.innerWidth / VIEW.width, window.innerHeight / VIEW.height);
  canvas.style.width = VIEW.width * scale + 'px';
  canvas.style.height = VIEW.height * scale + 'px';
}
window.addEventListener('resize', fitCanvas); fitCanvas();

// ---------- drawing ----------
function drawTitle(t) {
  drawArena(ctx, t); drawSheet(ctx);
  // A staged house so the menu already looks like curling.
  const demo = [[1, 786, 338], [0, 812, 386], [1, 838, 330], [0, 806, 352], [0, 640, 318]];
  for (const [team, x, y] of demo) drawStone(ctx, makeStone(team, x, y), t, false);
  ctx.fillStyle = 'rgba(6,20,42,0.82)'; ctx.fillRect(0, 92, VIEW.width, 552);
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffd75e'; ctx.font = `900 74px ${FONT}`;
  ctx.fillText('GLACIER CUP', VIEW.width / 2, 196);
  ctx.fillStyle = '#eaf4ff'; ctx.font = `700 24px ${FONT}`;
  ctx.fillText('Championship curling — draw, guard, freeze and take out Skip Nova', VIEW.width / 2, 238);
  ctx.font = `600 17px ${FONT}`; ctx.fillStyle = '#a9cbe9';
  ctx.fillText('Real curl and sweeping physics · hammer advantage · house-cam scoreboard', VIEW.width / 2, 272);
  for (const c of titleCards) {
    const cardGrad = ctx.createLinearGradient(c.x, c.y, c.x, c.y + c.h);
    cardGrad.addColorStop(0, 'rgba(24,60,106,0.96)'); cardGrad.addColorStop(1, 'rgba(8,28,56,0.96)');
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
    ctx.fillStyle = cardGrad;
    ctx.beginPath(); ctx.roundRect(c.x, c.y, c.w, c.h, 18); ctx.fill(); ctx.restore();
    ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `800 25px ${FONT}`;
    wrapText(ctx, c.title, c.x + c.w / 2, c.y + 58, c.w - 30, 30);
    ctx.fillStyle = '#a9cbe9'; ctx.font = `600 16px ${FONT}`;
    ctx.fillText(c.sub, c.x + c.w / 2, c.y + 112);
  }
  ctx.fillStyle = '#eaf4ff'; ctx.font = `700 18px ${FONT}`;
  ctx.fillText(`AI difficulty: ${DIFFICULTIES[state.difficulty].label}  (click to change)`, VIEW.width / 2, 632);
  ctx.font = `600 14px ${FONT}`; ctx.fillStyle = '#8fb6dd';
  ctx.fillText('Drag to aim & set weight · release to throw · hold SPACE to sweep · Q/E curl · P pause', VIEW.width / 2, 662);
}
function drawHelp() {
  ctx.fillStyle = 'rgba(5,16,34,0.88)'; ctx.fillRect(190, 110, 900, 500);
  ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 2; ctx.strokeRect(190, 110, 900, 500);
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffd75e'; ctx.font = `900 36px ${FONT}`;
  ctx.fillText('HOW TO CURL IN 30 SECONDS', 640, 168);
  ctx.fillStyle = '#eaf4ff'; ctx.font = `600 20px ${FONT}`; ctx.textAlign = 'left';
  const lines = [
    '1 · AIM — Move the mouse or drag: the dotted line bends with your curl.',
    '2 · WEIGHT — Drag further (or W/S, wheel) for a heavier stone. The ring',
    '      shows where it stops; CONTACT! means it will hit that stone.',
    '3 · CURL — Q = left, E = right. Rotation bends the line as it slows.',
    '4 · SWEEP — Hold SPACE while your stone slides: sweeping stretches',
    '      the slide and straightens the curl. Watch the brush trail!',
    '5 · SCORE — After 8 stones each, the team closest to the button',
    '      scores one per stone nearer than the rival best. Hammer throws last.',
    'Cross the red hog line or the stone is burned. Sidelines and the',
    'back line remove stones. First five shots: guards are protected',
    '(free guard zone) — knock one out and the sheet is restored.',
  ];
  lines.forEach((line, i) => ctx.fillText(line, 250, 222 + i * 34));
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffd75e'; ctx.font = `800 18px ${FONT}`;
  ctx.fillText('Click anywhere to play', 640, 580);
}
function weightLabel() {
  const w = state.weight;
  return w < 235 ? 'GUARD WEIGHT' : w < 292 ? 'DRAW WEIGHT' : w < 355 ? 'HIT WEIGHT' : 'TAKE-OUT WEIGHT';
}
function draw(t) {
  ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0);
  if (state.phase === 'title') { drawTitle(t); if (state.help) drawHelp(); return; }
  drawArena(ctx, t);
  ctx.save();
  if (state.cam.scale !== 1) {
    ctx.translate(VIEW.width / 2 - 160, VIEW.height / 2);
    ctx.scale(state.cam.scale, state.cam.scale);
    ctx.translate(-state.cam.x, -state.cam.y);
  }
  drawSheet(ctx);
  drawBrushTrail(ctx, state.brushTrail, state.particles);
  const shot = state.stones.filter(inHouse).sort((a, b) => distanceToButton(a) - distanceToButton(b))[0];
  for (const s of state.stones) drawStone(ctx, s, t, state.phase === 'endScore' ? state.scoringStones.includes(s) : s === shot && state.phase !== 'slide');
  if (state.phase === 'aim' && state.turnTeam === 0) {
    const path = predictPath(state.aimAngle, state.weight, state.spin, state.stones);
    drawAimPreview(ctx, path, weightLabel(), state.spin);
    drawStone(ctx, currentStone(), t, true);
  }
  if (state.phase === 'slide' && state.sweeping && state.delivered && state.delivered.team === 0)
    drawSweepers(ctx, state.delivered, t, 0);
  ctx.restore();
  drawScoreboard(ctx, state);
  layoutButtons();
  for (const b of buttons) {
    const active = (b.id === 'spinL' && state.spin === -1) || (b.id === 'spin0' && state.spin === 0) ||
      (b.id === 'spinR' && state.spin === 1) || (b.id === 'sweep' && state.sweeping) || b.id === 'throw';
    drawButton(ctx, b, active);
  }
  // Big weight meter pill above the buttons — core shot info, always readable.
  if (state.phase === 'aim' && state.turnTeam === 0) {
    const x = 36, y = 596, w = 420, frac = (state.weight - PHYSICS.minWeight) / (PHYSICS.maxWeight - PHYSICS.minWeight);
    ctx.fillStyle = 'rgba(8,24,48,0.94)';
    ctx.beginPath(); ctx.roundRect(x, y, w, 42, 14); ctx.fill();
    ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#ffd75e'; ctx.font = `900 17px ${FONT}`; ctx.textAlign = 'left';
    ctx.fillText(weightLabel(), x + 16, y + 27);
    const bx = x + 196, bw = w - 212;
    const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    grad.addColorStop(0, '#37c978'); grad.addColorStop(0.55, '#ffd75e'); grad.addColorStop(1, '#d7263d');
    ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fillRect(bx, y + 13, bw, 16);
    ctx.fillStyle = grad; ctx.fillRect(bx, y + 13, bw * frac, 16);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(bx, y + 13, bw, 16);
  }
  if (state.phase === 'slide' && state.delivered) {
    const kmh = (stoneSpeed(state.delivered) / 28).toFixed(1);
    ctx.fillStyle = 'rgba(8,24,48,0.94)';
    ctx.beginPath(); ctx.roundRect(36, 596, 300, 42, 14); ctx.fill();
    ctx.strokeStyle = '#7fd4ff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#cfe7ff'; ctx.font = `800 18px ${FONT}`; ctx.textAlign = 'left';
    ctx.fillText(`Stone speed ${kmh} km/h`, 56, 624);
  }
  if (state.phase === 'slide' && state.call === 'TAKE-OUT!') {
    ctx.save();
    ctx.translate(486, 196); ctx.rotate(-0.04);
    ctx.fillStyle = 'rgba(143,18,36,0.92)';
    ctx.beginPath(); ctx.roundRect(-190, -40, 380, 72, 16); ctx.fill();
    ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 3; ctx.stroke();
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = `900 46px ${FONT}`;
    ctx.fillText('TAKE-OUT!', 0, 14);
    ctx.restore();
    if (state.impact) { // direction arrow for the struck stone
      const { x, y, dx, dy } = state.impact;
      ctx.strokeStyle = '#ff8c00'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx * 92, y + dy * 92); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + dx * 112, y + dy * 112);
      ctx.lineTo(x + dx * 84 - dy * 15, y + dy * 84 + dx * 15);
      ctx.lineTo(x + dx * 84 + dy * 15, y + dy * 84 - dx * 15);
      ctx.closePath(); ctx.fillStyle = '#ff8c00'; ctx.fill();
    }
  }
  if (state.banner && performance.now() < state.bannerUntil) {
    const bannerGrad = ctx.createLinearGradient(120, 168, 840, 260);
    bannerGrad.addColorStop(0, 'rgba(10,34,68,0.88)'); bannerGrad.addColorStop(0.5, 'rgba(20,52,96,0.86)');
    bannerGrad.addColorStop(1, 'rgba(8,24,50,0.88)');
    ctx.fillStyle = bannerGrad;
    ctx.beginPath(); ctx.roundRect(120, 168, 720, 92, 16); ctx.fill();
    ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 3;
    ctx.shadowColor = 'rgba(255,190,40,0.55)'; ctx.shadowBlur = 16; ctx.stroke(); ctx.shadowBlur = 0;
    ctx.textAlign = 'center'; ctx.fillStyle = '#ffd75e'; ctx.font = `900 44px ${FONT}`;
    ctx.shadowColor = 'rgba(255,170,0,0.65)'; ctx.shadowBlur = 14;
    ctx.fillText(state.banner, 480, 228); ctx.shadowBlur = 0;
  }
  if (state.phase === 'challengeDone') {
    ctx.textAlign = 'center'; ctx.fillStyle = '#ffd75e'; ctx.font = `900 40px ${FONT}`;
    ctx.fillText(state.challengeResult, 480, 250);
  }
  if (state.paused) {
    ctx.fillStyle = 'rgba(5,16,34,0.65)'; ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = `900 54px ${FONT}`;
    ctx.fillText('PAUSED', VIEW.width / 2, 370);
  }
  if (state.help) drawHelp();
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const rawDt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!state.paused && !state.shotScene) {
    const dt = rawDt * (now < state.slowMoUntil ? 0.35 : 1);
    if (state.phase === 'slide') {
      // Brush intensity builds while held and decays when released (GPT brush model).
      if (state.sweeping) state.sweepLevel = Math.min(1, state.sweepLevel + dt * 2.6);
      else state.sweepLevel *= Math.exp(-dt / 0.28);
      state.physAcc += dt;
      let steps = 0;
      while (state.physAcc >= 1 / 120 && steps < 30) { stepPhysics(1 / 120); state.physAcc -= 1 / 120; steps++; }
      if (steps >= 30) state.physAcc = 0;
      // Gentle camera push following the delivered stone.
      if (state.delivered && state.delivered.moving) {
        state.cam.scale += (1.14 - state.cam.scale) * 0.03;
        state.cam.x += (state.delivered.x - state.cam.x) * 0.04;
        state.cam.y += (state.delivered.y - state.cam.y) * 0.04;
      }
    } else if (state.phase === 'aiWait' && now >= state.aiTimer) {
      const shot = chooseAiShot(state.stones, 1, state.stonesLeft[1], DIFFICULTIES[state.difficulty],
        Math.random, { level: state.difficulty, shotNo: state.thrown[0] + state.thrown[1] + 1 });
      throwStone(shot.angle, shot.weight, shot.spin, `NOVA CALLS: ${shot.call.toUpperCase()}`);
    } else if (state.phase === 'endScore' && now >= state.endTimer) {
      state.cam = { scale: 1, x: 0, y: 0 }; afterEnd();
    }
    if (state.phase === 'aim') state.cam.scale += (1 - state.cam.scale) * 0.06;
  }
  draw(now);
  requestAnimationFrame(frame);
}
const shotParam = new URLSearchParams(location.search).get('shot');
if (shotParam) stageScene(shotParam);
window.__glacier = { state, scoreEnd, predictPath, startChallenge, resetMatch, CHALLENGES };
requestAnimationFrame(frame);
