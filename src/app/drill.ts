// Find the note (roadmap #7) on the fretboard: a "Find the note" toggle in its header, and a bar
// above the neck with the question, what the mic hears, the tally and Skip. The answers stay hidden
// (the scale, chord tones and limits step back) until you play them; Skip shows where they were.
// Listens to the microphone or a MIDI instrument (like wait mode), and clicks on the neck count too.
import { type DrillMark } from '../fretboard';
import { makeQuestion, type DrillNeck, NoteDrill } from '../noteDrill';
import { toast } from '../toast';
import type { PitchReading } from '../pitch';
import { STANDARD_TUNING } from '../scaleControls';
import { scaleDegrees, shapePhrase } from '../scales';
import { accuracy } from '../targetGame';
import { noteName, tuningInfo } from '../tuning';
import { $, api, app, escapeHtml, state } from './ctx';
import { spellPc } from './fretboardAids';
import { releaseInput, setWait, startInput, waitWanted } from './mic';
import { fretboard, midiIn, practiceLog, scaleControls } from './parts';

/** The neck the questions are about: the fretboard's track (or standard tuning with no song), and the scale shape on show. */
function neck(): DrillNeck | null {
  let tuning = STANDARD_TUNING;
  let capo = 0;
  if (api.score) {
    const track = api.score.tracks[state.fbTrack];
    if (!track || !tuningInfo(track)) return null;
    tuning = track.staves[0].tuning;
    capo = track.staves[0].capo;
  }
  const shown = scaleControls.current();
  const shape = shown?.shape ?? null;
  return {
    tuning,
    frets: shape ? shape.window : [capo, capo + 12],
    name: spellPc,
    scale: shown ? { root: shown.choice.root, degrees: scaleDegrees(shown.choice) } : null,
    where: shape ? shapePhrase(shape) : '',
  };
}

let marks: DrillMark[] = [];
let timer = 0;
/** The last note clicked on the neck: the mic hears it from the speakers too, and mustn't count it twice. */
let clicked = { midi: -1, at: 0 };

export const drill = new NoteDrill(
  (previous) => {
    const n = neck();
    return n ? makeQuestion(n, Math.random, previous) : null;
  },
  {
    onChange: () => render(),
    onDone: (_q, solved, found, wrong) => {
      practiceLog.recordDrill(solved, found, wrong);
      clearTimeout(timer);
      timer = window.setTimeout(nextQuestion, solved ? 1400 : 2600);
    },
  },
);

export const drillOn = () => drill.active;

function nextQuestion() {
  marks = [];
  drill.next();
}

function render() {
  const bar = $('fbDrill');
  const q = drill.question;
  const t = drill.tally;
  if (drill.active) fretboard.setView(neck()?.frets ?? null);
  bar.dataset.targets = q ? q.targets.join(',') : '';
  bar.dataset.need = q?.need ?? '';
  bar.dataset.asked = String(t.asked);
  bar.dataset.found = String(t.found);
  bar.dataset.wrong = String(t.wrong);
  bar.dataset.solved = String(t.solved);
  if (!q) {
    $('drillAsk').textContent = 'Nothing to ask here: pick a fretted track.';
  } else {
    const verb = q.need === 'one' ? 'Play' : 'Find';
    const progress = drill.solved
      ? ` <span class="fd-done">✓ ${q.need === 'one' ? 'Yes' : 'Found them all'}</span>`
      : q.need === 'all'
        ? ` <span class="fd-progress">${drill.found.size} of ${q.targets.length} found</span>`
        : '';
    const wrong = drill.lastWrong !== null && !drill.solved ? ` <span class="fd-wrong">✗ ${escapeHtml(spellPc(drill.lastWrong % 12))}</span>` : '';
    $('drillAsk').innerHTML = `${verb} <b>${escapeHtml(q.text)}</b>${progress}${wrong}`;
  }
  const pct = Math.round(accuracy({ hits: t.found, misses: t.wrong }) * 100);
  $('drillStats').innerHTML = `<span><b>${t.solved}</b> of ${t.asked} answered</span> <span><b>${t.found}</b> found, <b>${t.wrong}</b> wrong${t.found + t.wrong ? ` (${pct}%)` : ''}</span>`;
  $<HTMLButtonElement>('drillSkip').disabled = !q || drill.solved;
  // Found pitches, everywhere they fall in play.
  if (q) {
    const found = q.spots.filter((s) => drill.found.has(s.midi)).map((s): DrillMark => ({ string: s.string, fret: s.fret, label: spellPc(q.pc), kind: 'found' }));
    fretboard.setMarks([...found, ...marks]);
  } else fretboard.setMarks([]);
}

function skip() {
  const q = drill.skip();
  if (!q) return;
  // Show where the rest were before moving on.
  marks = q.spots.filter((s) => !drill.found.has(s.midi)).map((s) => ({ string: s.string, fret: s.fret, label: spellPc(q.pc), kind: 'missed' }));
  render();
  $('drillAsk').innerHTML = `Here ${marks.length === 1 ? 'it is' : 'they are'}: <b>${escapeHtml(q.text)}</b>`;
  $<HTMLButtonElement>('drillSkip').disabled = true;
}

export async function setDrill(on: boolean) {
  if (on === drill.active) return;
  clearTimeout(timer);
  marks = [];
  if (on) {
    if (!neck()) return;
    if (waitWanted()) await setWait(false);
    drill.start();
    showDrill(true);
    // Listen as wait mode does; if the input can't start, clicking the neck still answers.
    const how = await startInput('drill');
    if (how === null) toast('You can still answer by clicking the notes on the neck.', { ms: 4000 });
  } else {
    drill.stop();
    fretboard.setMarks([]);
    releaseInput('drill');
    showDrill(false);
  }
}

function showDrill(on: boolean) {
  $('fbDrill').hidden = !on;
  $('fretboardPanel').classList.toggle('drilling', on);
  app.classList.toggle('drilling', on);
  // It takes the song's place, so it's the page's main part for now.
  if (on) $('fretboardPanel').setAttribute('role', 'main');
  else $('fretboardPanel').removeAttribute('role');
  $('drillSkip').hidden = !on;
  $('drillBtn').textContent = on ? 'Stop finding notes' : 'Find the note';
  if (!on) fretboard.setView(null);
  fretboard.resize();
  $('drillBtn').setAttribute('aria-pressed', String(on));
  render();
}

/** A spot on the neck was clicked (string 0 = highest, fret from the nut): it answers too. */
export function drillClick(string: number, fret: number) {
  if (!drill.active) return;
  const n = neck();
  if (!n) return;
  const midi = n.tuning[string] + fret;
  clicked = { midi, at: performance.now() };
  drill.hear(midi);
}

let hearingAt = 0;
/** A mic reading: judge it, and show what's heard. */
export function drillPitch(r: PitchReading) {
  if (!drill.active) return;
  // The note just clicked rings through the speakers; the click already counted.
  if (performance.now() - clicked.at < 1500 && Math.abs(r.midi - clicked.midi) < 0.5) return;
  drill.onPitch(r);
  const now = performance.now();
  if (now - hearingAt < 80 || midiIn.running) return;
  hearingAt = now;
  const clear = r.clarity > 0.85 && !Number.isNaN(r.midi);
  showDrillHeard(clear ? noteName(Math.round(r.midi)) : '–', Math.min(1, Math.sqrt(r.rms / 0.08)), clear && Math.round(r.midi) % 12 === drill.question?.pc);
}

export function drillMidi(midi: number) {
  if (!drill.active) return;
  drill.onMidiNote(midi);
  showDrillHeard(noteName(midi), 1, midi % 12 === drill.question?.pc);
}

function showDrillHeard(text: string, level: number, match: boolean) {
  const el = document.querySelector<HTMLElement>('#fbDrill .fd-heard');
  if (!el) return;
  el.style.setProperty('--level', level.toFixed(2));
  el.querySelector('i')!.textContent = text;
  el.classList.toggle('match', match);
}

/** The neck changed (another song or track): ask about the new one. */
export function drillNeckChanged() {
  if (!drill.active) return;
  if (!neck()) return void setDrill(false);
  clearTimeout(timer);
  nextQuestion();
}

export function init() {
  $('drillBtn').onclick = () => setDrill(!drill.active);
  $('drillSkip').onclick = skip;
  $('drillSkip').hidden = true;
}
