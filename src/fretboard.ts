// Live fretboard: draws the strings/frets for a tuning, lights up the notes sounding now and
// previews the next ones. Everything on a string wears that string's colour (see strings.ts); the
// colours are in style.css, through each group's --c.
import { stringColor } from './strings';

export type FretNoteKind = 'normal' | 'harmonic' | 'dead' | 'ghost';

export interface FretNote {
  /** 0 = highest-pitched string (top line of the tab). */
  string: number;
  fret: number;
  kind: FretNoteKind;
  /** Note is a held/tied continuation rather than a fresh attack. */
  held: boolean;
  /** Pitch name, shown when labels are set to notes. */
  label: string;
}

export interface FretboardOptions {
  labels: 'notes' | 'frets' | 'intervals';
  lefty: boolean;
}

/** Scale tones drawn faintly behind the live notes. */
export interface ScaleOverlay {
  /** Pitch class → interval label (R, ♭3, 5…). */
  degrees: Map<number, string>;
  root: number;
  /** Spelled note name for a pitch class. */
  name: (pc: number) => string;
  /** Only show this fret range (counted from the nut), e.g. one hand position. */
  window: [number, number] | null;
  /** Only these spots ("string:fret"), e.g. one CAGED shape; null for every scale note in the window. */
  spots?: Set<string> | null;
}

/** A chord's notes, lit up over the scale while it sounds (roadmap #9). */
export interface ChordOverlay {
  name: string;
  root: number;
  /** Pitch class → role in the chord (R, ♭3, 5, ♭7…). */
  tones: Map<number, string>;
}

/**
 * Limits that help (roadmap #11): grey out all but some strings or some notes, and ring notes to
 * aim for. A visual aid only; nothing is enforced.
 */
export interface NeckLimit {
  /** String indices (0 = highest) left playable, or null for all. */
  strings: number[] | null;
  /** Pitch classes left playable, or null for all; each is marked across the neck. */
  notes: number[] | null;
  /** Pitch classes ringed as a reminder (e.g. start phrases on the 5th). */
  mark: number[] | null;
  /** Spelled name for a pitch class, for the marks' labels. */
  name: (pc: number) => string;
}

/** A spot marked by a drill (find the note, roadmap #7): found, or shown after you skip. */
export interface DrillMark {
  string: number;
  fret: number;
  label: string;
  kind: 'found' | 'missed';
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const INLAYS = [3, 5, 7, 9, 15, 17, 19, 21];
const DOUBLE_INLAYS = [12, 24];

/** How wide (px) the neck is on phones, which show part of it and scroll. */
const MIN_WIDTH = 800;
const FRETS = 24;

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

export class Fretboard {
  private svg: SVGSVGElement;
  private notesLayer: SVGGElement;
  private labels: string[] = [];
  /** Open-string MIDI notes, highest first (empty if unknown). */
  private tuning: number[] = [];
  private capo = 0;
  private scale: ScaleOverlay | null = null;
  private scaleLayer: SVGGElement;
  private chord: ChordOverlay | null = null;
  private nextChord: ChordOverlay | null = null;
  private chordLayer: SVGGElement;
  private limit: NeckLimit | null = null;
  private limitLayer: SVGGElement;
  private marks: DrillMark[] = [];
  private markLayer: SVGGElement;
  /** The last fret drawn, and the one the drawing starts after (0: from the nut). */
  private frets = FRETS;
  private from = 0;
  private readonly width = 1200;
  /** Drawing units per pixel on screen, so dots and labels keep their size whatever the width. */
  private u = 1;
  private nutX = 52;
  private top = 20;
  private rowGap = 34;
  private opts: FretboardOptions = { labels: 'notes', lefty: false };
  private lastKey = '';
  private shown: [FretNote[], FretNote[]] = [[], []];

  /**
   * Called when a string name (fret 0) or a spot on the board is clicked, with the string index
   * (0 = highest) and the fret counted from the nut, ignoring any capo. May return the note's name,
   * which briefly marks the spot.
   */
  onNoteClick: ((string: number, fret: number) => string | void) | null = null;
  private hitLayer: SVGGElement;

  constructor(private host: HTMLElement) {
    this.svg = el('svg', { class: 'fb-svg' });
    this.notesLayer = el('g', {});
    this.scaleLayer = el('g', {});
    this.chordLayer = el('g', {});
    this.limitLayer = el('g', {});
    this.markLayer = el('g', {});
    this.hitLayer = el('g', {});
    host.appendChild(this.svg);
    this.setup(['E', 'B', 'G', 'D', 'A', 'E'], 0);
    new ResizeObserver(() => this.resize()).observe(host);
    window.addEventListener('resize', () => this.resize());
  }

  /** Width on screen (px) and the space between strings, for the room there is. */
  private size() {
    const room = this.host.clientWidth || this.width;
    // A taller window gives the strings more space; small ones keep it for the sheet.
    const panel = document.querySelector<HTMLElement>('.chords-panel');
    // Beside the neck (a wide window), the chord sheet takes no height from it.
    const chords = panel && panel.offsetTop !== this.host.closest<HTMLElement>('.fretboard-panel')?.offsetTop ? panel.offsetHeight : 0;
    const phone = room < 700;
    // Part of the neck fits a phone; all of it scrolls sideways.
    const px = phone && this.frets - this.from > 12 ? MIN_WIDTH : room;
    const dock = document.querySelector<HTMLElement>('.transport')?.offsetHeight ?? 0;
    const free = Math.max(0, window.innerHeight - 324 - (phone ? Math.max(106, dock) : dock) - chords);
    // Finding notes, the neck is what you look at.
    const drilling = !!this.host.closest('.drilling');
    const most = drilling ? 310 : 185;
    const neck = phone ? Math.min(drilling ? 180 : 125, free * (drilling ? 0.5 : 0.32)) : Math.min(most, free * (drilling ? 0.62 : 0.42));
    const row = Math.max(16, Math.min(drilling ? 62 : 36, neck / Math.max(3, this.labels.length - 1)));
    return { px, row: Math.round(row) };
  }

  /** Draw only the part of the neck around these frets, larger; null for all of it. */
  setView(frets: [number, number] | null) {
    const from = frets ? Math.max(0, frets[0] - 2) : 0;
    const to = frets ? Math.min(FRETS, Math.max(frets[1] + 3, from + 9)) : FRETS;
    if (from === this.from && to === this.frets) return;
    [this.from, this.frets] = [from, to];
    this.setup(this.labels, this.capo, this.tuning);
    this.show(...this.shown);
  }

  /** Redraw if the space it has changed. */
  resize() {
    const { px, row } = this.size();
    const u = this.width / px;
    if (Math.abs(u - this.u) < 0.002 && Math.abs(row * u - this.rowGap) < 0.01) return;
    this.setup(this.labels, this.capo, this.tuning);
    this.show(...this.shown);
  }

  /** Scroll sideways so these frets can be seen, where the neck is wider than the screen. */
  private reveal(frets: number[]) {
    const { host } = this;
    if (!frets.length || host.scrollWidth <= host.clientWidth + 2) return;
    const xs = frets.map((f) => this.noteX(f) / this.u);
    const pad = 28;
    const lo = Math.min(...xs) - pad;
    const hi = Math.max(...xs) + pad;
    if (lo >= host.scrollLeft && hi <= host.scrollLeft + host.clientWidth) return;
    // Low frets show from the nut; otherwise what's being played goes in the middle.
    const left = !this.opts.lefty && hi <= host.clientWidth ? 0 : (lo + hi) / 2 - host.clientWidth / 2;
    host.scrollTo({ left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  /** A group whose shapes take the string's colour. */
  private onString(string: number, cls: string) {
    return el('g', { class: cls, style: `--c: var(--s${stringColor(string, this.tuning)})` });
  }

  /** Radius for a dot at a fret: `px` on screen, less where the frets or strings are closer together. */
  private r(fret: number, px: number) {
    const gap = fret === 0 ? Infinity : Math.abs(this.fretX(fret) - this.fretX(fret - 1));
    return Math.min(px * this.u, this.rowGap * 0.47, gap * 0.48);
  }

  setOptions(opts: Partial<FretboardOptions>) {
    this.opts = { ...this.opts, ...opts };
    this.setup(this.labels, this.capo, this.tuning);
  }

  /** Show (or with null, hide) a scale's notes across the neck. */
  setScale(scale: ScaleOverlay | null) {
    this.scale = scale;
    this.drawScale();
    this.drawLimit();
    this.drawChord();
    this.lastKey = '';
    if (scale?.window) this.reveal(scale.window);
  }

  private chordKey = '';
  /**
   * Light up the chord that's sounding (labelled R, 3, 5, 7…) with the scale dimmed behind it, and
   * the next chord's notes in dashed rings. Null for either hides it. Cheap when nothing changed.
   */
  setChord(current: ChordOverlay | null, next: ChordOverlay | null = null) {
    const key = `${current?.name ?? ''}|${current?.root ?? ''}>${next?.name ?? ''}|${next?.root ?? ''}`;
    if (key === this.chordKey) return;
    this.chordKey = key;
    this.chord = current;
    this.nextChord = next;
    this.drawChord();
  }

  /** Grey out part of the neck (or with null, none of it). */
  setLimit(limit: NeckLimit | null) {
    this.limit = limit;
    this.drawScale();
    this.drawLimit();
    this.drawChord();
  }

  /** Mark spots a drill found (or reveals); an empty list clears them. */
  setMarks(marks: DrillMark[]) {
    this.marks = marks;
    this.drawMarks();
  }

  private drawMarks() {
    this.markLayer.replaceChildren();
    for (const m of this.marks) {
      if (m.string < 0 || m.string >= this.labels.length || !this.inView(m.fret)) continue;
      const x = this.noteX(m.fret);
      const y = this.rowY(m.string);
      const g = this.onString(m.string, `fb-${m.kind}`);
      g.append(el('circle', { cx: x, cy: y, r: this.r(m.fret, 21) }));
      g.append(this.label(x, y, m.label, 19));
      this.markLayer.append(g);
    }
  }

  /** Whether a spot is left playable by the current limit. */
  private allowed(string: number, pc: number) {
    const l = this.limit;
    return !l || ((!l.strings || l.strings.includes(string)) && (!l.notes || l.notes.includes(pc)));
  }

  /** The frets the overlays cover: the scale's hand position, or the whole neck above the capo. */
  private span(): [number, number] {
    const [lo, hi] = this.scale?.window ?? [this.capo, this.frets];
    return [Math.max(lo, this.capo), Math.min(hi, this.frets)];
  }

  private inView(fret: number) {
    return fret <= this.frets && (this.from === 0 || fret > this.from);
  }

  private pcAt(string: number, fret: number) {
    return (((this.tuning[string] + fret) % 12) + 12) % 12;
  }

  private mirror(x: number) {
    return this.opts.lefty ? this.width - x : x;
  }

  private fretX(fret: number): number {
    // Equal-temperament spacing, normalised so `frets` fills the board.
    const at = (f: number) => 1 - Math.pow(2, -f / 12);
    const scale = (this.width - this.nutX - 2) / (at(this.frets) - at(this.from));
    return this.mirror(this.nutX + scale * (at(fret) - at(this.from)));
  }

  private noteX(fret: number): number {
    if (fret === 0) return this.mirror(this.nutX - 17 * this.u);
    return (this.fretX(fret - 1) + this.fretX(fret)) / 2;
  }

  private rowY(s: number) {
    return this.top + s * this.rowGap;
  }

  /**
   * @param labels string names from highest to lowest pitch
   * @param tuning open-string MIDI notes in the same order (needed for scales and interval labels)
   */
  setup(labels: string[], capo: number, tuning: number[] = []) {
    this.labels = labels;
    this.tuning = tuning.length === labels.length ? tuning : [];
    this.capo = capo;
    this.lastKey = '';
    const n = labels.length;
    const { px, row } = this.size();
    const u = (this.u = this.width / px);
    this.rowGap = row * u;
    this.nutX = (this.from ? 34 : 54) * u;
    const edge = this.rowGap * 0.5;
    this.top = edge + 1;
    const boardTop = this.top - edge;
    const boardBottom = this.rowY(n - 1) + edge;
    this.svg.setAttribute('viewBox', `0 0 ${this.width} ${boardBottom + 22 * u}`);
    this.svg.style.width = `${px}px`;
    this.svg.replaceChildren();

    const midY = (boardTop + boardBottom) / 2;
    const x0 = Math.min(this.fretX(this.from), this.fretX(this.frets));
    const x1 = Math.max(this.fretX(this.from), this.fretX(this.frets));

    this.svg.append(el('rect', { x: x0, y: boardTop, width: x1 - x0, height: boardBottom - boardTop, class: 'fb-wood' }));

    const inlay = (f: number, y: number) => this.inView(f) && this.svg.append(el('circle', { cx: this.noteX(f), cy: y, r: this.r(f, 5.5), class: 'fb-inlay' }));
    for (const f of INLAYS) inlay(f, midY);
    for (const f of DOUBLE_INLAYS) for (const side of [-1, 1]) inlay(f, midY + side * this.rowGap * (n > 4 ? 1 : 0.5));

    for (let f = this.from + 1; f <= this.frets; f++) {
      const x = this.fretX(f);
      this.svg.append(el('line', { x1: x, y1: boardTop, x2: x, y2: boardBottom, class: 'fb-fret', 'stroke-width': 1.5 * u }));
      // Close up, every fret is numbered.
      if (this.frets < FRETS || INLAYS.includes(f) || DOUBLE_INLAYS.includes(f)) {
        const num = el('text', { x: this.noteX(f), y: boardBottom + 16 * u, 'text-anchor': 'middle', class: 'fb-fretnum', 'font-size': 13 * u });
        num.textContent = String(f);
        this.svg.append(num);
      }
    }
    if (!this.from) this.svg.append(el('rect', { x: this.fretX(0) - 3 * u, y: boardTop, width: 6 * u, height: boardBottom - boardTop, class: 'fb-nut' }));

    if (capo > this.from) {
      const cx = (this.fretX(capo) + this.fretX(capo - 1)) / 2 ;
      this.svg.append(el('rect', { x: cx - 6 * u, y: boardTop, width: 12 * u, height: boardBottom - boardTop, rx: 4 * u, class: 'fb-capo' }));
    }

    for (let s = 0; s < n; s++) {
      const y = this.rowY(s);
      const thickness = (1.4 + (s / Math.max(1, n - 1)) * 1.6) * u;
      const line = this.onString(s, 'fb-string');
      line.append(el('line', { x1: x0, y1: y, x2: x1, y2: y, 'stroke-width': thickness }));
      this.svg.append(line);
      const labelX = this.mirror(12 * u);
      const g = this.onString(s, 'fb-string-label');
      g.append(el('rect', { x: labelX - 12 * u, y: y - this.rowGap / 2, width: 24 * u, height: this.rowGap, rx: 4 * u }));
      const t = el('text', { x: labelX, y: y + 5 * u, 'text-anchor': 'middle', 'font-size': 14 * u });
      t.textContent = labels[s];
      g.append(t);
      const title = el('title', {});
      title.textContent = `Play open ${labels[s]} string (tuning reference)`;
      g.append(title);
      g.addEventListener('click', () => this.play(s, capo));
      this.svg.append(g);
    }

    this.scaleLayer = el('g', { class: 'fb-scale' });
    this.limitLayer = el('g', { class: 'fb-limits' });
    this.chordLayer = el('g', { class: 'fb-chord' });
    this.markLayer = el('g', { class: 'fb-marks' });
    this.svg.append(this.scaleLayer, this.limitLayer, this.chordLayer, this.markLayer);
    this.drawScale();
    this.drawLimit();
    this.drawChord();
    this.drawMarks();

    this.notesLayer = el('g', {});
    this.svg.append(this.notesLayer);

    // Click any spot to hear it. Drawn over the notes (invisible) so it always gets the click.
    this.hitLayer = el('g', { class: 'fb-hits' });
    for (let s = 0; s < n; s++) {
      const y = this.rowY(s);
      for (let f = this.from ? this.from + 1 : 0; f <= this.frets; f++) {
        const [a, b] = f === 0 ? [this.mirror(this.nutX - 30 * u), this.mirror(this.nutX - 3 * u)] : [this.fretX(f - 1), this.fretX(f)];
        const g = this.onString(s, 'fb-cell');
        g.append(el('rect', { x: Math.min(a, b), y: y - this.rowGap / 2, width: Math.abs(b - a), height: this.rowGap }));
        g.append(el('circle', { cx: this.noteX(f), cy: y, r: this.r(f, 13) }));
        g.addEventListener('click', () => this.play(s, Math.max(f, capo)));
        this.hitLayer.append(g);
      }
    }
    this.svg.append(this.hitLayer);
  }

  private play(string: number, fret: number) {
    const name = this.onNoteClick?.(string, fret);
    if (!name) return;
    const x = this.noteX(fret);
    const y = this.rowY(string);
    const g = this.onString(string, 'fb-tap');
    g.append(el('circle', { cx: x, cy: y, r: this.r(fret, 15) }));
    g.append(this.label(x, y, this.text(string, fret, name), 13));
    g.addEventListener('animationend', () => g.remove());
    this.svg.insertBefore(g, this.hitLayer);
  }

  /** Text for a spot (fret counted from the nut) in the current label mode. */
  private text(string: number, fret: number, name: string) {
    if (this.opts.labels === 'frets') return String(fret - this.capo);
    if (this.opts.labels === 'intervals' && this.scale && this.tuning.length) {
      const pc = (((this.tuning[string] + fret) % 12) + 12) % 12;
      return this.scale.degrees.get(pc) ?? name;
    }
    return name;
  }

  private drawScale() {
    this.scaleLayer.replaceChildren();
    const scale = this.scale;
    const n = this.labels.length;
    if (!scale || !this.tuning.length) return;
    const [lo, hi] = scale.window ?? [this.capo, this.frets];
    if (scale.window) {
      // Shade the hand position.
      const a = lo === 0 ? this.mirror(this.nutX - 30 * this.u) : this.fretX(lo - 1);
      const b = this.fretX(Math.min(hi, this.frets));
      this.scaleLayer.append(
        el('rect', { x: Math.min(a, b), y: this.top - this.rowGap / 2, width: Math.abs(b - a), height: this.rowGap * n, class: 'fb-window' }),
      );
    }
    // With no song there's nothing else on the neck to make room for.
    const big = !!this.host.closest('.no-score');
    for (let s = 0; s < n; s++) {
      for (let f = Math.max(lo, this.capo); f <= Math.min(hi, this.frets); f++) {
        const pc = (((this.tuning[s] + f) % 12) + 12) % 12;
        const degree = scale.degrees.get(pc);
        if (!degree || (scale.spots && !scale.spots.has(`${s}:${f}`))) continue;
        const x = this.noteX(f);
        const y = this.rowY(s);
        const root = pc === scale.root;
        const g = this.onString(s, `fb-sc${root ? ' fb-root' : ''}${this.allowed(s, pc) ? '' : ' fb-out'}`);
        g.append(el('circle', { cx: x, cy: y, r: this.r(f, big ? 14 : 9.5) }));
        const label = this.opts.labels === 'frets' ? String(f - this.capo) : this.opts.labels === 'intervals' ? degree : scale.name(pc);
        g.append(this.label(x, y, label, big ? 14 : 10.5));
        this.scaleLayer.append(g);
      }
    }
  }

  private drawChord() {
    this.chordLayer.replaceChildren();
    // The scale steps back while a chord is lit, so the chord tones stand out.
    this.scaleLayer.classList.toggle('fb-dim', !!this.chord);
    if (!this.tuning.length || (!this.chord && !this.nextChord)) return;
    const n = this.labels.length;
    const [lo, hi] = this.span();
    const next = this.nextChord;
    const cur = this.chord;
    for (let s = 0; s < n; s++) {
      for (let f = lo; f <= hi; f++) {
        const pc = this.pcAt(s, f);
        const x = this.noteX(f);
        const y = this.rowY(s);
        const out = this.allowed(s, pc) ? '' : ' fb-out';
        // Next chord first: its rings sit around the current chord's dots where they share a note.
        if (next?.tones.has(pc)) {
          const g = this.onString(s, `fb-ctn${out}`);
          g.append(el('circle', { cx: x, cy: y, r: this.r(f, 13) }));
          this.chordLayer.append(g);
        }
        const role = cur?.tones.get(pc);
        if (!role) continue;
        const g = this.onString(s, `fb-ct${pc === cur!.root ? ' fb-ct-root' : role === '3' || role === '♭3' ? ' fb-ct-third' : ''}${out}`);
        g.append(el('circle', { cx: x, cy: y, r: this.r(f, 10.5) }));
        g.append(this.label(x, y, role, 11));
        this.chordLayer.append(g);
      }
    }
  }

  private drawLimit() {
    this.limitLayer.replaceChildren();
    const l = this.limit;
    if (!l || !this.tuning.length) return;
    const n = this.labels.length;
    const x0 = Math.min(this.fretX(0), this.fretX(this.frets));
    const x1 = Math.max(this.fretX(0), this.fretX(this.frets));
    // Shade the strings you're leaving alone.
    if (l.strings) {
      for (let s = 0; s < n; s++) {
        if (l.strings.includes(s)) continue;
        this.limitLayer.append(el('rect', { x: x0, y: this.rowY(s) - this.rowGap / 2, width: x1 - x0, height: this.rowGap, class: 'fb-shade' }));
      }
    }
    // Mark every place the chosen notes (or the reminder notes) fall.
    const [lo, hi] = this.span();
    for (let s = 0; s < n; s++) {
      if (l.strings && !l.strings.includes(s)) continue;
      for (let f = lo; f <= hi; f++) {
        const pc = this.pcAt(s, f);
        const pick = !!l.notes?.includes(pc);
        const mark = !!l.mark?.includes(pc);
        if (!pick && !mark) continue;
        const x = this.noteX(f);
        const y = this.rowY(s);
        const g = this.onString(s, mark ? 'fb-mark' : 'fb-pick');
        g.append(el('circle', { cx: x, cy: y, r: this.r(f, mark ? 13.5 : 11) }));
        g.append(this.label(x, y, l.name(pc), 11));
        this.limitLayer.append(g);
      }
    }
  }

  /** A dot's text, `px` tall on screen (a little smaller for two letters or digits). */
  private label(x: number, y: number, s: string, px: number) {
    const size = Math.min(px * this.u, this.rowGap * 0.6) * (s.length > 1 ? 0.86 : 1);
    const t = el('text', { x, y: y + size * 0.35, 'text-anchor': 'middle', 'font-size': size.toFixed(2) });
    t.textContent = s;
    return t;
  }

  show(current: FretNote[], upcoming: FretNote[] = []) {
    const key = JSON.stringify([current, upcoming]);
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.shown = [current, upcoming];
    this.notesLayer.replaceChildren();
    const n = this.labels.length;
    const place = (note: FretNote) => {
      if (note.string < 0 || note.string >= n) return null;
      const fret = note.fret + this.capo;
      if (!this.inView(fret)) return null;
      return { x: this.noteX(fret), y: this.rowY(note.string), fret };
    };
    const text = (note: FretNote, fret: number) => this.text(note.string, fret, note.label);

    // Upcoming notes first, so sounding notes draw on top when they share a spot.
    for (const note of upcoming) {
      const p = place(note);
      if (!p || note.kind === 'dead') continue;
      const g = this.onString(note.string, 'fb-next');
      g.append(el('circle', { cx: p.x, cy: p.y, r: this.r(p.fret, 13) }));
      g.append(this.label(p.x, p.y, text(note, p.fret), 12));
      this.notesLayer.append(g);
    }

    for (const note of current) {
      const p = place(note);
      if (!p) continue;
      const g = this.onString(note.string, `fb-note fb-${note.kind}${note.held ? ' fb-held' : ''}`);
      const r = this.r(p.fret, 16);
      if (note.kind === 'harmonic') {
        const d = r * 0.86;
        g.append(el('rect', { x: p.x - d, y: p.y - d, width: d * 2, height: d * 2, rx: 2 * this.u, transform: `rotate(45 ${p.x} ${p.y})`, class: 'fb-dot' }));
      } else {
        g.append(el('circle', { cx: p.x, cy: p.y, r, class: 'fb-dot' }));
      }
      g.append(this.label(p.x, p.y, note.kind === 'dead' ? '×' : text(note, p.fret), 15));
      this.notesLayer.append(g);
    }
    this.reveal(current.map((note) => note.fret + this.capo).filter((f) => f <= this.frets));
  }
}
