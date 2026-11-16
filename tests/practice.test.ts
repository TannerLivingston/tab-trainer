import * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { nameChord } from '../src/chords';
import { fromNumeral, numeralFor, parseChord, splitProgression, toNumeral, type KeyRef } from '../src/numerals';
import { EXERCISE_TYPES, exerciseId, makeExercise, parseExerciseId } from '../src/practice';
import { changePair, changesExercise, type ChangesSettings, chordOf } from '../src/practice/changes';
import { diatonicChords, PRESETS, progressionExercise, type ProgressionSettings } from '../src/practice/progression';
import { exerciseOf, exerciseScore } from '../src/practice/score';
import { fitPosition, type Pattern, PATTERNS, patternNotes, scaleWorkout, type ScaleWorkoutSettings, workoutNotes } from '../src/practice/scaleWorkout';
import { scaleDegrees, scaleShapes, type ShapeSystem } from '../src/scales';
import { gridBeats, keySignature, playedTicks, QUARTER, splitTicks, writeTex } from '../src/practice/song';
import { BACKINGS, STRUMS } from '../src/practice/styles';
import { VOICINGS, voiceChord, voicingPitches, type VoicingStyle } from '../src/practice/voicings';

type Score = alphaTab.model.Score;
const type = progressionExercise as unknown as (typeof EXERCISE_TYPES)[number];
const make = (s: Partial<ProgressionSettings>) => makeExercise(type, { ...progressionExercise.defaults, ...s });

/** Every bar of every track lasts exactly its time signature. */
function badBars(score: Score) {
  const bad: string[] = [];
  for (const track of score.tracks)
    for (const bar of track.staves[0].bars) {
      const mb = bar.masterBar;
      const expected = (QUARTER * 4 * mb.timeSignatureNumerator) / mb.timeSignatureDenominator;
      const actual = bar.voices[0].beats.reduce((sum, b) => sum + b.playbackDuration, 0);
      if (actual !== expected) bad.push(`${track.name} bar ${bar.index + 1}: ${actual} ticks`);
    }
  return bad;
}

/** The chord names on a track's beats, in order (one per chord change). */
const chordNames = (score: Score, track: number) =>
  score.tracks[track].staves[0].bars.flatMap((bar) => bar.voices[0].beats.filter((b) => b.chord).map((b) => b.chord!.name));

describe('rhythm grids', () => {
  it('splits lengths into note values', () => {
    expect(splitTicks(3840)).toEqual([3840]);
    expect(splitTicks(1440)).toEqual([1440]);
    expect(splitTicks(2400)).toEqual([1920, 480]);
  });

  it.each([...STRUMS.map((s) => [s.id, s.row] as const), ['holds and rests', '.-D..U-.'] as const])('%s fills a 4/4 bar', (_id, row) => {
    const beats = gridBeats(row, 3840, () => ({ notes: [{ fret: 0, string: 1 }] }));
    expect(beats.reduce((t, b) => t + playedTicks(b), 0)).toBe(3840);
  });

  it('writes shuffle eighths as triplets', () => {
    const beats = gridBeats('D.U D.U D.U D.U', 3840, () => ({ notes: [{ fret: 0, string: 1 }] }));
    expect(beats.slice(0, 2).map((b) => [b.ticks, b.tuplet])).toEqual([
      [960, 3],
      [480, 3],
    ]);
  });
});

describe('key signatures', () => {
  it.each([
    [{ tonic: 7, mode: 'major' }, 'gmajor'],
    [{ tonic: 4, mode: 'minor' }, 'eminor'],
    [{ tonic: 5, mode: 'major' }, 'fmajor'],
    [{ tonic: 6, mode: 'major' }, 'f#major'],
    [{ tonic: 0, mode: 'minor' }, 'cminor'],
  ] as [KeyRef, string][])('%o → %s', (key, ks) => expect(keySignature(key)).toBe(ks));
});

describe('voicings', () => {
  const qualities = ['', 'm', '7', 'm7', 'maj7', 'dim', 'm7♭5', 'sus4', 'sus2', 'aug', 'dim7', '6', '9'];
  const styles = VOICINGS.map((v) => v.id);
  it.each(styles)('%s: every voicing sounds the chord it is named', (style) => {
    for (let root = 0; root < 12; root++)
      for (const suffix of qualities) {
        const v = voiceChord({ root, suffix }, style as VoicingStyle);
        const pitches = voicingPitches(v).filter((p) => p >= 0);
        const heard = parseChord(nameChord(pitches));
        expect(heard, `${root}${suffix} as ${style}: ${v.frets}`).toMatchObject({ root: v.chord.root, suffix: v.chord.suffix });
        expect(Math.max(...v.frets)).toBeLessThanOrEqual(15);
        const fretted = v.frets.filter((f) => f > 0);
        if (fretted.length) expect(Math.max(...fretted) - Math.min(...fretted), `${root}${suffix} ${style}`).toBeLessThanOrEqual(3);
      }
  });

  it('keeps the chord when the style can play it', () => {
    expect(voiceChord({ root: 7, suffix: '' }, 'open').frets).toEqual([3, 0, 0, 0, 2, 3]);
    expect(voiceChord({ root: 5, suffix: '' }, 'eShape')).toMatchObject({ frets: [1, 1, 2, 3, 3, 1], barre: [1] });
    expect(voiceChord({ root: 11, suffix: 'm' }, 'aShape')).toMatchObject({ frets: [2, 3, 4, 4, 2, -1], barre: [2] });
    expect(voiceChord({ root: 9, suffix: 'm' }, 'power').chord).toEqual({ root: 9, suffix: '5' });
    expect(voiceChord({ root: 7, suffix: '7' }, 'triads').chord).toEqual({ root: 7, suffix: '' });
  });

  it('shows the seven chords of a key', () => {
    expect(diatonicChords({ tonic: 7, mode: 'major' }, 'open').map((c) => `${c.numeral} ${c.name}`)).toEqual([
      'I G', 'ii Am', 'iii Bm', 'IV C', 'V D', 'vi Em', 'vii° F♯dim',
    ]);
    expect(diatonicChords({ tonic: 9, mode: 'minor' }, 'open').map((c) => c.name)).toEqual(['Am', 'Bdim', 'C', 'Dm', 'Em', 'F', 'G']);
  });
});

describe('progression exercise', () => {
  const cases: [string, Partial<ProgressionSettings>][] = [
    ...PRESETS.map((p) => [`${p.label}`, { progression: p.text, mode: p.mode }] as [string, Partial<ProgressionSettings>]),
    ...BACKINGS.map((b) => [`${b.label} backing`, { backing: b.id, strum: b.strum }] as [string, Partial<ProgressionSettings>]),
    ...STRUMS.map((s) => [`${s.label} strum, no backing`, { strum: s.id, backing: 'none' }] as [string, Partial<ProgressionSettings>]),
    ...VOICINGS.map((v) => [`${v.label}, 2 bars per chord`, { voicing: v.id, barsPerChord: 2, key: 3 }] as [string, Partial<ProgressionSettings>]),
    ['secondary dominant', { progression: 'I V/V V I', key: 0 }],
  ];

  it.each(cases)('%s: parses, and every bar is full', (_name, s) => {
    const score = exerciseScore(make(s));
    expect(badBars(score)).toEqual([]);
    const settings = { ...progressionExercise.defaults, ...s };
    expect(score.masterBars.length).toBe(splitProgression(settings.progression).length * settings.barsPerChord);
  });

  it.each(PRESETS.map((p) => [p.label, p] as const))('%s: the chords match the numerals', (_label, p) => {
    for (const tonic of [0, 4, 7, 10]) {
      const key: KeyRef = { tonic, mode: p.mode };
      const ex = make({ progression: p.text, mode: p.mode, key: tonic, voicing: 'open' });
      const score = exerciseScore(ex);
      const numerals = splitProgression(p.text);
      for (const track of [0, 1]) {
        const names = chordNames(score, track);
        expect(names.map((n) => numeralFor(n, key))).toEqual(numerals.map((n) => toNumeral(fromNumeral(n, key)!, key)));
        // Each diagram's notes really are the chord on it.
        const chords = score.tracks[track].staves[0].chords!;
        for (const c of chords.values()) {
          const pitches = c.strings.map((f, i) => (f >= 0 ? score.tracks[track].staves[0].tuning[i] + f : -1)).filter((x) => x >= 0);
          expect(parseChord(nameChord(pitches))).toMatchObject({ root: parseChord(c.name)!.root, suffix: parseChord(c.name)!.suffix });
        }
      }
    }
  });

  it('names chords by the key: ♭VII in C is B♭', () => {
    const score = exerciseScore(make({ progression: 'I ♭VII IV I', key: 0, mode: 'major', backing: 'none' }));
    expect(chordNames(score, 0)).toEqual(['C', 'B♭', 'F', 'C']);
  });

  it('writes a band for a backing style: lead, rhythm, bass and drums', () => {
    const score = exerciseScore(make({ backing: 'blues' }));
    expect(score.tracks.map((t) => t.name)).toEqual(['Lead (you)', 'Rhythm guitar', 'Bass', 'Drums']);
    expect(score.tracks[3].staves[0].isPercussion).toBe(true);
    expect(score.tracks[0].staves[0].bars.every((b) => b.voices[0].beats.every((x) => x.isRest))).toBe(true);
    expect(score.tracks[2].staves[0].bars.flatMap((b) => b.voices[0].beats).some((b) => b.notes.length)).toBe(true);
    // Bass notes stay on the bass's range.
    for (const b of score.tracks[2].staves[0].bars.flatMap((bar) => bar.voices[0].beats)) for (const n of b.notes) expect(n.realValue).toBeGreaterThanOrEqual(28);
  });

  it('just the chords without a backing style', () => {
    const score = exerciseScore(make({ backing: 'none' }));
    expect(score.tracks.map((t) => t.name)).toEqual(['Rhythm guitar']);
  });

  it('sets the key signature and remembers the key', () => {
    const ex = make({ key: 4, mode: 'minor', progression: 'i–♭VII–♭VI' });
    const score = exerciseScore(ex);
    expect([score.tracks[1].staves[0].bars[0].keySignature, score.tracks[1].staves[0].bars[0].keySignatureType]).toEqual([1, 1]);
    expect(exerciseOf(score)?.key).toEqual({ tonic: 4, mode: 'minor' });
  });

  it('rejects numerals it cannot read', () => {
    expect(() => make({ progression: 'I–Q–IV' })).toThrow(/“Q”/);
    expect(() => make({ progression: '  ' })).toThrow(/Roman numerals/);
  });
});

describe('exercise identity', () => {
  it('is the same for the same settings, however they were given', () => {
    const a = exerciseId(type, { ...progressionExercise.defaults });
    const b = exerciseId(type, { ...progressionExercise.defaults, tempo: '100', key: '7' } as never);
    expect(a).toBe(b);
    expect(exerciseId(type, { ...progressionExercise.defaults, tempo: 120 })).not.toBe(a);
  });

  it('treats differently typed numerals as one exercise', () => {
    const a = make({ progression: 'i bVII bVI V', mode: 'minor' });
    const b = make({ progression: 'i–♭VII–♭VI–V', mode: 'minor' });
    expect(a.id).toBe(b.id);
    expect(a.song.title).toBe('i–♭VII–♭VI–V in G minor');
  });

  it('round-trips through a link', () => {
    const ex = make({ key: 2, progression: 'ii7 V7 Imaj7', backing: 'funk' });
    const back = parseExerciseId(ex.id)!;
    expect(back.type.id).toBe('progression');
    expect(makeExercise(back.type, back.settings).id).toBe(ex.id);
  });

  it('fills in defaults for a bare link and corrects bad values', () => {
    expect(parseExerciseId('progression')!.settings).toEqual(progressionExercise.defaults);
    expect(parseExerciseId('progression:tempo=999&voicing=banjo')!.settings).toMatchObject({ tempo: 220, voicing: 'open' });
    expect(parseExerciseId('nope:x=1')).toBeNull();
  });

  it('writes deterministic alphaTex', () => {
    expect(writeTex(make({}).song)).toBe(make({}).tex);
  });
});

describe('scale workout', () => {
  const STD = [64, 59, 55, 50, 45, 40];
  const workout = scaleWorkout as unknown as (typeof EXERCISE_TYPES)[number];
  const makeW = (s: Partial<ScaleWorkoutSettings>) => makeExercise(workout, { ...scaleWorkout.defaults, ...s });
  /** The workout's notes as [string index (0 = highest), fret], in playing order. */
  const played = (score: Score) =>
    score.tracks[0].staves[0].bars.flatMap((bar) => bar.voices[0].beats.flatMap((b) => b.notes.map((n) => [6 - n.string, n.fret] as const)));

  const cases: [string, Partial<ScaleWorkoutSettings>][] = [];
  for (const pattern of PATTERNS.map((p) => p.id))
    for (const [scale, position] of [
      ['minorPent', 'box:1'],
      ['blues', 'box:3'],
      ['major', 'caged:2'],
      ['dorian', '3nps:4'],
      ['harmonicMinor', '3nps:7'],
      ['majorPent', 'box:all'],
      ['mixolydian', 'caged:all'],
    ] as const)
      cases.push([`${scale} ${position} ${pattern}`, { scale, position, pattern, root: (scale.length * 5) % 12 }]);

  it.each(cases)('%s: full bars, notes in the scale, frets inside the position', (_name, s) => {
    const ex = makeW(s);
    const score = exerciseScore(ex);
    expect(badBars(score)).toEqual([]);
    const set = ex.settings as ScaleWorkoutSettings;
    const degrees = scaleDegrees({ root: set.root, type: set.scale });
    const [system, which] = set.position.split(':') as [ShapeSystem, string];
    const shapes = scaleShapes({ root: set.root, type: set.scale }, STD, system);
    const i = Number(which) - 1;
    // Through the positions from one shape goes into the next; otherwise it stays in its shape.
    const allowed = which === 'all' ? shapes : set.pattern === 'shift' ? [shapes[i], shapes[(i + 1) % shapes.length]] : [shapes[i]];
    const spots = new Set(allowed.flatMap((sh) => sh.notes.map((n) => `${n.string}:${n.fret}`)));
    const notes = played(score);
    expect(notes.length).toBeGreaterThan(8);
    for (const [string, fret] of notes) {
      expect(degrees.has((STD[string] + fret) % 12)).toBe(true);
      expect(spots.has(`${string}:${fret}`)).toBe(true);
    }
    // In one shape, it ends back down where it started, ready to go round again.
    if (which !== 'all' && set.pattern !== 'shift') expect(notes[notes.length - 1]).toEqual(notes[0]);
  });

  it('plays a whole shape up and down: every note once each way', () => {
    const box = scaleShapes({ root: 9, type: 'minorPent' }, STD, 'box')[0];
    const run = patternNotes(box.notes, 'updown').map((n) => n.midi);
    const up = box.notes.map((n) => n.midi).sort((a, b) => a - b);
    expect(run).toEqual([...up, ...up.slice(0, -1).reverse()]);
  });

  it('groups of 3 and 4 climb a step at a time; thirds skip a note', () => {
    const notes = scaleShapes({ root: 9, type: 'minorPent' }, STD, 'box')[0].notes;
    const m = (p: Exclude<Pattern, 'shift'>) => patternNotes(notes, p).map((n) => n.midi);
    expect(m('threes').slice(0, 6)).toEqual([45, 48, 50, 48, 50, 52]);
    expect(m('fours').slice(0, 8)).toEqual([45, 48, 50, 52, 48, 50, 52, 55]);
    expect(m('thirds').slice(0, 4)).toEqual([45, 50, 48, 52]);
  });

  it('writes groups of 3 as triplets, a group to a beat', () => {
    const ex = makeW({ pattern: 'threes' });
    expect(ex.song.parts[0].bars[0].slice(0, 12).every((b) => b.tuplet === 3)).toBe(true);
    expect(ex.song.parts[0].bars.slice(0, -1).every((bar) => bar.length === 12)).toBe(true);
  });

  it('moves through the positions: up one shape, down the next', () => {
    const shapes = scaleShapes({ root: 9, type: 'minorPent' }, STD, 'box');
    const seq = workoutNotes({ ...scaleWorkout.defaults, position: 'box:2', pattern: 'shift' });
    expect(seq[0].shape.index).toBe(1);
    expect(seq.filter((n) => n.shape.index === 1)).toHaveLength(shapes[1].notes.length);
    expect(seq.filter((n) => n.shape.index === 2)).toHaveLength(shapes[2].notes.length);
    const whole = workoutNotes({ ...scaleWorkout.defaults, position: 'box:all', pattern: 'shift' });
    expect([...new Set(whole.map((n) => n.shape.index))]).toEqual([0, 1, 2, 3, 4]);
  });

  it('keeps settings valid: a box becomes a CAGED shape for a seven-note scale', () => {
    expect(fitPosition('box:3', 'major')).toBe('caged:3');
    expect(fitPosition('3nps:7', 'minorPent')).toBe('box:5');
    expect(fitPosition('caged:all', 'blues')).toBe('box:all');
    expect(fitPosition('nonsense', 'dorian')).toBe('caged:1');
    const parsed = parseExerciseId('scales:scale=major&position=box%3A9&pattern=zigzag&tempo=999');
    expect(parsed?.settings).toEqual({ root: 9, scale: 'major', position: 'caged:5', pattern: 'updown', tempo: 220 });
  });

  it('names the exercise and shows its scale and shape on the fretboard', () => {
    const ex = makeW({ root: 7, scale: 'major', position: 'caged:1', pattern: 'thirds' });
    expect(ex.song.title).toBe('G major, in thirds');
    expect(ex.song.subtitle).toBe('Scale workout · E shape, frets 2–5');
    expect(ex.song.key).toEqual({ tonic: 7, mode: 'major' });
    expect(ex.song.scale).toEqual({ root: 7, type: 'major', system: 'caged', pos: 0 });
    expect(exerciseOf(exerciseScore(ex))?.scale).toEqual(ex.song.scale);
    expect(EXERCISE_TYPES.map((t) => t.id)).toContain('scales');
  });
});

describe('one-minute changes exercise', () => {
  const ctype = changesExercise as unknown as (typeof EXERCISE_TYPES)[number];
  const makeC = (s: Partial<ChangesSettings>) => makeExercise(ctype, { ...changesExercise.defaults, ...s });

  it('picks chords by numeral in the key, or by name', () => {
    const byNumeral = changePair({ ...changesExercise.defaults, key: 7, a: 'I', b: 'IV' });
    expect(byNumeral.chords.map((c) => c.name)).toEqual(['G', 'C']);
    expect(byNumeral.id).toBe('C ↔ G');
    const byName = changePair({ ...changesExercise.defaults, key: 7, a: 'Am', b: 'E' });
    expect(byName.chords.map((c) => [c.name, c.numeral])).toEqual([
      ['Am', 'ii'],
      ['E', 'VI'],
    ]);
    expect(chordOf('Bb', { tonic: 0, mode: 'major' })).toEqual({ root: 10, suffix: '' });
  });

  it('names the pair the same either way round, with the voicing', () => {
    const a = changePair({ ...changesExercise.defaults, a: 'D', b: 'A', voicing: 'power' });
    const b = changePair({ ...changesExercise.defaults, a: 'A', b: 'D', voicing: 'power' });
    expect(a.id).toBe('A5 ↔ D5 · power chords');
    expect(b.id).toBe(a.id);
  });

  it('writes the pair as a song: full bars, a bar per chord', () => {
    const ex = makeC({ a: 'Am', b: 'F' });
    const score = exerciseScore(ex);
    expect(badBars(score)).toEqual([]);
    expect(score.masterBars.length).toBe(2);
    expect(ex.song.title).toBe('Am ↔ F: chord changes');
    expect(exerciseOf(score)?.typeId).toBe('changes');
  });

  it('needs two different chords, and keeps settings from a link valid', () => {
    expect(() => makeC({ a: 'IV', b: 'C' })).toThrow(/two different chords/);
    expect(() => makeC({ a: 'C', b: 'C', voicing: 'power', key: 0 })).toThrow(/two different/);
    const parsed = parseExerciseId('changes:a=Q&b=F%23m&key=99&voicing=nope');
    expect(parsed?.settings).toMatchObject({ a: 'I', b: 'F♯m', key: 11, voicing: 'open' });
    expect(EXERCISE_TYPES.map((t) => t.id)).toContain('changes');
  });
});
