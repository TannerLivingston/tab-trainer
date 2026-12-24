// Re-tab a track: every note keeps its pitch but may move to another string/fret. Used to read a tab
// written for another tuning (an E♭-standard tab on a standard guitar), and to re-finger a passage
// into one hand position or with as little hand movement as possible. A chord the target tuning can't
// play as written (open G in E♭ has no six-string fingering in standard) keeps its notes' names, with
// as few of them as possible moved by an octave.
import * as alphaTab from '@coderline/alphatab';

type Track = alphaTab.model.Track;
type Note = alphaTab.model.Note;
type Beat = alphaTab.model.Beat;

export interface TuningPreset {
  name: string;
  /** Highest string first (alphaTab's order). */
  tuning: number[];
}

export const PRESETS: TuningPreset[] = [
  { name: 'Standard (E)', tuning: [64, 59, 55, 50, 45, 40] },
  { name: 'Drop D', tuning: [64, 59, 55, 50, 45, 38] },
  { name: 'E♭ Standard', tuning: [63, 58, 54, 49, 44, 39] },
  { name: 'D Standard', tuning: [62, 57, 53, 48, 43, 38] },
  { name: 'Drop C♯', tuning: [63, 58, 54, 49, 44, 37] },
  { name: 'Drop C', tuning: [62, 57, 53, 48, 43, 36] },
  { name: 'DADGAD', tuning: [62, 57, 55, 50, 45, 38] },
  { name: 'Open G', tuning: [62, 59, 55, 50, 43, 38] },
  { name: 'Open D', tuning: [62, 57, 54, 50, 45, 38] },
  { name: '7-string Standard (B)', tuning: [64, 59, 55, 50, 45, 40, 35] },
  { name: '7-string Drop A', tuning: [64, 59, 55, 50, 45, 40, 33] },
  { name: 'Bass Standard (E)', tuning: [43, 38, 33, 28] },
  { name: 'Bass Drop D', tuning: [43, 38, 33, 26] },
  { name: '5-string Bass (B)', tuning: [43, 38, 33, 28, 23] },
];

/**
 * How to choose frets: `compact` keeps the hand as still as possible; `position` keeps the index
 * finger at `fret` (reaching one fret either side when it must).
 */
export type Fingering = { mode: 'compact' } | { mode: 'position'; fret: number };

export interface RetabOptions {
  fingering?: Fingering | null;
  /** Re-finger only these bars (inclusive); elsewhere notes stay put unless the tuning changed. */
  bars?: { start: number; end: number } | null;
}

interface Original {
  tuning: number[];
  notes: Map<Note, { string: number; fret: number }>;
}
const originals = new WeakMap<Track, Original>();

export const isRetabbed = (track: Track) => originals.has(track);
export const originalTuning = (track: Track) => originals.get(track)?.tuning ?? track.staves[0].tuning;

export interface RetabResult {
  moved: number;
  /** Notes moved by an octave (or more), because the target tuning can't play them as written. */
  octaveMoved: number;
  harmonicsChanged: number;
  /** With a position fingering: notes that had to be played outside it. */
  outOfPosition: number;
}

const MAX_FRET = 24;
const HT = alphaTab.model.HarmonicType;
/** Candidate fingerings kept per beat (beam width), and tried per beat. */
const BEAM = 24;
const MAX_CANDIDATES = 96;

/** Where one note goes: target string index (0 = highest) and fret. */
interface Spot {
  i: number;
  fret: number;
}
interface Item {
  note: Note;
  /** String index in the original tuning. */
  idx: number;
  /** Fingered pitch as written: open string + fret (ignoring capo and harmonics, which ride along). */
  pitch: number;
  options: Spot[];
}
interface Candidate {
  spots: Spot[];
  local: number;
  /** Lowest and highest fretted frets, or -1 if every note is open. */
  low: number;
  high: number;
}
interface State {
  cand: Candidate;
  items: Item[];
  /** Index-finger fret: the hand covers this fret and the next three. -1 = not placed yet. */
  hand: number;
  cost: number;
  prev: State | null;
}
/** What moving a note by an octave costs, and what it costs more for a chord's lowest or highest note. */
const OCTAVE_COST = 8;
const OUTER_COST = 6;
/** Moving a note onto a pitch the chord already has. */
const DOUBLED_COST = 4;

/** Frets the hand covers without moving (index to little finger). */
const REACH = 3;

/** Where the hand ends up to play `cand`: it only moves as far as it must. */
function moveHand(hand: number, cand: Candidate) {
  if (cand.low < 0) return hand;
  if (hand < 0 || cand.high - cand.low > REACH) return cand.low;
  return Math.min(cand.low, Math.max(hand, cand.high - REACH));
}

/** Move every note of `track` onto `target` (same string count), keeping pitches. */
export function retab(track: Track, target: number[], opts: RetabOptions = {}): RetabResult {
  restore(track);
  const staff0 = track.staves[0];
  const orig: Original = { tuning: [...staff0.tuning], notes: new Map() };
  const from = orig.tuning;
  const n = from.length;
  const sameTuning = target.length === n && target.every((t, i) => t === from[i]);
  const fingering = opts.fingering ?? null;
  const inRange = (bar: number) => !opts.bars || (bar >= opts.bars.start && bar <= opts.bars.end);
  const result: RetabResult = { moved: 0, octaveMoved: 0, harmonicsChanged: 0, outOfPosition: 0 };
  /** Notes of the beats that needed octave moves: a note tied to one has to follow it. */
  const shifted = new Set<Note>();

  for (const st of track.staves) {
    const voices = Math.max(0, ...st.bars.map((b) => b.voices.length));
    for (let v = 0; v < voices; v++) {
      const beats: Beat[] = [];
      for (const bar of st.bars) for (const beat of bar.voices[v]?.beats ?? []) beats.push(beat);
      solveVoice(beats);
    }
  }

  function solveVoice(beats: Beat[]) {
    let states: State[] = [{ cand: { spots: [], local: 0, low: -1, high: -1 }, items: [], hand: -1, cost: 0, prev: null }];
    for (const beat of beats) {
      const notes = beat.notes.filter((x) => x.isStringed && x.string >= 1 && x.fret >= 0);
      if (!notes.length) continue;
      const active = !!fingering && inRange(beat.voice.bar.index);
      const fixed = sameTuning && !active;
      const items = notes.map((note) => itemFor(note, fixed));
      for (const it of items) if (it.note.isTieDestination && it.note.tieOrigin && shifted.has(it.note.tieOrigin)) follow(it, states);
      let cands = candidates(items, active);
      if (!cands.length) {
        cands = octaveCandidates(items, active);
        for (const it of items) shifted.add(it.note);
      } else for (const it of items) if (it.note.tieOrigin && shifted.has(it.note.tieOrigin)) shifted.add(it.note);
      if (!cands.length) continue; // more notes than strings (a damaged file): leave this beat alone
      const next: State[] = [];
      for (const cand of cands) {
        // Where the hand ends up matters later, so keep the best way to reach each hand position.
        const byHand = new Map<number, State>();
        for (const p of states) {
          const cost = p.cost + cand.local + transition(p, cand, items, active);
          const hand = moveHand(p.hand, cand);
          const seen = byHand.get(hand);
          if (!seen || cost < seen.cost) byHand.set(hand, { cand, items, hand, cost, prev: p });
        }
        next.push(...byHand.values());
      }
      next.sort((a, b) => a.cost - b.cost);
      states = next.slice(0, BEAM);
    }
    // Walk back along the cheapest path and write it into the notes.
    for (let s: State | null = states[0]; s?.prev; s = s.prev) {
      s.items.forEach((it, k) => {
        const spot = s!.cand.spots[k];
        orig.notes.set(it.note, { string: it.note.string, fret: it.note.fret });
        if (target[spot.i] + spot.fret !== it.pitch) result.octaveMoved++;
        if (it.note.harmonicType === HT.Natural && spot.fret !== it.note.fret) result.harmonicsChanged++;
        if (spot.i !== it.idx || spot.fret !== it.note.fret) result.moved++;
        if (fingering?.mode === 'position' && inRange(it.note.beat.voice.bar.index) && spot.fret > 0 && positionCost(spot.fret) > 1) result.outOfPosition++;
        it.note.string = n - spot.i;
        it.note.fret = spot.fret;
      });
    }
  }

  function itemFor(note: Note, fixed: boolean): Item {
    const idx = n - note.string;
    const pitch = from[idx] + note.fret;
    if (fixed) return { note, idx, pitch, options: [{ i: idx, fret: note.fret }] };
    // Outside the target's range (too low, or past the last fret): the nearest octave that's in it.
    let options: Spot[] = [];
    for (let oct = 0; !options.length && oct <= 5; oct++) options = [...spotsFor(pitch + 12 * oct), ...(oct ? spotsFor(pitch - 12 * oct) : [])];
    // A natural harmonic's pitch belongs to its string: keep the string.
    if (note.harmonicType === HT.Natural) {
      const same = options.filter((o) => o.i === idx);
      if (same.length) options = same;
    }
    return { note, idx, pitch, options };
  }

  /** Everywhere `pitch` can be played in the target tuning. */
  function spotsFor(pitch: number): Spot[] {
    return target.map((open, i) => ({ i, fret: pitch - open })).filter((o) => o.fret >= 0 && o.fret <= MAX_FRET);
  }

  /** A note tied to one that may have moved an octave can only be where that one is. */
  function follow(it: Item, states: State[]) {
    const spots = new Map<string, Spot>();
    for (const s of states) {
      const j = s.items.findIndex((p) => p.note === it.note.tieOrigin);
      if (j >= 0) spots.set(`${s.cand.spots[j].i}:${s.cand.spots[j].fret}`, s.cand.spots[j]);
    }
    if (spots.size) it.options = [...spots.values()];
  }

  function positionCost(fret: number) {
    if (fingering?.mode !== 'position') return 0;
    const p = fingering.fret;
    if (fret >= p && fret <= p + 3) return 0;
    if (fret === p - 1 || fret === p + 4) return 1;
    return 4 * (fret < p ? p - fret : fret - p - 3);
  }

  /**
   * Fingerings for a beat whose notes don't all fit on distinct strings at their own pitches: as few
   * of them as possible (or one more, if that's easier to play) move by an octave or more. There is
   * always one, as every string has every note name within its first twelve frets.
   */
  function octaveCandidates(items: Item[], active: boolean): Candidate[] {
    const wide = items.map((it) => {
      const moved = [1, 2, 3, 4, 5].flatMap((oct) => [...spotsFor(it.pitch + 12 * oct), ...spotsFor(it.pitch - 12 * oct)]);
      return { ...it, options: [...it.options, ...moved.filter((m) => !it.options.some((o) => o.i === m.i && o.fret === m.fret))] };
    });
    for (let moves = 1; moves <= items.length; moves++) {
      const found = candidates(wide, active, moves);
      if (found.length) return moves < items.length ? candidates(wide, active, moves + 1) : found;
    }
    return [];
  }

  /**
   * Every way to put this beat's notes on distinct strings, cheapest first. With `moves`, up to that
   * many notes may be at another octave than written.
   */
  function candidates(items: Item[], active: boolean, moves?: number): Candidate[] {
    const out: Candidate[] = [];
    const used = new Set<number>();
    const spots: Spot[] = [];
    // Fewest options first, so dead ends show up early.
    const order = items.map((_, k) => k).sort((a, b) => items[a].options.length - items[b].options.length);
    const limit = MAX_CANDIDATES * (moves === undefined ? 8 : 200);
    const walk = (d: number, left: number) => {
      if (out.length >= limit) return;
      if (d === order.length) {
        const placed = order.map((k, j) => [k, spots[j]] as const).sort((a, b) => a[0] - b[0]).map(([, s]) => s);
        out.push(score(items, placed, active));
        return;
      }
      for (const o of items[order[d]].options) {
        if (used.has(o.i)) continue;
        const moved = moves !== undefined && target[o.i] + o.fret !== items[order[d]].pitch ? 1 : 0;
        if (moved > left) continue;
        used.add(o.i);
        spots.push(o);
        walk(d + 1, left - moved);
        spots.pop();
        used.delete(o.i);
      }
    };
    walk(0, moves ?? 0);
    out.sort((a, b) => a.local - b.local);
    return out.slice(0, MAX_CANDIDATES);
  }

  function score(items: Item[], spots: Spot[], active: boolean): Candidate {
    const fretted = spots.filter((s) => s.fret > 0).map((s) => s.fret);
    const low = fretted.length ? Math.min(...fretted) : -1;
    const high = fretted.length ? Math.max(...fretted) : -1;
    const span = high - low;
    let local = span * 0.3 + Math.max(0, span - 3) * 3 + (span > 5 ? 40 : 0);
    spots.forEach((s, k) => {
      if (s.fret === 0) local += 0.1;
      else local += 0.03 * s.fret + (active ? positionCost(s.fret) : 0);
      // Without a fingering preference, keep the shapes as written where the tuning allows.
      if (!active && s.i === items[k].idx) local -= 1.5;
    });
    // Octave moves: prefer inner notes, so the bass and the top line stay where they were.
    const written = items.map((it) => it.pitch);
    spots.forEach((s, k) => {
      const pitch = target[s.i] + s.fret;
      if (pitch === written[k]) return;
      local += (OCTAVE_COST * Math.abs(pitch - written[k])) / 12;
      if (items.length > 1 && (written[k] === Math.min(...written) || written[k] === Math.max(...written))) local += OUTER_COST;
      if (spots.some((o, j) => j !== k && target[o.i] + o.fret === pitch)) local += DOUBLED_COST;
    });
    return { spots, local, low, high };
  }

  function transition(prev: State, cand: Candidate, items: Item[], active: boolean) {
    let cost = 0;
    if (prev.hand >= 0) {
      // Each shift costs a little to start plus a little per fret travelled.
      const shift = Math.abs(moveHand(prev.hand, cand) - prev.hand);
      if (shift) cost += (active && fingering?.mode === 'compact' ? 1.5 + shift * 0.8 : 0.5 + shift * 0.4);
    }
    // Ties must stay put, and slides / hammer-ons / pull-offs belong on one string.
    items.forEach((it, k) => {
      const spot = cand.spots[k];
      const link = (origin: Note | null, penalty: number) => {
        if (!origin) return;
        const j = prev.items.findIndex((p) => p.note === origin);
        if (j < 0) return;
        const o = prev.cand.spots[j];
        if (o.i !== spot.i || (penalty > 50 && o.fret !== spot.fret)) cost += penalty;
      };
      if (it.note.isTieDestination) link(it.note.tieOrigin, 100);
      link(it.note.hammerPullOrigin, 6);
      link(it.note.slideOrigin, 6);
    });
    return cost;
  }

  for (const st of track.staves) st.stringTuning.tunings = [...target];
  originals.set(track, orig);
  return result;
}

/** Put a re-tabbed track back exactly as written. */
export function restore(track: Track) {
  const orig = originals.get(track);
  if (!orig) return;
  for (const [note, pos] of orig.notes) {
    note.string = pos.string;
    note.fret = pos.fret;
  }
  for (const st of track.staves) st.stringTuning.tunings = [...orig.tuning];
  originals.delete(track);
}
