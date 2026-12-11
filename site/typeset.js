// Typeset page: the controls cycle the custom properties of css/typeset.css on
// the sample article, and the USE IT panel writes the matching CSS and markup.
import { themeOf, onThemeChange } from "../js/core/theme.js";
import { playSfx } from "../js/core/sfx.js";

/**
 * The faces of the kit. `token` is the --eva-font-* variable, `stack` the
 * literal family list, `google` the family as Google Fonts spells it.
 */
const FACES = {
  telop: { name: "Barlow Condensed", token: "--eva-font-telop", stack: '"Barlow Condensed", "Arial Narrow", sans-serif', google: "Barlow Condensed" },
  serif: { name: "Newsreader", token: "--eva-font-serif", stack: '"Newsreader", Georgia, serif', google: "Newsreader", italic: true },
  display: { name: "League Gothic", token: "--eva-font-display", stack: '"League Gothic", "Impact", sans-serif', google: "League Gothic", single: true },
  mincho: { name: "Shippori Mincho", token: "--eva-font-mincho", stack: '"Shippori Mincho B1", "Hiragino Mincho ProN", "Yu Mincho", serif', google: "Shippori Mincho B1", native: true },
  wide: { name: "Archivo", token: "--eva-font-wide", stack: '"Archivo", system-ui, sans-serif', google: "Archivo" },
  type: { name: "Courier Prime", token: "--eva-font-type", stack: '"Courier Prime", "Courier New", monospace', google: "Courier Prime" },
  mono: { name: "Share Tech Mono", token: "--eva-font-mono", stack: '"Share Tech Mono", ui-monospace, monospace', google: "Share Tech Mono", single: true },
  geist: { name: "Geist", token: "--eva-font-geist", stack: '"Geist", ui-sans-serif, system-ui, sans-serif', google: "Geist", native: true },
  geistMono: { name: "Geist Mono", token: "--eva-font-geist-mono", stack: '"Geist Mono", ui-monospace, monospace', google: "Geist Mono", native: true },
};

/** A heading choice: face, weight, tracking, case and horizontal scale. */
const heading = (face, weight, track, textCase, x, label) => ({ face, weight, track, case: textCase, x, label: label || FACES[face].name });
/** A body choice: face, weight and tracking. */
const body = (face, weight = "400", track = "0") => ({ face, weight, track, label: FACES[face].name });
const mono = (face) => ({ face, label: FACES[face].name });
const plain = (values) => values.map((value) => ({ value, label: value }));

const COMMON = {
  measure: plain(["60ch", "70ch", "80ch"]),
  size: plain(["13px", "14px", "15px", "16px"]),
  leading: plain(["1.5", "1.65", "1.75"]),
  flow: plain(["1em", "1.25em", "1.5em"]),
};

/**
 * What each theme family offers, the first entry of every list being the
 * family's default (which is also what css/typeset.css sets unaided), and the
 * type scale shown under USE IT.
 */
const FAMILIES = {
  original: {
    heading: [
      heading("telop", "700", "0.04em", "uppercase", "1"),
      heading("serif", "700", "0", "none", "0.84"),
      heading("display", "400", "0.06em", "uppercase", "1"),
      heading("mincho", "800", "0.02em", "none", "0.76"),
      heading("wide", "700", "0", "none", "1"),
    ],
    body: [body("serif"), body("type"), body("telop", "500", "0.02em"), body("wide")],
    mono: [mono("mono"), mono("type")],
    numeral: { face: "display", weight: "400" },
    label: { face: "telop", weight: "700" },
    defaults: { measure: "70ch", size: "15px", leading: "1.65", flow: "1.25em" },
    scale: [
      ["Display", "League Gothic", "44 / 400", "0.06em"],
      ["Title", "Shippori Mincho", "34 / 800", "0.02em"],
      ["Label", "Barlow Condensed", "12 / 700", "0.08em"],
      ["Body", "Newsreader", "15 / 400", "0"],
      ["Mono", "Share Tech Mono", "13 / 400", "0"],
      ["Numerals", "League Gothic", "64 / 400", "0.04em"],
    ],
  },
  modern: {
    heading: [
      heading("geist", "600", "-0.01em", "none", "1"),
      heading("geist", "500", "-0.01em", "none", "1", "Geist Medium"),
      heading("geistMono", "600", "-0.02em", "none", "1"),
      heading("mincho", "800", "0.02em", "none", "0.76"),
    ],
    body: [body("geist"), body("serif"), body("geistMono")],
    mono: [mono("geistMono"), mono("mono"), mono("type")],
    numeral: { face: "geistMono", weight: "600" },
    label: { face: "geist", weight: "500" },
    defaults: { measure: "70ch", size: "14px", leading: "1.65", flow: "1.25em" },
    scale: [
      ["Display", "Geist", "40 / 600", "-0.02em"],
      ["Title", "Geist", "28 / 600", "-0.01em"],
      ["Label", "Geist", "11 / 500", "0.05em"],
      ["Body", "Geist", "14 / 400", "0"],
      ["Mono", "Geist Mono", "13 / 400", "0"],
      ["Numerals", "Geist Mono", "56 / 600", "-0.02em"],
    ],
  },
};

const CONTROLS = ["measure", "heading", "body", "mono", "size", "leading", "flow"];
const CONTROL_NAMES = { measure: "Measure", heading: "Heading font", body: "Body font", mono: "Mono font", size: "Size", leading: "Leading", flow: "Flow" };
const THEME_NAMES = { original: "ORIGINAL", red: "RED", "episode-bw": "EPISODE B&W", "sound-only": "SOUND ONLY", modern: "MODERN", mono: "MONO" };

const layout = document.querySelector(".eva-ts-layout");
const article = layout.querySelector("[data-ts-article]");
const scroller = layout.querySelector(".eva-ts-scroll");
const status = layout.querySelector(".eva-ts-status");
const rows = new Map([...layout.querySelectorAll("[data-ts-control]")].map((row) => [row.dataset.tsControl, row]));
const sampleButtons = [...layout.querySelectorAll("[data-ts-sample-btn]")];

const familyOf = (theme) => (theme === "modern" || theme === "mono" ? "modern" : "original");

let theme = themeOf(layout);
let family = familyOf(theme);
/** The index chosen in each control's list. */
let state = defaultState();

function optionsOf(control) {
  return FAMILIES[family][control] || COMMON[control];
}

function defaultState() {
  const f = FAMILIES[family];
  const out = {};
  for (const control of CONTROLS) {
    out[control] = control in f.defaults ? COMMON[control].findIndex((o) => o.value === f.defaults[control]) : 0;
  }
  return out;
}

const chosen = (control) => optionsOf(control)[state[control]];

/**
 * The CSS value for a face. Modern and Mono point the original faces' tokens
 * at Geist, so there a face from the other family is named outright.
 */
function fontValue(key) {
  const face = FACES[key];
  return family === "original" || face.native ? `var(${face.token})` : face.stack;
}

/** Every --ts-* property of the current choice, and whether it is the family default. */
function properties() {
  const h = chosen("heading");
  const b = chosen("body");
  const h0 = FAMILIES[family].heading[0];
  const b0 = FAMILIES[family].body[0];
  const d = FAMILIES[family].defaults;
  return [
    ["--ts-heading", fontValue(h.face), state.heading === 0 || h.face === h0.face, true],
    ["--ts-heading-weight", h.weight, h.weight === h0.weight],
    ["--ts-heading-track", h.track, h.track === h0.track],
    ["--ts-heading-case", h.case, h.case === h0.case],
    ["--ts-heading-x", h.x, h.x === h0.x],
    ["--ts-body", fontValue(b.face), state.body === 0, true],
    ["--ts-body-weight", b.weight, b.weight === b0.weight],
    ["--ts-body-track", b.track, b.track === b0.track],
    ["--ts-mono", fontValue(chosen("mono").face), state.mono === 0, true],
    ["--ts-size", chosen("size").value, chosen("size").value === d.size, true],
    ["--ts-leading", chosen("leading").value, chosen("leading").value === d.leading, true],
    ["--ts-flow", chosen("flow").value, chosen("flow").value === d.flow, true],
    ["--ts-measure", chosen("measure").value, chosen("measure").value === d.measure, true],
  ].map(([name, value, isDefault, always]) => ({ name, value, isDefault, always: Boolean(always) }));
}

/** The rule to paste: the seven main properties, and any other that left its default. */
function cssCode() {
  const lines = properties()
    .filter((p) => p.always || !p.isDefault)
    .map((p) => `  ${p.name}: ${p.value};`);
  return `.typeset-eva {\n${lines.join("\n")}\n}`;
}

/** The Google Fonts link for the faces and weights in use. */
function facesCode() {
  const f = FAMILIES[family];
  const h = chosen("heading");
  const b = chosen("body");
  /** @type {Map<string, Set<string>>} */
  const need = new Map();
  const add = (key, ...tuples) => {
    const set = need.get(key) || new Set();
    tuples.forEach((t) => set.add(t));
    need.set(key, set);
  };
  add(h.face, `0,${h.weight}`);
  add(b.face, `0,${b.weight}`, "0,700");
  if (FACES[b.face].italic) add(b.face, `1,${b.weight}`);
  add(chosen("mono").face, "0,400");
  add(f.numeral.face, `0,${f.numeral.weight}`);
  add(f.label.face, `0,${f.label.weight}`);
  const families = [...need].map(([key, set]) => {
    const face = FACES[key];
    const name = face.google.replaceAll(" ", "+");
    if (face.single) return `family=${name}`;
    const tuples = [...set].sort();
    if (tuples.some((t) => t.startsWith("1,"))) return `family=${name}:ital,wght@${tuples.join(";")}`;
    return `family=${name}:wght@${tuples.map((t) => t.slice(2)).join(";")}`;
  });
  return [
    '<link rel="preconnect" href="https://fonts.googleapis.com">',
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
    `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${families.join("&")}&display=swap">`,
  ].join("\n");
}

function wrapCode() {
  const shell = theme === "original" ? '<div class="eva-shell">' : `<div class="eva-shell" data-theme="${theme}">`;
  return [
    '<link rel="stylesheet" href="eva-ui/css/eva.css">',
    '<link rel="stylesheet" href="eva-ui/css/typeset.css">',
    shell,
    '  <article class="eva-typeset typeset-eva">',
    "    <!-- ordinary HTML: headings, lists, tables, code -->",
    "  </article>",
    "</div>",
  ].join("\n");
}

/** Put a labelled, copyable block in a step. Rebuilt only when the code changed. */
function setStep(name, label, code) {
  const host = layout.querySelector(`[data-ts-step="${name}"]`);
  if (host.dataset.code === code) return;
  host.dataset.code = code;
  const block = document.createElement("eva-site-code");
  block.setAttribute("label", label);
  block.textContent = code;
  host.replaceChildren(block);
}

function render() {
  // the article carries only what differs from the stylesheet's own defaults
  for (const p of properties()) {
    if (p.isDefault) article.style.removeProperty(p.name);
    else article.style.setProperty(p.name, p.value);
  }
  for (const control of CONTROLS) {
    const row = rows.get(control);
    const label = chosen(control).label;
    row.querySelector(".eva-ts-row-value").textContent = label;
    row.setAttribute("aria-label", `${CONTROL_NAMES[control]}: ${label}. Press to change.`);
  }
  layout.querySelector("[data-ts-theme]").textContent = THEME_NAMES[theme] || theme.toUpperCase();
  setStep("css", "1. Copy the CSS", cssCode());
  setStep("faces", "2. Load the faces", facesCode());
  setStep("wrap", "3. Wrap your content", wrapCode());
  const scale = layout.querySelector("[data-ts-scale]");
  if (scale.dataset.family !== family) {
    scale.dataset.family = family;
    scale.replaceChildren(
      ...FAMILIES[family].scale.map((cells) => {
        const tr = document.createElement("tr");
        tr.append(...cells.map((text) => Object.assign(document.createElement("td"), { textContent: text })));
        return tr;
      }),
    );
  }
}

/** Move a control to its next (or previous) value, wrapping round. */
function step(control, by = 1) {
  const n = optionsOf(control).length;
  state[control] = (state[control] + by + n) % n;
  render();
  status.textContent = `${CONTROL_NAMES[control]}: ${chosen(control).label}`;
  playSfx("select");
}

/** A random combination, never the one already shown. */
function shuffle() {
  const before = JSON.stringify(state);
  do {
    for (const control of CONTROLS) state[control] = Math.floor(Math.random() * optionsOf(control).length);
  } while (JSON.stringify(state) === before);
  render();
  status.textContent = `Shuffled: ${CONTROLS.map((c) => chosen(c).label).join(", ")}`;
  playSfx("select");
}

function showSample(id) {
  const template = document.querySelector(`template[data-ts-sample="${id}"]`);
  if (!template) return;
  article.replaceChildren(template.content.cloneNode(true));
  for (const button of sampleButtons) {
    const on = button.dataset.tsSampleBtn === id;
    button.setAttribute("aria-pressed", String(on));
    button.toggleAttribute("data-selected", on);
  }
  scroller.scrollTop = 0;
}

for (const [control, row] of rows) {
  if (control === "shuffle") {
    row.addEventListener("click", shuffle);
    continue;
  }
  // click, Enter and Space go forward; Shift-click and the left arrow go back
  row.addEventListener("click", (event) => step(control, event.shiftKey ? -1 : 1));
  row.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    step(control, event.key === "ArrowRight" ? 1 : -1);
  });
}
for (const button of sampleButtons) {
  button.addEventListener("click", () => {
    showSample(button.dataset.tsSampleBtn);
    playSfx("select");
  });
}

// each theme has its own typeset: a change of theme starts over from its defaults
onThemeChange(layout, (next) => {
  if (next === theme) return;
  theme = next;
  family = familyOf(next);
  state = defaultState();
  render();
});

showSample("01");
render();
