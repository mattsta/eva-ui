// <eva-offset-strips>: offset history.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// One strip per channel: its offset over the last seconds against the limit
// band (in-band ink and out-of-band ink are split by clip paths), the current
// value, and a stepped tag that turns to the out label when the channel
// passes the limit. Draws from a shared model or runs its own.
//
//   <eva-offset-strips scenario="drifting" threshold="30" history="12"
//     channels='[{"id":"a","label":"LINK 01","target":9}]'></eva-offset-strips>
//
// Source: property `model` (a SyncModel shared with other parts; when set,
// channels and the model options are ignored), or `channels` (JSON) with
// scenario, duration, offsets (JSON), threshold, range, frequency, history,
// paused, spread and the onStateChange property.
// Attributes: caption, caption-jp (each hidden by ""), unit (defaults to
// "±{range}° · LAST {history} s"; "" hides it), show-labels, show-values,
// show-tags, show-time-axis (each on unless "false"), tags (JSON: wording per
// state, { out: { label, jp } }), aria-label.
// Event: eva-statechange (detail: the reading) from the strips' own model.

import { EvaElement, define } from "../core/element.js";
import { nextId, s, setAttrs } from "../core/dom.js";
import { observeSize } from "../core/motion.js";
import { FLAG_ON, SYNC_SOURCE_PROPS, SyncSource, clamp, isOn, signed } from "../lib/sync-model.js";

/* geometry, viewBox units; same 1000-wide scale as the plot and scope in the block */
const STRIP0 = 24;
const ROW = 46;
const SH = 36;
const WIDE = { W: 1000, LABEL_W: 98, VAL_W: 76, TAG_W: 174, TAG_GAP: 14 };
/** under this rendered width the 1000-unit drawing would shrink its type below
 * 7 px, so the strips are laid out again at one unit per pixel instead */
const COMPACT_BELOW = 560;
const SHORT_TAG = { lock: "LOCK", drift: "DRIFT", out: "OUT" };

/** tag wording per state */
export const OFFSET_STRIP_TAGS = {
  lock: { label: "LOCK", jp: "同期" },
  drift: { label: "DRIFT", jp: "偏差" },
  out: { label: "OUT OF PHASE", jp: "位相逸脱" },
};

/** Seconds marked on the time axis for a history length. */
export function stripTimeTicks(history, compact = false) {
  const step = history <= 6 ? (compact ? 2 : 1) : history <= 15 ? (compact ? 6 : 3) : compact ? 10 : 5;
  const out = [];
  for (let sec = 0; sec <= history + 1e-9; sec += step) out.push(sec);
  return out;
}

export class EvaOffsetStrips extends EvaElement {
  static props = {
    ...SYNC_SOURCE_PROPS,
    caption: { type: String, default: "OFFSET HISTORY" },
    captionJp: { type: String, default: "位相偏差履歴" },
    unit: { type: String, default: null },
    showLabels: FLAG_ON,
    showValues: FLAG_ON,
    showTags: FLAG_ON,
    showTimeAxis: FLAG_ON,
    tags: { type: "json", default: null },
    ariaLabel: { type: String, default: null, attr: "aria-label" },
  };

  #boxW = null;

  /** the model the strips are drawing from: the one they were given, or their own */
  get activeModel() {
    return this.source?.model ?? null;
  }

  mount() {
    this.uid = nextId("eva-sync");
    this.$svg = s("svg", { "data-bloom": "true", class: "eva-sync-svg eva-sync-part eva-sync-strips", role: "img" });
    this.replaceChildren(this.$svg);
    this.source = new SyncSource(this, {
      onReading: (reading) => this.#patch(reading),
      onConfig: () => this.requestUpdate(),
    });
    this.cleanup(() => this.source.dispose());
    // phones: measure the drawing and, when narrow, lay it out 1:1 in pixels
    // with shorter tags, so the labels stay at their real type size
    this.#boxW = null;
    let raf = 0;
    this.cleanup(() => cancelAnimationFrame(raf));
    this.cleanup(
      observeSize(this.$svg, ({ width }) => {
        const w = Math.round(width);
        if (w === this.#boxW) return;
        const before = this.#layoutKey();
        this.#boxW = w;
        // relaid out on the next frame: resizing the drawing inside its own
        // resize callback would loop the observer
        if (this.#layoutKey() !== before) raf ||= requestAnimationFrame(() => ((raf = 0), this.requestUpdate()));
      }),
    );
  }

  // a hidden or unlaid-out box measures 0: keep the wide layout then
  #compact() {
    return this.#boxW !== null && this.#boxW > 0 && this.#boxW < COMPACT_BELOW;
  }

  #layoutKey() {
    return this.#compact() ? Math.max(this.#boxW, 300) : 0;
  }

  render() {
    const model = this.source.resolve();
    const { channels: ch, range, threshold, history } = model;
    const { caption, captionJp, unit, uid } = this;
    const showLabels = isOn(this.showLabels);
    const showValues = isOn(this.showValues);
    const showTags = isOn(this.showTags);
    const showTimeAxis = isOn(this.showTimeAxis);
    const compact = this.#compact();
    const { W, LABEL_W, VAL_W, TAG_W, TAG_GAP } = compact ? { W: Math.max(this.#boxW, 300), LABEL_W: 58, VAL_W: 58, TAG_W: 58, TAG_GAP: 8 } : WIDE;

    const n = ch.length;
    const tagX = showTags ? W - TAG_W : W;
    const valX = showTags ? tagX - TAG_GAP : W;
    const TX0 = showLabels ? LABEL_W : 0;
    const TX1 = showValues ? valX - VAL_W : tagX - (showTags ? TAG_GAP : 0);
    const height = STRIP0 + n * ROW + (showTimeAxis ? 26 : 0);
    const strip = (k) => STRIP0 + k * ROW;
    const half = (Math.min(threshold, range) / range) * (SH / 2);
    const bandTop = (k) => strip(k) + SH / 2 - half;
    const bandBot = (k) => strip(k) + SH / 2 + half;

    setAttrs(this.$svg, {
      viewBox: `0 0 ${W} ${height}`,
      "data-compact": compact,
      "aria-label": this.ariaLabel ?? `${caption || "Offset history"}: ${n} channels over the last ${history} seconds, limit ±${threshold} degrees`,
    });

    this.$rows = [];
    this.$ins = [];
    this.$outs = [];
    this.$vals = [];
    this.$tags = [];
    this.tagState = [];

    const defs = s(
      "defs",
      null,
      ch.map((_, k) =>
        s(
          "g",
          null,
          s("clipPath", { id: `${uid}-in-${k}` }, s("rect", { x: TX0, y: bandTop(k), width: TX1 - TX0, height: bandBot(k) - bandTop(k) })),
          s(
            "clipPath",
            { id: `${uid}-out-${k}` },
            s("path", { d: `M${TX0} ${strip(k) - 2}H${TX1}V${bandTop(k)}H${TX0}Z M${TX0} ${bandBot(k)}H${TX1}V${strip(k) + SH + 2}H${TX0}Z` }),
          ),
        ),
      ),
    );

    const rows = ch.map((c, k) => {
      const inPath = s("path", { class: "eva-sync-hist", "data-sync-hist-in": "", "clip-path": `url(#${uid}-in-${k})` });
      const outPath = s("path", { class: "eva-sync-hist", "data-out": "", "data-sync-hist-out": "", "clip-path": `url(#${uid}-out-${k})` });
      const val = showValues ? s("text", { class: "eva-sync-val", x: valX, y: strip(k) + SH / 2 + 5, "text-anchor": "end" }) : null;
      const tag = showTags ? s("text", { x: tagX + (compact ? 7 : 10), y: strip(k) + SH / 2 + 4 }) : null;
      const row = s(
        "g",
        { class: "eva-sync-row", "data-state": "lock" },
        showLabels && s("text", { class: "eva-sync-lbl", x: 0, y: strip(k) + SH / 2 + 4 }, c.label),
        s("rect", { class: "eva-sync-strip", x: TX0, y: strip(k), width: TX1 - TX0, height: SH }),
        s("rect", { class: "eva-sync-band", x: TX0, y: bandTop(k), width: TX1 - TX0, height: bandBot(k) - bandTop(k) }),
        s("line", { class: "eva-sync-zero", x1: TX0, x2: TX1, y1: strip(k) + SH / 2, y2: strip(k) + SH / 2 }),
        s("line", { class: "eva-sync-edge", x1: TX0, x2: TX1, y1: bandTop(k), y2: bandTop(k) }),
        s("line", { class: "eva-sync-edge", x1: TX0, x2: TX1, y1: bandBot(k), y2: bandBot(k) }),
        inPath,
        outPath,
        s("line", { class: "eva-sync-now", x1: TX1, x2: TX1, y1: strip(k) - 2, y2: strip(k) + SH + 2 }),
        val,
        tag && s("g", { class: "eva-sync-tag", "data-bloom-skip": "true" }, s("rect", { x: tagX, y: strip(k) + 1, width: W - tagX - 1, height: SH - 2 }), tag),
      );
      this.$rows.push(row);
      this.$ins.push(inPath);
      this.$outs.push(outPath);
      this.$vals.push(val);
      this.$tags.push(tag);
      return row;
    });

    const axisY = STRIP0 + n * ROW - 6;
    this.$svg.replaceChildren(
      ...[
        defs,
        caption &&
          s("text", { class: "eva-sync-cap", x: 0, y: STRIP0 - 12 }, caption, captionJp && !compact && [" ", s("tspan", { class: "eva-sync-cap-jp" }, captionJp)]),
        unit !== "" && s("text", { class: "eva-sync-unit", x: TX1, y: STRIP0 - 12, "text-anchor": "end" }, unit ?? `±${range}° · LAST ${history} s`),
        rows,
        showTimeAxis &&
          stripTimeTicks(history, compact).map((sec) => {
            const x = TX1 - (sec / history) * (TX1 - TX0);
            return s(
              "g",
              null,
              s("line", { class: "eva-sync-tick", x1: x, x2: x, y1: axisY, y2: axisY + 5 }),
              s(
                "text",
                { class: "eva-sync-num", "data-zero": sec === 0, x, y: axisY + 18, "text-anchor": sec === 0 ? "end" : x - TX0 < 12 ? "start" : "middle" },
                sec === 0 ? "NOW" : `−${sec} s`,
              ),
            );
          }),
      ]
        .flat(2)
        .filter(Boolean),
    );

    this.compact = compact;
    this.#patch(model.reading);
    this.source.watch(this.$svg, (f) => {
      for (let k = 0; k < f.history.length; k++) {
        const hist = f.history[k];
        const N = hist.length;
        const yc = STRIP0 + k * ROW + SH / 2;
        let d = "";
        let prev = 0;
        for (let j = 0; j < N; j++) {
          const v = hist[j];
          const x = TX0 + (j / (N - 1)) * (TX1 - TX0);
          const y = yc - (clamp(v, -range, range) / range) * (SH / 2);
          d += `${j === 0 || Math.abs(v - prev) > 180 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
          prev = v;
        }
        this.$ins[k]?.setAttribute("d", d);
        this.$outs[k]?.setAttribute("d", d);
      }
    });
  }

  #patch(reading) {
    const model = this.source?.model;
    if (!model || !this.$rows) return;
    const { compact } = this;
    const tags = this.tags;
    const words = { ...OFFSET_STRIP_TAGS, ...tags };
    this.$svg.setAttribute("data-state", reading.state);
    this.dataset.state = reading.state;
    model.channels.forEach((c, k) => {
      const row = this.$rows[k];
      if (!row) return;
      const st = reading.states[c.id] ?? "lock";
      const off = reading.offsets[c.id];
      row.setAttribute("data-state", st);
      if (this.$vals[k]) this.$vals[k].textContent = off === undefined ? "" : `${signed(off)}°`;
      const tag = this.$tags[k];
      if (tag && this.tagState[k] !== st) {
        this.tagState[k] = st;
        const word = words[st] ?? OFFSET_STRIP_TAGS[st];
        tag.replaceChildren(
          compact && !tags?.[st] ? SHORT_TAG[st] : word.label,
          ...(word.jp && !compact ? [" ", s("tspan", { class: "eva-sync-tag-jp" }, word.jp)] : []),
        );
      }
    });
  }
}

define("eva-offset-strips", EvaOffsetStrips);
