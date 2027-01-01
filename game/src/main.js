// Glacier Cup — game flow: title/modes, aiming, delivery, sweeping, AI turns, ends, challenges.
// Physics, AI and rendering live in their own modules so each can be swapped independently.
import { VIEW, RENDER_SCALE, SHEET, STONE_RADIUS, STONES_PER_END, DEFAULT_ENDS, PHYSICS, TEAMS, DIFFICULTIES } from './config.js';
import { makeStone, launchStone, stepStone, collideStones, anyMoving, applyOutRules,
         predictPath, scoreEnd, distanceToButton, inHouse, isGuard, stoneSpeed,
         markEarlyOuts, updateCamera, CAM_HOME, weightLabelFor, isGuardStop,
         impactCall, settlementCall, GUARD_ZONE } from './physics.js';
import { chooseAiShot, describeEnd } from './ai.js';
import { drawArena, drawSheet, drawEndStrip, drawStone, drawBrushTrail, drawSweepers, drawAimPreview,
         drawScoreboard, drawButton, wrapText, glassPanel, setType, INK, SECONDARY, MUTED, GOLD } from './render.js';
import { initAudio, setSlideLevel, playClack, playRelease, playSweep, playScore, playWhistle, toggleMute, isMuted } from './audio.js';
import { compareSweep, recallLine } from './sweepLab.js';
import { drawCrew } from './crew.js';
import { FINALS, createFinal, readFinal } from './lastRock.js';
import { startTrace, sampleTrace, drawTracks, markCounters, drawFinalRibbon } from './iceReport.js';

// v6 upgrade switches (GPT modules, merged per-function onto v5.1):
// LAST_ROCK = three one-stone comeback positions; ICE_REPORT = broadcast
// ribbon + real-trajectory replay. Independent so either can roll back.
const LAST_ROCK = true, ICE_REPORT = true;

const canvas = document.getElementById('game');
canvas.width = VIEW.width * RENDER_SCALE;
canvas.height = VIEW.height * RENDER_SCALE;
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = true;
ctx.imageSmoothingQuality = 'high';
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Avenir Next", "Segoe UI", system-ui, sans-serif';

// Shot challenges adapted from the GPT "module 5" drills (positions mapped from
// metres to pixels; pass checks judged on the simulated result, short shots fail).
const CHALLENGES = [
  { name: '1 · Draw to the Button', goal: 'Stop your stone inside the red ring.', stones: [],
    pass: s => { const r = s.stones.find(x => x.delivered); return r && !r.out && distanceToButton(r) <= 34; } },
  { name: '2 · Hit and Stay', goal: 'Knock the gold stone out of play and stay in the house.', stones: [[1, 790, 411]],
    pass: s => s.stones.filter(x => x.team === 1).every(x => x.out) &&
      inHouse(s.stones.find(x => x.delivered)) },
  { name: '3 · Lay a Guard', goal: 'Stop in the marked guard zone, short of the house, without touching a stone.', stones: [[0, 798, 326]],
    pass: s => { const r = s.stones.find(x => x.delivered); return r && isGuardStop(r); } },
  { name: '4 · Freeze Round the Guard', goal: 'Curl past the guard and freeze tight on the gold stone.', stones: [[1, 805, 382], [1, 646, 360]],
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
  challengeIndex: 0, challengeResult: '', cam: { ...CAM_HOME }, shotScene: null, scoringStones: [],
  endScores: [], impactFx: null, hardHits: new Set(), aimLabel: 'DRAW WEIGHT',
  sweepPointerId: null, sweepKey: false, outBeforeShot: new Set(),
  aimLocked: false, noticeUntil: 0,
  finalInfo: null, tape: null, showTracks: false,
};

// Sweeping has two independent sources (pointer hold, SPACE key); releasing
// either one must not leave the brush stuck on.
function syncSweep() { state.sweeping = state.sweepPointerId !== null || state.sweepKey; }
function clearSweep() {
  state.sweepPointerId = null; state.sweepKey = false; state.sweeping = false; state.sweepLevel = 0;
}

function exitFinal() {
  if (state.finalInfo) {
    state.endTimer = 0; state.physAcc = 0; state.slowMoUntil = 0;
    state.aimAngle = 0; state.weight = 272; state.spin = 1;
    state.impactFx = null;
  }
  state.finalInfo = null; state.tape = null; state.showTracks = false;
  state.shotScene = null; state.aimLocked = false; state.noticeUntil = 0;
}
function openFinal(index) {
  clearSweep(); drag = null; setSlideLevel(0, false);
  Object.assign(state, createFinal(index), { tape: null, showTracks: false });
  state.aimLocked = false; state.noticeUntil = 0; state.paused = false; state.help = false;
}
function closeFinal() {
  // finishEnd has already advanced the real scoreboard. Never score it again.
  // The hog rule may remove a stationary stone only at settlement, so the
  // trace gets one forced final sample before the outcome is read.
  if (state.tape) sampleTrace(state.tape, state.stones, true);
  const info = state.finalInfo;
  info.outcome = readFinal(state);
  info.comparison = compareSweep(state);
  const o = info.outcome;
  state.endTimer = Infinity; // result stays until RETRY / NEXT / MENU
  state.impactFx = null; state.particles = []; state.brushTrail = [];
  state.showTracks = ICE_REPORT; state.cam = { ...CAM_HOME };
  state.banner = o.headline; state.bannerUntil = Infinity;
  const [a, b] = o.points;
  const result = a ? 'Ruby scores ' + a + '.' : b ? 'Gold scores ' + b + '.' : 'Blank end.';
  state.message = result + (o.win ? (o.badge ? ' Bonus earned!' : ' Try for the bonus.') :
    (o.draw ? ' A tie. Try for the win.' : ' Try the position again.'));
  state.call = o.badge || (o.win ? 'POSITION WON' : o.draw ? 'DRAW' : 'TRY AGAIN');
}
function resetMatch() {
  exitFinal();
  state.mode = 'match'; state.end = 1; state.score = [0, 0]; state.hammerTeam = 0; state.endScores = [];
  state.banner = ''; state.bannerUntil = 0; state.impactFx = null; clearSweep();
  state.aimLocked = false; state.noticeUntil = 0; state.paused = false;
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
  exitFinal();
  state.mode = 'challenge'; state.challengeIndex = index; state.challengeResult = '';
  const level = CHALLENGES[index];
  state.stones = level.stones.map(([team, x, y]) => makeStone(team, x, y));
  state.turnTeam = 0; state.hammerTeam = 0; state.end = index + 1; state.totalEnds = CHALLENGES.length;
  state.score = [0, 0]; state.stonesLeft = [1, 0]; state.delivered = null;
  state.banner = ''; state.bannerUntil = 0; state.impactFx = null; clearSweep();
  state.aimLocked = false; state.noticeUntil = 0; state.paused = false;
  state.brushTrail = []; state.particles = []; state.phase = 'aim';
  state.message = level.goal; state.call = level.name.toUpperCase();
}
function currentStone() {
  const s = makeStone(state.turnTeam, SHEET.hack.x, SHEET.hack.y);
  return s;
}
function throwStone(angle, weight, spin, callLabel) {
  // Snapshot for free-guard-zone settlement (GPT module 4), plus which
  // stones were already out so settlement can count newly-out opponents.
  state.beforeShot = state.stones.map(s => ({ ...s, trail: [] }));
  state.outBeforeShot = new Set(state.stones.map((s, i) => s.out ? i : -1).filter(i => i >= 0));
  state.shotNo = state.thrown[0] + state.thrown[1] + 1;
  clearSweep();
  const stone = currentStone();
  launchStone(stone, angle, weight, spin);
  if (state.finalInfo) state.finalInfo.release = {angle, weight, spin};
  state.stones.push(stone);
  state.delivered = stone;
  if (ICE_REPORT && state.finalInfo) state.tape = startTrace(state.stones);
  state.thrown[state.turnTeam]++;
  state.stonesLeft[state.turnTeam]--;
  state.brushTrail = [];
  state.impactFx = null; state.hardHits = new Set();
  state.phase = 'slide'; state.aimLocked = false;
  state.call = callLabel || '';
  state.message = state.turnTeam === 0 ? 'Stone away — hold SPACE or the SWEEP button to sweep!' : 'Skip Nova delivers…';
  initAudio(); playRelease();
}
function maybeAiTurn() {
  if (state.mode === 'match' && state.phase === 'aim' && state.turnTeam === 1) {
    state.phase = 'aiWait'; state.call = ''; // last shot's call dies with the turn
    // A foul/hogged notice keeps the message line for its full 1.5s: the AI
    // waits it out instead of overwriting it the same frame.
    const noticeLeft = state.noticeUntil - performance.now();
    state.aiTimer = performance.now() + Math.max(DIFFICULTIES[state.difficulty].aiThinkMs, noticeLeft);
    if (noticeLeft <= 0) state.message = 'Skip Nova is reading the house…';
  }
}
function finishShot() {
  clearSweep();
  const deliveredTeam = state.delivered ? state.delivered.team : -1;
  const hogged = applyOutRules(state.stones, state.delivered);
  // Free guard zone: in the first five shots, knocking an opposing guard out of play
  // is a foul — the delivered stone is removed and the sheet is restored.
  if (state.mode === 'match' && state.shotNo <= 5 && state.beforeShot) {
    const foul = state.beforeShot.some((b, i) =>
      b.team !== state.delivered.team && isGuard(b) && state.stones[i] && state.stones[i].out);
    if (foul) {
      state.stones = state.beforeShot;
      state.delivered = null; state.impactFx = null; state.call = ''; setSlideLevel(0, false);
      state.message = 'Free guard zone foul! The guard is restored and the stone is removed.';
      state.noticeUntil = performance.now() + 1500;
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
  if (hogged) { state.message = 'Hogged! The stone never fully crossed the hog line and is removed.'; state.noticeUntil = performance.now() + 1500; playWhistle(); }
  const totalThrown = state.thrown[0] + state.thrown[1];
  if (totalThrown >= STONES_PER_END * 2) { finishEnd(); return; }
  // Settlement broadcast: only now, after out rules and any FGZ rollback,
  // may the banner claim a take-out — counted from opposing stones that
  // newly left play on this shot.
  const newlyOut = state.stones.filter((s, i) =>
    s.out && s.team !== deliveredTeam && !state.outBeforeShot.has(i)).length;
  const settled = settlementCall(newlyOut);
  if (settled) {
    state.impactFx = { label: settled, arrows: state.impactFx ? state.impactFx.arrows : [],
                       until: performance.now() + 1800 };
  } else if (state.impactFx && state.impactFx.label.includes('HIT')) {
    state.impactFx = null; // hit but nothing left play: no take-out claim
  }
  state.turnTeam = 1 - state.turnTeam;
  state.phase = 'aim'; state.call = ''; state.aimLocked = false;
  if (!hogged) state.message = describeEnd(state.stones, state.hammerTeam);
  maybeAiTurn();
}
function finishEnd() {
  const result = scoreEnd(state.stones);
  state.impactFx = null; state.call = ''; state.aimLocked = false; // score banner stands alone
  state.phase = 'endScore'; state.endTimer = performance.now() + 3400;
  state.scoringStones = result.team === -1 ? [] :
    state.stones.filter(s => s.team === result.team && inHouse(s) &&
      distanceToButton(s) < Math.min(...state.stones.filter(o => o.team !== result.team && inHouse(o)).map(distanceToButton), Infinity));
  state.endScores[state.end - 1] = result.team === -1 ? [0, 0]
    : result.team === 0 ? [result.points, 0] : [0, result.points];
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
  if (state.finalInfo) closeFinal();
}
function afterEnd() {
  if (state.end >= state.totalEnds) {
    state.phase = 'matchEnd';
    const [a, b] = state.score;
    state.banner = a === b ? 'MATCH DRAWN' : `${TEAMS[a > b ? 0 : 1].name} WINS THE GLACIER CUP!`;
    state.bannerUntil = Infinity; // stays until the player leaves the final screen
    state.impactFx = null;
    state.message = `Final score — Ruby ${a}, Gold ${b}.`;
    playScore(3);
  } else { state.end++; startEnd(); }
}

function stepPhysics(dt) {
  // Integrate the brush on the same 120 Hz clock as the stone, also in captures.
  if (state.sweeping) state.sweepLevel = Math.min(1, state.sweepLevel + dt * 2.6);
  else state.sweepLevel *= Math.exp(-dt / 0.28);
  const delivered = state.delivered;
  if (state.finalInfo && delivered?.moving && state.sweepLevel > 0) state.finalInfo.swept = true;
  for (const s of state.stones) {
    const sweeping = s === delivered && s.team === 0 ? state.sweepLevel : 0;
    stepStone(s, dt, sweeping);
  }
  for (let i = 0; i < state.stones.length; i++)
    for (let j = i + 1; j < state.stones.length; j++) {
      const a = state.stones[i], b = state.stones[j];
      const speedA = stoneSpeed(a), speedB = stoneSpeed(b);
      const impact = collideStones(a, b);
      if (impact > 18) {
        playClack(impact);
        spawnIceSpray((a.x + b.x) / 2, (a.y + b.y) / 2, impact);
        if (impact > 120) state.slowMoUntil = performance.now() + 420; // collision slow-motion
        // Broadcast call from the real collision, judged against the
        // delivering team: the slower stone is the one struck, and only a
        // hard hit on a distinct opposing stone earns HIT / DOUBLE HIT
        // plus its flight arrow. Friendly stones knocked out stay quiet;
        // TAKE-OUT wording waits for settlement in finishShot.
        const struck = speedA <= speedB ? a : b;
        const label = delivered && impactCall(impact, delivered.team, struck.team, state.hardHits.size);
        if (label && !state.hardHits.has(struck)) {
          state.hardHits.add(struck);
          const sp = stoneSpeed(struck) || 1;
          const arrow = { x: struck.x, y: struck.y, dx: struck.vx / sp, dy: struck.vy / sp };
          const arrows = state.impactFx && label === 'DOUBLE HIT!'
            ? [...state.impactFx.arrows, arrow] : [arrow];
          state.impactFx = { label, arrows, until: performance.now() + 1500 };
        }
      }
    }
  markEarlyOuts(state.stones); // fully past back/side line = dead now, no 7s wait
  if (state.tape) sampleTrace(state.tape, state.stones);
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

// ---------- staged scenes for screenshots (?shot=sweep|aim|collision|score) ----------
// One story in four frames, all from the same real shot — nothing hand-placed
// mid-flight. End 4, Ruby down 3:4 (ends 0:2, 3:0, 0:2) with hammer and one
// stone left; Gold lies two in the house. The last rock
// (angle -0.028, weight 360, right curl, brief sweep) clears both Gold
// stones and counts two: Ruby wins 5-4. Each scene throws that stone and
// advances the real 120 Hz physics to an event-defined frame, then freezes.
function stageScene(name) {
  // Both entry routes use the same starting board and scoring code: the
  // screenshots stage Last Rock position 3 exactly as a player enters it.
  if (LAST_ROCK && ICE_REPORT) {
    openFinal(2); state.shotScene = name;
    state.aimAngle = -0.028; state.weight = 360; state.spin = 1;
    if (name === 'aim') return;
  } else {
  state.shotScene = name; state.mode = 'match'; state.end = 4; state.totalEnds = 4;
  state.score = [3, 4]; state.hammerTeam = 0; state.turnTeam = 0;
  state.stonesLeft = [1, 0]; state.thrown = [7, 8]; state.scoringStones = [];
  state.endScores = [[0, 2], [3, 0], [0, 2]];
  state.cam = { ...CAM_HOME }; state.impactFx = null; state.banner = ''; state.bannerUntil = 0;
  state.particles = []; state.brushTrail = [];
  const put = (team, x, y) => { const s = makeStone(team, x, y); state.stones.push(s); return s; };
  state.stones = [];
  put(1, 783, 328); put(1, 811, 401);   // Gold lying two in the house
  put(0, 760, 430);                      // Ruby counter in the house
  put(1, 700, 452); put(0, 700, 268);    // guards, both fully across the hog line
  if (name === 'aim') {
    state.phase = 'aim'; state.aimAngle = -0.028; state.weight = 360; state.spin = 1;
    state.call = 'LAST ROCK · TWO TO WIN';
    state.message = 'Down 3:4 with hammer: clear both Gold stones and count two.';
    return;
  }
  }
  throwStone(-0.028, 360, 1, 'FINAL ROCK');
  // Advance the real shot; sweeping schedule matches the verified take.
  let t = 0, afterSecondHit = -1;
  const advance = () => {
    state.sweeping = t >= 20 && t < 150;
    stepPhysics(1 / 120);
    t++;
  };
  if (name === 'sweep' || name === 'cover') {
    while (state.phase === 'slide' && state.delivered.x < 512 && t < 2400) advance();
    state.call = 'SWEEP! LAST ROCK';
    state.message = 'End 4, Ruby down 3:4 — sweep the last rock home!';
  } else if (name === 'collision') {
    while (state.phase === 'slide' && t < 2400) {
      advance();
      if (afterSecondHit < 0 && state.hardHits.size >= 2) afterSecondHit = 0;
      else if (afterSecondHit >= 0 && ++afterSecondHit >= 23) break;
    }
    if (state.impactFx) state.impactFx.until = Infinity; // frozen frame keeps its banner
    if (state.finalInfo && state.hardHits.size < 2)
      throw new Error('Capture stopped: second impact missing');
    state.call = 'DOUBLE HIT!';
    state.message = 'Granite on granite — both Gold stones are flying out!';
  } else if (name === 'score') {
    while (state.phase === 'slide' && t < 2400) advance();
    if (state.finalInfo) return; // closeFinal already dressed the result
    // finishShot -> finishEnd has settled it for real: score 5:4, end
    // record [2,0] appended, scoring stones highlighted. Clear the
    // collision dressing; the final banner names the result.
    state.impactFx = null; state.particles = []; state.brushTrail = [];
    state.banner = 'RUBY WINS 5–4'; state.bannerUntil = Infinity;
    state.hammerTeam = 0; // this end's hammer; render hides any next-end hammer
    state.call = 'END 4 COMPLETE';
    state.message = 'Last-rock double take-out — Ruby counts two and wins 5:4!';
  }
}

// ---------- input ----------
const buttons = [];
function layoutButtons() {
  buttons.length = 0;
  const y = 646, h = 52;
  const add = (id, label, x, w, fontSize = 15) => buttons.push({ id, label, x, y, w, h, fontSize });
  if (state.phase === 'title') return;
  if (state.finalInfo?.outcome) {
    add('finalRetry', 'RETRY', 36, 196, 16);
    if (ICE_REPORT) add('paths', state.showTracks ? 'HIDE PATHS' : 'SHOW PATHS', 244, 210, 16);
    const next = state.finalInfo.index < FINALS.length - 1;
    add('finalNext', next ? 'NEXT POSITION ▶' : 'BACK TO MENU', 466, 232, 16);
    if (state.finalInfo.release) add('recall', 'SAME LINE', 710, 226, 16);
    add('help', '? HELP', 958, 86); add('pause', state.paused ? '▶ RESUME' : '❚❚ PAUSE', 1052, 92);
    add('mute', isMuted() ? 'MUTED' : 'SOUND', 1152, 56, 11); add('menu', 'MENU', 1216, 48, 11);
    return;
  }
  const aiming = state.phase === 'aim' && state.turnTeam === 0;
  if (aiming) {
    add('spinL', '↺ LEFT CURL', 36, 128); add('spin0', '— STRAIGHT', 172, 128); add('spinR', 'RIGHT CURL ↻', 308, 138);
    add('wDown', 'WEIGHT −', 462, 104); add('wUp', 'WEIGHT +', 574, 104);
  }
  if (state.phase === 'slide' && state.delivered && state.delivered.team === 0)
    add('sweep', 'SWEEP! (hold)', aiming ? 694 : 36, aiming ? 242 : 420, 17);
  else if (state.phase === 'challengeDone')
    add('next', state.challengeResult.includes('COMPLETE') && state.challengeIndex < CHALLENGES.length - 1 ? 'NEXT CHALLENGE ▶' : 'RETRY ↻', 36, 420, 18);
  else if (state.phase === 'endScore')
    add('nextEnd', state.end >= state.totalEnds ? 'FINAL RESULT ▶' : 'NEXT END ▶', 36, 420, 17);
  else if (state.phase === 'matchEnd') add('again', 'PLAY AGAIN ▶', 36, 420, 18);
  else if (aiming) add('throw', 'THROW STONE ▶', 694, 242, 17);
  else add('wait', state.phase === 'aiWait' ? 'NOVA IS THINKING…' : 'STONE SLIDING…', 36, 420, 17);
  add('help', '? HELP', 958, 86); add('pause', state.paused ? '▶ RESUME' : '❚❚ PAUSE', 1052, 92);
  add('mute', isMuted() ? 'MUTED' : 'SOUND', 1152, 56, 11); add('menu', 'MENU', 1216, 48, 11);
}
function pointerPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * VIEW.width / r.width, y: (e.clientY - r.top) * VIEW.height / r.height };
}
let drag = null;
const onSheet = p => p.x >= SHEET.left && p.x <= SHEET.right && p.y >= SHEET.top && p.y <= SHEET.bottom;
canvas.addEventListener('pointerdown', e => {
  initAudio();
  const p = pointerPos(e);
  layoutButtons();
  const b = buttons.find(b => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
  // Pause/help intercept everything except their own escape hatches.
  if (state.paused || state.help) {
    if (b && ['pause', 'help', 'mute', 'menu'].includes(b.id)) pressButton(b.id, true);
    else if (state.help && !state.paused) state.help = false;
    return;
  }
  if (b) {
    if (b.id === 'sweep') { state.sweepPointerId = e.pointerId; syncSweep(); }
    else pressButton(b.id, true);
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (state.phase === 'title') { titleClick(p); return; }
  drag = { start: p, now: p };
  if (state.phase === 'slide') { state.sweepPointerId = e.pointerId; syncSweep(); canvas.setPointerCapture(e.pointerId); }
});
canvas.addEventListener('pointermove', e => {
  if (state.paused || state.help) return;
  const p = pointerPos(e);
  if (drag) {
    drag.now = p;
    const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    // Aim only follows inside the sheet: drifting over the button bar or
    // scoreboard must not swing the line.
    if (!state.aimLocked && state.phase === 'aim' && state.turnTeam === 0 && onSheet(p) && Math.hypot(dx, dy) > 12) {
      state.aimAngle = Math.atan2(dy, Math.max(30, dx));
      state.weight = clampWeight(190 + Math.hypot(dx, dy) * 0.85);
    }
  } else if (!state.aimLocked && state.phase === 'aim' && state.turnTeam === 0 && onSheet(p) && p.x > SHEET.hack.x + 40) {
    state.aimAngle = Math.atan2(p.y - SHEET.hack.y, p.x - SHEET.hack.x) - state.spin * 0.045;
  }
});
function releasePointer(e) {
  if (e.pointerId === state.sweepPointerId) { state.sweepPointerId = null; syncSweep(); }
}
canvas.addEventListener('pointerup', e => {
  const p = pointerPos(e);
  releasePointer(e); // wherever the release happens, the brush stops
  if (drag && !state.paused && !state.help && state.phase === 'aim' && state.turnTeam === 0 && p.y < 640) {
    const dx = drag.now.x - drag.start.x, dy = drag.now.y - drag.start.y;
    if (Math.hypot(dx, dy) <= 8 && onSheet(p)) {
      // Click/tap the ice toggles the aim lock: locked, the line stays put
      // while the mouse travels to THROW (hover no longer swings it);
      // click again to unlock and re-aim. Locking first aims at the click.
      if (state.aimLocked) state.aimLocked = false;
      else if (p.x > SHEET.hack.x + 40) {
        state.aimAngle = Math.atan2(p.y - SHEET.hack.y, p.x - SHEET.hack.x) - state.spin * 0.045;
        state.aimLocked = true;
      }
    } else if (!state.aimLocked && Math.hypot(dx, dy) > 55 && dx > 25)
      throwStone(state.aimAngle, state.weight, state.spin, 'YOUR SHOT');
  }
  drag = null;
});
canvas.addEventListener('pointercancel', e => { releasePointer(e); drag = null; });
canvas.addEventListener('lostpointercapture', releasePointer);
window.addEventListener('blur', () => { clearSweep(); drag = null; });
canvas.addEventListener('wheel', e => {
  if (!state.paused && !state.help && state.phase === 'aim')
    state.weight = clampWeight(state.weight + (e.deltaY < 0 ? 6 : -6));
  e.preventDefault();
}, { passive: false });
function clampWeight(w) { return Math.max(PHYSICS.minWeight, Math.min(PHYSICS.maxWeight, w)); }

function pressButton(id, down) {
  if (id === 'recall') recallLine(state, openFinal);
  else if (id === 'finalRetry') openFinal(state.finalInfo.index);
  else if (id === 'paths') state.showTracks = !state.showTracks;
  else if (id === 'finalNext') {
    const i = state.finalInfo.index + 1;
    if (i < FINALS.length) openFinal(i);
    else pressButton('menu', true);
  }
  else if (id === 'spinL') state.spin = -1;
  else if (id === 'spin0') state.spin = 0;
  else if (id === 'spinR') state.spin = 1;
  else if (id === 'wDown') state.weight = clampWeight(state.weight - 9);
  else if (id === 'wUp') state.weight = clampWeight(state.weight + 9);
  else if (id === 'throw' && state.phase === 'aim' && state.turnTeam === 0)
    throwStone(state.aimAngle, state.weight, state.spin, 'YOUR SHOT');
  else if (id === 'sweep') { if (!down) { state.sweepPointerId = null; syncSweep(); } }
  else if (id === 'help') state.help = !state.help;
  else if (id === 'pause') state.paused = !state.paused;
  else if (id === 'mute') toggleMute();
  else if (id === 'menu') {
    exitFinal(); setSlideLevel(0, false);
    state.phase = 'title'; state.cam = { ...CAM_HOME };
    state.banner = ''; state.bannerUntil = 0; state.paused = false; state.help = false; clearSweep();
  }
  else if (id === 'nextEnd' && state.phase === 'endScore') { state.cam = { ...CAM_HOME }; afterEnd(); }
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
const finalCards = FINALS.map((level, i) => ({
  id: i, label: (i + 1) + '   ' + level.name.toUpperCase(), x: 150 + i * 340, y: 346, w: 300, h: 56
}));
function titleClick(p) {
  state.paused = false; // belt and braces: the menu never carries a pause in
  if (LAST_ROCK) {
    const choice = finalCards.find(b => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
    if (choice) { openFinal(choice.id); return; }
  }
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
  if (state.finalInfo?.outcome && !state.paused && !state.help &&
      !['m', 'escape', 'p', 'h', '?'].includes(k)) return;
  // Pause/help intercept game input (no throwing a stone from under them).
  if (state.paused && !['p', 'escape', 'm'].includes(k)) return;
  if (state.help && !['h', '?', 'escape', 'm'].includes(k)) return;
  if (k === ' ' && state.phase === 'slide') { state.sweepKey = true; syncSweep(); e.preventDefault(); }
  else if (k === 'enter' && state.phase === 'aim' && state.turnTeam === 0) throwStone(state.aimAngle, state.weight, state.spin, 'YOUR SHOT');
  else if (k === 'arrowleft' || k === 'a') state.aimAngle -= 0.006;
  else if (k === 'arrowright' || k === 'd') state.aimAngle += 0.006;
  else if (k === 'arrowup' || k === 'w') state.weight = clampWeight(state.weight + 6);
  else if (k === 'arrowdown' || k === 's') state.weight = clampWeight(state.weight - 6);
  else if (k === 'q') state.spin = -1;
  else if (k === 'e') state.spin = 1;
  else if (k === 'p' && state.phase !== 'title') state.paused = !state.paused; // no invisible pause on the menu
  else if (k === 'm') toggleMute();
  else if (k === 'h' || k === '?') state.help = !state.help;
  else if (k === 'escape') { state.help = false; state.paused = false; }
});
window.addEventListener('keyup', e => {
  if (e.key === ' ') { state.sweepKey = false; syncSweep(); }
});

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
  const veil = ctx.createLinearGradient(0, 92, 0, 644);
  veil.addColorStop(0, 'rgba(5,15,31,0.78)'); veil.addColorStop(1, 'rgba(5,15,31,0.88)');
  ctx.fillStyle = veil; ctx.fillRect(0, 92, VIEW.width, 552);
  ctx.textAlign = 'center'; ctx.fillStyle = INK; setType(ctx, 800, 64, 3);
  ctx.fillText('GLACIER CUP', VIEW.width / 2, 196);
  ctx.fillStyle = GOLD; ctx.fillRect(VIEW.width / 2 - 40, 214, 80, 2);
  ctx.fillStyle = INK; setType(ctx, 600, 20, 0);
  ctx.fillText('Championship curling — draw, guard, freeze and take out Skip Nova', VIEW.width / 2, 248);
  setType(ctx, 600, 13, 0.6); ctx.fillStyle = MUTED;
  ctx.fillText('Real curl and sweeping physics · hammer advantage · house-cam scoreboard', VIEW.width / 2, 278);
  if (LAST_ROCK) {
    setType(ctx, 700, 16, 1.6); ctx.fillStyle = GOLD;
    ctx.fillText('LAST ROCK   /   ONE STONE TO WIN', 640, 322);
    for (const card of finalCards) drawButton(ctx, card, false);
  }
  for (const c of titleCards) {
    glassPanel(ctx, c.x, c.y, c.w, c.h, 20, 0.92);
    ctx.fillStyle = INK; setType(ctx, 700, 20, 0.8);
    wrapText(ctx, c.title, c.x + c.w / 2, c.y + 58, c.w - 30, 28);
    ctx.fillStyle = SECONDARY; setType(ctx, 600, 15, 0);
    ctx.fillText(c.sub, c.x + c.w / 2, c.y + 112);
  }
  ctx.fillStyle = INK; setType(ctx, 600, 15, 0.4);
  ctx.fillText(`AI difficulty: ${DIFFICULTIES[state.difficulty].label}  (click to change)`, VIEW.width / 2, 632);
  setType(ctx, 600, 12, 0.4); ctx.fillStyle = MUTED;
  ctx.fillText('Drag to aim & set weight · release to throw · hold SPACE to sweep · Q/E curl · P pause', VIEW.width / 2, 662);
}
function drawHelp() {
  glassPanel(ctx, 190, 110, 900, 500, 20, 0.96);
  ctx.textAlign = 'center'; ctx.fillStyle = INK; setType(ctx, 800, 28, 1.6);
  ctx.fillText('HOW TO CURL IN 30 SECONDS', 640, 168);
  ctx.fillStyle = INK; setType(ctx, 600, 17, 0); ctx.textAlign = 'left';
  const lines = [
    '1 · AIM — Move the mouse or drag: the dotted line bends with your curl.',
    '      Click the ice to lock the line, then hit THROW; click again to re-aim.',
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
  lines.forEach((line, i) => ctx.fillText(line, 250, 214 + i * 32));
  ctx.textAlign = 'center'; ctx.fillStyle = GOLD; setType(ctx, 700, 13, 1.2);
  ctx.fillText('Click anywhere to play', 640, 580);
}
function weightLabel(path) {
  return weightLabelFor(path.rest, path.hit, state.weight);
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
  if (state.mode === 'challenge' && state.challengeIndex === 2) {
    // Marked guard target zone for challenge 3.
    ctx.save();
    ctx.fillStyle = 'rgba(216,180,90,0.18)';
    ctx.fillRect(GUARD_ZONE.xMin, GUARD_ZONE.y - GUARD_ZONE.halfH,
                 GUARD_ZONE.xMax - GUARD_ZONE.xMin, GUARD_ZONE.halfH * 2);
    ctx.strokeStyle = '#d97c1e'; ctx.lineWidth = 2; ctx.setLineDash([7, 5]);
    ctx.strokeRect(GUARD_ZONE.xMin, GUARD_ZONE.y - GUARD_ZONE.halfH,
                   GUARD_ZONE.xMax - GUARD_ZONE.xMin, GUARD_ZONE.halfH * 2);
    ctx.setLineDash([]);
    ctx.fillStyle = '#7a3c00'; setType(ctx, 700, 11, 1.2); ctx.textAlign = 'center';
    ctx.fillText('GUARD ZONE', (GUARD_ZONE.xMin + GUARD_ZONE.xMax) / 2, GUARD_ZONE.y - GUARD_ZONE.halfH - 7);
    ctx.restore();
  }
  drawBrushTrail(ctx, state.brushTrail, state.particles);
  if (state.showTracks) drawTracks(ctx, state.tape);
  const shot = state.stones.filter(inHouse).sort((a, b) => distanceToButton(a) - distanceToButton(b))[0];
  for (const s of state.stones) drawStone(ctx, s, t, state.phase === 'endScore' ? state.scoringStones.includes(s) : s === shot && state.phase !== 'slide');
  if (state.showTracks) markCounters(ctx, state);
  if (state.phase === 'aim' && state.turnTeam === 0) {
    const path = predictPath(state.aimAngle, state.weight, state.spin, state.stones);
    state.aimLabel = weightLabel(path);
    drawAimPreview(ctx, path, state.aimLabel, state.spin);
    drawStone(ctx, currentStone(), t, true);
  }
  if (state.phase === 'slide' && state.sweeping && state.delivered && state.delivered.team === 0)
    if (!drawCrew(ctx, state, t)) drawSweepers(ctx, state.delivered, t, 0);
  // Flight arrows live in sheet coordinates, so they are drawn inside the
  // camera transform (the banner text stays in screen space below).
  if (state.impactFx && performance.now() < state.impactFx.until) {
    for (const { x, y, dx, dy } of state.impactFx.arrows) {
      ctx.strokeStyle = '#d97c1e'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx * 92, y + dy * 92); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + dx * 112, y + dy * 112);
      ctx.lineTo(x + dx * 84 - dy * 15, y + dy * 84 + dx * 15);
      ctx.lineTo(x + dx * 84 + dy * 15, y + dy * 84 - dx * 15);
      ctx.closePath(); ctx.fillStyle = '#d97c1e'; ctx.fill();
    }
  }
  ctx.restore();
  drawEndStrip(ctx, state);
  drawScoreboard(ctx, state);
  layoutButtons();
  for (const b of buttons) {
    const active = (b.id === 'spinL' && state.spin === -1) || (b.id === 'spin0' && state.spin === 0) ||
      (b.id === 'spinR' && state.spin === 1) || (b.id === 'sweep' && state.sweeping) || b.id === 'throw' || b.id === 'recall';
    drawButton(ctx, b, active);
  }
  // Big weight meter pill above the buttons — core shot info, always readable.
  if (state.phase === 'aim' && state.turnTeam === 0) {
    const x = 36, y = 594, w = 420, frac = (state.weight - PHYSICS.minWeight) / (PHYSICS.maxWeight - PHYSICS.minWeight);
    glassPanel(ctx, x, y, w, 44, 16, 0.92);
    ctx.fillStyle = GOLD; setType(ctx, 700, 12, 1); ctx.textAlign = 'left';
    ctx.fillText(state.aimLabel, x + 16, y + 28);
    const bx = x + 196, bw = w - 212;
    const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    grad.addColorStop(0, '#3fae72'); grad.addColorStop(0.55, '#d8b45a'); grad.addColorStop(1, '#c02a3c');
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath(); ctx.roundRect(bx, y + 16, bw, 12, 6); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.roundRect(bx, y + 16, bw, 12, 6); ctx.clip();
    ctx.fillStyle = grad; ctx.fillRect(bx, y + 16, bw * frac, 12); ctx.restore();
  }
  if (state.phase === 'aim' && state.turnTeam === 0 && state.aimLocked) {
    glassPanel(ctx, 466, 594, 330, 44, 16, 0.92);
    ctx.textAlign = 'center'; ctx.fillStyle = GOLD; setType(ctx, 700, 13, 1);
    ctx.fillText('AIM LOCKED · CLICK ICE TO RE-AIM', 631, 622);
  }
  if (state.phase === 'slide' && state.delivered) {
    // Fastest live stone: after a take-out the delivered rock may be nearly
    // stopped while the struck stones are still flying.
    const kmh = (Math.max(...state.stones.filter(s => !s.out).map(stoneSpeed), 0) / 28).toFixed(1);
    glassPanel(ctx, 36, 594, 300, 44, 16, 0.92);
    ctx.fillStyle = SECONDARY; setType(ctx, 600, 12, 1.2); ctx.textAlign = 'left';
    ctx.fillText('STONE SPEED', 56, 622);
    ctx.fillStyle = INK; setType(ctx, 700, 17, 0);
    ctx.fillText(`${kmh} km/h`, 176, 623);
  }
  if (state.impactFx && performance.now() < state.impactFx.until) {
    ctx.save();
    // Smooth exit over the last 300ms; frozen screenshot frames (until =
    // Infinity) render at full opacity.
    ctx.globalAlpha = Math.min(1, (state.impactFx.until - performance.now()) / 300);
    ctx.translate(486, 196); ctx.rotate(-0.02);
    ctx.shadowColor = 'rgba(2,10,24,0.45)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
    ctx.fillStyle = 'rgba(142,27,44,0.92)';
    ctx.beginPath(); ctx.roundRect(-210, -36, 420, 68, 16); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; setType(ctx, 800, 40, 1);
    ctx.fillText(state.impactFx.label, 0, 13);
    ctx.restore();
  }
  if (ICE_REPORT && state.finalInfo) drawFinalRibbon(ctx, state);
  else if (state.banner && performance.now() < state.bannerUntil) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, (state.bannerUntil - performance.now()) / 350);
    glassPanel(ctx, 120, 168, 720, 88, 20, 0.9);
    ctx.fillStyle = GOLD; ctx.fillRect(440, 188, 80, 2);
    ctx.textAlign = 'center'; ctx.fillStyle = INK; setType(ctx, 800, 40, 1.2);
    ctx.fillText(state.banner, 480, 238);
    ctx.restore();
  }
  if (state.phase === 'challengeDone') {
    ctx.textAlign = 'center'; ctx.fillStyle = GOLD; setType(ctx, 800, 32, 1);
    ctx.fillText(state.challengeResult, 480, 250);
  }
  if (state.paused) {
    ctx.fillStyle = 'rgba(5,16,34,0.65)'; ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.textAlign = 'center'; ctx.fillStyle = INK; setType(ctx, 800, 44, 3);
    ctx.fillText('PAUSED', VIEW.width / 2, 370);
  }
  if (state.help) drawHelp();
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const rawDt = Math.min(0.05, (now - last) / 1000); last = now;
  if ((state.paused || state.help) && !state.shotScene) {
    // Freeze wall-clock timers too: AI thinking, end scoring and banners
    // resume where they left off instead of firing under the overlay.
    const shift = rawDt * 1000;
    if (state.aiTimer) state.aiTimer += shift;
    if (state.endTimer) state.endTimer += shift;
    if (state.slowMoUntil) state.slowMoUntil += shift;
    if (Number.isFinite(state.bannerUntil) && state.bannerUntil) state.bannerUntil += shift;
    if (state.impactFx && Number.isFinite(state.impactFx.until)) state.impactFx.until += shift;
  }
  if (!state.paused && !state.help && !state.shotScene) {
    const dt = rawDt * (now < state.slowMoUntil ? 0.35 : 1);
    if (state.phase === 'slide') {
      state.physAcc += dt;
      let steps = 0;
      while (state.phase === 'slide' && state.physAcc + 1e-10 >= 1 / 120 && steps < 30) {
        stepPhysics(1 / 120);
        state.physAcc = Math.max(0, state.physAcc - 1 / 120);
        steps++;
      }
      if (steps >= 30 || state.phase !== 'slide') state.physAcc = 0;
      updateCamera(state.cam, state.phase, state.delivered);
    } else if (state.phase === 'aiWait' && now >= state.aiTimer) {
      const shot = chooseAiShot(state.stones, 1, state.stonesLeft[1], DIFFICULTIES[state.difficulty],
        Math.random, { level: state.difficulty, shotNo: state.thrown[0] + state.thrown[1] + 1 });
      throwStone(shot.angle, shot.weight, shot.spin, `NOVA CALLS: ${shot.call.toUpperCase()}`);
    } else if (state.phase === 'endScore' && now >= state.endTimer) {
      state.cam = { ...CAM_HOME }; afterEnd();
    }
    if (state.phase !== 'slide') updateCamera(state.cam, state.phase, state.delivered);
  }
  draw(now);
  requestAnimationFrame(frame);
}
const shotParam = new URLSearchParams(location.search).get('shot');
if (shotParam) stageScene(shotParam);
window.__glacier = { state, scoreEnd, predictPath, startChallenge, resetMatch, CHALLENGES, throwStone, stageScene, openFinal, FINALS };
requestAnimationFrame(frame);
