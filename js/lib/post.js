// Pure parts of the post-processing layer: the per-theme look, the geometry of
// the canvases and the bloom pyramid, and the uniform blocks of the five
// shaders. No DOM or GPU access, so all of it runs in Node.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.

/** Themes the post layer is drawn for. It is never drawn for the original family. */
export const POST_MODES = ["modern", "mono"];

/** True when `theme` is one the post layer draws for. */
export const isPostMode = (theme) => POST_MODES.includes(theme);

/**
 * Look per theme. Grain and vignette are the same; what glows differs.
 * `knee` is the smoothstep range of the bright pass, `chroma` the weight left
 * to unsaturated pixels, `gain` the bloom gain and `fringe` the colour fringe.
 */
export const LOOK = {
  // amber, vermilion and blue marks glow; grey scale text inside canvases barely does
  modern: { knee: [0.12, 0.6], chroma: 0.15, gain: 1.35, fringe: 0.012 },
  // only near-white marks glow, in grey
  mono: { knee: [0.38, 0.9], chroma: 1, gain: 1.1, fringe: 0 },
};
export const GRAIN = 0.04;
export const VIGNETTE = 0.24;
export const FPS = 30;
/** Levels in the bloom pyramid, the half-res bright pass included. */
export const LEVELS = 5;
/** Weights of pyramid levels 0 to 3 in the combine pass, and of the widest level. */
export const COMBINE_WEIGHTS = [0.55, 0.7, 0.4, 0.16];
export const COMBINE_WIDE = 0.05;
/** Scale of the 2D raster of bloom sources against CSS pixels. */
export const RASTER_SCALE = 0.5;

/**
 * Opt-in bloom sources. Anything marked `data-bloom` glows: a `<canvas>` is
 * copied as drawn, an `<svg>` has its shapes redrawn, and any other element
 * contributes its background and border box. On a box, `data-bloom="::before"`
 * or `"::after"` uses that pseudo-element instead. The value `text` adds the
 * element's text, drawn in its own font and colour and fitted to where the
 * browser laid it out; on an `<svg>` it adds the `<text>` elements. `box text`
 * asks for both. The two meter classes are listed because their markup is
 * built by other components.
 */
export const BLOOM_SOURCES = '[data-bloom], .eva-life-seg[data-lit="true"], .eva-prog-fill';
export const SVG_SHAPES = "path, rect, circle, ellipse, line, polyline, polygon";
/** `[data-bloom-skip]` keeps a part out, e.g. a light plate whose dark text a glow would wash out. */
export const SVG_HIDDEN = "defs, clipPath, mask, pattern, marker, symbol, [data-bloom-skip]";
export const SVG_SKIP = `${SVG_HIDDEN}, text`;
/**
 * Opaque bars that cover the page: nothing glows through them. A sticky or
 * fixed one at the top also hides everything scrolled up behind it.
 */
export const OCCLUDERS = ".eva-topbar, [data-bloom-occlude]";
/**
 * An opaque overlay over the whole viewport. While one is open only what is
 * inside it glows, nothing is occluded, and the canvases move into it.
 */
export const COVER = "[data-bloom-cover]";

/**
 * Canvas and raster geometry for a viewport of `width` x `height` CSS pixels.
 * The canvases span the viewport plus `margin` above and below; the raster of
 * bloom sources is half that size.
 * @returns {{ vw: number, vh: number, margin: number, ch: number, rw: number, rh: number }}
 */
export function measurePost(width, height) {
  const vw = Math.max(1, width);
  const vh = Math.max(1, height);
  const margin = Math.max(120, Math.round(vh * 0.2));
  const ch = vh + margin * 2;
  return { vw, vh, margin, ch, rw: Math.ceil(vw / 2), rh: Math.ceil(ch / 2) };
}

/** Size of pyramid level `i` for a raster of `rw` x `rh`: halved per level, never below 1. */
export function levelSize(rw, rh, i) {
  return [Math.max(1, Math.ceil(rw / 2 ** i)), Math.max(1, Math.ceil(rh / 2 ** i))];
}

/** Sizes of all `count` pyramid levels. */
export function levelSizes(rw, rh, count = LEVELS) {
  return Array.from({ length: count }, (_, i) => levelSize(rw, rh, i));
}

/** The whitespace-separated tokens of a `data-bloom` value. */
export function bloomTokens(value) {
  return new Set((value ?? "").split(/\s+/).filter(Boolean));
}

/**
 * What a `data-bloom` value asks for on an HTML element:
 * `pseudo` ("::before", "::after" or ""), whether the element's own box is
 * drawn, and whether its text is.
 */
export function bloomParts(value) {
  const t = bloomTokens(value);
  const pseudo = t.has("::before") ? "::before" : t.has("::after") ? "::after" : "";
  const text = t.has("text");
  return { pseudo, box: !pseudo && (!text || t.has("box")), text };
}

/** True for a computed colour or paint that puts something on screen. */
export function paintable(c) {
  return c !== "none" && !c.startsWith("url(") && c !== "transparent" && c !== "rgba(0, 0, 0, 0)";
}

/**
 * Alpha multiplier for text of `px` pixels: display type is a large lit area,
 * so its source is dimmed and the glow haloes the letters instead of washing
 * them out. 1 up to 48px, falling to 0.4.
 */
export function textDim(px) {
  return Math.max(0.4, Math.min(1, Math.sqrt(48 / px)));
}

/**
 * Narrow a clip rectangle `[left, top, right, bottom]` by a box, on the axes
 * that clip. Returns null when nothing is left.
 */
export function narrowClip(clip, box, clipX, clipY) {
  if (!clip) return null;
  if (!clipX && !clipY) return clip;
  const c = [
    clipX ? Math.max(clip[0], box.left) : clip[0],
    clipY ? Math.max(clip[1], box.top) : clip[1],
    clipX ? Math.min(clip[2], box.right) : clip[2],
    clipY ? Math.min(clip[3], box.bottom) : clip[3],
  ];
  return c[0] < c[2] && c[1] < c[3] ? c : null;
}

/** Whether the layer is on: an explicit toggle wins, else `?post=0` / `?post=off` start it off. */
export function postEnabled(toggled, query) {
  return toggled ?? (query !== "0" && query !== "off");
}

/** The next grain seed: 1 to 65521, cycling. */
export const nextSeed = (seed) => (seed % 65521) + 1;

// ---- uniform blocks --------------------------------------------------------
// Each function fills a Float32Array laid out as the WGSL struct of the same
// name (std140-like WGSL rules: vec2f aligns to 8 bytes, vec3f/vec4f to 16).

/** `Pre` in prefilter.wgsl: knee vec2f @0, chroma f32 @8, mono f32 @12. 16 bytes. */
export function preUniform(mode, out = new Float32Array(4)) {
  const l = LOOK[mode];
  out[0] = l.knee[0];
  out[1] = l.knee[1];
  out[2] = l.chroma;
  out[3] = mode === "mono" ? 1 : 0;
  return out;
}

/** `Combine` in combine.wgsl: weights vec4f @0, wide f32 @16, pad vec3f @32. 48 bytes. */
export function combineUniform(out = new Float32Array(12)) {
  out.fill(0);
  out.set(COMBINE_WEIGHTS, 0);
  out[4] = COMBINE_WIDE;
  return out;
}

/**
 * `Light` in light.wgsl: res vec2f @0, view vec2f @8, gain @16, grain @20,
 * fringe @24, mono @28, seed @32, pad vec3f @48. 64 bytes.
 * `geo` is the result of `measurePost`.
 */
export function lightUniform(mode, geo, seed, out = new Float32Array(16)) {
  const l = LOOK[mode];
  out.fill(0);
  out[0] = geo.vw;
  out[1] = geo.ch;
  out[2] = geo.margin;
  out[3] = geo.vh;
  out[4] = l.gain;
  out[5] = GRAIN;
  out[6] = l.fringe;
  out[7] = mode === "mono" ? 1 : 0;
  out[8] = seed;
  return out;
}

/**
 * `Shade` in shade.wgsl: res vec2f @0, view vec2f @8, vignette @16, grain @20,
 * seed @24, pad @28. 32 bytes.
 */
export function shadeUniform(geo, seed, out = new Float32Array(8)) {
  out[0] = geo.vw;
  out[1] = geo.ch;
  out[2] = geo.margin;
  out[3] = geo.vh;
  out[4] = VIGNETTE;
  out[5] = GRAIN;
  out[6] = seed;
  out[7] = 0;
  return out;
}
