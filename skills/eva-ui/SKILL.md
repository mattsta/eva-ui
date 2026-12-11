---
name: eva-ui
description: Build pages, dashboards and data visualisations with eva-ui, a framework-free UI kit of plain CSS classes and custom elements (eva-* tags) with six control-room themes. Use when asked to create or change a page that uses eva-ui, add an eva-ui component, wire live data into eva-ui charts, meters or maps, theme or restyle eva-ui, or deploy it.
---

# eva-ui

eva-ui is plain CSS plus plain ES modules. No build step, no framework, no
dependencies. You write HTML; two files make it work.

Paths below are relative to the eva-ui directory (the one containing `css/`,
`js/`, `docs/`). Find it first and use the project's real path to it.

## Read before writing

- `docs/GUIDE.md`: setup, data passing, application patterns, deployment.
- `docs/API.md`: every custom element with its attributes, properties, types
  and defaults. Generated from the code; trust it over memory.
- `examples/dashboard.html`: a complete working page with live data. Start
  from it for any dashboard.
- `site/components/<name>.html`: the reference page for one component, with
  runnable examples, events, methods and data shapes. Read the page for each
  component you use.
- The comment at the top of `js/components/<name>.js`: the authoritative
  description of that component.

Never guess an attribute, class or event name. Look it up in the files above.

## Rules that are easy to get wrong

1. Every component must be inside `<div class="eva-shell">`. Dialogs,
   popovers, tooltips and toasts too. Outside a shell nothing is styled.
2. Theme is `data-theme` on the shell: `original` (default), `red`,
   `episode-bw`, `sound-only`, `modern`, `mono`. Do not invent theme names.
3. The page must be served over HTTP; modules do not load from `file://`.
4. Structured data goes in as a JS property, a JSON attribute, or a child
   `<script type="application/json" data-prop="<property>">`. To update,
   assign a **new** array or object. In-place mutation is not detected.
5. Attributes are kebab-case, properties camelCase (`show-value` /
   `showValue`). A boolean that defaults to on is turned off with
   `attr="false"`.
6. Events are `eva-<name>`, bubble, and carry data in `event.detail`.
7. Where upstream docs or habit say `title`, eva-ui uses `heading`.
8. Page layout is not provided. Write your own grid or flex CSS, outside any
   cascade layer. All eva-ui rules are in `@layer eva`, so unlayered rules
   override them; never use `!important` to beat eva-ui.
9. Use tokens for colour and type: `var(--eva-accent)`, `--eva-bg`,
   `--eva-surface`, `--eva-ink`, `--eva-muted`, `--eva-border`, `--eva-mint`,
   `--eva-alert`, `--eva-blue`, `--eva-font-telop`, `--eva-font-mono`. Do not
   hard-code colours; they must follow the theme.
10. Do not edit `css/base.css` or `css/themes.css`; they are imported from
    upstream by a script. Put overrides in your own stylesheet.
11. Opt-in parts are not in `eva.js` / `eva.css` and must be linked
    explicitly: flow (`css/components/flow.css` + `js/components/flow.js`),
    the WebGPU post layer (`js/components/post-layer.js`, then
    `<eva-post-layer>` as a direct child of the shell), and prose typography
    (`css/typeset.css`).
12. Prefer the native element eva-ui styles over a custom widget:
    `<button class="eva-btn">`, `<dialog class="eva-dialog">`, the `popover`
    attribute, `<details>`, `<input type="range" class="eva-slider">`.

## Page skeleton

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="PATH/css/fonts-google.css">
  <link rel="stylesheet" href="PATH/css/eva.css">
  <script type="module" src="PATH/js/eva.js"></script>
</head>
<body class="eva-page">
  <div class="eva-shell" data-theme="modern">
    <!-- content -->
  </div>
</body>
</html>
```

Leave `eva-page` off `<body>` when embedding a shell inside an existing page.

## Choosing a component

| Data or need                         | Component                                                            |
| ------------------------------------ | -------------------------------------------------------------------- |
| One labelled number                  | `eva-stat-tile`                                                      |
| A state word                         | `eva-status-plate`, `.eva-badge`                                     |
| Value in a range with thresholds     | `eva-meter`                                                          |
| Task completion                      | `eva-progress`                                                       |
| Several values on one scale          | `eva-level-bars`                                                     |
| Series over time or category         | `eva-line-chart`, `eva-area-chart`, `eva-bar-chart`                  |
| Services, links and health           | `eva-system-map`                                                     |
| Step graph with states, display only | `eva-flow` (opt-in)                                                  |
| Phase or offset across channels      | `eva-sync-block`, `eva-phase-plot`, `eva-scope`, `eva-offset-strips` |
| Deadline                             | `eva-countdown`                                                      |
| Intensity field, signal trace        | `eva-hex-field`, `eva-waveform`                                      |
| Interrupt the user                   | `eva-emergency`, `eva-alert-flash`, `showToast()`                    |
| Records                              | `table.eva-table`                                                    |
| Forms and controls                   | the CSS primitives: see `site/components/`                           |

## Live data pattern

```js
const rows = [];
function onReading(r) {                 // from fetch, WebSocket or SSE
  rows.push({ t: r.time, p99: r.p99 });
  if (rows.length > 60) rows.shift();   // cap the series
  chart.data = [...rows];               // new array, or the chart will not redraw
  tile.value = String(Math.round(r.p99));
  tile.tone = r.p99 > 400 ? "alert" : "ok";
}
```

Update at most about once a second. Raise toasts and alarms on state changes,
not on every reading.

## Checking your work

Do not report a page as working until you have loaded it.

1. Serve the directory: `python3 -m http.server 4173` from the eva-ui root (or
   the project's own server).
2. Render it and read the console. From the eva-ui root:
   - `tools/shot.sh <url> <out-prefix> [width] [height]` writes a screenshot,
     the final DOM and the console log. Fast, but runs with the GPU off and a
     virtual clock, so it shows no post-layer glow and little animation.
   - `node tools/cdp.mjs <url> '<actions json>' [width] [height]` drives a real
     Chrome: `click`, `hover`, `key`, `eval`, `wait`, `shot`. Set `GPU=1` to
     see the Modern and Mono glow, `DPR=2` for a high-density screen. Read the
     comment at the top of the file for the action format.
3. Look at the screenshot. Check every theme the page offers, a narrow width
   (about 400px) for overflow, and that the console is empty.
4. Signs of the common mistakes: unstyled component (outside the shell, or CSS
   path wrong); empty `<eva-*>` element (script path wrong, or `file://`);
   chart not updating (same array reassigned or mutated in place).

## Changing eva-ui itself

Read `CONVENTIONS.md` first. Run `node --test test/` after any change to
`js/`, and `node tools/api-reference.mjs` after changing a component's props.
