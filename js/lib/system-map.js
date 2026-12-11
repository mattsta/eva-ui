// System map: layouts, link geometry, status logic, sample-data builders and
// the failure-cascade schedule. Pure: no DOM access.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// An extendable system diagram after the show's three-computer decision
// screen. Nodes are flat cut-corner slabs, links are thick bars; a failed node
// turns red and every bar that touches it snaps into two stubs with slanted
// ends and a gap between them. The centre node (optional) is the long plate
// the bars run into, and a file block in the corner reads out the plate lines
// or the selected node.
//
// Layouts:
// - "triad": exactly three slabs around the centre plate. Slots go
//   counter-clockwise from the lower right: the first node sits lower right,
//   the second on top, the third lower left. Each slab carries a vertical
//   verdict plate.
// - "clusters": every group is a cluster round its own hub (the node with
//   `hub: true`, else the group's first node); the groups sit round the centre.
// - "ring": every node on one ring round the centre.
// - "auto" (default): triad for three ungrouped nodes, clusters when any node
//   has a group, ring otherwise.

/**
 * @typedef {"ok" | "warn" | "fail" | "offline" | "idle"} SystemMapStatus
 * @typedef {"approve" | "reject" | "pending"} SystemMapVerdict
 * @typedef {"auto" | "triad" | "clusters" | "ring"} SystemMapLayout
 * @typedef {"standby" | "contact" | "critical" | "berserk"} SystemMapAlert
 *
 * @typedef {object} SystemMapNode
 * @property {string} id
 * @property {string} label
 * @property {string} [code] printed after the label: CORTEX·2, API·7F9C
 * @property {string} [kind] free text: "chamber", "node", "pod", "vehicle"; read out on select, exposed as data-kind
 * @property {SystemMapStatus} [status]
 * @property {SystemMapVerdict} [verdict]
 * @property {string} [group]
 * @property {boolean} [hub] the group's hub in the clusters layout (default: the group's first node)
 * @property {string} [value] short live value printed in the slab: "62%", "CPU 41%"
 * @property {string[]} [meta] extra lines for the file block when the node is selected
 *
 * @typedef {object} SystemMapLink
 * @property {string} from
 * @property {string} to
 * @property {SystemMapStatus} [status] "fail" severs the bar; a failed endpoint severs it too. "offline" draws no bar, only a dashed trace.
 * @property {string} [label]
 * @property {1 | 2 | 3} [weight]
 *
 * @typedef {object} SystemMapGroup
 * @property {string} id
 * @property {string} label
 * @property {string} [code]
 *
 * @typedef {object} SystemMapPlate
 * @property {string} [code] CODE : 204
 * @property {string[]} [lines] the file block under the code line
 * @property {string} [title] the large kanji title in the opposite corner, e.g. 決議
 * @property {{ label: string, tone?: SystemMapStatus }} [result] the boxed result beside the title
 *
 * @typedef {object} EvaSystemMapData
 * @property {SystemMapNode[]} nodes
 * @property {SystemMapLink[]} [links]
 * @property {SystemMapGroup[]} [groups]
 * @property {string} [center] id of the node drawn as the centre plate
 * @property {SystemMapPlate} [plate]
 * @property {SystemMapLayout} [layout]
 *
 * @typedef {"tl" | "tr" | "br" | "bl"} Corner
 * @typedef {{ x: number, y: number }} Pt
 * @typedef {{ a: Pt, b: Pt }} Seg
 * @typedef {{ l: number, t: number, r: number, b: number }} Box
 *
 * @typedef {object} Placed
 * @property {SystemMapNode} node
 * @property {SystemMapStatus} status
 * @property {number} x centre
 * @property {number} y centre
 * @property {number} w
 * @property {number} h
 * @property {Corner[]} cuts
 * @property {number} cut
 * @property {boolean} core
 * @property {number} fs
 * @property {"left" | "right"} [verdictSide] triad: which side the vertical verdict plate goes
 *
 * @typedef {object} Frame
 * @property {string} id
 * @property {string} label
 * @property {number} x
 * @property {number} y
 * @property {number} w
 * @property {number} h
 * @property {boolean} right the label sits at the frame's right end, away from the bar that comes in from the centre
 *
 * @typedef {object} Layout
 * @property {"triad" | "clusters" | "ring"} kind
 * @property {{ x: number, y: number, w: number, h: number }} vb
 * @property {Placed[]} placed
 * @property {Frame[]} frames
 * @property {number} bar bar half-width per weight unit
 * @property {{ x: number, y: number, fs: number, max: number, width: number }} file
 * @property {{ x: number, y: number, fs: number }} [title]
 *
 * @typedef {object} Bar
 * @property {string} key
 * @property {SystemMapLink} link
 * @property {"ok" | "warn" | "severed" | "offline"} state
 * @property {number} hw half-width
 * @property {Seg} full centre to centre
 * @property {Seg} vis the part outside both boxes
 * @property {number} phase packet phase offset, in packet steps
 */

/* ---- geometry ------------------------------------------------------------- */

/** Round to one decimal, as every coordinate in the drawing is. */
export const f1 = (n) => Math.round(n * 10) / 10;

/**
 * The outline of a slab as an SVG `points` string.
 * @param {Pick<Placed, "x" | "y" | "w" | "h" | "cuts" | "cut">} p
 */
export function slabPoints(p) {
  const { x, y, w, h, cuts, cut: c } = p;
  const l = x - w / 2;
  const r = x + w / 2;
  const t = y - h / 2;
  const b = y + h / 2;
  const pts = [];
  if (cuts.includes("tl")) pts.push([l, t + c], [l + c, t]);
  else pts.push([l, t]);
  if (cuts.includes("tr")) pts.push([r - c, t], [r, t + c]);
  else pts.push([r, t]);
  if (cuts.includes("br")) pts.push([r, b - c], [r - c, b]);
  else pts.push([r, b]);
  if (cuts.includes("bl")) pts.push([l + c, b], [l, b - c]);
  else pts.push([l, b]);
  return pts.map(([a, d]) => `${f1(a)},${f1(d)}`).join(" ");
}

/**
 * The corners a slab cuts so it faces (dx, dy).
 * @returns {Corner[]}
 */
export function facing(dx, dy) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < 1e-6 && ay < 1e-6) return ["br"];
  if (ay > ax * 2.2) return dy > 0 ? ["bl", "br"] : ["tl", "tr"];
  if (ax > ay * 2.2) return dx > 0 ? ["tr", "br"] : ["tl", "bl"];
  if (dx > 0) return dy > 0 ? ["br"] : ["tr"];
  return dy > 0 ? ["bl"] : ["tl"];
}

/**
 * Where the ray from the centre of a box towards `to` leaves the box.
 * @param {{ x: number, y: number, w: number, h: number }} p
 * @param {Pt} to
 * @returns {Pt}
 */
export function exitPoint(p, to) {
  const dx = to.x - p.x;
  const dy = to.y - p.y;
  const tx = Math.abs(dx) > 1e-6 ? p.w / 2 / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 1e-6 ? p.h / 2 / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty, 1);
  return { x: p.x + dx * t, y: p.y + dy * t };
}

/** @returns {Box} */
const boxOf = (p, pad = 0) => ({
  l: p.x - p.w / 2 - pad,
  t: p.y - p.h / 2 - pad,
  r: p.x + p.w / 2 + pad,
  b: p.y + p.h / 2 + pad,
});
const overlaps = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
const unionBox = (bs) =>
  bs.reduce(
    (u, b) => ({ l: Math.min(u.l, b.l), t: Math.min(u.t, b.t), r: Math.max(u.r, b.r), b: Math.max(u.b, b.b) }),
    { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity },
  );

/* ---- layouts -------------------------------------------------------------- */

/**
 * The layout "auto" resolves to for this data.
 * @param {Pick<EvaSystemMapData, "nodes" | "center" | "layout">} data
 * @returns {"triad" | "clusters" | "ring"}
 */
export function resolveLayout(data) {
  if (data.layout && data.layout !== "auto") return data.layout;
  const outer = data.nodes.filter((n) => n.id !== data.center);
  if (outer.length === 3 && outer.every((n) => !n.group)) return "triad";
  if (outer.some((n) => n.group)) return "clusters";
  return "ring";
}

/**
 * The reference composition: three slabs round the centre plate.
 * @param {EvaSystemMapData} data
 * @param {boolean} compact
 * @returns {Layout}
 */
export function layoutTriad(data, compact) {
  const W = 720;
  const H = compact ? 244 : 400;
  const outer = data.nodes.filter((n) => n.id !== data.center).slice(0, 3);
  const core = data.nodes.find((n) => n.id === data.center);
  const cx = W / 2;
  const coreY = H * (compact ? 0.585 : 0.565);
  const lowY = H * (compact ? 0.775 : 0.76);
  const lowH = H * (compact ? 0.38 : 0.34);
  const topH = H * (compact ? 0.41 : 0.37);
  const topY = H * (compact ? 0.235 : 0.245);
  const slabW = W * 0.28;
  const lowX = W * 0.205;
  const fs = compact ? 20 : 24;
  const slots = [
    { x: W - lowX, y: lowY, w: slabW, h: lowH, cuts: ["tl"], side: "right" },
    { x: cx, y: topY, w: W * 0.33, h: topH, cuts: ["bl", "br"], side: "right" },
    { x: lowX, y: lowY, w: slabW, h: lowH, cuts: ["tr"], side: "left" },
  ];
  /** @type {Placed[]} */
  const placed = outer.map((node, i) => {
    const s = slots[i];
    return {
      node,
      status: node.status ?? "ok",
      x: s.x,
      y: s.y,
      w: s.w,
      h: s.h,
      cuts: s.cuts,
      cut: Math.min(s.w, s.h) * 0.42,
      core: false,
      fs,
      verdictSide: s.side,
    };
  });
  if (core) {
    placed.push({
      node: core,
      status: core.status ?? "ok",
      x: cx,
      y: coreY,
      w: W * 0.17,
      h: compact ? 30 : 38,
      cuts: [],
      cut: 0,
      core: true,
      fs: compact ? 17 : 21,
    });
  }
  return {
    kind: "triad",
    vb: { x: 0, y: 0, w: W, h: H },
    placed,
    frames: [],
    bar: compact ? 3.6 : 4.2,
    file: { x: 14, y: compact ? 20 : 24, fs: compact ? 10.5 : 11.5, max: compact ? 4 : 6, width: W * 0.32 },
    title: { x: W - 14, y: compact ? 36 : 50, fs: compact ? 30 : 42 },
  };
}

/** Slab size and label size for a map of `count` outer nodes. */
export function slabSize(count) {
  if (count <= 12) return { w: 96, h: 40, fs: 13 };
  if (count <= 24) return { w: 84, h: 34, fs: 12 };
  return { w: 74, h: 30, fs: 11 };
}

/**
 * Place `count` members round a hub on an ellipse, on an arc of `span`
 * radians centred on the angle `around`. The ellipse grows until no member
 * touches the hub or another member.
 * @param {Pt & { w: number, h: number }} hub
 * @param {number} count
 * @param {{ w: number, h: number }} size
 * @param {number} around
 * @param {number} span
 * @returns {Pt[]}
 */
export function ring(hub, count, size, around, span) {
  if (count === 0) return [];
  const angles = (r) =>
    Array.from({ length: count }, (_, i) =>
      count === 1 ? around : around - span / 2 + (span * i) / (span >= Math.PI * 1.99 ? count : count - 1),
    ).map((a) => ({ x: hub.x + Math.cos(a) * r * 1.35, y: hub.y + Math.sin(a) * r * 0.78 }));
  const hubBox = boxOf(hub, 10);
  for (let r = Math.max(hub.h, size.h) + 20; r < 900; r += 4) {
    const pts = angles(r);
    const boxes = pts.map((p) => boxOf({ ...p, ...size }, 6));
    let ok = boxes.every((b) => !overlaps(b, hubBox));
    for (let i = 0; ok && i < boxes.length; i++)
      for (let j = i + 1; ok && j < boxes.length; j++) if (overlaps(boxes[i], boxes[j])) ok = false;
    if (ok) return pts;
  }
  return angles(900);
}

/**
 * The clusters layout (groups round their hubs, hubs round the centre) and
 * the ring layout (every node on one ring).
 * @param {EvaSystemMapData} data
 * @param {boolean} compact
 * @param {"clusters" | "ring"} mode
 * @returns {Layout}
 */
export function layoutClusters(data, compact, mode) {
  const core = data.nodes.find((n) => n.id === data.center);
  const outer = data.nodes.filter((n) => n.id !== data.center);
  const size = slabSize(outer.length);
  const hubSize = { w: Math.round(size.w * 1.22), h: Math.round(size.h * 1.22) };
  const coreBox = core ? { x: 0, y: 0, w: Math.max(150, core.label.length * 13 + 40), h: 44 } : null;
  /** @type {Placed[]} */
  const placed = [];
  /** @type {Frame[]} */
  const frames = [];

  const mk = (node, p, s, fs, toward) => ({
    node,
    status: node.status ?? "ok",
    x: p.x,
    y: p.y,
    w: s.w,
    h: s.h,
    cuts: facing(toward.x - p.x, toward.y - p.y),
    cut: Math.min(s.w, s.h) * 0.4,
    core: false,
    fs,
  });

  if (mode === "ring") {
    const centre = { x: 0, y: 0, w: coreBox?.w ?? 20, h: coreBox?.h ?? 20 };
    const pts = ring(centre, outer.length, size, -Math.PI / 2, Math.PI * 2);
    outer.forEach((n, i) => placed.push(mk(n, pts[i], size, size.fs, { x: 0, y: 0 })));
  } else {
    // groups in declared order, then any undeclared, then the ungrouped as one
    const ids = [];
    for (const g of data.groups ?? []) ids.push(g.id);
    for (const n of outer) if (n.group && !ids.includes(n.group)) ids.push(n.group);
    const UNGROUPED = "\u0000";
    if (outer.some((n) => !n.group)) ids.push(UNGROUPED);
    const G = ids.length;
    const start = -Math.PI / 2 + (G % 2 === 0 ? Math.PI / G : 0);

    const built = ids.map((gid, gi) => {
      const members = outer.filter((n) => (gid === UNGROUPED ? !n.group : n.group === gid));
      const hubNode = gid === UNGROUPED ? undefined : (members.find((n) => n.hub) ?? members[0]);
      const rest = members.filter((n) => n !== hubNode);
      const dir = G === 1 && !core ? -Math.PI / 2 : start + (gi * Math.PI * 2) / G;
      const hubP = { x: 0, y: 0, w: hubNode ? hubSize.w : 8, h: hubNode ? hubSize.h : 8 };
      const span = G === 1 && !core ? Math.PI * 2 : Math.min(Math.PI * 1.6, Math.max(0, rest.length - 1) * 0.62);
      const pts = ring(hubP, rest.length, size, dir, span);
      const items = [
        ...(hubNode ? [{ node: hubNode, p: { x: 0, y: 0 }, hub: true }] : []),
        ...rest.map((node, i) => ({ node, p: pts[i], hub: false })),
      ];
      const box = unionBox(items.map((it) => boxOf({ ...it.p, ...(it.hub ? hubSize : size) }, 10)));
      return { id: gid, dir, items, box };
    });

    // push the groups out from the centre until nothing overlaps
    const shifted = (b, d) => {
      const ox = Math.cos(b.dir) * d * 1.45;
      const oy = Math.sin(b.dir) * d;
      return { ox, oy, box: { l: b.box.l + ox, r: b.box.r + ox, t: b.box.t + oy, b: b.box.b + oy } };
    };
    const coreHit = coreBox ? boxOf(coreBox, 26) : null;
    let d = G === 1 && !core ? 0 : 40;
    for (; d < 2000; d += 6) {
      const bs = built.map((b) => shifted(b, d).box);
      const pad = (x) => ({ l: x.l - 14, t: x.t - 22, r: x.r + 14, b: x.b + 14 });
      let ok = !coreHit || bs.every((b) => !overlaps(pad(b), coreHit));
      for (let i = 0; ok && i < bs.length; i++)
        for (let j = i + 1; ok && j < bs.length; j++) if (overlaps(pad(bs[i]), pad(bs[j]))) ok = false;
      if (ok) break;
    }
    for (const b of built) {
      const { ox, oy, box } = shifted(b, d);
      const hubAt = { x: ox, y: oy };
      for (const it of b.items) {
        const p = { x: it.p.x + ox, y: it.p.y + oy };
        placed.push(
          it.hub
            ? mk(it.node, p, hubSize, size.fs + 1, coreBox ? { x: 0, y: 0 } : { x: p.x, y: p.y + 1 })
            : mk(it.node, p, size, size.fs, hubAt),
        );
      }
      const g = data.groups?.find((x) => x.id === b.id);
      if (b.id !== UNGROUPED)
        frames.push({
          id: b.id,
          label: g ? (g.code ? `${g.label} · ${g.code}` : g.label) : b.id.toUpperCase(),
          x: box.l,
          y: box.t,
          w: box.r - box.l,
          h: box.b - box.t,
          right: (box.l + box.r) / 2 > 1,
        });
    }
  }

  if (core && coreBox) {
    placed.push({
      node: core,
      status: core.status ?? "ok",
      ...coreBox,
      cuts: [],
      cut: 0,
      core: true,
      fs: 20,
    });
  }

  // frame the drawing; a header band above it holds the file block and title
  // (an empty map frames a point, so the viewBox stays finite)
  const all = placed.length
    ? unionBox([
        ...placed.map((p) => boxOf(p, 4)),
        ...frames.map((f) => ({ l: f.x, t: f.y - 16, r: f.x + f.w, b: f.y + f.h })),
      ])
    : { l: 0, t: 0, r: 0, b: 0 };
  // the file block: a code line and up to `max` lines under it
  const fileMax = compact ? 3 : 5;
  const header = Math.round(11.5 * 1.45 + fileMax * 11.5 * 1.22 + 18);
  const pad = 18;
  const vb = { x: all.l - pad, y: all.t - pad - header, w: all.r - all.l + pad * 2, h: all.b - all.t + pad * 2 + header };
  if (vb.w < 640) {
    vb.x -= (640 - vb.w) / 2;
    vb.w = 640;
  }
  return {
    kind: mode,
    vb,
    placed,
    frames,
    bar: 2.2,
    file: { x: vb.x + 14, y: vb.y + 22, fs: 11.5, max: fileMax, width: vb.w * 0.5 },
    title: { x: vb.x + vb.w - 14, y: vb.y + (compact ? 44 : 52), fs: compact ? 30 : 38 },
  };
}

/**
 * Lay a map out: resolves "auto" and runs the matching layout.
 * @param {EvaSystemMapData} data
 * @param {boolean} [compact]
 * @returns {Layout}
 */
export function systemMapLayout(data, compact = false) {
  const kind = resolveLayout(data);
  return kind === "triad" ? layoutTriad(data, compact) : layoutClusters(data, compact, kind);
}

/** The outline of a group frame (two cut corners) as a `points` string. */
export function framePoints(f) {
  const c = 10;
  return [
    [f.x, f.y],
    [f.x + f.w - c, f.y],
    [f.x + f.w, f.y + c],
    [f.x + f.w, f.y + f.h],
    [f.x + c, f.y + f.h],
    [f.x, f.y + f.h - c],
  ]
    .map(([x, y]) => `${f1(x)},${f1(y)}`)
    .join(" ");
}

/* ---- sever / packet geometry --------------------------------------------- */

/**
 * A bar as a polygon `points` string; `slantA` / `slantB` cut that end at an angle.
 * @param {Pt} a
 * @param {Pt} b
 * @param {number} hw half-width
 */
export function barPoints(a, b, hw, slantA = 0, slantB = 0) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy * hw;
  const ny = ux * hw;
  const pts = [
    [a.x + nx + ux * slantA, a.y + ny + uy * slantA],
    [b.x + nx - ux * slantB, b.y + ny - uy * slantB],
    [b.x - nx, b.y - ny],
    [a.x - nx, a.y - ny],
  ];
  return pts.map(([x, y]) => `${f1(x)},${f1(y)}`).join(" ");
}

/** The point at `t` (0 to 1) along a segment. */
export const lerp = (s, t) => ({ x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t });

/** 32-bit FNV-1a: stable pseudo-randomness for packet phases and breach blocks. */
export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** @type {Record<SystemMapStatus, string>} */
export const STATUS_WORD = {
  ok: "NOMINAL",
  warn: "DEGRADED",
  fail: "FAILED",
  offline: "OFFLINE",
  idle: "STANDBY",
};
/** @type {Record<SystemMapVerdict, string>} */
export const VERDICT_JP = { approve: "可決", reject: "否決", pending: "審議" };
/** @type {Record<SystemMapVerdict, string>} */
export const VERDICT_EN = { approve: "APPROVE", reject: "REJECT", pending: "PENDING" };

/** A node's printed name: label·code. */
export const nameOf = (n) => (n.code ? `${n.label}·${n.code}` : n.label);

/** Truncate `s` with an ellipsis to what fits `width` at font size `fs` (`k`: mean glyph width in em). */
export const fit = (s, width, fs, k = 0.5) => {
  const max = Math.max(3, Math.floor(width / (fs * k)));
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/* ---- clock ---------------------------------------------------------------- */

/** One step of the show's stepped motion, ms. */
export const SYSTEM_MAP_STEP_MS = 70;
/** Positions a packet takes along a bar; a cycle is this plus four dark steps. */
export const SYSTEM_MAP_PACKET_STEPS = 9;
/** Clock steps a slab flickers for after its status changes. */
export const SYSTEM_MAP_FLICKER_STEPS = 6;

/** The stepped clock value for a time in ms. */
export const systemMapClock = (ms) => Math.floor(ms / SYSTEM_MAP_STEP_MS);

/* ---- bars ----------------------------------------------------------------- */

/**
 * How a link draws, from its own status and the status of its two ends.
 * @param {SystemMapStatus | undefined} linkStatus
 * @param {SystemMapStatus} a
 * @param {SystemMapStatus} b
 * @returns {Bar["state"]}
 */
export function linkState(linkStatus, a, b) {
  if (linkStatus === "fail" || a === "fail" || b === "fail") return "severed";
  if (linkStatus === "offline" || a === "offline" || b === "offline") return "offline";
  return linkStatus === "warn" ? "warn" : "ok";
}

/**
 * Route every link whose two ends are placed.
 * @param {Layout} layout
 * @param {SystemMapLink[]} [links]
 * @returns {Bar[]}
 */
export function systemMapBars(layout, links = []) {
  const byId = new Map(layout.placed.map((p) => [p.node.id, p]));
  const out = [];
  links.forEach((link, i) => {
    const A = byId.get(link.from);
    const B = byId.get(link.to);
    if (!A || !B) return;
    out.push({
      key: `${link.from}>${link.to}#${i}`,
      link,
      state: linkState(link.status, A.status, B.status),
      hw: layout.bar * (link.weight ?? (A.core || B.core ? 3 : 2)),
      full: { a: { x: A.x, y: A.y }, b: { x: B.x, y: B.y } },
      vis: { a: exitPoint(A, B), b: exitPoint(B, A) },
      phase: hash(`${link.from}>${link.to}`) % (SYSTEM_MAP_PACKET_STEPS + 4),
    });
  });
  return out;
}

/**
 * The two stubs of a severed bar, as `points` strings. The gap sits in the
 * middle of the visible run and the far stub drops off its line a little:
 * snapped, not just recoloured.
 * @param {Bar} bar
 * @param {Layout["kind"]} kind
 * @returns {[string, string]}
 */
export function severedPoints(bar, kind) {
  const len = Math.hypot(bar.vis.b.x - bar.vis.a.x, bar.vis.b.y - bar.vis.a.y);
  const gap = Math.min(Math.max(18, len * (kind === "triad" ? 0.46 : 0.3)), Math.max(6, len - 10)) / Math.max(len, 1);
  const g0 = lerp(bar.vis, 0.5 - gap / 2);
  const g1 = lerp(bar.vis, 0.5 + gap / 2);
  const dx = bar.vis.b.x - bar.vis.a.x;
  const dy = bar.vis.b.y - bar.vis.a.y;
  const off = Math.min(3, bar.hw * 0.5) / Math.max(len, 1);
  const shift = { x: -dy * off, y: dx * off };
  const s = bar.hw * 1.4;
  return [
    barPoints(bar.full.a, g0, bar.hw, 0, s),
    barPoints(
      { x: g1.x + shift.x, y: g1.y + shift.y },
      { x: bar.full.b.x + shift.x, y: bar.full.b.y + shift.y },
      bar.hw,
      s,
      0,
    ),
  ];
}

/**
 * The packet on a live bar at a clock step: a square stepping from → to, or
 * null while the bar is dark. Amber bars skip every other cycle.
 * @param {Bar} bar
 * @param {number} clock
 * @returns {{ x: number, y: number, size: number } | null} top-left corner and side
 */
export function packetAt(bar, clock) {
  if (bar.state !== "ok" && bar.state !== "warn") return null;
  const cycle = SYSTEM_MAP_PACKET_STEPS + 4;
  const step = Math.floor(clock / 2) + bar.phase;
  const pos = step % cycle;
  if (pos >= SYSTEM_MAP_PACKET_STEPS) return null;
  if (bar.state === "warn" && Math.floor(step / cycle) % 2 === 1) return null;
  const p = lerp(bar.vis, (pos + 1) / (SYSTEM_MAP_PACKET_STEPS + 1));
  const s = bar.hw * 1.1;
  return { x: p.x - s / 2, y: p.y - s / 2, size: s };
}

/**
 * The label chip in the middle of a bar.
 * @param {Bar} bar
 * @returns {{ x: number, y: number, w: number, h: number, tx: number, ty: number, fs: number } | null}
 */
export function linkLabelBox(bar) {
  if (!bar.link.label) return null;
  const m = lerp(bar.vis, 0.5);
  const fs = 9;
  const w = bar.link.label.length * fs * 0.62 + 8;
  return { x: m.x - w / 2, y: m.y - 7, w, h: 14, tx: m.x, ty: m.y + 3.2, fs };
}

/* ---- slabs ---------------------------------------------------------------- */

/**
 * Where a slab's label and value sit.
 * @param {Placed} p
 * @param {Layout["kind"]} kind
 * @returns {{ big: boolean, hasValue: boolean, labelY: number, valueY: number, valueFs: number }}
 */
export function slabText(p, kind) {
  const big = kind === "triad";
  const hasValue = !!p.node.value && p.h >= p.fs * 2.3;
  const ly = hasValue ? p.y - p.fs * 0.12 : p.y + p.fs * 0.36;
  const vfs = big ? 12 : Math.max(8.5, p.fs * 0.74);
  // the label sits off any cut corner so it reads centred in the solid part
  const lift = big && p.cuts.length === 1 ? (p.cuts[0].startsWith("t") ? p.h * 0.1 : -p.h * 0.1) : 0;
  return { big, hasValue, labelY: ly + lift, valueY: ly + lift + vfs * 1.35, valueFs: vfs };
}

/**
 * The dark blocks scattered over a failed triad slab, in the bands above and
 * below the label, never across it.
 * @param {Placed} p
 * @returns {{ x: number, y: number, w: number, h: number }[]}
 */
export function breachBlocks(p) {
  return Array.from({ length: 9 }, (_, i) => {
    const h = hash(`${p.node.id}/${i}`);
    const bw = 9 + (h % 4) * 6;
    return {
      x: p.x - p.w / 2 + (((h >>> 3) % 1000) / 1000) * (p.w - bw),
      y:
        i % 2 === 0
          ? p.y - p.h / 2 + 6 + (((h >>> 13) % 1000) / 1000) * (p.h * 0.22)
          : p.y + p.h * 0.24 + (((h >>> 13) % 1000) / 1000) * (p.h * 0.2),
      w: bw,
      h: 7,
    };
  });
}

/**
 * The vertical verdict plate beside a triad slab: a box and two stacked glyphs.
 * @param {Placed} p
 * @param {SystemMapVerdict} verdict
 * @param {boolean} compact
 */
export function verdictPlate(p, verdict, compact) {
  const w = compact ? 26 : 30;
  const h = compact ? 50 : 66;
  const gap = 8;
  const x = p.verdictSide === "right" ? p.x + p.w / 2 + gap : p.x - p.w / 2 - gap - w;
  const y = p.y - p.h / 2;
  const fs = compact ? 16 : 20;
  const [a, b] = Array.from(VERDICT_JP[verdict]);
  return {
    x,
    y,
    w,
    h,
    fs,
    glyphs: [
      { text: a, x: x + w / 2, y: y + h * 0.42 },
      { text: b, x: x + w / 2, y: y + h * 0.42 + fs * 1.08 },
    ],
  };
}

/**
 * The boxed result under the title; `x` is its right edge.
 * @param {number} x
 * @param {number} y
 * @param {string} label
 * @param {number} fs
 */
export function resultChip(x, y, label, fs) {
  const w = Math.max(56, label.length * fs * 0.78 + 16);
  const h = fs * 1.9;
  return { x: x - w, y, w, h, tx: x - w / 2, ty: y + h * 0.68, fs };
}

/**
 * The accessible name of a slab: name, status, verdict, value.
 * @param {SystemMapNode} n
 * @param {SystemMapStatus} [status]
 */
export function nodeAriaLabel(n, status = n.status ?? "ok") {
  return `${nameOf(n)}, ${STATUS_WORD[status].toLowerCase()}${n.verdict ? `, ${VERDICT_EN[n.verdict].toLowerCase()}` : ""}${n.value ? `, ${n.value}` : ""}`;
}

/**
 * The fill a slab shows at a clock step: for a few steps after a status
 * change it alternates between the old and the new one.
 * @param {SystemMapStatus} status
 * @param {{ from: SystemMapStatus, at: number } | undefined} flicker
 * @param {number} clock
 * @param {boolean} live
 * @returns {SystemMapStatus}
 */
export function shownStatus(status, flicker, clock, live) {
  if (!live || !flicker) return status;
  const age = clock - flicker.at;
  return age >= 0 && age < SYSTEM_MAP_FLICKER_STEPS && age % 2 === 0 ? flicker.from : status;
}

/**
 * Compare node statuses with the previous ones and note which changed.
 * @param {SystemMapNode[]} nodes
 * @param {Record<string, SystemMapStatus>} prev statuses by id from the last call
 * @param {number} clock
 * @returns {{ status: Record<string, SystemMapStatus>, changed: Record<string, { from: SystemMapStatus, at: number }> }}
 */
export function statusChanges(nodes, prev, clock) {
  const status = {};
  const changed = {};
  for (const n of nodes) {
    const s = n.status ?? "ok";
    status[n.id] = s;
    const was = prev[n.id];
    if (was && was !== s) changed[n.id] = { from: was, at: clock };
  }
  return { status, changed };
}

/* ---- file block ----------------------------------------------------------- */

/**
 * The lines of the corner file block: the selected node's readout, or the
 * plate's code and lines.
 * @param {SystemMapNode | undefined} selected
 * @param {SystemMapPlate | undefined} plate
 * @returns {{ k: string, text: string, strong?: boolean }[]}
 */
export function fileLines(selected, plate) {
  const out = [];
  if (selected) {
    out.push({ k: "n", text: `NODE : ${nameOf(selected)}`, strong: true });
    if (selected.kind) out.push({ k: "k", text: `KIND : ${selected.kind.toUpperCase()}` });
    out.push({ k: "s", text: `STATUS : ${STATUS_WORD[selected.status ?? "ok"]}` });
    if (selected.verdict) out.push({ k: "v", text: `VERDICT : ${VERDICT_EN[selected.verdict]}` });
    if (selected.value) out.push({ k: "val", text: `VALUE : ${selected.value}` });
    (selected.meta ?? []).forEach((m, i) => out.push({ k: `m${i}`, text: m }));
  } else {
    if (plate?.code) out.push({ k: "c", text: `CODE : ${plate.code}`, strong: true });
    (plate?.lines ?? []).forEach((m, i) => out.push({ k: `l${i}`, text: m }));
  }
  return out;
}

/**
 * The file block laid out: at most `max + 1` lines, the first one larger.
 * @param {Layout["file"]} file
 * @param {{ k: string, text: string, strong?: boolean }[]} lines
 * @returns {{ x: number, y: number, fs: number, text: string, strong: boolean }[]}
 */
export function fileBlock(file, lines) {
  return lines.slice(0, file.max + 1).map((l, i) => {
    const fs = i === 0 ? file.fs * 1.45 : file.fs;
    return {
      x: file.x,
      y: file.y + (i === 0 ? 0 : file.fs * 0.5 + i * file.fs * 1.22),
      fs,
      text: fit(l.text, file.width, fs, 0.55),
      strong: !!l.strong,
    };
  });
}

/** The default accessible name of a map. */
export function systemMapAriaLabel(data) {
  return data.plate?.title ? `System map ${data.plate.title}` : `System map, ${data.nodes.length} nodes`;
}

/* ---- helpers -------------------------------------------------------------- */

/**
 * Fail nodes: each turns "fail" (a verdict turns "reject"), and when it is a
 * group's hub the rest of that group goes "offline". Links that touch a
 * failed node sever on their own.
 * @param {EvaSystemMapData} data
 * @param {readonly string[]} ids
 * @returns {EvaSystemMapData}
 */
export function systemMapFail(data, ids) {
  if (!ids.length) return data;
  const failed = new Set(ids);
  const hubOf = new Map();
  for (const n of data.nodes) {
    if (!n.group) continue;
    const members = data.nodes.filter((m) => m.group === n.group);
    const hub = members.find((m) => m.hub) ?? members[0];
    hubOf.set(n.id, hub.id);
  }
  const darkGroups = new Set(
    data.nodes.filter((n) => failed.has(n.id) && n.group && hubOf.get(n.id) === n.id).map((n) => n.group),
  );
  return {
    ...data,
    nodes: data.nodes.map((n) => {
      if (failed.has(n.id)) return { ...n, status: "fail", verdict: n.verdict ? "reject" : undefined };
      if (n.group && darkGroups.has(n.group)) return { ...n, status: "offline" };
      return n;
    }),
  };
}

/** @type {Record<SystemMapAlert, [number, number, number]>} */
const TRIAD_LOAD = {
  standby: [22, 18, 26],
  contact: [48, 41, 57],
  critical: [71, 88, 79],
  berserk: [94, 97, 0],
};

/**
 * The three-chamber decision screen for an alert level. Berserk: the third
 * chamber fails and rejects. `failed` fails more chambers by id
 * ("thalamus", "cortex", "medulla"); the result plate counts the votes.
 * @param {SystemMapAlert} [alert]
 * @param {readonly string[]} [failed]
 * @returns {EvaSystemMapData}
 */
export function systemMapTriad(alert = "standby", failed = []) {
  const load = TRIAD_LOAD[alert];
  const rejectThird = alert === "berserk";
  /** @type {SystemMapNode[]} */
  const base = [
    {
      id: "thalamus",
      label: "THALAMUS",
      code: "1",
      kind: "chamber",
      status: "ok",
      verdict: "approve",
      value: `LOAD ${load[0]}%`,
      meta: ["ROLE : SENSORY RELAY", "CYCLE : 4.1 MS"],
    },
    {
      id: "cortex",
      label: "CORTEX",
      code: "2",
      kind: "chamber",
      status: alert === "critical" ? "warn" : "ok",
      verdict: "approve",
      value: `LOAD ${load[1]}%`,
      meta: ["ROLE : REASONING", "CYCLE : 3.8 MS"],
    },
    {
      id: "medulla",
      label: "MEDULLA",
      code: "3",
      kind: "chamber",
      status: rejectThird ? "fail" : "ok",
      verdict: rejectThird ? "reject" : "approve",
      value: rejectThird ? "NO CARRIER" : `LOAD ${load[2]}%`,
      meta: ["ROLE : AUTONOMIC", "CYCLE : 4.4 MS"],
    },
  ];
  const chambers = systemMapFail({ nodes: base }, failed).nodes.map((c) =>
    failed.includes(c.id) ? { ...c, value: "NO CARRIER" } : c,
  );
  const approvals = chambers.filter((c) => c.verdict === "approve").length;
  return {
    layout: "triad",
    center: "triad",
    nodes: [
      ...chambers,
      { id: "triad", label: "TRIAD", kind: "core", meta: ["ARBITER : 2 OF 3", "UNIT : KESTREL-04"] },
    ],
    links: chambers.map((c) => ({ from: c.id, to: "triad", weight: 3 })),
    plate: {
      code: "204",
      lines: ["FILE : TRIAD_SYS", "EXTENSION : 4004", `EX_MODE : ${alert === "berserk" ? "ON" : "OFF"}`, "PRIORITY : AAA"],
      title: "決議",
      result:
        approvals === 3 ? { label: "可決 3/3", tone: "ok" } : { label: `否決 ${3 - approvals}/3`, tone: "fail" },
    },
  };
}

/**
 * A Kubernetes cluster: the control plane in the centre, four worker nodes as
 * the group hubs, their pods round them. `failed` defaults to one worker
 * down: its bars sever and its pods go offline.
 * @param {readonly string[]} [failed]
 * @returns {EvaSystemMapData}
 */
export function systemMapKubernetes(failed = ["node-c"]) {
  /** @type {Record<string, [string, string, SystemMapStatus?, string?][]>} */
  const pods = {
    "node-a": [
      ["api", "7F9C", "ok", "CPU 41%"],
      ["api", "2B1D", "ok", "CPU 38%"],
      ["web", "C4E0", "ok", "CPU 12%"],
      ["auth", "91AA", "ok", "CPU 9%"],
      ["dns", "0D3E", "ok", "CPU 3%"],
    ],
    "node-b": [
      ["api", "5E72", "ok", "CPU 44%"],
      ["worker", "A13F", "warn", "RESTART 6"],
      ["worker", "D920", "ok", "CPU 61%"],
      ["queue", "88B1", "ok", "LAG 40MS"],
    ],
    "node-c": [
      ["pg", "0", "ok", "PRIMARY"],
      ["cache", "4C2A", "ok", "HIT 97%"],
      ["web", "1F7B", "ok", "CPU 15%"],
      ["ingest", "E05C", "ok", "120/S"],
    ],
    "node-d": [
      ["pg", "1", "ok", "REPLICA"],
      ["cache", "B7D3", "ok", "HIT 95%"],
      ["metrics", "3A90", "ok", "CPU 22%"],
      ["batch", "6612", "idle", "PENDING"],
    ],
  };
  const workers = Object.keys(pods);
  /** @type {SystemMapNode[]} */
  const nodes = [
    {
      id: "cp",
      label: "CONTROL PLANE",
      kind: "control-plane",
      meta: ["API : 1.31", "ETCD : 3 MEMBERS", "REGION : K4-WEST"],
    },
  ];
  /** @type {SystemMapLink[]} */
  const links = [];
  workers.forEach((w, wi) => {
    nodes.push({
      id: w,
      label: w.toUpperCase(),
      kind: "node",
      group: w,
      hub: true,
      value: `${pods[w].length} PODS`,
      meta: [`ZONE : K4-${String.fromCharCode(97 + wi).toUpperCase()}`, "KUBELET : 1.31", "CPU : 8 CORES"],
    });
    links.push({ from: "cp", to: w, weight: 3 });
    pods[w].forEach(([app, code, status, value]) => {
      const id = `${w}/${app}-${code}`;
      nodes.push({
        id,
        label: app.toUpperCase(),
        code,
        kind: "pod",
        group: w,
        status: status ?? "ok",
        value,
        meta: [`NAMESPACE : ${app === "dns" ? "KUBE-SYSTEM" : "PROD"}`, `NODE : ${w.toUpperCase()}`],
      });
      links.push({ from: w, to: id, weight: 1 });
    });
  });
  links.push({ from: "node-c/pg-0", to: "node-d/pg-1", weight: 1, label: "REPL" });
  return systemMapFail(
    {
      layout: "clusters",
      center: "cp",
      nodes,
      links,
      groups: workers.map((w, i) => ({ id: w, label: w.toUpperCase(), code: `ZONE ${String.fromCharCode(65 + i)}` })),
      plate: {
        code: "K8S-31",
        lines: ["CLUSTER : KESTREL-PROD", "NODES : 4 · PODS : 17", "SCHED : SPREAD"],
        title: "系統図",
      },
    },
    failed,
  );
}

/**
 * A vehicle fleet: a ground hub in the centre, one relay per region, vehicles
 * round their relay. Connectivity reads from the links: degraded links are
 * amber, lost ones drop to a dashed trace. `failed` defaults to none. With
 * `size`, a generated all-healthy fleet instead: `regions` 2 to 8 (default 6)
 * sharing `units` vehicles (default 40).
 * @param {readonly string[]} [failed]
 * @param {{ regions?: number, units?: number }} [size]
 * @returns {EvaSystemMapData}
 */
export function systemMapFleet(failed = [], size) {
  /** @type {[string, string, [string, SystemMapStatus, string, SystemMapStatus?][]][]} */
  const regions = size
    ? fleetRegions(size.regions ?? 6, size.units ?? 40)
    : [
        ["north", "NORTH", [
          ["K4-11", "ok", "92 KM/H"],
          ["K4-12", "ok", "88 KM/H"],
          ["K4-13", "warn", "LOW FUEL"],
          ["K4-14", "ok", "PARKED"],
          ["K4-15", "ok", "64 KM/H", "warn"],
        ]],
        ["east", "EAST", [
          ["K4-21", "ok", "71 KM/H"],
          ["K4-22", "ok", "PARKED"],
          ["K4-23", "offline", "NO SIGNAL", "offline"],
          ["K4-24", "ok", "58 KM/H"],
          ["K4-25", "ok", "80 KM/H"],
          ["K4-26", "ok", "44 KM/H"],
        ]],
        ["south", "SOUTH", [
          ["K4-31", "ok", "77 KM/H"],
          ["K4-32", "ok", "93 KM/H"],
          ["K4-33", "ok", "PARKED"],
          ["K4-34", "idle", "DOCKED"],
        ]],
        ["west", "WEST", [
          ["K4-41", "ok", "66 KM/H"],
          ["K4-42", "ok", "70 KM/H", "warn"],
          ["K4-43", "ok", "52 KM/H"],
          ["K4-44", "ok", "PARKED"],
          ["K4-45", "ok", "81 KM/H"],
        ]],
      ];
  /** @type {SystemMapNode[]} */
  const nodes = [{ id: "hub", label: "GROUND HUB", kind: "hub", meta: ["SITE : K4 DEPOT", "UPLINK : 2 × 10 GBIT"] }];
  /** @type {SystemMapLink[]} */
  const links = [];
  regions.forEach(([rid, name, vehicles], ri) => {
    const relay = `relay-${rid}`;
    nodes.push({
      id: relay,
      label: `RELAY ${name.slice(0, 1)}`,
      code: String(ri + 1),
      kind: "relay",
      group: rid,
      hub: true,
      value: `${vehicles.length} UNITS`,
      meta: [`REGION : ${name}`, "BACKHAUL : FIBRE"],
    });
    links.push({ from: "hub", to: relay, weight: 3, label: ri === 1 ? "38 MS" : undefined });
    vehicles.forEach(([vid, status, value, link]) => {
      nodes.push({
        id: vid,
        label: vid,
        kind: "vehicle",
        group: rid,
        status,
        value,
        meta: [`REGION : ${name}`, `LINK : ${link === "warn" ? "DEGRADED" : link === "offline" ? "LOST" : "LTE"}`],
      });
      links.push({ from: relay, to: vid, weight: 1, status: link });
    });
  });
  return systemMapFail(
    {
      layout: "clusters",
      center: "hub",
      nodes,
      links,
      groups: regions.map(([rid, name], i) => ({ id: rid, label: name, code: `R${i + 1}` })),
      plate: {
        code: `FLT-${nodes.length - 1 - regions.length}`,
        lines: [
          "FLEET : KESTREL GROUND",
          `UNITS : ${nodes.length - 1 - regions.length} · RELAYS : ${regions.length}`,
          "POLL : 1 S",
        ],
        title: "通信網",
      },
    },
    failed,
  );
}

const FLEET_REGIONS = ["NORTH", "EAST", "SOUTH", "WEST", "HARBOR", "RIDGE", "MESA", "TUNDRA"];
const FLEET_VALUES = ["92 KM/H", "88 KM/H", "PARKED", "71 KM/H", "64 KM/H", "58 KM/H", "80 KM/H", "44 KM/H", "77 KM/H"];

/** A generated fleet: `regions` relays (2 to 8) sharing `units` vehicles, all healthy. */
function fleetRegions(regions, units) {
  const n = Math.max(2, Math.min(FLEET_REGIONS.length, Math.round(regions)));
  const total = Math.max(n, Math.round(units));
  return FLEET_REGIONS.slice(0, n).map((name, ri) => {
    const count = Math.floor(total / n) + (ri < total % n ? 1 : 0);
    return [
      name.toLowerCase(),
      name,
      Array.from({ length: count }, (_, j) => [
        `K4-${ri + 1}${String(j + 1).padStart(2, "0")}`,
        "ok",
        FLEET_VALUES[(ri * 5 + j * 3) % FLEET_VALUES.length],
      ]),
    ];
  });
}

/* ---- cascade -------------------------------------------------------------- */

/**
 * @typedef {object} SystemMapCascadeOptions
 * @property {string} [origin] the node it starts at (default: the first node with kind "relay", else the first node)
 * @property {number} [duration] ms from start until the last node is red (default 2500)
 * @property {number} [stage] ms each node spends amber before it goes red (default 300)
 */

/** Default cascade duration, ms. */
export const SYSTEM_MAP_CASCADE_DURATION = 2500;
/** Default time a node spends amber, ms. */
export const SYSTEM_MAP_CASCADE_STAGE = 300;

/**
 * The node a cascade starts at.
 * @param {EvaSystemMapData} data
 * @param {SystemMapCascadeOptions} [opts]
 * @returns {string | undefined}
 */
export function systemMapCascadeOrigin(data, opts = {}) {
  return opts.origin ?? (data.nodes.find((n) => n.kind === "relay") ?? data.nodes[0])?.id;
}

/**
 * When the failure wave reaches each node, in ms from the start. Hops are
 * weighted (a backbone hop is slower than a hop out to a vehicle) and
 * siblings are staggered, then the whole schedule is scaled so the last node
 * goes amber at `duration - stage`. Nodes the origin cannot reach are absent.
 * @param {EvaSystemMapData} data
 * @param {SystemMapCascadeOptions} [opts]
 * @returns {Map<string, number>}
 */
export function systemMapCascadeArrivals(data, opts = {}) {
  const { duration = SYSTEM_MAP_CASCADE_DURATION, stage = SYSTEM_MAP_CASCADE_STAGE } = opts;
  const origin = systemMapCascadeOrigin(data, opts);
  const nbr = new Map();
  const add = (a, b, w) => nbr.set(a, [...(nbr.get(a) ?? []), { to: b, w }]);
  (data.links ?? []).forEach((l) => {
    const w = (l.weight ?? 2) >= 3 ? 3 : 1;
    add(l.from, l.to, w);
    add(l.to, l.from, w);
  });
  const at = new Map();
  if (!origin) return at;
  at.set(origin, 0);
  const queue = [origin];
  while (queue.length) {
    queue.sort((a, b) => at.get(a) - at.get(b));
    const id = queue.shift();
    const t = at.get(id);
    (nbr.get(id) ?? []).forEach((e, j) => {
      const next = t + (e.w === 3 ? 4 : 1.2) + j * 0.55;
      if (next < (at.get(e.to) ?? Infinity)) {
        at.set(e.to, next);
        queue.push(e.to);
      }
    });
  }
  const last = Math.max(1, ...at.values());
  const k = Math.max(0, duration - stage) / last;
  return new Map([...at].map(([id, t]) => [id, t * k]));
}

/**
 * Elapsed cascade time for `ms` since the start: stepped like the rest of the
 * map, and clamped to `duration`.
 */
export function systemMapCascadeElapsed(ms, duration = SYSTEM_MAP_CASCADE_DURATION) {
  return Math.min(duration, Math.floor(ms / SYSTEM_MAP_STEP_MS) * SYSTEM_MAP_STEP_MS);
}

/**
 * The map `elapsed` ms into a cascade: each node goes amber as the wave
 * reaches it, then red `stage` ms later (a verdict turns "reject"). `null`
 * elapsed is the untouched map.
 * @param {EvaSystemMapData} data
 * @param {Map<string, number>} arrive from systemMapCascadeArrivals
 * @param {number | null} elapsed
 * @param {number} [stage]
 * @returns {EvaSystemMapData}
 */
export function systemMapCascadeAt(data, arrive, elapsed, stage = SYSTEM_MAP_CASCADE_STAGE) {
  if (elapsed === null || elapsed === undefined) return data;
  return {
    ...data,
    nodes: data.nodes.map((n) => {
      const a = arrive.get(n.id);
      if (a === undefined || elapsed < a) return n;
      if (elapsed < a + stage) return { ...n, status: "warn" };
      return { ...n, status: "fail", verdict: n.verdict ? "reject" : undefined };
    }),
  };
}
