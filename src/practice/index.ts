// Practice exercises: an exercise is a song the app writes. Each exercise type turns a few settings
// (key, tempo, bars, parts…) into a SongSpec (./song), which becomes alphaTex and then an ordinary
// alphaTab score (./score), so looping, the speed trainer, wait mode, the fretboard, the chord sheet
// and the progress log all work on it unchanged.
//
// Adding an exercise type: write an `ExerciseType` (fields for the dialog, defaults, normalize,
// build) in its own file and add it to EXERCISE_TYPES below. The Practice dialog lists every type
// and draws its fields; nothing else needs to change.
import { callResponseExercise } from './callResponse';
import { changesExercise } from './changes';
import { lickExercise } from './lickExercise';
import { progressionExercise } from './progression';
import { scaleWorkout } from './scaleWorkout';
import { type SongSpec, writeTex } from './song';
import { targetNotesExercise } from './targetNotes';
import type { ExerciseType, Settings } from './types';

export type { ChordSet, ExerciseType, Field, FieldOption, KeyChord, Settings } from './types';

// Each type keeps its own settings shape; the registry only needs the common interface.
export const EXERCISE_TYPES: ExerciseType[] = [
  progressionExercise as unknown as ExerciseType,
  changesExercise as unknown as ExerciseType,
  scaleWorkout as unknown as ExerciseType,
  lickExercise as unknown as ExerciseType,
  callResponseExercise as unknown as ExerciseType,
  targetNotesExercise as unknown as ExerciseType,
];

export const exerciseType = (id: string) => EXERCISE_TYPES.find((t) => t.id === id) ?? null;

export interface Exercise {
  type: ExerciseType;
  settings: Settings;
  /** Stable identity: the type and every setting, in a fixed order. Same settings, same id. */
  id: string;
  /** What the practice log keys on (`practiceId`). */
  logId: string;
  song: SongSpec;
  tex: string;
}

/** The identity of an exercise: "progression:backing=rock&bpc=1&…" (keys sorted). */
export function exerciseId(type: ExerciseType, settings: Settings, omit: string[] = []): string {
  const s = type.normalize(settings);
  const keys = Object.keys(s)
    .sort()
    .filter((k) => !omit.includes(k) && !(type.idOmits && k in type.idOmits && String(type.idOmits[k]) === String(s[k])));
  const q = new URLSearchParams(keys.map((k) => [k, String(s[k])]));
  return `${type.id}:${q}`;
}

/**
 * The key an exercise's practice log and saved state go under: its id without the voicings picked
 * for its chords, so choosing another G doesn't start the song's history again.
 */
export const practiceId = (type: ExerciseType, settings: Settings) => exerciseId(type, settings, type.logOmits ?? []);

/** Read an exercise id (or a link's ?practice= value) back into a type and settings. */
export function parseExerciseId(id: string): { type: ExerciseType; settings: Settings } | null {
  const at = id.indexOf(':');
  const type = exerciseType(at > 0 ? id.slice(0, at) : id);
  if (!type) return null;
  const raw = Object.fromEntries(new URLSearchParams(at > 0 ? id.slice(at + 1) : ''));
  return { type, settings: type.normalize(raw) };
}

/** Write an exercise. Throws (with a readable message) if the settings can't make one. */
export function makeExercise(type: ExerciseType, raw: Settings): Exercise {
  const settings = type.normalize(raw);
  const problem = type.problem(settings);
  if (problem) throw new Error(problem);
  const song = type.build(settings);
  return { type, settings, id: exerciseId(type, settings), logId: practiceId(type, settings), song, tex: writeTex(song) };
}
