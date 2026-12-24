// Audio source (MIDI synth or a recording) and your own recording: load, auto-sync, tap-sync, nudge.
import * as alphaTab from '@coderline/alphatab';
import { align, buildTimeline, recordingEnvelope } from '../autoSync';
import { attach, deleteRecording, describeSync, detach, type Recording, saveRecording, shift, startOnly, syncFromTaps } from '../playalong';
import { toast } from '../toast';
import { $, activeTone, api, closePopups, escapeHtml, ICONS, setPlaying, state } from './ctx';
import { setWait, waitOn } from './mic';
import { setCountIn } from './practice';
import { loadSoundBank } from './song';

// Audio source: the MIDI synth, or a real recording (embedded in a GP8 file, or loaded by you).
export function updateSourceButton() {
  const has = !!api.score?.backingTrack;
  $('sourceBtn').hidden = !has;
  if (!has && state.useBackingTrack) state.useBackingTrack = false;
  $('sourceBtn').classList.toggle('on', state.useBackingTrack);
  const real = state.recording ? 'Your recording' : 'Original audio';
  $('sourceLabel').textContent = state.useBackingTrack ? real : 'MIDI synth';
  $('sourceBtn').title = state.useBackingTrack ? 'Playing the recording · click for the MIDI synth' : `Playing the MIDI synth · click for ${real.toLowerCase()}`;
  $<HTMLButtonElement>('countInBtn').disabled = state.useBackingTrack;
  $('countInBtn').title = state.useBackingTrack ? 'Count-in is only available with the MIDI synth' : 'Count-in before playback (C)';
  setCountIn(state.countIn);
}

export function setSource(recording: boolean, quiet = false) {
  if (recording && !api.score?.backingTrack) return;
  // Wait mode mutes your part in the synth; a recording already contains it.
  if (recording && waitOn()) setWait(false);
  state.useBackingTrack = recording;
  api.stop();
  const mode = recording ? alphaTab.PlayerMode.EnabledBackingTrack : alphaTab.PlayerMode.EnabledSynthesizer;
  const changed = api.settings.player.playerMode !== mode;
  api.settings.player.playerMode = mode;
  api.updateSettings();
  // Changing the mode builds a new player, and a new synth has no sounds until it's given a bank.
  if (changed && !recording) loadSoundBank(activeTone());
  api.loadMidiForScore();
  updateSourceButton();
  if (!quiet) toast(recording ? `Playing ${state.recording ? 'your recording' : 'the original recording'}` : 'Playing the MIDI synth');
}

export function renderRecording() {
  const info = $('recInfo');
  const rec = state.recording;
  if (!rec) {
    info.innerHTML = `<span class="empty-note">${state.original?.backing ? 'This file has its own recording. Load another to use yours instead.' : 'Play along with the real song: load an audio file, then tap to sync it to the tab.'}</span>`;
    return;
  }
  info.innerHTML = `<div class="rec-name">${ICONS.note}<span></span></div><div class="rec-sync">${escapeHtml(describeSync(rec.sync))}</div><div class="rec-actions"><button class="link-btn" id="recSync">Sync…</button><button class="link-btn danger" id="recRemove">Remove</button></div>`;
  info.querySelector('.rec-name span')!.textContent = rec.name;
  $('recSync').onclick = () => openSync();
  $('recRemove').onclick = () => {
    if (!api.score || !state.original) return;
    const removed = rec;
    const key = state.songKey;
    detach(api.score, state.original);
    deleteRecording(key);
    state.recording = null;
    if (state.useBackingTrack) setSource(!!api.score.backingTrack, true);
    api.updateSyncPoints();
    updateSourceButton();
    renderRecording();
    toast('Recording removed', {
      ms: 6000,
      action: {
        label: 'Undo',
        run: () => {
          if (!api.score || state.songKey !== key) return;
          state.recording = removed;
          attach(api.score, removed);
          saveRecording(removed);
          api.updateSyncPoints();
          updateSourceButton();
          renderRecording();
        },
      },
    });
  };
}

// Tap mode plays the file directly (not through alphaTab, whose playback stops at the end of the
// score) so long intros can be reached, and so tap times come straight from the audio clock.
const sync = { tapping: false, taps: [] as number[], audio: null as HTMLAudioElement | null, url: '', timer: 0 };

function applySync(points: Recording['sync']) {
  const rec = state.recording;
  if (!rec || !api.score) return;
  rec.sync = points;
  api.score.applyFlatSyncPoints(points);
  api.updateSyncPoints();
  saveRecording(rec);
  renderRecording();
  $('syncStatus').textContent = `Sync: ${describeSync(points)}`;
}

function openSync() {
  if (!state.recording) return;
  closePopups();
  if (!state.useBackingTrack) setSource(true, true);
  $('syncName').textContent = `· ${state.recording.name}`;
  $('syncStatus').textContent = `Sync: ${describeSync(state.recording.sync)}`;
  $('tapCount').textContent = '';
  if (!autoSyncing) $('autoSyncStatus').textContent = '';
  $('syncModal').hidden = false;
}

/** Line the recording up with the tab by listening to it (see autoSync.ts). */
let autoSyncing = false;

async function runAutoSync() {
  const rec = state.recording;
  const cache = api.tickCache;
  if (!rec || !cache || autoSyncing) return;
  if (sync.tapping) stopTapping();
  const status = $('autoSyncStatus');
  const btn = $<HTMLButtonElement>('autoSyncBtn');
  autoSyncing = true;
  btn.disabled = true;
  status.textContent = 'Listening to the recording…';
  try {
    const { env, frameMs } = await recordingEnvelope(rec.bytes);
    if (state.recording !== rec) return;
    const r = align(env, frameMs, buildTimeline(cache));
    if (!r?.points.length) throw new Error('no match');
    applySync(r.points);
    const pct = Math.round(100 / r.stretch);
    const tempo = pct === 100 ? "at the tab's tempo" : `at ${pct}% of the tab's tempo`;
    const where = `bar 1 at ${(r.offsetMs / 1000).toFixed(2)} s, ${tempo}`;
    status.textContent =
      r.confidence >= 0.45 ? `Found it: ${where}. Preview to check.` : `Best guess: ${where}, but it's not a clear match. Preview it, or tap along below.`;
  } catch {
    status.textContent = "Couldn't analyse this recording. Tap along instead.";
  } finally {
    autoSyncing = false;
    btn.disabled = false;
  }
}

export function closeSync() {
  if (sync.tapping) stopTapping();
  $('syncModal').hidden = true;
}

const tapClock = () => (sync.audio ? sync.audio.currentTime * 1000 : 0);

function startTapping() {
  const rec = state.recording;
  if (!rec) return;
  setPlaying(false);
  sync.url = URL.createObjectURL(new Blob([rec.bytes as BlobPart]));
  sync.audio = new Audio(sync.url);
  sync.audio.play().catch(() => toast('The browser blocked audio playback; tap Start again'));
  sync.taps = [];
  sync.tapping = true;
  $('tapStart').textContent = 'Stop';
  $<HTMLButtonElement>('tapPad').disabled = false;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-skip]')) b.disabled = false;
  const tick = () => {
    if (!sync.tapping) return;
    if (!sync.taps.length) $('tapCount').textContent = `${(tapClock() / 1000).toFixed(1)}s · tap on bar 1`;
    sync.timer = requestAnimationFrame(tick);
  };
  tick();
}

export function tap() {
  if (!sync.tapping) return;
  const ms = tapClock();
  // Taps must move forward in time (skipping back with −5s would otherwise scramble the order).
  if (sync.taps.length && ms <= sync.taps[sync.taps.length - 1]) return;
  sync.taps.push(ms);
  $('tapCount').textContent = `Bar ${sync.taps.length} at ${(ms / 1000).toFixed(2)}s`;
  const pad = $('tapPad');
  pad.classList.remove('hit');
  void pad.offsetWidth;
  pad.classList.add('hit');
}

function stopTapping() {
  sync.tapping = false;
  cancelAnimationFrame(sync.timer);
  sync.audio?.pause();
  sync.audio = null;
  URL.revokeObjectURL(sync.url);
  $('tapStart').textContent = 'Start again';
  $<HTMLButtonElement>('tapPad').disabled = true;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-skip]')) b.disabled = true;
  const order = api.tickCache?.masterBars.map((m) => m.masterBar.index) ?? [];
  const points = sync.taps.length > 1 ? syncFromTaps(sync.taps, order) : sync.taps.length ? startOnly(sync.taps[0]) : state.recording!.sync;
  applySync(points);
  $('tapCount').textContent = sync.taps.length ? `${sync.taps.length} bar${sync.taps.length > 1 ? 's' : ''} synced` : 'No taps: sync unchanged';
}

export function init() {
  $('sourceBtn').onclick = () => setSource(!state.useBackingTrack);

  $('recLoadBtn').onclick = () => $<HTMLInputElement>('recInput').click();

  $<HTMLInputElement>('recInput').onchange = async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !api.score) return;
    const rec: Recording = { key: state.songKey, name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), sync: startOnly(0) };
    state.recording = rec;
    attach(api.score, rec);
    saveRecording(rec);
    setSource(true, true);
    renderRecording();
    openSync();
    runAutoSync();
  };

  $('autoSyncBtn').onclick = () => runAutoSync();

  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-skip]'))
    b.onclick = () => {
      if (sync.audio) sync.audio.currentTime = Math.max(0, sync.audio.currentTime + Number(b.dataset.skip));
    };

  $('tapStart').onclick = () => (sync.tapping ? stopTapping() : startTapping());

  $('tapPad').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    tap();
  });

  $('syncPreview').onclick = () => {
    if (sync.tapping) stopTapping();
    api.stop();
    setPlaying(true);
  };

  for (const b of document.querySelectorAll<HTMLElement>('[data-nudge]'))
    b.onclick = () => state.recording && applySync(shift(state.recording.sync, Number(b.dataset.nudge)));

  $('syncClose').onclick = closeSync;

  $('syncModal').onclick = (e) => {
    if (e.target === $('syncModal')) closeSync();
  };
}
