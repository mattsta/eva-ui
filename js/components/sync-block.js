// <eva-sync-block>: a synchronization dashboard built from the sync parts.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// One SyncModel clock drives a header with an <eva-status-plate>, four
// <eva-stat-tile> readouts (mean cos Δφ, worst offset, drift rate, out count),
// <eva-phase-plot> beside <eva-scope>, and <eva-offset-strips> under them.
// Every part works on its own; this file is the reference composition.
//
//   <eva-sync-block scenario="drifting" duration="6000" threshold="30"
//     channels='[{"id":"a","label":"LINK 01","target":9,"drift":8}]'></eva-sync-block>
//
// Attributes: channels (JSON), scenario (locked|drifting|lost), duration,
// offsets (JSON, controlled mode), threshold, range, frequency, history,
// paused, spread; heading, heading-jp, source (each
// hidden by ""), meta (defaults
// to "{n} CH · REF {f} Hz · LIMIT ±{threshold}°"; "" hides it), scope-alarm,
// scope-alarm-jp (each hidden by ""), show-header, show-status, show-readouts,
// show-plot, show-scope, show-strips (each on unless "false").
// Properties: onStateChange(reading); syncModel (read-only, the block's SyncModel).
// Event: eva-statechange (detail: the reading).

import { EvaElement, define } from "../core/element.js";
import { h, setAttrs } from "../core/dom.js";
import { FLAG_ON, SYNC_SOURCE_PROPS, SyncModel, isOn, signed, syncOptionsOf } from "../lib/sync-model.js";
import "./stat-tile.js";
import "./status-plate.js";
import "./phase-plot.js";
import "./scope.js";
import "./offset-strips.js";

/** header plate per aggregate state */
export const SYNC_BLOCK_PLATE = {
  lock: { tone: "ok", label: "IN PHASE", jp: "同期" },
  drift: { tone: "warn", label: "PHASE DRIFT", jp: "位相偏差" },
  out: { tone: "alert", label: "OUT OF PHASE", jp: "位相逸脱" },
};

const worstTone = (state) => (state === "out" ? "alert" : state === "drift" ? "warn" : "default");

const { model: _model, ...MODEL_PROPS } = SYNC_SOURCE_PROPS;

/** replace `node`'s children only when the list differs, so kept children stay connected */
function setChildren(node, list) {
  const next = list.filter(Boolean);
  if (next.length !== node.childNodes.length || next.some((c, i) => node.childNodes[i] !== c)) node.replaceChildren(...next);
}

export class EvaSyncBlock extends EvaElement {
  static props = {
    ...MODEL_PROPS,
    heading: { type: String, default: "SYNCHRONIZATION" },
    headingJp: { type: String, default: "同期" },
    source: { type: String, default: "KESTREL-04 · PHASE MONITOR" },
    meta: { type: String, default: null },
    showHeader: FLAG_ON,
    showStatus: FLAG_ON,
    scopeAlarm: { type: String, default: "OUT OF PHASE" },
    scopeAlarmJp: { type: String, default: "位相逸脱" },
    showReadouts: FLAG_ON,
    showPlot: FLAG_ON,
    showScope: FLAG_ON,
    showStrips: FLAG_ON,
  };

  /** the block's model; hand it to further parts to put them on the same clock */
  get syncModel() {
    return this.$model ?? null;
  }

  mount() {
    this.classList.add("eva-sync");
    const model = (this.$model = new SyncModel(this.channels, syncOptionsOf(this)));

    this.$titleEn = h("span", { class: "eva-sync-title-en" });
    this.$titleJp = h("span", { class: "eva-sync-title-jp" });
    this.$title = h("div", { class: "eva-sync-title" });
    this.$sourceText = h("span");
    this.$meta = h("span", { class: "eva-sync-meta" });
    this.$source = h("div", { class: "eva-sync-source" });
    this.$plate = document.createElement("eva-status-plate");
    this.$head = h("div", { class: "eva-sync-head" });

    this.$tiles = [
      { label: "SYNC RATIO", "label-jp": "同期率", unit: "%", caption: "MEAN COS Δφ" },
      { label: "WORST OFFSET", "label-jp": "最大偏差", unit: "°", caption: "" },
      { label: "DRIFT RATE", "label-jp": "偏差速度", unit: "°/s", caption: "" },
      { label: "OUT OF PHASE", "label-jp": "逸脱", caption: "" },
    ].map((attrs) => setAttrs(document.createElement("eva-stat-tile"), attrs));
    this.$readouts = h("div", { class: "eva-sync-readouts" }, this.$tiles);

    this.$plot = document.createElement("eva-phase-plot");
    this.$scope = document.createElement("eva-scope");
    this.$strips = h("eva-offset-strips", { class: "eva-sync-plots-wide" });
    for (const part of [this.$plot, this.$scope, this.$strips]) part.model = model;
    this.$plots = h("div", { class: "eva-sync-plots" });
    this.$scroll = h("div", { class: "eva-sync-scroll" }, this.$plots);

    this.replaceChildren();
    this.listen(model, "reading", () => this.#patch());
    this.listen(model, "statechange", (e) => this.emit("statechange", e.detail));
    this.cleanup(() => {
      model.stop();
      this.$model = null;
    });
    model.start(this);
  }

  render() {
    const model = this.$model;
    model.set({ channels: this.channels, ...syncOptionsOf(this) });
    const { heading, headingJp, source, meta, frequency, threshold } = this;
    const showPlot = isOn(this.showPlot);
    const showScope = isOn(this.showScope);
    const showStrips = isOn(this.showStrips);
    const n = model.channels.length;
    const metaLine = meta === null ? `${n} CH · REF ${frequency.toFixed(2)} Hz · LIMIT ±${threshold}°` : meta;

    this.dataset.scenario = this.offsets ? "controlled" : this.scenario;

    this.$titleEn.textContent = heading;
    this.$titleJp.textContent = headingJp;
    setChildren(this.$title, [heading && this.$titleEn, headingJp && this.$titleJp]);
    this.$sourceText.textContent = source;
    this.$meta.textContent = metaLine;
    setChildren(this.$source, [source && this.$sourceText, metaLine && this.$meta]);
    setChildren(this.$head, [(heading || headingJp) && this.$title, (source || metaLine) && this.$source, isOn(this.showStatus) && this.$plate]);

    this.$scope.alarm = this.scopeAlarm;
    this.$scope.alarmJp = this.scopeAlarmJp;
    setAttrs(this.$plots, { "data-plot": showPlot, "data-scope": showScope });
    setChildren(this.$plots, [showPlot && this.$plot, showScope && this.$scope, showStrips && this.$strips]);

    this.#patch();
    setChildren(this, [
      isOn(this.showHeader) && this.$head,
      isOn(this.showReadouts) && this.$readouts,
      (showPlot || showScope || showStrips) && this.$scroll,
    ]);
  }

  #patch() {
    const model = this.$model;
    if (!model) return;
    const r = model.reading;
    const n = model.channels.length;
    const plate = SYNC_BLOCK_PLATE[r.state];
    this.dataset.state = r.state;
    setAttrs(this.$plate, { tone: plate.tone, label: plate.label, "label-jp": plate.jp });
    const [ratio, worst, drift, out] = this.$tiles;
    setAttrs(ratio, { value: r.ratio.toFixed(1) });
    setAttrs(worst, {
      value: signed(r.worst.offset),
      caption: r.worst.label ? `${signed(r.worst.ms)} ms · ${r.worst.label}` : "",
      tone: worstTone(r.state),
    });
    setAttrs(drift, { value: signed(r.drift), caption: r.fastest.label });
    setAttrs(out, { value: `${r.out.length}/${n}`, caption: `LIMIT ±${model.threshold}°`, tone: r.state === "out" ? "alert" : "default" });
  }
}

define("eva-sync-block", EvaSyncBlock);
