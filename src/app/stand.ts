// Music-stand mode (full screen, just the sheet and a mini transport) and keeping the screen awake.
import { toast } from '../toast';
import { $, app, closePopups, isPlaying, state, togglePlay } from './ctx';
import { setLooping } from './loops';
import { setSpeed } from './practice';
import { stepBar } from './transport';

// Screen wake lock while playing.
type WakeLock = { release(): Promise<void> };

let wakeLock: WakeLock | null = null;

export async function keepAwake(on: boolean) {
  const nav = navigator as unknown as { wakeLock?: { request(type: 'screen'): Promise<WakeLock> } };
  try {
    if (on && !wakeLock && nav.wakeLock) wakeLock = await nav.wakeLock.request('screen');
    if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    wakeLock = null;
  }
}

export function setStand(on: boolean) {
  app.classList.toggle('stand', on);
  closePopups();
  if (on) {
    document.documentElement.requestFullscreen?.().catch(() => {});
    toast('Music-stand mode: tap ✕ or press Esc to leave', { ms: 2500 });
  } else if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
  updateStandBar();
}

function updateStandBar() {
  $('standSpeed').textContent = `${state.speed}%`;
  $('standLoop').classList.toggle('on', state.looping);
}

export function init() {
  document.addEventListener('visibilitychange', () => {
    // The browser drops wake locks when the tab is hidden; take it again on return.
    wakeLock = null;
    if (!document.hidden && isPlaying()) keepAwake(true);
  });

  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && app.classList.contains('stand')) setStand(false);
  });

  $('standBtn').onclick = () => setStand(true);

  $('standExit').onclick = () => setStand(false);

  $('standPlay').onclick = togglePlay;

  $('standPrev').onclick = () => stepBar(-1);

  $('standNext').onclick = () => stepBar(1);

  $('standLoop').onclick = () => {
    setLooping(!state.looping);
    updateStandBar();
  };

  $('standSlower').onclick = () => {
    setSpeed(state.speed - 5);
    updateStandBar();
  };

  $('standFaster').onclick = () => {
    setSpeed(state.speed + 5);
    updateStandBar();
  };
}
