// <eva-status-plate>: a state badge. An outlined plate whose colour follows
// its tone; the alert tone fills it. Announces changes politely by default.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <eva-status-plate tone="warn" label="LAGGING"></eva-status-plate>
//
// Attributes: tone (neutral|ok|warn|alert), label (defaults to a word for the
// tone; label="" hides it), label-jp (secondary text in the accent face),
// live (role="status" with aria-live="polite"; live="false" for a static badge).

import { EvaElement, define } from "../core/element.js";
import { h, setAttrs } from "../core/dom.js";

/** the word shown for each tone when no label is given */
export const STATUS_PLATE_LABELS = {
  neutral: "STANDBY",
  ok: "NOMINAL",
  warn: "WARNING",
  alert: "ALERT",
};

export class EvaStatusPlate extends EvaElement {
  static props = {
    tone: { type: String, default: "neutral" },
    label: { type: String, default: null },
    labelJp: { type: String, default: null },
    // not a Boolean prop: it defaults to on, and `el.live = false` must stick
    live: { type: "flag", default: true },
  };

  mount() {
    this.classList.add("eva-sync-plate", "eva-sync-part");
  }

  render() {
    const { tone, label, labelJp } = this;
    const live = this.live !== false && this.live !== "false";
    const text = label === null ? (STATUS_PLATE_LABELS[tone] ?? "") : label;
    this.dataset.tone = tone;
    setAttrs(this, { role: live ? "status" : null, "aria-live": live ? "polite" : null });
    const next = [text, labelJp !== null && text !== "" && " ", labelJp !== null && h("i", null, labelJp)].filter((c) => c !== false && c !== "");
    // leave the DOM alone when nothing changed, so a live region is not re-announced
    const now = [...this.childNodes].map((n) => n.textContent).join("\u0000");
    if (now !== next.map((c) => (typeof c === "string" ? c : c.textContent)).join("\u0000")) this.replaceChildren(...next);
  }
}

define("eva-status-plate", EvaStatusPlate);
