// <eva-stat-tile>: one labelled readout. A key line, a large value with its
// unit, and a small caption under it. Every piece is optional; tone colours
// the value. Not tied to any model: pass whatever number you are watching.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <eva-stat-tile label="P99 LATENCY" value="482" unit="ms" caption="BUDGET 400 ms" tone="warn"></eva-stat-tile>
//
// Attributes: label, label-jp (secondary key text, smaller and muted), value
// (already formatted), unit, caption (caption="" keeps its height with no
// text), tone (default|ok|warn|alert).

import { EvaElement, define } from "../core/element.js";
import { h } from "../core/dom.js";

export class EvaStatTile extends EvaElement {
  static props = {
    label: { type: String, default: null },
    labelJp: { type: String, default: null },
    value: { type: String, default: null },
    unit: { type: String, default: null },
    caption: { type: String, default: null },
    tone: { type: String, default: "default" },
  };

  mount() {
    this.classList.add("eva-sync-ro", "eva-sync-part");
    this.$key = h("span", { class: "eva-sync-ro-k" });
    this.$value = h("span", { class: "eva-sync-ro-v", "data-bloom": "text" });
    this.$caption = h("span", { class: "eva-sync-ro-sub" });
  }

  render() {
    const { label, labelJp, value, unit, caption } = this;
    this.dataset.tone = this.tone;
    const parts = [];
    if (label !== null || labelJp !== null) {
      this.$key.replaceChildren(...[label, labelJp !== null && label !== null && " ", labelJp !== null && h("i", null, labelJp)].filter((c) => c !== null && c !== false));
      parts.push(this.$key);
    }
    if (value !== null || unit !== null) {
      this.$value.replaceChildren(...[value !== null && h("b", null, value), unit !== null && h("small", null, unit)].filter(Boolean));
      parts.push(this.$value);
    }
    if (caption !== null) {
      this.$caption.textContent = caption;
      parts.push(this.$caption);
    }
    if (parts.length !== this.children.length || parts.some((p, i) => this.children[i] !== p)) this.replaceChildren(...parts);
  }
}

define("eva-stat-tile", EvaStatTile);
