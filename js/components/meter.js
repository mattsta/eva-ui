// <eva-meter>: a reading against a known range, coloured by where it falls.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <eva-meter label="CPU LOAD" value="64" low="60" high="85" optimum="20"
//              show-value ticks box></eva-meter>
//
// Attributes: value, min, max, low, high, optimum, label, show-value,
// ticks (present = 10 intervals, or a count), segments, tone
// (mint|amber|red|grey; omit to derive it from low / high / optimum),
// marks (omit = on when low or high is given; "false" hides them),
// size (sm|md|lg), box.
// Property: formatValue(value, { min, max, percent }) => string | Node.
// Read-only property: level ("optimum" | "suboptimal" | "critical").

import { EvaElement, define } from "../core/element.js";
import { h, nextId, setAttrs } from "../core/dom.js";
import { percentOf } from "./progress.js";
import { LEVEL_TONE, meterCells, meterLevel, meterMarks, meterTickCount, meterTicks } from "../lib/gauges.js";

export { meterLevel };

export class EvaMeter extends EvaElement {
  static props = {
    value: { type: Number, default: 0 },
    min: { type: Number, default: 0 },
    max: { type: Number, default: 100 },
    low: { type: Number, default: null },
    high: { type: Number, default: null },
    optimum: { type: Number, default: null },
    label: { type: String, default: "" },
    showValue: { type: Boolean },
    ticks: { type: String, default: null },
    segments: { type: Number, default: null },
    tone: { type: String, default: "" },
    marks: { type: String, default: null },
    size: { type: String, default: "md" },
    box: { type: Boolean },
    formatValue: { type: Function },
  };

  /** Where the value falls against low / high / optimum. */
  get level() {
    const { min, max, low, high, optimum } = this;
    return meterLevel(this.value, { min, max, low, high, optimum });
  }

  mount() {
    this.classList.add("eva-progress", "eva-mtr");
    this.setAttribute("role", "meter");
    this.$label = h("span", { class: "eva-field-label", id: nextId("eva-meter-label") });
    this.$value = h("span", { class: "eva-ctrl-val eva-mtr-val", "aria-hidden": "true" });
    this.$head = h("div", { class: "eva-prog-head" });
    this.$fill = h("div", { class: "eva-prog-fill eva-mtr-fill" });
    this.$track = h("div", { class: "eva-prog-track" }, this.$fill);
    this.$cells = h("div", { class: "eva-mtr-cells" });
    this.$rail = h("div", { class: "eva-mtr-rail" });
    this.$ticks = h("div", { class: "eva-mtr-ticks", "aria-hidden": "true" });
    this.replaceChildren(this.$rail);
    // an accessible name the author wrote is kept; a generated one is replaced
    this.cleanup(() => {
      if (this.__named) this.removeAttribute("aria-label");
      this.__named = false;
    });
  }

  render() {
    const { value, min, max, low, high, label, showValue, formatValue, size } = this;
    const level = this.level;
    const percent = percentOf(value, min, max);
    const marks = this.marks === null ? undefined : this.marks !== "false";

    this.classList.toggle("eva-life-box", this.box);
    this.classList.toggle("eva-mtr-box", this.box);
    this.dataset.tone = this.tone || LEVEL_TONE[level];
    this.dataset.level = level;
    this.style.setProperty("--meter-value", `${percent}%`);

    let text = `${Math.round(percent)}%`;
    let node = null;
    if (formatValue) {
      const out = formatValue(value, { min, max, percent });
      if (out instanceof Node) node = out;
      else if (out !== null && out !== undefined) text = String(out);
    }

    if (label) {
      if (this.__named) this.removeAttribute("aria-label");
      this.__named = false;
    } else if (this.__named || !this.hasAttribute("aria-label")) {
      this.setAttribute("aria-label", "Meter");
      this.__named = true;
    }
    setAttrs(this, {
      "aria-valuemin": min,
      "aria-valuemax": max,
      "aria-valuenow": value,
      "aria-valuetext": text,
      "aria-labelledby": label ? this.$label.id : null,
    });

    this.$label.textContent = label;
    this.$value.replaceChildren(node ?? text);
    this.$head.replaceChildren(...[label && this.$label, showValue && this.$value].filter(Boolean));

    const { cells, lit } = meterCells(value, { min, max, segments: this.segments });
    const gauge = cells ? this.$cells : this.$track;
    gauge.dataset.size = size;
    if (cells) {
      this.$cells.replaceChildren(
        ...Array.from({ length: cells }, (_, i) => h("span", { class: "eva-mtr-cell", "data-lit": i < lit })),
        h("div", { hidden: true, style: { insetInlineStart: "0", width: `${percent}%` } }),
      );
    } else {
      this.$fill.style.insetInlineStart = "0";
      this.$fill.style.width = `${percent}%`;
    }
    this.$rail.replaceChildren(
      gauge,
      ...meterMarks({ min, max, low, high, marks }).map((at) =>
        h("span", { class: "eva-mtr-mark", style: { insetInlineStart: at }, "aria-hidden": "true" }),
      ),
    );

    const ticks = meterTicks(meterTickCount(this.ticks));
    this.$ticks.replaceChildren(
      ...ticks.map((t) => h("span", { class: "eva-mtr-tick", "data-major": t.major, style: { insetInlineStart: t.at } })),
    );
    // parts that are off are left out, so the column gap is not spent on them
    this.replaceChildren(...[(label || showValue) && this.$head, this.$rail, ticks.length && this.$ticks].filter(Boolean));
  }
}

define("eva-meter", EvaMeter);
