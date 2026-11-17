// One-minute changes (roadmap #4): two chords, picked by numeral in a key or by name, voiced in a
// style. The Practice dialog shows both and times a minute of switching between them (the counting
// is in src/changes.ts, the panel in src/app/changes.ts). As a song, it's the two chords strummed
// back and forth, so wait mode can check each change slowly first.
import { chordName, type ChordSymbol, fromNumeral, type KeyRef, parseChord, spellRoot, toNumeral } from '../numerals';
import { keyName } from '../scales';
import { diatonicChords, progressionExercise, progressionSong, withPick } from './progression';
import type { SongSpec } from './song';
import { type ExerciseType, type Field, type FieldOption, intIn, type KeyChord, keyField, oneOf, tempoField, TEMPO } from './types';
import { parsePicks, VOICINGS, type VoicingStyle, voiceProgression, voicingPitches, writePicks } from './voicings';

export type ChangesSettings = {
  key: number;
  mode: 'major' | 'minor';
  /** Each chord is a numeral in the key ("IV") or a chord name ("Am"). */
  a: string;
  b: string;
  voicing: VoicingStyle;
  /** Voicings picked in the voicing browser (`writePicks`); '' = none. */
  shapes: string;
  /** For the song version. */
  tempo: number;
};

const DEFAULTS: ChangesSettings = { key: 7, mode: 'major', a: 'I', b: 'IV', voicing: 'open', shapes: '', tempo: 80 };

/** Chords people practise changes between, by name: the first-position ones, then some with more colour. */
export const COMMON_CHORDS = ['A', 'Am', 'A7', 'B7', 'Bm', 'C', 'C7', 'D', 'Dm', 'D7', 'E', 'Em', 'E7', 'F', 'Fmaj7', 'G', 'G7'];
export const COLOUR_CHORDS = ['Cadd9', 'Cmaj7', 'Dsus2', 'Dadd9', 'Asus2', 'A7sus4', 'Am7', 'Dm7', 'Em7', 'Em9', 'G6', 'Fmaj7♯11', 'D/F♯', 'G/B', 'C/G', 'Am/G'];

const tidy = (name: string) =>
  name
    .trim()
    .replace(/^([A-G])b/, '$1♭')
    .replace(/^([A-G])#/, '$1♯')
    .replace(/\/([A-G])b/, '/$1♭')
    .replace(/\/([A-G])#/, '/$1♯');
const isName = (v: string) => /^[A-G]/.test(v.trim());
const keyOf = (s: Pick<ChangesSettings, 'key' | 'mode'>): KeyRef => ({ tonic: s.key, mode: s.mode });

/** The chord a setting stands for: a name, or a numeral in the key. */
export function chordOf(value: string, key: KeyRef): ChordSymbol | null {
  if (isName(value)) {
    const c = parseChord(tidy(value));
    return c ? { root: c.root, suffix: c.suffix, ...(c.bass !== null && c.bass !== c.root ? { bass: c.bass } : {}) } : null;
  }
  return fromNumeral(value.trim(), key);
}

function chordOptions(s: ChangesSettings): FieldOption[] {
  const key = keyOf(s);
  const inKey = diatonicChords(key, 'open').map((c) => ({ value: c.numeral, label: `${c.numeral} · ${c.name}`, group: `In ${keyName(key)}` }));
  const byName = [...COMMON_CHORDS.map((n) => ({ value: n, label: n, group: 'By name' })), ...COLOUR_CHORDS.map((n) => ({ value: n, label: n, group: 'Colour and slash chords' }))];
  // A chord from a link that isn't in either list still shows.
  const extra = [s.a, s.b].filter((v, i, all) => all.indexOf(v) === i && ![...inKey, ...byName].some((o) => o.value === v)).map((v) => ({ value: v, label: tidy(v), group: 'By name' }));
  return [...inKey, ...byName, ...extra];
}

const chordField = (id: 'a' | 'b', label: string): Field<ChangesSettings> => ({
  id,
  label,
  kind: 'select',
  options: chordOptions,
  get: (s) => s[id],
  set: (s, v) => ({ ...s, [id]: v }),
});

const fields: Field<ChangesSettings>[] = [
  keyField(),
  chordField('a', 'First chord'),
  chordField('b', 'Second chord'),
  {
    id: 'voicing',
    label: 'Voicing',
    kind: 'select',
    options: VOICINGS.map((v) => ({ value: v.id, label: v.label })),
    get: (s) => s.voicing,
    set: (s, v) => ({ ...s, voicing: v as VoicingStyle }),
  },
  { ...tempoField<ChangesSettings>(), label: 'Tempo as a song (bpm)' },
];

function normalize(raw: Record<string, unknown>): ChangesSettings {
  const key = intIn(raw.key, 0, 11, DEFAULTS.key);
  const mode = oneOf(raw.mode as string, ['major', 'minor'] as const, DEFAULTS.mode);
  const chord = (v: unknown, fallback: string) => {
    const text = typeof v === 'string' ? v.trim().slice(0, 16) : '';
    return text && chordOf(text, { tonic: key, mode }) ? (isName(text) ? tidy(text) : text) : fallback;
  };
  return {
    key,
    mode,
    a: chord(raw.a, DEFAULTS.a),
    b: chord(raw.b, DEFAULTS.b),
    voicing: oneOf(raw.voicing as string, VOICINGS.map((v) => v.id), DEFAULTS.voicing),
    shapes: writePicks(parsePicks(typeof raw.shapes === 'string' ? raw.shapes.slice(0, 200) : '')),
    tempo: intIn(raw.tempo, TEMPO.min, TEMPO.max, DEFAULTS.tempo),
  };
}

export interface ChangePair {
  key: KeyRef;
  /** The two chords as voiced, with their numerals in the key. */
  chords: [KeyChord, KeyChord];
  /** Names the pair whichever order it's in, with the voicing when it isn't open chords: "C ↔ G", "A ↔ D · power chords". */
  id: string;
}

const pairOf = (s: ChangesSettings) => [chordOf(s.a, keyOf(s))!, chordOf(s.b, keyOf(s))!];

/** The two chords, voiced near each other (the second near the first), or as picked. */
export function changePair(s: ChangesSettings): ChangePair {
  const key = keyOf(s);
  const asked = pairOf(s);
  const voicingOf = voiceProgression(asked, s.voicing, parsePicks(s.shapes));
  const card = (value: string, c: ChordSymbol): KeyChord => {
    const v = voicingOf(c);
    // A chord picked by name keeps its spelling (A♯ stays A♯); the voicing may change its quality (A5).
    const typed = tidy(value);
    const bass = v.chord.bass != null && v.chord.bass !== v.chord.root ? `/${v.chord.bass === c.bass ? typed.split('/')[1] : spellRoot(v.chord.bass, key)}` : '';
    const name = isName(value) ? typed.match(/^[A-G][♭♯]*/)![0] + v.chord.suffix + bass : chordName(v.chord, key);
    return { numeral: toNumeral(v.chord, key), name, frets: v.frets, barre: v.barre, pitches: voicingPitches(v), chord: c, style: s.voicing, ...(v.note ? { note: v.note } : {}) };
  };
  const chords: [KeyChord, KeyChord] = [card(s.a, asked[0]), card(s.b, asked[1])];
  const style = s.voicing === 'open' ? '' : ` · ${VOICINGS.find((v) => v.id === s.voicing)!.label.toLowerCase()}`;
  return { key, chords, id: `${chords.map((c) => c.name).sort().join(' ↔ ')}${style}` };
}

function problem(s: ChangesSettings): string {
  const key = keyOf(s);
  if (!chordOf(s.a, key) || !chordOf(s.b, key)) return 'Pick two chords.';
  const [a, b] = changePair(s).chords;
  const pcs = (c: KeyChord) => [...new Set(c.pitches.filter((p) => p >= 0).map((p) => p % 12))].sort().join();
  if (pcs(a) === pcs(b)) return a.name === b.name ? 'Pick two different chords.' : `${a.name} and ${b.name} sound the same here: pick two different chords.`;
  return '';
}

/** As a song: the two chords strummed in quarter notes, a bar each, round and round. */
function build(s: ChangesSettings): SongSpec {
  const pair = changePair(s);
  const numerals = pairOf(s)
    .map((c) => toNumeral(c, pair.key))
    .join('–');
  const settings = { ...progressionExercise.defaults, key: s.key, mode: s.mode, progression: numerals, voicing: s.voicing, shapes: s.shapes, strum: 'quarters', backing: 'none', tempo: s.tempo };
  const song = progressionSong(settings, pairOf(s));
  const [a, b] = pair.chords;
  return { ...song, title: `${a.name} ↔ ${b.name}: chord changes`, subtitle: `Back and forth · ${song.subtitle}` };
}

export const changesExercise: ExerciseType<ChangesSettings> = {
  id: 'changes',
  label: 'One-minute changes',
  defaults: DEFAULTS,
  fields,
  normalize,
  problem,
  build,
  pickVoicing: (s, chord, frets) => withPick(s, chord, frets, pairOf(s)),
  idOmits: { shapes: '' },
  logOmits: ['shapes'],
};
