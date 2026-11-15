// Fretboard scale overlay controls: pick a root (or let the key be detected from what's playing),
// a scale and optionally one hand position, and draw it behind the live notes.
import type * as alphaTab from '@coderline/alphatab';
import type { Fretboard } from './fretboard';
import { detectKey, keyName, pitchHistogram, rootFor, SCALES, scaleDegrees, scaleName, scalePositions, spell, type Key, type ScaleType } from './scales';

type Score = alphaTab.model.Score;
type Track = alphaTab.model.Track;

export interface ScaleSetting {
  /** 'auto' follows the detected key of the passage you're in. */
  root: number | 'auto' | null;
  type: ScaleType;
  /** Index into the hand positions, or -1 for the whole neck. */
  pos: number;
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
  private info: HTMLElement;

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
      this.setting.type = this.typeSel.value as ScaleType;
      this.setting.pos = -1;
      this.apply(true);
    };
    this.posSel.onchange = () => {
      this.setting.pos = Number(this.posSel.value);
      this.apply(true);
    };
  }

  /** A new song: forget cached keys and take its saved setting. */
  load(saved: ScaleSetting | undefined) {
    this.keys.clear();
    this.lastScope = '';
    this.setting = saved ? { ...saved } : { root: null, type: this.setting.type, pos: -1 };
    this.apply(false);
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

  private apply(userChange: boolean) {
    const track = this.deps.track();
    const staff = track?.staves[0];
    const fretted = !!staff && staff.isStringed && !staff.isPercussion && staff.tuning.length > 0;
    const key = this.deps.score() ? this.currentKey() : null;
    const s = this.setting;

    // Root choices: off, follow the detected key, or any fixed root (spelled for the scale's family).
    const family = SCALES[s.type].family;
    this.rootSel.replaceChildren(new Option('Scale: off', ''), new Option(key ? `Auto · ${keyName(key)}` : 'Auto (detect key)', 'auto'));
    for (let pc = 0; pc < 12; pc++) this.rootSel.append(new Option(spell(pc, pc, family), String(pc)));
    this.rootSel.value = s.root === null ? '' : String(s.root);
    this.rootSel.disabled = !fretted;
    this.typeSel.value = s.type;

    const root = s.root === 'auto' ? (key ? rootFor(key, s.type) : null) : s.root;
    const on = fretted && root !== null && s.root !== null;
    this.typeSel.hidden = this.posSel.hidden = !on;
    this.info.hidden = !on;
    if (!on || root === null || !staff) {
      this.fretboard.setScale(null);
      if (userChange) this.deps.changed();
      return;
    }

    const choice = { root, type: s.type };
    const positions = scalePositions(choice, staff.tuning, staff.capo);
    if (s.pos >= positions.length) s.pos = -1;
    this.posSel.replaceChildren(new Option('Whole neck', '-1'));
    positions.forEach((p, i) => this.posSel.append(new Option(`Position ${i + 1} · fret ${p.fret}`, String(i))));
    this.posSel.value = String(s.pos);

    this.fretboard.setScale({
      degrees: scaleDegrees(choice),
      root,
      name: (pc) => spell(pc, root, family),
      window: s.pos >= 0 ? positions[s.pos].window : null,
    });
    this.info.textContent = s.root === 'auto' && key ? `${scaleName(choice)} · key of ${key.from}` : scaleName(choice);
    this.info.title = s.root === 'auto' && key ? `Detected ${keyName(key)} from the notes of ${key.from} (fit ${Math.round(key.confidence * 100)}%)` : '';
    if (userChange) this.deps.changed();
  }
}
