import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SYNC_STEP,
  SyncModel,
  SyncSource,
  advanceSim,
  clamp,
  createSim,
  drawSim,
  ease,
  easeInt,
  initialReading,
  isOn,
  levels,
  nextState,
  offsetAt,
  readSim,
  resolveChannels,
  retargetSim,
  signed,
  syncPreset,
  tickLabel,
  vnoise,
  wrapDeg,
} from "../js/lib/sync-model.js";

const CHANNELS = [
  { id: "a", label: "LINK 01", target: 9, drift: 8, noise: 0 },
  { id: "b", label: "LINK 02", target: -17, drift: -12, noise: 0 },
  { id: "c", label: "LINK 03", target: 47, drift: 18, noise: 0 },
];

/** a model on a hand-driven clock */
function manual(channels = CHANNELS, options = {}) {
  const time = { t: 100 };
  const model = new SyncModel(channels, { ...options, clock: () => time.t });
  return { model, time, at: (t) => model.step((time.t = t)) };
}

test("clamp, wrapDeg", () => {
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-5, 0, 3), 0);
  assert.equal(clamp(2, 0, 3), 2);
  assert.equal(wrapDeg(190), -170);
  assert.equal(wrapDeg(-190), 170);
  assert.equal(wrapDeg(180), 180);
  assert.equal(wrapDeg(-180), 180);
  assert.equal(wrapDeg(540), 180);
  assert.equal(wrapDeg(0), 0);
  assert.equal(wrapDeg(725), 5);
});

test("ease and its integral", () => {
  assert.equal(ease(-1), 0);
  assert.equal(ease(0.5), 0.5);
  assert.equal(ease(2), 1);
  assert.equal(easeInt(0), 0);
  assert.equal(easeInt(1), 0.5);
  assert.equal(easeInt(5), 0.5);
  // numeric integral of ease over 0..0.6
  let sum = 0;
  const n = 6000;
  for (let i = 0; i < n; i++) sum += ease(((i + 0.5) / n) * 0.6) * (0.6 / n);
  assert.ok(Math.abs(sum - easeInt(0.6)) < 1e-6);
});

test("vnoise is deterministic, bounded and continuous", () => {
  assert.equal(vnoise(3.3, 2), vnoise(3.3, 2));
  assert.notEqual(vnoise(3.3, 2), vnoise(3.3, 3));
  for (let t = 0; t < 40; t += 0.137) {
    const v = vnoise(t, 4);
    assert.ok(v >= -1 && v <= 1);
    assert.ok(Math.abs(vnoise(t + 1e-4, 4) - v) < 1e-3);
  }
});

test("signed and tickLabel", () => {
  assert.equal(signed(1.24), "+1.2");
  assert.equal(signed(-3.44), "−3.4");
  assert.equal(signed(0.04), "0.0");
  assert.equal(signed(-0.04), "0.0");
  assert.equal(signed(2, 0), "+2");
  assert.equal(tickLabel(0), "±0");
  assert.equal(tickLabel(30), "+30");
  assert.equal(tickLabel(-30), "−30");
});

test("syncPreset", () => {
  const p = syncPreset("critical");
  assert.equal(p.channels.length, 6);
  assert.deepEqual(p.channels[2], { id: "l3", label: "LINK 03", frequency: 0.985, amplitude: 0.97, noise: 1.6, target: 47, drift: 18 });
  assert.equal(p.scenario, "drifting");
  assert.equal(p.threshold, 30);
  assert.equal(p.duration, 6000);
  assert.equal(syncPreset("berserk").duration, 3000);
  assert.equal(syncPreset("berserk").scenario, "lost");
  assert.equal(syncPreset("standby").scenario, "locked");
  assert.equal(syncPreset("contact").scenario, "drifting");
});

test("resolveChannels fills defaults", () => {
  assert.deepEqual(resolveChannels([{ id: "x", label: "X" }], 2), [
    { id: "x", label: "X", frequency: 2, amplitude: 1, phase: 0, noise: 1.2, target: 0, drift: 0 },
  ]);
  assert.equal(resolveChannels([{ id: "x", label: "X", frequency: 3 }], 2)[0].frequency, 3);
  assert.deepEqual(resolveChannels(null), []);
});

test("initialReading", () => {
  const ch = resolveChannels(CHANNELS, 1);
  const r = initialReading(ch);
  assert.equal(r.ratio, 100);
  assert.equal(r.state, "lock");
  assert.deepEqual(r.states, { a: "lock", b: "lock", c: "lock" });
  assert.deepEqual(r.offsets, { a: 0, b: 0, c: 0 });
  const c = initialReading(ch, { a: 10, b: -90 });
  assert.equal(c.worst.id, "b");
  assert.equal(c.worst.offset, -90);
  assert.equal(c.worst.ms, -250);
  assert.ok(Math.abs(c.ratio - ((Math.cos(Math.PI / 18) + 0 + 1) / 3) * 100) < 1e-9);
  assert.equal(initialReading([]).ratio, 100);
});

test("nextState steps with hysteresis", () => {
  assert.equal(nextState("lock", 10, 30), "lock");
  assert.equal(nextState("lock", 16, 30), "drift");
  assert.equal(nextState("lock", 31, 30), "out");
  // drift holds until under warn - hyst (15 - 1.8)
  assert.equal(nextState("drift", 14, 30), "drift");
  assert.equal(nextState("drift", 13, 30), "lock");
  assert.equal(nextState("drift", 30.5, 30), "out");
  // out holds until under lim - hyst (30 - 1.8)
  assert.equal(nextState("out", 29, 30), "out");
  assert.equal(nextState("out", 28, 30), "drift");
  assert.equal(nextState("out", 5, 30), "lock");
  // the hysteresis is never under one degree
  assert.equal(nextState("out", 9.5, 10), "out");
  assert.equal(nextState("out", 8.9, 10), "drift");
});

test("createSim rests in its scenario and fills the history", () => {
  const ch = resolveChannels(CHANNELS, 1);
  const locked = createSim(ch, 50, { history: 12 });
  assert.equal(locked.N, 240);
  assert.equal(locked.hist.length, 3);
  assert.ok(Math.abs(locked.lastT - 50) < 1e-9);
  assert.equal(offsetAt(locked, 2, 50), 0);
  const drifting = createSim(ch, 50, { scenario: "drifting" });
  assert.equal(offsetAt(drifting, 2, 50), 47);
  assert.equal(offsetAt(drifting, 2, 50, null, 2), 94);
  assert.equal(offsetAt(drifting, 1, 50), -17);
  assert.ok(drifting.hist[2].every((v) => v === 47));
  // a short history still keeps eight samples
  assert.equal(createSim(ch, 0, { history: 0.1 }).N, 8);
  // controlled offsets replace the simulation
  assert.equal(offsetAt(drifting, 0, 50, { a: 200 }), -160);
  assert.equal(offsetAt(drifting, 1, 50, { a: 200 }), 0);
});

test("a fixed phase and jitter add to the target", () => {
  const ch = resolveChannels([{ id: "p", label: "P", phase: 5, target: 10, noise: 2 }], 1);
  const sim = createSim(ch, 0, { scenario: "drifting" });
  const sample = Array.from({ length: 200 }, (_, i) => offsetAt(sim, 0, i * 0.31));
  assert.ok(sample.every((v) => Math.abs(v - 15) <= 2 + 1e-9));
  assert.ok(new Set(sample.map((v) => v.toFixed(3))).size > 100);
});

test("retargetSim eases from where the channels are", () => {
  const ch = resolveChannels(CHANNELS, 1);
  const sim = createSim(ch, 0);
  retargetSim(sim, "drifting", 10, 6);
  assert.equal(sim.scenario, "drifting");
  assert.equal(offsetAt(sim, 2, 10), 0);
  assert.ok(Math.abs(offsetAt(sim, 2, 13) - 23.5) < 1e-9);
  assert.equal(offsetAt(sim, 2, 16), 47);
  assert.equal(offsetAt(sim, 2, 60), 47);
  assert.deepEqual(levels(sim.seg, 13), { s: 0.5, l: 0, e: 0.5 });
  // halfway back: starts from the half-reached level, without a jump
  retargetSim(sim, "locked", 13, 2);
  assert.ok(Math.abs(offsetAt(sim, 2, 13) - 23.5) < 1e-9);
  assert.ok(Math.abs(offsetAt(sim, 2, 15)) < 1e-9);
  // a zero-length transition jumps
  retargetSim(sim, "drifting", 20, 0);
  assert.equal(offsetAt(sim, 2, 20), 47);
});

test("lost: channels slip at their drift rate, and the slip decays after", () => {
  const ch = resolveChannels(CHANNELS, 1);
  const sim = createSim(ch, 0, { scenario: "drifting" });
  retargetSim(sim, "lost", 0, 2);
  // slip = drift * (T * easeInt(1) + (t - T)) = 8 * (1 + 3) at t = 5
  assert.ok(Math.abs(offsetAt(sim, 0, 5) - (9 + 32)) < 1e-9);
  assert.ok(Math.abs(offsetAt(sim, 1, 5) - (-17 - 48)) < 1e-9);
  // wraps past 180
  assert.ok(Math.abs(offsetAt(sim, 2, 9) - wrapDeg(47 + 18 * 8)) < 1e-9);
  assert.equal(levels(sim.seg, 5).l, 1);
  // back to drifting: the accumulated slip eases out
  retargetSim(sim, "drifting", 5, 4);
  assert.ok(Math.abs(offsetAt(sim, 0, 5) - 41) < 1e-9);
  assert.ok(Math.abs(offsetAt(sim, 0, 7) - (9 + 16)) < 1e-9);
  assert.ok(Math.abs(offsetAt(sim, 0, 9) - 9) < 1e-9);
});

test("advanceSim appends one sample per step and survives long gaps", () => {
  const ch = resolveChannels(CHANNELS, 1);
  const sim = createSim(ch, 0, { history: 1 });
  assert.equal(sim.N, 20);
  assert.equal(advanceSim(sim, 0.02), 0);
  retargetSim(sim, "drifting", 0, 0);
  assert.equal(advanceSim(sim, 0.26), 5);
  assert.deepEqual([...sim.hist[2].slice(-6)], [0, 47, 47, 47, 47, 47]);
  assert.equal(advanceSim(sim, 0.26), 0);
  // a gap longer than the history refills it all
  assert.equal(advanceSim(sim, 500), 20);
  assert.ok(sim.hist[2].every((v) => v === 47));
  assert.ok(Math.abs(sim.lastT - 500) < 1e-6);
});

test("drawSim and readSim", () => {
  const ch = resolveChannels(CHANNELS, 1);
  const sim = createSim(ch, 0, { scenario: "drifting" });
  const { frame, changed } = drawSim(sim, 1, { threshold: 30 });
  assert.equal(changed, true);
  assert.deepEqual(frame.offsets, [9, -17, 47]);
  assert.deepEqual(frame.states, ["lock", "drift", "out"]);
  assert.equal(frame.loss, 0);
  assert.equal(frame.controlled, false);
  assert.equal(frame.history, sim.hist);
  assert.equal(drawSim(sim, 1.1, { threshold: 30 }).changed, false);
  const r = readSim(sim, frame.offsets);
  assert.equal(r.state, "out");
  assert.deepEqual(r.out, ["c"]);
  assert.deepEqual(r.worst, { id: "c", label: "LINK 03", offset: 47, ms: (47 / 360) * 1000 });
  assert.equal(r.drift, 0);
  assert.deepEqual(r.states, { a: "lock", b: "drift", c: "out" });
  const mean = (Math.cos((9 * Math.PI) / 180) + Math.cos((17 * Math.PI) / 180) + Math.cos((47 * Math.PI) / 180)) / 3;
  assert.ok(Math.abs(r.ratio - mean * 100) < 1e-9);
  // controlled frames carry no loss
  const c = drawSim(sim, 2, { offsets: { a: 100 } });
  assert.equal(c.frame.controlled, true);
  assert.deepEqual(c.frame.offsets, [100, 0, 0]);
});

test("the drift rate is the fastest channel over the last second", () => {
  const ch = resolveChannels(CHANNELS, 1);
  const sim = createSim(ch, 0, { scenario: "lost" });
  advanceSim(sim, 10);
  const r = readSim(sim, drawSim(sim, 10).frame.offsets);
  assert.ok(Math.abs(r.drift - 18) < 1e-3);
  assert.equal(r.fastest.id, "c");
});

test("SyncModel: defaults and initial reading", () => {
  const model = new SyncModel(CHANNELS);
  assert.equal(model.threshold, 30);
  assert.equal(model.range, 90);
  assert.equal(model.frequency, 1);
  assert.equal(model.history, 12);
  assert.equal(model.scenario, "locked");
  assert.equal(model.duration, 6000);
  assert.equal(model.spread, 1);
  assert.equal(model.paused, false);
  assert.equal(model.enabled, true);
  assert.equal(model.controlled, false);
  assert.equal(model.active, false);
  assert.equal(model.frame, null);
  assert.equal(model.channels.length, 3);
  assert.equal(model.reading.state, "lock");
  assert.equal(new SyncModel(null).channels.length, 0);
  assert.equal(new SyncModel(CHANNELS, { offsets: { c: 40 } }).reading.offsets.c, 40);
});

test("SyncModel: stepping by hand emits frames, readings and state changes", () => {
  const seen = [];
  const { model, at } = manual(CHANNELS, { scenario: "drifting", onStateChange: (r) => seen.push(r.state) });
  const frames = [];
  const readings = [];
  const events = [];
  model.subscribe((f) => frames.push(f));
  model.addEventListener("reading", (e) => readings.push(e.detail));
  model.addEventListener("statechange", (e) => events.push(e.detail.state));
  const f = at(100);
  assert.equal(model.active, true);
  assert.equal(model.running, false);
  assert.deepEqual(f.offsets, [9, -17, 47]);
  assert.equal(frames.length, 1);
  assert.equal(readings.length, 1);
  assert.deepEqual(seen, ["out"]);
  assert.deepEqual(events, ["out"]);
  assert.equal(model.reading.state, "out");
  assert.equal(model.frame, f);
  // readings are throttled; frames are not
  at(100.05);
  at(100.1);
  assert.equal(frames.length, 3);
  assert.equal(readings.length, 1);
  at(100.13);
  assert.equal(readings.length, 2);
  // a forced step always refreshes the reading
  model.step(100.14, true);
  assert.equal(readings.length, 3);
  // a clock that runs backwards refreshes it too
  at(50);
  assert.equal(readings.length, 4);
  assert.deepEqual(seen, ["out"]);
});

test("SyncModel: subscribe replays the latest frame and unsubscribes", () => {
  const { model, at } = manual();
  const got = [];
  const off = model.subscribe((f) => got.push(f.t));
  assert.deepEqual(got, []);
  at(100);
  const late = [];
  model.subscribe((f) => late.push(f.t));
  assert.deepEqual(late, [100]);
  off();
  at(101);
  assert.deepEqual(got, [100]);
  assert.deepEqual(late, [100, 101]);
});

test("SyncModel: a scenario change eases over the duration", () => {
  const { model, time, at } = manual(CHANNELS, { duration: 4000 });
  at(100);
  assert.deepEqual(model.frame.offsets, [0, 0, 0]);
  time.t = 110;
  model.scenario = "drifting";
  assert.equal(model.scenario, "drifting");
  assert.deepEqual(model.frame.offsets, [0, 0, 0]);
  assert.ok(Math.abs(at(112).offsets[2] - 23.5) < 1e-9);
  assert.equal(at(114).offsets[2], 47);
  assert.equal(model.reading.state, "out");
  assert.deepEqual(model.reading.out, ["c"]);
  // setting the same scenario again does not restart it
  model.scenario = "drifting";
  assert.equal(at(114.5).offsets[2], 47);
  // lost: the frame reports the loss level
  time.t = 120;
  model.set({ scenario: "lost", duration: 2000 });
  assert.equal(at(121).loss, 0.5);
  assert.equal(at(125).loss, 1);
});

test("SyncModel: spread is read live", () => {
  const { model, at } = manual(CHANNELS, { scenario: "drifting" });
  assert.equal(at(100).offsets[0], 9);
  model.spread = 2.5;
  assert.equal(at(100.1).offsets[0], 22.5);
});

test("SyncModel: controlled offsets override the scenario", () => {
  const { model, time, at } = manual(CHANNELS, { scenario: "lost" });
  at(100);
  time.t = 101;
  model.offsets = { a: 2, b: -4, c: 36 };
  assert.equal(model.controlled, true);
  assert.deepEqual(model.frame.offsets, [2, -4, 36]);
  assert.equal(model.frame.controlled, true);
  assert.equal(model.frame.loss, 0);
  assert.equal(at(102).states[2], "out");
  model.offsets = null;
  assert.equal(model.controlled, false);
  assert.equal(model.frame.controlled, false);
});

test("SyncModel: changing the configuration rebuilds and announces", () => {
  const { model, at } = manual(CHANNELS, { scenario: "drifting" });
  at(100);
  let configs = 0;
  model.addEventListener("config", () => configs++);
  model.set({ threshold: 30 });
  assert.equal(configs, 0);
  model.threshold = 60;
  assert.equal(configs, 1);
  assert.equal(model.threshold, 60);
  // the simulation starts again under the new limit
  assert.equal(model.active, true);
  assert.equal(model.reading.state, "drift");
  assert.equal(at(101).states[2], "drift");
  model.set({ channels: CHANNELS.slice(0, 2), history: 2, frequency: 2 });
  assert.equal(configs, 2);
  assert.equal(model.channels.length, 2);
  assert.equal(model.channels[0].frequency, 2);
  assert.equal(at(102).history[0].length, 40);
  // the same channels again are not a change
  model.set({ channels: CHANNELS.slice(0, 2).map((c) => ({ ...c })) });
  assert.equal(configs, 2);
});

test("SyncModel: start and stop without a browser, enabled gates the clock", () => {
  const { model, time } = manual(CHANNELS, { scenario: "drifting", enabled: false });
  model.start();
  assert.equal(model.active, false);
  assert.equal(model.step(100), null);
  model.enabled = true;
  assert.equal(model.active, true);
  assert.deepEqual(model.frame.offsets, [9, -17, 47]);
  assert.equal(model.frame.t, time.t);
  model.enabled = false;
  assert.equal(model.active, false);
  assert.equal(model.frame, null);
  model.enabled = true;
  model.stop();
  assert.equal(model.active, false);
});

test("SyncModel: pausing redraws the current frame", () => {
  const { model, time } = manual(CHANNELS, { scenario: "drifting" });
  model.start();
  let frames = 0;
  model.subscribe(() => frames++);
  assert.equal(frames, 1);
  time.t = 105;
  model.paused = true;
  assert.equal(frames, 2);
  assert.equal(model.frame.t, 105);
  model.paused = true;
  assert.equal(frames, 2);
  model.stop();
});

test("SyncSource: a part runs its own model or takes the one it is given", () => {
  const emitted = [];
  const host = {
    model: null,
    channels: CHANNELS,
    scenario: "drifting",
    duration: 6000,
    offsets: null,
    threshold: 30,
    range: 90,
    frequency: 1,
    history: 12,
    paused: false,
    spread: 1,
    onStateChange: null,
    emit: (name, detail) => emitted.push([name, detail.state]),
  };
  let readings = 0;
  let configs = 0;
  const source = new SyncSource(host, { onReading: () => readings++, onConfig: () => configs++ });
  const own = source.resolve();
  assert.equal(source.model, own);
  assert.equal(own.scenario, "drifting");
  assert.equal(source.resolve(), own);
  own.step(1);
  assert.equal(readings, 1);
  assert.deepEqual(emitted, [["statechange", "out"]]);
  // the host's own prop changes do not call back into it
  host.threshold = 80;
  source.resolve();
  assert.equal(own.threshold, 80);
  assert.equal(configs, 0);
  readings = 1;
  const sent = emitted.length;
  // a given model replaces the part's own
  const shared = new SyncModel(CHANNELS.slice(0, 1));
  host.model = shared;
  assert.equal(source.resolve(), shared);
  own.step(2);
  assert.equal(readings, 1);
  shared.step(3);
  assert.equal(readings, 2);
  shared.range = 45;
  assert.equal(configs, 1);
  assert.equal(readings, 3);
  // a shared model's state changes are not re-emitted by the part
  assert.equal(emitted.length, sent);
  const frames = [];
  source.watch(null, (f) => frames.push(f));
  assert.equal(frames.length, 1);
  source.dispose();
  shared.step(4, true);
  assert.equal(readings, 3);
  assert.equal(frames.length, 1);
  assert.equal(source.model, null);
});

test("isOn", () => {
  assert.equal(isOn(true), true);
  assert.equal(isOn(""), true);
  assert.equal(isOn("true"), true);
  assert.equal(isOn(false), false);
  assert.equal(isOn("false"), false);
  assert.equal(isOn(null), false);
});

test("SYNC_STEP", () => assert.equal(SYNC_STEP, 0.05));
