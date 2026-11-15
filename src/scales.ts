// Keys and scales: detect the key of a passage from its notes, and describe a scale's notes and
// intervals so the fretboard can show where they fall.
import type * as alphaTab from '@coderline/alphatab';

type Score = alphaTab.model.Score;

export type ScaleType = 'major' | 'minor' | 'majorPent' | 'minorPent' | 'blues' | 'dorian' | 'mixolydian' | 'harmonicMinor';

export const SCALES: Record<ScaleType, { name: string; intervals: number[]; family: 'major' | 'minor' }> = {
  major: { name: 'Major', intervals: [0, 2, 4, 5, 7, 9, 11], family: 'major' },
  minor: { name: 'Natural minor', intervals: [0, 2, 3, 5, 7, 8, 10], family: 'minor' },
  majorPent: { name: 'Major pentatonic', intervals: [0, 2, 4, 7, 9], family: 'major' },
  minorPent: { name: 'Minor pentatonic', intervals: [0, 3, 5, 7, 10], family: 'minor' },
  blues: { name: 'Blues', intervals: [0, 3, 5, 6, 7, 10], family: 'minor' },
  dorian: { name: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10], family: 'minor' },
  mixolydian: { name: 'Mixolydian', intervals: [0, 2, 4, 5, 7, 9, 10], family: 'major' },
  harmonicMinor: { name: 'Harmonic minor', intervals: [0, 2, 3, 5, 7, 8, 11], family: 'minor' },
};

const DEGREES = ['R', '♭2', '2', '♭3', '3', '4', '♭5', '5', '♭6', '6', '♭7', '7'];
const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
/** Major keys written with flats (F, B♭, E♭, A♭, D♭, G♭); a minor key follows its relative major. */
const FLAT_MAJORS = new Set([5, 10, 3, 8, 1, 6]);

const mod12 = (n: number) => ((n % 12) + 12) % 12;

/** Spell a pitch class the way a key with this tonic and family would. */
export function spell(pc: number, tonic: number, family: 'major' | 'minor') {
  const major = family === 'major' ? tonic : mod12(tonic + 3);
  return (FLAT_MAJORS.has(mod12(major)) ? FLATS : SHARPS)[mod12(pc)];
}

export interface Key {
  tonic: number;
  mode: 'major' | 'minor';
  /** Correlation with the key profile, −1…1; under ~0.5 the passage doesn't sit clearly in one key. */
  confidence: number;
}

export const keyName = (k: Pick<Key, 'tonic' | 'mode'>) => `${spell(k.tonic, k.tonic, k.mode)} ${k.mode}`;

// Krumhansl–Kessler key profiles: how strongly each scale degree belongs to a major / minor key.
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlate(hist: number[], profile: number[], tonic: number) {
  const n = 12;
  const mx = hist.reduce((a, b) => a + b, 0) / n;
  const my = profile.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const x = hist[mod12(tonic + i)] - mx;
    const y = profile[i] - my;
    sxy += x * y;
    sxx += x * x;
    syy += y * y;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

/** Best-fitting key for a pitch-class histogram (index 0 = C), or null if it's empty. */
export function detectKey(hist: number[]): Key | null {
  if (!hist.some((v) => v > 0)) return null;
  let best: Key | null = null;
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const mode of ['major', 'minor'] as const) {
      const confidence = correlate(hist, mode === 'major' ? MAJOR_PROFILE : MINOR_PROFILE, tonic);
      if (!best || confidence > best.confidence) best = { tonic, mode, confidence };
    }
  }
  return best;
}

/**
 * How long each pitch class sounds in bars `start`…`end` (inclusive), across every pitched track.
 * Bass notes and the first note of each bar count a little extra, since they anchor the harmony.
 */
export function pitchHistogram(score: Score, start = 0, end = score.masterBars.length - 1): number[] {
  const hist = new Array(12).fill(0);
  for (const track of score.tracks) {
    for (const staff of track.staves) {
      if (staff.isPercussion) continue;
      for (let b = Math.max(0, start); b <= Math.min(end, staff.bars.length - 1); b++) {
        for (const voice of staff.bars[b].voices) {
          for (const beat of voice.beats) {
            if (beat.isRest) continue;
            const notes = beat.notes.filter((n) => !n.isDead && !n.isTieDestination);
            if (!notes.length) continue;
            const weight = beat.playbackDuration || 1;
            const low = Math.min(...notes.map((n) => n.realValue));
            for (const n of notes) {
              let w = weight;
              if (n.realValue === low) w *= 1.5;
              if (beat.index === 0) w *= 1.2;
              hist[mod12(n.realValue)] += w;
            }
          }
        }
      }
    }
  }
  return hist;
}

export interface ScaleChoice {
  /** Pitch class of the scale's root. */
  root: number;
  type: ScaleType;
}

/**
 * The root to use for `type` given a detected key: minor-family scales sit on the minor tonic and
 * major-family ones on the major tonic, so "C major" + minor pentatonic gives A minor pentatonic.
 */
export function rootFor(key: Pick<Key, 'tonic' | 'mode'>, type: ScaleType) {
  const family = SCALES[type].family;
  if (family === key.mode) return key.tonic;
  return family === 'minor' ? mod12(key.tonic + 9) : mod12(key.tonic + 3);
}

/** Scale degree label (R, ♭3, 5…) for each pitch class in the scale. */
export function scaleDegrees(choice: ScaleChoice): Map<number, string> {
  const out = new Map<number, string>();
  for (const i of SCALES[choice.type].intervals) out.set(mod12(choice.root + i), choice.type === 'blues' && i === 6 ? '♭5' : DEGREES[i]);
  return out;
}

export const scaleName = (choice: ScaleChoice) => {
  const family = SCALES[choice.type].family;
  return `${spell(choice.root, choice.root, family)} ${SCALES[choice.type].name.toLowerCase()}`;
};

/**
 * Hand positions for a scale on this tuning: one per scale note on the lowest string within the
 * first 12 frets. Each is a 5-fret window starting a fret below that note (the index finger's reach).
 * @param tuning open-string MIDI notes, highest string first
 * @param minFret first playable fret (the capo)
 */
export function scalePositions(choice: ScaleChoice, tuning: number[], minFret = 0): { fret: number; window: [number, number] }[] {
  const low = tuning[tuning.length - 1];
  const degrees = scaleDegrees(choice);
  const out: { fret: number; window: [number, number] }[] = [];
  for (let f = minFret; f <= minFret + 12; f++) {
    if (!degrees.has(mod12(low + f))) continue;
    const lo = Math.max(minFret, f === minFret ? f : f - 1);
    out.push({ fret: f, window: [lo, lo + 4] });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Scale shapes (roadmap #5): the fingerings guitarists learn a scale in. Pentatonic and blues
// scales come in five boxes (two notes per string); seven-note scales in the five CAGED shapes
// (each one a pentatonic box with the scale's two other notes filled in) or seven three-notes-per-
// string positions. Each shape is an exact set of spots, numbered from the one that starts on the
// root on the lowest string and going up the neck.

export type ShapeSystem = 'box' | 'caged' | '3nps';

export interface ShapeNote {
  /** 0 = highest string. */
  string: number;
  /** Counted from the nut. */
  fret: number;
  midi: number;
}

export interface ScaleShape {
  system: ShapeSystem;
  /** 0-based, in the system's usual order (box 1, E shape, position 1…). */
  index: number;
  /** "Box 2", "E shape", "Am shape", "Position 3". */
  name: string;
  /** Lowest and highest fret the shape uses. */
  window: [number, number];
  /** Every note of the shape, lowest pitch first, each pitch once. */
  notes: ShapeNote[];
}

export const SYSTEM_NAMES: Record<ShapeSystem, string> = { box: 'Pentatonic boxes', caged: 'CAGED shapes', '3nps': '3 notes per string' };

/** The shape systems a scale is played in: boxes for pentatonics and blues, CAGED or 3-per-string for the rest. */
export const shapeSystems = (type: ScaleType): ShapeSystem[] => (SCALES[type].intervals.length <= 6 ? ['box'] : ['caged', '3nps']);

/** How a shape is named in a sentence: "box 2", "the E shape", "position 3". */
export const shapePhrase = (s: Pick<ScaleShape, 'system' | 'name'>) => (s.system === 'caged' ? `the ${s.name}` : s.name.toLowerCase());

const MAX_FRET = 24;
const CAGED = ['E', 'D', 'C', 'A', 'G'];

/** Scale pitches from `start` upward, `perString` on each string from the lowest. */
function walk(pcs: Set<number>, tuning: number[], start: number, perString: number): ShapeNote[] {
  const out: ShapeNote[] = [];
  let p = start;
  for (let s = tuning.length - 1; s >= 0; s--) {
    for (let i = 0; i < perString; i++) {
      out.push({ string: s, fret: p - tuning[s], midi: p });
      do p++;
      while (!pcs.has(mod12(p)));
    }
  }
  return out;
}

/** Move a shape an octave up or down to keep it on the neck (above the capo, below fret 24). */
function onNeck(notes: ShapeNote[], minFret: number): ShapeNote[] {
  const lo = Math.min(...notes.map((n) => n.fret));
  const hi = Math.max(...notes.map((n) => n.fret));
  const shift = lo < minFret ? 12 : hi > MAX_FRET && lo - 12 >= minFret ? -12 : 0;
  return notes.map((n) => ({ ...n, fret: n.fret + shift, midi: n.midi + shift })).filter((n) => n.fret <= MAX_FRET);
}

const windowOf = (notes: ShapeNote[]): [number, number] => [Math.min(...notes.map((n) => n.fret)), Math.max(...notes.map((n) => n.fret))];

/**
 * Every scale note inside `window`, each pitch once. Where a pitch falls on two strings, it stays
 * where `keep` has it, else on the lower string unless that string already has three notes.
 */
function fill(pcs: Set<number>, tuning: number[], window: [number, number], keep: ShapeNote[]): ShapeNote[] {
  const byMidi = new Map<number, ShapeNote[]>();
  for (let s = tuning.length - 1; s >= 0; s--)
    for (let f = window[0]; f <= window[1]; f++) {
      const midi = tuning[s] + f;
      if (pcs.has(mod12(midi))) byMidi.set(midi, [...(byMidi.get(midi) ?? []), { string: s, fret: f, midi }]);
    }
  const out: ShapeNote[] = [];
  const perString = new Map<number, number>();
  for (const midi of [...byMidi.keys()].sort((a, b) => a - b)) {
    const options = byMidi.get(midi)!;
    const kept = keep.find((k) => k.midi === midi);
    const pick = (kept && options.find((o) => o.string === kept.string)) ?? options.find((o) => (perString.get(o.string) ?? 0) < 3) ?? options[0];
    perString.set(pick.string, (perString.get(pick.string) ?? 0) + 1);
    out.push(pick);
  }
  return out;
}

/**
 * The shapes of a scale in one system, numbered from the root on the lowest string and going up
 * the neck.
 * @param tuning open-string MIDI notes, highest string first
 * @param minFret first playable fret (the capo)
 */
export function scaleShapes(choice: ScaleChoice, tuning: number[], system: ShapeSystem, minFret = 0): ScaleShape[] {
  if (!tuning.length || !shapeSystems(choice.type).includes(system)) return [];
  const low = tuning[tuning.length - 1];
  let rootFret = minFret;
  while (mod12(low + rootFret - choice.root)) rootFret++;
  const family = SCALES[choice.type].family;
  const pcs = new Set(scaleDegrees(choice).keys());
  const pent = choice.type === 'blues' || system === 'caged' ? (family === 'major' ? 'majorPent' : 'minorPent') : choice.type;
  const pentPcs = new Set(scaleDegrees({ root: choice.root, type: pent }).keys());
  if (system === '3nps') {
    return SCALES[choice.type].intervals.map((iv, index) => {
      const notes = onNeck(walk(pcs, tuning, low + rootFret + iv, 3), minFret);
      return { system, index, name: `Position ${index + 1}`, window: windowOf(notes), notes };
    });
  }
  return SCALES[pent].intervals.map((iv, index) => {
    const box = onNeck(walk(pentPcs, tuning, low + rootFret + iv, 2), minFret);
    const window = windowOf(box);
    const notes = pent === choice.type ? box : fill(pcs, tuning, window, box);
    const name = system === 'caged' ? `${CAGED[index]}${family === 'minor' ? 'm' : ''} shape` : `Box ${index + 1}`;
    return { system, index, name, window, notes };
  });
}
