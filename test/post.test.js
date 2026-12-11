import test from "node:test";
import assert from "node:assert/strict";
import {
  BLOOM_SOURCES,
  COMBINE_WEIGHTS,
  COMBINE_WIDE,
  GRAIN,
  LEVELS,
  LOOK,
  VIGNETTE,
  bloomParts,
  bloomTokens,
  combineUniform,
  isPostMode,
  levelSize,
  levelSizes,
  lightUniform,
  measurePost,
  narrowClip,
  nextSeed,
  paintable,
  postEnabled,
  preUniform,
  shadeUniform,
  textDim,
} from "../js/lib/post.js";
import * as shaders from "../js/post/shaders.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ~ ${b}`);

test("post modes are modern and mono only", () => {
  assert.equal(isPostMode("modern"), true);
  assert.equal(isPostMode("mono"), true);
  for (const t of ["original", "red", "episode-bw", "sound-only", "", undefined]) assert.equal(isPostMode(t), false);
});

test("look table matches upstream", () => {
  assert.deepEqual(LOOK.modern, { knee: [0.12, 0.6], chroma: 0.15, gain: 1.35, fringe: 0.012 });
  assert.deepEqual(LOOK.mono, { knee: [0.38, 0.9], chroma: 1, gain: 1.1, fringe: 0 });
  assert.equal(GRAIN, 0.04);
  assert.equal(VIGNETTE, 0.24);
  assert.equal(LEVELS, 5);
});

test("measurePost: margin is 20% of the viewport, at least 120px", () => {
  assert.deepEqual(measurePost(1280, 900), { vw: 1280, vh: 900, margin: 180, ch: 1260, rw: 640, rh: 630 });
  assert.deepEqual(measurePost(375, 500), { vw: 375, vh: 500, margin: 120, ch: 740, rw: 188, rh: 370 });
  assert.deepEqual(measurePost(0, 0), { vw: 1, vh: 1, margin: 120, ch: 241, rw: 1, rh: 121 });
});

test("levelSize halves per level, rounds up, and stops at 1", () => {
  assert.deepEqual(levelSize(640, 630, 0), [640, 630]);
  assert.deepEqual(levelSize(640, 630, 1), [320, 315]);
  assert.deepEqual(levelSize(640, 630, 2), [160, 158]);
  assert.deepEqual(levelSize(640, 630, 4), [40, 40]);
  assert.deepEqual(levelSize(3, 1, 4), [1, 1]);
  assert.deepEqual(levelSizes(188, 370), [[188, 370], [94, 185], [47, 93], [24, 47], [12, 24]]);
  assert.equal(levelSizes(10, 10).length, LEVELS);
});

test("bloomTokens and bloomParts", () => {
  assert.deepEqual([...bloomTokens(" box   text ")], ["box", "text"]);
  assert.equal(bloomTokens(null).size, 0);
  assert.deepEqual(bloomParts(""), { pseudo: "", box: true, text: false });
  assert.deepEqual(bloomParts(null), { pseudo: "", box: true, text: false });
  assert.deepEqual(bloomParts("text"), { pseudo: "", box: false, text: true });
  assert.deepEqual(bloomParts("box text"), { pseudo: "", box: true, text: true });
  assert.deepEqual(bloomParts("::before"), { pseudo: "::before", box: false, text: false });
  assert.deepEqual(bloomParts("::after text"), { pseudo: "::after", box: false, text: true });
  assert.deepEqual(bloomParts("::after ::before"), { pseudo: "::before", box: false, text: false });
});

test("selectors use the eva- prefix", () => {
  assert.equal(BLOOM_SOURCES, '[data-bloom], .eva-life-seg[data-lit="true"], .eva-prog-fill');
});

test("paintable", () => {
  for (const c of ["none", "transparent", "rgba(0, 0, 0, 0)", "url(#grad)"]) assert.equal(paintable(c), false);
  for (const c of ["rgb(255, 0, 0)", "rgba(0, 0, 0, 0.5)", "#fff"]) assert.equal(paintable(c), true);
});

test("textDim: full up to 48px, never below 0.4", () => {
  assert.equal(textDim(12), 1);
  assert.equal(textDim(48), 1);
  near(textDim(192), 0.5);
  assert.equal(textDim(1000), 0.4);
});

test("narrowClip", () => {
  const all = [-Infinity, -Infinity, Infinity, Infinity];
  const box = { left: 10, top: 20, right: 110, bottom: 220 };
  assert.equal(narrowClip(all, box, false, false), all);
  assert.deepEqual(narrowClip(all, box, true, false), [10, -Infinity, 110, Infinity]);
  assert.deepEqual(narrowClip(all, box, false, true), [-Infinity, 20, Infinity, 220]);
  assert.deepEqual(narrowClip([50, 0, 400, 100], box, true, true), [50, 20, 110, 100]);
  assert.equal(narrowClip([200, 0, 400, 100], box, true, true), null);
  assert.equal(narrowClip(null, box, true, true), null);
});

test("postEnabled: a toggle wins over the query", () => {
  assert.equal(postEnabled(null, null), true);
  assert.equal(postEnabled(null, "0"), false);
  assert.equal(postEnabled(null, "off"), false);
  assert.equal(postEnabled(null, "1"), true);
  assert.equal(postEnabled(true, "0"), true);
  assert.equal(postEnabled(false, null), false);
});

test("nextSeed cycles 1..65521", () => {
  assert.equal(nextSeed(1), 2);
  assert.equal(nextSeed(65520), 65521);
  assert.equal(nextSeed(65521), 1);
});

test("preUniform: 16 bytes, knee/chroma/mono", () => {
  const m = preUniform("modern");
  assert.equal(m.byteLength, 16);
  near(m[0], 0.12);
  near(m[1], 0.6);
  near(m[2], 0.15);
  assert.equal(m[3], 0);
  const out = new Float32Array(4);
  assert.equal(preUniform("mono", out), out);
  near(out[0], 0.38);
  near(out[1], 0.9);
  assert.equal(out[2], 1);
  assert.equal(out[3], 1);
});

test("combineUniform: 48 bytes, wide at offset 16", () => {
  const c = combineUniform();
  assert.equal(c.byteLength, 48);
  COMBINE_WEIGHTS.forEach((w, i) => near(c[i], w));
  near(c[4], COMBINE_WIDE);
  assert.deepEqual([...c.slice(5)], [0, 0, 0, 0, 0, 0, 0]);
});

test("lightUniform: 64 bytes, seed at offset 32", () => {
  const geo = measurePost(1280, 900);
  const l = lightUniform("modern", geo, 7);
  assert.equal(l.byteLength, 64);
  assert.deepEqual([...l.slice(0, 4)], [1280, 1260, 180, 900]);
  near(l[4], 1.35);
  near(l[5], GRAIN);
  near(l[6], 0.012);
  assert.equal(l[7], 0);
  assert.equal(l[8], 7);
  lightUniform("mono", geo, 9, l);
  near(l[4], 1.1);
  assert.equal(l[6], 0);
  assert.equal(l[7], 1);
  assert.equal(l[8], 9);
});

test("shadeUniform: 32 bytes", () => {
  const s = shadeUniform(measurePost(375, 500), 3);
  assert.equal(s.byteLength, 32);
  assert.deepEqual([...s.slice(0, 4)], [375, 740, 120, 500]);
  near(s[4], VIGNETTE);
  near(s[5], GRAIN);
  assert.equal(s[6], 3);
  assert.equal(s[7], 0);
});

// The uniform packers above hard-code struct offsets; check them against the
// WGSL declarations so a shader edit cannot silently drift from the packing.
const ALIGN = { f32: [4, 4], vec2f: [8, 8], vec3f: [16, 12], vec4f: [16, 16] };
function layoutOf(source, name) {
  const body = source.match(new RegExp(`struct ${name} \\{([^}]*)\\}`))[1];
  const fields = {};
  let offset = 0;
  let maxAlign = 0;
  for (const [, field, type] of body.matchAll(/(\w+):\s*(\w+),/g)) {
    const [align, size] = ALIGN[type];
    offset = Math.ceil(offset / align) * align;
    fields[field] = offset;
    offset += size;
    maxAlign = Math.max(maxAlign, align);
  }
  return { fields, size: Math.ceil(offset / maxAlign) * maxAlign };
}

test("uniform packing matches the WGSL struct layouts", () => {
  assert.deepEqual(layoutOf(shaders.PREFILTER_SHADER, "Pre"), { fields: { knee: 0, chroma: 8, mono: 12 }, size: preUniform("modern").byteLength });
  assert.deepEqual(layoutOf(shaders.COMBINE_SHADER, "Combine"), { fields: { weights: 0, wide: 16, pad: 32 }, size: combineUniform().byteLength });
  assert.deepEqual(layoutOf(shaders.LIGHT_SHADER, "Light"), {
    fields: { res: 0, view: 8, gain: 16, grain: 20, fringe: 24, mono: 28, seed: 32, pad: 48 },
    size: lightUniform("modern", measurePost(1, 1), 0).byteLength,
  });
  assert.deepEqual(layoutOf(shaders.SHADE_SHADER, "Shade"), {
    fields: { res: 0, view: 8, vignette: 16, grain: 20, seed: 24, pad: 28 },
    size: shadeUniform(measurePost(1, 1), 0).byteLength,
  });
});

test("shader sources: one fragment entry each, bindings in group 0 from 0 upward", () => {
  const expected = { PREFILTER_SHADER: 3, DOWN_SHADER: 2, COMBINE_SHADER: 7, LIGHT_SHADER: 3, SHADE_SHADER: 1 };
  for (const [name, count] of Object.entries(expected)) {
    const src = shaders[name];
    assert.equal(src.match(/@fragment fn fs_main\(@location\(0\) uv: vec2f\)/g)?.length, 1, name);
    const bindings = [...src.matchAll(/@group\(0\) @binding\((\d+)\)/g)].map((m) => Number(m[1]));
    assert.deepEqual(bindings, Array.from({ length: count }, (_, i) => i), name);
  }
  assert.match(shaders.FULLSCREEN_VERTEX, /@vertex fn vs_main/);
});
