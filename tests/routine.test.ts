import { describe, expect, it } from 'vitest';
import { exerciseType, makeExercise } from '../src/practice';
import { changesExercise } from '../src/practice/changes';
import {
  advance,
  boxOfDay,
  canSwap,
  dayNumber,
  DEFAULT_ROUTINE,
  finished,
  keyOfDay,
  MAX_GAP,
  normalizeRoutine,
  owed,
  pause,
  planDay,
  plannedMinutes,
  restoreDay,
  resultText,
  resume,
  type RoutineDay,
  SLOTS,
  spentMs,
  startDay,
  stepDetail,
  stepTarget,
  swap,
  tick,
  timeUp,
} from '../src/routine';
import { keyName } from '../src/scales';

const at = (now: number, today = 0, before = {}) => ({ now, wall: 1_000_000 + now, today, before });
const dateOf = (n: number) => {
  const d = new Date(Date.UTC(1970, 0, 1) + n * 86_400_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
};

describe('key of the day', () => {
  it('counts days from local dates', () => {
    expect(dayNumber('1970-01-02')).toBe(1);
    expect(dayNumber('2026-11-17') - dayNumber('2026-11-16')).toBe(1);
    // Across a month, a year and a daylight-saving change.
    expect(dayNumber('2027-01-01') - dayNumber('2026-12-31')).toBe(1);
    expect(dayNumber('2026-03-30') - dayNumber('2026-03-28')).toBe(2);
  });

  it('goes round the circle of fifths, a major key then its relative minor', () => {
    const start = Math.ceil(dayNumber('2026-11-16') / 24) * 24; // a day with index 0
    const names = Array.from({ length: 6 }, (_, i) => keyName(keyOfDay(dateOf(start + i))));
    expect(names).toEqual(['C major', 'A minor', 'G major', 'E minor', 'D major', 'B minor']);
  });

  it('alternates major and minor every day and covers all 24 keys every 24 days', () => {
    const start = dayNumber('2026-11-16');
    const keys = Array.from({ length: 24 }, (_, i) => keyOfDay(dateOf(start + i)));
    keys.forEach((k, i) => i && expect(k.mode).not.toBe(keys[i - 1].mode));
    expect(new Set(keys.map((k) => `${k.tonic}${k.mode}`)).size).toBe(24);
    expect(keyOfDay(dateOf(start + 24))).toEqual(keys[0]);
  });

  it('moves to the next box each time round the circle', () => {
    const start = Math.ceil(dayNumber('2026-11-16') / 24) * 24;
    const boxes = [0, 24, 48, 72, 96, 120].map((n) => boxOfDay(dateOf(start + n)));
    expect(boxes.slice(0, 5).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(boxes[5]).toBe(boxes[0]);
    expect(boxOfDay(dateOf(start))).toBe(boxOfDay(dateOf(start + 23)));
  });
});

describe('steps', () => {
  it('every exercise can be written on every day of the cycle', () => {
    const start = dayNumber('2026-11-16');
    for (let i = 0; i < 24 * 5; i += 1) {
      const date = dateOf(start + i);
      for (const slot of SLOTS)
        for (const use of slot.uses) {
          const t = stepTarget(use, date);
          if (t.kind === 'exercise') expect(() => makeExercise(exerciseType(t.type)!, t.settings), `${use} on ${date}`).not.toThrow();
          else if (t.kind === 'changes') expect(changesExercise.problem(changesExercise.normalize(t.settings))).toBe('');
          else expect(t.scale.root).toBe(keyOfDay(date).tonic);
          expect(stepDetail(use, date)).toBeTruthy();
        }
    }
  });

  it('fills settings from the key of the day', () => {
    const date = '2026-11-16';
    const key = keyOfDay(date);
    const scales = stepTarget('scales', date);
    expect(scales.kind === 'exercise' && scales.settings.root).toBe(key.tonic);
    expect(scales.kind === 'exercise' && scales.settings.scale).toBe(key.mode === 'minor' ? 'minorPent' : 'majorPent');
    const changes = stepTarget('changes', date);
    expect(changes.kind === 'changes' && [changes.settings.key, changes.settings.mode]).toEqual([key.tonic, key.mode]);
    // The improv steps share one backing track, so a solo review and the target game log on the same song.
    expect(stepTarget('targets', date)).toEqual(stepTarget('solo', date));
  });
});

describe('settings', () => {
  it('defaults to a 20-minute routine of four steps', () => {
    const d = planDay(DEFAULT_ROUTINE, '2026-11-16');
    expect(d.steps.map((s) => s.use)).toEqual(['scales', 'drill', 'changes', 'targets']);
    expect(plannedMinutes(d)).toBe(20);
  });

  it('corrects what it reads from storage', () => {
    const s = normalizeRoutine({ steps: { scales: { on: false, minutes: 999, use: 'licks' }, improv: { use: 'nope', minutes: 0 } }, auto: false });
    expect(s.steps.scales).toEqual({ on: false, minutes: 60, use: 'licks' });
    expect(s.steps.improv).toEqual({ on: true, minutes: 1, use: 'targets' });
    expect(s.steps.drill).toEqual(DEFAULT_ROUTINE.steps.drill);
    expect(s.auto).toBe(false);
    expect(normalizeRoutine(null)).toEqual(DEFAULT_ROUTINE);
  });

  it('leaves out steps that are off, keeping the order', () => {
    const s = normalizeRoutine({ steps: { drill: { on: false }, changes: { minutes: 10 } } });
    const d = planDay(s, '2026-11-16');
    expect(d.steps.map((x) => [x.slot, x.minutes])).toEqual([
      ['scales', 5],
      ['changes', 10],
      ['improv', 8],
    ]);
  });
});

describe('sequencing', () => {
  const day = () => planDay(DEFAULT_ROUTINE, '2026-11-16');

  it('runs the steps in order: start, next, skip, to the end', () => {
    const d = day();
    expect(d.current).toBe(-1);
    startDay(d, at(0, 0, { rounds: 1 }));
    expect(d.steps.map((s) => s.status)).toEqual(['active', 'todo', 'todo', 'todo']);
    expect(d.steps[0].before).toEqual({ rounds: 1 });
    startDay(d, at(10)); // starting twice does nothing
    expect(d.current).toBe(0);
    expect(advance(d, 'done', 'top speed 90%', at(1000))?.slot).toBe('drill');
    expect(advance(d, 'skipped', '', at(2000))?.slot).toBe('changes');
    advance(d, 'done', '', at(3000));
    expect(advance(d, 'done', 'all good', at(4000))).toBeNull();
    expect(finished(d)).toBe(true);
    expect(d.running).toBe(false);
    expect(d.steps.map((s) => s.status)).toEqual(['done', 'skipped', 'done', 'done']);
    expect(d.steps[0].result).toBe('top speed 90%');
    expect(advance(d, 'done', '', at(5000))).toBeNull();
  });

  it('times only the active step, only while running', () => {
    const d = day();
    startDay(d, at(0));
    tick(d, 1000);
    tick(d, 2500);
    expect(d.steps[0].elapsed).toBe(2500);
    pause(d, 3000);
    tick(d, 60_000);
    expect(d.steps[0].elapsed).toBe(3000);
    resume(d, 60_000);
    advance(d, 'done', '', at(61_000));
    tick(d, 62_000);
    expect(d.steps.map((s) => s.elapsed)).toEqual([4000, 1000, 0, 0]);
    expect(spentMs(d)).toBe(5000);
  });

  it("doesn't count a long gap (a hidden tab, a sleeping computer)", () => {
    const d = day();
    startDay(d, at(0));
    tick(d, 600_000);
    expect(d.steps[0].elapsed).toBe(MAX_GAP);
  });

  it("knows when a step's time is up", () => {
    const d = day();
    startDay(d, at(0));
    for (let t = 1000; t <= 5 * 60_000; t += 1000) {
      expect(timeUp(d)).toBe(false);
      tick(d, t);
    }
    expect(timeUp(d)).toBe(true);
  });

  it('swaps a step for the next exercise in its slot, keeping its time', () => {
    const d = day();
    startDay(d, at(0));
    expect(swap(d, at(500), 1)).toBeNull(); // find the note has no other
    expect(canSwap(d.steps[1])).toBe(false);
    tick(d, 1000);
    expect(swap(d, at(1000, 0, { notes: 3 }))).toBe('licks');
    expect(d.steps[0]).toMatchObject({ use: 'licks', elapsed: 1000, before: { notes: 3 }, since: 1_001_000 });
    expect(swap(d, at(1000))).toBe('scales');
    // A later step can be swapped before it starts.
    expect(swap(d, at(1000), 3)).toBe('solo');
    expect(swap(d, at(1000), 3)).toBe('echo');
    expect(swap(d, at(1000), 3)).toBe('targets');
    advance(d, 'done', '', at(2000));
    expect(swap(d, at(2000), 0)).toBeNull(); // done is done
  });

  it('comes back after a reload, paused, only on the same day', () => {
    const d = day();
    startDay(d, at(0));
    tick(d, 1500);
    advance(d, 'done', 'x', at(2000));
    const saved = JSON.parse(JSON.stringify(d)) as RoutineDay;
    const back = restoreDay(saved, '2026-11-16')!;
    expect(back.current).toBe(1);
    expect(back.running).toBe(false);
    expect(back.steps[0]).toMatchObject({ status: 'done', elapsed: 2000, result: 'x' });
    tick(back, 9000);
    expect(back.steps[1].elapsed).toBe(0);
    resume(back, 9000);
    tick(back, 10_000);
    expect(back.steps[1].elapsed).toBe(1000);
    expect(restoreDay(saved, '2026-11-17')).toBeNull();
    expect(restoreDay({ ...saved, steps: [{ ...saved.steps[0], use: 'nope' }] }, '2026-11-16')).toBeNull();
    expect(restoreDay(null, '2026-11-16')).toBeNull();
  });
});

describe('time accounting', () => {
  it("tops the log up to the step's clock", () => {
    // 5 minutes on the clock, nothing logged by the exercise (find the note logs no time).
    expect(owed(300_000, 1_000_000, 1_000_000)).toBe(300_000);
    // Playback logged 3 of the 5 minutes.
    expect(owed(300_000, 1_180_000, 1_000_000)).toBe(120_000);
  });

  it('never counts the same time twice', () => {
    // Four minutes of one-minute changes logged 4 × 60 s while the clock ran 4:10: only 10 s more.
    expect(owed(250_000, 240_000, 0)).toBe(10_000);
    // The exercise logged more than the clock (a minute finished after a pause): nothing owed.
    expect(owed(50_000, 60_000, 0)).toBe(0);
    // Once paid, nothing more is owed until the clock moves on.
    const base = 500;
    let today = base;
    const pay = (elapsed: number) => (today += owed(elapsed, today, base));
    pay(30_000);
    pay(30_000);
    expect(today - base).toBe(30_000);
    today += 60_000; // a minute of changes is logged
    pay(70_000);
    expect(today - base).toBe(90_000);
    pay(100_000);
    expect(today - base).toBe(100_000);
  });

  it('a routine adds max(clock, logged) per step to the day', () => {
    const d = planDay(DEFAULT_ROUTINE, '2026-11-16');
    let today = 0;
    const commit = () => {
      const s = d.steps[d.current];
      today += owed(s.elapsed, today, s.base);
    };
    startDay(d, at(0, today));
    for (let t = 1000; t <= 60_000; t += 1000) tick(d, t);
    today += 40_000; // 40 s of playback in the first minute
    commit();
    advance(d, 'done', '', at(60_000, today));
    for (let t = 61_000; t <= 90_000; t += 1000) tick(d, t);
    commit();
    expect(today).toBe(90_000);
  });
});

describe('results', () => {
  it('describes what each step added', () => {
    expect(resultText('drill', { asked: 2, solved: 2, found: 5, wrong: 0 }, { asked: 6, solved: 5, found: 14, wrong: 1 })).toBe('3 of 4 answered, 90% accuracy');
    expect(resultText('changes', { rounds: 1, best: 20 }, { rounds: 3, best: 24 })).toBe('2 minutes, best 24 changes');
    expect(resultText('changes', {}, {})).toBe('no full minutes');
    expect(resultText('scales', {}, { speed: 110, bpm: 88 })).toBe('top speed 110% (♩88)');
    expect(resultText('targets', { hits: 1 }, { hits: 7, misses: 2 })).toBe('6 of 8 chord changes landed (75%)');
    expect(resultText('echo', {}, { rounds: 4, echoed: 3 })).toBe('3 of 4 calls echoed');
    expect(resultText('solo', {}, { notes: 40, inScale: 36, strong: 8, strongTones: 6 })).toBe('40 notes, 90% in the scale, 75% chord tones on strong beats');
  });
});
