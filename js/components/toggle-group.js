// <eva-toggle-group>: a set of pressed/unpressed buttons sharing one value.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <eva-toggle-group multiple aria-label="Active channels">
//     <button class="eva-toggle" value="01" aria-pressed="true">01 AMYGDALA</button>
//     <button class="eva-toggle" value="02">02 HIPPOCAMPUS</button>
//   </eva-toggle-group>
//
// The buttons are the author's own light-DOM children; `aria-pressed` on each
// is the state. The group is one tab stop: arrow keys, Home and End move focus
// between toggles without pressing them, Space or Enter presses.
//
// Attributes: multiple, deselectable ("false" keeps one toggle pressed in
// single mode), loop ("false" stops arrow keys at the ends), orientation
// (horizontal|vertical), disabled, value (initial pressed values: a JSON array
// or a comma-separated list; overrides aria-pressed in the markup).
// Property: value (string[], in document order; assignable).
// Methods: toggle(value), focus(value?).
// Event: eva-change, detail { value: string[] }, when the user changes it.
//
// A toggle with `disabled` is skipped; one with aria-disabled="true" stays
// reachable with the arrow keys but ignores presses.

import { EvaElement, define } from "../core/element.js";

/** Parse a value attribute: a JSON array, or a comma-separated list. */
export function parseValues(raw) {
  if (Array.isArray(raw)) return raw.map(String);
  if (raw === null || raw === undefined) return [];
  const text = String(raw).trim();
  if (!text) return [];
  if (text.startsWith("[")) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      // fall through to the list form
    }
  }
  return text.split(",").map((part) => part.trim()).filter(Boolean);
}

const valueOf = (toggle) => toggle.getAttribute("value") ?? toggle.textContent.trim();
const isPressed = (toggle) => toggle.getAttribute("aria-pressed") === "true";
const isInert = (toggle) => toggle.disabled === true || toggle.getAttribute("aria-disabled") === "true";

export class EvaToggleGroup extends EvaElement {
  static props = {
    multiple: { type: Boolean },
    deselectable: { type: String, default: "true" },
    loop: { type: String, default: "true" },
    orientation: { type: String, default: "horizontal" },
    disabled: { type: Boolean },
  };

  #tabStop = null;

  /** The group's toggles, in document order. */
  get toggles() {
    return [...this.querySelectorAll(".eva-toggle")].filter((t) => t.closest("eva-toggle-group") === this);
  }

  /** Pressed values, in document order. */
  get value() {
    return this.toggles.filter(isPressed).map(valueOf);
  }

  set value(next) {
    this.#apply(parseValues(next));
  }

  mount() {
    this.classList.add("eva-toggle-group");
    if (!this.hasAttribute("role")) this.setAttribute("role", "group");
    if (this.hasAttribute("value")) this.#apply(parseValues(this.getAttribute("value")));
    else this.#apply(this.value);

    this.listen(this, "click", (event) => {
      const toggle = this.#toggleFrom(event.target);
      if (toggle) this.#press(toggle);
    });
    this.listen(this, "keydown", (event) => this.#onKey(event));
    this.listen(this, "focusin", (event) => {
      const toggle = this.#toggleFrom(event.target);
      if (toggle) this.#setTabStop(toggle);
    });

    // toggles added or removed later join the roving tab order
    const mo = new MutationObserver(() => this.#sync());
    mo.observe(this, { childList: true, subtree: true });
    this.cleanup(() => mo.disconnect());
  }

  render(changed) {
    if (changed.has("multiple") && !this.multiple) this.#apply(this.value);
    this.dataset.orientation = this.orientation === "vertical" ? "vertical" : "horizontal";
    this.toggleAttribute("data-disabled", this.disabled);
    if (this.disabled) this.setAttribute("aria-disabled", "true");
    else this.removeAttribute("aria-disabled");
    this.#sync();
  }

  /**
   * Press the toggle with this value, or unpress it if it is pressed, as a
   * user would. Returns false when the press was refused.
   */
  toggle(value) {
    const toggle = this.toggles.find((t) => valueOf(t) === String(value));
    return toggle ? this.#press(toggle) : false;
  }

  /** Focus the toggle with this value, or the one holding the tab stop. */
  focus(value) {
    const toggles = this.toggles;
    const target = value === undefined ? this.#currentStop(toggles) : toggles.find((t) => valueOf(t) === String(value));
    if (target) HTMLElement.prototype.focus.call(target);
  }

  #toggleFrom(node) {
    const toggle = node instanceof Element ? node.closest(".eva-toggle") : null;
    return toggle && toggle.closest("eva-toggle-group") === this ? toggle : null;
  }

  // Set which toggles are pressed; single mode keeps only the first match.
  #apply(values) {
    const want = new Set(values);
    let taken = false;
    for (const toggle of this.toggles) {
      const on = want.has(valueOf(toggle)) && (this.multiple || !taken);
      if (on) taken = true;
      toggle.setAttribute("aria-pressed", on ? "true" : "false");
      toggle.toggleAttribute("data-pressed", on);
    }
  }

  #press(toggle) {
    if (this.disabled || isInert(toggle)) return false;
    const pressed = isPressed(toggle);
    let next;
    if (this.multiple) {
      next = pressed ? this.value.filter((v) => v !== valueOf(toggle)) : [...this.value, valueOf(toggle)];
    } else if (pressed) {
      if (this.deselectable === "false") return false;
      next = [];
    } else {
      next = [valueOf(toggle)];
    }
    this.#apply(next);
    this.emit("change", { value: this.value });
    return true;
  }

  #onKey(event) {
    const toggle = this.#toggleFrom(event.target);
    if (!toggle || event.altKey || event.ctrlKey || event.metaKey) return;
    const vertical = this.orientation === "vertical";
    const rtl = getComputedStyle(this).direction === "rtl";
    const prevKey = vertical ? "ArrowUp" : rtl ? "ArrowRight" : "ArrowLeft";
    const nextKey = vertical ? "ArrowDown" : rtl ? "ArrowLeft" : "ArrowRight";

    const reachable = this.toggles.filter((t) => !t.disabled);
    const at = reachable.indexOf(toggle);
    let to = -1;
    if (event.key === nextKey) to = at + 1;
    else if (event.key === prevKey) to = at - 1;
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = reachable.length - 1;
    else return;

    event.preventDefault();
    if (to < 0 || to >= reachable.length) {
      if (this.loop === "false") return;
      to = (to + reachable.length) % reachable.length;
    }
    const target = reachable[to];
    if (target && target !== toggle) {
      this.#setTabStop(target);
      target.focus();
    }
  }

  // Tab enters on the last focused toggle, else the first pressed, else the first.
  #currentStop(toggles) {
    const reachable = toggles.filter((t) => !t.disabled);
    if (this.#tabStop && reachable.includes(this.#tabStop)) return this.#tabStop;
    return reachable.find(isPressed) ?? reachable[0] ?? null;
  }

  #setTabStop(toggle) {
    this.#tabStop = toggle;
    this.#sync();
  }

  #sync() {
    const toggles = this.toggles;
    const stop = this.#currentStop(toggles);
    for (const toggle of toggles) {
      if (!toggle.hasAttribute("aria-pressed")) toggle.setAttribute("aria-pressed", "false");
      if (toggle.localName === "button" && !toggle.hasAttribute("type")) toggle.setAttribute("type", "button");
      const tabindex = toggle === stop ? "0" : "-1";
      if (toggle.getAttribute("tabindex") !== tabindex) toggle.setAttribute("tabindex", tabindex);
    }
  }
}

define("eva-toggle-group", EvaToggleGroup);
