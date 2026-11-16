// Licks by scale degree (roadmap #13): a small library of short phrases written as degrees of a
// scale (5–♭7–R…) with a rhythm, so each one can be played in any key and in any shape of the scale.
// All of them are plain, generic vocabulary (walk-ups, bends to the 5th, the ♭3–3 hammer-on…), not
// transcriptions of anyone's solo. Pure: degrees in, frets and beats out.
//
// A lick's notes are tokens, one per event of its rhythm rows (see `gridBeats` in ./song):
//   degree   R (or 1), ♭2, 2, ♭3, 3, 4, ♭5, 5, ♭6, 6, ♭7, 7, counted up from the root
//   octave   ' an octave up, , an octave down (from the root the lick is anchored on)
//   then     ^1 / ^2 bend up a half / whole step, h hammer-on or pull-off to the next note,
//            / slide to the next note, ~ vibrato
// For example "4^2 ♭3 R ♭7,~": bend the 4th up to the 5th, then ♭3, the root, and the ♭7 below it
// with vibrato.
import type { EchoNote } from '../echo';
import { SCALES, type ScaleShape, type ScaleType } from '../scales';
import { type BeatSpec, gridBeats, gridEvents, STANDARD } from './song';

/** The scales licks are written for. */
export type LickScale = 'minorPent' | 'blues' | 'majorPent' | 'major' | 'mixolydian';
export const LICK_SCALES: LickScale[] = ['minorPent', 'blues', 'majorPent', 'major', 'mixolydian'];

export interface Lick {
  id: string;
  name: string;
  /** The scale it's written in. */
  scale: LickScale;
  /** One rhythm row per bar (8 steps = eighths, 16 = sixteenths, 12 = triplets). */
  rhythm: string[];
  /** One token per event of the rhythm (see above). */
  notes: string;
}

export const LICKS: Lick[] = [
  // Minor pentatonic
  { id: 'walkup', name: 'Walk up from the 5th', scale: 'minorPent', rhythm: ['xxxxxxx.'], notes: "5, ♭7, R ♭3 4 ♭3 R~" },
  { id: 'bend5', name: 'Bend to the 5th', scale: 'minorPent', rhythm: ['x...x.x.x.......'], notes: '4^2 ♭3 R ♭7,~' },
  { id: 'hammer', name: 'Hammer and pull', scale: 'minorPent', rhythm: ['x.xxxx..'], notes: 'R ♭3h 4h ♭3 R~' },
  { id: 'slide5', name: 'Slide into the 5th', scale: 'minorPent', rhythm: ['xx.xx...'], notes: "4/ 5 ♭7 R'~" },
  { id: 'roll', name: 'Triplet roll down', scale: 'minorPent', rhythm: ['xxxxxxxxxx..'], notes: "R' ♭7 5 ♭7 5 4 5 4 ♭3 R~" },
  { id: 'descend', name: 'Down the box and home', scale: 'minorPent', rhythm: ['xxxxxxxx', 'x.x.x...'], notes: "R' ♭7 5 4 ♭3 4 ♭3 R 5, ♭7, R~" },
  // Blues
  { id: 'bluenote', name: 'Through the blue note', scale: 'blues', rhythm: ['x.xxxxx.'], notes: '♭3 4 ♭5 4 ♭3 R~' },
  { id: 'curl', name: 'Curl the ♭3', scale: 'blues', rhythm: ['x..x..x.....'], notes: '♭3^1 R ♭7,~' },
  { id: 'shuffle', name: 'Shuffle up to the 5th', scale: 'blues', rhythm: ['x.xx.xx.xx..', 'x.x...x.....'], notes: 'R ♭3 R ♭3 4 ♭5 5 ♭5 4 R~' },
  // Major pentatonic
  { id: 'slide3', name: 'Slide to the 3rd', scale: 'majorPent', rhythm: ['xxx.x.x.'], notes: '2/ 3 R 6, R~' },
  { id: 'hammer3', name: '♭3 to 3 hammer-on', scale: 'majorPent', rhythm: ['x.x.xx..'], notes: '6, R ♭3h 3~' },
  { id: 'bend3', name: 'Bend the 2nd to the 3rd', scale: 'majorPent', rhythm: ['x...x.x.'], notes: '2^2 R 6,~' },
  { id: 'run', name: 'Major pentatonic run', scale: 'majorPent', rhythm: ['xxxxxxxx', 'x.x.x...'], notes: 'R 2 3 5 6 5 3 2 3 2 R~' },
  // Major
  { id: 'step3', name: 'Step up to the 3rd', scale: 'major', rhythm: ['xxxxxx..'], notes: '5, 6, 7, R 2 3~' },
  { id: 'arp', name: 'Arpeggio and back', scale: 'major', rhythm: ['xxxxxxx.'], notes: "R 3 5 7 R' 5 3~" },
  // Mixolydian
  { id: 'dom7', name: 'Dominant line', scale: 'mixolydian', rhythm: ['xxxxxxx.'], notes: '3 5 6 ♭7 6 5 3~' },
  { id: 'slide7', name: 'Slide to the ♭7', scale: 'mixolydian', rhythm: ['x.xx.x..', 'x.x.x...'], notes: "5 6/ ♭7 R' ♭7 6 5~" },
  { id: 'bend2', name: 'Bend into the 3rd', scale: 'mixolydian', rhythm: ['x.x.x...'], notes: '2^2 R ♭7,~' },
];

/**
 * The licks that suit a scale: its own, plus the pentatonic ones it contains (minor pentatonic
 * licks work in the blues scale, major pentatonic ones in major and Mixolydian).
 */
export function licksFor(scale: LickScale): Lick[] {
  const also: Partial<Record<LickScale, LickScale>> = { blues: 'minorPent', major: 'majorPent', mixolydian: 'majorPent' };
  return LICKS.filter((l) => l.scale === scale || l.scale === also[scale]);
}

export const lickById = (id: string) => LICKS.find((l) => l.id === id) ?? null;

export const lickBarCount = (l: Pick<Lick, 'rhythm'>) => l.rhythm.length;

// ---------------------------------------------------------------------------------------------
// Reading a lick

const DEGREE_SEMIS: Record<string, number> = { R: 0, 1: 0, '♭2': 1, 2: 2, '♭3': 3, 3: 4, 4: 5, '♭5': 6, 5: 7, '♭6': 8, 6: 9, '♭7': 10, 7: 11 };
/** Degree names by semitones above the root (the ♭5 of the blues scale, not ♯4). */
export const DEGREE_NAMES = ['R', '♭2', '2', '♭3', '3', '4', '♭5', '5', '♭6', '6', '♭7', '7'];

export interface LickNote {
  /** Semitones from the anchor root (negative = below it). */
  semis: number;
  /** Semitones it's bent up (0, 1 or 2). */
  bend: number;
  /** Joined to the next note: a hammer-on / pull-off, or a slide. */
  link: 'h' | 'sl' | null;
  vibrato: boolean;
}

/** One token: "♭7,", "4^2", "♭3h", "R'~". Throws on anything else. */
export function parseToken(token: string): LickNote {
  const m = /^(R|1|[♭b♯#]?[2-7])([',]*)((?:\^[12]|h|\/|~)*)$/.exec(token.trim());
  if (!m) throw new Error(`Can't read the lick note “${token}”`);
  const degree = m[1].replace(/^b/, '♭').replace(/^[♯#]4/, '♭5');
  if (!(degree in DEGREE_SEMIS)) throw new Error(`Can't read the degree “${m[1]}”`);
  const octave = [...m[2]].reduce((o, c) => o + (c === "'" ? 1 : -1), 0);
  const fx = m[3];
  const bend = /\^([12])/.exec(fx);
  return {
    semis: DEGREE_SEMIS[degree] + octave * 12,
    bend: bend ? Number(bend[1]) : 0,
    link: fx.includes('h') ? 'h' : fx.includes('/') ? 'sl' : null,
    vibrato: fx.includes('~'),
  };
}

/** A lick's notes, in order. */
export const lickNotes = (l: Pick<Lick, 'notes'>) => l.notes.trim().split(/\s+/).map(parseToken);

/** Events (notes) its rhythm rows have: should equal the number of tokens. */
export const rhythmEvents = (l: Pick<Lick, 'rhythm'>) => l.rhythm.reduce((n, row) => n + gridEvents(row).filter((e) => e.cell !== '-').length, 0);

/** A token for a pitch `semis` from the root (the inverse of `parseToken`, without effects). */
export function degreeToken(semis: number): string {
  const octave = Math.floor(semis / 12);
  return DEGREE_NAMES[((semis % 12) + 12) % 12] + (octave > 0 ? "'".repeat(octave) : ','.repeat(-octave));
}

// ---------------------------------------------------------------------------------------------
// Fingering a lick in a scale shape

export interface PlacedNote extends LickNote {
  /** 0 = highest string. */
  string: number;
  fret: number;
  /** The fretted pitch (before any bend). */
  midi: number;
}

/** Frets a note outside the shape may sit beyond the shape's window (a chromatic note, a slide's start). */
const REACH = 1;
const MIN_ANCHOR = 28;
const MAX_ANCHOR = 88;

/**
 * Where to play a lick in a shape: each note at the shape's own spot for that pitch when it has
 * one, else (a note from outside the scale, like the ♭3 of a major pentatonic hammer-on) on a
 * string within a fret of the shape. Hammer-ons and slides keep to one string where they can.
 * Tries the root in every octave the shape could hold and keeps the one that fits best.
 * @returns the notes, or null if the lick can't be played in this shape
 */
export function placeLick(notes: LickNote[], shape: Pick<ScaleShape, 'notes' | 'window'>, root: number, opts: { anchor?: number; tuning?: number[] } = {}): PlacedNote[] | null {
  const tuning = opts.tuning ?? STANDARD;
  const anchors = opts.anchor !== undefined ? [opts.anchor] : [];
  if (!anchors.length) for (let a = MIN_ANCHOR; a <= MAX_ANCHOR; a++) if ((((a - root) % 12) + 12) % 12 === 0) anchors.push(a);
  let best: { placed: PlacedNote[]; cost: number } | null = null;
  for (const anchor of anchors) {
    const placed: PlacedNote[] = [];
    let cost = 0;
    for (const n of notes) {
      const midi = anchor + n.semis;
      const prev = placed[placed.length - 1];
      let pick: { string: number; fret: number; cost: number } | null = null;
      tuning.forEach((open, string) => {
        const fret = midi - open;
        if (fret < 0 || fret > 24) return;
        const own = shape.notes.some((s) => s.string === string && s.fret === fret);
        const out = Math.max(0, shape.window[0] - fret, fret - shape.window[1]);
        if (!own && out > REACH) return;
        let c = own ? 0 : 2 + 4 * out;
        if (prev?.link && prev.string !== string) c += 6;
        if (!pick || c < pick.cost) pick = { string, fret, cost: c };
      });
      if (!pick) {
        cost = Infinity;
        break;
      }
      const p = pick as { string: number; fret: number; cost: number };
      placed.push({ ...n, string: p.string, fret: p.fret, midi });
      cost += p.cost;
    }
    if (cost < (best?.cost ?? Infinity)) best = { placed, cost };
  }
  if (!best) return null;
  // A hammer-on or slide across strings can't be played as one: play the two notes plainly.
  return best.placed.map((n, i) => (n.link && best!.placed[i + 1]?.string !== n.string ? { ...n, link: null } : n));
}

/** A lick's bars as tab: its rhythm with the placed notes and their effects. */
export function lickBars(l: Pick<Lick, 'rhythm'>, placed: PlacedNote[], ticksPerBar: number): BeatSpec[][] {
  let i = 0;
  return l.rhythm.map((row) =>
    gridBeats(row, ticksPerBar, () => {
      const n = placed[i++];
      if (!n) return { notes: [] };
      const fx = [...(n.bend ? [`b (0 ${n.bend * 2})`] : []), ...(n.link ? [n.link] : []), ...(n.vibrato ? ['v'] : [])];
      return { notes: [{ fret: n.fret, string: n.string + 1, ...(fx.length ? { fx } : {}) }] };
    }),
  );
}

const mod12 = (n: number) => ((n % 12) + 12) % 12;

/**
 * The pitches you'd hear, for checking an echo: a bend is heard at the pitch it's bent to, and the
 * notes a bend or slide passes through on the way don't count as wrong.
 */
export function echoNotes(placed: PlacedNote[]): EchoNote[] {
  return placed.map((n, i) => {
    const prev = placed[i - 1];
    const sounding = n.midi + n.bend;
    const passing: number[] = [];
    for (let m = n.midi; m < sounding; m++) passing.push(mod12(m));
    if (prev?.link === 'sl') {
      const from = prev.midi + prev.bend;
      for (let m = Math.min(from, sounding) + 1; m < Math.max(from, sounding); m++) passing.push(mod12(m));
    }
    return { pc: mod12(sounding), midi: sounding, passing };
  });
}

// ---------------------------------------------------------------------------------------------
// Phrases made up from the scale (for call and response)

/** A small, repeatable random number generator (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LAST_BARS = ['xxx.x...', 'x.xxx...', 'xx.xx...', 'x.x.xx..', 'xxxxx...', 'x..x.x..'];
const FIRST_BARS = ['x.x.x.x.', 'xxx.x.x.', 'x.xxx.x.', 'xx.xx.xx', 'x..xx.x.'];

/**
 * A short phrase in a shape: a simple rhythm, starting on a chord tone of the root chord, moving
 * mostly by step through the shape's notes and ending on the root or the 5th, held with vibrato.
 * Returned as a lick (degrees from the anchor root), so it's fingered and written like one.
 */
export function makePhrase(shape: Pick<ScaleShape, 'notes'>, root: number, scale: ScaleType, bars: 1 | 2, rng: () => number): Lick & { anchor: number } {
  const pick = <T,>(list: T[]) => list[Math.floor(rng() * list.length) % list.length];
  const rhythm = bars === 2 ? [pick(FIRST_BARS), pick(LAST_BARS)] : [pick(LAST_BARS)];
  const count = rhythmEvents({ rhythm });
  const up = [...shape.notes].sort((a, b) => a.midi - b.midi);
  const third = SCALES[scale].family === 'minor' ? 3 : 4;
  const isChordTone = (m: number) => [0, third, 7].includes(mod12(m - root));
  const middle = up.map((_, i) => i).filter((i) => i >= up.length / 4 && i <= (up.length * 3) / 4 && isChordTone(up[i].midi));
  let at = middle.length ? pick(middle) : Math.floor(up.length / 2);
  const path = [at];
  // A line keeps going one way for a while (mostly by step), turning now and then or at the edge.
  let dir = rng() < 0.5 ? -1 : 1;
  while (path.length < count) {
    if (rng() < 0.3) dir = -dir;
    let next = at + dir * (rng() < 0.75 ? 1 : 2);
    if (next < 0 || next >= up.length) {
      dir = -dir;
      next = at + dir;
    }
    at = Math.max(0, Math.min(up.length - 1, next));
    path.push(at);
  }
  // Land on the nearest root (or 5th) to where the walk ended.
  const homes = up.map((_, i) => i).filter((i) => mod12(up[i].midi - root) === 0 || mod12(up[i].midi - root) === 7);
  if (homes.length) {
    const roots = homes.filter((i) => mod12(up[i].midi - root) === 0);
    const near = (list: number[]) => list.reduce((b, i) => (Math.abs(i - at) < Math.abs(b - at) ? i : b), list[0]);
    path[path.length - 1] = roots.length && Math.abs(near(roots) - at) <= 2 ? near(roots) : near(homes);
    // No note twice in a row at the end.
    if (path.length > 1 && path[path.length - 2] === path[path.length - 1]) path[path.length - 2] = Math.max(0, Math.min(up.length - 1, path[path.length - 1] + (path[path.length - 1] > 0 ? -1 : 1)));
  }
  const anchor = up[0].midi - mod12(up[0].midi - root);
  const notes = path.map((i, k) => degreeToken(up[i].midi - anchor) + (k === path.length - 1 ? '~' : '')).join(' ');
  return { id: 'phrase', name: 'Made-up phrase', scale: scale as LickScale, rhythm, notes, anchor };
}
