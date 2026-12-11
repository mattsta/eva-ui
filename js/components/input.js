// Input clear button: behaviour for plain markup, no custom element.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <div class="eva-input-group">
//     <input class="eva-input" placeholder="ENTER CODE...">
//     <button type="button" class="eva-input-clear" aria-label="Clear code">CLR</button>
//   </div>
//
// Pressing the button empties the input and returns focus to it; Escape in a
// filled input of such a group does the same. The input fires its usual
// bubbling `input` and `change` events, plus `eva-clear`, which can be
// cancelled to keep the text. Importing this module once covers every group
// in the document, including ones added later.

const GROUP = ".eva-input-group";
const CLEAR = ".eva-input-clear";
const FIELD = "input.eva-input, textarea.eva-textarea";

/**
 * Empty the field of an input group, as its clear button would.
 * Returns false when there was nothing to clear or a listener cancelled it.
 */
export function clearInput(field) {
  if (!field || field.disabled || field.readOnly || field.value === "") return false;
  const go = field.dispatchEvent(new CustomEvent("eva-clear", { bubbles: true, composed: true, cancelable: true }));
  if (!go) return false;
  field.value = "";
  field.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function onClick(event) {
  const button = event.target instanceof Element ? event.target.closest(CLEAR) : null;
  const field = button?.closest(GROUP)?.querySelector(FIELD);
  if (!field || button.disabled) return;
  clearInput(field);
  field.focus();
}

function onKeydown(event) {
  if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
  const field = event.target instanceof Element && event.target.matches(FIELD) ? event.target : null;
  if (!field || !field.closest(GROUP)?.querySelector(CLEAR)) return;
  if (clearInput(field)) event.preventDefault();
}

if (typeof document !== "undefined" && !document.__evaInputClear) {
  document.__evaInputClear = true;
  document.addEventListener("click", onClick);
  document.addEventListener("keydown", onKeydown);
}
