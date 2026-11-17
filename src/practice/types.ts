// The shape of an exercise type, and fields several types share (key, tempo). See ./index.
import type { ChordSymbol, KeyRef } from '../numerals';
import type { VoicingStyle } from './voicings';
import { keyName, spell } from '../scales';
import type { SongSpec } from './song';

/** Settings are flat and simple, so they can go in a link and make up the exercise's identity. */
export type Settings = Record<string, string | number>;

export interface FieldOption {
  value: string;
  label: string;
  /** Options with a group are shown under that heading. */
  group?: string;
}

/** One control in the Exercises dialog. A button's `set` runs when it's pressed (its value is ''). */
export interface Field<S extends Settings> {
  id: string;
  label: string;
  kind: 'select' | 'text' | 'number' | 'button';
  /** A button's tooltip, and what to say once it's pressed. */
  title?: string;
  pressed?: string;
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
// Shared fields. Every exercise names where it is the same way:
// - `keyField` ("Key: G major"): exercises in a key, with `key` (tonic pitch class) and `mode`;
// - `rootField` ("Root: A"): exercises on a scale, where the scale already says major or minor.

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
      const k = readKey(v, s.mode, { tonic: s.key, mode: s.mode }, true);
      return { ...s, key: k.tonic, mode: k.mode };
    },
  };
}

/** The root of a scale, spelled the way the scale's family spells it (A, B♭, F♯). */
export function rootField<S extends Settings & { root: number }>(family: (s: S) => 'major' | 'minor'): Field<S> {
  return {
    id: 'root',
    label: 'Root',
    kind: 'select',
    options: (s) => Array.from({ length: 12 }, (_, pc) => ({ value: String(pc), label: spell(pc, pc, family(s)) })),
    get: (s) => String(s.root),
    set: (s, v) => ({ ...s, root: readPc(v, s.root) }),
  };
}

const LETTER_PCS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** A pitch class from a number (0–11) or a note name ("A", "Bb", "F♯"); else the fallback. */
export function readPc(v: unknown, fallback: number): number {
  const text = String(v ?? '').trim();
  const name = /^([A-Ga-g])([b#♭♯]?)$/.exec(text);
  if (name) return (LETTER_PCS[name[1].toUpperCase()] + (/[#♯]/.test(name[2]) ? 1 : name[2] ? 11 : 0)) % 12;
  return intIn(text, 0, 11, fallback);
}

/**
 * A key, however it was written: the Key field's "9:minor", "A minor", "Am", "B♭ major", or a
 * tonic (number or name) with the mode given apart, as settings and older links have it. With
 * `strict`, a mode written in the key wins over `mode`; otherwise the separate `mode` does.
 */
export function readKey(key: unknown, mode: unknown, fallback: KeyRef, strict = false): KeyRef {
  const text = String(key ?? '').trim();
  const separate = mode === 'major' || mode === 'minor' ? mode : null;
  const m = /^([A-Ga-g][b#♭♯]?|\d+)\s*:?\s*(major|minor|maj|min|m)?$/i.exec(text);
  if (!m) return { tonic: intIn(text, 0, 11, fallback.tonic), mode: separate ?? fallback.mode };
  const written = m[2] ? (/^(m|min|minor)$/i.test(m[2]) && m[2] !== 'M' ? 'minor' : 'major') : null;
  return { tonic: readPc(m[1], fallback.tonic), mode: (strict ? (written ?? separate) : (separate ?? written)) ?? fallback.mode };
}

/** `key` and `mode` for settings read from storage or a link (see `readKey`). */
export function normalizeKey(raw: Record<string, unknown>, defaults: KeyRef): { key: number; mode: 'major' | 'minor' } {
  const k = readKey(raw.key, raw.mode, defaults);
  return { key: k.tonic, mode: k.mode };
}

/** A scale's root for settings read from storage or a link: `root`, or `key` as the chord exercises write it. */
export const normalizeRoot = (raw: Record<string, unknown>, fallback: number) => readPc(raw.root ?? raw.key, fallback);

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
