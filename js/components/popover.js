// Popover placement for browsers without CSS anchor positioning.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <button class="eva-btn" popovertarget="k4">INSPECT ▾</button>
//   <div id="k4" popover class="eva-popover" role="dialog" aria-labelledby="k4-t">
//     <div class="eva-pop-jp">胸部核隔壁</div>
//     <h3 id="k4-t" class="eva-pop-title">K4-05</h3>
//     <p class="eva-pop-desc">…</p>
//   </div>
//
// Opening, closing, light dismiss, Escape and focus return are the browser's.
// Where `position-area` is supported the stylesheet places the popover against
// its invoker and this module does nothing. Elsewhere it places an opening
// .eva-popover next to the element that invoked it and follows it on scroll
// and resize.
//
// Placement attributes on the popover: data-side (top | bottom | left | right,
// default bottom), data-align (start | center | end, default center). The gap
// is the --eva-side-offset custom property (default 8px).

const hasDocument = typeof document !== "undefined";

/** True when the stylesheet can place popovers by itself. */
export const supportsAnchorPositioning =
  hasDocument && typeof CSS !== "undefined" && CSS.supports("position-area: bottom");

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/**
 * Place a top-layer element next to an anchor, in viewport coordinates.
 * Flips to the opposite side when the preferred one does not fit, then keeps
 * the element inside the viewport.
 * @param {HTMLElement} el
 * @param {Element} anchor
 * @param {{ side?: string, align?: string, offset?: number }} [options]
 * @returns {string} the side used
 */
export function placePopover(el, anchor, options = {}) {
  const fromVar = parseFloat(getComputedStyle(el).getPropertyValue("--eva-side-offset"));
  const offset = options.offset ?? (Number.isFinite(fromVar) ? fromVar : 8);
  const align = options.align || el.getAttribute("data-align") || "center";
  let side = options.side || el.getAttribute("data-side") || "bottom";

  el.style.inset = "auto";
  el.style.margin = "0";
  const a = anchor.getBoundingClientRect();
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const pad = 4;

  const room = { top: a.top, bottom: vh - a.bottom, left: a.left, right: vw - a.right };
  const need = side === "top" || side === "bottom" ? h + offset : w + offset;
  const opposite = { top: "bottom", bottom: "top", left: "right", right: "left" }[side];
  if (room[side] < need && room[opposite] > room[side]) side = opposite;

  const along = (start, size, length) =>
    align === "start" ? start : align === "end" ? start + size - length : start + (size - length) / 2;

  let left;
  let top;
  if (side === "top" || side === "bottom") {
    left = along(a.left, a.width, w);
    top = side === "top" ? a.top - h - offset : a.bottom + offset;
  } else {
    top = along(a.top, a.height, h);
    left = side === "left" ? a.left - w - offset : a.right + offset;
  }
  el.style.left = `${Math.round(clamp(left, pad, vw - w - pad))}px`;
  el.style.top = `${Math.round(clamp(top, pad, vh - h - pad))}px`;
  el.style.transformOrigin = { top: "bottom center", bottom: "top center", left: "right center", right: "left center" }[side];
  return side;
}

/**
 * Keep `el` placed against `anchor` until the returned function is called.
 * @returns {() => void}
 */
export function followAnchor(el, anchor, options) {
  const update = () => placePopover(el, anchor, options);
  update();
  window.addEventListener("scroll", update, { capture: true, passive: true });
  window.addEventListener("resize", update);
  return () => {
    window.removeEventListener("scroll", update, { capture: true });
    window.removeEventListener("resize", update);
  };
}

const following = new WeakMap();

function invokerOf(popover, event) {
  if (event.source instanceof Element) return event.source;
  if (!popover.id) return null;
  const id = CSS.escape(popover.id);
  return document.querySelector(`[popovertarget="${id}"], [commandfor="${id}"], [data-eva-open="#${id}"]`);
}

function onToggle(event) {
  const popover = event.target;
  if (!(popover instanceof HTMLElement) || !popover.matches(".eva-popover[popover]")) return;
  following.get(popover)?.();
  following.delete(popover);
  if (event.newState !== "open") return;
  const anchor = invokerOf(popover, event);
  if (anchor) following.set(popover, followAnchor(popover, anchor));
}

if (hasDocument && !supportsAnchorPositioning && !document.__evaPopover) {
  document.__evaPopover = true;
  // toggle does not bubble; beforetoggle runs before the popover has a box
  document.addEventListener("toggle", onToggle, true);
}
