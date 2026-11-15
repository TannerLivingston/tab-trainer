// Chord voicings for standard tuning: where to put your fingers for a chord in a given style.
// Open chords come from a table of the usual first-position shapes; barre chords are the E- and
// A-shapes moved up the neck; triads sit on the top three strings; power chords are root and 5th.
import type { ChordSymbol } from '../numerals';

export type VoicingStyle = 'open' | 'eShape' | 'aShape' | 'triads' | 'power';

export const VOICINGS: { id: VoicingStyle; label: string }[] = [
  { id: 'open', label: 'Open chords' },
  { id: 'eShape', label: 'E-shape barre' },
  { id: 'aShape', label: 'A-shape barre' },
  { id: 'triads', label: 'Triads, top strings' },
  { id: 'power', label: 'Power chords' },
];

export interface Voicing {
  /** The chord as voiced: triads and power chords leave notes out, so their name can differ. */
  chord: ChordSymbol;
  /** Fret per string, highest string first (standard tuning); -1 = not played. */
  frets: number[];
  barre: number[];
}

/** Standard tuning, highest string first. */
const TUNING = [64, 59, 55, 50, 45, 40];
const mod12 = (n: number) => ((n % 12) + 12) % 12;

// Movable shapes, low string first: frets relative to the root's fret; null = not played.
type Shape = (number | null)[];
const E_SHAPES: Record<string, Shape> = {
  '': [0, 2, 2, 1, 0, 0],
  m: [0, 2, 2, 0, 0, 0],
  '7': [0, 2, 0, 1, 0, 0],
  m7: [0, 2, 0, 0, 0, 0],
  maj7: [0, null, 1, 1, 0, null],
  sus4: [0, 2, 2, 2, 0, 0],
  '6': [0, null, -1, 1, 0, null],
  dim: [0, 1, 2, 0, null, null],
  'm7♭5': [0, null, 0, 0, -1, null],
  dim7: [0, null, -1, 0, -1, null],
  aug: [0, null, 2, 1, 1, null],
  '5': [0, 2, 2, null, null, null],
};
const A_SHAPES: Record<string, Shape> = {
  '': [null, 0, 2, 2, 2, 0],
  m: [null, 0, 2, 2, 1, 0],
  '7': [null, 0, 2, 0, 2, 0],
  m7: [null, 0, 2, 0, 1, 0],
  maj7: [null, 0, 2, 1, 2, 0],
  sus4: [null, 0, 2, 2, 3, 0],
  sus2: [null, 0, 2, 2, 0, 0],
  '6': [null, 0, 2, 2, 2, 2],
  '9': [null, 0, -1, 0, 0, 0],
  dim: [null, 0, 1, 2, 1, null],
  'm7♭5': [null, 0, 1, 0, 1, null],
  dim7: [null, 0, 1, -1, 1, null],
  aug: [null, 0, 3, 2, 2, null],
  '5': [null, 0, 2, 2, null, null],
};

// First-position chords, highest string first, keyed "root:suffix".
const OPEN: Record<string, number[]> = {
  '0:': [0, 1, 0, 2, 3, -1],
  '0:7': [0, 1, 3, 2, 3, -1],
  '0:maj7': [0, 0, 0, 2, 3, -1],
  '2:': [2, 3, 2, 0, -1, -1],
  '2:m': [1, 3, 2, 0, -1, -1],
  '2:7': [2, 1, 2, 0, -1, -1],
  '2:m7': [1, 1, 2, 0, -1, -1],
  '2:maj7': [2, 2, 2, 0, -1, -1],
  '2:sus4': [3, 3, 2, 0, -1, -1],
  '2:sus2': [0, 3, 2, 0, -1, -1],
  '4:': [0, 0, 1, 2, 2, 0],
  '4:m': [0, 0, 0, 2, 2, 0],
  '4:7': [0, 0, 1, 0, 2, 0],
  '4:m7': [0, 0, 0, 0, 2, 0],
  '4:maj7': [0, 0, 1, 1, 2, 0],
  '4:sus4': [0, 0, 2, 2, 2, 0],
  '5:': [1, 1, 2, 3, -1, -1],
  '5:maj7': [0, 1, 2, 3, -1, -1],
  '7:': [3, 0, 0, 0, 2, 3],
  '7:7': [1, 0, 0, 0, 2, 3],
  '9:': [0, 2, 2, 2, 0, -1],
  '9:m': [0, 1, 2, 2, 0, -1],
  '9:7': [0, 2, 0, 2, 0, -1],
  '9:m7': [0, 1, 0, 2, 0, -1],
  '9:maj7': [0, 2, 1, 2, 0, -1],
  '9:sus4': [0, 3, 2, 2, 0, -1],
  '9:sus2': [0, 0, 2, 2, 0, -1],
  '11:7': [2, 0, 2, 1, 2, -1],
};

/** The nearest triad to a chord: what top-string triads and fallbacks play. */
export function triadOf(suffix: string): string {
  if (suffix === 'm7♭5' || suffix.startsWith('dim')) return 'dim';
  if (suffix.startsWith('aug')) return 'aug';
  if (suffix.startsWith('sus2')) return 'sus2';
  if (suffix.includes('sus')) return 'sus4';
  if (suffix === '5') return '5';
  return /^m(?!aj)/.test(suffix) ? 'm' : '';
}

/** Semitones above the root for the triads used on the top strings. */
const TRIAD_TONES: Record<string, number[]> = { '': [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7], '5': [0, 7] };

function placeShape(root: number, suffix: string, lowString: 'E' | 'A'): Voicing | null {
  const shape = (lowString === 'E' ? E_SHAPES : A_SHAPES)[suffix];
  if (!shape) return null;
  let fret = mod12(root - (lowString === 'E' ? 4 : 9));
  const lowest = Math.min(...shape.filter((x): x is number => x !== null));
  if (fret + lowest < 0) fret += 12;
  const lowToHigh = shape.map((x) => (x === null ? -1 : fret + x));
  // One finger across every string when the shape has the root's fret on both outer strings.
  const barre = fret > 0 && lowToHigh[lowToHigh.length - 1] === fret;
  return { chord: { root, suffix }, frets: lowToHigh.reverse(), barre: barre ? [fret] : [] };
}

/** Every way to play a triad on the top three strings within a four-fret span, up to fret 15. */
function topStringTriads(root: number, suffix: string): Voicing[] {
  const tones = TRIAD_TONES[suffix].map((i) => mod12(root + i));
  const out: Voicing[] = [];
  const fretsFor = (open: number) => [...Array(16).keys()].filter((f) => tones.includes(mod12(open + f)));
  for (const e of fretsFor(TUNING[0]))
    for (const b of fretsFor(TUNING[1]))
      for (const g of fretsFor(TUNING[2])) {
        const frets = [e, b, g];
        const pcs = new Set(frets.map((f, i) => mod12(TUNING[i] + f)));
        if (pcs.size < tones.length || Math.max(...frets) - Math.min(...frets) > 3) continue;
        // Turned upside down a sus chord is another sus chord (Dsus4 = Gsus2/D) and an augmented one is
        // another augmented one: keep their root lowest so the name stays true.
        if ((suffix.startsWith('sus') || suffix === 'aug') && mod12(TUNING[2] + g) !== mod12(root)) continue;
        out.push({ chord: { root, suffix }, frets: [e, b, g, -1, -1, -1], barre: [] });
      }
  return out;
}

/** Average fretted position: how far up the neck a voicing sits. */
export const position = (v: Voicing) => {
  const fretted = v.frets.filter((f) => f > 0);
  return fretted.length ? fretted.reduce((a, b) => a + b, 0) / fretted.length : 0;
};

/**
 * Voice a chord in a style. Chords a style has no shape for fall back to the other barre shape,
 * then to the nearest triad. With `near`, picks the candidate closest to that fret position
 * (so a progression stays in one area of the neck); otherwise the lowest.
 */
export function voiceChord(chord: ChordSymbol, style: VoicingStyle, near?: number): Voicing {
  const { root } = chord;
  let suffix = chord.suffix;
  let candidates: Voicing[] = [];
  const barres = (s: string, order: ('E' | 'A')[]) => order.map((l) => placeShape(root, s, l)).filter((v): v is Voicing => !!v);
  if (style === 'triads') {
    candidates = topStringTriads(root, triadOf(suffix));
  } else if (style === 'power') {
    candidates = barres('5', ['E', 'A']);
  } else {
    const order: ('E' | 'A')[] = style === 'aShape' ? ['A', 'E'] : ['E', 'A'];
    const open = style === 'open' ? OPEN[`${root}:${suffix}`] : undefined;
    if (open) candidates = [{ chord: { root, suffix }, frets: open, barre: [] }];
    else {
      for (const s of [suffix, triadOf(suffix)]) {
        // Open style takes either barre shape; a barre style only falls back to the other one.
        const shapes = barres(s, order);
        candidates = style === 'open' ? shapes : shapes.slice(0, 1);
        if (candidates.length) {
          suffix = s;
          break;
        }
      }
    }
  }
  const target = near ?? (style === 'triads' ? 5 : 0);
  const score = (v: Voicing) => Math.abs(position(v) - target) + (Math.max(...v.frets) - Math.min(...v.frets.filter((f) => f >= 0))) * 0.01;
  return candidates.reduce((best, v) => (score(v) < score(best) ? v : best));
}

/** MIDI pitches of a voicing, highest string first (-1 where not played). */
export const voicingPitches = (v: Voicing) => v.frets.map((f, i) => (f < 0 ? -1 : TUNING[i] + f));
