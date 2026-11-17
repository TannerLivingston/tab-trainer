// A lead part over a backing band: the shared part of the licks exercise (#13) and call and
// response (#12). The band (rhythm guitar, bass, drums) comes from the chord progression exercise,
// so styles, voicings and chord names are the same everywhere; the lead part's bars replace its
// empty "Lead (you)" track and keep the chord names above them.
import type { KeyRef } from '../numerals';
import { SCALES, type ScaleType } from '../scales';
import { progressionExercise } from './progression';
import { barTicks, type BeatSpec, type PartSpec } from './song';
import { BACKINGS } from './styles';
import type { FieldOption } from './types';

export type BackingChords = 'vamp' | 'two' | 'blues';

export const BACKING_CHORDS: { id: BackingChords; label: string }[] = [
  { id: 'vamp', label: 'One chord' },
  { id: 'two', label: 'Two chords' },
  { id: 'blues', label: '12-bar blues' },
];

export const STYLE_OPTIONS: FieldOption[] = BACKINGS.map((b) => ({ value: b.id, label: b.label }));

/**
 * The chords under a scale, one numeral per bar. Minor scales sit on the minor chord (i, i–iv),
 * Mixolydian and the blues scale on a dominant 7th (I7, I–♭VII), major ones on the major chord.
 * A 12-bar blues is in the major key of the root, whatever the scale: minor pentatonic and blues
 * licks over dominant chords are the sound of the blues.
 */
export function backingNumerals(scale: ScaleType, chords: BackingChords): { key: (root: number) => KeyRef; bars: string[] } {
  if (chords === 'blues') return { key: (tonic) => ({ tonic, mode: 'major' }), bars: 'I7 I7 I7 I7 IV7 IV7 I7 I7 V7 IV7 I7 V7'.split(' ') };
  const family = SCALES[scale].family;
  const dominant = scale === 'mixolydian' || scale === 'blues';
  const mode = family === 'minor' && !dominant ? 'minor' : 'major';
  const one = dominant ? 'I7' : mode === 'minor' ? 'i' : 'I';
  const other = scale === 'mixolydian' ? '♭VII' : dominant ? 'IV7' : mode === 'minor' ? 'iv' : 'IV';
  return { key: (tonic) => ({ tonic, mode }), bars: chords === 'vamp' ? [one, one] : [one, one, other, other] };
}

/** Bars a lead part of `bars` bars takes with this backing: whole times round the progression. */
export function backingLength(bars: number, scale: ScaleType, chords: BackingChords) {
  const p = backingNumerals(scale, chords).bars.length;
  return Math.max(1, Math.ceil(bars / p)) * p;
}

/**
 * The parts of a song with a lead part over a band. The lead is padded with rests to whole times
 * round the progression; the chord names go above its first beat of each change.
 */
export function withBacking(lead: BeatSpec[][], o: { root: number; scale: ScaleType; chords: BackingChords; style: string; tempo: number; leadName: string }): { parts: PartSpec[]; key: KeyRef } {
  const { key, bars } = backingNumerals(o.scale, o.chords);
  const total = backingLength(lead.length, o.scale, o.chords);
  const progression = Array.from({ length: total }, (_, i) => bars[i % bars.length]).join(' ');
  const k = key(o.root);
  const style = BACKINGS.find((b) => b.id === o.style) ?? BACKINGS[0];
  const song = progressionExercise.build({ key: k.tonic, mode: k.mode, progression, barsPerChord: 1, voicing: 'open', colour: 'plain', shapes: '', strum: style.strum, backing: style.id, tempo: o.tempo });
  const [, ...band] = song.parts;
  const names = band[0].bars.map((bar) => bar[0].chord);
  // A chord name only where the chord changes (a vamp is one chord, not one per bar).
  for (const part of band) part.bars.forEach((bar, i) => i && names[i] === names[i - 1] && (bar[0].chord = undefined));
  const ticks = barTicks(song.timeSignature);
  const padded = Array.from({ length: total }, (_, i): BeatSpec[] => (lead[i] ? lead[i].map((b) => ({ ...b })) : [{ notes: [], ticks }]));
  padded.forEach((bar, i) => (bar[0].chord = i && names[i] === names[i - 1] ? undefined : names[i]));
  return { parts: [{ ...song.parts[0], name: o.leadName, bars: padded }, ...band], key: k };
}
