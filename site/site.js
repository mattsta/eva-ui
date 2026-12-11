// The eva-ui documentation site: page chrome and the building blocks pages
// are written with. See site/README.md for the page template.
//
//   <eva-site-page layout="doc | wide">   top bar, sidebar, table of contents, pager
//   <eva-site-example>                    live preview + source, from one <template>
//   <eva-site-code>                       a code block with a label and a COPY button
//   <eva-site-install>                    the "Installation" tabs of a component page
//
// Everything is built from eva-ui's own classes and elements. The only data
// source is nav.js. All URLs are derived from this module's location, so the
// site works wherever the eva-ui directory is served from.

import { h, nextId } from "../js/core/dom.js";
import { EVA_THEMES } from "../js/core/theme.js";
import { playSfx, setSfxEnabled, isSfxEnabled } from "../js/core/sfx.js";
import { showToast } from "../js/components/toast.js";
import "../js/components/tabs.js";
import "../js/components/tooltip.js";
import "../js/components/popover.js";
import "../js/components/dialog.js";
import { SECTIONS, TOP_NAV, PAGES, findPage, neighbours } from "./nav.js";

// ---------------------------------------------------------------------------
// Paths and storage
// ---------------------------------------------------------------------------

const SITE_ROOT = new URL("./", import.meta.url);
const LIB_ROOT = new URL("../", import.meta.url);

/** The absolute URL of a page given its nav path ("components/button"). */
export const urlOf = (path) => new URL(`${path}.html`, SITE_ROOT).href;

/** The nav path of the document being shown ("components/button", "index"). */
export function currentPath() {
  let rest = decodeURIComponent(location.pathname);
  const root = decodeURIComponent(SITE_ROOT.pathname);
  if (!rest.startsWith(root)) return "";
  rest = rest.slice(root.length).replace(/\.html$/, "");
  if (rest === "" || rest.endsWith("/")) rest += "index";
  return rest;
}

const store = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // storage blocked: the setting lasts for this page only
    }
  },
};

const THEME_KEY = "eva-theme";
const SFX_KEY = "eva-site-sfx";
const FX_KEY = "eva-site-fx";
const SIDE_SCROLL_KEY = "eva-site-side-scroll";

const MAIN_THEMES = ["original", "modern", "mono"];
const EXTRA_THEMES = EVA_THEMES.filter((t) => !MAIN_THEMES.includes(t));
const THEME_LABELS = {
  original: "Original",
  modern: "Modern",
  mono: "Mono",
  red: "Red",
  "episode-bw": "Episode B&W",
  "sound-only": "Sound Only",
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const SVG_NS = "http://www.w3.org/2000/svg";

/** A 16 px stroked icon from path data. `attrs` overrides the svg attributes. */
function icon(d, size = 14, attrs = {}) {
  const svg = document.createElementNS(SVG_NS, "svg");
  for (const [k, v] of Object.entries({
    viewBox: "0 0 16 16",
    width: size,
    height: size,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.5,
    "stroke-linecap": "square",
    "aria-hidden": "true",
    focusable: "false",
    ...attrs,
  })) {
    svg.setAttribute(k, String(v));
  }
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

const ICONS = {
  search: "M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10Zm3.6-1.4L14 14",
  prev: "M10 3 5 8l5 5",
  next: "m6 3 5 5-5 5",
  fx: "M8 1.75 9.55 6.45 14.25 8 9.55 9.55 8 14.25 6.45 9.55 1.75 8 6.45 6.45 8 1.75Z",
  menu: "M2.25 4h11.5M2.25 8h11.5M2.25 12h11.5",
  close: "M3.5 3.5 12.5 12.5M12.5 3.5 3.5 12.5",
  sound: "M2.5 6v4h2.5l3.5 3V3L5 6ZM11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.5a6.3 6.3 0 0 1 0 9",
  more: "m4 6 4 4 4-4",
};

/** "Button variants" -> "button-variants". */
export function slugify(text) {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_]+/g, "-")
      .replace(/-+/g, "-") || "section"
  );
}

/** Remove the common indentation and the blank lines at both ends. */
export function dedent(text) {
  const lines = text.replace(/\t/g, "  ").split("\n");
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  let indent = Infinity;
  for (const line of lines) {
    if (line.trim()) indent = Math.min(indent, line.match(/^ */)[0].length);
  }
  if (!Number.isFinite(indent)) indent = 0;
  return lines.map((line) => line.slice(indent).replace(/\s+$/, "")).join("\n");
}

const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW_TAGS = new Set(["script", "style"]);
const escapeText = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "&nbsp;");
const escapeAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/**
 * Serialize the children of a node as HTML source, the way an author would
 * write it: Boolean attributes without `=""`, script and style text verbatim.
 */
export function serialize(node, raw = false) {
  let out = "";
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      out += raw ? child.data : escapeText(child.data);
    } else if (child.nodeType === Node.COMMENT_NODE) {
      out += `<!--${child.data}-->`;
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = child.localName;
      out += `<${tag}`;
      for (const attr of child.attributes) {
        out += attr.value === "" ? ` ${attr.name}` : ` ${attr.name}="${escapeAttr(attr.value)}"`;
      }
      out += ">";
      if (VOID_TAGS.has(tag)) continue;
      out += serialize(tag === "template" ? child.content : child, RAW_TAGS.has(tag));
      out += `</${tag}>`;
    }
  }
  return out;
}

/** Copy text to the clipboard; resolves to whether it worked. */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // no permission or an insecure context: the selection-based fallback
    const area = h("textarea", { style: "position:fixed;top:0;left:0;opacity:0", "aria-hidden": "true", tabindex: "-1" });
    area.value = text;
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/**
 * A site notification. The site has its own stack in the bottom right corner,
 * so its toasts never cover the top bar and never move the stack a demo uses.
 */
function notify(from, options) {
  const host = from.closest("eva-site-page") || shellOfPage(from) || document.body;
  let stack = host.querySelector(":scope > .eva-site-toasts");
  if (!stack) {
    stack = h("div", { class: "eva-toast-stack eva-site-toasts", role: "region", "aria-label": "Site notifications", "aria-live": "polite" });
    host.append(stack);
  }
  return showToast({ duration: 2400, ...options, container: stack });
}

/** A COPY button for `getText()`: confirm cue, a toast, and a brief COPIED label. */
function copyButton(getText, label = "COPY") {
  const button = h("button", { type: "button", class: "eva-copy-btn" }, label);
  let timer = 0;
  button.addEventListener("click", async () => {
    const ok = await copyText(getText());
    playSfx(ok ? "confirm" : "alert");
    button.textContent = ok ? "COPIED" : "FAILED";
    button.toggleAttribute("data-copied", ok);
    notify(button, {
      jp: ok ? "複写完了" : "複写失敗",
      message: ok ? "COPIED TO CLIPBOARD" : "CLIPBOARD UNAVAILABLE",
      variant: ok ? "mint" : "emergency",
      duration: 1800,
    });
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.textContent = label;
      button.removeAttribute("data-copied");
    }, 1400);
  });
  return button;
}

/** A labelled code block (or, with `compact`, a one-line command strip). */
function codeBlock(code, { label = "", compact = false } = {}) {
  const pre = h("pre", { class: compact ? "eva-pre eva-pm-pre" : "eva-pre", tabindex: "0" }, h("code", null, code));
  const copy = copyButton(() => code);
  if (compact) return [pre, copy];
  return [h("div", { class: "eva-install-top" }, h("span", null, label), copy), pre];
}

/** A doc tab button; the ▶ cursor is drawn by the stylesheet. */
const docTab = (label, value) => h("button", { type: "button", class: "eva-doc-tab", role: "tab", "data-value": value }, label);

// ---------------------------------------------------------------------------
// Theme, sound and FX state (shared by every control that shows it)
// ---------------------------------------------------------------------------

const shellOfPage = (el) => el.closest(".eva-shell") || document.querySelector(".eva-shell");

function readTheme(shell) {
  const t = shell?.getAttribute("data-theme");
  return !t || t === "amber" || !EVA_THEMES.includes(t) ? "original" : t;
}

function writeTheme(shell, theme) {
  if (!shell) return;
  if (theme === "original") shell.removeAttribute("data-theme");
  else shell.setAttribute("data-theme", theme);
  store.set(THEME_KEY, theme);
}

// ---------------------------------------------------------------------------
// <eva-site-page>
// ---------------------------------------------------------------------------

export class EvaSitePage extends HTMLElement {
  #built = false;
  #shell = null;
  #path = "";
  #main = null;
  #article = null;
  #sidebar = null;
  #menuBtn = null;
  #toc = null;
  #tocTargets = [];
  #search = null;
  #post = null;
  #fxButtons = [];
  #sfxButtons = [];
  #spyQueued = false;

  /** The nav path of this page. */
  get path() {
    return this.#path;
  }

  connectedCallback() {
    if (this.#built) return;
    this.#built = true;
    this.#shell = shellOfPage(this);
    this.#path = this.getAttribute("page") || currentPath();
    if (!this.hasAttribute("layout")) this.setAttribute("layout", "doc");
    const doc = this.getAttribute("layout") !== "wide";

    // a saved theme that theme.js did not get to apply (it was not included)
    const saved = store.get(THEME_KEY);
    if (this.#shell && !this.#shell.hasAttribute("data-theme") && saved && saved !== "original" && EVA_THEMES.includes(saved)) {
      this.#shell.setAttribute("data-theme", saved);
    }

    const content = [...this.childNodes];
    const topbar = this.#buildTopbar();
    this.#sidebar = this.#buildSidebar();
    this.#main = h("main", { class: "eva-main", id: "eva-main" });

    if (doc) {
      this.#article = h("article", { class: "eva-doc-view" });
      this.#article.append(...content);
      this.#buildHeader();
      this.#buildPager();
      this.#toc = h("nav", { class: "eva-toc", "aria-label": "On this page" });
      this.#main.append(h("div", { class: "eva-doc-frame" }, this.#article, h("div", { class: "eva-toc-col" }, this.#toc)));
    } else {
      this.#main.append(...content);
    }

    this.#search = this.#buildSearch();
    this.append(topbar, h("div", { class: "eva-layout" }, this.#sidebar, this.#main), this.#search.dialog);
    this.setAttribute("data-ready", "");

    this.#syncTheme();
    new MutationObserver(() => this.#syncTheme()).observe(this.#shell || this, { attributes: true, attributeFilter: ["data-theme"] });

    setSfxEnabled(store.get(SFX_KEY) === "1");
    this.#syncSfx();
    // on unless the visitor turned it off: the Modern and Mono themes are
    // designed with the glow, grain and vignette pass over them
    if (store.get(FX_KEY) !== "0") this.#setFx(true, { silent: true });
    else this.#syncFx();

    document.addEventListener("keydown", (e) => this.#onKeyDown(e));
    // a page may switch sound on or off itself: keep the SFX buttons honest
    for (const type of ["click", "change"]) document.addEventListener(type, () => queueMicrotask(() => this.#syncSfx()));
    this.#restoreSidebarScroll();

    // examples add their headings when they upgrade, right after this element
    queueMicrotask(() => {
      this.refreshToc();
      if (location.hash.length > 1) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
    });
    if (doc) {
      const spy = () => this.#queueSpy();
      window.addEventListener("scroll", spy, { passive: true });
      window.addEventListener("resize", spy, { passive: true });
    }
  }

  // --- top bar -------------------------------------------------------------

  #buildTopbar() {
    this.#menuBtn = h(
      "button",
      { type: "button", class: "eva-mobile-menu-btn", "aria-label": "Open navigation", "aria-expanded": "false", "aria-controls": "eva-sidebar" },
      icon(ICONS.menu, 15),
    );
    this.#menuBtn.addEventListener("click", () => this.toggleNav());

    const brand = h(
      "a",
      { class: "eva-brand", href: urlOf("index"), "aria-label": "eva-ui home" },
      h("span", { class: "eva-brand-jp", lang: "ja" }, "弐拾六"),
      h("span", { class: "eva-brand-name" }, "EVA-UI"),
    );

    const nav = h(
      "nav",
      { class: "eva-top-nav", "aria-label": "Sections" },
      TOP_NAV.map((item) => {
        const active = item.match(this.#path);
        return h("a", { class: "eva-top-nav-btn", href: urlOf(item.path), "data-active": active && "true", "aria-current": active && "page" }, item.name);
      }),
    );

    const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    const searchTrigger = h(
      "button",
      { type: "button", class: "eva-search-trigger", "aria-label": "Search the docs", "aria-haspopup": "dialog" },
      icon(ICONS.search),
      h("span", { class: "eva-search-label" }, "Search..."),
      h("kbd", { class: "eva-kbd" }, isMac ? "⌘K" : "Ctrl K"),
    );
    searchTrigger.addEventListener("click", () => this.openSearch());

    const sep = () => h("span", { class: "eva-site-sep", "aria-hidden": "true" });
    const right = h(
      "div",
      { class: "eva-top-right" },
      searchTrigger,
      sep(),
      this.#fxButton(),
      this.#sfxButton(),
      h("div", { class: "eva-top-theme" }, this.#themeSeg(MAIN_THEMES, "Theme"), this.#themeMore()),
    );

    return h("header", { class: "eva-topbar" }, h("div", { class: "eva-topbar-inner" }, this.#menuBtn, brand, nav, right));
  }

  /** A segmented control over some of the themes. */
  #themeSeg(themes, label) {
    const seg = h(
      "div",
      { class: "eva-seg eva-theme-seg", role: "radiogroup", "aria-label": label },
      themes.map((t) => h("button", { type: "button", class: "eva-seg-item", role: "radio", "data-theme-value": t, "aria-checked": "false" }, THEME_LABELS[t])),
    );
    seg.addEventListener("click", (e) => {
      const item = e.target.closest("[data-theme-value]");
      if (item) this.setTheme(item.dataset.themeValue);
    });
    // radio group keyboard: arrows move and select
    seg.addEventListener("keydown", (e) => {
      const items = [...seg.querySelectorAll("[data-theme-value]")];
      const at = items.indexOf(document.activeElement);
      const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (at < 0 || !step) return;
      e.preventDefault();
      const to = items[(at + step + items.length) % items.length];
      to.focus();
      this.setTheme(to.dataset.themeValue);
    });
    return seg;
  }

  /** The three extra themes, behind one small button. */
  #themeMore() {
    const id = nextId("eva-site-themes");
    const pop = h(
      "div",
      { id, popover: "", class: "eva-popover eva-site-theme-pop", role: "group", "aria-label": "More themes", "data-side": "bottom", "data-align": "end" },
      h("div", { class: "eva-field-label" }, "More themes"),
      EXTRA_THEMES.map((t) => h("button", { type: "button", class: "eva-toggle", "data-theme-value": t, "aria-pressed": "false" }, THEME_LABELS[t])),
    );
    pop.addEventListener("click", (e) => {
      const item = e.target.closest("[data-theme-value]");
      if (!item) return;
      this.setTheme(item.dataset.themeValue);
      pop.hidePopover();
    });
    const button = h(
      "button",
      { type: "button", class: "eva-site-chip eva-site-theme-more", popovertarget: id, "aria-label": "More themes", "data-eva-tooltip": "More themes", "data-side": "bottom" },
      icon(ICONS.more, 12),
    );
    return [button, pop];
  }

  #fxButton() {
    const button = h(
      "button",
      { type: "button", class: "eva-site-chip eva-site-fx", "aria-pressed": "false", "aria-label": "Post-processing", "data-side": "bottom" },
      icon(ICONS.fx, 13, { "stroke-width": 1.35, "stroke-linecap": "butt", "stroke-linejoin": "miter" }),
      h("span", null, "FX"),
      h("span", { class: "eva-site-dot", "aria-hidden": "true" }),
    );
    button.addEventListener("click", () => this.#setFx(!this.#post));
    this.#fxButtons.push(button);
    return button;
  }

  #sfxButton() {
    const button = h(
      "button",
      { type: "button", class: "eva-site-chip eva-site-sfx", "aria-pressed": "false", "aria-label": "Interface sound", "data-side": "bottom" },
      icon(ICONS.sound),
      h("span", null, "SFX"),
      h("span", { class: "eva-site-dot", "aria-hidden": "true" }),
    );
    button.addEventListener("click", () => {
      const on = !isSfxEnabled();
      setSfxEnabled(on);
      store.set(SFX_KEY, on ? "1" : null);
      this.#syncSfx();
      playSfx("confirm");
    });
    this.#sfxButtons.push(button);
    return button;
  }

  // --- theme, sound, FX ----------------------------------------------------

  /** Switch theme: any of EVA_THEMES. Saved for the next page. */
  setTheme(theme) {
    if (!EVA_THEMES.includes(theme) || theme === readTheme(this.#shell)) return;
    writeTheme(this.#shell, theme);
    playSfx("select");
  }

  #syncTheme() {
    const theme = readTheme(this.#shell);
    for (const el of this.querySelectorAll("[data-theme-value]")) {
      const on = el.dataset.themeValue === theme;
      if (el.getAttribute("role") === "radio") {
        el.setAttribute("aria-checked", String(on));
        // one tab stop per group: the checked item, or the first when none is
        const group = el.parentElement;
        const anyOn = [...group.children].some((c) => c.dataset.themeValue === theme);
        el.tabIndex = on || (!anyOn && el === group.firstElementChild) ? 0 : -1;
      } else {
        el.setAttribute("aria-pressed", String(on));
      }
    }
    for (const more of this.querySelectorAll(".eva-site-theme-more")) {
      more.toggleAttribute("data-active", EXTRA_THEMES.includes(theme));
    }
    this.#syncFx();
  }

  #syncSfx() {
    const on = isSfxEnabled();
    for (const button of this.#sfxButtons) {
      button.setAttribute("aria-pressed", String(on));
      button.setAttribute("data-eva-tooltip", on ? "Interface sound: on" : "Interface sound: off");
    }
  }

  /** Mount or unmount the opt-in WebGPU post layer. The module loads on first use. */
  async #setFx(on, { silent = false } = {}) {
    if (on && !this.#post) {
      store.set(FX_KEY, "1");
      try {
        await import(new URL("js/components/post-layer.js", LIB_ROOT).href);
      } catch (err) {
        console.warn("eva-site: the post layer could not be loaded", err);
        store.set(FX_KEY, null);
        return;
      }
      if (this.#post) return;
      const layer = h("eva-post-layer", { quiet: "" });
      layer.addEventListener("eva-state", () => {
        this.#syncFx();
        const { state } = layer;
        // only when the visitor asked for it: a browser without WebGPU should
        // not get a warning on every page load
        if (!silent && (state === "unavailable" || state === "lost")) {
          notify(this, { jp: "後処理不可", message: "FX UNAVAILABLE: NO WEBGPU", variant: "amber", duration: 3200 });
        }
      });
      this.#post = layer;
      (this.#shell || this).append(layer);
      if (!silent) {
        playSfx("confirm");
        if (layer.state === "inactive") {
          notify(this, { jp: "後処理待機", message: "FX DRAWS IN MODERN AND MONO", variant: "amber", duration: 3200 });
        }
      }
    } else if (!on && this.#post) {
      store.set(FX_KEY, "0");
      this.#post.remove();
      this.#post = null;
      if (!silent) playSfx("cut");
    }
    this.#syncFx();
  }

  #syncFx() {
    const state = this.#post ? this.#post.state : "none";
    const tips = {
      none: "Post-processing: Off (P)",
      inactive: "Post-processing: On (P). Draws in Modern and Mono",
      off: "Post-processing: Paused",
      starting: "Post-processing: On (P)",
      running: "Post-processing: On (P)",
      unavailable: "Post-processing: On (P). WebGPU is not available",
      lost: "Post-processing: On (P). The GPU device was lost",
    };
    for (const button of this.#fxButtons) {
      button.setAttribute("aria-pressed", String(!!this.#post));
      button.setAttribute("aria-label", this.#post ? "Disable post-processing (P)" : "Enable post-processing (P)");
      button.setAttribute("data-state", state);
      button.setAttribute("data-eva-tooltip", tips[state] || tips.none);
    }
  }

  // --- sidebar -------------------------------------------------------------

  #sideItem(page, active) {
    return h(
      "a",
      { class: "eva-side-item", href: urlOf(page.path), "data-active": active && "true", "aria-current": active && "page" },
      h("span", { class: "eva-side-cursor", "aria-hidden": "true" }, "▶"),
      page.num && h("span", { class: "eva-side-num" }, page.num),
      h("span", { class: "eva-side-name" }, page.name),
      page.jp && h("span", { class: "eva-side-jp", lang: "ja" }, page.jp),
    );
  }

  #buildSidebar() {
    const section = (title, label, pages, isActive) => [
      h("div", { class: "eva-side-section" }, title),
      h("nav", { class: "eva-side-list", "aria-label": label }, pages.map((p) => this.#sideItem(p, isActive(p)))),
    ];
    return h(
      "aside",
      { id: "eva-sidebar", class: "eva-sidebar", "aria-label": "Docs navigation" },
      // the controls the top bar drops on a narrow screen
      h(
        "div",
        { class: "eva-side-theme" },
        this.#themeSeg(MAIN_THEMES, "Theme"),
        this.#themeSeg(EXTRA_THEMES, "More themes"),
        h("div", { class: "eva-side-toggles" }, this.#fxButton(), this.#sfxButton()),
      ),
      h("div", { class: "eva-side-mobile" }, section("Sections", "Sections", TOP_NAV, (p) => p.match(this.#path))),
      SECTIONS.map((s) =>
        h(
          "div",
          null,
          section(s.count ? `${s.title} (${s.pages.length})` : s.title, s.title, s.pages, (p) => p.path === this.#path),
        ),
      ),
    );
  }

  /** Open or close the navigation drawer (narrow screens). */
  toggleNav(force) {
    const open = force === undefined ? !this.hasAttribute("data-nav-open") : !!force;
    this.toggleAttribute("data-nav-open", open);
    this.#menuBtn.setAttribute("aria-expanded", String(open));
    this.#menuBtn.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
    this.#menuBtn.replaceChildren(icon(open ? ICONS.close : ICONS.menu, 15));
    this.#main.inert = open;
    playSfx("cut");
  }

  // the sidebar keeps its scroll position from page to page
  #restoreSidebarScroll() {
    const side = this.#sidebar;
    let saved = null;
    try {
      saved = sessionStorage.getItem(SIDE_SCROLL_KEY);
    } catch {
      saved = null;
    }
    if (saved !== null) side.scrollTop = Number(saved) || 0;
    // the current page's entry (not its hidden twin in the drawer-only list),
    // brought just into view
    const active = [...side.querySelectorAll('.eva-side-item[data-active="true"]')].find((el) => el.getClientRects().length);
    if (active && side.clientHeight) {
      const a = active.getBoundingClientRect();
      const s = side.getBoundingClientRect();
      if (a.top < s.top) side.scrollTop += a.top - s.top;
      else if (a.bottom > s.bottom) side.scrollTop += a.bottom - s.bottom;
    }
    window.addEventListener("pagehide", () => {
      try {
        sessionStorage.setItem(SIDE_SCROLL_KEY, String(side.scrollTop));
      } catch {
        // storage blocked
      }
    });
  }

  // --- doc header, pager, table of contents --------------------------------

  #arrow(page, dir) {
    return h(
      "a",
      {
        class: "eva-doc-arrow",
        href: urlOf(page.path),
        "aria-label": `${dir === "prev" ? "Previous" : "Next"}: ${page.name}`,
        "data-eva-tooltip": page.name,
        "data-side": "bottom",
      },
      icon(ICONS[dir], 16),
    );
  }

  #buildHeader() {
    const article = this.#article;
    const page = findPage(this.#path);
    const { prev, next } = neighbours(this.#path);
    let header = article.querySelector(":scope > .eva-doc-header");
    if (!header) {
      const name = this.getAttribute("heading") || page?.name || document.title;
      const num = this.getAttribute("num") || page?.num;
      const jp = this.getAttribute("jp") || page?.jp;
      const title = h(
        "h1",
        { class: "eva-doc-title" },
        num && h("span", { class: "eva-doc-index" }, num),
        h("span", null, name),
        jp && h("span", { class: "eva-doc-jp", lang: "ja" }, jp),
      );
      header = h("header", { class: "eva-doc-header" }, title);
      const desc = article.querySelector(":scope > .eva-doc-desc");
      if (desc) header.append(desc);
      article.prepend(header);
    }
    let row = header.querySelector(".eva-doc-title-row");
    if (!row) {
      const title = header.querySelector(".eva-doc-title, h1");
      row = h("div", { class: "eva-doc-title-row" });
      if (title) {
        title.classList.add("eva-doc-title");
        title.replaceWith(row);
        row.append(title);
      } else {
        header.prepend(row);
      }
    }
    if (prev || next) {
      row.append(h("div", { class: "eva-doc-arrows" }, prev && this.#arrow(prev, "prev"), next && this.#arrow(next, "next")));
    }
  }

  #buildPager() {
    const { prev, next } = neighbours(this.#path);
    if (!prev && !next) return;
    this.#article.append(
      h(
        "nav",
        { class: "eva-pager", "aria-label": "Previous and next page" },
        prev ? h("a", { class: "eva-pager-link", href: urlOf(prev.path) }, icon(ICONS.prev), prev.name) : h("span"),
        next ? h("a", { class: "eva-pager-link", "data-dir": "next", href: urlOf(next.path) }, next.name, icon(ICONS.next)) : h("span"),
      ),
    );
  }

  /** Rebuild "On this page" from the page's .eva-doc-h2 and .eva-doc-h3 headings. */
  refreshToc() {
    if (!this.#toc) return;
    const used = new Set();
    for (const el of this.#article.querySelectorAll("[id]")) used.add(el.id);
    const targets = [];
    for (const heading of this.#article.querySelectorAll(".eva-doc-h2, .eva-doc-h3")) {
      if (heading.closest(".eva-preview-stage, .eva-code-stage, [data-toc='false']")) continue;
      // an id on the heading or on the block it opens; otherwise one is made
      const parent = heading.parentElement;
      let target = heading;
      if (!heading.id && parent !== this.#article && parent.id && parent.firstElementChild === heading) target = parent;
      if (!target.id) {
        const base = slugify(heading.textContent);
        let id = base;
        for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
        used.add(id);
        target.id = id;
      }
      targets.push({ target, heading, sub: heading.classList.contains("eva-doc-h3") });
    }
    this.#tocTargets = targets;
    this.#toc.replaceChildren();
    this.#toc.parentElement.hidden = !targets.length;
    if (!targets.length) return;
    this.#toc.append(
      h("div", { class: "eva-toc-head" }, "On this page"),
      h(
        "ul",
        null,
        targets.map((t) => {
          t.link = h("a", { class: "eva-toc-link", href: `#${t.target.id}`, "data-sub": t.sub && "" }, t.heading.textContent.trim());
          return h("li", null, t.link);
        }),
      ),
    );
    this.#spy();
  }

  #queueSpy() {
    if (this.#spyQueued) return;
    this.#spyQueued = true;
    requestAnimationFrame(() => {
      this.#spyQueued = false;
      this.#spy();
    });
  }

  // the current section is the last heading above a line under the top bar
  #spy() {
    const targets = this.#tocTargets;
    if (!targets.length) return;
    const line = (this.querySelector(".eva-topbar")?.offsetHeight || 58) + 48;
    let current = targets[0];
    for (const t of targets) {
      if (t.heading.getBoundingClientRect().top <= line) current = t;
      else break;
    }
    const doc = document.documentElement;
    if (doc.scrollTop > 0 && window.innerHeight + doc.scrollTop >= doc.scrollHeight - 2) current = targets[targets.length - 1];
    for (const t of targets) {
      if (t === current) t.link.setAttribute("aria-current", "location");
      else t.link.removeAttribute("aria-current");
    }
  }

  // --- search --------------------------------------------------------------

  #buildSearch() {
    const listId = nextId("eva-search-results");
    const input = h("input", {
      class: "eva-input",
      type: "text",
      placeholder: "Search docs and components...",
      role: "combobox",
      "aria-label": "Search docs and components",
      "aria-expanded": "true",
      "aria-controls": listId,
      "aria-autocomplete": "list",
      autocomplete: "off",
      spellcheck: "false",
    });
    const list = h("div", { id: listId, class: "eva-search-results", role: "listbox", "aria-label": "Pages" });
    const empty = h("p", { class: "eva-search-empty", hidden: true }, "NO MATCHING PAGE");
    const dialog = h(
      "dialog",
      { class: "eva-dialog eva-search-dialog", closedby: "any", "aria-label": "Search" },
      h("div", { class: "eva-dialog-inner" }, h("h2", { class: "eva-search-title" }, "Search"), input, list, empty),
    );

    const state = { rows: [], active: 0 };
    const setActive = (index, scroll = true) => {
      state.active = index;
      state.rows.forEach((row, i) => {
        row.setAttribute("aria-selected", String(i === index));
        row.toggleAttribute("data-active", i === index);
      });
      const row = state.rows[index];
      if (row) {
        input.setAttribute("aria-activedescendant", row.id);
        if (scroll) row.scrollIntoView({ block: "nearest" });
      } else {
        input.removeAttribute("aria-activedescendant");
      }
    };
    const render = () => {
      const results = searchPages(input.value);
      state.rows = results.map((page, i) =>
        h(
          "a",
          { id: `${listId}-${i}`, class: "eva-search-row", role: "option", href: urlOf(page.path), tabindex: "-1" },
          h("span", { class: "eva-search-num" }, page.num || "··"),
          h("span", { class: "eva-search-name" }, page.name),
          page.jp && h("span", { class: "eva-search-jp", lang: "ja" }, page.jp),
          h("span", { class: "eva-search-cat" }, page.sectionTitle),
        ),
      );
      state.rows.forEach((row, i) => row.addEventListener("pointermove", () => state.active !== i && setActive(i, false)));
      list.replaceChildren(...state.rows);
      list.scrollTop = 0;
      empty.hidden = results.length > 0;
      setActive(0, false);
    };
    input.addEventListener("input", render);
    input.addEventListener("keydown", (e) => {
      const n = state.rows.length;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (n) setActive((state.active + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const row = state.rows[state.active];
        if (row) {
          playSfx("confirm");
          location.assign(row.href);
        }
      }
    });
    dialog.addEventListener("close", () => {
      input.value = "";
    });
    return { dialog, input, render };
  }

  /** Open the search dialog with the field focused. */
  openSearch() {
    const { dialog, input, render } = this.#search;
    if (dialog.open) {
      input.focus();
      return;
    }
    if (this.hasAttribute("data-nav-open")) this.toggleNav(false);
    render();
    dialog.showModal();
    input.focus();
    playSfx("click");
  }

  #onKeyDown(e) {
    const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (this.#search.dialog.open) this.#search.dialog.close();
      else this.openSearch();
    } else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      this.openSearch();
    } else if (e.key === "Escape" && this.hasAttribute("data-nav-open")) {
      this.toggleNav(false);
      this.#menuBtn.focus();
    } else if ((e.key === "p" || e.key === "P") && !typing && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat) {
      // P is the FX button: the layer is unmounted, so its own P handler never sees the key
      this.#setFx(!this.#post);
    }
  }
}

/** Pages matching a query, best first. An empty query lists every page. */
export function searchPages(query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return PAGES;
  const scored = [];
  for (const page of PAGES) {
    const name = page.name.toLowerCase();
    const hay = `${name} ${page.path} ${page.num || ""} ${page.jp || ""} ${page.sectionTitle.toLowerCase()}`;
    let score = 0;
    for (const word of words) {
      if (!hay.includes(word)) {
        score = -1;
        break;
      }
      if (name.startsWith(word)) score += 4;
      else if (name.split(/[\s&-]+/).some((part) => part.startsWith(word))) score += 3;
      else if (name.includes(word)) score += 2;
      else score += 1;
    }
    if (score > 0) scored.push({ page, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((s) => s.page);
}

// ---------------------------------------------------------------------------
// <eva-site-example>
// ---------------------------------------------------------------------------

/**
 * A live example and its source, written once:
 *
 *   <eva-site-example heading="Button variants" description="Five treatments.">
 *     <template>
 *       <div class="eva-wrap-row">
 *         <button class="eva-btn" data-variant="primary">PRIMARY</button>
 *       </div>
 *     </template>
 *   </eva-site-example>
 *
 * The template is rendered into the PREVIEW stage and shown, dedented, under
 * CODE. Scripts in the template run (module scripts too) after the markup is
 * in place. Attributes: heading, description, align (center | start |
 * stretch), height (the stage's minimum height, px or any CSS length), view
 * (preview | code: the tab shown first), lang (the label of the code tab's
 * language, default "html").
 * A child <script type="text/plain" data-code> replaces the code shown; a
 * child .eva-example-desc element replaces the description attribute.
 * Property: code (the text COPY CODE copies).
 */
export class EvaSiteExample extends HTMLElement {
  #built = false;
  code = "";

  connectedCallback() {
    if (this.#built) return;
    this.#built = true;
    const template = this.querySelector(":scope > template");
    const shown = this.querySelector(":scope > script[data-code]");
    const heading = this.getAttribute("heading");
    let desc = this.querySelector(":scope > .eva-example-desc");
    if (!desc && this.getAttribute("description")) desc = h("p", { class: "eva-example-desc" }, this.getAttribute("description"));
    if (!template) console.warn("eva-site: <eva-site-example> needs a <template> child", this);

    this.code = shown ? dedent(shown.textContent.replace(/<\\\/script>/g, "</script>")) : template ? dedent(serialize(template.content)) : "";

    this.classList.add("eva-example");
    if (heading && !this.id) this.id = `ex-${slugify(heading)}`;

    const align = this.getAttribute("align") || "center";
    const height = this.getAttribute("height");
    const stage = h("div", {
      class: heading ? "eva-preview-stage eva-example-stage" : "eva-preview-stage",
      role: "tabpanel",
      "data-value": "preview",
      "data-align": align,
    });
    if (height) stage.style.minHeight = /^\d+(\.\d+)?$/.test(height) ? `${height}px` : height;

    const tabs = h(
      "eva-tabs",
      { class: "eva-doc-tabs", value: this.getAttribute("view") === "code" ? "code" : "preview" },
      h(
        "div",
        { class: "eva-doc-tabs-bar" },
        h("div", { class: "eva-doc-tablist", role: "tablist", "aria-label": `${heading || "Example"} view` }, docTab("Preview", "preview"), docTab("Code", "code")),
        copyButton(() => this.code, "COPY CODE"),
      ),
      stage,
      h(
        "div",
        { class: "eva-code-stage", role: "tabpanel", "data-value": "code", "data-lang": this.getAttribute("lang") || "html" },
        h("pre", { class: "eva-pre", tabindex: "0" }, h("code", null, this.code)),
      ),
    );

    this.replaceChildren(...[heading && h("h3", { class: "eva-doc-h3" }, heading), desc, tabs].filter(Boolean));
    if (template) renderTemplate(template, stage);
  }

  /** The element the example is rendered into. */
  get stage() {
    return this.querySelector(".eva-preview-stage");
  }
}

/**
 * Instantiate a template into `host`. Scripts are inserted after the markup,
 * in order, so they find their elements upgraded and connected.
 */
function renderTemplate(template, host) {
  const fragment = document.importNode(template.content, true);
  const scripts = [];
  for (const old of fragment.querySelectorAll("script")) {
    const type = (old.getAttribute("type") || "").trim().toLowerCase();
    if (type && type !== "module" && type !== "text/javascript") continue; // data blocks stay as they are
    const fresh = document.createElement("script");
    for (const attr of old.attributes) fresh.setAttribute(attr.name, attr.value);
    fresh.textContent = old.textContent;
    const marker = document.createComment("");
    old.replaceWith(marker);
    scripts.push([marker, fresh]);
  }
  host.append(fragment);
  for (const [marker, script] of scripts) marker.replaceWith(script);
}

// ---------------------------------------------------------------------------
// <eva-site-code>
// ---------------------------------------------------------------------------

/**
 * A code block with a label and a COPY button:
 *
 *   <eva-site-code label="html">
 *     <script type="text/plain">
 *       <button class="eva-btn">ENGAGE</button>
 *     </script>
 *   </eva-site-code>
 *
 * The source is the child <script type="text/plain"> (verbatim, nothing to
 * escape; write a closing script tag as <\/script>), or else a child
 * <template> (serialized as HTML), or else the element's own text. It is
 * dedented. Attributes: label (language or file name), compact (a one-line
 * command strip without the label bar).
 * Property: code.
 */
export class EvaSiteCode extends HTMLElement {
  #built = false;
  code = "";

  connectedCallback() {
    if (this.#built) return;
    this.#built = true;
    const script = this.querySelector(":scope > script");
    const template = this.querySelector(":scope > template");
    const raw = script ? script.textContent.replace(/<\\\/script>/g, "</script>") : template ? serialize(template.content) : this.textContent;
    this.code = dedent(raw);
    const compact = this.hasAttribute("compact");
    this.classList.add(compact ? "eva-pm-panel" : "eva-install-term");
    this.replaceChildren(...codeBlock(this.code, { label: this.getAttribute("label") || "", compact }));
  }
}

// ---------------------------------------------------------------------------
// <eva-site-install>
// ---------------------------------------------------------------------------

const BASE_CSS = ["reset.css", "fonts.css", "base.css", "themes.css"];
const list = (value) => (value || "").split(",").map((s) => s.trim()).filter(Boolean);

/**
 * The Installation block of a component page: two tabs, the whole kit or only
 * the files this component needs.
 *
 *   <eva-site-install css="components/meter.css" js="components/progress.js"></eva-site-install>
 *
 * Attributes: css (comma-separated stylesheets under css/ the component needs
 * besides the four base files), js (comma-separated modules under js/; leave
 * out for a CSS-only component), opt-in (the component is not part of eva.css
 * / eva.js, so the first tab lists its files too).
 * Children, if any, are kept as a note under the tabs.
 */
export class EvaSiteInstall extends HTMLElement {
  #built = false;

  connectedCallback() {
    if (this.#built) return;
    this.#built = true;
    const css = list(this.getAttribute("css"));
    const js = list(this.getAttribute("js"));
    const optIn = this.hasAttribute("opt-in");
    const link = (file) => `<link rel="stylesheet" href="eva-ui/css/${file}">`;
    const mod = (file) => `<script type="module" src="eva-ui/js/${file}"></script>`;

    const scripted = js.length > 0 || optIn;
    const all = [link("eva.css"), ...(optIn ? css.map(link) : []), ...(scripted ? [mod("eva.js")] : []), ...(optIn ? js.map(mod) : [])].join("\n");
    const imports = [...BASE_CSS, ...css].map((file) => `  @import url("eva-ui/css/${file}") layer(eva);`);
    const only = ["<style>", "  @layer eva;", ...imports, "</style>", ...js.map(mod)].join("\n");

    const note = h(
      "p",
      { class: "eva-install-note" },
      "Paths are relative to where you serve the ",
      h("code", null, "eva-ui"),
      " directory. Fonts are separate: see ",
      h("a", { href: urlOf("docs/installation") }, "Installation"),
      ".",
    );
    const extra = [...this.childNodes];
    const panel = (value, intro, code) =>
      h("div", { class: "eva-install-panel", role: "tabpanel", "data-value": value }, h("p", { class: "eva-install-note" }, intro), h("div", { class: "eva-install-term" }, codeBlock(code, { label: "html" })));

    this.replaceChildren(
      h(
        "eva-tabs",
        { class: "eva-doc-tabs eva-install-tabs", value: "all" },
        h(
          "div",
          { class: "eva-doc-tabs-bar" },
          h("div", { class: "eva-doc-tablist", role: "tablist", "aria-label": "Installation method" }, docTab("Everything", "all"), docTab("This component", "only")),
        ),
        panel(
          "all",
          optIn
            ? "The two entry points load every component except the opt-in ones. This component is opt-in, so its files are linked after them."
            : js.length
              ? "The two entry points load every component, this one included."
              : "This component is CSS only: the stylesheet is all it needs.",
          all,
        ),
        panel(
          "only",
          js.length
            ? "The base stylesheets, this component's stylesheet and its module."
            : css.length
              ? "The base stylesheets and this component's stylesheet. It has no script."
              : "The four base stylesheets are enough: this component has no script.",
          only,
        ),
      ),
      note,
      ...(extra.some((n) => n.nodeType === Node.ELEMENT_NODE || n.textContent.trim()) ? [h("div", { class: "eva-install-note" }, extra)] : []),
    );
  }
}

// ---------------------------------------------------------------------------
// Registration. The page goes first: it moves its content into the article
// while the blocks inside are still inert, so each of them builds once, in
// its final place.
// ---------------------------------------------------------------------------

const define = (tag, cls) => customElements.get(tag) || customElements.define(tag, cls);
define("eva-site-page", EvaSitePage);
define("eva-site-example", EvaSiteExample);
define("eva-site-code", EvaSiteCode);
define("eva-site-install", EvaSiteInstall);
