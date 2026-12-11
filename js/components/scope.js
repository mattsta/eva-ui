// <eva-scope>: a reference scope.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// Triggered on the reference, so the reference stands still and a channel
// that keeps phase stands still on top of it; a drifting channel slides
// sideways, a lost one tangles. An alarm plate shows while any channel is
// past the limit. Draws from a shared model or runs its own.
//
//   <eva-scope scenario="drifting" threshold="30"
//     channels='[{"id":"a","label":"LINK 01","target":9}]'></eva-scope>
//
// Source: property `model` (a SyncModel shared with other parts; when set,
// channels and the model options are ignored), or `channels` (JSON) with
// scenario, duration, offsets (JSON), threshold, range, frequency, history,
// paused, spread and the onStateChange property.
// Attributes: caption, caption-jp, unit, alarm, alarm-jp (each hidden by ""),
// show-reference, show-grid, show-scale (each on unless "false"), aria-label.
// Event: eva-statechange (detail: the reading) from the scope's own model.

import { EvaElement, define } from "../core/element.js";
import { s, setAttrs } from "../core/dom.js";
import { FLAG_ON, SYNC_SOURCE_PROPS, SyncSource, clamp, isOn, tickLabel, vnoise } from "../lib/sync-model.js";

/* geometry, viewBox units */
export const SCOPE_W = 480;
export const SCOPE_H = 266;
const SX0 = 0;
const SX1 = 480;
const SY0 = 30;
const SY1 = 226;
const NUM_Y = 248;
const SCOPE_N = 240;

const MID = (SY0 + SY1) / 2;
const HALF = ((SY1 - SY0) / 2) * 0.74;
const sx = (j) => SX0 + (j / (SCOPE_N - 1)) * (SX1 - SX0);
const phaseAt = (j) => -2 * Math.PI * 2 + (j / (SCOPE_N - 1)) * 4 * Math.PI * 2;

/** the reference never moves */
const REF_PATH = (() => {
  let d = "";
  for (let j = 0; j < SCOPE_N; j++) d += `${j ? "L" : "M"}${sx(j).toFixed(1)} ${(MID - Math.sin(phaseAt(j)) * HALF).toFixed(1)}`;
  return d;
})();

const GRID_X = Array.from({ length: 9 }, (_, i) => SX0 + (i * (SX1 - SX0)) / 8);
const GRID_Y = Array.from({ length: 5 }, (_, i) => SY0 + (i * (SY1 - SY0)) / 4);

/**
 * The path of one channel's trace for a frame.
 * @param {object} c resolved channel
 * @param {number} k channel index
 * @param {import("../lib/sync-model.js").SyncFrame} f
 * @param {number} frequency reference frequency, Hz
 */
export function scopeTrace(c, k, f, frequency) {
  const l = f.loss;
  const ratio = c.frequency / frequency;
  const ph = ((f.offsets[k] ?? 0) * Math.PI) / 180;
  const jit = f.controlled ? 0 : Math.min(0.06, c.noise * 0.01);
  let d = "";
  for (let j = 0; j < SCOPE_N; j++) {
    const th = phaseAt(j);
    let y = c.amplitude * Math.sin(th * ratio + ph);
    if (l > 0) y += l * 0.34 * Math.sin(3 * th * ratio + f.t * (1.1 + k * 0.37) + k);
    if (jit) y += jit * vnoise(j * 0.9 + f.t * 24, k + 31);
    d += `${j ? "L" : "M"}${sx(j).toFixed(1)} ${(MID - clamp(y, -1.25, 1.25) * HALF).toFixed(1)}`;
  }
  return d;
}

export class EvaScope extends EvaElement {
  static props = {
    ...SYNC_SOURCE_PROPS,
    caption: { type: String, default: "REFERENCE SCOPE" },
    captionJp: { type: String, default: "基準波形" },
    unit: { type: String, default: "REF PHASE °" },
    showReference: FLAG_ON,
    showGrid: FLAG_ON,
    showScale: FLAG_ON,
    alarm: { type: String, default: "OUT OF PHASE" },
    alarmJp: { type: String, default: "位相逸脱" },
    ariaLabel: { type: String, default: null, attr: "aria-label" },
  };

  /** the model the scope is drawing from: the one it was given, or its own */
  get activeModel() {
    return this.source?.model ?? null;
  }

  mount() {
    this.$svg = s("svg", { "data-bloom": "true", class: "eva-sync-svg eva-sync-part eva-sync-scope", role: "img" });
    this.replaceChildren(this.$svg);
    this.source = new SyncSource(this, {
      onReading: (reading) => this.#patch(reading),
      onConfig: () => this.requestUpdate(),
    });
    this.cleanup(() => this.source.dispose());
  }

  render() {
    const model = this.source.resolve();
    const { channels: ch, frequency } = model;
    const { caption, captionJp, unit, alarm, alarmJp } = this;

    setAttrs(this.$svg, {
      viewBox: `0 0 ${SCOPE_W} ${SCOPE_H}`,
      "aria-label": this.ariaLabel ?? `${caption || "Reference scope"}: ${ch.length} channels against a reference`,
    });

    this.$traces = ch.map((_, k) => s("path", { class: "eva-sync-trace", "data-sync-scope": "", "data-ch": k, "data-state": "lock" }));

    this.$svg.replaceChildren(
      ...[
        caption && s("text", { class: "eva-sync-cap", x: SX0, y: 12 }, caption, captionJp && [" ", s("tspan", { class: "eva-sync-cap-jp" }, captionJp)]),
        s("rect", { class: "eva-sync-scope-bg", x: SX0, y: SY0, width: SX1 - SX0, height: SY1 - SY0 }),
        isOn(this.showGrid) && [
          GRID_X.map((x, i) => s("line", { class: "eva-sync-grid", "data-zero": i === 4, x1: x, x2: x, y1: SY0, y2: SY1 })),
          GRID_Y.map((y, i) => s("line", { class: "eva-sync-grid", "data-zero": i === 2, x1: SX0, x2: SX1, y1: y, y2: y })),
        ],
        isOn(this.showReference) && s("path", { class: "eva-sync-ref", d: REF_PATH }),
        this.$traces,
        s("rect", { class: "eva-sync-scope-frame", x: SX0, y: SY0, width: SX1 - SX0, height: SY1 - SY0 }),
        isOn(this.showScale) &&
          GRID_X.map(
            (x, i) =>
              i % 2 === 0 &&
              s(
                "text",
                { class: "eva-sync-num", "data-zero": i === 4, x, y: NUM_Y, "text-anchor": i === 0 ? "start" : i === 8 ? "end" : "middle" },
                tickLabel((i - 4) * 90),
              ),
          ),
        unit && s("text", { class: "eva-sync-unit", x: SX1, y: 12, "text-anchor": "end" }, unit),
        alarm &&
          s(
            "g",
            { class: "eva-sync-alarm", transform: `translate(${SX0 + 12} ${SY0 + 12})` },
            s("rect", { width: 182, height: 50 }),
            s("text", { x: 10, y: 22 }, alarm),
            alarmJp && s("text", { class: "eva-sync-alarm-jp", x: 10, y: 42 }, alarmJp),
          ),
      ]
        .flat(3)
        .filter(Boolean),
    );

    this.#patch(model.reading);
    this.source.watch(this.$svg, (f) => {
      for (let k = 0; k < ch.length; k++) this.$traces[k]?.setAttribute("d", scopeTrace(ch[k], k, f, frequency));
    });
  }

  #patch(reading) {
    const model = this.source?.model;
    if (!model || !this.$traces) return;
    this.$svg.setAttribute("data-state", reading.state);
    this.dataset.state = reading.state;
    model.channels.forEach((c, k) => this.$traces[k]?.setAttribute("data-state", reading.states[c.id] ?? "lock"));
  }
}

define("eva-scope", EvaScope);
