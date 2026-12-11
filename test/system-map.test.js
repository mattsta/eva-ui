import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SYSTEM_MAP_STEP_MS,
  SYSTEM_MAP_PACKET_STEPS,
  SYSTEM_MAP_FLICKER_STEPS,
  barPoints,
  breachBlocks,
  exitPoint,
  f1,
  facing,
  fileBlock,
  fileLines,
  fit,
  framePoints,
  hash,
  layoutClusters,
  layoutTriad,
  linkLabelBox,
  linkState,
  nameOf,
  nodeAriaLabel,
  packetAt,
  resolveLayout,
  resultChip,
  ring,
  severedPoints,
  shownStatus,
  slabPoints,
  slabSize,
  slabText,
  statusChanges,
  systemMapAriaLabel,
  systemMapBars,
  systemMapCascadeArrivals,
  systemMapCascadeAt,
  systemMapCascadeElapsed,
  systemMapCascadeOrigin,
  systemMapClock,
  systemMapFail,
  systemMapFleet,
  systemMapKubernetes,
  systemMapLayout,
  systemMapTriad,
  verdictPlate,
} from "../js/lib/system-map.js";

const byId = (layout) => new Map(layout.placed.map((p) => [p.node.id, p]));
const boxOf = (p, pad = 0) => ({ l: p.x - p.w / 2 - pad, t: p.y - p.h / 2 - pad, r: p.x + p.w / 2 + pad, b: p.y + p.h / 2 + pad });
const overlaps = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

test("f1 rounds to one decimal", () => {
  assert.equal(f1(1.25), 1.3);
  assert.equal(f1(-0.04), -0);
  assert.equal(f1(12), 12);
});

test("slabPoints cuts the named corners", () => {
  const base = { x: 50, y: 20, w: 100, h: 40, cut: 10 };
  assert.equal(slabPoints({ ...base, cuts: [] }), "0,0 100,0 100,40 0,40");
  assert.equal(slabPoints({ ...base, cuts: ["tl"] }), "0,10 10,0 100,0 100,40 0,40");
  assert.equal(slabPoints({ ...base, cuts: ["bl", "br"] }), "0,0 100,0 100,30 90,40 10,40 0,30");
});

test("facing picks the corners towards a direction", () => {
  assert.deepEqual(facing(0, 0), ["br"]);
  assert.deepEqual(facing(0, 10), ["bl", "br"]);
  assert.deepEqual(facing(0, -10), ["tl", "tr"]);
  assert.deepEqual(facing(10, 1), ["tr", "br"]);
  assert.deepEqual(facing(-10, 1), ["tl", "bl"]);
  assert.deepEqual(facing(5, 5), ["br"]);
  assert.deepEqual(facing(5, -5), ["tr"]);
  assert.deepEqual(facing(-5, 5), ["bl"]);
  assert.deepEqual(facing(-5, -5), ["tl"]);
});

test("exitPoint leaves the box on the edge facing the target", () => {
  const box = { x: 0, y: 0, w: 100, h: 40 };
  assert.deepEqual(exitPoint(box, { x: 200, y: 0 }), { x: 50, y: 0 });
  assert.deepEqual(exitPoint(box, { x: 0, y: -200 }), { x: 0, y: -20 });
  // a target inside the box is its own exit point
  assert.deepEqual(exitPoint(box, { x: 10, y: 5 }), { x: 10, y: 5 });
  const p = exitPoint(box, { x: 100, y: 100 });
  assert.equal(p.y, 20);
  assert.equal(p.x, 20);
});

test("barPoints draws a straight or slanted bar", () => {
  assert.equal(barPoints({ x: 0, y: 0 }, { x: 10, y: 0 }, 2), "0,2 10,2 10,-2 0,-2");
  assert.equal(barPoints({ x: 0, y: 0 }, { x: 10, y: 0 }, 2, 1, 3), "1,2 7,2 10,-2 0,-2");
  // zero length does not divide by zero
  assert.ok(!barPoints({ x: 1, y: 1 }, { x: 1, y: 1 }, 2).includes("NaN"));
});

test("hash is FNV-1a", () => {
  assert.equal(hash(""), 2166136261);
  assert.equal(hash("a"), 0xe40c292c);
  assert.equal(hash("foobar"), 0xbf9cf968);
});

test("nameOf and fit", () => {
  assert.equal(nameOf({ id: "a", label: "CORTEX", code: "2" }), "CORTEX·2");
  assert.equal(nameOf({ id: "a", label: "TRIAD" }), "TRIAD");
  assert.equal(fit("ABCDEFGHIJ", 100, 10), "ABCDEFGHIJ");
  assert.equal(fit("ABCDEFGHIJ", 25, 10), "ABCD…");
  assert.equal(fit("ABCDEFGHIJ", 1, 10), "AB…");
});

test("resolveLayout: explicit, triad, clusters, ring", () => {
  const n = (id, group) => ({ id, label: id, group });
  assert.equal(resolveLayout({ nodes: [n("a"), n("b")], layout: "triad" }), "triad");
  assert.equal(resolveLayout({ nodes: [n("a"), n("b"), n("c"), n("x")], center: "x" }), "triad");
  assert.equal(resolveLayout({ nodes: [n("a"), n("b"), n("c")], layout: "auto" }), "triad");
  assert.equal(resolveLayout({ nodes: [n("a", "g"), n("b"), n("c")] }), "clusters");
  assert.equal(resolveLayout({ nodes: [n("a"), n("b")] }), "ring");
  assert.equal(resolveLayout({ nodes: [n("a"), n("b"), n("c"), n("d")] }), "ring");
});

test("layoutTriad: slots counter-clockwise from the lower right", () => {
  const L = layoutTriad(systemMapTriad(), false);
  assert.equal(L.kind, "triad");
  assert.deepEqual(L.vb, { x: 0, y: 0, w: 720, h: 400 });
  const p = byId(L);
  assert.ok(p.get("thalamus").x > 360 && p.get("thalamus").y > 200);
  assert.ok(p.get("cortex").x === 360 && p.get("cortex").y < 200);
  assert.ok(p.get("medulla").x < 360 && p.get("medulla").y > 200);
  assert.deepEqual(p.get("thalamus").cuts, ["tl"]);
  assert.deepEqual(p.get("cortex").cuts, ["bl", "br"]);
  assert.deepEqual(p.get("medulla").cuts, ["tr"]);
  assert.equal(p.get("medulla").verdictSide, "left");
  assert.equal(p.get("triad").core, true);
  assert.equal(L.placed.at(-1).node.id, "triad");
  assert.equal(L.bar, 4.2);
  assert.equal(L.file.max, 6);
});

test("layoutTriad: compact is shorter, and extra nodes are dropped", () => {
  const data = systemMapTriad();
  const L = layoutTriad({ ...data, nodes: [...data.nodes, { id: "x", label: "X" }] }, true);
  assert.equal(L.vb.h, 244);
  assert.equal(L.placed.length, 4);
  assert.equal(L.bar, 3.6);
  assert.equal(L.file.max, 4);
});

test("slabSize shrinks as the map grows", () => {
  assert.deepEqual(slabSize(12), { w: 96, h: 40, fs: 13 });
  assert.deepEqual(slabSize(24), { w: 84, h: 34, fs: 12 });
  assert.deepEqual(slabSize(25), { w: 74, h: 30, fs: 11 });
});

test("ring: members clear the hub and each other", () => {
  const hub = { x: 0, y: 0, w: 100, h: 40 };
  const size = { w: 80, h: 30 };
  assert.deepEqual(ring(hub, 0, size, 0, 1), []);
  const one = ring(hub, 1, size, 0, 0);
  assert.equal(one.length, 1);
  assert.ok(one[0].x > 0 && Math.abs(one[0].y) < 1e-9);
  const pts = ring(hub, 8, size, -Math.PI / 2, Math.PI * 2);
  const boxes = pts.map((p) => boxOf({ ...p, ...size }));
  for (let i = 0; i < boxes.length; i++) {
    assert.ok(!overlaps(boxes[i], boxOf(hub)));
    for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlaps(boxes[i], boxes[j]));
  }
  // a full circle starts opposite `around` and does not repeat its first point
  assert.ok(Math.abs(pts[0].x) < 1e-6 && pts[0].y > 0);
  assert.ok(Math.abs(pts[4].x) < 1e-6 && pts[4].y < 0);
});

test("layoutClusters: kubernetes matches the upstream drawing", () => {
  const data = systemMapKubernetes();
  const L = systemMapLayout(data);
  assert.equal(L.kind, "clusters");
  // the viewBox the upstream docs page renders for the same data
  assert.deepEqual([f1(L.vb.x), f1(L.vb.y), f1(L.vb.w), f1(L.vb.h)], [-454, -410.3, 908, 699.7]);
  assert.equal(L.frames.length, 4);
  assert.deepEqual(L.frames.map((f) => f.label), ["NODE-A · ZONE A", "NODE-B · ZONE B", "NODE-C · ZONE C", "NODE-D · ZONE D"]);
  assert.equal(L.placed.length, data.nodes.length);
  assert.equal(L.placed.at(-1).node.id, "cp");
  assert.equal(L.placed.at(-1).core, true);
  // no two slabs overlap
  const boxes = L.placed.map((p) => boxOf(p));
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlaps(boxes[i], boxes[j]), `${i} overlaps ${j}`);
  // hubs are larger than their members
  const p = byId(L);
  assert.ok(p.get("node-a").w > p.get("node-a/api-7F9C").w);
});

test("layoutClusters: fleet matches the upstream viewBox", () => {
  const L = systemMapLayout(systemMapFleet(["relay-east"]));
  assert.deepEqual([f1(L.vb.x), f1(L.vb.y), f1(L.vb.w), f1(L.vb.h)], [-503.2, -440.9, 1006.4, 764.1]);
  assert.equal(L.frames[0].label, "NORTH · R1");
  assert.equal(L.frames[0].right, true);
  assert.equal(L.frames[3].right, false);
});

test("layoutClusters: undeclared groups, ungrouped nodes, minimum width", () => {
  const L = layoutClusters(
    {
      nodes: [
        { id: "a", label: "A", group: "x" },
        { id: "b", label: "B", group: "x" },
        { id: "c", label: "C" },
      ],
    },
    false,
    "clusters",
  );
  assert.equal(L.placed.length, 3);
  assert.deepEqual(L.frames.map((f) => f.label), ["X"]);
  assert.equal(L.vb.w, 640);
  assert.equal(L.file.max, 5);
  assert.equal(layoutClusters({ nodes: [] }, true, "clusters").file.max, 3);
  // an empty map still has a finite frame
  const empty = systemMapLayout({ nodes: [] });
  assert.equal(empty.kind, "ring");
  assert.ok(Object.values(empty.vb).every(Number.isFinite));
});

test("layoutClusters ring mode: one ring, slabs face the centre", () => {
  const nodes = Array.from({ length: 6 }, (_, i) => ({ id: `n${i}`, label: `N${i}` }));
  const L = systemMapLayout({ nodes: [...nodes, { id: "c", label: "CORE" }], center: "c", layout: "ring" });
  assert.equal(L.kind, "ring");
  assert.equal(L.frames.length, 0);
  const p = byId(L);
  // the first node sits straight below the centre and cuts its top corners
  assert.ok(Math.abs(p.get("n0").x) < 1e-6 && p.get("n0").y > 0);
  assert.deepEqual(p.get("n0").cuts, ["tl", "tr"]);
  assert.deepEqual(p.get("n3").cuts, ["bl", "br"]);
  assert.deepEqual([p.get("c").x, p.get("c").y, p.get("c").w, p.get("c").h], [0, 0, 150, 44]);
});

test("framePoints cuts two corners", () => {
  assert.equal(framePoints({ x: 0, y: 0, w: 100, h: 50 }), "0,0 90,0 100,10 100,50 10,50 0,40");
});

test("linkState: fail beats offline beats warn", () => {
  assert.equal(linkState(undefined, "ok", "ok"), "ok");
  assert.equal(linkState("warn", "ok", "ok"), "warn");
  assert.equal(linkState(undefined, "warn", "ok"), "ok");
  assert.equal(linkState("offline", "ok", "ok"), "offline");
  assert.equal(linkState("warn", "ok", "offline"), "offline");
  assert.equal(linkState("offline", "fail", "ok"), "severed");
  assert.equal(linkState("fail", "ok", "ok"), "severed");
});

test("systemMapBars routes links between placed nodes", () => {
  const data = systemMapTriad("berserk");
  const L = systemMapLayout(data);
  const bars = systemMapBars(L, [...data.links, { from: "cortex", to: "nowhere" }]);
  assert.equal(bars.length, 3);
  assert.deepEqual(bars.map((b) => b.state), ["ok", "ok", "severed"]);
  assert.equal(bars[0].key, "thalamus>triad#0");
  assert.equal(bars[0].hw, 4.2 * 3);
  // the visible run ends on the centre plate's edge
  const core = byId(L).get("triad");
  assert.ok(Math.abs(bars[1].vis.b.y - (core.y - core.h / 2)) < 1e-9);
  for (const b of bars) assert.ok(b.phase >= 0 && b.phase < SYSTEM_MAP_PACKET_STEPS + 4);
  // weight defaults: 3 into the core, 2 elsewhere
  const k = systemMapLayout(systemMapKubernetes([]));
  const [toCore, plain] = systemMapBars(k, [{ from: "cp", to: "node-a" }, { from: "node-a", to: "node-b" }]);
  assert.equal(toCore.hw, 2.2 * 3);
  assert.equal(plain.hw, 2.2 * 2);
  assert.deepEqual(systemMapBars(k), []);
});

test("severedPoints: two stubs matching the upstream drawing", () => {
  const data = systemMapTriad("berserk");
  const L = systemMapLayout(data);
  const bar = systemMapBars(L, data.links)[2];
  const [near, far] = severedPoints(bar, L.kind);
  assert.equal(near.split(" ").length, 4);
  assert.equal(far.split(" ").length, 4);
  assert.notEqual(near, far);
  // the near stub starts at the failed slab's centre
  const m = byId(L).get("medulla");
  const xs = near.split(" ").map((p) => p.split(",").map(Number));
  assert.ok(xs.some(([x, y]) => Math.hypot(x - m.x, y - m.y) <= bar.hw + 0.1));
});

test("packetAt steps along live bars only", () => {
  const data = systemMapTriad();
  const L = systemMapLayout(data);
  const bar = { ...systemMapBars(L, data.links)[0], phase: 0 };
  const cycle = SYSTEM_MAP_PACKET_STEPS + 4;
  const seen = [];
  for (let c = 0; c < cycle * 2; c += 2) seen.push(packetAt(bar, c));
  assert.equal(seen.filter(Boolean).length, SYSTEM_MAP_PACKET_STEPS);
  assert.ok(seen.slice(SYSTEM_MAP_PACKET_STEPS).every((p) => p === null));
  // two clock steps per packet step
  assert.deepEqual(packetAt(bar, 0), packetAt(bar, 1));
  assert.notDeepEqual(packetAt(bar, 0), packetAt(bar, 2));
  // moves from → to
  const d = (p) => Math.hypot(p.x + p.size / 2 - bar.vis.a.x, p.y + p.size / 2 - bar.vis.a.y);
  assert.ok(d(seen[0]) < d(seen[1]));
  assert.ok(Math.abs(seen[0].size - bar.hw * 1.1) < 1e-9);
  assert.equal(packetAt({ ...bar, state: "severed" }, 0), null);
  assert.equal(packetAt({ ...bar, state: "offline" }, 0), null);
  // amber bars skip every other cycle
  const warn = { ...bar, state: "warn" };
  assert.ok(packetAt(warn, 0));
  assert.equal(packetAt(warn, cycle * 2), null);
  assert.ok(packetAt(warn, cycle * 4));
});

test("linkLabelBox sits mid-bar", () => {
  const bar = { link: { label: "REPL" }, vis: { a: { x: 0, y: 0 }, b: { x: 100, y: 20 } } };
  const b = linkLabelBox(bar);
  assert.equal(b.tx, 50);
  assert.equal(b.y, 3);
  assert.equal(b.h, 14);
  assert.ok(Math.abs(b.w - (4 * 9 * 0.62 + 8)) < 1e-9);
  assert.equal(linkLabelBox({ ...bar, link: {} }), null);
});

test("slabText: value only when the slab is tall enough", () => {
  const L = systemMapLayout(systemMapTriad());
  const t = slabText(byId(L).get("thalamus"), "triad");
  assert.equal(t.big, true);
  assert.equal(t.hasValue, true);
  assert.equal(t.valueFs, 12);
  assert.ok(t.valueY > t.labelY);
  const small = { node: { id: "a", label: "A", value: "1%" }, x: 0, y: 0, w: 74, h: 20, fs: 11, cuts: ["br"] };
  const u = slabText(small, "clusters");
  assert.equal(u.hasValue, false);
  assert.ok(Math.abs(u.labelY - 11 * 0.36) < 1e-9);
  assert.equal(u.valueFs, 8.5);
});

test("breachBlocks stay inside the slab and off the label band", () => {
  const p = byId(systemMapLayout(systemMapTriad("berserk"))).get("medulla");
  const blocks = breachBlocks(p);
  assert.equal(blocks.length, 9);
  assert.deepEqual(blocks, breachBlocks(p));
  for (const b of blocks) {
    assert.ok(b.x >= p.x - p.w / 2 && b.x + b.w <= p.x + p.w / 2 + 1e-9);
    assert.ok(b.y >= p.y - p.h / 2 && b.y + b.h <= p.y + p.h / 2);
  }
});

test("verdictPlate and resultChip geometry", () => {
  const p = byId(systemMapLayout(systemMapTriad())).get("medulla");
  const v = verdictPlate(p, "reject", false);
  assert.equal(v.x + v.w + 8, p.x - p.w / 2);
  assert.deepEqual(v.glyphs.map((g) => g.text), ["否", "決"]);
  assert.deepEqual([v.w, v.h, v.fs], [30, 66, 20]);
  const r = verdictPlate({ ...p, verdictSide: "right" }, "approve", true);
  assert.equal(r.x, p.x + p.w / 2 + 8);
  assert.deepEqual([r.w, r.h, r.fs], [26, 50, 16]);
  const c = resultChip(706, 66, "可決 3/3", 13);
  assert.equal(f1(c.x + c.w), 706);
  assert.equal(f1(c.w), 76.8);
  assert.equal(f1(c.h), 24.7);
  assert.equal(resultChip(0, 0, "A", 12).w, 56);
});

test("nodeAriaLabel reads name, status, verdict, value", () => {
  assert.equal(
    nodeAriaLabel({ id: "m", label: "MEDULLA", code: "3", status: "fail", verdict: "reject", value: "NO CARRIER" }),
    "MEDULLA·3, failed, reject, NO CARRIER",
  );
  assert.equal(nodeAriaLabel({ id: "t", label: "TRIAD" }), "TRIAD, nominal");
});

test("shownStatus flickers on even steps, for a few steps, only when live", () => {
  const fl = { from: "ok", at: 100 };
  assert.equal(shownStatus("fail", undefined, 100, true), "fail");
  assert.equal(shownStatus("fail", fl, 100, false), "fail");
  assert.deepEqual(
    Array.from({ length: SYSTEM_MAP_FLICKER_STEPS + 2 }, (_, i) => shownStatus("fail", fl, 100 + i, true)),
    ["ok", "fail", "ok", "fail", "ok", "fail", "fail", "fail"],
  );
  assert.equal(shownStatus("fail", fl, 99, true), "fail");
});

test("statusChanges notes changed nodes, not new ones", () => {
  const first = statusChanges([{ id: "a", label: "A" }, { id: "b", label: "B", status: "warn" }], {}, 5);
  assert.deepEqual(first.status, { a: "ok", b: "warn" });
  assert.deepEqual(first.changed, {});
  const second = statusChanges(
    [{ id: "a", label: "A", status: "fail" }, { id: "b", label: "B", status: "warn" }, { id: "c", label: "C" }],
    first.status,
    9,
  );
  assert.deepEqual(second.changed, { a: { from: "ok", at: 9 } });
  assert.deepEqual(second.status, { a: "fail", b: "warn", c: "ok" });
});

test("fileLines: plate lines, or the selected node's readout", () => {
  const data = systemMapTriad();
  assert.deepEqual(fileLines(undefined, data.plate).map((l) => l.text), [
    "CODE : 204",
    "FILE : TRIAD_SYS",
    "EXTENSION : 4004",
    "EX_MODE : OFF",
    "PRIORITY : AAA",
  ]);
  assert.equal(fileLines(undefined, data.plate)[0].strong, true);
  assert.deepEqual(fileLines(data.nodes[0], data.plate).map((l) => l.text), [
    "NODE : THALAMUS·1",
    "KIND : CHAMBER",
    "STATUS : NOMINAL",
    "VERDICT : APPROVE",
    "VALUE : LOAD 22%",
    "ROLE : SENSORY RELAY",
    "CYCLE : 4.1 MS",
  ]);
  assert.deepEqual(fileLines({ id: "x", label: "X" }, undefined).map((l) => l.text), ["NODE : X", "STATUS : NOMINAL"]);
  assert.deepEqual(fileLines(undefined, undefined), []);
});

test("fileBlock caps the lines and enlarges the first", () => {
  const file = { x: 14, y: 24, fs: 10, max: 2, width: 200 };
  const lines = ["A", "B", "C", "D"].map((text, i) => ({ k: String(i), text, strong: i === 0 }));
  const out = fileBlock(file, lines);
  assert.equal(out.length, 3);
  assert.deepEqual(out.map((l) => l.fs), [14.5, 10, 10]);
  assert.deepEqual(out.map((l) => f1(l.y)), [24, 41.2, 53.4]);
  assert.deepEqual(out.map((l) => l.strong), [true, false, false]);
  assert.equal(fileBlock({ ...file, width: 30 }, [{ k: "a", text: "ABCDEFGHIJ" }])[0].text, "AB…");
});

test("systemMapAriaLabel", () => {
  assert.equal(systemMapAriaLabel(systemMapTriad()), "System map 決議");
  assert.equal(systemMapAriaLabel({ nodes: [{ id: "a", label: "A" }] }), "System map, 1 nodes");
});

test("systemMapFail: fail, reject, and a failed hub darkens its group", () => {
  const data = {
    nodes: [
      { id: "h", label: "H", group: "g", hub: true, verdict: "approve" },
      { id: "m", label: "M", group: "g" },
      { id: "first", label: "F", group: "k" },
      { id: "second", label: "S", group: "k" },
      { id: "o", label: "O" },
    ],
  };
  assert.equal(systemMapFail(data, []), data);
  const a = systemMapFail(data, ["h"]);
  assert.deepEqual(a.nodes.map((n) => n.status), ["fail", "offline", undefined, undefined, undefined]);
  assert.equal(a.nodes[0].verdict, "reject");
  // a non-hub member fails alone
  assert.deepEqual(systemMapFail(data, ["m"]).nodes.map((n) => n.status), [undefined, "fail", undefined, undefined, undefined]);
  // without hub: true the first member is the hub
  assert.deepEqual(systemMapFail(data, ["first"]).nodes.map((n) => n.status), [undefined, undefined, "fail", "offline", undefined]);
  assert.equal(systemMapFail(data, ["o"]).nodes[4].verdict, undefined);
  // the input is not mutated
  assert.equal(data.nodes[0].status, undefined);
});

test("systemMapTriad: alert levels and votes", () => {
  const standby = systemMapTriad();
  assert.equal(standby.layout, "triad");
  assert.equal(standby.center, "triad");
  assert.deepEqual(standby.nodes.map((n) => n.id), ["thalamus", "cortex", "medulla", "triad"]);
  assert.deepEqual(standby.nodes.slice(0, 3).map((n) => n.value), ["LOAD 22%", "LOAD 18%", "LOAD 26%"]);
  assert.deepEqual(standby.plate.result, { label: "可決 3/3", tone: "ok" });
  assert.equal(standby.plate.lines[2], "EX_MODE : OFF");
  assert.deepEqual(standby.links, [
    { from: "thalamus", to: "triad", weight: 3 },
    { from: "cortex", to: "triad", weight: 3 },
    { from: "medulla", to: "triad", weight: 3 },
  ]);
  assert.equal(systemMapTriad("critical").nodes[1].status, "warn");
  const berserk = systemMapTriad("berserk");
  assert.equal(berserk.nodes[2].status, "fail");
  assert.equal(berserk.nodes[2].verdict, "reject");
  assert.equal(berserk.nodes[2].value, "NO CARRIER");
  assert.deepEqual(berserk.plate.result, { label: "否決 1/3", tone: "fail" });
  assert.equal(berserk.plate.lines[2], "EX_MODE : ON");
  const two = systemMapTriad("contact", ["thalamus", "cortex"]);
  assert.deepEqual(two.nodes.slice(0, 3).map((n) => n.status), ["fail", "fail", "ok"]);
  assert.deepEqual(two.nodes.slice(0, 3).map((n) => n.value), ["NO CARRIER", "NO CARRIER", "LOAD 57%"]);
  assert.deepEqual(two.plate.result, { label: "否決 2/3", tone: "fail" });
});

test("systemMapKubernetes: one worker down by default", () => {
  const k = systemMapKubernetes();
  assert.equal(k.nodes.length, 1 + 4 + 17);
  assert.equal(k.links.length, 4 + 17 + 1);
  assert.equal(k.center, "cp");
  const s = Object.fromEntries(k.nodes.map((n) => [n.id, n.status]));
  assert.equal(s["node-c"], "fail");
  assert.equal(s["node-c/pg-0"], "offline");
  assert.equal(s["node-b/worker-A13F"], "warn");
  assert.equal(s["node-d/batch-6612"], "idle");
  assert.equal(k.nodes.filter((n) => n.status === "offline").length, 4);
  assert.deepEqual(k.links.at(-1), { from: "node-c/pg-0", to: "node-d/pg-1", weight: 1, label: "REPL" });
  assert.deepEqual(k.groups[2], { id: "node-c", label: "NODE-C", code: "ZONE C" });
  assert.equal(k.nodes.find((n) => n.id === "node-b").meta[0], "ZONE : K4-B");
  assert.equal(k.nodes.find((n) => n.id === "node-a/dns-0D3E").meta[0], "NAMESPACE : KUBE-SYSTEM");
  assert.ok(systemMapKubernetes([]).nodes.every((n) => n.status !== "fail" && n.status !== "offline"));
});

test("systemMapFleet: sample fleet and generated fleets", () => {
  const f = systemMapFleet();
  assert.equal(f.nodes.length, 1 + 4 + 20);
  assert.equal(f.plate.code, "FLT-20");
  assert.equal(f.plate.lines[1], "UNITS : 20 · RELAYS : 4");
  assert.equal(f.links.find((l) => l.to === "relay-east").label, "38 MS");
  assert.equal(f.links.find((l) => l.to === "K4-15").status, "warn");
  assert.equal(f.links.find((l) => l.to === "K4-23").status, "offline");
  assert.equal(f.nodes.find((n) => n.id === "K4-23").meta[1], "LINK : LOST");
  assert.equal(f.nodes.find((n) => n.id === "relay-south").label, "RELAY S");
  const lost = systemMapFleet(["relay-east"]);
  assert.equal(lost.nodes.find((n) => n.id === "relay-east").status, "fail");
  assert.equal(lost.nodes.filter((n) => n.group === "east" && n.status === "offline").length, 6);

  const g = systemMapFleet([], {});
  assert.equal(g.groups.length, 6);
  assert.equal(g.nodes.filter((n) => n.kind === "vehicle").length, 40);
  assert.ok(g.nodes.every((n) => (n.status ?? "ok") === "ok"));
  assert.equal(g.nodes.find((n) => n.kind === "vehicle").id, "K4-101");
  const sizes = systemMapFleet([], { regions: 3, units: 8 }).nodes.filter((n) => n.kind === "relay").map((n) => n.value);
  assert.deepEqual(sizes, ["3 UNITS", "3 UNITS", "2 UNITS"]);
  assert.equal(systemMapFleet([], { regions: 99, units: 1 }).groups.length, 8);
  assert.equal(systemMapFleet([], { regions: 0, units: 0 }).nodes.filter((n) => n.kind === "vehicle").length, 2);
});

test("clock helpers", () => {
  assert.equal(SYSTEM_MAP_STEP_MS, 70);
  assert.equal(systemMapClock(0), 0);
  assert.equal(systemMapClock(139), 1);
  assert.equal(systemMapClock(140), 2);
  assert.equal(systemMapCascadeElapsed(0), 0);
  assert.equal(systemMapCascadeElapsed(139), 70);
  assert.equal(systemMapCascadeElapsed(2499), 2450);
  assert.equal(systemMapCascadeElapsed(2520), 2500);
  assert.equal(systemMapCascadeElapsed(999, 500), 500);
});

test("systemMapCascadeOrigin: option, first relay, first node", () => {
  assert.equal(systemMapCascadeOrigin(systemMapFleet()), "relay-north");
  assert.equal(systemMapCascadeOrigin(systemMapFleet(), { origin: "hub" }), "hub");
  assert.equal(systemMapCascadeOrigin(systemMapKubernetes()), "cp");
  assert.equal(systemMapCascadeOrigin({ nodes: [] }), undefined);
});

test("systemMapCascadeArrivals: the wave reaches every linked node on schedule", () => {
  const data = systemMapFleet();
  const at = systemMapCascadeArrivals(data);
  assert.equal(at.size, data.nodes.length);
  assert.equal(at.get("relay-north"), 0);
  assert.ok(Math.abs(Math.max(...at.values()) - 2200) < 1e-6);
  // its own vehicles fall before the hub does: a backbone hop is slower
  assert.ok(at.get("K4-11") < at.get("hub"));
  assert.ok(at.get("hub") < at.get("relay-east"));
  // siblings are staggered in link order
  assert.ok(at.get("K4-11") < at.get("K4-12") && at.get("K4-12") < at.get("K4-13"));

  const short = systemMapCascadeArrivals(data, { duration: 1000, stage: 100, origin: "hub" });
  assert.equal(short.get("hub"), 0);
  assert.ok(Math.abs(Math.max(...short.values()) - 900) < 1e-6);
  // stage longer than duration: everything arrives at once
  assert.ok([...systemMapCascadeArrivals(data, { duration: 100, stage: 300 }).values()].every((t) => t === 0));
  // unlinked nodes are never reached
  const lone = systemMapCascadeArrivals({ nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }] });
  assert.deepEqual([...lone], [["a", 0]]);
  assert.equal(systemMapCascadeArrivals({ nodes: [] }).size, 0);
});

test("systemMapCascadeAt: amber on arrival, red a stage later", () => {
  const data = systemMapTriad();
  const at = new Map([["thalamus", 0], ["triad", 500], ["cortex", 1000]]);
  assert.equal(systemMapCascadeAt(data, at, null), data);
  const s = (elapsed, stage) => systemMapCascadeAt(data, at, elapsed, stage).nodes.map((n) => n.status);
  assert.deepEqual(s(0), ["warn", "ok", "ok", undefined]);
  assert.deepEqual(s(299), ["warn", "ok", "ok", undefined]);
  assert.deepEqual(s(300), ["fail", "ok", "ok", undefined]);
  assert.deepEqual(s(500), ["fail", "ok", "ok", "warn"]);
  assert.deepEqual(s(1000), ["fail", "warn", "ok", "fail"]);
  assert.deepEqual(s(1300), ["fail", "fail", "ok", "fail"]);
  assert.deepEqual(s(100, 100), ["fail", "ok", "ok", undefined]);
  const end = systemMapCascadeAt(data, at, 1300);
  assert.equal(end.nodes[0].verdict, "reject");
  assert.equal(end.nodes[2].verdict, "approve");
  assert.equal(end.nodes[3].verdict, undefined);
  assert.equal(end.plate, data.plate);
});

test("a full cascade ends with every reachable node failed", () => {
  const data = systemMapFleet();
  const at = systemMapCascadeArrivals(data);
  const end = systemMapCascadeAt(data, at, 2500);
  assert.ok(end.nodes.every((n) => n.status === "fail"));
  const mid = systemMapCascadeAt(data, at, 2000);
  const count = (st) => mid.nodes.filter((n) => n.status === st).length;
  assert.ok(count("fail") > 0 && count("warn") > 0 && count("fail") < data.nodes.length);
});
