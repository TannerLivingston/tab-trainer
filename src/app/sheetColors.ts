// Colours each string on the sheet: tab lines, fret numbers, and the notes that are sounding.
//
// alphaTab engraves in a worker and draws every colour as a fixed value, so the score is given
// marker colours that no theme uses, and the sheet's CSS (or the observer below) swaps them for the
// string colours. That way a theme change needs no marker of its own, and printing, which goes
// without this CSS, comes out black (the markers are almost black, or the usual grey for lines).
import * as alphaTab from '@coderline/alphatab';
import { firstColor, stringColor } from '../strings';
import { $, type Score, THEMES, type Track } from './ctx';

const { BarStyle, BarSubElement, Color, NoteStyle, NoteSubElement } = alphaTab.model;

/** Fret numbers are #0N0000 and noteheads #000N00, where N is the string's colour number. */
const FRET = (n: number) => new Color(n, 0, 0);
const HEAD = (n: number) => new Color(0, n, 0);
/** Tab lines are #A3XXYY: XX tells the staves apart, YY is 0x98 + the top string's colour number. */
const LINE_RED = 0xa3;
const LINE_BASE = 0x98;
/** The other parts with a colour of their own. These two are the paper theme's, so prints keep them. */
const STAFF_LINE = Color.fromJson(THEMES.paper.staff)!;
const BAR_NUMBER = Color.fromJson(THEMES.paper.barNum)!;

/** Give a track's notes and tab lines their markers. Call again after its frets are rewritten. */
export function colorStrings(track: Track) {
  for (const staff of track.staves) {
    if (!staff.isStringed || staff.isPercussion) continue;
    const tuning = staff.tuning;
    const line = new Color(LINE_RED, 0x90 + ((track.index * 4 + staff.index) % 64), LINE_BASE + firstColor(tuning));
    for (const bar of staff.bars) {
      bar.style ??= new BarStyle();
      const colors = bar.style.colors;
      colors.set(BarSubElement.GuitarTabsStaffLine, line);
      for (const e of [BarSubElement.StandardNotationStaffLine, BarSubElement.SlashStaffLine, BarSubElement.NumberedStaffLine]) colors.set(e, STAFF_LINE);
      for (const e of [BarSubElement.StandardNotationBarNumber, BarSubElement.GuitarTabsBarNumber, BarSubElement.SlashBarNumber, BarSubElement.NumberedBarNumber]) colors.set(e, BAR_NUMBER);
      for (const voice of bar.voices)
        for (const beat of voice.beats)
          for (const note of beat.notes) {
            if (note.string < 1) continue;
            const n = stringColor(tuning.length - note.string, tuning);
            note.style ??= new NoteStyle();
            note.style.colors.set(NoteSubElement.GuitarTabFretNumber, FRET(n));
            note.style.colors.set(NoteSubElement.StandardNotationNoteHead, HEAD(n));
          }
    }
  }
}

export function colorScore(score: Score) {
  score.tracks.forEach(colorStrings);
  // One track on its own is named above the fretboard and in the Tracks panel.
  score.stylesheet.singleTrackTrackNamePolicy = alphaTab.model.TrackNamePolicy.Hidden;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const widths = new Map<string, number>();
const measure = document.createElement('canvas').getContext('2d')!;

function textWidth(text: string, font: string) {
  const key = `${font}|${text}`;
  let w = widths.get(key);
  if (w === undefined) {
    measure.font = font;
    widths.set(key, (w = measure.measureText(text).width));
  }
  return w;
}

/** Finish a freshly drawn piece of the sheet: colour its tab lines and put a box behind each fret number. */
function finish(svg: SVGSVGElement) {
  // Lines of one staff share a marker; from top to bottom they are its strings from the highest.
  const staves = new Map<string, SVGRectElement[]>();
  for (const r of svg.querySelectorAll<SVGRectElement>('rect[fill^="#A3" i]')) {
    const key = r.getAttribute('fill')!;
    if (!staves.has(key)) staves.set(key, []);
    staves.get(key)!.push(r);
  }
  for (const [marker, rects] of staves) {
    const top = parseInt(marker.slice(5, 7), 16) - LINE_BASE;
    const ys = [...new Set(rects.map((r) => Math.round(Number(r.getAttribute('y')))))].sort((a, b) => a - b);
    for (const r of rects) {
      const n = ((top - 1 + ys.indexOf(Math.round(Number(r.getAttribute('y'))))) % 8) + 1;
      r.setAttribute('class', `st-line st-${n}`);
    }
  }
  // The box shows while the note sounds (.at-highlight in style.css).
  for (const t of svg.querySelectorAll<SVGTextElement>('text[fill^="#0"][fill$="0000"]')) {
    const text = t.textContent ?? '';
    const n = Number(t.getAttribute('fill')!.slice(1, 3));
    if (!n || !text) continue;
    t.setAttribute('class', `st-fret st-${n}`);
    const size = parseFloat(t.style.fontSize) || 14;
    const w = textWidth(text, t.style.font) + size * 0.5;
    const h = size * 1.12;
    const box = document.createElementNS(SVG_NS, 'rect');
    const x = Number(t.getAttribute('x')) - size * 0.25;
    for (const [k, v] of Object.entries({ x, y: Number(t.getAttribute('y')) - h / 2, width: w, height: h, rx: size * 0.22 })) box.setAttribute(k, v.toFixed(1));
    box.setAttribute('class', `st-box st-${n}`);
    t.before(box);
  }
  for (const t of svg.querySelectorAll('[fill^="#000"][fill$="00"]')) {
    const n = Number(t.getAttribute('fill')!.slice(3, 5));
    if (n && !t.hasAttribute('class')) t.setAttribute('class', `st-head st-${n}`);
  }
}

export function init() {
  // alphaTab adds the sheet in pieces, some only when they scroll into view.
  new MutationObserver((records) => {
    for (const r of records)
      for (const node of r.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches('svg.at-surface-svg')) finish(node as SVGSVGElement);
        else node.querySelectorAll<SVGSVGElement>('svg.at-surface-svg').forEach(finish);
      }
  }).observe($('alphaTab'), { childList: true, subtree: true });
}
