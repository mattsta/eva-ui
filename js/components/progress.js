// <eva-progress>: a determinate or indeterminate progress bar.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <eva-progress label="UPLOAD" value="62" show-value tone="amber" box></eva-progress>
//
// Attributes: value, min, max, label, show-value, tone (mint|amber|red|grey),
// size (sm|md|lg), indeterminate, box.
// Property: formatValue(value, { min, max, percent }) => string | Node.

import { EvaElement, define } from "../core/element.js";
import { h, setAttrs } from "../core/dom.js";

/** Where `value` sits between `min` and `max`, 0 to 100. */
export function percentOf(value, min, max) {
  if (!(max > min)) return 0;
  return Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
}

export class EvaProgress extends EvaElement {
  static props = {
    value: { type: Number, default: null },
    min: { type: Number, default: 0 },
    max: { type: Number, default: 100 },
    label: { type: String, default: "" },
    showValue: { type: Boolean },
    tone: { type: String, default: "mint" },
    size: { type: String, default: "md" },
    indeterminate: { type: Boolean },
    box: { type: Boolean },
    formatValue: { type: Function },
  };

  mount() {
    this.classList.add("eva-progress", "eva-mtr");
    this.setAttribute("role", "progressbar");
    this.$label = h("span", { class: "eva-field-label" });
    this.$value = h("span", { class: "eva-ctrl-val eva-mtr-val", "aria-hidden": "true" });
    this.$head = h("div", { class: "eva-prog-head" });
    this.$fill = h("div", { class: "eva-prog-fill eva-mtr-fill" });
    this.$track = h("div", { class: "eva-prog-track" }, this.$fill);
    this.replaceChildren(this.$head, this.$track);
  }

  render() {
    const { min, max, label, showValue, formatValue } = this;
    const value = this.indeterminate ? null : this.value;
    const percent = value === null ? null : percentOf(value, min, max);
    const busy = value === null;

    this.classList.toggle("eva-life-box", this.box);
    this.classList.toggle("eva-mtr-box", this.box);
    this.dataset.tone = this.tone;

    let text = busy ? "" : `${Math.round(percent)}%`;
    let node = null;
    if (!busy && formatValue) {
      const out = formatValue(value, { min, max, percent });
      if (out instanceof Node) node = out;
      else if (out !== null && out !== undefined) text = String(out);
    }

    setAttrs(this, {
      "aria-valuemin": min,
      "aria-valuemax": max,
      "aria-valuenow": busy ? null : value,
      "aria-valuetext": busy ? null : text,
      "aria-label": label || this.getAttribute("aria-label") || "Progress",
    });

    this.$label.textContent = label;
    this.$value.replaceChildren(node ?? text);
    this.$head.replaceChildren(...[label && this.$label, showValue && this.$value].filter(Boolean));
    // no head at all when it would be empty, so the flex gap is not reserved
    if (label || showValue) this.prepend(this.$head);
    else this.$head.remove();

    // every part carries the state: data-indeterminate, data-complete or data-progressing
    const complete = !busy && value >= max;
    const state = { "data-indeterminate": busy, "data-complete": complete, "data-progressing": !busy && !complete };
    for (const part of [this, this.$label, this.$value, this.$track, this.$fill]) setAttrs(part, state);
    this.$track.dataset.size = this.size;
    if (busy) this.style.removeProperty("--progress-value");
    else this.style.setProperty("--progress-value", `${percent}%`);
    this.$fill.style.insetInlineStart = busy ? "" : "0";
    this.$fill.style.width = busy ? "" : `${percent}%`;
  }
}

define("eva-progress", EvaProgress);
