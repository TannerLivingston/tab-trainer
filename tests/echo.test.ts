import { describe, expect, it } from 'vitest';
import { ECHO_EARLY, ECHO_LATE, echoAccuracy, EchoGame, type EchoNote, type EchoResult, type EchoRound, scoreEcho } from '../src/echo';
import type { PitchReading } from '../src/pitch';

// A–C–D–C–A (the minor pentatonic "hammer and pull" shape), as pitch classes.
const phrase: EchoNote[] = [57, 60, 62, 60, 57].map((midi) => ({ pc: midi % 12, midi }));

describe('scoring an echo', () => {
  it('counts the right notes in the right order', () => {
    expect(scoreEcho(phrase, [57, 60, 62, 60, 57])).toEqual({ expected: 5, matched: 5, missed: 0, wrong: 0, ok: true });
  });

  it('takes any octave, and a held or repeated note as one', () => {
    expect(scoreEcho(phrase, [45, 72, 72, 74, 60, 69]).ok).toBe(true);
    const repeated: EchoNote[] = [{ pc: 9 }, { pc: 9 }, { pc: 0 }];
    expect(scoreEcho(repeated, [9, 0])).toMatchObject({ expected: 2, matched: 2, ok: true });
  });

  it('does not take a wrong note', () => {
    const s = scoreEcho(phrase, [57, 60, 63, 60, 57]);
    expect(s.ok).toBe(false);
    expect(s.wrong).toBe(1);
    expect(s.missed).toBe(1);
    // An extra note in the middle of an otherwise perfect echo.
    expect(scoreEcho(phrase, [57, 60, 61, 62, 60, 57])).toMatchObject({ matched: 5, wrong: 1, ok: false });
  });

  it('does not take the notes out of order, or half the phrase', () => {
    expect(scoreEcho(phrase, [57, 62, 60, 57]).ok).toBe(false);
    expect(scoreEcho(phrase, [57, 60, 62])).toMatchObject({ matched: 3, missed: 2, wrong: 0, ok: false });
    expect(scoreEcho(phrase, [])).toMatchObject({ matched: 0, missed: 5, ok: false });
  });

  it('lets a bend or slide pass through notes, and the call ring on before you start', () => {
    // D bent up to E passes D♯ on the way.
    const bend: EchoNote[] = [{ pc: 4, passing: [2, 3] }, { pc: 0 }, { pc: 9 }];
    expect(scoreEcho(bend, [62, 63, 64, 60, 57]).ok).toBe(true);
    expect(scoreEcho(bend, [63, 64, 60, 57]).ok).toBe(true);
    // …but D♯ elsewhere is wrong.
    expect(scoreEcho(bend, [64, 60, 63, 57]).ok).toBe(false);
    // The call's last note, still ringing as the gap opens, is not your first note.
    expect(scoreEcho(phrase, [55, 57, 60, 62, 60, 57], { leadIn: [7] }).ok).toBe(true);
    expect(scoreEcho(phrase, [57, 60, 55, 62, 60, 57], { leadIn: [7] }).ok).toBe(false);
  });

  it('lets late notes finish an echo, but never count against it', () => {
    expect(scoreEcho(phrase, [57, 60, 62, { pc: 0, late: true }, { pc: 9, late: true }]).ok).toBe(true);
    expect(scoreEcho(phrase, [57, 60, 62, 60, 57, { pc: 1, late: true }]).ok).toBe(true);
  });

  it('accuracy is notes in order over notes asked for plus wrong ones', () => {
    expect(echoAccuracy({ notes: 8, of: 10, wrong: 0 })).toBeCloseTo(0.8);
    expect(echoAccuracy({ notes: 10, of: 10, wrong: 10 })).toBeCloseTo(0.5);
    expect(echoAccuracy({ notes: 0, of: 0, wrong: 0 })).toBe(0);
  });
});

describe('the call-and-response game', () => {
  const BAR = 3840;
  /** Two rounds: call in bar 1, answer in bar 2; call in bar 3, answer in bar 4. */
  const rounds: EchoRound[] = [0, 1].map((i) => ({
    index: i,
    callStart: i * 2 * BAR,
    start: (i * 2 + 1) * BAR,
    end: (i * 2 + 2) * BAR,
    notes: phrase,
    leadIn: [9],
    name: `call ${i + 1}`,
  }));

  function setup() {
    const results: EchoResult[] = [];
    const game = new EchoGame({ onResult: (r) => results.push(r) });
    game.start(rounds, 0);
    /** Move playback forward in steps to `tick`, as the player does. */
    let at = 0;
    const playTo = (tick: number) => {
      for (; at < tick; at = Math.min(tick, at + 480)) game.onPosition(at);
      game.onPosition((at = tick));
    };
    return { game, results, playTo };
  }

  it('listens only in the gap, and scores it when the gap is over', () => {
    const { game, results, playTo } = setup();
    playTo(BAR / 2);
    expect(game.phase).toBe('call');
    [57, 60, 62, 60, 57].forEach((m) => game.hear(m)); // the speakers playing the call: ignored
    expect(game.heard).toEqual([]);
    playTo(BAR + 100);
    expect(game.phase).toBe('answer');
    [57, 60, 62, 60, 57].forEach((m) => game.hear(m));
    playTo(2 * BAR + ECHO_LATE + 1);
    expect(results).toHaveLength(1);
    expect(results[0].score.ok).toBe(true);
    expect(results[0].heard).toEqual([9, 0, 2, 0, 9]);
    expect(game.tally).toMatchObject({ echoed: 1, missed: 0, notes: 5, of: 5, streak: 1 });
    expect(game.phase).toBe('call');
  });

  it('tolerates timing: early, bunched up, spread out or a little late', () => {
    const { game, results, playTo } = setup();
    // Round 1: the first note a touch early, the rest bunched at the end of the gap.
    playTo(BAR - ECHO_EARLY + 10);
    game.hear(57);
    playTo(2 * BAR - 200);
    [60, 62, 60].forEach((m) => game.hear(m));
    playTo(2 * BAR + ECHO_LATE / 2);
    game.hear(57); // late
    // Round 2: spread out over the whole gap.
    [57, 60, 62, 60, 57].forEach((m, i) => {
      playTo(3 * BAR + i * 700);
      game.hear(m);
    });
    playTo(4 * BAR + ECHO_LATE + 1);
    expect(results.map((r) => r.score.ok)).toEqual([true, true]);
    expect(game.tally).toMatchObject({ echoed: 2, streak: 2, best: 2 });
  });

  it('does not tolerate wrong notes, or silence', () => {
    const { game, results, playTo } = setup();
    playTo(BAR + 10);
    [57, 60, 61, 60, 57].forEach((m) => game.hear(m));
    playTo(4 * BAR + ECHO_LATE + 1);
    expect(results.map((r) => r.score.ok)).toEqual([false, false]);
    expect(results[0].score).toMatchObject({ wrong: 1, missed: 1 });
    expect(results[1].heard).toEqual([]);
    expect(game.tally).toMatchObject({ echoed: 0, missed: 2, wrong: 1, streak: 0 });
  });

  it('scores the last gap when the loop wraps round at its end, but not after a seek', () => {
    const { game, results, playTo } = setup();
    playTo(3 * BAR + 10);
    [57, 60, 62, 60, 57].forEach((m) => game.hear(m));
    playTo(4 * BAR - 100);
    game.onPosition(0, true); // the loop starts again (the player calls it a seek)
    expect(results.map((r) => [r.round.index, r.score.ok])).toEqual([
      [0, false],
      [1, true],
    ]);
    // A seek into the middle of a gap and away again scores nothing.
    game.onPosition(BAR + 500, true);
    game.hear(57);
    game.onPosition(0, true);
    expect(results).toHaveLength(2);
    expect(game.current?.index).toBe(0);
  });

  it('hears the mic: a clear note once it has held for a moment', () => {
    const { game, playTo } = setup();
    playTo(BAR + 10);
    const reading = (midi: number, clarity = 0.95): PitchReading => ({ midi, clarity, freq: 440 * 2 ** ((midi - 69) / 12), rms: 0.05 }) as PitchReading;
    game.onPitch(reading(57));
    expect(game.heard).toHaveLength(0);
    game.onPitch(reading(57));
    game.onPitch(reading(57));
    expect(game.heard.map((h) => h.midi)).toEqual([57]);
    game.onPitch(reading(61, 0.3)); // a smeared reading: nothing
    game.onPitch(reading(60.1));
    game.onPitch(reading(59.9));
    expect(game.heard.map((h) => h.midi)).toEqual([57, 60]);
    // Transposed playback: what you play is corrected back.
    game.onMidiNote(64, 2);
    expect(game.heard.map((h) => h.midi)).toEqual([57, 60, 62]);
  });
});
