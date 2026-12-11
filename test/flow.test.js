import test from "node:test";
import assert from "node:assert/strict";
import {
  EVA_FLOW_GEOMETRY,
  EVA_FLOW_SAMPLE,
  EVA_FLOW_SAMPLE_FIT,
  evaFlowAnchorPoint,
  evaFlowAnyHot,
  evaFlowBounds,
  evaFlowBreachedAt,
  evaFlowCellBreached,
  evaFlowCenterOn,
  evaFlowClampZoom,
  evaFlowEdgeBreached,
  evaFlowEdgePaths,
  evaFlowFitOptions,
  evaFlowFitViewport,
  evaFlowLinkTravel,
  evaFlowListing,
  evaFlowListingBreached,
  evaFlowNextStep,
  evaFlowPacketDir,
  evaFlowPaddings,
  evaFlowPan,
  evaFlowResolveLinks,
  evaFlowRng,
  evaFlowSplitRef,
  evaFlowStackHot,
  evaFlowStackMetrics,
  evaFlowToFrame,
  evaFlowToGraph,
  evaFlowToggle,
  evaFlowWheelFactor,
  evaFlowZoomAbout,
  planEvaFlowIntrusion,
} from "../js/lib/flow.js";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);
const node = (id) => EVA_FLOW_SAMPLE.nodes.find((n) => n.id === id);

test("evaFlowRng is mulberry32: deterministic, in [0, 1)", () => {
  const a = evaFlowRng(4);
  const b = evaFlowRng(4);
  assert.equal(a(), 0.9236361971125007);
  b();
  for (let i = 0; i < 200; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
  assert.notEqual(evaFlowRng(1)(), evaFlowRng(2)());
});

test("evaFlowListing is seeded", () => {
  assert.deepEqual(evaFlowListing(23, 3), ["dmactl:", "  cmp/hs @(64,mach),r0", "  .data.l dmactl, fc46"]);
  assert.deepEqual(evaFlowListing(91, 40), evaFlowListing(91, 40));
  assert.equal(evaFlowListing(11, 76).length, 76);
  assert.notDeepEqual(evaFlowListing(1, 10), evaFlowListing(2, 10));
});

test("stack metrics follow size and overrides", () => {
  assert.deepEqual(evaFlowStackMetrics(node("main")), { size: "lg", ...pick(EVA_FLOW_GEOMETRY.lg) });
  assert.deepEqual(evaFlowStackMetrics(node("dma")), { size: "md", pitch: 16, gap: 3, gutter: 34, cell: 70 });
  assert.deepEqual(evaFlowStackMetrics(node("sync")), { size: "md", pitch: 16, gap: 3, gutter: 40, cell: 60 });
  function pick(g) {
    return { pitch: g.pitch, gap: g.gap, gutter: g.gutter, cell: g.cell };
  }
});

test("anchor points: row left edge, label end + 3, port beside the box edge", () => {
  // dma.d1: the node sits at (236, -34), its name takes 30 px, rows are 16 px apart
  const row = { x: 236, y: -34 + 30 + 16, width: 180, height: 16 };
  assert.deepEqual(evaFlowAnchorPoint("row", row, { pitch: 16, gap: 3 }), { x: 236, y: 18.5 });
  // a label 40 px wide and 13 px high starting at x = 100
  assert.deepEqual(evaFlowAnchorPoint("label", { x: 100, y: 10, width: 40, height: 13 }), { x: 143, y: 16.5 });
  const port = { x: 771, y: 447, width: 1, height: 10 };
  assert.deepEqual(evaFlowAnchorPoint("port", port, { side: "l" }), { x: 770, y: 452 });
  assert.deepEqual(evaFlowAnchorPoint("port", port, { side: "r" }), { x: 771, y: 452 });
  assert.deepEqual(evaFlowAnchorPoint("port", port), { x: 770, y: 452 });
});

test("links resolve to nodes, cells and sides", () => {
  assert.deepEqual(evaFlowSplitRef("kr.k0"), ["kr", "k0"]);
  assert.deepEqual(evaFlowSplitRef("solo"), ["solo", "solo"]);
  assert.deepEqual(evaFlowSplitRef("a.b.c"), ["a", "b.c"]);
  const links = evaFlowResolveLinks(EVA_FLOW_SAMPLE);
  assert.equal(links.length, 7);
  assert.deepEqual(links[5], {
    id: "kr-q-a", source: "kr", target: "qprog", cells: ["k0", "q0"], sourceSide: "r", targetSide: "l", double: true, weight: 2,
  });
  const [flipped] = evaFlowResolveLinks({ nodes: [], links: [{ id: "x", from: "a.a0", to: "b.b0", fromSide: "left", toSide: "right" }] });
  assert.equal(flipped.sourceSide, "l");
  assert.equal(flipped.targetSide, "r");
  assert.equal(flipped.weight, 1);
  assert.equal(flipped.double, false);
  assert.deepEqual(evaFlowResolveLinks(null), []);
});

test("breach state of cells, stacks, listings and edges", () => {
  const set = new Set(["d0", "q1"]);
  assert.equal(evaFlowCellBreached({ id: "d0" }, set), true);
  assert.equal(evaFlowCellBreached({ id: "d1" }, set), false);
  assert.equal(evaFlowCellBreached({ id: "d1", state: "breach" }, set), true);
  assert.equal(evaFlowStackHot(node("dma"), new Set()), "none");
  assert.equal(evaFlowStackHot(node("dma"), set), "some");
  assert.equal(evaFlowStackHot(node("dma"), new Set(node("dma").cells.map((c) => c.id))), "all");
  assert.equal(evaFlowListingBreached(node("qprog"), set), true);
  assert.equal(evaFlowListingBreached(node("qprog"), new Set()), false);
  assert.equal(evaFlowListingBreached(node("trace"), new Set()), true);

  const one = new Set(["a"]);
  const both = new Set(["a", "b"]);
  assert.equal(evaFlowEdgeBreached("both", one, "a", "b"), false);
  assert.equal(evaFlowEdgeBreached("both", both, "a", "b"), true);
  assert.equal(evaFlowEdgeBreached("either", one, "a", "b"), true);
  assert.equal(evaFlowEdgeBreached("source", one, "a", "b"), true);
  assert.equal(evaFlowEdgeBreached("source", new Set(["b"]), "a", "b"), false);
  assert.equal(evaFlowEdgeBreached(undefined, one, "a", "b"), false);

  assert.equal(evaFlowPacketDir(one, "a", "b"), "fwd");
  assert.equal(evaFlowPacketDir(new Set(["b"]), "a", "b"), "rev");
  assert.equal(evaFlowPacketDir(both, "a", "b"), null);
  assert.equal(evaFlowPacketDir(new Set(), "a", "b"), null);

  assert.equal(evaFlowAnyHot(EVA_FLOW_SAMPLE, []), false); // a pinned listing does not count
  assert.equal(evaFlowAnyHot(EVA_FLOW_SAMPLE, ["k0"]), true);
  assert.equal(evaFlowAnyHot({ nodes: [{ id: "a", type: "stack", cells: [{ id: "a0", state: "breach" }] }], links: [] }, []), true);

  assert.deepEqual(evaFlowToggle(["a"], "b"), ["a", "b"]);
  assert.deepEqual(evaFlowToggle(["a", "b"], "a"), ["b"]);
});

test("edge paths: one straight line, or a pair 3.2 px either side", () => {
  assert.deepEqual(evaFlowEdgePaths(62.5, 5.75, 236, 18.5), { centre: "M 62.5 5.75 L 236 18.5", lines: ["M 62.5 5.75 L 236 18.5"] });
  const pair = evaFlowEdgePaths(0, 0, 100, 0, true);
  assert.equal(pair.centre, "M 0 0 L 100 0");
  assert.deepEqual(pair.lines, ["M 0 3.2 L 100 3.2", "M 0 -3.2 L 100 -3.2"]);
  // the sample's double link, as drawn by the original
  const d = evaFlowEdgePaths(596.96875, 156.5, 770, 172, true);
  assert.equal(d.lines[0], "M 596.6832398172256 159.6872376653667 L 769.7144898172256 175.1872376653667");
  assert.equal(d.lines[1], "M 597.2542601827744 153.3127623346333 L 770.2855101827744 168.8127623346333");
  // zero length does not divide by zero
  assert.deepEqual(evaFlowEdgePaths(5, 5, 5, 5, true).lines, ["M 5 5 L 5 5", "M 5 5 L 5 5"]);
});

test("bounds and paddings", () => {
  assert.equal(evaFlowBounds([]), null);
  assert.deepEqual(
    evaFlowBounds([{ x: 172, y: 300, width: 100, height: 464 }, { x: 650, y: -34, width: 342, height: 700 }]),
    { x: 172, y: -34, width: 820, height: 798 },
  );
  // numbers are whole pixels, so a fraction like 0.06 is no padding at all
  assert.deepEqual(evaFlowPaddings(0.06, 600, 400), { top: 0, right: 0, bottom: 0, left: 0, x: 0, y: 0 });
  assert.deepEqual(evaFlowPaddings(12.7, 600, 400), { top: 12, right: 12, bottom: 12, left: 12, x: 24, y: 24 });
  assert.deepEqual(evaFlowPaddings("10px", 600, 400), { top: 10, right: 10, bottom: 10, left: 10, x: 20, y: 20 });
  assert.deepEqual(evaFlowPaddings("5%", 600, 400), { top: 20, right: 30, bottom: 20, left: 30, x: 60, y: 40 });
  assert.deepEqual(evaFlowPaddings({ top: "10%", x: 8 }, 600, 400), { top: 40, right: 8, bottom: 0, left: 8, x: 16, y: 40 });
  assert.deepEqual(evaFlowPaddings("wide", 600, 400), { top: 0, right: 0, bottom: 0, left: 0, x: 0, y: 0 });
  assert.deepEqual(evaFlowPaddings(undefined, 600, 400), { top: 0, right: 0, bottom: 0, left: 0, x: 0, y: 0 });
});

test("fit: the sample in the demo frame, as the original frames it", () => {
  // dma, sync, kr and qprog measured: x 172..992, y -34..784; frame 584 x 596
  const vp = evaFlowFitViewport({ x: 172, y: -34, width: 820, height: 818 }, 584, 596, 0.2, 4, EVA_FLOW_SAMPLE_FIT.padding);
  near(vp.zoom, 584 / 820);
  near(vp.x, -121.4975609756, 1e-6);
  near(vp.y, 30.9268292683, 1e-6);
});

test("fit: centres, pads and respects zoom limits", () => {
  const box = { x: 0, y: 0, width: 100, height: 100 };
  assert.deepEqual(evaFlowFitViewport(box, 400, 200, 0.2, 4, 0), { x: 100, y: 0, zoom: 2 });
  assert.deepEqual(evaFlowFitViewport(box, 400, 200, 0.2, 1.5, 0), { x: 125, y: 25, zoom: 1.5 });
  assert.deepEqual(evaFlowFitViewport(box, 400, 200, 0.2, 4, "25%"), { x: 150, y: 50, zoom: 1 });
  assert.deepEqual(evaFlowFitViewport({ x: 0, y: 0, width: 10000, height: 100 }, 400, 200, 0.2, 4, 0), { x: -800, y: 90, zoom: 0.2 });
  // an offset box lands centred
  const vp = evaFlowFitViewport({ x: 50, y: -20, width: 200, height: 100 }, 400, 400, 0.2, 4, 0);
  assert.equal(vp.zoom, 2);
  assert.deepEqual(evaFlowToFrame(vp, { x: 150, y: 30 }), { x: 200, y: 200 });
  // one-sided padding shifts the box off that side
  const shifted = evaFlowFitViewport(box, 200, 200, 0.2, 1, { left: 60 });
  assert.equal(shifted.zoom, 1);
  assert.equal(shifted.x, 60);
});

test("zoom about a point keeps that point still and clamps", () => {
  const vp = { x: 30, y: -10, zoom: 1 };
  const point = { x: 200, y: 120 };
  const before = evaFlowToGraph(vp, point);
  const next = evaFlowZoomAbout(vp, point, 2.5, 0.2, 4);
  assert.equal(next.zoom, 2.5);
  const after = evaFlowToGraph(next, point);
  near(after.x, before.x);
  near(after.y, before.y);
  assert.equal(evaFlowZoomAbout(vp, point, 99, 0.2, 4).zoom, 4);
  assert.equal(evaFlowZoomAbout(vp, point, 0.01, 0.2, 4).zoom, 0.2);
  assert.deepEqual(evaFlowZoomAbout(vp, point, 1, 0.2, 4), vp);
  assert.equal(evaFlowClampZoom(9), 4);
  assert.equal(evaFlowClampZoom(0), 0.2);
  assert.equal(evaFlowClampZoom(3, 1, 2), 2);
});

test("pan, centre and coordinate conversion", () => {
  assert.deepEqual(evaFlowPan({ x: 1, y: 2, zoom: 3 }, 10, -5), { x: 11, y: -3, zoom: 3 });
  const vp = evaFlowCenterOn(100, 50, 2, 400, 300);
  assert.deepEqual(vp, { x: 0, y: 50, zoom: 2 });
  assert.deepEqual(evaFlowToFrame(vp, { x: 100, y: 50 }), { x: 200, y: 150 });
  assert.deepEqual(evaFlowToGraph(vp, { x: 200, y: 150 }), { x: 100, y: 50 });
});

test("wheel factor: up zooms in, a Mac pinch counts tenfold", () => {
  assert.equal(evaFlowWheelFactor({ deltaY: 0 }), 1);
  assert.ok(evaFlowWheelFactor({ deltaY: -100 }) > 1);
  assert.ok(evaFlowWheelFactor({ deltaY: 100 }) < 1);
  near(evaFlowWheelFactor({ deltaY: -100 }), Math.pow(2, 0.2));
  near(evaFlowWheelFactor({ deltaY: -3, deltaMode: 1 }), Math.pow(2, 0.15));
  near(evaFlowWheelFactor({ deltaY: -10, ctrlKey: true }, true), Math.pow(2, 0.2));
  near(evaFlowWheelFactor({ deltaY: -10, ctrlKey: true }, false), Math.pow(2, 0.02));
});

test("fit options: phones frame the leftmost stack", () => {
  assert.deepEqual(evaFlowFitOptions(EVA_FLOW_SAMPLE, null, false), { padding: 0.06 });
  assert.equal(evaFlowFitOptions(EVA_FLOW_SAMPLE, EVA_FLOW_SAMPLE_FIT, false), EVA_FLOW_SAMPLE_FIT);
  assert.equal(evaFlowFitOptions(EVA_FLOW_SAMPLE, EVA_FLOW_SAMPLE_FIT, true, false), EVA_FLOW_SAMPLE_FIT);
  // among the fit nodes (dma, sync, kr, qprog) sync is leftmost
  assert.deepEqual(evaFlowFitOptions(EVA_FLOW_SAMPLE, EVA_FLOW_SAMPLE_FIT, true), { padding: 0.1, nodes: [{ id: "sync" }] });
  // without a subset it is the main stack
  assert.deepEqual(evaFlowFitOptions(EVA_FLOW_SAMPLE, undefined, true), { padding: 0.1, nodes: [{ id: "main" }] });
  // small graphs are framed whole
  const small = { nodes: EVA_FLOW_SAMPLE.nodes.slice(0, 2), links: [] };
  assert.deepEqual(evaFlowFitOptions(small, null, true), { padding: 0.06 });
});

test("link travel is 150 to 250 ms and fixed per link", () => {
  assert.equal(evaFlowLinkTravel("k0", "q0"), 241);
  for (const l of evaFlowResolveLinks(EVA_FLOW_SAMPLE)) {
    const t = evaFlowLinkTravel(l.cells[0], l.cells[1]);
    assert.ok(t >= 150 && t <= 250);
    assert.equal(t, evaFlowLinkTravel(l.cells[0], l.cells[1]));
  }
});

test("intrusion plan for the demo: origin kr, main protected, seed 4", () => {
  const opts = { origin: "kr", protect: ["main"], seed: 4 };
  const plan = planEvaFlowIntrusion(EVA_FLOW_SAMPLE, opts);
  assert.deepEqual(plan, planEvaFlowIntrusion(EVA_FLOW_SAMPLE, opts));
  assert.equal(plan.steps.length, 24);
  assert.deepEqual(plan.steps.slice(0, 4), [["k22"], ["k19", "k20", "k21", "k23"], ["k17", "k18"], ["k15", "k16"]]);
  assert.deepEqual(plan.times.slice(0, 6), [33, 98, 160, 242, 318, 397]);
  assert.equal(plan.times.at(-1), 1115); // overrun in about 1.1 s
  assert.equal(plan.delays[0], 33);
  plan.delays.forEach((d, i) => assert.equal(d, plan.times[i] - (i ? plan.times[i - 1] : 0)));
  for (let i = 1; i < plan.times.length; i++) assert.ok(plan.times[i] - plan.times[i - 1] >= 16);

  const fallen = plan.steps.flat();
  // 16 + 27 + 24 cells and 3 ports can fall; 90 % of 70 is 63
  assert.equal(fallen.length, 63);
  assert.equal(new Set(fallen).size, 63);
  assert.ok(fallen.every((id) => !id.startsWith("m")));
  assert.ok(fallen.includes("q0"));
});

test("intrusion plan: origin, extent and seed", () => {
  const fromCell = planEvaFlowIntrusion(EVA_FLOW_SAMPLE, { origin: "s3" });
  assert.deepEqual(fromCell.steps[0], ["s3"]);
  assert.equal(fromCell.times[0], 33);
  assert.equal(planEvaFlowIntrusion(EVA_FLOW_SAMPLE, { origin: "s3", interval: 100 }).times[0], 50);

  const fromNode = planEvaFlowIntrusion(EVA_FLOW_SAMPLE, { origin: "dma" });
  assert.match(fromNode.steps[0][0], /^d\d+$/);

  const total = 23 + 16 + 27 + 24 + 3;
  assert.equal(planEvaFlowIntrusion(EVA_FLOW_SAMPLE, {}).steps.flat().length, Math.round(total * 0.9));
  assert.equal(planEvaFlowIntrusion(EVA_FLOW_SAMPLE, { extent: 1 }).steps.flat().length, total);
  assert.equal(planEvaFlowIntrusion(EVA_FLOW_SAMPLE, { extent: 0 }).steps.flat().length, 1);

  const a = planEvaFlowIntrusion(EVA_FLOW_SAMPLE, { origin: "kr", seed: 1 });
  const b = planEvaFlowIntrusion(EVA_FLOW_SAMPLE, { origin: "kr", seed: 2 });
  assert.notDeepEqual(a.steps, b.steps);

  assert.deepEqual(planEvaFlowIntrusion({ nodes: [], links: [] }), { steps: [], delays: [], times: [] });
});

test("intrusion plan: a cell at the far end of a link falls when the packet lands", () => {
  const graph = {
    nodes: [
      { id: "a", type: "stack", position: { x: 0, y: 0 }, cells: [{ id: "a0" }] },
      { id: "b", type: "stack", position: { x: 200, y: 0 }, cells: [{ id: "b0" }] },
    ],
    links: [{ id: "ab", from: "a.a0", to: "b.b0" }],
  };
  const plan = planEvaFlowIntrusion(graph, { origin: "a0", extent: 1 });
  assert.deepEqual(plan.steps, [["a0"], ["b0"]]);
  assert.deepEqual(plan.times, [33, 33 + evaFlowLinkTravel("a0", "b0")]);
  // and against the direction of the link
  const back = planEvaFlowIntrusion(graph, { origin: "b0", extent: 1 });
  assert.deepEqual(back.steps, [["b0"], ["a0"]]);
  assert.equal(back.times[1], 33 + evaFlowLinkTravel("a0", "b0"));
  // a protected node is never entered
  assert.deepEqual(planEvaFlowIntrusion(graph, { origin: "a0", extent: 1, protect: ["b"] }).steps, [["a0"]]);
});

test("stepping through a plan", () => {
  const plan = planEvaFlowIntrusion(EVA_FLOW_SAMPLE, { origin: "kr", protect: ["main"], seed: 4 });
  assert.deepEqual(evaFlowBreachedAt(plan, 0), []);
  assert.deepEqual(evaFlowBreachedAt(plan, -3), []);
  assert.deepEqual(evaFlowBreachedAt(plan, 2), ["k22", "k19", "k20", "k21", "k23"]);
  assert.equal(evaFlowBreachedAt(plan, plan.steps.length).length, 63);
  // on time: one step; late: every step already due
  assert.equal(evaFlowNextStep(plan, 0, 33), 1);
  assert.equal(evaFlowNextStep(plan, 0, 170), 3);
  assert.equal(evaFlowNextStep(plan, 0, 1e6), 24);
  assert.equal(evaFlowNextStep(plan, 23, 1115), 24);
  assert.equal(evaFlowNextStep(plan, 24, 2000), 24);
});

test("the sample graph is well formed", () => {
  const ids = new Set();
  for (const n of EVA_FLOW_SAMPLE.nodes) {
    for (const c of n.type === "stack" ? n.cells : n.ports ?? []) {
      assert.ok(!ids.has(c.id), `duplicate cell id ${c.id}`);
      ids.add(c.id);
    }
  }
  assert.equal(EVA_FLOW_SAMPLE.nodes.length, 6);
  assert.equal(node("main").cells.length, 23);
  assert.equal(node("main").cells[2].label, undefined);
  for (const l of evaFlowResolveLinks(EVA_FLOW_SAMPLE)) {
    assert.ok(node(l.source) && node(l.target));
    assert.ok(ids.has(l.cells[0]) && ids.has(l.cells[1]));
  }
  assert.deepEqual(EVA_FLOW_SAMPLE_FIT.nodes.map((n) => n.id), ["dma", "sync", "kr", "qprog"]);
});
