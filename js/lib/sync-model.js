// The shared model behind the sync parts.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// `new SyncModel(channels, options)` owns one clock that eases every channel's
// phase offset between scenarios (or follows controlled offsets), steps each
// channel's state with a little hysteresis, and keeps a short offset history.
// Parts read it two ways:
//
// - `model.reading` and the "reading" event: refreshed a few times a second
//   and at once when any stepped state changes. Text readouts and state
//   attributes use it.
// - `model.subscribe(fn)`: every frame, for the parts that draw paths (phase
//   plot, scope, offset strips).
//
// The clock runs while at least one observed element is on screen and the tab
// is visible; under prefers-reduced-motion it draws still frames and scenario
// changes jump to their end. `model.step(t)` draws one frame by hand.
//
// Everything above the SyncModel class is pure maths with no DOM access.

import { createLoop, onReducedMotionChange, prefersReducedMotion } from "../core/motion.js";

/**
 * @typedef {"locked" | "drifting" | "lost"} SyncScenario
 * @typedef {"standby" | "contact" | "critical" | "berserk"} SyncAlert
 * @typedef {"lock" | "drift" | "out"} SyncState
 *
 * @typedef {object} SyncChannel
 * @property {string} id
 * @property {string} label shown at the left of its row, e.g. "LINK 03"
 * @property {number} [frequency] Hz; defaults to the reference frequency. Only changes the trace's shape and the ms conversion.
 * @property {number} [amplitude] 0..1 of the scope's half height; default 1
 * @property {number} [phase] fixed offset from the reference, degrees, in every scenario; default 0
 * @property {number} [noise] jitter on the offset, degrees; default 1.2
 * @property {number} [target] offset the channel eases to when the scenario is "drifting" or "lost", degrees; default 0
 * @property {number} [drift] slip rate once the scenario is "lost", degrees per second; default 0
 *
 * @typedef {object} SyncReading
 * @property {number} ratio 0..100: the mean of max(0, cos offset) over the channels
 * @property {{ id: string, label: string, offset: number, ms: number }} worst the channel furthest from the reference
 * @property {number} drift the fastest-moving channel's offset change over the last second, degrees per second
 * @property {{ id: string, label: string }} fastest the channel the drift rate belongs to
 * @property {string[]} out ids past the limit
 * @property {SyncState} state the worst channel state
 * @property {Record<string, SyncState>} states stepped state by id
 * @property {Record<string, number>} offsets current offsets by id, degrees in -180..180
 *
 * @typedef {object} SyncFrame one frame of the clock, handed to subscribers
 * @property {number} t seconds
 * @property {number[]} offsets offsets by channel index, degrees in -180..180
 * @property {SyncState[]} states stepped state by channel index
 * @property {number} loss 0..1: how far into the "lost" scenario the channels are (tangles the scope)
 * @property {boolean} controlled true when the offsets are controlled (no noise)
 * @property {Float32Array[]} history per channel, oldest to newest, one sample every SYNC_STEP seconds
 *
 * @typedef {object} SyncModelOptions
 * @property {SyncScenario} [scenario] where the channels are heading; every change starts a new transition from where they are now
 * @property {number} [duration] how long a scenario change takes, ms
 * @property {Record<string, number> | null} [offsets] controlled mode: exact offsets by channel id, degrees. Overrides scenario and noise.
 * @property {number} [threshold] the limit, degrees: past it a channel is out; past half of it, drifting
 * @property {number} [range] the offset scale runs from -range to +range degrees
 * @property {number} [frequency] reference frequency, Hz (used for the ms readout and the scope)
 * @property {number} [history] seconds of offset history kept
 * @property {boolean} [paused] freeze on the current frame
 * @property {number} [spread] scales how far the channels fan apart (targets and slip); read live. Default 1.
 * @property {(reading: SyncReading) => void} [onStateChange] called when the stepped state changes: any channel's state, or the aggregate
 * @property {boolean} [enabled] false: no clock runs
 * @property {() => number} [clock] the time source, seconds; defaults to performance.now() / 1000
 */

/* ---- presets --------------------------------------------------------------- */
const LINKS = ["LINK 01", "LINK 02", "LINK 03", "LINK 04", "LINK 05", "LINK 06"];

/** per alert: target offsets, slip rates, noise */
const PRESET_TABLE = {
  standby: { target: [6, -9, 14, -7, 11, 8], drift: [6, -9, 14, -5, 11, -8], noise: 0.9, scenario: "locked" },
  contact: { target: [5, -9, 21, -12, 17, 7], drift: [6, -9, 14, -5, 11, -8], noise: 1.2, scenario: "drifting" },
  critical: { target: [9, -17, 47, -24, 36, 13], drift: [8, -12, 18, -7, 15, -10], noise: 1.6, scenario: "drifting" },
  berserk: { target: [58, -84, 126, -42, 104, -146], drift: [14, -22, 31, -9, 26, -18], noise: 3, scenario: "lost" },
};

const AMPS = [1, 0.94, 0.97, 0.9, 0.96, 0.92];
const FREQ_SKEW = [0, 0.01, -0.015, 0.02, -0.01, 0.015];

/**
 * Channels, scenario and limit for an alert level: all locked; slightly
 * drifting, every channel inside the limit; drifting with two channels past
 * the limit; lost, every channel slipping.
 * @param {SyncAlert} alert
 * @returns {{ channels: SyncChannel[], scenario: SyncScenario, threshold: number, duration: number }}
 */
export function syncPreset(alert) {
  const row = PRESET_TABLE[alert];
  return {
    channels: LINKS.map((label, i) => ({
      id: `l${i + 1}`,
      label,
      frequency: 1 + FREQ_SKEW[i],
      amplitude: AMPS[i],
      noise: row.noise,
      target: row.target[i],
      drift: row.drift[i],
    })),
    scenario: row.scenario,
    threshold: 30,
    duration: alert === "berserk" ? 3000 : 6000,
  };
}

/* ---- maths ----------------------------------------------------------------- */
/** history sample period, s */
export const SYNC_STEP = 0.05;
/** readings update rate, s */
export const TEXT_EVERY = 0.12;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** wrap degrees into -180 (exclusive) .. 180 (inclusive) */
export const wrapDeg = (d) => {
  const r = ((((d + 180) % 360) + 360) % 360) - 180;
  return r === -180 ? 180 : r;
};
/** smoothstep, clamped to 0..1 */
export const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
/** integral of ease from 0 to u */
export const easeInt = (u) => {
  const x = clamp(u, 0, 1);
  return x * x * x - (x * x * x * x) / 2;
};
const hash = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
/** smooth value noise in -1..1 */
export const vnoise = (t, seed) => {
  const i = Math.floor(t);
  const f = t - i;
  const a = hash(i + seed * 57.3);
  const b = hash(i + 1 + seed * 57.3);
  return (a + (b - a) * f * f * (3 - 2 * f)) * 2 - 1;
};

/* ---- formatting ------------------------------------------------------------ */
/** "+1.2", "−3.4", "0.0" (true minus sign) */
export const signed = (v, digits = 1) => {
  const r = v.toFixed(digits);
  if (Number(r) === 0) return (0).toFixed(digits);
  return v > 0 ? `+${r}` : r.replace("-", "−");
};
/** "±0", "+30", "−30" */
export const tickLabel = (v) => (v === 0 ? "±0" : v > 0 ? `+${v}` : `−${-v}`);

/* ---- simulation ------------------------------------------------------------ */
/** per scenario: how far the targets (s) and the slip (l) are applied */
export const LEVEL = {
  locked: { s: 0, l: 0 },
  drifting: { s: 1, l: 0 },
  lost: { s: 1, l: 1 },
};

/**
 * One transition between scenarios.
 * @typedef {{ t0: number, T: number, s0: number, s1: number, l0: number, l1: number, w0: number[] }} SyncSegment
 *
 * @typedef {object} SyncSim
 * @property {Required<SyncChannel>[]} ch
 * @property {SyncSegment} seg
 * @property {SyncScenario} scenario
 * @property {Float32Array[]} hist
 * @property {number} N samples of history per channel
 * @property {number} lastT time of the newest history sample, s
 * @property {SyncState[]} st
 * @property {SyncState} agg
 * @property {number} lastText time of the last reading, s
 */

/** target level, slip level and eased progress of a segment at time t */
export const levels = (seg, t) => {
  const e = seg.T > 0 ? ease((t - seg.t0) / seg.T) : t >= seg.t0 ? 1 : 0;
  return { s: seg.s0 + (seg.s1 - seg.s0) * e, l: seg.l0 + (seg.l1 - seg.l0) * e, e };
};
const lossInt = (seg, t) => {
  const d = Math.max(0, t - seg.t0);
  const tail = seg.T > 0 ? seg.T * easeInt(d / seg.T) + Math.max(0, d - seg.T) : d;
  return seg.l0 * d + (seg.l1 - seg.l0) * tail;
};
/** accumulated slip of channel k (unwrapped degrees) */
export const slipAt = (seg, ch, k, t, e) =>
  seg.l1 > 0 ? (seg.w0[k] ?? 0) + ch.drift * lossInt(seg, t) : (seg.w0[k] ?? 0) * (1 - e);

/**
 * Offset of channel k at time t, degrees in -180..180.
 * @param {SyncSim} sim
 * @param {number} k
 * @param {number} t seconds
 * @param {Record<string, number> | null} [controlled] exact offsets by id; skips the simulation
 * @param {number} [spread]
 */
export function offsetAt(sim, k, t, controlled, spread = 1) {
  const ch = sim.ch[k];
  if (controlled) return wrapDeg(controlled[ch.id] ?? 0);
  const { s, l, e } = levels(sim.seg, t);
  const jitter = ch.noise * (1 + 3 * l) * (0.65 * vnoise(t * 0.7, k + 1) + 0.35 * vnoise(t * 5, k + 11));
  return wrapDeg(ch.phase + spread * (s * ch.target + slipAt(sim.seg, ch, k, t, e)) + jitter);
}

/**
 * Fill in every channel default.
 * @param {SyncChannel[]} list
 * @param {number} frequency the reference frequency, Hz
 * @returns {Required<SyncChannel>[]}
 */
export const resolveChannels = (list, frequency = 1) =>
  (list ?? []).map((c) => ({
    id: c.id,
    label: c.label,
    frequency: c.frequency ?? frequency,
    amplitude: c.amplitude ?? 1,
    phase: c.phase ?? 0,
    noise: c.noise ?? 1.2,
    target: c.target ?? 0,
    drift: c.drift ?? 0,
  }));

/**
 * The reading before any frame: every channel locked at 0, or at its controlled offset.
 * @param {Required<SyncChannel>[]} ch
 * @param {Record<string, number> | null} [offsets]
 * @returns {SyncReading}
 */
export function initialReading(ch, offsets) {
  const off = ch.map((c) => (offsets ? wrapDeg(offsets[c.id] ?? 0) : 0));
  let worst = 0;
  let sum = 0;
  off.forEach((o, k) => {
    sum += Math.max(0, Math.cos((o * Math.PI) / 180));
    if (Math.abs(o) > Math.abs(off[worst])) worst = k;
  });
  const wc = ch[worst];
  return {
    ratio: ch.length ? (sum / ch.length) * 100 : 100,
    worst: { id: wc?.id ?? "", label: wc?.label ?? "", offset: off[worst] ?? 0, ms: wc ? ((off[worst] ?? 0) / 360 / wc.frequency) * 1000 : 0 },
    drift: 0,
    fastest: { id: ch[0]?.id ?? "", label: ch[0]?.label ?? "" },
    out: [],
    state: "lock",
    states: Object.fromEntries(ch.map((c) => [c.id, "lock"])),
    offsets: Object.fromEntries(ch.map((c, k) => [c.id, off[k]])),
  };
}

/**
 * A simulation resting in `scenario` at time t0, with its history filled in.
 * @param {Required<SyncChannel>[]} ch resolved channels
 * @param {number} t0 seconds
 * @param {{ scenario?: SyncScenario, history?: number, offsets?: Record<string, number> | null, spread?: number }} [options]
 * @returns {SyncSim}
 */
export function createSim(ch, t0, { scenario = "locked", history = 12, offsets = null, spread = 1 } = {}) {
  const N = Math.max(8, Math.round(history / SYNC_STEP));
  const lv = LEVEL[scenario] ?? LEVEL.locked;
  const sim = {
    ch,
    seg: { t0, T: 0, s0: lv.s, s1: lv.s, l0: lv.l, l1: lv.l, w0: ch.map(() => 0) },
    scenario,
    hist: ch.map(() => new Float32Array(N)),
    N,
    lastT: Math.floor(t0 / SYNC_STEP) * SYNC_STEP,
    st: ch.map(() => "lock"),
    agg: "lock",
    lastText: -1,
  };
  for (let k = 0; k < ch.length; k++) {
    for (let j = 0; j < N; j++) sim.hist[k][j] = offsetAt(sim, k, sim.lastT - (N - 1 - j) * SYNC_STEP, offsets, spread);
  }
  return sim;
}

/**
 * Start a transition to `scenario` from where the channels are at time t.
 * @param {SyncSim} sim
 * @param {SyncScenario} scenario
 * @param {number} t seconds
 * @param {number} seconds how long the transition takes; 0 jumps
 */
export function retargetSim(sim, scenario, t, seconds) {
  const { s, l, e } = levels(sim.seg, t);
  const w0 = sim.ch.map((c, k) => slipAt(sim.seg, c, k, t, e));
  const lv = LEVEL[scenario] ?? LEVEL.locked;
  sim.seg = { t0: t, T: Math.max(0, seconds), s0: s, s1: lv.s, l0: l, l1: lv.l, w0 };
  sim.scenario = scenario;
}

/**
 * Append the history samples due by time t (one every SYNC_STEP seconds).
 * @returns {number} how many samples were added
 */
export function advanceSim(sim, t, offsets, spread = 1) {
  const { N, ch } = sim;
  const target = Math.floor(t / SYNC_STEP) * SYNC_STEP;
  let steps = Math.round((target - sim.lastT) / SYNC_STEP);
  if (steps <= 0) return 0;
  if (steps > N) {
    sim.lastT = target - N * SYNC_STEP;
    steps = N;
  }
  for (let k = 0; k < ch.length; k++) {
    const h = sim.hist[k];
    h.copyWithin(0, steps);
    for (let s = 0; s < steps; s++) h[N - steps + s] = offsetAt(sim, k, sim.lastT + (s + 1) * SYNC_STEP, offsets, spread);
  }
  sim.lastT = target;
  return steps;
}

/**
 * A channel's next stepped state, with hysteresis on the way back down.
 * @param {SyncState} prev
 * @param {number} a absolute offset, degrees
 * @param {number} lim the limit, degrees
 * @returns {SyncState}
 */
export function nextState(prev, a, lim) {
  const warn = lim / 2;
  const hyst = Math.max(1, lim * 0.06);
  if (prev === "out") return a > lim - hyst ? "out" : a > warn ? "drift" : "lock";
  if (prev === "drift") return a > lim ? "out" : a < warn - hyst ? "lock" : "drift";
  return a > lim ? "out" : a > warn ? "drift" : "lock";
}

/**
 * Compute the frame at time t and step every channel's state.
 * @param {SyncSim} sim
 * @param {number} t seconds
 * @param {{ threshold?: number, offsets?: Record<string, number> | null, spread?: number }} [options]
 * @returns {{ frame: SyncFrame, changed: boolean }} `changed` when any stepped state (or the aggregate) changed
 */
export function drawSim(sim, t, { threshold = 30, offsets = null, spread = 1 } = {}) {
  const { ch } = sim;
  const l = offsets ? 0 : levels(sim.seg, t).l;
  const off = ch.map((_, k) => offsetAt(sim, k, t, offsets, spread));

  let changed = false;
  for (let k = 0; k < ch.length; k++) {
    const next = nextState(sim.st[k], Math.abs(off[k]), threshold);
    if (next !== sim.st[k]) {
      sim.st[k] = next;
      changed = true;
    }
  }
  const agg = sim.st.includes("out") ? "out" : sim.st.includes("drift") ? "drift" : "lock";
  if (agg !== sim.agg) {
    changed = true;
    sim.agg = agg;
  }
  return { frame: { t, offsets: off, states: sim.st.slice(), loss: l, controlled: !!offsets, history: sim.hist }, changed };
}

/**
 * The readings for a frame.
 * @param {SyncSim} sim
 * @param {number[]} off offsets by channel index
 * @returns {SyncReading}
 */
export function readSim(sim, off) {
  const { ch, N } = sim;
  let worst = 0;
  let sumCos = 0;
  for (let k = 0; k < ch.length; k++) {
    sumCos += Math.max(0, Math.cos((off[k] * Math.PI) / 180));
    if (Math.abs(off[k]) > Math.abs(off[worst])) worst = k;
  }
  const back = Math.min(N - 1, Math.round(1 / SYNC_STEP));
  let fast = 0;
  let rate = 0;
  for (let k = 0; k < ch.length; k++) {
    const r = wrapDeg(sim.hist[k][N - 1] - sim.hist[k][N - 1 - back]) / (back * SYNC_STEP);
    if (Math.abs(r) > Math.abs(rate)) {
      rate = r;
      fast = k;
    }
  }
  const wc = ch[worst];
  const ms = wc ? (off[worst] / 360 / wc.frequency) * 1000 : 0;
  return {
    ratio: ch.length ? (sumCos / ch.length) * 100 : 100,
    worst: { id: wc?.id ?? "", label: wc?.label ?? "", offset: off[worst] ?? 0, ms },
    drift: rate,
    fastest: { id: ch[fast]?.id ?? "", label: ch[fast]?.label ?? "" },
    out: ch.filter((_, k) => sim.st[k] === "out").map((c) => c.id),
    state: sim.agg,
    states: Object.fromEntries(ch.map((c, k) => [c.id, sim.st[k]])),
    offsets: Object.fromEntries(ch.map((c, k) => [c.id, off[k]])),
  };
}

/* ---- the model -------------------------------------------------------------- */
const DEFAULTS = {
  scenario: "locked",
  duration: 6000,
  offsets: null,
  threshold: 30,
  range: 90,
  frequency: 1,
  history: 12,
  paused: false,
  spread: 1,
  onStateChange: null,
  enabled: true,
};
/** options that rebuild the simulation when they change (with the channels) */
const CONFIG_KEYS = ["threshold", "range", "frequency", "history"];

const defaultClock = () => performance.now() / 1000;

function notify(target, type, detail) {
  const event = new Event(type);
  event.detail = detail;
  target.dispatchEvent(event);
}

/**
 * The observable sync model.
 *
 *   const model = new SyncModel(channels, { scenario: "drifting" });
 *   const off = model.subscribe((frame) => draw(frame));  // every frame
 *   model.addEventListener("reading", () => show(model.reading));
 *   model.start(el);       // run while el is on screen
 *   model.scenario = "lost";
 *   model.stop();
 *
 * Events (each with `event.detail` set to the reading): "reading" when
 * `model.reading` is refreshed, "statechange" when a stepped state changes,
 * "config" when the channels, threshold, range, frequency or history change.
 */
export class SyncModel extends EventTarget {
  #o = { ...DEFAULTS };
  #clock = defaultClock;
  #rawChannels = [];
  #chKey = "[]";
  /** @type {SyncSim | null} */
  #sim = null;
  /** @type {SyncFrame | null} */
  #last = null;
  #listeners = new Set();
  /** observed element -> its loop while the clock runs */
  #els = new Map();
  #bare = null; // the loop used when no element is observed
  #wanted = false;
  #auto = false;
  #stepped = false; // a simulation made by step() lives until stop()
  #stamp = -1;
  #offMotion = null;

  /**
   * @param {SyncChannel[] | null} [channels]
   * @param {SyncModelOptions} [options]
   */
  constructor(channels, options = {}) {
    super();
    if (typeof options.clock === "function") this.#clock = options.clock;
    this.#rawChannels = JSON.parse(JSON.stringify(channels ?? []));
    this.#chKey = JSON.stringify(this.#rawChannels);
    for (const k of Object.keys(DEFAULTS)) if (options[k] !== undefined && options[k] !== null) this.#o[k] = options[k];
    /** @type {Required<SyncChannel>[]} resolved channels */
    this.channels = resolveChannels(this.#rawChannels, this.#o.frequency);
    /** @type {SyncReading} live readings, refreshed a few times a second and on every state change */
    this.reading = initialReading(this.channels, this.#o.offsets);
  }

  /* ---- configuration ---- */
  get threshold() { return this.#o.threshold; }
  set threshold(v) { this.set({ threshold: v }); }
  get range() { return this.#o.range; }
  set range(v) { this.set({ range: v }); }
  get frequency() { return this.#o.frequency; }
  set frequency(v) { this.set({ frequency: v }); }
  /** seconds of history */
  get history() { return this.#o.history; }
  set history(v) { this.set({ history: v }); }
  get scenario() { return this.#o.scenario; }
  set scenario(v) { this.set({ scenario: v }); }
  get duration() { return this.#o.duration; }
  set duration(v) { this.set({ duration: v }); }
  get offsets() { return this.#o.offsets; }
  set offsets(v) { this.set({ offsets: v }); }
  get paused() { return this.#o.paused; }
  set paused(v) { this.set({ paused: v }); }
  get spread() { return this.#o.spread; }
  set spread(v) { this.set({ spread: v }); }
  get onStateChange() { return this.#o.onStateChange; }
  set onStateChange(v) { this.set({ onStateChange: v }); }
  get enabled() { return this.#o.enabled; }
  set enabled(v) { this.set({ enabled: v }); }
  /** true when the offsets are controlled */
  get controlled() { return !!this.#o.offsets; }
  /** true while a simulation exists (started and enabled) */
  get active() { return !!this.#sim; }
  /** true while the clock is producing frames on its own */
  get running() {
    if (this.#bare) return true;
    for (const loop of this.#els.values()) if (loop) return true;
    return false;
  }
  /** the latest frame, or null before the first */
  get frame() { return this.#last; }

  /**
   * Change several options at once. A key that is absent (or undefined) is
   * left alone; `offsets: null` leaves controlled mode. `channels` may be
   * passed here too. Changing channels, threshold, range, frequency or history
   * rebuilds the simulation; a scenario change starts a transition.
   * @param {SyncModelOptions & { channels?: SyncChannel[] | null }} options
   */
  set(options = {}) {
    const o = this.#o;
    let config = false;
    let redraw = false;
    if ("channels" in options && options.channels !== undefined) {
      const key = JSON.stringify(options.channels ?? []);
      if (key !== this.#chKey) {
        this.#chKey = key;
        this.#rawChannels = JSON.parse(key);
        config = true;
      }
    }
    for (const k of CONFIG_KEYS) {
      if (options[k] !== undefined && options[k] !== null && options[k] !== o[k]) {
        o[k] = options[k];
        config = true;
      }
    }
    if (options.duration !== undefined && options.duration !== null) o.duration = options.duration;
    if (options.spread !== undefined && options.spread !== null) o.spread = options.spread;
    if ("onStateChange" in options && options.onStateChange !== undefined) o.onStateChange = options.onStateChange || null;
    if ("offsets" in options && options.offsets !== undefined) {
      const v = options.offsets || null;
      if (v !== o.offsets) {
        o.offsets = v;
        redraw = true;
      }
    }
    if (options.paused !== undefined && !!options.paused !== o.paused) {
      o.paused = !!options.paused;
      redraw = true;
    }
    const scenario = options.scenario !== undefined && options.scenario !== null ? options.scenario : o.scenario;
    o.scenario = scenario;
    if (options.enabled !== undefined) o.enabled = !!options.enabled;

    if (config) {
      this.channels = resolveChannels(this.#rawChannels, o.frequency);
      this.#halt();
      this.reading = initialReading(this.channels, o.offsets);
      this.#reconcile();
      notify(this, "config", this.reading);
      return;
    }
    const wasActive = !!this.#sim;
    this.#reconcile();
    if (!this.#sim || !wasActive) return;
    if (this.#sim.scenario !== scenario) {
      const t = this.#clock();
      retargetSim(this.#sim, scenario, t, prefersReducedMotion() ? 0 : Math.max(0, o.duration) / 1000);
      this.#frame(t);
    }
    if (redraw) this.#restart();
  }

  /* ---- reading it ---- */
  /**
   * Call `fn(frame)` every frame; called at once with the latest frame if there is one.
   * @param {(frame: SyncFrame) => void} fn
   * @returns {() => void} unsubscribe
   */
  subscribe(fn) {
    this.#listeners.add(fn);
    if (this.#last) fn(this.#last);
    return () => {
      this.#listeners.delete(fn);
    };
  }

  /* ---- running it ---- */
  /**
   * Run the clock only while at least one observed element is on screen. A
   * model nobody started is started by its first observer and stopped when the
   * last one leaves.
   * @param {Element | null} el
   * @returns {() => void} unobserve
   */
  observe(el) {
    if (!el) return () => {};
    if (!this.#els.has(el)) this.#els.set(el, null);
    if (!this.#wanted) {
      this.#wanted = true;
      this.#auto = true;
    }
    this.#reconcile();
    this.#syncLoops();
    return () => {
      if (!this.#els.has(el)) return;
      this.#els.get(el)?.stop();
      this.#els.delete(el);
      if (this.#auto && this.#els.size === 0) {
        this.#wanted = false;
        this.#auto = false;
        this.#halt();
      } else {
        this.#syncLoops();
      }
    };
  }

  /**
   * Start the clock. With an element, it runs only while that element (or any
   * other observed one) is on screen; with none it runs whenever the tab is
   * visible. Draws the first frame at once.
   * @param {Element | null} [el]
   */
  start(el) {
    this.#wanted = true;
    this.#auto = false;
    if (el && !this.#els.has(el)) this.#els.set(el, null);
    this.#reconcile();
    this.#syncLoops();
    return this;
  }

  /** Stop the clock, forget the observed elements and drop the simulation. */
  stop() {
    this.#wanted = false;
    this.#auto = false;
    this.#stepped = false;
    this.#halt();
    this.#els.clear();
    return this;
  }

  /**
   * Draw one frame by hand at time `t` (seconds; defaults to the clock),
   * creating the simulation if there is none. For tests and scripted playback.
   * @param {number} [t]
   * @param {boolean} [force] refresh the reading even if it is not due
   * @returns {SyncFrame | null}
   */
  step(t = this.#clock(), force = false) {
    if (!this.#o.enabled) return null;
    this.#stepped = true;
    if (!this.#sim) this.#boot(t);
    else this.#frame(t, force);
    return this.#last;
  }

  #reconcile() {
    const on = (this.#wanted || this.#stepped) && this.#o.enabled;
    if (on && !this.#sim) {
      this.#boot(this.#clock());
      this.#restart();
    } else if (!on && this.#sim) {
      this.#halt();
    }
  }

  #boot(t0) {
    const o = this.#o;
    this.#sim = createSim(this.channels, t0, { scenario: o.scenario, history: o.history, offsets: o.offsets, spread: o.spread });
    this.#offMotion ??= onReducedMotionChange(() => this.#restart());
    this.#frame(t0, true);
  }

  #halt() {
    this.#stopLoops();
    this.#offMotion?.();
    this.#offMotion = null;
    this.#sim = null;
    this.#last = null;
  }

  /** frames may run by themselves: not paused, motion allowed */
  #moving() {
    return !!this.#sim && this.#wanted && !this.#o.paused && !prefersReducedMotion();
  }

  #stopLoops() {
    for (const [el, loop] of this.#els) {
      loop?.stop();
      this.#els.set(el, null);
    }
    this.#bare?.stop();
    this.#bare = null;
  }

  #syncLoops() {
    if (!this.#moving()) {
      this.#stopLoops();
      return;
    }
    const tick = (now) => {
      // several observed elements share one frame
      if (now === this.#stamp) return;
      this.#stamp = now;
      if (this.#moving()) this.#frame(this.#clock());
    };
    for (const [el, loop] of this.#els) {
      if (!loop) this.#els.set(el, createLoop(el, tick));
    }
    if (this.#els.size > 0) {
      this.#bare?.stop();
      this.#bare = null;
    } else if (!this.#bare && typeof requestAnimationFrame === "function") {
      let raf = requestAnimationFrame(function frame(now) {
        tick(now);
        raf = requestAnimationFrame(frame);
      });
      this.#bare = { stop: () => cancelAnimationFrame(raf) };
    }
  }

  /** resume the loop, or draw one still frame when it may not run */
  #restart() {
    if (!this.#sim) return;
    this.#syncLoops();
    if (!this.#moving()) this.#frame(this.#clock());
  }

  #frame(t, force = false) {
    const sim = this.#sim;
    if (!sim) return;
    const o = this.#o;
    advanceSim(sim, t, o.offsets, o.spread);
    const { frame, changed } = drawSim(sim, t, { threshold: o.threshold, offsets: o.offsets, spread: o.spread });
    this.#last = frame;
    for (const fn of [...this.#listeners]) fn(frame);

    // readings, a few times a second so they can be read
    if (force || changed || t - sim.lastText >= TEXT_EVERY || t < sim.lastText) {
      sim.lastText = t;
      const reading = readSim(sim, frame.offsets);
      this.reading = reading;
      notify(this, "reading", reading);
      if (changed) {
        o.onStateChange?.(reading);
        notify(this, "statechange", reading);
      }
    }
  }
}

/* ---- what a part takes -------------------------------------------------------- */
/**
 * Props shared by every sync part: a `model` to draw from, or `channels` and
 * the model options to run its own. Spread into an element's `static props`.
 */
export const SYNC_SOURCE_PROPS = {
  model: { type: Object, attr: false },
  channels: { type: "json", default: () => [] },
  scenario: { type: String, default: "locked" },
  duration: { type: Number, default: 6000 },
  offsets: { type: "json", default: null },
  threshold: { type: Number, default: 30 },
  range: { type: Number, default: 90 },
  frequency: { type: Number, default: 1 },
  history: { type: Number, default: 12 },
  paused: { type: Boolean },
  spread: { type: Number, default: 1 },
  onStateChange: { type: Function },
};

/** A boolean prop that defaults to on: `show-x="false"` or `el.showX = false` turns it off. */
export const FLAG_ON = { type: "flag", default: true };
/** Read a FLAG_ON prop. */
export const isOn = (v) => v !== false && v !== "false" && v !== null && v !== undefined;

/** The model options held by a part's props. */
export const syncOptionsOf = (host) => ({
  scenario: host.scenario,
  duration: host.duration,
  offsets: host.offsets || null,
  threshold: host.threshold,
  range: host.range,
  frequency: host.frequency,
  history: host.history,
  paused: host.paused,
  spread: host.spread,
  onStateChange: host.onStateChange || null,
});

/**
 * A part's link to its model: the one it was handed (`host.model`), or its own
 * built from `host.channels` and the option props.
 *
 *   const source = new SyncSource(host, { onReading, onConfig });
 *   const model = source.resolve();   // on every render
 *   source.watch(svg, drawFrame);     // after the DOM for that model is built
 *   source.dispose();                 // on disconnect
 */
export class SyncSource {
  /** @type {SyncModel | null} */
  model = null;
  #host;
  #hooks;
  #own = null;
  #el = null;
  #watched = null;
  #unobserve = null;
  #unsubscribe = null;
  #onReading = (e) => this.#hooks.onReading?.(e.detail);
  #quiet = false;
  #onConfig = () => {
    if (!this.#quiet) this.#hooks.onConfig?.();
  };
  #onState = (e) => {
    if (this.model === this.#own) this.#host.emit?.("statechange", e.detail);
  };

  /**
   * @param {object} host the element holding the SYNC_SOURCE_PROPS
   * @param {{ onReading?: (reading: SyncReading) => void, onConfig?: () => void }} [hooks]
   */
  constructor(host, hooks = {}) {
    this.#host = host;
    this.#hooks = hooks;
  }

  /** Pick or update the model for the host's current props. */
  resolve() {
    const host = this.#host;
    const given = host.model || null;
    let model = given;
    if (!given) {
      const options = syncOptionsOf(host);
      if (this.#own) {
        // the host is already rendering for this change
        this.#quiet = true;
        this.#own.set({ channels: host.channels, ...options });
        this.#quiet = false;
      } else this.#own = new SyncModel(host.channels, options);
      model = this.#own;
    }
    if (model !== this.model) {
      this.#release();
      this.model = model;
      model.addEventListener("reading", this.#onReading);
      model.addEventListener("config", this.#onConfig);
      model.addEventListener("statechange", this.#onState);
    }
    if (given) this.#own = null;
    return model;
  }

  /** Keep the clock running while `el` is on screen and call `draw(frame)` every frame. */
  watch(el, draw) {
    const model = this.model;
    if (!model) return;
    if (el !== this.#el || model !== this.#watched) {
      this.#unobserve?.();
      this.#el = el;
      this.#watched = model;
      this.#unobserve = model.observe(el);
    }
    this.#unsubscribe?.();
    this.#unsubscribe = model.subscribe(draw);
  }

  #release() {
    this.#unsubscribe?.();
    this.#unobserve?.();
    this.#unsubscribe = this.#unobserve = this.#el = this.#watched = null;
    if (this.model) {
      this.model.removeEventListener("reading", this.#onReading);
      this.model.removeEventListener("config", this.#onConfig);
      this.model.removeEventListener("statechange", this.#onState);
    }
    this.model = null;
  }

  /** Let go of the model; a model the part made itself stops. */
  dispose() {
    this.#release();
    this.#own = null;
  }
}
