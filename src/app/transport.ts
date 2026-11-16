// Transport: play/stop, bar stepping, seeking, the scrub bar, count-in display, position updates.
import * as alphaTab from '@coderline/alphatab';
import { toast } from '../toast';
import { resumeOutput } from '../tone';
import { watchAudio } from './audio';
import { $, api, app, type Beat, fmtTime, isPlaying, markUserSeek, type MasterBar, type Note, state, stopPlayback, togglePlay, transport, userSeekAt } from './ctx';
import { showFretboardBeats } from './fretboardPanel';
import { updateChordTones } from './fretboardAids';
import { barNotes, echoGame, overview, practiceLog, scaleControls, targetGame, waitMode } from './parts';
import { onLoopWrapped, setOriginalTempo } from './practice';
import { updateGoalRing } from './progress';
import { refreshSectionChips, sectionAt } from './sections';
import { persistSong } from './song';
import { keepAwake } from './stand';

const scrub = $('scrub');

/** Pending timers for the on-screen count-in numbers. */
let countInTimers: number[] = [];

// Big "1 2 3 4" over the sheet while the count-in clicks.
function showCountIn() {
  stopCountIn();
  const lookup = masterBarAtTick(api.tickPosition);
  if (!lookup) return;
  const mb = lookup.masterBar;
  const beatMs = (60000 / (lookup.tempo * api.playbackSpeed)) * (4 / mb.timeSignatureDenominator);
  const el = $('countIn');
  for (let i = 0; i < mb.timeSignatureNumerator; i++) {
    countInTimers.push(
      window.setTimeout(() => {
        el.textContent = String(i + 1);
        el.classList.remove('beat');
        void el.offsetWidth;
        el.classList.add('beat');
      }, 120 + i * beatMs),
    );
  }
  countInTimers.push(window.setTimeout(stopCountIn, 120 + mb.timeSignatureNumerator * beatMs));
}

function stopCountIn() {
  countInTimers.forEach(clearTimeout);
  countInTimers = [];
  $('countIn').classList.remove('beat');
}

export function masterBarAtTick(tick: number) {
  const cache = api.tickCache;
  if (!cache) return null;
  const bars = cache.masterBars;
  let lo = 0;
  let hi = bars.length - 1;
  let found = null as (typeof bars)[number] | null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].start <= tick) {
      found = bars[mid];
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

export function seekToBar(barIndex: number) {
  const cache = api.tickCache;
  const score = api.score;
  if (!cache || !score) return;
  const mb = score.masterBars[barIndex];
  if (!mb) return;
  markUserSeek();
  api.tickPosition = cache.getMasterBarStart(mb);
}

export function stepBar(dir: number) {
  const lookup = masterBarAtTick(api.tickPosition);
  if (!lookup) return;
  const cache = api.tickCache!;
  const idx = cache.masterBars.indexOf(lookup);
  // "Previous" first returns to the start of the current bar if we're well into it.
  const target = dir < 0 && api.tickPosition - lookup.start > 240 ? idx : idx + dir;
  const next = cache.masterBars[Math.max(0, Math.min(cache.masterBars.length - 1, target))];
  markUserSeek();
  api.tickPosition = next.start;
}

let lastPersistAt = 0;

// Scrubber
function setScrubVisual(ratio: number) {
  const r = Math.max(0, Math.min(1, ratio));
  const pct = `${r * 100}%`;
  $('scrubFill').style.width = pct;
  $('scrubThumb').style.left = pct;
  // Screen-reader value: only touch the attributes when the whole percent changes.
  const whole = Math.round(r * 100);
  if (whole !== state.scrubPct) {
    state.scrubPct = whole;
    const el = $('scrub');
    el.setAttribute('aria-valuenow', String(whole));
    el.setAttribute('aria-valuetext', `${fmtTime(r * state.endTime)} of ${fmtTime(state.endTime)}`);
  }
}

function scrubTo(clientX: number, commit: boolean) {
  const r = scrub.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  setScrubVisual(ratio);
  $('timeCur').textContent = fmtTime(ratio * state.endTime);
  if (commit) {
    markUserSeek();
    api.tickPosition = Math.round(ratio * state.endTick);
  }
}

export function updateScrubRange() {
  const range = api.playbackRange;
  const el = $('scrubRange');
  if (!range) {
    el.style.display = 'none';
    return;
  }
  el.style.display = 'block';
  el.style.left = `${(range.startTick / state.endTick) * 100}%`;
  el.style.width = `${((range.endTick - range.startTick) / state.endTick) * 100}%`;
}

export function init() {
  $('playBtn').onclick = togglePlay;

  $('stopBtn').onclick = stopPlayback;

  $('prevBar').onclick = () => stepBar(-1);

  $('nextBar').onclick = () => stepBar(1);

  api.playerStateChanged.on((e) => {
    const playing = e.state === alphaTab.synth.PlayerState.Playing;
    watchAudio(playing);
    if (playing) resumeOutput();
    app.classList.toggle('playing', playing);
    practiceLog.setPlaying(playing);
    keepAwake(playing);
    if (playing && state.countIn && !state.useBackingTrack) showCountIn();
    if (!playing) {
      stopCountIn();
      persistSong();
      updateGoalRing();
    }
  });

  api.playerPositionChanged.on((e) => {
    if (transport.starting && !e.isSeek && isPlaying()) transport.starting = false;
    waitMode.onPosition(e.currentTick, isPlaying(), e.isSeek);
    targetGame.onPosition(e.currentTick, e.isSeek);
    echoGame.onPosition(e.currentTick, e.isSeek);
    updateChordTones(e.currentTick);
    const lengthChanged = state.endTick !== (e.endTick || 1);
    state.endTick = e.endTick || 1;
    state.endTime = e.endTime;
    if (lengthChanged) {
      updateScrubRange();
      const len = document.getElementById('songLength');
      if (len) len.textContent = fmtTime(e.endTime * api.playbackSpeed);
    }
    const range = api.playbackRange;
    if (state.looping && range && e.currentTick < state.lastTick - 480 && Math.abs(e.currentTick - range.startTick) < 1920 && performance.now() - userSeekAt > 400) {
      onLoopWrapped();
    }
    state.lastTick = e.currentTick;
    if (e.originalTempo) setOriginalTempo(e.originalTempo);

    $('timeCur').textContent = fmtTime(e.currentTime);
    $('timeEnd').textContent = fmtTime(e.endTime);
    if (!state.scrubbing) setScrubVisual(e.currentTick / state.endTick);

    const lookup = masterBarAtTick(e.currentTick);
    if (lookup) {
      const mb: MasterBar = lookup.masterBar;
      overview.setPlayhead(mb.index + Math.min(1, (e.currentTick - lookup.start) / Math.max(1, lookup.end - lookup.start)));
      $('posTempo').textContent = `${Math.round(lookup.tempo * api.playbackSpeed)}`;
      if (mb.index !== state.currentBar) {
        state.currentBar = mb.index;
        $('posBar').textContent = `${mb.index + 1} / ${api.score!.masterBars.length}`;
        $('posSig').textContent = `${mb.timeSignatureNumerator}/${mb.timeSignatureDenominator}`;
        const si = sectionAt(mb.index);
        $('posSection').textContent = si >= 0 ? state.sections[si].name : '–';
        refreshSectionChips();
        scaleControls.scopeMoved();
        const note = isPlaying() ? barNotes.forBar(mb.index)[0] : null;
        if (note) toast(`Bar ${mb.index + 1}: ${note.text}`, { key: 'barnote', ms: 3500 });
        if (performance.now() - lastPersistAt > 3000) {
          lastPersistAt = performance.now();
          persistSong();
        }
      }
    }
  });

  scrub.addEventListener('pointerdown', (e) => {
    state.scrubbing = true;
    scrub.setPointerCapture(e.pointerId);
    scrubTo(e.clientX, true);
  });

  scrub.addEventListener('pointermove', (e) => state.scrubbing && scrubTo(e.clientX, false));

  scrub.addEventListener('pointerup', (e) => {
    if (!state.scrubbing) return;
    state.scrubbing = false;
    scrubTo(e.clientX, true);
  });

  // Click a note while paused to hear it (and see it on the fretboard).
  api.noteMouseDown.on((note: Note) => {
    if (!isPlaying()) api.playNote(note);
  });

  api.beatMouseDown.on((beat: Beat) => {
    if (!isPlaying() && app.classList.contains('show-fretboard')) showFretboardBeats([beat]);
  });
}
