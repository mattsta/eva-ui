import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TUBE_DEPTH,
  TUBE_STEPS,
  axisTicks,
  colorVars,
  crosshairs,
  flagOrJson,
  frameSeconds,
  isAlert,
  legendItems,
  pair,
  plotGeometry,
  readoutBox,
  signalBand,
  signed,
  strandSamples,
  toneVar,
  triple,
  tubeRings,
  waveY,
  waveformLabel,
} from "../js/lib/waveform.js";
import { HARMONICS_SKIN } from "../js/lib/skins.js";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);

test("signed", () => {
  assert.equal(signed(5), "+5");
  assert.equal(signed(0), "0");
  assert.equal(signed(-3), "-3");
});

test("pair and triple", () => {
  assert.deepEqual(pair(undefined), []);
  assert.deepEqual(pair("a"), ["a", "a"]);
  assert.deepEqual(pair(["a", "b"]), ["a", "b"]);
  assert.deepEqual(triple("a"), ["a", "a", "a"]);
  assert.deepEqual(triple(["a", "b", "c"]), ["a", "b", "c"]);
});

test("colorVars maps the colour option onto custom properties and drops unset ones", () => {
  assert.deepEqual(colorVars(undefined), {});
  assert.deepEqual(colorVars({}), {});
  assert.deepEqual(colorVars({ background: "transparent", grid: "g", carrier: "c", rail: "r", scale: "s" }), {
    "--wf-bg": "transparent",
    "--wf-grid": "g",
    "--wf-back": "c",
    "--wf-rail": "r",
    "--wf-scale": "s",
  });
  assert.deepEqual(colorVars({ signal: "x", offset: ["ok", "bad"], reference: "ref" }), {
    "--wf-main-1": "x",
    "--wf-main-2": "x",
    "--wf-main-3": "x",
    "--wf-offset": "ok",
    "--wf-offset-alert": "bad",
    "--wf-ref-1": "ref",
    "--wf-ref-2": "ref",
  });
});

test("toneVar falls back to the skin colour", () => {
  const skin = HARMONICS_SKIN.original;
  assert.equal(toneVar("signal", skin, false), `var(--wf-main-2, ${skin.main[1]})`);
  assert.equal(toneVar("offset", skin, false), `var(--wf-offset, ${skin.trim[0]})`);
  assert.equal(toneVar("offset", skin, true), `var(--wf-offset-alert, ${skin.trim[1]})`);
  assert.equal(toneVar("carrier", skin, true), `var(--wf-back, ${skin.back})`);
  assert.equal(toneVar("reference", skin, false), `var(--wf-ref-1, ${skin.dummy[0]})`);
});

test("isAlert", () => {
  assert.equal(isAlert(22, 22, false), false);
  assert.equal(isAlert(-23, 22, false), true);
  assert.equal(isAlert(40, 22, true), false);
});

test("flagOrJson", () => {
  assert.equal(flagOrJson(null), null);
  assert.equal(flagOrJson(false), null);
  assert.equal(flagOrJson("false"), null);
  assert.equal(flagOrJson(""), true);
  assert.equal(flagOrJson("true"), true);
  assert.equal(flagOrJson(true), true);
  assert.deepEqual(flagOrJson('{"label":"OFFSET"}'), { label: "OFFSET" });
  assert.equal(flagOrJson("{oops"), null);
  const obj = [{ label: "A" }];
  assert.equal(flagOrJson(obj), obj);
});

test("readoutBox", () => {
  assert.equal(readoutBox(null, 12), null);
  assert.deepEqual(readoutBox(true, 12), { label: "PHASE", value: "+12", unit: null });
  assert.deepEqual(readoutBox({ label: "OFFSET", unit: "°" }, -31), { label: "OFFSET", value: "-31", unit: "°" });
  assert.deepEqual(readoutBox({ value: "LOCK" }, 5), { label: null, value: "LOCK", unit: null });
});

test("legendItems", () => {
  assert.deepEqual(legendItems(null, false), []);
  assert.deepEqual(legendItems(true, false).map((i) => i.tone), ["signal", "offset", "carrier"]);
  assert.deepEqual(legendItems(true, true).map((i) => i.label), ["REFERENCE", "CARRIER"]);
  const own = [{ label: "X", color: "red" }];
  assert.equal(legendItems(own, false), own);
});

test("waveformLabel", () => {
  assert.equal(waveformLabel(null, null), "Live dual-phase waveform");
  assert.equal(waveformLabel(null, "KESTREL-04"), "KESTREL-04: live waveform");
  assert.equal(waveformLabel("Mine", "KESTREL-04"), "Mine");
  assert.equal(waveformLabel(null, {}), "Live dual-phase waveform");
});

test("plotGeometry: margins depend on rails and axis", () => {
  const g = plotGeometry({ h: 210 });
  assert.equal(g.topY, 24);
  assert.equal(g.botY, 180);
  assert.equal(g.midY, 102);
  near(g.amp, 156 * 0.36);
  near(g.drift, (12 / 50) * 1.15);
  near(g.span, Math.PI * 2.5);
  assert.equal(plotGeometry({ h: 210, axis: false }).botY, 196);
  const bare = plotGeometry({ h: 210, axis: false, rails: false });
  assert.equal(bare.topY, 12);
  assert.equal(bare.botY, 198);
  assert.equal(plotGeometry({ h: 210, rails: false }).botY, 180);
});

test("plotGeometry: amplitude is clamped, reference has no drift", () => {
  near(plotGeometry({ h: 210, amplitude: 2 }).amp, 78);
  assert.equal(plotGeometry({ h: 210, amplitude: -1 }).amp, 0);
  assert.equal(plotGeometry({ h: 210, phase: 40, reference: true }).drift, 0);
  near(plotGeometry({ h: 210, phase: -50 }).drift, -1.15);
});

test("crosshairs: four columns by three rows", () => {
  const geo = plotGeometry({ h: 210 });
  const marks = crosshairs(500, geo);
  assert.equal(marks.length, 12);
  assert.deepEqual(marks.slice(0, 3), [
    { x: 100, y: 44 },
    { x: 100, y: 102 },
    { x: 100, y: 160 },
  ]);
  assert.equal(marks[11].x, 400);
});

test("waveY and strandSamples", () => {
  const geo = plotGeometry({ h: 210 });
  near(waveY(0, 0, 0, 0, geo), geo.midY);
  near(waveY(0.2, 0, 0, 0, geo), geo.midY + geo.amp, 1e-9);
  near(waveY(0.3, 2, 0.5, 0.4, geo), geo.midY + Math.sin(0.3 * geo.span - 2 * 1.55 + 0.5 + 0.4 * TUBE_DEPTH) * geo.amp);

  const first = strandSamples(geo, 1, 0.35, 0, 11);
  assert.equal(first.length, TUBE_STEPS + 1);
  near(first[48], waveY(0.5, 1, 0.35, 0, geo));
  const last = strandSamples(geo, 1, 0.35, 10, 11);
  near(last[48], waveY(0.5, 1, 0.35, 1, geo));
  const mid = strandSamples(geo, 1, 0.35, 5, 11);
  near(mid[0], waveY(0, 1, 0.35, 0.5, geo));
  for (const y of first) assert.ok(y >= geo.midY - geo.amp - 1e-9 && y <= geo.midY + geo.amp + 1e-9);
  // a single strand sits at depth 0
  near(strandSamples(geo, 0, 0, 0, 1)[10], waveY(10 / TUBE_STEPS, 0, 0, 0, geo));
});

test("the wave moves with time", () => {
  const geo = plotGeometry({ h: 210 });
  const a = strandSamples(geo, 0, 0, 0, 11);
  const b = strandSamples(geo, 0.5, 0, 0, 11);
  assert.ok(a.some((y, i) => Math.abs(y - b[i]) > 1));
  // one full period later it is back where it started
  const c = strandSamples(geo, (Math.PI * 2) / 1.55, 0, 0, 11);
  a.forEach((y, i) => near(y, c[i], 1e-9));
});

test("tubeRings span the tube and keep a minimum radius", () => {
  const geo = plotGeometry({ h: 210 });
  const rings = tubeRings(geo, 0.7, 0, 5);
  assert.equal(rings.length, Math.floor(TUBE_STEPS / 5) + 1);
  assert.equal(rings[1].u, 5 / TUBE_STEPS);
  for (const ring of rings) {
    const y0 = waveY(ring.u, 0.7, 0, 0, geo);
    const y1 = waveY(ring.u, 0.7, 0, 1, geo);
    near(ring.cy, (y0 + y1) / 2);
    near(ring.ry, Math.max(3, Math.abs(y1 - y0) / 2));
    assert.ok(ring.ry >= 3);
  }
  assert.equal(tubeRings(geo, 0, 0, 6).length, 17);
});

test("signalBand", () => {
  assert.deepEqual([0, 0.3, 0.35, 0.6, 0.7, 1].map(signalBand), [0, 0, 1, 1, 2, 2]);
});

test("axisTicks: default signed range between 6% and 94% of the width", () => {
  const ticks = axisTicks(1000);
  assert.equal(ticks.length, 11);
  assert.deepEqual(ticks.map((t) => t.label), ["-5", "-4", "-3", "-2", "-1", "0", "+1", "+2", "+3", "+4", "+5"]);
  near(ticks[0].x, 60);
  near(ticks[5].x, 500);
  near(ticks[10].x, 940);
  assert.deepEqual(ticks.filter((t) => t.zero).map((t) => t.n), [0]);
});

test("axisTicks: custom range, fractional steps, formatter and bad input", () => {
  const pct = axisTicks(500, { min: 0, max: 100, step: 25, format: (n) => `${n}%` });
  assert.deepEqual(pct.map((t) => t.label), ["0%", "25%", "50%", "75%", "100%"]);
  assert.equal(pct[0].zero, true);
  assert.deepEqual(axisTicks(500, { min: 0, max: 0.3, step: 0.1 }).map((t) => t.n), [0, 0.1, 0.2, 0.3]);
  // a step that does not land on max stops short of it
  assert.deepEqual(axisTicks(500, { min: 0, max: 10, step: 4 }).map((t) => t.n), [0, 4, 8]);
  assert.deepEqual(axisTicks(500, { step: 0 }), []);
  assert.deepEqual(axisTicks(500, { min: 5, max: 5 }), []);
  assert.equal(axisTicks(500, { min: 0, max: 1000, step: 1 }).length, 201);
});

test("frameSeconds", () => {
  assert.equal(frameSeconds(0), 0.016);
  near(frameSeconds(16), 0.016);
  assert.equal(frameSeconds(500), 0.08);
});
