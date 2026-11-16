// The licks exercise (roadmap #13): one lick from the library, or every lick for a scale one after
// another, written as tab in any key and any shape of the scale, alone or over a backing band. Loop
// it, slow it down with the speed trainer, or let wait mode check each note.
import { SCALES, scaleName, scaleShapes, spell } from '../scales';
import { BACKING_CHORDS, type BackingChords, backingLength, STYLE_OPTIONS, withBacking } from './lead';
import { type Lick, LICK_SCALES, lickBarCount, lickBars, lickNotes, licksFor, type LickScale, placeLick, type PlacedNote } from './licks';
import { fitPosition, parsePosition, positionOptions } from './scaleWorkout';
import { barTicks, type BeatSpec, type PartSpec, type SongSpec, STANDARD } from './song';
import { BACKINGS } from './styles';
import { type ExerciseType, type Field, intIn, oneOf, tempoField, TEMPO } from './types';

/** Settings every lead exercise has: where on the neck, and what plays underneath. */
export type LeadSettings = {
  root: number;
  scale: LickScale;
  /** One shape: "box:1", "caged:3", "3nps:2" (as in the scale workout, without the whole neck). */
  position: string;
  chords: BackingChords;
  tempo: number;
};

/** A position that names one shape of the scale (never the whole neck). */
export const fitShape = (position: unknown, scale: LickScale) => fitPosition(position, scale).replace(/:all$/, ':1');

export const shapeOf = (s: Pick<LeadSettings, 'root' | 'scale' | 'position'>) => {
  const { system, index } = parsePosition(fitShape(s.position, s.scale));
  return scaleShapes({ root: s.root, type: s.scale }, STANDARD, system)[index];
};

/** Fields every lead exercise shares: key, scale and position. */
export function leadFields<S extends LeadSettings>(scaleChanged: (s: S) => S = (s) => s): Field<S>[] {
  return [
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
      options: LICK_SCALES.map((t) => ({ value: t, label: SCALES[t].name })),
      get: (s) => s.scale,
      set: (s, v) => {
        const scale = oneOf(v, LICK_SCALES, s.scale);
        return scaleChanged({ ...s, scale, position: fitShape(s.position, scale) });
      },
    },
    {
      id: 'position',
      label: 'Position',
      kind: 'select',
      options: (s) => positionOptions(s).filter((o) => !o.value.endsWith(':all')),
      get: (s) => fitShape(s.position, s.scale),
      set: (s, v) => ({ ...s, position: v }),
    },
  ];
}

export const chordsField = <S extends LeadSettings>(): Field<S> => ({
  id: 'chords',
  label: 'Chords',
  kind: 'select',
  options: BACKING_CHORDS.map((c) => ({ value: c.id, label: c.label })),
  get: (s) => s.chords,
  set: (s, v) => ({ ...s, chords: oneOf(v, BACKING_CHORDS.map((c) => c.id), s.chords) }),
});

/** Normalise the shared lead settings. */
export function normalizeLead(raw: Record<string, unknown>, defaults: LeadSettings) {
  const scale = oneOf(raw.scale as string, LICK_SCALES, defaults.scale);
  return {
    root: intIn(raw.root, 0, 11, defaults.root),
    scale,
    position: fitShape(raw.position ?? defaults.position, scale),
    chords: oneOf(raw.chords as string, BACKING_CHORDS.map((c) => c.id), defaults.chords),
    tempo: intIn(raw.tempo, TEMPO.min, TEMPO.max, defaults.tempo),
  };
}

/** "box 1, frets 5–8" */
export const shapeWhere = (s: LeadSettings) => {
  const shape = shapeOf(s);
  return `${shape.name.replace(/^./, (c) => c.toLowerCase())}, frets ${shape.window[0]}–${shape.window[1]}`;
};

/** The scale and shape to show on the fretboard when the exercise opens. */
export const leadScale = (s: LeadSettings): SongSpec['scale'] => {
  const { system, index } = parsePosition(fitShape(s.position, s.scale));
  return { root: s.root, type: s.scale, system, pos: index };
};

// ---------------------------------------------------------------------------------------------

export type LickSettings = LeadSettings & {
  /** A lick's id, or 'all' for every lick that suits the scale. */
  lick: string;
  /** A backing style's id, or 'none' for the licks on their own. */
  backing: string;
};

const DEFAULTS: LickSettings = { root: 9, scale: 'minorPent', lick: 'all', position: 'box:1', backing: 'blues', chords: 'blues', tempo: 80 };

/** The licks to write, each fingered in the shape; licks that can't be played there are left out. */
export function placedLicks(s: LickSettings): { lick: Lick; placed: PlacedNote[] }[] {
  const shape = shapeOf(s);
  const licks = s.lick === 'all' ? licksFor(s.scale) : licksFor(s.scale).filter((l) => l.id === s.lick);
  return licks.flatMap((lick) => {
    const placed = shape && placeLick(lickNotes(lick), shape, s.root);
    return placed ? [{ lick, placed }] : [];
  });
}

function build(s: LickSettings): SongSpec {
  const ts: [number, number] = [4, 4];
  const ticks = barTicks(ts);
  const licks = placedLicks(s);
  const one: BeatSpec[][] = licks.flatMap(({ lick, placed }) => lickBars(lick, placed, ticks));
  const style = BACKINGS.find((b) => b.id === s.backing);
  let parts: PartSpec[];
  let key: SongSpec['key'] = { tonic: s.root, mode: SCALES[s.scale].family };
  if (style) {
    // Round the progression as many times as it takes, the licks going round again to fill it.
    const lead = Array.from({ length: backingLength(one.length, s.scale, s.chords) }, (_, i) => one[i % one.length]);
    ({ parts, key } = withBacking(lead, { ...s, style: style.id, leadName: 'Lead' }));
  } else parts = [{ name: 'Guitar', program: 27, tuning: STANDARD, bars: one }];
  const single = s.lick !== 'all' && licks[0];
  const choice = { root: s.root, type: s.scale };
  return {
    title: single ? `${single.lick.name} in ${spell(s.root, s.root, SCALES[s.scale].family)}` : `${scaleName(choice).replace(/^./, (c) => c.toUpperCase())} licks`,
    subtitle: `Licks · ${shapeWhere(s)}${style ? ` · ${style.label} backing` : ''}`,
    artist: 'Tab Trainer practice',
    tempo: s.tempo,
    timeSignature: ts,
    key,
    scale: leadScale(s),
    parts,
  };
}

function normalize(raw: Record<string, unknown>): LickSettings {
  const lead = normalizeLead(raw, DEFAULTS);
  return {
    ...lead,
    lick: oneOf(raw.lick as string, ['all', ...licksFor(lead.scale).map((l) => l.id)], 'all'),
    backing: oneOf(raw.backing as string, ['none', ...BACKINGS.map((b) => b.id)], DEFAULTS.backing),
  };
}

function problem(s: LickSettings): string {
  if (!shapeOf(s)) return 'Pick a position.';
  if (!placedLicks(s).length) return `That lick doesn't fit in ${shapeOf(s).name.toLowerCase()}. Try another position.`;
  return '';
}

const fields: Field<LickSettings>[] = [
  // A new scale has other licks: start again from all of them.
  ...leadFields<LickSettings>((s) => ({ ...s, lick: 'all' })),
  {
    id: 'lick',
    label: 'Lick',
    kind: 'select',
    options: (s) => [
      { value: 'all', label: 'Every lick, one after another' },
      ...licksFor(s.scale).map((l) => ({ value: l.id, label: `${l.name} · ${lickBarCount(l)} bar${lickBarCount(l) > 1 ? 's' : ''}`, group: SCALES[l.scale].name })),
    ],
    get: (s) => s.lick,
    set: (s, v) => ({ ...s, lick: v }),
  },
  {
    id: 'backing',
    label: 'Backing',
    kind: 'select',
    options: [{ value: 'none', label: 'None: just the licks' }, ...STYLE_OPTIONS],
    get: (s) => s.backing,
    set: (s, v) => {
      const b = BACKINGS.find((x) => x.id === v);
      return { ...s, backing: b?.id ?? 'none' };
    },
  },
  chordsField(),
  tempoField(),
];

export const lickExercise: ExerciseType<LickSettings> = {
  id: 'licks',
  label: 'Licks',
  defaults: DEFAULTS,
  fields,
  normalize,
  problem,
  build,
};
