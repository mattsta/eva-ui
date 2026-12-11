// <eva-area-chart>: an area chart card (natural, linear and step curves;
// stacked and expanded; axes, legend, tooltip, range toggle), drawn in plain
// SVG so every theme restyles it from CSS. Series colours come from tones,
// never from attributes, so each theme stays in its own palette.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <eva-area-chart heading="Power draw" heading-jp="電力消費" x-key="day"
//       stacked axes legend height="250"
//       series='[{"key":"external","label":"EXTERNAL","tone":"blue"},
//                {"key":"internal","label":"INTERNAL","tone":"amber"}]'
//       ranges='[{"label":"90 D","points":90},{"label":"7 D","points":7}]'>
//     <script type="application/json" data-prop="data">[{"day":"D-02","external":140,"internal":180}]</script>
//   </eva-area-chart>
//
// Attributes: heading, heading-jp, description, footer, footer-note, x-key,
// curve (natural|linear|step), stacked, expanded, axes, legend, height.
// JSON props (attribute, property or <script data-prop>): data, series
// ([{ key, label, tone? }], tones amber|red|blue|mint|grey), ranges
// ([{ label, points }]).
// Function props: formatX(value) => string, formatY(value) => string.
// Property: range (the points of the active range, 0 for all rows).
// Children: <span slot="footer"> and <span slot="footer-note"> for rich footer text.
// Events: eva-hover { index, datum } (index null on leave), eva-range { label, points }.
//
// This file also holds what the three chart cards share: the keyed DOM
// patcher, the card's head, legend, foot and tooltip, and the base element.

import { EvaElement, define } from "../core/element.js";
import { observeSize } from "../core/motion.js";
import {
  AREA_TONES,
  areaGeometry,
  bandPath,
  formatCompact,
  formatLabel,
  lastRows,
  linePath,
  nearestIndex,
  tipOnLeft,
  toneOf,
} from "../lib/charts.js";

/* ------------------------------------------------------------ DOM patcher */

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Describe an element: `v("line", { key: "floor", x1: 0 }, ...children)`.
 * Children are descriptions, strings, numbers, DOM nodes or nested arrays;
 * null, undefined and false are skipped. `key` identifies the element among
 * its siblings (default: its position), `style` is an object, and `on…`
 * function values become event handler properties.
 */
export const v = (tag, attrs, ...children) => ({ tag, attrs: attrs || {}, children });

/**
 * Make `parent`'s children match `children`, reusing the elements already
 * there (matched by key, then tag) so running CSS animations and transitions
 * carry on across updates. Only what changed is written.
 */
export function patch(parent, children) {
  const list = children.flat(Infinity);
  const keys = list.map((c, i) =>
    c === null || c === undefined || c === false ? null : c instanceof Node ? c : c.attrs?.key ?? `#${i}`,
  );
  const wanted = new Set(keys);
  const old = new Map();
  for (const node of parent.childNodes) {
    const key = node.__evaKey ?? node;
    if (wanted.has(key)) old.set(key, node);
  }
  let cursor = parent.firstChild;
  const skipStale = () => {
    while (cursor && old.get(cursor.__evaKey ?? cursor) !== cursor) {
      const next = cursor.nextSibling;
      cursor.remove();
      cursor = next;
    }
  };
  list.forEach((c, i) => {
    const key = keys[i];
    if (key === null) return;
    let node = old.get(key);
    if (c instanceof Node) {
      node = c;
    } else if (typeof c !== "object") {
      if (!node || node.nodeType !== 3) node = document.createTextNode("");
      if (node.data !== String(c)) node.data = String(c);
      node.__evaKey = key;
    } else {
      if (!node || node.localName !== c.tag) {
        const svg = c.tag === "svg" || (parent.namespaceURI === SVG_NS && parent.localName !== "foreignObject");
        node = svg ? document.createElementNS(SVG_NS, c.tag) : document.createElement(c.tag);
      }
      node.__evaKey = key;
      update(node, c);
    }
    old.set(key, node);
    skipStale();
    if (node === cursor) cursor = cursor.nextSibling;
    else parent.insertBefore(node, cursor);
  });
  while (cursor) {
    const next = cursor.nextSibling;
    cursor.remove();
    cursor = next;
  }
}

function update(node, { attrs, children }) {
  const prev = node.__evaAttrs || {};
  const next = {};
  for (const [k, raw] of Object.entries(attrs)) {
    if (k === "key" || raw === null || raw === undefined || raw === false) continue;
    if (k === "style") {
      const before = prev.style || {};
      const style = {};
      for (const [p, val] of Object.entries(raw)) {
        if (val === null || val === undefined || val === false) continue;
        style[p] = String(val);
        if (before[p] !== style[p]) node.style.setProperty(p, style[p]);
      }
      for (const p of Object.keys(before)) if (!(p in style)) node.style.removeProperty(p);
      next.style = style;
    } else if (typeof raw === "function") {
      if (prev[k] !== raw) node[k] = raw;
      next[k] = raw;
    } else {
      const val = raw === true ? "" : String(raw);
      if (prev[k] !== val) node.setAttribute(k, val);
      next[k] = val;
    }
  }
  for (const k of Object.keys(prev)) {
    if (k in next) continue;
    if (k === "style") node.removeAttribute("style");
    else if (typeof prev[k] === "function") node[k] = null;
    else node.removeAttribute(k);
  }
  node.__evaAttrs = next;
  patch(node, children);
}

/* ------------------------------------------------------- shared card parts */

/** Status lines for the header: `[{ label, value, tone? }]`. */
export const statusView = (status) =>
  status && status.length > 0
    ? v(
        "ul",
        { key: "status", class: "eva-chart-status", "aria-label": "Status" },
        status.map((s, i) =>
          v("li", { key: `s-${s.label}`, "data-tone": s.tone ?? "amber", style: { "--i": i } }, v("span", null, s.label), v("b", null, s.value)),
        ),
      )
    : null;

/** The range toggle: one pressed button per `{ label, points }`. */
export const rangesView = (ranges, range, onPick) =>
  ranges
    ? v(
        "div",
        { key: "ranges", class: "eva-ac-ranges", role: "group", "aria-label": "Range" },
        ranges.map((r) =>
          v(
            "button",
            { key: `r-${r.label}`, type: "button", class: "eva-ac-range", "aria-pressed": String(range === r.points), onclick: () => onPick(r) },
            r.label,
          ),
        ),
      )
    : null;

/** The card header: titles on the left, then whatever `extras` holds. */
export const headView = ({ heading, headingJp, description }, ...extras) =>
  v(
    "div",
    { key: "head", class: "eva-ac-head" },
    v(
      "div",
      { key: "titles", class: "eva-ac-titles" },
      heading && v("div", { key: "title", class: "eva-ac-title" }, heading, headingJp && v("span", { class: "eva-ac-jp" }, headingJp)),
      description && v("div", { key: "desc", class: "eva-ac-desc" }, description),
    ),
    extras,
  );

/** Series swatches under the plot. */
export const legendView = (series, tones) =>
  v(
    "div",
    { key: "legend", class: "eva-ac-legend" },
    series.map((s, k) => v("span", { key: `l-${s.key}`, "data-tone": toneOf(s, k, tones) }, v("i"), s.label)),
  );

/** The footer: a main line and a quieter note; each a string or a DOM node. */
export const footView = (footer, footerNote) =>
  footer || footerNote
    ? v(
        "div",
        { key: "foot", class: "eva-ac-foot" },
        footer && v("div", { key: "main", class: "eva-ac-foot-main" }, footer),
        footerNote && v("div", { key: "note", class: "eva-ac-foot-note" }, footerNote),
      )
    : null;

/** The tooltip beside the cursor at plot x `hx`; `rows` is `[{ key, tone, label, value }]`. */
export const tipView = (hx, width, label, rows) =>
  v(
    "div",
    { key: "tip", class: "eva-ac-tip", style: tipOnLeft(hx, width) ? { right: `${width - hx + 12}px` } : { left: `${hx + 12}px` } },
    v("div", { class: "eva-ac-tip-x" }, label),
    rows.map((r) => v("div", { key: `t-${r.key}`, class: "eva-ac-tip-row", "data-tone": r.tone }, v("i"), v("span", null, r.label), v("b", null, r.value))),
  );

const list = (x) => (Array.isArray(x) ? x : []);
const filled = (x) => (Array.isArray(x) && x.length > 0 ? x : null);

/* ------------------------------------------------------------ base element */

/**
 * What the chart cards share: the card text, the measured plot width, the
 * hovered index, the active range and the footer slots. A subclass sets
 * `rootClass` and `label`, and implements `geometry(p)` and `view(p, geo)`.
 */
export class EvaChartElement extends EvaElement {
  static props = {
    data: { type: "json", default: () => [] },
    xKey: { type: String, default: "" },
    series: { type: "json", default: () => [] },
    heading: { type: String, default: "" },
    headingJp: { type: String, default: "" },
    description: { type: String, default: "" },
    footer: { type: String, default: "" },
    footerNote: { type: String, default: "" },
    legend: { type: Boolean },
    formatX: { type: Function },
    formatY: { type: Function },
  };

  /** Classes for the host, and the svg's label when there is no heading. */
  static rootClass = "eva-ac";
  static label = "Chart";

  #width = 560;
  #hover = null;
  #range;
  #props = null;
  #geo = null;
  #stopSize = null;
  #slots = {};

  mount() {
    this.classList.add(...this.constructor.rootClass.split(" "));
    if (!this.#props) {
      // first connect: keep the footer slots, drop everything else the author left
      for (const name of ["footer", "footer-note"]) {
        this.#slots[name] = this.querySelector(`:scope > [slot="${name}"]`);
      }
      this.replaceChildren();
    }
    this.cleanup(() => {
      this.#stopSize?.();
      this.#stopSize = null;
    });
  }

  /** The points of the active range; 0 shows every row. */
  get range() {
    return this.#range ?? 0;
  }
  set range(points) {
    const next = Number(points) || 0;
    if (next === this.range) return;
    this.#range = next;
    this.#hover = null;
    this.invalidate();
  }

  /** The hovered row index, or null. */
  get hoverIndex() {
    return this.#hover;
  }

  /** The measured plot width, px. */
  get plotWidth() {
    return this.#width;
  }

  render() {
    const p = {};
    for (const name of Object.keys(this.constructor.props)) p[name] = this[name];
    p.data = list(p.data);
    p.series = list(p.series);
    p.ranges = filled(p.ranges);
    p.status = filled(p.status);
    if (typeof p.formatX !== "function") p.formatX = formatLabel;
    if (typeof p.formatY !== "function") p.formatY = null;
    p.footer = this.#slots.footer || p.footer;
    p.footerNote = this.#slots["footer-note"] || p.footerNote;
    if (this.#range === undefined) this.#range = p.ranges ? Number(p.ranges[0].points) || 0 : 0;
    this.#props = p;
    this.invalidate();
  }

  /** Recompute the geometry and redraw. */
  invalidate() {
    this.#geo = null;
    this.draw();
  }

  /** Redraw with the current geometry (enough when only the hover changed). */
  draw() {
    const p = this.#props;
    if (!p || !this.isConnected) return;
    p.rows = lastRows(p.data, this.range);
    p.range = this.range;
    p.width = this.#width;
    this.#geo ??= this.geometry(p);
    if (this.#hover !== null && this.#hover >= p.rows.length) this.#hover = null;
    p.hover = this.#hover;
    p.label = p.heading || this.constructor.label;
    patch(this, this.view(p, this.#geo));
    if (!this.#stopSize) {
      const plot = this.querySelector(":scope > .eva-ac-plot");
      if (plot) {
        this.#stopSize = observeSize(plot, ({ width }) => {
          const w = Math.max(240, Math.round(width));
          if (w === this.#width) return;
          this.#width = w;
          this.invalidate();
        });
      }
    }
  }

  /** Hover row `index` (null clears it). */
  setHover(index) {
    if (index === this.#hover) return;
    this.#hover = index;
    this.draw();
    const rows = this.#props?.rows;
    this.emit("hover", { index, datum: index === null || !rows ? null : rows[index] });
  }

  /** Pointer handlers for the svg; `pick(geo, x)` maps a plot x to a row index or null. */
  pointer(pick) {
    return {
      onpointermove: (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        if (this.#geo) this.setHover(pick(this.#geo, e.clientX - r.left));
      },
      onpointerleave: () => this.setHover(null),
    };
  }

  /** The range toggle for the header, or null without ranges. */
  rangeToggle(p) {
    return rangesView(p.ranges, p.range, (r) => {
      this.range = r.points;
      this.emit("range", { label: r.label, points: this.range });
    });
  }

  geometry(_p) {
    return null;
  }
  view(_p, _geo) {
    return [];
  }
}

/* -------------------------------------------------------------- area chart */

const CURVES = ["natural", "linear", "step"];
/** A known curve name, else "natural". */
export const curveOf = (name) => (CURVES.includes(name) ? name : "natural");

export class EvaAreaChart extends EvaChartElement {
  static props = {
    ...EvaChartElement.props,
    curve: { type: String, default: "natural" },
    stacked: { type: Boolean },
    expanded: { type: Boolean },
    axes: { type: Boolean },
    height: { type: Number, default: 220 },
    ranges: { type: "json", default: null },
  };

  static rootClass = "eva-ac";
  static label = "Area chart";

  #pointer = this.pointer((geo, x) => (geo.xs.length ? nearestIndex(geo.xs, x) : null));

  geometry(p) {
    return areaGeometry({
      rows: p.rows,
      series: p.series,
      width: p.width,
      height: p.height,
      axes: p.axes,
      stacked: p.stacked,
      expanded: p.expanded,
    });
  }

  view(p, geo) {
    const { rows, series, hover, expanded, formatX } = p;
    const formatY = p.formatY || formatCompact;
    const curve = curveOf(p.curve);
    const tone = (k) => toneOf(series[k], k, AREA_TONES);
    const hx = hover !== null ? geo.xs[hover] : 0;

    return [
      (p.heading || p.ranges) && headView(p, this.rangeToggle(p)),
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
          geo.ticks.map((t, i) => v("line", { key: `grid-${i}`, class: "eva-ac-grid", x1: geo.padL, x2: geo.W - 8, y1: geo.y(t), y2: geo.y(t) })),
          p.axes &&
            geo.ticks.map((t, i) =>
              v(
                "text",
                { key: `y-${i}`, class: "eva-ac-tick", x: geo.padL - 8, y: geo.y(t), "text-anchor": "end", "dominant-baseline": "central" },
                expanded ? `${Math.round(t * 100)}%` : formatY(t),
              ),
            ),
          rows.map((r, i) =>
            i % geo.every === 0
              ? v("text", { key: `x-${i}`, class: "eva-ac-tick", x: geo.xs[i], y: geo.H - 8, "text-anchor": i === 0 ? "start" : "middle" }, formatX(r[p.xKey]))
              : null,
          ),
          geo.bands.map((b, k) =>
            v(
              "g",
              { key: `series-${series[k].key}`, class: "eva-ac-series", "data-tone": tone(k) },
              v("path", { class: "eva-ac-area", d: bandPath(b.top, b.base, curve) }),
              v("path", { class: "eva-ac-line", d: linePath(b.top, curve) }),
            ),
          ),
          hover !== null &&
            v(
              "g",
              { key: "cursor", class: "eva-ac-cursor" },
              v("line", { x1: hx, x2: hx, y1: geo.padT, y2: geo.padT + geo.ih }),
              geo.bands.map((b, k) => v("circle", { cx: hx, cy: b.top[hover][1], r: 3.5, "data-tone": tone(k) })),
            ),
        ),
        hover !== null &&
          tipView(
            hx,
            geo.W,
            formatX(rows[hover][p.xKey]),
            series.map((s, k) => ({
              key: s.key,
              tone: tone(k),
              label: s.label,
              value: expanded ? `${Math.round((geo.vals[hover][k] / (geo.tot[hover] || 1)) * 100)}%` : formatY(geo.vals[hover][k]),
            })),
          ),
      ),
      p.legend && legendView(series, AREA_TONES),
      footView(p.footer, p.footerNote),
    ];
  }
}

define("eva-area-chart", EvaAreaChart);
