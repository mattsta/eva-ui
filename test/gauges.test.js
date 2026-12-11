import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LEVEL_TONE,
  clamp,
  levelBarsCells,
  levelBarsModel,
  meterCells,
  meterFraction,
  meterLevel,
  meterMarks,
  meterTickCount,
  meterTicks,
  percentText,
} from "../js/lib/gauges.js";

test("clamp and meterFraction", () => {
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-1, 0, 3), 0);
  assert.equal(meterFraction(50), 0.5);
  assert.equal(meterFraction(412, 0, 512), 412 / 512);
  assert.equal(meterFraction(150), 1);
  assert.equal(meterFraction(-5), 0);
  // a zero-width range does not divide by zero
  assert.equal(meterFraction(5, 5, 5), 0);
  assert.equal(percentText(0.125), "12.500%");
});

test("meterLevel: no thresholds means everything is optimum", () => {
  assert.equal(meterLevel(0), "optimum");
  assert.equal(meterLevel(48), "optimum");
  assert.equal(meterLevel(100, {}), "optimum");
});

test("meterLevel: low optimum (low readings are good)", () => {
  const r = { low: 60, high: 85, optimum: 20 };
  assert.equal(meterLevel(30, r), "optimum");
  assert.equal(meterLevel(60, r), "optimum");
  assert.equal(meterLevel(64, r), "suboptimal");
  assert.equal(meterLevel(85, r), "suboptimal");
  assert.equal(meterLevel(91, r), "critical");
});

test("meterLevel: high optimum (high readings are good)", () => {
  const r = { low: 20, high: 50, optimum: 90 };
  assert.equal(meterLevel(80, r), "optimum");
  assert.equal(meterLevel(50, r), "optimum");
  assert.equal(meterLevel(28, r), "suboptimal");
  assert.equal(meterLevel(20, r), "suboptimal");
  assert.equal(meterLevel(10, r), "critical");
});

test("meterLevel: optimum in the middle never reads critical", () => {
  const r = { low: 30, high: 70 };
  assert.equal(meterLevel(50, r), "optimum");
  assert.equal(meterLevel(10, r), "suboptimal");
  assert.equal(meterLevel(95, r), "suboptimal");
});

test("meterLevel: clamps the value and the bounds, accepts null bounds", () => {
  assert.equal(meterLevel(500, { low: 60, high: 85, optimum: 20 }), "critical");
  assert.equal(meterLevel(-10, { low: 60, high: 85, optimum: 20 }), "optimum");
  assert.equal(meterLevel(40, { low: null, high: null, optimum: null }), "optimum");
  assert.equal(meterLevel(300, { min: 0, max: 512, low: 100, high: 400, optimum: 50 }), "suboptimal");
});

test("LEVEL_TONE", () => {
  assert.deepEqual(LEVEL_TONE, { optimum: "mint", suboptimal: "amber", critical: "red" });
});

test("meterTickCount", () => {
  assert.equal(meterTickCount(true), 10);
  assert.equal(meterTickCount(""), 10);
  assert.equal(meterTickCount(null), 0);
  assert.equal(meterTickCount(false), 0);
  assert.equal(meterTickCount("false"), 0);
  assert.equal(meterTickCount("8"), 8);
  assert.equal(meterTickCount(4.4), 4);
  assert.equal(meterTickCount(0), 1);
  assert.equal(meterTickCount("abc"), 0);
});

test("meterTicks: count + 1 marks, ends and exact middle are major", () => {
  const ten = meterTicks(10);
  assert.equal(ten.length, 11);
  assert.deepEqual(ten.filter((t) => t.major).map((t) => t.at), ["0.000%", "50.000%", "100.000%"]);
  assert.equal(ten[3].at, "30.000%");
  // an odd count has no middle mark
  assert.deepEqual(meterTicks(3).map((t) => t.major), [true, false, false, true]);
  assert.equal(meterTicks(8)[1].at, "12.500%");
  assert.deepEqual(meterTicks(0), []);
});

test("meterMarks", () => {
  assert.deepEqual(meterMarks({ low: 60, high: 85 }), ["60.000%", "85.000%"]);
  assert.deepEqual(meterMarks({ low: 60 }), ["60.000%"]);
  assert.deepEqual(meterMarks({}), []);
  assert.deepEqual(meterMarks({ low: 60, high: 85, marks: false }), []);
  // bounds on the edge of the range draw nothing
  assert.deepEqual(meterMarks({ low: 0, high: 100, marks: true }), []);
  assert.deepEqual(meterMarks({ min: 0, max: 200, low: 50, high: null }), ["25.000%"]);
});

test("meterCells", () => {
  assert.deepEqual(meterCells(28, { segments: 16 }), { cells: 16, lit: 4 });
  assert.deepEqual(meterCells(100, { segments: 5 }), { cells: 5, lit: 5 });
  assert.deepEqual(meterCells(50, {}), { cells: 0, lit: 0 });
  assert.deepEqual(meterCells(50, { segments: 0 }), { cells: 0, lit: 0 });
  assert.deepEqual(meterCells(50, { segments: null }), { cells: 0, lit: 0 });
});

test("levelBarsModel: lit cells, threshold and names", () => {
  const m = levelBarsModel({
    threshold: 55,
    columns: [
      { key: "d1", label: "DISK 1", value: 86 },
      { key: "d2", label: "DISK 2", value: 34 },
      { key: "d3", value: 2 },
      { key: "d4", value: 0 },
      { key: "d5", value: 250 },
    ],
  });
  assert.equal(m.segments, 8);
  assert.equal(m.limit, 0.55);
  const [d1, d2, d3, d4, d5] = m.columns;
  assert.equal(d1.lit, 7);
  assert.equal(d1.bad, false);
  assert.equal(d1.name, "DISK 1");
  assert.equal(d1.valueText, "86%");
  assert.equal(d2.lit, 3);
  assert.equal(d2.bad, true);
  assert.equal(d2.valueText, "34%, below threshold");
  // any value above zero lights at least one cell
  assert.equal(d3.lit, 1);
  assert.equal(d3.name, "d3");
  assert.equal(d3.label, undefined);
  assert.equal(d4.lit, 0);
  assert.equal(d5.lit, 8);
  assert.equal(d5.now, 100);
});

test("levelBarsModel: tones and per-column max", () => {
  const m = levelBarsModel({
    segments: 6,
    threshold: 40,
    columns: [
      { key: "e", value: 30, tone: "amber" },
      { key: "s", value: 30 },
      { key: "r", value: 90, tone: "red" },
      { key: "g", value: 64, tone: "grey" },
      { key: "m", value: 30, max: 60, tone: "mint" },
    ],
  });
  const [e, s, r, g, mm] = m.columns;
  assert.deepEqual([e.tone, e.bad, e.below], ["amber", false, true]);
  assert.deepEqual([s.tone, s.bad], [undefined, true]);
  assert.deepEqual([r.tone, r.bad], [undefined, true]);
  assert.deepEqual([g.tone, g.bad], ["grey", false]);
  // a fixed mint tone is drawn as the default colour and is never bad
  assert.deepEqual([mm.tone, mm.bad, mm.max, mm.fraction], [undefined, false, 60, 0.5]);
  assert.equal(levelBarsModel({ columns: [] }).limit, undefined);
  assert.equal(levelBarsModel({ segments: 0, columns: [] }).segments, 1);
});

test("levelBarsCells lights from the bottom", () => {
  assert.deepEqual(levelBarsCells(2, 4), [false, false, true, true]);
  assert.deepEqual(levelBarsCells(0, 3), [false, false, false]);
  assert.deepEqual(levelBarsCells(3, 3), [true, true, true]);
});
