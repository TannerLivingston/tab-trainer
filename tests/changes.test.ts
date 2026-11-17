import { describe, expect, it } from 'vitest';
import { CHORD_FRAMES, ChangeCounter, SETTLE_MS, samePitchClasses, verdict } from '../src/changes';
import { optionalTones } from '../src/chordTones';
import { chroma, magnitudes, matchChord } from '../src/dsp';
import type { PitchReading } from '../src/pitch';

// Strummed chords as the mic hears them (the same synthesis as tests/dsp.test.ts): plucked-string
// tones with falling harmonics, strings at uneven volumes, a little out of tune, a little noise.
const SR = 48000;
const N = 8192;
let seed = 4242;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
function strum(notes: number[]) {
  const buf = new Float32Array(N);
  for (const m of notes) {
    const f = hz(m) * Math.pow(2, ((random() - 0.5) * 30) / 1200);
    const vol = 0.5 + random();
    for (let h = 1; h <= 12 && f * h < SR / 2; h++) {
      const ph = random() * 2 * Math.PI;
      const a = (vol * 0.15 * (0.6 + 0.8 * random())) / h;
      for (let i = 0; i < N; i++) buf[i] += a * Math.sin((2 * Math.PI * f * h * i) / SR + ph);
    }
  }
  for (let i = 0; i < N; i++) buf[i] += (random() - 0.5) * 0.01;
  return buf;
}
const reading = (notes: number[]): PitchReading => {
  const profile = chroma(magnitudes(strum(notes)), SR / N);
  return { freq: 0, midi: NaN, clarity: 0, rms: 0.05, profile: () => profile };
};
const SILENT: PitchReading = { freq: 0, midi: NaN, clarity: 0, rms: 0.0005 };

// Open chords, sounding pitches low to high (the counter doesn't care about order; -1 = muted).
const G = [43, 47, 50, 55, 59, 67];
const C = [-1, 48, 52, 55, 60, 64];
const D = [50, 57, 62, 66];
const Am = [45, 52, 57, 60, 64];
const E = [40, 47, 52, 56, 59, 64];

/** Feed a chord to the counter as mic readings, 25 ms apart (the listener's rate), for `ms`. */
function play(counter: ChangeCounter, chord: number[] | null, from: number, ms: number) {
  const r = chord ? reading(chord) : SILENT;
  for (let t = from; t < from + ms; t += 25) counter.onReading(r, t);
  return from + ms;
}

describe('ChangeCounter, by microphone', () => {
  it('counts each switch between the two chords', () => {
    const c = new ChangeCounter([G, C]);
    let t = 0;
    for (const chord of [G, C, G, C, G]) t = play(c, chord, t, 600);
    expect(c.count).toBe(4);
    expect(c.last).toBe(0);
  });

  it('does not count the first chord: a change needs the other one before it', () => {
    const c = new ChangeCounter([G, C]);
    play(c, C, 0, 600);
    expect(c.last).toBe(1);
    expect(c.count).toBe(0);
  });

  it('never counts twice while the same chord is held or strummed again', () => {
    const c = new ChangeCounter([G, C]);
    let t = play(c, G, 0, 500);
    t = play(c, C, t, 2000); // held
    expect(c.count).toBe(1);
    // Strummed again, with gaps of silence between: still the same chord.
    for (let i = 0; i < 4; i++) {
      t = play(c, null, t, 100);
      t = play(c, C, t, 400);
    }
    expect(c.count).toBe(1);
  });

  it('a wrong chord does not count, and does not stand in for either one', () => {
    const c = new ChangeCounter([G, C]);
    let t = play(c, G, 0, 500);
    t = play(c, D, t, 600); // neither G nor C
    expect(c.count).toBe(0);
    expect(c.hearing).toBe(null);
    t = play(c, G, t, 500); // back to G: no change happened
    expect(c.count).toBe(0);
    play(c, C, t, 500);
    expect(c.count).toBe(1);
  });

  it('a wrong chord between the two still lets the real change count once', () => {
    const c = new ChangeCounter([Am, E]);
    let t = play(c, Am, 0, 500);
    t = play(c, D, t, 300);
    play(c, E, t, 500);
    expect(c.count).toBe(1);
  });

  it('debounces: a chord has to be heard for a few readings in a row', () => {
    const c = new ChangeCounter([G, C]);
    let t = play(c, G, 0, 500);
    // One or two readings of C between Gs (a stray frame mid-strum) are not a change.
    for (let i = 0; i < 5; i++) {
      t = play(c, C, t, 25 * (CHORD_FRAMES - 1));
      t = play(c, G, t, 200);
    }
    expect(c.count).toBe(0);
  });

  it('debounces: a flicker back to the old chord just after a change is not another change', () => {
    const c = new ChangeCounter([G, C]);
    let t = play(c, G, 0, 500);
    t = play(c, C, t, 150); // counted once recognised
    expect(c.count).toBe(1);
    t = play(c, G, t, SETTLE_MS - 150 - 25 * CHORD_FRAMES); // the old chord ringing on, inside the settle time
    expect(c.count).toBe(1);
    expect(c.last).toBe(1);
  });

  it('silence changes nothing', () => {
    const c = new ChangeCounter([G, C]);
    let t = play(c, G, 0, 500);
    t = play(c, null, t, 1000);
    play(c, G, t, 500);
    expect(c.count).toBe(0);
    expect(c.hearing).toBe(0);
  });

  it('reports what it hears and how much of each chord', () => {
    const c = new ChangeCounter([G, C]);
    play(c, C, 0, 100);
    expect(c.hearing).toBe(1);
    expect(c.progress[1]).toEqual({ heard: 3, of: 3 });
  });

  it('tells callers about each chord recognised, and whether it counted', () => {
    const seen: [number, boolean, number][] = [];
    const c = new ChangeCounter([G, C], (w, counted, n) => seen.push([w, counted, n]));
    let t = 0;
    for (const chord of [G, G, C, D, G]) t = play(c, chord, t, 500);
    expect(seen).toEqual([
      [0, false, 0],
      [1, true, 1],
      [0, true, 2],
    ]);
  });

  it('starts over on reset', () => {
    const c = new ChangeCounter([G, C]);
    let t = play(c, G, 0, 500);
    t = play(c, C, t, 500);
    c.reset();
    expect(c.count).toBe(0);
    expect(c.last).toBe(null);
    play(c, G, t, 500);
    expect(c.count).toBe(0);
  });
});

describe('ChangeCounter, by MIDI', () => {
  const strumMidi = (c: ChangeCounter, chord: number[], at: number) => chord.filter((p) => p >= 0).forEach((p, i) => c.onMidiNote(p, at + i * 15));

  it('counts switches once every chord tone is played in one strum', () => {
    const c = new ChangeCounter([G, C]);
    strumMidi(c, G, 0);
    strumMidi(c, C, 1000);
    strumMidi(c, G, 2000);
    expect(c.count).toBe(2);
  });

  it('does not count the same chord strummed again', () => {
    const c = new ChangeCounter([G, C]);
    strumMidi(c, G, 0);
    strumMidi(c, C, 1000);
    strumMidi(c, C, 2000);
    strumMidi(c, C, 3000);
    expect(c.count).toBe(1);
  });

  it('a wrong chord, or a note from outside the chord, does not count', () => {
    const c = new ChangeCounter([G, C]);
    strumMidi(c, G, 0);
    strumMidi(c, D, 1000);
    expect(c.count).toBe(0);
    // C with a stray B on a low string (strummed first): not a clean C.
    strumMidi(c, [47, ...C], 2000);
    expect(c.count).toBe(0);
    strumMidi(c, C, 3000);
    expect(c.count).toBe(1);
  });

  it('debounces a change straight back', () => {
    const c = new ChangeCounter([G, C]);
    strumMidi(c, G, 0);
    strumMidi(c, C, 1000);
    strumMidi(c, G, 1000 + SETTLE_MS - 120);
    expect(c.count).toBe(1);
  });
});

describe('helpers', () => {
  it('samePitchClasses spots two chords that sound alike', () => {
    expect(samePitchClasses(G, [55, 59, 62])).toBe(true);
    expect(samePitchClasses(G, C)).toBe(false);
  });

  it('verdict compares a round with the personal best', () => {
    expect(verdict(30, null)).toBe('first');
    expect(verdict(31, 30)).toBe('best');
    expect(verdict(30, 30)).toBe('tie');
    expect(verdict(20, 30)).toBe('short');
  });
});

describe('extended chords: the extensions are optional', () => {
  // G13 as R ♭7 3 13 9 (3x3455) and Cmaj9 (x32430), each strummed as just its shell (R 3 7).
  const G13 = [43, 53, 59, 64, 69];
  const Cmaj9 = [48, 52, 59, 62, 64];
  const g13Shell = [43, 53, 59, 55];
  const cmaj9Shell = [48, 52, 59, 60];
  const optional: [number[], number[]] = [optionalTones({ root: 7, suffix: '13' }), optionalTones({ root: 0, suffix: 'maj9' })];

  it('names the optional tones: extensions, and the 5th once there are any', () => {
    expect(optionalTones({ root: 7, suffix: '13' }).sort((a, b) => a - b)).toEqual([2, 4, 9]);
    expect(optionalTones({ root: 7, suffix: '7' })).toEqual([]);
    expect(optionalTones({ root: 0, suffix: '6/9' })).toEqual([2, 7]);
  });

  it('hears a 13 chord on its shell tones', () => {
    const profile = reading(g13Shell).profile!();
    expect(matchChord(profile, G13).ok).toBe(false);
    expect(matchChord(profile, G13, optional[0])).toMatchObject({ ok: true, of: 3 });
    // The wrong shell is still wrong.
    expect(matchChord(reading(cmaj9Shell).profile!(), G13, optional[0]).ok).toBe(false);
  });

  it('counts changes between extended chords played as shells', () => {
    const strict = new ChangeCounter([G13, Cmaj9]);
    const loose = new ChangeCounter([G13, Cmaj9], undefined, optional);
    for (const c of [strict, loose]) {
      let t = 0;
      for (const chord of [g13Shell, cmaj9Shell, g13Shell, cmaj9Shell]) t = play(c, chord, t, 600);
    }
    expect(strict.count).toBe(0);
    expect(loose.count).toBe(3);
  });

  it('by MIDI too', () => {
    const c = new ChangeCounter([G13, Cmaj9], undefined, optional);
    let t = 0;
    for (const chord of [g13Shell, cmaj9Shell, g13Shell]) {
      for (const n of chord) c.onMidiNote(n, (t += 10));
      t += 600;
    }
    expect(c.count).toBe(2);
  });
});
