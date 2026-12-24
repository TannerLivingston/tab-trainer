// Review your solo (roadmap #14) in the app: the Solo button (R) records what you play over the
// music through the mic or a MIDI instrument (the same input as wait mode), keeping only the notes
// with their playback ticks. Stopping shows the review in a dialog and keeps it with the song's
// last few. The analysis itself is src/solo.ts.
import { scoreTimings } from '../chordTones';
import type { PitchReading } from '../pitch';
import { exerciseOf } from '../practice/score';
import { PracticeLog } from '../practiceLog';
import { STANDARD_TUNING } from '../scaleControls';
import { type ScaleChoice } from '../scales';
import { type HeatSpot, pct, reviewSolo, type SoloContext, SoloRecorder, type SoloSummary, summarize } from '../solo';
import { toast } from '../toast';
import { noteName, tuningInfo } from '../tuning';
import { $, api, closePopups, escapeHtml, isPlaying, setPlaying, state } from './ctx';
import { drillOn, setDrill } from './drill';
import { chordSpans, spellPc } from './fretboardAids';
import { inputStarting, releaseInput, startInput } from './mic';
import { practiceLog, scaleControls } from './parts';

let recorder: SoloRecorder | null = null;

/** A solo is being recorded. */
export const soloOn = () => !!recorder;

/** The open song's strings (highest first): the fretboard's track if it's a guitar, else standard tuning. */
function tuning() {
  const track = api.score?.tracks[state.fbTrack];
  const staff = track?.staves[0];
  return track && staff && tuningInfo(track) && staff.tuning.length >= 6 ? [...staff.tuning] : STANDARD_TUNING;
}

/**
 * What to judge the take against: the open song's chords and bars, and the scale on the fretboard
 * (else the exercise's own scale, else the key's major or natural minor scale).
 */
function soloContext(): SoloContext {
  const score = api.score!;
  const cache = api.tickCache;
  const timings = cache?.masterBars.length ? cache.masterBars.map((l) => ({ start: l.start, end: l.end, masterBar: l.masterBar })) : scoreTimings(score);
  const bars = timings.map((t) => ({ start: t.start, end: t.end, num: t.masterBar.timeSignatureNumerator, den: t.masterBar.timeSignatureDenominator }));
  const shown = scaleControls.current();
  const declared = exerciseOf(score)?.scale;
  let scale: ScaleChoice | null = shown?.choice ?? (declared ? { root: declared.root, type: declared.type } : null);
  if (!scale) {
    const key = scaleControls.sheetKey();
    if (key) scale = { root: key.tonic, type: key.mode === 'minor' ? 'minor' : 'major' };
  }
  return {
    spans: chordSpans(),
    bars,
    scale,
    system: shown?.shape?.system ?? (shown ? scaleControls.setting.system : declared?.system),
    prefer: shown?.shape?.index,
    tuning: tuning(),
    shift: state.pitch,
    name: spellPc,
  };
}

function renderButton() {
  const btn = $('soloBtn');
  const on = !!recorder;
  btn.classList.toggle('on', on);
  btn.classList.toggle('show-label', on);
  btn.classList.toggle('rec', on);
  btn.title = on ? 'Stop recording and review your solo (R)' : 'Record a solo over the music, then see a review of what you played (R)';
  btn.setAttribute('aria-label', on ? 'Stop recording and review your solo' : 'Record a solo');
  const n = recorder?.notes.length ?? 0;
  $('soloLabel').textContent = on ? `Stop · ${n} note${n === 1 ? '' : 's'}` : 'Solo';
}

export async function startSolo() {
  if (recorder) return;
  if (!api.score) {
    toast('Open a song or a backing track first (Songs → Exercises…), then record a solo over it.', { ms: 5000 });
    return;
  }
  if (drillOn()) await setDrill(false);
  const how = await startInput('solo');
  if (!how) return;
  recorder = new SoloRecorder();
  renderButton();
  if (!isPlaying()) setPlaying(true);
  toast(`Recording your solo (${how}; headphones help the mic hear only you). Only the notes are kept. Press R or Stop for the review.`, { ms: 6000 });
}

/**
 * Stop recording. With `review`, pause the music, review the take, keep it and show it; without,
 * just drop it (another song was opened).
 */
export function stopSolo(review = true) {
  if (inputStarting('solo')) releaseInput('solo');
  const rec = recorder;
  if (!rec) return;
  recorder = null;
  renderButton();
  releaseInput();
  if (!review || !api.score) return;
  if (isPlaying()) setPlaying(false);
  const ctx = soloContext();
  const notes = rec.take(ctx.tuning);
  if (!notes.length) {
    toast('No notes heard, so there is nothing to review. Check the input with the tuner (U), or try MIDI in Display → Wait mode.', { ms: 6000 });
    return;
  }
  const summary = summarize(reviewSolo(notes, ctx), ctx);
  practiceLog.recordSolo(summary);
  const kept = PracticeLog.soloReviews(state.songKey);
  showReviews(kept[0]?.at === summary.at ? kept : [summary]);
}

/** Pressed again while the microphone is still starting, it changes its mind. */
export const toggleSolo = () => (recorder || inputStarting('solo') ? stopSolo() : startSolo());

export function soloPitch(r: PitchReading) {
  if (!recorder || !isPlaying()) return;
  const before = recorder.notes.length;
  recorder.onPitch(r, api.tickPosition);
  if (recorder.notes.length !== before) renderButton();
}

export function soloMidi(midi: number, channel: number) {
  if (!recorder || !isPlaying()) return;
  recorder.onMidiNote(midi, api.tickPosition, channel);
  renderButton();
}

// ---------------------------------------------------------------------------------------------
// The review dialog

let shown: SoloSummary[] = [];

function showReviews(reviews: SoloSummary[], index = 0) {
  closePopups();
  shown = reviews;
  const r = reviews[index];
  $('soloSub').textContent = api.score ? `· ${api.score.title || state.fileName}` : '';
  const when = (at: number) => new Date(at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const takes =
    reviews.length > 1
      ? `<label class="solo-take">Take <select class="select" id="soloTake">${reviews
          .map((t, i) => `<option value="${i}"${i === index ? ' selected' : ''}>${escapeHtml(when(t.at))}${i === 0 ? ' (latest)' : ''} · ${t.notes} notes</option>`)
          .join('')}</select></label>`
      : '';
  const share = (a: number, b: number) => (b ? `${pct(a, b)}%` : '–');
  const tiles = [
    ['Notes', String(r.notes), ''],
    [r.scale ? `In ${r.scale}` : 'In the scale', r.scale ? share(r.inScale, r.notes) : '–', r.scale ? `${r.inScale} of ${r.notes}` : 'no scale picked'],
    ['Chord tones on strong beats', share(r.strongTones, r.strong), r.strong ? `${r.strongTones} of ${r.strong} on beats 1 and 3` : 'no chords here'],
    ['Never played', r.scale ? (r.unused.length ? r.unused.join(' · ') : 'none') : '–', r.unused.length ? 'scale notes you skipped' : r.scale ? 'every scale note' : ''],
  ];
  $('soloBody').innerHTML = `${takes}
    <div class="pg-tiles solo-tiles" id="soloStats">${tiles
      .map(([k, v, sub], i) => `<div class="pg-tile" data-stat="${['notes', 'inScale', 'strong', 'unused'][i]}"><span>${escapeHtml(k)}</span><b>${escapeHtml(v)}</b>${sub ? `<small>${escapeHtml(sub)}</small>` : ''}</div>`)
      .join('')}</div>
    ${r.observations.length ? `<ul class="solo-obs" id="soloObs">${r.observations.map((o) => `<li>${escapeHtml(o)}</li>`).join('')}</ul>` : ''}
    <figure class="solo-heat">${heatmap(r.heat, tuning())}<figcaption>Where you played${
      r.exact
        ? ': strings and frets from your MIDI guitar.'
        : '. <b>Positions are estimated:</b> the mic hears pitches, not strings, so each note is placed where it fits best with the notes around it (a MIDI guitar that sends each string on its own channel gives exact positions).'
    }</figcaption></figure>`;
  const sel = document.getElementById('soloTake') as HTMLSelectElement | null;
  if (sel) sel.onchange = () => showReviews(shown, Number(sel.value));
  if ($('soloModal').hidden) $('soloModal').hidden = false;
}

/** The song's kept reviews, if any (e.g. to look again later). */
export function setSoloModal(open: boolean) {
  if (!open) {
    $('soloModal').hidden = true;
    return;
  }
  const kept = PracticeLog.soloReviews(state.songKey);
  if (kept.length) showReviews(kept);
}

const SVG_W = 44;
/** A small neck with a dot on each spot played, bigger and stronger the more it was played. */
function heatmap(heat: HeatSpot[], strings: number[]) {
  const n = strings.length;
  const frets = heat.map((h) => h.fret);
  let lo = Math.max(0, Math.min(...frets, 99) - 1);
  let hi = Math.min(22, Math.max(...frets, 0) + 1);
  if (hi - lo < 6) {
    hi = Math.min(22, lo + 6);
    lo = Math.max(0, hi - 6);
  }
  const left = 34;
  const top = 12;
  const gap = 18;
  const width = left + (hi - lo + 1) * SVG_W + 8;
  const height = top * 2 + gap * (n - 1) + 16;
  const x = (f: number) => left + (f - lo + 0.5) * SVG_W;
  const y = (s: number) => top + s * gap;
  const max = Math.max(1, ...heat.map((h) => h.count));
  const parts: string[] = [];
  for (let f = lo; f <= hi + 1; f++) {
    const fx = left + (f - lo) * SVG_W;
    parts.push(`<line class="sh-fret${f === 0 ? ' sh-nut' : ''}" x1="${fx}" x2="${fx}" y1="${top - 6}" y2="${y(n - 1) + 6}"/>`);
  }
  for (let f = lo; f <= hi; f++) if (f && [3, 5, 7, 9, 12, 15, 17, 19, 21].includes(f)) parts.push(`<text class="sh-num" x="${x(f)}" y="${y(n - 1) + 20}">${f}</text>`);
  for (let s = 0; s < n; s++) {
    parts.push(`<line class="sh-string" x1="${left}" x2="${width - 8}" y1="${y(s)}" y2="${y(s)}"/>`);
    parts.push(`<text class="sh-name" x="12" y="${y(s) + 4}">${escapeHtml(noteName(strings[s]).replace(/\d+$/, ''))}</text>`);
  }
  // Halos first, so no glow covers a neighbouring dot.
  const halos: string[] = [];
  const dots: string[] = [];
  for (const h of heat) {
    if (h.string >= n || h.fret < lo || h.fret > hi) continue;
    const w = h.count / max;
    const [cx, cy] = [x(h.fret), y(h.string)];
    halos.push(`<circle class="sh-halo" style="opacity:${(0.12 + 0.4 * w).toFixed(2)}" cx="${cx}" cy="${cy}" r="${(8 + 6 * Math.sqrt(w)).toFixed(1)}"/>`);
    dots.push(`<g class="sh-spot"><circle class="sh-dot" cx="${cx}" cy="${cy}" r="${(7 + 1.5 * w).toFixed(1)}"/><text x="${cx}" y="${cy + 3.3}">${h.count}</text></g>`);
  }
  parts.push(...halos, ...dots);
  const top3 = [...heat].sort((a, b) => b.count - a.count).slice(0, 3);
  const said = top3.map((h) => `string ${h.string + 1} fret ${h.fret} (${h.count})`).join(', ');
  const label = heat.length ? `Heatmap of where you played, frets ${Math.min(...frets)} to ${Math.max(...frets)}. Most played: ${said}.` : 'Heatmap: no positions.';
  // Drawn at most half as big again as its own size, so a short stretch of neck isn't blown up.
  return `<svg class="solo-svg" viewBox="0 0 ${width} ${height}" style="max-width:${Math.round(width * 1.5)}px" role="img" aria-label="${escapeHtml(label)}">${parts.join('')}</svg>`;
}

export function init() {
  $('soloBtn').onclick = () => toggleSolo();
  $('soloClose').onclick = () => setSoloModal(false);
  $('soloModal').onclick = (e) => {
    if (e.target === $('soloModal')) setSoloModal(false);
  };
  $('soloAgain').onclick = () => {
    setSoloModal(false);
    startSolo();
  };
  renderButton();
}
