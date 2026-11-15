import { describe, expect, it } from 'vitest';
import { detectKey, keyName, pitchHistogram, rootFor, scaleDegrees, scalePositions, spell } from '../src/scales';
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
