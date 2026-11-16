// The long-lived parts of the page: fretboard, scale overlay, arrangement overview, bar notes,
// wait mode with its inputs, and the practice log. Their callbacks reach into the feature
// modules, but only when called, so it's safe that those load first.
import { EchoGame } from '../echo';
import { Fretboard } from '../fretboard';
import { MidiInput } from '../midiInput';
import { BarNotes } from '../notes';
import { Overview } from '../overview';
import { PitchListener } from '../pitch';
import { exerciseOf } from '../practice/score';
import { PracticeLog } from '../practiceLog';
import { ScaleControls } from '../scaleControls';
import { toast } from '../toast';
import { noteName } from '../tuning';
import { TargetGame } from '../targetGame';
import { WaitMode } from '../waitMode';
import { $, api, isPlaying, persistPrefs, prefs, setPlaying, state } from './ctx';
import { changesMidi, changesPitch } from './changes';
import { updateNumerals } from './chordSheet';
import { drillMidi, drillPitch } from './drill';
import { onEchoResult, renderEchoStatus } from './echo';
import { applyLimit } from './fretboardAids';
import { setLoopBars, setLooping } from './loops';
import { isTargetNote, onTargetResult, renderTargetStatus, renderTuner, renderWaitHearing, renderWaitStatus, showHeard, waitOn } from './mic';
import { sectionAt } from './sections';
import { soloMidi, soloPitch } from './solo';
import { persistSong } from './song';
import { selectTrack } from './tracks';
import { seekToBar } from './transport';

export const fretboard = new Fretboard($('fretboard'));

fretboard.setOptions({ labels: prefs.fbLabels, lefty: prefs.lefty });

export const scaleControls = new ScaleControls(fretboard, {
  score: () => api.score,
  track: () => api.score?.tracks[state.fbTrack] ?? null,
  scope: () => {
    const l = state.loop;
    if (l) return { start: l.start, end: l.end, label: l.start === l.end ? `bar ${l.start + 1}` : `bars ${l.start + 1}–${l.end + 1}` };
    const si = sectionAt(Math.max(0, state.currentBar));
    return si >= 0 ? { start: state.sections[si].startBar, end: state.sections[si].endBar, label: state.sections[si].name } : null;
  },
  declaredKey: () => exerciseOf(api.score)?.key ?? null,
  changed: () => {
    // With no song open, the scale is remembered as a preference.
    if (!api.score) {
      prefs.freeScale = { ...scaleControls.setting };
      persistPrefs();
    }
    persistSong();
    updateNumerals();
    applyLimit();
  },
});

// Arrangement overview. It must exist before anything subscribes to the player: alphaTab replays
// some events synchronously on subscribe, and those handlers touch the overview.
export const overview = new Overview($('overview'), {
  seekBar: (bar) => seekToBar(bar),
  loopBars: (start, end) => {
    state.loopedSection = -1;
    setLoopBars(start, end);
    setLooping(true, true);
    if (!isPlaying()) seekToBar(start);
  },
  selectTrack: (i, toggle) => selectTrack(i, toggle),
  describeBar: (bar) => {
    const mb = api.score?.masterBars[bar];
    if (!mb) return '';
    const si = sectionAt(bar);
    const tempo = mb.tempoAutomations[0] ? ` · ♩${Math.round(mb.tempoAutomations[0].value)}` : '';
    return `Bar ${bar + 1} · ${mb.timeSignatureNumerator}/${mb.timeSignatureDenominator}${tempo}${si >= 0 ? ` · ${state.sections[si].name}` : ''}`;
  },
});

// Practice notes pinned to bars.
export const barNotes = new BarNotes(api, $('pinLayer'), $('barNotes'), {
  changed: (notes) => {
    overview.setNotes(notes.map((n) => n.bar));
    persistSong();
  },
  seekBar: (bar) => seekToBar(bar),
  deleted: (note, restore) => toast(`Deleted note on bar ${note.bar + 1}`, { ms: 6000, action: { label: 'Undo', run: restore } }),
});

// Microphone: one listener feeds both the tuner and wait mode.
export const waitMode = new WaitMode(api, {
  track: () => state.fbTrack,
  pitchShift: () => state.pitch,
  chords: () => prefs.waitChords,
  onStatus: (s) => renderWaitStatus(s),
  setPlaying: (p) => setPlaying(p),
});

// The target-note game: wait mode's variant that never pauses and scores each chord change.
export const targetGame = new TargetGame({
  onResult: (r, tally) => onTargetResult(r, tally),
  onTarget: () => renderTargetStatus(),
});

// Call and response: wait mode's variant on a call-and-response exercise, checking each echo.
export const echoGame = new EchoGame({
  onResult: (r, tally) => onEchoResult(r, tally),
  onChange: () => renderEchoStatus(),
});

export const midiIn = new MidiInput((midi, _velocity, channel) => {
  soloMidi(midi, channel);
  drillMidi(midi);
  changesMidi(midi);
  waitMode.onMidiNote(midi);
  targetGame.onMidiNote(midi, state.pitch);
  echoGame.onMidiNote(midi, state.pitch);
  if (waitOn()) showHeard(noteName(midi), 1, isTargetNote(midi));
});

export const listener = new PitchListener((r) => {
  soloPitch(r);
  drillPitch(r);
  changesPitch(r);
  waitMode.onPitch(r);
  targetGame.onPitch(r, state.pitch);
  echoGame.onPitch(r, state.pitch);
  if (waitOn()) renderWaitHearing(r);
  if (!$('tunerModal').hidden) renderTuner(r);
});

export const practiceLog = new PracticeLog();

setInterval(() => isPlaying() && practiceLog.flush(), 30000);
