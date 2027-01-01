// Two overhead sweepers. Local x follows travel, y points to the sideline.
// The figures are decorative. Only the existing physics controls the stone.
import {SHEET} from './config.js';

function skater(c, t, offset, id) {
  const ink='#0c2340', trim='#e7f2fb', red='#ce203c', shade='#80122a';
  const beat=Math.sin(t/63+id*1.85), step=Math.sin(t/143+id*2.1);
  const bx=47+offset, by=4+beat*13;
  const hx=bx-36, hy=61+beat*3;
  const px=hx-13, py=hy+23;
  function line(color,w,...coords) {
    c.strokeStyle=color;c.lineWidth=w;c.beginPath();c.moveTo(coords[0],coords[1]);
    for(let i=2;i<coords.length;i+=2)c.lineTo(coords[i],coords[i+1]);
    c.stroke();
  }
  function oval(x,y,w,h,fill,rot=0) {
    c.beginPath();c.ellipse(x,y,w,h,rot,0,2*Math.PI);c.fillStyle=fill;c.fill();
  }
  c.lineCap=c.lineJoin='round';
  oval(px+2,py+8,39,28,'rgba(28,65,112,.13)',-.3);
  // Trousers, bent knees and alternating sliding feet.
  for (const d of [-1,1]) {
    const fx=px+21*d-6+d*step*7,fy=py+21+d*step*4;
    const kx=px+13*d+6, ky=py+8;
    oval(fx+1,fy+5,15,6,'rgba(11,32,60,.25)',-.32);
    line(ink,14,px+d*7,py,kx,ky,fx,fy);
    line('#254364',7,px+d*7,py,kx,ky-2,fx,fy-1);
    line(trim,2,kx-4,ky-2,fx-3,fy-3);
    line(ink,11,fx-6,fy+2,fx+7,fy-3);
    line('#b8d1e7',2,fx-6,fy+5,fx+8,fy);
  }
  // Separate brush heads follow parallel lanes across the actual running path.
  c.save();c.translate(bx,by);c.rotate(beat*.14);
  oval(1,0,16,25,'rgba(255,255,255,.45)');
  line(ink,14,0,-12,0,12);line('#f8d47a',11,0,-12,0,12);
  line('#a62639',6,0,-12,0,12);line('#ff6570',2,-1,-11,-1,11);
  c.restore();
  const tx=hx-5, ty=hy+13;
  const grip=q=>[bx+(tx-bx)*q, by+(ty-by)*q];
  line(ink,5,bx,by,tx,ty);line('#e6deca',2,bx-1,by,tx-1,ty);
  // Opposed hands on a single shaft. Sweep phase drives both elbow positions.
  for (const d of [-1,1]) {
    const [gx,gy]=grip(d<0 ? .66 : .34);
    const sx=hx+d*14, sy=hy+d*6, ex=sx+10, ey=sy-14+beat*4;
    line(shade,14,sx,sy,ex,ey,gx,gy);
    line(red,10,sx,sy,ex,ey,gx,gy);
    line(trim,9,ex,ey,ex+(gx-ex)*.22,ey+(gy-ey)*.22);
    oval(gx,gy,6,5,ink,-.5);oval(gx-1,gy-2,3,1.5,'#577491',-.5);
  }
  c.save();c.translate(px,py);c.rotate(.49+beat*.035);
  oval(1,-10,20,23,shade);
  line(shade,29,0,-2,0,-22);line(red,26,0,-3,0,-22);
  line('#ed4355',5,-11,-14,-11,-23,6,-24);
  line(trim,3,-12,-2,12,-2);line('#ffb751',2,-12,2,12,2);
  // Back number sits on the jacket, with a knit cap and folded brim above it.
  c.fillStyle=trim;c.font='900 15px sans-serif';c.textAlign='center';
  if (id===1) c.scale(-1,1);
  c.fillText(String(id),0,-8);
  if (id===1) c.scale(-1,1);
  oval(1,-33,10,11,'#592236');
  oval(0,-35,10,10,id===1?ink:'#eaf3ff');
  oval(-2,-37,7,6,id===1?'#34547a':'#fff');
  line(id===1?trim:red,3,-7,-30,0,-29,7,-30);
  c.restore();
}

export function drawCrew(ctx,s,t) {
  const d=s.delivered;
  if (!d?.moving || d.out || d.touched) return false;
  const v=Math.hypot(d.vx,d.vy);
  if (!v) return false;
  const ux=d.vx/v, uy=d.vy/v;
  // Yield to the compact v6 brush near a boundary, a live rock or the house.
  const room=Math.min(d.y-SHEET.top-126,SHEET.bottom-d.y-126,
    SHEET.house.x-200-d.x,d.x-SHEET.left-76,
    ...s.stones.filter(p=>p!==d&&!p.out).map(p=>Math.hypot(p.x-d.x,p.y-d.y)-160));
  if(room<=0) return false;
  ctx.save();ctx.translate(d.x,d.y);ctx.rotate(Math.atan2(uy,ux));
  ctx.globalAlpha*=Math.min(1,.6+room/58);
  for (const side of [-1,1]) {
    ctx.save();ctx.scale(1,side);
    skater(ctx,t,side===1?14:-10,side===1?2:1);
    ctx.restore();
  }
  ctx.restore();return true;
}
