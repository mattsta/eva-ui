#!/usr/bin/env python3
"""One-time importer: upstream EVA-UI stylesheets -> css/ under the eva- prefix.

Usage: python3 tools/import-upstream-css.py <upstream styles dir> <css out dir>

Mechanical, order-preserving renames only, so the cascade is unchanged:
  --eva-<face>            -> --eva-font-<face>   (the nine font variables)
  --eu-*                  -> --eva-*
  eu-* (classes, keyframes) -> eva-*
  .eva-root               -> .eva-shell          (one root element, not two)
  [data-fui]              -> :is([data-theme="modern"], [data-theme="mono"])
  body:has(.eva-root ...) -> body.eva-page ...   (page chrome is opt-in)
Run it again only to pull a new upstream version; hand edits made to css/
afterwards would be overwritten.
"""
import re, sys, os

src, out = sys.argv[1], sys.argv[2]
FILES = {
    "evangelion.css": "base.css",
    "evangelion-themes.css": "themes.css",
    "evangelion-alert-flash.css": "components/alert-flash.css",
    "evangelion-area-chart.css": "components/area-chart.css",
    "evangelion-charts.css": "components/charts.css",
    "evangelion-connectors.css": "components/connectors.css",
    "evangelion-emergency.css": "components/emergency.css",
    "evangelion-flow.css": "components/flow.css",
    "evangelion-hex-field.css": "components/hex-field.css",
    "evangelion-meter.css": "components/meter.css",
    "evangelion-sync.css": "components/sync.css",
    "evangelion-system-map.css": "components/system-map.css",
    "evangelion-waveform.css": "components/waveform.css",
}
HEADER = ("/* eva-ui: derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.\n"
          "   Imported from %s by tools/import-upstream-css.py. */\n\n")
FUI = ':is([data-theme="modern"], [data-theme="mono"])'

def convert(css):
    css = re.sub(r"--eva-(geist-mono|geist|mincho|telop|display|serif|mono|wide|type)(?![a-z0-9-])", r"--eva-font-\1", css)
    css = css.replace("--eu-", "--eva-")
    css = re.sub(r"(?<![a-zA-Z0-9_-])eu-", "eva-", css)
    # ff.bio-only rule: hides a site overlay
    css = re.sub(r'body:has\(\.eva-root\) > div\[aria-hidden="true"\] \{[^}]*\}\n*', "", css)
    css = css.replace("body:has(.eva-root)", "body.eva-page")
    css = css.replace("body:has(.eva-shell", "body.eva-page:has(.eva-shell")
    css = css.replace(".eva-root", ".eva-shell")
    css = css.replace("[data-fui]", FUI)
    return css

for a, b in FILES.items():
    css = convert(open(os.path.join(src, a), encoding="utf-8").read())
    if b == "base.css":
        n = css.count("  min-height: 100dvh;\n")
        assert n == 2, n
        css = css.replace("  min-height: 100dvh;\n", "")
        css += ("\n/* Full-page use is opt-in: <body class=\"eva-page\"> or .eva-shell.eva-fill */\n"
                "body.eva-page { margin: 0; }\n"
                "body.eva-page > .eva-shell,\n.eva-shell.eva-fill {\n  min-height: 100dvh;\n}\n")
    assert "eu-" not in re.sub(r"[a-zA-Z0-9]eu-", "", css), b
    assert "data-fui" not in css
    p = os.path.join(out, b)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, "w", encoding="utf-8").write(HEADER % a + css)
    print("wrote", b, css.count("\n"))
