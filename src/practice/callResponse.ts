// Call and response (roadmap #12): over a backing band, a lead part plays a one- or two-bar phrase
// (a lick from the library, or one made up from the scale), then rests for as long again while you
// echo it. The song is the whole exercise: the call is a track like any other, and the gaps are
// empty bars. With wait mode on (W), the mic or a MIDI guitar checks each echo (src/echo.ts); in
// free mode the gaps are yours to answer however you like, and nothing is scored.
import { type EchoRound } from '../echo';
import { SCALES, scaleName } from '../scales';
import { backingLength, STYLE_OPTIONS, withBacking } from './lead';
import { chordsField, type LeadSettings, leadFields, leadScale, normalizeLead, shapeOf, shapeWhere } from './lickExercise';
import { echoNotes, type Lick, lickBarCount, lickBars, lickNotes, licksFor, makePhrase, placeLick, type PlacedNote, seeded } from './licks';
import { barTicks, type BeatSpec, type SongSpec } from './song';
import { BACKINGS } from './styles';
import { type ExerciseType, type Field, intIn, oneOf, tempoField } from './types';

export type CallSettings = LeadSettings & {
  /** Phrases from the licks library, or made up from the scale. */
  source: 'licks' | 'scale';
  /** Bars per call (and per answer). */
  bars: 1 | 2;
  /** Backing style id. */
  style: string;
  /** Echo: the mic checks each answer. Free: answer your own way, unscored. */
  check: 'echo' | 'free';
  /** Which phrases (a seed, 1–99): the same number always gives the same phrases. "New phrases" moves it on. */
  set: number;
};

const DEFAULTS: CallSettings = { root: 9, scale: 'minorPent', source: 'licks', bars: 1, position: 'box:1', chords: 'vamp', style: 'rock', check: 'echo', set: 1, tempo: 90 };

export interface CallPlan {
  /** Each call: what it is, its notes on the neck, and what an echo must play. */
  calls: { name: string; lick: Lick; placed: PlacedNote[] }[];
  /** Bars per call, and the song's length in bars. */
  bars: number;
  total: number;
}

/** The next phrase set, round from 99 back to 1. */
export const nextSet = (set: number) => (set % 99) + 1;

/** How many calls fit: a 12-bar blues in whole call-and-answer pairs, else four. */
const roundCount = (s: CallSettings) => (s.chords === 'blues' ? 12 / (2 * s.bars) : 4);

/** The calls, in order. The same settings always give the same phrases. */
export function callPlan(s: CallSettings): CallPlan {
  const shape = shapeOf(s);
  const rng = seeded(s.set * 7919 + s.root * 131 + s.bars);
  const count = roundCount(s);
  const calls: CallPlan['calls'] = [];
  if (shape && s.source === 'licks') {
    const pool = licksFor(s.scale)
      .filter((l) => lickBarCount(l) === s.bars)
      .flatMap((lick) => {
        const placed = placeLick(lickNotes(lick), shape, s.root);
        return placed ? [{ name: lick.name, lick, placed }] : [];
      });
    // A shuffled run through the pool, so a set doesn't repeat a lick until it has played them all.
    const order = pool.map((p) => ({ p, k: rng() })).sort((a, b) => a.k - b.k).map((x) => x.p);
    for (let i = 0; i < count && order.length; i++) calls.push(order[i % order.length]);
  } else if (shape) {
    for (let i = 0; i < count; i++) {
      const lick = makePhrase(shape, s.root, s.scale, s.bars, rng);
      const placed = placeLick(lickNotes(lick), shape, s.root, { anchor: lick.anchor });
      if (placed) calls.push({ name: `Phrase ${i + 1}`, lick, placed });
    }
  }
  const bars = calls.length * 2 * s.bars;
  return { calls, bars: s.bars, total: backingLength(bars, s.scale, s.chords) };
}

/** The rounds an echo is checked on (playback ticks, 4/4 with no repeats). Empty in free mode. */
export function callRounds(s: CallSettings, ticksPerBar = barTicks([4, 4])): EchoRound[] {
  if (s.check !== 'echo') return [];
  return callPlan(s).calls.map((c, i) => {
    const callStart = i * 2 * s.bars * ticksPerBar;
    const start = callStart + s.bars * ticksPerBar;
    const notes = echoNotes(c.placed);
    return { index: i, callStart, start, end: start + s.bars * ticksPerBar, notes, leadIn: [notes[notes.length - 1].pc], name: c.name };
  });
}

function build(s: CallSettings): SongSpec {
  const ts: [number, number] = [4, 4];
  const ticks = barTicks(ts);
  const plan = callPlan(s);
  const rest = (): BeatSpec[] => [{ notes: [], ticks }];
  const lead: BeatSpec[][] = plan.calls.flatMap((c) => [...lickBars(c.lick, c.placed, ticks), ...Array.from({ length: s.bars }, rest)]);
  const style = BACKINGS.find((b) => b.id === s.style) ?? BACKINGS[0];
  const { parts, key } = withBacking(lead, { ...s, style: style.id, leadName: 'Call' });
  return {
    title: `Call and response in ${scaleName({ root: s.root, type: s.scale })}`,
    subtitle: `${s.check === 'echo' ? 'Echo each phrase' : 'Answer each phrase'} · ${shapeWhere(s)} · ${style.label} backing`,
    artist: 'Tab Trainer practice',
    tempo: s.tempo,
    timeSignature: ts,
    key,
    scale: leadScale(s),
    parts,
  };
}

function normalize(raw: Record<string, unknown>): CallSettings {
  return {
    ...normalizeLead(raw, DEFAULTS),
    source: oneOf(raw.source as string, ['licks', 'scale'] as const, DEFAULTS.source),
    bars: oneOf(Number(raw.bars), [1, 2] as const, DEFAULTS.bars),
    style: oneOf(raw.style as string, BACKINGS.map((b) => b.id), DEFAULTS.style),
    check: oneOf(raw.check as string, ['echo', 'free'] as const, DEFAULTS.check),
    set: intIn(raw.set, 1, 99, DEFAULTS.set),
  };
}

function problem(s: CallSettings): string {
  if (!shapeOf(s)) return 'Pick a position.';
  if (!callPlan(s).calls.length)
    return `No ${s.bars}-bar ${SCALES[s.scale].name.toLowerCase()} licks fit in ${shapeOf(s).name.toLowerCase()}. Try another position, another length, or phrases made up from the scale.`;
  return '';
}

const fields: Field<CallSettings>[] = [
  ...leadFields<CallSettings>(),
  {
    id: 'source',
    label: 'Phrases',
    kind: 'select',
    options: [
      { value: 'licks', label: 'Licks from the library' },
      { value: 'scale', label: 'Made up from the scale' },
    ],
    get: (s) => s.source,
    set: (s, v) => ({ ...s, source: v === 'scale' ? 'scale' : 'licks' }),
  },
  {
    id: 'set',
    label: 'New phrases',
    kind: 'button',
    title: 'Pick other phrases with the same settings',
    pressed: 'Other phrases picked: Create to play them',
    get: () => '',
    set: (s) => ({ ...s, set: nextSet(s.set) }),
  },
  {
    id: 'bars',
    label: 'Phrase length',
    kind: 'select',
    options: [
      { value: '1', label: '1 bar' },
      { value: '2', label: '2 bars' },
    ],
    get: (s) => String(s.bars),
    set: (s, v) => ({ ...s, bars: v === '2' ? 2 : 1 }),
  },
  {
    id: 'check',
    label: 'Your turn',
    kind: 'select',
    options: [
      { value: 'echo', label: 'Echo it: the mic checks you' },
      { value: 'free', label: 'Free: answer your own way' },
    ],
    get: (s) => s.check,
    set: (s, v) => ({ ...s, check: v === 'free' ? 'free' : 'echo' }),
  },
  { id: 'style', label: 'Backing', kind: 'select', options: STYLE_OPTIONS, get: (s) => s.style, set: (s, v) => ({ ...s, style: v }) },
  chordsField(),
  tempoField(),
];

export const callResponseExercise: ExerciseType<CallSettings> = {
  id: 'callResponse',
  label: 'Call and response',
  defaults: DEFAULTS,
  fields,
  normalize,
  problem,
  build,
};
