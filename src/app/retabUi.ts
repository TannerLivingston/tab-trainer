// Re-tab (another tuning) and re-finger (a hand position, or least movement) the focused track.
import { type Fingering, originalTuning, PRESETS, restore as restoreTab, retab } from '../retab';
import { toast } from '../toast';
import { tuningInfo } from '../tuning';
import { $, api, state, type Track } from './ctx';
import { setupFretboard } from './fretboardPanel';
import { waitMode } from './parts';
import { updatePitchUi } from './practice';
import { refreshTargets } from './mic';
import { colorStrings } from './sheetColors';
import { buildSongInfo, persistSong } from './song';
import { buildTrackList } from './tracks';

export const tuningKey = (t: number[]) => t.join(',');

const barsText = (b: { start: number; end: number }) => (b.start === b.end ? `bar ${b.start + 1}` : `bars ${b.start + 1}–${b.end + 1}`);

const fingeringKey = (f: Fingering | undefined) => (!f ? '' : f.mode === 'compact' ? 'compact' : `pos:${f.fret}`);

/** Rewrite a track's frets from its saved tuning and fingering (or put it back as written). */
/** Rewrite a track's frets for its chosen tuning and fingering, and colour its strings again. */
export function rewriteTrack(track: Track) {
  const result = rewrite(track);
  colorStrings(track);
  return result;
}

function rewrite(track: Track) {
  const tuning = state.retab[track.index];
  const f = state.fingering[track.index];
  const strings = originalTuning(track).length;
  if (tuning && tuning.length !== strings) delete state.retab[track.index];
  if (!state.retab[track.index] && !f) {
    restoreTab(track);
    return null;
  }
  return retab(track, state.retab[track.index] ?? [...originalTuning(track)], f ? { fingering: f.fingering, bars: f.bars } : {});
}

export function updateRetabUi() {
  const sel = $<HTMLSelectElement>('retabSelect');
  const fsel = $<HTMLSelectElement>('fingerSelect');
  const scope = $<HTMLSelectElement>('fingerScope');
  const track = api.score?.tracks[state.fbTrack];
  const staff = track?.staves[0];
  sel.replaceChildren();
  fsel.replaceChildren();
  if (!track || !staff || staff.isPercussion || !staff.isStringed) {
    sel.disabled = fsel.disabled = true;
    sel.append(new Option('—', ''));
    fsel.append(new Option('—', ''));
    $('fingerScopeRow').hidden = true;
    return;
  }
  sel.disabled = fsel.disabled = false;
  const orig = originalTuning(track);
  const retabbed = state.retab[track.index];
  sel.append(new Option(`As written${retabbed ? '' : ` · ${tuningInfo(track)?.name ?? ''}`}`, ''));
  for (const p of PRESETS) {
    if (p.tuning.length !== orig.length || tuningKey(p.tuning) === tuningKey(orig)) continue;
    sel.append(new Option(p.name, tuningKey(p.tuning)));
  }
  sel.value = retabbed ? tuningKey(retabbed) : '';

  const f = state.fingering[track.index];
  fsel.append(new Option('As written', ''), new Option('Least hand movement', 'compact'));
  for (let p = 1; p <= 12; p++) fsel.append(new Option(`Position ${p} · frets ${p}–${p + 3}`, `pos:${p}`));
  fsel.value = fingeringKey(f?.fingering);
  // Which bars: the whole track, the bars it was set for, or the current loop.
  scope.replaceChildren(new Option('Whole track', 'all'));
  if (f?.bars) scope.append(new Option(`Only ${barsText(f.bars)}`, 'saved'));
  const l = state.loop;
  if (l && !(f?.bars && f.bars.start === l.start && f.bars.end === l.end)) scope.append(new Option(`Only the loop · ${barsText(l)}`, 'loop'));
  scope.value = f?.bars ? 'saved' : 'all';
  $('fingerScopeRow').hidden = !f && !l;
}

/** Apply the track's tab changes and redraw everything that shows frets. */
function retabChanged(message: string) {
  const score = api.score!;
  persistSong();
  api.renderTracks(state.visibleTracks.map((i) => score.tracks[i]));
  buildTrackList();
  buildSongInfo(score);
  setupFretboard();
  updatePitchUi();
  if (waitMode.active) waitMode.build();
  refreshTargets();
  toast(message, { ms: 4500 });
}

function describeResult(r: ReturnType<typeof retab> | null) {
  if (!r) return '';
  const extra = [
    r.octaveMoved ? `${r.octaveMoved} moved an octave, as this tuning can't play them as written` : '',
    r.harmonicsChanged ? `${r.harmonicsChanged} natural harmonics can't keep their pitch` : '',
    r.outOfPosition ? `${r.outOfPosition} notes don't fit the position` : '',
  ].filter(Boolean);
  return `${r.moved} notes moved${extra.length ? ` (${extra.join('; ')})` : ''}`;
}

export function applyRetab(value: string) {
  const track = api.score?.tracks[state.fbTrack];
  if (!track) return;
  if (!value) delete state.retab[track.index];
  else state.retab[track.index] = value.split(',').map(Number);
  const r = rewriteTrack(track);
  const name = PRESETS.find((p) => tuningKey(p.tuning) === value)?.name ?? 'new tuning';
  retabChanged(value ? `Re-tabbed ${track.name} for ${name}: ${describeResult(r)}` : `${track.name}: back to the tuning as written`);
}

function applyFingering() {
  const track = api.score?.tracks[state.fbTrack];
  if (!track) return;
  const value = $<HTMLSelectElement>('fingerSelect').value;
  const scope = $<HTMLSelectElement>('fingerScope').value;
  const prev = state.fingering[track.index];
  if (!value) {
    delete state.fingering[track.index];
  } else {
    const fingering: Fingering = value === 'compact' ? { mode: 'compact' } : { mode: 'position', fret: Number(value.slice(4)) };
    // First time on (or when only the scope row's default shows): follow the loop if there is one.
    const bars = scope === 'loop' || (!prev && state.loop) ? state.loop : scope === 'saved' ? (prev?.bars ?? null) : null;
    state.fingering[track.index] = { fingering, bars };
  }
  const r = rewriteTrack(track);
  const f = state.fingering[track.index];
  const what = !f ? '' : f.fingering.mode === 'compact' ? 'least hand movement' : `position ${f.fingering.fret}`;
  retabChanged(f ? `Re-fingered ${f.bars ? barsText(f.bars) : track.name} for ${what}: ${describeResult(r)}` : `${track.name}: fingering as written`);
}

export function init() {
  $<HTMLSelectElement>('retabSelect').onchange = (e) => applyRetab((e.target as HTMLSelectElement).value);

  $<HTMLSelectElement>('fingerSelect').onchange = applyFingering;

  $<HTMLSelectElement>('fingerScope').onchange = applyFingering;
}
