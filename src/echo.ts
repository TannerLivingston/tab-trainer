// Call and response (roadmap #12): the app plays a phrase, then leaves the same length of time for
// you to echo it, and checks what you played. An echo is scored on the order of its pitches, not
// their timing: play the right notes in the right order anywhere in the gap (a little early or
// late is fine) and it counts; a wrong note doesn't. Pure, like the target-note game (#10): feed it
// the playback position and what you play (mic readings or MIDI notes).
//
// `scoreEcho` on its own compares any played phrase with an expected one, so other features (the
// solo review, #14) can reuse it.
import type { PitchReading } from './pitch';
import { CLEAR, STABLE_FRAMES } from './targetGame';

/** A note you're expected to play. */
export interface EchoNote {
  /** Pitch class (any octave counts). */
  pc: number;
  /** The pitch as written, for showing it. */
  midi?: number;
  /** Pitch classes heard just before it that don't count as wrong: what a bend or slide passes through. */
  passing?: number[];
}

/** A note you played, and whether it came after the gap was over (late notes can complete an echo, but never count against it). */
export interface HeardNote {
  pc: number;
  late?: boolean;
}

export interface EchoScore {
  /** Notes to play (repeated notes count once). */
  expected: number;
  /** Played in order. */
  matched: number;
  missed: number;
  /** Notes played that weren't in the phrase (or were out of order). */
  wrong: number;
  /** Every note, in order, and nothing wrong. */
  ok: boolean;
}

const mod12 = (n: number) => ((n % 12) + 12) % 12;

/** Runs of the same pitch class as one note (the mic can't tell a repeated note from a held one). */
function collapse<T extends { pc: number }>(notes: T[], merge?: (into: T, from: T) => void): T[] {
  const out: T[] = [];
  for (const n of notes) {
    const last = out[out.length - 1];
    if (last && last.pc === n.pc) merge?.(last, n);
    else out.push({ ...n });
  }
  return out;
}

/**
 * Compare what was played with the phrase. Notes match in order (the longest run of the phrase
 * found in what you played, in order); timing is ignored. A note that matches nothing is wrong,
 * unless it's one a bend or slide passes through on the way to the next note, a late note, or
 * (before anything matched) the call's last note still ringing (`leadIn`).
 */
export function scoreEcho(expected: EchoNote[], heard: (HeardNote | number)[], opts: { leadIn?: number[] } = {}): EchoScore {
  const exp = collapse(
    expected.map((e) => ({ pc: mod12(e.pc), passing: (e.passing ?? []).map(mod12) })),
    (into, from) => (into.passing = [...into.passing, ...from.passing]),
  );
  const got = collapse(heard.map((h) => (typeof h === 'number' ? { pc: mod12(h), late: false } : { pc: mod12(h.pc), late: !!h.late })));
  const n = exp.length;
  const m = got.length;
  // Longest common subsequence, then walk back to find which notes matched.
  const lcs = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) lcs[i][j] = exp[i].pc === got[j].pc ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const matchOf = new Array<number>(m).fill(-1);
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (exp[i].pc === got[j].pc && lcs[i][j] === lcs[i + 1][j + 1] + 1) {
      matchOf[j] = i;
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++;
    else j++;
  }
  const leadIn = (opts.leadIn ?? []).map(mod12);
  let wrong = 0;
  let lastMatched = -1;
  got.forEach((g, j) => {
    if (matchOf[j] >= 0) {
      lastMatched = matchOf[j];
      return;
    }
    if (g.late) return;
    if (lastMatched < 0 && leadIn.includes(g.pc)) return;
    // The note it would lead into: the next one matched, else the one after the last match.
    const nextMatch = matchOf.slice(j + 1).find((i) => i >= 0);
    const target = exp[nextMatch ?? lastMatched + 1];
    if (target?.passing.includes(g.pc)) return;
    wrong++;
  });
  const matched = lcs[0][0];
  return { expected: n, matched, missed: n - matched, wrong, ok: matched === n && wrong === 0 };
}

// ---------------------------------------------------------------------------------------------
// The game: rounds of call and answer along the song.

export interface EchoRound {
  index: number;
  /** Where the call starts, and the gap for your answer (playback ticks). */
  callStart: number;
  start: number;
  end: number;
  notes: EchoNote[];
  /** The call's last note: still ringing as the gap opens, so it doesn't count as wrong. */
  leadIn: number[];
  /** What the call was ("Bend to the 5th"). */
  name: string;
}

export interface EchoResult {
  round: EchoRound;
  score: EchoScore;
  /** What you played, in order (pitch classes, repeats as one). */
  heard: number[];
}

export interface EchoTally {
  /** Rounds echoed note for note, and rounds that weren't. */
  echoed: number;
  missed: number;
  /** Notes matched, notes asked for, wrong notes, over every round. */
  notes: number;
  of: number;
  wrong: number;
  streak: number;
  best: number;
}

/** The gap opens this long before it starts (ticks; an answer can come in a touch early)… */
export const ECHO_EARLY = 240;
/** …and stays open this long after it ends (late notes can still complete an echo). */
export const ECHO_LATE = 480;

export type EchoPhase = 'call' | 'answer' | null;

const blankTally = (): EchoTally => ({ echoed: 0, missed: 0, notes: 0, of: 0, wrong: 0, streak: 0, best: 0 });

export class EchoGame {
  active = false;
  tally = blankTally();
  /** Notes heard in the current gap. */
  heard: (HeardNote & { midi: number })[] = [];
  private rounds: EchoRound[] = [];
  private idx = 0;
  private lastTick = -Infinity;
  private phaseWas: EchoPhase = null;
  private framePitch: number | null = null;
  private frames = 0;

  constructor(
    private opts: {
      /** A round was scored. */
      onResult?: (r: EchoResult, tally: EchoTally) => void;
      /** Anything to redraw: the phase changed, or a note was heard. */
      onChange?: () => void;
    } = {},
  ) {}

  start(rounds: EchoRound[], tick = 0) {
    this.active = true;
    this.tally = blankTally();
    this.rounds = rounds;
    this.resync(tick);
  }

  stop() {
    this.active = false;
    this.heard = [];
  }

  /** The round being called or answered now (or next). */
  get current(): EchoRound | null {
    return this.active ? (this.rounds[this.idx] ?? null) : null;
  }

  /** The first round still to come at or after `tick` (a loop's start). */
  roundFrom(tick: number): EchoRound | null {
    return this.rounds.find((r) => r.end + ECHO_LATE >= tick) ?? null;
  }

  /** Listening to the call, or your turn to answer. */
  get phase(): EchoPhase {
    const r = this.current;
    if (!r) return null;
    return this.lastTick >= r.start - ECHO_EARLY ? 'answer' : this.lastTick >= r.callStart ? 'call' : null;
  }

  /** How the answer so far compares with the call. */
  progress(): EchoScore | null {
    const r = this.current;
    return r && this.phase === 'answer' ? scoreEcho(r.notes, this.heard, { leadIn: r.leadIn }) : null;
  }

  private resync(tick: number) {
    this.lastTick = tick;
    this.idx = this.rounds.findIndex((r) => r.end + ECHO_LATE >= tick);
    if (this.idx < 0) this.idx = this.rounds.length;
    this.heard = [];
    this.changed(true);
  }

  private changed(force = false) {
    const phase = this.phase;
    if (force || phase !== this.phaseWas) {
      this.phaseWas = phase;
      this.opts.onChange?.();
    }
  }

  /**
   * The playback position moved. A gap that has closed is scored. A jump (seek, loop wrap) skips
   * ahead without scoring, except that jumping back from the last beat of a gap scores it: the
   * song's last gap ends where the loop starts again (the player reports that wrap as a seek).
   */
  onPosition(tick: number, isSeek = false) {
    if (!this.active) return;
    const prev = this.lastTick;
    if (isSeek || tick < prev - 240 || tick > prev + 1920) {
      const r = this.current;
      if (r && tick < prev - 240 && prev >= r.end - 960 && prev <= r.end + ECHO_LATE) this.score(r);
      return this.resync(tick);
    }
    this.lastTick = tick;
    for (let r = this.current; r && tick > r.end + ECHO_LATE; r = this.current) this.score(r);
    this.changed();
  }

  private score(r: EchoRound) {
    const score = scoreEcho(r.notes, this.heard, { leadIn: r.leadIn });
    const heard = this.heard.map((h) => h.pc).filter((pc, i, all) => pc !== all[i - 1]);
    const tl = this.tally;
    tl.notes += score.matched;
    tl.of += score.expected;
    tl.wrong += score.wrong;
    if (score.ok) {
      tl.echoed++;
      tl.streak++;
      tl.best = Math.max(tl.best, tl.streak);
    } else {
      tl.missed++;
      tl.streak = 0;
    }
    this.idx++;
    this.heard = [];
    this.opts.onResult?.({ round: r, score, heard }, { ...tl });
    this.changed(true);
  }

  /** A note was played (MIDI pitch, already corrected for any transposition). Only heard during a gap. */
  hear(midi: number) {
    const r = this.current;
    if (!this.active || !r || this.phase !== 'answer') return;
    this.heard.push({ pc: mod12(midi), midi, late: this.lastTick > r.end });
    this.opts.onChange?.();
  }

  /** A microphone reading: a clear note counts once, when it has held for a moment. */
  onPitch(r: PitchReading, shift = 0) {
    if (!this.active) return;
    const clear = r.clarity > CLEAR && !Number.isNaN(r.midi);
    const midi = clear ? Math.round(r.midi - shift) : null;
    this.frames = midi !== null && midi === this.framePitch ? this.frames + 1 : midi === null ? 0 : 1;
    this.framePitch = midi;
    if (midi !== null && this.frames === STABLE_FRAMES) this.hear(midi);
  }

  /** A MIDI note: exact, so it counts at once. */
  onMidiNote(midi: number, shift = 0) {
    this.hear(midi - shift);
  }
}

/** Share of the notes asked for that were echoed in order, 0…1. */
export const echoAccuracy = (t: Pick<EchoTally, 'notes' | 'of' | 'wrong'>) => (t.of + t.wrong ? t.notes / (t.of + t.wrong) : 0);
