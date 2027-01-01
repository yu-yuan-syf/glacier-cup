// On-ice replay. All coordinates are from the live physics loop, in sheet space.
// No second simulation, no predicted exits, no score writes.
import { TEAMS, SHEET } from './config.js';
import { setType, glassPanel, INK, GOLD } from './render.js';
import { distanceToButton } from './physics.js';

export function startTrace(stones) {
  return { step:0, tracks:stones.map(s => ({
    team:s.team, done:s.out, points:[{x:s.x,y:s.y}],
  })) };
}

export function sampleTrace(tape, stones, force=false) {
  if (!tape) return;
  const tick = (tape.step++ % 4) === 0;
  for (let i=0; i<stones.length; i++) {
    const s = stones[i], track = tape.tracks[i];
    if (!track || track.done || (!tick && !force && !s.out)) continue;
    const pts = track.points, last = pts[pts.length-1];
    if (last.x !== s.x || last.y !== s.y) {
      const p = {x:s.x, y:s.y};
      if (pts.length < 800) pts.push(p);
      else pts[pts.length-1] = p;
    }
    track.done = s.out;
  }
}

// Before drawStone, inside camera transform. Keep the original stones on top.
export function drawTracks(ctx, tape) {
  if (!tape) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(SHEET.left, SHEET.top, SHEET.right-SHEET.left, SHEET.bottom-SHEET.top);
  ctx.clip();
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const {team,points:p,done} of tape.tracks) {
    if (p.length < 2) continue;
    const a=p[0], b=p[p.length-1];
    if (Math.hypot(a.x-b.x,a.y-b.y)<4 && p.length<6) continue;
    const color = team === 0 ? TEAMS[0].color : '#995000';
    ctx.beginPath(); ctx.moveTo(a.x,a.y);
    for (const v of p.slice(1)) ctx.lineTo(v.x,v.y);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 8; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 4;
    ctx.setLineDash(team === 1 ? [8,6] : []); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath();ctx.arc(a.x,a.y,7,0,Math.PI*2);
    ctx.fillStyle='#fff';ctx.fill();ctx.lineWidth=3;ctx.stroke();
    if (done) {
      ctx.beginPath();
      ctx.moveTo(b.x-5,b.y-5); ctx.lineTo(b.x+5,b.y+5);
      ctx.moveTo(b.x+5,b.y-5); ctx.lineTo(b.x-5,b.y+5);
      ctx.lineWidth=4; ctx.stroke();
    }
  }
  ctx.restore();
}

// A numbered mark beside each actual counter. Skip any label without free space.
export function markCounters(ctx,s) {
  const used = [], live = s.stones.filter(v=>!v.out);
  const counted = [...s.scoringStones].sort((a,b)=>distanceToButton(a)-distanceToButton(b));
  ctx.save();
  counted.forEach((stone,i)=>{
    const spots = [[-41,0],[41,0],[0,41],[0,-41],[-31,31],[-31,-31],[31,31],[31,-31]];
    for (const [dx,dy] of spots) {
      const x=stone.x+dx, y=stone.y+dy;
      if (x<55 || x>915 || y<150 || y>570) continue;
      if ([...live,...used].some(p=>Math.hypot(x-p.x,y-p.y)<35)) continue;
      ctx.beginPath(); ctx.arc(x,y,14,0,Math.PI*2);
      ctx.fillStyle='#091f38';ctx.fill();ctx.strokeStyle='#ffd275';ctx.lineWidth=2;ctx.stroke();
      ctx.textAlign='center';setType(ctx,800,16);ctx.fillStyle=INK;ctx.fillText(String(i+1),x,y+5.5);
      used.push({x,y});break;
    }
  });
  ctx.restore();
}

// Screen-space ribbon, exclusive with hit and ordinary result banners.
export function drawFinalRibbon(ctx,s) {
  const f = s.finalInfo;
  if (!f) return;
  const o = f.outcome;
  if (!o && s.phase !== 'aim' && s.phase !== 'slide') return;
  if (!o && s.impactFx && s.impactFx.until > performance.now()) return;
  if (!o && s.phase === 'slide' && s.delivered?.touched) return;
  // Yield space to steeply aimed stones in the upper ice.
  if (!o && (s.aimAngle < -0.16 || s.delivered?.y < 260)) return;
  const aim = s.phase === 'aim';
  const tips = ['Draw to the red ring','Raise your guard','Clear both counters'];
  const x=94, y=161, w=o?478:aim?430:350, h=o?114:88;
  ctx.save();
  glassPanel(ctx,x,y,w,h,16,0.94);
  ctx.fillStyle=o?GOLD:'#c02a3c';
  ctx.beginPath();ctx.roundRect(x+12,y+14,5,h-28,3);ctx.fill();
  ctx.textAlign='left';
  setType(ctx,700,13,1.5);ctx.fillStyle=GOLD;
  const score=f.before.join('–');
  ctx.fillText(o ? 'FINAL    /    END 4    •    FROM '+score :
    aim ? 'BONUS PLAY    /    '+f.need+' TO WIN' :
    'LAST ROCK    /    RUBY '+score+' GOLD',x+33,y+27);
  ctx.fillStyle=INK;setType(ctx,800,o?34:aim?30:38,0.6);
  ctx.fillText(o ? o.headline : aim ? tips[f.index] : f.need+' TO WIN',x+31,y+65,w-45);
  if (o) {
    const [a,b]=o.points;
    const credit=a?'RUBY +'+a:b?'GOLD +'+b:'BLANK END';
    ctx.fillStyle=GOLD;setType(ctx,700,15,0.9);
    ctx.fillText(credit+(o.badge?'    /    '+o.badge:''),x+33,y+96,w-47);
  }
  ctx.restore();
}
