// The bar map: one cell per bar with the notes of the track you're playing, each in its string's
// colour. Songs with more tracks get a thin row under it for each of the others, shaded by how busy
// they are. Shows the playhead, sections, tempo changes, notes and loop; click to seek, drag to loop.
import type * as alphaTab from '@coderline/alphatab';
import { firstColor, STRING_COLORS } from './strings';

type Score = alphaTab.model.Score;
type Track = alphaTab.model.Track;

export interface OverviewCallbacks {
  seekBar(bar: number): void;
  loopBars(start: number, end: number): void;
  describeBar(bar: number): string;
  /** Put the section names above their bars; returns the room each takes (px), or null if they don't fit there. */
  placeSections(barWidth: number): [number, number][] | null;
}

interface Section {
  name: string;
  startBar: number;
}

/** A note as a line in its bar: where it starts and how long it is (0–1 of the bar), and its row. */
interface NoteLine {
  at: number;
  len: number;
  row: number;
}

/** Heights in px: the names and numbers, the cells, and each other track's row. */
const SIZES = { wide: { head: 24, cell: 30, other: 6 }, narrow: { head: 24, cell: 20, other: 5 } };
const MAX_OTHERS = 8;

export class Overview {
  private canvasWrap: HTMLElement;
  private canvas: HTMLCanvasElement;
  private playhead: HTMLElement;
  private dragEl: HTMLElement;
  private hoverEl: HTMLElement;
  private tip: HTMLElement;
  private score: Score | null = null;
  private track = 0;
  private lines: NoteLine[][] = [];
  private rows = 6;
  /** Colour number per row, or 0 for the plain colour (tracks without strings). */
  private rowColors: number[] = [];
  private density: number[][] = [];
  private bars = 0;
  private sections: Section[] = [];
  private noteBars: number[] = [];
  private tempos: { bar: number; bpm: number }[] = [];
  private muted = new Set<number>();
  private loop: { start: number; end: number } | null = null;
  private dragStart = -1;

  constructor(
    host: HTMLElement,
    private cb: OverviewCallbacks,
  ) {
    host.innerHTML = `
      <div class="ov-canvas">
        <canvas></canvas>
        <div class="ov-drag"></div>
        <div class="ov-hover"></div>
        <div class="ov-playhead"></div>
        <div class="ov-tip"></div>
      </div>`;
    this.canvasWrap = host.querySelector('.ov-canvas')!;
    this.canvas = host.querySelector('canvas')!;
    this.playhead = host.querySelector('.ov-playhead')!;
    this.dragEl = host.querySelector('.ov-drag')!;
    this.hoverEl = host.querySelector('.ov-hover')!;
    this.tip = host.querySelector('.ov-tip')!;
    new ResizeObserver(() => this.draw()).observe(this.canvasWrap);
    // The names and numbers are drawn, so they need the typeface to have arrived.
    document.fonts?.addEventListener('loadingdone', () => this.draw());
    this.bindPointer();
  }

  setScore(score: Score) {
    this.score = score;
    this.bars = score.masterBars.length;
    this.density = score.tracks.map((t) =>
      score.masterBars.map((_, i) => {
        let notes = 0;
        for (const staff of t.staves) for (const v of staff.bars[i]?.voices ?? []) for (const b of v.beats) notes += b.notes.length;
        return notes;
      }),
    );
    this.loop = null;
    this.setPlayhead(0);
    this.setTrack(0);
  }

  /** Show this track's notes in the cells. Call again after its tab is rewritten. */
  setTrack(index: number) {
    const track = this.score?.tracks[index];
    if (!track) return;
    this.track = index;
    this.readNotes(track);
    this.draw();
  }

  private readNotes(track: Track) {
    const staff = track.staves[0];
    const tuning = staff.isStringed && !staff.isPercussion ? staff.tuning : [];
    let pitches: number[] = [];
    if (tuning.length) {
      this.rows = tuning.length;
      const first = firstColor(tuning);
      this.rowColors = tuning.map((_, i) => ((first - 1 + i) % STRING_COLORS) + 1);
    } else {
      // No strings: higher notes sit higher, in eight steps across the track's range.
      this.rows = 8;
      this.rowColors = Array(8).fill(0);
      pitches = staff.bars.flatMap((b) => b.voices.flatMap((v) => v.beats.flatMap((x) => x.notes.map((n) => n.realValue))));
    }
    const lo = pitches.reduce((a, b) => Math.min(a, b), Infinity);
    const hi = pitches.reduce((a, b) => Math.max(a, b), -Infinity);
    this.lines = staff.bars.map((bar) => {
      const length = Math.max(1, bar.masterBar.calculateDuration());
      const out: NoteLine[] = [];
      for (const v of bar.voices)
        for (const beat of v.beats)
          for (const n of beat.notes) {
            const row = tuning.length ? tuning.length - n.string : hi > lo ? Math.round((1 - (n.realValue - lo) / (hi - lo)) * 7) : 4;
            if (row < 0 || row >= this.rows) continue;
            out.push({ at: beat.playbackStart / length, len: beat.playbackDuration / length, row });
          }
      return out;
    });
  }

  setTempoChanges(list: { bar: number; bpm: number }[]) {
    this.tempos = list;
    this.draw();
  }

  setNotes(bars: number[]) {
    this.noteBars = bars;
    this.draw();
  }

  setSections(sections: Section[]) {
    this.sections = sections;
    this.draw();
  }

  /** Tracks you can't hear are drawn faintly. */
  setMuted(muted: number[]) {
    this.muted = new Set(muted);
    this.draw();
  }

  /** @param pos fractional bar index (e.g. 40.5 = halfway through bar 41) */
  setPlayhead(pos: number) {
    if (!this.bars) return;
    this.playhead.style.left = `${(pos / this.bars) * 100}%`;
  }

  setLoop(range: { start: number; end: number } | null) {
    if (range?.start === this.loop?.start && range?.end === this.loop?.end) return;
    this.loop = range;
    this.draw();
  }

  private place(el: HTMLElement, range: { start: number; end: number } | null) {
    if (!range || !this.bars) {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'block';
    el.style.left = `${(range.start / this.bars) * 100}%`;
    el.style.width = `${((range.end - range.start + 1) / this.bars) * 100}%`;
  }

  private barAt(clientX: number) {
    const r = this.canvasWrap.getBoundingClientRect();
    return Math.max(0, Math.min(this.bars - 1, Math.floor(((clientX - r.left) / r.width) * this.bars)));
  }

  /** The tip's text: the bar, and which of the other tracks play in it. */
  private describe(bar: number) {
    const others = this.others().filter((t) => this.density[t][bar]);
    const names = others.map((t) => this.score!.tracks[t].name || `Track ${t + 1}`);
    return this.cb.describeBar(bar) + (names.length ? ` · with ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}` : '');
  }

  private bindPointer() {
    const wrap = this.canvasWrap;
    wrap.addEventListener('pointerdown', (e) => {
      if (!this.bars) return;
      wrap.setPointerCapture(e.pointerId);
      this.dragStart = this.barAt(e.clientX);
      this.place(this.dragEl, { start: this.dragStart, end: this.dragStart });
    });
    wrap.addEventListener('pointermove', (e) => {
      if (!this.bars) return;
      const bar = this.barAt(e.clientX);
      this.place(this.hoverEl, { start: bar, end: bar });
      const r = wrap.getBoundingClientRect();
      this.tip.textContent = this.describe(bar);
      if (this.dragStart >= 0) {
        this.place(this.dragEl, { start: Math.min(this.dragStart, bar), end: Math.max(this.dragStart, bar) });
        if (bar !== this.dragStart) this.tip.textContent = `Loop bars ${Math.min(this.dragStart, bar) + 1}–${Math.max(this.dragStart, bar) + 1}`;
      }
      this.tip.style.display = 'block';
      const half = this.tip.offsetWidth / 2;
      this.tip.style.left = `${Math.max(half, Math.min(r.width - half, e.clientX - r.left))}px`;
    });
    const leave = () => {
      this.hoverEl.style.display = 'none';
      this.tip.style.display = 'none';
    };
    wrap.addEventListener('pointerleave', leave);
    wrap.addEventListener('pointerup', (e) => {
      if (this.dragStart < 0) return;
      const end = this.barAt(e.clientX);
      const start = this.dragStart;
      this.dragStart = -1;
      this.dragEl.style.display = 'none';
      if (start === end) this.cb.seekBar(start);
      else this.cb.loopBars(Math.min(start, end), Math.max(start, end));
    });
    // The browser took the touch over to scroll the page.
    wrap.addEventListener('pointercancel', () => {
      this.dragStart = -1;
      this.dragEl.style.display = 'none';
      leave();
    });
  }

  /** The tracks shown as thin rows. */
  private others() {
    return this.density.map((_, i) => i).filter((i) => i !== this.track).slice(0, MAX_OTHERS);
  }

  draw() {
    const w = this.canvasWrap.clientWidth;
    if (!w || !this.bars || !this.lines.length) return;
    const size = window.innerWidth <= 640 ? SIZES.narrow : SIZES.wide;
    const others = this.others();
    const top = size.head;
    const cellBottom = top + size.cell;
    const h = cellBottom + (others.length ? 3 + others.length * size.other : 0);
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.height = `${h}px`;
    const g = this.canvas.getContext('2d')!;
    // Colours follow the interface theme (CSS custom properties).
    const css = getComputedStyle(this.canvasWrap);
    const v = (name: string) => css.getPropertyValue(name).trim();
    const text = v('--text');
    g.scale(dpr, dpr);
    g.clearRect(0, 0, w, h);
    const bw = w / this.bars;
    const gap = bw > 8 ? 2 : bw > 4 ? 1 : 0;

    // Section names are buttons above the cells; where they don't fit, short ones are drawn instead.
    const taken = this.cb.placeSections(bw) ?? this.drawSectionNames(g, bw, text);

    // Bar numbers, spaced so they never collide with each other or a name.
    g.font = '600 14px "Red Hat Text", sans-serif';
    g.textBaseline = 'middle';
    g.fillStyle = v('--muted');
    const every = [1, 2, 4, 5, 10, 20, 25, 50, 100].find((n) => n * bw >= 34) ?? 100;
    for (let i = 0; i < this.bars; i += every) {
      if (i === 0 && every > 1) continue;
      const label = String(i + 1);
      const x = i * bw;
      const end = x + g.measureText(label).width;
      if (end > w || taken.some(([a, b]) => end + 8 > a && x < b + 8)) continue;
      g.fillText(label, x + 1, size.head / 2 - 1);
    }

    // Cells.
    const plain = v('--map-cell');
    const looped = v('--map-loop');
    for (let i = 0; i < this.bars; i++) {
      g.fillStyle = this.loop && i >= this.loop.start && i <= this.loop.end ? looped : plain;
      g.beginPath();
      g.roundRect(i * bw + gap / 2, top, Math.max(0.5, bw - gap), size.cell, gap ? 4 : 0);
      g.fill();
    }

    // Notes, one line of the cell per string.
    const colors = this.rowColors.map((n) => (n ? v(`--s${n}`) : v('--text')));
    const pad = size.cell * 0.17;
    const step = (size.cell - pad * 2) / Math.max(1, this.rows - 1);
    const thick = size.cell > 24 ? 2.4 : 2;
    const inset = bw > 24 ? 4 : gap;
    g.globalAlpha = this.muted.has(this.track) ? 0.35 : 1;
    this.lines.forEach((notes, i) => {
      const x0 = i * bw + inset;
      const inner = bw - inset * 2;
      for (const n of notes) {
        g.fillStyle = colors[n.row];
        g.fillRect(x0 + n.at * inner, top + pad + n.row * step - thick / 2, Math.max(1.2, n.len * inner - (bw > 24 ? 3 : 0.5)), thick);
      }
    });

    // The other tracks.
    g.fillStyle = v('--map-other');
    others.forEach((t, row) => {
      const bars = this.density[t];
      const max = Math.max(1, ...bars);
      const y = cellBottom + 3 + row * size.other;
      bars.forEach((n, i) => {
        if (!n) return;
        g.globalAlpha = (this.muted.has(t) ? 0.3 : 1) * (0.35 + 0.65 * Math.sqrt(n / max));
        g.fillRect(i * bw + gap / 2, y, Math.max(0.5, bw - gap), size.other - 2);
      });
    });
    g.globalAlpha = 1;

    // Tempo changes: small diamonds on top of the cells; your notes: small flags.
    g.fillStyle = text;
    for (const t of this.tempos) {
      const x = t.bar * bw + 1;
      g.beginPath();
      g.moveTo(x, top - 4);
      g.lineTo(x + 3.5, top);
      g.lineTo(x, top + 4);
      g.lineTo(x - 3.5, top);
      g.fill();
    }
    for (const b of this.noteBars) {
      const x = (b + 0.5) * bw;
      g.beginPath();
      g.moveTo(x - 4.5, top - 5);
      g.lineTo(x + 4.5, top - 5);
      g.lineTo(x, top + 2);
      g.fill();
    }
  }

  /** Names cut to the room they have, for songs whose sections are too close together for buttons. */
  private drawSectionNames(g: CanvasRenderingContext2D, bw: number, color: string): [number, number][] {
    g.font = '700 13px "Red Hat Text", sans-serif';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    return this.sections.map((s, i) => {
      const x = s.startBar * bw;
      const room = (this.sections[i + 1]?.startBar ?? this.bars) * bw - x - 6;
      let name = s.name;
      while (name && g.measureText(name).width > room) name = name.slice(0, -1);
      if (name) g.fillText(name, x + 1, SIZES.wide.head / 2 - 1);
      return [x, x + g.measureText(name).width];
    });
  }
}
