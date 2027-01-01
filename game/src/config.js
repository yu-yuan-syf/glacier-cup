// Glacier Cup — sheet geometry and tuning constants (all units are canvas pixels / seconds).
export const VIEW = { width: 1280, height: 720 };
// Internal supersampling: the canvas backing store renders at 2x the logical
// view and is downscaled by CSS, so edges, gradients and text stay crisp on
// high-DPI screens and in 1280x720 screenshots alike.
export const RENDER_SCALE = 2;

export const SHEET = {
  left: 36, right: 936, top: 92, bottom: 628,       // painted ice rectangle
  sideTop: 128, sideBottom: 592,                    // sidelines: a stone crossing one is out
  hack: { x: 148, y: 360 },                         // delivery point
  hogLineX: 600,                                    // untouched delivery must fully cross this (x - R > hogLineX); drawn and judged from this one value, far enough from the house that a centre guard can exist
  backLineX: 912,                                   // stone fully past this is out
  house: { x: 798, y: 360, radii: [98, 66, 34, 13] }, // 12ft, 8ft, 4ft, button (compressed)
};

export const STONE_RADIUS = 17;
export const STONES_PER_END = 8;
export const DEFAULT_ENDS = 4;

export const PHYSICS = {
  friction: 58,          // px/s^2 of ice deceleration at full pebble
  // GPT module 1 curl model, calibrated to this sheet's pixel scale:
  // curvature k(v) = curlK * spin * (1 - 0.55*sweep) * exp(-v^2 / (2*friction*curlL)),
  // so the line bends more as the stone slows. Full spin at draw weight bends ~40px;
  // the longer length scale keeps a visible bend even at take-out weight (~12px
  // off the straight line before contact) instead of curling only at a crawl.
  curlK: 0.0008,         // curvature scale, rad/px
  curlL: 340,            // curl length scale, px
  restitution: 0.94,     // stone-on-stone bounciness (GPT module 1)
  stopSpeed: 3,          // below this a stone is at rest
  sweepFrictionCut: 0.12,// full sweeping cuts friction by this fraction
  sweepCurlCut: 0.55,    // full sweeping cuts curl by this fraction (straighter line)
  spinOmega: 0.9,        // handle rotation rate at full spin, rad/s
  minWeight: 175,        // slowest delivery speed, px/s
  maxWeight: 445,        // fastest take-out speed, px/s
};

export const TEAMS = [
  { id: 'ruby', name: 'RUBY', skip: 'You', color: '#c02a3c', dark: '#7e1626', light: '#e58a97' },
  { id: 'gold', name: 'GOLD', skip: 'Skip Nova', color: '#c79a1b', dark: '#7a5b00', light: '#e8c766' },
];

export const DIFFICULTIES = {
  club:     { label: 'Club',     aiAngleErr: 0.020, aiWeightErr: 16, aiThinkMs: 900 },
  pro:      { label: 'Pro',      aiAngleErr: 0.010, aiWeightErr: 9,  aiThinkMs: 800 },
  champion: { label: 'Champion', aiAngleErr: 0.004, aiWeightErr: 4,  aiThinkMs: 700 },
};
