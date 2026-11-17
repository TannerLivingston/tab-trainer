// Fretboard aids for improvising: chord tones that follow the music (roadmap #9) and limits that
// help (#11). Both draw on the live fretboard next to the scale overlay and are remembered as prefs.
import { type ChordSpan, chordAt, chordTimeline, scoreTimings } from '../chordTones';
import type { NeckLimit } from '../fretboard';
import { parseChord } from '../numerals';
import { exerciseOf } from '../practice/score';
import { spell } from '../scales';
import { noteName, tuningInfo } from '../tuning';
import { $, api, escapeHtml, persistPrefs, prefs, state } from './ctx';
import { fretboard, scaleControls } from './parts';

const mod12 = (n: number) => ((n % 12) + 12) % 12;

// ---------------------------------------------------------------------------
// Chord tones (#9)
// ---------------------------------------------------------------------------

let spans: ChordSpan[] = [];
let built: { score: unknown; track: number; cache: unknown } | null = null;

/**
 * Every chord change of the open song in playback order (repeats expanded once the MIDI is built),
 * read from the fretboard's track or any track with chord symbols. Cached until the song, the
 * track or the MIDI changes. The target-note game aims at these.
 */
export function chordSpans(): ChordSpan[] {
  const score = api.score;
  if (!score) return [];
  const cache = api.tickCache;
  if (!built || built.score !== score || built.track !== state.fbTrack || built.cache !== cache) {
    const bars = cache?.masterBars.length ? cache.masterBars.map((l) => ({ start: l.start, end: l.end, masterBar: l.masterBar })) : scoreTimings(score);
    spans = chordTimeline(score, state.fbTrack, bars);
    built = { score, track: state.fbTrack, cache };
  }
  return spans;
}

/** The neck has strings to show limits on: a fretted track, or the standard neck with no song open. */
const fretted = () => {
  if (!api.score) return true;
  const t = api.score.tracks[state.fbTrack];
  return !!t && !!tuningInfo(t);
};

const isPractice = () => !!exerciseOf(api.score);

/** Whether chord tones are lit: on by default for practice exercises, off for songs from files. */
export const chordTonesOn = () => (isPractice() ? prefs.chordTones.practice : prefs.chordTones.songs);

/** The loop in ticks, so the chord after its end is the one at its start. */
function loopTicks() {
  const r = api.playbackRange;
  return api.isLooping && r ? { start: r.startTick, end: r.endTick } : null;
}

let currentChord: ChordSpan | null = null;

/** The chord under the playhead while chord tones are lit, else null. */
export const chordNow = () => currentChord;

/** Light up the chord at `tick` (and the next one shortly before it comes). Cheap to call often. */
export function updateChordTones(tick = api.tickPosition) {
  const list = fretted() ? chordSpans() : [];
  const btn = $('chordTonesBtn');
  btn.hidden = !list.length;
  const on = !!list.length && chordTonesOn();
  if (btn.getAttribute('aria-pressed') !== String(on)) btn.setAttribute('aria-pressed', String(on));
  $('fretboardPanel').classList.toggle('chord-tones-on', on);
  const now = on ? chordAt(list, tick, { loop: loopTicks() }) : null;
  fretboard.setChord(now?.current?.chord ?? null, now?.next?.chord ?? null);
  const label = $('chordNow');
  const html = now && (now.current || now.next) ? `${escapeHtml(now.current?.chord.name ?? '–')}${now.next ? ` <span>→ ${escapeHtml(now.next.chord.name)}</span>` : ''}` : '';
  if (label.innerHTML !== html) {
    label.innerHTML = html;
    label.hidden = !html;
  }
  const chord = now?.current ?? null;
  if (chord !== currentChord) {
    currentChord = chord;
    // "Start on the 5th" follows the chord.
    if (prefs.neckLimit.mode === 'five') applyLimit();
  }
}

function toggleChordTones() {
  const on = !chordTonesOn();
  prefs.chordTones = isPractice() ? { ...prefs.chordTones, practice: on } : { ...prefs.chordTones, songs: on };
  persistPrefs();
  updateChordTones();
}

// ---------------------------------------------------------------------------
// Limits that help (#11)
// ---------------------------------------------------------------------------

const key = () => scaleControls.sheetKey();
/** A pitch class spelled for the song's key. */
export const spellPc = (pc: number) => {
  const k = key();
  return spell(pc, k?.tonic ?? 0, k?.mode ?? 'major');
};

/** The three notes to play with: the ones you picked, or the key's 1, 3 and 5. */
export function threeNotes(): number[] {
  if (prefs.neckLimit.notes.length) return prefs.neckLimit.notes;
  const k = key();
  const t = k?.tonic ?? 0;
  return [t, mod12(t + (k?.mode === 'minor' ? 3 : 4)), mod12(t + 7)];
}

/** Note names typed like "A C E" or "F#, Bb, D" → pitch classes (null if any can't be read). */
export function parseNotes(text: string): number[] | null {
  const pcs: number[] = [];
  for (const word of text.split(/[\s,;/–-]+/).filter(Boolean)) {
    const c = parseChord(word.charAt(0).toUpperCase() + word.slice(1));
    if (!c || c.suffix || c.bass !== null) return null;
    if (!pcs.includes(c.root)) pcs.push(c.root);
  }
  return pcs;
}

const stringCount = () => api.score?.tracks[state.fbTrack]?.staves[0]?.tuning.length || 6;

function limitValue() {
  const l = prefs.neckLimit;
  return l.mode === 'string' ? `string:${Math.min(l.string, stringCount() - 1)}` : l.mode;
}

function buildLimitOptions() {
  const sel = $<HTMLSelectElement>('neckLimit');
  const tuning = api.score?.tracks[state.fbTrack]?.staves[0]?.tuning;
  const strings = tuning?.length ? tuning : [64, 59, 55, 50, 45, 40];
  const id = strings.join();
  if (sel.dataset.strings !== id) {
    sel.dataset.strings = id;
    sel.replaceChildren(new Option('Limits: off', 'none'));
    const one = document.createElement('optgroup');
    one.label = 'One string only';
    strings.forEach((m, i) => one.append(new Option(`String ${i + 1} only (${noteName(m)})`, `string:${i}`)));
    sel.append(one, new Option('Strings 2–3 only', 'strings23'), new Option('Three notes only', 'three'), new Option('Start phrases on the 5th', 'five'));
  }
  sel.value = limitValue();
  sel.disabled = !fretted();
}

/** Draw the chosen limit on the fretboard (call when the key, track or chord changes). */
export function applyLimit() {
  const l = prefs.neckLimit;
  const notesInput = $<HTMLInputElement>('limitNotes');
  notesInput.hidden = l.mode !== 'three' || !fretted();
  if (l.mode === 'three' && document.activeElement !== notesInput) {
    notesInput.value = threeNotes().map(spellPc).join(' ');
    notesInput.removeAttribute('aria-invalid');
  }
  if (!fretted() || l.mode === 'none') return fretboard.setLimit(null);
  const base: NeckLimit = { strings: null, notes: null, mark: null, name: spellPc };
  if (l.mode === 'string') base.strings = [Math.min(l.string, stringCount() - 1)];
  else if (l.mode === 'strings23') base.strings = [1, 2];
  else if (l.mode === 'three') base.notes = threeNotes();
  else {
    // The 5th of the chord that's playing when chord tones are lit, else the key's.
    const k = key();
    const fifth = currentChord?.chord.fifth ?? (k ? mod12(k.tonic + 7) : null);
    base.mark = fifth === null ? null : [fifth];
  }
  fretboard.setLimit(base);
}

function setLimitMode(value: string) {
  const [mode, n] = value.split(':') as [NeckLimitPrefMode, string?];
  prefs.neckLimit = { ...prefs.neckLimit, mode, string: n !== undefined ? Number(n) : prefs.neckLimit.string };
  persistPrefs();
  applyLimit();
}
type NeckLimitPrefMode = (typeof prefs.neckLimit)['mode'];

/** A spot on the neck was clicked: with "three notes" on, it picks (or drops) that note. */
export function limitClick(midi: number) {
  if (prefs.neckLimit.mode !== 'three') return;
  const pc = mod12(midi);
  const notes = threeNotes().filter((x) => x !== pc);
  if (notes.length === threeNotes().length) notes.push(pc);
  prefs.neckLimit = { ...prefs.neckLimit, notes: notes.slice(-3) };
  persistPrefs();
  applyLimit();
}

/** The fretboard was set up for a song or track: redo the chord tones and the limit. */
export function refreshAids() {
  buildLimitOptions();
  applyLimit();
  updateChordTones();
}

// ---------------------------------------------------------------------------
// The header's tools on phones: scale, limits and Find the note fold behind one button, so the
// neck keeps the room. On wider screens the button is hidden and the tools sit in the header.
// ---------------------------------------------------------------------------

/** Show or hide the folded tools (phones only; elsewhere they're always shown). */
export function setFbTools(open: boolean) {
  $('fbToolsBtn').setAttribute('aria-expanded', String(open));
  $('fretboardPanel').classList.toggle('tools-open', open);
}

const toolsFolded = () => getComputedStyle($('fbToolsBtn')).display !== 'none';

export function init() {
  $('fbToolsBtn').onclick = () => setFbTools($('fbToolsBtn').getAttribute('aria-expanded') !== 'true');
  // Escape inside the open tools folds them again and returns to the button.
  $('fbTools').addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !toolsFolded() || !$('fretboardPanel').classList.contains('tools-open')) return;
    e.stopPropagation();
    setFbTools(false);
    $('fbToolsBtn').focus();
  });
  $('chordTonesBtn').onclick = toggleChordTones;
  $<HTMLSelectElement>('neckLimit').onchange = (e) => setLimitMode((e.target as HTMLSelectElement).value);
  const notes = $<HTMLInputElement>('limitNotes');
  notes.onchange = () => {
    const pcs = parseNotes(notes.value);
    if (!pcs) {
      notes.setAttribute('aria-invalid', 'true');
      return;
    }
    notes.removeAttribute('aria-invalid');
    prefs.neckLimit = { ...prefs.neckLimit, notes: pcs.slice(0, 3) };
    persistPrefs();
    notes.blur();
    applyLimit();
  };
  notes.onkeydown = (e) => {
    if (e.key === 'Enter') notes.dispatchEvent(new Event('change'));
    if (e.key === 'Escape') notes.blur();
  };
  buildLimitOptions();
}
