// Daily routine (roadmap #15) in the app: a panel beside the sheet with today's steps, each with
// its own clock. A step opens an existing exercise with its settings filled in for the key of the
// day (src/routine.ts plans it all); the panel only times it, moves on (by itself when time's up, or
// with Next), skips or swaps a step, and sums up at the end. Each exercise logs its own results as
// usual, so they show up in Progress; the routine tops up the day's practice time to its clocks.
// Progress through today's routine is saved, so a reload picks up where you were (paused).
import { type ExerciseType, exerciseType, practiceId, type Settings } from '../practice';
import { changePair, changesExercise } from '../practice/changes';
import { exerciseOf } from '../practice/score';
import { dayKey, PracticeLog } from '../practiceLog';
import {
  type Activity,
  ACTIVITY_LABELS,
  activeStep,
  advance,
  canSwap,
  type Counts,
  finished,
  keyOfDay,
  MINUTES,
  nextUse,
  normalizeRoutine,
  owed,
  pause,
  planDay,
  plannedMinutes,
  restoreDay,
  resultText,
  resume,
  type RoutineDay,
  type RoutineSettings,
  SLOTS,
  spentMs,
  startDay,
  started,
  type StepStart,
  type StepState,
  stepDetail,
  stepMs,
  stepTarget,
  swap,
  tick,
  timeUp,
} from '../routine';
import { keyName } from '../scales';
import { songKey, storageFrozen } from '../storage';
import { toast } from '../toast';
import { $, api, app, escapeHtml, fmtTime, ICONS, isPlaying, persistPrefs, prefs, setPlaying } from './ctx';
import { changesOn, stopChanges } from './changes';
import { drillOn, setDrill } from './drill';
import { openExercise, openPracticeWith, setPractice } from './exercise';
import { setWait, waitWanted } from './mic';
import { practiceLog, scaleControls } from './parts';
import { setProgress, updateGoalRing } from './progress';
import { stopSolo } from './solo';
import { setDrawer, toggleFretboard } from './view';

const SAVE_KEY = 'woodshed.routine';
/** The routine's own practice time (what no exercise logged) goes in the log under this key. */
export const ROUTINE_SONG = 'practice:routine';

let day: RoutineDay | null = null;
let timer = 0;
let ticks = 0;
/** "Time's up" has been said for the active step. */
let toldUp = -1;
/** A step change is under way (stopping one exercise, opening the next). */
let moving = false;

const settings = (): RoutineSettings => normalizeRoutine(prefs.routine);

/** Today's routine: the one in progress, or a fresh plan (a new day starts a new one). */
function today(): RoutineDay {
  const date = dayKey();
  if (!day || day.date !== date) {
    let saved: unknown = null;
    try {
      saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null');
    } catch {
      /* unreadable: start afresh */
    }
    day = restoreDay(saved, date) ?? planDay(settings(), date);
  }
  return day;
}

function save() {
  if (!day || !started(day) || storageFrozen()) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(day));
  } catch {
    /* storage unavailable: progress just won't survive a reload */
  }
}

// ---------------------------------------------------------------------------------------------
// What each step opens, and what it came to

const typeOf = (id: string) => exerciseType(id) as ExerciseType;
const keyOfExercise = (type: string, settings: Settings) => songKey(['practice', practiceId(typeOf(type), settings)]);

/** The practice log's counters a step's result is read from. */
function counts(step: Pick<StepState, 'use' | 'since'>): Counts {
  const date = dayKey();
  const t = stepTarget(step.use, today().date);
  switch (step.use) {
    case 'drill':
      return { ...(PracticeLog.drills()[date] ?? {}) };
    case 'echo':
      return { ...(PracticeLog.echoes()[date] ?? {}) };
    case 'changes': {
      if (t.kind !== 'changes') return {};
      const pair = changePair(changesExercise.normalize(t.settings)).id;
      return { ...(PracticeLog.changes()[pair]?.[date] ?? {}) };
    }
    case 'targets': {
      if (t.kind !== 'exercise') return {};
      const log = PracticeLog.targets(keyOfExercise(t.type, t.settings))[date] ?? {};
      return { hits: (log.tones?.hits ?? 0) + (log.thirds?.hits ?? 0), misses: (log.tones?.misses ?? 0) + (log.thirds?.misses ?? 0) };
    }
    case 'solo': {
      if (t.kind !== 'exercise') return {};
      const take = PracticeLog.soloReviews(keyOfExercise(t.type, t.settings)).find((r) => r.at >= step.since);
      return take ? { notes: take.notes, inScale: take.inScale, strong: take.strong, strongTones: take.strongTones } : {};
    }
    default: {
      if (t.kind !== 'exercise') return {};
      const speed = PracticeLog.passBest(keyOfExercise(t.type, t.settings), date);
      return speed ? { speed, bpm: Math.round((speed * Number(t.settings.tempo)) / 100) } : {};
    }
  }
}

const stepStart = (use: Activity): StepStart => ({ now: performance.now(), wall: Date.now(), today: practiceLog.todayMs(), before: counts({ use, since: Date.now() }) });

/** The step's exercise is what's on screen now. */
function showing(step: StepState): boolean {
  const t = stepTarget(step.use, today().date);
  if (t.kind === 'drill') return drillOn();
  if (t.kind === 'changes') return !$('practiceModal').hidden && !$('pxChanges').hidden;
  const open = exerciseOf(api.score);
  return !!open && open.logId === practiceId(typeOf(t.type), t.settings);
}

/** Stop whatever the last step left running. A solo being recorded is reviewed (that's its result). */
async function quiet() {
  stopSolo(true);
  stopChanges();
  if (drillOn()) await setDrill(false);
  if (waitWanted()) await setWait(false);
  if (isPlaying()) setPlaying(false);
  if (!$('practiceModal').hidden) setPractice(false);
}

/** Open a step's exercise with today's settings. */
async function openStep(step: StepState) {
  const t = stepTarget(step.use, today().date);
  if (t.kind === 'exercise') openExercise(typeOf(t.type), t.settings);
  else if (t.kind === 'changes') openPracticeWith(changesExercise as unknown as ExerciseType, t.settings);
  else {
    if (!app.classList.contains('show-fretboard')) toggleFretboard();
    scaleControls.choose(t.scale);
    await setDrill(true);
  }
}

const HINTS: Record<Activity, string> = {
  scales: 'Space plays it round and round. Turn on the Trainer to push the speed: your fastest full pass is logged.',
  licks: 'Space plays them round and round; slow them down with [ and speed up with ]. Your fastest full pass is logged.',
  drill: 'Play each note it asks for (or click it on the neck).',
  changes: 'Start the minute and switch between the two chords; play as many minutes as fit.',
  strum: 'Space plays the progression: strum along, then try it faster.',
  targets: 'Press W, then Space: land on a chord tone on beat 1 of every chord.',
  solo: 'Press R to record a solo over the band, and R again for the review.',
  echo: 'Press W, then Space: play each call back in the gap after it.',
};

// ---------------------------------------------------------------------------------------------
// Moving through the steps

/** Commit the active step's time that no exercise logged, so the day's total matches its clock. */
function commit() {
  const step = day && activeStep(day);
  if (!step) return;
  practiceLog.addTime(ROUTINE_SONG, 'Daily routine', owed(step.elapsed, practiceLog.todayMs(), step.base));
}

/** Time the active step has that the log doesn't yet: the goal ring counts it already. */
export function routinePendingMs() {
  const step = day && activeStep(day);
  return step ? owed(step.elapsed, practiceLog.todayMs(), step.base) : 0;
}

function startRoutine() {
  const d = today();
  if (started(d)) return;
  // Today's plan from the current settings.
  day = planDay(settings(), d.date);
  startDay(day, stepStart(day.steps[0].use));
  collapse(true);
  save();
  void openStep(day.steps[0]);
  run();
  render();
  toast(`Today's routine in ${keyName(day.key)}: ${day.steps.length} steps, ${plannedMinutes(day)} minutes.`, { ms: 3500 });
}

/** Finish the active step (or skip it) and open the next. */
async function next(how: 'done' | 'skipped') {
  const d = today();
  const step = activeStep(d);
  if (!step || moving) return;
  moving = true;
  try {
    tick(d, performance.now());
    await quiet();
    const result = how === 'skipped' && !step.elapsed ? '' : resultText(step.use, step.before, counts(step));
    commit();
    const following = d.steps[d.current + 1];
    const upcoming = advance(d, how, result, stepStart(following?.use ?? step.use));
    save();
    if (upcoming) {
      await openStep(upcoming);
      toast(`Step ${d.current + 1} of ${d.steps.length}: ${ACTIVITY_LABELS[upcoming.use]}`, { key: 'routine' });
    } else {
      stopTimer();
      toast(`Today's routine done: ${clock(spentMs(d))} of practice.`, { ms: 4000, key: 'routine' });
      show(true);
      // Next and Skip are gone: keep focus in the panel.
      if ($('routinePanel').contains(document.activeElement) || document.activeElement === document.body) setTimeout(() => $('rtClose').focus(), 0);
    }
  } finally {
    moving = false;
    updateGoalRing();
    render();
  }
}

async function swapStep() {
  const d = today();
  const step = activeStep(d);
  const use = step && nextUse(step);
  if (!step || !use || moving) return;
  moving = true;
  try {
    await quiet();
    swap(d, stepStart(use));
    save();
    await openStep(step);
    toast(`Swapped for ${ACTIVITY_LABELS[step.use]}`, { key: 'routine' });
  } finally {
    moving = false;
    render();
  }
}

function setRunning(on: boolean) {
  const d = today();
  if (!activeStep(d)) return;
  if (on) {
    resume(d, performance.now());
    // After a reload (or if you wandered off), bring the step's exercise back.
    if (!showing(activeStep(d)!)) void openStep(activeStep(d)!);
    run();
  } else {
    pause(d, performance.now());
    commit();
    stopTimer();
  }
  save();
  updateGoalRing();
  render();
}

function run() {
  if (timer) return;
  timer = window.setInterval(onTick, 1000);
}

function stopTimer() {
  clearInterval(timer);
  timer = 0;
}

function onTick() {
  const d = today();
  if (!d.running) return stopTimer();
  tick(d, performance.now());
  if (++ticks % 5 === 0) {
    save();
    updateGoalRing();
  }
  if (timeUp(d) && !moving) {
    // A minute of changes in progress finishes first.
    if (d.auto && !changesOn()) void next('done');
    else if (toldUp !== d.current) {
      toldUp = d.current;
      toast(`Time's up for ${ACTIVITY_LABELS[activeStep(d)!.use]}. Next when you're ready.`, { ms: 4000, key: 'routine' });
    }
  }
  render();
}

// ---------------------------------------------------------------------------------------------
// The panel

export function show(on: boolean) {
  $('routinePanel').hidden = !on;
  // It has the same place as the Tracks and Practice panels: opened last, it's the one you see.
  if (on && !app.classList.contains('routine-open')) {
    setDrawer('none', false);
    // On tablets and phones it's a strip above the exercise, with the steps folded away once it runs.
    if (window.matchMedia('(max-width: 1240px)').matches) collapse(started(today()));
  }
  app.classList.toggle('routine-open', on);
  if (on) render();
}

function collapse(on: boolean) {
  $('routinePanel').classList.toggle('collapsed', on);
  const b = $('rtCollapse');
  b.setAttribute('aria-expanded', String(!on));
  b.title = on ? 'Show the steps' : 'Hide the steps';
  b.setAttribute('aria-label', b.title);
}

/** Open the panel from a dialog (the Practice dialog or Progress), with focus on its main button. */
function openFromDialog() {
  setPractice(false);
  setProgress(false);
  show(true);
  // After the dialog has handed focus back.
  setTimeout(() => {
    const d = today();
    const target = !started(d) ? 'rtStart' : finished(d) ? 'rtClose' : 'rtNext';
    $(target).focus();
  }, 30);
}

const clock = (ms: number) => fmtTime(ms);

/** The day's steps as list items, for the panel and the start screen. */
function stepRows(d: RoutineDay) {
  return d.steps.map((s, i) => {
    const mark = s.status === 'done' ? '✓' : s.status === 'skipped' ? '–' : String(i + 1);
    const state = s.status === 'done' ? 'done' : s.status === 'skipped' ? 'skipped' : s.status === 'active' ? (d.running ? 'now' : 'paused') : 'to do';
    const time = s.status === 'todo' ? `${s.minutes} min` : s.status === 'active' ? `${clock(s.elapsed)} / ${clock(stepMs(s))}` : clock(s.elapsed);
    const detail = s.status === 'done' || s.status === 'skipped' ? s.result || (s.status === 'skipped' ? 'skipped' : '') : stepDetail(s.use, d.date);
    return `<li class="rt-step rt-${s.status}"${s.status === 'active' ? ' aria-current="step"' : ''} data-use="${s.use}">
      <span class="rt-mark" aria-hidden="true">${mark}</span>
      <span class="rt-what"><b>${escapeHtml(ACTIVITY_LABELS[s.use])}</b><span class="rt-detail">${escapeHtml(detail.charAt(0).toUpperCase() + detail.slice(1))}</span></span>
      <span class="rt-time${s.status === 'active' && s.elapsed >= stepMs(s) ? ' up' : ''}">${time}<span class="rt-sr"> (${state})</span></span></li>`;
  });
}

/** Redraw a list only when something in it changed (it's asked to every second). */
function fill(list: HTMLElement, html: string) {
  if (list.dataset.html === html) return;
  list.dataset.html = html;
  list.innerHTML = html;
}

function render() {
  const d = today();
  renderEntries(d);
  if ($('routinePanel').hidden) return;
  const step = activeStep(d);
  const isDone = finished(d);
  const panel = $('routinePanel');
  panel.dataset.step = String(d.current);
  panel.dataset.use = step?.use ?? '';
  panel.dataset.state = !started(d) ? 'planned' : isDone ? 'done' : d.running ? 'running' : 'paused';
  $('rtKey').textContent = `${keyName(d.key)}, ${plannedMinutes(d)} min`;
  $('rtTitle').textContent = isDone ? "Today's routine: done" : "Today's routine";
  $('rtNow').innerHTML = step ? `<span>Step ${d.current + 1} of ${d.steps.length}: ${escapeHtml(ACTIVITY_LABELS[step.use])}</span> <b>${clock(step.elapsed)} / ${clock(stepMs(step))}</b>` : '';
  const bars = d.steps.map((s) => `<i style="flex-grow:${s.minutes};--p:${s.status === 'done' || s.status === 'skipped' ? 100 : Math.min(100, Math.round((s.elapsed / stepMs(s)) * 100))}%"></i>`).join('');
  if ($('rtBars').innerHTML !== bars) $('rtBars').innerHTML = bars;

  const rows = stepRows(d);
  if (isDone) rows.push(`<li class="rt-total"><span>Total</span><b>${clock(spentMs(d))} of ${plannedMinutes(d)}:00</b></li>`);
  fill($('rtSteps'), rows.join(''));

  const hint = $('rtHint');
  if (!started(d)) hint.textContent = `${plannedMinutes(d)} minutes in ${keyName(d.key)}, the key of the day. Each step opens with everything set up.`;
  else if (isDone) {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    hint.textContent = `Your results are in Progress (P) too. Tomorrow's key: ${keyName(keyOfDay(dayKey(tomorrow)))}.`;
  }
  else if (!d.running) hint.textContent = `Paused. Resume to carry on with ${ACTIVITY_LABELS[step!.use].toLowerCase()}.`;
  else hint.textContent = HINTS[step!.use];

  const up = timeUp(d);
  $('rtStart').hidden = started(d) && (d.running || isDone);
  $('rtStart').textContent = started(d) ? 'Resume' : 'Start';
  for (const id of ['rtNext', 'rtSkip', 'rtSwap']) $(id).hidden = !step;
  $('rtNext').classList.toggle('primary', up);
  $('rtNext').textContent = d.current === d.steps.length - 1 ? 'Finish' : 'Next';
  $('rtSwap').hidden = !step || !canSwap(step);
  const swapTitle = step && canSwap(step) ? `Swap for ${ACTIVITY_LABELS[nextUse(step)!].toLowerCase()} today` : '';
  if ($('rtSwap').title !== swapTitle) $('rtSwap').title = swapTitle;
  $('rtStatus').textContent = up ? `Time's up: ${d.current === d.steps.length - 1 ? 'finish' : 'on to the next step'} when you're ready.` : '';

  const pauseBtn = $('rtPause');
  // Paused, Start says Resume.
  pauseBtn.hidden = !step || !d.running;
  const pauseTitle = d.running ? 'Pause the timer' : 'Resume the timer';
  if (pauseBtn.title !== pauseTitle) {
    pauseBtn.title = pauseTitle;
    pauseBtn.setAttribute('aria-label', pauseTitle);
    pauseBtn.innerHTML = `${d.running ? ICONS.pause : ICONS.play}<span>${d.running ? 'Pause' : 'Resume'}</span>`;
  }

  // Adjusting the steps: before the start, or for next time once it's done.
  $('rtSettings').hidden = started(d) && !isDone;
}

/** The routine's line in the Practice dialog and in Progress: start it, see it, or (during one-minute changes) move on. */
function renderEntries(d: RoutineDay) {
  const step = activeStep(d);
  let text: string;
  let action: string;
  if (!started(d)) {
    text = `<b>Today's routine</b> in ${escapeHtml(keyName(d.key))}, ${d.steps.length} steps, ${plannedMinutes(d)} min`;
    action = 'Start';
  } else if (finished(d)) {
    text = `<b>Today's routine: done</b>, ${clock(spentMs(d))}`;
    action = 'See summary';
  } else {
    text = `<b>Today's routine</b>, step ${d.current + 1} of ${d.steps.length}: ${escapeHtml(ACTIVITY_LABELS[step!.use])}, ${clock(step!.elapsed)} of ${clock(stepMs(step!))}`;
    action = step!.use === 'changes' ? (d.current === d.steps.length - 1 ? 'Finish' : 'Next step') : 'Show';
  }
  // The start screen has the whole plan.
  if (app.classList.contains('no-score')) {
    $('hrKey').textContent = `${keyName(d.key)}, ${plannedMinutes(d)} min`;
    fill($('hrSteps'), stepRows(d).join(''));
    $('hrStart').textContent = !started(d) ? 'Start routine' : finished(d) ? 'See summary' : 'Continue routine';
  }
  for (const host of [$('pxRoutine'), $('pgRoutine')]) {
    // The clock ticks in the text; the button stays the same element, so it keeps focus.
    if (!host.firstChild) host.innerHTML = '<span class="rt-entry-text"></span><button class="btn primary" data-a="routine"></button>';
    const span = host.querySelector('span')!;
    const button = host.querySelector('button')!;
    if (span.innerHTML !== text) span.innerHTML = text;
    if (button.textContent !== action) button.textContent = action;
  }
}

function entryClick(e: Event) {
  if (!(e.target as HTMLElement).closest('[data-a="routine"]')) return;
  const d = today();
  const inDialog = (e.currentTarget as HTMLElement).id === 'pxRoutine';
  // During one-minute changes the dialog itself is the step: move on from there.
  if (inDialog && activeStep(d)?.use === 'changes') return void next('done');
  openFromDialog();
}

// ---------------------------------------------------------------------------------------------
// Settings: which steps, how long, and which exercise each uses

function renderSettings() {
  const s = settings();
  const host = $('rtRows');
  host.innerHTML =
    SLOTS.map((slot) => {
      const v = s.steps[slot.id];
      const use =
        slot.uses.length > 1
          ? `<select class="select" data-slot="${slot.id}" data-k="use" aria-label="${slot.label}: exercise">${slot.uses.map((u) => `<option value="${u}"${u === v.use ? ' selected' : ''}>${ACTIVITY_LABELS[u]}</option>`).join('')}</select>`
          : `<span class="rt-only">${ACTIVITY_LABELS[slot.uses[0]]}</span>`;
      return `<div class="rt-row"><label class="rt-on"><input type="checkbox" data-slot="${slot.id}" data-k="on"${v.on ? ' checked' : ''} /> ${slot.label}</label>${use}<label class="rt-min"><input type="number" class="px-input" min="${MINUTES.min}" max="${MINUTES.max}" value="${v.minutes}" data-slot="${slot.id}" data-k="minutes" aria-label="${slot.label}: minutes" /> min</label></div>`;
    }).join('') + `<label class="rt-auto"><input type="checkbox" data-k="auto"${s.auto ? ' checked' : ''} /> Move on by itself when a step's time is up</label>`;
}

function settingsChanged(e: Event) {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  const k = el.dataset.k;
  if (!k) return;
  const s = settings();
  if (k === 'auto') s.auto = (el as HTMLInputElement).checked;
  else {
    const slot = s.steps[el.dataset.slot as keyof RoutineSettings['steps']];
    if (k === 'on') slot.on = (el as HTMLInputElement).checked;
    else if (k === 'minutes') slot.minutes = Number(el.value);
    else slot.use = el.value as Activity;
  }
  // At least one step.
  if (!Object.values(s.steps).some((x) => x.on)) {
    (el as HTMLInputElement).checked = true;
    toast('A routine needs at least one step.', { key: 'routine' });
    return;
  }
  prefs.routine = normalizeRoutine(s);
  persistPrefs();
  if (k === 'minutes') el.value = String(normalizeRoutine(s).steps[el.dataset.slot as keyof RoutineSettings['steps']].minutes);
  const d = today();
  if (!started(d)) day = planDay(settings(), d.date);
  else d.auto = settings().auto;
  render();
}

export function init() {
  $('rtStart').onclick = () => (started(today()) ? setRunning(true) : startRoutine());
  $('rtNext').onclick = () => void next('done');
  $('rtSkip').onclick = () => void next('skipped');
  $('rtSwap').onclick = () => void swapStep();
  $('rtPause').onclick = () => setRunning(!today().running);
  $('rtClose').onclick = () => show(false);
  $('rtCollapse').onclick = () => collapse(!$('routinePanel').classList.contains('collapsed'));
  $('hrStart').onclick = () => {
    show(true);
    const d = today();
    if (!started(d)) startRoutine();
    else if (!finished(d) && !d.running) setRunning(true);
  };
  $('pxRoutine').addEventListener('click', entryClick);
  $('pgRoutine').addEventListener('click', entryClick);
  renderSettings();
  $('rtRows').addEventListener('change', settingsChanged);
  // Keep the time when the page goes away; a reload comes back paused.
  window.addEventListener('pagehide', () => {
    const d = day;
    if (!d?.running) return;
    tick(d, performance.now());
    commit();
    save();
  });
  // A routine in progress today comes back after a reload (paused).
  const d = today();
  if (started(d) && !finished(d)) show(true);
  else render();
}

/** For the Practice dialog and Progress: refresh the routine's line when they open. */
export const renderRoutineEntries = () => renderEntries(today());

/** Progress is opening: put the routine's time in the log first, so its totals include it. */
export function commitRoutine() {
  const d = day;
  const step = d && activeStep(d);
  if (!d || !step) return;
  tick(d, performance.now());
  commit();
  save();
}
