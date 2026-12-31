// Keyboard shortcuts (press ? in the app for the list) and foot-pedal keys.
import { toast } from '../toast';
import { toggleChords } from './chordSheet';
import { setPractice } from './exercise';
import { $, activeTone, api, app, closePopups, hasStudioBank, persistPrefs, POPUPS, prefs, state, stopPlayback, togglePlay } from './ctx';
import { addNoteHere, clearLoop, loopBarsFromHere, moveLoop, resizeLoop, saveCurrentLoop, setLooping } from './loops';
import { setAbout, setHelp, setRestore } from './menus';
import { setTuner, toggleWait } from './mic';
import { keyLabel, learningPedal, renderPedals, runPedal, setLearningPedal } from './pedals';
import { setCountIn, setMetronome, setPitch, setSpeed } from './practice';
import { setProgress } from './progress';
import { closeSync, tap } from './recording';
import { editSection } from './sections';
import { setSoloModal, toggleSolo } from './solo';
import { setSoundCheck } from './soundCheck';
import { setStand } from './stand';
import { stepBar } from './transport';
import { applyToneChoice, drawerCovers, leaveSongs, setDrawer, setZoom, toggleDrawer, toggleFretboard, toggleOverview } from './view';

/** Keys typed into a text field, dropdown or editor belong to that control, not to shortcuts. */
function isTextEntry(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  if (!t) return false;
  if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  return t.tagName === 'INPUT' && !['range', 'checkbox', 'button'].includes((t as HTMLInputElement).type);
}

const anyPopupOpen = () => [...POPUPS.map(([, m]) => m), 'trainerPop'].some((m) => $(m).classList.contains('open'));

/**
 * Getting around with Tab, so Space and Enter press the button that has focus. A button that was
 * clicked or tapped has focus too, but there Space should still play the music.
 */
let tabbing = false;

const pressable = (el: EventTarget | null) => !!(el as HTMLElement | null)?.closest?.('button, a[href], summary, input[type="checkbox"]');

export function init() {
  window.addEventListener('pointerdown', () => (tabbing = false), true);
  window.addEventListener('keydown', (e) => e.key === 'Tab' && (tabbing = true), true);

  window.addEventListener('keydown', (e) => {
    if (learningPedal) {
      e.preventDefault();
      if (e.key !== 'Escape') {
        prefs.pedals[learningPedal].key = e.key;
        persistPrefs();
        toast(`${learningPedal === 'left' ? 'Left' : 'Right'} pedal set to ${keyLabel(e.key)}`);
      }
      setLearningPedal(null);
      renderPedals();
      return;
    }
    // Escape always closes the open dialog, even when focus is inside one of its fields.
    if (e.key === 'Escape') {
      const close: [string, () => void][] = [
        ['helpModal', () => setHelp(false)],
        ['aboutModal', () => setAbout(false)],
        ['tunerModal', () => setTuner(false)],
        ['soundModal', () => setSoundCheck(false)],
        ['syncModal', () => closeSync()],
        ['progressModal', () => setProgress(false)],
        ['soloModal', () => setSoloModal(false)],
        ['practiceModal', () => setPractice(false)],
        ['restoreModal', () => setRestore(null)],
      ];
      const open = close.find(([id]) => !$(id).hidden);
      if (open) {
        e.preventDefault();
        open[1]();
        return;
      }
    }
    if (isTextEntry(e.target)) return;
    // The routine panel's buttons, checkboxes and settings, and chord cards (hear, ‹ › voicings), take Space and Enter themselves.
    // So does any button you've tabbed to.
    if ((e.key === ' ' || e.key === 'Enter') && ((e.target as HTMLElement).closest?.('#routinePanel, .chord-card') || (tabbing && pressable(e.target)))) return;
    const pedal = (['left', 'right'] as const).find((side) => prefs.pedals[side].key === e.key && prefs.pedals[side].action !== 'none');
    if (pedal && !e.repeat && api.score) {
      e.preventDefault();
      runPedal(prefs.pedals[pedal].action);
      return;
    }
    // A focused slider keeps its own arrow keys.
    if ((e.target as HTMLInputElement).type === 'range' && e.key.startsWith('Arrow')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.shiftKey && e.key.startsWith('Arrow') && $('helpModal').hidden && api.score) {
      e.preventDefault();
      if (e.key === 'ArrowRight') resizeLoop(1);
      else if (e.key === 'ArrowLeft') resizeLoop(-1);
      else if (e.key === 'ArrowDown') moveLoop(1);
      else moveLoop(-1);
      return;
    }
    if (!$('helpModal').hidden) {
      if (e.key === 'Escape' || e.key === '?') setHelp(false);
      return;
    }
    // These dialogs' buttons take Space and Enter; other shortcuts wait until they're closed.
    if (['soundModal', 'practiceModal', 'aboutModal', 'restoreModal'].some((id) => !$(id).hidden)) return;
    if (!$('tunerModal').hidden) {
      if (e.key === 'Escape' || e.key.toLowerCase() === 'u') setTuner(false);
      return;
    }
    if (!$('syncModal').hidden) {
      if (e.key === ' ') {
        e.preventDefault();
        if (!e.repeat) tap();
      } else if (e.key === 'Escape') closeSync();
      return;
    }
    if (!$('soloModal').hidden) return;
    if (!$('progressModal').hidden) {
      if (e.key === 'Escape' || e.key.toLowerCase() === 'p') setProgress(false);
      return;
    }
    const actions: Record<string, () => void> = {
      ' ': togglePlay,
      Enter: stopPlayback,
      ArrowLeft: () => stepBar(-1),
      ArrowRight: () => stepBar(1),
      '[': () => setSpeed(state.speed - 5),
      ']': () => setSpeed(state.speed + 5),
      ',': () => setPitch(state.pitch - 1),
      '.': () => setPitch(state.pitch + 1),
      l: () => setLooping(!state.looping),
      s: saveCurrentLoop,
      m: () => setMetronome(!state.metronome, false),
      c: () => setCountIn(!state.countIn, false),
      f: toggleFretboard,
      o: toggleOverview,
      k: toggleChords,
      x: () => api.score && editSection(Math.max(0, state.currentBar)),
      n: addNoteHere,
      p: () => setProgress(true),
      w: toggleWait,
      r: () => toggleSolo(),
      u: () => setTuner(true),
      t: () => {
        if (!hasStudioBank) return;
        prefs.tone = activeTone() === 'studio' ? 'basic' : 'studio';
        persistPrefs();
        applyToneChoice();
      },
      b: toggleDrawer,
      '-': () => setZoom(prefs.zoom - 10),
      '=': () => setZoom(prefs.zoom + 10),
      '+': () => setZoom(prefs.zoom + 10),
      '?': () => setHelp(true),
      '1': () => loopBarsFromHere(1),
      '2': () => loopBarsFromHere(2),
      '4': () => loopBarsFromHere(4),
      '8': () => loopBarsFromHere(8),
      Escape: () => {
        if (anyPopupOpen()) return closePopups();
        if (app.classList.contains('songs-open')) return leaveSongs();
        if (drawerCovers()) return setDrawer('none');
        if (app.classList.contains('stand')) return setStand(false);
        if (api.playbackRange) clearLoop();
      },
    };
    const action = actions[e.key.length === 1 ? e.key.toLowerCase() : e.key] ?? actions[e.key];
    if (!action) return;
    e.preventDefault();
    action();
  });
}
