// Applies the saved theme before first paint. Load it as a classic, blocking
// script in <head>, before the stylesheets finish loading:
//
//   <script src="../theme.js"></script>
//
// The choice lives in localStorage under "eva-theme". A `?theme=<name>` query
// overrides it and is saved. The theme goes on the page's .eva-shell as
// data-theme as soon as the parser has created that element; site.js reads
// it from there and owns it afterwards.
(function () {
  var KEY = "eva-theme";
  var THEMES = ["original", "red", "episode-bw", "sound-only", "modern", "mono"];
  var theme = null;
  try {
    var fromQuery = new URLSearchParams(location.search).get("theme");
    if (fromQuery === "amber") fromQuery = "original";
    if (fromQuery && THEMES.indexOf(fromQuery) >= 0) {
      theme = fromQuery;
      localStorage.setItem(KEY, theme);
    } else {
      theme = localStorage.getItem(KEY);
    }
  } catch (e) {
    // storage blocked: the default theme
  }
  if (!theme || THEMES.indexOf(theme) < 0) theme = "original";
  if (theme === "original") return;

  function apply() {
    var shell = document.querySelector(".eva-shell");
    if (shell && !shell.hasAttribute("data-theme")) shell.setAttribute("data-theme", theme);
    return !!shell;
  }
  if (apply()) return;
  var observer = new MutationObserver(function () {
    if (apply()) observer.disconnect();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", function () {
    apply();
    observer.disconnect();
  });
})();
