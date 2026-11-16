// Review your solo (roadmap #14): record an improvisation over a backing track (or any song) and
// see what you played. Only the notes are kept, not the audio: each one is stamped with the
// playback tick of its attack, so it can be lined up with the chord under it and the beat it fell
// on. Then: where on the neck you played (estimated from pitch, since a mic can't tell strings
// apart), how much was in the scale, how often a strong beat landed on a chord tone, the scale's
// notes you never touched, and a sentence or two in plain words.
//
// Pure: feed `SoloRecorder` mic readings or MIDI notes with the playback tick, then `reviewSolo`
// the notes with the song's chords, bars, scale and tuning.
import { type ChordSpan, type ChordTones, chordAt } from './chordTones';
import type { PitchReading } from './pitch';
import { SCALES, type ScaleChoice, type ScaleShape, type ShapeSystem, scaleDegrees, scaleName, scaleShapes, shapePhrase, shapeSystems, spell } from './scales';
import { CLEAR, STABLE_FRAMES } from './targetGame';

const mod12 = (n: number) => ((n % 12) + 12) % 12;

/** A note you played. */
export interface SoloNote {
  /** As heard (the instrument's own pitch, before any transposition is taken off). */
  midi: number;
  /** Playback tick of the attack. */
  tick: number;
  /** Where it was played, when a MIDI guitar says (0 = highest string). */
  string?: number;
  fret?: number;
}

// ---------------------------------------------------------------------------------------------
// Recording: mic readings or MIDI notes → notes with ticks

/** Lowest and highest pitch taken as a played note (a 7-string's low B is 35; a 24th fret on the high E is 88). */
const LOWEST = 35;
const HIGHEST = 90;
/** Frames (25 ms each) a note must have sounded before a fresh attack on the same pitch counts as a new note. */
const REPICK_FRAMES = 4;

export class SoloRecorder {
  readonly notes: (SoloNote & { channel?: number })[] = [];
  /** The pitch being held now (already recorded), or null after silence. */
  private held: number | null = null;
  private runPitch: number | null = null;
  private runFrames = 0;
  private runTick = 0;
  private silent = 0;
  /** Frames since the held note was recorded. */
  private heldFrames = 0;

  /**
   * A microphone reading at playback tick `tick`. A note counts once it's held for a couple of
   * frames, stamped with the tick it started at; it counts again after silence or a fresh attack.
   * A jump of exactly an octave on a held note is the pitch tracker slipping, not a new note.
   */
  onPitch(r: PitchReading, tick: number) {
    const clear = r.clarity > CLEAR && !Number.isNaN(r.midi);
    const p = clear ? Math.round(r.midi) : null;
    if (p === null || p < LOWEST || p > HIGHEST) {
      this.runPitch = null;
      this.runFrames = 0;
      if (++this.silent >= 2) this.held = null;
      return;
    }
    this.silent = 0;
    // Picked again: a new note from this frame. The level keeps rising for a frame or two after
    // an attack, so an onset right after the note started is the same attack.
    if (r.onset && p === this.held && this.heldFrames >= REPICK_FRAMES) {
      this.held = null;
      this.runPitch = null;
    }
    this.heldFrames++;
    if (p === this.runPitch) this.runFrames++;
    else {
      this.runPitch = p;
      this.runFrames = 1;
      this.runTick = tick;
    }
    if (this.runFrames < STABLE_FRAMES || p === this.held) return;
    if (this.held !== null && Math.abs(p - this.held) === 12 && !r.onset) return;
    this.held = p;
    this.heldFrames = 0;
    this.notes.push({ midi: p, tick: this.runTick });
  }

  /** A MIDI note (exact). A guitar synth often sends each string on its own channel (0 = the highest string). */
  onMidiNote(midi: number, tick: number, channel?: number) {
    this.notes.push({ midi, tick, channel });
  }

  /**
   * The notes played, in order. If a MIDI guitar sent them on two or more of the first channels
   * (one per string), each note keeps its string and fret; otherwise positions are left to
   * `estimatePositions`.
   */
  take(tuning: number[]): SoloNote[] {
    const channels = new Set(this.notes.map((n) => n.channel).filter((c): c is number => c !== undefined && c < tuning.length));
    const perString = channels.size >= 2 && this.notes.every((n) => n.channel !== undefined && n.channel < tuning.length);
    return [...this.notes]
      .sort((a, b) => a.tick - b.tick)
      .map(({ midi, tick, channel }) => {
        const fret = perString ? midi - tuning[channel!] : -1;
        return fret >= 0 && fret <= 24 ? { midi, tick, string: channel!, fret } : { midi, tick };
      });
  }
}

// ---------------------------------------------------------------------------------------------
// Strong beats

/** One bar in playback order, with its time signature. */
export interface BarGrid {
  start: number;
  end: number;
  num: number;
  den: number;
}

/** A note this many ticks before a strong beat already counts as on it (960 = a quarter note)… */
export const STRONG_EARLY = 240;
/** …and this many after (the mic hears an attack a little late). */
export const STRONG_LATE = 360;

/**
 * The strong beats, in ticks: beat 1 of every bar, and the middle beat of bars with four or more
 * beats (beat 3 in 4/4, beat 4 of 12/8's dotted quarters). Compound meters (6/8, 9/8, 12/8) count
 * in dotted quarters.
 */
export function strongBeats(bars: BarGrid[]): number[] {
  const out: number[] = [];
  for (const b of bars) {
    const compound = b.den === 8 && b.num % 3 === 0 && b.num > 3;
    const beats = compound ? b.num / 3 : b.num;
    const len = (3840 / b.den) * (compound ? 3 : 1);
    out.push(b.start);
    if (beats >= 4 && beats % 2 === 0) out.push(b.start + (beats / 2) * len);
  }
  return out.sort((a, b) => a - b);
}

/** The strong beat a note at `tick` falls on (within `STRONG_EARLY` before to `STRONG_LATE` after), or null. */
export function strongBeatAt(strong: number[], tick: number): number | null {
  // Last strong beat at or before tick + early.
  let lo = 0;
  let hi = strong.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (strong[mid] <= tick + STRONG_EARLY) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  for (const i of [at, at - 1]) {
    const s = strong[i];
    if (s !== undefined && tick >= s - STRONG_EARLY && tick <= s + STRONG_LATE) return s;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Where on the neck

export interface Spot {
  /** 0 = highest string. */
  string: number;
  fret: number;
}

const MAX_FRET = 22;
/** Frets the hand covers without moving. */
const REACH = 3;

const spotKey = (s: Spot) => `${s.string}:${s.fret}`;

/** A shape's spots, with the same shape an octave up or down (12 frets away) counted too. */
function shapeSpots(shape: ScaleShape): Set<string> {
  const out = new Set<string>();
  for (const n of shape.notes)
    for (const d of [-12, 0, 12]) if (n.fret + d >= 0 && n.fret + d <= 24) out.add(`${n.string}:${n.fret + d}`);
  return out;
}

/**
 * The most plausible string and fret for each note, from its pitch and its neighbours: the path
 * along the neck with the least hand movement (a Viterbi search, like the re-fingering in
 * retab.ts), with a slight pull towards the scale's usual shapes (`shapes`) and a stronger one to
 * the shape on show (`prefer`). Notes that came with a string (MIDI guitar) stay there. A note
 * no string can play gets null.
 * @param tuning open-string MIDI notes, highest string first
 */
export function estimatePositions(
  notes: Pick<SoloNote, 'midi' | 'tick' | 'string' | 'fret'>[],
  tuning: number[],
  opts: { shapes?: ScaleShape[]; prefer?: ScaleShape | null } = {},
): (Spot | null)[] {
  const inShape = new Set((opts.shapes ?? []).flatMap((s) => [...shapeSpots(s)]));
  const preferred = opts.prefer ? shapeSpots(opts.prefer) : new Set<string>();
  const options = notes.map((n): Spot[] => {
    if (n.string !== undefined && n.fret !== undefined) return [{ string: n.string, fret: n.fret }];
    return tuning.map((open, string) => ({ string, fret: n.midi - open })).filter((s) => s.fret >= 0 && s.fret <= MAX_FRET);
  });
  // The first shape (box 1, the E shape) is the one most players reach for first.
  const first = opts.shapes?.[0] ? shapeSpots(opts.shapes[0]) : new Set<string>();
  const unary = (s: Spot) => {
    const k = spotKey(s);
    let c = s.fret * 0.005 + (s.fret === 0 ? 0.15 : 0);
    if (inShape.has(k)) c -= 0.4;
    if (first.has(k)) c -= 0.15;
    if (preferred.has(k)) c -= 0.6;
    return c;
  };
  // The hand covers four frets (index at `hand`); it moves only as far as a note needs. Open
  // strings don't move it. Each state is a spot for this note plus where the hand is.
  interface State {
    spot: Spot;
    hand: number;
    cost: number;
    prev: State | null;
    index: number;
  }
  const handFor = (hand: number, fret: number) => (fret === 0 ? hand : Math.min(fret, Math.max(hand, fret - REACH)));
  const out: (Spot | null)[] = notes.map(() => null);
  let states: State[] = [];
  let lastTick = -Infinity;
  notes.forEach((n, i) => {
    const opt = options[i];
    if (!opt.length) return;
    // After a long rest (two bars or more) the hand is free to go anywhere.
    const free = n.tick - lastTick >= 3840;
    lastTick = n.tick;
    const best = new Map<string, State>();
    const keep = (st: State) => {
      const k = `${spotKey(st.spot)}@${st.hand}`;
      const seen = best.get(k);
      if (!seen || st.cost < seen.cost) best.set(k, st);
    };
    for (const spot of opt) {
      const here = unary(spot);
      if (!states.length) {
        // The first note could be under any finger.
        const hands = spot.fret ? Array.from({ length: REACH + 1 }, (_, d) => spot.fret - d).filter((h) => h >= 1) : [-1];
        for (const hand of hands) keep({ spot, hand, cost: here, prev: null, index: i });
        continue;
      }
      for (const p of states) {
        const hand = p.hand < 0 ? (spot.fret ? spot.fret : -1) : handFor(p.hand, spot.fret);
        const shift = p.hand < 0 || hand < 0 ? 0 : Math.abs(hand - p.hand);
        let move = Math.abs(spot.string - p.spot.string) * 0.05 + (shift ? 0.5 + shift * 0.4 : 0);
        if (free) move *= 0.3;
        keep({ spot, hand, cost: p.cost + here + move, prev: p, index: i });
      }
    }
    states = [...best.values()].sort((a, b) => a.cost - b.cost).slice(0, 64);
  });
  for (let s: State | null = states[0] ?? null; s; s = s.prev) out[s.index] = s.spot;
  return out;
}

// ---------------------------------------------------------------------------------------------
// The review

export interface SoloContext {
  /** The song's chords in playback order (chordTimeline). */
  spans: ChordSpan[];
  /** Its bars in playback order, with time signatures. */
  bars: BarGrid[];
  /** The scale to judge against, or null for none. */
  scale: ScaleChoice | null;
  /** Which shapes to name ("box 1", "the E shape"): the scale's own system unless given. */
  system?: ShapeSystem;
  /** The shape picked on the fretboard, if any: ambiguous notes lean towards it. */
  prefer?: number;
  /** Open strings, highest first. */
  tuning: number[];
  /** Semitones the playback is transposed by: a heard note minus this is the song's note. */
  shift?: number;
  /** A pitch class spelled for the key (defaults to the scale's spelling). */
  name?: (pc: number) => string;
}

/** A note lined up with the music. */
export interface AlignedNote extends SoloNote {
  /** Pitch class in the song's terms (transposition taken off). */
  pc: number;
  /** The strong beat it fell on, or null. */
  strong: number | null;
  /** The chord under it: on a strong beat, the chord at that beat (a note played a touch early belongs to the chord it anticipates). */
  chord: ChordTones | null;
  /** Its role in that chord (R, 3, ♭7…), or null if it isn't a chord tone. */
  role: string | null;
  inScale: boolean;
  /** Estimated (or, from a MIDI guitar, exact) string and fret. */
  spot: Spot | null;
}

/** Line each note up with the chord, the beat and the scale, and place it on the neck. */
export function alignNotes(notes: SoloNote[], ctx: SoloContext): AlignedNote[] {
  const shift = ctx.shift ?? 0;
  const strong = strongBeats(ctx.bars);
  const degrees = ctx.scale ? scaleDegrees(ctx.scale) : null;
  const shapes = shapesFor(ctx);
  const spots = estimatePositions(notes, ctx.tuning, { shapes, prefer: ctx.prefer !== undefined ? (shapes[ctx.prefer] ?? null) : null });
  return notes.map((n, i) => {
    const pc = mod12(n.midi - shift);
    const beat = strongBeatAt(strong, n.tick);
    const chord = chordAt(ctx.spans, beat ?? n.tick, { lookahead: 0 }).current?.chord ?? null;
    return { ...n, pc, strong: beat, chord, role: chord?.tones.get(pc) ?? null, inScale: !!degrees?.has(pc), spot: spots[i] };
  });
}

function shapesFor(ctx: SoloContext): ScaleShape[] {
  if (!ctx.scale) return [];
  const systems = shapeSystems(ctx.scale.type);
  const system = ctx.system && systems.includes(ctx.system) ? ctx.system : systems[0];
  // Shapes are found on the heard pitch, so a transposed song keeps its shapes where you play them.
  const heard = { root: mod12(ctx.scale.root + (ctx.shift ?? 0)), type: ctx.scale.type };
  return scaleShapes(heard, ctx.tuning, system);
}

export interface HeatSpot extends Spot {
  count: number;
}

export interface SoloStats {
  notes: number;
  /** Notes in the scale (0 with no scale). */
  inScale: number;
  /** Notes on a strong beat with a chord under them, and how many of those were chord tones, roots and 3rds. */
  strong: number;
  strongTones: number;
  strongRoots: number;
  strongThirds: number;
  /** Strong-beat notes whose chord has a 3rd (power and sus chords don't). */
  thirdsPossible: number;
  /** Notes outside the scale by pitch class, most played first. */
  outside: { pc: number; count: number }[];
  /** The scale's notes never played, in scale order, with their degree (R, ♭3, 5…). */
  unused: { pc: number; degree: string }[];
  /** How often each spot on the neck was played. */
  heat: HeatSpot[];
  /** The shape most of the notes fell in, and the share of notes in it. */
  shape: { name: string; phrase: string; index: number; share: number } | null;
  /** How many of the scale's shapes you used at all (a shape with at least a fifth of the notes). */
  shapesUsed: number;
  /** Lowest and highest fret played (fretted notes), or null. */
  frets: [number, number] | null;
  /** Strings played (0 = highest), most first. */
  strings: number[];
  /** Positions came from a MIDI guitar rather than being estimated. */
  exact: boolean;
}

/** Share as a whole percentage (0 when there's nothing to share). */
export const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

export function soloStats(aligned: AlignedNote[], ctx: SoloContext): SoloStats {
  const onStrong = aligned.filter((n) => n.strong !== null && n.chord);
  const outside = new Map<number, number>();
  if (ctx.scale) for (const n of aligned) if (!n.inScale) outside.set(n.pc, (outside.get(n.pc) ?? 0) + 1);
  const played = new Set(aligned.map((n) => n.pc));
  const unused = ctx.scale ? [...scaleDegrees(ctx.scale)].filter(([pc]) => !played.has(pc)).map(([pc, degree]) => ({ pc, degree })) : [];

  const heat = new Map<string, HeatSpot>();
  for (const n of aligned) {
    if (!n.spot) continue;
    const k = spotKey(n.spot);
    const h = heat.get(k) ?? { ...n.spot, count: 0 };
    h.count++;
    heat.set(k, h);
  }
  const spots = aligned.map((n) => n.spot).filter((s): s is Spot => !!s);
  const shapes = shapesFor(ctx);
  let shape: SoloStats['shape'] = null;
  let shapesUsed = 0;
  if (spots.length && shapes.length) {
    const counts = shapes.map((s) => {
      const set = shapeSpots(s);
      return spots.filter((p) => set.has(spotKey(p))).length;
    });
    // Ties go to the shape on show, then the lowest numbered.
    let best = 0;
    counts.forEach((c, i) => {
      if (c > counts[best] || (c === counts[best] && i === ctx.prefer)) best = i;
    });
    if (counts[best]) shape = { name: shapes[best].name, phrase: shapePhrase(shapes[best]), index: best, share: counts[best] / spots.length };
    shapesUsed = counts.filter((c) => c / spots.length >= 0.2).length;
  }
  const fretted = spots.filter((s) => s.fret > 0).map((s) => s.fret);
  const byString = new Map<number, number>();
  for (const s of spots) byString.set(s.string, (byString.get(s.string) ?? 0) + 1);

  return {
    notes: aligned.length,
    inScale: aligned.filter((n) => n.inScale).length,
    strong: onStrong.length,
    strongTones: onStrong.filter((n) => n.role).length,
    strongRoots: onStrong.filter((n) => n.role === 'R').length,
    strongThirds: onStrong.filter((n) => n.chord!.third !== null && n.pc === n.chord!.third).length,
    thirdsPossible: onStrong.filter((n) => n.chord!.third !== null).length,
    outside: [...outside].map(([pc, count]) => ({ pc, count })).sort((a, b) => b.count - a.count),
    unused,
    heat: [...heat.values()].sort((a, b) => a.string - b.string || a.fret - b.fret),
    shape,
    shapesUsed,
    frets: fretted.length ? [Math.min(...fretted), Math.max(...fretted)] : null,
    strings: [...byString].sort((a, b) => b[1] - a[1]).map(([s]) => s),
    exact: aligned.length > 0 && aligned.every((n) => n.string !== undefined),
  };
}

/** Fewer notes than this and the review says so instead of drawing conclusions. */
export const FEW_NOTES = 6;
/** Strong-beat notes needed before saying anything about them. */
const STRONG_MIN = 4;

const list = (items: string[]) => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`);

/**
 * One or two things worth knowing about the take, in plain words, most useful first: too few
 * notes to judge; lots outside the scale; how much stayed in one shape; landing (or not) on chord
 * tones and 3rds on strong beats; the scale's notes you never played.
 */
export function observations(s: SoloStats, ctx: SoloContext, max = 2): string[] {
  const name = nameFor(ctx);
  const out: string[] = [];
  if (s.notes < FEW_NOTES) return [`Only ${s.notes} note${s.notes === 1 ? '' : 's'} heard: play a little longer for a fuller picture.`];
  const scaleWords = ctx.scale ? scaleName(ctx.scale) : '';
  const inShare = s.inScale / s.notes;
  if (ctx.scale && inShare < 0.75 && s.outside.length) {
    out.push(`${pct(s.notes - s.inScale, s.notes)}% of your notes were outside ${scaleWords}, most often ${name(s.outside[0].pc)}.`);
  }
  if (s.shape && s.shape.share >= 0.6) {
    const next = s.shape.share >= 0.85 ? nextShape(ctx, s.shape.index) : null;
    out.push(`${Math.round(s.shape.share * 100)}% of your notes were in ${s.shape.phrase}.${next ? ` Try ${next} next time.` : ''}`);
  } else if (s.shape && s.shapesUsed >= 2 && s.frets) {
    out.push(`You moved around the neck: ${s.shapesUsed} shapes, frets ${s.frets[0]}–${s.frets[1]}.`);
  }
  if (s.strong >= STRONG_MIN) {
    const tones = s.strongTones / s.strong;
    if (s.thirdsPossible >= STRONG_MIN && s.strongThirds / s.thirdsPossible < 0.15) out.push('You rarely landed on the 3rd: aim for it on beat 1 of each chord.');
    else if (tones >= 0.75) out.push(`${pct(s.strongTones, s.strong)}% of your strong beats landed on chord tones: your lines follow the changes.`);
    else if (tones < 0.4) out.push(`Only ${pct(s.strongTones, s.strong)}% of your strong beats landed on chord tones: aim for the root, 3rd or 5th on beats 1 and 3.`);
  }
  if (s.unused.length && s.unused.length < (ctx.scale ? SCALES[ctx.scale.type].intervals.length : 0)) {
    out.push(`You never played ${list(s.unused.map((u) => `the ${u.degree === 'R' ? 'root' : u.degree} (${name(u.pc)})`))}.`);
  }
  return out.slice(0, max);
}

function nextShape(ctx: SoloContext, index: number) {
  const shapes = shapesFor(ctx);
  if (shapes.length < 2) return null;
  return shapePhrase(shapes[(index + 1) % shapes.length]);
}

function nameFor(ctx: SoloContext) {
  if (ctx.name) return ctx.name;
  const sc = ctx.scale;
  return (pc: number) => (sc ? spell(pc, sc.root, SCALES[sc.type].family) : spell(pc, 0, 'major'));
}

export interface SoloReview {
  notes: AlignedNote[];
  stats: SoloStats;
  observations: string[];
}

export function reviewSolo(notes: SoloNote[], ctx: SoloContext): SoloReview {
  const aligned = alignNotes(notes, ctx);
  const stats = soloStats(aligned, ctx);
  return { notes: aligned, stats, observations: observations(stats, ctx) };
}

/** What's kept of a review (in the practice log): the numbers, the words and the heatmap, not the notes. */
export interface SoloSummary {
  /** When it was recorded (ms since 1970). */
  at: number;
  /** The scale it was judged against ("A minor pentatonic"), or ''. */
  scale: string;
  notes: number;
  inScale: number;
  strong: number;
  strongTones: number;
  /** The scale notes never played, spelled with their degree ("♭7 (G)"). */
  unused: string[];
  shape: string;
  observations: string[];
  heat: HeatSpot[];
  exact: boolean;
}

export function summarize(review: SoloReview, ctx: SoloContext, at = Date.now()): SoloSummary {
  const s = review.stats;
  const name = nameFor(ctx);
  return {
    at,
    scale: ctx.scale ? scaleName(ctx.scale) : '',
    notes: s.notes,
    inScale: s.inScale,
    strong: s.strong,
    strongTones: s.strongTones,
    unused: s.unused.map((u) => `${u.degree} (${name(u.pc)})`),
    shape: s.shape ? `${s.shape.name} ${Math.round(s.shape.share * 100)}%` : '',
    observations: review.observations,
    heat: s.heat,
    exact: s.exact,
  };
}
