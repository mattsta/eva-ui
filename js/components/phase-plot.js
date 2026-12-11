// <eva-phase-plot>: phase convergence.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// One row per channel: a flat lead that bends down to the channel's offset on
// a signed scale. In phase every line meets at ±0; out of phase they fan out
// past the limit band. Draws from a shared model or runs its own.
//
//   <eva-phase-plot scenario="drifting" threshold="30"
//     channels='[{"id":"a","label":"LINK 01","target":9}]'></eva-phase-plot>
//
// Source: property `model` (a SyncModel shared with other parts; when set,
// channels and the model options are ignored), or `channels` (JSON) with
// scenario, duration, offsets (JSON), threshold, range, frequency, history,
// paused, spread and the onStateChange property.
// Attributes: caption, caption-jp, unit (each hidden by ""), show-labels,
// show-scale, show-limit (each on unless "false"), aria-label.
// Event: eva-statechange (detail: the reading) from the plot's own model.

import { EvaElement, define } from "../core/element.js";
import { s, setAttrs } from "../core/dom.js";
import { FLAG_ON, SYNC_SOURCE_PROPS, SyncSource, clamp, isOn, tickLabel } from "../lib/sync-model.js";

/* geometry, viewBox units; the block lays this beside the scope at 470:480 */
export const PHASE_PLOT_W = 470;
export const PHASE_PLOT_H = 266;
const FX0 = 16;
const FX1 = 470;
const F_AXIS = 226;
const F_ROW0 = 38;
const F_LEAD = 84;

/** Tick values across ±range, with every other one major. */
export function phaseTicks(range) {
  const step = range <= 60 ? 10 : range <= 120 ? 15 : 30;
  const out = [];
  for (let v = -range; v <= range + 1e-9; v += step) {
    const r = Math.round(v);
    out.push({ v: r, major: r % (step * 2) === 0 });
  }
  return out;
}

export class EvaPhasePlot extends EvaElement {
  static props = {
    ...SYNC_SOURCE_PROPS,
    caption: { type: String, default: "PHASE CONVERGENCE" },
    captionJp: { type: String, default: "位相収束" },
    unit: { type: String, default: "OFFSET Δφ °" },
    showLabels: FLAG_ON,
    showScale: FLAG_ON,
    showLimit: FLAG_ON,
    ariaLabel: { type: String, default: null, attr: "aria-label" },
  };

  /** the model the plot is drawing from: the one it was given, or its own */
  get activeModel() {
    return this.source?.model ?? null;
  }

  mount() {
    this.$svg = s("svg", { "data-bloom": "true", class: "eva-sync-svg eva-sync-part eva-sync-phase", role: "img" });
    this.replaceChildren(this.$svg);
    this.source = new SyncSource(this, {
      onReading: (reading) => this.#patch(reading),
      onConfig: () => this.requestUpdate(),
    });
    this.cleanup(() => this.source.dispose());
  }

  render() {
    const model = this.source.resolve();
    const { channels: ch, range, threshold } = model;
    const { caption, captionJp, unit } = this;
    const showLabels = isOn(this.showLabels);
    const n = ch.length;
    const fanPitch = n > 1 ? Math.min(24, 136 / (n - 1)) : 0;
    const lead = showLabels ? F_LEAD : FX0;
    const fx = (deg) => (FX0 + FX1) / 2 + (clamp(deg, -range, range) / range) * ((FX1 - FX0) / 2);

    setAttrs(this.$svg, {
      viewBox: `0 0 ${PHASE_PLOT_W} ${PHASE_PLOT_H}`,
      "aria-label": this.ariaLabel ?? `${caption || "Phase convergence"}: ${n} channels, limit ±${threshold} degrees`,
    });

    this.$rows = [];
    this.$lines = [];
    this.$ends = [];
    const rows = ch.map((c, k) => {
      const line = s("path", { class: "eva-sync-fan", "data-sync-fan": "" });
      const end = s("rect", { class: "eva-sync-end", "data-sync-end": "", x: fx(0) - 3.5, y: F_AXIS - 3.5, width: 7, height: 7 });
      const row = s(
        "g",
        { class: "eva-sync-fan-row", "data-state": "lock" },
        showLabels && s("text", { class: "eva-sync-lbl", x: 0, y: F_ROW0 + k * fanPitch + 4 }, c.label),
        line,
        end,
      );
      this.$rows.push(row);
      this.$lines.push(line);
      this.$ends.push(end);
      return row;
    });

    this.$svg.replaceChildren(
      ...[
        caption && s("text", { class: "eva-sync-cap", x: 0, y: 12 }, caption, captionJp && [" ", s("tspan", { class: "eva-sync-cap-jp" }, captionJp)]),
        isOn(this.showLimit) && [
          s("rect", { class: "eva-sync-band", x: fx(-threshold), y: F_AXIS - 10, width: fx(threshold) - fx(-threshold), height: 10 }),
          s("line", { class: "eva-sync-limit", x1: fx(-threshold), x2: fx(-threshold), y1: F_AXIS - 10, y2: F_AXIS + 6 }),
          s("line", { class: "eva-sync-limit", x1: fx(threshold), x2: fx(threshold), y1: F_AXIS - 10, y2: F_AXIS + 6 }),
        ],
        rows,
        s("line", { class: "eva-sync-axis", x1: FX0, x2: FX1, y1: F_AXIS, y2: F_AXIS }),
        isOn(this.showScale) &&
          phaseTicks(range).map(({ v, major }) =>
            s(
              "g",
              null,
              s("line", {
                class: "eva-sync-tick",
                "data-major": major,
                "data-zero": v === 0,
                x1: fx(v),
                x2: fx(v),
                y1: F_AXIS,
                y2: F_AXIS + (v === 0 ? 10 : major ? 7 : 4),
              }),
              major && s("text", { class: "eva-sync-num", "data-zero": v === 0, x: fx(v), y: F_AXIS + 22, "text-anchor": "middle" }, tickLabel(v)),
            ),
          ),
        unit && s("text", { class: "eva-sync-unit", x: FX1, y: 12, "text-anchor": "end" }, unit),
      ]
        .flat(2)
        .filter(Boolean),
    );

    this.#patch(model.reading);
    this.source.watch(this.$svg, (f) => {
      for (let k = 0; k < f.offsets.length; k++) {
        const y = F_ROW0 + k * fanPitch;
        const bend = 150 + k * 6;
        const x = fx(f.offsets[k]);
        this.$lines[k]?.setAttribute("d", `M${lead} ${y.toFixed(1)}H${bend}L${x.toFixed(1)} ${F_AXIS}`);
        this.$ends[k]?.setAttribute("x", (x - 3.5).toFixed(1));
      }
    });
  }

  #patch(reading) {
    const model = this.source?.model;
    if (!model || !this.$rows) return;
    this.$svg.setAttribute("data-state", reading.state);
    this.dataset.state = reading.state;
    model.channels.forEach((c, k) => this.$rows[k]?.setAttribute("data-state", reading.states[c.id] ?? "lock"));
  }
}

define("eva-phase-plot", EvaPhasePlot);
