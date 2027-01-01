// Last Rock only. Keep the actual launch parameters, not the UI fields:
// keyboard shortcuts may change the latter during flight.
import {simulateShot, scoreEnd, distanceToButton, inHouse} from './physics.js';
import {readFinal} from './lastRock.js';

export function recallLine(s, openFinal) {
  const {index, release} = s.finalInfo;
  if (!release) return;
  openFinal(index);                         // full v6 reset including sweep and tape
  Object.assign(s, {aimAngle:release.angle, weight:release.weight,
    spin:release.spin, aimLocked:true});    // player must still press THROW
  s.message = 'Line restored. Throw again or adjust your shot.';
}

// Only once after settlement. Never changes the live board, score, badge or tape.
// All v6 Last Rock boards start with live stones and are past the guard rule.
export function compareSweep(s) {
  const f=s.finalInfo;
  if (!f?.outcome || !f.release || !f.swept || s.beforeShot.some(v=>v.out)) return null;
  const {angle, weight, spin}=f.release;
  const {stones, delivered}=simulateShot(s.beforeShot,0,angle,weight,spin,0);
  const {team,points}=scoreEnd(stones);
  const score=[...f.before];
  if(team!==-1) score[team]+=points;
  const scoringStones=stones.filter(v=>inHouse(v)&&v.team===team)
    .sort((a,b)=>distanceToButton(a)-distanceToButton(b)).slice(0,points);
  const reference=readFinal({finalInfo:f, beforeShot:s.beforeShot,
    stones,delivered,scoringStones,score});
  const row=(pair,result)=>({
    score:pair.join('–'),
    detail:f.index===2 ? result.removed+' OUT' : result.badge ? 'BADGE' : '—'
  });
  return {actual:row(s.score,f.outcome), noSweep:row(score,reference)};
}

// Replace the redundant result copy in the scoreboard. Keep the winning
// banner, trajectories and house cam untouched. Both scores use Ruby first.
export function drawComparison(ctx,report,setType,x,w) {
  ctx.save();
  ctx.textAlign='center';ctx.fillStyle='#d8b45a';setType(ctx,700,12,1.3);
  ctx.fillText('SAME LINE   /   RUBY–GOLD',x+w/2,331,w-36);
  for (const [label,row,y,color] of [
    ['YOUR SHOT',report.actual,361,'#fff'],
    ['NO SWEEP SIM',report.noSweep,391,'#b9cbe0']
  ]) {
    ctx.fillStyle=color;ctx.textAlign='left';setType(ctx,700,13,.4);
    ctx.fillText(label,x+22,y,98);
    ctx.textAlign='center';setType(ctx,800,18,.2);ctx.fillText(row.score,x+149,y,58);
    ctx.textAlign='right';setType(ctx,700,13,.4);ctx.fillText(row.detail,x+w-22,y,72);
  }
  ctx.restore();
}
