// Tracks: which are shown, mute/solo/volume, and the activity lights.
import * as alphaTab from '@coderline/alphatab';
import { stringColor } from '../strings';
import { tuningInfo } from '../tuning';
import { chordList, markChord } from './chordSheet';
import { $, api, app, escapeHtml, ICONS, state, type Track } from './ctx';
import { setupFretboard, showFretboardBeats } from './fretboardPanel';
import { overview } from './parts';
import { updatePitchUi } from './practice';
import { persistSong } from './song';

function iconFor(track: Track): string {
  const staff = track.staves[0];
  if (staff?.isPercussion) return ICONS.drums;
  const p = track.playbackInfo.program;
  if (p >= 32 && p <= 39) return ICONS.bass;
  if (p >= 24 && p <= 31) return ICONS.guitar;
  if (p <= 23) return ICONS.keys;
  if (p >= 40 && p <= 51) return ICONS.strings;
  if (p >= 52 && p <= 54) return ICONS.voice;
  if (p >= 56 && p <= 79) return ICONS.wind;
  if (staff?.isStringed && staff.tuning.length >= 4) return staff.tuning.length <= 5 ? ICONS.bass : ICONS.guitar;
  return ICONS.synth;
}

export function buildTrackList() {
  const list = $('trackList');
  list.replaceChildren();
  const score = api.score!;
  for (const track of score.tracks) {
    const li = document.createElement('li');
    li.className = 'track';
    li.dataset.index = String(track.index);
    const tun = tuningInfo(track);
    const staff = track.staves[0];
    let sub = '';
    if (tun) {
      // Low to high, each string's name in its colour.
      const names = tun.notes.split(' ');
      sub = `<span class="tuning">${names.map((name, i) => `<b class="st-${stringColor(names.length - 1 - i, staff.tuning)}">${name}</b>`).join(' ')}</span>`;
      const tags = [tun.isStandard ? '' : tun.name, tun.capo ? `Capo ${tun.capo}` : ''].filter(Boolean);
      if (tags.length) sub = `<span class="tag">${escapeHtml(tags.join(', '))}</span> ${sub}`;
    } else if (staff?.isPercussion) {
      sub = 'Drum kit';
    } else {
      sub = 'Notation';
    }
    const vol = Math.round((state.trackVolumes.get(track.index) ?? 1) * 100);
    li.innerHTML = `
      <div class="track-row">
        <div class="track-icon">${iconFor(track)}<b class="led"></b></div>
        <div class="track-main">
          <div class="track-name">${escapeHtml(track.name || `Track ${track.index + 1}`)}</div>
          <div class="track-sub">${sub}</div>
        </div>
        <button class="icon-btn track-eye" title="Show / hide in score" aria-label="Show ${escapeHtml(track.name)} in score">${ICONS.eye}</button>
      </div>
      <div class="track-mix">
        <button class="ms mute" title="Mute" aria-label="Mute ${escapeHtml(track.name)}">M</button>
        <button class="ms solo" title="Solo" aria-label="Solo ${escapeHtml(track.name)}">S</button>
        <input type="range" min="0" max="150" value="${vol}" title="Volume" aria-label="${escapeHtml(track.name)} volume" />
      </div>`;
    li.onclick = (e) => {
      if ((e.target as HTMLElement).closest('.track-mix')) return;
      const toggleOnly = e.metaKey || e.ctrlKey || !!(e.target as HTMLElement).closest('.track-eye');
      selectTrack(track.index, toggleOnly);
    };
    li.querySelector<HTMLButtonElement>('.mute')!.onclick = () => {
      track.playbackInfo.isMute = !track.playbackInfo.isMute;
      api.changeTrackMute([track], track.playbackInfo.isMute);
      refreshTrackList();
      persistSong();
    };
    li.querySelector<HTMLButtonElement>('.solo')!.onclick = () => {
      track.playbackInfo.isSolo = !track.playbackInfo.isSolo;
      api.changeTrackSolo([track], track.playbackInfo.isSolo);
      refreshTrackList();
      persistSong();
    };
    const volInput = li.querySelector<HTMLInputElement>('input')!;
    volInput.oninput = () => {
      state.trackVolumes.set(track.index, Number(volInput.value) / 100);
      api.changeTrackVolume([track], Number(volInput.value) / 100);
      persistSong();
    };
    list.append(li);
  }
  refreshTrackList();
}

function refreshTrackList() {
  const score = api.score;
  if (!score) return;
  for (const li of $('trackList').querySelectorAll<HTMLLIElement>('.track')) {
    const t = score.tracks[Number(li.dataset.index)];
    li.classList.toggle('visible', state.visibleTracks.includes(t.index));
    li.classList.toggle('muted', t.playbackInfo.isMute);
    li.querySelector('.mute')!.classList.toggle('on', t.playbackInfo.isMute);
    li.querySelector('.solo')!.classList.toggle('on', t.playbackInfo.isSolo);
  }
  const anySolo = score.tracks.some((t) => t.playbackInfo.isSolo);
  const silent = score.tracks.filter((t) => t.playbackInfo.isMute || (anySolo && !t.playbackInfo.isSolo)).map((t) => t.index);
  overview.setMuted(silent);
}

export function applyMixer() {
  const score = api.score;
  if (!score) return;
  for (const t of score.tracks) {
    if (t.playbackInfo.isMute) api.changeTrackMute([t], true);
    if (t.playbackInfo.isSolo) api.changeTrackSolo([t], true);
    const v = state.trackVolumes.get(t.index);
    if (v !== undefined) api.changeTrackVolume([t], v);
  }
  api.changeTrackTranspositionPitch(score.tracks, state.pitch);
}

export function selectTrack(index: number, toggle: boolean) {
  let next: number[];
  if (toggle) {
    next = state.visibleTracks.includes(index) ? state.visibleTracks.filter((i) => i !== index) : [...state.visibleTracks, index];
    if (!next.length) return;
    next.sort((a, b) => a - b);
  } else {
    next = [index];
  }
  const focus = !toggle || !next.includes(state.focusTrack) ? (next.includes(index) ? index : next[0]) : state.focusTrack;
  setVisibleTracks(next, focus);
  persistSong();
}

export function setVisibleTracks(next: number[], focus: number) {
  const score = api.score!;
  state.visibleTracks = next;
  state.focusTrack = focus;
  // Stacked staves each print their tuning header and alphaTab overlaps them; when every visible
  // track is in standard tuning that header adds nothing (the sidebar shows tunings anyway).
  const allStandard = next.every((i) => tuningInfo(score.tracks[i])?.isStandard ?? true);
  api.settings.notation.elements.set(alphaTab.NotationElement.GuitarTuning, !(next.length > 1 && allStandard));
  api.updateSettings();
  api.renderTracks(next.map((i) => score.tracks[i]));
  refreshTrackList();
  setupFretboard();
  updatePitchUi();
}

let lastActive = '';

export function init() {
  api.activeBeatsChanged.on((e) => {
    const active = new Set<number>();
    for (const b of e.activeBeats) if (!b.isRest && b.notes.length) active.add(b.voice.bar.staff.track.index);
    const key = [...active].join();
    if (key !== lastActive) {
      lastActive = key;
      for (const li of $('trackList').querySelectorAll<HTMLElement>('.track')) li.classList.toggle('active', active.has(Number(li.dataset.index)));
    }
    if (app.classList.contains('show-fretboard')) showFretboardBeats(e.activeBeats);
    if (chordList && app.classList.contains('show-chords')) {
      for (const b of e.activeBeats) {
        const key = chordList.beatKeys.get(b);
        if (key) markChord(key);
      }
    }
  });
}
