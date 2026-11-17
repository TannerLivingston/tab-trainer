import * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { nameChord } from '../src/chords';
import { fromNumeral, numeralFor, parseChord, splitProgression, toNumeral, type KeyRef } from '../src/numerals';
import { EXERCISE_TYPES, exerciseId, makeExercise, parseExerciseId } from '../src/practice';
import { callPlan, callResponseExercise, type CallSettings, callRounds, nextSet } from '../src/practice/callResponse';
import { targetNotesExercise, type TargetSettings } from '../src/practice/targetNotes';
import { readKey, readPc } from '../src/practice/types';
import { changePair, changesExercise, type ChangesSettings, chordOf } from '../src/practice/changes';
import { lickExercise, type LickSettings, placedLicks } from '../src/practice/lickExercise';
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
    expect(voiceChord({ root: 7, suffix: '7' }, 'triads').chord).toMatchObject({ root: 7, suffix: '' });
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

describe('licks exercise', () => {
  const ltype = lickExercise as unknown as (typeof EXERCISE_TYPES)[number];
  const makeL = (s: Partial<LickSettings>) => makeExercise(ltype, { ...lickExercise.defaults, ...s });
  /** A track's notes as sounding pitches (bends included), in order. */
  const sounding = (score: Score, track: number, bars?: [number, number]) =>
    score.tracks[track].staves[0].bars
      .filter((b) => !bars || (b.index >= bars[0] && b.index < bars[1]))
      .flatMap((bar) => bar.voices[0].beats.flatMap((b) => b.notes.map((n) => n.realValue + (n.hasBend ? n.bendPoints![n.bendPoints!.length - 1].value / 2 : 0))));

  const cases: [string, Partial<LickSettings>][] = [
    ['A minor pentatonic, all licks, blues backing', {}],
    ['E blues box 3, no backing', { root: 4, scale: 'blues', position: 'box:3', backing: 'none' }],
    ['G major pentatonic box 5, funk over two chords', { root: 7, scale: 'majorPent', position: 'box:5', backing: 'funk', chords: 'two' }],
    ['C major, the A shape, ballad vamp', { root: 0, scale: 'major', position: 'caged:4', backing: 'ballad', chords: 'vamp' }],
    ['D Mixolydian, 3 per string, rock', { root: 2, scale: 'mixolydian', position: '3nps:3', backing: 'rock', chords: 'two' }],
    ['one lick: bend to the 5th in F♯', { root: 6, scale: 'minorPent', lick: 'bend5', position: 'box:2', backing: 'none' }],
  ];

  it.each(cases)('%s: parses, and every bar is full', (_name, s) => {
    const ex = makeL(s);
    const score = exerciseScore(ex);
    expect(badBars(score)).toEqual([]);
    expect(sounding(score, 0).length).toBeGreaterThan(2);
    expect(exerciseOf(score)?.scale).toEqual(ex.song.scale);
  });

  it('writes bends, hammer-ons, slides and vibrato as tab', () => {
    const score = exerciseScore(makeL({ backing: 'none' }));
    const notes = score.tracks[0].staves[0].bars.flatMap((b) => b.voices[0].beats.flatMap((x) => x.notes));
    expect(notes.some((n) => n.hasBend)).toBe(true);
    expect(notes.some((n) => n.isHammerPullOrigin)).toBe(true);
    expect(notes.some((n) => n.slideOutType !== 0)).toBe(true);
    expect(notes.some((n) => n.vibrato !== 0)).toBe(true);
  });

  it('goes round the backing progression with the licks, chord names above the lead', () => {
    const ex = makeL({ backing: 'blues', chords: 'blues', lick: 'bend5' });
    const score = exerciseScore(ex);
    expect(score.masterBars.length).toBe(12);
    expect(score.tracks.map((t) => t.name)).toEqual(['Lead', 'Rhythm guitar', 'Bass', 'Drums']);
    expect(chordNames(score, 0)).toEqual(['A7', 'D7', 'A7', 'E7', 'D7', 'A7', 'E7']);
    // The one-bar lick in every bar.
    expect(sounding(score, 0, [0, 1])).toEqual(sounding(score, 0, [11, 12]));
    expect(ex.song.key).toEqual({ tonic: 9, mode: 'major' });
    // A minor vamp is in the minor key, one chord name for the whole vamp.
    const vamp = exerciseScore(makeL({ backing: 'rock', chords: 'vamp' }));
    expect(chordNames(vamp, 0)).toEqual(['Am']);
  });

  it('the same lick in another key is the same tune, moved', () => {
    const tune = (root: number) => {
      const p = placedLicks({ ...lickExercise.defaults, root, lick: 'walkup' })[0].placed.map((n) => n.midi);
      return { first: p[0], steps: p.map((m) => m - p[0]) };
    };
    const a = tune(9);
    for (let root = 0; root < 12; root++) {
      expect(tune(root).steps).toEqual(a.steps);
      expect((((tune(root).first - root) % 12) + 12) % 12).toBe(7);
    }
  });

  it('names it, and keeps settings from a link valid', () => {
    expect(makeL({ lick: 'bend5', root: 4 }).song.title).toBe('Bend to the 5th in E');
    expect(makeL({}).song.subtitle).toBe('Licks · box 1, frets 5–8 · Blues shuffle backing');
    const parsed = parseExerciseId('licks:scale=major&lick=bend5&position=box%3A2&backing=nope');
    expect(parsed?.settings).toMatchObject({ scale: 'major', lick: 'all', position: 'caged:2', backing: 'blues' });
    expect(EXERCISE_TYPES.map((t) => t.id)).toContain('licks');
  });
});

describe('call and response exercise', () => {
  const ctype = callResponseExercise as unknown as (typeof EXERCISE_TYPES)[number];
  const makeR = (s: Partial<CallSettings>) => makeExercise(ctype, { ...callResponseExercise.defaults, ...s });

  const cases: [string, Partial<CallSettings>][] = [
    ['defaults: one-bar licks over a rock vamp', {}],
    ['two-bar licks, 12-bar blues shuffle', { bars: 2, chords: 'blues', style: 'blues' }],
    ['made-up phrases in G major, the C shape', { source: 'scale', root: 7, scale: 'major', position: 'caged:3' }],
    ['made-up two-bar phrases, E blues box 4, funk', { source: 'scale', bars: 2, root: 4, scale: 'blues', position: 'box:4', style: 'funk', chords: 'two' }],
    ['free mode, Mixolydian, 3 per string', { check: 'free', scale: 'mixolydian', position: '3nps:5', set: 7 }],
  ];

  it.each(cases)('%s: full bars, a call then an empty gap as long', (_name, s) => {
    const ex = makeR(s);
    const score = exerciseScore(ex);
    expect(badBars(score)).toEqual([]);
    expect(score.tracks[0].name).toBe('Call');
    const set = ex.settings as CallSettings;
    const plan = callPlan(set);
    expect(plan.calls.length).toBeGreaterThan(0);
    const bars = score.tracks[0].staves[0].bars;
    const hasNotes = (i: number) => bars[i].voices[0].beats.some((b) => b.notes.length);
    plan.calls.forEach((_c, i) => {
      const call = i * 2 * set.bars;
      expect(hasNotes(call)).toBe(true);
      for (let b = call + set.bars; b < call + 2 * set.bars; b++) expect(hasNotes(b)).toBe(false);
    });
  });

  it('checks each gap against the call just played', () => {
    const ex = makeR({ chords: 'blues', style: 'blues' });
    const score = exerciseScore(ex);
    const rounds = callRounds(ex.settings as CallSettings);
    expect(rounds.length).toBe(6);
    for (const r of rounds) {
      const callBar = r.callStart / 3840;
      const played = score.tracks[0].staves[0].bars[callBar].voices[0].beats.flatMap((b) =>
        b.notes.map((n) => n.realValue + (n.hasBend ? n.bendPoints![n.bendPoints!.length - 1].value / 2 : 0)),
      );
      expect(r.notes.map((n) => n.midi)).toEqual(played);
      expect(r.end - r.start).toBe(3840);
      expect(r.start - r.callStart).toBe(3840);
    }
    expect(callRounds({ ...(ex.settings as CallSettings), check: 'free' })).toEqual([]);
  });

  it('the same settings give the same phrases; another set gives others', () => {
    const a = makeR({ source: 'scale', set: 3 }).tex;
    expect(makeR({ source: 'scale', set: 3 }).tex).toBe(a);
    expect(makeR({ source: 'scale', set: 4 }).tex).not.toBe(a);
  });

  it('has licks of both lengths for every scale, and keeps settings from a link valid', () => {
    for (const scale of ['minorPent', 'blues', 'majorPent', 'major', 'mixolydian'] as const)
      for (const bars of [1, 2] as const) expect(() => makeR({ scale, bars })).not.toThrow();
    const parsed = parseExerciseId('callResponse:bars=3&check=maybe&set=500&style=polka');
    expect(parsed?.settings).toMatchObject({ bars: 1, check: 'echo', set: 99, style: 'rock' });
    expect(EXERCISE_TYPES.map((t) => t.id)).toContain('callResponse');
  });
});

describe('one Key field: key with mode, or the root of a scale', () => {
  const C = { tonic: 0, mode: 'major' as const };

  it('reads a key however it was written', () => {
    expect(readKey('9:minor', 'major', C, true)).toEqual({ tonic: 9, mode: 'minor' });
    expect(readKey('A minor', undefined, C)).toEqual({ tonic: 9, mode: 'minor' });
    expect(readKey('Am', undefined, C)).toEqual({ tonic: 9, mode: 'minor' });
    expect(readKey('B♭ major', undefined, C)).toEqual({ tonic: 10, mode: 'major' });
    expect(readKey('F#', 'minor', C)).toEqual({ tonic: 6, mode: 'minor' });
    expect(readKey('7', 'major', C)).toEqual({ tonic: 7, mode: 'major' });
    expect(readKey(7.6, 'minor', C)).toEqual({ tonic: 8, mode: 'minor' });
    // A separate mode (as settings keep it) wins, except in the Key field's own value.
    expect(readKey('A minor', 'major', C)).toEqual({ tonic: 9, mode: 'major' });
    expect(readKey('nonsense', 'banjo', C)).toEqual(C);
    expect(readPc('Eb', 0)).toBe(3);
    expect(readPc('12', 0)).toBe(11);
    expect(readPc('', 4)).toBe(4);
  });

  it('labels it Key where the exercise picks a mode, Root where the scale implies one', () => {
    const label = (t: { fields: { id: string; label: string }[] }, id: string) => t.fields.find((f) => f.id === id)?.label;
    for (const t of [progressionExercise, changesExercise, targetNotesExercise]) expect(label(t, 'key')).toBe('Key');
    for (const t of [scaleWorkout, lickExercise, callResponseExercise]) expect(label(t, 'root')).toBe('Root');
    // The Key field shows the mode; the Root field spells the note for the scale.
    const key = progressionExercise.fields.find((f) => f.id === 'key')!;
    const opts = key.options as { value: string; label: string }[];
    expect(opts.find((o) => o.value === key.get({ ...progressionExercise.defaults, key: 9, mode: 'minor' }))?.label).toBe('A minor');
    expect(key.set(progressionExercise.defaults, '10:minor')).toMatchObject({ key: 10, mode: 'minor' });
    const root = scaleWorkout.fields.find((f) => f.id === 'root')!;
    const roots = (root.options as (s: ScaleWorkoutSettings) => { value: string; label: string }[])({ ...scaleWorkout.defaults, root: 10 });
    expect(roots.find((o) => o.value === '10')?.label).toBe('B♭');
  });

  it('saved settings and exercise ids from before still load, as the same exercise', () => {
    const old = [
      `progression:${new URLSearchParams({ backing: 'rock', barsPerChord: '1', key: '9', mode: 'minor', progression: 'i–♭VII–♭VI–V', strum: 'eighths', tempo: '100', voicing: 'open' })}`,
      `changes:${new URLSearchParams({ a: 'I', b: 'IV', key: '2', mode: 'major', tempo: '80', voicing: 'open' })}`,
      `scales:${new URLSearchParams({ pattern: 'threes', position: 'box:2', root: '4', scale: 'minorPent', tempo: '80' })}`,
      `licks:${new URLSearchParams({ backing: 'blues', chords: 'blues', lick: 'all', position: 'box:1', root: '9', scale: 'minorPent', tempo: '80' })}`,
      `callResponse:${new URLSearchParams({ bars: '1', check: 'echo', chords: 'vamp', position: 'box:1', root: '9', scale: 'minorPent', set: '7', source: 'licks', style: 'rock', tempo: '90' })}`,
    ];
    for (const id of old) {
      const p = parseExerciseId(id)!;
      expect(exerciseId(p.type, p.settings)).toBe(id);
    }
  });

  it('normalises keys written by name in links and older settings', () => {
    expect(parseExerciseId(`progression:${new URLSearchParams({ key: 'A minor' })}`)!.settings).toMatchObject({ key: 9, mode: 'minor' });
    expect(parseExerciseId(`changes:${new URLSearchParams({ key: 'Em' })}`)!.settings).toMatchObject({ key: 4, mode: 'minor' });
    // A scale exercise written with the chord exercises' `key` takes it as its root.
    expect(parseExerciseId('scales:key=D')!.settings).toMatchObject({ root: 2 });
    expect(parseExerciseId('licks:key=7')!.settings).toMatchObject({ root: 7 });
    expect(parseExerciseId('callResponse:root=F%23')!.settings).toMatchObject({ root: 6 });
  });
});

describe('call and response: New phrases', () => {
  it('is a button that moves to the next phrase set, keeping it in the id', () => {
    const field = callResponseExercise.fields.find((f) => f.id === 'set')!;
    expect(field.kind).toBe('button');
    expect(field.label).toBe('New phrases');
    const s = callResponseExercise.defaults;
    const next = field.set(s, '');
    expect(next.set).toBe(2);
    expect(nextSet(99)).toBe(1);
    expect(exerciseId(callResponseExercise as never, next)).toContain('set=2');
  });
});

describe('target notes exercise', () => {
  const makeT = (s: Partial<TargetSettings> = {}) => makeExercise(targetNotesExercise as never, { ...targetNotesExercise.defaults, ...s });

  it('is listed with the other exercises', () => {
    expect(EXERCISE_TYPES.find((t) => t.id === 'targets')?.label).toBe('Target notes');
  });

  it('writes the backing band of the progression exercise, chord names and all', () => {
    const ex = makeT({ key: 0, progression: 'I–IV', barsPerChord: 1, backing: 'blues' });
    expect(ex.song.parts.map((p) => p.name)).toEqual(['Lead (you)', 'Rhythm guitar', 'Bass', 'Drums']);
    expect(ex.song.parts[0].bars.every((bar) => bar.every((b) => !b.notes.length))).toBe(true);
    expect(ex.song.parts[0].bars.map((bar) => bar[0].chord)).toEqual(['C', 'F']);
    expect(ex.song.title).toBe('Target notes: I–IV in C major');
    expect(ex.song.subtitle).toMatch(/chord tone · Blues shuffle backing/);
    expect(makeT({ aim: 'thirds' }).song.subtitle).toMatch(/3rd/);
  });

  it('keeps settings from a link valid, the aim included', () => {
    expect(parseExerciseId('targets')!.settings).toEqual(targetNotesExercise.defaults);
    const p = parseExerciseId(`targets:${new URLSearchParams({ aim: 'thirds', backing: 'none', key: 'D', mode: 'minor', progression: 'i iv' })}`)!;
    expect(p.settings).toMatchObject({ aim: 'thirds', backing: 'rock', key: 2, mode: 'minor', progression: 'i–iv' });
    expect(parseExerciseId('targets:aim=fifths')!.settings.aim).toBe('tones');
    expect(targetNotesExercise.problem({ ...targetNotesExercise.defaults, progression: 'I–Q' })).toMatch(/Q/);
  });

  it('a backing style brings its tempo', () => {
    const backing = targetNotesExercise.fields.find((f) => f.id === 'backing')!;
    expect(backing.set(targetNotesExercise.defaults, 'ballad')).toMatchObject({ backing: 'ballad', tempo: BACKINGS.find((b) => b.id === 'ballad')!.tempo, aim: 'tones' });
  });
});
