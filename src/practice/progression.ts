// The chord progression exercise (roadmap #2, #3, #8): numerals in a key become a rhythm guitar part
// with chord diagrams, and optionally a backing band (drums and bass) with an empty lead track for
// you to improvise on.
import { chordName, type ChordSymbol, fromNumeral, type KeyRef, progressionChords, splitProgression } from '../numerals';
import { keyName } from '../scales';
import { type BeatSpec, BASS, barTicks, type ChordDef, DRUMS_PROGRAM, gridBeats, gridCells, type PartSpec, type SongSpec, STANDARD } from './song';
import { BACKINGS, type Backing, backingById, DRUM_NOTES, type Drum, STRUMS, strumById } from './styles';
import { type ExerciseType, type Field, intIn, type KeyChord, keyField, oneOf, tempoField, TEMPO } from './types';
import { type Voicing, VOICINGS, type VoicingStyle, position, voiceChord, voicingPitches } from './voicings';

export type ProgressionSettings = {
  key: number;
  mode: 'major' | 'minor';
  progression: string;
  barsPerChord: number;
  voicing: VoicingStyle;
  strum: string;
  /** A backing style's id, or 'none' for the chord part on its own. */
  backing: string;
  tempo: number;
};

export const PRESETS: { id: string; label: string; text: string; mode: 'major' | 'minor' }[] = [
  { id: 'pop', label: 'I–V–vi–IV', text: 'I–V–vi–IV', mode: 'major' },
  { id: 'three', label: 'I–IV–V', text: 'I–IV–V', mode: 'major' },
  { id: 'blues', label: '12-bar blues', text: 'I7 I7 I7 I7 IV7 IV7 I7 I7 V7 IV7 I7 V7', mode: 'major' },
  { id: 'jazz', label: 'ii–V–I', text: 'ii7–V7–Imaj7', mode: 'major' },
  { id: 'aeolian', label: 'i–♭VII–♭VI', text: 'i–♭VII–♭VI', mode: 'minor' },
  { id: 'andalusian', label: 'Andalusian cadence', text: 'i–♭VII–♭VI–V', mode: 'minor' },
];

const BARS_PER_CHORD = [1, 2, 4] as const;
const MAX_CHORDS = 32;

/**
 * A progression written one way, however it was typed: "I-V-vi-IV", "I V vi IV" → "I–V–vi–IV",
 * "i bVII #iv°" → "i–♭VII–♯iv°". Settings keep it like this, so both spellings are one exercise.
 */
export const canonicalProgression = (text: string) =>
  splitProgression(text)
    .map((n) => n.replace(/(^|\/)b(?=[IViv])/g, '$1♭').replace(/(^|\/)#(?=[IViv])/g, '$1♯'))
    .join('–');

const sameProgression = (a: string, b: string) => canonicalProgression(a) === canonicalProgression(b);

const presetFor = (text: string) => PRESETS.find((p) => sameProgression(p.text, text));

const DEFAULTS: ProgressionSettings = {
  key: 7,
  mode: 'major',
  progression: 'I–V–vi–IV',
  barsPerChord: 1,
  voicing: 'open',
  strum: 'eighths',
  backing: 'rock',
  tempo: 100,
};

const select = (id: keyof ProgressionSettings & string, label: string, options: { value: string; label: string }[]): Field<ProgressionSettings> => ({
  id,
  label,
  kind: 'select',
  options,
  get: (s) => String(s[id]),
  set: (s, v) => ({ ...s, [id]: typeof DEFAULTS[id] === 'number' ? Number(v) : v }),
});

const fields: Field<ProgressionSettings>[] = [
  keyField(),
  {
    id: 'preset',
    label: 'Common progressions',
    kind: 'select',
    options: [...PRESETS.map((p) => ({ value: p.id, label: p.label })), { value: 'custom', label: 'Your own (type it below)' }],
    get: (s) => presetFor(s.progression)?.id ?? 'custom',
    set: (s, v) => {
      const p = PRESETS.find((x) => x.id === v);
      return p ? { ...s, progression: p.text, mode: p.mode } : s;
    },
  },
  {
    id: 'progression',
    label: 'Progression',
    kind: 'text',
    placeholder: 'I–V–vi–IV',
    get: (s) => s.progression,
    set: (s, v) => ({ ...s, progression: v }),
  },
  select('barsPerChord', 'Bars per chord', BARS_PER_CHORD.map((n) => ({ value: String(n), label: String(n) }))),
  select('voicing', 'Voicing', VOICINGS.map((v) => ({ value: v.id, label: v.label }))),
  select('strum', 'Strum', STRUMS.map((s) => ({ value: s.id, label: s.label }))),
  {
    ...select('backing', 'Backing', [{ value: 'none', label: 'None: just the chords' }, ...BACKINGS.map((b) => ({ value: b.id, label: b.label }))]),
    // A style comes with its own strum and tempo; change them afterwards if you like.
    set: (s, v) => {
      const b = backingById(v);
      return b ? { ...s, backing: b.id, strum: b.strum, tempo: b.tempo } : { ...s, backing: 'none' };
    },
  },
  tempoField(),
];

function normalize(raw: Record<string, unknown>): ProgressionSettings {
  const text = typeof raw.progression === 'string' ? canonicalProgression(raw.progression.slice(0, 200)) : DEFAULTS.progression;
  return {
    key: intIn(raw.key, 0, 11, DEFAULTS.key),
    mode: oneOf(raw.mode as string, ['major', 'minor'] as const, DEFAULTS.mode),
    progression: text,
    barsPerChord: oneOf(Number(raw.barsPerChord), BARS_PER_CHORD, DEFAULTS.barsPerChord),
    voicing: oneOf(raw.voicing as string, VOICINGS.map((v) => v.id), DEFAULTS.voicing),
    strum: oneOf(raw.strum as string, STRUMS.map((s) => s.id), DEFAULTS.strum),
    backing: oneOf(raw.backing as string, ['none', ...BACKINGS.map((b) => b.id)], DEFAULTS.backing),
    tempo: intIn(raw.tempo, TEMPO.min, TEMPO.max, DEFAULTS.tempo),
  };
}

function problem(s: ProgressionSettings): string {
  const numerals = splitProgression(s.progression);
  if (!numerals.length) return 'Type a progression in Roman numerals, like I–V–vi–IV.';
  if (numerals.length > MAX_CHORDS) return `That's ${numerals.length} chords; ${MAX_CHORDS} is the most one exercise can hold.`;
  const bad = numerals.filter((n) => !fromNumeral(n, keyOf(s)));
  return bad.length ? `Can't read ${bad.map((b) => `“${b}”`).join(', ')}. Use numerals like I, ii, ♭VII, V7 or vii°.` : '';
}

const keyOf = (s: ProgressionSettings): KeyRef => ({ tonic: s.key, mode: s.mode });

/** One voicing per different chord, each near the previous one so the hand stays in one area. */
function voiceAll(chords: ChordSymbol[], style: VoicingStyle) {
  const byChord = new Map<string, Voicing>();
  let near: number | undefined;
  for (const c of chords) {
    const id = `${c.root}:${c.suffix}`;
    if (byChord.has(id)) continue;
    const v = voiceChord(c, style, near);
    byChord.set(id, v);
    near = position(v);
  }
  return (c: ChordSymbol) => byChord.get(`${c.root}:${c.suffix}`)!;
}

/** A chord's strings that sound, lowest first, as alphaTex string numbers (1 = highest). */
const playedStrings = (v: Voicing) =>
  v.frets
    .map((f, i) => ({ fret: f, string: i + 1 }))
    .filter((n) => n.fret >= 0)
    .reverse();

function strumNotes(cell: string, v: Voicing): Pick<BeatSpec, 'notes' | 'brush'> {
  const strings = playedStrings(v);
  if (cell === 'D') return { notes: strings, brush: 'down' };
  if (cell === 'U') return { notes: strings.slice(-4), brush: 'up' };
  if (cell === 'X') return { notes: strings.map((n) => ({ ...n, dead: true })) };
  const n = Number(cell);
  if (n >= 1 && n <= 6) return { notes: [{ ...strings[(n - 1) % strings.length], ring: true }] };
  return { notes: [] };
}

/** Semitones above the chord's root for a bass row cell (see ./styles). */
function bassInterval(cell: string, c: ChordSymbol): number | null {
  const minor = /^m(?!aj)/.test(c.suffix) || c.suffix.startsWith('dim');
  switch (cell) {
    case 'R':
      return 0;
    case '3':
      return c.suffix.startsWith('sus4') ? 5 : c.suffix.startsWith('sus2') ? 2 : minor ? 3 : 4;
    case '5':
      return c.suffix === 'm7♭5' || c.suffix.startsWith('dim') ? 6 : c.suffix.startsWith('aug') ? 8 : 7;
    case '6':
      return 9;
    case '7':
      return c.suffix.includes('maj7') ? 11 : c.suffix === 'dim7' ? 9 : 10;
    case 'b':
      return 10;
    case '8':
      return 12;
  }
  return null;
}

/** Bass root in the lowest octave (E1–D♯2). */
const bassRoot = (pc: number) => 28 + ((pc - 4 + 12) % 12);

/** Where to play a bass pitch: near the root's fret, on the 4-string bass. */
function bassNote(pitch: number, anchor: number) {
  let best: { fret: number; string: number } | null = null;
  BASS.forEach((open, i) => {
    const fret = pitch - open;
    if (fret < 0 || fret > 15) return;
    if (!best || Math.abs(fret - anchor) < Math.abs(best.fret - anchor)) best = { fret, string: i + 1 };
  });
  return best ?? { fret: 0, string: 4 };
}

function bassBar(row: string, c: ChordSymbol, next: ChordSymbol, ticks: number): BeatSpec[] {
  const root = bassRoot(c.root);
  // Play from the A string when the root is high on the E string.
  const anchor = root - 28 > 4 ? root - 33 : root - 28;
  return gridBeats(row, ticks, (cell) => {
    let pitch: number;
    if (cell === 'A') {
      pitch = bassRoot(next.root) - 1;
      if (pitch < 28) pitch += 12;
    } else {
      const i = bassInterval(cell, c);
      if (i === null) return { notes: [] };
      pitch = root + i;
    }
    return { notes: [bassNote(pitch, Math.max(0, anchor))] };
  });
}

function drumBar(style: Backing, ticks: number, crash: boolean): BeatSpec[] {
  const rows = Object.entries(style.drums) as [Drum, string][];
  const steps = gridCells(rows[0][1]).length;
  const hitsAt = (step: number) => rows.filter(([, row]) => gridCells(row)[step] === 'x').map(([d]) => DRUM_NOTES[d]);
  const combined = [...Array(steps).keys()].map((i) => (hitsAt(i).length ? 'x' : '.')).join('');
  return gridBeats(combined, ticks, (_cell, ev) => {
    const notes = hitsAt(ev.start);
    if (crash && ev.start === 0) notes.push(DRUM_NOTES.crash);
    return { notes: notes.map((drum) => ({ drum })) };
  });
}

function build(s: ProgressionSettings): SongSpec {
  const key = keyOf(s);
  const chords = progressionChords(s.progression, key).filter((c): c is ChordSymbol => !!c);
  const voicingOf = voiceAll(chords, s.voicing);
  const nameOf = (c: ChordSymbol) => chordName(voicingOf(c).chord, key);
  const ts: [number, number] = [4, 4];
  const ticks = barTicks(ts);
  const strum = strumById(s.strum);
  const backing = backingById(s.backing);

  // Chord diagrams: one per name, in the order they first appear.
  const defs = new Map<string, ChordDef>();
  for (const c of chords) {
    const v = voicingOf(c);
    if (!defs.has(nameOf(c))) defs.set(nameOf(c), { name: nameOf(c), frets: v.frets, barre: v.barre });
  }

  const rhythm: BeatSpec[][] = [];
  const lead: BeatSpec[][] = [];
  const bass: BeatSpec[][] = [];
  const drums: BeatSpec[][] = [];
  chords.forEach((c, i) => {
    const v = voicingOf(c);
    const next = chords[(i + 1) % chords.length];
    for (let b = 0; b < s.barsPerChord; b++) {
      const bar = gridBeats(strum.row, ticks, (cell) => strumNotes(cell, v));
      if (b === 0) bar[0].chord = nameOf(c);
      rhythm.push(bar);
      if (!backing) continue;
      lead.push([{ notes: [], ticks, chord: b === 0 ? nameOf(c) : undefined }]);
      const last = b === s.barsPerChord - 1;
      bass.push(bassBar(last ? (backing.bassTurn ?? backing.bassRow) : backing.bassRow, c, next, ticks));
      drums.push(drumBar(backing, ticks, rhythm.length === 1));
    }
  });

  const chordDefs = [...defs.values()];
  const parts: PartSpec[] = [];
  if (backing) parts.push({ name: 'Lead (you)', program: 27, tuning: STANDARD, chords: chordDefs, bars: lead });
  parts.push({ name: 'Rhythm guitar', program: backing?.guitar ?? (s.voicing === 'power' ? 29 : 25), tuning: STANDARD, chords: chordDefs, bars: rhythm });
  if (backing) {
    parts.push({ name: 'Bass', program: backing.bass, tuning: BASS, bars: bass, hidden: true });
    parts.push({ name: 'Drums', program: DRUMS_PROGRAM, bars: drums, hidden: true });
  }

  const preset = presetFor(s.progression);
  const voicing = VOICINGS.find((v) => v.id === s.voicing)!.label.toLowerCase();
  return {
    title: `${preset?.id === 'blues' ? preset.label : s.progression} in ${keyName(key)}`,
    subtitle: `${backing ? `${backing.label} backing` : 'Chord part'} · ${voicing} · ${strum.label.toLowerCase()}`,
    artist: 'Tab Trainer practice',
    tempo: s.tempo,
    timeSignature: ts,
    key,
    parts,
  };
}

/** The seven chords of the key (I ii iii IV V vi vii°, or i ii° ♭III iv v ♭VI ♭VII), voiced. */
export function diatonicChords(key: KeyRef, style: VoicingStyle): KeyChord[] {
  const numerals = key.mode === 'major' ? ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'] : ['i', 'ii°', '♭III', 'iv', 'v', '♭VI', '♭VII'];
  const chords = numerals.map((n) => fromNumeral(n, key)!);
  const voicingOf = voiceAll(chords, style);
  return chords.map((c, i) => {
    const v = voicingOf(c);
    return { numeral: numerals[i], name: chordName(v.chord, key), frets: v.frets, barre: v.barre, pitches: voicingPitches(v) };
  });
}

export const progressionExercise: ExerciseType<ProgressionSettings> = {
  id: 'progression',
  label: 'Chord progression',
  defaults: DEFAULTS,
  fields,
  normalize,
  problem,
  build,
  keyChords: (s) => ({ key: keyOf(s), chords: diatonicChords(keyOf(s), s.voicing) }),
};
