// Pure maths for <eva-hex-field>: seeded noise, spread curves, the hex lattice
// and the per-cell energy of each mode. No DOM access.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.

/** Integer lattice hash, 0 to 1. The same (x, y) always gives the same value. */
export const hash2 = (x, y) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

/** Value noise: the hashed lattice blended with smoothstep. */
export const vnoise = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

/** Three octaves of value noise, 0 to 1. Roughens the spread front. */
export const fbm = (x, y) =>
  0.55 * vnoise(x, y) + 0.3 * vnoise(x * 2.1 + 7.3, y * 2.1 - 3.1) + 0.15 * vnoise(x * 4.3 - 1.7, y * 4.3 + 5.9);

/** Named spread curves: each maps time 0..1 to reach 0..1. */
export const CURVES = {
  linear: (t) => t,
  // slow start, then the front runs away
  exponential: (t) => (Math.pow(2, 6 * t) - 1) / 63,
  // slow, fast, slow: an S-curve normalised to hit 0 and 1
  logistic: (t) => {
    const f = (x) => 1 / (1 + Math.exp(-10 * (x - 0.5)));
    return (f(t) - f(0)) / (f(1) - f(0));
  },
  "ease-out": (t) => 1 - Math.pow(1 - t, 3),
};

/** A curve function from a name or a function; unknown names are linear. */
export const resolveCurve = (curve) => (typeof curve === "function" ? curve : CURVES[curve] ?? CURVES.linear);

/** Clamp to 0..1; anything that is not a finite number is 0. */
export const clamp01 = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/** Seconds a covered field holds before a looping spread starts again. */
export const SPREAD_HOLD_S = 1.6;

/** Milliseconds a click ripple lives. */
export const RIPPLE_MS = 1100;

/** Where the spread starts, as a share of the width and height. */
export const SPREAD_SEED = { x: 0.62, y: 0.34 };

/** Field strength 0.15..1 from an intensity of 0..100. */
export const fieldStrength = (intensity) => Math.max(0.15, Math.min(1, intensity / 100));

/**
 * The pointy-top hex lattice for a canvas of `w` by `h` CSS pixels.
 * `dense` is the spread mesh (26 to 64 columns); otherwise 14 to 24 columns.
 * Rows are `dy` apart and odd rows are shifted right by half of `dx`.
 * @returns {{ cols: number, rows: number, dx: number, dy: number, r: number }}
 */
export function hexLattice(w, h, dense = false) {
  const cols = dense ? Math.max(26, Math.min(64, Math.round(w / 10))) : Math.max(14, Math.min(24, Math.round(w / 20)));
  const dx = w / cols;
  const r = dx / Math.sqrt(3);
  const dy = r * 1.5;
  const rows = Math.ceil(h / dy) + 2;
  return { cols, rows, dx, dy, r };
}

/** Vertex `i` (0..5) of a pointy-top hexagon: -90deg, -30deg, 30deg, 90deg, 150deg, 210deg. */
export function hexVertex(cx, cy, r, i) {
  const angle = (Math.PI / 3) * i - Math.PI / 2;
  return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
}

/** Distance of a normalised point from the spread seed, in the seed's stretched metric. */
const seedDist = (nx, ny) => Math.hypot((nx - SPREAD_SEED.x) * 1.2, (ny - SPREAD_SEED.y) * 0.9);

/**
 * The sorted spread thresholds of every on-screen cell. A cell is taken once
 * the reach passes its threshold: its distance from the seed, roughened by
 * fixed noise. Sorting them turns a 0..1 progress straight into the share of
 * cells covered.
 * @returns {Float32Array}
 */
export function spreadThresholds(w, h) {
  const { dx, dy } = hexLattice(w, h, true);
  const th = [];
  for (let row = 0; row * dy <= h; row++) {
    const xOff = row % 2 === 0 ? 0 : dx * 0.5;
    for (let col = 0; col * dx + xOff <= w; col++) {
      const nx = (col * dx + xOff) / w, ny = (row * dy) / h;
      th.push(seedDist(nx, ny) * 1.35 - (fbm(nx * 5, ny * 4) - 0.5) * 0.9);
    }
  }
  return Float32Array.from(th).sort();
}

/**
 * The reach that lights a `reach01` share of the cells in `sorted`. A small
 * cluster is lit at 0; towards 1 the whole body deepens to full heat.
 */
export function spreadReach(sorted, reach01) {
  const cover = 0.006 + 0.994 * reach01;
  return sorted[Math.min(sorted.length - 1, Math.floor(cover * (sorted.length - 1)))] + 1e-4 + 0.3 * reach01 ** 4;
}

/** Spread energy of a cell at a normalised position; above 0 the cell is lit. The ragged edge is fixed, so a lit cell stays lit. */
export function spreadEnergy(nx, ny, reach) {
  return reach - seedDist(nx, ny) * 1.35 + (fbm(nx * 5, ny * 4) - 0.5) * 0.9;
}

/** Whether a lit spread cell is in its dim "boil" frame; each cell flickers by its own hash. */
export function spreadBoil(col, row, age) {
  return Math.floor(age * 9 + hash2(col + 99, row + 7) * 5) % 7 === 0;
}

/** Fill level of a spread cell: 0 hot, 1 mid, 2 low. */
export function spreadLevel(e, boil) {
  return e > 0.22 && !boil ? 0 : e > 0.08 ? 1 : 2;
}

/**
 * Advance the spread clock to `now` (ms) and return the front's reach, 0..1.
 * `clock` is `{ t, hold, last }` and is mutated. A set `progress` overrides the
 * clock; under reduced motion the field is simply covered.
 * @param {{ t: number, hold: number, last: number }} clock
 * @param {number} now
 * @param {{ progress?: number | null, reduced?: boolean, duration?: number, loop?: boolean, curve?: string | ((t: number) => number) }} options
 */
export function stepSpread(clock, now, { progress = null, reduced = false, duration = 8, loop = false, curve = "linear" } = {}) {
  const dt = clock.last ? Math.min(0.1, (now - clock.last) * 0.001) : 0;
  clock.last = now;
  if (progress !== null && progress !== undefined) return clamp01(progress);
  if (reduced) return 1;
  if (clock.t < 1) {
    clock.t = Math.min(1, clock.t + dt / Math.max(0.1, duration));
  } else if (loop) {
    clock.hold += dt;
    if (clock.hold >= SPREAD_HOLD_S) {
      clock.t = 0;
      clock.hold = 0;
    }
  }
  return clamp01(resolveCurve(curve)(clock.t));
}

/** Operation mode: a tight centred cluster that breathes. `t` is seconds. */
export function operationEnergy(nx, ny, t, strength) {
  const dist = Math.hypot((nx - 0.5) * 1.05, (ny - 0.43) * 1.05);
  const pulse = 0.012 * Math.sin(t * 2.6 + nx * 6 + ny * 5);
  const radius = 0.08 + strength * 0.065 + pulse;
  return Math.max(0, 1 - dist / radius);
}

/** Breach mode: an asymmetric multi-lobe body, a satellite cluster and a faint scatter. */
export function breachEnergy(nx, ny, t, strength) {
  const swayX = 0.018 * Math.sin(t * 1.4);
  const swayY = 0.015 * Math.cos(t * 1.1);
  // primary multi-lobe body
  const d1 = Math.hypot((nx - (0.43 + swayX)) * 1.15, (ny - (0.48 + swayY)) * 0.92);
  const d2 = Math.hypot((nx - (0.37 - swayX * 0.6)) * 1.35, (ny - 0.30) * 1.15);
  const d3 = Math.hypot((nx - (0.55 + swayX * 0.5)) * 1.15, (ny - 0.56) * 1.2);
  // secondary lower-right satellite cluster
  const dSat = Math.hypot((nx - 0.77) * 1.25, (ny - 0.73) * 1.25);
  // faint left scatter
  const dScat = Math.hypot((nx - 0.16) * 1.5, (ny - 0.36) * 1.1);

  const warp = 0.032 * Math.sin(nx * 14 + t * 1.8) * Math.cos(ny * 12 - t * 1.3);
  const s = 0.68 + strength * 0.56;

  const eMain = Math.max(
    1 - (d1 + warp) / (0.29 * s),
    1 - (d2 + warp) / (0.22 * s),
    1 - (d3 + warp) / (0.22 * s),
  );
  const eSat = (1 - dSat / (0.125 * s)) * 0.94;
  const eScat = (1 - dScat / (0.12 * s)) * 0.38;

  return Math.max(0, eMain, eSat, eScat);
}

/** Glow around the pointer (normalised position); 0 outside its 0.15 radius. */
export function pointerEnergy(nx, ny, px, py, breach) {
  const dp = Math.hypot(nx - px, ny - py);
  return dp < 0.15 ? (1 - dp / 0.15) * (breach ? 0.95 : 0.72) : 0;
}

/** Energy of a click ripple `{ x, y, t }` at `now` (ms): an expanding, fading ring. */
export function rippleEnergy(nx, ny, ripple, now) {
  const age = (now - ripple.t) / RIPPLE_MS;
  const ringR = age * 0.42;
  const dist = Math.hypot(nx - ripple.x, ny - ripple.y);
  const band = Math.max(0, 1 - Math.abs(dist - ringR) / 0.065) * (1 - age);
  return band * 0.92;
}

/** Fill level of an operation or breach cell: 0 hot, 1 mid, 2 low, or -1 when the cell stays empty. */
export function cellLevel(e, breach) {
  if (!(e > 0.08)) return -1;
  if (breach) return e > 0.52 ? 0 : e > 0.28 ? 1 : 2;
  return e > 0.68 ? 0 : e > 0.36 ? 1 : 2;
}

/** Tick marks of the side rulers for a canvas `h` tall: `{ y, len }`, every fifth one long. */
export function rulerTicks(h) {
  const out = [];
  let idx = 0;
  for (let y = 6; y < h - 4; y += 9) {
    out.push({ y, len: idx % 5 === 0 ? 9 : 4.5 });
    idx++;
  }
  return out;
}

/** Which caution bands a `bands` value shows: true/"true"/"" both, "top", "bottom", anything else none. */
export function bandsOf(bands) {
  const both = bands === true || bands === "true" || bands === "" || bands === "both";
  return { top: both || bands === "top", bottom: both || bands === "bottom" };
}
