// <eva-hex-field>: a live hexagonal lattice on a canvas, with an optional label
// plate over it and optional caution bands above and below. A generic status
// surface: a shield or quota that is holding, a zone that is breached, an
// incident that spreads across a fleet.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <eva-hex-field mode="operation" intensity="74" heading="SHIELD HOLDING"
//                  eyebrow="KESTREL-04" subtitle="LOAD AT 74% OF LIMIT" nameplate="防壁">
//   </eva-hex-field>
//
// Attributes
//   mode             operation (a calm ember cluster) | breach (a fixed crimson
//                    body) | spread (a front grows from a seed over a dense mesh)
//   intensity        0 to 100, default 74
//   label            "false" removes the plate, tags and alarm
//   eyebrow          small line above the heading
//   heading          the plate's main line, default "FIELD ACTIVE"; heading="" drops it
//   subtitle         the line under the rule
//   nameplate        text in the plate at the centre of the top band
//   bands            true (default) | false | top | bottom
//   frame            "false" removes the outer frame line
//   interactive      "false" turns off the pointer glow and click ripples
//   tags             JSON [{ "code": "...", "label": "..." }]: callouts, top left
//   alarm            JSON { "line": "...", "word": "..." }: a plate, top right
//   spread-duration  seconds for the front to cover the field, default 8
//   spread-curve     linear | exponential | logistic | ease-out
//   spread-loop      start again from the seed once the field is covered
//   spread-progress  0 to 1: drive the front yourself; overrides the clock
//   aria-label       accessible name of the canvas
// Properties: every attribute in camelCase; `spreadCurve` also takes a function
// mapping time 0..1 to reach 0..1; `tags` and `alarm` take objects.
// Children with slot="eyebrow|heading|subtitle|nameplate" supply rich content
// for a line when its attribute is not set.
// Methods: refreshSkin() re-reads the --hf-* custom properties (js/lib/skins.js);
// restart() starts a spread again from the seed.
//
// <eva-at-field-monitor> is the same element under its earlier attribute
// names: unit-label, headline, subline, header-jp, show-overlay.

import { EvaElement, define } from "../core/element.js";
import { h, setAttrs } from "../core/dom.js";
import { createLoop, observeSize, prefersReducedMotion, onReducedMotionChange } from "../core/motion.js";
import { skinOf, onThemeChange, cssVar } from "../core/theme.js";
import { FIELD_SKIN, resolveFieldSkin } from "../lib/skins.js";
import {
  RIPPLE_MS,
  bandsOf,
  breachEnergy,
  cellLevel,
  fieldStrength,
  hexLattice,
  hexVertex,
  operationEnergy,
  pointerEnergy,
  rippleEnergy,
  rulerTicks,
  spreadBoil,
  spreadEnergy,
  spreadLevel,
  spreadReach,
  spreadThresholds,
  stepSpread,
} from "../lib/hex-field.js";

const hasLine = (v) => v !== undefined && v !== null && v !== false && v !== "";
// an on-by-default switch: only false or "false" turns it off
const on = (v) => v !== false && v !== "false";
const SLOTS = ["eyebrow", "heading", "subtitle", "nameplate"];

export class EvaHexField extends EvaElement {
  static props = {
    mode: { type: String, default: "operation" },
    intensity: { type: Number, default: 74 },
    // "flag" props default to on; they are kept off the attribute reflection
    // path so that `el.label = false` sticks
    label: { type: "flag", default: true },
    eyebrow: { type: String, default: "" },
    heading: { type: String, default: "FIELD ACTIVE" },
    subtitle: { type: String, default: "" },
    nameplate: { type: String, default: "" },
    bands: { type: "flag", default: true },
    frame: { type: "flag", default: true },
    interactive: { type: "flag", default: true },
    tags: { type: "json", default: () => [] },
    alarm: { type: "json", default: null },
    spreadDuration: { type: Number, default: 8 },
    // a curve name from the attribute, or a function set as a property
    spreadCurve: { type: "curve", default: "linear" },
    spreadLoop: { type: Boolean },
    spreadProgress: { type: Number, default: null },
    ariaLabel: { type: String, attr: "aria-label", default: null },
  };

  mount() {
    this.classList.add("eva-atf");
    if (!this.$slots) {
      this.$slots = {};
      for (const name of SLOTS) this.$slots[name] = this.querySelector(`:scope > [slot="${name}"]`);
    }

    this.$canvas = h("canvas", { class: "eva-atf-canvas", "data-bloom": "true", role: "img" });
    this.$stage = h("div", { class: "eva-atf-stage" }, this.$canvas);
    this.$top = h("div", { class: "eva-atf-band eva-atf-band-top" });
    this.$bot = h("div", { class: "eva-atf-band eva-atf-band-bot", "aria-hidden": "true" });
    this.$callouts = null;
    this.$plate = null;
    this.replaceChildren(this.$stage);

    this.ctx = this.$canvas.getContext("2d");
    this.pointer = { x: 0.5, y: 0.45, active: false };
    this.ripples = [];
    // the spread clock: time along the front (0..1) and a hold once it is covered
    this.clock = { t: 0, hold: 0, last: 0 };
    this.table = null;
    this.lastMode = null;

    this.listen(this.$stage, "pointermove", (e) => {
      if (!on(this.interactive)) return;
      const rect = this.$canvas.getBoundingClientRect();
      this.pointer = { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height, active: true };
    });
    this.listen(this.$stage, "pointerleave", () => {
      this.pointer.active = false;
    });
    this.listen(this.$stage, "click", (e) => {
      if (!on(this.interactive)) return;
      const rect = this.$canvas.getBoundingClientRect();
      this.ripples.push({
        x: (e.clientX - rect.left) / rect.width,
        y: (e.clientY - rect.top) / rect.height,
        t: performance.now(),
      });
    });

    this.skin = resolveFieldSkin(FIELD_SKIN[skinOf(this)], (name) => cssVar(this, name));
    this.cleanup(onThemeChange(this, () => this.refreshSkin()));
    this.cleanup(observeSize(this, () => this.#draw(performance.now())));

    // under reduced motion the field is drawn once and again on change, never animated
    this.reduced = prefersReducedMotion();
    this.loop = null;
    this.#syncLoop();
    this.cleanup(() => this.loop?.stop());
    this.cleanup(
      onReducedMotionChange((reduced) => {
        this.reduced = reduced;
        this.#syncLoop();
        this.#draw(performance.now());
      }),
    );
  }

  /** Re-read the --hf-* custom properties and redraw. Runs by itself on theme change. */
  refreshSkin() {
    if (!this.ctx) return;
    this.skin = resolveFieldSkin(FIELD_SKIN[skinOf(this)], (name) => cssVar(this, name));
    this.#draw(performance.now());
  }

  /** Spread mode: start the front again from the seed. */
  restart() {
    this.clock = { t: 0, hold: 0, last: 0 };
    if (this.ctx) this.#draw(performance.now());
  }

  /** The label lines and whether labels show. A line is a string or a slotted node. */
  content() {
    const line = (name) => (this.hasAttribute(name) || !this.$slots[name] ? this[name] : this.$slots[name]);
    return {
      eyebrow: line("eyebrow"),
      heading: line("heading"),
      subtitle: line("subtitle"),
      nameplate: line("nameplate"),
      label: on(this.label),
    };
  }

  render() {
    const { mode, intensity } = this;
    const { eyebrow, heading, subtitle, nameplate, label } = this.content();
    const { top, bottom } = bandsOf(this.bands);
    const tags = Array.isArray(this.tags) ? this.tags : [];
    const alarm = this.alarm && typeof this.alarm === "object" ? this.alarm : null;

    if (mode === "spread" && this.lastMode !== null && this.lastMode !== "spread") {
      this.clock = { t: 0, hold: 0, last: 0 };
    }
    this.lastMode = mode;

    setAttrs(this, {
      "data-mode": mode,
      "data-frame": on(this.frame) ? null : "none",
      "data-bands": top && bottom ? null : top ? "top" : bottom ? "bottom" : "none",
    });
    this.$canvas.setAttribute("aria-label", this.ariaLabel ?? `Hex field, ${mode}, ${Math.round(intensity)}%`);

    // caution bands; the top one may carry the nameplate
    if (top) {
      setAttrs(this.$top, { "aria-hidden": hasLine(nameplate) ? null : "true" });
      this.$top.replaceChildren(
        ...(hasLine(nameplate) ? [h("div", { class: "eva-atf-nameplate" }, h("span", null, nameplate))] : []),
      );
      if (this.$top.parentNode !== this) this.prepend(this.$top);
    } else {
      this.$top.remove();
    }
    if (bottom) {
      if (this.$bot.parentNode !== this) this.append(this.$bot);
    } else {
      this.$bot.remove();
    }

    // callouts: tags top left, the alarm plate top right
    this.$callouts?.remove();
    this.$callouts = null;
    if (label && (tags.length > 0 || alarm)) {
      this.$callouts = h(
        "div",
        { class: "eva-atf-spread", "aria-hidden": "true" },
        tags.length > 0 &&
          h(
            "div",
            { class: "eva-atf-tags" },
            tags.map((t) =>
              h(
                "div",
                { class: "eva-atf-tag" },
                h("span", { class: "eva-atf-tag-code" }, t.code),
                h("span", { class: "eva-atf-tag-label" }, t.label),
              ),
            ),
          ),
        alarm &&
          h(
            "div",
            { class: "eva-atf-alarm" },
            hasLine(alarm.line) && h("span", { class: "eva-atf-alarm-line" }, alarm.line),
            h("span", { class: "eva-atf-alarm-word" }, alarm.word),
          ),
      );
      this.$stage.append(this.$callouts);
    }

    // the label plate
    this.$plate?.remove();
    this.$plate = null;
    if (label && (hasLine(eyebrow) || hasLine(heading) || hasLine(subtitle))) {
      this.$plate = h(
        "div",
        { class: "eva-atf-plate-outer", "aria-live": "polite" },
        h(
          "div",
          { class: "eva-atf-plate-inner" },
          hasLine(eyebrow) && h("div", { class: "eva-atf-unit" }, eyebrow),
          hasLine(heading) && h("div", { class: "eva-atf-headline" }, heading),
          hasLine(heading) && hasLine(subtitle) && h("div", { class: "eva-atf-rule", "aria-hidden": "true" }),
          hasLine(subtitle) && h("div", { class: "eva-atf-subline" }, subtitle),
        ),
      );
      this.$stage.append(this.$plate);
    }

    this.#draw(performance.now());
  }

  #syncLoop() {
    if (this.reduced) {
      this.loop?.stop();
      this.loop = null;
    } else if (!this.loop) {
      this.loop = createLoop(this, (now) => this.#draw(now));
    }
  }

  #hexPath(cx, cy, r) {
    const ctx = this.ctx;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const [px, py] = hexVertex(cx, cy, r, i);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  // one path holding every cell outline of the lattice, for a single stroke
  #meshPath(lat, yShift) {
    const ctx = this.ctx;
    const { cols, rows, dx, dy, r } = lat;
    ctx.beginPath();
    for (let row = -1; row <= rows; row++) {
      const y = row * dy + yShift;
      const xOff = row % 2 === 0 ? 0 : dx * 0.5;
      for (let col = -1; col <= cols + 1; col++) {
        const x = col * dx + xOff;
        for (let i = 0; i < 6; i++) {
          const [px, py] = hexVertex(x, y, r, i);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      }
    }
  }

  // A dense neutral mesh and a front that grows from a seed. `reach01` (0..1)
  // only moves forward, so the front never falls back.
  #drawSpread(w, h, age, reach01) {
    const { ctx, skin } = this;
    ctx.fillStyle = skin.spreadBg;
    ctx.fillRect(0, 0, w, h);
    const lat = hexLattice(w, h, true);
    const { cols, rows, dx, dy, r } = lat;
    const key = `${w}x${h}`;
    if (!this.table || this.table.key !== key) this.table = { key, sorted: spreadThresholds(w, h) };
    const reach = spreadReach(this.table.sorted, reach01);
    ctx.lineWidth = 1;
    for (let row = -1; row <= rows; row++) {
      const y = row * dy;
      const xOff = row % 2 === 0 ? 0 : dx * 0.5;
      for (let col = -1; col <= cols + 1; col++) {
        const x = col * dx + xOff;
        const e = spreadEnergy(x / w, y / h, reach);
        if (e > 0) {
          this.#hexPath(x, y, r * 0.9);
          // cells flicker by their own hash so the body boils without the whole field blinking
          ctx.fillStyle = skin.breach[spreadLevel(e, spreadBoil(col, row, age))];
          ctx.fill();
        }
      }
    }
    // mesh on top
    ctx.strokeStyle = skin.spreadWire;
    this.#meshPath(lat, 0);
    ctx.stroke();
    ctx.fillStyle = `rgba(0, 0, 0, ${skin.grille[1]})`;
    for (let yy = 0; yy < h; yy += 3) ctx.fillRect(0, yy, w, 1);
  }

  #draw(now) {
    const { ctx, skin } = this;
    const canvas = this.$canvas;
    if (!ctx || !skin) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(200, Math.floor(rect.width));
    const h = Math.max(180, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const t = this.reduced ? 0 : now * 0.001;
    const mode = this.mode;
    const strength = fieldStrength(this.intensity);

    if (mode === "spread") {
      const reach = stepSpread(this.clock, now, {
        progress: this.spreadProgress,
        reduced: this.reduced,
        duration: this.spreadDuration,
        loop: this.spreadLoop,
        curve: this.spreadCurve,
      });
      this.#drawSpread(w, h, t, reach);
      return;
    }
    const breach = mode !== "operation";

    // 1. background: a vertical three-stop gradient
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, skin.bg[0]);
    bgGrad.addColorStop(0.42, skin.bg[1]);
    bgGrad.addColorStop(1, skin.bg[2]);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // 2. pointy-top hex lattice, about 22 columns across
    const lat = hexLattice(w, h);
    const { cols, rows, dx, dy, r } = lat;

    const wireGrad = ctx.createLinearGradient(0, 0, 0, h);
    wireGrad.addColorStop(0, skin.wire[0]);
    wireGrad.addColorStop(0.32, skin.wire[1]);
    wireGrad.addColorStop(0.68, skin.wire[2]);
    wireGrad.addColorStop(1, skin.wire[3]);

    // prune expired ripples
    this.ripples = this.ripples.filter((rp) => now - rp.t < RIPPLE_MS);
    const pointer = this.pointer;

    // evaluate the energy of every cell and fill the hot ones first
    for (let row = -1; row <= rows; row++) {
      const y = row * dy + r * 0.4;
      const xOff = row % 2 === 0 ? 0 : dx * 0.5;
      for (let col = -1; col <= cols + 1; col++) {
        const x = col * dx + xOff;
        const nx = x / w;
        const ny = y / h;

        let e = breach ? breachEnergy(nx, ny, t, strength) : operationEnergy(nx, ny, t, strength);
        if (pointer.active) e = Math.max(e, pointerEnergy(nx, ny, pointer.x, pointer.y, mode === "breach"));
        for (const rp of this.ripples) e = Math.max(e, rippleEnergy(nx, ny, rp, now));

        const level = cellLevel(e, breach);
        if (level >= 0) {
          this.#hexPath(x, y, r * 0.92);
          ctx.fillStyle = (breach ? skin.breach : skin.operation)[level];
          ctx.fill();
        }
      }
    }

    // 3. soft additive bloom over the focal centre
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    if (!breach) {
      const g = ctx.createRadialGradient(w * 0.5, h * 0.43, 4, w * 0.5, h * 0.43, w * 0.24);
      g.addColorStop(0, `rgba(${skin.bloomOperation[0]}, ${skin.bloomOperation[1]})`);
      g.addColorStop(1, `rgba(${skin.bloomOperation[0]}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    } else {
      const g = ctx.createRadialGradient(w * 0.44, h * 0.49, 8, w * 0.44, h * 0.49, w * 0.38);
      g.addColorStop(0, `rgba(${skin.bloomBreach[0]}, ${skin.bloomBreach[1]})`);
      g.addColorStop(1, `rgba(${skin.bloomBreach[0]}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();

    // 4. the crisp wireframe grid over the fills
    ctx.strokeStyle = wireGrad;
    ctx.lineWidth = skin.wireWidth;
    ctx.globalAlpha = skin.wireAlpha;
    this.#meshPath(lat, r * 0.4);
    ctx.stroke();

    // 5. left and right tick rulers, inset 2.6%
    const leftX = Math.round(w * 0.026) + 0.5;
    const rightX = Math.round(w * 0.974) - 0.5;
    ctx.globalAlpha = skin.rulerAlpha;
    ctx.lineWidth = skin.rulerWidth;
    ctx.beginPath();
    ctx.moveTo(leftX, 0);
    ctx.lineTo(leftX, h);
    ctx.moveTo(rightX, 0);
    ctx.lineTo(rightX, h);
    for (const { y, len } of rulerTicks(h)) {
      ctx.moveTo(leftX, y);
      ctx.lineTo(leftX + len, y);
      ctx.moveTo(rightX, y);
      ctx.lineTo(rightX - len, y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    // 6. subtle CRT grille and scanlines
    ctx.fillStyle = `rgba(0, 0, 0, ${skin.grille[0]})`;
    for (let x = 0; x < w; x += 3) ctx.fillRect(x, 0, 1, h);
    ctx.fillStyle = `rgba(0, 0, 0, ${skin.grille[1]})`;
    for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  }
}

define("eva-hex-field", EvaHexField);

/**
 * <eva-at-field-monitor>: the hex field under its earlier attribute names.
 * unit-label is the eyebrow, headline the heading, subline the subtitle,
 * header-jp the nameplate and show-overlay the label switch. The newer names
 * still work and win when both are given.
 */
export class EvaAtFieldMonitor extends EvaHexField {
  static props = {
    ...EvaHexField.props,
    unitLabel: { type: String, default: "" },
    headline: { type: String, default: "" },
    subline: { type: String, default: "" },
    headerJp: { type: String, default: "" },
    showOverlay: { type: "flag", default: true },
  };

  content() {
    const base = super.content();
    const pick = (name, old, value) => (this.hasAttribute(name) || !this.hasAttribute(old) ? base[name] : value);
    return {
      eyebrow: pick("eyebrow", "unit-label", this.unitLabel),
      heading: pick("heading", "headline", this.headline),
      subtitle: pick("subtitle", "subline", this.subline),
      nameplate: pick("nameplate", "header-jp", this.headerJp),
      label: on(this.showOverlay),
    };
  }
}

define("eva-at-field-monitor", EvaAtFieldMonitor);
