// A generated song before it becomes a score: tracks of bars of beats, written out as alphaTex
// (the same text format the demo songs use) so alphaTab can read it like any other file.
// Pure data in, text out: no alphaTab, no DOM, so exercise types are easy to unit-test.
import type { KeyRef } from '../numerals';
import type { ScaleType, ShapeSystem } from '../scales';

/** alphaTab ticks per quarter note. */
export const QUARTER = 960;

export const barTicks = (ts: [number, number]) => (QUARTER * 4 * ts[0]) / ts[1];

/**
 * One note: a fretted note (string 1 = the highest string, as alphaTex counts; `ring` lets it ring
 * on, `dead` mutes it, `fx` adds alphaTex note effects like 'h', 'sl', 'v' or 'b (0 4)'), or a drum
 * (a General MIDI percussion note).
 */
export type NoteSpec = { fret: number; string: number; dead?: boolean; ring?: boolean; fx?: string[] } | { drum: number };

export interface BeatSpec {
  /** Empty = a rest. */
  notes: NoteSpec[];
  /** Length in ticks (before the tuplet is applied: an eighth-note triplet is 480 with tuplet 3). */
  ticks: number;
  tuplet?: 3;
  brush?: 'down' | 'up';
  /** Name of a chord diagram (defined on the part) shown above this beat. */
  chord?: string;
}

export interface ChordDef {
  name: string;
  /** Fret per string, highest string first; -1 = not played. */
  frets: number[];
  barre: number[];
}

export interface PartSpec {
  name: string;
  /** General MIDI program, 0-based (25 = steel-string acoustic), or DRUMS_PROGRAM. */
  program: number | typeof DRUMS_PROGRAM;
  /** Open-string MIDI pitches, highest string first (fretted parts only). */
  tuning?: number[];
  chords?: ChordDef[];
  bars: BeatSpec[][];
  /** Left off the sheet when the exercise opens (it still plays; the track list can show it). */
  hidden?: boolean;
}

export interface SongSpec {
  title: string;
  subtitle: string;
  artist: string;
  tempo: number;
  timeSignature: [number, number];
  /** The key the exercise is written in: sets the key signature and the chord sheet's numerals. */
  key: KeyRef;
  /** The scale (and shape, or -1 for the whole neck) to show on the fretboard when it first opens. */
  scale?: { root: number; type: ScaleType; system: ShapeSystem; pos: number };
  parts: PartSpec[];
}

export const DRUMS_PROGRAM = 'drums';
export const STANDARD = [64, 59, 55, 50, 45, 40];
export const BASS = [43, 38, 33, 28];

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const pitchName = (midi: number) => `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;

/** Plain and dotted note values alphaTex can write, longest first: ticks → [duration, dotted]. */
const VALUES: [number, number, boolean][] = [
  [3840, 1, false],
  [2880, 2, true],
  [1920, 2, false],
  [1440, 4, true],
  [960, 4, false],
  [720, 8, true],
  [480, 8, false],
  [360, 16, true],
  [240, 16, false],
  [120, 32, false],
];

/** Split a length into note values alphaTex can write (longest first). */
export function splitTicks(ticks: number): number[] {
  const out: number[] = [];
  let left = ticks;
  while (left >= 120) {
    const v = VALUES.find(([t]) => t <= left)!;
    out.push(v[0]);
    left -= v[0];
  }
  return out;
}

/** The length a beat really lasts, with its tuplet applied. */
export const playedTicks = (b: BeatSpec) => (b.tuplet ? (b.ticks * 2) / 3 : b.ticks);

const quote = (s: string) => `"${s.replace(/["\\]/g, '')}"`;

// Key signatures as alphaTex names them, indexed by sharps + 7 (−7 = seven flats).
const KS_MAJOR = ['cb', 'gb', 'db', 'ab', 'eb', 'bb', 'f', 'c', 'g', 'd', 'a', 'e', 'b', 'f#', 'c#'];
const KS_MINOR = ['ab', 'eb', 'bb', 'f', 'c', 'g', 'd', 'a', 'e', 'b', 'f#', 'c#', 'g#', 'd#', 'a#'];
/** Sharps (+) or flats (−) in each major key, by tonic pitch class; F♯ rather than G♭. */
const MAJOR_FIFTHS = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];

export function keySignature(key: KeyRef): string {
  const major = key.mode === 'major' ? key.tonic : (key.tonic + 3) % 12;
  const fifths = MAJOR_FIFTHS[major];
  return `${(key.mode === 'major' ? KS_MAJOR : KS_MINOR)[fifths + 7]}${key.mode}`;
}

function writeBeat(b: BeatSpec, drums: boolean): string {
  const v = VALUES.find(([t]) => t === b.ticks);
  if (!v) throw new Error(`No note value lasts ${b.ticks} ticks`);
  const notes = b.notes.map((n) => {
    if ('drum' in n) return String(n.drum);
    const fx = [...(n.ring ? ['lr'] : []), ...(n.fx ?? [])];
    return `${n.dead ? 'x' : n.fret}.${n.string}${fx.length ? `{${fx.join(' ')}}` : ''}`;
  });
  // Drum notes are bare numbers ("42.8" would read as fret 42, string 8) and note effects would read
  // as beat effects, so those always go in parentheses.
  const bare = notes.length === 1 && !drums && !notes[0].includes('{');
  const body = !notes.length ? 'r' : bare ? notes[0] : `(${notes.join(' ')})`;
  const fx: string[] = [];
  if (v[2]) fx.push('d');
  if (b.tuplet) fx.push(`tu ${b.tuplet}`);
  if (b.brush) fx.push(b.brush === 'down' ? 'bd' : 'bu');
  if (b.chord) fx.push(`ch ${quote(b.chord)}`);
  return `${body}.${v[1]}${fx.length ? `{${fx.join(' ')}}` : ''}`;
}

/** Write a song as alphaTex. Throws if a beat has a length no note value can write. */
export function writeTex(song: SongSpec): string {
  const lines = [
    `\\title ${quote(song.title)}`,
    `\\subtitle ${quote(song.subtitle)}`,
    `\\artist ${quote(song.artist)}`,
    `\\tempo ${Math.round(song.tempo)}`,
  ];
  const ks = keySignature(song.key);
  for (const part of song.parts) {
    const drums = part.program === DRUMS_PROGRAM;
    lines.push(`\\track ${quote(part.name)}`);
    if (drums) lines.push('\\instrument percussion', '\\articulation defaults');
    else {
      lines.push(`\\instrument ${part.program}`, `\\tuning (${(part.tuning ?? STANDARD).map(pitchName).join(' ')})`, `\\ks ${quote(ks)}`);
      for (const c of part.chords ?? []) {
        const frets = c.frets.map((f) => (f < 0 ? 'x' : String(f))).join(' ');
        lines.push(`\\chord (${quote(c.name)} ${frets})${c.barre.length ? ` {barre ${c.barre.join(' ')}}` : ''}`);
      }
    }
    lines.push(`\\ts (${song.timeSignature[0]} ${song.timeSignature[1]})`);
    for (const bar of part.bars) lines.push(`${bar.map((b) => writeBeat(b, drums)).join(' ')} |`);
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------------------------
// Rhythm grids: a part's rhythm for one bar written as a row of cells, one per step
// ("D.DU.UDU" over 8 steps is the D–DU–UDU strum). A cell is an event (any letter or digit),
// "." holds the previous event, "-" is silence. Spaces are ignored, so rows can be grouped.

export interface GridEvent {
  /** The cell's character, or '-' for a rest. */
  cell: string;
  /** First step and length in steps. */
  start: number;
  length: number;
}

/** Cells of a row (spaces removed). */
export const gridCells = (row: string) => [...row.replace(/\s+/g, '')];

/** Events and rests of a grid row; holds at the very start count as rest. */
export function gridEvents(row: string): GridEvent[] {
  const out: GridEvent[] = [];
  gridCells(row).forEach((c, i) => {
    const last = out[out.length - 1];
    if (c === '.' && last) last.length++;
    else if ((c === '-' || c === '.') && last?.cell === '-') last.length++;
    else out.push({ cell: c === '.' ? '-' : c, start: i, length: 1 });
  });
  return out;
}

/**
 * Turn a grid row into beats that fill a bar. Steps of 8 or 16 per 4/4 bar are eighths or
 * sixteenths; 12 or 24 are eighth- or sixteenth-note triplets, written beat by beat. An event too
 * long for one note value is cut short and the rest of its length becomes rests.
 * @param make the notes for an event cell (empty = rest)
 */
export function gridBeats(row: string, ticksPerBar: number, make: (cell: string, ev: GridEvent) => Omit<BeatSpec, 'ticks' | 'tuplet'>): BeatSpec[] {
  const cells = gridCells(row);
  const steps = cells.length;
  const triplets = steps % 3 === 0;
  const step = ticksPerBar / steps;
  const rest = (ticks: number, tuplet?: 3): BeatSpec => ({ notes: [], ticks, tuplet });
  const out: BeatSpec[] = [];
  for (const ev of gridEvents(row)) {
    const beat = (ticks: number, tuplet?: 3): BeatSpec => (ev.cell === '-' ? rest(ticks, tuplet) : { ...make(ev.cell, ev), ticks, tuplet });
    if (!triplets || (ev.start % 3 === 0 && ev.length % 3 === 0)) {
      // Straight values (in a triplet grid: whole groups of three only).
      splitTicks(ev.length * step).forEach((t, i) => out.push(i === 0 ? beat(t) : rest(t)));
      continue;
    }
    // Triplets: split at group boundaries; each piece is one or two triplet steps (or a whole group).
    const written = (step * 3) / 2; // a triplet step is written as the value two of which fill a group
    let at = ev.start;
    let first = true;
    while (at < ev.start + ev.length) {
      const groupEnd = Math.floor(at / 3) * 3 + 3;
      const n = Math.min(ev.start + ev.length, groupEnd) - at;
      if (n === 3) out.push(first ? beat(written * 2) : rest(written * 2));
      else out.push(first ? beat(written * n, 3) : rest(written * n, 3));
      first = false;
      at += n;
    }
  }
  return out;
}
