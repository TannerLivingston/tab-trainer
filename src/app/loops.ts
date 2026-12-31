// Loops: drag-to-loop, quick loops (1/2/4/8), resizing and moving them, saved loops.
import { toast } from '../toast';
import { PracticeLog } from '../practiceLog';
import { $, api, type Beat, escapeHtml, ICONS, isPlaying, setPlaying, state } from './ctx';
import { barNotes, overview, scaleControls } from './parts';
import { updateRetabUi } from './retabUi';
import { refreshSectionChips, sectionAt } from './sections';
import { persistSong } from './song';
import { masterBarAtTick, seekToBar, updateScrubRange } from './transport';

function barBeats(barIndex: number): { first: Beat; last: Beat } | null {
  const score = api.score;
  if (!score) return null;
  const track = score.tracks[state.visibleTracks[0] ?? 0];
  const bar = track.staves[0].bars[barIndex];
  const voice = bar?.voices[0];
  if (!voice || !voice.beats.length) return null;
  return { first: voice.beats[0], last: voice.beats[voice.beats.length - 1] };
}

export function setLoopBars(start: number, end: number) {
  const a = barBeats(start);
  const b = barBeats(end);
  if (!a || !b) return;
  api.highlightPlaybackRange(a.first, b.last);
  api.applyPlaybackRangeFromHighlight();
}

export function clearLoop(quiet = false) {
  const had = !!api.playbackRange;
  state.loopedSection = -1;
  api.clearPlaybackRangeHighlight();
  api.playbackRange = null;
  refreshSectionChips();
  updateLoopUi();
  if (had && !quiet) toast('Loop cleared', { key: 'loop' });
}

function rangeBars(): { start: number; end: number } | null {
  const range = api.playbackRange;
  if (!range) return null;
  const a = masterBarAtTick(range.startTick);
  const b = masterBarAtTick(Math.max(range.startTick, range.endTick - 1));
  if (!a || !b) return null;
  return { start: a.masterBar.index, end: b.masterBar.index };
}

/** Pass counter on the Loop button, for "five clean passes" practice. */
export function renderLoopPasses() {
  const btn = $('loopBtn');
  let badge = btn.querySelector<HTMLElement>('.badge');
  if (!state.loopPasses) return badge?.remove();
  if (!badge) btn.append((badge = Object.assign(document.createElement('b'), { className: 'badge' })));
  badge.textContent = `×${state.loopPasses}`;
  btn.setAttribute('aria-label', `Loop, ${state.loopPasses} pass${state.loopPasses === 1 ? '' : 'es'} completed`);
}

function updateLoopUi() {
  const before = state.loop ? `${state.loop.start}-${state.loop.end}` : '';
  state.loop = rangeBars();
  if ((state.loop ? `${state.loop.start}-${state.loop.end}` : '') !== before) {
    state.loopPasses = 0;
    renderLoopPasses();
  }
  markSavedLoop();
  updateScrubRange();
  overview.setLoop(state.loop);
  scaleControls.scopeMoved();
  updateRetabUi();
  $<HTMLButtonElement>('saveLoopBtn').disabled = !state.loop;
}

// Quick loops for chunk-by-chunk practice.
const lastBar = () => (api.score?.masterBars.length ?? 1) - 1;

function loopRange(start: number, end: number) {
  start = Math.max(0, Math.min(start, lastBar()));
  end = Math.max(start, Math.min(end, lastBar()));
  state.loopedSection = -1;
  setLoopBars(start, end);
  setLooping(true, true);
  seekToBar(start);
}

export function loopBarsFromHere(n: number) {
  if (!api.score) return;
  const start = Math.max(0, state.currentBar);
  const l = state.loop;
  if (l && l.start === start && l.end === Math.min(start + n - 1, lastBar())) return clearLoop();
  loopRange(start, start + n - 1);
}

export function resizeLoop(delta: number) {
  const l = state.loop;
  if (!l) return loopBarsFromHere(1);
  loopRange(l.start, Math.max(l.start, l.end + delta));
}

export function moveLoop(dir: number) {
  const l = state.loop;
  if (!l) return loopBarsFromHere(4);
  const len = l.end - l.start + 1;
  const start = Math.max(0, Math.min(l.start + dir * len, lastBar() - len + 1));
  loopRange(start, start + len - 1);
}

export function setLooping(on: boolean, quiet = false) {
  if (state.looping === on) return;
  state.looping = on;
  api.isLooping = on;
  $('loopBtn').classList.toggle('on', on);
  if (!on && state.loopedSection !== -1) clearLoop(true);
  if (!quiet) toast(on ? 'Loop on' : 'Loop off', { key: 'loop' });
}

// Saved loops ("practice markers") per song.
export function renderSavedLoops() {
  const host = $('savedLoops');
  host.replaceChildren();
  if (!state.savedLoops.length) {
    host.innerHTML = '<li class="empty-note">Drag across bars (or press 1, 2, 4 or 8) to loop them, then save the loop here.</li>';
    return;
  }
  state.savedLoops.forEach((l, i) => {
    const best = PracticeLog.loopBest(state.songKey, l.start, l.end);
    const li = document.createElement('li');
    li.className = 'saved-loop';
    li.innerHTML = `<button class="sl-open"><span class="sl-name"></span><span class="sl-bars">${l.start === l.end ? `Bar ${l.start + 1}` : `Bars ${l.start + 1}–${l.end + 1}`}</span>${best ? `<span class="sl-best" title="Fastest full pass">${best}%</span>` : ''}</button><button class="icon-btn sl-del" title="Delete" aria-label="Delete ${escapeHtml(l.name)}">${ICONS.close}</button>`;
    li.dataset.bars = `${l.start}-${l.end}`;
    li.querySelector('.sl-name')!.textContent = l.name;
    li.onclick = (e) => {
      if ((e.target as HTMLElement).closest('.sl-del')) {
        const [gone] = state.savedLoops.splice(i, 1);
        renderSavedLoops();
        persistSong();
        toast(`Deleted "${gone.name}"`, {
          ms: 6000,
          action: {
            label: 'Undo',
            run: () => {
              state.savedLoops.splice(i, 0, gone);
              renderSavedLoops();
              persistSong();
            },
          },
        });
        return;
      }
      setLoopBars(l.start, l.end);
      setLooping(true, true);
      seekToBar(l.start);
    };
    host.append(li);
  });
  markSavedLoop();
}

/** Fill in the saved loop that's looping now, if one is. */
function markSavedLoop() {
  const now = state.loop ? `${state.loop.start}-${state.loop.end}` : '';
  for (const li of $('savedLoops').querySelectorAll<HTMLElement>('.saved-loop')) {
    li.classList.toggle('current', li.dataset.bars === now);
    li.querySelector('.sl-open')!.setAttribute('aria-pressed', String(li.dataset.bars === now));
  }
}

export function saveCurrentLoop() {
  const l = state.loop;
  if (!l) {
    toast('Select some bars first');
    return;
  }
  if (state.savedLoops.some((s) => s.start === l.start && s.end === l.end)) {
    toast('That loop is already saved');
    return;
  }
  const si = sectionAt(l.start);
  const section = si >= 0 && state.sections[si].startBar === l.start && state.sections[si].endBar === l.end ? state.sections[si].name : '';
  state.savedLoops.push({ ...l, name: section || `Passage ${state.savedLoops.length + 1}` });
  state.savedLoops.sort((a, b) => a.start - b.start);
  renderSavedLoops();
  persistSong();
  toast(`Saved loop: bars ${l.start + 1}–${l.end + 1}`);
}

export const addNoteHere = () => {
  if (!api.score) return;
  if (isPlaying()) setPlaying(false);
  barNotes.add(Math.max(0, state.currentBar));
};

export function init() {
  api.playbackRangeChanged.on(() => {
    if (!api.playbackRange) {
      // A plain click on the sheet clears the range; forget any section loop with it.
      if (state.loopedSection !== -1) {
        state.loopedSection = -1;
        refreshSectionChips();
      }
    } else if (state.loopedSection === -1) {
      // Hand-made selection on the sheet: turn looping on, like a guitarist would expect.
      setLooping(true, true);
    }
    updateLoopUi();
    const bars = state.loop;
    if (bars && api.playbackRange) toast(`Loop: bars ${bars.start + 1}–${bars.end + 1}`, { key: 'loop' });
    persistSong();
  });

  $('loopBtn').onclick = () => setLooping(!state.looping);

  $('saveLoopBtn').onclick = saveCurrentLoop;

  $('addNoteBtn').onclick = (e) => {
    e.stopPropagation();
    addNoteHere();
  };
}
