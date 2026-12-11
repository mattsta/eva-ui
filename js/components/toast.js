// Toasts ("telops"): static .eva-toast markup, plus showToast() and a
// floating stack for notifications raised from script.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
// Static markup needs no script:
//
//   <div class="eva-toast" data-variant="emergency" role="status">
//     <span class="eva-toast-jp">非常事態</span>
//     <span class="eva-toast-msg">SYNC EXCEEDS 400%</span>
//     <button type="button" class="eva-toast-x" aria-label="Dismiss notification">×</button>
//   </div>
//
// With this module loaded, a click on any .eva-toast-x removes its toast, and
//
//   showToast({ jp: "冷却完了", message: "COOLANT FLOOD COMPLETE", variant: "mint" })
//
// adds one to a stack. The default stack is a fixed region in the top right
// corner, created on first use inside the page's .eva-shell so the theme
// applies; it is a manual popover, so it sits above dialogs. Pass `container`
// to use your own .eva-toast-stack instead.
//
// A removed toast dispatches `eva-dismiss` (bubbles), detail { reason } where
// reason is "timeout", "user", "overflow" or "api".

import { h } from "../core/dom.js";
import { playSfx } from "../core/sfx.js";

const hasDocument = typeof document !== "undefined";
const regions = new WeakMap();

/**
 * The floating stack of a shell, created on first use.
 * @param {Element|null} [shell] defaults to the first .eva-shell in the page
 * @param {string} [position] top-right (default), top-left, top-center,
 *   bottom-right, bottom-left or bottom-center
 * @returns {HTMLElement}
 */
export function toastRegion(shell, position) {
  const root = shell || document.querySelector(".eva-shell") || document.body;
  let region = regions.get(root);
  if (!region || !region.isConnected) {
    region = h("div", {
      class: "eva-toast-stack eva-toast-region",
      role: "region",
      "aria-label": "Notifications",
      "aria-live": "polite",
      popover: "manual",
    });
    root.append(region);
    regions.set(root, region);
  }
  if (position) region.setAttribute("data-position", position);
  return region;
}

// A popover opened later sits above earlier top-layer elements, so when
// anything else is in the top layer the region is re-opened to go above it.
function raise(region) {
  if (!region.hasAttribute("popover")) return;
  try {
    if (region.matches(":popover-open")) {
      if (document.querySelectorAll("dialog:modal, :popover-open").length === 1) return;
      region.hidePopover();
    }
    region.showPopover();
  } catch {
    // not connected, or the popover API is missing: the region stays in flow
  }
}

/**
 * Remove a toast. It leaves at once: telops cut out, they do not fade.
 * @param {Element} toast
 * @param {string} [reason]
 */
export function dismissToast(toast, reason = "api") {
  if (!toast || !toast.isConnected) return;
  toast.__evaStop?.();
  toast.dispatchEvent(new CustomEvent("eva-dismiss", { detail: { reason }, bubbles: true }));
  const region = toast.parentElement;
  toast.remove();
  if (region?.classList.contains("eva-toast-region") && !region.children.length && region.matches(":popover-open")) {
    region.hidePopover();
  }
}

/**
 * Show a toast.
 * @param {object} options
 * @param {string|Node} options.message the telop text
 * @param {string} [options.jp] the kanji tag before the message
 * @param {"amber"|"mint"|"emergency"} [options.variant] default "amber"
 * @param {number} [options.duration] ms before it leaves; 0 keeps it until
 *   dismissed. Default 5000. Paused while hovered or focused.
 * @param {"status"|"alert"} [options.role] default "alert" for the emergency
 *   variant, otherwise "status"
 * @param {boolean} [options.dismissible] show the × button. Default true.
 * @param {number} [options.max] toasts kept in the stack. Default 3.
 * @param {Element} [options.container] a stack to add to instead of the
 *   floating region
 * @param {Element} [options.shell] the .eva-shell that owns the region
 * @param {string} [options.position] see toastRegion()
 * @returns {{ element: HTMLElement, dismiss: () => void }}
 */
export function showToast(options = {}) {
  const opts = typeof options === "string" ? { message: options } : options;
  const {
    message = "",
    jp,
    variant = "amber",
    duration = 5000,
    role = variant === "emergency" ? "alert" : "status",
    dismissible = true,
    max = 3,
    container,
    shell,
    position,
  } = opts;

  const stack = container || toastRegion(shell, position);
  const toast = h(
    "div",
    { class: "eva-toast", "data-variant": variant, role, "aria-atomic": "true" },
    jp && h("span", { class: "eva-toast-jp" }, jp),
    h("span", { class: "eva-toast-msg" }, message),
    dismissible && h("button", { type: "button", class: "eva-toast-x", "aria-label": "Dismiss notification" }, "×"),
  );

  // without the kanji tag the message takes the first column
  if (!jp) toast.style.gridTemplateColumns = "1fr auto";

  // the newest telop goes on top; the oldest leave when the stack is full
  stack.prepend(toast);
  const live = [...stack.children].filter((el) => el.classList.contains("eva-toast"));
  for (const old of live.slice(Math.max(1, max))) dismissToast(old, "overflow");
  if (!container) raise(stack);

  playSfx(variant === "emergency" ? "alert" : "confirm");

  if (duration > 0) {
    let timer = 0;
    let left = duration;
    let since = 0;
    const start = () => {
      clearTimeout(timer);
      since = performance.now();
      timer = setTimeout(() => dismissToast(toast, "timeout"), left);
    };
    const pause = () => {
      clearTimeout(timer);
      left = Math.max(400, left - (performance.now() - since));
    };
    toast.addEventListener("pointerenter", pause);
    toast.addEventListener("pointerleave", start);
    toast.addEventListener("focusin", pause);
    toast.addEventListener("focusout", start);
    toast.__evaStop = () => clearTimeout(timer);
    start();
  }

  return { element: toast, dismiss: () => dismissToast(toast, "api") };
}

if (hasDocument && !document.__evaToast) {
  document.__evaToast = true;
  document.addEventListener("click", (event) => {
    const x = event.target instanceof Element ? event.target.closest(".eva-toast-x") : null;
    const toast = x?.closest(".eva-toast");
    if (toast) dismissToast(toast, "user");
  });
}
