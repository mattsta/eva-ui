// Pure logic for <eva-waveform>: plot geometry, tube samples, axis ticks and
// the header and legend models. No DOM access.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.

/** Line segments per tube strand across the plot width. */
export const TUBE_STEPS = 96;

/** Phase lead of a tube's last strand over its first, in radians. */
export const TUBE_DEPTH = 1.25;

/** A signed integer label: "-5", "0", "+5". */
export const signed = (n) => (n > 0 ? `+${n}` : `${n}`);

/** One colour or a pair, as a pair; undefined gives an empty list. */
export const pair = (v) => (v === undefined || v === null ? [] : typeof v === "string" ? [v, v] : v);

/** One colour or a triple, as a triple; undefined gives an empty list. */
export const triple = (v) => (v === undefined || v === null ? [] : typeof v === "string" ? [v, v, v] : v);

/**
 * The `colors` option as CSS custom properties for the root element:
 * background, grid, carrier, signal (1 or 3), offset (1 or [ok, alert]),
 * reference (1 or 2), rail, scale. Unset colours are left out.
 * @returns {Record<string, string>}
 */
export function colorVars(c) {
  if (!c) return {};
  const [m1, m2, m3] = triple(c.signal);
  const [o1, o2] = pair(c.offset);
  const [r1, r2] = pair(c.reference);
  const out = {
    "--wf-bg": c.background,
    "--wf-grid": c.grid,
    "--wf-back": c.carrier,
    "--wf-rail": c.rail,
    "--wf-scale": c.scale,
    "--wf-main-1": m1,
    "--wf-main-2": m2,
    "--wf-main-3": m3,
    "--wf-offset": o1,
    "--wf-offset-alert": o2,
    "--wf-ref-1": r1,
    "--wf-ref-2": r2,
  };
  return Object.fromEntries(Object.entries(out).filter((e) => !!e[1]));
}

/**
 * The CSS value a legend swatch paints with: the tube's custom property with
 * the theme colour behind it. `tone` is signal | offset | carrier | reference.
 */
export function toneVar(tone, skin, alert) {
  switch (tone) {
    case "offset":
      return alert ? `var(--wf-offset-alert, ${skin.trim[1]})` : `var(--wf-offset, ${skin.trim[0]})`;
    case "carrier":
      return `var(--wf-back, ${skin.back})`;
    case "reference":
      return `var(--wf-ref-1, ${skin.dummy[0]})`;
    default:
      return `var(--wf-main-2, ${skin.main[1]})`;
  }
}

/** True when the offset tube is out of tolerance (never in reference mode). */
export const isAlert = (phase, tolerance, reference) => !reference && Math.abs(phase) > tolerance;

/**
 * A switch-or-data option as it arrives from an attribute or a property:
 * absent, false or "false" is null; true, "" or "true" is true; a JSON string
 * is parsed (null when it is not valid JSON); anything else passes through.
 */
export function flagOrJson(v) {
  if (v === null || v === undefined || v === false || v === "false") return null;
  if (v === true || v === "" || v === "true") return true;
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

/**
 * The header value box: null for none, else `{ label, value, unit }`.
 * `true` shows PHASE and the signed phase; an object's value defaults to the
 * signed phase.
 */
export function readoutBox(readout, phase) {
  if (readout === true) return { label: "PHASE", value: signed(phase), unit: null };
  if (!readout || typeof readout !== "object") return null;
  return { label: readout.label ?? null, value: readout.value ?? signed(phase), unit: readout.unit ?? null };
}

/** The legend rows: `true` lists the visible tubes, an array is used as given, anything else is none. */
export function legendItems(legend, reference) {
  if (legend === true) {
    return reference
      ? [
          { label: "REFERENCE", tone: "reference" },
          { label: "CARRIER", tone: "carrier" },
        ]
      : [
          { label: "SIGNAL", tone: "signal" },
          { label: "OFFSET", tone: "offset" },
          { label: "CARRIER", tone: "carrier" },
        ];
  }
  return Array.isArray(legend) ? legend : [];
}

/** The accessible name of the canvas. */
export function waveformLabel(ariaLabel, title) {
  return ariaLabel ?? (typeof title === "string" && title !== "" ? `${title}: live waveform` : "Live dual-phase waveform");
}

/**
 * Vertical layout and wave constants for a plot `h` CSS pixels tall.
 * `amp` is the wave amplitude in px, `drift` the phase lead of the offset tube
 * in radians (0 in reference mode) and `span` the radians across the width.
 */
export function plotGeometry({ h, rails = true, axis = true, amplitude = 0.36, phase = 12, reference = false, cycles = 1.25 }) {
  const topY = rails ? 24 : 12;
  const botY = h - (axis ? 30 : rails ? 14 : 12);
  const midY = (topY + botY) * 0.5;
  const amp = (botY - topY) * Math.max(0, Math.min(0.5, amplitude));
  const drift = reference ? 0 : (phase / 50) * 1.15;
  const span = Math.PI * 2 * cycles;
  return { topY, botY, midY, amp, drift, span };
}

/** Centres of the crosshair marks: four columns by three rows. */
export function crosshairs(w, { topY, midY, botY }) {
  const out = [];
  for (let c = 1; c <= 4; c++) {
    const x = (w * c) / 5;
    for (const y of [topY + 20, midY, botY - 20]) out.push({ x, y });
  }
  return out;
}

/** Height of a wave at `u` (0..1 across the width) and time `t`; `f` (0..1) is the strand's depth in its tube. */
export function waveY(u, t, off, f, { midY, amp, span }) {
  return midY + Math.sin(u * span - t * 1.55 + off + f * TUBE_DEPTH) * amp;
}

/**
 * The y samples of one strand: TUBE_STEPS + 1 values, evenly spaced across the
 * width. Strand `k` of `strands` sits at depth k / (strands - 1).
 * @returns {Float64Array}
 */
export function strandSamples(geo, t, off, k, strands) {
  const f = k / Math.max(1, strands - 1);
  const ys = new Float64Array(TUBE_STEPS + 1);
  for (let i = 0; i <= TUBE_STEPS; i++) ys[i] = waveY(i / TUBE_STEPS, t, off, f, geo);
  return ys;
}

/**
 * The cross-section rings of a tube, one every `every` steps: ellipses that
 * span the tube from its first strand to its last.
 * @returns {{ u: number, cy: number, ry: number }[]} centre and vertical radius; the horizontal radius is 6
 */
export function tubeRings(geo, t, off, every) {
  const out = [];
  for (let i = 0; i <= TUBE_STEPS; i += every) {
    const u = i / TUBE_STEPS;
    const y0 = waveY(u, t, off, 0, geo);
    const y1 = waveY(u, t, off, 1, geo);
    out.push({ u, cy: (y0 + y1) * 0.5, ry: Math.max(3, Math.abs(y1 - y0) * 0.5) });
  }
  return out;
}

/** Which of the three signal bands a strand at depth `f` takes: 0 front, 1 middle, 2 back. */
export const signalBand = (f) => (f < 0.35 ? 0 : f < 0.7 ? 1 : 2);

/**
 * The axis ticks for a plot `w` wide: `{ n, x, zero, label }`. The range sits
 * between 6% and 94% of the width. Empty when the range or step is not usable.
 * @param {{ min?: number, max?: number, step?: number, format?: (n: number) => string }} [ticks]
 */
export function axisTicks(w, { min = -5, max = 5, step = 1, format = signed } = {}) {
  const out = [];
  if (!(step > 0) || !(max > min)) return out;
  const count = Math.min(200, Math.floor((max - min) / step + 1e-9));
  for (let k = 0; k <= count; k++) {
    const n = +(min + k * step).toFixed(6);
    out.push({ n, x: w * (0.06 + ((n - min) / (max - min)) * 0.88), zero: n === 0, label: String(format(n)) });
  }
  return out;
}

/** Seconds to advance for a frame `dtMs` after the previous one; the first frame after a pause counts as 16ms, long gaps as 80ms. */
export const frameSeconds = (dtMs) => (dtMs > 0 ? Math.min(0.08, dtMs / 1000) : 0.016);
