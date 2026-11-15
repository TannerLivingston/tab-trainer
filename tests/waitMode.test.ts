import { describe, expect, it, vi } from 'vitest';
import type * as alphaTab from '@coderline/alphatab';
import { WaitMode, type ChordCheck } from '../src/waitMode';
import type { PitchReading } from '../src/pitch';

/** Wait mode with hand-made targets, paused and waiting on the first one. */
function setup(targets: number[][], chords: ChordCheck = 'full') {
  const playing: boolean[] = [];
  const wm = new WaitMode({ tickCache: null, tickPosition: 0 } as unknown as alphaTab.AlphaTabApi, {
    track: () => 0,
    pitchShift: () => 0,
    chords: () => chords,
    onStatus: () => {},
    setPlaying: (p) => playing.push(p),
  });
  wm.start();
  const w = wm as unknown as { targets: { tick: number; beat: unknown; pitches: number[] }[]; idx: number; waiting: boolean };
  w.targets = targets.map((pitches, i) => ({ tick: i * 960, beat: {}, pitches }));
  w.idx = 0;
  w.waiting = true;
  return { wm, w, playing };
}

describe('wait mode with MIDI', () => {
  it('waits for the whole chord', () => {
    vi.useFakeTimers();
    const { wm, w, playing } = setup([[48, 52, 55]]);
    wm.onMidiNote(48);
    wm.onMidiNote(52);
    expect(w.idx).toBe(0);
    expect(wm.chordProgress).toEqual({ heard: 2, of: 3 });
    wm.onMidiNote(55);
    expect(w.idx).toBe(1);
    expect(playing).toEqual([true]);
    vi.useRealTimers();
  });

  it('takes any note in "any note" mode', () => {
    const { wm, w } = setup([[48, 52, 55]], 'any');
    wm.onMidiNote(64);
    expect(w.idx).toBe(1);
  });

  it('lets one string of a big chord go missing', () => {
    const { wm, w } = setup([[40, 47, 52, 56, 59, 64]]);
    for (const m of [40, 47, 52, 59]) wm.onMidiNote(m); // no G♯
    expect(w.idx).toBe(0);
    const { wm: wm2, w: w2 } = setup([[43, 47, 50, 53, 55]]); // G7: four pitch classes
    for (const m of [43, 47, 50]) wm2.onMidiNote(m); // no F
    expect(w2.idx).toBe(1);
  });

  it("doesn't count the tail of one strum towards the next chord", () => {
    vi.useFakeTimers();
    const { wm, w } = setup([[48, 52, 55], [48, 52, 55]]);
    for (const m of [48, 52, 55]) wm.onMidiNote(m);
    expect(w.idx).toBe(1);
    w.waiting = true;
    wm.onMidiNote(60); // still ringing in from the same strum
    vi.advanceTimersByTime(300);
    for (const m of [48, 52]) wm.onMidiNote(m);
    expect(w.idx).toBe(1);
    wm.onMidiNote(55);
    expect(w.idx).toBe(2);
    vi.useRealTimers();
  });
});

describe('wait mode with the microphone', () => {
  const reading = (profile: number[] | null, extra: Partial<PitchReading> = {}): PitchReading => ({
    freq: 0,
    midi: NaN,
    clarity: 0,
    rms: 0.05,
    profile: profile ? () => profile : undefined,
    ...extra,
  });
  const C_MAJOR = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0].map((_, pc) => ([0, 4, 7].includes(pc) ? 1 : 0.02));
  const C_MAJOR_NO_G = C_MAJOR.map((v, pc) => (pc === 7 ? 0.02 : v));

  it('accepts a chord once the profile matches for a few frames', () => {
    const { wm, w } = setup([[48, 52, 55]]);
    wm.onPitch(reading(C_MAJOR));
    wm.onPitch(reading(C_MAJOR));
    expect(w.idx).toBe(0);
    wm.onPitch(reading(C_MAJOR));
    expect(w.idx).toBe(1);
  });

  it('keeps waiting while a chord tone is missing', () => {
    const { wm, w } = setup([[48, 52, 55]]);
    for (let i = 0; i < 6; i++) wm.onPitch(reading(C_MAJOR_NO_G));
    expect(w.idx).toBe(0);
    expect(wm.chordProgress).toEqual({ heard: 2, of: 3 });
  });

  it('needs a fresh strum for the same chord again', () => {
    const { wm, w } = setup([[48, 52, 55], [48, 52, 55]]);
    for (let i = 0; i < 3; i++) wm.onPitch(reading(C_MAJOR));
    expect(w.idx).toBe(1);
    w.waiting = true;
    for (let i = 0; i < 6; i++) wm.onPitch(reading(C_MAJOR, { freq: 130, midi: 48, clarity: 0.9 }));
    expect(w.idx).toBe(1);
    wm.onPitch(reading(C_MAJOR, { freq: 130, midi: 48, clarity: 0.9, onset: true }));
    for (let i = 0; i < 3; i++) wm.onPitch(reading(C_MAJOR, { freq: 130, midi: 48, clarity: 0.9 }));
    expect(w.idx).toBe(2);
  });
});
