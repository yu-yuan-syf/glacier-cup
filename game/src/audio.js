// Glacier Cup — synthesized rink audio (WebAudio only, no external files).
let ctx = null, master = null, slideGain = null, muted = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    // Looping filtered noise = stone rumbling over pebbled ice; gain follows stone speed.
    const len = ctx.sampleRate * 2, buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = buffer; src.loop = true;
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 420;
    slideGain = ctx.createGain(); slideGain.gain.value = 0;
    src.connect(filter).connect(slideGain).connect(master);
    src.start();
  } catch (e) { ctx = null; }
}

export function setSlideLevel(speed, sweeping) {
  if (!ctx || !slideGain) return;
  const level = muted ? 0 : Math.min(0.34, speed / 900) * (sweeping ? 1.5 : 1);
  slideGain.gain.setTargetAtTime(level, ctx.currentTime, 0.08);
}

function tone(freq, dur, type, gain, slideTo) {
  if (!ctx || muted) return;
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.type = type; osc.frequency.value = freq;
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
  g.gain.setValueAtTime(gain, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
  osc.connect(g).connect(master); osc.start(); osc.stop(ctx.currentTime + dur);
}

export function playClack(impact) { // granite on granite
  const v = Math.min(0.5, impact / 260);
  tone(1900 + Math.random() * 500, 0.09, 'triangle', v);
  tone(640, 0.14, 'sine', v * 0.7, 320);
}
export function playRelease() { tone(220, 0.18, 'sine', 0.12, 140); }
export function playSweep() { tone(900 + Math.random() * 300, 0.07, 'sawtooth', 0.015, 500); }
export function playScore(points) { [523, 659, 784].slice(0, 1 + Math.min(2, points)).forEach((f, i) =>
  setTimeout(() => tone(f, 0.35, 'sine', 0.16), i * 130)); }
export function playWhistle() { tone(2100, 0.22, 'square', 0.05, 1900); }
export function toggleMute() { muted = !muted; if (muted) setSlideLevel(0, false); return muted; }
export function isMuted() { return muted; }
