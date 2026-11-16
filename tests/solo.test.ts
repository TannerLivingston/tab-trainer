import { describe, expect, it } from 'vitest';
import { type ChordSpan, chordTonesFor } from '../src/chordTones';
import type { PitchReading } from '../src/pitch';
import { scaleShapes } from '../src/scales';
import {
  alignNotes,
  type BarGrid,
  estimatePositions,
  observations,
  reviewSolo,
  type SoloContext,
  type SoloNote,
  SoloRecorder,
  soloStats,
  STRONG_EARLY,
  STRONG_LATE,
  strongBeatAt,
  strongBeats,
  summarize,
} from '../src/solo';

const STANDARD = [64, 59, 55, 50, 45, 40];
const BAR = 3840;
const Q = 960;

const bars = (n: number, num = 4, den = 4): BarGrid[] => {
  const len = (3840 / den) * num;
  return Array.from({ length: n }, (_, i) => ({ start: i * len, end: (i + 1) * len, num, den }));
};
/** One chord a bar. */
const spans = (...names: string[]): ChordSpan[] => names.map((n, i) => ({ tick: i * BAR, end: (i + 1) * BAR, bar: i, chord: chordTonesFor(n)! }));
/** Quarter notes from bar 1, beat 1; null is a rest. */
const quarters = (...midis: (number | null)[]): SoloNote[] =>
  midis.flatMap((midi, i) => (midi === null ? [] : [{ midi, tick: i * Q }]));

const cMajorPent: SoloContext = { spans: spans('C', 'F'), bars: bars(2), scale: { root: 0, type: 'majorPent' }, tuning: STANDARD };
const aMinorPent = (...chords: string[]): SoloContext => ({ spans: spans(...chords), bars: bars(chords.length), scale: { root: 9, type: 'minorPent' }, tuning: STANDARD });

// The e2e line: C D E F♯ | A E D C over C | F. Strong beats: C (R of C), E (3 of C), A (3 of F), D (not in F).
const LINE = quarters(60, 62, 64, 66, 69, 64, 62, 60);

describe('strong beats', () => {
  it('are beats 1 and 3 in 4/4, beat 1 in 3/4 and 2/4', () => {
    expect(strongBeats(bars(2))).toEqual([0, 2 * Q, BAR, BAR + 2 * Q]);
    expect(strongBeats(bars(2, 3, 4))).toEqual([0, 3 * Q]);
    expect(strongBeats(bars(2, 2, 4))).toEqual([0, 2 * Q]);
  });

  it('count compound meters in dotted quarters', () => {
    // 6/8: two dotted-quarter beats, only the first strong. 12/8: four, so 1 and 3.
    expect(strongBeats(bars(1, 6, 8))).toEqual([0]);
    expect(strongBeats(bars(1, 12, 8))).toEqual([0, 2 * 1440]);
  });

  it('follow time signature changes', () => {
    const grid: BarGrid[] = [
      { start: 0, end: BAR, num: 4, den: 4 },
      { start: BAR, end: BAR + 3 * Q, num: 3, den: 4 },
      { start: BAR + 3 * Q, end: 2 * BAR + 3 * Q, num: 4, den: 4 },
    ];
    expect(strongBeats(grid)).toEqual([0, 2 * Q, BAR, BAR + 3 * Q, BAR + 5 * Q]);
  });

  it('take a note a little early or late as on the beat', () => {
    const strong = strongBeats(bars(2));
    expect(strongBeatAt(strong, 0)).toBe(0);
    expect(strongBeatAt(strong, 2 * Q - STRONG_EARLY)).toBe(2 * Q);
    expect(strongBeatAt(strong, 2 * Q + STRONG_LATE)).toBe(2 * Q);
    expect(strongBeatAt(strong, 2 * Q - STRONG_EARLY - 1)).toBeNull();
    expect(strongBeatAt(strong, 2 * Q + STRONG_LATE + 1)).toBeNull();
    expect(strongBeatAt(strong, Q)).toBeNull(); // beat 2
    expect(strongBeatAt(strong, BAR - 100)).toBe(BAR); // anticipating bar 2
  });
});

describe('lining notes up with the chords', () => {
  it('gives each note its chord and role', () => {
    const a = alignNotes(LINE, cMajorPent);
    expect(a.map((n) => n.chord?.name)).toEqual(['C', 'C', 'C', 'C', 'F', 'F', 'F', 'F']);
    expect(a.map((n) => n.role)).toEqual(['R', null, '3', null, '3', null, null, '5']);
    expect(a.map((n) => n.strong !== null)).toEqual([true, false, true, false, true, false, true, false]);
    expect(a.map((n) => n.inScale)).toEqual([true, true, true, false, true, true, true, true]);
  });

  it('gives a note played just before a change to the chord it anticipates', () => {
    const [early] = alignNotes([{ midi: 69, tick: BAR - 120 }], cMajorPent);
    expect(early.strong).toBe(BAR);
    expect(early.chord?.name).toBe('F');
    expect(early.role).toBe('3');
    // A weak-beat note keeps the chord sounding under it.
    const [weak] = alignNotes([{ midi: 69, tick: BAR - Q }], cMajorPent);
    expect(weak.strong).toBeNull();
    expect(weak.chord?.name).toBe('C');
  });

  it('takes the transposition off before judging', () => {
    // Playback a tone up: the song's C sounds as D on your guitar.
    const [n] = alignNotes([{ midi: 62, tick: 0 }], { ...cMajorPent, shift: 2 });
    expect(n.pc).toBe(0);
    expect(n.role).toBe('R');
  });

  it('has no chord where the song has none', () => {
    const [n] = alignNotes([{ midi: 60, tick: 0 }], { ...cMajorPent, spans: [] });
    expect(n.chord).toBeNull();
    expect(n.role).toBeNull();
  });
});

describe('positions on the neck', () => {
  const at = (notes: SoloNote[], ctx: SoloContext) => alignNotes(notes, ctx).map((n) => (n.spot ? `${n.spot.string + 1}/${n.spot.fret}` : '–'));

  it('keeps a pentatonic run in box 1', () => {
    // A C D E G A C, up box 1 of A minor pentatonic (5th fret).
    expect(at(quarters(45, 48, 50, 52, 55, 57, 60, 62, 64, 67, 69, 72), aMinorPent('Am'))).toEqual([
      '6/5', '6/8', '5/5', '5/7', '4/5', '4/7', '3/5', '3/7', '2/5', '2/8', '1/5', '1/8',
    ]);
  });

  it('keeps the hand in one place rather than sliding along a string', () => {
    // A C D E high up: one hand position, not frets 5-8-10-12 on the top string.
    const spots = estimatePositions(quarters(69, 72, 74, 76), STANDARD);
    const frets = spots.map((s) => s!.fret);
    expect(Math.max(...frets) - Math.min(...frets)).toBeLessThanOrEqual(3);
    expect(new Set(spots.map((s) => s!.string)).size).toBeGreaterThan(1);
  });

  it('leans towards the shape on show', () => {
    const ctx = aMinorPent('Am');
    // D E G A: ambiguous between boxes; box 2 is picked on the fretboard.
    const notes = quarters(62, 64, 67, 69);
    const plain = alignNotes(notes, ctx).map((n) => n.spot!.fret);
    const box2 = alignNotes(notes, { ...ctx, prefer: 1 }).map((n) => n.spot!.fret);
    expect(Math.min(...plain)).toBe(5);
    expect(Math.min(...box2)).toBeGreaterThanOrEqual(7);
    expect(soloStats(alignNotes(notes, { ...ctx, prefer: 1 }), { ...ctx, prefer: 1 }).shape?.name).toBe('Box 2');
  });

  it('keeps the strings a MIDI guitar reports, and leaves out what no string can play', () => {
    const spots = estimatePositions([{ midi: 64, tick: 0, string: 1, fret: 5 }, { midi: 30, tick: Q }, { midi: 65, tick: 2 * Q }], STANDARD);
    expect(spots[0]).toEqual({ string: 1, fret: 5 });
    expect(spots[1]).toBeNull();
    expect(spots[2]).toEqual({ string: 1, fret: 6 });
  });
});

describe('recording', () => {
  const reading = (midi: number | null, onset = false): PitchReading =>
    midi === null ? { freq: 0, midi: NaN, clarity: 0, rms: 0 } : { freq: 440 * 2 ** ((midi - 69) / 12), midi, clarity: 0.95, rms: 0.05, onset };

  it('turns steady readings into notes stamped where they started', () => {
    const r = new SoloRecorder();
    let tick = 0;
    const feed = (midi: number | null, frames: number, onset = false) => {
      for (let i = 0; i < frames; i++) {
        r.onPitch(reading(midi, onset && i === 0), tick);
        tick += 40;
      }
    };
    feed(60, 6); // C
    feed(60.2, 3); // still C, a little sharp
    feed(72, 1); // a one-frame octave slip: ignored
    feed(60, 2);
    feed(null, 3); // silence
    feed(60, 4); // C again after silence: a new note
    feed(62, 4); // straight on to D
    // An attack keeps flagging for a frame or two: still the same note.
    feed(62, 1, true);
    feed(62, 1, true);
    feed(62, 2);
    feed(62, 4, true); // re-picked D
    feed(74, 4); // an octave slip held on the D without a new attack
    expect(r.take(STANDARD).map((n) => [n.midi, n.tick])).toEqual([
      [60, 0],
      [60, 15 * 40],
      [62, 19 * 40],
      [62, 27 * 40],
    ]);
  });

  it('reads strings from a MIDI guitar that sends one channel per string', () => {
    const r = new SoloRecorder();
    r.onMidiNote(69, 0, 0); // high E, fret 5
    r.onMidiNote(67, Q, 1); // B, fret 8
    expect(r.take(STANDARD)).toEqual([
      { midi: 69, tick: 0, string: 0, fret: 5 },
      { midi: 67, tick: Q, string: 1, fret: 8 },
    ]);
    // A keyboard on one channel says nothing about strings.
    const k = new SoloRecorder();
    k.onMidiNote(69, 0, 0);
    k.onMidiNote(67, Q, 0);
    expect(k.take(STANDARD).every((n) => n.string === undefined)).toBe(true);
  });
});

describe('the review', () => {
  it('counts notes in the scale, strong-beat chord tones and unused notes', () => {
    const { stats } = reviewSolo(LINE, cMajorPent);
    expect(stats).toMatchObject({ notes: 8, inScale: 7, strong: 4, strongTones: 3, strongRoots: 1, strongThirds: 2, thirdsPossible: 4 });
    expect(stats.outside).toEqual([{ pc: 6, count: 1 }]);
    expect(stats.unused).toEqual([{ pc: 7, degree: '5' }]);
    expect(stats.heat.reduce((a, h) => a + h.count, 0)).toBe(8);
    expect(stats.shape).toMatchObject({ name: 'Box 1' });
    expect(stats.shape!.share).toBeCloseTo(7 / 8);
    expect(stats.exact).toBe(false);
  });

  it('has nothing to say about a scale when there is none', () => {
    const { stats } = reviewSolo(LINE, { ...cMajorPent, scale: null });
    expect(stats.inScale).toBe(0);
    expect(stats.unused).toEqual([]);
    expect(stats.shape).toBeNull();
    expect(stats.strongTones).toBe(3);
  });

  it('says how much stayed in one box, and how the strong beats went', () => {
    expect(reviewSolo(LINE, cMajorPent).observations).toEqual([
      '88% of your notes were in box 1. Try box 2 next time.',
      '75% of your strong beats landed on chord tones: your lines follow the changes.',
    ]);
  });

  it('notices when you rarely land on the 3rd', () => {
    // Roots and 5ths on every strong beat over Am | Dm | Am | Dm, filler between.
    const notes = quarters(57, 60, 64, 62, 62, 64, 57, 60, 57, 60, 64, 62, 62, 64, 57, 60);
    const ctx = aMinorPent('Am', 'Dm', 'Am', 'Dm');
    const r = reviewSolo(notes, ctx);
    expect(r.stats.strongThirds).toBe(0);
    expect(r.observations).toContain('You rarely landed on the 3rd: aim for it on beat 1 of each chord.');
  });

  it('notices notes outside the scale and notes never played', () => {
    // A minor pentatonic with lots of F♯ and B, and no G.
    const notes = quarters(57, 66, 59, 60, 66, 59, 64, 62);
    const s = soloStats(alignNotes(notes, aMinorPent('Am', 'D')), aMinorPent('Am', 'D'));
    expect(s.outside.map((o) => o.pc)).toEqual([6, 11]);
    const obs = observations(s, aMinorPent('Am', 'D'), 4);
    expect(obs[0]).toBe('50% of your notes were outside A minor pentatonic, most often F♯.');
    expect(obs).toContain('You never played the ♭7 (G).');
  });

  it('lists several unused notes in words', () => {
    const notes = quarters(57, 60, 57, 60, 57, 60, 57, 60);
    const ctx = aMinorPent('Am', 'Am');
    expect(observations(soloStats(alignNotes(notes, ctx), ctx), ctx, 4)).toContain('You never played the 4 (D), the 5 (E) or the ♭7 (G).');
  });

  it('says when there was too little to judge', () => {
    expect(reviewSolo(quarters(57, 60), aMinorPent('Am')).observations).toEqual(['Only 2 notes heard: play a little longer for a fuller picture.']);
  });

  it('notices moving between shapes (with exact strings from a MIDI guitar)', () => {
    const ctx = { ...aMinorPent('Am', 'Am'), spans: [] };
    const shapes = scaleShapes({ root: 9, type: 'minorPent' }, STANDARD, 'box');
    // The bottom of box 1, then the top of box 3.
    const spots = [...shapes[0].notes.slice(0, 4), ...shapes[2].notes.slice(-4)];
    const notes = spots.map((n, i) => ({ midi: n.midi, tick: i * Q, string: n.string, fret: n.fret }));
    const s = soloStats(alignNotes(notes, ctx), ctx);
    expect(s.exact).toBe(true);
    expect(s.shape!.share).toBeLessThan(0.6);
    expect(s.frets).toEqual([5, 13]);
    expect(observations(s, ctx, 4)[0]).toMatch(/^You moved around the neck: \d shapes, frets 5–13\.$/);
  });

  it('keeps a summary for the log', () => {
    const r = reviewSolo(LINE, cMajorPent);
    const sum = summarize(r, cMajorPent, 1234);
    expect(sum).toMatchObject({ at: 1234, scale: 'C major pentatonic', notes: 8, inScale: 7, strong: 4, strongTones: 3, unused: ['5 (G)'], shape: 'Box 1 88%' });
    expect(sum.observations).toHaveLength(2);
  });
});
