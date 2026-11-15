// Rhythm patterns as data. Each one is a grid row for one 4/4 bar (see `gridBeats` in ./song):
// 8 cells are eighths, 16 are sixteenths, 12 are eighth-note triplets. "." holds, "-" is silence.
//
// Strums: D = strum down, U = strum up (top four strings), X = muted strum,
//         1–6 = one string of the chord, counting up from its lowest played string.
// Bass:   R = root, 3 = the chord's 3rd, 5 = its 5th, 6 = major 6th, 7 = its 7th (♭7 unless maj7),
//         b = ♭7, 8 = octave, A = a half step below the next chord's root (an approach note).
// Drums:  one row per drum, x = hit.
//
// To add a backing style, add an entry to BACKINGS: nothing else needs to change.

export interface Strum {
  id: string;
  label: string;
  row: string;
}

export const STRUMS: Strum[] = [
  { id: 'whole', label: 'Whole notes', row: 'D.......' },
  { id: 'half', label: 'Half notes', row: 'D...D...' },
  { id: 'quarters', label: 'Quarter notes', row: 'D.D.D.D.' },
  { id: 'eighths', label: 'Eighths, down-up', row: 'DUDUDUDU' },
  { id: 'folk', label: 'D–DU–UDU', row: 'D.DU.UDU' },
  { id: 'shuffle', label: 'Shuffle', row: 'D.U D.U D.U D.U' },
  { id: 'funk', label: 'Sixteenths, muted', row: 'D-XU X-DU -UD- X-DU' },
  { id: 'arpeggio', label: 'Arpeggio', row: '12343234' },
];

export type Drum = 'kick' | 'snare' | 'stick' | 'hat' | 'openHat' | 'ride' | 'crash';

/** General MIDI percussion notes (alphaTab's default drum articulations use the same numbers). */
export const DRUM_NOTES: Record<Drum, number> = { kick: 36, snare: 38, stick: 37, hat: 42, openHat: 46, ride: 51, crash: 49 };

export interface Backing {
  id: string;
  label: string;
  /** The strum this style suggests for the rhythm guitar. */
  strum: string;
  /** A tempo that suits it. */
  tempo: number;
  /** General MIDI programs (0-based): rhythm guitar and bass. */
  guitar: number;
  bass: number;
  /** Bass row for one bar of a chord. */
  bassRow: string;
  /** Bass row for the last bar of a chord (defaults to bassRow): room for an approach note. */
  bassTurn?: string;
  drums: Partial<Record<Drum, string>>;
}

export const BACKINGS: Backing[] = [
  {
    id: 'rock',
    label: 'Rock',
    strum: 'eighths',
    tempo: 110,
    guitar: 29,
    bass: 33,
    bassRow: 'RRRRRRRR',
    bassTurn: 'RRRRRR5A',
    drums: { hat: 'xxxxxxxx', kick: 'x...xx..', snare: '..x...x.' },
  },
  {
    id: 'blues',
    label: 'Blues shuffle',
    strum: 'shuffle',
    tempo: 90,
    guitar: 27,
    bass: 33,
    bassRow: 'R.3 5.6 b.6 5.3',
    drums: { ride: 'x.x x.x x.x x.x', kick: 'x.. ... x.. ...', snare: '... x.. ... x..' },
  },
  {
    id: 'funk',
    label: 'Funk',
    strum: 'funk',
    tempo: 98,
    guitar: 27,
    bass: 33,
    bassRow: 'R--R --8- R-5- -78-',
    drums: { hat: 'x.x. x.x. x.x. x.x.', kick: 'x..x ..x. ..x. ....', snare: '.... x... .... x..x' },
  },
  {
    id: 'ballad',
    label: 'Ballad',
    strum: 'arpeggio',
    tempo: 72,
    guitar: 25,
    bass: 33,
    bassRow: 'R...5...',
    bassTurn: 'R...5.A.',
    drums: { hat: 'x.x.x.x.', kick: 'x....x..', stick: '..x...x.' },
  },
];

export const strumById = (id: string) => STRUMS.find((s) => s.id === id) ?? STRUMS[0];
export const backingById = (id: string) => BACKINGS.find((b) => b.id === id) ?? null;
