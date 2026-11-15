// Foot pedals: Bluetooth page turners act as keyboards; each pedal can be taught a key and an action.
import { type PedalAction } from '../storage';
import { api, markUserSeek, persistPrefs, prefs, state, stopPlayback, togglePlay } from './ctx';
import { moveLoop, setLooping } from './loops';
import { setSpeed } from './practice';
import { stepBar } from './transport';

const PEDAL_ACTIONS: [PedalAction, string][] = [
  ['playpause', 'Play / pause'],
  ['restart', 'Back to loop start'],
  ['prev', 'Previous bar'],
  ['next', 'Next bar'],
  ['loop', 'Loop on / off'],
  ['nextchunk', 'Next passage (move loop)'],
  ['slower', 'Slower (−5%)'],
  ['faster', 'Faster (+5%)'],
  ['none', 'Do nothing'],
];

export function runPedal(action: PedalAction) {
  const run: Record<PedalAction, () => void> = {
    playpause: togglePlay,
    restart: () => {
      markUserSeek();
      if (api.playbackRange) api.tickPosition = api.playbackRange.startTick;
      else stopPlayback();
    },
    prev: () => stepBar(-1),
    next: () => stepBar(1),
    loop: () => setLooping(!state.looping),
    nextchunk: () => moveLoop(1),
    slower: () => setSpeed(state.speed - 5),
    faster: () => setSpeed(state.speed + 5),
    none: () => {},
  };
  run[action]();
}

export let learningPedal: 'left' | 'right' | null = null;
export function setLearningPedal(side: typeof learningPedal) {
  learningPedal = side;
}

export const keyLabel = (k: string) => k.replace(/^Arrow/, '').replace(/^Key/, '') || k;

export function renderPedals() {
  for (const side of ['left', 'right'] as const) {
    const btn = document.querySelector<HTMLButtonElement>(`[data-pedal="${side}"]`)!;
    btn.textContent = learningPedal === side ? 'Press pedal…' : keyLabel(prefs.pedals[side].key);
    btn.classList.toggle('learning', learningPedal === side);
    const sel = document.querySelector<HTMLSelectElement>(`[data-pedal-action="${side}"]`)!;
    if (!sel.options.length) for (const [v, label] of PEDAL_ACTIONS) sel.append(new Option(label, v));
    sel.value = prefs.pedals[side].action;
  }
}

export function init() {
  for (const side of ['left', 'right'] as const) {
    document.querySelector<HTMLButtonElement>(`[data-pedal="${side}"]`)!.onclick = () => {
      learningPedal = learningPedal === side ? null : side;
      renderPedals();
    };
    document.querySelector<HTMLSelectElement>(`[data-pedal-action="${side}"]`)!.onchange = (e) => {
      prefs.pedals[side].action = (e.target as HTMLSelectElement).value as PedalAction;
      persistPrefs();
    };
  }

  renderPedals();
}
