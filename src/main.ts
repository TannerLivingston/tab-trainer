// Tab Trainer: the app is split into modules under app/. Each one's top level only declares things;
// its init() binds the controls and subscribes to the player. They run here, in this order, after
// every module has loaded: alphaTab replays some player events the moment a handler subscribes, so
// a handler must never run before the modules it touches exist.
import { installA11y } from './a11y';
import { prefs } from './app/ctx'; // the player, preferences and shared state come first
import './app/parts'; // fretboard, bar map, bar notes, wait mode, mic, practice log
import * as changes from './app/changes';
import * as chordSheet from './app/chordSheet';
import * as drill from './app/drill';
import * as exercise from './app/exercise';
import { setupFreeFretboard, showFreeFretboard } from './app/fretboardPanel';
import * as fretboardAids from './app/fretboardAids';
import * as keyboard from './app/keyboard';
import * as library from './app/library';
import * as loops from './app/loops';
import * as menus from './app/menus';
import * as mic from './app/mic';
import * as pedals from './app/pedals';
import * as practice from './app/practice';
import * as progress from './app/progress';
import * as recording from './app/recording';
import * as retabUi from './app/retabUi';
import * as routine from './app/routine';
import * as song from './app/song';
import * as sections from './app/sections';
import * as sheetColors from './app/sheetColors';
import * as solo from './app/solo';
import * as soundCheck from './app/soundCheck';
import * as stand from './app/stand';
import * as tracks from './app/tracks';
import * as transport from './app/transport';
import * as view from './app/view';
import './style.css';

for (const m of [sheetColors, menus, library, exercise, changes, song, tracks, loops, sections, practice, view, recording, transport, chordSheet, fretboardAids, drill, retabUi, progress, pedals, stand, mic, solo, soundCheck, routine, keyboard]) m.init();

// With no song open, the fretboard is a standard-tuned neck to explore scales on.
setupFreeFretboard();

// ?file=<name> opens a demo (or, locally, a sample) directly: handy for links and testing.
const params = new URLSearchParams(location.search);
const wanted = params.get('file');
if (wanted) {
  const hit = library.library.find((e) => e.name === wanted || e.name.toLowerCase().includes(wanted.toLowerCase()));
  if (hit) library.loadUrl(hit.url, hit.name);
}
// ?practice=<exercise id> writes and opens a practice exercise ("progression" alone: the defaults).
const practiceLink = params.get('practice');
if (practiceLink !== null && !wanted) exercise.openExerciseId(practiceLink || 'progression');
if (!wanted && practiceLink === null) showFreeFretboard();
if (params.get('fretboard') === '1' && !prefs.fretboard) view.toggleFretboard();
if (params.get('chords') === '1' && !prefs.chords) chordSheet.toggleChords();

installA11y();
