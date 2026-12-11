import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DIGIT_MAP,
  EXTERNAL_RATE,
  SEG_POLYS,
  TEMPOS,
  TEMPO_RATES,
  advanceCountdown,
  clockRate,
  digitLayout,
  formatCountdown,
  segmentMask,
  segmentsOf,
} from "../js/lib/countdown.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("segment tables", () => {
  assert.equal(SEG_POLYS.length, 7);
  assert.equal(Object.keys(DIGIT_MAP).length, 12);
  assert.deepEqual(segmentsOf("8"), [true, true, true, true, true, true, true]);
  // 1 lights the two right-hand segments only
  assert.deepEqual(segmentsOf("1"), [false, true, true, false, false, false, false]);
  // 0 lights everything but the middle bar; "-" lights only the middle bar
  assert.deepEqual(segmentsOf("0"), [true, true, true, true, true, true, false]);
  assert.deepEqual(segmentsOf("-"), [false, false, false, false, false, false, true]);
  assert.equal(segmentMask(" "), 0);
  assert.equal(segmentMask("x"), 0);
  assert.equal(segmentMask("7"), 0b0000111);
});

test("digitLayout", () => {
  const items = digitLayout("4", "54", "08");
  assert.deepEqual(items.map((i) => i.ch).join(""), "4:54:08");
  assert.deepEqual(items.map((i) => i.x), [6, 66, 86, 150, 212, 230, 280]);
  assert.deepEqual(items.slice(4).map((i) => [i.scale, i.yOff]), [[0.78, 22], [0.78, 22], [0.78, 22]]);
  // missing characters read as 0; extra ones are dropped
  assert.equal(digitLayout("", "5", "").map((i) => i.ch).join(""), "0:50:00");
  assert.equal(digitLayout("12", "345", "678").map((i) => i.ch).join(""), "1:34:67");
});

test("formatCountdown", () => {
  assert.deepEqual(formatCountdown(294.08), { mins: "4", secs: "54", centis: "08", text: "4:54.08" });
  assert.equal(formatCountdown(9.87).text, "0:09.87");
  assert.equal(formatCountdown(300).text, "5:00.00");
  assert.equal(formatCountdown(299.99).text, "4:59.99");
  assert.equal(formatCountdown(59.999).text, "0:59.99");
  assert.equal(formatCountdown(0.004).text, "0:00.00");
  assert.equal(formatCountdown(0).text, "0:00.00");
  assert.equal(formatCountdown(-3).text, "0:00.00");
  assert.equal(formatCountdown(NaN).text, "0:00.00");
  assert.equal(formatCountdown(725.5).text, "12:05.50");
});

test("tempos and clockRate", () => {
  assert.deepEqual(TEMPOS, ["stop", "slow", "normal", "racing", "danger"]);
  assert.equal(clockRate("internal", "stop"), -0);
  assert.equal(clockRate("internal", "racing"), -1.4);
  assert.equal(clockRate("internal", "danger"), -TEMPO_RATES.danger);
  assert.equal(clockRate("internal", "nonsense"), -1);
  assert.equal(clockRate("external", "danger"), EXTERNAL_RATE);
});

test("advanceCountdown drains at the tempo's rate", () => {
  near(advanceCountdown(100, 10).remaining, 90);
  near(advanceCountdown(100, 10, { tempo: "racing" }).remaining, 86);
  near(advanceCountdown(100, 10, { tempo: "slow" }).remaining, 95.5);
  near(advanceCountdown(100, 10, { tempo: "danger" }).remaining, 72);
  assert.deepEqual(advanceCountdown(100, 10, { tempo: "stop" }), { remaining: 100, completed: 0 });
  assert.deepEqual(advanceCountdown(100, 0), { remaining: 100, completed: 0 });
  // time never runs backwards
  assert.deepEqual(advanceCountdown(100, -5), { remaining: 100, completed: 0 });
});

test("advanceCountdown is the same in one step or many", () => {
  const whole = advanceCountdown(294.08, 12.345, { tempo: "racing" }).remaining;
  near(whole, 294.08 - 1.4 * 12.345);
});

test("advanceCountdown stops at zero and reports completion once", () => {
  assert.deepEqual(advanceCountdown(5, 5), { remaining: 0, completed: 1 });
  assert.deepEqual(advanceCountdown(5, 60), { remaining: 0, completed: 1 });
  // already at zero: nothing more to complete
  assert.deepEqual(advanceCountdown(0, 60), { remaining: 0, completed: 0 });
});

test("advanceCountdown loops from just below the duration", () => {
  const once = advanceCountdown(5, 5, { loop: true, duration: 300 });
  assert.equal(once.completed, 1);
  near(once.remaining, 299.99);
  const later = advanceCountdown(5, 15, { loop: true, duration: 300 });
  assert.equal(later.completed, 1);
  near(later.remaining, 289.99);
  // a long sleep can span several laps
  const laps = advanceCountdown(5, 5 + 299.99 * 2 + 10, { loop: true, duration: 300 });
  assert.equal(laps.completed, 3);
  near(laps.remaining, 289.99);
});

test("advanceCountdown recharges on external power up to the ceiling", () => {
  near(advanceCountdown(100, 10, { power: "external", duration: 300 }).remaining, 170);
  assert.deepEqual(advanceCountdown(290, 10, { power: "external", duration: 300 }), { remaining: 300, completed: 0 });
  assert.equal(advanceCountdown(290, 10, { power: "external", duration: 300, chargeMax: 340 }).remaining, 340);
  // the tempo does not matter while recharging
  near(advanceCountdown(0, 1, { power: "external", tempo: "stop" }).remaining, 7);
});
