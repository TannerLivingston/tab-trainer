// Practice progress (P) and the daily-goal ring.
import { toast } from '../toast';
import { $, api, app, closePopups, persistPrefs, prefs, state } from './ctx';
import { practiceLog } from './parts';
import { commitRoutine, renderRoutineEntries, routinePendingMs } from './routine';

/** The "goal reached" toast shows once per session. */
let goalCelebrated = false;

function passageName(start: number, end: number) {
  const saved = state.savedLoops.find((l) => l.start === start && l.end === end);
  if (saved) return saved.name;
  const section = state.sections.find((x) => x.startBar === start && x.endBar === end);
  if (section) return section.name;
  return start === end ? `Bar ${start + 1}` : `Bars ${start + 1}–${end + 1}`;
}

export function setProgress(open: boolean) {
  closePopups();
  $('progressModal').hidden = !open;
  if (!open) return;
  commitRoutine();
  renderRoutineEntries();
  $('progressSong').textContent = api.score ? api.score.title || state.fileName : '';
  practiceLog.render($('progressBody'), passageName, prefs.dailyGoal);
  const goal = $<HTMLInputElement>('pgGoal');
  goal.value = String(prefs.dailyGoal);
  goal.onchange = () => {
    prefs.dailyGoal = Math.max(5, Math.min(240, Math.round(Number(goal.value) || 20)));
    persistPrefs();
    updateGoalRing();
    practiceLog.render($('progressBody'), passageName, prefs.dailyGoal);
  };
}

// Daily goal ring in the rail: fills as today's practice time grows.
export function updateGoalRing() {
  // The daily routine's clock counts before it's logged.
  const mins = (practiceLog.todayMs() + routinePendingMs()) / 60000;
  const frac = Math.min(1, mins / prefs.dailyGoal);
  const c = 2 * Math.PI * 15;
  $('goalFill').setAttribute('stroke-dasharray', `${(frac * c).toFixed(1)} ${c.toFixed(1)}`);
  $('goalText').textContent = frac >= 1 ? '✓' : String(Math.floor(mins));
  $('goalOf').textContent = `of ${prefs.dailyGoal} min`;
  // Phones have no ring: the start screen's header says it instead.
  if (app.classList.contains('no-score')) $('songArtist').textContent = `${Math.floor(mins)} of ${prefs.dailyGoal} min today`;
  $('goalRing').classList.toggle('done', frac >= 1);
  $('goalRing').title = `Today: ${Math.floor(mins)} of ${prefs.dailyGoal} min practised`;
  $('goalRing').setAttribute('aria-label', $('goalRing').title);
  if (frac >= 1 && !goalCelebrated && mins - prefs.dailyGoal < 1) toast(`Daily goal reached: ${prefs.dailyGoal} minutes. Nice work!`, { ms: 4000 });
  if (frac >= 1) goalCelebrated = true;
}

export function init() {
  $('goalRing').onclick = () => setProgress(true);

  updateGoalRing();

  setInterval(updateGoalRing, 15000);

  $('railProgress').onclick = () => setProgress(true);

  $('progressBtn').onclick = () => setProgress(true);

  $('progressMenuBtn').onclick = () => setProgress(true);

  $('progressClose').onclick = () => setProgress(false);

  $('progressModal').onclick = (e) => {
    if (e.target === $('progressModal')) setProgress(false);
  };
}
