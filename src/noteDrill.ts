// Find the note (roadmap #7): the app asks for "every G", "every ♭3 in box 2" or "the 5th of A",
// and you play them. Each pitch you find is marked on the neck; a wrong note counts against you.
// Pure: questions come from a description of the neck, and notes come in as mic readings, MIDI
// notes or clicks. Single notes are judged the way the target-note game (#10) judges them.
import type { PitchReading } from './pitch';
import { CLEAR, STABLE_FRAMES } from './targetGame';

export type DrillKind = 'note' | 'degree' | 'interval';

export interface DrillSpot {
  /** 0 = highest string. */
  string: number;
  /** Counted from the nut. */
  fret: number;
  midi: number;
}

/** What the questions are about: the neck, the frets in play and the scale on show. */
export interface DrillNeck {
  /** Open-string MIDI notes, highest string first. */
  tuning: number[];
  /** The frets in play (counted from the nut): a shape's window, or the whole neck up to fret 12. */
  frets: [number, number];
  /** A pitch class spelled for the key. */
  name: (pc: number) => string;
  /** The scale on the neck, if any: questions can ask for its degrees (R, ♭3, 5…). */
  scale: { root: number; degrees: Map<number, string> } | null;
  /** Where the frets in play are, for the question: "box 2", "the E shape", or '' for the whole neck. */
  where: string;
}

export interface Question {
  kind: DrillKind;
  /** "every G in box 2", "every ♭3", "the 5th of A". */
  text: string;
  /** The pitch class asked for. */
  pc: number;
  /** Pitches it can be played at in the frets in play, lowest first. */
  targets: number[];
  /** Find every one of them (every G), or any one (the 5th of A, in any octave). */
  need: 'all' | 'one';
  /** Every spot in play where it falls. */
  spots: DrillSpot[];
}

/** Intervals asked about as "the 5th of A": semitones above the root. */
export const INTERVALS: [string, number][] = [
  ['2nd', 2],
  ['♭3', 3],
  ['3rd', 4],
  ['4th', 5],
  ['5th', 7],
  ['6th', 9],
  ['♭7', 10],
  ['7th', 11],
];

const mod12 = (n: number) => ((n % 12) + 12) % 12;

/** A degree as it's said: R → "root", 4 → "4th", 3 → "3rd"; altered ones as written (♭3, ♭7). */
export const degreeWord = (d: string) => (d === 'R' ? 'root' : /^\d$/.test(d) ? `${d}${d === '2' ? 'nd' : d === '3' ? 'rd' : 'th'}` : d);

/** Every spot in play for a pitch class. */
export function spotsOf(neck: DrillNeck, pc: number): DrillSpot[] {
  const out: DrillSpot[] = [];
  neck.tuning.forEach((open, string) => {
    for (let fret = neck.frets[0]; fret <= neck.frets[1]; fret++) if (mod12(open + fret) === pc) out.push({ string, fret, midi: open + fret });
  });
  return out;
}

/** A question about one pitch class. */
export function question(neck: DrillNeck, kind: DrillKind, pc: number, root = 0): Question {
  const spots = spotsOf(neck, pc);
  const targets = [...new Set(spots.map((s) => s.midi))].sort((a, b) => a - b);
  const where = neck.where ? ` in ${neck.where}` : '';
  let text: string;
  if (kind === 'interval') {
    const iv = INTERVALS.find(([, semis]) => mod12(root + semis) === pc)?.[0] ?? '?';
    text = `the ${iv} of ${neck.name(root)}`;
  } else if (kind === 'degree') {
    text = `every ${degreeWord(neck.scale?.degrees.get(pc) ?? '')}${where}`;
  } else text = `every ${neck.name(pc)}${where}`;
  return { kind, text, pc, targets, need: kind === 'interval' ? 'one' : 'all', spots };
}

/**
 * A random question: a note, a degree of the scale on show, or an interval above a root. With a
 * scale on show, notes come from it. Never the same question twice in a row.
 * @param rng returns 0 ≤ x < 1 (Math.random)
 */
export function makeQuestion(neck: DrillNeck, rng: () => number = Math.random, previous: Question | null = null): Question {
  const pick = <T,>(list: T[]) => list[Math.floor(rng() * list.length) % list.length];
  const scalePcs = neck.scale ? [...neck.scale.degrees.keys()] : null;
  for (let tries = 0; ; tries++) {
    const r = rng();
    const kind: DrillKind = scalePcs ? (r < 0.4 ? 'note' : r < 0.8 ? 'degree' : 'interval') : r < 0.6 ? 'note' : 'interval';
    let q: Question;
    if (kind === 'interval') {
      const root = pick(scalePcs ?? [...Array(12).keys()]);
      q = question(neck, kind, mod12(root + pick(INTERVALS)[1]), root);
    } else q = question(neck, kind, pick(scalePcs ?? [...Array(12).keys()]));
    if ((q.targets.length && q.text !== previous?.text) || tries > 20) return q;
  }
}

export interface DrillTally {
  /** Questions asked, answered in full, and skipped. */
  asked: number;
  solved: number;
  skipped: number;
  /** Right notes found, and wrong notes played. */
  found: number;
  wrong: number;
}

/** What a note did: found a new one, finished the question, was found already, was wrong, or didn't count (no question, or the right note outside the frets in play). */
export type HearResult = 'found' | 'solved' | 'again' | 'wrong' | 'ignored';

export class NoteDrill {
  active = false;
  question: Question | null = null;
  /** Pitches found for this question. */
  found = new Set<number>();
  /** Wrong notes played on this question, and the last one. */
  wrongHere = 0;
  lastWrong: number | null = null;
  tally: DrillTally = { asked: 0, solved: 0, skipped: 0, found: 0, wrong: 0 };
  private framePitch: number | null = null;
  private frames = 0;

  constructor(
    /** The next question (null if none can be asked). */
    private ask: (previous: Question | null) => Question | null,
    private opts: {
      /** Anything changed: a new question, a note found or wrong. */
      onChange?: () => void;
      /** A question is over: answered in full, or skipped. */
      onDone?: (q: Question, solved: boolean, found: number, wrong: number) => void;
    } = {},
  ) {}

  start() {
    this.active = true;
    this.tally = { asked: 0, solved: 0, skipped: 0, found: 0, wrong: 0 };
    this.question = null;
    this.next();
  }

  stop() {
    this.active = false;
    this.question = null;
    this.found.clear();
  }

  /** Every pitch it needs has been found. */
  get solved() {
    const q = this.question;
    return !!q && (q.need === 'one' ? this.found.size > 0 : q.targets.every((m) => this.found.has(m)));
  }

  /** Ask the next question. */
  next() {
    if (!this.active) return;
    this.question = this.ask(this.question);
    this.found.clear();
    this.wrongHere = 0;
    this.lastWrong = null;
    if (this.question) this.tally.asked++;
    this.opts.onChange?.();
  }

  /** Give up on this question (it counts as skipped); returns it so its answers can be shown. */
  skip(): Question | null {
    const q = this.question;
    if (!this.active || !q || this.solved) return null;
    this.tally.skipped++;
    this.opts.onDone?.(q, false, this.found.size, this.wrongHere);
    return q;
  }

  /** A note was played (MIDI pitch). */
  hear(midi: number): HearResult {
    const q = this.question;
    if (!this.active || !q || this.solved) return 'ignored';
    if (mod12(midi) !== q.pc) {
      this.wrongHere++;
      this.tally.wrong++;
      this.lastWrong = midi;
      this.opts.onChange?.();
      return 'wrong';
    }
    // The right note: every octave in play for "every G", any octave at all for "the 5th of A".
    if (q.need === 'all' && !q.targets.includes(midi)) return 'ignored';
    if (this.found.has(midi)) return 'again';
    this.found.add(midi);
    this.tally.found++;
    this.lastWrong = null;
    const done = this.solved;
    if (done) {
      this.tally.solved++;
      this.opts.onDone?.(q, true, this.found.size, this.wrongHere);
    }
    this.opts.onChange?.();
    return done ? 'solved' : 'found';
  }

  /** A microphone reading: a clear note counts once, when it has held for a moment. */
  onPitch(r: PitchReading): HearResult {
    const clear = r.clarity > CLEAR && !Number.isNaN(r.midi);
    const midi = clear ? Math.round(r.midi) : null;
    this.frames = midi !== null && midi === this.framePitch ? this.frames + 1 : midi === null ? 0 : 1;
    this.framePitch = midi;
    return midi !== null && this.frames === STABLE_FRAMES ? this.hear(midi) : 'ignored';
  }

  /** A MIDI note: exact, so it counts at once. */
  onMidiNote(midi: number): HearResult {
    return this.hear(midi);
  }
}
