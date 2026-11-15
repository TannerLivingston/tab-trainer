import * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { nameChord } from '../src/chords';
import { fromNumeral, numeralFor, parseChord, splitProgression, toNumeral, type KeyRef } from '../src/numerals';
import { EXERCISE_TYPES, exerciseId, makeExercise, parseExerciseId } from '../src/practice';
import { diatonicChords, PRESETS, progressionExercise, type ProgressionSettings } from '../src/practice/progression';
import { exerciseOf, exerciseScore } from '../src/practice/score';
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
