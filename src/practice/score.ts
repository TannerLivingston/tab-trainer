// Exercise → alphaTab score. Kept apart from the generators so they stay free of alphaTab.
import * as alphaTab from '@coderline/alphatab';
import type { KeyRef } from '../numerals';
import type { Exercise } from './index';

type Score = alphaTab.model.Score;

export interface LoadedExercise {
  id: string;
  /** The practice log's key for it (the id without picked voicings). */
  logId: string;
  key: KeyRef;
  /** Tracks shown on the sheet when it first opens. */
  visible: number[];
  /** Type and settings, to reopen the Practice dialog where you left it. */
  typeId: string;
  settings: Exercise['settings'];
  /** The scale to show on the fretboard at first, if the exercise is about one. */
  scale?: Exercise['song']['scale'];
}

// The scores the app wrote, so the rest of the app can tell an exercise from a file.
const written = new WeakMap<Score, LoadedExercise>();

/** Read an exercise's alphaTex into a score. */
export function exerciseScore(ex: Exercise): Score {
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(ex.tex, new alphaTab.Settings());
  const score = importer.readScore();
  const visible = ex.song.parts.map((p, i) => (p.hidden ? -1 : i)).filter((i) => i >= 0);
  written.set(score, { id: ex.id, logId: ex.logId, key: ex.song.key, visible, typeId: ex.type.id, settings: ex.settings, scale: ex.song.scale });
  return score;
}

/** The exercise a score was written for, or null for a song from a file. */
export const exerciseOf = (score: Score | null | undefined) => (score ? (written.get(score) ?? null) : null);
