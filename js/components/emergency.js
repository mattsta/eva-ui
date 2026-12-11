// <eva-emergency>: a full-viewport alarm takeover.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// A flat-top honeycomb of emergency tiles (a big ▲, the word level across the
// middle, a big ▼), straight on. It starts nearly blank: a few tiles on black,
// then the rest flash into place in scattered clusters (each arrives once and
// stays lit), throwing red halation into the dark, until the whole screen is
// wall and the gutters glow dark red. Then the wall holds, breathes, or blinks
// (never faster than 3 per second). A small dock at the bottom carries the
// title, the message and ACKNOWLEDGE.
//
//   <button class="eva-btn" data-variant="emergency" data-eva-emergency="#alarm">RAISE EMERGENCY</button>
//   <eva-emergency id="alarm" code="K4-ALM-0712">Cage pressure lost.</eva-emergency>
//
// Attributes: open, label (the word on every tile and the dialog's title),
// message (or put the message in the element as children), code,
// dismissible and sound (on unless "false"), seed, from
// (scatter|right|left|center), ignite-ms, pulse (strobe|steady|breathe|blink).
// Methods: show(props?) and close().
// Events: eva-open-change, detail { open, reason } with reason "api",
// "trigger", "escape" or "acknowledge"; eva-acknowledge when ACKNOWLEDGE is
// pressed, before the takeover closes.
// Any element with data-eva-emergency="<selector>" raises the matching
// takeover when clicked.
//
// The takeover is a modal <dialog>, so it opens in the browser's top layer,
// traps focus, and returns focus on close. The top layer renders in place in
// the DOM, so it still sits inside .eva-shell and inherits the theme. Escape
// and ACKNOWLEDGE close it unless dismissible is "false"; then only `open`
// or close() does.
//
// The wall is laid out from the viewport size when it opens, and its ignition
// order comes from a seeded PRNG, so it is the same alarm every time.

import { EvaElement, define } from "../core/element.js";
import { h, nextId, setAttrs, setStyle } from "../core/dom.js";
import { prefersReducedMotion } from "../core/motion.js";
import { playSfx } from "../core/sfx.js";
import { IGNITE_MS, SETTLE_MS, layoutWall } from "../lib/emergency.js";
import { createEmergencyHex } from "./emergency-hex.js";

export { IGNITE_MS, SETTLE_MS, layoutWall, tileSize } from "../lib/emergency.js";

/** The fade out, ms; matches the opacity transition on .eva-emg. */
const CLOSE_MS = 110;
const SHOW_PROPS = ["label", "message", "code", "dismissible", "sound", "seed", "from", "igniteMs", "pulse"];

// Set a parent's children without touching it when they are already right
// (so the focused button is not moved while the takeover is up).
function fill(parent, nodes) {
  const want = nodes.filter(Boolean);
  if (want.length === parent.childNodes.length && want.every((n, i) => parent.childNodes[i] === n)) return;
  parent.replaceChildren(...want);
}

let raiseFromTrigger;

export class EvaEmergency extends EvaElement {
  static props = {
    open: { type: Boolean },
    label: { type: String, default: "EMERGENCY" },
    message: { type: String, default: null },
    code: { type: String, default: null },
    dismissible: { type: Boolean, default: true },
    sound: { type: Boolean, default: true },
    seed: { type: Number, default: 1995 },
    from: { type: String, default: "scatter" },
    igniteMs: { type: Number, default: IGNITE_MS },
    pulse: { type: String, default: "strobe" },
  };

  #isOpen = false;
  #reason = "api";
  #slotted = null;
  #tiles = new Map();
  #settleTimer = 0;
  #closeTimer = 0;
  #raf = 0;
  #release = null;

  static {
    raiseFromTrigger = (el) => {
      el.#reason = "trigger";
      el.open = true;
    };
  }

  /** Raise the takeover. `props` (label, message, code, ...) are set first. */
  show(props = {}) {
    for (const k of SHOW_PROPS) if (props[k] !== undefined) this[k] = props[k];
    this.open = true;
  }

  /** Clear the takeover, whether or not it is dismissible. */
  close() {
    this.open = false;
  }

  mount() {
    if (!this.$dialog) this.#build();
    this.cleanup(() => this.#teardown());
  }

  #build() {
    // the author's children are the message
    const own = [...this.childNodes].filter(
      (n) => !(n instanceof HTMLScriptElement) && !(n.nodeType === Node.TEXT_NODE && !n.textContent.trim()),
    );
    this.#slotted = own.length ? own : null;

    const titleId = nextId("eva-emg-title");
    this.$wall = h("div", { class: "eva-emg-wall", "aria-hidden": "true" });
    this.$title = h("h2", { class: "eva-emg-title", id: titleId, "data-bloom": "text" });
    this.$code = h("span", { class: "eva-emg-code" });
    this.$jp = h("span", { class: "eva-emg-jp", "data-bloom": "text", "aria-hidden": "true" }, "非常事態");
    this.$head = h("div", { class: "eva-emg-head" });
    this.$msg = h("p", { class: "eva-emg-msg", id: nextId("eva-emg-msg") });
    this.$ack = h(
      "button",
      {
        type: "button",
        class: "eva-btn eva-emg-ack",
        "data-variant": "emergency",
        autofocus: true,
        onclick: () => {
          playSfx("confirm");
          this.emit("acknowledge");
          this.#request("acknowledge");
        },
      },
      "ACKNOWLEDGE",
    );
    this.$dock = h("div", { class: "eva-emg-dock" });
    this.$dialog = h(
      "dialog",
      { class: "eva-emg", role: "alertdialog", "aria-labelledby": titleId, "data-bloom-cover": "" },
      this.$wall,
      h("div", { class: "eva-emg-crt", "aria-hidden": "true" }),
      this.$dock,
    );

    // Escape: the takeover closes itself (with its fade) or stays up
    this.$dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      this.#request("escape");
    });
    this.$dialog.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !this.dismissible) e.preventDefault();
    });
    // the browser closed the dialog by itself (a repeated Escape can get past
    // a cancelled `cancel`): follow it, or put a takeover that may not be
    // dismissed straight back
    this.$dialog.addEventListener("close", () => {
      // a close event from an earlier close can arrive after a reopen; by then
      // the dialog is open again and the event is stale
      if (!this.#isOpen || !this.isConnected || this.$dialog.open) return;
      if (this.dismissible) {
        this.#reason = "escape";
        this.open = false;
      } else {
        this.#showModal();
      }
    });

    this.replaceChildren(this.$dialog);
  }

  render(changed) {
    const { open, label, code, dismissible, pulse } = this;
    const ignite = Math.max(0, this.igniteMs);
    const message = this.message;

    this.$title.textContent = label;
    this.$code.textContent = code ?? "";
    if (changed.has("message") || !this.$msg.hasChildNodes()) {
      if (message !== null) this.$msg.replaceChildren(message);
      else if (this.#slotted) this.$msg.replaceChildren(...this.#slotted);
      else this.$msg.replaceChildren();
    }
    const hasMsg = this.$msg.hasChildNodes();
    fill(this.$head, [this.$jp, this.$title, code ? this.$code : null]);
    fill(this.$dock, [this.$head, hasMsg ? this.$msg : null, dismissible ? this.$ack : null]);

    setAttrs(this.$dialog, {
      "aria-describedby": hasMsg ? this.$msg.id : null,
      // with no button, Escape does nothing and focus rests on the takeover itself
      closedby: dismissible ? null : "none",
    });
    setStyle(this.$dialog, { "--emg-full": `${ignite + SETTLE_MS}ms` });
    this.$wall.dataset.pulse = pulse;

    if (open && !this.#isOpen) this.#openNow(ignite);
    else if (!open && this.#isOpen) this.#closeNow();
    else if (open) {
      if (changed.has("igniteMs")) this.#armSettle(ignite);
      if (["label", "seed", "from", "igniteMs"].some((k) => changed.has(k))) this.#layout();
      if (changed.has("sound") && this.sound) playSfx("alert");
    }
  }

  // Escape or ACKNOWLEDGE asks to close; a takeover that is not dismissible ignores it
  #request(reason) {
    if (!this.dismissible) return;
    this.#reason = reason;
    this.open = false;
  }

  #takeReason() {
    const reason = this.#reason;
    this.#reason = "api";
    return reason;
  }

  #showModal() {
    try {
      if (!this.$dialog.open) this.$dialog.showModal();
    } catch {
      // not connected, or the document cannot show modal dialogs
    }
  }

  #openNow(ignite) {
    this.#isOpen = true;
    clearTimeout(this.#closeTimer);
    this.$dialog.removeAttribute("data-ending-style");
    this.#clearWall();
    this.#showModal();

    if (!this.#release) {
      // the page behind holds still while the takeover is up
      const root = document.documentElement;
      const prev = root.style.overflow;
      root.style.overflow = "hidden";
      const onResize = () => {
        cancelAnimationFrame(this.#raf);
        this.#raf = requestAnimationFrame(() => this.#layout());
      };
      window.addEventListener("resize", onResize);
      this.#release = () => {
        root.style.overflow = prev;
        window.removeEventListener("resize", onResize);
        cancelAnimationFrame(this.#raf);
      };
    }

    this.#layout();
    this.#armSettle(ignite);
    if (this.sound) playSfx("alert");
    this.emit("open-change", { open: true, reason: this.#takeReason() });
  }

  #closeNow() {
    this.#isOpen = false;
    clearTimeout(this.#settleTimer);
    this.$dialog.setAttribute("data-ending-style", "");
    clearTimeout(this.#closeTimer);
    this.#closeTimer = setTimeout(() => this.#teardown(), prefersReducedMotion() ? 0 : CLOSE_MS);
    this.emit("open-change", { open: false, reason: this.#takeReason() });
  }

  // Take the dialog out of the top layer and drop the wall.
  #teardown() {
    this.#isOpen = false;
    clearTimeout(this.#closeTimer);
    clearTimeout(this.#settleTimer);
    const release = this.#release;
    this.#release = null;
    if (release) release();
    if (this.$dialog.open) this.$dialog.close();
    this.$dialog.removeAttribute("data-ending-style");
    this.#clearWall();
  }

  #clearWall() {
    this.#tiles = new Map();
    this.$wall.replaceChildren();
    this.$wall.removeAttribute("data-settled");
  }

  // after the first ignition (and on every re-layout) the plates are just on
  #armSettle(ignite) {
    clearTimeout(this.#settleTimer);
    this.#settleTimer = setTimeout(() => this.$wall.setAttribute("data-settled", ""), ignite + SETTLE_MS + 400);
  }

  // Lay the wall out for the viewport. Tiles are kept by grid position, so a
  // resize moves the ones already lit instead of igniting them again.
  #layout() {
    if (!this.#isOpen) return;
    const label = this.label;
    const wall = layoutWall(
      window.innerWidth,
      window.innerHeight,
      this.seed,
      this.from,
      Math.max(0, this.igniteMs),
    );
    const seen = new Set();
    for (const t of wall.tiles) {
      seen.add(t.key);
      let tile = this.#tiles.get(t.key);
      if (!tile) {
        tile = { node: h("div", { class: "eva-emg-tile" }), size: 0, label: null, lit: null };
        this.#tiles.set(t.key, tile);
      }
      setStyle(tile.node, {
        left: `${t.x}px`,
        top: `${t.y}px`,
        "--emg-d": `${t.delay}ms`,
        "--emg-hi": t.hi.toFixed(2),
      });
      if (tile.size !== wall.size || tile.label !== label || tile.lit !== t.lit) {
        tile.size = wall.size;
        tile.label = label;
        tile.lit = t.lit;
        tile.node.replaceChildren(
          createEmergencyHex({ word: label, size: wall.size, lit: t.lit, ignite: true, decorative: true }),
        );
      }
      if (!tile.node.isConnected) this.$wall.append(tile.node);
    }
    for (const [key, tile] of this.#tiles) {
      if (seen.has(key)) continue;
      tile.node.remove();
      this.#tiles.delete(key);
    }
  }
}

define("eva-emergency", EvaEmergency);

// data-eva-emergency="#id" on any element raises that takeover when clicked.
// Focus returns to the element when the takeover closes.
if (typeof document !== "undefined" && !document.__evaEmergencyTriggers) {
  document.__evaEmergencyTriggers = true;
  document.addEventListener("click", (e) => {
    const trigger = e.target instanceof Element ? e.target.closest("[data-eva-emergency]") : null;
    if (!trigger || e.defaultPrevented) return;
    let target = null;
    try {
      target = document.querySelector(trigger.getAttribute("data-eva-emergency"));
    } catch {
      // not a valid selector
    }
    if (target instanceof EvaEmergency && !target.open) raiseFromTrigger(target);
  });
}
