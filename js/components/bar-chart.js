// <eva-bar-chart>: a bar chart card from the area chart's family.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// One markup, two readings, chosen by the theme's CSS (css/components/charts.css):
// - Original draws the energy plate: the bars merge into one stepped green
//   silhouette, highlighted columns become stacks of amber capsules, an amber
//   tick ruler runs along the top, dotted guides stand behind, a mint tick
//   ruler sits underneath, and the title and status lines sit in outline boxes.
// - Modern and Mono draw separate rounded bars on a quiet grid with x labels,
//   and the status lines as small badges.
//
//   <eva-bar-chart heading="Energy output" x-key="hour" highlight="[3,10]"
//       series='[{"key":"core","label":"CORE","tone":"mint"}]'
//       status='[{"label":"RADIATION","value":"NEGATIVE"}]' spike="false">
//     <script type="application/json" data-prop="data">[{"hour":"00","core":62}]</script>
//   </eva-bar-chart>
//
// Attributes: heading, heading-jp, description, footer, footer-note, x-key,
// warn, alert, spike, spike-scale, axes, legend, height.
// JSON props: data, series ([{ key, label, tone? }], stacked bottom to top),
// highlight (column indices), status ([{ label, value, tone? }], tones
// amber|red|mint), tags (strings), ranges ([{ label, points }]).
// Function props: formatX(value) => string, formatY(value) => string.
// Children: <span slot="footer">, <span slot="footer-note">.
// Events: eva-hover { index, datum }, eva-range { label, points }.
//
// `spike` has three states. Absent (property undefined): a round scale over
// the data. spike="false" (property false): the calm scale with headroom for
// a spike. spike or spike="true" (property true): the columns slam up left to
// right in about 300 ms, each striking white as it lands at 94% to 106% of the
// plot, then keep jittering like live data while the alert columns flash,
// until it is set back. With reduced motion it jumps to the landed state.

import { define } from "../core/element.js";
import { nextId } from "../core/dom.js";
import { prefersReducedMotion } from "../core/motion.js";
import {
  BAR_GRADIENTS,
  BAR_TONES,
  SPIKE_JITTER_MS,
  SPIKE_REST,
  barGeometry,
  barIndexAt,
  formatCompact,
  spikeDuration,
  spikeStagger,
  toneOf,
} from "../lib/charts.js";
import { EvaChartElement, footView, headView, legendView, statusView, tipView, v } from "./area-chart.js";

export class EvaBarChart extends EvaChartElement {
  static props = {
    ...EvaChartElement.props,
    highlight: { type: "json", default: () => [] },
    warn: { type: Number, default: null },
    alert: { type: Number, default: null },
    spikeScale: { type: Number, default: 2.8 },
    status: { type: "json", default: null },
    tags: { type: "json", default: null },
    axes: { type: Boolean },
    height: { type: Number, default: 240 },
    ranges: { type: "json", default: null },
  };

  // spike is not a plain boolean (absent, false and true all differ), so it
  // is handled here rather than through `props`
  static get observedAttributes() {
    return [...super.observedAttributes, "spike"];
  }

  static rootClass = "eva-ac eva-bc";
  static label = "Bar chart";

  #uid = nextId("eva-bc");
  #clock = SPIKE_REST;
  #clockKey = "";
  #stopClock = null;
  #pointer = this.pointer(barIndexAt);

  constructor() {
    super();
    // a value assigned before the element was upgraded
    if (Object.prototype.hasOwnProperty.call(this, "spike")) {
      const value = this.spike;
      delete this.spike;
      queueMicrotask(() => (this.spike = value));
    }
  }

  /** undefined, false (calm scale, ready to spike) or true (spiking). */
  get spike() {
    const raw = this.getAttribute("spike");
    return raw === null ? undefined : raw !== "false";
  }
  set spike(value) {
    if (value === null || value === undefined) this.removeAttribute("spike");
    else this.setAttribute("spike", value ? "" : "false");
  }

  attributeChangedCallback(attr, old, value) {
    if (attr === "spike") {
      if (old !== value) this.requestUpdate("spike");
      return;
    }
    super.attributeChangedCallback(attr, old, value);
  }

  mount() {
    super.mount();
    this.cleanup(() => this.#haltClock());
  }

  #haltClock() {
    this.#stopClock?.();
    this.#stopClock = null;
    this.#clockKey = "";
  }

  #tick(clock) {
    this.#clock = clock;
    this.invalidate();
  }

  // The spike's clock. "rise": the columns go up one after another, left to
  // right, each in a straight line, and its top strikes white as it hits;
  // "live": once landed they keep moving a few percent every 2 to 3 frames.
  // Script drives the heights through all of it so the readouts count up with
  // the columns; CSS only eases them back down.
  #syncClock(spike, cols) {
    const key = `${!!spike}|${cols}`;
    if (key === this.#clockKey) return;
    this.#stopClock?.();
    this.#clockKey = key;
    let raf = 0;
    let iv = 0;
    this.#stopClock = () => {
      cancelAnimationFrame(raf);
      clearInterval(iv);
    };
    if (!spike) {
      raf = requestAnimationFrame(() => this.#tick(SPIKE_REST));
      return;
    }
    const live = () => {
      this.#tick({ phase: "live", t: Infinity, tick: 0 });
      let tick = 0;
      iv = setInterval(() => this.#tick({ phase: "live", t: Infinity, tick: ++tick }), SPIKE_JITTER_MS);
    };
    if (prefersReducedMotion()) {
      raf = requestAnimationFrame(() => this.#tick({ phase: "live", t: Infinity, tick: 0 }));
      return;
    }
    const t0 = performance.now();
    const end = spikeDuration(cols);
    const frame = () => {
      const t = performance.now() - t0;
      if (t >= end) return live();
      this.#tick({ phase: "rise", t, tick: 0 });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }

  geometry(p) {
    const spike = this.spike;
    const offset = p.data.length - p.rows.length;
    p.hi = new Set((Array.isArray(p.highlight) ? p.highlight : []).map((i) => i - offset));
    p.spike = spike;
    this.#syncClock(spike, p.rows.length);
    return barGeometry({
      rows: p.rows,
      series: p.series,
      width: p.width,
      height: p.height,
      axes: p.axes,
      hi: p.hi,
      warn: p.warn,
      alert: p.alert,
      spike,
      spikeScale: p.spikeScale,
      clock: this.#clock,
      stagger: spikeStagger(p.rows.length),
    });
  }

  view(p, geo) {
    const { rows, series, hover, hi, formatX } = p;
    const formatY = p.formatY || formatCompact;
    const uid = this.#uid;
    const tone = (k) => toneOf(series[k], k, BAR_TONES);
    const hx = hover !== null ? geo.x0(hover) + geo.band / 2 : 0;
    const tags = Array.isArray(p.tags) ? p.tags : [];
    const px = (n) => `${n}px`;

    if (p.spike) this.setAttribute("data-spike", "");
    else this.removeAttribute("data-spike");

    return [
      (p.heading || p.ranges || p.status) && headView(p, statusView(p.status), this.rangeToggle(p)),
      v(
        "div",
        { key: "plot", class: "eva-ac-plot" },
        v(
          "svg",
          {
            // a new range is a new drawing: the bars rise again
            key: `svg-${p.range}`,
            width: geo.W,
            height: geo.H,
            viewBox: `0 0 ${geo.W} ${geo.H}`,
            "data-bloom": "true",
            role: "img",
            "aria-label": p.label,
            ...this.#pointer,
          },
          v(
            "defs",
            { key: "defs" },
            v("clipPath", { id: `${uid}-clip` }, v("rect", { x: geo.padL, y: 0, width: geo.iw, height: geo.base })),
            BAR_GRADIENTS.map((t) =>
              v(
                "linearGradient",
                { key: t, id: `${uid}-${t}`, x1: "0", y1: "0", x2: "0", y2: "1" },
                v("stop", { offset: "0", class: "eva-bc-stop-top", "data-tone": t }),
                v("stop", { offset: "1", class: "eva-bc-stop-low", "data-tone": t }),
              ),
            ),
          ),

          geo.yTicks.map((t, i) => v("line", { key: `grid-${i}`, class: "eva-ac-grid", x1: geo.padL, x2: geo.W - 6, y1: geo.y(t), y2: geo.y(t) })),
          p.axes &&
            geo.yTicks.map((t, i) =>
              v("text", { key: `y-${i}`, class: "eva-ac-tick", x: geo.padL - 8, y: geo.y(t), "text-anchor": "end", "dominant-baseline": "central" }, formatY(t)),
            ),

          hover !== null && v("rect", { key: "hover", class: "eva-bc-hover", x: geo.x0(hover), y: geo.padT, width: geo.band, height: geo.ih }),

          // separate bars (Modern, Mono)
          v(
            "g",
            { key: "bars", class: "eva-bc-bars" },
            geo.bars.map((col, i) =>
              col.map((b, k) =>
                v("rect", {
                  key: `${i}-${k}`,
                  class: "eva-bc-bar",
                  "data-tone": hi.has(i) ? "amber" : tone(k),
                  "data-level": geo.level(i),
                  "data-top": k === col.length - 1,
                  x: b.x,
                  width: b.w,
                  rx: k === col.length - 1 ? 4 : 0,
                  style: { y: px(b.y), height: px(Math.max(0, b.h)), "--i": i },
                }),
              ),
            ),
            geo.impacts.map((i) =>
              v("rect", { key: `hit-${i}`, class: "eva-bc-impact", x: geo.bars[i][0].x, width: geo.bars[i][0].w, y: 0, height: geo.padT + geo.ih * 0.08 }),
            ),
          ),

          // the energy plate (Original)
          v(
            "g",
            { key: "plate", class: "eva-bc-plate", "clip-path": `url(#${uid}-clip)` },
            v(
              "g",
              null,
              v(
                "g",
                { key: "guides", class: "eva-bc-guides" },
                geo.guides.map((gx) => v("line", { x1: gx, x2: gx, y1: geo.padT + 16, y2: geo.base })),
              ),
              v(
                "g",
                { key: "ruler", class: "eva-bc-ruler" },
                geo.topTicks.map((t) => (t.skip ? null : v("line", { "data-major": t.major, x1: t.x, x2: t.x, y1: geo.padT, y2: geo.padT + (t.major ? 11 : 8) }))),
              ),
              v(
                "g",
                { key: "rise", class: "eva-bc-rise" },
                geo.plate.map((c) => {
                  const lv = geo.level(c.i);
                  const fill = lv === "alert" ? "red" : lv === "warn" ? "amber" : tone(c.k);
                  return v("rect", {
                    key: `${c.i}-${c.k}`,
                    class: "eva-bc-step",
                    "data-level": lv,
                    x: c.x,
                    width: c.w,
                    fill: `url(#${uid}-${fill})`,
                    style: { y: px(c.y), height: px(Math.max(0, c.h)), "--i": c.i },
                  });
                }),
              ),
              geo.impacts.map((i) =>
                v("rect", { key: `hit-${i}`, class: "eva-bc-impact", x: geo.x0(i) - 0.3, width: geo.band + 0.6, y: 0, height: geo.padT + geo.ih * 0.08 }),
              ),
              v(
                "g",
                { key: "caps", class: "eva-bc-caps" },
                geo.caps.map((c) =>
                  c.pills.map((pill, j) =>
                    v("rect", { key: `${c.i}-${j}`, class: "eva-bc-cap", x: pill.x, y: pill.y, width: pill.w, height: pill.h, rx: pill.h / 2, style: { "--j": j } }),
                  ),
                ),
              ),
            ),
          ),

          // the ceiling the spike punches through: it shows with spike set and
          // flashes as the columns hit
          p.spike !== undefined &&
            v("line", { key: "ceiling", class: "eva-bc-ceiling", "data-hit": geo.ceilingHit, x1: geo.padL, x2: geo.padL + geo.iw, y1: geo.padT, y2: geo.padT }),

          // the floor: a mint tick ruler (Original), a hairline (Modern, Mono)
          v(
            "g",
            { key: "axis", class: "eva-bc-axis" },
            v("line", { class: "eva-bc-axis-line", x1: geo.padL, x2: geo.padL + geo.iw, y1: geo.base + 1, y2: geo.base + 1 }),
            v("line", { class: "eva-bc-axis-line2", x1: geo.padL, x2: geo.padL + geo.iw, y1: geo.base + 12, y2: geo.base + 12 }),
            geo.axisTicks.map((t) =>
              v("line", {
                class: "eva-bc-axis-tick",
                "data-major": t.major,
                x1: t.x,
                x2: t.x,
                y1: geo.base + (t.major ? 2 : 5),
                y2: geo.base + (t.major ? 12 : 9),
              }),
            ),
          ),
          rows.map((r, i) =>
            i % geo.every === 0
              ? v("text", { key: `x-${i}`, class: "eva-ac-tick eva-bc-xlabel", x: geo.x0(i) + geo.band / 2, y: geo.H - 8, "text-anchor": "middle" }, formatX(r[p.xKey]))
              : null,
          ),
        ),
        hover !== null &&
          tipView(
            hx,
            geo.W,
            formatX(rows[hover][p.xKey]),
            series.map((s, k) => ({ key: s.key, tone: tone(k), label: s.label, value: formatY(geo.vals[hover][k]) })),
          ),
      ),
      tags.length > 0 &&
        v(
          "ul",
          { key: "tags", class: "eva-chart-tags" },
          tags.map((t) => v("li", { key: `tag-${t}` }, t)),
        ),
      p.legend && legendView(series, BAR_TONES),
      footView(p.footer, p.footerNote),
    ];
  }
}

define("eva-bar-chart", EvaBarChart);
