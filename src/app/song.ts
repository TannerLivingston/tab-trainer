// Opening a song: populate the UI, restore its practice state, load sounds; saving practice state.
import { attach, captureOriginal, loadRecording } from '../playalong';
import { exerciseOf } from '../practice/score';
import { unpackTitle } from '../scoreInfo';
import { loadSong, saveMeta, saveSong, songKey, type SongState } from '../storage';
import { toast } from '../toast';
import { setTone, SOUND_BANKS, type Tone } from '../tone';
import { tuningInfo } from '../tuning';
import { $, activeTone, api, app, escapeHtml, fmtTime, prefs, type Score, segmentedMark, setLoading, state, stopPlayback, viewport } from './ctx';
import { expectScale, setupFretboard } from './fretboardPanel';
import { drillOn } from './drill';
import { engraving } from './library';
import { clearLoop, renderSavedLoops, setLoopBars, setLooping } from './loops';
import { refreshTargets, setWait, waitWanted } from './mic';
import { setSoloModal, stopSolo } from './solo';
import { barNotes, overview, practiceLog, scaleControls } from './parts';
import { setSpeed, updatePitchUi } from './practice';
import { setProgress } from './progress';
import { closeSync, renderRecording, setSource, updateSourceButton } from './recording';
import { rewriteTrack } from './retabUi';
import { buildSections } from './sections';
import { colorScore } from './sheetColors';
import { applyMixer, buildTrackList, setVisibleTracks } from './tracks';
import { seekToBar } from './transport';
import { setPanel } from './view';

let freshScore = false;

// The sound bank streams in alongside the first song; its progress shares the loading pill, so it
// must also clear the pill itself (it can finish after the score has already rendered).
const SOUNDS = 'Loading sounds';

const clearSoundsPill = () => $('loadingText').textContent?.startsWith(SOUNDS) && setLoading(null);

/**
 * Download a sound bank ourselves (with progress) and hand the bytes to alphaTab. alphaTab's own
 * URL loading just stalls on a network failure; this way a failed Studio bank falls back to Basic.
 */
let bankRequest = 0;

export async function loadSoundBank(t: Tone): Promise<boolean> {
  const req = ++bankRequest;
  setTone(t);
  setLoading('Loading sounds…');
  try {
    const res = await fetch(SOUND_BANKS[t]);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (total && req === bankRequest) setLoading(`Loading sounds ${Math.round((got / total) * 100)}%`);
    }
    if (req !== bankRequest) return false; // superseded by a newer switch
    const bytes = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) {
      bytes.set(c, o);
      o += c.length;
    }
    api.resetSoundFonts();
    api.loadSoundFont(bytes);
    return true;
  } catch {
    if (req !== bankRequest) return false;
    setLoading(null);
    if (t === 'studio') {
      prefs.tone = 'basic';
      segmentedMark('toneMode', 'basic');
      toast("Couldn't load the Studio sounds, so playing with Basic MIDI instead.", { ms: 5000 });
      return loadSoundBank('basic');
    }
    toast("Couldn't load the sound bank. Check your connection and reload.", { ms: 6000 });
    return false;
  }
}

/**
 * Whether the sheet's layout includes bars `start`–`end` in every shown track. alphaTab engraves in
 * chunks: the first "finished" can come before later systems are laid out, and selecting a loop
 * there makes alphaTab look up a beat it hasn't placed yet (and throw).
 */
function laidOut(start: number, end: number) {
  const bounds = api.boundsLookup;
  if (!bounds?.isFinished) return false;
  return api.tracks.every((t) =>
    [t.staves[0].bars[start], t.staves[0].bars[end]].every((bar) => {
      const beats = bar?.voices[0]?.beats ?? [];
      return !beats.length || (!!bounds.findBeat(beats[0]) && !!bounds.findBeat(beats[beats.length - 1]));
    }),
  );
}

const restoreRetry = { timer: 0, tries: 0 };

// Note: api.midiLoaded is deliberately not subscribed: in alphaTab 1.8.4 the worker synth's
// `loadedMidiInfo` getter recurses forever when a late subscriber replays it.
// playerPositionChanged fires right after MIDI load and carries the same end tick/time.
function tryRestore() {
  const r = state.pendingRestore;
  clearTimeout(restoreRetry.timer);
  // Not while the sheet is (re-)engraving: a loop selection needs the finished layout.
  if (!r || !state.rendered || engraving.busy || !state.midiReady || !api.tickCache) return;
  if (r.loop && !laidOut(r.loop.start, r.loop.end) && restoreRetry.tries++ < 30) {
    restoreRetry.timer = window.setTimeout(tryRestore, 150);
    return;
  }
  restoreRetry.tries = 0;
  state.pendingRestore = null;
  if (r.loop) {
    try {
      setLoopBars(r.loop.start, r.loop.end);
      setLooping(true, true);
    } catch {
      // Still not laid out after a few seconds: leave the loop off rather than break the song.
    }
  }
  if (r.bar && r.bar > 0) {
    seekToBar(r.bar);
    toast(`Picked up where you left off: bar ${r.bar + 1}`, { action: { label: 'Start over', run: () => stopPlayback() }, ms: 4000 });
  }
}

export function persistSong() {
  const score = api.score;
  if (!score || !state.songKey) return;
  const mixer: SongState['mixer'] = {};
  for (const t of score.tracks) {
    const vol = state.trackVolumes.get(t.index) ?? 1;
    if (t.playbackInfo.isMute || t.playbackInfo.isSolo || vol !== 1) mixer[t.index] = { mute: t.playbackInfo.isMute, solo: t.playbackInfo.isSolo, vol };
  }
  saveSong(state.songKey, {
    speed: state.speed,
    pitch: state.pitch,
    visible: state.visibleTracks,
    mixer,
    loop: state.loop,
    bar: Math.max(0, state.currentBar),
    loops: state.savedLoops,
    notes: barNotes.notes,
    retab: state.retab,
    fingering: Object.keys(state.fingering).length ? state.fingering : undefined,
    sections: state.userSections,
    scale: scaleControls.setting.root === null ? undefined : scaleControls.setting,
  });
}

/** Bars where the tempo changes (after the first), for the overview. */
function tempoChanges(score: Score) {
  const out: { bar: number; bpm: number }[] = [];
  let last = score.masterBars[0]?.tempoAutomations[0]?.value ?? 0;
  for (const mb of score.masterBars) {
    for (const a of mb.tempoAutomations) {
      if (Math.round(a.value) !== Math.round(last)) out.push({ bar: mb.index, bpm: Math.round(a.value) });
      last = a.value;
    }
  }
  return out;
}

export function buildSongInfo(score: Score) {
  const firstBar = score.masterBars[0];
  const tempo = firstBar?.tempoAutomations[0]?.value ?? (score as unknown as { tempo: number }).tempo ?? 120;
  const guitar = score.tracks.find((t) => tuningInfo(t));
  const tun = guitar ? tuningInfo(guitar) : null;
  const key = score.tracks[0]?.staves[0]?.bars[0];
  const keyText = key ? keySignatureText(key.keySignature as number, key.keySignatureType as number) : '';
  const rows: [string, string][] = [
    ['Artist', score.artist],
    ['Album', score.album],
    ['Music', score.music],
    ['Tab by', score.tab],
    ['Tempo', `♩ = ${Math.round(tempo)}`],
    ['Time', firstBar ? `${firstBar.timeSignatureNumerator}/${firstBar.timeSignatureDenominator}` : ''],
    ['Key', keyText],
    ['Bars', String(score.masterBars.length)],
    ['Length', ''],
    ['Tuning', tun ? (tun.isStandard ? tun.name : `${tun.name} (${tun.notes})`) : ''],
    ['Capo', tun && tun.capo ? `Fret ${tun.capo}` : ''],
    ['Audio', score.backingTrack ? 'Embedded recording' : ''],
  ];
  $('songInfo').innerHTML = rows
    .filter(([k, v]) => v || k === 'Length')
    .map(([k, v]) => {
      if (k === 'Length' && state.endTime > 0) v = fmtTime(state.endTime * api.playbackSpeed);
      return `<dt>${k}</dt><dd${k === 'Length' ? ' id="songLength"' : ''} title="${escapeHtml(v)}">${escapeHtml(v || '–')}</dd>`;
    })
    .join('');
}

function keySignatureText(ks: number, type: number) {
  const major = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'];
  const minor = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'];
  const i = ks + 7;
  if (i < 0 || i >= major.length) return '';
  return type === 1 ? `${minor[i]} minor` : `${major[i]} major`;
}

export function init() {
  api.scoreLoaded.on((score) => {
    // The synth keeps mute and solo per MIDI channel, not per song: without this, a track muted in
    // the last song silences whatever uses its channel here. midiLoad puts this song's own back.
    api.player?.resetChannelStates();
    unpackTitle(score);
    // The start screen shows the neck whatever the setting; a song goes by the setting again.
    if (app.classList.contains('no-score') && !drillOn()) setPanel('show-fretboard', 'fretBtn', prefs.fretboard);
    app.classList.remove('no-score');
    $('songTitle').textContent = score.title || state.fileName.replace(/\.[^.]+$/, '');
    $('songArtist').textContent = [score.artist, score.album].filter(Boolean).join(', ') || score.subTitle || ' ';
    document.title = `${score.title || state.fileName} · Tab Trainer`;

    freshScore = true;
    state.rendered = false;
    state.midiReady = false;
    state.loopedSection = -1;
    state.currentBar = -1;
    state.lastTick = 0;
    state.endTime = 0;
    state.endTick = 1;
    state.trackVolumes.clear();
    state.visibleTracks = api.tracks.map((t) => t.index);
    state.focusTrack = state.visibleTracks[0] ?? 0;

    // A practice exercise is known by its settings; a file by its title, artist and size.
    const exercise = exerciseOf(score);
    state.songKey = exercise ? songKey(['practice', exercise.logId]) : songKey([score.title, score.artist, score.masterBars.length, score.tracks.length]);
    // An exercise you haven't opened before starts looping the whole thing, showing its main parts.
    // A scale workout shows its scale and shape on the fretboard.
    const saved =
      loadSong(state.songKey) ??
      (exercise ? { loop: { start: 0, end: score.masterBars.length - 1 }, visible: exercise.visible, scale: exercise.scale && { ...exercise.scale } } : {});
    state.savedLoops = saved.loops ?? [];
    state.userSections = saved.sections ?? [];
    barNotes.set(saved.notes ?? []);
    expectScale(saved.scale);
    practiceLog.setSong(state.songKey, exercise ? `${score.title} (${score.subTitle})` : score.title || state.fileName);
    if (!exercise) saveMeta(state.fileName, { title: score.title, artist: score.artist, tracks: score.tracks.length, bars: score.masterBars.length, key: state.songKey });
    state.pitch = saved.pitch ?? 0;
    for (const [i, m] of Object.entries(saved.mixer ?? {})) {
      const t = score.tracks[Number(i)];
      if (!t) continue;
      t.playbackInfo.isMute = m.mute;
      t.playbackInfo.isSolo = m.solo;
      if (m.vol !== 1) state.trackVolumes.set(t.index, m.vol);
    }
    setSpeed(saved.speed ?? 100, true);
    state.pendingRestore = saved;
    restoreRetry.tries = 0;
    state.retab = saved.retab ?? {};
    state.fingering = saved.fingering ?? {};
    for (const i of new Set([...Object.keys(state.retab), ...Object.keys(state.fingering)])) {
      const t = score.tracks[Number(i)];
      if (t) rewriteTrack(t);
    }

    colorScore(score);

    if (waitWanted()) setWait(false);
    stopSolo(false);
    if (!$('soloModal').hidden) setSoloModal(false);
    if (!$('syncModal').hidden) closeSync();
    if (!$('progressModal').hidden) setProgress(false);
    state.original = captureOriginal(score);
    state.recording = null;
    if (state.useBackingTrack) setSource(false, true);
    updateSourceButton();
    renderRecording();
    const key = state.songKey;
    loadRecording(key).then((rec) => {
      if (!rec || state.songKey !== key || !api.score) return;
      state.recording = rec;
      attach(api.score, rec);
      api.updateSyncPoints();
      updateSourceButton();
      renderRecording();
    });

    buildSongInfo(score);
    buildSections(score);
    overview.setScore(score);
    overview.setSections(state.sections);
    overview.setNotes(barNotes.notes.map((n) => n.bar));
    overview.setTempoChanges(tempoChanges(score));
    buildTrackList();
    clearLoop(true);
    renderSavedLoops();
    updatePitchUi();

    if (!prefs.seenTips) $('tips').hidden = false;
    const visible = (saved.visible ?? []).filter((i) => i < score.tracks.length);
    if (visible.length && visible.join() !== state.visibleTracks.join()) {
      // Defer so alphaTab finishes its own first render request before we replace it; the saved
      // loop and position wait for that second render.
      setTimeout(() => {
        state.rendered = false;
        setVisibleTracks(visible, visible[0]);
      });
    } else {
      setupFretboard();
    }
  });

  api.renderStarted.on(() => {
    engraving.busy = true;
    engraving.since = performance.now();
    setLoading('Engraving…');
  });

  api.renderFinished.on(() => setLoading(null));

  api.postRenderFinished.on(() => {
    engraving.busy = false;
    const next = engraving.queued;
    if (next) {
      engraving.queued = null;
      clearTimeout(engraving.timer);
      setTimeout(next);
    }
    // Start a newly opened song at the top of the sheet (title visible) rather than at the cursor.
    if (freshScore) {
      freshScore = false;
      requestAnimationFrame(() => viewport.scrollTo({ top: 0, left: 0 }));
    }
    state.rendered = true;
    barNotes.render();
    tryRestore();
  });

  api.error.on((e) => {
    setLoading(null);
    console.error(e);
    // Parse failures arrive here rather than as an exception from api.load().
    toast(`Couldn't read ${state.fileName || 'this file'}. It may be damaged or from an unsupported Guitar Pro version.`, { ms: 5000 });
  });

  api.soundFontLoad.on((e) => {
    if (e.total > 0 && e.loaded < e.total) setLoading(`${SOUNDS} ${Math.round((e.loaded / e.total) * 100)}%`);
    else clearSoundsPill();
  });

  api.soundFontLoaded.on(clearSoundsPill);

  api.playerReady.on(() => {
    $<HTMLButtonElement>('playBtn').disabled = false;
    clearSoundsPill();
  });

  api.midiLoad.on(() => {
    // Mute/solo/volume/pitch survive a MIDI regeneration (e.g. after switching audio source).
    applyMixer();
    state.midiReady = true;
    refreshTargets();
    setTimeout(tryRestore);
  });

  loadSoundBank(activeTone());
}
