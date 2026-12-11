// <eva-level-bars>: a row of segmented columns with an optional threshold.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <eva-level-bars label="FREE SPACE" threshold="55" threshold-label="MIN 55%" box
//     columns='[{"key":"d1","label":"DISK 1","value":86},{"key":"d2","label":"DISK 2","value":34}]'>
//   </eva-level-bars>
//
// Attributes: columns (JSON: [{ key, label?, value, max?, tone? }]), segments,
// max, threshold, threshold-line ("false" hides the line but keeps the red
// columns), threshold-label, label, labels ("false" hides the column labels),
// box. `columns` may also be set as a property or given in a child
// <script type="application/json" data-prop="columns">.

import { EvaElement, define } from "../core/element.js";
import { h, setAttrs } from "../core/dom.js";
import { levelBarsCells, levelBarsModel, percentText } from "../lib/gauges.js";

export class EvaLevelBars extends EvaElement {
  static props = {
    columns: { type: "json", default: () => [] },
    segments: { type: Number, default: 8 },
    max: { type: Number, default: 100 },
    threshold: { type: Number, default: null },
    thresholdLine: { type: Boolean, default: true },
    thresholdLabel: { type: String, default: "" },
    label: { type: String, default: "" },
    labels: { type: Boolean, default: true },
    box: { type: Boolean },
  };

  mount() {
    this.classList.add("eva-mtr", "eva-mtr-lb");
    this.setAttribute("role", "group");
    this.$title = h("span");
    this.$limit = h("span", { class: "eva-txt-alert" });
    this.$head = h("div", { class: "eva-life-head" }, this.$title);
    this.$plot = h("div", { class: "eva-mtr-lb-plot" });
    this.$labels = h("div", { class: "eva-mtr-lb-labels", "aria-hidden": "true" });
    this.replaceChildren(this.$plot);
    this.cleanup(() => {
      if (this.__named) this.removeAttribute("aria-label");
      this.__named = false;
    });
  }

  render() {
    const { label, thresholdLabel } = this;
    const columns = Array.isArray(this.columns) ? this.columns : [];
    const model = levelBarsModel({ columns, segments: this.segments, max: this.max, threshold: this.threshold });

    this.classList.toggle("eva-life-box", this.box);
    this.classList.toggle("eva-mtr-box", this.box);

    // the heading names the group; without one the author's aria-label stands
    if (label) {
      this.setAttribute("aria-label", label);
      this.__named = true;
    } else if (this.__named) {
      this.removeAttribute("aria-label");
      this.__named = false;
    }

    this.$title.textContent = label;
    this.$limit.textContent = thresholdLabel;
    if (thresholdLabel) this.$head.append(this.$limit);
    else this.$limit.remove();
    setAttrs(this.$head, { "aria-hidden": label ? "true" : null });

    const line =
      model.limit !== undefined && this.thresholdLine
        ? [h("div", { class: "eva-safety-line", style: { bottom: percentText(model.limit) }, "aria-hidden": "true" })]
        : [];
    this.$plot.replaceChildren(
      ...line,
      ...model.columns.map((c) =>
        h(
          "div",
          {
            role: "meter",
            "aria-label": c.name,
            "aria-valuemin": 0,
            "aria-valuemax": c.max,
            "aria-valuenow": c.now,
            "aria-valuetext": c.valueText,
            class: "eva-life-segs",
            "data-tone": c.tone,
          },
          levelBarsCells(c.lit, model.segments).map((lit) =>
            h("span", { class: "eva-life-seg", "data-lit": String(lit), "data-bad": String(c.bad), "data-tone": c.tone }),
          ),
        ),
      ),
    );

    const showLabels = this.labels && model.columns.some((c) => c.label !== undefined);
    this.$labels.replaceChildren(
      ...(showLabels
        ? model.columns.map((c) =>
            h("span", { class: "eva-life-lbl", "data-bad": String(c.bad), "data-tone": c.tone }, c.label ?? ""),
          )
        : []),
    );
    // parts that are off are left out of the DOM
    this.replaceChildren(...[(label || thresholdLabel) && this.$head, this.$plot, showLabels && this.$labels].filter(Boolean));
  }
}

define("eva-level-bars", EvaLevelBars);
