import { describe, expect, it } from 'vitest';
import { chordTonesFor, type ChordSpan } from '../src/chordTones';
import type { PitchReading } from '../src/pitch';
import { accuracy, EARLY, LATE, makeTargets, TargetGame, type TargetMode, type TargetResult, targetPitchClasses } from '../src/targetGame';

const BAR = 3840;
/** C – F – G7 – A5, one bar each. */
const spans: ChordSpan[] = ['C', 'F', 'G7', 'A5'].map((name, i) => ({ tick: i * BAR, end: (i + 1) * BAR, bar: i, chord: chordTonesFor(name)! }));

function game(mode: TargetMode = 'tones') {
  const results: TargetResult[] = [];
  const g = new TargetGame({ onResult: (r) => results.push(r) });
  g.start(makeTargets(spans, mode), 0);
  return { g, results };
}

const reading = (midi: number, clarity = 0.95): PitchReading => ({ freq: 440 * 2 ** ((midi - 69) / 12), midi, clarity, rms: 0.05 });

describe('target pitch classes', () => {
  it('any chord tone, or just the 3rd', () => {
    expect(targetPitchClasses(chordTonesFor('G7')!, 'tones').sort((a, b) => a - b)).toEqual([2, 5, 7, 11]);
    expect(targetPitchClasses(chordTonesFor('G7')!, 'thirds')).toEqual([11]);
    expect(targetPitchClasses(chordTonesFor('Am')!, 'thirds')).toEqual([0]);
    // No 3rd in a power chord: any of its notes counts.
    expect(targetPitchClasses(chordTonesFor('A5')!, 'thirds').sort((a, b) => a - b)).toEqual([4, 9]);
  });

  it('one target per chord change with windows that never overlap', () => {
    const t = makeTargets(spans, 'tones');
    expect(t.map((x) => [x.opens, x.tick, x.closes])).toEqual(spans.map((s) => [s.tick - EARLY, s.tick, s.tick + LATE]));
    const quick = makeTargets(
      ['C', 'F'].map((n, i) => ({ tick: i * 960, end: (i + 1) * 960, bar: 0, chord: chordTonesFor(n)! })),
      'tones',
    );
    expect(quick[0].closes).toBe(960 - EARLY);
  });
});

describe('scoring', () => {
  it('a chord tone on beat 1 is a hit', () => {
    const { g, results } = game();
    g.onPosition(100);
    g.hear(4); // E, the 3rd of C
    expect(g.tally).toMatchObject({ hits: 1, misses: 0, streak: 1 });
    expect(results[0]).toMatchObject({ hit: true, heard: 4, heardRole: '3' });
    expect(g.current?.chord.name).toBe('F');
  });

  it('a note a little early counts for the coming chord; too early does not', () => {
    const { g } = game();
    g.onPosition(0);
    g.hear(0);
    g.onPosition(BAR - EARLY - 100);
    g.hear(5); // F: too early for the F chord
    expect(g.tally.hits).toBe(1);
    g.onPosition(BAR - EARLY + 50);
    g.hear(5);
    expect(g.tally.hits).toBe(2);
  });

  it('silence or a wrong note through the window is a miss, with what was played', () => {
    const { g, results } = game();
    g.onPosition(100);
    g.hear(1); // C♯ over C
    g.onPosition(LATE + 50);
    expect(g.tally).toMatchObject({ hits: 0, misses: 1, streak: 0 });
    expect(results[0]).toMatchObject({ hit: false, heard: 1, heardRole: null });
    // Next chord: nothing played at all.
    g.onPosition(BAR + 400);
    g.onPosition(BAR + LATE + 10);
    expect(results[1]).toMatchObject({ hit: false, heard: null });
  });

  it('in the harder setting only the 3rd counts', () => {
    const { g } = game('thirds');
    g.onPosition(10);
    g.hear(0); // the root of C
    g.hear(7); // the 5th
    g.onPosition(LATE + 1);
    expect(g.tally.misses).toBe(1);
    g.onPosition(BAR + 10);
    g.hear(9); // A, the 3rd of F
    expect(g.tally.hits).toBe(1);
  });

  it('keeps a streak and the best streak', () => {
    const { g } = game();
    for (let i = 0; i < 3; i++) {
      g.onPosition(i * BAR + 10);
      g.hear([0, 5, 7][i]);
    }
    g.onPosition(3 * BAR + 10);
    g.onPosition(3 * BAR + LATE + 10);
    expect(g.tally).toEqual({ hits: 3, misses: 1, streak: 0, best: 3 });
    expect(accuracy(g.tally)).toBe(0.75);
  });

  it('a seek or loop wrap skips ahead without scoring what was jumped over', () => {
    const { g } = game();
    g.onPosition(100);
    g.onPosition(3 * BAR, true);
    expect(g.tally).toMatchObject({ hits: 0, misses: 0 });
    expect(g.current?.chord.name).toBe('A5');
    // Back to the top (a loop wrap shows as a backwards jump).
    g.onPosition(5);
    expect(g.current?.chord.name).toBe('C');
    expect(g.tally.misses).toBe(0);
    // What comes after a loop's wrap, once the last chord has gone by.
    expect(g.targetFrom(2 * BAR)?.chord.name).toBe('G7');
    expect(g.targetFrom(99 * BAR)).toBeNull();
  });

  it('mic readings need a clear, steady note', () => {
    const { g } = game();
    g.onPosition(100);
    g.onPitch(reading(64, 0.5));
    g.onPitch(reading(64, 0.5));
    expect(g.tally.hits).toBe(0);
    g.onPitch(reading(64.2));
    expect(g.tally.hits).toBe(0);
    g.onPitch(reading(63.9));
    expect(g.tally.hits).toBe(1);
  });

  it('allows for transposed playback', () => {
    const { g } = game();
    g.onPosition(100);
    // Playback is up 2 semitones, so the C chord sounds as D: F♯ is its 3rd.
    g.onMidiNote(66, 2);
    expect(g.tally.hits).toBe(1);
  });

  it('does nothing when stopped', () => {
    const { g } = game();
    g.stop();
    g.onPosition(100);
    g.hear(0);
    g.onPosition(LATE * 3);
    expect(g.tally).toMatchObject({ hits: 0, misses: 0 });
    expect(g.current).toBeNull();
  });
});
