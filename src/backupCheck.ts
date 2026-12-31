import { SCALES } from './scales';

// What a backup file may put in storage. The rest of the app trusts what it saved itself, and puts
// its numbers and dates straight into the page, so a file from anywhere is checked against these
// rules first: a value of the wrong kind is left out, and never reaches storage.

/** Marks a value that breaks its rule. */
const BAD = Symbol('bad');
/** Returns the value, cleaned, or BAD. `drop` reports something left out along the way. */
type Rule = (v: unknown, drop: () => void) => unknown;

const when =
  (ok: (v: unknown) => boolean): Rule =>
  (v) =>
    ok(v) ? v : BAD;
const num = when((v) => typeof v === 'number' && Number.isFinite(v));
/** Bars, tracks and strings: whole, from 0. */
const index = when((v) => Number.isSafeInteger(v) && (v as number) >= 0);
const bool = when((v) => typeof v === 'boolean');
/** Free text. Whatever shows it has to escape it. */
const text = when((v) => typeof v === 'string');
const nil = when((v) => v === null);
const oneOf = (...values: unknown[]) => when((v) => values.includes(v));

const either =
  (...rules: Rule[]): Rule =>
  (v, drop) => {
    for (const rule of rules) {
      const out = rule(v, drop);
      if (out !== BAD) return out;
    }
    return BAD;
  };

/** A list, without the items that break the rule. */
const list =
  (item: Rule): Rule =>
  (v, drop) => {
    if (!Array.isArray(v)) return BAD;
    return v.flatMap((x) => {
      const out = item(x, drop);
      if (out !== BAD) return [out];
      drop();
      return [];
    });
  };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** An object used as a table: entries whose key or value breaks its rule are left out. */
const table =
  (key: RegExp, value: Rule): Rule =>
  (v, drop) => {
    if (!isObject(v)) return BAD;
    const kept = Object.entries(v).flatMap(([k, x]) => {
      const out = key.test(k) && k !== '__proto__' ? value(x, drop) : BAD;
      if (out !== BAD) return [[k, out]];
      drop();
      return [];
    });
    return Object.fromEntries(kept);
  };

/** A table with at least one entry left: Progress expects a day for every passage and chord pair. */
const filled =
  (rule: Rule): Rule =>
  (v, drop) => {
    const out = rule(v, drop);
    return isObject(out) && Object.keys(out).length ? out : BAD;
  };

/** An object with these fields. Unknown ones are left out; it's BAD if one is missing or wrong. */
const record =
  (fields: Record<string, Rule>, optional: Record<string, Rule> = {}): Rule =>
  (v, drop) => {
    if (!isObject(v)) return BAD;
    const out: Record<string, unknown> = {};
    for (const [k, rule] of Object.entries(fields)) {
      const x = Object.hasOwn(v, k) ? rule(v[k], drop) : BAD;
      if (x === BAD) return BAD;
      out[k] = x;
    }
    return Object.assign(out, some(optional)(v, drop));
  };

/** An object that may have any of these fields: a wrong one is left out, so its default applies. */
const some =
  (fields: Record<string, Rule>): Rule =>
  (v, drop) => {
    if (!isObject(v)) return BAD;
    const out: Record<string, unknown> = {};
    for (const [k, rule] of Object.entries(fields)) {
      if (!Object.hasOwn(v, k)) continue;
      const x = rule(v[k], drop);
      if (x === BAD) drop();
      else out[k] = x;
    }
    return out;
  };

const ANY = /^/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const INDEX = /^\d{1,6}$/;
const BAR_RANGE = /^\d{1,6}-\d{1,6}$/;

const counts = (...names: string[]) => record(Object.fromEntries(names.map((n) => [n, num])));
const byDay = (value: Rule) => table(DAY, value);
const bars = record({ start: index, end: index });
const scale = record({ root: either(index, oneOf('auto', null)), type: oneOf(...Object.keys(SCALES)), pos: num }, { system: oneOf('box', 'caged', '3nps') });

const pedal = record({ key: text, action: oneOf('none', 'playpause', 'restart', 'prev', 'next', 'loop', 'nextchunk', 'slower', 'faster') });
const prefs = some({
  zoom: num,
  view: oneOf('default', 'tab', 'score'),
  layout: oneOf('page', 'horizontal'),
  sheet: oneOf('match', 'paper', 'sepia', 'night'),
  // In backups from before the sheet matched the page.
  theme: oneOf('paper', 'sepia', 'night'),
  fretboard: bool,
  fbLabels: oneOf('notes', 'frets', 'intervals'),
  lefty: bool,
  stringColors: bool,
  overview: bool,
  volume: num,
  metronome: bool,
  countIn: bool,
  drawer: oneOf('none', 'tracks', 'practice', 'song'),
  sidebar: bool,
  tone: oneOf('studio', 'basic'),
  chords: bool,
  follow: bool,
  appTheme: oneOf('auto', 'dark', 'light'),
  seenTips: bool,
  dailyGoal: num,
  pedals: record({ left: pedal, right: pedal }),
  waitInput: oneOf('mic', 'midi'),
  waitChords: oneOf('full', 'any'),
  audioOutput: oneOf('direct', 'element'),
  practice: text,
  waitFor: oneOf('notes', 'tones', 'thirds'),
  chordTones: record({ practice: bool, songs: bool }),
  neckLimit: record({ mode: oneOf('none', 'string', 'strings23', 'three', 'five'), string: index, notes: list(index) }),
  freeScale: scale,
  changesRecent: list(text),
  routine: either(nil, record({ steps: table(ANY, record({ on: bool, minutes: num, use: text })), auto: bool })),
  keyChords: oneOf('triads', 'sevenths', 'ninths'),
});

const song = some({
  speed: num,
  pitch: num,
  visible: list(index),
  mixer: table(INDEX, record({ mute: bool, solo: bool, vol: num })),
  loop: either(nil, bars),
  bar: index,
  loops: list(record({ start: index, end: index, name: text })),
  notes: list(record({ id: text, bar: index, text })),
  retab: table(INDEX, list(index)),
  sections: list(record({ bar: index, name: text })),
  scale,
  fingering: table(INDEX, record({ fingering: either(record({ mode: oneOf('position'), fret: num }), record({ mode: oneOf('compact') })), bars: either(nil, bars) })),
});

const soloReviews = list(
  record({
    at: num,
    scale: text,
    notes: num,
    inScale: num,
    strong: num,
    strongTones: num,
    unused: list(text),
    shape: text,
    observations: list(text),
    heat: list(record({ string: index, fret: index, count: num })),
    exact: bool,
  }),
);

const routineDay = record({
  date: when((v) => typeof v === 'string' && DAY.test(v)),
  key: record({ tonic: num, mode: oneOf('major', 'minor') }),
  steps: list(
    record({ slot: text, use: text, minutes: num, status: oneOf('todo', 'active', 'done', 'skipped'), elapsed: num, base: num, since: num, before: table(ANY, num), result: text }),
  ),
  current: num,
  running: bool,
  tickAt: num,
  auto: bool,
});

/** The rule for everything the app saves, by its key in storage. */
const RULES: Record<string, Rule> = {
  'woodshed.prefs': prefs,
  'woodshed.meta': table(ANY, record({ title: text, artist: text, tracks: num, bars: num, key: text })),
  'woodshed.log': some({ days: byDay(table(ANY, num)), titles: table(ANY, text) }),
  'woodshed.drills': byDay(counts('asked', 'solved', 'found', 'wrong')),
  'woodshed.echoes': byDay(counts('rounds', 'echoed', 'notes', 'of', 'wrong')),
  'woodshed.changes': table(ANY, filled(byDay(counts('rounds', 'best', 'total')))),
  'woodshed.solos': byDay(counts('takes', 'notes', 'inScale', 'strong', 'strongTones')),
  'woodshed.routine': routineDay,
};
/** The same for what's saved per song: the song's own key follows the prefix. */
const SONG_RULES: [string, Rule][] = [
  ['woodshed.song.', song],
  ['woodshed.passages.', table(BAR_RANGE, filled(byDay(counts('best', 'passes'))))],
  ['woodshed.targets.', byDay(some({ tones: counts('hits', 'misses', 'best'), thirds: counts('hits', 'misses', 'best') }))],
  ['woodshed.solos.', soloReviews],
];

const ruleFor = (key: string) => (Object.hasOwn(RULES, key) ? RULES[key] : SONG_RULES.find(([prefix]) => key.startsWith(prefix))?.[1]);

/** Check one stored value from a backup: what's safe to keep (undefined if nothing is), and whether anything was wrong. */
export function checkEntry(key: string, value: unknown): { value: unknown; damaged: boolean } {
  let damaged = false;
  const out = ruleFor(key)?.(value, () => (damaged = true)) ?? BAD;
  return out === BAD ? { value: undefined, damaged: true } : { value: out, damaged };
}
