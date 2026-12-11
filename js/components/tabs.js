// <eva-tabs>: the WAI-ARIA tabs pattern over author markup.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <eva-tabs class="eva-tabs" value="anatomy">
//     <div class="eva-tablist" aria-label="Monitor feed tabs">
//       <button class="eva-tab" data-value="anatomy">01 ANATOMY</button>
//       <button class="eva-tab" data-value="harmonics">02 HARMONICS</button>
//     </div>
//     <div class="eva-tabpanel" data-value="anatomy">…</div>
//     <div class="eva-tabpanel" data-value="harmonics">…</div>
//   </eva-tabs>
//
// The element adds the roles, ids, aria-selected / aria-controls /
// aria-labelledby, the roving tabindex and `hidden` on inactive panels.
// Tabs and panels pair by data-value, or by position when it is absent.
//
// Attributes: value (the active tab; defaults to the tab marked
// aria-selected="true", else the first enabled one), orientation
// (horizontal | vertical), activation (automatic | manual).
// Keyboard: arrow keys along the orientation (wrapping), Home, End. With
// automatic activation moving focus selects; with manual, Enter or Space does.
// A tab with aria-disabled="true" can be focused but not selected; a
// `disabled` button is skipped.
// Event: eva-change, detail { value }, when the user changes the tab.
// Method: refresh(), after adding or removing tabs or panels.

import { EvaElement, define } from "../core/element.js";
import { nextId } from "../core/dom.js";
import { playSfx } from "../core/sfx.js";

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]), details > summary';

const isDisabled = (tab) => tab.disabled === true || tab.getAttribute("aria-disabled") === "true";

export class EvaTabs extends EvaElement {
  static props = {
    value: { type: String, default: "" },
    orientation: { type: String, default: "horizontal" },
    activation: { type: String, default: "automatic" },
  };

  #active = "";

  mount() {
    this.classList.add("eva-tabs");
    this.listen(this, "click", (e) => this.#onClick(e));
    this.listen(this, "keydown", (e) => this.#onKeyDown(e));
    // defined before the children were parsed: wire up once they exist
    if (document.readyState === "loading" && !this.#tabs().length) {
      this.listen(document, "DOMContentLoaded", () => this.refresh(), { once: true });
    }
  }

  render() {
    this.refresh();
  }

  // parts that belong to this element and not to a nested <eva-tabs>
  #own(selector) {
    return [...this.querySelectorAll(selector)].filter((el) => el.closest("eva-tabs") === this);
  }
  #tabs() {
    return this.#own('.eva-tab, [role="tab"]');
  }
  #panels() {
    return this.#own('.eva-tabpanel, [role="tabpanel"]');
  }
  #valueOf(tab, index) {
    return tab.getAttribute("data-value") ?? String(index);
  }

  /** Re-read the tabs and panels and bring their attributes up to date. */
  refresh() {
    const tabs = this.#tabs();
    const panels = this.#panels();
    if (!tabs.length) return;
    const vertical = this.orientation === "vertical";

    const list = this.#own('.eva-tablist, [role="tablist"]')[0];
    if (list) {
      list.setAttribute("role", "tablist");
      if (vertical) list.setAttribute("aria-orientation", "vertical");
      else list.removeAttribute("aria-orientation");
    }

    const values = tabs.map((tab, i) => this.#valueOf(tab, i));
    let active = this.value;
    if (!values.includes(active)) {
      const marked = tabs.findIndex((t) => t.getAttribute("aria-selected") === "true");
      const firstEnabled = tabs.findIndex((t) => !isDisabled(t));
      active = values[marked >= 0 ? marked : Math.max(0, firstEnabled)];
    }
    this.#active = active;

    tabs.forEach((tab, i) => {
      const selected = values[i] === active;
      if (!tab.id) tab.id = nextId("eva-tab");
      tab.setAttribute("role", "tab");
      if (tab instanceof HTMLButtonElement && !tab.hasAttribute("type")) tab.type = "button";
      tab.setAttribute("aria-selected", String(selected));
      tab.toggleAttribute("data-selected", selected);
      tab.tabIndex = selected ? 0 : -1;
    });

    panels.forEach((panel, i) => {
      const value = panel.getAttribute("data-value") ?? String(i);
      const tab = tabs[values.indexOf(value)];
      if (!panel.id) panel.id = nextId("eva-tabpanel");
      panel.setAttribute("role", "tabpanel");
      if (tab) {
        panel.setAttribute("aria-labelledby", tab.id);
        tab.setAttribute("aria-controls", panel.id);
      }
      const selected = value === active;
      panel.hidden = !selected;
      panel.toggleAttribute("data-selected", selected);
      // a panel is a tab stop only when nothing inside it is
      if (selected && !panel.querySelector(FOCUSABLE)) panel.tabIndex = 0;
      else panel.removeAttribute("tabindex");
    });
  }

  /** The value of the tab that is showing. */
  get activeValue() {
    return this.#active;
  }

  /** Select a tab as the user would: updates `value`, emits eva-change. */
  select(value) {
    if (value === this.#active) return;
    this.value = value;
    this.refresh();
    playSfx("cut");
    this.emit("change", { value });
  }

  #onClick(event) {
    const tab = event.target instanceof Element ? event.target.closest('.eva-tab, [role="tab"]') : null;
    if (!tab || tab.closest("eva-tabs") !== this || isDisabled(tab)) return;
    const tabs = this.#tabs();
    this.select(this.#valueOf(tab, tabs.indexOf(tab)));
  }

  #onKeyDown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const tab = event.target instanceof Element ? event.target.closest('.eva-tab, [role="tab"]') : null;
    if (!tab || tab.closest("eva-tabs") !== this) return;
    // `disabled` buttons cannot take focus; aria-disabled tabs can
    const tabs = this.#tabs().filter((t) => t.disabled !== true);
    const at = tabs.indexOf(tab);
    if (at < 0) return;

    const vertical = this.orientation === "vertical";
    const rtl = getComputedStyle(this).direction === "rtl";
    const next = vertical ? "ArrowDown" : rtl ? "ArrowLeft" : "ArrowRight";
    const prev = vertical ? "ArrowUp" : rtl ? "ArrowRight" : "ArrowLeft";

    let to;
    if (event.key === next) to = (at + 1) % tabs.length;
    else if (event.key === prev) to = (at - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = tabs.length - 1;
    else return;

    event.preventDefault();
    const target = tabs[to];
    target.focus();
    if (this.activation !== "manual" && !isDisabled(target)) {
      this.select(this.#valueOf(target, this.#tabs().indexOf(target)));
    }
  }
}

define("eva-tabs", EvaTabs);
