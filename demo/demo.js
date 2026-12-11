// Demo page helper: a theme switcher driven by ?theme= and a <select>.
import { EVA_THEMES } from "../js/core/theme.js";

const shell = document.querySelector(".eva-shell");
const params = new URLSearchParams(location.search);
const set = (t) => (t === "original" ? shell.removeAttribute("data-theme") : shell.setAttribute("data-theme", t));
const initial = params.get("theme") || "original";
set(initial);

const host = document.querySelector("[data-demo-themes]");
if (host) {
  const select = document.createElement("select");
  select.className = "eva-input";
  select.setAttribute("aria-label", "Theme");
  for (const t of EVA_THEMES) select.add(new Option(t.toUpperCase(), t, false, t === initial));
  select.addEventListener("change", () => set(select.value));
  host.append(select);
}

// keep the chosen theme when following links between demo pages
for (const a of document.querySelectorAll('a[href$=".html"]')) {
  a.addEventListener("click", () => {
    const t = shell.getAttribute("data-theme");
    if (t) a.href = a.getAttribute("href").split("?")[0] + "?theme=" + t;
  });
}
