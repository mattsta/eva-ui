// <eva-emergency-hex>: one emergency tile. A flat-top regular hexagon (level
// top and bottom edges, points at left and right), with a large ▲ centred in
// the upper part, the word running level across the middle between the side
// points, and a large ▼ centred in the lower part. Nothing inside is rotated.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.
//
//   <eva-emergency-hex word="EVACUATE" size="160" tone="amber"></eva-emergency-hex>
//
// Attributes: word, size (width in px; the height is sqrt(3)/2 of it),
// tone (red|amber|grey), lit (Modern and Mono fill the tile), ignite (strike
// once on mount), grain (on unless "false"; or an amount from 0 to 1),
// decorative (hidden from assistive technology).
//
// Plain SVG in a fixed viewBox, so it scales to any size and the theme's CSS
// recolours it: solid red with black ink in Original, a hairline outline in
// Modern and Mono. <eva-emergency> builds its wall from these tiles.
//
// Grain: one small fractal-noise texture (a data URI, so the browser decodes
// it once for every tile) is laid over the plate and the ink in hard-light
// blend, like printed or cel grain. It is grey noise, so Mono stays grey.

import { EvaElement, define } from "../core/element.js";
import { nextId, s, setAttrs } from "../core/dom.js";
import {
  GRAIN_URL,
  HEX_DOWN,
  HEX_H,
  HEX_POINTS,
  HEX_UP,
  HEX_VIEWBOX,
  grainAmount,
  hexHeight,
} from "../lib/emergency.js";

export { HEX_H, HEX_W } from "../lib/emergency.js";

/**
 * Build the tile drawing as an <svg>. With `root` (the default) the svg is a
 * complete tile: it carries the `eva-hex` class, the tone/lit/ignite data
 * attributes and its accessible name. Without it the svg is only the drawing,
 * for a host element that carries those itself.
 *
 * @param {{ word?: string, size?: number, tone?: string, lit?: boolean, ignite?: boolean,
 *   grain?: boolean | number | string, decorative?: boolean, root?: boolean }} [options]
 * @returns {SVGSVGElement}
 */
export function createEmergencyHex({
  word = "EMERGENCY",
  size = 200,
  tone = "red",
  lit = false,
  ignite = false,
  grain = true,
  decorative = false,
  root = true,
} = {}) {
  const amount = grainAmount(grain);
  const id = nextId("eva-hex-grain");
  const svg = s(
    "svg",
    { width: size, height: hexHeight(size), viewBox: HEX_VIEWBOX },
    amount > 0 &&
      s(
        "defs",
        null,
        s(
          "pattern",
          { id, patternUnits: "userSpaceOnUse", width: 90, height: 90 },
          s("image", { href: GRAIN_URL, width: 90, height: 90, preserveAspectRatio: "none" }),
        ),
      ),
    s("polygon", { class: "eva-hex-plate", points: HEX_POINTS }),
    s("polygon", { class: "eva-hex-mark", points: HEX_UP }),
    s("polygon", { class: "eva-hex-mark", points: HEX_DOWN }),
    s(
      "text",
      {
        class: "eva-hex-word",
        x: 100,
        y: HEX_H / 2,
        "text-anchor": "middle",
        "dominant-baseline": "central",
        textLength: 164,
        lengthAdjust: "spacingAndGlyphs",
      },
      word,
    ),
    amount > 0 &&
      s("polygon", { class: "eva-hex-grain", points: HEX_POINTS, fill: `url(#${id})`, style: { "--hex-grain": amount } }),
  );
  if (root) {
    setAttrs(svg, {
      class: "eva-hex",
      "data-tone": tone,
      "data-lit": lit,
      "data-ignite": ignite,
      "data-bloom": "text",
      "aria-hidden": decorative ? "true" : null,
      role: decorative ? null : "img",
      "aria-label": decorative ? null : word,
    });
  } else {
    // the drawing is the bloom source: the post layer rasters an <svg> shape by shape
    setAttrs(svg, { class: "eva-hex-svg", "data-bloom": "text", "aria-hidden": "true" });
  }
  return svg;
}

export class EvaEmergencyHex extends EvaElement {
  static props = {
    word: { type: String, default: "EMERGENCY" },
    size: { type: Number, default: 200 },
    tone: { type: String, default: "red" },
    lit: { type: Boolean },
    ignite: { type: Boolean },
    grain: { type: String, default: "true" },
    decorative: { type: Boolean },
  };

  static get observedAttributes() {
    const attrs = super.observedAttributes;
    // grain is on by default, so `el.grain = false` has to write grain="false"
    const d = Object.getOwnPropertyDescriptor(this.prototype, "grain");
    if (d && !d.set.evaFalse) {
      const set = function (v) {
        if (v === false) this.setAttribute("grain", "false");
        else d.set.call(this, v);
      };
      set.evaFalse = true;
      Object.defineProperty(this.prototype, "grain", { ...d, set });
    }
    return attrs;
  }

  mount() {
    this.classList.add("eva-hex");
  }

  render() {
    const { word, size, tone, lit, ignite, decorative } = this;
    setAttrs(this, {
      "data-tone": tone,
      "data-lit": lit,
      "data-ignite": ignite,
      "aria-hidden": decorative ? "true" : null,
      role: decorative ? null : "img",
      "aria-label": decorative ? null : word,
    });
    this.style.setProperty("--hex-size", `${size}px`);
    this.replaceChildren(createEmergencyHex({ word, size, grain: this.grain, root: false }));
  }
}

define("eva-emergency-hex", EvaEmergencyHex);
