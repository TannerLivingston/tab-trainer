// One-minute changes (roadmap #4) in the Practice dialog: with "One-minute changes" picked as the
// exercise, the dialog shows the two chords, a big countdown and the count. Start gives a three-second
// count-in, then a minute of switching; the mic (or a MIDI instrument, as in wait mode) recognises
// each chord, and a switch counts when the new one is heard after the other (src/changes.ts). A
// finished minute goes into the practice log with its pair; stopping early logs nothing.
import { ChangeCounter, MINUTE_MS, verdict, type Which } from '../changes';
import { optionalTones } from '../chordTones';
import type { PitchReading } from '../pitch';
import { type ExerciseType, exerciseId, parseExerciseId, type Settings } from '../practice';
import { type ChangePair, changePair, changesExercise, type ChangesSettings } from '../practice/changes';
import { voicingOptions } from '../practice/voicings';
import { PracticeLog } from '../practiceLog';
import { audition, chordCard, restoreFocus, strum } from './chordCards';
import { $, isPlaying, persistPrefs, prefs, segmented, segmentedMark, setPlaying } from './ctx';
import { drillOn, setDrill } from './drill';
import { inputStarting, releaseInput, setWait, startInput, waitWanted } from './mic';
import { midiIn, practiceLog } from './parts';

const COUNT_IN_MS = 3000;
const RECENT = 6;

type Phase = 'idle' | 'countIn' | 'running';
let phase: Phase = 'idle';
let settings: ChangesSettings = changesExercise.defaults;
let pair: ChangePair | null = null;
let counter: ChangeCounter | null = null;
/** When the minute starts (after the count-in), in performance.now() time. */
let startAt = 0;
let timer = 0;
/** Puts settings into the Practice dialog (a recent pair was picked). */
let choose: (s: Settings) => void = () => {};

/** A round is on (counting in, or the minute itself). */
export const changesOn = () => phase !== 'idle';

const type = changesExercise as unknown as ExerciseType;

/**
 * Show the panel for these settings, or hide it when another exercise type is picked. Called
 * whenever the dialog's settings change; during a round they're locked, so it leaves them be.
 */
export function renderChanges(current: ExerciseType, s: Settings, problem: string, pick: (s: Settings) => void) {
  choose = pick;
  const on = current.id === changesExercise.id;
  $('pxChanges').hidden = !on;
  if (!on) return void stopChanges();
  if (phase !== 'idle') return;
  settings = changesExercise.normalize(s);
  pair = problem ? null : changePair(settings);
  $<HTMLButtonElement>('cmStart').disabled = !!problem;
  segmentedMark('cmInput', prefs.waitInput);
  drawPair();
  drawClock(MINUTE_MS);
  drawCount(0);
  drawBest();
  drawRecent();
}

function drawPair() {
  const host = $('cmPair');
  host.replaceChildren();
  $('cmTitle').textContent = pair ? `One minute: ${pair.chords[0].name} ↔ ${pair.chords[1].name}` : 'One minute';
  if (!pair) return;
  pair.chords.forEach((c, i) => {
    const card = chordCard({
      ...c,
      className: 'cm-card',
      title: `Hear ${c.name}${c.note ? `: ${c.note}` : ''}`,
      onPlay: () => strum(c.pitches, 0),
      // Another voicing goes into the settings (and the song version), like the key's chords.
      browse:
        c.chord && c.style
          ? {
              id: `pair${i}`,
              options: voicingOptions(c.chord, c.style),
              step: (v) => {
                choose(changesExercise.pickVoicing!(settings, c.chord!, v.frets));
                audition(v);
              },
            }
          : undefined,
    });
    card.dataset.which = String(i);
    host.append(card);
  });
  restoreFocus(host);
}

function drawClock(msLeft: number) {
  const el = $('cmTime');
  if (phase === 'countIn') {
    el.textContent = String(Math.max(1, Math.ceil((startAt - performance.now()) / 1000)));
    el.classList.add('counting-in');
    return;
  }
  el.classList.remove('counting-in');
  const s = Math.max(0, Math.ceil(msLeft / 1000));
  el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  el.classList.toggle('ending', phase === 'running' && s <= 10);
}

function drawCount(n: number) {
  $('cmCount').textContent = String(n);
  $('cmCountLabel').textContent = n === 1 ? 'change' : 'changes';
  $('pxChanges').dataset.count = String(n);
}

function drawBest() {
  const best = pair ? PracticeLog.changesBest(pair.id) : null;
  $('cmBest').innerHTML = pair && best !== null ? `Best: <b>${best}</b> change${best === 1 ? '' : 's'}` : '';
}

function drawRecent() {
  const host = $('cmRecent');
  host.replaceChildren();
  const recent = prefs.changesRecent.map((id) => parseExerciseId(id)).filter((p) => p?.type.id === changesExercise.id && !changesExercise.problem(p.settings as ChangesSettings));
  if (!recent.length) return;
  const label = document.createElement('span');
  label.className = 'cm-recent-label';
  label.textContent = 'Recent pairs';
  host.append(label);
  for (const r of recent) {
    const p = changePair(r!.settings as ChangesSettings);
    const best = PracticeLog.changesBest(p.id);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip-toggle';
    b.textContent = `${p.chords[0].name} ↔ ${p.chords[1].name}${best !== null ? `, ${best}` : ''}`;
    b.title = `Practise ${p.id}${best !== null ? ` (best: ${best} a minute)` : ''}`;
    b.setAttribute('aria-pressed', String(pair?.id === p.id && exerciseId(type, settings) === exerciseId(type, r!.settings)));
    b.onclick = () => choose(r!.settings);
    host.append(b);
  }
}

function rememberPair() {
  const id = exerciseId(type, settings);
  prefs.changesRecent = [id, ...prefs.changesRecent.filter((x) => x !== id)].slice(0, RECENT);
  persistPrefs();
}

/** Lock the dialog's settings during a round, so the pair can't change under the count. */
function lock(on: boolean) {
  $('practiceModal').querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('#pxTypes button, #pxFields [data-field], #cmRecent button, #cmPair button, #cmInput button, #pxCreate').forEach((el) => {
    if (on) el.dataset.wasDisabled = String(el.disabled);
    el.disabled = on || el.dataset.wasDisabled === 'true';
    if (!on) delete el.dataset.wasDisabled;
  });
  $('pxChanges').classList.toggle('running', on);
  $('cmStart').textContent = on ? 'Stop' : 'Start the minute';
}

function status(text: string) {
  $('cmStatus').textContent = text;
}

async function start() {
  if (phase !== 'idle' || !pair) return;
  if (waitWanted()) await setWait(false);
  if (drillOn()) await setDrill(false);
  if (isPlaying()) setPlaying(false);
  status('Starting to listen…');
  const how = await startInput('changes');
  if (how === undefined) return; // stopped, or the dialog closed, before it could listen
  if (!how) return status("Can't listen for your chords: allow the microphone or MIDI, then start again.");
  const chords = pair.chords;
  // Extensions are optional: a 13 chord counts on its shell.
  const optional = chords.map((c) => (c.chord ? optionalTones(c.chord) : [])) as [number[], number[]];
  counter = new ChangeCounter(
    [chords[0].pitches, chords[1].pitches],
    (which, counted, count) => {
      markChord(which);
      if (counted) drawCount(count);
    },
    optional,
  );
  phase = 'countIn';
  startAt = performance.now() + COUNT_IN_MS;
  rememberPair();
  lock(true);
  drawCount(0);
  status(`Get ready: ${how}. Start on ${chords[0].name} or ${chords[1].name}.`);
  timer = window.setInterval(tick, 100);
  tick();
}

function tick() {
  const now = performance.now();
  if (phase === 'countIn' && now >= startAt) {
    phase = 'running';
    // Whatever was heard during the count-in doesn't count; a chord held through "go" is picked up again.
    counter?.reset();
    drawCount(0);
    markChord(null);
    status('Go! Switch back and forth.');
  }
  if (phase === 'running' && now - startAt >= MINUTE_MS) return finish();
  drawClock(MINUTE_MS - Math.max(0, now - startAt));
}

function markChord(which: Which | null) {
  $('cmPair').querySelectorAll<HTMLElement>('.cm-card').forEach((c) => c.classList.toggle('current', c.dataset.which === String(which)));
}

function finish() {
  const count = counter?.count ?? 0;
  const p = pair!;
  const before = PracticeLog.changesBest(p.id);
  practiceLog.recordChanges(p.id, count);
  end();
  drawCount(count);
  drawClock(0);
  const n = `${count} change${count === 1 ? '' : 's'} in a minute`;
  const v = verdict(count, before);
  status(
    v === 'first'
      ? `${n}: your first round of ${p.id}.`
      : v === 'best'
        ? `${n}: a new personal best (it was ${before})!`
        : v === 'tie'
          ? `${n}: equal to your best.`
          : `${n}. Your best for ${p.id} is ${before}.`,
  );
  $('pxChanges').dataset.rounds = String(Number($('pxChanges').dataset.rounds ?? 0) + 1);
}

/** Stop a round before the minute is up (or the dialog closed): nothing is logged. */
export function stopChanges() {
  if (inputStarting('changes')) {
    releaseInput('changes');
    status('');
  }
  if (phase === 'idle') return;
  end();
  drawClock(MINUTE_MS);
  status('Stopped. Only a whole minute is logged.');
}

function end() {
  phase = 'idle';
  clearInterval(timer);
  counter = null;
  markChord(null);
  lock(false);
  releaseInput();
  drawBest();
  drawRecent();
}

let hearingAt = 0;
/** A mic reading: counted during a round, and shown as what's heard. */
export function changesPitch(r: PitchReading) {
  if (!counter) return;
  counter.onReading(r, performance.now());
  const now = performance.now();
  if (now - hearingAt < 80 || midiIn.running) return;
  hearingAt = now;
  const heard = counter.hearing;
  const quiet = r.rms < 0.004;
  showHeard(heard !== null ? pair!.chords[heard].name : quiet ? '–' : 'neither', Math.min(1, Math.sqrt(r.rms / 0.08)), heard !== null);
}

export function changesMidi(midi: number) {
  if (!counter) return;
  counter.onMidiNote(midi, performance.now());
  showHeard(counter.last !== null ? pair!.chords[counter.last].name : '–', 1, counter.last !== null);
}

function showHeard(text: string, level: number, match: boolean) {
  const el = $('cmHeard');
  el.style.setProperty('--level', level.toFixed(2));
  el.querySelector('i')!.textContent = text;
  el.classList.toggle('match', match);
}

export function init() {
  $('cmStart').onclick = () => (changesOn() || inputStarting('changes') ? stopChanges() : start());
  segmented('cmInput', prefs.waitInput, (v) => {
    prefs.waitInput = v as typeof prefs.waitInput;
    persistPrefs();
    // The same setting as wait mode's, in Display.
    segmentedMark('waitInput', v);
  });
}
