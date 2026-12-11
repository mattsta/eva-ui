// WGSL sources of the post layer's five fragment stages, plus the vertex stage
// every pass shares. The fragment sources are the upstream .wgsl files
// unchanged: each declares only `fs_main`, taking a top-origin `uv` at
// @location(0), and binds everything in group 0.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.

/**
 * One triangle that covers the target. `uv` is top-origin: (0, 0) is the
 * top-left corner and v grows downward, as in texture coordinates, so a pass
 * that samples a texture at `uv` reproduces it without a flip.
 */
export const FULLSCREEN_VERTEX = /* wgsl */ `
struct VsOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}
@vertex fn vs_main(@builtin(vertex_index) i: u32) -> VsOut {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var o: VsOut;
  o.pos = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
  o.uv = vec2f(p.x, 1.0 - p.y);
  return o;
}
`;

export const PREFILTER_SHADER = /* wgsl */ `
// Bright pass over the half-res raster of the [data-bloom] instruments.
// Modern: only saturated, bright data feeds the glow (amber, vermilion, blue),
// so grey scale labels drawn inside a canvas stay out of it. Mono: only the
// whites, by luminance, and the result is grey.
struct Pre {
  knee: vec2f,
  chroma: f32,
  mono: f32,
}
@group(0) @binding(0) var<uniform> pre: Pre;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let c = pow(textureSampleLevel(src, samp, uv, 0.0).rgb, vec3f(2.2));
  let luma = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  if (pre.mono > 0.5) {
    return vec4f(vec3f(luma * smoothstep(pre.knee.x, pre.knee.y, luma)), 1.0);
  }
  let hi = max(c.r, max(c.g, c.b));
  let lo = min(c.r, min(c.g, c.b));
  let w = smoothstep(pre.knee.x, pre.knee.y, hi) * mix(pre.chroma, 1.0, smoothstep(0.04, 0.22, hi - lo));
  return vec4f(c * w, 1.0);
}
`;

export const DOWN_SHADER = /* wgsl */ `
// 13-tap downsample (Jimenez, "Next Generation Post Processing in Call of Duty").
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let t = 1.0 / vec2f(textureDimensions(src));
  let a = textureSampleLevel(src, samp, uv + t * vec2f(-2.0, -2.0), 0.0).rgb;
  let b = textureSampleLevel(src, samp, uv + t * vec2f(0.0, -2.0), 0.0).rgb;
  let c = textureSampleLevel(src, samp, uv + t * vec2f(2.0, -2.0), 0.0).rgb;
  let d = textureSampleLevel(src, samp, uv + t * vec2f(-2.0, 0.0), 0.0).rgb;
  let e = textureSampleLevel(src, samp, uv, 0.0).rgb;
  let f = textureSampleLevel(src, samp, uv + t * vec2f(2.0, 0.0), 0.0).rgb;
  let g = textureSampleLevel(src, samp, uv + t * vec2f(-2.0, 2.0), 0.0).rgb;
  let h = textureSampleLevel(src, samp, uv + t * vec2f(0.0, 2.0), 0.0).rgb;
  let i = textureSampleLevel(src, samp, uv + t * vec2f(2.0, 2.0), 0.0).rgb;
  let j = textureSampleLevel(src, samp, uv + t * vec2f(-1.0, -1.0), 0.0).rgb;
  let k = textureSampleLevel(src, samp, uv + t * vec2f(1.0, -1.0), 0.0).rgb;
  let l = textureSampleLevel(src, samp, uv + t * vec2f(-1.0, 1.0), 0.0).rgb;
  let m = textureSampleLevel(src, samp, uv + t * vec2f(1.0, 1.0), 0.0).rgb;
  var o = e * 0.125;
  o += (a + c + g + i) * 0.03125;
  o += (b + d + f + h) * 0.0625;
  o += (j + k + l + m) * 0.125;
  return vec4f(o, 1.0);
}
`;

export const COMBINE_SHADER = /* wgsl */ `
// Sums the bloom pyramid back into one half-res glow: a tight core around
// each mark and a short, quickly falling halo, the way a panel's light bleeds
// into the dark glass around it. No wide haze: the frame stays black between
// instruments.
struct Combine {
  weights: vec4f,
  wide: f32,
  pad: vec3f,
}
@group(0) @binding(0) var<uniform> comb: Combine;
@group(0) @binding(1) var b0: texture_2d<f32>;
@group(0) @binding(2) var b1: texture_2d<f32>;
@group(0) @binding(3) var b2: texture_2d<f32>;
@group(0) @binding(4) var b3: texture_2d<f32>;
@group(0) @binding(5) var b4: texture_2d<f32>;
@group(0) @binding(6) var samp: sampler;

fn tent(t: texture_2d<f32>, uv: vec2f) -> vec3f {
  let d = 1.0 / vec2f(textureDimensions(t));
  var s = textureSampleLevel(t, samp, uv, 0.0).rgb * 4.0;
  s += textureSampleLevel(t, samp, uv + vec2f(d.x, 0.0), 0.0).rgb * 2.0;
  s += textureSampleLevel(t, samp, uv - vec2f(d.x, 0.0), 0.0).rgb * 2.0;
  s += textureSampleLevel(t, samp, uv + vec2f(0.0, d.y), 0.0).rgb * 2.0;
  s += textureSampleLevel(t, samp, uv - vec2f(0.0, d.y), 0.0).rgb * 2.0;
  s += textureSampleLevel(t, samp, uv + d, 0.0).rgb;
  s += textureSampleLevel(t, samp, uv - d, 0.0).rgb;
  s += textureSampleLevel(t, samp, uv + vec2f(d.x, -d.y), 0.0).rgb;
  s += textureSampleLevel(t, samp, uv + vec2f(-d.x, d.y), 0.0).rgb;
  return s / 16.0;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let w = comb.weights;
  let c = tent(b0, uv) * w.x + tent(b1, uv) * w.y + tent(b2, uv) * w.z + tent(b3, uv) * w.w + tent(b4, uv) * comb.wide;
  return vec4f(c, 1.0);
}
`;

export const LIGHT_SHADER = /* wgsl */ `
// The light layer, drawn over the page with mix-blend-mode: screen, so black
// is "no change" and nothing here can darken a label. It carries the bloom
// (with a faint colour fringe that grows toward the frame edges, Modern only)
// and the bright half of the film grain. The dark half is in shade.wgsl.
struct Light {
  res: vec2f,
  // top of the viewport inside this canvas, and the viewport's height (px)
  view: vec2f,
  gain: f32,
  grain: f32,
  fringe: f32,
  mono: f32,
  seed: f32,
  pad: vec3f,
}
@group(0) @binding(0) var<uniform> light: Light;
@group(0) @binding(1) var bloom: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn h(p: vec2f, seed: u32) -> f32 {
  let q = vec2u(vec2i(p) + vec2i(4096));
  return f32(pcg(q.x + pcg(q.y + pcg(seed)))) / 4294967295.0;
}
// value noise a little coarser than a pixel: grain clumps, it does not fizz
fn vn(p: vec2f, seed: u32) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i, seed), h(i + vec2f(1.0, 0.0), seed), u.x),
             mix(h(i + vec2f(0.0, 1.0), seed), h(i + vec2f(1.0, 1.0), seed), u.x), u.y);
}
// zero-mean grain in about [-1, 1]
fn grain(px: vec2f, seed: f32) -> f32 {
  let s = u32(seed);
  return (vn(px / 1.35, s) + vn(px / 0.9 + vec2f(37.0, 11.0), s + 7u) - 1.0) * 1.6;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let px = floor(uv * light.res);
  var c: vec3f;
  if (light.fringe > 0.0 && light.mono < 0.5) {
    let centre = vec2f(0.5, (light.view.x + light.view.y * 0.5) / light.res.y);
    let d = (uv - centre) * vec2f(1.0, light.res.y / light.res.x);
    let off = d * length(d) * light.fringe * vec2f(1.0, light.res.x / light.res.y);
    c = vec3f(
      textureSampleLevel(bloom, samp, uv + off, 0.0).r,
      textureSampleLevel(bloom, samp, uv, 0.0).g,
      textureSampleLevel(bloom, samp, uv - off, 0.0).b,
    );
  } else {
    c = textureSampleLevel(bloom, samp, uv, 0.0).rgb;
  }
  c = c * light.gain;
  if (light.mono > 0.5) {
    c = vec3f(dot(c, vec3f(0.2126, 0.7152, 0.0722)));
  }
  // soft shoulder, then to the sRGB the page is blended in
  c = pow(vec3f(1.0) - exp(-c), vec3f(1.0 / 2.2));
  let g = max(grain(px, light.seed), 0.0) * light.grain;
  return vec4f(c + vec3f(g) * (vec3f(1.0) - c), 1.0);
}
`;

export const SHADE_SHADER = /* wgsl */ `
// The shade layer, drawn over the light layer as premultiplied black: the
// lens vignette, measured on the viewport (not the page), and the dark half
// of the film grain. It only ever darkens, and only a little.
struct Shade {
  res: vec2f,
  view: vec2f,
  vignette: f32,
  grain: f32,
  seed: f32,
  pad: f32,
}
@group(0) @binding(0) var<uniform> shade: Shade;

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn h(p: vec2f, seed: u32) -> f32 {
  let q = vec2u(vec2i(p) + vec2i(4096));
  return f32(pcg(q.x + pcg(q.y + pcg(seed)))) / 4294967295.0;
}
fn vn(p: vec2f, seed: u32) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i, seed), h(i + vec2f(1.0, 0.0), seed), u.x),
             mix(h(i + vec2f(0.0, 1.0), seed), h(i + vec2f(1.0, 1.0), seed), u.x), u.y);
}
fn grain(px: vec2f, seed: f32) -> f32 {
  let s = u32(seed);
  return (vn(px / 1.35, s) + vn(px / 0.9 + vec2f(37.0, 11.0), s + 7u) - 1.0) * 1.6;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let px = floor(uv * shade.res);
  // position in the viewport, -0.5..0.5; the margins above and below keep
  // the edge value so a fast scroll never uncovers an unshaded strip
  let vy = clamp((uv.y * shade.res.y - shade.view.x) / shade.view.y, 0.0, 1.0);
  let q = vec2f(uv.x, vy) - 0.5;
  let aspect = shade.res.x / shade.view.y;
  // 0 at the centre, 1 in the corners, rounder than the frame
  let r = length(q * vec2f(aspect, 1.0)) / length(vec2f(aspect, 1.0) * 0.5);
  let v = shade.vignette * smoothstep(0.35, 1.0, r) * (0.6 + 0.4 * r);
  let g = max(-grain(px, shade.seed), 0.0) * shade.grain;
  let a = clamp(1.0 - (1.0 - v) * (1.0 - g), 0.0, 1.0);
  return vec4f(0.0, 0.0, 0.0, a);
}
`;
