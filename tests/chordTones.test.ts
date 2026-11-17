import { describe, expect, it } from 'vitest';
import { chordAt, chordIntervals, chordTimeline, chordTonesFor } from '../src/chordTones';
import { makeExercise, type ExerciseType } from '../src/practice';
import { progressionExercise, type ProgressionSettings } from '../src/practice/progression';
import { exerciseScore } from '../src/practice/score';
import { loadScore } from './helpers';

const roles = (name: string) => {
  const c = chordTonesFor(name)!;
  return [...c.tones.entries()].sort((a, b) => ((a[0] - c.root + 12) % 12) - ((b[0] - c.root + 12) % 12)).map(([, r]) => r).join(' ');
};

const exercise = (s: Partial<ProgressionSettings>) =>
  exerciseScore(makeExercise(progressionExercise as unknown as ExerciseType, { ...progressionExercise.defaults, ...s }));

describe('chord tones', () => {
  it('labels each note by its role in the chord', () => {
    expect(roles('C')).toBe('R 3 5');
    expect(roles('Am7')).toBe('R ♭3 5 ♭7');
    expect(roles('E7')).toBe('R 3 5 ♭7');
    expect(roles('Gmaj7')).toBe('R 3 5 7');
    expect(roles('Bdim')).toBe('R ♭3 ♭5');
    expect(roles('Bm7♭5')).toBe('R ♭3 ♭5 ♭7');
    expect(roles('Caug')).toBe('R 3 ♯5');
    expect(roles('Dsus4')).toBe('R 4 5');
    expect(roles('A5')).toBe('R 5');
  });

  it('finds the 3rd and 5th by pitch class', () => {
    expect(chordTonesFor('E7')).toMatchObject({ root: 4, third: 8, fifth: 11 });
    expect(chordTonesFor('F♯m')).toMatchObject({ root: 6, third: 9, fifth: 1 });
    expect(chordTonesFor('A5')?.third).toBeNull();
    expect(chordTonesFor('Dsus2')?.third).toBeNull();
    // A slash chord's tones are the chord's own; the bass note is just the voicing.
    expect([...chordTonesFor('C/E')!.tones.keys()].sort((a, b) => a - b)).toEqual([0, 4, 7]);
    expect(chordTonesFor('H7')).toBeNull();
  });

  it('builds up names it has no table entry for', () => {
    expect(chordIntervals('7♯9')).toEqual([0, 3, 4, 7, 10]);
    expect(chordIntervals('m9')).toEqual([0, 2, 3, 7, 10]);
    expect(chordIntervals('13')).toEqual([0, 2, 4, 7, 9, 10]);
    expect(chordIntervals('7♭5')).toEqual([0, 4, 6, 10]);
    expect(chordIntervals('maj9')).toEqual([0, 2, 4, 7, 11]);
  });
});

describe('chord timeline', () => {
  it("follows a backing track's chords bar by bar", () => {
    const score = exercise({ progression: 'I–V–vi–IV', key: 7, mode: 'major', barsPerChord: 1, backing: 'rock' });
    const spans = chordTimeline(score, 0);
    expect(spans.map((s) => s.chord.name)).toEqual(['G', 'D', 'Em', 'C']);
    expect(spans.map((s) => s.bar)).toEqual([0, 1, 2, 3]);
    expect(spans.map((s) => s.tick)).toEqual([0, 3840, 7680, 11520]);
    expect(spans[3].end).toBe(15360);
  });

  it('a chord lasts until the next one, across bars', () => {
    const score = exercise({ progression: 'I–IV', key: 0, barsPerChord: 2, backing: 'none' });
    const spans = chordTimeline(score, 0);
    expect(spans.map((s) => [s.chord.name, s.tick, s.end])).toEqual([
      ['C', 0, 7680],
      ['F', 7680, 15360],
    ]);
  });

  it('takes chord symbols from another track when the focused one has none', () => {
    const score = exercise({ progression: 'I–IV–V', key: 9, backing: 'blues' });
    // Track 2 is the bass: no chord symbols of its own.
    expect(chordTimeline(score, 2).map((s) => s.chord.name)).toEqual(['A', 'D', 'E']);
  });

  it('reads chords from the notes of a tab without chord symbols', () => {
    const score = loadScore('Drop D Groove.gp');
    const spans = chordTimeline(score, 0);
    expect(spans.length).toBeGreaterThan(0);
    for (const s of spans) expect(s.end).toBeGreaterThan(s.tick);
  });

  it('uses playback order when given bar timings (repeats expanded)', () => {
    const score = exercise({ progression: 'I–IV', key: 0, backing: 'none' });
    const [a, b] = score.masterBars;
    const bars = [
      { start: 0, end: 3840, masterBar: a },
      { start: 3840, end: 7680, masterBar: b },
      { start: 7680, end: 11520, masterBar: a },
      { start: 11520, end: 15360, masterBar: b },
    ];
    expect(chordTimeline(score, 0, bars).map((s) => `${s.chord.name}@${s.tick}`)).toEqual(['C@0', 'F@3840', 'C@7680', 'F@11520']);
  });
});

describe('current and next chord', () => {
  const score = exercise({ progression: 'I–V–vi–IV', key: 7, barsPerChord: 1, backing: 'rock' });
  const spans = chordTimeline(score, 0);

  it('is the chord under the playhead', () => {
    expect(chordAt(spans, 0).current?.chord.name).toBe('G');
    expect(chordAt(spans, 3839).current?.chord.name).toBe('G');
    expect(chordAt(spans, 3840).current?.chord.name).toBe('D');
    expect(chordAt(spans, 99999).current).toBeNull();
    expect(chordAt([], 0)).toEqual({ current: null, next: null, untilNext: Infinity });
  });

  it('shows the next chord only shortly before the change', () => {
    expect(chordAt(spans, 1000).next).toBeNull();
    const soon = chordAt(spans, 3840 - 960);
    expect(soon.next?.chord.name).toBe('D');
    expect(soon.untilNext).toBe(960);
    expect(chordAt(spans, 1000, { lookahead: 3000 }).next?.chord.name).toBe('D');
  });

  it('wraps round to the start of a loop', () => {
    const loop = { start: 0, end: 15360 };
    expect(chordAt(spans, 15000, { loop }).next?.chord.name).toBe('G');
    expect(chordAt(spans, 15000).next).toBeNull();
    // A loop of bars 2–3 goes from Em back to D.
    expect(chordAt(spans, 11000, { loop: { start: 3840, end: 11520 } }).next?.chord.name).toBe('D');
    // A loop of one chord has nothing new coming.
    expect(chordAt(spans, 3500, { loop: { start: 0, end: 3840 } }).next).toBeNull();
  });
});
