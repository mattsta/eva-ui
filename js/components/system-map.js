// <eva-system-map>: an extendable system diagram after the show's
// three-computer decision screen. Slabs for nodes, thick bars for links, a
// centre plate, a file block in the corner. One SVG for every theme.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <eva-system-map center="gw" min-scale="0.5">
//     <script type="application/json">{ "nodes": [...], "links": [...] }</script>
//   </eva-system-map>
//
//   map.data = systemMapKubernetes();           // or nodes / links / groups / plate one by one
//   map.addEventListener("eva-select", (e) => console.log(e.detail.node?.id));
//
// Attributes: center, layout (auto|triad|clusters|ring), selected,
// default-selected, compact, animate ("false" turns motion off), min-scale,
// label (accessible name; falls back to the host's aria-label).
// JSON props (attribute, property or <script type="application/json"
// data-prop="...">): data (a whole EvaSystemMapData), nodes, links, groups,
// plate. The single-field props win over the same field of `data`.
// Property: animated (boolean, mirrors the animate attribute).
// Event: eva-select, detail { node, id }: click, Enter or Space on a slab.
// Selecting the selected node again clears it (node and id are null). The
// event is cancelable; preventDefault() leaves `selected` as it was.
//
// Motion is stepped, never eased: packets step along the live bars and a slab
// whose status changes flickers between its old and new fill. Nothing runs
// off screen, in a hidden tab, or under prefers-reduced-motion.

import { EvaElement, define } from "../core/element.js";
import { s, setAttrs } from "../core/dom.js";
import { createLoop, prefersReducedMotion, onReducedMotionChange } from "../core/motion.js";
import { playSfx } from "../core/sfx.js";
import {
  SYSTEM_MAP_CASCADE_DURATION,
  SYSTEM_MAP_CASCADE_STAGE,
  SYSTEM_MAP_FLICKER_STEPS,
  VERDICT_JP,
  barPoints,
  breachBlocks,
  f1,
  fileBlock,
  fileLines,
  fit,
  framePoints,
  linkLabelBox,
  nameOf,
  nodeAriaLabel,
  packetAt,
  resultChip,
  severedPoints,
  shownStatus,
  slabPoints,
  slabText,
  statusChanges,
  systemMapAriaLabel,
  systemMapBars,
  systemMapCascadeArrivals,
  systemMapCascadeAt,
  systemMapCascadeElapsed,
  systemMapCascadeOrigin,
  systemMapClock,
  systemMapLayout,
  verdictPlate,
} from "../lib/system-map.js";

export {
  SYSTEM_MAP_STEP_MS,
  systemMapFail,
  systemMapTriad,
  systemMapKubernetes,
  systemMapFleet,
} from "../lib/system-map.js";

const LAYOUT_PROPS = ["data", "nodes", "links", "groups", "center", "layout", "compact"];
const fs = (n) => ({ "--fs": n });

export class EvaSystemMap extends EvaElement {
  static props = {
    data: { type: "json", default: null },
    nodes: { type: "json", default: null },
    links: { type: "json", default: null },
    groups: { type: "json", default: null },
    plate: { type: "json", default: null },
    center: { type: String, default: null },
    layout: { type: String, default: null },
    selected: { type: String, default: null },
    defaultSelected: { type: String, default: null },
    compact: { type: Boolean },
    minScale: { type: Number, default: 0.62 },
    label: { type: String, default: "" },
  };

  // `animate` defaults to on and only the string "false" turns it off, and the
  // name is taken on elements by the Web Animations API, so it is wired by
  // hand as the `animate` attribute and the `animated` property.
  static get observedAttributes() {
    return [...super.observedAttributes, "animate"];
  }

  attributeChangedCallback(attr, old, value) {
    super.attributeChangedCallback(attr, old, value);
    if (attr === "animate" && old !== value) this.requestUpdate("animated");
  }

  /** Packets on the live bars and the status flicker (default true). */
  get animated() {
    return this.getAttribute("animate") !== "false";
  }

  set animated(on) {
    if (on === false || on === null || on === "false") this.setAttribute("animate", "false");
    else this.removeAttribute("animate");
  }

  /** The map as drawn: the single-field props merged over `data`. */
  get resolvedData() {
    const d = this.data && typeof this.data === "object" ? this.data : {};
    const list = (v) => (Array.isArray(v) ? v : null);
    return {
      nodes: list(this.nodes) ?? list(d.nodes) ?? [],
      links: list(this.links) ?? list(d.links) ?? [],
      groups: list(this.groups) ?? list(d.groups) ?? undefined,
      center: this.center ?? d.center ?? undefined,
      plate: this.plate ?? d.plate ?? undefined,
      layout: this.layout || d.layout || "auto",
    };
  }

  mount() {
    this.classList.add("eva-sysmap");
    if (!this.$svg) {
      this.$file = s("g", { class: "eva-sm-file" });
      this.$svg = s("svg", { class: "eva-sysmap-svg", role: "group" }, this.$file);
      this.$title = null;
      /** slab elements by node id, kept across renders so focus survives */
      this._slabs = new Map();
      this._order = [];
      this._nodeOf = new WeakMap();
      this._back = [];
      this._labels = [];
      this._packets = [];
      this._packetAnchor = this.$file;
      this._bars = [];
      this._layout = null;
      this._clock = 0;
      this._statusKey = null;
      this._prevStatus = {};
      this._flicker = {};
      this._live = false;
      this._loop = null;
      if (!this.hasAttribute("selected") && this.defaultSelected) this.selected = this.defaultSelected;
    }
    if (this.$svg.parentNode !== this) this.append(this.$svg);

    const pick = (e) => {
      const el = e.target instanceof Element ? e.target.closest(".eva-sm-slab, .eva-sm-core") : null;
      return el ? this._nodeOf.get(el) : undefined;
    };
    this.listen(this.$svg, "click", (e) => {
      const n = pick(e);
      if (n) this.#choose(n);
    });
    this.listen(this.$svg, "keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const n = pick(e);
      if (!n) return;
      e.preventDefault();
      this.#choose(n);
    });
    this.cleanup(onReducedMotionChange(() => this.requestUpdate()));
    this.cleanup(() => this.#setLive(false));
  }

  #choose(n) {
    const next = (this.selected || null) === n.id ? null : n.id;
    playSfx("click");
    if (this.emit("select", { node: next ? n : null, id: next }, { cancelable: true })) this.selected = next;
  }

  #setLive(live) {
    this._live = live;
    if (live && !this._loop) {
      this._loop = createLoop(this, () => this.#tick());
    } else if (!live && this._loop) {
      this._loop.stop();
      this._loop = null;
    }
  }

  // one frame: when the stepped clock has moved on, move the packets and the flicker
  #tick() {
    const step = systemMapClock(performance.now());
    if (step === this._clock) return;
    this._clock = step;
    this.#drawPackets();
    for (const [id, fl] of Object.entries(this._flicker)) {
      const el = this._slabs.get(id);
      const status = this._prevStatus[id];
      if (el && status) el.setAttribute("data-status", shownStatus(status, fl, step, true));
      if (step - fl.at >= SYSTEM_MAP_FLICKER_STEPS) delete this._flicker[id];
    }
  }

  // packets: a stepped scan along each live bar, from → to
  #drawPackets() {
    for (const el of this._packets) el.remove();
    this._packets = [];
    if (!this._live) return;
    for (const bar of this._bars) {
      const p = packetAt(bar, this._clock);
      if (!p) continue;
      this._packets.push(
        s("rect", {
          class: "eva-sm-packet",
          "data-state": bar.state,
          x: f1(p.x),
          y: f1(p.y),
          width: f1(p.size),
          height: f1(p.size),
        }),
      );
    }
    for (const el of this._packets) this.$svg.insertBefore(el, this._packetAnchor);
  }

  render(changed) {
    const data = this.resolvedData;
    const { nodes, links, plate } = data;
    const compact = this.compact;
    if (!this._layout || LAYOUT_PROPS.some((k) => changed.has(k))) this._layout = systemMapLayout(data, compact);
    const L = this._layout;

    this.#setLive(this.animated && !prefersReducedMotion());
    const live = this._live;

    // status changes flicker between the old and the new fill for a few steps
    const statusKey = nodes.map((n) => `${n.id}:${n.status ?? "ok"}`).join("|");
    if (this._statusKey === null) {
      this._prevStatus = statusChanges(nodes, {}, this._clock).status;
    } else if (this._statusKey !== statusKey) {
      const { status, changed: flick } = statusChanges(nodes, this._prevStatus, this._clock);
      this._prevStatus = status;
      Object.assign(this._flicker, flick);
    }
    this._statusKey = statusKey;

    const sel = this.selected || null;
    const selNode = sel ? nodes.find((n) => n.id === sel) : undefined;
    const bars = (this._bars = systemMapBars(L, links));
    const vb = L.vb;

    setAttrs(this, { "data-layout": L.kind, "data-compact": compact });
    setAttrs(this.$svg, {
      viewBox: `${f1(vb.x)} ${f1(vb.y)} ${f1(vb.w)} ${f1(vb.h)}`,
      "aria-label": this.label || this.getAttribute("aria-label") || systemMapAriaLabel(data),
    });
    this.$svg.style.minWidth = `${Math.round(vb.w * this.minScale)}px`;

    for (const el of [...this._back, ...this._labels]) el.remove();

    // group frames, then bars
    this._back = [
      ...L.frames.map((f) =>
        s(
          "g",
          { class: "eva-sm-group" },
          s("polygon", { class: "eva-sm-group-frame", points: framePoints(f) }),
          s(
            "text",
            {
              class: "eva-sm-group-label",
              x: f1(f.right ? f.x + f.w - 2 : f.x + 2),
              y: f1(f.y - 5),
              "text-anchor": f.right ? "end" : "start",
            },
            f.label,
          ),
        ),
      ),
      ...bars.map((bar) => {
        if (bar.state === "offline")
          return s("line", {
            class: "eva-sm-trace",
            x1: f1(bar.vis.a.x),
            y1: f1(bar.vis.a.y),
            x2: f1(bar.vis.b.x),
            y2: f1(bar.vis.b.y),
          });
        if (bar.state === "severed") {
          const [near, far] = severedPoints(bar, L.kind);
          return s(
            "g",
            { class: "eva-sm-bar", "data-state": "severed" },
            s("polygon", { points: near }),
            s("polygon", { points: far }),
          );
        }
        return s("polygon", {
          class: "eva-sm-bar",
          "data-state": bar.state,
          points: barPoints(bar.full.a, bar.full.b, bar.hw),
        });
      }),
    ];

    // link labels
    this._labels = bars
      .map((bar) => {
        const b = linkLabelBox(bar);
        if (!b) return null;
        return s(
          "g",
          { class: "eva-sm-link-label", "data-state": bar.state },
          s("rect", { x: f1(b.x), y: f1(b.y), width: f1(b.w), height: b.h }),
          s("text", { x: f1(b.tx), y: f1(b.ty), "text-anchor": "middle", style: fs(b.fs) }, bar.link.label),
        );
      })
      .filter(Boolean);

    // slabs: one element per node id, reused so a focused slab keeps focus
    const order = [];
    const next = new Map();
    L.placed.forEach((p, i) => {
      const n = p.node;
      const key = next.has(n.id) ? `${n.id}\u0000${i}` : n.id;
      const cls = p.core ? "eva-sm-core" : "eva-sm-slab";
      let el = this._slabs.get(key);
      if (!el || el.getAttribute("class") !== cls) el = s("g", { class: cls });
      next.set(key, el);
      order.push(el);
      this._nodeOf.set(el, n);
      this.#drawSlab(el, p, L, sel === n.id, shownStatus(p.status, this._flicker[n.id], this._clock, live));
    });
    for (const el of this._order) if (!order.includes(el)) el.remove();
    if (order.length !== this._order.length || order.some((el, i) => el !== this._order[i] || el.parentNode !== this.$svg))
      for (const el of order) this.$svg.insertBefore(el, this.$file);
    this._slabs = next;
    this._order = order;

    const firstSlab = order[0] ?? this.$file;
    for (const el of this._back) this.$svg.insertBefore(el, firstSlab);
    for (const el of this._labels) this.$svg.insertBefore(el, firstSlab);
    this._packetAnchor = this._labels[0] ?? firstSlab;
    this.#drawPackets();

    // file block
    setAttrs(this.$file, { "data-selected": !!selNode });
    this.$file.replaceChildren(
      ...fileBlock(L.file, fileLines(selNode, plate)).map((l) =>
        s("text", { x: f1(l.x), y: f1(l.y), "data-strong": l.strong, style: fs(l.fs) }, l.text),
      ),
    );

    // title and result
    this.$title?.remove();
    this.$title = null;
    if (plate?.title && L.title) {
      const t = L.title;
      const chip = plate.result
        ? resultChip(t.x, t.y + (compact ? 12 : 16), plate.result.label, compact ? 12 : 13)
        : null;
      this.$title = s(
        "g",
        { class: "eva-sm-title" },
        s("text", { class: "eva-sm-title-jp", x: f1(t.x), y: f1(t.y), "text-anchor": "end", style: fs(t.fs) }, plate.title),
        chip &&
          s(
            "g",
            { class: "eva-sm-result", "data-tone": plate.result.tone ?? "ok" },
            s("rect", { x: f1(chip.x), y: f1(chip.y), width: f1(chip.w), height: f1(chip.h) }),
            s("text", { x: f1(chip.tx), y: f1(chip.ty), "text-anchor": "middle", style: fs(chip.fs) }, plate.result.label),
          ),
      );
      this.$svg.append(this.$title);
    }
  }

  #drawSlab(el, p, L, isSel, shown) {
    const n = p.node;
    const name = nameOf(n);
    setAttrs(el, {
      "data-status": shown,
      "data-kind": p.core ? null : n.kind,
      "data-selected": isSel,
      role: "button",
      tabindex: "0",
      "aria-pressed": String(isSel),
      "aria-label": nodeAriaLabel(n, p.status),
    });
    if (p.core) {
      el.replaceChildren(
        s("rect", {
          class: "eva-sm-core-shape",
          x: f1(p.x - p.w / 2),
          y: f1(p.y - p.h / 2),
          width: f1(p.w),
          height: f1(p.h),
        }),
        s(
          "text",
          { class: "eva-sm-core-label", x: f1(p.x), y: f1(p.y + p.fs * 0.36), "text-anchor": "middle", style: fs(p.fs) },
          fit(name, p.w - 14, p.fs, 0.56),
        ),
      );
      return;
    }
    const t = slabText(p, L.kind);
    const kids = [s("polygon", { class: "eva-sm-slab-shape", points: slabPoints(p) })];
    if (p.status === "fail" && t.big)
      kids.push(
        s(
          "g",
          { class: "eva-sm-breach", "aria-hidden": "true" },
          breachBlocks(p).map((b) => s("rect", { x: f1(b.x), y: f1(b.y), width: f1(b.w), height: f1(b.h) })),
        ),
      );
    kids.push(
      s(
        "text",
        { class: "eva-sm-slab-label", x: f1(p.x), y: f1(t.labelY), "text-anchor": "middle", style: fs(p.fs) },
        fit(name, p.w - 12, p.fs),
      ),
    );
    if (t.hasValue)
      kids.push(
        s(
          "text",
          { class: "eva-sm-slab-value", x: f1(p.x), y: f1(t.valueY), "text-anchor": "middle", style: fs(t.valueFs) },
          fit(n.value ?? "", p.w - 12, t.valueFs, 0.55),
        ),
      );
    if (n.verdict && t.big && p.verdictSide) {
      const v = verdictPlate(p, n.verdict, this.compact);
      kids.push(
        s(
          "g",
          { class: "eva-sm-verdict", "data-verdict": n.verdict, "aria-hidden": "true" },
          s("rect", { x: f1(v.x), y: f1(v.y), width: v.w, height: v.h }),
          v.glyphs.map((g) => s("text", { x: f1(g.x), y: f1(g.y), "text-anchor": "middle", style: fs(v.fs) }, g.text)),
        ),
      );
    }
    if (n.verdict && !t.big)
      kids.push(
        s(
          "text",
          {
            class: "eva-sm-verdict-mark",
            "data-verdict": n.verdict,
            x: f1(p.x + p.w / 2 - 3),
            y: f1(p.y - p.h / 2 - 3),
            "text-anchor": "end",
            style: fs(10),
          },
          VERDICT_JP[n.verdict],
        ),
      );
    el.replaceChildren(...kids);
  }
}

define("eva-system-map", EvaSystemMap);

/**
 * A failure that spreads link by link from one node until the whole map is
 * down: each node goes amber as the wave reaches it, then red `stage` ms
 * later, and every link to a red node severs. Members of a cluster fall one
 * after another round their hub. Stepped; reduced motion jumps to the end.
 *
 *   const cascade = new SystemMapCascade(systemMapFleet(), { duration: 2500 });
 *   cascade.attach(document.querySelector("eva-system-map"));
 *   cascade.addEventListener("change", (e) => console.log(e.detail.running));
 *   cascade.start();
 *
 * Options: origin (default: the first node with kind "relay", else the first
 * node), duration (ms until the last node is red, default 2500), stage (ms a
 * node spends amber, default 300).
 * Outputs: data (the map to draw), running, done, elapsed.
 * Event: change, detail { data, running, done, elapsed }, after every step
 * and after start, stop, reset and any change of source or options.
 */
export class SystemMapCascade extends EventTarget {
  #source;
  #opts;
  #arrive = null;
  #elapsed = null;
  #run = false;
  #raf = 0;
  #out = null;
  #targets = new Set();

  /**
   * @param {import("../lib/system-map.js").EvaSystemMapData} data
   * @param {import("../lib/system-map.js").SystemMapCascadeOptions} [opts]
   */
  constructor(data = { nodes: [] }, opts = {}) {
    super();
    this.#source = data;
    this.#opts = { ...opts };
  }

  /** The untouched map the cascade runs over. Assigning keeps the current progress. */
  get source() {
    return this.#source;
  }

  set source(data) {
    this.#source = data;
    this.#arrive = null;
    this.#changed();
  }

  /** The options as given. Assigning replaces them. */
  get options() {
    return { ...this.#opts };
  }

  set options(opts) {
    this.#opts = { ...opts };
    this.#arrive = null;
    this.#changed();
  }

  get duration() {
    return this.#opts.duration ?? SYSTEM_MAP_CASCADE_DURATION;
  }

  get stage() {
    return this.#opts.stage ?? SYSTEM_MAP_CASCADE_STAGE;
  }

  /** The id of the node the wave starts at. */
  get origin() {
    return systemMapCascadeOrigin(this.#source, this.#opts);
  }

  /** Stepped ms since start, capped at `duration`; null before start and after reset. */
  get elapsed() {
    return this.#elapsed;
  }

  get running() {
    return this.#run && this.#elapsed !== null && this.#elapsed < this.duration;
  }

  get done() {
    return this.#elapsed !== null && this.#elapsed >= this.duration;
  }

  /** The map to draw now. The same object until the next change. */
  get data() {
    if (!this.#out) {
      this.#arrive ??= systemMapCascadeArrivals(this.#source, this.#opts);
      this.#out = systemMapCascadeAt(this.#source, this.#arrive, this.#elapsed, this.stage);
    }
    return this.#out;
  }

  /** Start from the origin (again). Under reduced motion, jump to the end. */
  start() {
    this.#cancel();
    if (prefersReducedMotion()) {
      this.#run = false;
      this.#elapsed = this.duration;
      this.#changed();
      return;
    }
    this.#elapsed = 0;
    this.#run = true;
    this.#changed();
    const t0 = performance.now();
    const tick = () => {
      this.#raf = 0;
      const duration = this.duration;
      const e = systemMapCascadeElapsed(performance.now() - t0, duration);
      if (e < duration) this.#raf = requestAnimationFrame(tick);
      if (e !== this.#elapsed) {
        this.#elapsed = e;
        this.#changed();
      }
    };
    this.#raf = requestAnimationFrame(tick);
  }

  /** Freeze where it is. */
  stop() {
    if (!this.#run) return;
    this.#cancel();
    this.#run = false;
    this.#changed();
  }

  /** Back to the untouched map. */
  reset() {
    this.#cancel();
    this.#run = false;
    this.#elapsed = null;
    this.#changed();
  }

  /** Drive an element: its `data` property follows this cascade until detach(). */
  attach(el) {
    this.#targets.add(el);
    el.data = this.data;
    return this;
  }

  detach(el) {
    this.#targets.delete(el);
    return this;
  }

  #cancel() {
    if (this.#raf) cancelAnimationFrame(this.#raf);
    this.#raf = 0;
  }

  #changed() {
    this.#out = null;
    const data = this.data;
    for (const el of this.#targets) el.data = data;
    this.dispatchEvent(
      new CustomEvent("change", { detail: { data, running: this.running, done: this.done, elapsed: this.#elapsed } }),
    );
  }
}
