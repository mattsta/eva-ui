// <eva-line-chart>: a line chart card from the area chart's family.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// One markup, two readings, chosen by the theme's CSS (css/components/charts.css):
// - Original draws the monitor display: an amber ruler of ticks down the left,
//   mint column rules with a field of + marks, an amber floor, the trace drawn
//   in with a glow, and red outlined alarm boxes when a value reaches the limit.
// - Modern and Mono draw a plain line chart card: horizontal grid, y and x
//   labels, 2px lines, the alarm as a small badge.
//
//   <eva-line-chart heading="Link monitor" x-key="t" curve="linear"
//       max="12" ticks="12" limit="10.5"
//       series='[{"key":"link","label":"LINK A","tone":"amber"}]'>
//     <script type="application/json" data-prop="data">[{"t":"T+00","link":0.3}]</script>
//   </eva-line-chart>
//
// Attributes: heading, heading-jp, description, footer, footer-note, x-key,
// curve (natural|linear|step), limit, ticks, max, dots, legend, height.
// JSON props: data, series ([{ key, label, tone? }]), alarm (strings, default
// ["NEAR LIMIT", "DANGER"]), status ([{ label, value, tone? }]).
// Function props: formatX(value) => string, formatY(value) => string.
// Children: <span slot="footer">, <span slot="footer-note">.
// Events: eva-hover { index, datum }.

import { define } from "../core/element.js";
import { LINE_TONES, formatLineValue, lineGeometry, linePath, nearestIndex, toneOf } from "../lib/charts.js";
import { EvaChartElement, curveOf, footView, headView, legendView, statusView, tipView, v } from "./area-chart.js";

export class EvaLineChart extends EvaChartElement {
  static props = {
    ...EvaChartElement.props,
    curve: { type: String, default: "natural" },
    limit: { type: Number, default: null },
    alarm: { type: "json", default: () => ["NEAR LIMIT", "DANGER"] },
    status: { type: "json", default: null },
    ticks: { type: Number, default: 6 },
    max: { type: Number, default: null },
    dots: { type: Boolean },
    height: { type: Number, default: 260 },
  };

  static rootClass = "eva-ac eva-lc";
  static label = "Line chart";

  #pointer = this.pointer((geo, x) => (geo.xs.length ? nearestIndex(geo.xs, x) : null));

  geometry(p) {
    return lineGeometry({
      data: p.rows,
      series: p.series,
      width: p.width,
      height: p.height,
      limit: p.limit,
      ticks: Math.max(1, Math.round(p.ticks)),
      max: p.max !== null && p.max > 0 ? p.max : null,
    });
  }

  view(p, geo) {
    const { rows, series, hover, limit, formatX } = p;
    const formatY = p.formatY || formatLineValue;
    const curve = curveOf(p.curve);
    const tone = (k) => toneOf(series[k], k, LINE_TONES);
    const hx = hover !== null ? geo.xs[hover] : 0;
    const alarm = Array.isArray(p.alarm) ? p.alarm : [];

    return [
      (p.heading || p.status) && headView(p, statusView(p.status)),
      v(
        "div",
        { key: "plot", class: "eva-ac-plot" },
        v(
          "svg",
          {
            key: "svg",
            width: geo.W,
            height: geo.H,
            viewBox: `0 0 ${geo.W} ${geo.H}`,
            "data-bloom": "true",
            role: "img",
            "aria-label": p.label,
            ...this.#pointer,
          },
          // horizontal grid (Modern, Mono)
          geo.yTicks.map((t, i) =>
            v("line", { key: `row-${i}`, class: "eva-ac-grid eva-lc-row", x1: geo.padL, x2: geo.W - 10, y1: geo.y(t), y2: geo.y(t) }),
          ),
          // column rules and + field (Original)
          v(
            "g",
            { key: "cols", class: "eva-lc-cols" },
            geo.cols.map((cx) => v("line", { x1: cx, x2: cx, y1: geo.padT - 6, y2: geo.base })),
          ),
          v(
            "g",
            { key: "cross", class: "eva-lc-cross" },
            geo.crossX.map((cx) =>
              geo.yTicks.slice(1).map((t) => {
                const cy = geo.y(t);
                return v("path", { d: `M${cx - 4},${cy}H${cx + 4}M${cx},${cy - 4}V${cy + 4}` });
              }),
            ),
          ),
          // the ruler: ticks down the left
          v(
            "g",
            { key: "ruler", class: "eva-lc-ruler" },
            v("line", { class: "eva-lc-ruler-spine", x1: geo.padL - 8, x2: geo.padL - 8, y1: geo.padT - 6, y2: geo.base }),
            geo.minor.map((my) => v("line", { class: "eva-lc-ruler-tick", x1: geo.padL - 12, x2: geo.padL - 8, y1: my, y2: my })),
          ),
          geo.yTicks.map((t, i) =>
            v(
              "text",
              { key: `y-${i}`, class: "eva-ac-tick eva-lc-ylabel", x: geo.padL - 14, y: geo.y(t), "text-anchor": "end", "dominant-baseline": "central" },
              formatY(t),
            ),
          ),
          v("line", { key: "floor", class: "eva-lc-floor", x1: geo.padL - 8, x2: geo.W - 10, y1: geo.base, y2: geo.base }),
          rows.map((r, i) =>
            i % geo.every === 0
              ? v(
                  "text",
                  { key: `x-${i}`, class: "eva-ac-tick eva-lc-xlabel", x: geo.xs[i], y: geo.H - 6, "text-anchor": i === 0 ? "start" : "middle" },
                  formatX(r[p.xKey]),
                )
              : null,
          ),

          limit !== null && v("line", { key: "limit", class: "eva-lc-limit", x1: geo.padL, x2: geo.W - 10, y1: geo.y(limit), y2: geo.y(limit) }),

          geo.lines.map((pts, k) =>
            v(
              "g",
              { key: `series-${series[k].key}`, class: "eva-ac-series", "data-tone": tone(k) },
              v("path", { key: "line", class: "eva-lc-line", d: linePath(pts, curve), pathLength: 1, style: { "--k": k } }),
              p.dots && pts.map(([px, py], i) => v("circle", { key: `dot-${i}`, class: "eva-lc-dot", cx: px, cy: py, r: 3 })),
            ),
          ),

          hover !== null &&
            v(
              "g",
              { key: "cursor", class: "eva-ac-cursor" },
              v("line", { x1: hx, x2: hx, y1: geo.padT, y2: geo.base }),
              geo.lines.map((pts, k) => v("circle", { cx: hx, cy: pts[hover][1], r: 3.5, "data-tone": tone(k) })),
            ),
        ),
        v(
          "div",
          { key: "alarm", class: "eva-lc-alarm", "aria-live": "polite" },
          geo.tripped && alarm.map((a) => v("span", { key: `a-${a}` }, a)),
        ),
        hover !== null &&
          tipView(
            hx,
            geo.W,
            formatX(rows[hover][p.xKey]),
            series.map((s, k) => ({ key: s.key, tone: tone(k), label: s.label, value: formatY(geo.vals[hover][k]) })),
          ),
      ),
      p.legend && legendView(series, LINE_TONES),
      footView(p.footer, p.footerNote),
    ];
  }
}

define("eva-line-chart", EvaLineChart);
