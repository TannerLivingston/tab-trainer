// The shape of an exercise type, and fields several types share (key, tempo). See ./index.
import type { ChordSymbol, KeyRef } from '../numerals';
import type { VoicingStyle } from './voicings';
import { keyName } from '../scales';
import type { SongSpec } from './song';

/** Settings are flat and simple, so they can go in a link and make up the exercise's identity. */
export type Settings = Record<string, string | number>;

export interface FieldOption {
  value: string;
  label: string;
  /** Options with a group are shown under that heading. */
  group?: string;
}

/** One control in the Practice dialog. */
export interface Field<S extends Settings> {
  id: string;
  label: string;
  kind: 'select' | 'text' | 'number';
  /** A select's choices; a function when they depend on the other settings (a scale's shapes). */
  options?: FieldOption[] | ((s: S) => FieldOption[]);
  min?: number;
  max?: number;
  placeholder?: string;
  get(s: S): string;
  /** The new settings after the control changes (it may adjust other settings too). */
  set(s: S, value: string): S;
}

/** A chord of the exercise's key, voiced, for the dialog's "chords in this key" row. */
export interface KeyChord {
  numeral: string;
  name: string;
  frets: number[];
  barre: number[];
  /** MIDI pitch per string, highest string first; -1 = not played. */
  pitches: number[];
  /** The chord asked for and the style it's voiced in, for the voicing browser (`voicingOptions`). */
  chord?: ChordSymbol;
  style?: VoicingStyle;
  /** Set when the style had no shape for the chord: what's played instead. */
  note?: string;
}

/** Which chords of the key to show: triads, 7th chords or 9th chords. */
export type ChordSet = 'triads' | 'sevenths' | 'ninths';
export const CHORD_SETS: { id: ChordSet; label: string }[] = [
  { id: 'triads', label: 'Triads' },
  { id: 'sevenths', label: '7ths' },
  { id: 'ninths', label: '9ths' },
];

export interface ExerciseType<S extends Settings = Settings> {
  id: string;
  label: string;
  defaults: S;
  fields: Field<S>[];
  /** Fill in and correct settings read from storage or a link. */
  normalize(raw: Record<string, unknown>): S;
  /** Why these settings can't make an exercise, or '' when they can. */
  problem(s: S): string;
  build(s: S): SongSpec;
  /** The chords of the exercise's key, for the dialog to show (optional). */
  keyChords?(s: S, set?: ChordSet): { key: KeyRef; chords: KeyChord[] };
  /** Every chord the exercise plays, voiced as it's written: the chord sheet's voicing browser uses them. */
  voicedChords?(s: S): KeyChord[];
  /** Remember a voicing for a chord in the settings, so the exercise is written with it. */
  pickVoicing?(s: S, chord: ChordSymbol, frets: number[]): S;
  /**
   * Settings added after exercise ids were in use: left out of the id while they hold this value,
   * so older ids, links and practice logs still match.
   */
  idOmits?: Partial<S>;
  /** Settings that only choose voicings: part of the id (and the link), but not of the log's key. */
  logOmits?: (keyof S & string)[];
}

// ---------------------------------------------------------------------------------------------
// Shared fields, for exercise types whose settings have `key` (tonic pitch class), `mode` and `tempo`.

type Keyed = Settings & { key: number; mode: 'major' | 'minor' };

const KEY_OPTIONS: FieldOption[] = (['major', 'minor'] as const).flatMap((mode) =>
  // Keys in circle-of-fifths order, the way they're usually listed.
  [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5].map((major) => {
    const tonic = mode === 'major' ? major : (major + 9) % 12;
    return { value: `${tonic}:${mode}`, label: keyName({ tonic, mode }), group: mode === 'major' ? 'Major keys' : 'Minor keys' };
  }),
);

export function keyField<S extends Keyed>(): Field<S> {
  return {
    id: 'key',
    label: 'Key',
    kind: 'select',
    options: KEY_OPTIONS,
    get: (s) => `${s.key}:${s.mode}`,
    set: (s, v) => {
      const [tonic, mode] = v.split(':');
      return { ...s, key: Number(tonic), mode: mode === 'minor' ? 'minor' : 'major' };
    },
  };
}

export function tempoField<S extends Settings & { tempo: number }>(): Field<S> {
  return { id: 'tempo', label: 'Tempo (bpm)', kind: 'number', min: TEMPO.min, max: TEMPO.max, get: (s) => String(s.tempo), set: (s, v) => ({ ...s, tempo: Number(v) }) };
}

export const TEMPO = { min: 40, max: 220 };

/** Helpers for `normalize`: a value from a fixed list, or a whole number in a range. */
export const oneOf = <T extends string | number>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.find((a) => String(a) === String(v)) ?? fallback;
export const intIn = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && v !== '' && v !== null && v !== undefined ? Math.max(min, Math.min(max, n)) : fallback;
};
