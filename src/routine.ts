// Daily routine (roadmap #15): a short plan of existing exercises with their settings filled in,
// in a key of the day that goes round the circle of fifths. Pure: no DOM, no player. The app side
// (src/app/routine.ts) opens each step's exercise, runs the timer and logs the time.
//
// A routine is a few slots in a fixed order (scales, find the note, chord changes, improv). Each slot
// is on or off, has a length in minutes and uses one of a few exercises; Swap moves today's step to
// the slot's next exercise. Progress through today's routine (`RoutineDay`) is plain data, so it can
// be saved and picked up again after a reload.
import type { KeyRef } from './numerals';
import { changePair, type ChangesSettings } from './practice/changes';
import { BACKINGS } from './practice/styles';
import type { Settings } from './practice/types';
import { keyName, SCALES, type ScaleType } from './scales';

export type Activity = 'scales' | 'licks' | 'drill' | 'changes' | 'strum' | 'targets' | 'solo' | 'echo';
export type SlotId = 'scales' | 'drill' | 'changes' | 'improv';

export const ACTIVITY_LABELS: Record<Activity, string> = {
  scales: 'Scale workout',
  licks: 'Licks',
  drill: 'Find the note',
  changes: 'One-minute changes',
  strum: 'Strum the progression',
  targets: 'Target-note game',
  solo: 'Solo review',
  echo: 'Call and response',
};

export interface Slot {
  id: SlotId;
  label: string;
  /** The exercises this slot can use; the first is the default, and Swap goes round them. */
  uses: Activity[];
  minutes: number;
  on: boolean;
}

/** The default routine: 20 minutes, the same as the default daily goal. */
export const SLOTS: Slot[] = [
  { id: 'scales', label: 'Scales', uses: ['scales', 'licks'], minutes: 5, on: true },
  { id: 'drill', label: 'Fretboard', uses: ['drill'], minutes: 3, on: true },
  { id: 'changes', label: 'Chords', uses: ['changes', 'strum'], minutes: 4, on: true },
  { id: 'improv', label: 'Improv', uses: ['targets', 'solo', 'echo'], minutes: 8, on: true },
];

export const MINUTES = { min: 1, max: 60 };

export interface SlotSetting {
  on: boolean;
  minutes: number;
  use: Activity;
}

export interface RoutineSettings {
  steps: Record<SlotId, SlotSetting>;
  /** Move on to the next step by itself when a step's time is up. */
  auto: boolean;
}

export const DEFAULT_ROUTINE: RoutineSettings = {
  steps: Object.fromEntries(SLOTS.map((s) => [s.id, { on: s.on, minutes: s.minutes, use: s.uses[0] }])) as Record<SlotId, SlotSetting>,
  auto: true,
};

/** Fill in and correct routine settings read from storage. */
export function normalizeRoutine(raw: unknown): RoutineSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<RoutineSettings>;
  const steps = {} as Record<SlotId, SlotSetting>;
  for (const slot of SLOTS) {
    const s = (r.steps?.[slot.id] ?? {}) as Partial<SlotSetting>;
    const n = Math.round(Number(s.minutes));
    steps[slot.id] = {
      on: typeof s.on === 'boolean' ? s.on : slot.on,
      minutes: Number.isFinite(n) ? Math.max(MINUTES.min, Math.min(MINUTES.max, n)) : slot.minutes,
      use: slot.uses.includes(s.use as Activity) ? (s.use as Activity) : slot.uses[0],
    };
  }
  return { steps, auto: typeof r.auto === 'boolean' ? r.auto : DEFAULT_ROUTINE.auto };
}

// ---------------------------------------------------------------------------------------------
// The key of the day

/** Whole days from 1970-01-01 to a local date ("2026-11-16"). */
export function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

/**
 * The key of the day: round the circle of fifths, each major key and then its relative minor
 * (C, Am, G, Em, D, Bm…), so all 24 keys come round every 24 days.
 */
export function keyOfDay(date: string): KeyRef {
  const i = mod(dayNumber(date), 24);
  const major = mod(7 * Math.floor(i / 2), 12);
  return i % 2 ? { tonic: mod(major + 9, 12), mode: 'minor' } : { tonic: major, mode: 'major' };
}

/** Which pentatonic box the day's scales use: the next one each time round the circle. */
export const boxOfDay = (date: string) => mod(Math.floor(dayNumber(date) / 24), 5) + 1;

const PATTERNS = ['updown', 'threes', 'fours', 'thirds'] as const;
const PATTERN_WORDS: Record<(typeof PATTERNS)[number], string> = { updown: 'up and down', threes: 'in groups of 3', fours: 'in groups of 4', thirds: 'in thirds' };
/** The scale workout's pattern, a different one each day. */
export const patternOfDay = (date: string) => PATTERNS[mod(dayNumber(date), PATTERNS.length)];

/** The day's backing style, a different one each day. */
export const backingOfDay = (date: string) => BACKINGS[mod(dayNumber(date), BACKINGS.length)];

// ---------------------------------------------------------------------------------------------
// What each step opens

/** What a step opens: a practice exercise, the one-minute changes panel, or find the note on a scale. */
export type StepTarget =
  | { kind: 'exercise'; type: string; settings: Settings }
  | { kind: 'changes'; settings: ChangesSettings }
  | { kind: 'drill'; scale: { root: number; type: ScaleType; pos: number; system: 'box' } };

const pentatonic = (key: KeyRef): ScaleType => (key.mode === 'minor' ? 'minorPent' : 'majorPent');
const PROGRESSIONS = { major: 'I–V–vi–IV', minor: 'i–♭VII–♭VI–♭VII' };

/** The backing track the improv steps play over: the day's style, the key's common progression, two bars a chord. */
function backingSettings(date: string): Settings {
  const key = keyOfDay(date);
  const style = backingOfDay(date);
  return { key: key.tonic, mode: key.mode, progression: PROGRESSIONS[key.mode], barsPerChord: 2, voicing: 'open', strum: style.strum, backing: style.id, tempo: style.tempo };
}

/** The exercise (or drill) a step opens today, with its settings filled in. */
export function stepTarget(use: Activity, date: string): StepTarget {
  const key = keyOfDay(date);
  const scale = pentatonic(key);
  const box = boxOfDay(date);
  switch (use) {
    case 'scales':
      return { kind: 'exercise', type: 'scales', settings: { root: key.tonic, scale, position: `box:${box}`, pattern: patternOfDay(date), tempo: 80 } };
    case 'licks':
      return { kind: 'exercise', type: 'licks', settings: { root: key.tonic, scale, lick: 'all', position: `box:${box}`, backing: 'none', chords: 'vamp', tempo: 80 } };
    case 'drill':
      return { kind: 'drill', scale: { root: key.tonic, type: scale, pos: box - 1, system: 'box' } };
    case 'changes':
      return { kind: 'changes', settings: { key: key.tonic, mode: key.mode, a: key.mode === 'minor' ? 'i' : 'I', b: key.mode === 'minor' ? 'iv' : 'IV', voicing: 'open', shapes: '', tempo: 80 } };
    case 'strum':
      return { kind: 'exercise', type: 'progression', settings: { ...backingSettings(date), barsPerChord: 1, strum: 'folk', backing: 'none', tempo: 80 } };
    case 'targets':
    case 'solo':
      return { kind: 'exercise', type: 'progression', settings: backingSettings(date) };
    case 'echo': {
      const style = backingOfDay(date);
      return { kind: 'exercise', type: 'callResponse', settings: { root: key.tonic, scale, source: 'licks', bars: 1, position: `box:${box}`, chords: 'vamp', style: style.id, check: 'echo', set: 1, tempo: 90 } };
    }
  }
}

/** One line on what a step is today: "A minor pentatonic, box 1, in groups of 3". */
export function stepDetail(use: Activity, date: string): string {
  const key = keyOfDay(date);
  const scale = `${keyName(key).replace(/ (major|minor)$/, '')} ${SCALES[pentatonic(key)].name.toLowerCase()}`;
  const box = boxOfDay(date);
  const style = backingOfDay(date).label.toLowerCase();
  switch (use) {
    case 'scales':
      return `${scale}, box ${box}, ${PATTERN_WORDS[patternOfDay(date)]}`;
    case 'licks':
      return `${scale} licks in box ${box}`;
    case 'drill':
      return `the notes of ${scale}, box ${box}`;
    case 'changes': {
      const [a, b] = changePair((stepTarget('changes', date) as { settings: ChangesSettings }).settings).chords;
      return `${a.name} ↔ ${b.name}`;
    }
    case 'strum':
      return `${PROGRESSIONS[key.mode]} in ${keyName(key)}`;
    case 'targets':
      return `chord tones over a ${style} backing, ${PROGRESSIONS[key.mode]}`;
    case 'solo':
      return `record a solo over a ${style} backing, then see the review`;
    case 'echo':
      return `echo ${scale} phrases over a ${style} backing`;
  }
}

// ---------------------------------------------------------------------------------------------
// Progress through today's routine

export type StepStatus = 'todo' | 'active' | 'done' | 'skipped';

/** Counters read from the practice log when a step starts, to tell what it added. */
export type Counts = Record<string, number>;

export interface StepState {
  slot: SlotId;
  use: Activity;
  minutes: number;
  status: StepStatus;
  /** Milliseconds on this step's clock so far. */
  elapsed: number;
  /** The day's practice time (ms) when the step started, for the time accounting. */
  base: number;
  /** When the step (or its latest swap) started, in ms since 1970: results after this are its own. */
  since: number;
  /** The practice log's counters when the step (or its latest swap) started. */
  before: Counts;
  /** What it came to, once it's over: "24 changes in a minute (best of 3)". */
  result: string;
}

export interface RoutineDay {
  date: string;
  key: KeyRef;
  steps: StepState[];
  /** The step being practised; steps.length once the routine is over; -1 before it starts. */
  current: number;
  /** The clock is running (false before the start, when paused, and after a reload). */
  running: boolean;
  /** When the clock last ticked (ms, the caller's clock), while it's running. */
  tickAt: number;
  auto: boolean;
}

/** A gap between ticks longer than this isn't counted: the tab was hidden or the computer slept. */
export const MAX_GAP = 5000;

/** Today's routine, not started yet. */
export function planDay(settings: RoutineSettings, date: string): RoutineDay {
  const steps = SLOTS.filter((s) => settings.steps[s.id].on).map(
    (s): StepState => ({ slot: s.id, use: settings.steps[s.id].use, minutes: settings.steps[s.id].minutes, status: 'todo', elapsed: 0, base: 0, since: 0, before: {}, result: '' }),
  );
  return { date, key: keyOfDay(date), steps, current: -1, running: false, tickAt: 0, auto: settings.auto };
}

/** Read a saved day back, or null if it isn't today's or doesn't make sense. */
export function restoreDay(raw: unknown, date: string): RoutineDay | null {
  const d = raw as RoutineDay | null;
  if (!d || typeof d !== 'object' || d.date !== date || !Array.isArray(d.steps) || !d.steps.length) return null;
  if (!d.steps.every((s) => SLOTS.some((x) => x.id === s.slot && x.uses.includes(s.use)) && Number.isFinite(s.elapsed) && s.minutes > 0)) return null;
  const current = Number.isInteger(d.current) ? Math.max(-1, Math.min(d.steps.length, d.current)) : -1;
  // After a reload the clock waits for you.
  return { ...d, key: keyOfDay(date), current, running: false, tickAt: 0, auto: d.auto !== false };
}

export const started = (d: RoutineDay) => d.current >= 0;
export const finished = (d: RoutineDay) => d.current >= d.steps.length;
export const activeStep = (d: RoutineDay): StepState | null => (d.current >= 0 && d.current < d.steps.length ? d.steps[d.current] : null);

/** Advance the clock to `now`: the active step gains the time since the last tick (gaps over MAX_GAP don't count). */
export function tick(d: RoutineDay, now: number) {
  const step = activeStep(d);
  if (d.running && step) step.elapsed += Math.max(0, Math.min(MAX_GAP, now - d.tickAt));
  d.tickAt = d.running ? now : 0;
}

export function pause(d: RoutineDay, now: number) {
  tick(d, now);
  d.running = false;
  d.tickAt = 0;
}

export function resume(d: RoutineDay, now: number) {
  if (!activeStep(d)) return;
  d.running = true;
  d.tickAt = now;
}

/** What the app knows when a step starts: the clock, the day's practice time, the log's counters. */
export interface StepStart {
  now: number;
  /** ms since 1970, for results that carry a time (solo reviews). */
  wall: number;
  today: number;
  before: Counts;
}

function begin(d: RoutineDay, i: number, at: StepStart) {
  d.current = i;
  if (i >= d.steps.length) {
    d.running = false;
    d.tickAt = 0;
    return;
  }
  const s = d.steps[i];
  Object.assign(s, { status: 'active', base: at.today, since: at.wall, before: at.before });
  d.running = true;
  d.tickAt = at.now;
}

/** Start the routine at its first step. */
export function startDay(d: RoutineDay, at: StepStart) {
  if (!started(d)) begin(d, 0, at);
}

/**
 * The active step is over (done, or skipped) with this result; the next one starts. Returns the
 * new active step, or null when that was the last.
 */
export function advance(d: RoutineDay, how: 'done' | 'skipped', result: string, at: StepStart): StepState | null {
  const step = activeStep(d);
  if (!step) return null;
  tick(d, at.now);
  step.status = how;
  step.result = result;
  begin(d, d.current + 1, at);
  return activeStep(d);
}

/** The exercise a step would swap to, or null if its slot has no other. */
export function nextUse(step: StepState): Activity | null {
  const uses = SLOTS.find((s) => s.id === step.slot)?.uses ?? [];
  return uses.length < 2 ? null : uses[(uses.indexOf(step.use) + 1) % uses.length];
}

/** The slot's next exercise for today's step (the active one by default). Returns the new one, or null if there's no other. */
export function swap(d: RoutineDay, at: StepStart, i = d.current): Activity | null {
  const step = d.steps[i];
  const use = step && nextUse(step);
  if (!use || step.status === 'done' || step.status === 'skipped') return null;
  step.use = use;
  // Results count afresh for the new exercise; the time stays with the step.
  if (step.status === 'active') Object.assign(step, { since: at.wall, before: at.before });
  return step.use;
}

/** Can the active step be swapped for another exercise? */
export const canSwap = (step: StepState | null) => !!step && nextUse(step) !== null;

export const stepMs = (s: StepState) => s.minutes * 60_000;
/** The active step's time is up. */
export const timeUp = (d: RoutineDay) => {
  const s = activeStep(d);
  return !!s && s.elapsed >= stepMs(s);
};

/** Minutes planned, and milliseconds spent so far. */
export const plannedMinutes = (d: RoutineDay) => d.steps.reduce((a, s) => a + s.minutes, 0);
export const spentMs = (d: RoutineDay) => d.steps.reduce((a, s) => a + s.elapsed, 0);

// ---------------------------------------------------------------------------------------------
// Time accounting

/**
 * How much of a step's time the practice log still lacks. Exercises log their own time (playback,
 * each finished minute of changes); the routine tops it up to the step's clock, so a step adds
 * max(its clock, what the exercises logged) to the day, never both.
 *
 * `today` is the day's practice time now, `base` what it was when the step started.
 */
export const owed = (elapsed: number, today: number, base: number) => Math.max(0, elapsed - Math.max(0, today - base));

// ---------------------------------------------------------------------------------------------
// Results

/** What a counter rose by since the step started. */
export const delta = (before: Counts, after: Counts, k: string) => Math.max(0, (after[k] ?? 0) - (before[k] ?? 0));

const pct = (a: number, b: number) => `${Math.round((a / Math.max(1, b)) * 100)}%`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A step's result in words, from the log's counters before and after it (and the step's extras). */
export function resultText(use: Activity, before: Counts, after: Counts): string {
  const d = (k: string) => delta(before, after, k);
  switch (use) {
    case 'scales':
    case 'licks':
    case 'strum':
      return after.speed ? `top speed ${after.speed}%${after.bpm ? ` (♩${after.bpm})` : ''}` : 'no full passes';
    case 'drill':
      return d('asked') ? `${d('solved')} of ${d('asked')} answered, ${pct(d('found'), d('found') + d('wrong'))} accuracy` : 'no questions answered';
    case 'changes':
      return d('rounds') ? `${plural(d('rounds'), 'minute')}, best ${after.best} changes` : 'no full minutes';
    case 'targets':
      return d('hits') + d('misses') ? `${d('hits')} of ${d('hits') + d('misses')} chord changes landed (${pct(d('hits'), d('hits') + d('misses'))})` : 'no chord changes played';
    case 'echo':
      return d('rounds') ? `${d('echoed')} of ${d('rounds')} calls echoed` : 'no calls answered';
    case 'solo':
      return after.notes ? `${plural(after.notes, 'note')}, ${pct(after.inScale, after.notes)} in the scale${after.strong ? `, ${pct(after.strongTones, after.strong)} chord tones on strong beats` : ''}` : 'no take reviewed';
  }
}
