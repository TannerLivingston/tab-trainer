// Chord tones that follow the music (roadmap #9): the notes of a chord labelled by their role
// (R, ♭3, 5, ♭7…), where the chords change in a song, and which chord is sounding (and which comes
// next) at a given tick. Pure apart from reading the alphaTab score model, so the target-note game,
// solo review and the daily routine can reuse it.
import type * as alphaTab from '@coderline/alphatab';
import { CHORD_QUALITIES, nameChord } from './chords';
import { type ChordSymbol, parseChord } from './numerals';
import { pretty } from './tuning';

type Score = alphaTab.model.Score;
type Track = alphaTab.model.Track;
type MasterBar = alphaTab.model.MasterBar;

const mod12 = (n: number) => ((n % 12) + 12) % 12;

export interface ChordTones {
  /** The chord as written ("E7", "F♯m"). */
  name: string;
  root: number;
  /** Pitch class → role in the chord (R, ♭3, 3, 5, ♭7…). */
  tones: Map<number, string>;
  /** Pitch class of the 3rd (major or minor), or null for power chords and sus chords. */
  third: number | null;
  /** Pitch class of the 5th (perfect, ♭5 or ♯5), or null. */
  fifth: number | null;
}

/** Semitones above the root that a chord suffix ('', 'm7', 'maj7', 'dim', '7♯9'…) contains. */
export function chordIntervals(suffix: string): number[] {
  const exact = CHORD_QUALITIES.find(([, s]) => s === suffix);
  if (exact) return [...exact[0]];
  // Anything else (extensions and alterations written in a file): build it up from the triad.
  const s = suffix.replace(/\(.*?\)/g, (m) => m.slice(1, -1));
  const minor = /^m(?!aj)/.test(s) || s.startsWith('min');
  let ints = s.startsWith('dim')
    ? [0, 3, 6]
    : s.startsWith('aug') || s.startsWith('+')
      ? [0, 4, 8]
      : /sus4|sus(?!2)/.test(s)
        ? [0, 5, 7]
        : /sus2/.test(s)
          ? [0, 2, 7]
          : /^5/.test(s)
            ? [0, 7]
            : minor
              ? [0, 3, 7]
              : [0, 4, 7];
  if (/[♭b]5/.test(s)) ints = ints.map((i) => (i === 7 ? 6 : i));
  if (/[♯#+]5/.test(s)) ints = ints.map((i) => (i === 7 ? 8 : i));
  if (/maj|Δ/.test(s)) ints.push(11);
  else if (/7|9|11|13/.test(s) && !/add/.test(s)) ints.push(s.startsWith('dim7') ? 9 : 10);
  if (/6/.test(s) && !/13/.test(s)) ints.push(9);
  return [...new Set(ints)].sort((a, b) => a - b);
}

/** The role of an interval in a chord with this suffix. */
function roleOf(interval: number, suffix: string): string {
  switch (interval) {
    case 0:
      return 'R';
    case 1:
      return '♭9';
    case 2:
      return /sus2/.test(suffix) ? '2' : '9';
    case 3:
      return /[♯#]9/.test(suffix) ? '♯9' : '♭3';
    case 4:
      return '3';
    case 5:
      return /sus/.test(suffix) ? '4' : '11';
    case 6:
      return /[♯#]11/.test(suffix) ? '♯11' : '♭5';
    case 7:
      return '5';
    case 8:
      return /^(aug|\+)|[♯#+]5/.test(suffix) ? '♯5' : '♭6';
    case 9:
      return suffix.startsWith('dim7') ? '°7' : /13/.test(suffix) ? '13' : '6';
    case 10:
      return '♭7';
    default:
      return '7';
  }
}

/** A chord's notes by role. */
export function chordTones(chord: ChordSymbol, name = ''): ChordTones {
  const tones = new Map<number, string>();
  for (const i of chordIntervals(chord.suffix)) tones.set(mod12(chord.root + i), roleOf(i, chord.suffix));
  const find = (...roles: string[]) => {
    for (const [pc, r] of tones) if (roles.includes(r)) return pc;
    return null;
  };
  return { name, root: chord.root, tones, third: find('3', '♭3'), fifth: find('5', '♭5', '♯5') };
}

/**
 * Tones a mic or MIDI check can do without: a chord's extensions (9ths, 11ths, 13ths and their
 * alterations) and, once it has any, its perfect 5th, so a 13 chord passes on its shell (R, 3, ♭7).
 * Empty for chords without extensions, which are checked as before.
 */
export function optionalTones(chord: ChordSymbol): number[] {
  const roles = [...chordTones(chord).tones];
  const ext = roles.filter(([, r]) => /9|11|13/.test(r)).map(([pc]) => pc);
  if (!ext.length) return [];
  return [...ext, ...roles.filter(([, r]) => r === '5').map(([pc]) => pc)];
}

/** Optional tones for a chord name ('' or unreadable → none). */
export const optionalTonesFor = (name: string) => {
  const c = name ? parseChord(name) : null;
  return c ? optionalTones(c) : [];
};

/** Chord tones for a written chord name ("Am7", "B♭/D"), or null if it isn't one. */
export function chordTonesFor(name: string): ChordTones | null {
  const c = parseChord(name);
  return c ? chordTones(c, pretty(name.trim())) : null;
}

// ---------------------------------------------------------------------------
// Where the chords change
// ---------------------------------------------------------------------------

export interface ChordSpan {
  /** Playback tick where the chord starts (beat 1 of the chord) and where it stops. */
  tick: number;
  end: number;
  /** Master bar index the chord starts in. */
  bar: number;
  chord: ChordTones;
}

/** One master bar in playback order (repeats expanded): alphaTab's `tickCache.masterBars`. */
export interface BarTiming {
  start: number;
  end: number;
  masterBar: MasterBar;
}

/** Bars in score order, for when there's no tick cache (tests, or before the MIDI is built). */
export const scoreTimings = (score: Score): BarTiming[] =>
  score.masterBars.map((mb) => ({ start: mb.start, end: mb.start + mb.calculateDuration(), masterBar: mb }));

interface ChordEvent {
  tick: number;
  barEnd: number;
  bar: number;
  name: string;
}

/** Chord symbols written above a track's beats (from the file's chord diagrams or names). */
function symbolEvents(track: Track, bars: BarTiming[]): ChordEvent[] {
  const staff = track.staves[0];
  const out: ChordEvent[] = [];
  if (!staff) return out;
  for (const t of bars) {
    const bar = staff.bars[t.masterBar.index];
    if (!bar) continue;
    for (const voice of bar.voices)
      for (const beat of voice.beats) {
        const name = beat.chord?.name?.trim();
        if (name && parseChord(name)) out.push({ tick: t.start + beat.playbackStart, barEnd: t.end, bar: t.masterBar.index, name: pretty(name) });
      }
  }
  return out;
}

/** Chords read from the tab itself: beats with three or more fretted notes, named. */
function shapeEvents(track: Track, bars: BarTiming[]): ChordEvent[] {
  const staff = track.staves[0];
  const out: ChordEvent[] = [];
  if (!staff || !staff.isStringed || staff.isPercussion) return out;
  for (const t of bars) {
    const bar = staff.bars[t.masterBar.index];
    if (!bar) continue;
    for (const beat of bar.voices[0]?.beats ?? []) {
      const notes = beat.notes.filter((n) => n.fret >= 0 && !n.isDead);
      if (notes.length < 3 || notes.every((n) => n.isTieDestination)) continue;
      const name = nameChord(notes.map((n) => n.realValue));
      if (name) out.push({ tick: t.start + beat.playbackStart, barEnd: t.end, bar: t.masterBar.index, name });
    }
  }
  return out;
}

/**
 * Every chord change in playback order. Chord symbols on `track` come first, then symbols on any
 * other track (a backing track's lead part, or a rhythm part in a file); failing those, chords read
 * from the notes of `track`. A written chord lasts until the next one; a chord read from the tab
 * lasts at most to the end of its bar, so a riff after a strum doesn't keep the chord lit.
 */
export function chordTimeline(score: Score, track: number, bars: BarTiming[] = scoreTimings(score)): ChordSpan[] {
  const order = [score.tracks[track], ...score.tracks.filter((t) => t.index !== track)].filter(Boolean);
  let events: ChordEvent[] = [];
  let written = true;
  for (const t of order) {
    events = symbolEvents(t, bars);
    if (events.length) break;
  }
  if (!events.length && score.tracks[track]) {
    events = shapeEvents(score.tracks[track], bars);
    written = false;
  }
  events.sort((a, b) => a.tick - b.tick);
  const songEnd = bars.length ? bars[bars.length - 1].end : 0;
  const spans: ChordSpan[] = [];
  events.forEach((e, i) => {
    const nextTick = events[i + 1]?.tick ?? songEnd;
    const end = written ? nextTick : Math.min(nextTick, e.barEnd);
    const last = spans[spans.length - 1];
    // The same chord again straight away (a new bar, a restrum) is still the same chord.
    if (last && last.chord.name === e.name && last.end >= e.tick) {
      last.end = end;
      return;
    }
    const tones = chordTonesFor(e.name);
    if (tones && end > e.tick) spans.push({ tick: e.tick, end, bar: e.bar, chord: tones });
  });
  return spans;
}

export interface ChordNow {
  current: ChordSpan | null;
  /** The next chord, once it is within the lookahead (else null). */
  next: ChordSpan | null;
  /** Ticks until the next chord change (Infinity if none). */
  untilNext: number;
}

/**
 * The chord sounding at `tick`, and the next one once the change is `lookahead` ticks away or less.
 * With a loop (in ticks), the chord after the loop's end is the one at its start.
 */
export function chordAt(spans: ChordSpan[], tick: number, opts: { lookahead?: number; loop?: { start: number; end: number } | null } = {}): ChordNow {
  const lookahead = opts.lookahead ?? 1920;
  // Last span starting at or before the tick.
  let lo = 0;
  let hi = spans.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (spans[mid].tick <= tick) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const current = at >= 0 && tick < spans[at].end ? spans[at] : null;
  let next: ChordSpan | null = spans[at + 1] ?? null;
  let changeAt = next?.tick ?? Infinity;
  const loop = opts.loop;
  if (loop && tick < loop.end && (!next || next.tick >= loop.end)) {
    next = chordAt(spans, loop.start, { lookahead: 0 }).current;
    changeAt = loop.end;
  }
  const untilNext = changeAt - tick;
  // Not yet, or round to the same chord again (a loop of one chord): nothing to preview.
  if (!next || untilNext > lookahead || next.chord.name === current?.chord.name) return { current, next: null, untilNext };
  return { current, next, untilNext };
}
