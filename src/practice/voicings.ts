// Chord voicings for standard tuning: where to put your fingers for a chord, in a given style.
// The shapes are data (./voicingData): open-position chords by name, and movable shapes written as
// the chord degree on each string (CAGED forms, shells, drop-2, drop-3, extended chords, power
// chords), placed here for any root. Triads on the top strings are worked out directly.
//
// `voiceChord` picks one voicing in a style (near the previous chord, so a progression stays in one
// area of the neck), `voicingOptions` lists every alternative for the voicing browser, and a pick
// can be written into an exercise's settings (`fretCode`, `parsePicks`, `writePicks`).
import type { ChordSymbol } from '../numerals';
import { parseChord } from '../numerals';
import { type Degree, FAMILIES, type Family, INVERSIONS, OPEN_SHAPES, QUALITIES, type Template, TEMPLATES } from './voicingData';

export type VoicingStyle = 'open' | 'eShape' | 'aShape' | 'caged' | 'shell' | 'drop2' | 'drop3' | 'triads' | 'power';

export const VOICINGS: { id: VoicingStyle; label: string }[] = [
  { id: 'open', label: 'Open chords' },
  { id: 'eShape', label: 'E-shape barre' },
  { id: 'aShape', label: 'A-shape barre' },
  { id: 'caged', label: 'CAGED shapes' },
  { id: 'shell', label: 'Shell voicings' },
  { id: 'drop2', label: 'Drop-2' },
  { id: 'drop3', label: 'Drop-3' },
  { id: 'triads', label: 'Triads, top strings' },
  { id: 'power', label: 'Power chords' },
];

export interface Voicing {
  /** The chord as voiced: triads and power chords leave notes out, so their name can differ. `bass` is set when the lowest note isn't the root. */
  chord: ChordSymbol;
  /** Fret per string, highest string first (standard tuning); -1 = not played. */
  frets: number[];
  barre: number[];
  family: Family;
  /** What kind of shape, in a few words: "E-shape barre", "drop-2, strings 1–4". */
  label: string;
  /** Stretches over five frets. */
  wide?: boolean;
  /** Set when the style has no shape for the chord: what's played instead ("no open shape · E-shape barre"). */
  note?: string;
  /** The same frets as another family's shape too (the D-shape 7th chord is a drop-2 voicing). */
  also?: { family: Family; label: string }[];
}

/** Standard tuning, highest string first. */
const TUNING = [64, 59, 55, 50, 45, 40];
/** Lowest string first. */
const LOW = [...TUNING].reverse();
const MAX_FRET = 15;
const mod12 = (n: number) => ((n % 12) + 12) % 12;
const bassOf = (c: ChordSymbol) => (c.bass != null && mod12(c.bass) !== mod12(c.root) ? mod12(c.bass) : null);

/** The nearest triad to a chord: what top-string triads and last-resort fallbacks play. */
export function triadOf(suffix: string): string {
  if (suffix === 'm7♭5' || suffix.startsWith('dim')) return 'dim';
  if (suffix.startsWith('aug')) return 'aug';
  if (suffix.startsWith('sus2')) return 'sus2';
  if (suffix.includes('sus') || suffix === '11') return 'sus4';
  if (suffix === '5') return '5';
  return /^m(?!aj)/.test(suffix) ? 'm' : '';
}

/** Semitones above the root for the triads used on the top strings. */
const TRIAD_TONES: Record<string, number[]> = { '': [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7], '5': [0, 7] };

/** Fretted span: highest fretted fret minus lowest (open strings don't count). */
export const span = (frets: number[]) => {
  const f = frets.filter((x) => x > 0);
  return f.length ? Math.max(...f) - Math.min(...f) : 0;
};

/** Average fretted position: how far up the neck a voicing sits. */
export const position = (v: Pick<Voicing, 'frets'>) => {
  const fretted = v.frets.filter((f) => f > 0);
  return fretted.length ? fretted.reduce((a, b) => a + b, 0) / fretted.length : 0;
};

/** MIDI pitches of a voicing, highest string first (-1 where not played). */
export const voicingPitches = (v: Pick<Voicing, 'frets'>) => v.frets.map((f, i) => (f < 0 ? -1 : TUNING[i] + f));

/** One finger across several strings: the lowest fret, on two or more strings, with nothing lower or open between them. */
function barreOf(low: number[]): number[] {
  const fretted = low.filter((f) => f > 0);
  if (!fretted.length) return [];
  const m = Math.min(...fretted);
  const at = low.flatMap((f, i) => (f === m ? [i] : []));
  if (at.length < 2) return [];
  return low.slice(at[0], at[at.length - 1] + 1).every((f) => f >= m) ? [m] : [];
}

/** The string a shape's lowest note is on, as guitarists number them (6 = low E). */
const lowString = (frets: number[]) => 6 - [...frets].reverse().findIndex((f) => f >= 0);
const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

function describe(t: Template, low: number[], barre: number[]): string {
  const played = low.flatMap((f, i) => (f >= 0 ? [6 - i] : []));
  switch (t.family) {
    case 'caged':
      return `${t.form}-shape${barre.length ? ' barre' : ''}`;
    case 'drop2':
      return `drop-2, strings ${played[played.length - 1]}–${played[0]}`;
    case 'power':
      return 'power chord';
    default:
      return `${FAMILIES.find((f) => f.id === t.family)!.label.toLowerCase()}, root on the ${ordinal(played[0])} string`;
  }
}

/**
 * A movable shape placed for a chord: each degree at the fret nearest the root's, at the lowest
 * place on the neck it fits (and twelve frets up too, when the low one rings open strings).
 */
function place(t: Template, chord: ChordSymbol): Voicing[] {
  const quality = QUALITIES[chord.suffix];
  if (!quality) return [];
  const tokens = t.shape.split(' ') as (Degree | 'x')[];
  const intervals = tokens.map((tok) => (tok === 'x' ? null : (quality.tones[tok] ?? NaN)));
  if (intervals.some((i) => Number.isNaN(i))) return [];
  const rootString = tokens.indexOf('R');
  const r0 = mod12(chord.root - LOW[rootString]);
  const out: Voicing[] = [];
  for (const r of [r0, r0 + 12]) {
    const low = intervals.map((iv, i) => {
      if (iv === null) return -1;
      const f = mod12(chord.root + iv - LOW[i]);
      return f + 12 * Math.ceil((r - 5 - f) / 12);
    });
    if (low.some((f, i) => intervals[i] !== null && f < 0) || Math.max(...low) > MAX_FRET) continue;
    if (span(low) > (t.wide ? 4 : 3)) continue;
    if (r > r0 && out.length && !out[0].frets.includes(0)) continue;
    const barre = barreOf(low);
    const bass = mod12(LOW[low.findIndex((f) => f >= 0)] + low.find((f) => f >= 0)!);
    out.push({
      chord: { root: chord.root, suffix: chord.suffix, ...(bass !== chord.root ? { bass } : {}) },
      frets: [...low].reverse(),
      barre,
      family: t.family,
      label: describe(t, low, barre),
      ...(span(low) > 3 ? { wide: true } : {}),
    });
  }
  return out;
}

/** Open-position shapes by chord ("0:", "4:m7", "2:/6"), parsed once. */
const OPEN = new Map<string, Voicing[]>();
for (const entry of OPEN_SHAPES) {
  const [name, code] = entry.split(' ');
  const c = parseChord(name)!;
  const chord: ChordSymbol = { root: c.root, suffix: c.suffix, ...(c.bass !== null ? { bass: c.bass } : {}) };
  const frets = [...code].map((ch) => (ch === 'x' ? -1 : parseInt(ch, 36))).reverse();
  const key = chordKey(chord);
  OPEN.set(key, [...(OPEN.get(key) ?? []), { chord, frets, barre: [], family: 'open', label: 'open' }]);
}

/** Every way to play a triad on the top three strings within a four-fret span, up to fret 15. */
function topStringTriads(root: number, suffix: string): Voicing[] {
  const tones = TRIAD_TONES[suffix].map((i) => mod12(root + i));
  const out: Voicing[] = [];
  const fretsFor = (open: number) => [...Array(MAX_FRET + 1).keys()].filter((f) => tones.includes(mod12(open + f)));
  for (const e of fretsFor(TUNING[0]))
    for (const b of fretsFor(TUNING[1]))
      for (const g of fretsFor(TUNING[2])) {
        const frets = [e, b, g];
        const pcs = new Set(frets.map((f, i) => mod12(TUNING[i] + f)));
        if (pcs.size < tones.length || Math.max(...frets) - Math.min(...frets) > 3) continue;
        // Turned upside down a sus chord is another sus chord (Dsus4 = Gsus2/D) and an augmented one is
        // another augmented one: keep their root lowest so the name stays true.
        const bass = mod12(TUNING[2] + g);
        if ((suffix.startsWith('sus') || suffix === 'aug') && bass !== mod12(root)) continue;
        out.push({
          chord: { root, suffix, ...(bass !== root ? { bass } : {}) },
          frets: [e, b, g, -1, -1, -1],
          barre: [],
          family: 'triads',
          label: bass === root ? 'triad, top strings' : 'triad inversion, top strings',
        });
      }
  return out;
}

/**
 * A slash chord from a voicing of the chord: the bass note added on a string below it (muting any
 * between), when that keeps the shape within reach.
 */
function withBass(v: Voicing, bass: number): Voicing | null {
  const low = [...v.frets].reverse();
  const first = low.findIndex((f) => f >= 0);
  for (let s = first - 1; s >= 0; s--) {
    const base = mod12(bass - LOW[s]);
    for (const f of [base, base + 12]) {
      if (f > MAX_FRET) continue;
      const next = low.map((x, i) => (i === s ? f : x));
      if (span(next) > 3) continue;
      return { ...v, chord: { ...v.chord, bass }, frets: next.reverse(), barre: barreOf(next), label: `${v.label}, bass added` };
    }
  }
  return null;
}

const FAMILY_ORDER = FAMILIES.map((f) => f.id);
const cache = new Map<string, Voicing[]>();

/**
 * Every voicing in the library for this exact chord (all families, no duplicates), lowest on the
 * neck first within each family. A slash chord gets its open shapes, drop-2/drop-3 inversions,
 * triad inversions and voicings with the bass added below.
 */
export function voicingsFor(chord: ChordSymbol): Voicing[] {
  const key = chordKey(chord);
  const hit = cache.get(key);
  if (hit) return hit;
  const bass = bassOf(chord);
  const root = { root: mod12(chord.root), suffix: chord.suffix };
  let found: Voicing[];
  if (bass === null) {
    found = [...(OPEN.get(chordKey(root)) ?? []), ...TEMPLATES.filter((t) => t.for.includes(chord.suffix)).flatMap((t) => place(t, root))];
    if (TRIAD_TONES[chord.suffix] && chord.suffix !== '5') found.push(...topStringTriads(root.root, chord.suffix).filter((v) => v.chord.bass == null));
  } else {
    const inversions = INVERSIONS.filter((t) => t.for.includes(chord.suffix)).flatMap((t) => place(t, root));
    const triads = TRIAD_TONES[chord.suffix] ? topStringTriads(root.root, chord.suffix) : [];
    const added = voicingsFor(root)
      .filter((v) => v.family !== 'triads' && v.family !== 'power')
      .map((v) => withBass(v, bass))
      .filter((v): v is Voicing => !!v);
    found = [...(OPEN.get(key) ?? []), ...inversions, ...triads, ...added].filter((v) => v.chord.bass === bass);
  }
  found = found.map((v) => ({ ...v }));
  const seen = new Map<string, Voicing>();
  const out = found
    .filter((v) => {
      const k = v.frets.join();
      const kept = seen.get(k);
      if (kept) {
        if (kept.family !== v.family && !kept.also?.some((a) => a.family === v.family)) kept.also = [...(kept.also ?? []), { family: v.family, label: v.label }];
        return false;
      }
      seen.set(k, v);
      return true;
    })
    .map((v) => seen.get(v.frets.join())!)
    .sort((a, b) => FAMILY_ORDER.indexOf(a.family) - FAMILY_ORDER.indexOf(b.family) || position(a) - position(b));
  cache.set(key, out);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Styles

const isOpen = (v: Voicing) => v.family === 'open' || (v.frets.includes(0) && Math.max(...v.frets) <= 4 && v.family !== 'triads');

/** The voicings that belong to a family, labelled as that family's (a shape can be in two). */
function fam(all: Voicing[], f: Family, form?: string): Voicing[] {
  return all.flatMap((v) => {
    const as = v.family === f ? v : v.also?.find((a) => a.family === f);
    if (!as || (form && as.label[0] !== form)) return [];
    return [as === v ? v : { ...v, family: f, label: as.label }];
  });
}

interface StyleDef {
  /** Where on the neck to look first, without a previous chord. */
  target: number;
  /** Voicings of the chord itself the style plays, best tier first; the first tier is the style's own. */
  tiers: (all: Voicing[]) => Voicing[][];
  /** The chord the style reduces to (triads, power chords), if it does. */
  reduce?: (suffix: string) => string;
  /** The style's own name in a note: "no open shape". */
  name: string;
  /** Where its voicings come from, if not the library's voicings of the chord. */
  source?: (chord: ChordSymbol) => Voicing[];
}

const STYLES: Record<VoicingStyle, StyleDef> = {
  open: {
    target: 0,
    name: 'open',
    tiers: (all) => [all.filter(isOpen), [...fam(all, 'caged', 'E'), ...fam(all, 'caged', 'A')], all],
  },
  eShape: {
    target: 0,
    name: 'E-shape',
    tiers: (all) => [fam(all, 'caged', 'E'), all.filter((v) => lowString(v.frets) === 6 && v.family !== 'open'), fam(all, 'caged', 'A'), all],
  },
  aShape: {
    target: 0,
    name: 'A-shape',
    tiers: (all) => [fam(all, 'caged', 'A'), all.filter((v) => lowString(v.frets) === 5 && v.family !== 'open'), fam(all, 'caged', 'E'), all],
  },
  caged: { target: 0, name: 'CAGED', tiers: (all) => [fam(all, 'caged'), [...fam(all, 'extended'), ...fam(all, 'open')], all] },
  shell: { target: 3, name: 'shell', tiers: (all) => [fam(all, 'shell'), [...fam(all, 'extended'), ...fam(all, 'drop3')], all] },
  drop2: { target: 5, name: 'drop-2', tiers: (all) => [fam(all, 'drop2'), [...fam(all, 'drop3'), ...fam(all, 'extended')], all] },
  drop3: { target: 5, name: 'drop-3', tiers: (all) => [fam(all, 'drop3'), [...fam(all, 'drop2'), ...fam(all, 'extended')], all] },
  // Triads in every inversion (named as slash chords: G/B), so a progression can move by step.
  triads: {
    target: 5,
    name: 'triad',
    tiers: (all) => [all],
    reduce: triadOf,
    source: (c) => topStringTriads(c.root, c.suffix).filter((v) => bassOf(c) === null || bassOf(v.chord) === bassOf(c)),
  },
  power: { target: 0, name: 'power chord', tiers: (all) => [fam(all, 'power')], reduce: () => '5' },
};

const pcsOf = (v: Pick<Voicing, 'frets'>) => voicingPitches(v).filter((p) => p >= 0);

/** How far the hand and the voices move from one voicing to the next (semitones, on average). */
function movement(from: Voicing, to: Voicing) {
  const a = pcsOf(from);
  const b = pcsOf(to);
  return b.reduce((sum, p) => sum + Math.min(...a.map((q) => Math.abs(p - q))), 0) / b.length;
}

function cost(v: Voicing, target: number, style: VoicingStyle, prev?: Voicing) {
  // Open style prefers the named open shapes (Fmaj7♯11 as xx3200) to movable ones that happen to ring.
  const familiar = style === 'open' && v.family === 'open' ? -3 : 0;
  return Math.abs(position(v) - target) + span(v.frets) * 0.01 + (v.wide ? 10 : 0) + familiar + (prev ? 0.08 * movement(prev, v) : 0);
}

/** The style's own voicings first, then the rest, each with a note when the style has none of its own. */
function ranked(chord: ChordSymbol, style: VoicingStyle): Voicing[][] {
  const def = STYLES[style];
  const reduced = def.reduce ? { ...chord, suffix: def.reduce(chord.suffix) } : chord;
  const source = def.source ?? voicingsFor;
  let tiers = def.tiers(source(reduced));
  // A slash chord the style can't play with its bass: play the chord without it.
  if (!tiers.some((t) => t.length) && bassOf(chord) !== null) tiers = def.tiers(source({ root: chord.root, suffix: reduced.suffix }));
  return tiers;
}

function noteFor(v: Voicing, chord: ChordSymbol, style: VoicingStyle, tier: number): string | undefined {
  const def = STYLES[style];
  const parts: string[] = [];
  // Short, to fit under a diagram; the voicing's full label is in the browser's tooltip.
  if (tier > 0) parts.push(`no ${def.name} shape`, v.family === 'caged' ? `${v.label[0]}-shape` : FAMILIES.find((f) => f.id === v.family)!.label.toLowerCase());
  if (bassOf(chord) !== null && bassOf(v.chord) !== bassOf(chord)) parts.push('bass left out');
  if (def.reduce === triadOf && v.chord.suffix !== chord.suffix) parts.push('as a triad');
  if (!def.reduce && v.chord.suffix !== chord.suffix) parts.push(`no ${chord.suffix} shapes`, 'as a triad');
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * Voice a chord in a style. A chord the style has no shape for falls back to the nearest other
 * voicing of it (and a chord with no shapes at all to its triad), with a `note` saying so. With
 * `near` (a fret position, or the previous chord's voicing), picks the candidate closest to it, so
 * a progression stays in one area of the neck and its voices move little.
 */
export function voiceChord(chord: ChordSymbol, style: VoicingStyle, near?: number | Voicing): Voicing {
  const prev = typeof near === 'object' ? near : undefined;
  const target = typeof near === 'number' ? near : prev ? position(prev) : STYLES[style].target;
  const tiers = ranked(chord, style);
  const tier = tiers.findIndex((t) => t.length);
  if (tier < 0) {
    // No shape for this chord at all (an unusual suffix): its triad, said so.
    const v = voiceChord({ root: chord.root, suffix: triadOf(chord.suffix) }, style, near);
    return { ...v, note: [`no ${chord.suffix} shapes`, 'as a triad', v.note].filter(Boolean).join(' · ') };
  }
  const best = tiers[tier].reduce((a, b) => (cost(b, target, style, prev) < cost(a, target, style, prev) ? b : a));
  const note = noteFor(best, chord, style, tier);
  return note ? { ...best, note } : best;
}

/**
 * Every voicing worth stepping through for a chord in a style: the style's own first (low on the
 * neck to high), then the library's others, each with its note. For the voicing browser.
 */
export function voicingOptions(chord: ChordSymbol, style: VoicingStyle): Voicing[] {
  const tiers = ranked(chord, style);
  const seen = new Set<string>();
  const out: Voicing[] = [];
  tiers.forEach((t, i) => {
    for (const v of [...t].sort((a, b) => position(a) - position(b))) {
      const k = v.frets.join();
      if (seen.has(k)) continue;
      seen.add(k);
      const note = noteFor(v, chord, style, i);
      out.push(note ? { ...v, note } : v);
    }
  });
  // Triads and power chords leave notes out: the chord's full voicings come after them.
  if (STYLES[style].reduce)
    for (const v of voicingsFor(chord)) {
      const k = v.frets.join();
      if (!seen.has(k)) {
        seen.add(k);
        out.push({ ...v, note: `full chord, not a ${STYLES[style].name}` });
      }
    }
  if (!out.length) out.push(voiceChord(chord, style));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Picked voicings, kept in an exercise's settings

/** A chord's identity for picks: "7:maj7", "0:/4" (C/E). */
export function chordKey(c: ChordSymbol): string {
  const bass = c.bass != null && mod12(c.bass) !== mod12(c.root) ? `/${mod12(c.bass)}` : '';
  return `${mod12(c.root)}:${c.suffix}${bass}`;
}

/** Frets as a short code, lowest string first: "x32010"; frets 10 and up as letters (a = 10). */
export const fretCode = (frets: number[]) =>
  [...frets]
    .reverse()
    .map((f) => (f < 0 ? 'x' : f.toString(36)))
    .join('');

export type Picks = Map<string, string>;

/** Read picks from a setting: "7:=320003,7:maj7=3x443x". Anything malformed is dropped. */
export function parsePicks(text: unknown): Picks {
  const out: Picks = new Map();
  if (typeof text !== 'string') return out;
  for (const entry of text.split(',')) {
    const m = /^(\d{1,2}):([^=,]{0,12}?)(?:\/(\d{1,2}))?=([0-9a-hx]{6})$/.exec(entry.trim());
    if (m && Number(m[1]) < 12 && (!m[3] || Number(m[3]) < 12)) out.set(`${m[1]}:${m[2]}${m[3] ? `/${m[3]}` : ''}`, m[4]);
  }
  return out;
}

/** Write picks as a setting, in a fixed order so the same picks are the same exercise. */
export const writePicks = (picks: Picks) =>
  [...picks]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join(',');

/** The picked voicing of a chord, if the pick is one of its options in this style. */
export function pickedVoicing(chord: ChordSymbol, style: VoicingStyle, picks: Picks): Voicing | null {
  const code = picks.get(chordKey(chord));
  return code ? (voicingOptions(chord, style).find((v) => fretCode(v.frets) === code) ?? null) : null;
}

/**
 * Voice a list of chords: picked voicings where there are picks, otherwise each chord near the one
 * before it (voice leading). The same chord always gets the same voicing.
 */
export function voiceProgression(chords: ChordSymbol[], style: VoicingStyle, picks: Picks = new Map()) {
  const byChord = new Map<string, Voicing>();
  let prev: Voicing | undefined;
  for (const c of chords) {
    const id = chordKey(c);
    const v = byChord.get(id) ?? pickedVoicing(c, style, picks) ?? voiceChord(c, style, prev);
    byChord.set(id, v);
    prev = v;
  }
  return (c: ChordSymbol) => byChord.get(chordKey(c)) ?? voiceChord(c, style);
}
