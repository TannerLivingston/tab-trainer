import { describe, expect, it } from 'vitest';
import { checkEntry } from '../src/backupCheck';

const DAY = '2026-11-03';
const EVIL = '<img src=x onerror=alert(1)>';

/** One of everything the app saves, as it saves it. */
const SAVED: Record<string, unknown> = {
  'woodshed.prefs': {
    zoom: 100, view: 'tab', layout: 'page', sheet: 'night', drawer: 'practice', theme: 'night', fretboard: true, fbLabels: 'intervals', lefty: false, overview: true, volume: 80,
    metronome: false, countIn: true, sidebar: true, tone: 'studio', chords: false, follow: true, appTheme: 'auto', seenTips: true, dailyGoal: 20,
    pedals: { left: { key: 'PageUp', action: 'restart' }, right: { key: 'PageDown', action: 'playpause' } },
    waitInput: 'midi', waitChords: 'any', audioOutput: 'direct', practice: 'progression:key=C', waitFor: 'thirds', chordTones: { practice: true, songs: false },
    neckLimit: { mode: 'three', string: 2, notes: [0, 4, 7] }, freeScale: { root: 9, type: 'minorPent', pos: 1, system: 'box' }, changesRecent: ['changes:a=C'],
    routine: { steps: { scales: { on: true, minutes: 5, use: 'licks' } }, auto: false }, keyChords: 'ninths',
  },
  'woodshed.meta': { 'My song.gp': { title: 'My song', artist: 'Me', tracks: 2, bars: 40, key: 'woodshed.song.My song' } },
  'woodshed.log': { days: { [DAY]: { 'woodshed.song.a': 61234.5 } }, titles: { 'woodshed.song.a': 'A' } },
  'woodshed.drills': { [DAY]: { asked: 3, solved: 2, found: 5, wrong: 1 } },
  'woodshed.echoes': { [DAY]: { rounds: 3, echoed: 2, notes: 9, of: 12, wrong: 1 } },
  'woodshed.changes': { 'C ↔ G': { [DAY]: { rounds: 2, best: 24, total: 40 } } },
  'woodshed.solos': { [DAY]: { takes: 1, notes: 20, inScale: 18, strong: 6, strongTones: 4 } },
  'woodshed.routine': {
    date: DAY, key: { tonic: 9, mode: 'minor' }, current: 1, running: false, tickAt: 0, auto: true,
    steps: [{ slot: 'scales', use: 'scales', minutes: 5, status: 'done', elapsed: 300000.4, base: 0, since: 1793700000000, before: { speed: 80 }, result: 'Full tempo' }],
  },
  'woodshed.song.A|B|40|2': {
    speed: 85, pitch: -1, visible: [0, 1], mixer: { 1: { mute: true, solo: false, vol: 0.8 } }, loop: { start: 2, end: 5 }, bar: 3,
    loops: [{ start: 2, end: 5, name: 'Riff' }], notes: [{ id: 'k3j2', bar: 4, text: 'Stretch' }], retab: { 0: [64, 59, 55, 50, 45, 38] },
    sections: [{ bar: 8, name: 'Chorus' }], scale: { root: 'auto', type: 'blues', pos: -1 },
    fingering: { 0: { fingering: { mode: 'position', fret: 5 }, bars: { start: 0, end: 3 } }, 1: { fingering: { mode: 'compact' }, bars: null } },
  },
  'woodshed.passages.A|B|40|2': { '2-5': { [DAY]: { best: 85, passes: 3 } } },
  'woodshed.targets.A|B|40|2': { [DAY]: { tones: { hits: 5, misses: 1, best: 4 } } },
  'woodshed.solos.A|B|40|2': [
    {
      at: 1793700000000, scale: 'A minor pentatonic', notes: 20, inScale: 18, strong: 6, strongTones: 4, unused: ['♭7 (G)'], shape: 'Box 1',
      observations: ['Nice'], heat: [{ string: 1, fret: 5, count: 7 }], exact: false,
    },
  ],
};

/** Where free text is allowed (as keys too): whatever shows these escapes them. */
const TEXT = [
  /^woodshed\.prefs\.(practice|changesRecent\.\d+|pedals\.\w+\.key|routine\.steps\.\w+(\.use)?)$/,
  /^woodshed\.meta\.[^/]*$/,
  /^woodshed\.log\.(titles|days\.[\d-]+)\./,
  /^woodshed\.changes\.[^/]*$/,
  /^woodshed\.routine\.steps\.0\.(slot|use|result|before)/,
  /^woodshed\.song\..*\.(loops\.0\.name|notes\.0\.(id|text)|sections\.0\.name)$/,
  /^woodshed\.solos\..*\.0\.(scale|shape|unused\.0|observations\.0)$/,
];

type Path = (string | number)[];
/** Every place in a value: each leaf, and each object's keys. */
function* places(v: unknown, at: Path = []): Generator<{ at: Path; key: boolean }> {
  if (v === null || typeof v !== 'object') return void (yield { at, key: false });
  for (const [k, x] of Object.entries(v)) {
    if (!Array.isArray(v)) yield { at: [...at, k], key: true };
    yield* places(x, [...at, k]);
  }
}
function poison(v: unknown, at: Path, key: boolean): unknown {
  const copy = structuredClone(v) as Record<string, unknown>;
  let o = copy;
  for (const k of at.slice(0, -1)) o = o[k] as Record<string, unknown>;
  const last = at[at.length - 1];
  if (key) {
    o[EVIL] = o[last];
    delete o[last];
  } else o[last] = EVIL;
  return copy;
}

describe('checking a backup', () => {
  it.each(Object.entries(SAVED))('keeps %s exactly as the app saves it', (key, value) => {
    expect(checkEntry(key, value)).toEqual({ value, damaged: false });
  });

  it('lets HTML through only where text belongs, whichever value or key it is hidden in', () => {
    let tried = 0;
    for (const [key, value] of Object.entries(SAVED))
      for (const { at, key: isKey } of places(value)) {
        tried++;
        const where = [key, ...at].join('.');
        const out = JSON.stringify(checkEntry(key, poison(value, at, isKey)).value) ?? '';
        if (!TEXT.some((t) => t.test(where))) expect(out, `${where}${isKey ? ' (key)' : ''}`).not.toContain('<img');
      }
    expect(tried).toBeGreaterThan(200);
  });

  it.each([EVIL, [EVIL], { toString: EVIL }, null, 1e999, true])('takes only numbers for numbers, not %j', (wrong) => {
    const { value, damaged } = checkEntry('woodshed.song.a', { speed: 80, loops: [{ start: wrong, end: 5, name: 'Bad' }, { start: 1, end: 5, name: 'Good' }] });
    expect(value).toEqual({ speed: 80, loops: [{ start: 1, end: 5, name: 'Good' }] });
    expect(damaged).toBe(true);
  });

  it('leaves out what it does not know, and prototype keys', () => {
    expect(checkEntry('woodshed.unknown', { a: 1 }).value).toBeUndefined();
    expect(checkEntry('woodshed.__proto__', {}).value).toBeUndefined();
    expect(checkEntry('woodshed.song.a', { speed: 80, extra: EVIL }).value).toEqual({ speed: 80 });
    const { value } = checkEntry('woodshed.meta', JSON.parse('{"__proto__":{"title":"a","artist":"","tracks":1,"bars":1,"key":"k"}}'));
    expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
    expect(value).toEqual({});
  });

  it('drops a passage or chord pair with no days left, which Progress could not draw', () => {
    const bad = { [EVIL]: { rounds: 1, best: 1, total: 1 } };
    expect(checkEntry('woodshed.changes', { 'C ↔ G': bad, 'C ↔ F': {} }).value).toEqual({});
    expect(checkEntry('woodshed.passages.a', { '0-3': {} }).value).toEqual({});
  });
});
