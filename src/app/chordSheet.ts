// Chord sheet (K): every chord shape in the track, highlighted as it plays.
import { chordDiagram, type ChordList, collectChords } from '../chords';
import { pluck } from '../pluck';
import { noteName } from '../tuning';
import { $, api, app, escapeHtml, markUserSeek, persistPrefs, prefs, state, trackColor } from './ctx';
import { fretboard } from './parts';
import { setPanel, toggleFretboard } from './view';

export let chordList: ChordList | null = null;

let currentChord = '';

export function setupChords() {
  const track = api.score?.tracks[state.fbTrack];
  const strip = $('chordsStrip');
  strip.replaceChildren();
  currentChord = '';
  chordList = track ? collectChords(track) : null;
  $('chordsTrack').innerHTML = track ? `<i style="background:${trackColor(track.index)}"></i>${escapeHtml(track.name)}` : '';
  if (!track || !chordList?.length) {
    strip.innerHTML = '<div class="empty-note">No chords in this track (needs chord diagrams in the file, or beats with three or more notes).</div>';
    return;
  }
  const staff = track.staves[0];
  for (const c of chordList) {
    const card = document.createElement('button');
    card.className = 'chord-card';
    card.dataset.key = c.key;
    card.title = `${c.name || 'Unnamed shape'} · used ${c.count}× · first in bar ${c.first.voice.bar.index + 1}${c.fromFile ? '' : ' (from the tab)'}`;
    card.innerHTML = `<span class="chord-name${c.name ? '' : ' unknown'}">${escapeHtml(c.name || '?')}</span><span class="chord-count">${c.count}×</span>`;
    card.append(chordDiagram(c));
    card.onclick = () => {
      // Strum low → high, then jump to the first place the chord is used.
      const notes = c.pitches.map((p, i) => (p >= 0 ? p : c.frets[i] >= 0 ? staff.tuning[i] + c.frets[i] + staff.capo : -1)).filter((p) => p >= 0).reverse();
      notes.forEach((p, i) => setTimeout(() => pluck(p + state.pitch, 0.5), i * 28));
      if (api.tickCache) {
        markUserSeek();
        api.tickPosition = api.tickCache.getBeatStart(c.first);
      }
      markChord(c.key);
      // Show the whole shape on the fretboard (opening it if needed).
      if (!app.classList.contains('show-fretboard')) toggleFretboard();
      fretboard.show(
        c.frets
          .map((f, i) => (f < 0 ? null : { string: i, fret: f, kind: 'normal' as const, held: false, label: noteName(staff.tuning[i] + f + staff.capo) }))
          .filter((n): n is NonNullable<typeof n> => !!n),
      );
    };
    strip.append(card);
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
