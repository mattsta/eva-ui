// <eva-alert-flash>: a full-screen alarm card. A huge word scrolls through a
// band while the furniture round it (chevron tapes, kanji plates, corner tags)
// blinks. Three looks:
//
//   emergency  black field, red chevron tapes, kanji plates, an orange word
//              band scrolling left; the tapes blink.
//   danger     flat red field, a black band with the word in red, kanji
//              plates above and below, outlined corner tags; word and tags blink.
//   alert      orange-red field, black arrow tapes scrolling inward, a black
//              word that fades out and back while a caution bar takes its place.
//
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <eva-alert-flash variant="danger" word="OVERHEAT" jp="過熱" tag="CORE" contained></eva-alert-flash>
//   <eva-alert-flash id="trip" open="false" duration="2400"></eva-alert-flash>
//   trip.open = true   // shows it; a change to open restarts the card
//
// Attributes: variant (emergency|danger|alert), open (shown unless "false"),
// word, jp, tag, speed (word lengths per second; 0 holds the band still),
// align (marquee|center), rate (blinks per second, at most 3), duration (ms),
// contained (draw inside the positioned parent instead of over the screen).
// Event: eva-done, after `duration` or when Escape dismisses a full-screen
// card; detail { reason: "duration" | "escape" }. The card then closes itself
// unless the event is cancelled.
//
// Blinking is capped at 3 per second (photosensitivity guidance) and turns off,
// with the scrolling, under prefers-reduced-motion (in the stylesheet). Themes
// recolour the card through the --af-* custom properties only.

import { EvaElement, define } from "../core/element.js";
import { h, setAttrs } from "../core/dom.js";

/** The fastest the card may blink, per second. */
export const ALERT_FLASH_MAX_RATE = 3;

/** Per variant: the word, kanji, tag, scroll speed and blink rate used when none is given. */
export const ALERT_FLASH_DEFAULTS = {
  emergency: { word: "EMERGENCY", jp: "非常事態", tag: "EMERGENCY", speed: 0.55, rate: 2 },
  danger: { word: "DANGER", jp: "危険", tag: "ALERT", speed: 0.18, rate: 2 },
  alert: { word: "ALERT", jp: "警報", tag: "CAUTION", speed: 0.3, rate: 1 },
};

/**
 * Timing for a card: `hz` blinks per second (0.2 to ALERT_FLASH_MAX_RATE),
 * `speed` in word lengths per second (never negative), and the two custom
 * property values the stylesheet reads.
 */
export function alertFlashTiming(variant, speed, rate) {
  const d = ALERT_FLASH_DEFAULTS[variant] ?? ALERT_FLASH_DEFAULTS.emergency;
  const sp = Math.max(0, speed ?? d.speed);
  const hz = Math.min(ALERT_FLASH_MAX_RATE, Math.max(0.2, rate ?? d.rate));
  return { speed: sp, hz, blink: `${(1 / hz).toFixed(3)}s`, scroll: sp > 0 ? `${(1 / sp).toFixed(3)}s` : "0s" };
}

const times = (n, fn) => Array.from({ length: n }, fn);

export class EvaAlertFlash extends EvaElement {
  static props = {
    variant: { type: String, default: "emergency" },
    open: { type: Boolean, default: true },
    word: { type: String, default: null },
    jp: { type: String, default: null },
    tag: { type: String, default: null },
    speed: { type: Number, default: null },
    align: { type: String, default: "marquee" },
    rate: { type: Number, default: null },
    duration: { type: Number, default: null },
    contained: { type: Boolean },
  };

  #shown = false;
  #timer = 0;
  #releaseScreen = null;

  mount() {
    this.#shown = false;
    this.cleanup(() => {
      this.#stopTimer();
      this.#leaveScreen();
      this.#shown = false;
    });
  }

  render(changed) {
    const open = this.open;
    const variant = ALERT_FLASH_DEFAULTS[this.variant] ? this.variant : "emergency";
    const contained = this.contained;

    if (!open) {
      this.#stopTimer();
      this.#leaveScreen();
      if (this.#shown) {
        this.#shown = false;
        this.replaceChildren();
        this.classList.remove("eva-af");
        this.style.removeProperty("--af-blink");
        this.style.removeProperty("--af-scroll");
        setAttrs(this, {
          role: null,
          "aria-label": null,
          "data-variant": null,
          "data-contained": null,
          "data-bloom-cover": null,
          "data-still": null,
          "data-align": null,
        });
      }
      return;
    }

    const d = ALERT_FLASH_DEFAULTS[variant];
    const word = this.word ?? d.word;
    const jp = this.jp ?? d.jp;
    const tag = this.tag ?? d.tag;
    const t = alertFlashTiming(variant, this.speed, this.rate);
    const centered = this.align === "center";
    const opened = !this.#shown;
    this.#shown = true;

    this.classList.add("eva-af");
    setAttrs(this, {
      role: "alert",
      "aria-label": `${word} ${jp}`,
      "data-variant": variant,
      "data-contained": contained,
      "data-bloom-cover": !contained,
      "data-still": t.speed === 0 || centered,
      "data-align": centered ? "center" : null,
    });
    this.style.setProperty("--af-blink", t.blink);
    this.style.setProperty("--af-scroll", t.scroll);

    if (opened || ["variant", "word", "jp", "tag", "align"].some((k) => changed.has(k))) {
      this.replaceChildren(...this.#body(variant, word, jp, tag, centered));
    }

    // closes itself after `duration`
    if (opened || changed.has("duration")) {
      this.#stopTimer();
      if (this.duration) this.#timer = setTimeout(() => this.#done("duration"), this.duration);
    }

    // full screen, it behaves like the Emergency overlay: the page behind it
    // holds still and Escape dismisses it early
    if (contained) this.#leaveScreen();
    else if (!this.#releaseScreen) this.#takeScreen();
  }

  #body(variant, word, jp, tag, centered) {
    const words = () =>
      times(centered ? 1 : 6, () => h("span", { class: "eva-af-word", "data-bloom": "text" }, word));
    const plates = (n) => times(n, () => h("span", { class: "eva-af-plate", "data-bloom": "text" }, jp));
    const track = () => h("div", { class: "eva-af-track" }, words());

    if (variant === "emergency") {
      const row = (side, dir) =>
        h(
          "div",
          { class: `eva-af-row eva-af-row-${side}` },
          h("div", { class: "eva-af-chev eva-af-blinker", "data-dir": dir }),
          h("div", { class: "eva-af-plates eva-af-drift-r" }, plates(8)),
        );
      return [row("top", "up"), h("div", { class: "eva-af-band", "data-bloom": "" }, track()), row("bot", "down")];
    }

    if (variant === "danger") {
      const corner = (at) => h("span", { class: "eva-af-tag eva-af-blinker", "data-corner": at }, tag);
      const solo = () => h("div", { class: "eva-af-plates eva-af-plates-solo" }, plates(1));
      return [
        corner("tl"),
        solo(),
        // the word blinks on the beat while its track scrolls: two elements,
        // so neither animation overrides the other
        h("div", { class: "eva-af-band", "data-bloom": "" }, h("div", { class: "eva-af-blinker" }, track())),
        solo(),
        corner("br"),
      ];
    }

    const tape = () =>
      h(
        "div",
        { class: "eva-af-tape", "data-dir": "in", "data-bloom": "" },
        h("span", { class: "eva-af-diamond", "data-bloom": "" }),
      );
    return [
      tape(),
      h(
        "div",
        { class: "eva-af-band", "data-bloom": "" },
        h("div", { class: "eva-af-fader" }, track()),
        h(
          "div",
          { class: "eva-af-caution", "aria-hidden": "true" },
          h("span", { class: "eva-af-caution-bar", "data-bloom": "" }),
          h("span", { class: "eva-af-caution-tag", "data-bloom": "text" }, tag),
        ),
      ),
      tape(),
    ];
  }

  #done(reason) {
    if (this.emit("done", { reason }, { cancelable: true })) this.open = false;
  }

  #stopTimer() {
    clearTimeout(this.#timer);
    this.#timer = 0;
  }

  #takeScreen() {
    const root = document.documentElement;
    const prev = root.style.overflow;
    root.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") this.#done("escape");
    };
    window.addEventListener("keydown", onKey);
    // the top layer keeps the card above everything and clear of any
    // transformed or clipped ancestor; without it the card is position: fixed
    this.setAttribute("popover", "manual");
    try {
      this.showPopover();
    } catch {
      this.removeAttribute("popover");
    }
    this.#releaseScreen = () => {
      root.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      try {
        if (this.matches(":popover-open")) this.hidePopover();
      } catch {
        // already out of the top layer
      }
      this.removeAttribute("popover");
    };
  }

  #leaveScreen() {
    const release = this.#releaseScreen;
    this.#releaseScreen = null;
    if (release) release();
  }
}

define("eva-alert-flash", EvaAlertFlash);
