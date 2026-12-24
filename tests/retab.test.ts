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
    // Only natural harmonics (pitch tied to the string) and reported octave moves may differ.
    const unexplained = changed.filter((b) => b.note.harmonicType !== NATURAL);
    expect(unexplained.length).toBeLessThanOrEqual(result.octaveMoved);
    for (const b of unexplained) expect(Math.abs(b.note.realValue - b.pitch) % 12).toBe(0);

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

describe('chords the target tuning cannot play as written', () => {
  const preset = (name: string) => PRESETS.find((p) => p.name === name)!.tuning;
  // Frets from the lowest string up; x = not played.
  const SHAPES = { G: '320003', E: '022100', Em: '022000', G7: '320001', Em7: '022030', F: '133211', C: 'x32010', D: 'xx0232', Am: 'x02210' };
  const chordTrack = (tuning: number[], ...beats: string[]) => {
    const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const tex = `\\tuning ${tuning.map((m) => `${names[m % 12]}${Math.floor(m / 12) - 1}`).join(' ')}\n.\n${beats.join(' ')}`;
    const importer = new alphaTab.importer.AlphaTexImporter();
    importer.initFromString(tex, new alphaTab.Settings());
    return importer.readScore().tracks[0];
  };
  const chord = (frets: string, tie = false) =>
    `(${[...frets].map((f, i) => (f === 'x' ? '' : `${tie ? '-' : f}.${6 - i}`)).filter(Boolean).join(' ')}).2`;
  const pitches = (track: alphaTab.model.Track) => track.staves[0].bars.flatMap((b) => b.voices[0].beats).map((b) => b.notes.map((n) => n.realValue));

  it.each(['E♭ Standard', 'D Standard'].flatMap((from) => Object.entries(SHAPES).map(([name, frets]) => [from, name, frets])))('%s → Standard: %s stays the same chord and playable', (from, _name, frets) => {
    const track = chordTrack(preset(from), chord(frets));
    const [before] = pitches(track);
    const result = retab(track, preset('Standard (E)'));
    const [after] = pitches(track);
    const notes = track.staves[0].bars[0].voices[0].beats[0].notes;
    expect(after.map((p) => p % 12)).toEqual(before.map((p) => p % 12));
    expect(after.filter((p, i) => p !== before[i]).length).toBe(result.octaveMoved);
    // The bass note stays the bass, if a standard guitar goes that low.
    if (Math.min(...before) >= 40) expect(Math.min(...after)).toBe(Math.min(...before));
    expect(new Set(notes.map((n) => n.string)).size).toBe(notes.length);
    const fretted = notes.filter((n) => n.fret > 0).map((n) => n.fret);
    expect(Math.max(...fretted) - Math.min(...fretted)).toBeLessThanOrEqual(5);
    restore(track);
    expect(pitches(track)[0]).toEqual(before);
  });

  it('a chord tied over from one that moved stays on the same strings and frets', () => {
    const track = chordTrack(preset('E♭ Standard'), chord(SHAPES.G), chord(SHAPES.G, true));
    expect(retab(track, preset('Standard (E)')).octaveMoved).toBeGreaterThan(0);
    const tied = [...notesOf(track)].map((x) => x.note).filter((n) => n.isTieDestination);
    expect(tied).toHaveLength(6);
    for (const n of tied) expect([n.string, n.fret]).toEqual([n.tieOrigin!.string, n.tieOrigin!.fret]);
  });

  it('a beat with more notes than strings does not stop the rest being re-tabbed', () => {
    const track = chordTrack(preset('E♭ Standard'), chord(SHAPES.C), chord(SHAPES.G));
    const [first, second] = track.staves[0].bars[0].voices[0].beats;
    const before = first.notes.map((n) => n.realValue);
    const extra = new alphaTab.model.Note();
    Object.assign(extra, { string: 1, fret: 5 });
    second.addNote(extra);
    retab(track, preset('Standard (E)'));
    expect(first.notes.map((n) => n.realValue)).toEqual(before);
  });

  it('a note past the last fret comes down an octave', () => {
    const track = chordTrack(preset('Standard (E)'), '24.1.4');
    const result = retab(track, preset('D Standard'));
    expect(pitches(track)[0]).toEqual([76]);
    expect(result.octaveMoved).toBe(1);
  });
});
