import { describe, expect, it } from 'vitest';
import { detectKey, keyName, pitchHistogram, rootFor, type ScaleShape, scaleDegrees, scalePositions, scaleShapes, shapePhrase, shapeSystems, spell } from '../src/scales';
import { loadScore } from './helpers';

const hist = (pcs: Record<number, number>) => Array.from({ length: 12 }, (_, i) => pcs[i] ?? 0);

describe('detectKey', () => {
  it('finds C major from a C major scale weighted to the tonic triad', () => {
    const k = detectKey(hist({ 0: 6, 2: 2, 4: 4, 5: 2, 7: 5, 9: 2, 11: 1 }))!;
    expect(keyName(k)).toBe('C major');
  });
  it('finds A minor when A, C and E dominate', () => {
    const k = detectKey(hist({ 9: 6, 11: 2, 0: 4, 2: 2, 4: 5, 5: 2, 7: 2 }))!;
    expect(keyName(k)).toBe('A minor');
  });
  it('spells flat keys with flats', () => {
    expect(keyName({ tonic: 10, mode: 'major' })).toBe('B♭ major');
    expect(keyName({ tonic: 4, mode: 'minor' })).toBe('E minor');
    expect(keyName({ tonic: 3, mode: 'minor' })).toBe('E♭ minor');
    expect(keyName({ tonic: 5, mode: 'minor' })).toBe('F minor');
    expect(spell(10, 2, 'minor')).toBe('B♭'); // D minor has B♭
  });
  it('returns null for silence', () => expect(detectKey(hist({}))).toBeNull());
});

describe('scales', () => {
  it('puts a minor pentatonic on the relative minor of a major key', () => {
    expect(rootFor({ tonic: 0, mode: 'major' }, 'minorPent')).toBe(9);
    expect(rootFor({ tonic: 9, mode: 'minor' }, 'majorPent')).toBe(0);
    expect(rootFor({ tonic: 7, mode: 'major' }, 'mixolydian')).toBe(7);
  });
  it('labels degrees', () => {
    const d = scaleDegrees({ root: 9, type: 'blues' });
    expect([...d.values()]).toEqual(['R', '♭3', '4', '♭5', '5', '♭7']);
    expect(d.get(0)).toBe('♭3'); // C in A blues
  });
  it('gives the five A minor pentatonic boxes in standard tuning', () => {
    const pos = scalePositions({ root: 9, type: 'minorPent' }, [64, 59, 55, 50, 45, 40]);
    // Scale notes on the low E string in the first 12 frets: G(3) A(5) C(8) D(10) E(12), plus the open E.
    expect(pos.map((p) => p.fret)).toEqual([0, 3, 5, 8, 10, 12]);
    expect(pos.find((p) => p.fret === 5)!.window).toEqual([4, 8]);
  });
  it('starts positions at the capo', () => {
    const pos = scalePositions({ root: 9, type: 'minorPent' }, [64, 59, 55, 50, 45, 40], 2);
    expect(Math.min(...pos.map((p) => p.window[0]))).toBeGreaterThanOrEqual(2);
  });
});

describe('demo songs', () => {
  it.each([
    ['Greensleeves.gp', /minor/],
    ['Ode to Joy.gp', /major/],
  ])('%s is detected in a %s key', (file, mode) => {
    const score = loadScore(file);
    const key = detectKey(pitchHistogram(score))!;
    expect(keyName(key)).toMatch(mode);
    expect(key.confidence).toBeGreaterThan(0.6);
  });
});

describe('scale shapes', () => {
  const STD = [64, 59, 55, 50, 45, 40];
  /** Frets per string, low E first, like a box diagram. */
  const frets = (s: ScaleShape) =>
    [5, 4, 3, 2, 1, 0].map((i) =>
      s.notes
        .filter((n) => n.string === i)
        .map((n) => n.fret)
        .join(','),
    );

  it('gives the five A minor pentatonic boxes, two notes a string, from the root up the neck', () => {
    const boxes = scaleShapes({ root: 9, type: 'minorPent' }, STD, 'box');
    expect(boxes.map((b) => b.name)).toEqual(['Box 1', 'Box 2', 'Box 3', 'Box 4', 'Box 5']);
    expect(frets(boxes[0])).toEqual(['5,8', '5,7', '5,7', '5,7', '5,8', '5,8']);
    expect(frets(boxes[1])).toEqual(['8,10', '7,10', '7,10', '7,9', '8,10', '8,10']);
    expect(boxes.map((b) => b.window[0])).toEqual([5, 7, 9, 12, 14]);
  });

  it('keeps the open box for E minor', () => {
    expect(frets(scaleShapes({ root: 4, type: 'minorPent' }, STD, 'box')[0])).toEqual(['0,3', '0,2', '0,2', '0,2', '0,3', '0,3']);
  });

  it('fills a pentatonic box out into its CAGED shape', () => {
    const caged = scaleShapes({ root: 7, type: 'major' }, STD, 'caged');
    expect(caged.map((c) => c.name)).toEqual(['E shape', 'D shape', 'C shape', 'A shape', 'G shape']);
    // G major, E shape: the classic second-position fingering.
    expect(frets(caged[0])).toEqual(['2,3,5', '2,3,5', '2,4,5', '2,4,5', '3,5', '2,3,5']);
    expect(scaleShapes({ root: 9, type: 'minor' }, STD, 'caged')[0].name).toBe('Em shape');
  });

  it('plays three notes on every string in 3-notes-per-string positions', () => {
    const pos = scaleShapes({ root: 7, type: 'major' }, STD, '3nps');
    expect(pos).toHaveLength(7);
    for (const p of pos) for (let s = 0; s < 6; s++) expect(p.notes.filter((n) => n.string === s)).toHaveLength(3);
  });

  it.each(['major', 'minor', 'majorPent', 'minorPent', 'blues', 'dorian', 'mixolydian', 'harmonicMinor'] as const)('%s: every shape is in the scale, each pitch once, on the neck', (type) => {
    for (const root of [0, 4, 9, 11])
      for (const system of shapeSystems(type)) {
        const shapes = scaleShapes({ root, type }, STD, system);
        expect(shapes.length).toBe(system === '3nps' ? 7 : 5);
        const degrees = scaleDegrees({ root, type });
        for (const s of shapes) {
          expect(new Set(s.notes.map((n) => n.midi)).size).toBe(s.notes.length);
          for (const n of s.notes) {
            expect(degrees.has(n.midi % 12)).toBe(true);
            expect(n.midi).toBe(STD[n.string] + n.fret);
            expect(n.fret).toBeGreaterThanOrEqual(0);
            expect(n.fret).toBeLessThanOrEqual(24);
          }
          // A hand position: no wider than a stretch (3-per-string shapes reach a little further).
          expect(s.window[1] - s.window[0]).toBeLessThanOrEqual(system === '3nps' ? 6 : 4);
        }
      }
  });

  it('starts above the capo', () => {
    for (const s of scaleShapes({ root: 4, type: 'minorPent' }, STD, 'box', 2)) expect(s.window[0]).toBeGreaterThanOrEqual(2);
  });

  it('offers boxes for pentatonics and CAGED or 3-per-string for seven-note scales', () => {
    expect(shapeSystems('blues')).toEqual(['box']);
    expect(shapeSystems('dorian')).toEqual(['caged', '3nps']);
    expect(shapePhrase({ system: 'caged', name: 'E shape' })).toBe('the E shape');
    expect(shapePhrase({ system: 'box', name: 'Box 2' })).toBe('box 2');
  });
});
