// The post layer's engine: rasterises the marked bloom sources of the page to
// a half-res 2D canvas, uploads it, and runs bright pass -> 13-tap downsample
// pyramid -> combine -> light and shade canvases on WebGPU.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   const handle = await startPost(layer, lightCanvas, shadeCanvas, "modern", onLost, { report });
//   handle?.setMode("mono");
//   handle?.stop();
//
// `startPost` never throws: without WebGPU, or when the device, a shader or a
// pipeline cannot be created, it resolves to null (after telling `report`).

import { createLoop } from "../core/motion.js";
import {
  BLOOM_SOURCES,
  COVER,
  FPS,
  LEVELS,
  OCCLUDERS,
  RASTER_SCALE,
  SVG_HIDDEN,
  SVG_SHAPES,
  SVG_SKIP,
  bloomParts,
  bloomTokens,
  combineUniform,
  levelSize,
  lightUniform,
  measurePost,
  narrowClip,
  nextSeed,
  paintable,
  preUniform,
  shadeUniform,
  textDim,
} from "../lib/post.js";
import {
  COMBINE_SHADER,
  DOWN_SHADER,
  FULLSCREEN_VERTEX,
  LIGHT_SHADER,
  PREFILTER_SHADER,
  SHADE_SHADER,
} from "./shaders.js";

/** Format of the bloom pyramid and the combined glow. */
const HDR = "rgba16float";

/** True when the browser exposes WebGPU at all. */
export const hasWebGPU = () => typeof navigator !== "undefined" && !!navigator.gpu;

const messageOf = (err) => (err instanceof Error ? err.message : String(err));

// ---- WebGPU helpers ---------------------------------------------------------

/** Adapter and device, or a thrown Error saying which step failed. */
async function initGpu() {
  if (!hasWebGPU()) throw new Error("WebGPU is not available");
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const device = await adapter.requestDevice({ label: "eva-post" });
  return { adapter, device, format: navigator.gpu.getPreferredCanvasFormat() };
}

/** A canvas configured as a premultiplied swap chain of a fixed pixel size. */
function makeSurface(device, canvas, format, size) {
  const context = canvas.getContext("webgpu");
  if (!context) throw new Error("canvas has no webgpu context");
  const surface = {
    format,
    resize([w, h]) {
      canvas.width = w;
      canvas.height = h;
    },
    view: () => context.getCurrentTexture().createView(),
    destroy() {
      try {
        context.unconfigure();
      } catch {
        // the context is already gone with its device
      }
    },
  };
  surface.resize(size);
  context.configure({ device, format, alphaMode: "premultiplied" });
  return surface;
}

/** An offscreen colour target that later passes sample. */
function makeTarget(device, size, label) {
  const target = {
    format: HDR,
    texture: null,
    sampled: null,
    resize([w, h]) {
      target.texture?.destroy();
      target.texture = device.createTexture({
        label,
        size: [w, h],
        format: HDR,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      target.sampled = target.texture.createView();
    },
    view: () => target.sampled,
    destroy: () => target.texture?.destroy(),
  };
  target.resize(size);
  return target;
}

/**
 * A fragment shader run over one fullscreen triangle. `bindings` lists what
 * sits at each @binding of group 0, in order: a Float32Array is a uniform
 * block (the effect owns its buffer), a function returns the current texture
 * view, anything else is used as is (a sampler).
 */
function makeEffect(device, vertex, source, label, bindings) {
  const module = device.createShaderModule({ label, code: source });
  let pipeline = null;
  let group = null;
  const buffers = bindings.map((b) =>
    b instanceof Float32Array
      ? device.createBuffer({ label: `${label}-uniform`, size: b.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
      : null,
  );
  const effect = {
    label,
    module,
    async compile(format) {
      pipeline = await device.createRenderPipelineAsync({
        label,
        layout: "auto",
        vertex: { module: vertex, entryPoint: "vs_main" },
        fragment: { module, entryPoint: "fs_main", targets: [{ format }] },
        primitive: { topology: "triangle-list" },
      });
      bindings.forEach((b, i) => b instanceof Float32Array && effect.write(i));
    },
    /** Upload the uniform block at `binding` after its array changed. */
    write(binding) {
      device.queue.writeBuffer(buffers[binding], 0, bindings[binding]);
    },
    /** Forget the bind group: a sampled texture was replaced. */
    rebind() {
      group = null;
    },
    /** Clear `view` and draw the effect over all of it. */
    pass(encoder, view) {
      group ??= device.createBindGroup({
        label,
        layout: pipeline.getBindGroupLayout(0),
        entries: bindings.map((b, i) => ({
          binding: i,
          resource: buffers[i] ? { buffer: buffers[i] } : typeof b === "function" ? b() : b,
        })),
      });
      const pass = encoder.beginRenderPass({
        label,
        colorAttachments: [{ view, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: "clear", storeOp: "store" }],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
    },
    destroy() {
      for (const b of buffers) b?.destroy();
    },
  };
  return effect;
}

/** Throws when a shader module has compile errors; passes warnings to `report`. */
async function checkShader(effect, report) {
  const info = await effect.module.getCompilationInfo();
  const errors = [];
  for (const m of info.messages) {
    const line = `${effect.label}:${m.lineNum}:${m.linePos} ${m.message}`;
    if (m.type === "error") errors.push(line);
    else report("info", `shader ${m.type} ${line}`);
  }
  if (errors.length) throw new Error(`shader ${errors.join("; ")}`);
}

// ---- engine -----------------------------------------------------------------

/**
 * Starts the post layer: a light canvas (bloom and bright grain, screen
 * blended) and a shade canvas (vignette and dark grain) inside `layer`,
 * which covers the whole scrolling shell. Both canvases span the viewport
 * plus a margin above and below and sit at the page's own scroll position,
 * so between two 30 fps frames the browser scrolls them with the page and
 * the glow never trails the instrument it comes from.
 *
 * @param {HTMLElement} layer the `.eva-post` element, a child of the shell
 * @param {HTMLCanvasElement} lightCanvas
 * @param {HTMLCanvasElement} shadeCanvas
 * @param {"modern" | "mono"} initialMode
 * @param {(reason: string) => void} onLost called once if the device is lost
 *   or a frame fails; the engine has already stopped drawing by then
 * @param {{ report?: (kind: "info" | "error", message: string) => void }} [options]
 *   `report` receives start-up diagnostics and GPU validation errors
 * @returns {Promise<null | {
 *   setMode: (mode: "modern" | "mono") => void,
 *   resize: () => void,
 *   render: () => boolean,
 *   stop: () => void,
 *   info: { adapter: string, format: string },
 * }>}
 */
export async function startPost(layer, lightCanvas, shadeCanvas, initialMode, onLost, options = {}) {
  const report = (kind, message) => {
    try {
      options.report?.(kind, message);
    } catch {
      // a reporter must not break the engine
    }
  };
  let gpu = null;
  try {
    gpu = await initGpu();
    return await build(gpu, layer, lightCanvas, shadeCanvas, initialMode, onLost, report);
  } catch (err) {
    try {
      gpu?.device.destroy();
    } catch {
      // nothing left to release
    }
    report("error", messageOf(err));
    return null;
  }
}

async function build(gpu, layer, lightCanvas, shadeCanvas, initialMode, onLost, report) {
  const { device, adapter } = gpu;
  const shell = layer.parentElement ?? document.body;
  const adapterName = [adapter.info?.vendor, adapter.info?.architecture, adapter.info?.description].filter(Boolean).join(" ") || "unknown adapter";
  report("info", `device ready (${adapterName}, ${gpu.format})`);

  let mode = initialMode;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let seed = 1;

  // ---- geometry -----------------------------------------------------------
  // vw, vh: viewport; margin: extra above and below; ch: canvas height;
  // rw, rh: the half-res raster
  let geo;
  const measure = () => {
    geo = measurePost(document.documentElement.clientWidth, window.innerHeight);
  };
  measure();

  const sizeCanvas = (c) => {
    c.style.width = `${geo.vw}px`;
    c.style.height = `${geo.ch}px`;
  };
  sizeCanvas(lightCanvas);
  sizeCanvas(shadeCanvas);

  device.pushErrorScope("validation");
  device.pushErrorScope("out-of-memory");
  device.pushErrorScope("internal");

  const lightSurface = makeSurface(device, lightCanvas, gpu.format, [geo.vw, geo.ch]);
  const shadeSurface = makeSurface(device, shadeCanvas, gpu.format, [geo.vw, geo.ch]);

  const linear = device.createSampler({ label: "post-linear", minFilter: "linear", magFilter: "linear" });
  const makeSource = () =>
    device.createTexture({
      label: "post-bloom-source",
      size: [geo.rw, geo.rh],
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
  let src = makeSource();
  let srcView = src.createView();
  const levels = Array.from({ length: LEVELS }, (_, i) => makeTarget(device, levelSize(geo.rw, geo.rh, i), `post-bloom-${i}`));
  const glow = makeTarget(device, [geo.rw, geo.rh], "post-glow");

  const preData = preUniform(mode);
  const lightData = lightUniform(mode, geo, 0);
  const shadeData = shadeUniform(geo, 0);

  const vertex = device.createShaderModule({ label: "post-fullscreen", code: FULLSCREEN_VERTEX });
  const pre = makeEffect(device, vertex, PREFILTER_SHADER, "post-prefilter", [preData, () => srcView, linear]);
  const downs = levels.slice(1).map((_, i) => makeEffect(device, vertex, DOWN_SHADER, `post-down-${i + 1}`, [levels[i].view, linear]));
  const combine = makeEffect(device, vertex, COMBINE_SHADER, "post-combine", [combineUniform(), ...levels.map((l) => l.view), linear]);
  const light = makeEffect(device, vertex, LIGHT_SHADER, "post-light", [lightData, glow.view, linear]);
  const shade = makeEffect(device, vertex, SHADE_SHADER, "post-shade", [shadeData]);
  const effects = [pre, ...downs, combine, light, shade];

  const release = () => {
    for (const e of effects) e.destroy();
    for (const l of levels) l.destroy();
    glow.destroy();
    src.destroy();
    lightSurface.destroy();
    shadeSurface.destroy();
    device.destroy();
  };

  let scopes = 3;
  const popScopes = async () => {
    const errors = [];
    while (scopes > 0) {
      scopes -= 1;
      const e = await device.popErrorScope();
      if (e) errors.push(e.message);
    }
    return errors;
  };
  try {
    await Promise.all(effects.map((e) => checkShader(e, report)));
    report("info", `shaders compiled (${effects.length})`);
    await Promise.all([
      pre.compile(HDR),
      ...downs.map((d) => d.compile(HDR)),
      combine.compile(HDR),
      light.compile(lightSurface.format),
      shade.compile(shadeSurface.format),
    ]);
    const errors = await popScopes();
    if (errors.length) throw new Error(errors.join("; "));
    report("info", `pipelines ready (${effects.length})`);
  } catch (err) {
    await popScopes().catch(() => {});
    lightSurface.destroy();
    shadeSurface.destroy();
    throw err;
  }

  const applyLook = () => {
    preUniform(mode, preData);
    pre.write(0);
    lightUniform(mode, geo, seed, lightData);
    light.write(0);
  };

  // ---- the raster of bloom sources ---------------------------------------
  const raster = document.createElement("canvas");
  raster.width = geo.rw;
  raster.height = geo.rh;
  const rctx = raster.getContext("2d", { alpha: false });

  const resize = () => {
    measure();
    sizeCanvas(lightCanvas);
    sizeCanvas(shadeCanvas);
    lightSurface.resize([geo.vw, geo.ch]);
    shadeSurface.resize([geo.vw, geo.ch]);
    raster.width = geo.rw;
    raster.height = geo.rh;
    const old = src;
    src = makeSource();
    srcView = src.createView();
    old.destroy();
    levels.forEach((l, i) => l.resize(levelSize(geo.rw, geo.rh, i)));
    glow.resize([geo.rw, geo.rh]);
    for (const e of effects) e.rebind();
    // res and view of both blocks; the per-frame seed is written with them
    lightUniform(mode, geo, seed, lightData);
    shadeUniform(geo, seed, shadeData);
  };

  const paths = new WeakMap();
  const shapeKey = (el) => {
    const a = (n) => el.getAttribute(n) ?? "";
    switch (el.tagName) {
      case "path":
        return a("d");
      case "rect": {
        // geometry can come from CSS (y and height animate that way), so read
        // the computed values
        const cs = getComputedStyle(el);
        return `${cs.x},${cs.y},${cs.width},${cs.height}`;
      }
      case "circle":
        return `${a("cx")},${a("cy")},${a("r")}`;
      case "ellipse":
        return `${a("cx")},${a("cy")},${a("rx")},${a("ry")}`;
      case "line":
        return `${a("x1")},${a("y1")},${a("x2")},${a("y2")}`;
      default:
        return a("points");
    }
  };
  const shapePath = (el) => {
    const key = shapeKey(el);
    const hit = paths.get(el);
    if (hit && hit.key === key) return hit.path;
    let path;
    const n = (k) => parseFloat(el.getAttribute(k) ?? "0") || 0;
    switch (el.tagName) {
      case "path":
        path = new Path2D(key);
        break;
      case "rect": {
        const [x, y, w, h] = key.split(",").map((v) => parseFloat(v) || 0);
        path = new Path2D();
        path.rect(x, y, w, h);
        break;
      }
      case "circle":
        path = new Path2D();
        path.arc(n("cx"), n("cy"), n("r"), 0, Math.PI * 2);
        break;
      case "ellipse":
        path = new Path2D();
        path.ellipse(n("cx"), n("cy"), n("rx"), n("ry"), 0, 0, Math.PI * 2);
        break;
      case "line":
        path = new Path2D();
        path.moveTo(n("x1"), n("y1"));
        path.lineTo(n("x2"), n("y2"));
        break;
      default: {
        path = new Path2D();
        const pts = key.trim().split(/[\s,]+/).map(Number);
        for (let i = 0; i + 1 < pts.length; i += 2) {
          if (i === 0) path.moveTo(pts[i], pts[i + 1]);
          else path.lineTo(pts[i], pts[i + 1]);
        }
        if (el.tagName === "polygon") path.closePath();
      }
    }
    paths.set(el, { key, path });
    return path;
  };

  const S = RASTER_SCALE;

  const drawSvg = (svg) => {
    const { margin } = geo;
    const opacityOf = new Map();
    const inherited = (el) => {
      if (!el || el === svg.parentElement) return 1;
      const hit = opacityOf.get(el);
      if (hit !== undefined) return hit;
      const o = parseFloat(getComputedStyle(el).opacity) * inherited(el.parentElement);
      opacityOf.set(el, o);
      return o;
    };
    const shownOf = new Map();
    const shown = (el) => {
      if (!el || el === svg) return true;
      const hit = shownOf.get(el);
      if (hit !== undefined) return hit;
      const v = getComputedStyle(el).display !== "none" && shown(el.parentElement);
      shownOf.set(el, v);
      return v;
    };
    const withText = bloomTokens(svg.getAttribute("data-bloom")).has("text");
    svg.querySelectorAll(withText ? `${SVG_SHAPES}, text` : SVG_SHAPES).forEach((el) => {
      if (el instanceof SVGTextElement) {
        if (el.closest(SVG_HIDDEN) || !shown(el)) return;
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || !paintable(cs.fill)) return;
        const m = el.getScreenCTM();
        const alpha = inherited(el) * parseFloat(cs.fillOpacity);
        if (!m || alpha <= 0.01) return;
        const b = el.getBBox();
        rctx.setTransform(m.a * S, m.b * S, m.c * S, m.d * S, m.e * S, (m.f + margin) * S);
        fitText(el.textContent ?? "", cs, cs.fill, alpha, b.x, b.y, b.width, b.height, false);
        return;
      }
      if (el.closest(SVG_SKIP)) return;
      // an ancestor's display: none hides the shape without showing up in its
      // own computed style (and checkVisibility ignores it inside SVG)
      if (!shown(el)) return;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return;
      const m = el.getScreenCTM();
      if (!m) return;
      const alpha = inherited(el);
      if (alpha <= 0.01) return;
      const path = shapePath(el);
      rctx.setTransform(m.a * S, m.b * S, m.c * S, m.d * S, m.e * S, (m.f + margin) * S);
      if (paintable(cs.fill)) {
        rctx.globalAlpha = alpha * parseFloat(cs.fillOpacity);
        rctx.fillStyle = cs.fill;
        rctx.fill(path, cs.fillRule === "evenodd" ? "evenodd" : "nonzero");
      }
      const sw = parseFloat(cs.strokeWidth);
      if (paintable(cs.stroke) && sw > 0) {
        rctx.globalAlpha = alpha * parseFloat(cs.strokeOpacity);
        rctx.strokeStyle = cs.stroke;
        rctx.lineWidth = sw;
        rctx.lineCap = cs.strokeLinecap;
        rctx.lineJoin = cs.strokeLinejoin;
        rctx.stroke(path);
      }
    });
  };

  /**
   * Text in an element's computed font, stretched to the box the browser gave
   * it, so letter-spacing, textLength and scale transforms all land where the
   * glyphs are. Draws under the current transform, in that space's units.
   */
  const fitText = (raw, cs, color, alpha, x, y, w, h, scaleY) => {
    const tt = cs.textTransform;
    const str = (tt === "uppercase" ? raw.toUpperCase() : tt === "lowercase" ? raw.toLowerCase() : raw).trim();
    if (!str || w <= 0 || h <= 0) return;
    rctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    rctx.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
    rctx.textAlign = "left";
    rctx.textBaseline = "alphabetic";
    const m = rctx.measureText(str);
    if (m.width <= 0) return;
    const sx = w / m.width;
    // an element drawn larger or smaller by a transform: scale both ways
    const sy = scaleY && Math.abs(sx - 1) > 0.15 ? sx : 1;
    // the browser centres the font's content area (ascent + descent) in the line box
    const asc = m.fontBoundingBoxAscent;
    const content = asc + m.fontBoundingBoxDescent;
    rctx.save();
    rctx.translate(x, y + h / 2);
    rctx.scale(sx, sy);
    const px = (parseFloat(cs.fontSize) || 16) * Math.abs(sx);
    rctx.globalAlpha = alpha * textDim(px);
    rctx.fillStyle = color;
    rctx.fillText(str, 0, asc - content / 2);
    rctx.restore();
  };

  /** The text of an HTML element, one run per line box (one per word when a run wraps). */
  const drawText = (el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const alphaOf = new Map();
    const alpha = (e) => {
      if (!e) return 1;
      const hit = alphaOf.get(e);
      if (hit !== undefined) return hit;
      const o = (parseFloat(getComputedStyle(e).opacity) || 0) * (e === el ? 1 : alpha(e.parentElement));
      alphaOf.set(e, o);
      return o;
    };
    rctx.setTransform(S, 0, 0, S, 0, geo.margin * S);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.nodeValue ?? "";
      const host = n.parentElement;
      if (!host || !text.trim()) continue;
      if (!host.checkVisibility({ visibilityProperty: true })) continue;
      const cs = getComputedStyle(host);
      const fill = cs.webkitTextFillColor && paintable(cs.webkitTextFillColor) ? cs.webkitTextFillColor : cs.color;
      if (!paintable(fill)) continue;
      const a = alpha(host);
      if (a <= 0.01) continue;
      range.selectNodeContents(n);
      const rects = range.getClientRects();
      if (rects.length === 1) {
        const r = rects[0];
        fitText(text, cs, fill, a, r.left, r.top, r.width, r.height, true);
        continue;
      }
      for (const m of text.matchAll(/\S+/g)) {
        range.setStart(n, m.index);
        range.setEnd(n, m.index + m[0].length);
        const r = range.getBoundingClientRect();
        fitText(m[0], cs, fill, a, r.left, r.top, r.width, r.height, true);
      }
    }
  };

  /** A box: background and border of the element or one of its pseudo-elements, under its own 2D transform. */
  const drawBox = (el, r, pseudo) => {
    const host = getComputedStyle(el);
    const cs = pseudo ? getComputedStyle(el, pseudo) : host;
    if (pseudo && (cs.content === "none" || cs.display === "none")) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (!w || !h) return;
    // the parallelogram's centre is the bounding box's centre
    const cx = (r.left + r.right) / 2;
    const cy = (r.top + r.bottom) / 2;
    const t = host.transform && host.transform !== "none" ? new DOMMatrix(host.transform) : new DOMMatrix();
    rctx.setTransform(t.a * S, t.b * S, t.c * S, t.d * S, cx * S, (cy + geo.margin) * S);
    let x = -w / 2;
    let y = -h / 2;
    let bw = w;
    let bh = h;
    if (pseudo) {
      const px = (v) => parseFloat(v) || 0;
      x += px(cs.left);
      y += px(cs.top);
      bw = cs.width.endsWith("px") ? px(cs.width) : w - px(cs.left) - px(cs.right);
      bh = cs.height.endsWith("px") ? px(cs.height) : h - px(cs.top) - px(cs.bottom);
    }
    rctx.globalAlpha = parseFloat(host.opacity) || 0;
    if (paintable(cs.backgroundColor)) {
      rctx.fillStyle = cs.backgroundColor;
      rctx.fillRect(x, y, bw, bh);
    }
    // each side on its own: a rule above and below a band has no sides
    for (const side of ["top", "right", "bottom", "left"]) {
      const b = parseFloat(cs.getPropertyValue(`border-${side}-width`));
      const color = cs.getPropertyValue(`border-${side}-color`);
      if (!(b > 0) || cs.getPropertyValue(`border-${side}-style`) === "none" || !paintable(color)) continue;
      rctx.fillStyle = color;
      if (side === "top") rctx.fillRect(x, y, bw, b);
      else if (side === "bottom") rctx.fillRect(x, y + bh - b, bw, b);
      else if (side === "left") rctx.fillRect(x, y, b, bh);
      else rctx.fillRect(x + bw - b, y, b, bh);
    }
  };

  /**
   * The visible part of an element: its ancestors' overflow clips, so a mark
   * scrolled out of a sideways scroller does not glow where it cannot be
   * seen. `[left, top, right, bottom]`, or null when nothing shows. Cached per
   * frame by ancestor.
   */
  let clipCache = new Map();
  let clipRoot = shell;
  const clipOf = (el) => {
    if (!el || el === clipRoot) return [-Infinity, -Infinity, Infinity, Infinity];
    const hit = clipCache.get(el);
    if (hit !== undefined) return hit;
    let clip = clipOf(el.parentElement);
    const cs = getComputedStyle(el);
    const clipX = cs.overflowX !== "visible";
    const clipY = cs.overflowY !== "visible";
    if (clip && (clipX || clipY)) clip = narrowClip(clip, el.getBoundingClientRect(), clipX, clipY);
    clipCache.set(el, clip);
    return clip;
  };

  /** The open cover, if any: one that is laid out (a closed dialog keeps no box). */
  let cover = null;
  const findCover = () => {
    const c = shell.querySelector(COVER);
    return c && c.getClientRects().length ? c : null;
  };

  const draw = (el, r) => {
    if (el instanceof HTMLCanvasElement) {
      if (!el.width || !el.height) return;
      rctx.setTransform(1, 0, 0, 1, 0, 0);
      rctx.globalAlpha = 1;
      rctx.drawImage(el, r.left * S, (r.top + geo.margin) * S, r.width * S, r.height * S);
    } else if (el instanceof SVGSVGElement) {
      drawSvg(el);
    } else if (el instanceof HTMLElement) {
      const parts = bloomParts(el.getAttribute("data-bloom"));
      if (parts.pseudo) drawBox(el, r, parts.pseudo);
      else if (parts.box) drawBox(el, r, "");
      if (parts.text) drawText(el);
    }
  };

  /** Paint every bloom source in view to the raster, black out occluders, and upload it. */
  const capture = () => {
    const { vw, vh, margin, rw, rh } = geo;
    rctx.setTransform(1, 0, 0, 1, 0, 0);
    rctx.globalAlpha = 1;
    rctx.fillStyle = "#000";
    rctx.fillRect(0, 0, rw, rh);
    clipCache = new Map();
    clipRoot = cover ?? shell;
    // the cover is the clip root: it sits in the top layer, out of its ancestors' overflow
    if (cover && cover.matches(BLOOM_SOURCES)) {
      draw(cover, cover.getBoundingClientRect());
    }
    clipRoot.querySelectorAll(BLOOM_SOURCES).forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.bottom < -margin || r.top > vh + margin || r.right < 0 || r.left > vw) return;
      if (r.width === 0 && r.height === 0) return;
      if (el.closest("[inert], [hidden]")) return;
      const clip = clipOf(el.parentElement);
      if (!clip) return;
      if (r.right <= clip[0] || r.left >= clip[2] || r.bottom <= clip[1] || r.top >= clip[3]) return;
      rctx.save();
      if (clip.some(Number.isFinite)) {
        const x0 = Math.max(clip[0], -1);
        const y0 = Math.max(clip[1], -margin - 1);
        const x1 = Math.min(clip[2], vw + 1);
        const y1 = Math.min(clip[3], vh + margin + 1);
        rctx.setTransform(1, 0, 0, 1, 0, 0);
        rctx.beginPath();
        rctx.rect(x0 * S, (y0 + margin) * S, (x1 - x0) * S, (y1 - y0) * S);
        rctx.clip();
      }
      draw(el, r);
      rctx.restore();
    });
    rctx.setTransform(1, 0, 0, 1, 0, 0);
    rctx.globalAlpha = 1;
    rctx.fillStyle = "#000";
    if (!cover) {
      shell.querySelectorAll(OCCLUDERS).forEach((el) => {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const pos = getComputedStyle(el).position;
        const top = (pos === "sticky" || pos === "fixed") && r.top <= 1 ? -margin : r.top;
        rctx.fillRect(r.left * S, (top + margin) * S, r.width * S, (r.bottom - top) * S);
      });
    }
    device.queue.copyExternalImageToTexture({ source: raster }, { texture: src }, [rw, rh]);
  };

  // ---- loop ------------------------------------------------------------
  let stopped = false;
  let dirty = false;
  let first = true;
  let loop = null;
  const onResize = () => {
    dirty = true;
  };
  window.addEventListener("resize", onResize);

  const place = () => {
    // the canvases live in the layer, or in the open cover (see COVER)
    const home = cover ?? layer;
    if (lightCanvas.parentElement !== home) home.append(lightCanvas, shadeCanvas);
    // integer pixels, so grain and glow sit on the page's pixel grid
    const box = (cover ?? shell).getBoundingClientRect();
    const t = `translate3d(${Math.round(-box.left)}px, ${Math.round(-box.top - geo.margin)}px, 0)`;
    lightCanvas.style.transform = t;
    shadeCanvas.style.transform = t;
  };

  const teardown = () => {
    stopped = true;
    loop?.stop();
    window.removeEventListener("resize", onResize);
    device.removeEventListener("uncapturederror", onGpuError);
    layer.removeAttribute("data-ready");
  };

  const fail = (reason) => {
    if (stopped) return;
    // a lost device or a failed frame: hide everything and let the caller unmount
    teardown();
    report("error", reason);
    onLost(reason);
  };

  function onGpuError(event) {
    fail(`GPU ${event.error?.constructor?.name ?? "error"}: ${event.error?.message ?? "unknown"}`);
  }
  device.addEventListener("uncapturederror", onGpuError);

  /** One frame: measure, rasterise the sources, run the passes, place the canvases. */
  const frame = () => {
    if (stopped) return false;
    if (dirty) {
      dirty = false;
      const before = `${geo.vw}x${geo.vh}`;
      measure();
      if (`${geo.vw}x${geo.vh}` !== before) resize();
    }
    if (!reduced.matches) seed = nextSeed(seed);
    try {
      cover = findCover();
      capture();
      lightData[8] = seed;
      light.write(0);
      shadeData[6] = seed;
      shade.write(0);
      const encoder = device.createCommandEncoder({ label: "post-frame" });
      pre.pass(encoder, levels[0].view());
      downs.forEach((d, i) => d.pass(encoder, levels[i + 1].view()));
      combine.pass(encoder, glow.view());
      light.pass(encoder, lightSurface.view());
      shade.pass(encoder, shadeSurface.view());
      device.queue.submit([encoder.finish()]);
    } catch (err) {
      fail(messageOf(err));
      return false;
    }
    place();
    if (first) {
      first = false;
      layer.setAttribute("data-ready", "");
      report("info", `first frame submitted (${geo.vw}x${geo.ch}, raster ${geo.rw}x${geo.rh})`);
    }
    return true;
  };
  loop = createLoop(layer, frame, { fps: FPS });

  device.lost.then((info) => {
    if (stopped) return;
    fail(info.message || "device lost");
  });

  return {
    info: { adapter: adapterName, format: gpu.format },
    /** Switch the look between "modern" and "mono". */
    setMode(next) {
      if (next === mode) return;
      mode = next;
      applyLook();
    },
    /** Re-measure the viewport on the next frame. */
    resize() {
      dirty = true;
    },
    /** Draw one frame now, outside the 30 fps loop. False once stopped or on failure. */
    render: frame,
    /** Stop drawing and release the device, its textures and both canvas contexts. */
    stop() {
      teardown();
      release();
    },
  };
}
