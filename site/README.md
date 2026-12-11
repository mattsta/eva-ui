# eva-ui documentation site

A static site built with eva-ui and nothing else: no build step, no generator.
Every page is a hand-written HTML file. Open `site/index.html` through any
static server (`python3 -m http.server 4173`, then `/site/`).

```
site/site.css      chrome and docs layout (in the library's `eva` cascade layer)
site/site.js       <eva-site-page>, <eva-site-example>, <eva-site-code>, <eva-site-install>
site/nav.js        the navigation data: the only place a page is listed
site/overview.css  dashboard layout, linked only from index.html
site/directory.css card grid for components/index.html and blocks/index.html
site/typeset.css   playground layout, linked only from typeset.html
site/typeset.js    playground behaviour
site/theme.js      applies the saved theme before first paint (classic script)
site/favicon.svg
site/index.html                 overview            (layout="wide")
site/typeset.html               type specimen       (layout="wide")
site/docs/<name>.html           getting started     (layout="doc")
site/components/<name>.html     one per component   (layout="doc")
site/blocks/<name>.html         blocks              (layout="doc")
```

## Adding a page

1. Add its entry to `nav.js` (it is probably there already: all 47 pages are
   listed). The entry's `path` is the file's location under `site/` without
   `.html`.
2. Create the file from the skeleton below.

The sidebar, the top bar, search, the title row, the previous / next arrows,
the pager and "On this page" are all generated. A page never repeats its own
number, name, Japanese label or neighbours.

## Page skeleton

For a page one directory down (`site/components/x.html`, `site/docs/x.html`,
`site/blocks/x.html`):

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Button · eva-ui</title>
    <meta name="description" content="One sentence about the page." />
    <link rel="icon" href="../favicon.svg" />
    <script src="../theme.js"></script>
    <link rel="stylesheet" href="../../css/fonts-google.css" />
    <link rel="stylesheet" href="../../css/eva.css" />
    <link rel="stylesheet" href="../site.css" />
    <script type="module" src="../../js/eva.js"></script>
    <script type="module" src="../site.js"></script>
  </head>
  <body class="eva-page">
    <div class="eva-shell">
      <eva-site-page layout="doc">
        <p class="eva-doc-desc">One or two sentences under the title.</p>

        ... content ...
      </eva-site-page>
    </div>
  </body>
</html>
```

Paths are relative, so the site works wherever the `eva-ui` directory is
served from:

| Page location                  | site files                                                   | library files               |
| ------------------------------ | ------------------------------------------------------------ | --------------------------- |
| `site/x.html` (index, typeset) | `theme.js`, `site.css`, `site.js`, `favicon.svg`             | `../css/…`, `../js/…`       |
| `site/<dir>/x.html`            | `../theme.js`, `../site.css`, `../site.js`, `../favicon.svg` | `../../css/…`, `../../js/…` |

Links between pages are ordinary relative links with the `.html` extension
(`../docs/theming.html`, `card.html`). Chrome links are generated from the
location of `site.js`, so they need no attention.

Opt-in parts are added per page, after the lines above: `<link rel="stylesheet"
href="../../css/components/flow.css">` and `<script type="module"
src="../../js/components/flow.js"></script>` on the Logic Flow page. Do not add
`post-layer.js`: the FX button in the top bar loads it.

`theme.js` must be a classic script in `<head>` (no `type="module"`, no
`defer`). It reads the saved theme (`localStorage["eva-theme"]`, or a
`?theme=<name>` query, which is also saved) and sets `data-theme` on the
`.eva-shell` as soon as the parser creates it. Do not write `data-theme` on
the shell yourself.

## `<eva-site-page>`

| Attribute              |                                                                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `layout`               | `doc` (default): sidebar, a 768 px article, "On this page". `wide`: top bar only, the content gets the full width (overview, typeset). |
| `page`                 | The nav path of the page, when it cannot be derived from the URL. Normally omitted.                                                    |
| `heading`, `num`, `jp` | Override the title parts that come from `nav.js`. Normally omitted.                                                                    |

In the `doc` layout the element builds the header from `nav.js`: catalogue
number, name, Japanese label, the arrows. A direct child `<p
class="eva-doc-desc">` becomes the description under the title. To write the
header yourself, make the first child `<header class="eva-doc-header"><h1
class="eva-doc-title">…</h1><p class="eva-doc-desc">…</p></header>`; the arrows
are still added.

Methods: `setTheme(name)`, `openSearch()`, `toggleNav(force?)`,
`refreshToc()` (call it after adding headings from script).

### Content classes (doc layout)

```html
<section class="eva-doc-section">
  <h2 class="eva-doc-h2">Usage</h2>
  <p>
    Prose. <code>inline code</code> and <a href="card.html">links</a> are
    styled.
  </p>
  <ul>
    <li>Lists too.</li>
  </ul>

  <div class="eva-doc-sub">
    <h3 class="eva-doc-h3">A sub-heading</h3>
    <p>…</p>
  </div>
</section>
```

- "On this page" lists every `.eva-doc-h2`, and every `.eva-doc-h3` as a
  sub-entry (example headings included). Ids are generated from the heading
  text (`Usage` → `#usage`, an example `Bare` → `#ex-bare`); set an `id` on the
  heading or its section to choose your own.
- Prose styling applies to `p`, `ul`, `ol` that are direct children of
  `.eva-doc-section` or `.eva-doc-sub`. Nothing inside a preview is touched.
- `<section class="eva-doc-section eva-examples">` spaces a run of examples.
- Use the library for everything else: `eva-table`, `eva-btn`, `eva-badge`,
  `eva-alert`, `<eva-tabs>` and so on work in the article as anywhere.

## `<eva-site-example>`

A framed example with PREVIEW / CODE tabs and COPY CODE. Write the example
once, in a `<template>`; it is rendered live and its source is shown.

```html
<eva-site-example heading="Custom readout">
  <p class="eva-example-desc"><code>formatValue</code> rewrites the readout.</p>
  <template>
    <div style="width: 100%; max-width: 360px">
      <eva-progress
        id="pg-files"
        label="FILES"
        value="3"
        max="12"
        show-value
      ></eva-progress>
    </div>

    <script type="module">
      document.getElementById("pg-files").formatValue = (value, { max }) =>
        `${value} OF ${max}`
    </script>
  </template>
</eva-site-example>
```

| Attribute     |                                                                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `heading`     | The example's `h3`. It appears in "On this page" and gives the element the id `ex-<slug>`. Leave it out for the main example at the top of a page. |
| `description` | Plain-text description. For markup, use a child `<p class="eva-example-desc">` instead.                                                            |
| `align`       | How the stage places the content: `center` (default), `start`, or `stretch` (the content takes the full width).                                    |
| `height`      | Minimum height of the stage: a number of px or a CSS length. Default 290 px.                                                                       |
| `view`        | `code` to open on the CODE tab.                                                                                                                    |

Rules:

- Give the template one root element. The stage is a centred flex box; several
  roots are laid out in a row.
- Scripts in the template run after the markup is in the page and its custom
  elements are upgraded. Use `<script type="module">`; imports are relative to
  the page (`import { showToast } from "../../js/eva.js"`). The script is part
  of the code shown.
- Scripts find their elements by `id`. Ids must be unique in the page, so
  prefix them per example (`pg-files`, `dlg-basic-open`).
- `<style>` in the template works and is shown. Prefix its class names too.
- The code shown is the template's markup, dedented, with Boolean attributes
  written bare. To show something else, add a child outside the template:
  `<script type="text/plain" data-code>…</script>` (write a closing script tag
  inside it as `<\/script>`).
- Dialogs, popovers and toasts inside a template are inside the shell, so
  they are themed.
- Property: `example.code`. Getter: `example.stage`.

## `<eva-site-code>`

A code block with a label and a COPY button. COPY plays the `confirm` cue and
raises a toast.

```html
<eva-site-code label="html">
  <script type="text/plain">
    <button class="eva-btn" data-variant="primary">ENGAGE</button>
    <script type="module" src="eva-ui/js/eva.js"><\/script>
  </script>
</eva-site-code>
```

The source goes in a `<script type="text/plain">`: nothing needs escaping
except a closing script tag, written `<\/script>`. It is dedented. `label` is
the language or a file name (`html`, `css`, `js`, `app.js`). `compact` renders
a one-line command strip without the label bar.

## `<eva-site-install>`

The Installation section of a component page: two tabs, EVERYTHING (the two
entry points) and THIS COMPONENT (only the files it needs).

```html
<section class="eva-doc-section">
  <h2 class="eva-doc-h2">Installation</h2>
  <eva-site-install
    css="components/meter.css"
    js="components/progress.js"
  ></eva-site-install>
</section>
```

| Attribute |                                                                                                                                                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `css`     | Comma-separated stylesheets under `css/` the component needs besides the four base files (`reset`, `fonts`, `base`, `themes`). E.g. `primitives/forms.css`, `components/area-chart.css,components/charts.css` (in that order). Omit if `base.css` covers it. |
| `js`      | Comma-separated modules under `js/`. Omit for a CSS-only component.                                                                                                                                                                                          |
| `opt-in`  | The component is not in `eva.css` / `eva.js` (Logic Flow): the first tab lists its files too.                                                                                                                                                                |

Children are kept as an extra note under the tabs.

## A component page

In this order (see `components/button.html` for a CSS-only primitive and
`components/progress.html` for a custom element):

1. `<p class="eva-doc-desc">`: what it is, in a sentence or two.
2. The main `<eva-site-example>` with no `heading`: the component at its most
   typical, usually interactive.
3. **Installation**: `<eva-site-install …>`.
4. **Usage**: a paragraph and the minimal markup in `<eva-site-code>`; add a
   `js` block when the element is driven from script.
5. **Examples**: `<section class="eva-doc-section eva-examples">` with one
   `<eva-site-example heading="…">` per variation.
6. **API Reference**: a table, below.
7. **Events**: a table of the element's events (name, `detail`, when), or one
   line saying there are none. Further sections as needed: Methods, Keyboard,
   Accessibility, Module (exports).

### Reference tables

No classes on the cells: the first column is styled as the name, the second as
the type, the third as the default.

```html
<div class="eva-table-wrap">
  <table class="eva-table eva-props-table">
    <thead>
      <tr>
        <th>Attribute</th>
        <th>Type</th>
        <th>Default</th>
        <th>Description</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>value</td>
        <td>number | null</td>
        <td>null</td>
        <td>How far the task has come.</td>
      </tr>
      <tr>
        <td>show-value<small>showValue</small></td>
        <td>boolean</td>
        <td>false</td>
        <td>…</td>
      </tr>
      <tr>
        <td><small>formatValue</small></td>
        <td>(value) =&gt; string</td>
        <td>—</td>
        <td>Property only. …</td>
      </tr>
    </tbody>
  </table>
</div>
```

- The name column holds the attribute. When the JavaScript property is spelled
  differently, add it in `<small>`; a property with no attribute is a `<small>`
  alone.
- Use `—` for "no default". Quote string values: `"mint"`.
- Three-column tables (`Event | Detail | Description`, `Export | Type |
Description`, `Method | Returns | Description`) use the same classes.
- The source of truth for an API is the comment at the top of
  `js/components/<name>.js` and its `static props`.

## Chrome

- **Search**: `⌘K` / `Ctrl K` or `/`. Arrow keys move, Enter opens.
- **Theme**: Original / Modern / Mono in the top bar; the small arrow beside
  them holds Red, Episode B&W and Sound Only. Saved in `localStorage`.
- **FX**: mounts `<eva-post-layer>` (lazy import). On unless the visitor
  switched it off (the button or `P`; saved in `localStorage`). It only draws
  in Modern and Mono, and needs WebGPU; without it the page is left as it is,
  silently.
- **SFX**: `setSfxEnabled`. Off by default.
- Under 1280 px "On this page" is dropped and the bar tightens; under 1024 px
  the sidebar is a drawer behind the menu button, which also holds the theme,
  FX and SFX controls; under 768 px the top bar drops the theme switch and SFX;
  under 641 px search and the menu are icons only.

The chrome uses the class names the library's Modern and Mono rules already
know (`eva-topbar`, `eva-sidebar`, `eva-side-item`, `eva-doc-tabs`,
`eva-doc-tab`, `eva-copy-btn`, `eva-preview-stage`, …). Classes that exist only
for this site are `eva-site-*`.
