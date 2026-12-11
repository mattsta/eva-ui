// Optional polish for the customizable native select.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <select class="eva-select-trigger" name="unit" aria-label="Assigned unit">
//     <button><selectedcontent></selectedcontent></button>
//     <option class="eva-select-item" value="kestrel-04" selected>
//       <span class="eva-select-text">UNIT KESTREL-04</span>
//       <span class="eva-select-jp">四号機</span>
//     </option>
//   </select>
//
// The select works without this module: it is a real <select>, so the
// keyboard, typeahead, form submission, validation and the `change` / `input`
// events are the browser's. The module only adds what CSS cannot:
//
// - one highlight in the open list. The pointer moves focus to the option
//   under it, and while the arrow keys are in use a resting pointer does not
//   keep a second option lit (the select carries data-eva-keyboard meanwhile).
// - the "select" sound cue on change, when sound is enabled.

import { playSfx } from "../core/sfx.js";

const SELECT = "select.eva-select-trigger";
const MOVES = new Set(["ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);

function onPointerMove(event) {
  const option = event.target instanceof Element ? event.target.closest("option") : null;
  const select = option?.closest(SELECT);
  if (!select) return;
  select.removeAttribute("data-eva-keyboard");
  if (!option.disabled && document.activeElement !== option) option.focus({ preventScroll: true });
}

function onKeyDown(event) {
  if (!MOVES.has(event.key) || !(event.target instanceof Element)) return;
  event.target.closest(SELECT)?.setAttribute("data-eva-keyboard", "");
}

function onChange(event) {
  if (event.target instanceof Element && event.target.matches(SELECT)) playSfx("select");
}

if (typeof document !== "undefined" && !document.__evaSelect) {
  document.__evaSelect = true;
  document.addEventListener("pointermove", onPointerMove);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("change", onChange);
}
