// Target notes (roadmap #10 as an exercise): a backing track from the chord progression exercise,
// opened with the target-note game on. Land on a chord tone (or only the 3rd) on beat 1 of every
// chord while the band keeps going. The game itself is src/targetGame.ts; the app starts it when the
// exercise opens (src/app/mic.ts), and it's the same game the Display menu's "Wait for" turns on
// for any song.
import { keyName } from '../scales';
import { type ProgressionSettings, progressionExercise } from './progression';
import type { SongSpec } from './song';
import { BACKINGS, backingById } from './styles';
import { type ExerciseType, type Field, intIn, keyField, normalizeKey, oneOf, tempoField, TEMPO } from './types';
import type { TargetMode } from '../targetGame';

export type TargetSettings = {
  key: number;
  mode: 'major' | 'minor';
  progression: string;
  barsPerChord: number;
  /** A backing style's id: always a band, so there's music to aim over. */
  backing: string;
  /** Any chord tone counts, or only each chord's 3rd. */
  aim: TargetMode;
  tempo: number;
};

const DEFAULTS: TargetSettings = { key: 7, mode: 'major', progression: 'I–V–vi–IV', barsPerChord: 2, backing: 'rock', aim: 'tones', tempo: 90 };

export const AIMS: { id: TargetMode; label: string }[] = [
  { id: 'tones', label: 'Any chord tone' },
  { id: 'thirds', label: 'Only the 3rd' },
];

/** The settings as a chord progression with a band: plain open chords, the style's own strum. */
export function asProgression(s: TargetSettings): ProgressionSettings {
  const style = backingById(s.backing) ?? BACKINGS[0];
  return { ...progressionExercise.defaults, key: s.key, mode: s.mode, progression: s.progression, barsPerChord: s.barsPerChord, voicing: 'open', colour: 'plain', shapes: '', strum: style.strum, backing: style.id, tempo: s.tempo };
}

/** A progression field, used as it is: its `set` keeps the settings it doesn't know about. */
const shared = (id: string) => progressionExercise.fields.find((f) => f.id === id) as unknown as Field<TargetSettings>;

const fields: Field<TargetSettings>[] = [
  keyField(),
  shared('preset'),
  shared('progression'),
  shared('barsPerChord'),
  {
    id: 'aim',
    label: 'Land on',
    kind: 'select',
    options: AIMS.map((a) => ({ value: a.id, label: a.label })),
    get: (s) => s.aim,
    set: (s, v) => ({ ...s, aim: v === 'thirds' ? 'thirds' : 'tones' }),
  },
  {
    id: 'backing',
    label: 'Backing',
    kind: 'select',
    options: BACKINGS.map((b) => ({ value: b.id, label: b.label })),
    get: (s) => s.backing,
    // A style comes with a tempo that suits it; change it afterwards if you like.
    set: (s, v) => {
      const b = backingById(v);
      return b ? { ...s, backing: b.id, tempo: b.tempo } : s;
    },
  },
  tempoField(),
];

function normalize(raw: Record<string, unknown>): TargetSettings {
  const p = progressionExercise.normalize({ ...raw, backing: raw.backing ?? DEFAULTS.backing, barsPerChord: raw.barsPerChord ?? DEFAULTS.barsPerChord, progression: raw.progression ?? DEFAULTS.progression });
  return {
    ...normalizeKey(raw, { tonic: DEFAULTS.key, mode: DEFAULTS.mode }),
    progression: p.progression,
    barsPerChord: p.barsPerChord,
    backing: oneOf(raw.backing as string, BACKINGS.map((b) => b.id), DEFAULTS.backing),
    aim: oneOf(raw.aim as string, AIMS.map((a) => a.id), DEFAULTS.aim),
    tempo: intIn(raw.tempo, TEMPO.min, TEMPO.max, DEFAULTS.tempo),
  };
}

function build(s: TargetSettings): SongSpec {
  const song = progressionExercise.build(asProgression(s));
  const style = backingById(s.backing) ?? BACKINGS[0];
  return {
    ...song,
    title: `Target notes: ${s.progression} in ${keyName({ tonic: s.key, mode: s.mode })}`,
    subtitle: `${s.aim === 'thirds' ? "Land on each chord's 3rd" : 'Land on a chord tone'} · ${style.label} backing`,
  };
}

export const targetNotesExercise: ExerciseType<TargetSettings> = {
  id: 'targets',
  label: 'Target notes',
  defaults: DEFAULTS,
  fields,
  normalize,
  problem: (s) => progressionExercise.problem(asProgression(s)),
  build,
  keyChords: (s, set) => progressionExercise.keyChords!(asProgression(s), set),
};
