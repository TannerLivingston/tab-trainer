import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MidiInput } from '../src/midiInput';
import { PitchListener } from '../src/pitch';

// The microphone and MIDI open only once the player answers a permission prompt, by which time
// they may no longer be wanted.

/** A prompt the test answers. */
const prompt = <T>() => {
  const asked: { allow: (v: T) => void; deny: (e: Error) => void }[] = [];
  return { asked, ask: () => new Promise<T>((allow, deny) => asked.push({ allow, deny })) };
};
afterEach(() => vi.unstubAllGlobals());

describe('the microphone', () => {
  const mic = () => {
    const track = { live: true, stop: () => (track.live = false) };
    return { track, stream: { getTracks: () => [track] } };
  };
  let p: ReturnType<typeof prompt<unknown>>;
  let listener: PitchListener;
  beforeEach(() => {
    p = prompt();
    const node = { connect: () => {}, fftSize: 2048, frequencyBinCount: 1024, smoothingTimeConstant: 0, getFloatTimeDomainData: () => {} };
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: p.ask } });
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('AudioContext', class { sampleRate = 48000; createMediaStreamSource = () => node; createAnalyser = () => node; close = () => {}; });
    listener = new PitchListener(() => {});
  });
  afterEach(() => listener.stop());

  it('is let go if it opens after it was stopped', async () => {
    const started = listener.start();
    listener.stop();
    const m = mic();
    p.asked[0].allow(m.stream);
    await started;
    expect(listener.running).toBe(false);
    expect(m.track.live).toBe(false);
  });

  it('is asked for once by callers that overlap, and one stop lets it go', async () => {
    const both = [listener.start(), listener.start()];
    expect(p.asked).toHaveLength(1);
    const m = mic();
    p.asked[0].allow(m.stream);
    await Promise.all(both);
    expect(listener.running).toBe(true);
    listener.stop();
    expect(m.track.live).toBe(false);
  });

  it('stays on if it is wanted again before it opens', async () => {
    const first = listener.start();
    listener.stop();
    const second = listener.start();
    const m = mic();
    p.asked[0].allow(m.stream);
    await Promise.all([first, second]);
    expect(p.asked).toHaveLength(1);
    expect(listener.running).toBe(true);
    expect(m.track.live).toBe(true);
  });

  it('reports a refusal only while it is wanted, and can be asked for again', async () => {
    const refused = listener.start();
    p.asked[0].deny(new Error('no'));
    await expect(refused).rejects.toThrow('no');
    const dropped = listener.start();
    listener.stop();
    p.asked[1].deny(new Error('no'));
    await expect(dropped).resolves.toBeUndefined();
    listener.start();
    expect(p.asked).toHaveLength(3);
  });
});

describe('MIDI', () => {
  it('does not listen if it was stopped before access was given', async () => {
    const p = prompt<unknown>();
    const input = { state: 'connected', name: 'Keys', onmidimessage: null as unknown };
    vi.stubGlobal('navigator', { requestMIDIAccess: p.ask });
    const midi = new MidiInput(() => {});
    const started = midi.start();
    midi.stop();
    p.asked[0].allow({ inputs: new Map([['a', input]]) });
    await started;
    expect(midi.running).toBe(false);
    expect(input.onmidimessage).toBeNull();
    await midi.start();
    expect(input.onmidimessage).not.toBeNull();
  });
});
