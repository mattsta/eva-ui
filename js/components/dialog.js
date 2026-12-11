// Dialog behaviour for native <dialog class="eva-dialog"> elements.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <button class="eva-btn" commandfor="cfg" command="show-modal">OPEN</button>
//   <dialog id="cfg" class="eva-dialog" closedby="any" aria-labelledby="cfg-t">
//     <div class="eva-dialog-inner">
//       <h2 id="cfg-t" class="eva-dialog-title">CONFIGURATION</h2>
//       <button class="eva-btn" commandfor="cfg" command="close">CLOSE</button>
//     </div>
//   </dialog>
//
// The markup above needs no script where invoker commands and `closedby` are
// supported. Importing this module makes it work everywhere, and adds two
// attribute triggers that do not depend on either feature:
//
//   data-eva-open="#id"   open the dialog (showModal) or popover it points at
//   data-eva-close        close the nearest dialog or popover; with a value,
//                         the one the selector points at. A button's `value`
//                         becomes the dialog's returnValue.
//   data-eva-modal="false"  with data-eva-open: open the dialog non-modally
//
// An alert dialog is the same element with role="alertdialog" and no
// `closedby` attribute: Escape closes it, a press outside does not.
//
// A dialog that opens with the focus in a text field selects the field's text.
//
// Events are the native ones: `toggle`, `cancel` and `close` on the dialog.

const hasDocument = typeof document !== "undefined";
const hasCommands = hasDocument && "commandForElement" in HTMLButtonElement.prototype;
const hasClosedBy = hasDocument && "closedBy" in HTMLDialogElement.prototype;

function resolve(target) {
  if (typeof target !== "string") return target || null;
  try {
    return document.querySelector(target);
  } catch {
    return document.getElementById(target.replace(/^#/, ""));
  }
}

/**
 * Open a dialog. `target` is an element or a selector.
 * @param {Element|string} target
 * @param {{ modal?: boolean }} [options] modal defaults to true
 * @returns {HTMLDialogElement|null}
 */
export function openDialog(target, { modal = true } = {}) {
  const dialog = resolve(target);
  if (!(dialog instanceof HTMLDialogElement)) return null;
  if (!dialog.open) {
    if (modal) dialog.showModal();
    else dialog.show();
  }
  return dialog;
}

/**
 * Close a dialog, optionally setting its returnValue.
 * @param {Element|string} target
 * @param {string} [returnValue]
 */
export function closeDialog(target, returnValue) {
  const dialog = resolve(target);
  if (!(dialog instanceof HTMLDialogElement) || !dialog.open) return null;
  if (returnValue === undefined) dialog.close();
  else dialog.close(returnValue);
  return dialog;
}

// Ask a dialog to close the way Escape does: fires `cancel`, which a page can
// prevent, and only then closes.
function requestClose(dialog, returnValue) {
  if (typeof dialog.requestClose === "function") {
    dialog.requestClose(returnValue);
    return;
  }
  const ok = dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
  if (ok) closeDialog(dialog, returnValue);
}

function runCommand(command, target, source) {
  const value = source.value || undefined;
  switch (command) {
    case "show-modal":
      openDialog(target);
      break;
    case "close":
      closeDialog(target, value);
      break;
    case "request-close":
      if (target instanceof HTMLDialogElement && target.open) requestClose(target, value);
      break;
    case "show-popover":
      if (target.hasAttribute("popover")) target.showPopover({ source });
      break;
    case "hide-popover":
      if (target.hasAttribute("popover")) target.hidePopover();
      break;
    case "toggle-popover":
      if (target.hasAttribute("popover")) target.togglePopover({ source });
      break;
    default:
  }
}

function onClick(event) {
  if (event.defaultPrevented || !(event.target instanceof Element)) return;

  const opener = event.target.closest("[data-eva-open]");
  if (opener && !opener.disabled) {
    const target = resolve(opener.getAttribute("data-eva-open"));
    if (target instanceof HTMLDialogElement) openDialog(target, { modal: opener.getAttribute("data-eva-modal") !== "false" });
    else if (target?.hasAttribute("popover")) target.showPopover({ source: opener });
    return;
  }

  const closer = event.target.closest("[data-eva-close]");
  if (closer && !closer.disabled) {
    const selector = closer.getAttribute("data-eva-close");
    const target = selector ? resolve(selector) : closer.closest("dialog, [popover]");
    if (target instanceof HTMLDialogElement) closeDialog(target, closer.value || undefined);
    else if (target?.hasAttribute("popover") && target.matches(":popover-open")) target.hidePopover();
    return;
  }

  // invoker commands, for browsers that do not run them natively
  if (!hasCommands) {
    const invoker = event.target.closest("button[commandfor][command]");
    if (invoker && !invoker.disabled) {
      const target = document.getElementById(invoker.getAttribute("commandfor"));
      if (target) runCommand(invoker.getAttribute("command"), target, invoker);
    }
  }
}

// closedby="any" for browsers without it: a press that starts and ends on the
// backdrop closes the dialog. Presses inside land on the dialog's children, or
// on its own box, which the coordinates rule out.
let pressedBackdrop = null;

function onBackdrop(dialog, event) {
  if (!(dialog instanceof HTMLDialogElement) || !dialog.matches(":modal")) return false;
  if (dialog.getAttribute("closedby") !== "any") return false;
  const r = dialog.getBoundingClientRect();
  return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
}

function onPointerDown(event) {
  pressedBackdrop = onBackdrop(event.target, event) ? event.target : null;
}

function onBackdropClick(event) {
  const dialog = pressedBackdrop;
  pressedBackdrop = null;
  if (dialog && dialog === event.target && onBackdrop(dialog, event)) requestClose(dialog);
}

// When a dialog opens with the focus in a text field, its text is selected,
// so typing replaces it.
function onToggle(event) {
  const dialog = event.target;
  if (!(dialog instanceof HTMLDialogElement) || !dialog.classList.contains("eva-dialog")) return;
  if (event.newState !== "open") return;
  const field = document.activeElement;
  if (field instanceof HTMLInputElement && dialog.contains(field) && typeof field.select === "function") {
    try {
      field.select();
    } catch {
      /* not a text field */
    }
  }
}

if (hasDocument && !document.__evaDialog) {
  document.__evaDialog = true;
  document.addEventListener("click", onClick);
  document.addEventListener("toggle", onToggle, true);
  if (!hasClosedBy) {
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("click", onBackdropClick);
  }
}
