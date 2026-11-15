// Target-note game (roadmap #10): a wait-mode variant where the music never stops. On beat 1 of
// each chord you land on one of its chord tones (or only its 3rd, the harder setting), and every
// chord change scores a hit or a miss. Pure: feed it the playback position and what you play (mic
// readings or MIDI notes); the app draws the tally.
import type { ChordSpan, ChordTones } from './chordTones';
import type { PitchReading } from './pitch';

export type TargetMode = 'tones' | 'thirds';

export interface Target {
  /** Beat 1 of the chord (playback ticks). */
  tick: number;
  /** Ticks before beat 1 that a note already counts (you can anticipate a little). */
  opens: number;
  /** Tick after which the chance is gone (a beat after beat 1, or before the next chord's window). */
  closes: number;
  chord: ChordTones;
  /** Pitch classes that count as landing on it. */
  pcs: number[];
  /** What to aim for, for the status line: "a chord tone" or "the 3rd (G♯)". */
  role: 'tone' | 'third';
}

export interface TargetResult {
  target: Target;
  hit: boolean;
  /** The pitch class you played (the hit, or the last note heard in the window), or null if silence. */
  heard: number | null;
  /** Its role in the chord (R, ♭3, 5…), or null if it isn't a chord tone. */
  heardRole: string | null;
}

export interface TargetTally {
  hits: number;
  misses: number;
  streak: number;
  best: number;
}

/** A note this long (ticks; 960 = one quarter note) before the change already counts for it. */
export const EARLY = 480;
/** And this long after it. */
export const LATE = 960;

/** The pitch classes that count for a chord: any chord tone, or just the 3rd (chords without one, like A5 or Dsus4, take any chord tone). */
export function targetPitchClasses(chord: ChordTones, mode: TargetMode): number[] {
  if (mode === 'thirds' && chord.third !== null) return [chord.third];
  return [...chord.tones.keys()];
}

/** One target per chord change. Windows never overlap: a quick change shortens the one before. */
export function makeTargets(spans: ChordSpan[], mode: TargetMode): Target[] {
  return spans.map((s, i) => {
    const next = spans[i + 1];
    const opens = s.tick - EARLY;
    const closes = Math.max(s.tick + 1, Math.min(s.tick + LATE, next ? next.tick - EARLY : Infinity));
    const third = mode === 'thirds' && s.chord.third !== null;
    return { tick: s.tick, opens, closes, chord: s.chord, pcs: targetPitchClasses(s.chord, mode), role: third ? 'third' : 'tone' };
  });
}

export const accuracy = (t: Pick<TargetTally, 'hits' | 'misses'>) => (t.hits + t.misses ? t.hits / (t.hits + t.misses) : 0);

/** Mic frames (25 ms each) a note must hold before it counts, so a passing glitch doesn't score. */
export const STABLE_FRAMES = 2;
/** Clarity (YIN confidence) above which a mic reading is a clear single note. */
export const CLEAR = 0.85;

const mod12 = (n: number) => ((n % 12) + 12) % 12;

export class TargetGame {
  active = false;
  tally: TargetTally = { hits: 0, misses: 0, streak: 0, best: 0 };
  private targets: Target[] = [];
  private idx = 0;
  private lastTick = -Infinity;
  private heardInWindow: number | null = null;
  private framePc: number | null = null;
  private frames = 0;

  constructor(
    private opts: {
      /** A chord change was scored. */
      onResult?: (r: TargetResult, tally: TargetTally) => void;
      /** The target to aim for next changed (null at the end of the song). */
      onTarget?: (t: Target | null, tally: TargetTally) => void;
    } = {},
  ) {}

  start(targets: Target[], tick = 0) {
    this.active = true;
    this.tally = { hits: 0, misses: 0, streak: 0, best: 0 };
    this.targets = targets;
    this.resync(tick);
  }

  /** New targets (another track, a re-fingering…) without resetting the score. */
  setTargets(targets: Target[]) {
    this.targets = targets;
    if (this.active) this.resync(this.lastTick);
  }

  stop() {
    this.active = false;
  }

  /** The chord to land on next (its window may not be open yet). */
  get current(): Target | null {
    return this.active ? (this.targets[this.idx] ?? null) : null;
  }

  /** The first chord change still to come at or after `tick` (e.g. a loop's start, to show what comes after the wrap). */
  targetFrom(tick: number): Target | null {
    return this.targets.find((t) => t.closes >= tick) ?? null;
  }

  /** Whether a played note would be judged now (the current target's window is open). */
  get open() {
    const t = this.current;
    return !!t && this.lastTick >= t.opens && this.lastTick <= t.closes;
  }

  private resync(tick: number) {
    this.lastTick = tick;
    this.idx = this.targets.findIndex((t) => t.closes >= tick);
    if (this.idx < 0) this.idx = this.targets.length;
    this.heardInWindow = null;
    this.opts.onTarget?.(this.current, this.tally);
  }

  /**
   * The playback position moved. Chord changes whose window has passed without a hit are misses.
   * A jump (seek, loop wrap) skips ahead without scoring what was jumped over.
   */
  onPosition(tick: number, isSeek = false) {
    if (!this.active) return;
    const prev = this.lastTick;
    if (isSeek || tick < prev - 240 || tick > prev + 1920) return this.resync(tick);
    this.lastTick = tick;
    let moved = false;
    for (let t = this.targets[this.idx]; t && tick > t.closes; t = this.targets[this.idx]) {
      this.score(t, false, this.heardInWindow);
      moved = true;
    }
    if (moved) this.opts.onTarget?.(this.current, this.tally);
  }

  private score(t: Target, hit: boolean, heard: number | null) {
    const tl = this.tally;
    if (hit) {
      tl.hits++;
      tl.streak++;
      tl.best = Math.max(tl.best, tl.streak);
    } else {
      tl.misses++;
      tl.streak = 0;
    }
    this.idx++;
    this.heardInWindow = null;
    this.opts.onResult?.({ target: t, hit, heard, heardRole: heard === null ? null : (t.chord.tones.get(heard) ?? null) }, { ...tl });
  }

  /** A note was played (pitch class, already corrected for any transposition). */
  hear(pc: number) {
    if (!this.active || !this.open) return;
    const t = this.current!;
    pc = mod12(pc);
    if (t.pcs.includes(pc)) {
      this.score(t, true, pc);
      this.opts.onTarget?.(this.current, this.tally);
    } else this.heardInWindow = pc;
  }

  /** A microphone reading. Single notes only: the 3rd you land on is one note. */
  onPitch(r: PitchReading, shift = 0) {
    if (!this.active) return;
    const clear = r.clarity > CLEAR && !Number.isNaN(r.midi);
    const pc = clear ? mod12(Math.round(r.midi - shift)) : null;
    this.frames = pc !== null && pc === this.framePc ? this.frames + 1 : pc === null ? 0 : 1;
    this.framePc = pc;
    if (pc !== null && this.frames >= STABLE_FRAMES) this.hear(pc);
  }

  /** A MIDI note: exact, so it counts at once. */
  onMidiNote(midi: number, shift = 0) {
    this.hear(mod12(midi - shift));
  }
}
