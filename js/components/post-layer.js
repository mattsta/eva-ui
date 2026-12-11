// <eva-post-layer>: the WebGPU post layer for the Modern and Mono themes:
// grain, a gentle vignette and bloom from the marked instruments, so the page
// reads as a photograph of a screen.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <div class="eva-shell" data-theme="modern">
//     ...
//     <eva-post-layer></eva-post-layer>
//   </div>
//
// Opt-in: not part of js/eva.js. Place it as a direct child of `.eva-shell`.
// It is never drawn for the original family of themes. P switches it off and
// on (a clean frame for stills), `?post=0` or `?post=off` starts with it off.
// Without WebGPU, or once the device is lost, nothing is mounted and the page
// is untouched.
//
// What glows is marked in the page: see BLOOM_SOURCES in js/lib/post.js
// (`data-bloom`, `data-bloom-skip`, `data-bloom-occlude`, `data-bloom-cover`).
//
// Attributes: quiet (no console warning when the layer cannot start).
// Reflected: data-state = inactive | off | starting | running | unavailable | lost.
// Properties: state, message, on (read). Methods: toggle(force?), renderNow().
// Events: eva-state { state, message }, eva-report { kind, message }.

import { EvaElement, define } from "../core/element.js";
import { h } from "../core/dom.js";
import { onThemeChange, themeOf } from "../core/theme.js";
import { isPostMode, postEnabled } from "../lib/post.js";

let warned = false;
const warnOnce = (msg, detail) => {
  if (warned) return;
  warned = true;
  console.warn(`[eva-post] ${msg}; drawing the page without post-processing`, detail ?? "");
};

const isTyping = (t) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export class EvaPostLayer extends EvaElement {
  static props = {
    quiet: { type: Boolean },
  };

  #toggled = null;
  #fromQuery = null;
  #failed = false;
  #run = null;
  #state = "inactive";
  #message = "";

  /** inactive (theme), off (toggled), starting, running, unavailable or lost. */
  get state() {
    return this.#state;
  }

  /** Why the layer is unavailable or lost; empty otherwise. */
  get message() {
    return this.#message;
  }

  /** Whether the layer is switched on (it still only draws for modern and mono). */
  get on() {
    return postEnabled(this.#toggled, this.#fromQuery);
  }

  /** Switch the layer off or on; without an argument, flip it. */
  toggle(force) {
    this.#toggled = force === undefined ? !this.on : !!force;
    this.#sync();
  }

  /** Draw one frame now instead of waiting for the 30 fps loop. False when not running. */
  renderNow() {
    return this.#run?.handle?.render() ?? false;
  }

  mount() {
    this.setAttribute("aria-hidden", "true");
    this.dataset.state = this.#state;
    this.#toggled = null;
    this.#failed = false;
    this.#fromQuery = new URLSearchParams(window.location.search).get("post");
    this.listen(window, "keydown", (e) => {
      if (e.key !== "p" && e.key !== "P") return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || isTyping(e.target)) return;
      this.toggle();
    });
    this.cleanup(onThemeChange(this, () => this.#sync()));
    this.cleanup(() => {
      this.#stop();
      this.classList.remove("eva-post");
      this.#setState("inactive", "");
    });
    this.#sync();
  }

  /** Start, stop or re-theme the canvases to match theme, toggle and failure state. */
  #sync() {
    const theme = themeOf(this);
    const themed = isPostMode(theme);
    const want = themed && this.on && !this.#failed;
    if (want && !this.#run) this.#start(theme);
    else if (!want && this.#run) this.#stop();
    else if (want) {
      this.#run.mode = theme;
      this.#run.handle?.setMode(theme);
    }
    if (!want && !this.#failed) this.#setState(themed ? "off" : "inactive", "");
    // the root class is only present while the layer is: it makes the shell a
    // positioning context
    this.classList.toggle("eva-post", !!this.#run);
    this.hidden = !this.#run;
  }

  #setState(state, message) {
    if (state === this.#state && message === this.#message) return;
    this.#state = state;
    this.#message = message;
    this.dataset.state = state;
    this.emit("state", { state, message });
  }

  #fail(state, message, detail) {
    if (!this.quiet) warnOnce(message, detail);
    this.#failed = true;
    this.#stop();
    this.#setState(state, message);
    this.#sync();
  }

  #start(mode) {
    if (!("gpu" in navigator)) {
      this.#fail("unavailable", "WebGPU is not available");
      return;
    }
    // fresh canvases per run: a canvas keeps the WebGPU context of the
    // device that configured it, so a restart never shares one
    const run = {
      mode,
      cancelled: false,
      handle: null,
      light: h("canvas", { class: "eva-post-light" }),
      shade: h("canvas", { class: "eva-post-shade" }),
    };
    this.#run = run;
    this.append(run.light, run.shade);
    this.#setState("starting", "");
    let reason = "";
    const report = (kind, message) => {
      if (kind === "error") reason = message;
      if (!run.cancelled) this.emit("report", { kind, message });
    };
    import("../post/engine.js")
      .then(({ startPost }) =>
        startPost(
          this,
          run.light,
          run.shade,
          run.mode,
          (lost) => {
            if (!run.cancelled) this.#fail("lost", `GPU device lost (${lost})`);
          },
          { report },
        ),
      )
      .then((handle) => {
        if (run.cancelled) {
          handle?.stop();
          return;
        }
        if (!handle) {
          this.#fail("unavailable", `WebGPU could not start${reason ? ` (${reason})` : ""}`);
          return;
        }
        run.handle = handle;
        // the theme may have changed while the device was starting
        handle.setMode(run.mode);
        this.#setState("running", "");
      })
      .catch((err) => {
        if (!run.cancelled) this.#fail("unavailable", "WebGPU could not start", err);
      });
  }

  #stop() {
    const run = this.#run;
    if (!run) return;
    this.#run = null;
    run.cancelled = true;
    run.handle?.stop();
    run.handle = null;
    run.light.remove();
    run.shade.remove();
    this.removeAttribute("data-ready");
  }
}

define("eva-post-layer", EvaPostLayer);
