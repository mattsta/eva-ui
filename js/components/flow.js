// <eva-flow>: the program-logic screen. Register stacks and listing boxes
// joined by straight lines, in a frame that pans and zooms; cells fall to a
// stepped red intrusion driven by EvaFlowIntrusion.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// Opt-in: not part of eva.css / eva.js. Load css/components/flow.css and this
// module yourself.
//
//   <eva-flow height="360" fit-view-options='{"padding":"5%"}'>
//     <script type="application/json" data-prop="graph">{ "nodes": [...], "links": [...] }</script>
//   </eva-flow>
//
//   const flow = document.querySelector("eva-flow");
//   flow.graph = EVA_FLOW_SAMPLE;
//   const intrusion = new EvaFlowIntrusion(flow, { origin: "kr", protect: ["main"] });
//   intrusion.start();
//
// The graph is display-only: nodes stay where the graph puts them and links
// cannot be edited. Drag pans, Ctrl/Cmd + wheel or a pinch zooms, a plain
// wheel scrolls the page.
//
// Attributes / properties
//   graph              { nodes, links } (JSON attribute, property or <script data-prop="graph">)
//   breached           controlled list of fallen cell / port ids (JSON or property)
//   default-breached   initial list when `breached` is not set
//   interactive        pan, zoom, select; "false" renders a still picture. Default true
//   toggleable         with interactive: a click (or Enter / Space) on a cell flips it
//   controls           show the zoom / fit buttons. Default: same as interactive
//   edge-breach        when a line turns red: "both" (default), "either" or "source"
//   height             frame height: a number of px or any CSS length. Default 560
//   fit-view           frame the graph when it is first drawn. Default true
//   fit-view-options   { padding, nodes: [{ id }], minZoom, maxZoom }
//   phone-fit          on screens 600 px wide or less, frame the leftmost stack. Default true
//   default-viewport   { x, y, zoom } used when fit-view is "false"
//   min-zoom, max-zoom zoom limits. Default 0.2 and 4
//   prevent-scrolling  a plain wheel zooms instead of scrolling the page
//   onBreachedChange   (property) function(ids); setting it also makes cells toggleable
//
// Methods
//   fit(options?)  zoomIn(options?)  zoomOut(options?)  zoomTo(zoom, options?)
//   getViewport()  setViewport(viewport, options?)  getZoom()
//   setCenter(x, y, { zoom, duration }?)
//   screenToFlowPosition({ x, y })  flowToScreenPosition({ x, y })
//   getNodesBounds(ids?)  select({ nodes, edges })  toggleCell(id)
//   properties: breachedIds, selection
//   `options.duration` (ms) animates the move.
//
// Events (all bubble)
//   eva-init             { viewport }  the graph has been measured and framed
//   eva-move             { viewport }  the viewport changed
//   eva-select           { nodes, edges }  selected ids changed
//   eva-breached-change  { ids, id }  a cell was flipped by the user
//   eva-node-click       { id, node }
//   eva-edge-click       { id, link }
//   eva-pane-click       {}

import { EvaElement, define } from "../core/element.js";
import { h, s, nextId, setAttrs } from "../core/dom.js";
import { prefersReducedMotion, observeSize } from "../core/motion.js";
import { onThemeChange } from "../core/theme.js";
import {
  EVA_FLOW_LISTING_LINE,
  EVA_FLOW_LISTING_ROLL,
  EVA_FLOW_ZOOM_STEP,
  evaFlowAnchorPoint,
  evaFlowAnyHot,
  evaFlowBounds,
  evaFlowBreachedAt,
  evaFlowCellBreached,
  evaFlowCenterOn,
  evaFlowClampZoom,
  evaFlowEdgeBreached,
  evaFlowEdgePaths,
  evaFlowFitOptions,
  evaFlowFitViewport,
  evaFlowLinkTravel,
  evaFlowListing,
  evaFlowListingBreached,
  evaFlowNextStep,
  evaFlowPacketDir,
  evaFlowPan,
  evaFlowResolveLinks,
  evaFlowStackHot,
  evaFlowStackMetrics,
  evaFlowToFrame,
  evaFlowToGraph,
  evaFlowToggle,
  evaFlowViewportChanged,
  evaFlowWheelFactor,
  evaFlowZoomAbout,
  planEvaFlowIntrusion,
} from "../lib/flow.js";

export {
  EVA_FLOW_SAMPLE,
  EVA_FLOW_SAMPLE_FIT,
  evaFlowLinkTravel,
  evaFlowRng,
  planEvaFlowIntrusion,
} from "../lib/flow.js";

const NARROW_QUERY = "(max-width: 600px)";
const DRAG_THRESHOLD = 3; // px a pointer travels before a press becomes a pan
const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");

const px = (n) => `${n}px`;
const setIfChanged = (el, name, value) => {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
};

const ICONS = {
  zoomIn: ["0 0 32 32", "M32 18.133H18.133V32h-4.266V18.133H0v-4.266h13.867V0h4.266v13.867H32z"],
  zoomOut: ["0 0 32 5", "M0 0h32v4.2H0z"],
  fit: [
    "0 0 32 30",
    "M3.692 4.63c0-.53.4-.938.939-.938h5.215V0H4.708C2.13 0 0 2.054 0 4.63v5.216h3.692V4.631zM27.354 0h-5.2v3.692h5.17c.53 0 .984.4.984.939v5.215H32V4.631A4.624 4.624 0 0027.354 0zm.954 24.83c0 .532-.4.94-.939.94h-5.215v3.768h5.215c2.577 0 4.631-2.13 4.631-4.707v-5.139h-3.692v5.139zm-23.677.94c-.531 0-.939-.4-.939-.94v-5.138H0v5.139c0 2.577 2.13 4.707 4.708 4.707h5.138V25.77H4.631z",
  ],
};

function controlButton(kind, label, onClick) {
  const [viewBox, d] = ICONS[kind];
  return h(
    "button",
    { type: "button", class: `eva-flow-control eva-flow-control-${kind.toLowerCase()}`, title: label, "aria-label": label, onclick: onClick },
    s("svg", { viewBox, "aria-hidden": "true" }, s("path", { d })),
  );
}

export class EvaFlow extends EvaElement {
  static props = {
    graph: { type: "json", default: null },
    breached: { type: "json", default: null },
    defaultBreached: { type: "json", default: null },
    interactive: { type: Boolean, default: true },
    toggleable: { type: Boolean },
    controls: { type: Boolean, default: null },
    edgeBreach: { type: String, default: "both" },
    height: { type: String, default: "560" },
    fitView: { type: Boolean, default: true },
    fitViewOptions: { type: "json", default: null },
    phoneFit: { type: Boolean, default: true },
    defaultViewport: { type: "json", default: null },
    minZoom: { type: Number, default: 0.2 },
    maxZoom: { type: Number, default: 4 },
    preventScrolling: { type: Boolean },
    onBreachedChange: { type: Function },
  };

  #vp = { x: 0, y: 0, zoom: 1 };
  #inner = null; // breached ids when uncontrolled
  #nodes = new Map(); // node id -> { spec, el, root, rect }
  #anchors = new Map(); // cell or port id -> { node, l: anchor, r: anchor }
  #cells = []; // stack cells: { cell, row, el }
  #cellIds = new WeakMap(); // cell element -> cell id
  #ports = []; // listing ports: { id, el }
  #links = []; // resolved links with their SVG elements
  #selected = { nodes: new Set(), edges: new Set() };
  #needsFit = false;
  #userMoved = false;
  #inited = false;
  #pointers = new Map();
  #drag = null;
  #pinch = null;
  #suppressClick = false;
  #tween = 0;
  #measureQueued = 0;
  #narrow = null;
  #resize = null;

  mount() {
    this.classList.add("eva-flow");
    if (!this.hasAttribute("role")) this.setAttribute("role", "application");
    if (this.#inner === null) this.#inner = [...(this.defaultBreached ?? [])];

    this.$pane?.remove();
    this.$controls?.remove();
    this.$desc?.remove();

    this.$edges = s("svg", { class: "eva-flow-edges" });
    this.$nodes = h("div", { class: "eva-flow-nodes" });
    this.$viewport = h("div", { class: "eva-flow-viewport" }, this.$edges, this.$nodes);
    this.$pane = h("div", { class: "eva-flow-pane" }, this.$viewport);
    this.$zoomIn = controlButton("zoomIn", "Zoom In", () => this.zoomIn());
    this.$zoomOut = controlButton("zoomOut", "Zoom Out", () => this.zoomOut());
    this.$fit = controlButton("fit", "Fit View", () => this.fit());
    this.$controls = h("div", { class: "eva-flow-controls", "aria-label": "Control Panel" }, this.$zoomIn, this.$zoomOut, this.$fit);
    this.$desc = h("div", { id: nextId("eva-flow-desc"), hidden: true }, "Press enter or space to select a node. Press escape to cancel.");
    this.prepend(this.$pane, this.$controls, this.$desc);

    this.#nodes.clear();
    this.#pointers.clear();
    this.#drag = null;
    this.#pinch = null;
    this.#applyViewport();

    this.listen(this.$pane, "pointerdown", (e) => this.#onPointerDown(e));
    this.listen(window, "pointermove", (e) => this.#onPointerMove(e));
    this.listen(window, "pointerup", (e) => this.#onPointerUp(e));
    this.listen(window, "pointercancel", (e) => this.#onPointerUp(e));
    this.listen(this, "click", (e) => this.#onClickCapture(e), true);
    this.listen(this.$pane, "click", (e) => this.#onClick(e));
    this.listen(this.$pane, "dblclick", (e) => this.#onDoubleClick(e));
    this.listen(this, "wheel", (e) => this.#onWheel(e), { passive: false });
    this.listen(this.$nodes, "keydown", (e) => this.#onKeyDown(e));
    this.listen(this.$nodes, "focusin", (e) => this.#onFocusIn(e));

    // node sizes change with fonts and themes; anchors have to be read again
    this.#resize = new ResizeObserver(() => this.#queueMeasure());
    this.cleanup(() => this.#resize.disconnect());
    this.cleanup(observeSize(this, () => this.#queueMeasure()));
    this.cleanup(onThemeChange(this, () => this.#queueMeasure()));
    this.cleanup(() => {
      cancelAnimationFrame(this.#measureQueued);
      cancelAnimationFrame(this.#tween);
      this.#measureQueued = 0;
      this.#tween = 0;
    });
    let alive = true;
    this.cleanup(() => (alive = false));
    document.fonts?.ready.then(() => {
      if (!alive) return;
      if (this.fitView && !this.#userMoved) this.#needsFit = true;
      this.#measure();
    });

    // the first view on a phone frames one stack; crossing the breakpoint frames again
    this.#narrow = typeof matchMedia === "function" ? matchMedia(NARROW_QUERY) : null;
    if (this.#narrow) {
      this.listen(this.#narrow, "change", () => {
        if (!this.fitView) return;
        this.#needsFit = true;
        this.#measure();
      });
    }
  }

  render(changed) {
    const { interactive } = this;
    const height = this.height;
    this.style.height = /^\s*-?[\d.]+\s*$/.test(height) ? px(Number(height)) : height;
    setAttrs(this, { "data-interactive": interactive });
    this.$controls.hidden = !(this.controls ?? interactive);

    const rebuilt = changed.has("graph") || !this.#nodes.size;
    if (rebuilt) this.#build();
    if (rebuilt || changed.has("fitViewOptions") || changed.has("phoneFit") || changed.has("fitView")) {
      this.#userMoved = false;
      if (this.fitView) this.#needsFit = true;
      else if (rebuilt && this.defaultViewport) this.#setViewport({ x: 0, y: 0, zoom: 1, ...this.defaultViewport });
    }
    if (changed.has("minZoom") || changed.has("maxZoom")) {
      this.#setViewport(evaFlowZoomAbout(this.#vp, this.#frameCentre(), this.#vp.zoom, this.minZoom, this.maxZoom));
    }
    if (rebuilt || this.#needsFit) this.#measure();
    this.#paintBreach();
    this.#paintToggles();
    this.#paintControls();
  }

  // ---- public API ---------------------------------------------------------

  /** The breached ids in effect: the `breached` prop, or the element's own list. */
  get breachedIds() {
    return [...(this.breached ?? this.#inner ?? [])];
  }

  /** Selected node and link ids. */
  get selection() {
    return { nodes: [...this.#selected.nodes], edges: [...this.#selected.edges] };
  }

  /** Replace the selection. */
  select({ nodes = [], edges = [] } = {}) {
    this.#setSelection(new Set(nodes), new Set(edges));
  }

  /** Flip a cell: updates the element's own list when uncontrolled and reports the new list. */
  toggleCell(id) {
    const next = evaFlowToggle(this.breachedIds, id);
    if (this.breached === null || this.breached === undefined) {
      this.#inner = next;
      this.requestUpdate();
    }
    this.onBreachedChange?.(next);
    this.emit("breached-change", { ids: next, id });
  }

  getViewport() {
    return { ...this.#vp };
  }

  getZoom() {
    return this.#vp.zoom;
  }

  /** Move to a viewport { x, y, zoom }. `options.duration` animates. */
  setViewport(viewport, options = {}) {
    const next = { ...this.#vp, ...viewport };
    next.zoom = evaFlowClampZoom(next.zoom, this.minZoom, this.maxZoom);
    this.#moveTo(next, options.duration);
  }

  zoomTo(zoom, options = {}) {
    this.#moveTo(evaFlowZoomAbout(this.#vp, this.#frameCentre(), zoom, this.minZoom, this.maxZoom), options.duration);
  }

  zoomIn(options) {
    this.zoomTo(this.#vp.zoom * EVA_FLOW_ZOOM_STEP, options);
  }

  zoomOut(options) {
    this.zoomTo(this.#vp.zoom / EVA_FLOW_ZOOM_STEP, options);
  }

  /** Put graph point (x, y) at the middle of the frame. */
  setCenter(x, y, options = {}) {
    const { width, height } = this.#frame();
    const zoom = evaFlowClampZoom(options.zoom ?? this.#vp.zoom, this.minZoom, this.maxZoom);
    this.#moveTo(evaFlowCenterOn(x, y, zoom, width, height), options.duration);
  }

  /**
   * Frame the graph. Without options this uses fit-view-options (and the
   * phone framing); pass { nodes: [{ id }], padding, minZoom, maxZoom, duration }.
   * Returns false when there is nothing measured to fit.
   */
  fit(options) {
    const opts = options ?? evaFlowFitOptions(this.graph, this.fitViewOptions, !!this.#narrow?.matches, this.phoneFit);
    const viewport = this.#fitViewport(opts);
    if (!viewport) return false;
    this.#moveTo(viewport, opts.duration);
    return true;
  }

  /** The box around the given nodes (all of them by default), in graph coordinates. */
  getNodesBounds(ids) {
    const pool = ids ? new Set(ids) : null;
    const rects = [];
    for (const [id, n] of this.#nodes) if (n.rect && (!pool || pool.has(id))) rects.push(n.rect);
    return evaFlowBounds(rects);
  }

  /** Client (screen) coordinates to graph coordinates. */
  screenToFlowPosition(point) {
    const r = this.$pane.getBoundingClientRect();
    return evaFlowToGraph(this.#vp, { x: point.x - r.left, y: point.y - r.top });
  }

  /** Graph coordinates to client (screen) coordinates. */
  flowToScreenPosition(point) {
    const r = this.$pane.getBoundingClientRect();
    const p = evaFlowToFrame(this.#vp, point);
    return { x: p.x + r.left, y: p.y + r.top };
  }

  // ---- building -------------------------------------------------------------

  #build() {
    const graph = this.graph ?? { nodes: [], links: [] };
    for (const n of this.#nodes.values()) this.#resize.unobserve(n.el);
    this.#nodes.clear();
    this.#anchors.clear();
    this.#cells = [];
    this.#ports = [];
    this.#selected = { nodes: new Set(), edges: new Set() };

    const nodeEls = [];
    for (const spec of graph.nodes ?? []) {
      const root = spec.type === "stack" ? this.#buildStack(spec) : this.#buildListing(spec);
      const el = h(
        "div",
        {
          class: `eva-flow-node eva-flow-node-${spec.type === "stack" ? "stack" : "listing"}`,
          "data-id": spec.id,
          tabindex: "0",
          role: "group",
          "aria-roledescription": "node",
          "aria-label": spec.name ?? spec.title ?? spec.banner?.text ?? spec.id,
          "aria-describedby": this.$desc.id,
          style: { transform: `translate(${spec.position.x}px, ${spec.position.y}px)` },
        },
        root,
      );
      this.#nodes.set(spec.id, { spec, el, root, rect: null });
      this.#resize.observe(el);
      nodeEls.push(el);
    }
    this.$nodes.replaceChildren(...nodeEls);

    this.#links = evaFlowResolveLinks(graph).map((link) => {
      const edge = s("path", { class: "eva-flow-edge", "data-state": "ok", "data-weight": link.weight, fill: "none" });
      const hit = s("path", { class: "eva-flow-edge-hit", fill: "none", "stroke-opacity": "0", "stroke-width": "12" });
      const twin = link.double ? s("path", { class: "eva-flow-edge", "data-state": "ok", "data-weight": link.weight, fill: "none" }) : null;
      const g = s(
        "g",
        { class: "eva-flow-link", "data-id": link.id, role: "img", "aria-roledescription": "edge", "aria-label": `Edge from ${link.source} to ${link.target}` },
        edge,
        hit,
        twin,
      );
      return { ...link, g, edge, hit, twin, packet: null, dir: null, centre: "" };
    });
    this.$edges.replaceChildren(...this.#links.map((l) => l.g));
  }

  #buildStack(spec) {
    const m = evaFlowStackMetrics(spec);
    const name = spec.name ? h("div", { class: "eva-flow-name" }, spec.name) : null;
    const top = spec.namePosition === "top";
    const rows = spec.cells.map((cell, index) => {
      const el = h("span", { class: "eva-flow-cell", "data-bloom": "true" });
      const label = cell.label ? h("span", { class: "eva-flow-label" }, cell.label) : h("span", { class: "eva-flow-label-anchor" });
      const row = h(
        "div",
        { class: "eva-flow-row", "data-state": "ok", "data-index": index },
        h("span", { class: "eva-flow-row-gutter", "aria-hidden": "true" }),
        el,
        label,
      );
      this.#cells.push({ cell, row, el });
      this.#cellIds.set(el, cell.id);
      this.#anchors.set(cell.id, {
        node: spec.id,
        l: { el: row, kind: "row", metrics: m },
        r: { el: label, kind: "label" },
      });
      return row;
    });
    return h(
      "div",
      {
        class: "eva-flow-stack",
        "data-size": m.size,
        "data-hot": "none",
        style: {
          "--eva-flow-pitch": px(m.pitch),
          "--eva-flow-gap": px(m.gap),
          "--eva-flow-gutter": px(m.gutter),
          "--eva-flow-cellw": px(m.cell),
        },
      },
      top && name,
      h(
        "div",
        { class: "eva-flow-body" },
        h(
          "div",
          { class: "eva-flow-gutter", "aria-hidden": "true" },
          (spec.tags ?? []).map((t) => h("span", { class: "eva-flow-tag", style: { top: px(t.at * m.pitch) } }, t.label)),
        ),
        h("div", { class: "eva-flow-column", "aria-hidden": "true" }),
        h("div", { class: "eva-flow-rows" }, rows),
      ),
      !top && name,
      spec.banner &&
        h(
          "div",
          { class: "eva-flow-banner" },
          h("div", { class: "eva-flow-banner-word" }, Array.from(spec.banner.text).map((ch) => h("span", null, ch))),
          spec.banner.sub?.length ? h("div", { class: "eva-flow-banner-sub" }, spec.banner.sub.map((t) => h("span", null, t))) : null,
        ),
    );
  }

  #buildListing(spec) {
    const count = spec.lines ?? 64;
    const side = spec.sideWidth ?? 96;
    // extra lines below the fold: the listing scrolls them in as it falls
    const lines = evaFlowListing(spec.seed ?? 11, count + EVA_FLOW_LISTING_ROLL);
    const ports = (spec.ports ?? []).map((p) => {
      const el = h("span", { class: "eva-flow-port", "data-state": "ok", style: { top: px(p.at * EVA_FLOW_LISTING_LINE) } });
      this.#ports.push({ id: p.id, el });
      this.#anchors.set(p.id, {
        node: spec.id,
        l: { el, kind: "port", metrics: { side: "l" } },
        r: { el, kind: "port", metrics: { side: "r" } },
      });
      return el;
    });
    return h(
      "div",
      {
        class: "eva-flow-listing",
        "data-state": "ok",
        style: { "--eva-flow-line": px(EVA_FLOW_LISTING_LINE), "--eva-flow-side": px(side) },
      },
      spec.title ? h("div", { class: "eva-flow-listing-title" }, spec.title) : null,
      h(
        "div",
        { class: "eva-flow-listing-main" },
        side > 0 &&
          h(
            "div",
            { class: "eva-flow-listing-side", style: { width: px(side), height: px(count * EVA_FLOW_LISTING_LINE) } },
            (spec.sections ?? []).map((sec) =>
              h(
                "div",
                { class: "eva-flow-section", style: { top: px(sec.at * EVA_FLOW_LISTING_LINE) } },
                h("span", { class: "eva-flow-section-label" }, sec.label),
                (sec.rows ?? []).map((r) => h("span", { class: "eva-flow-section-row" }, r)),
              ),
            ),
          ),
        h(
          "div",
          { class: "eva-flow-listing-box", style: { width: px(spec.width ?? 220) } },
          h(
            "div",
            { class: "eva-flow-lines", style: { height: px(count * EVA_FLOW_LISTING_LINE), "--eva-flow-count": count } },
            h(
              "div",
              { class: "eva-flow-lines-roll" },
              lines.map((l, i) => h("div", { class: "eva-flow-line", style: { "--l": Math.min(i, count) } }, l || " ")),
            ),
          ),
          ports,
        ),
      ),
    );
  }

  // ---- measuring: node boxes and where each link meets its cells ------------

  #queueMeasure() {
    if (this.#measureQueued) return;
    this.#measureQueued = requestAnimationFrame(() => {
      this.#measureQueued = 0;
      if (this.isConnected) this.#measure();
    });
  }

  #measure() {
    if (!this.#nodes.size) return;
    let measured = true;
    // screen pixels per graph pixel: the zoom, times whatever else scales the
    // frame on the page (an ancestor's transform); rounding noise counts as 1
    const paneBox = this.$pane.getBoundingClientRect();
    const outer = this.$pane.clientWidth ? paneBox.width / this.$pane.clientWidth : 1;
    const scale = this.#vp.zoom * (Math.abs(outer - 1) < 0.01 ? 1 : outer);
    for (const n of this.#nodes.values()) {
      const width = n.el.offsetWidth;
      const height = n.el.offsetHeight;
      if (!width || !height) {
        measured = false;
        n.rect = null;
        continue;
      }
      n.rect = { x: n.spec.position.x, y: n.spec.position.y, width, height };
      n.box = n.el.getBoundingClientRect();
      n.scale = scale;
    }
    if (!measured) return; // not laid out (display: none); the observers call again

    for (const link of this.#links) {
      const a = this.#anchorPoint(link.cells[0], link.sourceSide);
      const b = this.#anchorPoint(link.cells[1], link.targetSide);
      if (!a || !b) {
        link.g.setAttribute("hidden", "");
        link.g.style.display = "none";
        continue;
      }
      link.g.removeAttribute("hidden");
      link.g.style.display = "";
      const paths = evaFlowEdgePaths(a.x, a.y, b.x, b.y, link.double);
      link.centre = paths.centre;
      link.edge.setAttribute("d", paths.lines[0]);
      link.hit.setAttribute("d", paths.lines[0]);
      link.twin?.setAttribute("d", paths.lines[1]);
      link.packet?.setAttribute("d", paths.centre);
    }

    const { width, height } = this.#frame();
    if (!width || !height) return;
    if (this.#needsFit) {
      this.#needsFit = false;
      const opts = evaFlowFitOptions(this.graph, this.fitViewOptions, !!this.#narrow?.matches, this.phoneFit);
      const viewport = this.#fitViewport(opts);
      if (viewport) this.#setViewport(viewport);
    }
    if (!this.#inited) {
      this.#inited = true;
      this.emit("init", { viewport: this.getViewport() });
    }
  }

  #anchorPoint(id, side) {
    const entry = this.#anchors.get(id);
    const node = entry && this.#nodes.get(entry.node);
    if (!node?.rect) return null;
    const anchor = entry[side];
    const r = anchor.el.getBoundingClientRect();
    const k = node.scale;
    // screen coordinates carry float noise; layout is exact to 1/64 px
    const tidy = (v) => Math.round(v * 1e4) / 1e4;
    const rect = {
      x: tidy((r.left - node.box.left) / k) + node.rect.x,
      y: tidy((r.top - node.box.top) / k) + node.rect.y,
      width: tidy(r.width / k),
      height: tidy(r.height / k),
    };
    return evaFlowAnchorPoint(anchor.kind, rect, anchor.metrics);
  }

  // ---- breach state -----------------------------------------------------------

  #paintBreach() {
    const list = this.breachedIds;
    const set = new Set(list);
    const mode = this.edgeBreach;
    setAttrs(this, { "data-intrusion": evaFlowAnyHot(this.graph, list) });

    for (const { cell, row } of this.#cells) {
      setIfChanged(row, "data-state", evaFlowCellBreached(cell, set) ? "breach" : "ok");
    }
    for (const { id, el } of this.#ports) setIfChanged(el, "data-state", set.has(id) ? "breach" : "ok");
    for (const { spec, root } of this.#nodes.values()) {
      if (spec.type === "stack") setIfChanged(root, "data-hot", evaFlowStackHot(spec, set));
      else setIfChanged(root, "data-state", evaFlowListingBreached(spec, set) ? "breach" : "ok");
    }

    for (const link of this.#links) {
      const [a, b] = link.cells;
      const state = evaFlowEdgeBreached(mode, set, a, b) ? "breach" : "ok";
      setIfChanged(link.edge, "data-state", state);
      if (link.twin) setIfChanged(link.twin, "data-state", state);
      // a packet races down the link from the end that just fell; it lands as
      // the far cell falls (both use evaFlowLinkTravel), and it runs once
      const dir = evaFlowPacketDir(set, a, b);
      if (dir === link.dir) continue;
      link.dir = dir;
      link.packet?.remove();
      link.packet = null;
      if (!dir) continue;
      link.packet = s("path", {
        class: "eva-flow-packet",
        d: link.centre || null,
        pathLength: "1",
        "data-dir": dir,
        "data-weight": link.weight,
        fill: "none",
        style: { "--eva-flow-travel": `${evaFlowLinkTravel(a, b)}ms` },
      });
      link.g.append(link.packet);
    }
  }

  get #canToggle() {
    return this.interactive && (this.toggleable || typeof this.onBreachedChange === "function");
  }

  // cells are switches only while a click can flip them
  #paintToggles() {
    const on = this.#canToggle;
    const set = new Set(this.breachedIds);
    for (const { cell, el } of this.#cells) {
      const breach = evaFlowCellBreached(cell, set);
      setAttrs(el, {
        role: on && "switch",
        tabindex: on && "0",
        "aria-checked": on && String(breach),
        "aria-label": on && `${cell.label ?? cell.id}: ${breach ? "breach" : "ok"}`,
      });
    }
  }

  #paintControls() {
    this.$zoomIn.disabled = this.#vp.zoom >= this.maxZoom;
    this.$zoomOut.disabled = this.#vp.zoom <= this.minZoom;
  }

  // ---- viewport -----------------------------------------------------------------

  #frame() {
    return { width: this.$pane.clientWidth, height: this.$pane.clientHeight };
  }

  #frameCentre() {
    const { width, height } = this.#frame();
    return { x: width / 2, y: height / 2 };
  }

  #fitViewport(opts = {}) {
    const { width, height } = this.#frame();
    const ids = opts.nodes?.length ? opts.nodes.map((n) => n.id) : null;
    const bounds = this.getNodesBounds(ids);
    if (!bounds || !width || !height || !bounds.width || !bounds.height) return null;
    return evaFlowFitViewport(bounds, width, height, opts.minZoom ?? this.minZoom, opts.maxZoom ?? this.maxZoom, opts.padding ?? "5%");
  }

  #applyViewport() {
    const { x, y, zoom } = this.#vp;
    this.$viewport.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
  }

  #setViewport(next) {
    if (!evaFlowViewportChanged(this.#vp, next)) return;
    this.#vp = { x: next.x, y: next.y, zoom: next.zoom };
    this.#applyViewport();
    this.#paintControls();
    this.emit("move", { viewport: this.getViewport() });
  }

  // jump, or glide over `duration` ms (never under reduced motion)
  #moveTo(next, duration = 0) {
    cancelAnimationFrame(this.#tween);
    this.#tween = 0;
    // a view chosen by the page or the user is not framed again behind its back
    this.#userMoved = true;
    this.#needsFit = false;
    if (!(duration > 0) || prefersReducedMotion()) {
      this.#setViewport(next);
      return;
    }
    const from = this.#vp;
    const t0 = performance.now();
    const ease = (t) => ((t *= 2) <= 1 ? t * t * t : (t -= 2) * t * t + 2) / 2;
    const frame = (now) => {
      const t = Math.min(1, (now - t0) / duration);
      const e = ease(t);
      this.#setViewport({
        x: from.x + (next.x - from.x) * e,
        y: from.y + (next.y - from.y) * e,
        zoom: from.zoom * Math.pow(next.zoom / from.zoom, e),
      });
      this.#tween = t < 1 ? requestAnimationFrame(frame) : 0;
    };
    this.#tween = requestAnimationFrame(frame);
  }

  #userMove(next) {
    cancelAnimationFrame(this.#tween);
    this.#tween = 0;
    this.#userMoved = true;
    this.#needsFit = false;
    this.#setViewport(next);
  }

  #framePoint(e) {
    const r = this.$pane.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // ---- pointer: drag pans, two fingers pinch -------------------------------------

  #onPointerDown(e) {
    if (!this.interactive) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    this.#pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.#pointers.size === 1) {
      this.#drag = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moved: false };
      this.#suppressClick = false;
    } else if (this.#pointers.size === 2) {
      this.#pinch = this.#pinchState();
      if (this.#drag) this.#drag.moved = true;
      this.#suppressClick = true;
      e.preventDefault();
    }
  }

  #pinchState() {
    const [p, q] = [...this.#pointers.values()];
    const r = this.$pane.getBoundingClientRect();
    return {
      dist: Math.hypot(p.x - q.x, p.y - q.y) || 1,
      mid: { x: (p.x + q.x) / 2 - r.left, y: (p.y + q.y) / 2 - r.top },
    };
  }

  #onPointerMove(e) {
    const p = this.#pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;

    if (this.#pointers.size >= 2 && this.#pinch) {
      const now = this.#pinchState();
      const zoomed = evaFlowZoomAbout(this.#vp, this.#pinch.mid, this.#vp.zoom * (now.dist / this.#pinch.dist), this.minZoom, this.maxZoom);
      this.#userMove(evaFlowPan(zoomed, now.mid.x - this.#pinch.mid.x, now.mid.y - this.#pinch.mid.y));
      this.#pinch = now;
      return;
    }

    const d = this.#drag;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_THRESHOLD) return;
      d.moved = true;
      this.#suppressClick = true;
      this.$pane.setAttribute("data-dragging", "");
      try {
        this.$pane.setPointerCapture(e.pointerId);
      } catch {
        // the pointer is already gone
      }
    }
    this.#userMove(evaFlowPan(this.#vp, e.clientX - d.x, e.clientY - d.y));
    d.x = e.clientX;
    d.y = e.clientY;
  }

  #onPointerUp(e) {
    if (!this.#pointers.delete(e.pointerId)) return;
    if (this.#pointers.size < 2) this.#pinch = null;
    if (this.#pointers.size === 1) {
      // one finger left after a pinch carries on as a pan
      const [id, p] = [...this.#pointers.entries()][0];
      this.#drag = { id, x: p.x, y: p.y, startX: p.x, startY: p.y, moved: true };
    }
    if (this.#pointers.size === 0) {
      this.#drag = null;
      this.$pane.removeAttribute("data-dragging");
      // the click that ends a drag is swallowed; if none follows, forget it
      if (this.#suppressClick) setTimeout(() => (this.#suppressClick = false), 0);
    }
  }

  #onClickCapture(e) {
    if (!this.#suppressClick) return;
    this.#suppressClick = false;
    if (!this.$pane.contains(e.target)) return;
    e.stopPropagation();
    e.preventDefault();
  }

  #onWheel(e) {
    if (!this.interactive || !this.$pane.contains(e.target)) return;
    const pinch = e.ctrlKey || e.metaKey;
    if (!pinch && !this.preventScrolling) return; // the page scrolls
    e.preventDefault();
    const zoom = this.#vp.zoom * evaFlowWheelFactor(e, IS_MAC);
    this.#userMove(evaFlowZoomAbout(this.#vp, this.#framePoint(e), zoom, this.minZoom, this.maxZoom));
  }

  #onDoubleClick(e) {
    if (!this.interactive || e.target.closest(".eva-flow-node, .eva-flow-link")) return;
    const zoom = this.#vp.zoom * (e.shiftKey ? 0.5 : 2);
    this.#moveTo(evaFlowZoomAbout(this.#vp, this.#framePoint(e), zoom, this.minZoom, this.maxZoom), 200);
  }

  // ---- selection, cells, keyboard -------------------------------------------------

  #cellOf(target) {
    const el = target.closest?.(".eva-flow-cell");
    return el && this.#canToggle ? (this.#cellIds.get(el) ?? null) : null;
  }

  #onClick(e) {
    const cell = this.#cellOf(e.target);
    if (cell !== null) {
      this.toggleCell(cell);
      return;
    }
    const additive = e.metaKey || e.ctrlKey || e.shiftKey;
    const nodeEl = e.target.closest(".eva-flow-node");
    if (nodeEl) {
      const id = nodeEl.getAttribute("data-id");
      this.emit("node-click", { id, node: this.#nodes.get(id)?.spec });
      if (this.interactive) this.#pick("nodes", id, additive);
      return;
    }
    const linkEl = e.target.closest(".eva-flow-link");
    if (linkEl) {
      const id = linkEl.getAttribute("data-id");
      this.emit("edge-click", { id, link: (this.graph?.links ?? []).find((l) => l.id === id) });
      if (this.interactive) this.#pick("edges", id, additive);
      return;
    }
    this.emit("pane-click", {});
    if (this.interactive) this.#setSelection(new Set(), new Set());
  }

  #pick(kind, id, additive) {
    const nodes = new Set(additive ? this.#selected.nodes : []);
    const edges = new Set(additive ? this.#selected.edges : []);
    const set = kind === "nodes" ? nodes : edges;
    if (additive && set.has(id)) set.delete(id);
    else set.add(id);
    this.#setSelection(nodes, edges);
  }

  #setSelection(nodes, edges) {
    const same = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
    const changed = !same(nodes, this.#selected.nodes) || !same(edges, this.#selected.edges);
    this.#selected = { nodes, edges };
    for (const [id, n] of this.#nodes) n.el.classList.toggle("selected", nodes.has(id));
    for (const link of this.#links) {
      const on = edges.has(link.id);
      link.g.classList.toggle("selected", on);
      setAttrs(link.edge, { "data-selected": on });
      if (link.twin) setAttrs(link.twin, { "data-selected": on });
    }
    if (changed) this.emit("select", this.selection);
  }

  #onKeyDown(e) {
    const space = e.key === " " || e.key === "Spacebar";
    const cell = this.#cellOf(e.target);
    if (cell !== null && e.target.classList.contains("eva-flow-cell")) {
      if (e.key !== "Enter" && !space) return;
      e.preventDefault();
      e.stopPropagation();
      this.toggleCell(cell);
      return;
    }
    if (!this.interactive || !e.target.classList.contains("eva-flow-node")) return;
    const id = e.target.getAttribute("data-id");
    if (e.key === "Enter" || space) {
      e.preventDefault();
      this.#setSelection(new Set([id]), new Set());
    } else if (e.key === "Escape" && this.#selected.nodes.has(id)) {
      const nodes = new Set(this.#selected.nodes);
      nodes.delete(id);
      this.#setSelection(nodes, this.#selected.edges);
    }
  }

  // a node reached with the keyboard is brought into the frame
  #onFocusIn(e) {
    const el = e.target;
    if (!this.interactive || !el.classList?.contains("eva-flow-node") || !el.matches(":focus-visible")) return;
    const node = this.#nodes.get(el.getAttribute("data-id"));
    if (!node?.rect) return;
    const { width, height } = this.#frame();
    const a = evaFlowToFrame(this.#vp, node.rect);
    const b = evaFlowToFrame(this.#vp, { x: node.rect.x + node.rect.width, y: node.rect.y + node.rect.height });
    if (b.x > 0 && b.y > 0 && a.x < width && a.y < height) return;
    this.setCenter(node.rect.x + node.rect.width / 2, node.rect.y + node.rect.height / 2);
  }
}

define("eva-flow", EvaFlow);

// Boolean props that default to true: `el.interactive = false` has to write
// the attribute as "false", because a missing attribute means the default.
for (const name of ["interactive", "controls", "fitView", "phoneFit"]) {
  const d = Object.getOwnPropertyDescriptor(EvaFlow.prototype, name);
  if (d?.set && !d.set.evaKeepsFalse) {
    const set = function (v) {
      d.set.call(this, v === false ? "false" : v);
    };
    set.evaKeepsFalse = true;
    Object.defineProperty(EvaFlow.prototype, name, { ...d, set });
  }
}

/**
 * Drives the spread of an intrusion over an <eva-flow> (or anything with a
 * `breached` property). The sequence is planned up front and is the same for
 * the same graph and seed.
 *
 *   const intrusion = new EvaFlowIntrusion(flow, { origin: "kr", protect: ["main"], seed: 4 });
 *   intrusion.addEventListener("change", () => console.log(intrusion.breached.length));
 *   intrusion.start();   // runs against the clock; jumps to the end under reduced motion
 *   intrusion.purge();   // back to all clear (reset() is the same)
 *
 * Options: seed, origin, protect, interval, extent (see planEvaFlowIntrusion),
 * `graph` (default: the target's graph) and `onChange(intrusion)`.
 * State: breached, step, total, running, done, plan.
 */
export class EvaFlowIntrusion extends EventTarget {
  #step = 0;
  #running = false;
  #t0 = 0;
  #timer = 0;
  #plan = null;
  #planGraph = null;

  /**
   * @param {HTMLElement | { breached: string[] } | null} target
   * @param {import("../lib/flow.js").EvaFlowIntrusionOptions & { graph?: object, onChange?: Function }} [options]
   */
  constructor(target, options = {}) {
    super();
    this.target = target ?? null;
    this.options = { ...options };
  }

  get graph() {
    return this.options.graph ?? this.target?.graph ?? null;
  }

  /** The planned sequence: { steps, delays, times }. Planned again when the graph object changes. */
  get plan() {
    const graph = this.graph;
    if (!this.#plan || this.#planGraph !== graph) {
      this.#planGraph = graph;
      const { seed, origin, protect, interval, extent } = this.options;
      this.#plan = graph ? planEvaFlowIntrusion(graph, { seed, origin, protect, interval, extent }) : { steps: [], delays: [], times: [] };
    }
    return this.#plan;
  }

  get total() {
    return this.plan.steps.length;
  }

  get step() {
    return Math.min(this.#step, this.total);
  }

  get running() {
    return this.#running && this.#step < this.total;
  }

  get done() {
    return this.#step >= this.total;
  }

  /** Ids that have fallen so far. */
  get breached() {
    return evaFlowBreachedAt(this.plan, this.#step);
  }

  /** Change options; the sequence is planned again and keeps its place. */
  setOptions(options) {
    Object.assign(this.options, options);
    this.#plan = null;
    this.#apply();
    this.#schedule();
  }

  /** Run from the first flip. Under prefers-reduced-motion it jumps to the end. */
  start() {
    clearTimeout(this.#timer);
    if (prefersReducedMotion()) {
      this.#step = this.total;
      this.#running = false;
      this.#apply();
      return;
    }
    this.#t0 = performance.now();
    this.#step = 0;
    this.#running = true;
    this.#apply();
    this.#schedule();
  }

  /** Freeze where it is. */
  stop() {
    clearTimeout(this.#timer);
    if (!this.#running) return;
    this.#running = false;
    this.#notify();
  }

  /** Back to all clear. */
  purge() {
    clearTimeout(this.#timer);
    this.#running = false;
    this.#step = 0;
    this.#apply();
  }

  /** Same as purge(). */
  reset() {
    this.purge();
  }

  /** Jump to the end: everything the plan reaches has fallen. */
  complete() {
    clearTimeout(this.#timer);
    this.#running = false;
    this.#step = this.total;
    this.#apply();
  }

  /** Stop and let go of the target. */
  destroy() {
    clearTimeout(this.#timer);
    this.#running = false;
    this.target = null;
  }

  // scheduled against the start time, so timer lateness never adds up and the
  // flips stay in step with the packets drawn on the links
  #schedule() {
    clearTimeout(this.#timer);
    if (!this.running) return;
    const plan = this.plan;
    const wait = Math.max(0, this.#t0 + plan.times[this.#step] - performance.now());
    this.#timer = setTimeout(() => {
      this.#step = evaFlowNextStep(plan, this.#step, performance.now() - this.#t0);
      this.#apply();
      this.#schedule();
    }, wait);
  }

  #apply() {
    if (this.target) this.target.breached = this.breached;
    this.#notify();
  }

  #notify() {
    this.options.onChange?.(this);
    this.dispatchEvent(new Event("change"));
  }
}
