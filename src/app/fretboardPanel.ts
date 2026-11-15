// Live fretboard: the focused track's notes as they sound, the next ones, and the scale overlay.
import * as alphaTab from '@coderline/alphatab';
import { type FretNote } from '../fretboard';
import { pluck } from '../pluck';
import type { SongState } from '../storage';
import { noteName, tuningInfo } from '../tuning';
import { setupChords, updateNumerals } from './chordSheet';
import { $, api, type Beat, escapeHtml, state, trackColor } from './ctx';
import { limitClick, refreshAids } from './fretboardAids';
import { moveWaitMute, refreshTargets } from './mic';
import { fretboard, scaleControls, waitMode } from './parts';
import { updateRetabUi } from './retabUi';

export function setupFretboard() {
  const score = api.score;
  if (!score) return;
  let track = score.tracks[state.focusTrack];
  if (!tuningInfo(track)) track = state.visibleTracks.map((i) => score.tracks[i]).find((t) => tuningInfo(t)) ?? track;
  const staff = track.staves[0];
  const tun = tuningInfo(track);
  const trackChanged = state.fbTrack !== track.index;
  state.fbTrack = track.index;
  setupChords();
  updateRetabUi();
  if (waitMode.active && trackChanged) moveWaitMute();
  if (trackChanged) refreshTargets();
  if (!tun) {
    $('fbTrack').textContent = `${track.name} has no fretboard`;
    fretboard.setup(['E', 'B', 'G', 'D', 'A', 'E'], 0);
    fretboard.show([]);
    refreshScale();
    refreshAids();
    return;
  }
  $('fbTrack').innerHTML = `<i style="background:${trackColor(track.index)}"></i>${escapeHtml(track.name)} · ${escapeHtml(tun.name)}${tun.capo ? ` · capo ${tun.capo}` : ''}`;
  fretboard.setup(staff.tuning.map(noteName), staff.capo, staff.tuning);
  refreshScale();
  fretboard.onNoteClick = (s, fret) => {
    const midi = staff.tuning[s] + fret + state.pitch;
    pluck(midi);
    limitClick(staff.tuning[s] + fret);
    return noteName(midi);
  };
  fretboard.show([]);
  refreshAids();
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
