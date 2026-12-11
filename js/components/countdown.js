// <eva-countdown-digits>: the bevelled seven-segment M:SS:CC numerals.
// <eva-countdown>: the countdown panel around them, which owns the timer.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <eva-countdown-digits mins="4" secs="54" centis="08"></eva-countdown-digits>
//
//   <eva-countdown duration="300" remaining="294.08" tempo="racing" loop running></eva-countdown>
//   <eva-countdown bare duration="90" running></eva-countdown>
//
// <eva-countdown-digits> attributes: mins, secs, centis (strings; the first
// character of mins and the first two of secs and centis are drawn).
//
// <eva-countdown> attributes (times are seconds, fractions allowed):
//   duration      full length of the countdown (default 300)
//   remaining     time on the clock at the start and after reset()
//                 (default: duration); changing it moves the clock there
//   running       present while the clock runs; add or remove it to start or pause
//   tempo         stop | slow | normal | racing | danger: drain speed (default normal, 1 s/s)
//   power         internal (drains) | external (recharges up to charge-max)
//   charge-max    ceiling of the external recharge (default: duration)
//   loop          restart from the top at zero instead of stopping
//   bare          only the chassis and the digits, no heading or controls
//   label, label-jp   the two heading texts
// Properties: every attribute, plus read-only `timeLeft` (seconds on the
// clock now) and `state` ("running" | "paused" | "complete", mirrored in
// data-state).
// Methods: start(), pause(), reset().
// Events: eva-tick { remaining, mins, secs, centis, text } whenever the
// display changes; eva-complete { loop } when the clock reaches zero;
// eva-change { power, tempo } when the user works the panel controls.

import { EvaElement, define } from "../core/element.js";
import { h, s, setAttrs } from "../core/dom.js";
import { playSfx } from "../core/sfx.js";
import { SEG_POLYS, TEMPOS, TICK_MS, advanceCountdown, digitLayout, formatCountdown, segmentsOf } from "../lib/countdown.js";

export class EvaCountdownDigits extends EvaElement {
  static props = {
    mins: { type: String, default: "0" },
    secs: { type: String, default: "00" },
    centis: { type: String, default: "00" },
  };

  mount() {
    // the glyph slots never move; only the lit state of the segments changes
    this.$glyphs = [];
    const groups = digitLayout().map((it) => {
      const g = s("g", { transform: `translate(${it.x}, ${it.yOff}) scale(${it.scale})` });
      if (it.ch === ":") {
        g.append(s("circle", { cx: 9, cy: 31, r: 5.2, class: "eva-7seg-on" }), s("circle", { cx: 9, cy: 69, r: 5.2, class: "eva-7seg-on" }));
        this.$glyphs.push(null);
      } else {
        g.append(...SEG_POLYS.map((points) => s("polygon", { points, class: "eva-7seg-off" })));
        this.$glyphs.push(g);
      }
      return g;
    });
    this.$svg = s(
      "svg",
      { viewBox: "0 0 338 104", class: "eva-cd-svg", "data-bloom": "true", role: "img", preserveAspectRatio: "xMidYMid meet" },
      s("g", { transform: "translate(8, 2) skewX(-5)" }, groups),
    );
    this.replaceChildren(this.$svg);
  }

  render() {
    const { mins, secs, centis } = this;
    this.$svg.setAttribute("aria-label", `${mins}:${secs}.${centis}`);
    digitLayout(mins, secs, centis).forEach((it, i) => {
      const g = this.$glyphs[i];
      if (!g) return;
      const lit = segmentsOf(it.ch);
      for (let k = 0; k < lit.length; k += 1) {
        const cls = lit[k] ? "eva-7seg-on" : "eva-7seg-off";
        const poly = g.children[k];
        if (poly.getAttribute("class") !== cls) poly.setAttribute("class", cls);
      }
    });
  }
}

define("eva-countdown-digits", EvaCountdownDigits);

const POWER_SFX = { internal: "alert", external: "select" };

export class EvaCountdown extends EvaElement {
  static props = {
    duration: { type: Number, default: 300 },
    remaining: { type: Number, default: null },
    running: { type: Boolean },
    tempo: { type: String, default: "normal" },
    power: { type: String, default: "internal" },
    chargeMax: { type: Number, default: null },
    loop: { type: Boolean },
    bare: { type: Boolean },
    label: { type: String, default: "ACTIVE TIME REMAINING" },
    labelJp: { type: String, default: "活動限界まで" },
  };

  // The clock is an anchor: `#left` seconds were on it at time `#at`. Its
  // reading is always worked out from the anchor and the current time, so late
  // or dropped interval ticks cannot make it drift.
  #left = null;
  #at = 0;
  #opts = null;
  #timer = 0;
  #done = false;
  #shown = "";
  #fresh = false;

  /** Seconds on the clock right now. */
  get timeLeft() {
    if (this.#left === null) return this.#startValue();
    return this.#timer ? this.#read(performance.now()).remaining : this.#left;
  }

  /** "running", "paused", or "complete" once the clock has stopped at zero. */
  get state() {
    return this.#done ? "complete" : this.running ? "running" : "paused";
  }

  /** Run the clock. A clock that stopped at zero starts again from the top. */
  start() {
    if (this.#done || (this.#left !== null && this.#left <= 0 && this.power !== "external")) this.reset();
    this.running = true;
  }

  /** Hold the clock where it is. */
  pause() {
    this.#halt();
    this.running = false;
  }

  /** Put the clock back to its starting time. It keeps running if it was running. */
  reset() {
    this.#moveTo(this.#startValue());
    this.#paint();
  }

  mount() {
    this.classList.add("eva-countdown-chassis");
    if (this.#left === null) this.#left = this.#startValue();
    this.#opts = this.#options();
    this.#fresh = true;
    this.#shown = "";
    this.$digits = document.createElement("eva-countdown-digits");
    // disconnecting holds the clock; it resumes from the same reading
    this.cleanup(() => this.#halt());
  }

  render(changed) {
    const fresh = this.#fresh;
    this.#fresh = false;

    // settle the time run so far under the old settings before applying new ones
    const wasLoop = this.#opts.loop;
    const completed = fresh ? 0 : this.#advance(true);
    if (!fresh) {
      if (changed.has("remaining") || (changed.has("duration") && this.remaining === null && !this.running)) {
        this.#moveTo(this.#startValue());
      }
    }
    this.#opts = this.#options();

    if (fresh || changed.has("bare")) this.#build();
    this.dataset.power = this.power === "external" ? "external" : "internal";
    if (!this.bare) {
      this.$en.textContent = this.label;
      this.$jp.textContent = this.labelJp;
      const tempo = TEMPOS.includes(this.tempo) ? this.tempo : "normal";
      for (const lamp of this.$lamps.children) {
        const on = lamp.value === tempo;
        setAttrs(lamp, { "aria-checked": String(on), tabindex: on ? 0 : -1, "data-checked": on, "data-unchecked": !on });
      }
      for (const box of this.$power) {
        const on = box.value === this.dataset.power;
        setAttrs(box, { "data-lit": String(on), "aria-pressed": String(on) });
      }
    }

    if (this.running && !this.#timer) {
      this.#done = false;
      this.#at = performance.now();
      this.#timer = setInterval(() => this.#tick(), TICK_MS);
    } else if (!this.running && this.#timer) {
      this.#halt();
    }
    this.#paint();
    if (completed) this.emit("complete", { loop: wasLoop });
  }

  #startValue() {
    return Math.max(0, this.remaining ?? this.duration);
  }

  #options() {
    return { power: this.power, tempo: this.tempo, duration: this.duration, chargeMax: this.chargeMax, loop: this.loop };
  }

  #read(now) {
    return advanceCountdown(this.#left, (now - this.#at) / 1000, this.#opts);
  }

  // re-anchor the clock at `seconds`, now
  #moveTo(seconds) {
    this.#left = seconds;
    this.#at = performance.now();
    if (seconds > 0) this.#done = false;
  }

  #halt() {
    if (!this.#timer) return;
    this.#left = this.#read(performance.now()).remaining;
    clearInterval(this.#timer);
    this.#timer = 0;
  }

  // Work out the reading now. The anchor moves only when asked to or when the
  // clock crossed zero; a clock that is not looping stops there. Returns the
  // number of zero crossings.
  #advance(reanchor) {
    if (!this.#timer) return 0;
    const now = performance.now();
    const { remaining, completed } = this.#read(now);
    if (reanchor || completed) {
      this.#left = remaining;
      this.#at = now;
    }
    if (completed && !this.#opts.loop) {
      this.#done = true;
      clearInterval(this.#timer);
      this.#timer = 0;
      this.running = false;
    }
    return completed;
  }

  #tick() {
    const loop = this.#opts.loop;
    const completed = this.#advance(false);
    this.#paint();
    if (completed) this.emit("complete", { loop });
  }

  // show the current reading; announces it when the display changed
  #paint() {
    const remaining = this.timeLeft;
    const t = formatCountdown(remaining);
    this.dataset.state = this.state;
    if (!this.$digits || t.text === this.#shown) return;
    const first = this.#shown === "";
    this.#shown = t.text;
    this.$digits.mins = t.mins;
    this.$digits.secs = t.secs;
    this.$digits.centis = t.centis;
    if (!first) this.emit("tick", { remaining, ...t });
  }

  #build() {
    if (this.bare) {
      this.replaceChildren(this.$digits);
      return;
    }
    this.$jp = h("span", { class: "eva-cd-jp" });
    this.$en = h("span", { class: "eva-cd-en" });
    this.$lamps = h(
      "div",
      { class: "eva-cd-lamps", role: "radiogroup", "aria-label": "Countdown drain tempo", "aria-orientation": "horizontal" },
      TEMPOS.map((tempo) =>
        h(
          "button",
          { class: "eva-cd-lamp", role: "radio", type: "button", value: tempo },
          h("span", null, tempo.toUpperCase()),
          h("i", { class: "eva-cd-lamp-bar", "aria-hidden": "true" }),
        ),
      ),
    );
    const powerBox = (value, jp, en) =>
      h(
        "button",
        { class: "eva-cd-power-box", type: "button", value },
        h("span", null, h("strong", null, jp), h("small", null, en)),
        h("i", { class: "eva-cd-stripes", "aria-hidden": "true" }),
      );
    this.$power = [powerBox("internal", "内部", "INTERNAL"), powerBox("external", "外部", "EXTERNAL")];

    this.$lamps.addEventListener("click", (e) => {
      const lamp = e.target.closest(".eva-cd-lamp");
      if (lamp) this.#choose("tempo", lamp.value, "click");
    });
    this.$lamps.addEventListener("keydown", (e) => this.#onLampKey(e));
    for (const box of this.$power) {
      box.addEventListener("click", () => this.#choose("power", box.value, POWER_SFX[box.value]));
    }

    this.replaceChildren(
      h("div", { class: "eva-cd-beam-top", "aria-hidden": "true" }),
      h(
        "div",
        { class: "eva-cd-grid" },
        h("div", { class: "eva-cd-left" }, h("div", { class: "eva-cd-head" }, this.$jp, this.$en), this.$digits, this.$lamps),
        h(
          "div",
          { class: "eva-cd-right" },
          this.$power[0],
          h("div", { class: "eva-cd-mid-plate" }, h("strong", null, "主電源供給システム"), h("small", null, "MAIN ENERGY SUPPLY SYSTEM")),
          this.$power[1],
        ),
      ),
    );
  }

  // a choice made on the panel: play its cue, apply it, tell listeners
  #choose(name, value, cue) {
    playSfx(cue);
    if (this[name] === value) return;
    this[name] = value;
    this.emit("change", { power: name === "power" ? value : this.power, tempo: name === "tempo" ? value : this.tempo });
  }

  // arrow keys move through the tempo lamps and select as they go
  #onLampKey(e) {
    const lamps = [...this.$lamps.children];
    const i = lamps.indexOf(e.target.closest(".eva-cd-lamp"));
    if (i < 0) return;
    const last = lamps.length - 1;
    const to = {
      ArrowRight: i === last ? 0 : i + 1,
      ArrowDown: i === last ? 0 : i + 1,
      ArrowLeft: i === 0 ? last : i - 1,
      ArrowUp: i === 0 ? last : i - 1,
      Home: 0,
      End: last,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    lamps[to].focus();
    this.#choose("tempo", lamps[to].value, "click");
  }
}

define("eva-countdown", EvaCountdown);
