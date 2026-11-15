import { describe, expect, it } from 'vitest';
import { degreeWord, type DrillNeck, makeQuestion, NoteDrill, question, type Question, spotsOf } from '../src/noteDrill';
import type { PitchReading } from '../src/pitch';
import { scaleDegrees, scaleShapes, spell } from '../src/scales';

const STD = [64, 59, 55, 50, 45, 40];
const names = (pc: number) => spell(pc, 9, 'minor');
const wholeNeck: DrillNeck = { tuning: STD, frets: [0, 12], name: names, scale: null, where: '' };
const box2 = scaleShapes({ root: 9, type: 'minorPent' }, STD, 'box')[1];
const inBox2: DrillNeck = { ...wholeNeck, frets: box2.window, scale: { root: 9, degrees: scaleDegrees({ root: 9, type: 'minorPent' }) }, where: 'box 2' };

const reading = (midi: number, clarity = 0.95): PitchReading => ({ freq: 440 * 2 ** ((midi - 69) / 12), midi, clarity, rms: 0.05 });

/** A drill that always asks `q`. */
function drillOf(q: Question) {
  const done: [boolean, number, number][] = [];
  const d = new NoteDrill(() => q, { onDone: (_q, solved, found, wrong) => done.push([solved, found, wrong]) });
  d.start();
  return { d, done };
}

describe('questions', () => {
  it('every G: each octave of G up to fret 12', () => {
    const q = question(wholeNeck, 'note', 7);
    expect(q.text).toBe('every G');
    expect(q.targets).toEqual([43, 55, 67]);
    expect(q.need).toBe('all');
    // Low E 3; D 5, A 10, open G; B 8, high E 3, G 12.
    expect(q.spots).toHaveLength(7);
  });

  it('every ♭3 in box 2: only the frets of that box', () => {
    const q = question(inBox2, 'degree', 0);
    expect(q.text).toBe('every ♭3 in box 2');
    expect(q.spots.every((s) => s.fret >= box2.window[0] && s.fret <= box2.window[1])).toBe(true);
    expect(q.targets).toEqual([48, 60, 72]);
    expect(question(inBox2, 'degree', 9).text).toBe('every root in box 2');
  });

  it('the 5th of A: any E counts', () => {
    const q = question(wholeNeck, 'interval', 4, 9);
    expect(q.text).toBe('the 5th of A');
    expect(q.need).toBe('one');
    expect(question(wholeNeck, 'interval', 0, 9).text).toBe('the ♭3 of A');
  });

  it('asks about the scale on show, never twice in a row, and always something playable', () => {
    let seed = 1;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let prev: Question | null = null;
    const kinds = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const q = makeQuestion(inBox2, rng, prev);
      expect(q.text).not.toBe(prev?.text);
      expect(q.targets.length).toBeGreaterThan(0);
      if (q.kind !== 'interval') expect(inBox2.scale!.degrees.has(q.pc)).toBe(true);
      kinds.add(q.kind);
      prev = q;
    }
    expect([...kinds].sort()).toEqual(['degree', 'interval', 'note']);
    // No scale on show: no degree questions.
    for (let i = 0; i < 50; i++) expect(makeQuestion(wholeNeck, rng).kind).not.toBe('degree');
  });

  it('finds every spot of a note in play', () => {
    expect(spotsOf({ ...wholeNeck, frets: [5, 8] }, 9).map((s) => `${s.string}:${s.fret}`)).toEqual(['0:5', '3:7', '5:5']);
  });
});

describe('the drill', () => {
  it('marks each octave found and finishes when all are found', () => {
    const { d, done } = drillOf(question(wholeNeck, 'note', 7));
    expect(d.hear(55)).toBe('found');
    expect(d.hear(55)).toBe('again');
    expect(d.hear(43)).toBe('found');
    expect(d.solved).toBe(false);
    expect(d.hear(67)).toBe('solved');
    expect(d.tally).toMatchObject({ asked: 1, solved: 1, found: 3, wrong: 0 });
    expect(done).toEqual([[true, 3, 0]]);
    // Nothing counts until the next question.
    expect(d.hear(60)).toBe('ignored');
    d.next();
    expect(d.tally.asked).toBe(2);
    expect(d.found.size).toBe(0);
  });

  it('counts wrong notes, and ignores the right note outside the frets in play', () => {
    const { d } = drillOf(question(inBox2, 'degree', 0));
    expect(d.hear(61)).toBe('wrong');
    expect(d.lastWrong).toBe(61);
    expect(d.hear(36)).toBe('ignored'); // a C, but not in box 2
    expect(d.tally).toMatchObject({ found: 0, wrong: 1 });
  });

  it('takes any octave for "the 5th of A"', () => {
    const { d } = drillOf(question(wholeNeck, 'interval', 4, 9));
    expect(d.hear(88)).toBe('solved');
  });

  it('skipping counts the question as skipped and hands it back to show the answers', () => {
    const { d, done } = drillOf(question(wholeNeck, 'note', 7));
    d.hear(55);
    d.hear(56);
    expect(d.skip()?.text).toBe('every G');
    expect(d.tally.skipped).toBe(1);
    expect(done).toEqual([[false, 1, 1]]);
  });

  it('hears a mic note once, when it has held for two frames, and not glitches', () => {
    const { d } = drillOf(question(wholeNeck, 'note', 7));
    expect(d.onPitch(reading(55))).toBe('ignored');
    expect(d.onPitch(reading(55))).toBe('found');
    // Still ringing: not heard again.
    expect(d.onPitch(reading(55))).toBe('ignored');
    expect(d.tally.found).toBe(1);
    // An unclear reading doesn't count; a wrong note held does.
    d.onPitch(reading(61, 0.5));
    d.onPitch(reading(61, 0.5));
    expect(d.tally.wrong).toBe(0);
    d.onPitch(reading(61));
    expect(d.onPitch(reading(61))).toBe('wrong');
    // A MIDI note counts at once.
    expect(d.onMidiNote(43)).toBe('found');
  });

  it('asks nothing and hears nothing when stopped', () => {
    const { d } = drillOf(question(wholeNeck, 'note', 7));
    d.stop();
    expect(d.hear(55)).toBe('ignored');
    expect(d.question).toBeNull();
  });
});

describe('degree words', () => {
  it('says degrees the way a teacher would', () => {
    expect(['R', '2', '♭3', '3', '4', '♭5', '5', '6', '♭7', '7'].map(degreeWord)).toEqual(['root', '2nd', '♭3', '3rd', '4th', '♭5', '5th', '6th', '♭7', '7th']);
    expect(question(inBox2, 'degree', 2).text).toBe('every 4th in box 2');
  });
});
