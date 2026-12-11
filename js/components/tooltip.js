// Tooltips: show on hover (after a delay) and on keyboard focus, hide on
// leave, blur, press and Escape.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <button class="eva-btn" aria-describedby="tip-at">A.T. FIELD</button>
//   <div id="tip-at" class="eva-tooltip" role="tooltip" popover="hint">
//     Octagonal phase barrier.
//   </div>
//
// or, for plain text, let the module build the tooltip element:
//
//   <button class="eva-btn" data-eva-tooltip="Octagonal phase barrier.">A.T. FIELD</button>
//
// The tooltip is a popover, so it renders in the top layer. `popover="hint"`
// does not close other open popovers; browsers without it treat the value as
// "manual", which this module drives the same way.
//
// On the trigger: data-eva-delay (hover delay in ms, default 600).
// On the tooltip (or, with data-eva-tooltip, on the trigger): data-side
// (top | bottom | left | right, default top) and data-align (start | center |
// end). The gap is --eva-side-offset (default 8px).

import { nextId } from "../core/dom.js";
import { followAnchor, supportsAnchorPositioning } from "./popover.js";

const hasDocument = typeof document !== "undefined";
const ANCHOR = "--eva-tooltip-anchor";
const DEFAULT_DELAY = 600;
// time allowed to cross the gap between trigger and tooltip
const LEAVE_GRACE = 80;

const generated = new WeakMap();

/** @type {{ trigger: Element, tip: HTMLElement, stop?: () => void } | null} */
let current = null;
let pending = null;
let showTimer = 0;
let hideTimer = 0;
let lastAnchor = null;

function tipOf(trigger) {
  if (trigger.hasAttribute("data-eva-tooltip")) {
    const text = trigger.getAttribute("data-eva-tooltip");
    let tip = generated.get(trigger);
    if (!tip || !tip.isConnected) {
      if (!text) return null;
      tip = document.createElement("div");
      tip.className = "eva-tooltip";
      tip.id = nextId("eva-tooltip");
      tip.setAttribute("role", "tooltip");
      tip.setAttribute("popover", "hint");
      // in the shell, for the theme; not beside the trigger, where it would
      // disturb :last-child and sibling selectors
      (trigger.closest(".eva-shell") || document.body).append(tip);
      const ids = (trigger.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
      trigger.setAttribute("aria-describedby", [...ids, tip.id].join(" "));
      generated.set(trigger, tip);
    }
    tip.textContent = text;
    for (const name of ["data-side", "data-align"]) {
      if (trigger.hasAttribute(name)) tip.setAttribute(name, trigger.getAttribute(name));
      else tip.removeAttribute(name);
    }
    return tip;
  }
  for (const id of (trigger.getAttribute("aria-describedby") || "").split(/\s+/)) {
    const el = id && document.getElementById(id);
    if (el && el.classList.contains("eva-tooltip")) return el;
  }
  return null;
}

// the nearest ancestor-or-self of `node` that has a tooltip
function triggerOf(node) {
  let el = node instanceof Element ? node.closest("[data-eva-tooltip], [aria-describedby]") : null;
  while (el) {
    if (tipOf(el)) return el;
    el = el.parentElement?.closest("[data-eva-tooltip], [aria-describedby]") || null;
  }
  return null;
}

function releaseAnchor() {
  if (!lastAnchor) return;
  lastAnchor.el.style.anchorName = lastAnchor.previous;
  lastAnchor = null;
}

/** Show the tooltip of `trigger` now. */
export function showTooltip(trigger) {
  const tip = tipOf(trigger);
  if (!tip) return;
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  pending = null;
  if (current && current.trigger === trigger && tip.matches(":popover-open")) return;
  hideTooltip();
  if (!tip.hasAttribute("popover")) tip.setAttribute("popover", "hint");
  tip.removeAttribute("hidden");

  let stop;
  if (supportsAnchorPositioning) {
    // name the trigger as the anchor; restored once another tooltip opens
    releaseAnchor();
    lastAnchor = { el: trigger, previous: trigger.style.anchorName };
    trigger.style.anchorName = lastAnchor.previous ? `${lastAnchor.previous}, ${ANCHOR}` : ANCHOR;
    tip.style.positionAnchor = ANCHOR;
  }
  try {
    tip.showPopover();
  } catch {
    return;
  }
  if (!supportsAnchorPositioning) stop = followAnchor(tip, trigger, { side: tip.getAttribute("data-side") || "top" });
  current = { trigger, tip, stop };
}

/** Hide the open tooltip, if any. */
export function hideTooltip() {
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  pending = null;
  if (!current) return;
  const { tip, stop } = current;
  current = null;
  stop?.();
  if (tip.isConnected && tip.matches(":popover-open")) tip.hidePopover();
}

function schedule(trigger) {
  clearTimeout(hideTimer);
  if (current?.trigger === trigger || pending === trigger) return;
  clearTimeout(showTimer);
  pending = trigger;
  const raw = Number(trigger.getAttribute("data-eva-delay"));
  const delay = trigger.hasAttribute("data-eva-delay") && Number.isFinite(raw) ? raw : DEFAULT_DELAY;
  showTimer = setTimeout(() => {
    pending = null;
    if (trigger.isConnected) showTooltip(trigger);
  }, delay);
}

function scheduleHide() {
  clearTimeout(showTimer);
  pending = null;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hideTooltip, LEAVE_GRACE);
}

function onPointerOver(event) {
  if (event.pointerType === "touch") return;
  // staying over the open tooltip keeps it open
  if (current && current.tip.contains(event.target)) {
    clearTimeout(hideTimer);
    return;
  }
  const trigger = triggerOf(event.target);
  if (trigger) schedule(trigger);
}

function onPointerOut(event) {
  if (event.pointerType === "touch") return;
  const to = event.relatedTarget;
  const active = current?.trigger || pending;
  if (!active) return;
  if (to instanceof Node && (active.contains(to) || current?.tip.contains(to))) return;
  if (active.contains(event.target) || current?.tip.contains(event.target)) {
    // focus keeps a tooltip open after the pointer leaves
    if (current && current.trigger.matches(":focus-visible")) return;
    scheduleHide();
  }
}

function onFocusIn(event) {
  const trigger = triggerOf(event.target);
  if (trigger && trigger.matches(":focus-visible")) showTooltip(trigger);
}

function onFocusOut(event) {
  if (current && current.trigger.contains(event.target)) hideTooltip();
}

function onKeyDown(event) {
  if (event.key === "Escape" && (current || pending)) hideTooltip();
}

function onPointerDown(event) {
  if (!current && !pending) return;
  if (current && current.tip.contains(event.target)) return;
  hideTooltip();
}

if (hasDocument && !document.__evaTooltip) {
  document.__evaTooltip = true;
  document.addEventListener("pointerover", onPointerOver);
  document.addEventListener("pointerout", onPointerOut);
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("pointerdown", onPointerDown, true);
}
