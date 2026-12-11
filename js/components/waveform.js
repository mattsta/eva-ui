// <eva-waveform>: a live dual-phase waveform ribbon on a canvas. With no text
// attributes it is the bare plot and fills its parent; heading, subtitle,
// readout and legend each add a piece of card chrome. Animation pauses
// offscreen, in hidden tabs and under reduced motion.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <div style="height: 210px"><eva-waveform phase="12"></eva-waveform></div>
//
//   <eva-waveform phase="31" heading="KESTREL-04" subtitle="Phase alignment, live"
//                 readout='{"label":"OFFSET","unit":"°"}' legend></eva-waveform>
//
// Attributes
//   phase       separation of the offset tube from the signal, -50 to +50; default 12
//   tolerance   |phase| above this paints the offset tube in its alert colour; default 22
//   reference   replace signal + offset with a single steady reference tube
//   amplitude   wave height as a share of the plot, 0 to 0.5; default 0.36
//   speed       animation speed multiplier; 0 freezes the wave; default 1
//   cycles      wave periods across the width; default 1.25
//   paused      stop animating (the last frame stays)
//   axis        "false" drops the tick marks and numbers along the bottom
//   ticks       JSON { "min": -5, "max": 5, "step": 1 }
//   grid        "false" drops the crosshair marks
//   rails       "false" drops the top and bottom rails
//   heading     header title
//   subtitle    line under the heading
//   readout     a value box in the header: bare attribute shows PHASE and the
//               signed phase; or JSON { "label", "value", "unit" }
//   legend      swatches under the plot: bare attribute lists the visible
//               tubes; or JSON [{ "label", "tone", "color" }] with tone
//               signal | offset | carrier | reference
//   header      "false" drops the header even when text is given
//   colors      JSON { background, grid, carrier, signal (1 or 3), offset
//               (1 or [ok, alert]), reference (1 or 2), rail, scale }
//   height      plot height (a number is px); bare it fills the parent, as a card it is 200px
//   aria-label  accessible name of the canvas
// Properties: every attribute in camelCase; `ticks`, `readout`, `legend` and
// `colors` take objects. `tickFormat` (or `ticks.format`) is a function
// (n) => string for the tick numbers.
// Children with slot="heading" or slot="subtitle" supply rich header content
// when the attribute is not set.
//
// The canvas colours also read from custom properties on the element (--wf-bg,
// --wf-grid, --wf-back, --wf-main-1/2/3, --wf-offset, --wf-offset-alert,
// --wf-ref-1/2, --wf-rail, --wf-scale, --wf-font; see js/lib/skins.js).
// Precedence: `colors`, then the custom property, then the theme's skin.

import { EvaElement, define } from "../core/element.js";
import { h, setAttrs } from "../core/dom.js";
import { createLoop, observeSize, prefersReducedMotion, onReducedMotionChange } from "../core/motion.js";
import { skinOf, onThemeChange, cssVar } from "../core/theme.js";
import { HARMONICS_SKIN, resolveHarmonicsSkin } from "../lib/skins.js";
import {
  TUBE_STEPS,
  axisTicks,
  colorVars,
  crosshairs,
  flagOrJson,
  frameSeconds,
  isAlert,
  legendItems,
  plotGeometry,
  readoutBox,
  signalBand,
  signed,
  strandSamples,
  toneVar,
  tubeRings,
  waveformLabel,
} from "../lib/waveform.js";

// an on-by-default switch: only false or "false" turns it off
const on = (v) => v !== false && v !== "false";

export class EvaWaveform extends EvaElement {
  static props = {
    phase: { type: Number, default: 12 },
    tolerance: { type: Number, default: 22 },
    reference: { type: Boolean },
    amplitude: { type: Number, default: 0.36 },
    speed: { type: Number, default: 1 },
    cycles: { type: Number, default: 1.25 },
    paused: { type: Boolean },
    // "flag" props default to on; they are kept off the attribute reflection
    // path so that `el.axis = false` sticks
    axis: { type: "flag", default: true },
    ticks: { type: "json", default: null },
    tickFormat: { type: Function },
    grid: { type: "flag", default: true },
    rails: { type: "flag", default: true },
    heading: { type: String, default: null },
    subtitle: { type: String, default: null },
    // a switch or data: read through flagOrJson
    readout: { type: "option", default: null },
    legend: { type: "option", default: null },
    header: { type: "flag", default: true },
    colors: { type: "json", default: null },
    height: { type: String, default: null },
    ariaLabel: { type: String, attr: "aria-label", default: null },
  };

  mount() {
    this.classList.add("eva-wf");
    if (!this.$slots) {
      this.$slots = {
        heading: this.querySelector(':scope > [slot="heading"]'),
        subtitle: this.querySelector(':scope > [slot="subtitle"]'),
      };
    }
    this.$canvas = h("canvas", { class: "eva-wf-canvas", "data-bloom": "true", role: "img" });
    this.$plot = h("div", { class: "eva-wf-plot" }, this.$canvas);
    this.$head = null;
    this.$legend = null;
    this.replaceChildren(this.$plot);

    this.ctx = this.$canvas.getContext("2d");
    this.w = 600;
    this.h = 240;
    this.dpr = 1;
    this.res = null;
    this.styledAt = 0;
    this.elapsed = 0;
    this.loop = null;
    this.colorKeys = this.colorKeys || [];
    this.reduced = prefersReducedMotion();

    this.cleanup(
      observeSize(this.$plot, () => {
        this.w = Math.max(80, this.$plot.clientWidth);
        this.h = Math.max(60, this.$plot.clientHeight);
        this.dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.$canvas.width = Math.round(this.w * this.dpr);
        this.$canvas.height = Math.round(this.h * this.dpr);
        this.#paint(this.elapsed);
      }),
    );
    this.cleanup(onThemeChange(this, () => this.requestUpdate()));
    this.cleanup(
      onReducedMotionChange((reduced) => {
        this.reduced = reduced;
        this.#syncLoop();
      }),
    );
    this.cleanup(() => {
      this.loop?.stop();
      this.loop = null;
    });
  }

  render() {
    const { phase, tolerance, reference } = this;
    const skin = HARMONICS_SKIN[skinOf(this)];
    const line = (name) => (this.hasAttribute(name) || !this.$slots[name] ? this[name] : this.$slots[name]);
    const title = line("heading");
    const subtitle = line("subtitle");
    const ticks = this.ticks && typeof this.ticks === "object" ? this.ticks : {};

    // what the painter reads each frame
    this.p = {
      phase,
      tolerance,
      reference,
      amplitude: this.amplitude,
      speed: this.speed,
      cycles: this.cycles,
      paused: this.paused,
      axis: on(this.axis),
      grid: on(this.grid),
      rails: on(this.rails),
      ticks: {
        min: ticks.min ?? -5,
        max: ticks.max ?? 5,
        step: ticks.step ?? 1,
        format: ticks.format ?? this.tickFormat ?? signed,
      },
    };

    // the colour option becomes custom properties on the element
    const vars = colorVars(this.colors);
    for (const key of this.colorKeys) if (!(key in vars)) this.style.removeProperty(key);
    for (const [key, value] of Object.entries(vars)) this.style.setProperty(key, value);
    this.colorKeys = Object.keys(vars);

    const box = readoutBox(flagOrJson(this.readout), phase);
    const showHeader = on(this.header) && (title != null || subtitle != null || box != null);
    const items = legendItems(flagOrJson(this.legend), reference);
    const alert = isAlert(phase, tolerance, reference);
    setAttrs(this, { "data-chrome": showHeader || items.length > 0 ? "true" : null, "data-alert": alert ? "true" : null });

    this.$head?.remove();
    this.$head = null;
    if (showHeader) {
      this.$head = h(
        "div",
        { class: "eva-wf-head" },
        (title != null || subtitle != null) &&
          h(
            "div",
            { class: "eva-wf-titles" },
            title != null && h("div", { class: "eva-wf-title" }, title),
            subtitle != null && h("div", { class: "eva-wf-sub" }, subtitle),
          ),
        box &&
          h(
            "div",
            { class: "eva-wf-readout", "aria-live": "polite" },
            box.label != null && h("span", { class: "eva-wf-readout-lbl" }, box.label),
            h("span", { class: "eva-wf-readout-val" }, box.value, box.unit != null && h("small", null, box.unit)),
          ),
      );
      this.prepend(this.$head);
    }

    const height = this.height;
    if (height != null && height !== "") {
      this.$plot.style.height = /^\s*-?[\d.]+\s*$/.test(height) ? `${Number(height)}px` : height;
      this.$plot.style.flex = "none";
    } else {
      this.$plot.style.removeProperty("height");
      this.$plot.style.removeProperty("flex");
    }
    this.$canvas.setAttribute("aria-label", waveformLabel(this.ariaLabel, title));

    this.$legend?.remove();
    this.$legend = null;
    if (items.length > 0) {
      this.$legend = h(
        "div",
        { class: "eva-wf-legend" },
        items.map((item) =>
          h(
            "span",
            null,
            h("i", { style: { background: item.color ?? toneVar(item.tone ?? "signal", skin, alert) }, "aria-hidden": "true" }),
            item.label,
          ),
        ),
      );
      this.append(this.$legend);
    }

    // any change restyles and, if the loop is idle, repaints the still frame
    this.#restyle();
    this.#syncLoop();
  }

  #restyle() {
    this.res = resolveHarmonicsSkin(HARMONICS_SKIN[skinOf(this)], (name) => cssVar(this, name));
    this.styledAt = performance.now();
  }

  #moving() {
    return !this.reduced && !this.p.paused && this.p.speed !== 0;
  }

  // run the frame loop while the wave moves; otherwise paint one still frame
  #syncLoop() {
    if (!this.p) return;
    if (this.#moving()) {
      if (!this.loop) {
        this.loop = createLoop(this.$plot, (now, dt) => {
          this.elapsed += frameSeconds(dt) * this.p.speed;
          this.#paint(this.elapsed);
        });
      }
    } else {
      this.loop?.stop();
      this.loop = null;
      this.#paint(this.elapsed);
    }
  }

  #tube(geo, t, off, colorFn, lw, strands, rings) {
    const { ctx, w, res: s } = this;
    for (let k = 0; k < strands; k++) {
      const f = k / Math.max(1, strands - 1);
      const ys = strandSamples(geo, t, off, k, strands);
      ctx.beginPath();
      for (let i = 0; i <= TUBE_STEPS; i++) {
        const x = (i / TUBE_STEPS) * w;
        if (i === 0) ctx.moveTo(x, ys[i]);
        else ctx.lineTo(x, ys[i]);
      }
      ctx.strokeStyle = colorFn(f);
      ctx.lineWidth = lw * s.strand;
      ctx.stroke();
    }
    if (rings > 0) {
      ctx.lineWidth = 1;
      for (const ring of tubeRings(geo, t, off, rings)) {
        ctx.strokeStyle = colorFn(0.5);
        ctx.beginPath();
        ctx.ellipse(ring.u * w, ring.cy, 6, ring.ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  #paint(t) {
    const { ctx, p, w, h: height, dpr } = this;
    if (!ctx || !p) return;
    // custom properties can change from a stylesheet; re-read them about once a second
    if (!this.res || performance.now() - this.styledAt > 1000) this.#restyle();
    const s = this.res;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, height);
    if (s.bg !== "transparent") {
      ctx.fillStyle = s.bg;
      ctx.fillRect(0, 0, w, height);
    }

    const geo = plotGeometry({ h: height, ...p });
    const { topY, botY, drift } = geo;

    if (p.grid) {
      ctx.strokeStyle = s.cross;
      ctx.lineWidth = s.crossWidth;
      for (const { x, y } of crosshairs(w, geo)) {
        ctx.beginPath();
        ctx.moveTo(x - 6, y);
        ctx.lineTo(x + 6, y);
        ctx.moveTo(x, y - 6);
        ctx.lineTo(x, y + 6);
        ctx.stroke();
      }
    }

    this.#tube(geo, t, 1.9 + drift * 0.7, () => s.back, 1.6, 5, 0);
    if (p.reference) {
      this.#tube(geo, t, 0, (f) => (f < 0.5 ? s.ref[0] : s.ref[1]), 1.5, 10, 6);
    } else {
      this.#tube(geo, t, 0, (f) => s.signal[signalBand(f)], 1.5, 11, 5);
      this.#tube(geo, t, drift + 0.35, () => (Math.abs(p.phase) > p.tolerance ? s.offset[1] : s.offset[0]), 1.3, 6, 0);
    }

    if (p.rails) {
      ctx.fillStyle = s.rail;
      ctx.fillRect(0, topY - 2, w, s.railHeight);
      ctx.fillRect(0, botY - 1, w, s.railHeight);
    }

    if (p.axis) {
      ctx.fillStyle = s.scale;
      ctx.strokeStyle = s.scale;
      ctx.font = s.font;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      for (const tick of axisTicks(w, p.ticks)) {
        ctx.lineWidth = tick.zero ? 2 : 1.2;
        ctx.beginPath();
        ctx.moveTo(tick.x, botY + 2);
        ctx.lineTo(tick.x, botY + (tick.zero ? 10 : 6));
        ctx.stroke();
        ctx.fillText(tick.label, tick.x, botY + 11);
      }
    }
    ctx.restore();
  }
}

define("eva-waveform", EvaWaveform);
