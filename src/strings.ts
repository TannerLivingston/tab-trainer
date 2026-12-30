// String colours: every string has its own colour, the same one on the tab, the neck and the bar
// map. The colours themselves are CSS custom properties (--s1 … --s8 in style.css), so they follow
// the light and dark themes; this decides which string gets which.

export const STRING_COLORS = 8;

/**
 * The colour number (1–8) of a string, counted from the highest (0). On a bass the numbers start
 * further along, so its G, D, A and E look like the same-named strings of a guitar.
 * @param tuning open-string MIDI notes, highest first
 */
export function stringColor(string: number, tuning: number[]): number {
  return ((firstColor(tuning) - 1 + string) % STRING_COLORS) + 1;
}

/** The colour number of a tuning's highest string. */
export function firstColor(tuning: number[]): number {
  const top = tuning[0] ?? 64;
  // Basses top out at G2 (4 and 5 strings) or C3 (6 strings); the lowest guitar tunings stay above.
  if (top <= 45) return 3;
  if (top <= 50) return 2;
  return 1;
}
