// Auto-sync a recording to the tab: find where bar 1 starts in the audio and how the band's tempo
// drifts, by lining up the recording's note onsets with the onsets the score says to expect.
//
// 1. The recording becomes an onset envelope (spectral flux, ~10 ms frames).
// 2. The score becomes a list of expected onset times (every beat of every track, at its tempo).
// 3. A global search finds the offset and tempo ratio where the two agree best.
// 4. Walking through the song a few bars at a time, a small local search follows the band as it
//    speeds up or slows down, giving a sync point every few bars.
import type * as alphaTab from '@coderline/alphatab';
import { onsetEnvelope } from './dsp';

type MidiTickLookup = alphaTab.midi.MidiTickLookup;
export type FlatSyncPoint = { barIndex: number; barOccurence: number; barPosition: number; millisecondOffset: number };

export interface Timeline {
  /** Bar starts in playback order (repeats expanded), in ms from the start of bar 1 at the score's tempo. */
  bars: { bar: number; occurrence: number; ms: number }[];
  /** Expected onsets, ms from the start of bar 1, with how strongly each should show up. */
  onsets: { ms: number; w: number }[];
}

/** Expected onset times of a score, from alphaTab's tick lookup (the player's, or one generated for it). */
export function buildTimeline(lookup: MidiTickLookup): Timeline {
  const masterBars = lookup.masterBars;
  // Tempo changes, sorted by (absolute) tick, for converting ticks to milliseconds.
  const changes: { tick: number; tempo: number }[] = [];
  for (const mb of masterBars) for (const c of mb.tempoChanges) changes.push({ tick: c.tick, tempo: c.tempo });
  if (!changes.length || changes[0].tick > 0) changes.unshift({ tick: 0, tempo: masterBars[0]?.tempo || 120 });
  changes.sort((a, b) => a.tick - b.tick);
  const at: number[] = [0];
  for (let i = 1; i < changes.length; i++) at[i] = at[i - 1] + ((changes[i].tick - changes[i - 1].tick) * 60000) / (changes[i - 1].tempo * 960);
  let seg = 0;
  const msAt = (tick: number) => {
    // Ticks arrive in order, so the segment pointer only moves forwards (reset if not).
    if (seg >= changes.length || changes[seg].tick > tick) seg = 0;
    while (seg + 1 < changes.length && changes[seg + 1].tick <= tick) seg++;
    return at[seg] + ((tick - changes[seg].tick) * 60000) / (changes[seg].tempo * 960);
  };

  const bars: Timeline['bars'] = [];
  const weights = new Map<number, number>();
  const seen = new Map<number, number>();
  for (const mb of masterBars) {
    const occurrence = seen.get(mb.masterBar.index) ?? 0;
    seen.set(mb.masterBar.index, occurrence + 1);
    bars.push({ bar: mb.masterBar.index, occurrence, ms: msAt(mb.start) });
    for (let slice = mb.firstBeat; slice; slice = slice === mb.lastBeat ? null : slice.nextBeat) {
      for (const item of slice.highlightedBeats) {
        const beat = item.beat;
        if (item.playbackStart !== slice.start || beat.isRest || !beat.notes.length) continue;
        if (beat.notes.every((n) => n.isTieDestination)) continue;
        const tick = mb.start + slice.start;
        // Drums cut through a mix more than anything; a chord a bit more than a single note.
        const w = beat.voice.bar.staff.isPercussion ? 1.5 : 1 + Math.min(2, beat.notes.length - 1) * 0.25;
        weights.set(tick, (weights.get(tick) ?? 0) + w);
      }
    }
  }
  const onsets = [...weights.entries()].sort((a, b) => a[0] - b[0]).map(([tick, w]) => ({ ms: msAt(tick), w: Math.min(4, w) }));
  return { bars, onsets };
}

export interface AutoSyncResult {
  points: FlatSyncPoint[];
  /** 0–1: how much better than chance the score's notes land on the recording's. Under ~0.35 it's a guess. */
  confidence: number;
  /** Where bar 1 starts in the recording. */
  offsetMs: number;
  /** Recording time per score time: 1.05 means the recording is 5% slower than the tab's tempo. */
  stretch: number;
}

/** Bars per sync point: enough notes to lock on to, few enough to follow a drifting band. */
const WINDOW_BARS = 4;

/**
 * Line a recording's onset envelope up with a score timeline.
 * @param env onset envelope of the recording, one value per `frameMs`
 */
export function align(env: Float32Array, frameMs: number, tl: Timeline): AutoSyncResult | null {
  if (!tl.onsets.length || env.length < 10) return null;
  const e = normalise(env, Math.round(1000 / frameMs));
  const wide = spread(e, 2);
  const near = spread(e, 1);
  const durationMs = env.length * frameMs;

  // --- Global offset and tempo ratio, from the first stretch of the song. ---
  const head = tl.onsets.filter((o) => o.ms < 45000).slice(0, 400);
  const sample = (arr: Float32Array, ms: number) => {
    const i = Math.round(ms / frameMs);
    return i >= 0 && i < arr.length ? arr[i] : 0;
  };
  const scoreAt = (arr: Float32Array, offset: number, stretch: number, onsets = head) => {
    let s = 0;
    for (const o of onsets) s += o.w * sample(arr, offset + o.ms * stretch);
    return s;
  };
  const maxOffset = Math.max(0, Math.min(90000, durationMs - (head[head.length - 1]?.ms ?? 0) * 0.8));
  // Best tempo ratio for each offset.
  const offsets: { score: number; offset: number; stretch: number }[] = [];
  for (let offset = 0; offset <= maxOffset; offset += frameMs * 2) {
    let top = { score: -Infinity, offset, stretch: 1 };
    for (let k = 0; k <= 45; k++) {
      const stretch = 0.8 + k * 0.01;
      const s = scoreAt(wide, offset, stretch);
      if (s > top.score) top = { score: s, offset, stretch };
    }
    offsets.push(top);
  }
  if (!offsets.length) return null;
  // Songs repeat themselves, so a later verse can match about as well as the first: of the
  // near-ties for best, take the earliest.
  const bestScore = Math.max(...offsets.map((o) => o.score));
  const best = offsets.find((o) => o.score >= bestScore * 0.92)!;
  // Refine on a finer grid.
  let fine = { score: -Infinity, offset: best.offset, stretch: best.stretch };
  for (let stretch = best.stretch - 0.012; stretch <= best.stretch + 0.012; stretch += 0.001) {
    for (let offset = best.offset - 3 * frameMs; offset <= best.offset + 3 * frameMs; offset += frameMs) {
      if (offset < 0) continue;
      const s = scoreAt(near, offset, stretch);
      if (s > fine.score) fine = { score: s, offset, stretch };
    }
  }
  const { offset, stretch } = fine;
  const confidence = matchRate(near, frameMs, tl, offset, stretch);

  // --- Follow the band through the song, a few bars at a time. ---
  const points: FlatSyncPoint[] = [];
  let drift = 0;
  const bars = tl.bars;
  for (let k = 0; k < bars.length; k += WINDOW_BARS) {
    const startMs = bars[k].ms;
    const endMs = bars[Math.min(bars.length - 1, k + WINDOW_BARS)]?.ms ?? Infinity;
    const onsets = tl.onsets.filter((o) => o.ms >= startMs && o.ms < (k + WINDOW_BARS >= bars.length ? Infinity : endMs));
    if (onsets.length >= 3 && k > 0) {
      let bestD = drift;
      let bestS = -Infinity;
      for (let d = drift - 150; d <= drift + 150; d += frameMs) {
        // A small pull towards no change, so silence or noise doesn't send it wandering.
        const s = scoreAt(near, offset + d, stretch, onsets) - Math.abs(d - drift) * 0.004 * onsets.length;
        if (s > bestS) {
          bestS = s;
          bestD = d;
        }
      }
      drift = bestD;
    }
    const ms = Math.round(offset + startMs * stretch + drift);
    if (ms >= durationMs) break;
    const last = points[points.length - 1];
    if (last && ms <= last.millisecondOffset + 50) continue;
    points.push({ barIndex: bars[k].bar, barOccurence: bars[k].occurrence, barPosition: 0, millisecondOffset: Math.max(0, ms) });
  }
  return { points, confidence, offsetMs: Math.round(offset), stretch };
}

/**
 * How much better than chance the expected notes land on onsets in the recording: 0 = no better
 * than anywhere else, 1 = every note right on one. Compares the alignment against itself shifted
 * by a few hundred ms (same notes, same recording, wrong place).
 */
function matchRate(e: Float32Array, frameMs: number, tl: Timeline, offset: number, stretch: number) {
  const onsets = tl.onsets.filter((o) => (offset + o.ms * stretch) / frameMs < e.length);
  if (onsets.length < 4) return 0;
  const rate = (shift: number) => {
    let hit = 0;
    let all = 0;
    for (const o of onsets) {
      const i = Math.round((offset + shift + o.ms * stretch) / frameMs);
      if (i < 0 || i >= e.length) continue;
      all += o.w;
      if (e[i] > 1) hit += o.w;
    }
    return all ? hit / all : 0;
  };
  const real = rate(0);
  const shifts = [-430, -310, -190, 170, 290, 410, 530, 650];
  const chance = shifts.reduce((a, d) => a + rate(d), 0) / shifts.length;
  return chance >= 1 ? 0 : Math.max(0, (real - chance) / (1 - chance));
}

/** Subtract a moving average (the general loudness) and scale to unit variance; keep the peaks. */
function normalise(env: Float32Array, win: number): Float32Array {
  const out = new Float32Array(env.length);
  let sum = 0;
  const half = Math.max(1, win >> 1);
  const pre = new Float64Array(env.length + 1);
  for (let i = 0; i < env.length; i++) pre[i + 1] = pre[i] + env[i];
  for (let i = 0; i < env.length; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(env.length, i + half + 1);
    out[i] = Math.max(0, env[i] - (pre[b] - pre[a]) / (b - a));
    sum += out[i] * out[i];
  }
  const sd = Math.sqrt(sum / env.length) || 1;
  for (let i = 0; i < out.length; i++) out[i] /= sd;
  return out;
}

/** Max over ±`r` frames, so an onset a little early or late still lines up. */
function spread(e: Float32Array, r: number): Float32Array {
  const out = new Float32Array(e.length);
  for (let i = 0; i < e.length; i++) {
    let m = 0;
    for (let j = Math.max(0, i - r); j <= Math.min(e.length - 1, i + r); j++) m = Math.max(m, e[j]);
    out[i] = m;
  }
  return out;
}

/** Decode a recording and work out its onset envelope (browser only). */
export async function recordingEnvelope(bytes: Uint8Array): Promise<{ env: Float32Array; frameMs: number }> {
  const decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes.slice().buffer);
  // Mono at 11 kHz is plenty to hear where notes start, and quick to analyse.
  const rate = 11025;
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const hop = Math.round(rate / 100);
  return { env: onsetEnvelope(pcm, rate, hop, 256), frameMs: (hop * 1000) / rate };
}
