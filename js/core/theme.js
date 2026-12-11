// Theme is one attribute, data-theme, on the nearest .eva-shell ancestor.
//   original (default; "amber" is an alias), red, episode-bw, sound-only,
//   modern, mono

export const EVA_THEMES = ["original", "red", "episode-bw", "sound-only", "modern", "mono"];

/** The nearest themed root of `el`, or null when it is outside any shell. */
export const shellOf = (el) => el.closest(".eva-shell");

/** The active theme name for `el`. */
export function themeOf(el) {
  const t = shellOf(el)?.getAttribute("data-theme");
  return !t || t === "amber" ? "original" : t;
}

/**
 * The drawing family for canvas skins: the four original-family themes share
 * one skin, so this returns "original", "modern" or "mono".
 */
export function skinOf(el) {
  const t = themeOf(el);
  return t === "modern" || t === "mono" ? t : "original";
}

/** Call `fn(theme)` when the theme of `el`'s shell changes. Returns a stop function. */
export function onThemeChange(el, fn) {
  const shell = shellOf(el);
  if (!shell) return () => {};
  const mo = new MutationObserver(() => fn(themeOf(el)));
  mo.observe(shell, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
}

/** Read a custom property as seen by `el`, trimmed; `fallback` when unset. */
export function cssVar(el, name, fallback = "") {
  const v = getComputedStyle(el).getPropertyValue(name).trim();
  return v || fallback;
}
