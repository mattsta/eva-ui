// Chart maths shared by <eva-area-chart>, <eva-bar-chart> and <eva-line-chart>:
// path builders, scales, plot geometry and the seeded sample data.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// Everything here is pure: no DOM, no clocks. A point is `[x, y]`, a datum is
// a plain object of numbers and strings, a series is `{ key, label, tone? }`.

/* ------------------------------------------------------------------ paths */

/**
 * Monotone cubic (Fritsch-Carlson) through `p`: smooth, never overshoots the data.
 * @param {[number, number][]} p
 * @returns {string} SVG path data
 */
export function monotonePath(p) {
  const n = p.length;
  if (n < 2) return "";
  if (n === 2) return `M${p[0][0]},${p[0][1]}L${p[1][0]},${p[1][1]}`;
  const dx = [];
  const m = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(p[i + 1][0] - p[i][0]);
    m.push((p[i + 1][1] - p[i][1]) / (dx[i] || 1));
  }
  const t = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const h = a * a + b * b;
    if (h > 9) {
      const k = 3 / Math.sqrt(h);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }
  let d = `M${p[0][0].toFixed(1)},${p[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${(p[i][0] + h).toFixed(1)},${(p[i][1] + t[i] * h).toFixed(1)} ${(p[i + 1][0] - h).toFixed(1)},${(p[i + 1][1] - t[i + 1] * h).toFixed(1)} ${p[i + 1][0].toFixed(1)},${p[i + 1][1].toFixed(1)}`;
  }
  return d;
}

/**
 * A line through `p`, left to right.
 * @param {[number, number][]} p
 * @param {"natural" | "linear" | "step"} curve natural is the monotone cubic;
 *   step changes value halfway between samples
 * @returns {string} SVG path data
 */
export function linePath(p, curve) {
  if (curve === "natural") return monotonePath(p);
  if (!p.length) return "";
  if (curve === "step") {
    let d = `M${p[0][0].toFixed(1)},${p[0][1].toFixed(1)}`;
    for (let i = 1; i < p.length; i++) {
      const mx = (p[i - 1][0] + p[i][0]) / 2;
      d += `H${mx.toFixed(1)}V${p[i][1].toFixed(1)}`;
    }
    return d + `H${p[p.length - 1][0].toFixed(1)}`;
  }
  return p.map((q, i) => `${i ? "L" : "M"}${q[0].toFixed(1)},${q[1].toFixed(1)}`).join("");
}

/**
 * The closed area between an upper line and a lower line, both given left to right.
 * @param {[number, number][]} top
 * @param {[number, number][]} base
 * @param {"natural" | "linear" | "step"} curve
 */
export function bandPath(top, base, curve) {
  const up = linePath(top, curve);
  if (!up) return ""; // nothing to enclose: a lone "Z" is not valid path data
  const back = linePath([...base].reverse(), curve).replace(/^M/, "L");
  return `${up}${back}Z`;
}

/** The next round axis maximum at or above `v`: 1, 2, 2.5, 5 or 10 times a power of ten. */
export const niceMax = (v) => {
  if (v <= 0) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / e;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
};

/* ------------------------------------------------------- tones, formatting */

/** Default series tones, by series index, for each chart. */
export const AREA_TONES = ["amber", "blue", "red", "mint"];
export const BAR_TONES = ["mint", "blue", "amber", "red"];
export const LINE_TONES = ["amber", "mint", "blue", "red"];
/** The tones a bar chart defines a gradient for. */
export const BAR_GRADIENTS = ["mint", "blue", "amber", "red", "grey"];

/** A series' tone: its own, or the palette entry for its index. */
export const toneOf = (series, k, tones) => series.tone ?? tones[k % tones.length];

/** Default x formatter. */
export const formatLabel = (v) => String(v);

/** Default y formatter of the area and bar charts: 1500 → "1.5k", else a rounded integer. */
export const formatCompact = (v) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)));

/** Default y formatter of the line chart: 1500 → "1.5k", integers as is, else one decimal. */
export const formatLineValue = (v) =>
  Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : Number.isInteger(v) ? String(v) : v.toFixed(1);

/** The last `range` rows, or every row when `range` is 0. */
export const lastRows = (data, range) => (range ? data.slice(-range) : data);

/** Index of the value in `xs` nearest to `x` (0 for an empty list). */
export function nearestIndex(xs, x) {
  let best = 0;
  let bd = Infinity;
  xs.forEach((gx, i) => {
    const d = Math.abs(gx - x);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

/** Whether a tooltip for a cursor at `hx` goes to the cursor's left (it would run off the right edge). */
export const tipOnLeft = (hx, width) => hx > width * 0.62;

const sum = (v) => v.reduce((a, b) => a + b, 0);

/* ------------------------------------------------------------- area chart */

/**
 * Plot geometry of the area chart.
 * @param {object} o
 * @param {object[]} o.rows
 * @param {{key: string}[]} o.series
 * @param {number} o.width svg width, px
 * @param {number} o.height svg height, px
 * @param {boolean} [o.axes] room for y tick labels on the left
 * @param {boolean} [o.stacked]
 * @param {boolean} [o.expanded] stacked and scaled to 100% at every x
 * @returns {{W: number, H: number, padL: number, padT: number, ih: number, iw: number,
 *   xs: number[], y: (v: number) => number, ticks: number[],
 *   bands: {top: [number, number][], base: [number, number][]}[],
 *   vals: number[][], tot: number[], every: number}}
 *   `xs` is each row's x; `bands` the upper and lower line of each series;
 *   `vals[row][series]`; `every` the x label step.
 */
export function areaGeometry({ rows, series, width, height, axes = false, stacked = false, expanded = false }) {
  const stack = stacked || expanded;
  const padL = axes ? 40 : 8;
  const padR = 8;
  const padT = 10;
  const padB = 26;
  const W = width;
  const H = height;
  const iw = W - padL - padR;
  const ih = H - padT - padB;
  const n = rows.length;
  const xs = rows.map((_, i) => padL + (n > 1 ? (i * iw) / (n - 1) : iw / 2));
  const vals = rows.map((r) => series.map((s) => Number(r[s.key]) || 0));
  const tot = vals.map(sum);
  let max = 0;
  vals.forEach((v, i) => {
    max = Math.max(max, stack ? tot[i] : Math.max(...v));
  });
  const ymax = expanded ? 1 : niceMax(max * 1.05);
  const y = (v) => padT + ih - (v / ymax) * ih;
  const bands = series.map((_, k) => {
    const top = [];
    const base = [];
    vals.forEach((v, i) => {
      const scale = expanded ? 1 / (tot[i] || 1) : 1;
      const below = stack ? sum(v.slice(0, k)) * scale : 0;
      top.push([xs[i], y(below + v[k] * scale)]);
      base.push([xs[i], y(below)]);
    });
    return { top, base };
  });
  const ticks = Array.from({ length: 5 }, (_, i) => (ymax * i) / 4);
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 72))));
  return { W, H, padL, padT, ih, iw, xs, y, ticks, bands, vals, tot, every };
}

/* -------------------------------------------------------------- bar chart */

/** Spike timing, ms: each column's straight rise, the spread of the
 *  left-to-right cascade across the chart, the white strike on impact, and how
 *  often a landed column moves. */
export const SPIKE_RISE = 150;
export const SPIKE_SPREAD = 150;
export const SPIKE_STRIKE = 40;
export const SPIKE_JITTER_MS = 83;

/** The spike clock at rest. `phase` is "rest", "rise" or "live"; `t` is ms into
 *  the rise; `tick` counts the live jitter steps. */
export const SPIKE_REST = Object.freeze({ phase: "rest", t: 0, tick: 0 });

/** A repeatable 0..1 per column per tick; tick 0 is the landing itself. */
export const jitter = (i, tick) => {
  if (!tick) return 0.5;
  const x = Math.sin(i * 12.9898 + tick * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** Delay between neighbouring columns starting their rise, ms. */
export const spikeStagger = (cols) => Math.min(26, SPIKE_SPREAD / Math.max(1, cols - 1));

/** How long the whole rise takes for `cols` columns, ms. */
export const spikeDuration = (cols) => (cols - 1) * spikeStagger(cols) + SPIKE_RISE + SPIKE_STRIKE;

/** Where column `i` lands in a spike, as a fraction of the plot: 0.94 to 1.065,
 *  so some punch through the ceiling and some stop just under it. */
export const spikeReach = (i) => 0.94 + ((i * 37) % 11) / 80;

/**
 * Plot geometry of the bar chart, for one frame of the spike clock.
 * @param {object} o
 * @param {object[]} o.rows
 * @param {{key: string}[]} o.series stacked bottom to top
 * @param {number} o.width svg width, px
 * @param {number} o.height svg height, px
 * @param {boolean} [o.axes]
 * @param {Set<number>} [o.hi] highlighted row indices
 * @param {number | null} [o.warn]
 * @param {number | null} [o.alert]
 * @param {boolean | undefined} [o.spike] undefined: a round scale over the data.
 *   false: the calm scale with headroom for a spike. true: spiking.
 * @param {number} [o.spikeScale]
 * @param {{phase: "rest" | "rise" | "live", t: number, tick: number}} [o.clock]
 * @param {number} [o.stagger] defaults to `spikeStagger(rows.length)`
 * @returns {object} `bars[col][series]` the separate bars; `plate` the touching
 *   columns of the energy plate (highlighted columns left out); `caps` the capsule
 *   stacks of the highlighted columns; `level(i)` "warn", "alert" or undefined;
 *   `impacts` the columns striking the ceiling this frame; `topTicks`, `axisTicks`
 *   and `guides` the rulers; `vals[col][series]` the values shown.
 */
export function barGeometry({
  rows,
  series,
  width,
  height,
  axes = false,
  hi = new Set(),
  warn = null,
  alert = null,
  spike,
  spikeScale = 2.8,
  clock = SPIKE_REST,
  stagger = spikeStagger(rows.length),
}) {
  const padL = axes ? 40 : 6;
  const padR = 6;
  const padT = 6;
  const padB = 40;
  const W = width;
  const H = height;
  const iw = W - padL - padR;
  const ih = H - padT - padB;
  const base = padT + ih;
  const n = rows.length;
  const band = iw / Math.max(1, n);
  const base0 = rows.map((r) => series.map((s) => Number(r[s.key]) || 0));
  const baseTot = base0.map(sum);
  // spike mode (spike is set, true or false): a calm scale where the tallest
  // resting column sits at 1/spikeScale of the plot
  const spiking = spike !== undefined;
  const ymax = spiking ? Math.max(1, ...baseTot) * Math.max(1.2, spikeScale) : niceMax(Math.max(1, ...baseTot) * 1.08);
  const goal = baseTot.map((_, i) => spikeReach(i) * ymax);
  const progress = (i) =>
    clock.phase === "live" ? 1 : clock.phase === "rise" ? Math.min(1, Math.max(0, (clock.t - i * stagger) / SPIKE_RISE)) : 0;
  const now = baseTot.map((b, i) => {
    if (!spike || clock.phase === "rest") return b;
    if (clock.phase === "rise") return b + (goal[i] - b) * progress(i);
    return goal[i] * (1 + (jitter(i, clock.tick) - 0.5) * 0.07);
  });
  const vals = base0.map((v, i) =>
    now[i] === baseTot[i] ? v : v.map((q) => (baseTot[i] ? (q * now[i]) / baseTot[i] : now[i] / v.length)),
  );
  const tot = vals.map(sum);
  // live columns keep their landed level, so the jitter never restarts the flash
  const shown = spike && clock.phase === "live" ? goal : tot;
  const level = (i) =>
    alert != null && shown[i] >= alert ? "alert" : warn != null && shown[i] >= warn ? "warn" : undefined;
  const strike = (i) => {
    const since = clock.t - (i * stagger + SPIKE_RISE);
    return !!spike && clock.phase === "rise" && since >= 0 && since < SPIKE_STRIKE;
  };
  const y = (v) => base - (v / ymax) * ih;
  const x0 = (i) => padL + i * band;

  // separate bars: one rect per series per column, stacked
  const bars = vals.map((v, i) => {
    let acc = 0;
    return v.map((val) => {
      const r = { x: x0(i) + band * 0.16, w: band * 0.68, y: y(acc + val), h: y(acc) - y(acc + val) };
      acc += val;
      return r;
    });
  });

  // the energy plate: columns that touch, so the tops read as one stepped
  // silhouette; highlighted columns are left empty for the capsules
  const plate = vals.flatMap((v, i) => {
    if (hi.has(i)) return [];
    let acc = 0;
    return v.map((val, k) => {
      const r = { i, k, x: x0(i) - 0.3, w: band + 0.6, y: y(acc + val), h: y(acc) - y(acc + val) };
      acc += val;
      return r;
    });
  });

  const CAP = 15;
  const caps = [...hi]
    .filter((i) => i >= 0 && i < n)
    .map((i) => {
      const count = Math.max(1, Math.round((tot[i] / ymax) * (ih / CAP)));
      return {
        i,
        pills: Array.from({ length: count }, (_, j) => ({
          x: x0(i) + band * 0.06,
          w: band * 0.88,
          y: base - (j + 1) * CAP + 2,
          h: CAP - 4,
        })),
      };
    });

  // the rulers
  const topTicks = Array.from({ length: Math.floor(iw / 9) }, (_, j) => ({
    x: padL + 4 + j * 9,
    major: j % 6 === 0,
    skip: j % 12 === 11,
  }));
  const axisTicks = Array.from({ length: Math.floor(iw / 6) + 1 }, (_, j) => ({
    x: padL + j * 6,
    major: j % 5 === 0,
  }));
  const guides = Array.from({ length: Math.ceil(iw / 36) + 2 }, (_, j) => padL + j * 36);

  const yTicks = Array.from({ length: 5 }, (_, i) => (ymax * i) / 4);
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 56))));
  // the columns hitting the ceiling this frame: a white cap where each one lands
  const impacts = tot.map((_, i) => i).filter(strike);
  const ceilingHit = impacts.length > 0;
  return {
    W, H, padL, padT, iw, ih, base, band, ymax, x0, y, bars, plate, level, impacts, ceilingHit,
    caps, topTicks, axisTicks, guides, yTicks, every, vals, n,
  };
}

/** The column under plot x `x` (px from the svg's left edge), or null outside the columns. */
export function barIndexAt(geo, x) {
  const i = Math.floor((x - geo.padL) / geo.band);
  return i >= 0 && i < geo.n ? i : null;
}

/* ------------------------------------------------------------- line chart */

/**
 * Plot geometry of the line chart.
 * @param {object} o
 * @param {object[]} o.data
 * @param {{key: string}[]} o.series
 * @param {number} o.width svg width, px
 * @param {number} o.height svg height, px
 * @param {number | null} [o.limit] a value line; any value at or past it trips the alarm
 * @param {number} [o.ticks] labelled y marks above zero
 * @param {number | null} [o.max] fixed y maximum; values past it are clamped
 * @returns {object} `lines[series]` the points; `yTicks` the labelled values;
 *   `minor` the y of every ruler tick (four per labelled mark); `cols` the x of
 *   the column rules; `crossX` the x of the + marks; `tripped` whether the alarm shows.
 */
export function lineGeometry({ data, series, width, height, limit = null, ticks = 6, max = null }) {
  const padL = 46;
  const padR = 10;
  const padT = 10;
  const padB = 26;
  const W = width;
  const H = height;
  const iw = W - padL - padR;
  const ih = H - padT - padB;
  const base = padT + ih;
  const n = data.length;
  const xs = data.map((_, i) => padL + (n > 1 ? (i * iw) / (n - 1) : iw / 2));
  const vals = data.map((r) => series.map((s) => Number(r[s.key]) || 0));
  const top = max ?? niceMax(Math.max(1, limit ?? 0, ...vals.flat()) * 1.05);
  const y = (v) => base - (Math.min(v, top) / top) * ih;
  const lines = series.map((_, k) => vals.map((v, i) => [xs[i], y(v[k])]));
  const yTicks = Array.from({ length: ticks + 1 }, (_, i) => (top * i) / ticks);
  const minor = Array.from({ length: ticks * 4 + 1 }, (_, i) => base - (i * ih) / (ticks * 4));
  // column rules every quarter, + marks on the eighths
  const cols = Array.from({ length: 5 }, (_, i) => padL + (i * iw) / 4);
  const crossX = Array.from({ length: 8 }, (_, i) => padL + ((i + 0.5) * iw) / 8);
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 64))));
  const tripped = limit != null && vals.some((v) => v.some((q) => q >= limit));
  return { W, H, padL, padT, iw, ih, base, top, xs, y, lines, yTicks, minor, cols, crossX, every, vals, tripped };
}

/* ------------------------------------------------------------ sample data */

/** A seeded generator of numbers in [0, 1) (mulberry32). */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sample: unit telemetry by month. */
export const AREA_MONTHS = [
  { month: "JAN", sync: 186, field: 80, load: 42 },
  { month: "FEB", sync: 305, field: 200, load: 66 },
  { month: "MAR", sync: 237, field: 120, load: 51 },
  { month: "APR", sync: 73, field: 190, load: 88 },
  { month: "MAY", sync: 209, field: 130, load: 57 },
  { month: "JUN", sync: 214, field: 140, load: 73 },
];

/** Sample: `n` days of internal and external power draw, deterministic for a seed. */
export function areaDays(n = 90, seed = 7) {
  const rnd = seededRandom(seed);
  const out = [];
  let i1 = 220;
  let e1 = 160;
  for (let d = 0; d < n; d++) {
    i1 = Math.max(60, i1 + (rnd() - 0.48) * 90 + Math.sin(d / 6) * 25);
    e1 = Math.max(40, e1 + (rnd() - 0.5) * 70 + Math.cos(d / 9) * 18);
    out.push({ day: `D-${String(n - d).padStart(2, "0")}`, internal: Math.round(i1), external: Math.round(e1) });
  }
  return out;
}

/** Sample: hourly output across a shift, two stacked sources. */
export const BAR_SHIFT = [
  { hour: "00", core: 62, aux: 18 },
  { hour: "01", core: 70, aux: 22 },
  { hour: "02", core: 58, aux: 30 },
  { hour: "03", core: 84, aux: 24 },
  { hour: "04", core: 96, aux: 20 },
  { hour: "05", core: 74, aux: 26 },
  { hour: "06", core: 66, aux: 34 },
  { hour: "07", core: 104, aux: 28 },
  { hour: "08", core: 88, aux: 30 },
  { hour: "09", core: 78, aux: 22 },
  { hour: "10", core: 112, aux: 26 },
  { hour: "11", core: 98, aux: 34 },
  { hour: "12", core: 82, aux: 28 },
  { hour: "13", core: 120, aux: 24 },
];

/**
 * Sample: a link trace that climbs, holds high and unsteady, then falls away
 * in steps, sampled on a 0 to 12 scale, with a slow reference beside it.
 */
export function lineTrace(n = 64, seed = 4) {
  const rnd = seededRandom(seed);
  const out = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    let v;
    if (u < 0.28) v = 0.3 + 10.5 * Math.pow(u / 0.28, 2.2);
    else if (u < 0.5) v = 9.2 + rnd() * 2.6;
    else if (u < 0.62) v = 10.6;
    else if (u < 0.72) v = 6.4;
    else if (u < 0.78) v = 6.1;
    else v = 0.6 + rnd() * 1.8 * (u < 0.92 ? 1 : 0.4);
    const ref = 4 + Math.sin(u * 9) * 1.4 + u * 1.5;
    out.push({ t: `T+${String(i).padStart(2, "0")}`, link: +v.toFixed(2), ref: +ref.toFixed(2) });
  }
  return out;
}

/** Sample: two ratios by month. */
export const LINE_MONTHS = [
  { month: "JAN", sync: 41, field: 28 },
  { month: "FEB", sync: 52, field: 34 },
  { month: "MAR", sync: 47, field: 39 },
  { month: "APR", sync: 63, field: 36 },
  { month: "MAY", sync: 58, field: 44 },
  { month: "JUN", sync: 71, field: 49 },
];
