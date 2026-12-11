// Pure maths for the telemetry gauges: <eva-meter> and <eva-level-bars>.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.

/** Clamp `n` to `lo`..`hi`. */
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

const clamp01 = (n) => clamp(n, 0, 1);
const given = (n) => n !== undefined && n !== null;

/** Tone drawn for each meter level when no fixed tone is set. */
export const LEVEL_TONE = { optimum: "mint", suboptimal: "amber", critical: "red" };

/**
 * The HTML `<meter>` region algorithm: where `value` falls against
 * `low` / `high` / `optimum`.
 * @param {number} value
 * @param {{ min?: number, max?: number, low?: number|null, high?: number|null, optimum?: number|null }} [range]
 * @returns {"optimum"|"suboptimal"|"critical"}
 */
export function meterLevel(value, { min = 0, max = 100, low, high, optimum } = {}) {
  const v = clamp(value, min, max);
  const lo = clamp(low ?? min, min, max);
  const hi = clamp(high ?? max, lo, max);
  const opt = clamp(optimum ?? (min + max) / 2, min, max);
  if (opt < lo) return v <= lo ? "optimum" : v <= hi ? "suboptimal" : "critical";
  if (opt > hi) return v >= hi ? "optimum" : v >= lo ? "suboptimal" : "critical";
  return v >= lo && v <= hi ? "optimum" : "suboptimal";
}

/** Where `n` sits between `min` and `max`, 0 to 1. A zero-width range counts as width 1. */
export function meterFraction(n, min = 0, max = 100) {
  return clamp01((n - min) / (max - min || 1));
}

/** A CSS percentage with three decimals, as the marks and ticks are positioned. */
export const percentText = (fraction) => `${(fraction * 100).toFixed(3)}%`;

/**
 * Interval count for the `ticks` input: `true` or an empty attribute means 10,
 * a number means that many (at least 1), anything else means no ticks.
 * @param {boolean|number|string|null|undefined} ticks
 */
export function meterTickCount(ticks) {
  if (ticks === true || ticks === "" || ticks === "true") return 10;
  if (ticks === false || ticks === null || ticks === undefined || ticks === "false") return 0;
  const n = Number(ticks);
  return Number.isFinite(n) ? Math.max(1, Math.round(n)) : 0;
}

/**
 * Tick marks for `count` intervals: `count + 1` marks, with the first, the
 * last and the exact middle flagged major.
 * @returns {{ at: string, major: boolean }[]}
 */
export function meterTicks(count) {
  if (!(count > 0)) return [];
  return Array.from({ length: count + 1 }, (_, i) => ({
    at: percentText(i / count),
    major: i === 0 || i === count || i * 2 === count,
  }));
}

/**
 * Positions of the `low` and `high` threshold marks. Marks default to on when
 * either bound is given; a bound on or outside the range draws nothing.
 * @returns {string[]} CSS percentages
 */
export function meterMarks({ min = 0, max = 100, low, high, marks } = {}) {
  const show = marks ?? (given(low) || given(high));
  if (!show) return [];
  return [low, high].filter((n) => given(n) && n > min && n < max).map((n) => percentText(meterFraction(n, min, max)));
}

/**
 * Cell counts for a segmented meter.
 * @returns {{ cells: number, lit: number }} `cells` is 0 for a continuous bar
 */
export function meterCells(value, { min = 0, max = 100, segments } = {}) {
  const cells = segments && segments > 0 ? Math.round(segments) : 0;
  return { cells, lit: cells ? Math.round(meterFraction(value, min, max) * cells) : 0 };
}

/**
 * Everything <eva-level-bars> draws, worked out from its inputs.
 *
 * Each column lights `round(fraction * segments)` cells from the bottom, and
 * at least one whenever its value is above zero. A column whose fraction is
 * below the threshold is "bad" (red) unless it has a tone of its own.
 *
 * @param {{
 *   columns?: { key: string, label?: string|number, value: number, max?: number, tone?: string }[],
 *   segments?: number, max?: number, threshold?: number|null,
 * }} input
 * @returns {{
 *   segments: number,
 *   limit: number|undefined,
 *   columns: {
 *     key: string, label: string|number|undefined, name: string, max: number, now: number,
 *     fraction: number, lit: number, below: boolean, bad: boolean,
 *     tone: "amber"|"grey"|undefined, valueText: string,
 *   }[],
 * }} `limit` is the threshold as a 0..1 fraction of `max`
 */
export function levelBarsModel({ columns = [], segments = 8, max = 100, threshold } = {}) {
  const n = Math.max(1, Math.round(segments));
  const limit = given(threshold) ? clamp01(threshold / (max || 1)) : undefined;
  return {
    segments: n,
    limit,
    columns: columns.map((c) => {
      const colMax = c.max ?? max;
      const fraction = clamp01(c.value / (colMax || 1));
      const lit = c.value <= 0 ? 0 : Math.max(1, Math.round(fraction * n));
      const below = limit !== undefined && fraction < limit;
      const tone = given(c.tone) ? c.tone : undefined;
      const pctText = `${Math.round(fraction * 100)}%`;
      return {
        key: c.key,
        label: given(c.label) ? c.label : undefined,
        name: given(c.label) ? String(c.label) : c.key,
        max: colMax,
        now: Math.min(colMax, Math.max(0, c.value)),
        fraction,
        lit,
        below,
        bad: tone === "red" || (tone === undefined && below),
        tone: tone === "amber" || tone === "grey" ? tone : undefined,
        valueText: below ? `${pctText}, below threshold` : pctText,
      };
    }),
  };
}

/** Which cells of a column are lit, top to bottom. */
export function levelBarsCells(lit, segments) {
  return Array.from({ length: segments }, (_, i) => segments - i <= lit);
}
