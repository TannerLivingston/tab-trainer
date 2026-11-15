// Live fretboard: draws the strings/frets for a tuning, lights up the notes sounding now and
// previews the next ones.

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
  private readonly frets = 24;
  private readonly width = 1200;
  private readonly nutX = 66;
  private readonly top = 14;
  private readonly rowGap = 17;
  private opts: FretboardOptions = { labels: 'notes', lefty: false };
  private lastKey = '';

  /**
   * Called when a string name (fret 0) or a spot on the board is clicked, with the string index
   * (0 = highest) and the fret counted from the nut, ignoring any capo. May return the note's name,
   * which briefly marks the spot.
   */
  onNoteClick: ((string: number, fret: number) => string | void) | null = null;
  private hitLayer: SVGGElement;

  constructor(host: HTMLElement) {
    this.svg = el('svg', { class: 'fb-svg' });
    this.notesLayer = el('g', {});
    this.scaleLayer = el('g', {});
    this.chordLayer = el('g', {});
    this.limitLayer = el('g', {});
    this.markLayer = el('g', {});
    this.hitLayer = el('g', {});
    host.appendChild(this.svg);
    this.setup(['E', 'B', 'G', 'D', 'A', 'E'], 0);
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
      if (m.string < 0 || m.string >= this.labels.length || m.fret > this.frets) continue;
      const x = this.noteX(m.fret);
      const y = this.rowY(m.string);
      const g = el('g', { class: `fb-${m.kind}` });
      g.append(el('circle', { cx: x, cy: y, r: 8 }));
      g.append(this.label(x, y, m.label));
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

  private pcAt(string: number, fret: number) {
    return (((this.tuning[string] + fret) % 12) + 12) % 12;
  }

  private mirror(x: number) {
    return this.opts.lefty ? this.width - x : x;
  }

  private fretX(fret: number): number {
    // Equal-temperament spacing, normalised so `frets` fills the board.
    const scale = (this.width - this.nutX - 12) / (1 - Math.pow(2, -this.frets / 12));
    return this.mirror(this.nutX + scale * (1 - Math.pow(2, -fret / 12)));
  }

  private noteX(fret: number): number {
    if (fret === 0) return this.mirror(this.nutX - 16);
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
    const height = this.top * 2 + this.rowGap * (n - 1) + 14;
    this.svg.setAttribute('viewBox', `0 0 ${this.width} ${height}`);
    this.svg.replaceChildren();

    const boardTop = this.top - 7;
    const boardBottom = this.rowY(n - 1) + 7;
    const midY = (boardTop + boardBottom) / 2;
    const x0 = Math.min(this.fretX(0), this.fretX(this.frets));
    const x1 = Math.max(this.fretX(0), this.fretX(this.frets));

    const defs = el('defs', {});
    const grad = el('linearGradient', { id: 'fb-wood', x1: 0, y1: 0, x2: 0, y2: 1 });
    grad.append(el('stop', { offset: 0, 'stop-color': '#2d2219' }), el('stop', { offset: 1, 'stop-color': '#1c1510' }));
    const glow = el('radialGradient', { id: 'fb-glow' });
    glow.append(el('stop', { offset: 0, 'stop-color': '#f2a33a', 'stop-opacity': 0.55 }), el('stop', { offset: 1, 'stop-color': '#f2a33a', 'stop-opacity': 0 }));
    defs.append(grad, glow);
    this.svg.append(defs);

    this.svg.append(el('rect', { x: x0, y: boardTop, width: x1 - x0, height: boardBottom - boardTop, rx: 3, fill: 'url(#fb-wood)' }));

    for (const f of INLAYS) this.svg.append(el('circle', { cx: this.noteX(f), cy: midY, r: 4.5, fill: '#4c3f33' }));
    for (const f of DOUBLE_INLAYS) {
      const off = this.rowGap * Math.min(2, (n - 1) / 2) * 0.6;
      this.svg.append(el('circle', { cx: this.noteX(f), cy: midY - off, r: 4.5, fill: '#4c3f33' }));
      this.svg.append(el('circle', { cx: this.noteX(f), cy: midY + off, r: 4.5, fill: '#4c3f33' }));
    }

    for (let f = 1; f <= this.frets; f++) {
      const x = this.fretX(f);
      this.svg.append(el('line', { x1: x, y1: boardTop, x2: x, y2: boardBottom, stroke: '#8c8577', 'stroke-width': 1.6 }));
      if (INLAYS.includes(f) || DOUBLE_INLAYS.includes(f)) {
        const num = el('text', { x: this.noteX(f), y: boardBottom + 12, 'text-anchor': 'middle', class: 'fb-fretnum' });
        num.textContent = String(f);
        this.svg.append(num);
      }
    }
    this.svg.append(el('rect', { x: this.fretX(0) - 2.5, y: boardTop, width: 5, height: boardBottom - boardTop, fill: '#ddd5c4', rx: 1 }));

    if (capo > 0) {
      const cx = (this.fretX(capo) + this.fretX(capo - 1)) / 2 + (this.opts.lefty ? -1 : 1) * 4;
      this.svg.append(el('rect', { x: cx - 5, y: boardTop - 4, width: 10, height: boardBottom - boardTop + 8, rx: 4, class: 'fb-capo' }));
    }

    for (let s = 0; s < n; s++) {
      const y = this.rowY(s);
      const thickness = 0.8 + (s / Math.max(1, n - 1)) * 1.8;
      this.svg.append(el('line', { x1: x0, y1: y, x2: x1, y2: y, stroke: '#c9c2b2', 'stroke-width': thickness, opacity: 0.85 }));
      const labelX = this.opts.lefty ? this.width - 14 : 14;
      const g = el('g', { class: 'fb-string-label' });
      g.append(el('rect', { x: labelX - 12, y: y - 7.5, width: 24, height: 15, rx: 4 }));
      const t = el('text', { x: labelX, y: y + 4, 'text-anchor': 'middle' });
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
      for (let f = 0; f <= this.frets; f++) {
        const [a, b] = f === 0 ? [this.mirror(this.nutX - 30), this.mirror(this.nutX - 3)] : [this.fretX(f - 1), this.fretX(f)];
        const g = el('g', { class: 'fb-cell' });
        g.append(el('rect', { x: Math.min(a, b), y: y - this.rowGap / 2, width: Math.abs(b - a), height: this.rowGap }));
        g.append(el('circle', { cx: this.noteX(f), cy: y, r: 7 }));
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
    const g = el('g', { class: 'fb-tap' });
    g.append(el('circle', { cx: x, cy: y, r: 8.5 }));
    g.append(this.label(x, y, this.text(string, fret, name)));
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
      const a = lo === 0 ? this.mirror(this.nutX - 30) : this.fretX(lo - 1);
      const b = this.fretX(Math.min(hi, this.frets));
      this.scaleLayer.append(
        el('rect', { x: Math.min(a, b), y: this.top - 9, width: Math.abs(b - a), height: this.rowY(n - 1) - this.top + 18, rx: 4, class: 'fb-window' }),
      );
    }
    for (let s = 0; s < n; s++) {
      for (let f = Math.max(lo, this.capo); f <= Math.min(hi, this.frets); f++) {
        const pc = (((this.tuning[s] + f) % 12) + 12) % 12;
        const degree = scale.degrees.get(pc);
        if (!degree || (scale.spots && !scale.spots.has(`${s}:${f}`))) continue;
        const x = this.noteX(f);
        const y = this.rowY(s);
        const root = pc === scale.root;
        const g = el('g', { class: `fb-sc${root ? ' fb-root' : ''}${this.allowed(s, pc) ? '' : ' fb-out'}` });
        g.append(el('circle', { cx: x, cy: y, r: 7 }));
        const label = this.opts.labels === 'frets' ? String(f - this.capo) : this.opts.labels === 'intervals' ? degree : scale.name(pc);
        g.append(this.label(x, y, label));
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
          const g = el('g', { class: `fb-ctn${out}` });
          g.append(el('circle', { cx: x, cy: y, r: 9.5 }));
          this.chordLayer.append(g);
        }
        const role = cur?.tones.get(pc);
        if (!role) continue;
        const g = el('g', { class: `fb-ct${pc === cur!.root ? ' fb-ct-root' : role === '3' || role === '♭3' ? ' fb-ct-third' : ''}${out}` });
        g.append(el('circle', { cx: x, cy: y, r: 7.5 }));
        g.append(this.label(x, y, role));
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
        const g = el('g', { class: mark ? 'fb-mark' : 'fb-pick' });
        g.append(el('circle', { cx: x, cy: y, r: mark ? 10.5 : 7.5 }));
        g.append(this.label(x, y, l.name(pc)));
        this.limitLayer.append(g);
      }
    }
  }

  private label(x: number, y: number, s: string) {
    const t = el('text', { x, y: y + 3.3, 'text-anchor': 'middle', class: s.length > 1 ? 'fb-small' : '' });
    t.textContent = s;
    return t;
  }

  show(current: FretNote[], upcoming: FretNote[] = []) {
    const key = JSON.stringify([current, upcoming]);
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.notesLayer.replaceChildren();
    const n = this.labels.length;
    const place = (note: FretNote) => {
      if (note.string < 0 || note.string >= n) return null;
      const fret = note.fret + this.capo;
      if (fret > this.frets) return null;
      return { x: this.noteX(fret), y: this.rowY(note.string), fret };
    };
    const text = (note: FretNote, fret: number) => this.text(note.string, fret, note.label);

    // Upcoming notes first, so sounding notes draw on top when they share a spot.
    for (const note of upcoming) {
      const p = place(note);
      if (!p || note.kind === 'dead') continue;
      const g = el('g', { class: 'fb-next' });
      g.append(el('circle', { cx: p.x, cy: p.y, r: 8.5 }));
      g.append(this.label(p.x, p.y, text(note, p.fret)));
      this.notesLayer.append(g);
    }

    for (const note of current) {
      const p = place(note);
      if (!p) continue;
      const g = el('g', { class: `fb-note fb-${note.kind}${note.held ? ' fb-held' : ''}` });
      if (!note.held && note.kind !== 'dead') g.append(el('circle', { cx: p.x, cy: p.y, r: 18, fill: 'url(#fb-glow)' }));
      if (note.kind === 'harmonic') {
        g.append(el('rect', { x: p.x - 7.5, y: p.y - 7.5, width: 15, height: 15, rx: 2, transform: `rotate(45 ${p.x} ${p.y})`, class: 'fb-dot' }));
      } else {
        g.append(el('circle', { cx: p.x, cy: p.y, r: note.kind === 'dead' ? 8 : 8.5, class: 'fb-dot' }));
      }
      g.append(this.label(p.x, p.y, note.kind === 'dead' ? '×' : text(note, p.fret)));
      this.notesLayer.append(g);
    }
  }
}
