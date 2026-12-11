import test from "node:test";
import assert from "node:assert/strict";
import {
  BARS,
  COLUMNS,
  CONNECTORS_IDS,
  CONNECTORS_ORDER,
  CONNECTORS_SWEEP_MS,
  CONNECTORS_TOTAL,
  SKEW,
  WIRING,
  barsOf,
  borderLinePlate,
  connectorsAutoplayFrame,
  connectorsPreset,
  inWallOrder,
  shownLabels,
  shownTraces,
  wallUnit,
} from "../js/lib/connectors.js";

test("the wall has 95 connectors and a 2652 ms sweep", () => {
  assert.equal(CONNECTORS_TOTAL, 95);
  assert.equal(BARS.length, 95);
  assert.equal(CONNECTORS_SWEEP_MS, 2652);
  assert.equal(new Set(CONNECTORS_IDS).size, 95);
});

test("column c leaves two slots open for the BORDER-LINE plate", () => {
  const c = COLUMNS.find((col) => col.id === "c");
  const ids = barsOf(c).map((b) => b.id);
  assert.equal(ids.length, 10);
  assert.ok(!ids.includes("c6") && !ids.includes("c7"));
});

test("bar geometry: rising bars start low, skew follows the slope, delays run by column then row", () => {
  const byId = new Map(BARS.map((b) => [b.id, b]));
  const a0 = byId.get("a0");
  assert.deepEqual([a0.x, a0.y, a0.band, a0.delay, a0.code], [-6, -34, -34, 0, "R-0301"]);
  assert.equal(a0.skew.toFixed(2), "17.77");
  const b2 = byId.get("b2");
  assert.deepEqual([b2.x, b2.y, b2.band, b2.delay, b2.code], [124, 117, 92, 262, "E15"]);
  assert.equal(b2.skew, -SKEW);
  const g1 = byId.get("g1");
  assert.deepEqual([g1.y, g1.skew, g1.delay, g1.code], [430, 0, 1166, "MTA-042"]);
  assert.equal(byId.get("h0").code, "KS-02351");
});

test("wall order runs column by column from the left, top to bottom", () => {
  assert.deepEqual(CONNECTORS_ORDER.slice(0, 3), ["a0", "a1", "a2"]);
  assert.equal(CONNECTORS_ORDER.at(-1), "k11");
  // f and g share a sweep step; f is further left
  const at = (id) => CONNECTORS_ORDER.indexOf(id);
  assert.ok(at("e7") < at("f0") && at("f1") < at("g0") && at("g1") < at("h0"));
  assert.deepEqual([...CONNECTORS_ORDER].sort(), [...CONNECTORS_IDS].sort());
});

test("presets", () => {
  assert.equal(connectorsPreset("standby").length, 95);
  assert.equal(connectorsPreset("contact").length, 84);
  assert.equal(connectorsPreset("critical").length, 62);
  const berserk = connectorsPreset("berserk");
  assert.equal(berserk.length, 13 + 10 + 6 + 3);
  assert.ok(berserk.every((id) => "abcd".includes(id[0])));
  const critical = new Set(connectorsPreset("critical"));
  assert.ok(!critical.has("j0") && !critical.has("k0") && !critical.has("g1") && critical.has("g0"));
  // a fresh array every time
  assert.notEqual(connectorsPreset("standby"), connectorsPreset("standby"));
});

test("wiring: counts and the filters behind traces, absolute-lines and labels", () => {
  assert.equal(WIRING.traces.length, 69);
  assert.equal(WIRING.labels.length, 73);
  assert.equal(WIRING.traces[0].d, "M187.95999999999998 -10 V530");
  const red = WIRING.traces.filter((t) => t.tone === "red").length;
  assert.equal(red, 4);
  assert.equal(shownTraces().length, 69);
  assert.equal(shownTraces({ traces: false }).length, red);
  assert.equal(shownTraces({ absoluteLines: false }).length, 69 - red);
  assert.equal(shownLabels({ labels: "none" }).length, 0);
  assert.equal(shownLabels().length, 73);
  assert.equal(shownLabels({ absoluteLines: false }).length, 70);
  assert.ok(shownLabels({ labels: "codes" }).every((l) => l.kind === "code" || l.kind === "num"));
});

test("units and the plate position", () => {
  assert.equal(wallUnit(-6), "-0.60cqw");
  assert.equal(wallUnit(118), "11.80cqw");
  const p = borderLinePlate();
  assert.equal(wallUnit(p.x), "22.20cqw");
  assert.equal(wallUnit(p.y), "27.88cqw");
  assert.equal(p.skew.toFixed(2), "-17.77");
});

test("autoplay: rest, sever in order, rest severed, seat in order, loop", () => {
  const target = ["b1", "a1", "a0"];
  const opts = { stepMs: 100, holdMs: 200, severedHoldMs: 100 }; // rest 2, dark 1, period 9
  const at = (tick, o = opts) => connectorsAutoplayFrame(target, tick, o);
  assert.deepEqual(inWallOrder(target), ["a0", "a1", "b1"]);
  assert.deepEqual(at(0), ["a0", "a1", "b1"]);
  assert.deepEqual(at(1), ["a0", "a1", "b1"]);
  assert.deepEqual(at(2), ["a1", "b1"]);
  assert.deepEqual(at(3), ["b1"]);
  assert.deepEqual(at(4), []);
  assert.deepEqual(at(5), []);
  assert.deepEqual(at(6), ["a0"]);
  assert.deepEqual(at(7), ["a0", "a1"]);
  assert.deepEqual(at(8), ["a0", "a1", "b1"]);
  assert.deepEqual(at(9), at(0));
  assert.deepEqual(at(11), at(2));
  assert.deepEqual(at(4, { ...opts, running: false }), ["a0", "a1", "b1"]);
});

test("autoplay defaults: 43 resting steps before the first connector severs", () => {
  const target = connectorsPreset("standby");
  assert.equal(connectorsAutoplayFrame(target, 42).length, 95);
  assert.equal(connectorsAutoplayFrame(target, 43).length, 94);
  assert.equal(connectorsAutoplayFrame(target, 43)[0], "a1");
});
