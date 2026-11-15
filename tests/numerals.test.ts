import { describe, expect, it } from 'vitest';
import { nameChord } from '../src/chords';
import { chordName, fromNumeral, numeralFor, parseChord, progressionChords, progressionNumerals, spellRoot, toNumeral, type KeyRef } from '../src/numerals';

const C: KeyRef = { tonic: 0, mode: 'major' };
const G: KeyRef = { tonic: 7, mode: 'major' };
const Am: KeyRef = { tonic: 9, mode: 'minor' };
const F: KeyRef = { tonic: 5, mode: 'major' };

describe('parseChord', () => {
  it.each([
    ['C', 0, '', null],
    ['F♯m7', 6, 'm7', null],
    ['Bbmaj7', 10, 'maj7', null],
    ['G/B', 7, '', 11],
    ['E♭m/G♭', 3, 'm', 6],
    ['Bm7b5', 11, 'm7♭5', null],
    ['CM7', 0, 'maj7', null],
    ['Cmaj', 0, '', null],
    ['Cmin7', 0, 'm7', null],
    ['C°', 0, 'dim', null],
    ['C+', 0, 'aug', null],
    ['Bø7', 11, 'm7♭5', null],
  ])('%s', (name, root, suffix, bass) => {
    expect(parseChord(name)).toEqual({ root, suffix, bass });
  });

  it('rejects names that are not chords', () => {
    expect(parseChord('')).toBeNull();
    expect(parseChord('Intro')).toBeNull();
  });
});

describe('numeralFor', () => {
  it.each([
    ['G', G, 'I'],
    ['Am', G, 'ii'],
    ['Bm', G, 'iii'],
    ['C', G, 'IV'],
    ['D', G, 'V'],
    ['Em', G, 'vi'],
    ['F♯dim', G, 'vii°'],
    ['F', G, '♭VII'],
    ['E♭', G, '♭VI'],
    ['Am', Am, 'i'],
    ['G', Am, '♭VII'],
    ['F', Am, '♭VI'],
    ['C', Am, '♭III'],
    ['E7', Am, 'V7'],
    ['Bm7♭5', C, 'viiø7'],
    ['G7', C, 'V7'],
    ['Dm7', C, 'ii7'],
    ['Cmaj7', C, 'Imaj7'],
    ['Bdim7', C, 'vii°7'],
    ['Caug', C, 'I+'],
    ['E5', C, 'III5'],
    ['Dsus4', C, 'IIsus4'],
    ['Am(add9)', C, 'vi(add9)'],
    ['F♯', C, '♯IV'],
    ['D♭', C, '♭II'],
    ['C/E', C, 'I'],
    ['Intro', C, ''],
  ])('%s in %j → %s', (name, key, numeral) => {
    expect(numeralFor(name, key)).toBe(numeral);
  });

  it('reads the names the chord recogniser produces', () => {
    expect(numeralFor(nameChord([45, 52, 57, 60, 64]), C)).toBe('vi'); // Am
    expect(numeralFor(nameChord([42, 49, 54, 57, 61, 66]), { tonic: 2, mode: 'major' })).toBe('iii'); // F♯m in D
  });
});

describe('fromNumeral', () => {
  it.each([
    ['I', G, 7, ''],
    ['vi', G, 4, 'm'],
    ['vii°', C, 11, 'dim'],
    ['viiø7', C, 11, 'm7♭5'],
    ['♭VII', C, 10, ''],
    ['bVI', C, 8, ''],
    ['#iv°', C, 6, 'dim'],
    ['V7', C, 7, '7'],
    ['ii7', C, 2, 'm7'],
    ['IVmaj7', C, 5, 'maj7'],
    ['IΔ7', C, 0, 'maj7'],
    ['I+', C, 0, 'aug'],
    ['V/V', C, 2, ''],
    ['V7/ii', C, 9, '7'],
    ['i', Am, 9, 'm'],
    ['♭III', Am, 0, ''],
  ])('%s in %j', (numeral, key, root, suffix) => {
    expect(fromNumeral(numeral, key)).toEqual({ root, suffix });
  });

  it('returns null for things that are not numerals', () => {
    expect(fromNumeral('X', C)).toBeNull();
    expect(fromNumeral('', C)).toBeNull();
    expect(fromNumeral('V/Q', C)).toBeNull();
  });

  it('round-trips with toNumeral', () => {
    for (const n of ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°', '♭VII', '♭VI', '♭III', 'V7', 'ii7', 'Imaj7', 'viiø7', 'vii°7', 'I+', 'IV5', 'Vsus4', '♯IV']) {
      for (const key of [C, G, Am, F]) expect(toNumeral(fromNumeral(n, key)!, key)).toBe(n);
    }
  });
});

describe('progressions', () => {
  it('turns numerals into chords in a key', () => {
    const names = (text: string, key: KeyRef) => progressionChords(text, key).map((c) => (c ? chordName(c, key) : null));
    expect(names('I–V–vi–IV', G)).toEqual(['G', 'D', 'Em', 'C']);
    expect(names('ii V7 I', C)).toEqual(['Dm', 'G7', 'C']);
    expect(names('i | ♭VII | ♭VI | V', Am)).toEqual(['Am', 'G', 'F', 'E']);
    expect(names('I-IV-V', F)).toEqual(['F', 'B♭', 'C']);
    expect(names('I, ♭VII, IV', C)).toEqual(['C', 'B♭', 'F']);
    expect(names('I zz', C)).toEqual(['C', null]);
  });

  it('turns chords into numerals', () => {
    expect(progressionNumerals([{ root: 7, suffix: '' }, { root: 2, suffix: '' }, { root: 4, suffix: 'm' }, { root: 0, suffix: '' }], G)).toBe('I–V–vi–IV');
  });
});

describe('spellRoot', () => {
  it('spells roots the way their numerals read', () => {
    expect(spellRoot(10, C)).toBe('B♭');
    expect(spellRoot(8, C)).toBe('A♭');
    expect(spellRoot(6, C)).toBe('F♯');
    expect(spellRoot(0, Am)).toBe('C');
    expect(spellRoot(6, { tonic: 2, mode: 'major' })).toBe('F♯');
    expect(spellRoot(10, F)).toBe('B♭');
    expect(spellRoot(3, { tonic: 3, mode: 'major' })).toBe('E♭');
  });
});
