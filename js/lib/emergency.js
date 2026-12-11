// Emergency tile geometry and the emergency wall layout. No DOM access.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.

/* ---- the tile: a regular flat-top hexagon -------------------------------- */

/** viewBox: a regular flat-top hexagon 200 wide, sqrt(3) * 100 tall */
export const HEX_W = 200;
export const HEX_H = 100 * Math.sqrt(3);

/** Round to one decimal place. */
export const r1 = (n) => Math.round(n * 10) / 10;

/** The hexagon outline as an SVG `points` string. */
export const HEX_POINTS = [
  [50, 0],
  [150, 0],
  [200, HEX_H / 2],
  [150, HEX_H],
  [50, HEX_H],
  [0, HEX_H / 2],
]
  .map(([x, y]) => `${r1(x)},${r1(y)}`)
  .join(" ");

// ▲ from 10% to 38% of the height, ▼ from 62% to 90%, both 30% of the width
export const HEX_UP = `100,${r1(HEX_H * 0.1)} 130,${r1(HEX_H * 0.38)} 70,${r1(HEX_H * 0.38)}`;
export const HEX_DOWN = `70,${r1(HEX_H * 0.62)} 130,${r1(HEX_H * 0.62)} 100,${r1(HEX_H * 0.9)}`;

/** The `viewBox` of a tile. */
export const HEX_VIEWBOX = `0 0 ${HEX_W} ${r1(HEX_H)}`;

/** Rendered height in px of a tile `size` px wide (sqrt(3)/2 of the width). */
export const hexHeight = (size) => r1((size * HEX_H) / HEX_W);

/**
 * Grain opacity for the `grain` input: true is 0.26, false is none, a number
 * is clamped to 0..1. Attribute strings ("", "true", "false", "0.4") work too.
 */
export function grainAmount(grain) {
  if (grain === true || grain === "" || grain === "true" || grain === null || grain === undefined) return 0.26;
  if (grain === false || grain === "false") return 0;
  const n = Number(grain);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.26;
}

/** 160 px of grey fractal noise, tiled. Shared by every tile. */
export const GRAIN_URL =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><filter id="n" x="0" y="0"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0 0 0 0 1"/><feComponentTransfer><feFuncR type="linear" slope="2.4" intercept="-0.7"/><feFuncG type="linear" slope="2.4" intercept="-0.7"/><feFuncB type="linear" slope="2.4" intercept="-0.7"/></feComponentTransfer></filter><rect width="160" height="160" filter="url(#n)"/></svg>`,
  );

/* ---- the wall: a flat-top honeycomb of tiles, level and straight on -------
   Columns sit one hexagon apart at 30 degrees, so odd columns drop by half a
   row. */

/** gutter between tiles, as a share of the tile width */
export const GAP = 0.05;
/** Default ignition time, ms. */
export const IGNITE_MS = 2800;
/** The dock arrives and the wall starts to pulse this long after it is full, ms. */
export const SETTLE_MS = 240;
/** Ignition lands on a 40 ms grid, the frame rate of the film it copies. */
export const FRAME_MS = 40;

/** A small seeded PRNG: returns a function giving numbers in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tile width for a viewport: about ten columns and six rows on 1600x900. */
export function tileSize(vw) {
  return Math.max(96, Math.min(vw / 8.2, 210));
}

/**
 * Lay the wall out for a viewport.
 *
 * @param {number} vw viewport width, px
 * @param {number} vh viewport height, px
 * @param {number} seed seed for the ignition jitter
 * @param {"scatter" | "right" | "left" | "center"} from how the wall fills
 * @param {number} ignite how long the wall takes to fill, ms
 * @returns {{ size: number, tiles: { key: string, x: number, y: number, delay: number, hi: number, lit: boolean }[] }}
 *   `size` is the tile width; each tile has its top-left corner, its ignition
 *   delay in ms, its lit opacity and whether Modern and Mono fill it.
 */
export function layoutWall(vw, vh, seed, from, ignite) {
  const S = tileSize(vw);
  const H = (S * HEX_H) / HEX_W;
  const pitchY = H + S * GAP;
  const pitchX = (pitchY * Math.sqrt(3)) / 2;
  const cols = Math.ceil(vw / pitchX / 2) + 1;
  const rows = Math.ceil(vh / pitchY / 2) + 1;
  const rand = mulberry32(seed);
  const tiles = [];

  for (let c = -cols; c <= cols; c++) {
    const drop = ((c % 2) + 2) % 2 ? pitchY / 2 : 0;
    for (let r = -rows; r <= rows; r++) {
      const cx = vw / 2 + c * pitchX;
      const cy = vh / 2 + r * pitchY + drop;
      const x = cx - S / 2;
      const y = cy - H / 2;
      if (x + S < 0 || y + H < 0 || x > vw || y > vh) continue;
      tiles.push({
        key: `${c}:${r}`,
        x,
        y,
        delay: 0,
        hi: 0.95 + rand() * 0.05,
        lit: rand() < 0.3,
      });
    }
  }

  // Ignition order, with a little seeded jitter. Delays bunch toward the end:
  // a few plates alone on black, then the wall floods. A sweep lights the
  // tiles nearest its origin first. Scatter: a handful of cluster seeds; a
  // tile's turn comes from its distance to the nearest seed, so clusters grow
  // out of a blank screen
  const seeds = Array.from({ length: 7 }, () => [rand(), rand()]);
  const score = tiles.map((t) => {
    const nx = (t.x + S / 2) / vw;
    const ny = (t.y + H / 2) / vh;
    if (from === "scatter") {
      const d = Math.min(...seeds.map(([sx, sy]) => Math.hypot(nx - sx, (ny - sy) * (vh / vw))));
      return d * 2.4 + rand() * 0.35;
    }
    const along =
      from === "left" ? nx : from === "center" ? Math.hypot(nx - 0.5, (ny - 0.5) * 0.7) * 1.6 : 1 - nx;
    return along + ny * 0.12 + rand() * 0.22;
  });
  const order = tiles.map((_, i) => i).sort((a, b) => score[a] - score[b]);
  const n = order.length;
  order.forEach((ti, rank) => {
    const t = n > 1 ? rank / (n - 1) : 0;
    tiles[ti].delay = Math.round((ignite * Math.pow(t, 0.62)) / FRAME_MS) * FRAME_MS;
  });

  return { size: S, tiles };
}
