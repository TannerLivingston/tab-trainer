// Call and response in the app (roadmap #12): wait mode on a call-and-response exercise checks your
// echo of each call. The game itself is src/echo.ts; this draws it in the wait pill and logs it.
import { type EchoResult, type EchoTally } from '../echo';
import { callResponseExercise, callRounds } from '../practice/callResponse';
import { exerciseOf } from '../practice/score';
import { $, api, escapeHtml } from './ctx';
import { spellPc } from './fretboardAids';
import { echoGame, practiceLog } from './parts';

/** The open song is a call-and-response exercise: its settings, else null. */
export function callExercise() {
  const ex = exerciseOf(api.score);
  return ex?.typeId === callResponseExercise.id ? callResponseExercise.normalize(ex.settings) : null;
}

/** The rounds to check on the open song (none in free mode, or on any other song). */
export function echoRounds() {
  const s = callExercise();
  return s ? callRounds(s) : [];
}

let lastResult: EchoResult | null = null;

export function resetEcho() {
  lastResult = null;
}

export function onEchoResult(r: EchoResult, tally: EchoTally) {
  lastResult = r;
  practiceLog.recordEcho(r.score.ok, r.score.matched, r.score.expected, r.score.wrong);
  renderEchoStatus();
  const pill = $('waitPill');
  pill.classList.remove('hit', 'miss');
  void pill.offsetWidth; // restart the flash
  pill.classList.add(r.score.ok ? 'hit' : 'miss');
  void tally;
}

const names = (pcs: number[]) => pcs.map(spellPc).join(' ');

/** The wait pill during call and response: listen, or your turn (with what you've played), the last result and the tally. */
export function renderEchoStatus() {
  const pill = $('waitPill');
  if (!echoGame.active) return;
  const range = api.isLooping ? api.playbackRange : null;
  const r = echoGame.current ?? (range ? echoGame.roundFrom(range.startTick) : null);
  const phase = echoGame.current ? echoGame.phase : null;
  const tl = echoGame.tally;
  pill.classList.add('show');
  pill.classList.toggle('waiting', phase === 'answer');
  pill.dataset.phase = phase ?? '';
  pill.dataset.round = r ? String(r.index) : '';
  pill.dataset.expect = r ? r.notes.map((n) => n.midi).join(',') : '';
  pill.dataset.echoed = String(tl.echoed);
  pill.dataset.missed = String(tl.missed);
  pill.dataset.wrong = String(tl.wrong);
  let aim: string;
  if (!r) aim = 'Done: no more calls';
  else if (phase === 'answer') {
    const p = echoGame.progress();
    aim = `<span class="wp-dot"></span>Your turn: echo it${p ? ` · <b>${p.matched}/${p.expected}</b>` : ''}`;
  } else aim = `<span class="wp-mic"></span>Listen: <b>${escapeHtml(r.name)}</b>`;
  const res = lastResult;
  const last = res
    ? `<span class="wp-last ${res.score.ok ? 'hit' : 'miss'}">${res.score.ok ? '✓ echoed' : `✗ ${res.score.matched}/${res.score.expected} in order${res.score.wrong ? `, ${res.score.wrong} wrong` : ''}`}${res.heard.length ? ` · you played ${escapeHtml(names(res.heard))}` : ' · nothing heard'}</span>`
    : '';
  pill.innerHTML = `${aim}<span class="wp-heard" title="What the microphone hears"><span class="wp-level"></span>hearing <i>–</i></span>${last}<span class="wp-stats"><b>${tl.echoed}</b> echoed · <b>${tl.missed}</b> missed${tl.streak > 1 ? ` · streak <b>${tl.streak}</b>` : ''}</span>`;
}
