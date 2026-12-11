import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CURVES,
  RIPPLE_MS,
  SPREAD_HOLD_S,
  SPREAD_SEED,
  bandsOf,
  breachEnergy,
  cellLevel,
  clamp01,
  fbm,
  fieldStrength,
  hash2,
  hexLattice,
  hexVertex,
  operationEnergy,
  pointerEnergy,
  resolveCurve,
  rippleEnergy,
  rulerTicks,
  spreadBoil,
  spreadEnergy,
  spreadLevel,
  spreadReach,
  spreadThresholds,
  stepSpread,
  vnoise,
} from "../js/lib/hex-field.js";
import { FIELD_SKIN, HARMONICS_SKIN, resolveFieldSkin, resolveHarmonicsSkin } from "../js/lib/skins.js";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);

test("hash2 is deterministic and stays in 0..1", () => {
  assert.equal(hash2(0, 0), 0);
  assert.equal(hash2(3, 7), hash2(3, 7));
  assert.notEqual(hash2(3, 7), hash2(7, 3));
  for (let x = -20; x < 20; x++) {
    for (let y = -20; y < 20; y++) {
      const v = hash2(x, y);
      assert.ok(v >= 0 && v <= 1);
    }
  }
});

test("vnoise equals the hash on lattice points and is continuous between them", () => {
  assert.equal(vnoise(4, 9), hash2(4, 9));
  near(vnoise(4.5, 9), (hash2(4, 9) + hash2(5, 9)) / 2);
  near(vnoise(4.999999, 9), hash2(5, 9), 1e-5);
});

test("fbm stays in 0..1 and is repeatable", () => {
  for (let i = 0; i < 200; i++) {
    const v = fbm(i * 0.37, i * 0.11);
    assert.ok(v >= 0 && v <= 1);
  }
  assert.equal(fbm(1.5, 2.5), fbm(1.5, 2.5));
});

test("every curve runs from 0 to 1 without falling back", () => {
  for (const [name, curve] of Object.entries(CURVES)) {
    near(curve(0), 0);
    near(curve(1), 1);
    let prev = -Infinity;
    for (let i = 0; i <= 100; i++) {
      const v = curve(i / 100);
      assert.ok(v >= prev, `${name} falls back at ${i}`);
      prev = v;
    }
  }
  near(CURVES.exponential(0.5), 7 / 63);
  near(CURVES.logistic(0.5), 0.5);
  near(CURVES["ease-out"](0.5), 0.875);
});

test("resolveCurve takes names and functions, unknown names are linear", () => {
  assert.equal(resolveCurve("logistic"), CURVES.logistic);
  assert.equal(resolveCurve("nope"), CURVES.linear);
  const fn = (t) => t * t;
  assert.equal(resolveCurve(fn), fn);
});

test("clamp01 and fieldStrength", () => {
  assert.equal(clamp01(-1), 0);
  assert.equal(clamp01(2), 1);
  assert.equal(clamp01(NaN), 0);
  assert.equal(clamp01(0.4), 0.4);
  assert.equal(fieldStrength(0), 0.15);
  assert.equal(fieldStrength(74), 0.74);
  assert.equal(fieldStrength(400), 1);
});

test("hexLattice: column counts are clamped and the geometry follows", () => {
  const a = hexLattice(447, 371);
  assert.equal(a.cols, 22);
  near(a.dx, 447 / 22);
  near(a.r, a.dx / Math.sqrt(3));
  near(a.dy, a.r * 1.5);
  assert.equal(a.rows, Math.ceil(371 / a.dy) + 2);
  assert.equal(hexLattice(100, 100).cols, 14);
  assert.equal(hexLattice(2000, 100).cols, 24);
  assert.equal(hexLattice(320, 280, true).cols, 32);
  assert.equal(hexLattice(100, 100, true).cols, 26);
  assert.equal(hexLattice(2000, 100, true).cols, 64);
});

test("hexVertex: pointy-top, first vertex straight up", () => {
  const [x0, y0] = hexVertex(10, 10, 4, 0);
  near(x0, 10);
  near(y0, 6);
  const [x3, y3] = hexVertex(10, 10, 4, 3);
  near(x3, 10);
  near(y3, 14);
  const [x1] = hexVertex(10, 10, 4, 1);
  near(x1, 10 + 4 * Math.cos(Math.PI / 6));
});

test("spread thresholds are sorted and cover every on-screen cell", () => {
  const sorted = spreadThresholds(320, 280);
  const { dx, dy } = hexLattice(320, 280, true);
  let count = 0;
  for (let row = 0; row * dy <= 280; row++) {
    const xOff = row % 2 === 0 ? 0 : dx * 0.5;
    for (let col = 0; col * dx + xOff <= 320; col++) count++;
  }
  assert.equal(sorted.length, count);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i] >= sorted[i - 1]);
});

test("spreadReach turns progress into the share of cells covered", () => {
  const w = 320, h = 280;
  const sorted = spreadThresholds(w, h);
  const { dx, dy } = hexLattice(w, h, true);
  const share = (reach01) => {
    const reach = spreadReach(sorted, reach01);
    let lit = 0;
    for (let row = 0; row * dy <= h; row++) {
      const xOff = row % 2 === 0 ? 0 : dx * 0.5;
      for (let col = 0; col * dx + xOff <= w; col++) {
        if (spreadEnergy((col * dx + xOff) / w, (row * dy) / h, reach) > 0) lit++;
      }
    }
    return lit / sorted.length;
  };
  assert.ok(share(0) > 0 && share(0) < 0.02, "a small cluster is lit at 0");
  near(share(0.4), 0.4, 0.02);
  near(share(0.2), 0.2, 0.02);
  // late in the run the body also deepens, so the share runs ahead of progress
  assert.ok(share(0.75) >= 0.75);
  assert.equal(share(1), 1);
  // the front only advances
  let prev = -Infinity;
  for (let i = 0; i <= 50; i++) {
    const r = spreadReach(sorted, i / 50);
    assert.ok(r >= prev);
    prev = r;
  }
});

test("spread energy is highest at the seed for a given reach", () => {
  const atSeed = spreadEnergy(SPREAD_SEED.x, SPREAD_SEED.y, 0.5);
  const far = spreadEnergy(0, 1, 0.5);
  assert.ok(atSeed > far);
  near(spreadEnergy(0.2, 0.3, 0.9) - spreadEnergy(0.2, 0.3, 0.5), 0.4);
});

test("spread cell levels and boil", () => {
  assert.equal(spreadLevel(0.5, false), 0);
  assert.equal(spreadLevel(0.5, true), 1);
  assert.equal(spreadLevel(0.1, false), 1);
  assert.equal(spreadLevel(0.05, false), 2);
  assert.equal(spreadLevel(0.05, true), 2);
  assert.equal(spreadBoil(3, 4, 1.25), Math.floor(1.25 * 9 + hash2(102, 11) * 5) % 7 === 0);
  // every cell boils at some point within a 7/9 s cycle
  let boiled = false;
  for (let i = 0; i < 7; i++) boiled ||= spreadBoil(3, 4, i / 9);
  assert.ok(boiled);
});

test("stepSpread advances the clock by real time and never past 1", () => {
  const clock = { t: 0, hold: 0, last: 0 };
  assert.equal(stepSpread(clock, 1000, { duration: 2 }), 0, "the first frame only records the time");
  near(stepSpread(clock, 1050, { duration: 2 }), 0.025);
  // gaps longer than 100ms count as 100ms
  near(stepSpread(clock, 9000, { duration: 2 }), 0.075);
  for (let now = 9016; now < 20000; now += 16) stepSpread(clock, now, { duration: 2 });
  assert.equal(clock.t, 1);
  assert.equal(stepSpread(clock, 20016, { duration: 2 }), 1, "without loop the field stays covered");
  assert.equal(clock.hold, 0);
});

test("stepSpread loops after the hold", () => {
  const clock = { t: 1, hold: 0, last: 1000 };
  let now = 1000;
  let frames = 0;
  while (clock.t === 1) {
    now += 100;
    stepSpread(clock, now, { loop: true });
    frames++;
    assert.ok(frames < 100);
  }
  assert.equal(frames, Math.ceil(SPREAD_HOLD_S / 0.1 - 1e-9));
  assert.equal(clock.t, 0);
  assert.equal(clock.hold, 0);
});

test("stepSpread: progress overrides the clock, reduced motion covers the field, curves apply", () => {
  const clock = { t: 0.3, hold: 0, last: 500 };
  assert.equal(stepSpread(clock, 600, { progress: 0.4 }), 0.4);
  assert.equal(clock.t, 0.3, "the clock does not move while progress drives");
  assert.equal(stepSpread(clock, 700, { progress: 7 }), 1);
  assert.equal(stepSpread(clock, 800, { progress: 0 }), 0);
  assert.equal(stepSpread(clock, 900, { reduced: true }), 1);
  const c2 = { t: 0.5, hold: 0, last: 0 };
  near(stepSpread(c2, 10, { curve: "exponential" }), 7 / 63);
  near(stepSpread(c2, 10, { curve: (t) => t * 4 }), 1);
  // a very short duration is floored at 0.1s
  const c3 = { t: 0, hold: 0, last: 1000 };
  near(stepSpread(c3, 1050, { duration: 0 }), 0.5);
});

test("operation energy: a centred cluster that grows with strength", () => {
  assert.ok(operationEnergy(0.5, 0.43, 0, 0.74) > 0.9);
  assert.equal(operationEnergy(0.05, 0.05, 0, 1), 0);
  assert.ok(operationEnergy(0.6, 0.43, 0, 1) > operationEnergy(0.6, 0.43, 0, 0.15));
  near(operationEnergy(0.55, 0.43, 0, 0.74), 1 - 0.0525 / (0.08 + 0.74 * 0.065 + 0.012 * Math.sin(0.55 * 6 + 0.43 * 5)));
});

test("breach energy: main body, satellite and scatter, empty in the far corner", () => {
  assert.ok(breachEnergy(0.43, 0.48, 0, 0.86) > 0.8);
  assert.ok(breachEnergy(0.77, 0.73, 0, 0.86) > 0.5);
  const scatter = breachEnergy(0.16, 0.36, 0, 0.86);
  assert.ok(scatter > 0.08 && scatter <= 0.38);
  assert.equal(breachEnergy(0.98, 0.02, 0, 0.86), 0);
  assert.ok(breachEnergy(0.6, 0.3, 0, 1) >= breachEnergy(0.6, 0.3, 0, 0.15));
});

test("pointer glow and ripples", () => {
  near(pointerEnergy(0.5, 0.5, 0.5, 0.5, false), 0.72);
  near(pointerEnergy(0.5, 0.5, 0.5, 0.5, true), 0.95);
  assert.equal(pointerEnergy(0.5, 0.5, 0.7, 0.5, true), 0);
  const ripple = { x: 0.5, y: 0.5, t: 0 };
  // half way through its life the ring sits at radius 0.21 at half strength
  near(rippleEnergy(0.71, 0.5, ripple, RIPPLE_MS / 2), 0.46);
  assert.equal(rippleEnergy(0.5, 0.5, ripple, RIPPLE_MS / 2), 0);
  near(rippleEnergy(0.92, 0.5, ripple, RIPPLE_MS), 0);
});

test("cellLevel thresholds per mode", () => {
  assert.equal(cellLevel(0.08, false), -1);
  assert.equal(cellLevel(0.2, false), 2);
  assert.equal(cellLevel(0.5, false), 1);
  assert.equal(cellLevel(0.7, false), 0);
  assert.equal(cellLevel(0.2, true), 2);
  assert.equal(cellLevel(0.3, true), 1);
  assert.equal(cellLevel(0.6, true), 0);
});

test("rulerTicks: every 9px from 6, every fifth long", () => {
  const ticks = rulerTicks(100);
  assert.deepEqual(ticks.map((t) => t.y), [6, 15, 24, 33, 42, 51, 60, 69, 78, 87]);
  assert.deepEqual(ticks.map((t) => t.len), [9, 4.5, 4.5, 4.5, 4.5, 9, 4.5, 4.5, 4.5, 4.5]);
});

test("bandsOf", () => {
  assert.deepEqual(bandsOf(true), { top: true, bottom: true });
  assert.deepEqual(bandsOf(""), { top: true, bottom: true });
  assert.deepEqual(bandsOf("true"), { top: true, bottom: true });
  assert.deepEqual(bandsOf("top"), { top: true, bottom: false });
  assert.deepEqual(bandsOf("bottom"), { top: false, bottom: true });
  assert.deepEqual(bandsOf(false), { top: false, bottom: false });
  assert.deepEqual(bandsOf("false"), { top: false, bottom: false });
  assert.deepEqual(bandsOf("none"), { top: false, bottom: false });
});

test("skin tables cover the three drawing families", () => {
  for (const table of [FIELD_SKIN, HARMONICS_SKIN]) {
    assert.deepEqual(Object.keys(table), ["original", "modern", "mono"]);
  }
  assert.equal(FIELD_SKIN.original.wireWidth, 1.05);
  assert.equal(HARMONICS_SKIN.original.railHeight, 3);
});

test("resolveFieldSkin: defaults pass through, custom properties override", () => {
  assert.deepEqual(resolveFieldSkin(FIELD_SKIN.modern, () => ""), FIELD_SKIN.modern);
  const vars = {
    "--hf-spread-bg": "black",
    "--hf-bg-2": "navy",
    "--hf-wire-4": "lime",
    "--hf-wire-width": "2",
    "--hf-wire-alpha": "not a number",
    "--hf-operation-1": "gold",
    "--hf-breach-3": "maroon",
    "--hf-bloom-breach": "1, 2, 3",
    "--hf-bloom-breach-alpha": "0.5",
    "--hf-grille-y": "0",
  };
  const skin = resolveFieldSkin(FIELD_SKIN.original, (name) => vars[name] ?? "");
  const base = FIELD_SKIN.original;
  assert.equal(skin.spreadBg, "black");
  assert.deepEqual(skin.bg, [base.bg[0], "navy", base.bg[2]]);
  assert.deepEqual(skin.wire, [base.wire[0], base.wire[1], base.wire[2], "lime"]);
  assert.equal(skin.wireWidth, 2);
  assert.equal(skin.wireAlpha, base.wireAlpha);
  assert.equal(skin.operation[0], "gold");
  assert.equal(skin.breach[2], "maroon");
  assert.deepEqual(skin.bloomBreach, ["1, 2, 3", 0.5]);
  assert.deepEqual(skin.bloomOperation, base.bloomOperation);
  assert.deepEqual(skin.grille, [base.grille[0], 0]);
  assert.deepEqual(FIELD_SKIN.original.bg, ["#08051a", "#04080b", "#051408"], "the table is not mutated");
});

test("resolveHarmonicsSkin: names, overrides and the {wide} font placeholder", () => {
  const plain = resolveHarmonicsSkin(HARMONICS_SKIN.original, () => "");
  assert.deepEqual(plain.signal, HARMONICS_SKIN.original.main);
  assert.deepEqual(plain.ref, HARMONICS_SKIN.original.dummy);
  assert.deepEqual(plain.offset, HARMONICS_SKIN.original.trim);
  assert.equal(plain.font, '700 11px "Barlow Condensed", sans-serif');
  assert.equal(resolveHarmonicsSkin(HARMONICS_SKIN.modern, () => "").font, "500 9px sans-serif, sans-serif");

  const vars = { "--eva-font-wide": '"Archivo", system-ui', "--wf-main-2": "red", "--wf-offset-alert": "white", "--wf-bg": "transparent", "--wf-rail-height": "2" };
  const skin = resolveHarmonicsSkin(HARMONICS_SKIN.mono, (name) => vars[name] ?? "");
  assert.equal(skin.font, '500 9px "Archivo", system-ui, sans-serif');
  assert.equal(skin.signal[1], "red");
  assert.equal(skin.signal[0], HARMONICS_SKIN.mono.main[0]);
  assert.deepEqual(skin.offset, [HARMONICS_SKIN.mono.trim[0], "white"]);
  assert.equal(skin.railHeight, 2);
  assert.equal(skin.strand, 0.6);
});
