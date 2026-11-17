// Chord cards: a chord diagram with its name, as the chord sheet, the Practice dialog's "chords in
// this key" and one-minute changes show them. A card can carry the voicing browser: ‹ n/m › steps
// through the library's other voicings of the chord (`voicingOptions`), plays each one and shows it
// on the fretboard. A note under the diagram says when the style had no shape of its own.
import { chordDiagram } from '../chords';
import { pluck } from '../pluck';
import { fretCode, type Voicing, voicingPitches } from '../practice/voicings';
import { noteName } from '../tuning';
import { app, escapeHtml, state } from './ctx';
import { fretboard } from './parts';

export interface CardSpec {
  name: string;
  numeral?: string;
  frets: number[];
  barre: number[];
  /** Shown under the diagram (a fallback, or "not in the tab"). */
  note?: string;
  title: string;
  /** Extra class on the card ("cm-card"). */
  className?: string;
  /** The chord sheet's layout: name, then numeral, and how often it's used in the corner. */
  sheet?: { count: string };
  /** The alternatives to step through, and what to do with the one stepped to. Without, no browser. */
  browse?: {
    options: Voicing[];
    /** Where focus goes back to after the card is drawn again: unique per card on the page. */
    id: string;
    step(v: Voicing): void;
  };
  onPlay(): void;
}

/** Strum a chord low string to high, as the chord sheet does. */
export function strum(pitches: number[], shift = state.pitch) {
  [...pitches]
    .reverse()
    .filter((p) => p >= 0)
    .forEach((p, i) => setTimeout(() => pluck(p + shift, 0.5), i * 28));
}

/** Show a shape on the fretboard, if it's on screen (standard tuning unless given). */
export function showOnNeck(frets: number[], tuning = [64, 59, 55, 50, 45, 40], capo = 0) {
  if (!app.classList.contains('show-fretboard')) return;
  fretboard.show(
    frets
      .map((f, i) => (f < 0 ? null : { string: i, fret: f, kind: 'normal' as const, held: false, label: noteName(tuning[i] + f + capo) }))
      .filter((n): n is NonNullable<typeof n> => !!n),
  );
}

/** Play a voicing stepped to and show it on the neck. */
export function audition(v: Voicing) {
  strum(voicingPitches(v));
  showOnNeck(v.frets);
}

export function chordCard(spec: CardSpec): HTMLElement {
  const card = document.createElement('div');
  card.className = `chord-card${spec.className ? ` ${spec.className}` : ''}`;
  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'chord-play';
  play.title = spec.title;
  const numeral = spec.numeral !== undefined || spec.sheet ? `<span class="chord-numeral">${escapeHtml(spec.numeral ?? '')}</span>` : '';
  const name = `<span class="chord-name${spec.name ? '' : ' unknown'}">${escapeHtml(spec.name || '?')}</span>`;
  play.innerHTML = spec.sheet ? `${name}${numeral}<span class="chord-count">${escapeHtml(spec.sheet.count)}</span>` : numeral + name;
  play.append(chordDiagram(spec));
  play.onclick = spec.onPlay;
  card.append(play);
  if (spec.note) {
    const note = document.createElement('span');
    note.className = 'chord-note';
    note.textContent = spec.note;
    note.title = spec.note;
    card.append(note);
  }
  const b = spec.browse;
  if (b && b.options.length > 1) {
    const at = b.options.findIndex((v) => fretCode(v.frets) === fretCode(spec.frets));
    const row = document.createElement('div');
    row.className = 'chord-voicings';
    const step = (d: number) => {
      const i = at < 0 ? (d > 0 ? 0 : b.options.length - 1) : (at + d + b.options.length) % b.options.length;
      b.step(b.options[i]);
    };
    const button = (d: number) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cv-step';
      btn.dataset.step = `${b.id}:${d}`;
      btn.textContent = d < 0 ? '‹' : '›';
      btn.setAttribute('aria-label', `${d < 0 ? 'Previous' : 'Next'} voicing of ${spec.name}`);
      btn.title = `${d < 0 ? 'Previous' : 'Next'} voicing`;
      btn.onclick = () => {
        pending = btn.dataset.step!;
        step(d);
      };
      return btn;
    };
    const count = document.createElement('span');
    count.className = 'cv-count';
    count.textContent = `${at < 0 ? '–' : at + 1}/${b.options.length}`;
    const current = at >= 0 ? b.options[at] : null;
    count.title = current ? `Voicing ${at + 1} of ${b.options.length}: ${current.label}` : `${b.options.length} voicings in the library`;
    row.append(button(-1), count, button(1));
    card.append(row);
  }
  return card;
}

/** The step button last pressed, to give focus back to once its card is drawn again. */
let pending: string | null = null;

/** After cards are drawn again, put focus back on the step button that was pressed. */
export function restoreFocus(host: HTMLElement) {
  if (!pending) return;
  const btn = host.querySelector<HTMLElement>(`[data-step="${CSS.escape(pending)}"]`);
  if (!btn) return;
  pending = null;
  btn.focus();
}
