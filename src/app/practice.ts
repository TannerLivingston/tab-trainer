// Practice controls: speed, the speed trainer, playback pitch, metronome, count-in, volume.
import { PRESETS } from '../retab';
import { toast } from '../toast';
import { tuningInfo } from '../tuning';
import { $, api, closePopups, escapeHtml, fmtSemis, persistPrefs, prefs, state } from './ctx';
import { renderLoopPasses, setLooping } from './loops';
import { practiceLog } from './parts';
import { applyRetab, tuningKey } from './retabUi';
import { persistSong } from './song';

export function setSpeed(pct: number, quiet = false) {
  pct = Math.max(25, Math.min(200, Math.round(pct)));
  state.speed = pct;
  api.playbackSpeed = pct / 100;
  $<HTMLInputElement>('speed').value = String(pct);
  $('speedLabel').textContent = `${pct}%`;
  $('speedLabel').classList.toggle('changed', pct !== 100);
  for (const b of document.querySelectorAll<HTMLElement>('[data-speed]')) {
    b.classList.toggle('on', b.dataset.speed === String(pct));
    b.setAttribute('aria-pressed', String(b.dataset.speed === String(pct)));
  }
  if (state.trainer) updateTrainerLabel();
  if (!quiet) {
    toast(`Speed ${pct}%`, { key: 'speed' });
    persistSong();
  }
}

/** While the trainer runs its button shows where it is: "70% → 100%". */
function updateTrainerLabel() {
  const target = Number($<HTMLInputElement>('trTarget').value) || 100;
  const label = $('trainerBtn').querySelector('span')!;
  label.textContent = state.trainer ? `${state.speed}% → ${target}%` : 'Trainer';
  $('trainerBtn').classList.toggle('show-label', state.trainer);
}

export function onLoopWrapped() {
  // A full pass of the loop just finished at the current speed: log it for the progress charts.
  if (state.loop) practiceLog.recordPass(state.loop.start, state.loop.end, state.speed);
  state.loopPasses++;
  renderLoopPasses();
  if (!state.trainer) return;
  const step = Number($<HTMLInputElement>('trStep').value) || 5;
  const target = Number($<HTMLInputElement>('trTarget').value) || 100;
  if (state.speed < target) {
    setSpeed(Math.min(target, state.speed + step), true);
    toast(state.speed >= target ? `Target reached: ${state.speed}%` : `Next pass: ${state.speed}%`, { key: 'speed' });
  }
  updateTrainerLabel();
}

export function setPitch(n: number, quiet = false) {
  state.pitch = Math.max(-12, Math.min(12, n));
  if (api.score) api.changeTrackTranspositionPitch(api.score.tracks, state.pitch);
  updatePitchUi();
  if (!quiet) {
    toast(state.pitch ? `Playback pitch ${fmtSemis(state.pitch)} semitone${Math.abs(state.pitch) > 1 ? 's' : ''}` : 'Playback at written pitch', { key: 'pitch' });
    persistSong();
  }
}

export function updatePitchUi() {
  $('pitchLabel').textContent = fmtSemis(state.pitch);
  $('pitchLabel').classList.toggle('changed', state.pitch !== 0);
  // Alternate whole-neck tunings (E♭ standard, D standard, F standard…) can be played along on a
  // standard-tuned guitar by shifting the playback; suggest the shift.
  const tip = $('tuningTip');
  const track = api.score?.tracks[state.fbTrack];
  const tun = track ? tuningInfo(track) : null;
  if (!tun || !tun.offset) {
    tip.hidden = true;
    return;
  }
  tip.hidden = false;
  const want = -tun.offset;
  if (state.pitch === want) {
    tip.innerHTML = `<span class="ok">✓</span> Playback now matches a standard-tuned guitar.`;
  } else {
    tip.innerHTML = `<b>${escapeHtml(tun.name)}</b>: no guitar in that tuning? Either shift playback ${fmtSemis(want)} and play the same frets in standard, or re-tab the frets for standard to match the recording's pitch.<div class="tip-actions"><button class="link-btn" data-a="pitch">Shift playback ${fmtSemis(want)}</button><button class="link-btn" data-a="retab">Re-tab for standard</button></div>`;
    tip.querySelector<HTMLElement>('[data-a="pitch"]')!.onclick = () => setPitch(want);
    const std = PRESETS.find((p) => p.tuning.length === track!.staves[0].tuning.length && /Standard/.test(p.name));
    const rb = tip.querySelector<HTMLElement>('[data-a="retab"]')!;
    if (std) rb.onclick = () => applyRetab(tuningKey(std.tuning));
    else rb.remove();
  }
}

export function setCountIn(on: boolean, quiet = true) {
  state.countIn = on;
  prefs.countIn = on;
  persistPrefs();
  // alphaTab 1.8.4 locks up if a count-in is requested while the embedded audio track is playing,
  // so the count-in only ever reaches the player in synth mode.
  api.countInVolume = on && !state.useBackingTrack ? 1 : 0;
  $('countInBtn').classList.toggle('on', on && !state.useBackingTrack);
  if (!quiet) toast(on ? 'Count-in on' : 'Count-in off', { key: 'countin' });
}

export function setMetronome(on: boolean, quiet = true) {
  state.metronome = on;
  prefs.metronome = on;
  persistPrefs();
  api.metronomeVolume = on ? 1 : 0;
  $('metroBtn').classList.toggle('on', on);
  if (!quiet) toast(on ? 'Metronome on' : 'Metronome off', { key: 'metro' });
}

export function init() {
  $<HTMLInputElement>('speed').oninput = (e) => setSpeed(Number((e.target as HTMLInputElement).value));

  $('speed').ondblclick = () => setSpeed(100);

  $('speedDown').onclick = () => setSpeed(state.speed - 5);

  $('speedUp').onclick = () => setSpeed(state.speed + 5);

  $('speedPresets').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-speed]');
    if (!b) return;
    setSpeed(Number(b.dataset.speed));
    closePopups();
  });

  $('trainerPresets').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-speed]');
    if (b) setSpeed(Number(b.dataset.speed));
  });

  $('trainerBtn').onclick = (e) => {
    e.stopPropagation();
    state.trainer = !state.trainer;
    $('trainerBtn').classList.toggle('on', state.trainer);
    closePopups(state.trainer ? 'trainerPop' : undefined);
    $('trainerPop').classList.toggle('open', state.trainer);
    if (state.trainer) {
      setLooping(true, true);
      setSpeed(Number($<HTMLInputElement>('trStart').value));
      if (!api.playbackRange) toast('Trainer on: drag across some bars to choose what to loop', { ms: 3500 });
    }
    updateTrainerLabel();
  };

  $('trTarget').addEventListener('input', updateTrainerLabel);

  $('trainerPop').onclick = (e) => e.stopPropagation();

  $('pitchDown').onclick = () => setPitch(state.pitch - 1);

  $('pitchUp').onclick = () => setPitch(state.pitch + 1);

  $('countInBtn').onclick = () => setCountIn(!state.countIn, false);

  $('metroBtn').onclick = () => setMetronome(!state.metronome, false);

  setCountIn(state.countIn);

  setMetronome(state.metronome);

  $<HTMLInputElement>('masterVol').value = String(prefs.volume);

  $('volLabel').textContent = String(prefs.volume);

  api.masterVolume = prefs.volume / 100;

  $<HTMLInputElement>('masterVol').oninput = (e) => {
    prefs.volume = Number((e.target as HTMLInputElement).value);
    api.masterVolume = prefs.volume / 100;
    $('volLabel').textContent = String(prefs.volume);
    persistPrefs();
  };
}
