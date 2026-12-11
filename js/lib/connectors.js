// Connector wall data: the bar tables, wall order, alert-level presets, sweep
// timing, the wiring drawing and the autoplay sequence. No DOM access.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// Geometry is in wall units. The viewport is 1000 x 520 units and
// 1 unit = 0.1cqw of the viewport; the wall itself is 1060 units wide.

/* ---- geometry ------------------------------------------------------------ */
export const VIEW_H = 520;
export const WALL_W = 1060;
export const L = 78; // bar length
export const T = 26; // bar thickness
export const R = 25; // how far a bar climbs over its length
const P = 44; // row pitch
export const SKEW = (Math.atan(R / L) * 180) / Math.PI;

/** per column in the sweep, and per row inside a column (ms) */
const COL_STEP = 230;
const ROW_STEP = 16;

const pad = (n, w) => String(n).padStart(w, "0");

export const COLUMNS = [
  { id: "a", x: -6, y0: -34, n: 13, slope: "\\", step: 0, code: (i) => `R-${pad(301 + i, 4)}` },
  { id: "b", x: 124, y0: 4, n: 10, slope: "/", step: 1, code: (i) => `E${13 + i}` },
  { id: "c", x: 240, y0: -18, n: 12, slope: "/", step: 2, code: (i) => `F${21 + i}`, plateAt: 6 },
  { id: "d", x: 356, y0: -4, n: 8, slope: "\\", step: 3, code: (i) => `C${40 + i}` },
  { id: "e", x: 446, y0: -4, n: 8, slope: "/", step: 4, code: (i) => `C${48 + i}` },
  { id: "f", x: 362, y0: 394, n: 2, slope: "-", step: 5, pitch: 36, code: (i) => `MTA-${pad(31 + i, 3)}` },
  { id: "g", x: 452, y0: 394, n: 2, slope: "-", step: 5, pitch: 36, code: (i) => `MTA-${pad(41 + i, 3)}` },
  { id: "h", x: 640, y0: 6, n: 10, slope: "/", step: 6, code: (i) => `KS-${pad(2351 + i, 5)}` },
  { id: "i", x: 782, y0: 6, n: 8, slope: "\\", step: 7, code: (i) => `KS-${pad(2451 + i, 5)}` },
  { id: "j", x: 892, y0: -26, n: 12, slope: "\\", step: 8, code: (i) => `G${22 + i}` },
  { id: "k", x: 980, y0: -26, n: 12, slope: "/", step: 9, code: (i) => `G${40 + i}` },
];

export function barsOf(col) {
  const out = [];
  const pitch = col.pitch ?? P;
  for (let i = 0; i < col.n; i++) {
    // the plate takes its slot and leaves the next one open for its caption
    if (col.plateAt !== undefined && (i === col.plateAt || i === col.plateAt + 1)) continue;
    const band = col.y0 + i * pitch;
    // skewY keeps the left edge where it is, so a rising bar starts low
    const y = col.slope === "/" ? band + R : band;
    out.push({
      id: `${col.id}${i}`,
      col,
      index: i,
      code: col.code(i),
      x: col.x,
      y,
      band,
      skew: col.slope === "/" ? -SKEW : col.slope === "\\" ? SKEW : 0,
      delay: col.step * COL_STEP + i * ROW_STEP,
    });
  }
  return out;
}

export const BARS = COLUMNS.flatMap(barsOf);
export const CONNECTORS_IDS = BARS.map((b) => b.id);
const LAST_STEP = Math.max(...COLUMNS.map((c) => c.step));
/** the whole sweep (ms) */
export const CONNECTORS_SWEEP_MS = (LAST_STEP + 1) * COL_STEP + 12 * ROW_STEP + 160;

export const CONNECTORS_TOTAL = BARS.length;

/** Every connector id in wall order: column by column from the left, top to bottom inside a column. */
export const CONNECTORS_ORDER = [...BARS]
  .sort((p, q) => p.col.step - q.col.step || p.col.x - q.col.x || p.index - q.index)
  .map((b) => b.id);
export const ORDER_INDEX = new Map(CONNECTORS_ORDER.map((id, n) => [id, n]));

const where = (test) =>
  CONNECTORS_IDS.filter((id) => test(id[0], Number(id.slice(1))));

/** Which connectors are seated at each alert level. The right-hand bank is the hostile one. */
export function connectorsPreset(level) {
  if (level === "standby") return [...CONNECTORS_IDS];
  if (level === "contact")
    return where((c, i) => !(c === "j" && i >= 8) && !(c === "k" && i >= 9) && !(c === "i" && i === 7) && !(c === "c" && i >= 9));
  if (level === "critical")
    return where((c, i) => c !== "j" && c !== "k" && !(c === "i" && i >= 4) && !(c === "c" && i > 6) && !(c === "g" && i === 1));
  return where((c, i) => c === "a" || c === "b" || (c === "c" && i < 6) || (c === "d" && i < 3));
}

/* ---- wiring: traces, nodes and labels, in wall units ---------------------- */
export const colOf = (id) => COLUMNS.find((c) => c.id === id);
export const band = (c, i) => c.y0 + i * (c.pitch ?? P);

function buildWiring() {
  const traces = [];
  const nodes = [];
  const labels = [];
  const b = colOf("b");
  const c = colOf("c");
  const d = colOf("d");
  const e = colOf("e");
  const h = colOf("h");
  const i_ = colOf("i");
  const j = colOf("j");
  const k = colOf("k");

  // a vertical run behind each tall column, seen in the gaps between bars
  for (const col of [b, c, h, j]) {
    traces.push({ d: `M${col.x + L * 0.82} -10 V${VIEW_H + 10}` });
  }

  // column b: big row numbers on a rule, a code over each tab
  for (let i = 0; i < b.n; i++) {
    const low = band(b, i) + R + T; // bottom of the left end
    traces.push({ d: `M${b.x - 58} ${low - 1} H${b.x}` });
    labels.push({ x: b.x - 6, y: low - 14, text: String(61 + i), kind: "num", align: "r" });
    labels.push({ x: b.x - 3, y: band(b, i) + R - 4, text: b.code(i), kind: "code", align: "r" });
  }

  // b to c: a bus with a diagonal crossover
  traces.push({ d: `M${b.x + L} ${band(b, 1) + 8} L${c.x - 4} ${band(c, 0) + R + 4}` });
  traces.push({ d: `M${b.x + L} ${band(b, 2) + 8} L${c.x - 4} ${band(c, 1) + R + 4}` });
  labels.push({ x: 214, y: band(b, 1) + 30, text: "KGTC01001", kind: "note", align: "c" });

  // column c: codes left of each tab
  for (let i = 0; i < c.n; i++) {
    if (i === c.plateAt || i === c.plateAt + 1) continue;
    labels.push({ x: c.x - 4, y: band(c, i) + R + 6, text: c.code(i), kind: "code", align: "r" });
  }
  // the border line's red feeder: out of the plate's low end, left and down
  const pl = band(c, c.plateAt);
  traces.push({ d: `M${c.x - 16} ${pl + R + 14} H${c.x - 42} V${pl + R + 26} H${c.x - 30} V${VIEW_H + 10}`, tone: "red" });
  traces.push({ d: `M${c.x - 30} ${pl + R + 14} V${pl + R + 4}`, tone: "red" });
  labels.push({ x: c.x + 4, y: pl + P + R + 10, text: "ABSOLUTE-L", kind: "cap", absolute: true });
  // two red leads from the plate's high end up to the top edge
  traces.push({ d: `M${c.x + L + 6} ${pl + 12} H${c.x + L + 16} V-10`, tone: "red" });
  traces.push({ d: `M${c.x + L + 6} ${pl + 20} H${c.x + L + 30} V-10`, tone: "red" });
  labels.push({ x: c.x + L + 9, y: pl - 74, text: "ABSOLUTE-LINE", kind: "vert", absolute: true });
  labels.push({ x: c.x + L + 23, y: pl - 74, text: "ABSOLUTE-LINE", kind: "vert", absolute: true });

  // the C bus between c and the d/e chevrons, with a tick to every row
  const cBus = 344;
  traces.push({ d: `M${cBus} ${band(d, 0) + 6} V${band(d, d.n - 1) + 40}` });
  for (let i = 0; i < d.n; i++) {
    const y = band(d, i) + 8;
    traces.push({ d: `M${cBus} ${y} H${d.x}` });
    nodes.push([cBus, y]);
  }
  labels.push({ x: cBus + 4, y: band(d, d.n - 1) + 58, text: "ATCK01100", kind: "note" });

  // flat bank at the foot of the d/e chevrons, wired in from both sides
  const f = colOf("f");
  const g = colOf("g");
  for (let r = 0; r < 2; r++) {
    const y = band(f, r) + T / 2;
    traces.push({ d: `M${cBus} ${y} H${f.x}` });
    traces.push({ d: `M${f.x + L} ${y} H${g.x}` });
    traces.push({ d: `M${g.x + L} ${y} H${g.x + L + 18} V${y + 30 - r * 15} H${h.x - 60}` });
    nodes.push([g.x + L + 18, y]);
  }
  traces.push({ d: `M${cBus} ${band(d, d.n - 1) + 40} V${band(f, 1) + T / 2}` });
  labels.push({ x: f.x + 6, y: band(f, 1) + T + 22, text: "GTGA0110101", kind: "note" });

  // address column with its bus and binary readout, ticking into h
  const aBus = 590;
  traces.push({ d: `M${aBus} ${band(h, 0) + R + 6} V${VIEW_H + 10}` });
  for (let i = 0; i < 8; i++) {
    const y = band(h, i) + R + 8;
    traces.push({ d: `M${aBus} ${y} H${h.x}` });
    labels.push({ x: aBus - 6, y, text: `K${pad(131 + i, 4)}`, kind: "code", align: "r" });
    labels.push({ x: aBus + 6, y: y - 10, text: (9 + i).toString(2).padStart(5, "0"), kind: "note" });
  }
  // e's right ends into the address bus, with a bracket over three rows
  for (let i = 0; i < e.n; i += 2) {
    const y = band(e, i) + 8;
    traces.push({ d: `M${e.x + L} ${y} H${e.x + L + 18} V${y + 10} H${aBus - 46}` });
  }
  const br = band(h, 8) + R + 8;
  traces.push({ d: `M${aBus} ${br} H${aBus + 22} M${aBus + 22} ${br - 20} V${br + 40} M${aBus + 22} ${br - 20} H${h.x} M${aBus + 22} ${br + 40} H${h.x}` });
  nodes.push([aBus, br], [aBus, band(h, 0) + R + 8]);

  // vertex codes between h and i
  for (let i = 0; i < i_.n; i++) {
    labels.push({ x: (h.x + L + i_.x) / 2, y: band(h, i) + 8, text: h.code(i), kind: "code", align: "c" });
  }
  labels.push({ x: i_.x + 10, y: band(i_, i_.n - 1) + 72, text: "GTGC0100 1010", kind: "note" });
  traces.push({ d: `M${h.x + L} ${band(h, 8) + 10} H${i_.x + L + 6} V${band(i_, i_.n - 1) + 56}` });
  labels.push({ x: i_.x + 30, y: band(i_, i_.n - 1) + 100, text: "KTA", kind: "code" });
  labels.push({ x: i_.x + 30, y: band(i_, i_.n - 1) + 116, text: "01011", kind: "code" });
  traces.push({ d: `M${i_.x + 22} ${band(i_, i_.n - 1) + 92} V${band(i_, i_.n - 1) + 126} H${i_.x + 4}` });

  // G codes on their own bus beside the hostile bank
  const gBus = 878;
  traces.push({ d: `M${gBus} -10 V${VIEW_H + 10}` });
  for (let i = 0; i < j.n; i++) {
    const y = band(j, i) + 9;
    traces.push({ d: `M${gBus} ${y} H${j.x}` });
    if (i > 0 && i < j.n - 1) labels.push({ x: gBus - 5, y, text: j.code(i), kind: "code", align: "r" });
  }
  // i's right ends step down into the G bus
  for (let r = 0; r < i_.n; r += 3) {
    const y = band(i_, r) + R + 10;
    traces.push({ d: `M${i_.x + L} ${y} H${i_.x + L + 8} V${y + 14} H${gBus}` });
    nodes.push([gBus, y + 14]);
  }
  // the far edge: a return bus off the hostile bank
  traces.push({ d: `M${k.x + L + 2} ${band(k, 1)} V${band(k, 10)} H${k.x + L - 40}` });

  return { traces, nodes, labels };
}

/** Traces `{ d, tone? }`, nodes `[x, y]` and labels `{ x, y, text, kind, align?, absolute? }`, in wall units. */
export const WIRING = buildWiring();

/** Wall units to a CSS length: 1 unit = 0.1cqw. */
export const wallUnit = (v) => `${(v / 10).toFixed(2)}cqw`;

/** Where the BORDER-LINE plate sits: `{ x, y, skew }` in wall units and degrees. */
export function borderLinePlate() {
  const c = colOf("c");
  return {
    x: c.x - 18,
    y: band(c, c.plateAt) + R + 2 + 18 * Math.tan((SKEW * Math.PI) / 180),
    skew: -SKEW,
  };
}

/** The traces to draw: red ones follow `absoluteLines`, the rest `traces`. */
export const shownTraces = ({ traces = true, absoluteLines = true } = {}) =>
  WIRING.traces.filter((t) => (t.tone === "red" ? absoluteLines : traces));

/** The labels to print for `labels` = "all" | "codes" | "none". */
export const shownLabels = ({ labels = "all", absoluteLines = true } = {}) =>
  WIRING.labels.filter((l) => {
    if (labels === "none") return false;
    if (l.absolute) return absoluteLines && labels === "all";
    return labels === "all" || l.kind === "code" || l.kind === "num";
  });

/* ---- autoplay ---------------------------------------------------------------- */

/** `ids` sorted into wall order (ids the wall does not have sort first). */
export const inWallOrder = (ids) => [...ids].sort((p, q) => (ORDER_INDEX.get(p) ?? 0) - (ORDER_INDEX.get(q) ?? 0));

/**
 * The ids seated at step `tick` of the autoplay loop. Starting from `target`
 * (the ids seated at rest) the loop rests, severs them one by one in wall
 * order, rests severed, seats them again in the same order, and repeats.
 *
 * @param {readonly string[]} target
 * @param {number} tick steps since the loop started; 0 shows `target`
 * @param {{ running?: boolean, stepMs?: number, holdMs?: number, severedHoldMs?: number }} [options]
 * @returns {string[]}
 */
export function connectorsAutoplayFrame(target, tick, { running = true, stepMs = 60, holdMs = 2600, severedHoldMs = 900 } = {}) {
  const seq = inWallOrder(target);
  if (!running || tick === 0) return seq;
  const n = seq.length;
  const rest = Math.max(1, Math.round(holdMs / stepMs));
  const dark = Math.max(1, Math.round(severedHoldMs / stepMs));
  const at = tick % (rest + n + dark + n);
  if (at < rest) return seq; // resting, seated
  if (at < rest + n) return seq.slice(at - rest + 1); // severing from the left
  if (at < rest + n + dark) return []; // resting, severed
  return seq.slice(0, at - rest - n - dark + 1); // seating from the left
}
