// Live fretboard: the focused track's notes as they sound, the next ones, and the scale overlay.
import * as alphaTab from '@coderline/alphatab';
import { type FretNote } from '../fretboard';
import { pluck } from '../pluck';
import type { SongState } from '../storage';
import { noteName, tuningInfo } from '../tuning';
import { setupChords, updateNumerals } from './chordSheet';
import { $, api, app, type Beat, escapeHtml, persistPrefs, prefs, state } from './ctx';
import { limitClick, refreshAids, setFbTools } from './fretboardAids';
import { moveWaitMute, refreshTargets } from './mic';
import { fretboard, overview, scaleControls, waitMode } from './parts';
import { updateRetabUi } from './retabUi';
import { drillClick, drillNeckChanged } from './drill';
import { type ScaleSetting, STANDARD_TUNING } from '../scaleControls';
import { setPanel, toggleFretboard } from './view';

export function setupFretboard() {
  const score = api.score;
  if (!score) return;
  let track = score.tracks[state.focusTrack];
  if (!tuningInfo(track)) track = state.visibleTracks.map((i) => score.tracks[i]).find((t) => tuningInfo(t)) ?? track;
  const staff = track.staves[0];
  const tun = tuningInfo(track);
  const trackChanged = state.fbTrack !== track.index;
  state.fbTrack = track.index;
  overview.setTrack(track.index);
  setupChords();
  updateRetabUi();
  if (waitMode.active && trackChanged) moveWaitMute();
  if (trackChanged) refreshTargets();
  if (!tun) {
    $('fbTrack').innerHTML = `<b>${escapeHtml(track.name || `Track ${track.index + 1}`)}</b> <span>has no fretboard</span>`;
    fretboard.setup(['E', 'B', 'G', 'D', 'A', 'E'], 0);
    fretboard.show([]);
    refreshScale();
    refreshAids();
    return;
  }
  $('fbTrack').innerHTML = `<b>${escapeHtml(track.name || `Track ${track.index + 1}`)}</b> <span>${escapeHtml(tun.name)}${tun.capo ? `, capo ${tun.capo}` : ''}</span>`;
  fretboard.setup(staff.tuning.map(noteName), staff.capo, staff.tuning);
  refreshScale();
  fretboard.onNoteClick = (s, fret) => {
    const midi = staff.tuning[s] + fret + state.pitch;
    pluck(midi);
    limitClick(staff.tuning[s] + fret);
    drillClick(s, fret);
    return noteName(midi);
  };
  fretboard.show([]);
  refreshAids();
  drillNeckChanged();
}

/** A first scale to look at: A minor pentatonic, box 1. */
const FIRST_SCALE: ScaleSetting = { root: 9, type: 'minorPent', pos: 0, system: 'box' };

/**
 * The fretboard on its own (roadmap #5): with no song open it's a standard-tuned neck where you
 * pick a key and scale, step through its shapes and click notes to hear them.
 */
export function setupFreeFretboard() {
  if (api.score) return;
  $('fbTrack').innerHTML = '<b>Fretboard</b>';
  fretboard.setup(STANDARD_TUNING.map(noteName), 0, STANDARD_TUNING);
  fretboard.onNoteClick = (s, fret) => {
    const midi = STANDARD_TUNING[s] + fret;
    pluck(midi);
    limitClick(midi);
    drillClick(s, fret);
    return noteName(midi);
  };
  fretboard.show([]);
  scaleControls.load(prefs.freeScale.root === null ? FIRST_SCALE : prefs.freeScale);
  refreshAids();
}

/** The start screen shows the neck too, where there's room, whatever the setting for songs is. */
export function showFreeFretboard() {
  if (!api.score && matchMedia('(min-width: 641px) and (min-height: 700px)').matches) setPanel('show-fretboard', 'fretBtn', true);
}

/** Show the fretboard with a scale on it, ready to step through its shapes (from the empty screen or the Practice dialog). */
export function openScales() {
  if (!app.classList.contains('show-fretboard')) toggleFretboard();
  else if (!prefs.fretboard) {
    // It was only up because this is the start screen: from now on it stays.
    prefs.fretboard = true;
    persistPrefs();
  }
  if (scaleControls.setting.root === null || (scaleControls.setting.root === 'auto' && !api.score)) {
    scaleControls.choose({ ...FIRST_SCALE });
  }
  setFbTools(true);
  $('fretboardPanel').scrollIntoView({ block: 'nearest' });
  $<HTMLSelectElement>('scaleRoot').focus();
}

/** A newly opened song's saved scale, applied once its fretboard is set up. */
let pendingScale: SongState['scale'] | null = null;
export function expectScale(scale: SongState['scale']) {
  pendingScale = scale;
}

function refreshScale() {
  if (pendingScale !== null) {
    scaleControls.load(pendingScale);
    pendingScale = null;
  } else scaleControls.refresh();
  updateNumerals();
}

const HT = alphaTab.model.HarmonicType;

export function fretNotes(beat: Beat, held = false): FretNote[] {
  const staff = beat.voice.bar.staff;
  const out: FretNote[] = [];
  for (const n of beat.notes) {
    if (n.fret < 0 || n.string < 1) continue;
    out.push({
      string: staff.tuning.length - n.string,
      fret: n.fret,
      kind: n.isDead ? 'dead' : n.harmonicType !== HT.None ? 'harmonic' : n.isGhost ? 'ghost' : 'normal',
      held: held || n.isTieDestination,
      label: noteName(n.realValue),
    });
  }
  return out;
}

export function showFretboardBeats(beats: Beat[]) {
  const current: FretNote[] = [];
  let anchor: Beat | null = null;
  for (const beat of beats) {
    const staff = beat.voice.bar.staff;
    if (staff.track.index !== state.fbTrack || staff.index !== 0) continue;
    current.push(...fretNotes(beat));
    if (beat.voice.index === 0) anchor = beat;
  }
  // Preview the next thing to play on this track (skipping rests), like a lookahead in Rocksmith.
  let next = anchor?.nextBeat ?? null;
  for (let i = 0; next && i < 8 && (next.isRest || !next.notes.length); i++) next = next.nextBeat;
  const upcoming = next && !next.isRest ? fretNotes(next).filter((n) => !n.held) : [];
  fretboard.show(current, upcoming);
}
