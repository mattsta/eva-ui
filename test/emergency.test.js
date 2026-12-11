import test from "node:test";
import assert from "node:assert/strict";
import {
  FRAME_MS,
  GRAIN_URL,
  HEX_DOWN,
  HEX_H,
  HEX_POINTS,
  HEX_UP,
  HEX_VIEWBOX,
  HEX_W,
  IGNITE_MS,
  SETTLE_MS,
  grainAmount,
  hexHeight,
  layoutWall,
  mulberry32,
  tileSize,
} from "../js/lib/emergency.js";

test("hexagon geometry", () => {
  assert.equal(HEX_W, 200);
  assert.equal(HEX_H, 100 * Math.sqrt(3));
  assert.equal(HEX_VIEWBOX, "0 0 200 173.2");
  assert.equal(HEX_POINTS, "50,0 150,0 200,86.6 150,173.2 50,173.2 0,86.6");
  assert.equal(HEX_UP, "100,17.3 130,65.8 70,65.8");
  assert.equal(HEX_DOWN, "70,107.4 130,107.4 100,155.9");
  assert.equal(hexHeight(200), 173.2);
  assert.equal(hexHeight(96), 83.1);
  assert.equal(hexHeight(140), 121.2);
  assert.ok(GRAIN_URL.startsWith("data:image/svg+xml,%3Csvg"));
});

test("grain amount", () => {
  assert.equal(grainAmount(true), 0.26);
  assert.equal(grainAmount(""), 0.26);
  assert.equal(grainAmount("true"), 0.26);
  assert.equal(grainAmount(false), 0);
  assert.equal(grainAmount("false"), 0);
  assert.equal(grainAmount(0.5), 0.5);
  assert.equal(grainAmount("0.4"), 0.4);
  assert.equal(grainAmount(3), 1);
  assert.equal(grainAmount(-1), 0);
});

test("mulberry32 is seeded and stays in [0, 1)", () => {
  const a = mulberry32(1995);
  const b = mulberry32(1995);
  const xs = Array.from({ length: 50 }, () => a());
  assert.deepEqual(xs, Array.from({ length: 50 }, () => b()));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  assert.notEqual(mulberry32(1)(), mulberry32(2)());
});

test("tile size follows the viewport between 96 and 210", () => {
  assert.equal(tileSize(390), 96);
  assert.equal(tileSize(1230), 150);
  assert.equal(tileSize(4000), 210);
});

test("timing constants", () => {
  assert.deepEqual([IGNITE_MS, SETTLE_MS, FRAME_MS], [2800, 240, 40]);
});

for (const from of ["scatter", "right", "left", "center"]) {
  test(`layout (${from}): covers the viewport, unique keys, delays on the frame grid`, () => {
    const vw = 1280;
    const vh = 800;
    const { size, tiles } = layoutWall(vw, vh, 1995, from, 2800);
    const H = (size * HEX_H) / HEX_W;
    assert.equal(size, tileSize(vw));
    assert.equal(new Set(tiles.map((t) => t.key)).size, tiles.length);
    assert.ok(tiles.some((t) => t.key === "0:0"));
    for (const t of tiles) {
      assert.ok(t.x + size >= 0 && t.y + H >= 0 && t.x <= vw && t.y <= vh);
      assert.equal(t.delay % FRAME_MS, 0);
      assert.ok(t.delay >= 0 && t.delay <= 2800);
      assert.ok(t.hi >= 0.95 && t.hi < 1);
      assert.equal(typeof t.lit, "boolean");
    }
    const delays = tiles.map((t) => t.delay);
    assert.equal(Math.min(...delays), 0);
    assert.equal(Math.max(...delays), 2800);
    // the same alarm every time
    assert.deepEqual(layoutWall(vw, vh, 1995, from, 2800), { size, tiles });
  });
}

test("layout: the centre tile is centred and odd columns drop half a row", () => {
  const { size, tiles } = layoutWall(1280, 800, 1995, "scatter", 2800);
  const H = (size * HEX_H) / HEX_W;
  const at = (key) => tiles.find((t) => t.key === key);
  assert.ok(Math.abs(at("0:0").x + size / 2 - 640) < 1e-9);
  assert.ok(Math.abs(at("0:0").y + H / 2 - 400) < 1e-9);
  const pitchY = H + size * 0.05;
  assert.ok(Math.abs(at("1:0").y - at("0:0").y - pitchY / 2) < 1e-9);
  assert.ok(Math.abs(at("1:0").x - at("0:0").x - (pitchY * Math.sqrt(3)) / 2) < 1e-9);
  assert.equal(tiles.length, 71);
});

test("layout: sweeps start at their origin; seed and ignite time change the result", () => {
  const order = (from) => {
    const { tiles } = layoutWall(1280, 800, 1995, from, 2800);
    const first = tiles.filter((t) => t.delay <= 400);
    return first.reduce((sum, t) => sum + t.x, 0) / first.length;
  };
  assert.ok(order("left") < 400);
  assert.ok(order("right") > 800);
  const a = layoutWall(1280, 800, 1995, "scatter", 2800).tiles.map((t) => t.delay);
  const b = layoutWall(1280, 800, 7, "scatter", 2800).tiles.map((t) => t.delay);
  assert.notDeepEqual(a, b);
  assert.ok(layoutWall(1280, 800, 1995, "scatter", 0).tiles.every((t) => t.delay === 0));
});
