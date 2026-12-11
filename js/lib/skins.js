// Canvas skins. The hex field and waveform canvases draw the same thing in
// every theme; a skin only supplies colours, stroke weights and the label face.
// The `original` entries are the values the canvases shipped with, and the four
// original-family themes (original, red, episode-bw, sound-only) share them.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// Every value can be overridden from a stylesheet with a custom property set
// on (or inherited by) the element. The resolve functions below read them.
//
// <eva-hex-field>, read at mount and on theme change:
//   --hf-spread-bg            spread mode: flat ground
//   --hf-spread-wire          spread mode: the neutral mesh
//   --hf-bg-1/2/3             background gradient, top to bottom
//   --hf-wire-1/2/3/4         wireframe gradient, top to bottom
//   --hf-wire-width           wireframe stroke width (number)
//   --hf-wire-alpha           wireframe opacity (number)
//   --hf-operation-1/2/3      operation cell fills: hot, mid, low
//   --hf-breach-1/2/3         breach and spread cell fills: hot, mid, low
//   --hf-bloom-operation      additive bloom colour as "r, g, b"
//   --hf-bloom-operation-alpha  its peak alpha (number)
//   --hf-bloom-breach         additive bloom colour as "r, g, b"
//   --hf-bloom-breach-alpha   its peak alpha (number)
//   --hf-ruler-width          side ruler stroke width (number)
//   --hf-ruler-alpha          side ruler opacity (number)
//   --hf-grille-x             alpha of the vertical grille lines (number)
//   --hf-grille-y             alpha of the scanlines (number)
//
// <eva-waveform>, re-read about once a second while it animates:
//   --wf-bg                   canvas fill, or "transparent"
//   --wf-grid                 crosshair marks
//   --wf-grid-width           crosshair stroke width (number)
//   --wf-back                 the dim carrier tube
//   --wf-main-1/2/3           the signal tube, front to back
//   --wf-ref-1/2              the reference tube
//   --wf-offset               the offset tube in tolerance
//   --wf-offset-alert         the offset tube out of tolerance
//   --wf-strand               strand width multiplier (number)
//   --wf-rail                 top and bottom rails
//   --wf-rail-height          rail thickness in px (number)
//   --wf-scale                tick marks and numbers
//   --wf-font                 canvas font shorthand; "{wide}" becomes --eva-font-wide

/**
 * @typedef {object} FieldSkin
 * @property {string} spreadBg "spread" mode: flat ground
 * @property {string} spreadWire "spread" mode: the neutral mesh
 * @property {[string, string, string]} bg
 * @property {[string, string, string, string]} wire
 * @property {number} wireWidth
 * @property {number} wireAlpha
 * @property {[string, string, string]} operation hot, mid, low cell fills
 * @property {[string, string, string]} breach hot, mid, low cell fills
 * @property {[string, number]} bloomOperation r, g, b of the additive bloom, and its peak alpha
 * @property {[string, number]} bloomBreach
 * @property {number} rulerWidth
 * @property {number} rulerAlpha
 * @property {[number, number]} grille
 */

/** @type {Record<"original" | "modern" | "mono", FieldSkin>} */
export const FIELD_SKIN = {
  original: {
    spreadBg: "#050506",
    spreadWire: "rgba(132, 138, 150, 0.5)",
    bg: ["#08051a", "#04080b", "#051408"],
    wire: ["#2f3ac2", "#1f6192", "#1e8e62", "#2ac448"],
    wireWidth: 1.05,
    wireAlpha: 0.72,
    operation: ["rgba(244, 102, 42, 0.94)", "rgba(186, 58, 30, 0.72)", "rgba(96, 28, 18, 0.44)"],
    breach: ["rgba(242, 50, 44, 0.95)", "rgba(164, 30, 26, 0.76)", "rgba(76, 17, 17, 0.5)"],
    bloomOperation: ["244, 108, 42", 0.22],
    bloomBreach: ["235, 42, 34", 0.24],
    rulerWidth: 1.5,
    rulerAlpha: 0.92,
    grille: [0.2, 0.1],
  },
  // the field sits on the card (no black well): zinc card behind, the grid in
  // EVA-UI blue, amber live cells cooling to vermilion, vermilion on breach
  modern: {
    spreadBg: "#18181b",
    spreadWire: "rgba(161, 161, 170, 0.32)",
    bg: ["#18181b", "#18181b", "#18181b"],
    wire: ["#5a69c4", "#4b58a8", "#3f4a8f", "#353f7a"],
    wireWidth: 1,
    wireAlpha: 0.55,
    operation: ["rgba(213, 180, 101, 0.96)", "rgba(224, 54, 28, 0.78)", "rgba(126, 31, 16, 0.55)"],
    breach: ["rgba(224, 54, 28, 0.96)", "rgba(150, 38, 19, 0.82)", "rgba(84, 24, 12, 0.7)"],
    bloomOperation: ["213, 180, 101", 0.08],
    bloomBreach: ["224, 54, 28", 0.12],
    rulerWidth: 1,
    rulerAlpha: 0.9,
    grille: [0, 0],
  },
  mono: {
    spreadBg: "#171717",
    spreadWire: "rgba(150, 150, 150, 0.4)",
    bg: ["#171717", "#171717", "#171717"],
    wire: ["#6a6a6a", "#5c5c5c", "#505050", "#464646"],
    wireWidth: 1,
    wireAlpha: 0.7,
    operation: ["rgba(240, 240, 240, 0.96)", "rgba(150, 150, 150, 0.78)", "rgba(78, 78, 78, 0.6)"],
    breach: ["rgba(255, 255, 255, 0.98)", "rgba(170, 170, 170, 0.84)", "rgba(88, 88, 88, 0.7)"],
    bloomOperation: ["255, 255, 255", 0.05],
    bloomBreach: ["255, 255, 255", 0.08],
    rulerWidth: 1,
    rulerAlpha: 0.9,
    grille: [0, 0],
  },
};

/**
 * @typedef {object} HarmonicsSkin
 * @property {string} bg a colour, or "transparent" to let the card behind show through
 * @property {string} cross
 * @property {number} crossWidth
 * @property {string} back the dim tube behind
 * @property {[string, string, string]} main the three bands of the main tube, front to back
 * @property {[string, string]} dummy the two bands of the reference tube
 * @property {[string, string]} trim the offset tube, in and out of tolerance
 * @property {number} strand
 * @property {string} rail
 * @property {number} railHeight
 * @property {string} scale
 * @property {string} font canvas font shorthand; `{wide}` is replaced with the theme's label face
 */

/** @type {Record<"original" | "modern" | "mono", HarmonicsSkin>} */
export const HARMONICS_SKIN = {
  original: {
    bg: "#060405",
    cross: "rgba(244, 232, 220, 0.72)",
    crossWidth: 1.2,
    back: "rgba(175, 22, 16, 0.42)",
    main: ["rgba(72, 124, 255, 0.9)", "rgba(216, 78, 180, 0.9)", "rgba(248, 96, 36, 0.92)"],
    dummy: ["rgba(94, 227, 155, 0.92)", "rgba(50, 232, 216, 0.85)"],
    trim: ["rgba(240, 110, 52, 0.65)", "rgba(227, 28, 24, 0.92)"],
    strand: 1,
    rail: "#f4e8dc",
    railHeight: 3,
    scale: "#f4e8dc",
    font: '700 11px "Barlow Condensed", sans-serif',
  },
  modern: {
    bg: "transparent",
    cross: "rgba(159, 159, 169, 0.5)",
    crossWidth: 1,
    back: "rgba(126, 31, 16, 0.5)",
    main: ["rgba(90, 105, 196, 0.85)", "rgba(232, 68, 31, 0.8)", "rgba(213, 180, 101, 0.9)"],
    dummy: ["rgba(158, 156, 150, 0.85)", "rgba(216, 212, 204, 0.8)"],
    trim: ["rgba(130, 107, 58, 0.8)", "rgba(224, 54, 28, 0.95)"],
    strand: 0.6,
    rail: "#8c2810",
    railHeight: 1,
    scale: "#9f9fa9",
    font: "500 9px {wide}, sans-serif",
  },
  mono: {
    bg: "transparent",
    cross: "rgba(156, 156, 156, 0.5)",
    crossWidth: 1,
    back: "rgba(70, 70, 70, 0.6)",
    main: ["rgba(110, 110, 110, 0.9)", "rgba(170, 170, 170, 0.85)", "rgba(240, 240, 240, 0.92)"],
    dummy: ["rgba(140, 140, 140, 0.85)", "rgba(220, 220, 220, 0.8)"],
    trim: ["rgba(138, 138, 138, 0.8)", "rgba(255, 255, 255, 0.95)"],
    strand: 0.6,
    rail: "#6a6a6a",
    railHeight: 1,
    scale: "#9c9c9c",
    font: "500 9px {wide}, sans-serif",
  },
};

const str = (read, name, fallback) => read(name) || fallback;
const num = (read, name, fallback) => {
  const raw = read(name);
  const n = raw === "" ? NaN : Number(raw);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * A field skin with each value replaced by its `--hf-*` custom property when
 * one is set. `read(name)` returns the trimmed property value, "" when unset
 * (in a component: `(name) => cssVar(el, name)`).
 * @param {FieldSkin} skin
 * @param {(name: string) => string} read
 * @returns {FieldSkin}
 */
export function resolveFieldSkin(skin, read) {
  const list = (prefix, values) => values.map((v, i) => str(read, `${prefix}-${i + 1}`, v));
  return {
    spreadBg: str(read, "--hf-spread-bg", skin.spreadBg),
    spreadWire: str(read, "--hf-spread-wire", skin.spreadWire),
    bg: list("--hf-bg", skin.bg),
    wire: list("--hf-wire", skin.wire),
    wireWidth: num(read, "--hf-wire-width", skin.wireWidth),
    wireAlpha: num(read, "--hf-wire-alpha", skin.wireAlpha),
    operation: list("--hf-operation", skin.operation),
    breach: list("--hf-breach", skin.breach),
    bloomOperation: [
      str(read, "--hf-bloom-operation", skin.bloomOperation[0]),
      num(read, "--hf-bloom-operation-alpha", skin.bloomOperation[1]),
    ],
    bloomBreach: [
      str(read, "--hf-bloom-breach", skin.bloomBreach[0]),
      num(read, "--hf-bloom-breach-alpha", skin.bloomBreach[1]),
    ],
    rulerWidth: num(read, "--hf-ruler-width", skin.rulerWidth),
    rulerAlpha: num(read, "--hf-ruler-alpha", skin.rulerAlpha),
    grille: [num(read, "--hf-grille-x", skin.grille[0]), num(read, "--hf-grille-y", skin.grille[1])],
  };
}

/**
 * The colours and weights the waveform paints with: the theme's skin with each
 * value replaced by its `--wf-*` custom property when one is set.
 * @param {HarmonicsSkin} skin
 * @param {(name: string) => string} read as for resolveFieldSkin
 */
export function resolveHarmonicsSkin(skin, read) {
  const wide = read("--eva-font-wide") || "sans-serif";
  return {
    crossWidth: num(read, "--wf-grid-width", skin.crossWidth),
    strand: num(read, "--wf-strand", skin.strand),
    railHeight: num(read, "--wf-rail-height", skin.railHeight),
    bg: str(read, "--wf-bg", skin.bg),
    cross: str(read, "--wf-grid", skin.cross),
    back: str(read, "--wf-back", skin.back),
    signal: [
      str(read, "--wf-main-1", skin.main[0]),
      str(read, "--wf-main-2", skin.main[1]),
      str(read, "--wf-main-3", skin.main[2]),
    ],
    ref: [str(read, "--wf-ref-1", skin.dummy[0]), str(read, "--wf-ref-2", skin.dummy[1])],
    offset: [str(read, "--wf-offset", skin.trim[0]), str(read, "--wf-offset-alert", skin.trim[1])],
    rail: str(read, "--wf-rail", skin.rail),
    scale: str(read, "--wf-scale", skin.scale),
    font: str(read, "--wf-font", skin.font).replace("{wide}", wide),
  };
}
