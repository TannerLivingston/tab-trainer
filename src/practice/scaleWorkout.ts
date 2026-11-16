// Scale workouts (roadmap #6): a scale written as tab in one shape (a pentatonic box, a CAGED shape
// or a 3-notes-per-string position) or across the whole neck, played up and down, in groups of 3
// or 4, in thirds, or shifting from one shape to the next. Each note stays in its shape's
// fingering, so the tab reads like the shape on the fretboard. The speed trainer and wait mode
// then work on it like on any song.
import { SCALES, scaleName, scaleShapes, shapeSystems, type ScaleShape, type ScaleType, type ShapeNote, type ShapeSystem, spell, SYSTEM_NAMES } from '../scales';
import { barTicks, type BeatSpec, type SongSpec, splitTicks, STANDARD } from './song';
import { type ExerciseType, type Field, type FieldOption, intIn, oneOf, tempoField, TEMPO } from './types';

export type Pattern = 'updown' | 'threes' | 'fours' | 'thirds' | 'shift';

export const PATTERNS: { id: Pattern; label: string }[] = [
  { id: 'updown', label: 'Up and down' },
  { id: 'threes', label: 'Groups of 3' },
  { id: 'fours', label: 'Groups of 4' },
  { id: 'thirds', label: 'In thirds' },
  { id: 'shift', label: 'Through the positions' },
];

export type ScaleWorkoutSettings = {
  /** Pitch class of the scale's root. */
  root: number;
  scale: ScaleType;
  /** "<system>:<n>" for one shape (n from 1, like "box:1" or "caged:3"), or "<system>:all" for the whole neck. */
  position: string;
  pattern: Pattern;
  tempo: number;
};

const SCALE_TYPES = Object.keys(SCALES) as ScaleType[];

const DEFAULTS: ScaleWorkoutSettings = { root: 9, scale: 'minorPent', position: 'box:1', pattern: 'updown', tempo: 80 };

const shapeCount = (scale: ScaleType, system: ShapeSystem) => (system === '3nps' ? SCALES[scale].intervals.length : 5);

/** A position that exists for this scale: a box becomes the same-numbered CAGED shape and back. */
export function fitPosition(position: unknown, scale: ScaleType): string {
  const [sys, which] = String(position ?? '').split(':');
  const systems = shapeSystems(scale);
  const system = systems.includes(sys as ShapeSystem) ? (sys as ShapeSystem) : systems[0];
  if (which === 'all') return `${system}:all`;
  return `${system}:${intIn(which, 1, shapeCount(scale, system), 1)}`;
}

export const parsePosition = (position: string) => {
  const [system, which] = position.split(':') as [ShapeSystem, string];
  return { system, index: which === 'all' ? -1 : Number(which) - 1 };
};

const shapesOf = (s: Pick<ScaleWorkoutSettings, 'root' | 'scale' | 'position'>) =>
  scaleShapes({ root: s.root, type: s.scale }, STANDARD, parsePosition(s.position).system);

/** One run through a shape in a pattern, lowest note first. Every pattern ends back on the lowest note. */
export function patternNotes(notes: ShapeNote[], pattern: Exclude<Pattern, 'shift'>): ShapeNote[] {
  const up = [...notes].sort((a, b) => a.midi - b.midi);
  const top = up.length - 1;
  const out: ShapeNote[] = [];
  if (pattern === 'updown') return [...up, ...up.slice(0, -1).reverse()];
  const size = pattern === 'threes' ? 3 : pattern === 'fours' ? 4 : 0;
  if (size) {
    for (let i = 0; i + size - 1 <= top; i++) out.push(...up.slice(i, i + size));
    for (let i = top; i - size + 1 >= 0; i--) out.push(...up.slice(i - size + 1, i + 1).reverse());
    return out;
  }
  // Thirds: each note and the scale note two above it, then down the same way.
  for (let i = 0; i + 2 <= top; i++) out.push(up[i], up[i + 2]);
  for (let i = top; i - 2 >= 0; i--) out.push(up[i], up[i - 2]);
  return out;
}

/**
 * The notes to play, in order, with the shape each one belongs to. Through the positions: up one
 * shape, down the next (or, on the whole neck, up and down every shape in turn like a ladder).
 */
export function workoutNotes(s: ScaleWorkoutSettings): { note: ShapeNote; shape: ScaleShape }[] {
  const shapes = shapesOf(s);
  const { index } = parsePosition(s.position);
  const out: { note: ShapeNote; shape: ScaleShape }[] = [];
  const add = (shape: ScaleShape, notes: ShapeNote[]) => notes.forEach((note) => out.push({ note, shape }));
  const asc = (shape: ScaleShape) => [...shape.notes].sort((a, b) => a.midi - b.midi);
  if (s.pattern === 'shift') {
    const route = index < 0 ? shapes : [shapes[index], shapes[(index + 1) % shapes.length]];
    route.forEach((shape, i) => add(shape, i % 2 ? asc(shape).reverse() : asc(shape)));
    // End at the bottom, ready to go round again.
    if (route.length % 2) add(route[route.length - 1], asc(route[route.length - 1]).reverse().slice(1));
    return out;
  }
  for (const shape of index < 0 ? shapes : [shapes[index]]) add(shape, patternNotes(shape.notes, s.pattern));
  return out;
}

/** Notes written in bars: eighths, or eighth-note triplets for groups of 3 (each group on a beat). Rests fill the last bar. */
function toBars(notes: ShapeNote[], triplets: boolean, ticksPerBar: number): BeatSpec[][] {
  const perBar = triplets ? 12 : 8;
  const bars: BeatSpec[][] = [];
  for (let i = 0; i < notes.length; i += perBar) {
    const bar: BeatSpec[] = notes.slice(i, i + perBar).map((n) => ({ notes: [{ fret: n.fret, string: n.string + 1 }], ticks: 480, tuplet: triplets ? 3 : undefined }));
    let used = bar.length * (triplets ? 320 : 480);
    // An odd eighth first, so the rests that follow sit on the beat.
    if (used % 960) {
      bar.push({ notes: [], ticks: 480 });
      used += 480;
    }
    for (const t of splitTicks(ticksPerBar - used)) bar.push({ notes: [], ticks: t });
    bars.push(bar);
  }
  return bars;
}

const where = (s: ScaleWorkoutSettings) => {
  const { system, index } = parsePosition(s.position);
  if (index < 0) return `whole neck, ${SYSTEM_NAMES[system].toLowerCase()}`;
  const shape = shapesOf(s)[index];
  return `${shape.name}, frets ${shape.window[0]}–${shape.window[1]}`;
};

function build(s: ScaleWorkoutSettings): SongSpec {
  const ts: [number, number] = [4, 4];
  const notes = workoutNotes(s).map((n) => n.note);
  const { system, index } = parsePosition(s.position);
  const choice = { root: s.root, type: s.scale };
  return {
    title: `${scaleName(choice).replace(/^./, (c) => c.toUpperCase())}, ${PATTERNS.find((p) => p.id === s.pattern)!.label.toLowerCase()}`,
    subtitle: `Scale workout · ${where(s)}`,
    artist: 'Tab Trainer practice',
    tempo: s.tempo,
    timeSignature: ts,
    key: { tonic: s.root, mode: SCALES[s.scale].family },
    scale: { root: s.root, type: s.scale, system, pos: index },
    parts: [{ name: 'Guitar', program: 27, tuning: STANDARD, bars: toBars(notes, s.pattern === 'threes', barTicks(ts)) }],
  };
}

function normalize(raw: Record<string, unknown>): ScaleWorkoutSettings {
  const scale = oneOf(raw.scale as string, SCALE_TYPES, DEFAULTS.scale);
  return {
    root: intIn(raw.root, 0, 11, DEFAULTS.root),
    scale,
    position: fitPosition(raw.position ?? DEFAULTS.position, scale),
    pattern: oneOf(raw.pattern as string, PATTERNS.map((p) => p.id), DEFAULTS.pattern),
    tempo: intIn(raw.tempo, TEMPO.min, TEMPO.max, DEFAULTS.tempo),
  };
}

/** The shapes this scale has, by system, with a whole-neck choice for each. */
export function positionOptions(s: Pick<ScaleWorkoutSettings, 'root' | 'scale'>): FieldOption[] {
  return shapeSystems(s.scale).flatMap((system) => {
    const group = SYSTEM_NAMES[system];
    const shapes = scaleShapes({ root: s.root, type: s.scale }, STANDARD, system);
    return [
      ...shapes.map((p, i) => ({ value: `${system}:${i + 1}`, label: `${p.name} · frets ${p.window[0]}–${p.window[1]}`, group })),
      { value: `${system}:all`, label: 'Whole neck, one after another', group },
    ];
  });
}

const fields: Field<ScaleWorkoutSettings>[] = [
  {
    id: 'root',
    label: 'Key',
    kind: 'select',
    options: (s) => Array.from({ length: 12 }, (_, pc) => ({ value: String(pc), label: spell(pc, pc, SCALES[s.scale].family) })),
    get: (s) => String(s.root),
    set: (s, v) => ({ ...s, root: Number(v) }),
  },
  {
    id: 'scale',
    label: 'Scale',
    kind: 'select',
    options: SCALE_TYPES.map((t) => ({ value: t, label: SCALES[t].name })),
    get: (s) => s.scale,
    set: (s, v) => {
      const scale = oneOf(v, SCALE_TYPES, s.scale);
      return { ...s, scale, position: fitPosition(s.position, scale) };
    },
  },
  {
    id: 'position',
    label: 'Position',
    kind: 'select',
    options: positionOptions,
    get: (s) => fitPosition(s.position, s.scale),
    set: (s, v) => ({ ...s, position: v }),
  },
  {
    id: 'pattern',
    label: 'Pattern',
    kind: 'select',
    options: PATTERNS.map((p) => ({ value: p.id, label: p.label })),
    get: (s) => s.pattern,
    set: (s, v) => ({ ...s, pattern: v as Pattern }),
  },
  tempoField(),
];

export const scaleWorkout: ExerciseType<ScaleWorkoutSettings> = {
  id: 'scales',
  label: 'Scale workout',
  defaults: DEFAULTS,
  fields,
  normalize,
  problem: () => '',
  build,
};
