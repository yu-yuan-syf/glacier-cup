// Last Rock • score first, optional tactical distinctions second.
// The layout arrays are immutable inputs. The host owns all game state and scoring.
import { makeStone, distanceToButton, inHouse, CAM_HOME } from './physics.js';

export const FINALS = [
  {
    name: 'Bend the line', badge: 'CLEAN DRAW',
    goal: 'Win the tie. Bonus: a clean draw to the red ring.',
    ends: [[0,1],[2,0],[0,1]],
    rocks: [[1,841,374],[1,649,345],[0,737,278],[1,740,440]],
  },
  {
    name: 'Raise the guard', badge: 'RAISE',
    goal: 'Score two. Bonus: count your centre guard.',
    ends: [[0,1],[2,0],[0,2]],
    rocks: [[0,659,360],[1,827,415],[1,810,302],[0,775,397],[1,658,262]],
  },
  {
    name: 'The comeback', badge: 'DOUBLE TAKE-OUT',
    goal: 'Win by scoring two. Bonus: both Gold counters out.',
    ends: [[0,2],[3,0],[0,2]],
    rocks: [[1,783,328],[1,811,401],[0,760,430],[1,700,452],[0,700,268]],
  },
];

export function createFinal(index) {
  const level = FINALS[index];
  if (!level) throw new RangeError('Unknown last-rock position');
  const endScores = level.ends.map(pair => [...pair]);
  const score = [0,1].map(t => endScores.reduce((sum, pair) => sum + pair[t], 0));
  const need = score[1] - score[0] + 1;
  return {
    mode:'match', phase:'aim', end:4, totalEnds:4, score, endScores,
    hammerTeam:0, turnTeam:0, thrown:[7,8], stonesLeft:[1,0],
    stones:level.rocks.map(args => makeStone(...args)),
    finalInfo:{ index, need, before:[...score], outcome:null },
    call:'LAST ROCK  ·  '+ need +' TO WIN', message:level.goal,
    weight:272, spin:1, aimAngle:0, shotNo:16, physAcc:0, delivered:null,
    paused:false, help:false, aiTimer:0, endTimer:0, slowMoUntil:0,
    shotScene:null, banner:'', bannerUntil:0, impactFx:null, beforeShot:null,
    cam:{...CAM_HOME}, brushTrail:[], particles:[], scoringStones:[],
    hardHits:new Set(), outBeforeShot:new Set(),
    sweepPointerId:null, sweepKey:false, sweeping:false, sweepLevel:0,
  };
}

// Use only after the original finishEnd() has scored. No writes to the board,
// score or history. The host appends the shooter and keeps out stones in place.
export function readFinal(s) {
  const { index, before } = s.finalInfo;
  const [a,b] = s.score;
  const win = a > b, draw = a === b;
  const d = s.delivered, old = s.beforeShot || [], board = s.stones;
  const removed = old.reduce((n, prev, i) => n + Number(
    prev.team === 1 && !prev.out && board[i]?.out === true), 0);
  let bonus = false;
  if (index === 0) {
    bonus = !!d && !d.out && !d.touched && distanceToButton(d) <= 34;
  } else if (index === 1) {
    bonus = !!board[0]?.touched && !inHouse(old[0]) && s.scoringStones.includes(board[0]);
  } else if (index === 2) {
    bonus = [0,1].every(i => old[i]?.team === 1 && inHouse(old[i]) && board[i]?.out);
  }
  return {
    win, draw, removed, badge:win && bonus ? FINALS[index].badge : '',
    headline: (win ? 'RUBY WINS ' : draw ? 'DRAW ' : 'GOLD WINS ') +
      (b > a ? b+'–'+a : a+'–'+b),
    points:[a-before[0], b-before[1]],
  };
}
