// The voicing library as data: what each chord quality contains, movable shapes written as the
// chord degree on each string, and open-position shapes by name. `./voicings` places them on the
// neck for any root, checks them and picks one; `tests/voicings.test.ts` checks every one.
//
// A shape is six tokens, lowest string first: `x` (not played) or a degree of the chord. Degrees
// mean what the quality says: "3" is the minor 3rd in a minor chord and the 4th in a sus4 chord,
// "7" is ♭7, maj7 or °7, "9" may be ♭9 or ♯9. So one shape covers every quality it's listed for:
// the E-shape barre "R 5 R 3 5 R" is E, Em and Esus4.

export type Degree = 'R' | '3' | '5' | '6' | '7' | '9' | '11' | '13';

export interface Quality {
  /** Semitones above the root for each degree the chord has. */
  tones: Partial<Record<Degree, number>>;
  /** Degrees a voicing must have to be this chord (the 5th may always be left out, unless altered). */
  essential: Degree[];
}

const q = (tones: Partial<Record<Degree, number>>, essential: Degree[]): Quality => ({ tones: { R: 0, ...tones }, essential: ['R', ...essential] });

export const QUALITIES: Record<string, Quality> = {
  '': q({ 3: 4, 5: 7 }, ['3']),
  m: q({ 3: 3, 5: 7 }, ['3']),
  '5': q({ 5: 7 }, ['5']),
  sus2: q({ 3: 2, 5: 7 }, ['3']),
  sus4: q({ 3: 5, 5: 7 }, ['3']),
  aug: q({ 3: 4, 5: 8 }, ['3', '5']),
  dim: q({ 3: 3, 5: 6 }, ['3', '5']),
  // A 6 chord needs its 5th: without it, C6 is Am/C and Cm6 is Adim/C.
  '6': q({ 3: 4, 5: 7, 6: 9 }, ['3', '5', '6']),
  m6: q({ 3: 3, 5: 7, 6: 9 }, ['3', '5', '6']),
  '7': q({ 3: 4, 5: 7, 7: 10 }, ['3', '7']),
  maj7: q({ 3: 4, 5: 7, 7: 11 }, ['3', '7']),
  m7: q({ 3: 3, 5: 7, 7: 10 }, ['3', '7']),
  'm(maj7)': q({ 3: 3, 5: 7, 7: 11 }, ['3', '7']),
  'm7♭5': q({ 3: 3, 5: 6, 7: 10 }, ['3', '5', '7']),
  dim7: q({ 3: 3, 5: 6, 7: 9 }, ['3', '5', '7']),
  '7sus4': q({ 3: 5, 5: 7, 7: 10 }, ['3', '7']),
  add9: q({ 3: 4, 5: 7, 9: 2 }, ['3', '9']),
  'm(add9)': q({ 3: 3, 5: 7, 9: 2 }, ['3', '9']),
  '6/9': q({ 3: 4, 5: 7, 6: 9, 9: 2 }, ['3', '6', '9']),
  '9': q({ 3: 4, 5: 7, 7: 10, 9: 2 }, ['3', '7', '9']),
  m9: q({ 3: 3, 5: 7, 7: 10, 9: 2 }, ['3', '7', '9']),
  maj9: q({ 3: 4, 5: 7, 7: 11, 9: 2 }, ['3', '7', '9']),
  '7♭9': q({ 3: 4, 5: 7, 7: 10, 9: 1 }, ['3', '7', '9']),
  '7♯9': q({ 3: 4, 5: 7, 7: 10, 9: 3 }, ['3', '7', '9']),
  // The 11 chord leaves out its 3rd (it clashes with the 11th): R ♭7 9 11, like a 9sus4.
  '11': q({ 5: 7, 7: 10, 9: 2, 11: 5 }, ['7', '11']),
  m11: q({ 3: 3, 5: 7, 7: 10, 9: 2, 11: 5 }, ['3', '7', '11']),
  '13': q({ 3: 4, 5: 7, 7: 10, 9: 2, 13: 9 }, ['3', '7', '13']),
  'maj7♯11': q({ 3: 4, 5: 7, 7: 11, 11: 6 }, ['3', '7', '11']),
};

export type Family = 'open' | 'caged' | 'shell' | 'drop2' | 'drop3' | 'extended' | 'triads' | 'power';

export const FAMILIES: { id: Family; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'caged', label: 'CAGED' },
  { id: 'shell', label: 'Shell' },
  { id: 'drop2', label: 'Drop-2' },
  { id: 'drop3', label: 'Drop-3' },
  { id: 'extended', label: 'Extended' },
  { id: 'triads', label: 'Triad' },
  { id: 'power', label: 'Power chord' },
];

export interface Template {
  family: Family;
  /** CAGED: which open chord the shape comes from. */
  form?: 'C' | 'A' | 'G' | 'E' | 'D';
  /** Six tokens, lowest string first. */
  shape: string;
  /** Chord suffixes the shape plays. */
  for: string[];
  /** A stretch over five frets (one more than usual), allowed for a few extended shapes. */
  wide?: true;
}

const SEVENTHS = ['maj7', '7', 'm7', 'm7♭5', 'dim7', 'm(maj7)'];
const NINTHS = ['9', 'm9', 'maj9', '7♭9', '7♯9'];

/** Movable shapes. Root-position shapes (lowest note the root) only; inversions are below. */
export const TEMPLATES: Template[] = [
  // CAGED: the five open chord shapes, moved up the neck. E and A are the usual barre chords.
  { family: 'caged', form: 'E', shape: 'R 5 R 3 5 R', for: ['', 'm', 'sus4'] },
  { family: 'caged', form: 'E', shape: 'R 5 7 3 5 R', for: ['7', 'm7', '7sus4', 'm(maj7)'] },
  { family: 'caged', form: 'E', shape: 'R x 7 3 5 x', for: ['maj7', 'm7♭5', 'dim7'] },
  { family: 'caged', form: 'E', shape: 'R x 6 3 5 x', for: ['6', 'm6'] },
  { family: 'caged', form: 'E', shape: 'R 5 R 3 x x', for: ['dim'] },
  { family: 'caged', form: 'E', shape: 'R x R 3 5 x', for: ['aug'] },
  { family: 'caged', form: 'A', shape: 'x R 5 R 3 5', for: ['', 'm', 'sus4', 'sus2'] },
  { family: 'caged', form: 'A', shape: 'x R 5 7 3 5', for: ['7', 'm7', 'maj7', '7sus4', 'm(maj7)'] },
  { family: 'caged', form: 'A', shape: 'x R 5 R 3 6', for: ['6'] },
  { family: 'caged', form: 'A', shape: 'x R 5 R 3 x', for: ['dim', 'aug'] },
  { family: 'caged', form: 'A', shape: 'x R 5 7 3 x', for: ['m7♭5', 'dim7'] },
  { family: 'caged', form: 'A', shape: 'x R 3 7 9 5', for: ['9'] },
  { family: 'caged', form: 'C', shape: 'x R 3 5 R 3', for: [''] },
  { family: 'caged', form: 'C', shape: 'x R 3 5 R x', for: ['m'] },
  { family: 'caged', form: 'C', shape: 'x R 3 7 R 3', for: ['7'] },
  { family: 'caged', form: 'C', shape: 'x R 3 7 R x', for: ['m7'] },
  { family: 'caged', form: 'C', shape: 'x R 3 5 7 3', for: ['maj7'] },
  { family: 'caged', form: 'C', shape: 'x R 3 5 9 3', for: ['add9'] },
  { family: 'caged', form: 'G', shape: 'R 3 5 R 3 R', for: [''] },
  { family: 'caged', form: 'G', shape: 'R 3 5 R 3 7', for: ['7', 'maj7'] },
  { family: 'caged', form: 'G', shape: 'R 3 5 R 5 R', for: ['m'] },
  { family: 'caged', form: 'G', shape: 'R 3 5 R 3 6', for: ['6'] },
  { family: 'caged', form: 'D', shape: 'x x R 5 R 3', for: ['', 'm', 'sus2', 'sus4', 'dim', 'aug'] },
  { family: 'caged', form: 'D', shape: 'x x R 5 7 3', for: ['7', 'maj7', 'm7', 'm7♭5', 'dim7', '7sus4'] },
  { family: 'caged', form: 'D', shape: 'x x R 5 6 3', for: ['6', 'm6'] },

  // Shells: root, 3rd and 7th, from the 6th or 5th string. The jazz rhythm player's chords.
  { family: 'shell', shape: 'R x 7 3 x x', for: ['maj7', '7', 'm7', 'm(maj7)', '7sus4'] },
  { family: 'shell', shape: 'R 3 7 x x x', for: ['maj7', '7', 'm7', 'm(maj7)', '7sus4'] },
  { family: 'shell', shape: 'x R x 7 3 x', for: ['maj7', '7', 'm7', 'm(maj7)', '7sus4'] },
  { family: 'shell', shape: 'x R 3 7 x x', for: ['maj7', '7', 'm7', 'm(maj7)', '7sus4'] },

  // Drop-2 (four adjacent strings) and drop-3 (a string skipped), root in the bass.
  { family: 'drop2', shape: 'x x R 5 7 3', for: [...SEVENTHS, '7sus4'] },
  { family: 'drop2', shape: 'x R 5 7 3 x', for: [...SEVENTHS, '7sus4'] },
  { family: 'drop3', shape: 'R x 7 3 5 x', for: [...SEVENTHS, '7sus4'] },
  { family: 'drop3', shape: 'x R x 7 3 5', for: [...SEVENTHS, '7sus4'] },

  // Extended and altered chords.
  { family: 'extended', shape: 'x R 3 7 9 x', for: NINTHS },
  { family: 'extended', shape: 'x R 3 7 9 5', for: ['m9', 'maj9', '7♭9', '7♯9'] },
  { family: 'extended', shape: 'R x 7 3 5 9', for: NINTHS },
  { family: 'extended', shape: 'x x R 3 7 9', for: NINTHS },
  { family: 'extended', shape: 'x R 3 5 9 x', for: ['add9', 'm(add9)'] },
  { family: 'extended', shape: 'x x R 5 9 3', for: ['add9', 'm(add9)'] },
  { family: 'extended', shape: 'x R 5 9 3 x', for: ['add9', 'm(add9)'], wide: true },
  { family: 'extended', shape: 'x R 3 6 9 5', for: ['6/9'] },
  { family: 'extended', shape: 'x x R 3 6 9', for: ['6/9'] },
  { family: 'extended', shape: 'R x 6 9 3 x', for: ['6/9'] },
  { family: 'extended', shape: 'x R 5 6 3 x', for: ['6', 'm6'] },
  { family: 'extended', shape: 'x R x 6 3 5', for: ['6', 'm6'] },
  { family: 'extended', shape: 'x R x 7 9 11', for: ['11'] },
  { family: 'extended', shape: 'x R 11 7 9 x', for: ['11'] },
  { family: 'extended', shape: 'R x 7 9 11 x', for: ['11'] },
  { family: 'extended', shape: 'x R 11 7 3 x', for: ['m11'] },
  { family: 'extended', shape: 'R x 7 3 11 x', for: ['m11', 'maj7♯11'] },
  { family: 'extended', shape: 'R x 7 3 13 x', for: ['13'] },
  { family: 'extended', shape: 'R x 7 3 13 9', for: ['13'] },
  { family: 'extended', shape: 'x R 3 7 x 13', for: ['13'] },
  { family: 'extended', shape: 'x R 3 7 9 13', for: ['13'] },
  { family: 'extended', shape: 'x x R 3 11 7', for: ['maj7♯11'] },

  // Power chords: root and 5th (and the root again).
  { family: 'power', shape: 'R 5 R x x x', for: ['5'] },
  { family: 'power', shape: 'x R 5 R x x', for: ['5'] },
  { family: 'power', shape: 'x x R 5 R x', for: ['5'] },
];

/**
 * Inversions, for slash chords whose bass is a chord tone (Cmaj7/E): drop-2 and drop-3 with the
 * 3rd, 5th or 7th in the bass. The degree in the bass is the first one played.
 */
// (Not dim7: turned over, it's just another dim7.)
const INVERTIBLE = SEVENTHS.filter((s) => s !== 'dim7');
export const INVERSIONS: Template[] = [
  ...['x x 3 7 R 5', 'x 3 7 R 5 x', 'x x 5 R 3 7', 'x 5 R 3 7 x', 'x x 7 3 5 R', 'x 7 3 5 R x'].map((shape) => ({ family: 'drop2' as const, shape, for: INVERTIBLE })),
  ...['3 x R 5 7 x', 'x 3 x R 5 7', '5 x 3 7 R x', 'x 5 x 3 7 R', '7 x 5 R 3 x', 'x 7 x 5 R 3'].map((shape) => ({ family: 'drop3' as const, shape, for: INVERTIBLE })),
];

/**
 * Open-position shapes by name, frets lowest string first. The familiar first-position chords, the
 * colour chords that ring against open strings, and a few slash chords.
 */
export const OPEN_SHAPES: string[] = [
  // The usual ones.
  'C x32010', 'C7 x32310', 'Cmaj7 x32000', 'D xx0232', 'Dm xx0231', 'D7 xx0212', 'Dm7 xx0211', 'Dmaj7 xx0222',
  'Dsus4 xx0233', 'Dsus2 xx0230', 'E 022100', 'Em 022000', 'E7 020100', 'Em7 022030', 'Emaj7 021100', 'Esus4 022200',
  'F xx3211', 'Fmaj7 xx3210', 'G 320003', 'G7 320001', 'A x02220', 'Am x02210', 'A7 x02020', 'Am7 x02010',
  'Amaj7 x02120', 'Asus4 x02230', 'Asus2 x02200', 'B7 x21202', 'Bm7 x20202',
  // Colour chords: open strings ringing against the shape.
  'Cadd9 x32030', 'Cmaj9 x32430', 'C9 x32330', 'Dadd9 x54230', 'D7sus4 xx0213', 'Dm6 xx0201',
  'Em9 020002', 'Em9 022032', 'Em(add9) 024000', 'Em6 022020', 'E9 020102', 'E13 020120', 'E7sus4 020200', 'E7♯9 076780',
  'Fmaj7♯11 xx3200', 'G6 320000', 'Gmaj7 320002', 'G7sus4 330011', 'A7sus4 x02030', 'A9 x02423', 'Am6 x02212',
  'Am(add9) x02410', 'Am11 x00010', 'Amaj9 x02424',
  // Slash chords.
  'C/E 032010', 'C/G 332010', 'D/F♯ 200232', 'D/A x00232', 'G/B x20003', 'Am/G 302210', 'Am/C x32210', 'F/C x33211',
  'A/C♯ x42220', 'E/G♯ 422100', 'G/F 1x0003', 'Em/D xx0000',
];
