// Logic Flow: the graph model, the generated listing, edge and handle
// geometry, viewport maths and the intrusion planner behind <eva-flow>.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// Pure functions and data only: nothing here touches the DOM.

/**
 * @typedef {"ok" | "breach"} EvaFlowCellState
 *
 * @typedef {object} EvaFlowCell
 * @property {string} id Unique across the whole graph: it names the cell's anchors and its breach state.
 * @property {string} [label] Mnemonic printed beside the cell. Lines leaving the right side start at the label's end.
 * @property {EvaFlowCellState} [state] Fixed state. A cell is also breached when its id is in `breached`.
 *
 * @typedef {object} EvaFlowTag
 * @property {number} at Cell index the boxed tag sits against.
 * @property {string} label
 *
 * @typedef {object} EvaFlowStackNode
 * @property {string} id
 * @property {"stack"} type
 * @property {{ x: number, y: number }} position
 * @property {string} [name] Slab name under the stack ("SYNCsys").
 * @property {"top" | "bottom"} [namePosition]
 * @property {"md" | "lg"} [size] "lg" is the big main stack: taller cells and a wider column.
 * @property {EvaFlowTag[]} [tags] Boxed address tags in the gutter (A-4, B-4 ...).
 * @property {EvaFlowCell[]} cells
 * @property {{ text: string, sub?: string[] }} [banner] A huge vertical word under the stack with a few lines of tiny text.
 * @property {number} [gutterWidth]
 * @property {number} [cellWidth]
 *
 * @typedef {object} EvaFlowListingSection
 * @property {number} at Line index the section label sits on.
 * @property {string} label
 * @property {string[]} [rows] Short mnemonic rows under the label, one per line.
 *
 * @typedef {object} EvaFlowListingNode
 * @property {string} id
 * @property {"listing"} type
 * @property {{ x: number, y: number }} position
 * @property {string} [title]
 * @property {number} [lines] Number of listing lines. Default 64.
 * @property {number} [seed] Seed for the generated listing. Default 11.
 * @property {number} [width] Width of the box. Default 220.
 * @property {EvaFlowListingSection[]} [sections] Underlined section labels and their rows, to the left of the box.
 * @property {number} [sideWidth] Width of the column to the left of the box. 0 hides it. Default 96.
 * @property {{ id: string, at: number }[]} [ports] Connection points on the box's left edge, at a line index. Ids share the cell namespace.
 * @property {EvaFlowCellState} [state] "breach" pins the whole listing red.
 *
 * @typedef {EvaFlowStackNode | EvaFlowListingNode} EvaFlowNodeSpec
 *
 * @typedef {object} EvaFlowLink
 * @property {string} id
 * @property {string} from "nodeId.cellId"
 * @property {string} to "nodeId.cellId" (or "nodeId.portId" for a listing)
 * @property {"left" | "right"} [fromSide] Which side of the source cell the line leaves from. Default "right".
 * @property {"left" | "right"} [toSide] Which side of the target cell it lands on. Default "left".
 * @property {boolean} [double] Two parallel lines.
 * @property {1 | 2 | 3} [weight] 1 hairline, 2 trace, 3 trunk. Default 1.
 *
 * @typedef {object} EvaFlowGraph
 * @property {EvaFlowNodeSpec[]} nodes
 * @property {EvaFlowLink[]} links
 *
 * @typedef {{ x: number, y: number, zoom: number }} EvaFlowViewport
 * @typedef {{ x: number, y: number, width: number, height: number }} EvaFlowRect
 *
 * @typedef {number | string | { top?: number | string, right?: number | string, bottom?: number | string, left?: number | string, x?: number | string, y?: number | string }} EvaFlowPadding
 *
 * @typedef {object} EvaFlowFitOptions
 * @property {EvaFlowPadding} [padding] Pixels (a number or "12px") or a share of the frame ("5%").
 * @property {{ id: string }[]} [nodes] Frame only these nodes; the rest is cropped.
 * @property {number} [minZoom]
 * @property {number} [maxZoom]
 * @property {number} [duration] Milliseconds to animate the move. Default 0.
 *
 * @typedef {object} EvaFlowIntrusionOptions
 * @property {number} [seed] Seed for the spread. Same seed + graph = same sequence. Default 4.
 * @property {string} [origin] Where it starts: a node id (the whole stack floods first) or a cell id.
 * @property {string[]} [protect] Node ids the spread never enters.
 * @property {number} [interval] Milliseconds between flips inside an infected node. Default 66, two frames at 30 fps.
 * @property {number} [extent] Fraction of reachable cells that fall before it stops. Default 0.9.
 */

// ---------------------------------------------------------------------------
// Geometry (identical in every theme)
// ---------------------------------------------------------------------------

/** Row pitch, gap between cells, gutter width and cell width per stack size. */
export const EVA_FLOW_GEOMETRY = {
  md: { pitch: 16, gap: 3, gutter: 34, cell: 70 },
  lg: { pitch: 19, gap: 3.5, gutter: 36, cell: 82 },
};

/** Height of one listing line, px. */
export const EVA_FLOW_LISTING_LINE = 10;
/** Extra listing lines below the fold; in step with the steps(12) roll in flow.css. */
export const EVA_FLOW_LISTING_ROLL = 12;

/**
 * The resolved measurements of a stack node.
 * @param {EvaFlowStackNode} spec
 * @returns {{ size: "md" | "lg", pitch: number, gap: number, gutter: number, cell: number }}
 */
export function evaFlowStackMetrics(spec) {
  const size = spec.size === "lg" ? "lg" : "md";
  const g = EVA_FLOW_GEOMETRY[size];
  return { size, pitch: g.pitch, gap: g.gap, gutter: spec.gutterWidth ?? g.gutter, cell: spec.cellWidth ?? g.cell };
}

/**
 * Where a link meets a cell or port, from the measured box of its anchor
 * element (in node or graph coordinates; the result is in the same space).
 *
 *   "row"    a stack row: the line lands on the row's left edge, level with the cell's middle
 *   "label"  a cell's label (or its empty stand-in): the line leaves 3 px past its right end
 *   "port"   a listing port: the line meets the box edge beside it
 *
 * @param {"row" | "label" | "port"} kind
 * @param {EvaFlowRect} rect
 * @param {{ pitch?: number, gap?: number, side?: "l" | "r" }} [metrics] for "row": the
 *   stack's pitch and gap; for "port": which side of the port the line is on
 * @returns {{ x: number, y: number }}
 */
export function evaFlowAnchorPoint(kind, rect, metrics = {}) {
  if (kind === "row") {
    const { pitch = rect.height, gap = 0 } = metrics;
    return { x: rect.x, y: rect.y + (pitch - gap) / 2 };
  }
  if (kind === "label") return { x: rect.x + rect.width + 3, y: rect.y + rect.height / 2 };
  const x = metrics.side === "r" ? rect.x + rect.width - 1 : rect.x - 1;
  return { x, y: rect.y + rect.height / 2 };
}

/** Which anchor a link end uses on a stack cell: the row on the left, the label on the right. */
export const evaFlowStackAnchorKind = (side) => (side === "l" ? "row" : "label");

// ---------------------------------------------------------------------------
// Seeded PRNG + the generated listing
// ---------------------------------------------------------------------------

/** mulberry32: small, fast, deterministic. Returns a function giving numbers in [0, 1). */
export function evaFlowRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const OPS = [
  "mov.l", "mov.w", "ldq", "stq", "add", "sub", "cmp/eq", "cmp/hs", "bf", "bt", "jsr", "rts", "lds",
  "sts.l", "shll2", "and", "or", "xor", "tst", "nop", "bra", "mova", "extu.b", "dt", "trapa",
];
const REGS = ["r0", "r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8", "r12", "r14", "r15", "pr", "gbr", "mach"];
const SYMS = [
  "kq_vect", "dmactl", "sync_tab", "rdbuf", "irq_mask", "kst_hdr", "lp_cnt", "vbr_base", "frm_ofs",
  "kio_req", "sem_wait", "blk_tbl", "trc_ptr", "cfg_word", "page_lo",
];

function listingLine(rng) {
  const r = rng();
  const pick = (xs) => xs[Math.floor(rng() * xs.length)];
  if (r < 0.08) return "";
  if (r < 0.16) return `${pick(SYMS)}:`;
  if (r < 0.26) return `  .data.l ${pick(SYMS)}, ${Math.floor(rng() * 0xffff).toString(16).padStart(4, "0")}`;
  if (r < 0.34) return `  ; ${pick(SYMS)} ${pick(["chk", "save", "init", "wait", "flush"])} ${Math.floor(rng() * 99)}`;
  const op = pick(OPS);
  const a = rng() < 0.3 ? `#${Math.floor(rng() * 64)}` : rng() < 0.5 ? `@(${Math.floor(rng() * 32) * 4},${pick(REGS)})` : pick(REGS);
  const b = rng() < 0.15 ? `${pick(SYMS)}` : pick(REGS);
  const tail = rng() < 0.22 ? `   ${pick(SYMS)}` : "";
  return `  ${op.padEnd(7, " ")}${a},${b}${tail}`;
}

/**
 * `count` lines of pseudo-assembly, the same for the same seed.
 * @param {number} seed
 * @param {number} count
 * @returns {string[]}
 */
export function evaFlowListing(seed, count) {
  const rng = evaFlowRng(seed);
  return Array.from({ length: count }, () => listingLine(rng));
}

// ---------------------------------------------------------------------------
// Links and breach state
// ---------------------------------------------------------------------------

/** Split "nodeId.cellId" into its two parts; a bare id names both. */
export function evaFlowSplitRef(ref) {
  const i = ref.indexOf(".");
  return i < 0 ? [ref, ref] : [ref.slice(0, i), ref.slice(i + 1)];
}

/**
 * Resolve the graph's links to node ids, cell ids and sides.
 * @param {EvaFlowGraph} graph
 * @returns {{ id: string, source: string, target: string, cells: [string, string], sourceSide: "l" | "r", targetSide: "l" | "r", double: boolean, weight: 1 | 2 | 3 }[]}
 */
export function evaFlowResolveLinks(graph) {
  return (graph?.links ?? []).map((l) => {
    const [s, sc] = evaFlowSplitRef(l.from);
    const [t, tc] = evaFlowSplitRef(l.to);
    return {
      id: l.id,
      source: s,
      target: t,
      cells: [sc, tc],
      sourceSide: (l.fromSide ?? "right") === "right" ? "r" : "l",
      targetSide: (l.toSide ?? "left") === "left" ? "l" : "r",
      double: !!l.double,
      weight: l.weight ?? 1,
    };
  });
}

/** True when the cell (or port) has fallen: pinned by its own state or listed in `breached`. */
export const evaFlowCellBreached = (cell, breached) => cell.state === "breach" || breached.has(cell.id);

/**
 * How much of a stack has fallen.
 * @param {EvaFlowStackNode} spec
 * @param {ReadonlySet<string>} breached
 * @returns {"none" | "some" | "all"}
 */
export function evaFlowStackHot(spec, breached) {
  const hot = spec.cells.filter((c) => evaFlowCellBreached(c, breached)).length;
  return hot === 0 ? "none" : hot === spec.cells.length ? "all" : "some";
}

/** A listing is red when pinned or when any of its ports has fallen. */
export const evaFlowListingBreached = (spec, breached) =>
  spec.state === "breach" || (spec.ports ?? []).some((p) => breached.has(p.id));

/**
 * Whether a link is drawn red and heavy.
 * @param {"both" | "either" | "source"} mode
 * @param {ReadonlySet<string>} breached
 * @param {string} a source cell id
 * @param {string} b target cell id
 */
export function evaFlowEdgeBreached(mode, breached, a, b) {
  if (mode === "source") return breached.has(a);
  if (mode === "either") return breached.has(a) || breached.has(b);
  return breached.has(a) && breached.has(b);
}

/**
 * The packet on a link: it races from the end that just fell while the other
 * still stands. "fwd" runs source to target, "rev" the other way, null is none.
 * @returns {"fwd" | "rev" | null}
 */
export function evaFlowPacketDir(breached, a, b) {
  const hitA = breached.has(a);
  const hitB = breached.has(b);
  return hitA !== hitB ? (hitA ? "fwd" : "rev") : null;
}

/** True when anything is red: a listed id, or a stack cell pinned to "breach". */
export function evaFlowAnyHot(graph, list) {
  return list.length > 0 || (graph?.nodes ?? []).some((n) => n.type === "stack" && n.cells.some((c) => c.state === "breach"));
}

/** The breached list with `id` flipped. */
export const evaFlowToggle = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

// ---------------------------------------------------------------------------
// Edge paths
// ---------------------------------------------------------------------------

/** Distance of each line of a double link from the centre line, px. */
export const EVA_FLOW_DOUBLE_OFFSET = 3.2;

/** A straight path between two points. */
export const evaFlowStraightPath = (sx, sy, tx, ty) => `M ${sx} ${sy} L ${tx} ${ty}`;

/**
 * The paths of a link: `centre` (the packet runs along it) and `lines`, one
 * straight line or a parallel pair either side of the centre.
 * @returns {{ centre: string, lines: string[] }}
 */
export function evaFlowEdgePaths(sx, sy, tx, ty, double = false) {
  const centre = evaFlowStraightPath(sx, sy, tx, ty);
  if (!double) return { centre, lines: [centre] };
  const dx = tx - sx;
  const dy = ty - sy;
  const len = Math.hypot(dx, dy) || 1;
  const off = EVA_FLOW_DOUBLE_OFFSET;
  const nx = (-dy / len) * off;
  const ny = (dx / len) * off;
  return {
    centre,
    lines: [evaFlowStraightPath(sx + nx, sy + ny, tx + nx, ty + ny), evaFlowStraightPath(sx - nx, sy - ny, tx - nx, ty - ny)],
  };
}

// ---------------------------------------------------------------------------
// Viewport: the graph is drawn at translate(x, y) scale(zoom)
// ---------------------------------------------------------------------------

export const EVA_FLOW_MIN_ZOOM = 0.2;
export const EVA_FLOW_MAX_ZOOM = 4;
/** One press of a zoom control multiplies or divides the zoom by this. */
export const EVA_FLOW_ZOOM_STEP = 1.2;
/** Fit options used when none are given. */
export const EVA_FLOW_DEFAULT_FIT = { padding: 0.06 };

const clamp = (v, min, max) => Math.min(Math.max(v, min), max);

/** Keep a zoom level inside its limits. */
export const evaFlowClampZoom = (zoom, minZoom = EVA_FLOW_MIN_ZOOM, maxZoom = EVA_FLOW_MAX_ZOOM) => clamp(zoom, minZoom, maxZoom);

/** The box around a list of rects, or null when the list is empty. */
export function evaFlowBounds(rects) {
  if (!rects.length) return null;
  let x = Infinity;
  let y = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const r of rects) {
    x = Math.min(x, r.x);
    y = Math.min(y, r.y);
    x2 = Math.max(x2, r.x + r.width);
    y2 = Math.max(y2, r.y + r.height);
  }
  return { x, y, width: x2 - x, height: y2 - y };
}

function parsePadding(padding, extent) {
  if (typeof padding === "number") return Math.floor(padding);
  if (typeof padding === "string") {
    const n = parseFloat(padding);
    if (!Number.isNaN(n)) {
      if (padding.endsWith("px")) return Math.floor(n);
      if (padding.endsWith("%")) return Math.floor(extent * n * 0.01);
    }
  }
  return 0;
}

/**
 * Padding in pixels on each side of a frame. A number or "12px" is pixels
 * (whole pixels: fractions are dropped), "5%" is a share of the frame's width
 * (left, right) or height (top, bottom); an object sets sides one by one.
 * @param {EvaFlowPadding} padding
 * @returns {{ top: number, right: number, bottom: number, left: number, x: number, y: number }}
 */
export function evaFlowPaddings(padding, width, height) {
  if (typeof padding === "string" || typeof padding === "number") {
    const py = parsePadding(padding, height);
    const px = parsePadding(padding, width);
    return { top: py, right: px, bottom: py, left: px, x: px * 2, y: py * 2 };
  }
  if (padding && typeof padding === "object") {
    const top = parsePadding(padding.top ?? padding.y ?? 0, height);
    const bottom = parsePadding(padding.bottom ?? padding.y ?? 0, height);
    const left = parsePadding(padding.left ?? padding.x ?? 0, width);
    const right = parsePadding(padding.right ?? padding.x ?? 0, width);
    return { top, right, bottom, left, x: left + right, y: top + bottom };
  }
  return { top: 0, right: 0, bottom: 0, left: 0, x: 0, y: 0 };
}

/**
 * The viewport that centres `bounds` in a width x height frame at the largest
 * zoom that fits inside the padding and the zoom limits.
 * @param {EvaFlowRect} bounds
 * @param {EvaFlowPadding} [padding]
 * @returns {EvaFlowViewport}
 */
export function evaFlowFitViewport(bounds, width, height, minZoom = EVA_FLOW_MIN_ZOOM, maxZoom = EVA_FLOW_MAX_ZOOM, padding = 0) {
  const p = evaFlowPaddings(padding, width, height);
  const xZoom = (width - p.x) / bounds.width;
  const yZoom = (height - p.y) / bounds.height;
  const zoom = clamp(Math.min(xZoom, yZoom), minZoom, maxZoom);
  const x = width / 2 - (bounds.x + bounds.width / 2) * zoom;
  const y = height / 2 - (bounds.y + bounds.height / 2) * zoom;
  // unequal paddings push the centred box back inside its margins
  const applied = {
    left: Math.floor(bounds.x * zoom + x),
    top: Math.floor(bounds.y * zoom + y),
    right: Math.floor(width - ((bounds.x + bounds.width) * zoom + x)),
    bottom: Math.floor(height - ((bounds.y + bounds.height) * zoom + y)),
  };
  const off = {
    left: Math.min(applied.left - p.left, 0),
    top: Math.min(applied.top - p.top, 0),
    right: Math.min(applied.right - p.right, 0),
    bottom: Math.min(applied.bottom - p.bottom, 0),
  };
  return { x: x - off.left + off.right, y: y - off.top + off.bottom, zoom };
}

/**
 * Zoom to `zoom` keeping the frame point (px, py) over the same graph point.
 * @param {EvaFlowViewport} viewport
 * @param {{ x: number, y: number }} point in frame pixels
 * @returns {EvaFlowViewport}
 */
export function evaFlowZoomAbout(viewport, point, zoom, minZoom = EVA_FLOW_MIN_ZOOM, maxZoom = EVA_FLOW_MAX_ZOOM) {
  const next = clamp(zoom, minZoom, maxZoom);
  const k = next / viewport.zoom;
  return { x: point.x - (point.x - viewport.x) * k, y: point.y - (point.y - viewport.y) * k, zoom: next };
}

/** Move the viewport by (dx, dy) frame pixels. */
export const evaFlowPan = (viewport, dx, dy) => ({ x: viewport.x + dx, y: viewport.y + dy, zoom: viewport.zoom });

/** The viewport that puts graph point (x, y) at the middle of the frame. */
export const evaFlowCenterOn = (x, y, zoom, width, height) => ({ x: width / 2 - x * zoom, y: height / 2 - y * zoom, zoom });

/** Frame pixels to graph coordinates. */
export const evaFlowToGraph = (viewport, point) => ({ x: (point.x - viewport.x) / viewport.zoom, y: (point.y - viewport.y) / viewport.zoom });

/** Graph coordinates to frame pixels. */
export const evaFlowToFrame = (viewport, point) => ({ x: point.x * viewport.zoom + viewport.x, y: point.y * viewport.zoom + viewport.y });

/**
 * The zoom factor of one wheel event (multiply the zoom by it). A trackpad
 * pinch arrives as a ctrl+wheel with small deltas, so on a Mac it counts tenfold.
 * @param {{ deltaY: number, deltaMode?: number, ctrlKey?: boolean }} event
 * @param {boolean} [mac]
 */
export function evaFlowWheelFactor(event, mac = false) {
  const boost = event.ctrlKey && mac ? 10 : 1;
  const delta = -event.deltaY * (event.deltaMode === 1 ? 0.05 : event.deltaMode ? 1 : 0.002) * boost;
  return Math.pow(2, delta);
}

/** True when two viewports differ. */
export const evaFlowViewportChanged = (a, b) => a.x !== b.x || a.y !== b.y || a.zoom !== b.zoom;

/**
 * The fit options for the first view. On a narrow screen (and with phoneFit)
 * a graph of three or more candidate nodes is framed on its leftmost stack, so
 * the type stays readable; the rest is a pan away.
 * @param {EvaFlowGraph} graph
 * @param {EvaFlowFitOptions | null | undefined} fitViewOptions
 * @param {boolean} narrow the screen is 600 px wide or less
 * @param {boolean} phoneFit
 * @returns {EvaFlowFitOptions}
 */
export function evaFlowFitOptions(graph, fitViewOptions, narrow, phoneFit = true) {
  const base = fitViewOptions ?? EVA_FLOW_DEFAULT_FIT;
  if (!narrow || !phoneFit) return base;
  const pool = base.nodes?.length ? new Set(base.nodes.map((n) => n.id)) : null;
  const candidates = (graph?.nodes ?? []).filter((n) => !pool || pool.has(n.id));
  if (candidates.length < 3) return base;
  const byX = [...candidates].sort((a, b) => a.position.x - b.position.x);
  const first = byX.find((n) => n.type === "stack") ?? byX[0];
  return { ...base, padding: 0.1, nodes: [{ id: first.id }] };
}

// ---------------------------------------------------------------------------
// Intrusion: a deterministic, stepped spread
// ---------------------------------------------------------------------------

/**
 * How long a packet takes to cross a link, 150 to 250 ms, fixed per link.
 * The plan and the edge both use it, so a cell flips as its packet lands.
 */
export function evaFlowLinkTravel(from, to) {
  let h = 2166136261;
  for (const ch of `${from}>${to}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return 150 + ((h >>> 0) % 101);
}

/**
 * The plan: an ordered list of flips (several cells may flip on one tick),
 * the wait before each, and each tick's time from the start. A node falls
 * in a cascade outward from wherever it was hit; a fallen cell launches a
 * packet down each of its links, and the cell at the other end falls when
 * the packet lands.
 * @param {EvaFlowGraph} graph
 * @param {EvaFlowIntrusionOptions} [opts]
 * @returns {{ steps: string[][], delays: number[], times: number[] }}
 */
export function planEvaFlowIntrusion(graph, opts = {}) {
  const rng = evaFlowRng(opts.seed ?? 4);
  const interval = opts.interval ?? 66;
  const protect = new Set(opts.protect ?? []);
  const owner = new Map();
  const order = new Map(); // node -> its cells, top to bottom
  for (const n of graph.nodes) {
    if (protect.has(n.id)) continue;
    const ids =
      n.type === "stack" ? n.cells.map((c) => c.id) : [...(n.ports ?? [])].sort((p, q) => p.at - q.at).map((p) => p.id);
    ids.forEach((c) => owner.set(c, n.id));
    order.set(n.id, ids);
  }
  const links = new Map();
  for (const l of graph.links) {
    const a = evaFlowSplitRef(l.from)[1];
    const b = evaFlowSplitRef(l.to)[1];
    const travel = evaFlowLinkTravel(a, b);
    links.set(a, [...(links.get(a) ?? []), { to: b, travel }]);
    links.set(b, [...(links.get(b) ?? []), { to: a, travel }]);
  }
  const all = [...owner.keys()];
  const originNode = opts.origin && !owner.has(opts.origin) ? opts.origin : undefined;
  const start =
    opts.origin && owner.has(opts.origin)
      ? opts.origin
      : (() => {
          const cells = all.filter((c) => owner.get(c) === (originNode ?? owner.get(all[0])));
          return cells[Math.floor(rng() * cells.length)] ?? all[0];
        })();
  const target = Math.max(1, Math.round(all.length * (opts.extent ?? 0.9)));

  // a small event queue: [time, cell]
  const due = new Map();
  const hitAt = new Map();
  const cascading = new Set();
  const queue = [];
  const push = (t, c) => {
    if (!owner.has(c) || hitAt.has(c)) return;
    if ((due.get(c) ?? Infinity) <= t) return;
    due.set(c, t);
    queue.push([t, c]);
  };
  const lead = Math.round(interval * 0.5);
  push(lead, start);
  while (queue.length && hitAt.size < target) {
    queue.sort((p, q) => p[0] - q[0] || (p[1] < q[1] ? -1 : 1));
    const [t, c] = queue.shift();
    if (hitAt.has(c) || due.get(c) !== t) continue;
    hitAt.set(c, t);
    for (const l of links.get(c) ?? []) push(t + l.travel, l.to);
    // the cascade: each tick the node's fallen run grows by two or three cells at each end
    const node = owner.get(c);
    if (!cascading.has(node)) {
      cascading.add(node);
      const ids = order.get(node);
      let tick = t;
      let lo = ids.indexOf(c);
      let hi = lo;
      while (lo > 0 || hi < ids.length - 1) {
        tick += Math.round(interval * (0.85 + rng() * 0.4));
        const nlo = Math.max(0, lo - 2 - (rng() < 0.5 ? 1 : 0));
        const nhi = Math.min(ids.length - 1, hi + 2 + (rng() < 0.5 ? 1 : 0));
        for (let j = nlo; j < lo; j++) push(tick, ids[j]);
        for (let j = hi + 1; j <= nhi; j++) push(tick, ids[j]);
        lo = nlo;
        hi = nhi;
      }
    }
  }
  // group flips that land within the same 16 ms into one tick
  const flips = [...hitAt].sort((p, q) => p[1] - q[1]);
  const steps = [];
  const times = [];
  for (const [c, t] of flips) {
    if (times.length && t - times[times.length - 1] < 16) steps[steps.length - 1].push(c);
    else {
      steps.push([c]);
      times.push(t);
    }
  }
  const delays = times.map((t, i) => t - (i ? times[i - 1] : 0));
  return { steps, delays, times };
}

/** The ids that have fallen once the first `step` ticks of a plan have run. */
export const evaFlowBreachedAt = (plan, step) => plan.steps.slice(0, Math.max(0, step)).flat();

/**
 * The step to move to when the tick `step` fires `elapsed` ms after the start:
 * the next one, skipping any whose time has already passed, so a late timer
 * catches up instead of drifting.
 */
export function evaFlowNextStep(plan, step, elapsed) {
  const total = plan.steps.length;
  let next = Math.min(step + 1, total);
  while (next < total && plan.times[next] <= elapsed) next++;
  return next;
}

// ---------------------------------------------------------------------------
// Sample: the screen from the show, re-labelled
// ---------------------------------------------------------------------------

function column(prefix, labels) {
  return labels.map((label, i) => ({ id: `${prefix}${i}`, label: label || undefined }));
}

/** @type {EvaFlowGraph} */
export const EVA_FLOW_SAMPLE = {
  nodes: [
    {
      id: "main",
      type: "stack",
      size: "lg",
      position: { x: -60, y: -40 },
      tags: [
        { at: 0, label: "A-4" },
        { at: 6, label: "B-4" },
        { at: 15, label: "C-4" },
        { at: 17, label: "D-4" },
        { at: 19, label: "E-4" },
      ],
      cells: column("m", [
        "pushq", "pushq 2", "", "clrw 0", "rdblk", "", "", "", "",
        "fetch 1", "pushq", "mskint", "lpcnt 3", "", "", "",
        "shfl", "trap 2", "", "", "ptr, q", "movq", "kbrk",
      ]),
      banner: { text: "MAIN", sub: ["kmain", "rv 4", "op 1.3", "k4 sys"] },
    },
    {
      id: "dma",
      type: "stack",
      position: { x: 236, y: -34 },
      name: "DMAsys",
      namePosition: "top",
      tags: [
        { at: 0, label: "A-2" },
        { at: 3, label: "B-2" },
        { at: 13, label: "D-2" },
        { at: 15, label: "E-2" },
      ],
      cells: column("d", [
        "ldwrd", "bkslot", "", "rdwr word", "bkslot", "dmaxfr", "hndler", "data", "close", "",
        "", "stbyte", "header", "", "xchg word", "dmapr",
      ]),
    },
    {
      id: "sync",
      type: "stack",
      position: { x: 172, y: 300 },
      name: "SYNCsys",
      gutterWidth: 40,
      cellWidth: 60,
      tags: [
        { at: 0, label: "A-3" },
        { at: 6, label: "B-3" },
        { at: 9, label: "C-3" },
      ],
      cells: column("s", [
        "popq", "popl", "popdq", "", "wrblk", "flags", "wrt-xchg", "ofs write", "wrtfl", "",
        "", "flags", "end of blk", "", "", "pushq", "write", "jcnt_2", "popcs", "",
        "", "jzerr09", "rts", "wrt close", "flags", "close", "",
      ]),
    },
    {
      id: "kr",
      type: "stack",
      position: { x: 448, y: 150 },
      name: "KRsys",
      tags: [
        { at: 0, label: "A-1" },
        { at: 6, label: "B-1" },
        { at: 7, label: "C-1" },
        { at: 10, label: "D-1" },
        { at: 12, label: "E-1" },
      ],
      cells: column("k", [
        "cmpwrd", "", "", "movl ofs", "fetch time", "", "", "", "", "loadq",
        "movxa", "ldxw", "movkey", "movbmp", "int2b", "close 1", "close 2", "movkey", "movb 1",
        "int2b", "close 1", "cmpwrd", "restore", "divq 2",
      ]),
    },
    {
      id: "qprog",
      type: "listing",
      position: { x: 650, y: 40 },
      title: "Q-prog",
      lines: 70,
      seed: 23,
      width: 222,
      sideWidth: 120,
      sections: [
        { at: 0, label: "regbl_0a", rows: ["jzpara_k_c", "rmbal. 'c'", "jzpara_wsp", "", "jzerr_11", "lochl. 1:", "rmbal. 'q'"] },
        { at: 10, label: "intsrv_ii", rows: ["rmbal. 'p'", "jzpara_rs", "lochl", "rmbal. 'f'", "", "", "lochl", "rmbal. 's'"] },
        { at: 20, label: "dmatx_pts", rows: ["lochl", "lochl", "rmbal. 'k'", "jzpara_rs", "lochl", "", "", "jzpara_rs", "rmbal. 't'", "jzpara_1", "'n'", "w_s"] },
        { at: 39, label: "vectr_1", rows: ["rmbal. 'r'", "jzpara_i", "", "jzpara_tag", "", "", "jzerr_01", "callrd_spare", "callget_ntw"] },
      ],
      ports: [
        { id: "q0", at: 9 },
        { id: "q1", at: 10 },
        { id: "q2", at: 37 },
      ],
    },
    {
      id: "trace",
      type: "listing",
      position: { x: 990, y: -60 },
      lines: 96,
      seed: 91,
      width: 250,
      sideWidth: 0,
      state: "breach",
    },
  ],
  links: [
    { id: "main-dma-a", from: "main.m2", to: "dma.d1", weight: 1 },
    { id: "main-dma-b", from: "main.m1", to: "dma.d14", weight: 1 },
    { id: "main-sync", from: "main.m20", to: "sync.s0", weight: 1 },
    { id: "dma-kr", from: "dma.d8", to: "kr.k1", weight: 1 },
    { id: "sync-kr", from: "sync.s2", to: "kr.k10", weight: 1 },
    { id: "kr-q-a", from: "kr.k0", to: "qprog.q0", double: true, weight: 2 },
    { id: "kr-q-b", from: "kr.k4", to: "qprog.q2", weight: 3 },
  ],
};

/** Frames the sample like the camera: MAIN and the trace panel are cropped at the edges. */
export const EVA_FLOW_SAMPLE_FIT = {
  padding: 0.03,
  nodes: [{ id: "dma" }, { id: "sync" }, { id: "kr" }, { id: "qprog" }],
};
