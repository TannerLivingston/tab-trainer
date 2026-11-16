import { describe, expect, it } from 'vitest';
import {
  degreeToken,
  echoNotes,
  LICK_SCALES,
  lickBars,
  lickNotes,
  LICKS,
  licksFor,
  makePhrase,
  parseToken,
  placeLick,
  rhythmEvents,
  seeded,
} from '../src/practice/licks';
import { playedTicks, STANDARD } from '../src/practice/song';
import { SCALES, scaleShapes, shapeSystems } from '../src/scales';

const mod12 = (n: number) => ((n % 12) + 12) % 12;

/** Every scale a lick is offered in, every shape of it, in every key. */
const everywhere = LICK_SCALES.flatMap((scale) =>
  shapeSystems(scale).flatMap((system) =>
    Array.from({ length: 12 }, (_, root) => scaleShapes({ root, type: scale }, STANDARD, system).map((shape) => ({ scale, system, root, shape }))).flat(),
  ),
);

describe('lick notation', () => {
  it('reads degrees, octaves and effects', () => {
    expect(parseToken('R')).toEqual({ semis: 0, bend: 0, link: null, vibrato: false });
    expect(parseToken("♭3'")).toMatchObject({ semis: 15 });
    expect(parseToken('♭7,')).toMatchObject({ semis: -2 });
    expect(parseToken('4^2')).toMatchObject({ semis: 5, bend: 2 });
    expect(parseToken('♭3h')).toMatchObject({ semis: 3, link: 'h' });
    expect(parseToken('6/')).toMatchObject({ semis: 9, link: 'sl' });
    expect(parseToken("R'~")).toMatchObject({ semis: 12, vibrato: true });
    expect(parseToken('b7,,')).toMatchObject({ semis: -14 });
    expect(() => parseToken('9')).toThrow();
    expect(() => parseToken('R?')).toThrow();
    for (let s = -24; s <= 24; s++) expect(parseToken(degreeToken(s)).semis).toBe(s);
  });

  it.each(LICKS.map((l) => [l.id, l] as const))('%s: one note per rhythm event, in its scale, one or two bars', (_id, lick) => {
    const notes = lickNotes(lick);
    expect(notes.length).toBe(rhythmEvents(lick));
    expect([1, 2]).toContain(lick.rhythm.length);
    const scale = new Set(SCALES[lick.scale].intervals);
    // A note from outside the scale only as an approach: hammered or slid into the next one.
    notes.forEach((n) => expect(scale.has(mod12(n.semis)) || n.link !== null).toBe(true));
    // It ends on a note that's held (the last event isn't a rest).
    expect(lick.rhythm[lick.rhythm.length - 1].replace(/\s/g, '').endsWith('-')).toBe(false);
  });

  it('covers minor and major pentatonic, blues, major and Mixolydian, with ids unique', () => {
    for (const scale of LICK_SCALES) expect(LICKS.filter((l) => l.scale === scale).length).toBeGreaterThanOrEqual(2);
    expect(new Set(LICKS.map((l) => l.id)).size).toBe(LICKS.length);
    expect(licksFor('blues').map((l) => l.scale)).toContain('minorPent');
    expect(licksFor('mixolydian').map((l) => l.scale)).toContain('majorPent');
    expect(licksFor('minorPent').every((l) => l.scale === 'minorPent')).toBe(true);
  });
});

describe('licks on the neck', () => {
  it('fit every shape of their scales, in every key, and stay in position', () => {
    let placedCount = 0;
    for (const { scale, root, shape } of everywhere) {
      const spots = new Set(shape.notes.map((n) => `${n.string}:${n.fret}`));
      const inScale = new Set(SCALES[scale].intervals.map((i) => mod12(root + i)));
      for (const lick of licksFor(scale)) {
        const placed = placeLick(lickNotes(lick), shape, root);
        expect(placed, `${lick.id} in ${scale} ${shape.name}, root ${root}`).not.toBeNull();
        placedCount++;
        let offShape = 0;
        placed!.forEach((n, i) => {
          expect(STANDARD[n.string] + n.fret).toBe(n.midi);
          // Within a fret of the shape…
          expect(n.fret).toBeGreaterThanOrEqual(shape.window[0] - 1);
          expect(n.fret).toBeLessThanOrEqual(shape.window[1] + 1);
          // …and a scale note at the shape's own spot (unless a hammer-on or slide keeps it on the string
          // before), except at most one note a lick that reaches just past the shape.
          if (inScale.has(mod12(n.midi)) && !placed![i - 1]?.link && !spots.has(`${n.string}:${n.fret}`)) offShape++;
          // A hammer-on or slide stays on one string.
          if (n.link) expect(placed![i + 1].string).toBe(n.string);
        });
        expect(offShape, `${lick.id} in ${scale} ${shape.name}, root ${root}`).toBeLessThanOrEqual(1);
      }
    }
    expect(placedCount).toBeGreaterThan(1000);
  });

  it('transposes: the same degrees, the same tune, in every key', () => {
    for (const lick of LICKS) {
      const notes = lickNotes(lick);
      const shapes = (root: number) => scaleShapes({ root, type: lick.scale }, STANDARD, shapeSystems(lick.scale)[0]);
      const tune = (root: number) => placeLick(notes, shapes(root)[0], root)!.map((n) => n.midi);
      const ref = tune(0);
      for (let root = 0; root < 12; root++) {
        const t = tune(root);
        t.forEach((m, i) => expect(mod12(m - root)).toBe(mod12(notes[i].semis)));
        expect(t.map((m) => m - t[0])).toEqual(ref.map((m) => m - ref[0]));
      }
    }
  });

  it('writes full bars with the right effects', () => {
    for (const lick of LICKS) {
      const shape = scaleShapes({ root: 9, type: lick.scale }, STANDARD, shapeSystems(lick.scale)[0])[0];
      const placed = placeLick(lickNotes(lick), shape, 9)!;
      const bars = lickBars(lick, placed, 3840);
      expect(bars.length).toBe(lick.rhythm.length);
      for (const bar of bars) expect(bar.reduce((t, b) => t + playedTicks(b), 0)).toBe(3840);
      const written = bars.flat().flatMap((b) => b.notes);
      expect(written.length).toBe(placed.length);
      placed.forEach((n, i) => {
        const w = written[i] as { fret: number; string: number; fx?: string[] };
        expect([w.fret, w.string]).toEqual([n.fret, n.string + 1]);
        if (n.bend) expect(w.fx).toContain(`b (0 ${n.bend * 2})`);
        if (n.vibrato) expect(w.fx).toContain('v');
      });
    }
  });

  it('hears a bend at the pitch it reaches, and lets bends and slides pass through notes', () => {
    const shape = scaleShapes({ root: 9, type: 'minorPent' }, STANDARD, 'box')[0];
    const bend = placeLick(lickNotes({ notes: '4^2 ♭3 R ♭7,~' }), shape, 9)!;
    const e = echoNotes(bend);
    expect(e[0]).toEqual({ pc: 4, midi: 64, passing: [2, 3] }); // D bent up to E, through D♯
    expect(e.slice(1).map((n) => n.pc)).toEqual([0, 9, 7]);
    const slide = placeLick(lickNotes({ notes: '4/ 5 ♭7' }), shape, 9)!;
    expect(slide[0].string).toBe(slide[1].string);
    expect(echoNotes(slide)[1].passing).toEqual([3]); // D to E passes D♯
  });
});

describe('made-up phrases', () => {
  it('are repeatable, stay in the shape, and end on the root or the 5th', () => {
    for (const { scale, root, shape } of everywhere.filter((_, i) => i % 7 === 0))
      for (const bars of [1, 2] as const) {
        const a = makePhrase(shape, root, scale, bars, seeded(42));
        expect(makePhrase(shape, root, scale, bars, seeded(42))).toEqual(a);
        const notes = lickNotes(a);
        expect(notes.length).toBe(rhythmEvents(a));
        expect(a.rhythm.length).toBe(bars);
        const placed = placeLick(notes, shape, root, { anchor: a.anchor })!;
        const spots = new Set(shape.notes.map((n) => `${n.string}:${n.fret}`));
        placed.forEach((n) => expect(spots.has(`${n.string}:${n.fret}`)).toBe(true));
        expect([0, 7]).toContain(mod12(placed[placed.length - 1].midi - root));
      }
  });
});
