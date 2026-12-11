# eva-ui usage guide

How to put eva-ui on a page, feed it data, and ship it. For the full list of
elements and attributes see [API.md](API.md); for live examples of every
component run the site (`python3 -m http.server` in the project root, then
open `/`). A working starter page is in
[`examples/dashboard.html`](../examples/dashboard.html).

## 1. The smallest page

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="stylesheet" href="/eva-ui/css/fonts-google.css" />
    <!-- optional, see Fonts -->
    <link rel="stylesheet" href="/eva-ui/css/eva.css" />
    <script type="module" src="/eva-ui/js/eva.js"></script>
  </head>
  <body class="eva-page">
    <div class="eva-shell" data-theme="modern">
      <button class="eva-btn">ENGAGE</button>
      <eva-progress
        label="UPLOAD"
        value="62"
        show-value
        tone="amber"
      ></eva-progress>
    </div>
  </body>
</html>
```

Three rules cover most mistakes:

1. **Everything goes inside a `.eva-shell`.** The shell carries the tokens and
   the theme. A component outside one is unstyled. Dialogs, popovers, tooltips
   and toasts must be inside it too.
2. **Serve over HTTP.** ES modules do not load from `file://`.
3. **`class="eva-page"` on `<body>` is for full-page use.** It sets the page
   background and makes the shell fill the viewport. Leave it off to drop a
   shell into part of an existing page.

## 2. Themes

One attribute on the shell: `data-theme="original | red | episode-bw |
sound-only | modern | mono"`. Omitting it means `original`. Change it at any
time; components restyle and canvases redraw.

```js
document.querySelector(".eva-shell").dataset.theme = "mono"
```

Several shells with different themes can sit on one page.

Colours come from custom properties on the shell (`--eva-accent`, `--eva-bg`,
`--eva-surface`, `--eva-ink`, `--eva-muted`, `--eva-border`, `--eva-mint`,
`--eva-alert`, `--eva-blue`, ...). All eva-ui rules are in one cascade layer,
`eva`, so any rule you write outside a layer wins without specificity tricks:

```css
.eva-shell {
  --eva-accent: #3fb6ff;
} /* re-colour everything that uses the accent */
.eva-btn {
  border-radius: 4px;
} /* override a component rule */
```

## 3. Three kinds of component

| Kind                               | How you use it                                                                 | Examples                                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| CSS classes on native HTML         | Write the element, add the class                                               | `eva-btn`, `eva-badge`, `eva-input`, `eva-table`, checkbox, radio, switch, slider, segmented control |
| Native element plus a small module | Native `<dialog>`, `popover`, `<details>`, `<select>`; `eva.js` adds behaviour | dialog, popover, tooltip, select, accordion, toast                                                   |
| Custom elements                    | `<eva-*>` tags with attributes and properties                                  | charts, meters, hex field, system map, sync block                                                    |

Markup for the first two kinds is on each component's page in `site/`.

## 4. Passing data to custom elements

**Scalars are attributes**, with a same-named property in camelCase:

```html
<eva-meter label="CPU" value="64" low="60" high="85" show-value></eva-meter>
```

```js
meter.value = 71 // same as setAttribute("value", "71")
meter.showValue = false
```

A boolean that is on by default is switched off with `attr="false"` (or
`el.prop = false`).

**Structured data** can be given three ways. Use whichever suits where the
data comes from:

```html
<!-- 1. JSON attribute: fine for small, static data -->
<eva-line-chart
  x-key="t"
  series='[{"key":"p99","label":"P99","tone":"amber"}]'
></eva-line-chart>

<!-- 2. Child script: best for server-rendered pages; data-prop names the property -->
<eva-system-map center="gw">
  <script type="application/json" data-prop="data">
    { "nodes": [...], "links": [...] }
  </script>
</eva-system-map>
```

```js
// 3. Property: best for live data
chart.data = rows
```

Assign a **new** array or object to redraw. Mutating the old one in place
(`chart.data.push(row)`) is not seen.

**Callbacks** are function properties (`chart.formatY = (v) => v + " ms"`).

**Events** are DOM events named `eva-*` that bubble, with details in
`event.detail`:

```js
map.addEventListener("eva-select", (e) => console.log(e.detail.id))
```

Each component's attributes are in [API.md](API.md). Its methods, events and
data shapes are in the comment at the top of `js/components/<name>.js` and on
its page in `site/`.

## 5. Building a data view

Page layout is yours. eva-ui styles components, not grids, so lay panels out
with your own CSS grid or flexbox.

A typical dashboard, as in `examples/dashboard.html`:

```html
<eva-stat-tile
  id="p99"
  label="P99 LATENCY"
  unit="ms"
  caption="BUDGET 400 ms"
></eva-stat-tile>
<eva-line-chart
  id="latency"
  heading="Latency"
  x-key="t"
  limit="400"
  legend
  series='[{"key":"p99","label":"P99","tone":"amber"},{"key":"p50","label":"P50","tone":"mint"}]'
></eva-line-chart>
```

```js
const rows = []
function onReading(r) {
  // call from fetch, WebSocket or SSE
  rows.push({ t: r.time, p50: r.p50, p99: r.p99 })
  if (rows.length > 60) rows.shift()
  latency.data = [...rows] // new array
  p99.value = String(Math.round(r.p99))
  p99.tone = r.p99 > 400 ? "alert" : "ok"
}
```

Picking a component for the data:

| You have                                    | Use                                                             |
| ------------------------------------------- | --------------------------------------------------------------- |
| One number with a label                     | `eva-stat-tile`                                                 |
| A state word (ok / warn / alert)            | `eva-status-plate`, `.eva-badge`                                |
| A value within a known range                | `eva-meter` (with thresholds), `eva-progress` (task completion) |
| Several values against one scale            | `eva-level-bars`                                                |
| A series over time or category              | `eva-line-chart`, `eva-area-chart`, `eva-bar-chart`             |
| Services and their links, with health       | `eva-system-map`                                                |
| A graph of steps with states (display only) | `eva-flow` (opt-in)                                             |
| Phase or offset of several channels         | `eva-sync-block` and its parts                                  |
| A deadline                                  | `eva-countdown`                                                 |
| An intensity field or a signal trace        | `eva-hex-field`, `eva-waveform`                                 |
| Something that must interrupt               | `eva-emergency`, `eva-alert-flash`, `showToast()`               |
| Rows of records                             | `table.eva-table`                                               |

Chart rows are plain objects; `x-key` names the label field and each `series`
entry names a numeric field: `{ key, label, tone }`, with `tone` one of
`amber | red | blue | mint | grey`.

Keep updates cheap: push readings at the rate people can read (once a second
is plenty), cap the number of points, and update only what changed. The
animated instruments pause themselves off-screen and in hidden tabs.

## 6. Fitting into an application

**Static or server-rendered pages (Rails, Django, PHP, Go templates, static
site generators).** Link the two files in the layout and write the HTML. Put
data in child `<script type="application/json">` blocks when rendering on the
server. Nothing else is needed.

**Single-page frameworks.** The elements are standard custom elements:

- _React 19+, Preact, Vue, Svelte, Solid, Lit_: use the tags directly. Pass
  arrays and objects as properties (React 19 and the others do this for you;
  in Vue use `.data="rows"` if needed) and listen for `eva-*` events with the
  framework's custom-event syntax.
- Import `eva-ui/js/eva.js` once at app start, and the CSS once globally.
- Wrap the app (or the part that uses eva-ui) in one `.eva-shell`.
- Do not let the framework re-create the element on every render; give it a
  stable key and update its properties.

**Embedding in an existing site.** Put a `.eva-shell` around just the widget
and leave `eva-page` off the body. The stylesheet does not touch anything
outside a shell.

**Without JavaScript.** The CSS-only primitives work. Custom elements render
nothing until `eva.js` runs, so reserve their space in your layout
(`min-height`) to avoid the page jumping as they appear.

## 7. Loading less

`css/eva.css` and `js/eva.js` load everything except the opt-ins. To load only
what a page uses:

```html
<style>
  @layer eva;
  @import url("/eva-ui/css/reset.css") layer(eva);
  @import url("/eva-ui/css/fonts.css") layer(eva);
  @import url("/eva-ui/css/base.css") layer(eva);
  @import url("/eva-ui/css/themes.css") layer(eva);
  @import url("/eva-ui/css/components/meter.css") layer(eva);
</style>
<script type="module" src="/eva-ui/js/components/meter.js"></script>
```

The Installation section of each component's page in `site/` lists exactly
which files it needs, in order.

Opt-in parts, never in the default entry points:

| Part                                         | Files                                                                                                                         |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Logic flow                                   | `css/components/flow.css`, `js/components/flow.js`                                                                            |
| Glow, grain and vignette for Modern and Mono | `js/components/post-layer.js`, then `<eva-post-layer>` as a direct child of the shell. Needs WebGPU; does nothing without it. |
| Long-form text                               | `css/typeset.css`, then `<article class="eva-typeset">`                                                                       |
| Fonts from Google                            | `css/fonts-google.css`                                                                                                        |

The Modern and Mono themes were designed with the post layer on. Without it
they are flat; with it, elements marked `data-bloom` glow.

## 8. Fonts

The stylesheets read nine `--eva-font-*` variables and bundle no font files.
Either link `css/fonts-google.css` (a request to Google Fonts), or self-host
the faces with your own `@font-face` rules and leave that file out. The
README's Fonts section lists each face, where to download it, and other CDNs. To swap a
face, override its variable:

```css
.eva-shell {
  --eva-font-telop: "Your Condensed Face", sans-serif;
}
```

## 9. Deploying

eva-ui is static files. Copy the `css/` and `js/` directories to any static
host or CDN and link them; there is no build step and nothing to install.

- **Paths.** Everything inside eva-ui uses relative URLs, so the directory can
  live at any path.
- **Caching.** Put a version in the path (`/eva-ui/1.2.0/css/eva.css`) and
  cache it for a long time.
- **Request count.** The entry points pull in 17 stylesheets and about 45
  modules. Over HTTP/2 or HTTP/3 that is fine. For a slow or HTTP/1.1 origin,
  either load only the components a page uses (section 7) or bundle with any
  ES-module bundler; the code needs no special handling.
- **Content Security Policy.** Needs `script-src` and `style-src` for where
  the files are served. The library has no inline scripts or inline style
  attributes: it sets styles through the DOM style API, which a policy
  without `'unsafe-inline'` allows. This has not been tested under a strict
  policy, so try yours. `fonts-google.css` additionally needs
  `fonts.googleapis.com` and `fonts.gstatic.com`.
- **Browsers.** Current Chrome, Edge, Firefox and Safari. The kit uses recent
  platform features and has been tested mainly in Chrome; check the
  components you use in the browsers you support.

## 10. Checking your page

- Open the console: a component given bad JSON logs a warning and falls back
  to its default.
- An unstyled component means it is outside `.eva-shell` or the stylesheet did
  not load. An empty `<eva-*>` element means `eva.js` did not load (check the
  path and that the page is served over HTTP).
- A chart that does not update was given the same array again; assign a new
  one.
- Honour `prefers-reduced-motion` in your own additions; the components
  already do.
