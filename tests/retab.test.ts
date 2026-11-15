import { describe, expect, it } from 'vitest';
import * as alphaTab from '@coderline/alphatab';
import { PRESETS, restore, retab } from '../src/retab';
import { loadScore, notesOf, sampleFiles } from './helpers';

const NATURAL = alphaTab.model.HarmonicType.Natural;

describe.each(sampleFiles())('retab %s', (file) => {
  const sixString = PRESETS.filter((p) => p.tuning.length === 6);
  it.each(sixString.map((p) => p.name))('keeps every pitch for %s', (name) => {
    const score = loadScore(file);
    const track = score.tracks[0];
    const before = [...notesOf(track)].map(({ note }) => ({ note, pitch: note.realValue, string: note.string, fret: note.fret }));
    const result = retab(track, sixString.find((p) => p.name === name)!.tuning);

    const strings = new Map<alphaTab.model.Beat, Set<number>>();
    for (const b of before) {
      const { note } = b;
      if (note.fret < 0) continue;
      expect(note.fret).toBeGreaterThanOrEqual(0);
      expect(note.fret).toBeLessThanOrEqual(24);
      // Distinct strings within a beat.
      const used = strings.get(note.beat) ?? new Set();
      expect(used.has(note.string)).toBe(false);
      used.add(note.string);
      strings.set(note.beat, used);
    }
    const changed = before.filter((b) => b.note.fret >= 0 && b.note.realValue !== b.pitch);
    // Only natural harmonics (pitch tied to the string) and reported octave/unplaced notes may differ.
    const unexplained = changed.filter((b) => b.note.harmonicType !== NATURAL);
    expect(unexplained.length).toBeLessThanOrEqual(result.octaveUp + result.unplaced);

    restore(track);
    for (const b of before) {
      expect(b.note.string).toBe(b.string);
      expect(b.note.fret).toBe(b.fret);
    }
  });
});

describe('fingering', () => {
  it.each(sampleFiles())('%s: a position keeps pitches and reports every note outside it', (file) => {
    const score = loadScore(file);
    const track = score.tracks.find((t) => t.staves[0].tuning.length === 6 && !t.staves[0].isPercussion);
    if (!track) return;
    const before = [...notesOf(track)].map(({ note }) => ({ note, pitch: note.realValue }));
    const r = retab(track, [...track.staves[0].tuning], { fingering: { mode: 'position', fret: 7 } });
    for (const b of before) if (b.note.fret >= 0 && b.note.harmonicType !== NATURAL) expect(b.note.realValue).toBe(b.pitch);
    // Index finger at 7 reaches 6–11.
    const outside = [...notesOf(track)].filter(({ note }) => note.fret > 0 && (note.fret < 6 || note.fret > 11)).length;
    expect(outside).toBe(r.outOfPosition);
    restore(track);
  });

  it('least movement never travels further than the tab as written', () => {
    for (const file of sampleFiles()) {
      const score = loadScore(file);
      const track = score.tracks.find((t) => t.staves[0].tuning.length === 6 && !t.staves[0].isPercussion);
      if (!track) continue;
      // Hand shifts: the hand covers four frets and only moves when a note is out of reach.
      const travel = () => {
        let hand = -1;
        let shifts = 0;
        for (const bar of track.staves[0].bars)
          for (const beat of bar.voices[0].beats) {
            const fs = beat.notes.filter((x) => x.fret > 0).map((x) => x.fret);
            if (!fs.length) continue;
            const [lo, hi] = [Math.min(...fs), Math.max(...fs)];
            const next = hand < 0 || hi - lo > 3 ? lo : Math.min(lo, Math.max(hand, hi - 3));
            if (hand >= 0 && next !== hand) shifts++;
            hand = next;
          }
        return shifts;
      };
      const written = travel();
      retab(track, [...track.staves[0].tuning], { fingering: { mode: 'compact' } });
      expect(travel()).toBeLessThanOrEqual(written);
      restore(track);
    }
  });

  it('only touches the chosen bars', () => {
    const score = loadScore('Ode to Joy.gp');
    const track = score.tracks[0];
    const before = [...notesOf(track)].map(({ note }) => ({ note, string: note.string, fret: note.fret, bar: note.beat.voice.bar.index }));
    retab(track, [...track.staves[0].tuning], { fingering: { mode: 'position', fret: 5 }, bars: { start: 2, end: 3 } });
    for (const b of before) if (b.bar < 2 || b.bar > 3) expect([b.note.string, b.note.fret]).toEqual([b.string, b.fret]);
    expect(before.some((b) => b.bar >= 2 && b.bar <= 3 && (b.note.string !== b.string || b.note.fret !== b.fret))).toBe(true);
  });

  it('keeps tied notes on the same string and fret', () => {
    for (const file of sampleFiles()) {
      const score = loadScore(file);
      for (const track of score.tracks) {
        const st = track.staves[0];
        if (st.isPercussion || !st.isStringed || st.tuning.length !== 6) continue;
        retab(track, [...st.tuning], { fingering: { mode: 'position', fret: 9 } });
        for (const { note } of notesOf(track))
          if (note.isTieDestination && note.tieOrigin && note.tieOrigin.fret >= 0) expect([note.string, note.fret]).toEqual([note.tieOrigin.string, note.tieOrigin.fret]);
        restore(track);
      }
    }
  });
});
