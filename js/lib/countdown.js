// Pure logic for the countdown: the seven-segment glyph tables, the time
// formatting and the drain / recharge clock.
// Derived from EVA-UI (https://www.ff.bio/ui/evangelion), MIT.

/** Lit segments per character, one bit per entry of SEG_POLYS (bit 0 = top). */
export const DIGIT_MAP = {
  0: 0b0111111,
  1: 0b0000110,
  2: 0b1011011,
  3: 0b1001111,
  4: 0b1100110,
  5: 0b1101101,
  6: 0b1111101,
  7: 0b0000111,
  8: 0b1111111,
  9: 0b1101111,
  "-": 0b1000000,
  " ": 0b0000000,
};

/** Bevelled segment outlines in a 56 x 100 cell: top, upper right, lower right, bottom, lower left, upper left, middle. */
export const SEG_POLYS = [
  "8,2 48,2 40,14 16,14",
  "51,5 54,10 54,46 47,49 41,42 42,16",
  "47,51 54,54 54,90 51,95 42,84 41,58",
  "16,86 40,86 48,98 8,98",
  "9,51 15,58 14,84 5,95 2,90 2,54",
  "5,5 14,16 15,42 9,49 2,46 2,10",
  "11,50 18,43 38,43 45,50 38,57 18,57",
];

/** The segment mask of a character; unknown characters are blank. */
export const segmentMask = (ch) => DIGIT_MAP[ch] ?? 0;

/** Which of the seven segments are lit for a character, in SEG_POLYS order. */
export function segmentsOf(ch) {
  const mask = segmentMask(ch);
  return SEG_POLYS.map((_, i) => (mask & (1 << i)) !== 0);
}

/**
 * The seven glyph slots of the M:SS:CC display inside its 338 x 104 viewBox:
 * one minutes digit, two seconds digits and two smaller centisecond digits.
 * @returns {{ ch: string, x: number, scale: number, yOff: number }[]}
 */
export function digitLayout(mins = "0", secs = "00", centis = "00") {
  return [
    { ch: mins[0] ?? "0", x: 6, scale: 1, yOff: 0 },
    { ch: ":", x: 66, scale: 1, yOff: 0 },
    { ch: secs[0] ?? "0", x: 86, scale: 1, yOff: 0 },
    { ch: secs[1] ?? "0", x: 150, scale: 1, yOff: 0 },
    { ch: ":", x: 212, scale: 0.78, yOff: 22 },
    { ch: centis[0] ?? "0", x: 230, scale: 0.78, yOff: 22 },
    { ch: centis[1] ?? "0", x: 280, scale: 0.78, yOff: 22 },
  ];
}

/**
 * Split a time in seconds into the display strings. Negative and non-finite
 * times read as zero; centiseconds are truncated, not rounded.
 * @param {number} seconds
 * @returns {{ mins: string, secs: string, centis: string, text: string }}
 */
export function formatCountdown(seconds) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  // work in whole centiseconds; the rounding absorbs binary noise (294.08 * 100)
  const total = Math.floor(Math.round(safe * 1e5) / 1e3);
  const mins = String(Math.floor(total / 6000));
  const secs = String(Math.floor((total % 6000) / 100)).padStart(2, "0");
  const centis = String(total % 100).padStart(2, "0");
  return { mins, secs, centis, text: `${mins}:${secs}.${centis}` };
}

/** Drain tempos, in display seconds per real second. */
export const TEMPO_RATES = { stop: 0, slow: 0.45, normal: 1, racing: 1.4, danger: 2.8 };

/** Tempo names in display order. */
export const TEMPOS = Object.keys(TEMPO_RATES);

/** Recharge speed on external power, in display seconds per real second. */
export const EXTERNAL_RATE = 7;

/** A looping countdown restarts this far below its duration. */
export const LOOP_GAP = 0.01;

/** Interval between display updates, in milliseconds. */
export const TICK_MS = 50;

/**
 * Signed speed of the clock in display seconds per real second: negative
 * while draining on internal power, positive while recharging on external.
 */
export function clockRate(power, tempo) {
  if (power === "external") return EXTERNAL_RATE;
  return -(TEMPO_RATES[tempo] ?? TEMPO_RATES.normal);
}

/**
 * Where the clock stands `elapsed` real seconds after it read `remaining`.
 *
 * Internal power drains at the tempo's rate. Reaching zero completes the
 * countdown: it holds at zero, or with `loop` restarts just below `duration`
 * and keeps draining. External power recharges up to `chargeMax` and never
 * completes.
 *
 * @param {number} remaining seconds on the clock at the anchor
 * @param {number} elapsed real seconds since the anchor
 * @param {{ power?: string, tempo?: string, duration?: number, chargeMax?: number|null, loop?: boolean }} [opts]
 * @returns {{ remaining: number, completed: number }} `completed` counts the zero crossings
 */
export function advanceCountdown(remaining, elapsed, { power = "internal", tempo = "normal", duration = 300, chargeMax, loop = false } = {}) {
  const rate = clockRate(power, tempo);
  const dt = Math.max(0, elapsed);
  if (rate > 0) {
    return { remaining: Math.min(chargeMax ?? duration, remaining + rate * dt), completed: 0 };
  }
  if (rate === 0 || dt === 0) return { remaining, completed: 0 };
  const next = remaining + rate * dt;
  if (next > 0) return { remaining: next, completed: 0 };
  if (remaining <= 0 && !loop) return { remaining: 0, completed: 0 };
  const period = duration - LOOP_GAP;
  if (!loop || !(period > 0)) return { remaining: 0, completed: 1 };
  const over = -next;
  return { remaining: period - (over % period), completed: 1 + Math.floor(over / period) };
}
