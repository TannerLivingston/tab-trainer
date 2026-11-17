// One-minute changes (roadmap #4): strum back and forth between two chords for a minute, and count
// the clean switches. A switch counts when one chord is recognised after the other; holding (or
// re-strumming) the same chord never counts twice, and a chord that's neither of the two doesn't
// count at all. Pure: readings come in from the microphone (a pitch-class profile, checked whole
// with `matchChord`, as wait mode checks chords) or notes from a MIDI instrument.
import { matchChord } from './dsp';
import type { PitchReading } from './pitch';

/** How long a round lasts. */
export const MINUTE_MS = 60_000;
/** Mic readings in a row (25 ms apart) a chord must be heard in before it's recognised, like wait mode's chords. */
export const CHORD_FRAMES = 3;
/**
 * After the chord changes, ignore the other one for this long: while a switch is in the air the old
 * chord still rings, and a flicker back to it is not a change. Faster than anyone switches cleanly.
 */
export const SETTLE_MS = 300;
/** MIDI notes within this window are taken as one strum. */
const CHORD_WINDOW_MS = 250;

/** Which of the two chords: 0 = the first, 1 = the second. */
export type Which = 0 | 1;

const pcOf = (p: number) => ((p % 12) + 12) % 12;
const pcsOf = (pitches: number[]) => [...new Set(pitches.filter((p) => p >= 0).map(pcOf))];

/** Whether two chords sound the same (same pitch classes), so a switch between them can't be heard. */
export const samePitchClasses = (a: number[], b: number[]) => {
  const x = pcsOf(a).sort().join();
  return x === pcsOf(b).sort().join();
};

export class ChangeCounter {
  /** Clean switches so far. */
  count = 0;
  /** The chord last recognised, or null before either has been. */
  last: Which | null = null;
  /** What the latest mic reading sounded like: one of the chords, or null (neither, both, or silence). */
  hearing: Which | null = null;
  /** For each chord, how many of its pitch classes the latest mic reading had. */
  progress: { heard: number; of: number }[] = [];
  private chords: number[][];
  private optional: number[][];
  private frameChord: Which | null = null;
  private frames = 0;
  private changedAt = -Infinity;
  private midi: { pc: number; at: number }[] = [];

  /**
   * @param chords the two chords' sounding MIDI pitches (-1 = string not played)
   * @param onChange called when a chord is recognised, with whether it counted as a switch
   * @param optional each chord's pitch classes that needn't be heard (extensions: see `optionalTones`)
   */
  constructor(
    chords: [number[], number[]],
    private onChange?: (which: Which, counted: boolean, count: number) => void,
    optional: [number[], number[]] = [[], []],
  ) {
    this.chords = chords.map((c) => c.filter((p) => p >= 0));
    this.optional = optional;
  }

  /** A chord's pitch classes that must be heard (all but its optional extensions). */
  private required(i: number) {
    const pcs = pcsOf(this.chords[i]);
    const need = pcs.filter((pc) => !this.optional[i].includes(pc));
    return need.length ? need : pcs;
  }

  /** Back to nothing heard, nothing counted. */
  reset() {
    this.count = 0;
    this.last = null;
    this.hearing = null;
    this.progress = [];
    this.frameChord = null;
    this.frames = 0;
    this.changedAt = -Infinity;
    this.midi = [];
  }

  /**
   * One of the chords was recognised at `now` (ms). Returns whether it counted as a switch: it must
   * differ from the last chord recognised, and come long enough after the last change.
   */
  hear(which: Which, now: number): boolean {
    if (which === this.last || now - this.changedAt < SETTLE_MS) return false;
    const counted = this.last !== null;
    this.last = which;
    this.changedAt = now;
    if (counted) this.count++;
    this.onChange?.(which, counted, this.count);
    return counted;
  }

  /** A microphone reading: a chord is recognised once it's been heard, and only it, for a few readings. */
  onReading(r: PitchReading, now: number): boolean {
    const profile = r.profile?.();
    const matches = this.chords.map((c, i) => (profile ? matchChord(profile, c, this.optional[i]) : { ok: false, heard: 0, of: this.required(i).length }));
    this.progress = matches.map((m) => ({ heard: m.heard, of: m.of }));
    // Both at once means it can't tell (chords that share most notes): that's no answer.
    const ok = matches.map((m) => m.ok);
    const which: Which | null = ok[0] === ok[1] ? null : ok[0] ? 0 : 1;
    this.hearing = which;
    this.frames = which !== null && which === this.frameChord ? this.frames + 1 : which === null ? 0 : 1;
    this.frameChord = which;
    return which !== null && this.frames >= CHORD_FRAMES ? this.hear(which, now) : false;
  }

  /**
   * A note from a MIDI instrument. Exact pitches, so a chord is recognised when every one of its
   * pitch classes has been played in one strum (all but one, for chords of four or more), with
   * nothing from outside it.
   */
  onMidiNote(midi: number, now: number): boolean {
    this.midi = this.midi.filter((n) => now - n.at < CHORD_WINDOW_MS);
    this.midi.push({ pc: pcOf(midi), at: now });
    const played = new Set(this.midi.map((n) => n.pc));
    const fits = this.chords.map((c, i) => {
      const pcs = pcsOf(c);
      const need = this.required(i);
      const heard = need.filter((pc) => played.has(pc)).length;
      return heard >= need.length - (need.length >= 4 ? 1 : 0) && [...played].every((pc) => pcs.includes(pc));
    });
    if (fits[0] === fits[1]) return false;
    const which: Which = fits[0] ? 0 : 1;
    if (which === this.last) return false;
    this.midi = [];
    return this.hear(which, now);
  }
}

/** A round's result against the personal best before it. */
export function verdict(count: number, best: number | null): 'first' | 'best' | 'tie' | 'short' {
  if (best === null) return 'first';
  return count > best ? 'best' : count === best ? 'tie' : 'short';
}
