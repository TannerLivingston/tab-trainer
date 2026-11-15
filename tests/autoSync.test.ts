import { describe, expect, it } from 'vitest';
import * as alphaTab from '@coderline/alphatab';
import { align, buildTimeline, type Timeline } from '../src/autoSync';
import { onsetEnvelope } from '../src/dsp';
import { loadScore, sampleFiles } from './helpers';

const RATE = 11025;
let seed = 7;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

function timelineOf(file: string): Timeline {
  const score = loadScore(file);
  const gen = new alphaTab.midi.MidiFileGenerator(score, new alphaTab.Settings(), new alphaTab.midi.AlphaSynthMidiFileHandler(new alphaTab.midi.MidiFile()));
  gen.generate();
  return buildTimeline(gen.tickLookup);
}

/**
 * A fake recording of a timeline: a plucky burst for each onset (some missed, some extra), played
 * `stretch` times slower, starting `offset` ms in, drifting by `drift(ms)`, over background noise.
 */
function render(tl: Timeline, offset: number, stretch: number, drift: (ms: number) => number, repeats = 1) {
  const span = tl.onsets[tl.onsets.length - 1].ms;
  const onsets = Array.from({ length: repeats }, (_, r) => tl.onsets.map((o) => ({ ...o, ms: o.ms + r * (span + 2000) }))).flat();
  const total = offset + (onsets[onsets.length - 1].ms * stretch) + 3000;
  const pcm = new Float32Array(Math.ceil((total / 1000) * RATE));
  for (let i = 0; i < pcm.length; i++) pcm[i] = (random() - 0.5) * 0.02;
  const burst = (ms: number, amp: number) => {
    const start = Math.round((ms / 1000) * RATE);
    const f = 110 * 2 ** Math.floor(random() * 24 / 12);
    for (let i = 0; i < RATE * 0.25 && start + i < pcm.length; i++) {
      if (start + i < 0) continue;
      pcm[start + i] += amp * Math.exp(-i / (RATE * 0.06)) * (Math.sin((2 * Math.PI * f * i) / RATE) + 0.4 * (random() - 0.5));
    }
  };
  for (const o of onsets) {
    if (random() < 0.15) continue; // a note the band didn't play, or the mix buried
    burst(offset + o.ms * stretch + drift(o.ms), 0.25 * o.w);
  }
  for (let k = 0; k < onsets.length * 0.15; k++) burst(random() * total, 0.2); // stray noises
  return pcm;
}

const envelope = (pcm: Float32Array) => {
  const hop = Math.round(RATE / 100);
  return { env: onsetEnvelope(pcm, RATE, hop, 256), frameMs: (hop * 1000) / RATE };
};

describe('buildTimeline', () => {
  it.each(sampleFiles())('%s: bars and onsets run forwards in time', (file) => {
    const tl = timelineOf(file);
    expect(tl.bars.length).toBeGreaterThan(0);
    expect(tl.onsets.length).toBeGreaterThan(0);
    for (let i = 1; i < tl.bars.length; i++) expect(tl.bars[i].ms).toBeGreaterThan(tl.bars[i - 1].ms);
    for (let i = 1; i < tl.onsets.length; i++) expect(tl.onsets[i].ms).toBeGreaterThan(tl.onsets[i - 1].ms);
  });

  it('times bars from the tempo', () => {
    const tl = timelineOf('Ode to Joy.gp'); // 4/4 at 100 bpm: 2.4 s a bar
    expect(tl.bars[1].ms).toBeCloseTo(2400, 0);
  });
});

describe('align', () => {
  // The demos are short, so play each several times over (like a song's verses).
  it.each([
    ['Drop D Groove.gp', 3200, 1.0],
    ['Ode to Joy.gp', 12500, 1.04],
    ['Greensleeves.gp', 800, 0.96],
  ])('%s: finds bar 1 at %i ms, %f× the tab tempo', (file, offset, stretch) => {
    const tl = timelineOf(file);
    const drift = (ms: number) => 40 * Math.sin(ms / 9000);
    const { env, frameMs } = envelope(render(tl, offset, stretch, drift, 3));
    const r = align(env, frameMs, tl)!;
    expect(Math.abs(r.offsetMs - (offset + drift(0)))).toBeLessThan(35);
    expect(r.stretch).toBeCloseTo(stretch, 1);
    expect(r.confidence).toBeGreaterThan(0.5);
    // Every sync point within 40 ms of where that bar really starts.
    for (const p of r.points) {
      const bar = tl.bars.find((b) => b.bar === p.barIndex && b.occurrence === p.barOccurence)!;
      const truth = offset + bar.ms * stretch + drift(bar.ms);
      expect(Math.abs(p.millisecondOffset - truth)).toBeLessThan(40);
    }
  });

  it('trusts the right recording more than another song', () => {
    const tl = timelineOf('Ode to Joy.gp');
    const right = envelope(render(tl, 5000, 1, () => 0, 3));
    const wrong = envelope(render(timelineOf('Greensleeves.gp'), 5000, 1, () => 0, 3));
    expect(align(wrong.env, wrong.frameMs, tl)!.confidence).toBeLessThan(align(right.env, right.frameMs, tl)!.confidence - 0.15);
  });

  it('is unsure about a recording with no beat to it', () => {
    const tl = timelineOf('Ode to Joy.gp');
    const noise = { onsets: Array.from({ length: 120 }, (_, i) => ({ ms: i * 600 + random() * 3000, w: 1 })).sort((a, b) => a.ms - b.ms), bars: [] };
    const { env, frameMs } = envelope(render(noise, 0, 1, () => 0));
    expect(align(env, frameMs, tl)!.confidence).toBeLessThan(0.35);
  });
});
