// <eva-connectors>: the nerve-connector wall.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// A dense wall of chevron columns. Every bar is a skewed slab with flat
// vertical ends and a small tab on its upper left corner; a bar is one
// connector, seated (mint) or severed (red). Thin traces run between the
// columns with right-angle routing, and the labels sit at the bars.
//
// The wall never moves by itself. It is 1060 units wide in a 1000 unit
// viewport, and wider still when its container is narrow, so it scrolls
// sideways inside the element (scroll, shift + wheel, or a mouse drag).
//
//   <eva-connectors sweep-on-mount></eva-connectors>
//   <eva-connectors variant="coupling" labels="codes" traces="false"></eva-connectors>
//
// Attributes: value and default-value (JSON arrays of seated ids),
// sweep-key (change it to replay the sweep), sweep-on-mount, interactive,
// variant (slab|coupling), traces, border-line, absolute-lines,
// labels (all|codes|none). interactive, traces, border-line and
// absolute-lines are on unless set to "false".
// Properties: the same in camelCase; `seated` (read only) is the ids seated now.
// Methods: sweep() replays the sweep; reset(ids) shows `ids` as the state the
// wall starts from, without the flicker a change of `value` gives.
// Event: eva-value-change when a click seats or severs a connector; detail
// { value, id, seated }. Cancel it to keep the wall as it is.
//
// connectorsAutoplay(el, target, options) plays a wall hands-free.

import { EvaElement, define } from "../core/element.js";
import { h, s, setAttrs } from "../core/dom.js";
import { prefersReducedMotion } from "../core/motion.js";
import { playSfx } from "../core/sfx.js";
import {
  BARS,
  CONNECTORS_IDS,
  CONNECTORS_SWEEP_MS,
  VIEW_H,
  WALL_W,
  WIRING,
  borderLinePlate,
  connectorsAutoplayFrame,
  connectorsPreset,
  shownLabels,
  shownTraces,
  wallUnit as u,
} from "../lib/connectors.js";

export {
  CONNECTORS_ORDER,
  CONNECTORS_SWEEP_MS,
  CONNECTORS_TOTAL,
  connectorsAutoplayFrame,
  connectorsPreset,
} from "../lib/connectors.js";

const STRUCTURE = ["variant", "traces", "borderLine", "absoluteLines", "labels"];

export class EvaConnectors extends EvaElement {
  static props = {
    value: { type: "json", default: null },
    defaultValue: { type: "json", default: null },
    sweepKey: { type: String, default: "0" },
    sweepOnMount: { type: Boolean },
    interactive: { type: Boolean, default: true },
    variant: { type: String, default: "slab" },
    traces: { type: Boolean, default: true },
    borderLine: { type: Boolean, default: true },
    absoluteLines: { type: Boolean, default: true },
    labels: { type: String, default: "all" },
  };

  #internal = null;
  #phase = "done";
  #phaseTimer = 0;
  #touched = new Set();
  #lastSeated = null;
  #lastKey = null;
  #bars = new Map();
  #ids = new WeakMap();
  #built = false;
  #drag = null;
  #swallowClick = false;

  /** The ids seated right now. */
  get seated() {
    return [...(this.value ?? this.#internal ?? connectorsPreset("critical"))];
  }

  /** Replay the sweep: every bar starts severed and the columns seat left to right. */
  sweep() {
    if (!this.isConnected) return;
    this.#startSweep();
    this.requestUpdate();
  }

  /**
   * Show `ids` as the state the wall starts from: no bar flickers, as if the
   * wall had been created with them. A controlled wall (one with a `value`)
   * stays controlled.
   * @param {readonly string[]} ids
   */
  reset(ids) {
    this.#lastSeated = null;
    this.#touched = new Set();
    if (this.value === null) {
      this.#internal = [...ids];
      this.requestUpdate();
    } else {
      this.value = [...ids];
    }
  }

  mount() {
    this.classList.add("eva-cb-wrap");
    if (!this.hasAttribute("role")) this.setAttribute("role", "group");
    if (!this.hasAttribute("aria-label")) this.setAttribute("aria-label", "Connector wall");
    if (!this.hasAttribute("tabindex")) this.tabIndex = 0;

    if (!this.#internal) this.#internal = this.defaultValue ?? connectorsPreset("critical");
    this.#lastKey = this.sweepKey;
    this.#lastSeated = null;
    this.#touched = new Set();
    this.#built = false;
    this.#phase = "done";

    this.$cb = h("div", { class: "eva-cb", style: { "--cb-sweep": `${CONNECTORS_SWEEP_MS}ms` } });
    this.replaceChildren(h("div", { class: "eva-cb-track" }, this.$cb));
    if (this.sweepOnMount) this.#startSweep();

    // drag sideways with a mouse to scroll the wall; a drag never counts as a click
    this.listen(this, "pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      this.#swallowClick = false;
      this.#drag = { x: e.clientX, left: this.scrollLeft, moved: false };
    });
    this.listen(this, "pointermove", (e) => {
      const d = this.#drag;
      if (!d) return;
      const dx = e.clientX - d.x;
      if (!d.moved && Math.abs(dx) < 5) return;
      d.moved = true;
      this.setAttribute("data-dragging", "");
      this.scrollLeft = d.left - dx;
    });
    const endDrag = () => {
      if (this.#drag?.moved) this.#swallowClick = true;
      this.#drag = null;
      this.removeAttribute("data-dragging");
    };
    this.listen(this, "pointerup", endDrag);
    this.listen(this, "pointerleave", endDrag);
    this.listen(
      this,
      "click",
      (e) => {
        if (!this.#swallowClick) return;
        this.#swallowClick = false;
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );
    this.listen(this, "click", (e) => {
      const bar = e.target instanceof Element ? e.target.closest(".eva-cb-bar") : null;
      if (bar && this.contains(bar)) this.#toggle(this.#ids.get(bar));
    });

    this.cleanup(() => clearTimeout(this.#phaseTimer));
  }

  render(changed) {
    const seated = this.value ?? this.#internal;
    const seatedSet = new Set(seated);
    const { variant, interactive } = this;

    // "sweep" while the replay runs, then "done". A connector that changes
    // after the sweep, by a click or from outside, is "touched" and flips
    // with a short stepped flicker.
    const key = this.sweepKey;
    if (key !== this.#lastKey) {
      this.#lastKey = key;
      this.#startSweep();
    } else if (this.#lastSeated) {
      for (const id of CONNECTORS_IDS) {
        if (seatedSet.has(id) !== this.#lastSeated.has(id)) this.#touched.add(id);
      }
    }
    this.#lastSeated = seatedSet;

    if (!this.#built || STRUCTURE.some((k) => changed.has(k))) this.#build();

    setAttrs(this.$cb, {
      "data-phase": this.#phase,
      "data-variant": variant,
      "data-seated": `${seated.length}/${CONNECTORS_IDS.length}`,
    });
    for (const bar of BARS) {
      const on = seatedSet.has(bar.id);
      const node = this.#bars.get(bar.id);
      setAttrs(node, {
        "data-engaged": on ? "true" : "false",
        "data-flip": this.#touched.has(bar.id),
        "aria-pressed": on ? "true" : "false",
        "aria-label": `${bar.code} ${on ? "seated" : "severed"}`,
      });
      node.disabled = !interactive;
    }
  }

  // The wall is rebuilt, not patched, so every bar's sweep animation starts over.
  #startSweep() {
    this.#phase = "sweep";
    // the sweep ends in the current state: nothing counts as changed by hand
    this.#touched = new Set();
    this.#lastSeated = null;
    this.#built = false;
    clearTimeout(this.#phaseTimer);
    this.#phaseTimer = setTimeout(
      () => {
        this.#phase = "done";
        this.requestUpdate();
      },
      prefersReducedMotion() ? 0 : CONNECTORS_SWEEP_MS,
    );
  }

  #build() {
    const { variant, traces, borderLine, absoluteLines, labels } = this;
    const active = document.activeElement;
    const focused = active instanceof HTMLElement && this.contains(active) ? this.#ids.get(active) : null;

    const wiring = s(
      "svg",
      { class: "eva-cb-wiring", viewBox: `0 0 ${WALL_W} ${VIEW_H}`, "aria-hidden": "true", "data-bloom": "true" },
      shownTraces({ traces, absoluteLines }).map((t) => s("path", { d: t.d, class: "eva-cb-trace", "data-tone": t.tone })),
      (traces ? WIRING.nodes : []).map(([x, y]) =>
        s("rect", { x: x - 2.5, y: y - 2.5, width: 5, height: 5, class: "eva-cb-node" }),
      ),
    );

    const text = shownLabels({ labels, absoluteLines }).map((l) =>
      h(
        "span",
        {
          class: "eva-cb-tx",
          "data-kind": l.kind,
          "data-align": l.align,
          style: { left: u(l.x), top: u(l.y) },
          "aria-hidden": "true",
        },
        l.text,
      ),
    );

    this.#bars = new Map();
    const bars = BARS.map((bar) => {
      const node = h(
        "button",
        {
          type: "button",
          class: "eva-cb-bar",
          "data-slope": bar.col.slope === "-" ? "flat" : bar.col.slope === "/" ? "rise" : "fall",
          "data-bloom": variant === "slab" ? "::before" : null,
          style: {
            left: u(bar.x),
            top: u(bar.y),
            transform: `skewY(${bar.skew.toFixed(2)}deg)`,
            "--cb-delay": `${bar.delay}ms`,
          },
        },
        variant === "coupling"
          ? [
              h("i", { class: "eva-cb-half", "data-side": "plug", "data-bloom": "" }, h("i", { class: "eva-cb-tab" })),
              h("i", { class: "eva-cb-half", "data-side": "socket", "data-bloom": "" }),
              h("i", { class: "eva-cb-latch" }),
            ]
          : h("i", { class: "eva-cb-tab" }),
      );
      this.#bars.set(bar.id, node);
      this.#ids.set(node, bar.id);
      return node;
    });

    const at = borderLinePlate();
    const plate =
      borderLine &&
      h(
        "div",
        {
          class: "eva-cb-plate",
          style: { left: u(at.x), top: u(at.y), transform: `skewY(${at.skew.toFixed(2)}deg)` },
          "aria-hidden": "true",
        },
        h("i", { class: "eva-cb-hz" }),
        h("span", null, "BORDER-LINE"),
        h("i", { class: "eva-cb-hz" }),
      );

    this.$cb.replaceChildren(h("div", { class: "eva-cb-wall" }, wiring, text, bars, plate));
    this.#built = true;
    if (focused) this.#bars.get(focused)?.focus({ preventScroll: true });
  }

  #toggle(id) {
    if (!this.interactive || !this.#bars.has(id)) return;
    const seated = this.value ?? this.#internal;
    const on = seated.includes(id);
    playSfx(on ? "cut" : "click");
    const next = on ? seated.filter((x) => x !== id) : [...seated, id];
    if (!this.emit("value-change", { value: next, id, seated: !on }, { cancelable: true })) return;
    if (this.value === null) {
      this.#internal = next;
      this.requestUpdate();
    } else {
      this.value = next;
    }
  }
}

define("eva-connectors", EvaConnectors);

const sameIds = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * Plays a wall by itself. Starting from `target` (the ids that are seated at
 * rest), it severs them one by one in wall order, rests, seats them again in
 * the same order, rests, and loops. `value` is the ids seated right now and
 * `onValue(ids)` is called whenever that changes.
 *
 * The loop waits while the tab is hidden and does not run under
 * prefers-reduced-motion. While `running` is false it shows `target` as it is.
 *
 *   const auto = new ConnectorsAutoplay(connectorsPreset("critical"), { onValue: (ids) => (wall.value = ids) });
 *   auto.running = false;  auto.target = connectorsPreset("contact");  auto.stop();
 */
export class ConnectorsAutoplay {
  #target;
  #options;
  #tick = 0;
  #timer = 0;
  #value = null;

  /**
   * @param {readonly string[]} target ids seated at rest
   * @param {{ running?: boolean, stepMs?: number, holdMs?: number, severedHoldMs?: number, onValue?: (ids: string[]) => void }} [options]
   *   stepMs: time between two connectors; holdMs: rest fully seated before
   *   severing; severedHoldMs: rest fully severed before seating.
   */
  constructor(target, { running = true, stepMs = 60, holdMs = 2600, severedHoldMs = 900, onValue } = {}) {
    this.#target = [...target];
    this.#options = { running, stepMs, holdMs, severedHoldMs };
    this.onValue = onValue;
    this.#restart();
    this.#publish();
  }

  /** The ids seated right now. */
  get value() {
    return [...this.#value];
  }

  get target() {
    return [...this.#target];
  }
  set target(ids) {
    this.#target = [...ids];
    this.#publish();
  }

  get running() {
    return this.#options.running;
  }
  set running(on) {
    this.setOptions({ running: !!on });
  }

  /** Change running, stepMs, holdMs or severedHoldMs; the loop keeps its place. */
  setOptions(options) {
    const before = this.#options;
    this.#options = { ...before, ...options };
    if (before.running !== this.#options.running || before.stepMs !== this.#options.stepMs) this.#restart();
    this.#publish();
  }

  /** Stop the timer (for example when the wall is removed). */
  stop() {
    clearInterval(this.#timer);
    this.#timer = 0;
  }

  #restart() {
    this.stop();
    if (!this.#options.running || prefersReducedMotion()) return;
    this.#timer = setInterval(() => {
      if (document.hidden) return;
      this.#tick += 1;
      this.#publish();
    }, this.#options.stepMs);
  }

  #publish() {
    const next = connectorsAutoplayFrame(this.#target, this.#tick, this.#options);
    if (this.#value && sameIds(this.#value, next)) return;
    this.#value = next;
    if (this.onValue) this.onValue([...next]);
  }
}

/**
 * Drive `wall` (an <eva-connectors>) with a ConnectorsAutoplay: the wall starts
 * at the first frame and every step after it is written to `wall.value`.
 * Returns the controller; call `stop()` when done.
 */
export function connectorsAutoplay(wall, target = connectorsPreset("critical"), options = {}) {
  // the first frame is where the wall starts, not a change to flicker for
  let started = false;
  return new ConnectorsAutoplay(target, {
    ...options,
    onValue: (ids) => {
      if (started) wall.value = ids;
      else wall.reset(ids);
      started = true;
      if (options.onValue) options.onValue(ids);
    },
  });
}
