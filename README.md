# eva-ui

A framework-free UI kit: plain CSS and plain JavaScript modules. No build step.
Ported from [EVA-UI](https://www.ff.bio/ui/evangelion) (MIT).

**Live site and docs: https://mattsta.github.io/eva-ui/**

```html
<link rel="stylesheet" href="css/eva.css">
<script type="module" src="js/eva.js"></script>

<div class="eva-shell" data-theme="original">
  <button class="eva-btn">ENGAGE</button>
  <eva-progress label="UPLOAD" value="62" show-value tone="amber"></eva-progress>
</div>
```

Themes: `original`, `red`, `episode-bw`, `sound-only`, `modern`, `mono`.

## What is in it

| Kind                               | Components                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSS only                           | badge, button, card, alert, table, input, checkbox, radio, switch, slider, segmented control, accordion, collapsible                                                                                                                                                                                                                                                                                                                         |
| Native element plus a small module | dialog, alert dialog, popover, tooltip, select, toast, input clear button                                                                                                                                                                                                                                                                                                                                                                    |
| Custom elements                    | `eva-tabs`, `eva-toggle-group`, `eva-progress`, `eva-meter`, `eva-level-bars`, `eva-countdown`, `eva-countdown-digits`, `eva-stat-tile`, `eva-status-plate`, `eva-area-chart`, `eva-bar-chart`, `eva-line-chart`, `eva-hex-field`, `eva-at-field-monitor`, `eva-waveform`, `eva-phase-plot`, `eva-scope`, `eva-offset-strips`, `eva-sync-block`, `eva-connectors`, `eva-system-map`, `eva-alert-flash`, `eva-emergency-hex`, `eva-emergency` |
| Opt-in                             | `eva-flow` (`js/components/flow.js` + `css/components/flow.css`), `eva-post-layer` (`js/components/post-layer.js`, needs WebGPU), `.eva-typeset` prose typography (`css/typeset.css`)                                                                                                                                                                                                                                                        |

Each component's attributes, properties and events are documented in the
comment at the top of its file in `js/components/`, and shown in use in
`demo/<name>.html`.

## Using parts of it

`css/eva.css` and `js/eva.js` load everything except the opt-ins. To load less,
link `css/reset.css`, `css/fonts.css`, `css/base.css`, `css/themes.css` and the
component stylesheets you need, and import individual modules from
`js/components/`. Every module registers its own element.

For long-form text, link `css/typeset.css` after `eva.css` and wrap ordinary
HTML in `<article class="eva-typeset">`. Headings, lists, tables, code and
quotes are styled from the theme and tuned with `--ts-*` custom properties,
listed in the stylesheet's header comment. `site/typeset.html` is a playground
that writes the CSS for you.

Fonts are not bundled; see [Fonts](#fonts).

Full-page use: add `class="eva-page"` to `<body>` to get the page background
and a full-height shell. Without it the shell is an ordinary block you can put
anywhere.

## Fonts

The stylesheets never name a font file. They read nine variables, defined in
`css/fonts.css`, and you decide where the faces come from.

| Variable                | Face                                  | Used for                             |
| ----------------------- | ------------------------------------- | ------------------------------------ |
| `--eva-font-telop`      | Barlow Condensed 500, 700             | labels and headings, original themes |
| `--eva-font-mincho`     | Shippori Mincho B1 800                | Japanese display text                |
| `--eva-font-display`    | League Gothic                         | large numerals                       |
| `--eva-font-serif`      | Newsreader 400, 400 italic, 600, 700  | serif text                           |
| `--eva-font-mono`       | Share Tech Mono                       | readouts                             |
| `--eva-font-wide`       | Archivo, width 62–125, weight 100–900 | wide micro type                      |
| `--eva-font-type`       | Courier Prime 400, 700                | flow listings                        |
| `--eva-font-geist`      | Geist 100–900                         | everything in modern and mono        |
| `--eva-font-geist-mono` | Geist Mono 100–900                    | readouts in modern and mono          |

All nine are published as open-source faces on Google Fonts, so you can host
them yourself; each download includes its licence file. Pick one of these:

**1. Google Fonts.** Link `css/fonts-google.css`. Simplest; every visitor's
browser makes a request to Google.

**2. Self-host.** Download the files, put them beside your site, and declare
them. Nothing else changes, because the family names stay the same.

- Get the files from [Google Fonts](https://fonts.google.com) (the download
  button on each family's page), from
  [google-webfonts-helper](https://gwfh.mranftl.com/fonts), which gives you
  `woff2` files and ready `@font-face` rules, or from the
  [Fontsource](https://fontsource.org) packages (`@fontsource/barlow-condensed`,
  `@fontsource-variable/geist`, and so on).
- Declare them in your own stylesheet and leave `fonts-google.css` out:

```css
@font-face {
  font-family: "Barlow Condensed";
  font-weight: 700;
  font-display: swap;
  src: url("/fonts/barlow-condensed-700.woff2") format("woff2");
}
@font-face {
  font-family: "Geist";
  font-weight: 100 900;            /* one variable file covers the range */
  font-display: swap;
  src: url("/fonts/geist-variable.woff2") format("woff2");
}
```

**3. Another CDN.** Any CDN that serves these families by the same names
works: link its stylesheet in place of `fonts-google.css`. Examples are
[Bunny Fonts](https://fonts.bunny.net), which mirrors the Google Fonts URL
format, and the Fontsource files on jsDelivr. Check that the CDN carries each
family and weight you need.

**4. Your own faces.** Override a variable and the whole kit follows:

```css
.eva-shell {
  --eva-font-telop: "Your Condensed Face", sans-serif;
  --eva-font-geist: system-ui, sans-serif;
}
```

You only need the faces your themes use: `modern` and `mono` need Geist and
Geist Mono (plus Shippori Mincho for Japanese labels); the other four themes
need the rest. With no font loaded at all, each variable falls back to a
system face and the layout still works.

## Browsers

Current Chrome and Firefox are tested. The kit uses recent platform features
(customizable `<select>`, CSS anchor positioning, `@starting-style`), so older
browsers are not supported. The optional post layer needs WebGPU and switches
itself off without it.

## Development

```
python3 -m http.server 4173      # then open / (the site) or /demo/
node --test test/                # unit tests for js/lib
tools/shot-all.sh /tmp/shots     # render every demo in headless Chrome
node tools/cdp.mjs <url> '<actions>'   # drive a page with real clicks and keys
```

Start with [`docs/GUIDE.md`](docs/GUIDE.md): setup, passing data, fitting into
an application, loading less, and deploying. [`docs/API.md`](docs/API.md) lists
every element's attributes (generated by `node tools/api-reference.mjs`),
[`examples/dashboard.html`](examples/dashboard.html) is a starter page with live
data, and [`skills/eva-ui/SKILL.md`](skills/eva-ui/SKILL.md) is an agent skill
for building with the kit.

`site/` is the documentation site, built with the library itself: an overview
dashboard, getting-started guides, a page per component with live examples and
API tables, and a typography playground. `demo/` holds one bare test page per
component, and `CONVENTIONS.md` explains how the code is organised.
