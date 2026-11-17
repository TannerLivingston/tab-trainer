// Roman numerals: name chords by their place in a key (Em in G major → vi) and back again
// (I–V–vi–IV in G → G D Em C). Numerals count from the major scale in both modes, so a minor key
// reads i ii° ♭III iv v ♭VI ♭VII, and chords from outside the key get a ♭ or ♯ (♭VII in a major key).
//
// Chords are { root, suffix }: `root` is a pitch class (0 = C) and `suffix` is the quality as the
// chord names in `src/chords.ts` write it: '', 'm', '7', 'maj7', 'm7', 'dim', 'm7♭5', '5', 'sus4'…
import { spell, type Key } from './scales';

export type KeyRef = Pick<Key, 'tonic' | 'mode'>;

export interface ChordSymbol {
  root: number;
  suffix: string;
  /** A slash chord's bass note (pitch class), when it isn't the root: C/E → 4. */
  bass?: number | null;
}

const mod12 = (n: number) => ((n % 12) + 12) % 12;

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
/** Semitones above the tonic → [degree index, accidental]. ♯IV rather than ♭V for the tritone. */
const DEGREE_OF: [number, number][] = [
  [0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [3, 1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0],
];
const LETTERS = 'CDEFGAB';
const LETTER_PCS = [0, 2, 4, 5, 7, 9, 11];
const ACC = (a: number) => (a < 0 ? '♭'.repeat(-a) : '♯'.repeat(a));

/** Write ASCII accidentals as ♭ / ♯ (b5 → ♭5, #11 → ♯11), keeping a leading note letter's own "b". */
const tidy = (s: string) => s.replace(/b(?=\d)/g, '♭').replace(/#/g, '♯');

/** Split a chord name like "F♯m7", "Bb/D" or "Cmaj7" into root, suffix and bass (pitch classes). */
export function parseChord(name: string): (ChordSymbol & { bass: number | null }) | null {
  // The suffix may hold one slash of its own (C6/9); a slash before a note letter is the bass.
  const m = /^([A-G])([♭♯b#]*)((?:[^/]|\/(?=9))*)(?:\/([A-G])([♭♯b#]*))?$/.exec(name.trim());
  if (!m) return null;
  const pc = (letter: string, acc: string) => mod12(LETTER_PCS[LETTERS.indexOf(letter)] + [...acc].reduce((n, c) => n + (c === '♯' || c === '#' ? 1 : -1), 0));
  return { root: pc(m[1], m[2]), suffix: normalizeSuffix(m[3]), bass: m[4] ? pc(m[4], m[5]) : null };
}

/** Common alternative spellings → the suffixes `nameChord` uses. */
function normalizeSuffix(s: string): string {
  s = tidy(s.trim());
  s = s.replace(/^(M|Maj|Δ)(?=\d|$)/, 'maj');
  if (s === 'maj') return '';
  if (/^(min|-)/.test(s)) s = s.replace(/^(min|-)/, 'm');
  if (s.startsWith('°')) s = 'dim' + s.slice(1);
  if (s === 'ø' || s === 'ø7' || s === 'm7(♭5)') return 'm7♭5';
  if (s.startsWith('+')) s = 'aug' + s.slice(1);
  // Alterations in brackets (7(♯9), maj7(♯11)), and other common ways to write the richer chords.
  s = s.replace(/\(([♭♯]\d+)\)/g, '$1');
  if (s === '69' || s === '6add9') return '6/9';
  if (s === 'madd9') return 'm(add9)';
  if (s === 'mmaj7' || s === 'mM7') return 'm(maj7)';
  if (s === 'sus') return 'sus4';
  if (s === '7sus') return '7sus4';
  return s;
}

/** Whether a suffix makes the numeral lower case (minor and diminished chords). */
const isMinor = (suffix: string) => /^m(?!aj)/.test(suffix) || suffix.startsWith('dim');

/** The numeral's quality marks for a chord suffix: m7 → 7, dim → °, m7♭5 → ø7, aug → +. */
function numeralSuffix(suffix: string): string {
  if (suffix === 'm7♭5') return 'ø7';
  if (suffix.startsWith('dim')) return '°' + suffix.slice(3);
  if (suffix.startsWith('aug')) return '+' + suffix.slice(3);
  if (isMinor(suffix)) return suffix.slice(1);
  return suffix;
}

/** Roman numeral for a chord in a key: { root: E, suffix: 'm' } in G major → "vi". */
export function toNumeral(chord: ChordSymbol, key: KeyRef): string {
  const [degree, acc] = DEGREE_OF[mod12(chord.root - key.tonic)];
  const roman = ROMAN[degree];
  return ACC(acc) + (isMinor(chord.suffix) ? roman.toLowerCase() : roman) + numeralSuffix(chord.suffix);
}

/** Roman numeral for a chord name in a key ("Em" in G major → "vi"); '' if the name can't be read. */
export function numeralFor(name: string, key: KeyRef): string {
  const c = parseChord(name);
  return c ? toNumeral(c, key) : '';
}

const NUMERAL = /^([♭♯b#]*)(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)(.*)$/;

/**
 * The chord a numeral stands for in a key: "vi" in G major → { root: E, suffix: 'm' }.
 * Takes ♭/♯ prefixes (♭VII), quality marks (°, ø7, +, 7, maj7, sus4…) and secondary chords
 * (V/V → the V of the V). Returns null for anything else.
 */
export function fromNumeral(numeral: string, key: KeyRef): ChordSymbol | null {
  const text = numeral.trim();
  // A slash before a numeral is a secondary chord (V/V); I6/9 is a quality.
  const slash = text.search(/\/(?=[♭♯b#]*[IViv])/);
  if (slash > 0) {
    // Secondary chord: the numeral before the slash, in the major key of the chord after it.
    const target = fromNumeral(text.slice(slash + 1), key);
    return target ? fromNumeral(text.slice(0, slash), { tonic: target.root, mode: 'major' }) : null;
  }
  const m = NUMERAL.exec(text);
  if (!m) return null;
  const [, accText, roman, rest] = m;
  const degree = ROMAN.indexOf(roman.toUpperCase());
  const acc = [...accText].reduce((n, c) => n + (c === '♯' || c === '#' ? 1 : -1), 0);
  const root = mod12(key.tonic + MAJOR_STEPS[degree] + acc);
  const lower = roman === roman.toLowerCase();
  let marks = tidy(rest);
  if (/\/(?!9$)/.test(marks)) return null;
  if (marks.startsWith('ø')) return { root, suffix: 'm7♭5' };
  if (marks.startsWith('°')) return { root, suffix: 'dim' + marks.slice(1) };
  if (marks.startsWith('+')) return { root, suffix: 'aug' + marks.slice(1) };
  if (/^(M|Δ)(?=\d)/.test(marks)) marks = marks.replace(/^(M|Δ)/, 'maj');
  // A lower-case numeral is already minor: "im9" is i9.
  if (lower && /^m(?!aj)/.test(marks)) marks = marks.slice(1);
  return { root, suffix: lower ? 'm' + marks : marks };
}

/** Split a progression like "I–V–vi–IV", "ii V I" or "i | ♭VII | ♭VI" into numerals. */
export const splitProgression = (text: string) => text.split(/[\s,|–—-]+/).filter(Boolean);

/** The chords of a progression in a key: "I–V–vi–IV" in G → G, D, Em, C (null where unreadable). */
export function progressionChords(text: string, key: KeyRef): (ChordSymbol | null)[] {
  return splitProgression(text).map((n) => fromNumeral(n, key));
}

/** Numerals for a list of chords in a key, joined the usual way: "I–V–vi–IV". */
export function progressionNumerals(chords: ChordSymbol[], key: KeyRef): string {
  return chords.map((c) => toNumeral(c, key)).join('–');
}

/**
 * Spell a chord's root as its numeral would in this key: ♭VII of C is B♭ (not A♯), ♭III of A minor
 * is C, ♯IV of C is F♯. Falls back to the key's usual spelling when the letters don't fit.
 */
export function spellRoot(root: number, key: KeyRef): string {
  const [degree] = DEGREE_OF[mod12(root - key.tonic)];
  const tonicName = spell(key.tonic, key.tonic, key.mode);
  const letter = (LETTERS.indexOf(tonicName[0]) + degree) % 7;
  let shift = mod12(root - LETTER_PCS[letter]);
  if (shift > 6) shift -= 12;
  return Math.abs(shift) <= 1 ? LETTERS[letter] + ACC(shift) : spell(root, key.tonic, key.mode);
}

/** A chord's name, spelled for the key: { root: 10, suffix: '' } in C major → "B♭". */
export const chordName = (chord: ChordSymbol, key: KeyRef) =>
  spellRoot(chord.root, key) + chord.suffix + (chord.bass != null && chord.bass !== chord.root ? `/${spellRoot(chord.bass, key)}` : '');
