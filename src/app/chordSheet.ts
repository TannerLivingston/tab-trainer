// Chord sheet (K): every chord shape in the track, highlighted as it plays.
import { type ChordList, type ChordShape, collectChords } from '../chords';
import { numeralFor, parseChord } from '../numerals';
import { exerciseType, type KeyChord } from '../practice';
import { exerciseOf } from '../practice/score';
import { fretCode, type Voicing, voicingOptions } from '../practice/voicings';
import { keyName } from '../scales';
import { pluck } from '../pluck';
import { noteName } from '../tuning';
import { audition, chordCard, restoreFocus } from './chordCards';
import { $, api, app, escapeHtml, markUserSeek, persistPrefs, prefs, state, trackColor } from './ctx';
import { openExercise } from './exercise';
import { fretboard, scaleControls } from './parts';
import { setPanel, toggleFretboard } from './view';

export let chordList: ChordList | null = null;

let currentChord = '';
/** Voicings previewed on a file's chords (the tab itself is unchanged), by card key. */
const previews = new Map<string, Voicing>();
let previewScore: unknown = null;

const STANDARD = [64, 59, 55, 50, 45, 40];

export function setupChords() {
  const track = api.score?.tracks[state.fbTrack];
  const strip = $('chordsStrip');
  strip.replaceChildren();
  currentChord = '';
  chordList = track ? collectChords(track) : null;
  $('chordsTrack').innerHTML = track ? `<i style="background:${trackColor(track.index)}"></i>${escapeHtml(track.name)}` : '';
  if (!track || !chordList?.length) {
    strip.innerHTML = '<div class="empty-note">No chords in this track (needs chord diagrams in the file, or beats with three or more notes).</div>';
    $('chordsKey').textContent = '';
    return;
  }
  if (previewScore !== api.score) previews.clear();
  previewScore = api.score;
  for (const c of chordList) strip.append(sheetCard(c));
  updateNumerals();
  restoreFocus(strip);
}

/** The exercise's chords as it voiced them, by name, when the open song is an exercise that has a voicing browser. */
function exerciseChords() {
  const ex = exerciseOf(api.score);
  const type = ex && exerciseType(ex.typeId);
  if (!ex || !type?.voicedChords || !type.pickVoicing) return null;
  const settings = type.normalize(ex.settings);
  const byName = new Map<string, KeyChord>(type.voicedChords(settings).map((k) => [k.name, k]));
  return { type, settings, byName };
}

function sheetCard(c: ChordShape): HTMLElement {
  const track = api.score!.tracks[state.fbTrack];
  const staff = track.staves[0];
  const ex = exerciseChords();
  const voiced = ex?.byName.get(c.name);
  // A file's chord in standard tuning can preview the library's voicings of it; the tab stays as it is.
  const standard = staff.capo === 0 && staff.tuning.length === 6 && staff.tuning.every((p, i) => p === STANDARD[i]);
  const parsed = !ex && standard && c.name ? parseChord(c.name) : null;
  const preview = previews.get(c.key);
  const shown = preview ?? c;
  const options = (): Voicing[] => {
    if (voiced?.chord && voiced.style) return voicingOptions(voiced.chord, voiced.style);
    if (!parsed) return [];
    const list = voicingOptions(parsed, 'open');
    // The tab's own shape is the first choice, when the library doesn't have it.
    const own: Voicing = { chord: parsed, frets: c.frets, barre: c.barre, family: 'open', label: 'as in the tab' };
    return list.some((v) => fretCode(v.frets) === fretCode(c.frets)) ? list : [own, ...list];
  };
  const list = voiced || parsed ? options() : [];
  const card = chordCard({
    name: c.name,
    frets: shown.frets,
    barre: shown.barre,
    note: voiced?.note ?? (preview ? 'preview: the tab is unchanged' : undefined),
    title: c.name,
    sheet: { count: `${c.count}×` },
    onPlay: () => {
      // Strum low → high, then jump to the first place the chord is used.
      const frets = shown.frets;
      const notes = frets.map((f, i) => (f >= 0 ? (preview ? STANDARD[i] + f : c.pitches[i] >= 0 ? c.pitches[i] : staff.tuning[i] + f + staff.capo) : -1)).filter((p) => p >= 0).reverse();
      notes.forEach((p, i) => setTimeout(() => pluck(p + state.pitch, 0.5), i * 28));
      if (api.tickCache) {
        markUserSeek();
        api.tickPosition = api.tickCache.getBeatStart(c.first);
      }
      markChord(c.key);
      // Show the whole shape on the fretboard (opening it if needed).
      if (!app.classList.contains('show-fretboard')) toggleFretboard();
      fretboard.show(
        frets
          .map((f, i) => (f < 0 ? null : { string: i, fret: f, kind: 'normal' as const, held: false, label: noteName(staff.tuning[i] + f + staff.capo) }))
          .filter((n): n is NonNullable<typeof n> => !!n),
      );
    },
    browse: list.length
      ? {
          id: `sheet:${c.key}`,
          options: list,
          step: (v) => {
            audition(v);
            if (ex && voiced?.chord) {
              // An exercise is written again with the new voicing (its log and loops stay: they don't key on voicings).
              openExercise(ex.type, ex.type.pickVoicing!(ex.settings, voiced.chord, v.frets));
              return;
            }
            if (fretCode(v.frets) === fretCode(c.frets)) previews.delete(c.key);
            else previews.set(c.key, v);
            const fresh = sheetCard(c);
            card.replaceWith(fresh);
            fresh.classList.toggle('current', c.key === currentChord);
            updateNumerals();
            restoreFocus(fresh);
          },
        }
      : undefined,
  });
  card.dataset.key = c.key;
  return card;
}

/**
 * Label each chord with its Roman numeral in the key the scale overlay is set to, or the song's
 * detected key when the overlay is off or on Auto. Call again when that key changes.
 */
export function updateNumerals() {
  const key = chordList?.length ? scaleControls.sheetKey() : null;
  const label = $('chordsKey');
  label.textContent = key ? `numerals in ${keyName(key)}` : '';
  const why = key?.picked
    ? "The key picked in the fretboard's scale overlay"
    : exerciseOf(api.score)
      ? 'The key this exercise was written in; pick a scale root on the fretboard to change it'
      : 'Detected from the notes of the whole song; pick a scale root on the fretboard to change it';
  label.title = key ? why : '';
  for (const card of $('chordsStrip').querySelectorAll<HTMLElement>('.chord-card')) {
    const c = chordList?.find((x) => x.key === card.dataset.key);
    const numeral = key && c?.name ? numeralFor(c.name, key) : '';
    card.querySelector('.chord-numeral')!.textContent = numeral;
    const note = card.querySelector('.chord-note')?.textContent;
    if (c) card.querySelector<HTMLElement>('.chord-play')!.title = `${c.name || 'Unnamed shape'}${numeral ? ` (${numeral})` : ''} · used ${c.count}× · first in bar ${c.first.voice.bar.index + 1}${c.fromFile ? '' : ' (from the tab)'}${note ? ` · ${note}` : ''}`;
  }
}

export function markChord(key: string) {
  if (key === currentChord) return;
  currentChord = key;
  for (const card of $('chordsStrip').querySelectorAll<HTMLElement>('.chord-card')) {
    const on = card.dataset.key === key;
    card.classList.toggle('current', on);
    if (on) card.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }
}

export function toggleChords() {
  prefs.chords = !app.classList.contains('show-chords');
  setPanel('show-chords', 'chordsBtn', prefs.chords);
  persistPrefs();
}

export function init() {
  $('chordsBtn').onclick = toggleChords;
}
