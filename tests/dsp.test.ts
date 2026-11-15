import { describe, expect, it } from 'vitest';
import { chroma, fft, magnitudes, matchChord } from '../src/dsp';

const SR = 48000;
// Seeded, so a run that passes always passes.
let seed = 12345;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const N = 8192;
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
/**
 * Strummed notes: plucked-string-like tones (harmonics falling as 1/h, each a bit louder or softer),
 * strings at uneven volumes, slightly out of tune, random phases, a little noise.
 */
function strum(notes: number[], detune = 15) {
  const buf = new Float32Array(N);
  for (const m of notes) {
    const f = hz(m) * Math.pow(2, ((random() - 0.5) * 2 * detune) / 1200);
    const vol = 0.5 + random();
    for (let h = 1; h <= 12; h++) {
      if (f * h > SR / 2) break;
      const ph = random() * 2 * Math.PI;
      const a = (vol * 0.15 * (0.6 + 0.8 * random())) / h;
      for (let i = 0; i < N; i++) buf[i] += a * Math.sin((2 * Math.PI * f * h * i) / SR + ph);
    }
  }
  for (let i = 0; i < N; i++) buf[i] += (random() - 0.5) * 0.01;
  return buf;
}
const match = (played: number[], expected: number[]) => matchChord(chroma(magnitudes(strum(played)), SR / N), expected);

const CHORDS: Record<string, number[]> = {
  'E major': [40, 47, 52, 56, 59, 64],
  'A minor': [45, 52, 57, 60, 64],
  'C major': [48, 52, 55, 60, 64],
  'G major': [43, 47, 50, 55, 59, 67],
  'D major': [50, 57, 62, 66],
  'F♯ power chord': [42, 49, 54],
  'A major': [45, 52, 57, 61, 64],
};

describe('fft', () => {
  it('finds a sine in the right bin', () => {
    const re = Float32Array.from({ length: 64 }, (_, i) => Math.sin((2 * Math.PI * 5 * i) / 64));
    const im = new Float32Array(64);
    fft(re, im);
    const mags = Array.from(re, (r, i) => Math.hypot(r, im[i]));
    expect(mags.indexOf(Math.max(...mags.slice(0, 32)))).toBe(5);
  });
});

describe('matchChord', () => {
  it.each(Object.keys(CHORDS))('accepts %s every time', (name) => {
    for (let t = 0; t < 30; t++) expect(match(CHORDS[name], CHORDS[name]).ok).toBe(true);
  });

  it.each([
    ['C major', 'E major'],
    ['E major', 'F♯ power chord'],
    ['A minor', 'D major'],
    ['G major', 'C major'],
    ['D major', 'A minor'],
    ['F♯ power chord', 'G major'],
  ])('rejects %s when %s is wanted', (played, wanted) => {
    for (let t = 0; t < 8; t++) expect(match(CHORDS[played], CHORDS[wanted]).ok).toBe(false);
  });

  it('mostly tells A minor from A major', () => {
    let accepted = 0;
    for (let t = 0; t < 30; t++) if (match(CHORDS['A minor'], CHORDS['A major']).ok) accepted++;
    expect(accepted).toBeLessThan(10);
  });

  it('rejects a single note when a chord is wanted', () => {
    for (let t = 0; t < 8; t++) expect(match([52], CHORDS['C major']).ok).toBe(false);
  });
});
