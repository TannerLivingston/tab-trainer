// Fretboard scale overlay controls: pick a root (or let the key be detected from what's playing),
// a scale and optionally one shape (a pentatonic box, a CAGED shape or a 3-notes-per-string
// position), and draw it behind the live notes. With no song open it works on its own, on a
// standard-tuned neck (roadmap #5).
import type * as alphaTab from '@coderline/alphatab';
import type { Fretboard } from './fretboard';
import {
  detectKey,
  keyName,
  pitchHistogram,
  rootFor,
  type ScaleChoice,
  SCALES,
  type ScaleShape,
  scaleDegrees,
  scaleName,
  scaleShapes,
  shapeSystems,
  type ShapeSystem,
  spell,
  SYSTEM_NAMES,
  type Key,
  type ScaleType,
} from './scales';

type Score = alphaTab.model.Score;
type Track = alphaTab.model.Track;

export interface ScaleSetting {
  /** 'auto' follows the detected key of the passage you're in. */
  root: number | 'auto' | null;
  type: ScaleType;
  /** Index into the system's shapes, or -1 for the whole neck. */
  pos: number;
  /** Which shapes `pos` counts: pentatonic boxes, CAGED shapes or 3-notes-per-string positions. */
  system?: ShapeSystem;
}

/** Standard tuning, for the fretboard on its own. */
export const STANDARD_TUNING = [64, 59, 55, 50, 45, 40];

/** What the overlay shows now, for drills that ask about it. */
export interface ShownScale {
  choice: ScaleChoice;
  /** The shape picked, or null for the whole neck. */
  shape: ScaleShape | null;
}

/** Keep a shape choice valid for a scale: a box becomes the same-numbered CAGED shape and back. */
export function fitSetting(s: ScaleSetting): ScaleSetting {
  if (s.pos < 0 || !s.system) return { ...s, pos: -1 };
  const systems = shapeSystems(s.type);
  const system = systems.includes(s.system) ? s.system : systems[0];
  const count = system === '3nps' ? SCALES[s.type].intervals.length : 5;
  return { ...s, system, pos: Math.min(s.pos, count - 1) };
}

export interface Scope {
  start: number;
  end: number;
  /** Shown as "key of <label>". */
  label: string;
}

/** Below this, a section's own key is too vague: fall back to the whole song's. */
const MIN_CONFIDENCE = 0.55;
/** A passage needs at least this many different notes to say anything about its key. */
const MIN_PITCH_CLASSES = 5;

export class ScaleControls {
  setting: ScaleSetting = { root: null, type: 'minorPent', pos: -1 };
  private keys = new Map<string, Key | null>();
  private lastScope = '';
  private rootSel: HTMLSelectElement;
  private typeSel: HTMLSelectElement;
  private posSel: HTMLSelectElement;
  private stepBtns: HTMLButtonElement[];
  private info: HTMLElement;
  private shapes: ScaleShape[] = [];
  private shown: ShownScale | null = null;

  constructor(
    private fretboard: Fretboard,
    private deps: {
      score: () => Score | null;
      track: () => Track | null;
      /** The passage the key is detected from (loop, else current section), or null for the whole song. */
      scope: () => Scope | null;
      /** The key the song says it's in (a practice exercise knows its key), or null to detect it. */
      declaredKey: () => Pick<Key, 'tonic' | 'mode'> | null;
      changed: () => void;
    },
  ) {
    const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
    this.rootSel = $('scaleRoot');
    this.typeSel = $('scaleType');
    this.posSel = $('scalePos');
    this.info = $('scaleInfo');
    this.stepBtns = [$('scalePrev'), $('scaleNext')];
    this.stepBtns[0].onclick = () => this.step(-1);
    this.stepBtns[1].onclick = () => this.step(1);
    for (const [v, s] of Object.entries(SCALES)) this.typeSel.append(new Option(s.name, v));
    this.rootSel.onchange = () => {
      const v = this.rootSel.value;
      const wasOff = this.setting.root === null;
      this.setting.root = v === '' ? null : v === 'auto' ? 'auto' : Number(v);
      // Turning it on with the key detected: start from that key's own scale.
      if (wasOff && this.setting.root === 'auto') {
        const key = this.currentKey();
        if (key) this.setting.type = key.mode === 'minor' ? 'minorPent' : 'majorPent';
      }
      this.setting.pos = -1;
      this.apply(true);
    };
    this.typeSel.onchange = () => {
      // Keep the shape you were in where the new scale has one like it.
      this.setting = fitSetting({ ...this.setting, type: this.typeSel.value as ScaleType });
      this.apply(true);
    };
    this.posSel.onchange = () => {
      const [system, i] = this.posSel.value.split(':');
      this.setting.system = i === undefined ? this.setting.system : (system as ShapeSystem);
      this.setting.pos = i === undefined ? -1 : Number(i);
      this.apply(true);
    };
  }

  /** Step to the previous or next shape, round from the whole neck to the first and last. */
  step(dir: 1 | -1) {
    const s = this.setting;
    if (s.root === null || !this.shapes.length) return;
    const n = this.shapes.length;
    if (!s.system || !shapeSystems(s.type).includes(s.system)) s.system = shapeSystems(s.type)[0];
    s.pos = s.pos < 0 ? (dir > 0 ? 0 : n - 1) : s.pos + dir;
    if (s.pos >= n || s.pos < 0) s.pos = -1;
    this.apply(true);
  }

  /** The scale and shape on the neck now, or null when the scale is off. */
  current(): ShownScale | null {
    return this.shown;
  }

  /** A new song: forget cached keys and take its saved setting. */
  load(saved: ScaleSetting | undefined) {
    this.keys.clear();
    this.lastScope = '';
    this.setting = saved ? fitSetting({ ...saved }) : { root: null, type: this.setting.type, pos: -1, system: this.setting.system };
    this.apply(false);
  }

  /** Show this scale and shape (as if picked in the menus). */
  choose(setting: ScaleSetting) {
    this.setting = fitSetting({ ...setting });
    this.apply(true);
  }

  /** Redraw for the current track / passage (cheap when nothing changed). */
  refresh() {
    this.apply(false);
  }

  /** Call when the playhead or loop moves: redraws only if the passage the key comes from changed. */
  scopeMoved() {
    if (this.setting.root !== 'auto') return;
    const s = this.deps.scope();
    const id = s ? `${s.start}-${s.end}` : 'all';
    if (id !== this.lastScope) this.apply(false);
  }

  /** @param any skip the minimum-material check (for the whole song, which is all there is) */
  private keyFor(start: number, end: number, any = false): Key | null {
    const score = this.deps.score();
    if (!score) return null;
    const declared = this.deps.declaredKey();
    if (declared) return { ...declared, confidence: 1 };
    const id = `${start}-${end}${any ? '*' : ''}`;
    if (!this.keys.has(id)) {
      const hist = pitchHistogram(score, start, end);
      // A pickup bar or a riff on three notes fits several keys equally well: not enough to go on.
      const distinct = hist.filter((v) => v > 0).length;
      this.keys.set(id, any || distinct >= MIN_PITCH_CLASSES ? detectKey(hist) : null);
    }
    return this.keys.get(id)!;
  }

  /**
   * The key the chord sheet's numerals count from: the root and scale picked here, or else
   * (scale off or Auto) the song's own key: declared by an exercise, or detected from the whole song.
   */
  sheetKey(): (Pick<Key, 'tonic' | 'mode'> & { picked: boolean }) | null {
    const s = this.setting;
    if (typeof s.root === 'number') return { tonic: s.root, mode: SCALES[s.type].family, picked: true };
    const score = this.deps.score();
    const k = score ? this.keyFor(0, score.masterBars.length - 1, true) : null;
    return k ? { tonic: k.tonic, mode: k.mode, picked: false } : null;
  }

  /** The detected key for where you are, with where it came from. */
  private currentKey(): (Key & { from: string }) | null {
    const score = this.deps.score();
    if (!score) return null;
    const scope = this.deps.scope();
    this.lastScope = scope ? `${scope.start}-${scope.end}` : 'all';
    if (scope) {
      const k = this.keyFor(scope.start, scope.end);
      if (k && k.confidence >= MIN_CONFIDENCE) return { ...k, from: scope.label };
    }
    const k = this.keyFor(0, score.masterBars.length - 1, true);
    return k ? { ...k, from: 'the song' } : null;
  }

  /** The neck to draw on: the song's track, or standard tuning with no song open; null if the track isn't fretted. */
  private neck(): { tuning: number[]; capo: number } | null {
    if (!this.deps.score()) return { tuning: STANDARD_TUNING, capo: 0 };
    const staff = this.deps.track()?.staves[0];
    return staff && staff.isStringed && !staff.isPercussion && staff.tuning.length > 0 ? { tuning: staff.tuning, capo: staff.capo } : null;
  }

  private apply(userChange: boolean) {
    const neck = this.neck();
    const song = !!this.deps.score();
    const key = song ? this.currentKey() : null;
    const s = this.setting;
    // Auto needs a song to listen to.
    if (!song && s.root === 'auto') s.root = null;

    // Root choices: off, follow the detected key, or any fixed root (spelled for the scale's family).
    const family = SCALES[s.type].family;
    this.rootSel.replaceChildren(new Option('Scale: off', ''));
    if (song) this.rootSel.append(new Option(key ? `Auto · ${keyName(key)}` : 'Auto (detect key)', 'auto'));
    for (let pc = 0; pc < 12; pc++) this.rootSel.append(new Option(spell(pc, pc, family), String(pc)));
    this.rootSel.value = s.root === null ? '' : String(s.root);
    this.rootSel.disabled = !neck;
    this.typeSel.value = s.type;

    const root = s.root === 'auto' ? (key ? rootFor(key, s.type) : null) : s.root;
    const on = !!neck && root !== null && s.root !== null;
    this.typeSel.hidden = this.posSel.hidden = !on;
    for (const b of this.stepBtns) b.hidden = !on;
    this.info.hidden = !on;
    if (!on || root === null || !neck) {
      this.shapes = [];
      this.shown = null;
      this.fretboard.setScale(null);
      if (userChange) this.deps.changed();
      return;
    }

    const choice = { root, type: s.type };
    // Every shape system this scale has, grouped in the menu; the steps go through the one in use.
    const systems = shapeSystems(s.type);
    const all = new Map(systems.map((sys) => [sys, scaleShapes(choice, neck.tuning, sys, neck.capo)]));
    Object.assign(s, fitSetting(s));
    this.shapes = all.get(s.system ?? systems[0]) ?? [];
    this.posSel.replaceChildren(new Option('Whole neck', '-1'));
    for (const [sys, shapes] of all) {
      const group = document.createElement('optgroup');
      group.label = SYSTEM_NAMES[sys];
      shapes.forEach((p, i) => group.append(new Option(`${p.name} · fret ${p.window[0]}`, `${sys}:${i}`)));
      this.posSel.append(group);
    }
    const shape = s.pos >= 0 ? (this.shapes[s.pos] ?? null) : null;
    this.posSel.value = shape ? `${shape.system}:${shape.index}` : '-1';
    this.shown = { choice, shape };

    this.fretboard.setScale({
      degrees: scaleDegrees(choice),
      root,
      name: (pc) => spell(pc, root, family),
      window: shape?.window ?? null,
      spots: shape ? new Set(shape.notes.map((n) => `${n.string}:${n.fret}`)) : null,
    });
    this.info.textContent = s.root === 'auto' && key ? `${scaleName(choice)} · key of ${key.from}` : scaleName(choice);
    this.info.title = s.root === 'auto' && key ? `Detected ${keyName(key)} from the notes of ${key.from} (fit ${Math.round(key.confidence * 100)}%)` : '';
    if (userChange) this.deps.changed();
  }
}
