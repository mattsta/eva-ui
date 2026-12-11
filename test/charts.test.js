import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AREA_MONTHS,
  BAR_SHIFT,
  LINE_MONTHS,
  SPIKE_REST,
  SPIKE_RISE,
  SPIKE_STRIKE,
  areaDays,
  areaGeometry,
  bandPath,
  barGeometry,
  barIndexAt,
  formatCompact,
  formatLineValue,
  jitter,
  lastRows,
  lineGeometry,
  linePath,
  lineTrace,
  monotonePath,
  nearestIndex,
  niceMax,
  seededRandom,
  spikeDuration,
  spikeReach,
  spikeStagger,
  tipOnLeft,
  toneOf,
  AREA_TONES,
  BAR_TONES,
  LINE_TONES,
} from "../js/lib/charts.js";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not near ${b}`);

/* The expected path strings below are what upstream renders for its docs
   page at the default 560px plot width. */

test("niceMax rounds up to 1, 2, 2.5, 5 or 10 times a power of ten", () => {
  assert.equal(niceMax(0), 1);
  assert.equal(niceMax(-4), 1);
  assert.equal(niceMax(1), 1);
  assert.equal(niceMax(1.2), 2);
  assert.equal(niceMax(2.3), 2.5);
  assert.equal(niceMax(92.4), 100);
  assert.equal(niceMax(129.6), 200);
  assert.equal(niceMax(320.25), 500);
  assert.equal(niceMax(7), 10);
  assert.equal(niceMax(0.03), 0.05);
});

test("linePath: linear and step", () => {
  const p = [[0, 10], [10, 0], [20, 5]];
  assert.equal(linePath(p, "linear"), "M0.0,10.0L10.0,0.0L20.0,5.0");
  assert.equal(linePath(p, "step"), "M0.0,10.0H5.0V0.0H15.0V5.0H20.0");
  assert.equal(linePath([], "linear"), "");
  assert.equal(linePath([], "step"), "");
});

test("monotonePath: short inputs, flat segments and no overshoot", () => {
  assert.equal(monotonePath([]), "");
  assert.equal(monotonePath([[1, 2]]), "");
  // two points are joined by a straight line, unrounded
  assert.equal(monotonePath([[0, 0.25], [10, 5]]), "M0,0.25L10,5");
  // a flat run stays flat: both tangents are zeroed
  assert.equal(monotonePath([[0, 5], [30, 5], [60, 5]]), "M0.0,5.0C10.0,5.0 20.0,5.0 30.0,5.0C40.0,5.0 50.0,5.0 60.0,5.0");
  // a peak gets a horizontal tangent, so the curve never passes the data
  assert.equal(monotonePath([[0, 0], [30, 30], [60, 0]]), "M0.0,0.0C10.0,10.0 20.0,30.0 30.0,30.0C40.0,30.0 50.0,10.0 60.0,0.0");
  assert.equal(linePath([[0, 0], [30, 30], [60, 0]], "natural"), monotonePath([[0, 0], [30, 30], [60, 0]]));
});

test("bandPath closes the upper line back along the lower one", () => {
  const top = [[0, 2], [10, 4]];
  const base = [[0, 9], [10, 9]];
  assert.equal(bandPath(top, base, "linear"), "M0.0,2.0L10.0,4.0L10.0,9.0L0.0,9.0Z");
  assert.equal(bandPath(top, base, "step"), "M0.0,2.0H5.0V4.0H10.0L10.0,9.0H5.0V9.0H0.0Z");
  // no line, no area
  assert.equal(bandPath([], [], "linear"), "");
  assert.equal(bandPath([[0, 2]], [[0, 9]], "natural"), "");
});

test("formatters", () => {
  assert.equal(formatCompact(0), "0");
  assert.equal(formatCompact(74.6), "75");
  assert.equal(formatCompact(1000), "1.0k");
  assert.equal(formatCompact(-1500), "-1.5k");
  assert.equal(formatLineValue(10), "10");
  assert.equal(formatLineValue(10 / 3), "3.3");
  assert.equal(formatLineValue(2500), "2.5k");
});

test("toneOf uses the series tone, else the chart's palette by index", () => {
  assert.equal(toneOf({ tone: "grey" }, 0, AREA_TONES), "grey");
  assert.deepEqual([0, 1, 2, 3, 4].map((k) => toneOf({}, k, AREA_TONES)), ["amber", "blue", "red", "mint", "amber"]);
  assert.equal(toneOf({}, 0, BAR_TONES), "mint");
  assert.equal(toneOf({}, 1, LINE_TONES), "mint");
});

test("lastRows, nearestIndex, tipOnLeft", () => {
  assert.deepEqual(lastRows([1, 2, 3, 4], 2), [3, 4]);
  assert.deepEqual(lastRows([1, 2, 3, 4], 0), [1, 2, 3, 4]);
  assert.equal(nearestIndex([10, 20, 30], 14), 0);
  assert.equal(nearestIndex([10, 20, 30], 26), 2);
  // a tie keeps the earlier point
  assert.equal(nearestIndex([10, 20, 30], 15), 0);
  assert.equal(nearestIndex([], 5), 0);
  assert.equal(tipOnLeft(347.2, 560), false);
  assert.equal(tipOnLeft(347.3, 560), true);
});

test("seededRandom is deterministic and stays in [0, 1)", () => {
  const a = seededRandom(7);
  const b = seededRandom(7);
  for (let i = 0; i < 200; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
  assert.notEqual(seededRandom(7)(), seededRandom(8)());
});

test("areaDays sample", () => {
  const d = areaDays(30);
  assert.equal(d.length, 30);
  assert.deepEqual(d.slice(0, 3), [
    { day: "D-30", internal: 178, external: 147 },
    { day: "D-29", internal: 227, external: 179 },
    { day: "D-28", internal: 239, external: 190 },
  ]);
  assert.deepEqual(d.at(-1), { day: "D-01", internal: 157, external: 142 });
  assert.equal(areaDays().length, 90);
  assert.equal(areaDays()[0].day, "D-90");
  assert.ok(areaDays(90).every((r) => r.internal >= 60 && r.external >= 40));
  assert.deepEqual(areaDays(12, 3), areaDays(12, 3));
  assert.notDeepEqual(areaDays(12, 3), areaDays(12, 4));
});

test("lineTrace sample", () => {
  const t = lineTrace();
  assert.equal(t.length, 64);
  assert.deepEqual(t.slice(0, 2), [
    { t: "T+00", link: 0.3, ref: 4 },
    { t: "T+01", link: 0.32, ref: 4.22 },
  ]);
  assert.deepEqual(t[20], { t: "T+20", link: 9.78, ref: 4.87 });
  assert.deepEqual(t.at(-1), { t: "T+63", link: 0.85, ref: 6.08 });
  // the held plateau and the two steps down are fixed values
  assert.deepEqual(lineTrace(12).slice(6, 9).map((r) => r.link), [10.6, 6.4, 6.1]);
  assert.deepEqual(
    lineTrace(12).map((r) => r.ref),
    [4, 5.16, 5.67, 5.3, 4.36, 3.54, 3.45, 4.22, 5.45, 6.46, 6.69, 6.08],
  );
});

test("fixed sample tables", () => {
  assert.equal(AREA_MONTHS.length, 6);
  assert.deepEqual(AREA_MONTHS[3], { month: "APR", sync: 73, field: 190, load: 88 });
  assert.equal(BAR_SHIFT.length, 14);
  assert.deepEqual(BAR_SHIFT[13], { hour: "13", core: 120, aux: 24 });
  assert.deepEqual(LINE_MONTHS[5], { month: "JUN", sync: 71, field: 49 });
});

test("areaGeometry: one natural series without axes", () => {
  const g = areaGeometry({ rows: AREA_MONTHS, series: [{ key: "sync" }], width: 560, height: 220 });
  assert.equal(g.padL, 8);
  assert.equal(g.iw, 544);
  assert.equal(g.ih, 184);
  assert.deepEqual(g.ticks, [0, 125, 250, 375, 500]); // 305 * 1.05 rounds up to 500
  assert.equal(g.y(0), 194);
  assert.equal(g.y(500), 10);
  assert.equal(g.every, 1);
  near(g.xs[1], 116.8);
  assert.equal(
    linePath(g.bands[0].top, "natural"),
    "M8.0,125.6C44.3,111.0 80.5,81.8 116.8,81.8C153.1,81.8 189.3,92.6 225.6,106.8C261.9,121.0 298.1,167.1 334.4,167.1C370.7,167.1 406.9,118.9 443.2,117.1C479.5,115.3 515.7,115.4 552.0,115.2",
  );
});

test("areaGeometry: step curve with axes", () => {
  const g = areaGeometry({ rows: AREA_MONTHS, series: [{ key: "load" }], width: 560, height: 220, axes: true });
  assert.equal(g.padL, 40);
  assert.deepEqual(g.ticks, [0, 25, 50, 75, 100]);
  assert.equal(linePath(g.bands[0].top, "step"), "M40.0,116.7H91.2V72.6H193.6V100.2H296.0V32.1H398.4V89.1H500.8V59.7H552.0");
  assert.equal(
    bandPath(g.bands[0].top, g.bands[0].base, "step"),
    "M40.0,116.7H91.2V72.6H193.6V100.2H296.0V32.1H398.4V89.1H500.8V59.7H552.0L552.0,194.0H500.8V194.0H398.4V194.0H296.0V194.0H193.6V194.0H91.2V194.0H40.0Z",
  );
});

test("areaGeometry: stacked series sit on the one below", () => {
  const g = areaGeometry({ rows: AREA_MONTHS, series: [{ key: "field" }, { key: "sync" }], width: 560, height: 220, stacked: true });
  assert.deepEqual(g.tot, [266, 505, 357, 263, 339, 354]);
  assert.deepEqual(g.ticks, [0, 250, 500, 750, 1000]);
  assert.deepEqual(g.bands[1].base, g.bands[0].top);
  assert.equal(
    linePath(g.bands[1].top, "natural"),
    "M8.0,145.1C44.3,130.4 80.5,101.1 116.8,101.1C153.1,101.1 189.3,120.9 225.6,128.3C261.9,135.7 298.1,145.6 334.4,145.6C370.7,145.6 406.9,134.2 443.2,131.6C479.5,129.0 515.7,129.7 552.0,128.9",
  );
  // without stacking every series starts from the floor
  const flat = areaGeometry({ rows: AREA_MONTHS, series: [{ key: "field" }, { key: "sync" }], width: 560, height: 220 });
  assert.ok(flat.bands[1].base.every(([, y]) => y === 194));
});

test("areaGeometry: expanded scales every x to 100%", () => {
  const series = [{ key: "load" }, { key: "field" }, { key: "sync" }];
  const g = areaGeometry({ rows: AREA_MONTHS, series, width: 560, height: 220, expanded: true });
  assert.deepEqual(g.ticks, [0, 0.25, 0.5, 0.75, 1]);
  assert.deepEqual(
    g.bands.map((b) => linePath(b.top, "linear")),
    [
      "M8.0,168.9L116.8,172.7L225.6,171.0L334.4,147.9L443.2,167.5L552.0,162.5",
      "M8.0,121.1L116.8,108.3L225.6,116.9L334.4,48.3L443.2,107.1L552.0,102.2",
      "M8.0,10.0L116.8,10.0L225.6,10.0L334.4,10.0L443.2,10.0L552.0,10.0",
    ],
  );
});

test("areaGeometry: generated days, label step, single and empty rows", () => {
  const d = areaDays(30);
  const g = areaGeometry({ rows: d, series: [{ key: "internal" }], width: 560, height: 180 });
  assert.equal(g.every, 5);
  assert.equal(
    linePath(g.bands[0].top, "step"),
    "M8.0,102.7H17.4V88.6H36.1V85.2H54.9V82.3H73.7V76.0H92.4V76.2H111.2V62.7H129.9V63.6H148.7V61.3H167.4V59.0H186.2V57.8H205.0V58.4H223.7V60.1H242.5V52.6H261.2V57.8H280.0V51.8H298.8V43.1H317.5V37.1H336.3V27.3H355.0V35.3H373.8V37.9H392.6V50.6H411.3V57.2H430.1V62.1H448.8V61.8H467.6V71.9H486.3V87.5H505.1V83.2H523.9V97.8H542.6V108.8H552.0",
  );
  const wide = areaGeometry({ rows: areaDays(90), series: [{ key: "external" }, { key: "internal" }], width: 560, height: 250, stacked: true, axes: true });
  assert.equal(wide.every, 13);
  assert.deepEqual(wide.ticks, [0, 500, 1000, 1500, 2000]);
  assert.ok(linePath(wide.bands[0].top, "natural").startsWith("M40.0,208.3C41.9,207.1 43.8,205.6 45.8,204.8C47.7,204.1 49.6,203.7 51.5,203.7"));
  assert.ok(linePath(wide.bands[1].top, "natural").startsWith("M40.0,189.2C41.9,186.3 43.8,182.4 45.8,180.6C47.7,178.7 49.6,178.5 51.5,178.1"));

  const one = areaGeometry({ rows: [{ a: 5 }], series: [{ key: "a" }], width: 560, height: 220 });
  assert.deepEqual(one.xs, [8 + 544 / 2]); // a single row sits mid plot
  const none = areaGeometry({ rows: [], series: [{ key: "a" }], width: 560, height: 220 });
  assert.deepEqual(none.xs, []);
  assert.deepEqual(none.ticks, [0, 0.25, 0.5, 0.75, 1]);
});

test("barGeometry: round scale, bars, plate and capsules", () => {
  const rows = BAR_SHIFT.slice(0, 8);
  const g = barGeometry({ rows, series: [{ key: "core" }], width: 560, height: 240, hi: new Set([4]) });
  assert.equal(g.padL, 6);
  assert.equal(g.iw, 548);
  assert.equal(g.ih, 194);
  assert.equal(g.base, 200);
  assert.equal(g.band, 68.5);
  assert.deepEqual(g.yTicks, [0, 50, 100, 150, 200]); // 104 * 1.08 rounds up to 200
  assert.equal(g.every, 1);
  near(g.bars[0][0].x, 16.96);
  near(g.bars[0][0].w, 46.58);
  near(g.bars[0][0].y, 139.86);
  near(g.bars[0][0].h, 60.14);
  near(g.bars[7][0].y, 99.12);
  // the highlighted column has no plate step, the rest touch (0.3px overlap each side)
  assert.equal(g.plate.length, 7);
  assert.ok(g.plate.every((c) => c.i !== 4));
  near(g.plate[0].x, 5.7);
  near(g.plate[0].w, 69.1);
  // 96 of 200 over a 194px plot in 15px capsules: 6 of them
  assert.equal(g.caps.length, 1);
  assert.equal(g.caps[0].pills.length, 6);
  near(g.caps[0].pills[0].x, 284.11);
  near(g.caps[0].pills[0].w, 60.28);
  assert.deepEqual(g.caps[0].pills.map((p) => p.y), [187, 172, 157, 142, 127, 112]);
  assert.equal(g.caps[0].pills[0].h, 11);
  assert.equal(g.level(0), undefined);
  assert.deepEqual(g.impacts, []);
  assert.equal(g.ceilingHit, false);
});

test("barGeometry: rulers", () => {
  const g = barGeometry({ rows: BAR_SHIFT, series: [{ key: "core" }], width: 560, height: 240 });
  assert.equal(g.axisTicks.length, 92);
  assert.deepEqual(g.axisTicks.slice(0, 2), [{ x: 6, major: true }, { x: 12, major: false }]);
  assert.equal(g.axisTicks[5].major, true);
  assert.equal(g.topTicks.length, 60);
  assert.deepEqual(g.topTicks[0], { x: 10, major: true, skip: false });
  assert.equal(g.topTicks[11].skip, true);
  assert.equal(g.topTicks[12].major, true);
  assert.equal(g.guides.length, 18);
  assert.deepEqual(g.guides.slice(0, 3), [6, 42, 78]);
  assert.equal(g.every, 2);
  const axes = barGeometry({ rows: BAR_SHIFT, series: [{ key: "core" }], width: 560, height: 240, axes: true });
  assert.equal(axes.padL, 40);
  assert.equal(axes.axisTicks.length, 86);
});

test("barGeometry: stacked series and warn / alert levels", () => {
  const series = [{ key: "core" }, { key: "aux" }];
  const g = barGeometry({ rows: BAR_SHIFT, series, width: 560, height: 240, axes: true, warn: 100, alert: 130 });
  // the second series sits on the first
  near(g.bars[0][0].y, 139.86);
  near(g.bars[0][1].y, 122.4);
  near(g.bars[0][1].h, 17.46);
  near(g.bars[0][0].x, 45.87428571428571);
  assert.deepEqual(
    BAR_SHIFT.map((_, i) => g.level(i)),
    [undefined, undefined, undefined, "warn", "warn", "warn", "warn", "alert", "warn", "warn", "alert", "alert", "warn", "alert"],
  );
  assert.equal(g.plate.length, 28);
});

test("barGeometry: the calm spike scale leaves headroom", () => {
  const o = { rows: BAR_SHIFT, series: [{ key: "core" }], width: 560, height: 300, hi: new Set([3, 10]), warn: 150, alert: 190 };
  const g = barGeometry({ ...o, spike: false });
  near(g.ymax, 336); // the tallest column, 120, times 2.8
  near(g.bars[0][0].y, 213.13095238095238);
  near(g.bars[13][0].h, 90.71428571428572);
  assert.deepEqual(g.caps.map((c) => c.pills.length), [4, 6]);
  assert.equal(g.level(13), undefined);
  // spikeScale below 1.2 is raised to 1.2
  near(barGeometry({ ...o, spike: false, spikeScale: 1 }).ymax, 144);
  // a clock left over from a spike is ignored once spike is off
  const stale = barGeometry({ ...o, spike: false, clock: { phase: "live", t: Infinity, tick: 3 } });
  assert.deepEqual(stale.vals, g.vals);
});

test("spike timing helpers", () => {
  assert.equal(spikeStagger(1), 26);
  assert.equal(spikeStagger(4), 26);
  near(spikeStagger(14), 150 / 13);
  near(spikeDuration(14), 150 + SPIKE_RISE + SPIKE_STRIKE);
  assert.equal(spikeDuration(1), 190);
  assert.equal(spikeReach(0), 0.94);
  near(spikeReach(1), 0.94 + 4 / 80);
  near(spikeReach(3), 0.94 + 1 / 80);
  assert.equal(jitter(5, 0), 0.5);
  for (let i = 0; i < 14; i++) {
    for (let tick = 1; tick < 20; tick++) {
      const v = jitter(i, tick);
      assert.ok(v >= 0 && v < 1);
      assert.equal(v, jitter(i, tick));
    }
  }
  assert.deepEqual(SPIKE_REST, { phase: "rest", t: 0, tick: 0 });
});

test("barGeometry: a spike rises left to right, strikes, then jitters", () => {
  const o = { rows: BAR_SHIFT, series: [{ key: "core" }], width: 560, height: 300, warn: 150, alert: 190, spike: true };
  const stagger = spikeStagger(14);
  const rest = barGeometry({ ...o, clock: SPIKE_REST });
  assert.deepEqual(rest.vals.map((v) => v[0]), BAR_SHIFT.map((r) => r.core));

  // halfway through the first column's rise: it is midway to its goal, the last has not started
  const mid = barGeometry({ ...o, clock: { phase: "rise", t: 75, tick: 0 } });
  near(mid.vals[0][0], 62 + (0.94 * 336 - 62) * 0.5);
  assert.equal(mid.vals[13][0], 120);
  assert.deepEqual(mid.impacts, []);

  // the first column has just landed: it strikes for SPIKE_STRIKE ms
  const hit = barGeometry({ ...o, clock: { phase: "rise", t: SPIKE_RISE + 10, tick: 0 } });
  near(hit.vals[0][0], 0.94 * 336);
  assert.deepEqual(hit.impacts, [0]);
  assert.equal(hit.ceilingHit, true);
  assert.equal(hit.level(0), "alert");
  assert.equal(hit.level(13), undefined);
  const later = barGeometry({ ...o, clock: { phase: "rise", t: SPIKE_RISE + stagger + SPIKE_STRIKE - 1, tick: 0 } });
  assert.ok(later.impacts.includes(1) && !later.impacts.includes(0));

  // live: tick 0 is the landing itself, later ticks move within 3.5% either way
  const live0 = barGeometry({ ...o, clock: { phase: "live", t: Infinity, tick: 0 } });
  live0.vals.forEach((v, i) => near(v[0], spikeReach(i) * 336));
  const live5 = barGeometry({ ...o, clock: { phase: "live", t: Infinity, tick: 5 } });
  live5.vals.forEach((v, i) => {
    const goal = spikeReach(i) * 336;
    assert.ok(Math.abs(v[0] - goal) <= goal * 0.035 + 1e-9);
    assert.equal(live5.level(i), "alert"); // levels hold at the landed value
  });
  assert.deepEqual(live5.impacts, []);
});

test("barGeometry: a spike keeps the series' shares of a column", () => {
  const series = [{ key: "core" }, { key: "aux" }];
  const g = barGeometry({ rows: BAR_SHIFT, series, width: 560, height: 240, spike: true, clock: { phase: "live", t: Infinity, tick: 0 } });
  near(g.vals[0][0] / g.vals[0][1], 62 / 18);
  // an all-zero column splits its spike evenly
  const z = barGeometry({ rows: [{ a: 0, b: 0 }, { a: 4, b: 4 }], series: [{ key: "a" }, { key: "b" }], width: 560, height: 240, spike: true, clock: { phase: "live", t: Infinity, tick: 0 } });
  near(z.vals[0][0], z.vals[0][1]);
  assert.ok(z.vals[0][0] > 0);
});

test("barIndexAt maps a pointer x to a column", () => {
  const g = barGeometry({ rows: BAR_SHIFT.slice(0, 8), series: [{ key: "core" }], width: 560, height: 240 });
  assert.equal(barIndexAt(g, 5), null);
  assert.equal(barIndexAt(g, 6), 0);
  assert.equal(barIndexAt(g, 74.4), 0);
  assert.equal(barIndexAt(g, 74.6), 1);
  assert.equal(barIndexAt(g, 553.9), 7);
  assert.equal(barIndexAt(g, 554), null);
});

test("lineGeometry: fixed maximum, limit and alarm", () => {
  const g = lineGeometry({ data: lineTrace(64), series: [{ key: "link" }], width: 560, height: 340, max: 12, ticks: 12, limit: 10.5 });
  assert.equal(g.padL, 46);
  assert.equal(g.iw, 504);
  assert.equal(g.ih, 304);
  assert.equal(g.base, 314);
  assert.equal(g.top, 12);
  assert.deepEqual(g.yTicks, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(g.minor.length, 49);
  assert.equal(g.minor[0], 314);
  near(g.minor[48], 10);
  assert.deepEqual(g.cols, [46, 172, 298, 424, 550]);
  assert.deepEqual(g.crossX, [77.5, 140.5, 203.5, 266.5, 329.5, 392.5, 455.5, 518.5]);
  assert.equal(g.every, 10);
  assert.equal(g.tripped, true);
  near(g.y(10.5), 48);
  assert.equal(g.y(40), 10); // values past the maximum are clamped to the top
  assert.ok(linePath(g.lines[0], "linear").startsWith("M46.0,306.4L54.0,305.9L62.0,304.1L70.0,301.1L78.0,296.3L86.0,289.7L94.0,281.6"));
  assert.equal(lineGeometry({ data: lineTrace(64), series: [{ key: "link" }], width: 560, height: 340, max: 12, limit: 11.9 }).tripped, false);
});

test("lineGeometry: round maximum over the data, two series", () => {
  const g = lineGeometry({ data: LINE_MONTHS, series: [{ key: "sync" }, { key: "field" }], width: 560, height: 260, ticks: 4 });
  assert.equal(g.top, 100); // 71 * 1.05 rounds up to 100
  assert.deepEqual(g.yTicks, [0, 25, 50, 75, 100]);
  assert.equal(g.minor.length, 17);
  assert.equal(g.tripped, false);
  assert.deepEqual(
    g.lines.map((p) => linePath(p, "natural")),
    [
      "M46.0,142.2C79.6,133.9 113.2,117.5 146.8,117.5C180.4,117.5 214.0,128.7 247.6,128.7C281.2,128.7 314.8,92.9 348.4,92.9C382.0,92.9 415.6,104.1 449.2,104.1C482.8,104.1 516.4,84.7 550.0,75.0",
      "M46.0,171.3C79.6,166.8 113.2,161.9 146.8,157.8C180.4,153.7 214.0,146.6 247.6,146.6C281.2,146.6 314.8,153.4 348.4,153.4C382.0,153.4 415.6,140.3 449.2,135.4C482.8,130.6 516.4,128.0 550.0,124.2",
    ],
  );
  // the limit lifts the scale even when no value reaches it
  assert.equal(lineGeometry({ data: LINE_MONTHS, series: [{ key: "sync" }], width: 560, height: 260, limit: 180 }).top, 200);
});

test("lineGeometry: step curves over the sample traces", () => {
  const every4 = lineTrace(64).filter((_, i) => i % 4 === 0);
  const g = lineGeometry({ data: every4, series: [{ key: "ref" }], width: 560, height: 260, ticks: 5 });
  assert.equal(g.top, 10);
  assert.equal(g.every, 3);
  assert.equal(
    linePath(g.lines[0], "step"),
    "M46.0,144.4H62.8V125.4H96.4V111.7H130.0V107.0H163.6V112.1H197.2V124.9H230.8V140.4H264.4V153.1H298.0V158.3H331.6V153.8H365.2V139.9H398.8V120.9H432.4V101.8H466.0V88.2H499.6V83.5H533.2V88.8H550.0",
  );
  const h = lineGeometry({ data: lineTrace(24), series: [{ key: "link" }], width: 560, height: 200 });
  assert.equal(h.top, 20);
  assert.deepEqual(h.yTicks.map(formatLineValue), ["0", "3.3", "6.7", "10", "13.3", "16.7", "20"]);
  assert.equal(
    linePath(h.lines[0], "step"),
    "M46.0,171.5H57.0V170.1H78.9V165.0H100.8V155.5H122.7V141.4H144.6V122.2H166.5V97.8H188.4V78.9H210.3V91.4H232.3V93.8H254.2V96.8H276.1V93.6H298.0V87.1H319.9V87.1H341.8V87.1H363.7V121.5H385.7V121.5H407.6V124.0H429.5V161.5H451.4V167.9H473.3V154.7H495.2V159.9H517.1V165.0H539.0V164.6H550.0",
  );
});
