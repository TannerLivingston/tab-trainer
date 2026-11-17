import { describe, expect, it } from 'vitest';
import { nameChord } from '../src/chords';
import { chordName, fromNumeral, type KeyRef, numeralFor, parseChord, progressionChords, toNumeral } from '../src/numerals';
import { type ChordSet, EXERCISE_TYPES, exerciseId, makeExercise, practiceId } from '../src/practice';
import { changePair, changesExercise } from '../src/practice/changes';
import { type Colour, colourChord, diatonicChords, PRESETS, progressionExercise } from '../src/practice/progression';
import { exerciseScore } from '../src/practice/score';
import { FAMILIES, QUALITIES, type Degree } from '../src/practice/voicingData';
import { chordKey, fretCode, parsePicks, span, VOICINGS, voiceChord, voiceProgression, voicingOptions, voicingPitches, voicingsFor, writePicks, type Voicing } from '../src/practice/voicings';

const mod12 = (n: number) => ((n % 12) + 12) % 12;
const progressionType = progressionExercise as unknown as (typeof EXERCISE_TYPES)[number];
const changesType = changesExercise as unknown as (typeof EXERCISE_TYPES)[number];
const SUFFIXES = Object.keys(QUALITIES);

/** What's wrong with a voicing as the chord it says it is ('' when nothing). */
function problems(v: Voicing): string[] {
  const out: string[] = [];
  const q = QUALITIES[v.chord.suffix];
  if (!q) return [`unknown quality ${v.chord.suffix}`];
  const pitches = voicingPitches(v).filter((p) => p >= 0);
  const degreeOf = new Map<number, Degree>(Object.entries(q.tones).map(([d, i]) => [mod12(v.chord.root + i!), d as Degree]));
  const bass = v.chord.bass ?? null;
  for (const p of pitches) if (!degreeOf.has(mod12(p)) && mod12(p) !== bass) out.push(`${p} isn't a chord tone`);
  const present = new Set(pitches.map((p) => degreeOf.get(mod12(p))));
  for (const d of q.essential) if (!present.has(d)) out.push(`no ${d}`);
  const lowest = mod12(Math.min(...pitches));
  if (lowest !== (bass ?? mod12(v.chord.root))) out.push(`lowest note ${lowest} isn't the ${bass === null ? 'root' : 'bass'}`);
  const s = span(v.frets);
  if (s > 4 || (s > 3 && !v.wide)) out.push(`spans ${s + 1} frets`);
  if (v.wide && v.family !== 'extended') out.push('wide outside the extended shapes');
  if (Math.max(...v.frets) > 15) out.push('above fret 15');
  if (pitches.length < 2) out.push('fewer than two notes');
  // The chord recogniser names it the same. (Not slash chords: turned over, Cm7/E♭ is E♭6.)
  if (bass !== null) return out;
  const heard = parseChord(nameChord(pitches));
  if (!heard || heard.root !== mod12(v.chord.root) || heard.suffix !== v.chord.suffix) out.push(`sounds like ${nameChord(pitches) || 'nothing'}`);
  return out;
}

const allChords = () => [...Array(12).keys()].flatMap((root) => SUFFIXES.map((suffix) => ({ root, suffix })));

describe('the voicing library', () => {
  it('every voicing is playable, its notes are the chord, with the essential tones and the root (or bass) lowest', () => {
    const bad: string[] = [];
    for (const c of allChords())
      for (const v of voicingsFor(c)) {
        const p = problems(v);
        if (v.chord.bass != null) p.push('a root-position chord came out inverted');
        if (p.length) bad.push(`${c.root}${c.suffix} ${v.family} ${fretCode(v.frets)}: ${p.join(', ')}`);
      }
    expect(bad).toEqual([]);
  });

  it('has shapes for every quality in every key', () => {
    const missing = allChords().filter((c) => !voicingsFor(c).length).map((c) => `${c.root}${c.suffix}`);
    expect(missing).toEqual([]);
  });

  it('counts voicings by family', () => {
    const counts = Object.fromEntries(FAMILIES.map((f) => [f.id, 0]));
    for (const c of allChords()) for (const v of voicingsFor(c)) for (const f of new Set([v.family, ...(v.also ?? []).map((a) => a.family)])) counts[f]++;
    const unique = allChords().reduce((n, c) => n + voicingsFor(c).length, 0);
    console.log('voicings by family (12 roots, root position; a shape in two families counts in both):', counts, `${unique} different voicings`);
    for (const f of FAMILIES) expect(counts[f.id], f.id).toBeGreaterThan(0);
  });
});

describe('slash chords and inversions', () => {
  // Every chord tone in the bass for the common qualities, and a few basses from outside the chord.
  const slash = [...Array(12).keys()].flatMap((root) => [
    ...['', 'm', '7', 'maj7', 'm7', 'm7♭5', 'dim7'].flatMap((suffix) =>
      Object.values(QUALITIES[suffix].tones)
        .filter((i) => i !== 0)
        .map((i) => ({ root, suffix, bass: mod12(root + i!) })),
    ),
    { root, suffix: '', bass: mod12(root + 10) },
    { root, suffix: 'm', bass: mod12(root + 10) },
    { root, suffix: '', bass: mod12(root + 2) },
  ]);

  it('honours the bass: every voicing has it lowest, and plays the chord', () => {
    const bad: string[] = [];
    for (const c of slash) {
      const vs = voicingsFor(c);
      if (!vs.length) bad.push(`${chordKey(c)}: none`);
      for (const v of vs) {
        const p = problems(v);
        if (v.chord.bass !== c.bass) p.push(`bass ${v.chord.bass}`);
        if (p.length) bad.push(`${chordKey(c)} ${v.family} ${fretCode(v.frets)}: ${p.join(', ')}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('plays the named open slash chords', () => {
    expect(fretCode(voiceChord(parseChord('D/F♯')!, 'open').frets)).toBe('200232');
    expect(fretCode(voiceChord(parseChord('C/G')!, 'open').frets)).toBe('332010');
    expect(fretCode(voiceChord(parseChord('G/B')!, 'open').frets)).toBe('x20003');
  });

  it('inverts drop-2 voicings for a 7th chord over its 3rd', () => {
    const v = voicingOptions(parseChord('Cmaj7/E')!, 'drop2')[0];
    expect(v).toMatchObject({ family: 'drop2', chord: { root: 0, suffix: 'maj7', bass: 4 } });
    expect(v.note).toBeUndefined();
  });
});

describe('voicing styles', () => {
  it.each(VOICINGS.map((v) => v.id))('%s: every chord in every key gets a valid voicing, noted when the style has none', (style) => {
    const bad: string[] = [];
    for (const c of allChords()) {
      const v = voiceChord(c, style);
      const p = problems(v);
      if (v.chord.suffix !== c.suffix && style !== 'triads' && style !== 'power') p.push(`played as ${v.chord.suffix}`);
      if (v.chord.suffix !== c.suffix && style === 'triads' && !v.note) p.push('reduced to a triad without a note');
      if (v.wide && voicingOptions(c, style).some((o) => !o.wide)) p.push('picked a wide shape');
      if (p.length) bad.push(`${c.root}${c.suffix}: ${fretCode(v.frets)} ${p.join(', ')}`);
    }
    expect(bad).toEqual([]);
  });

  it('never falls back silently', () => {
    // C13 has no open shape: it's played movable, and says so.
    const c13 = voiceChord({ root: 0, suffix: '13' }, 'open');
    expect(c13.chord.suffix).toBe('13');
    expect(c13.note).toMatch(/^no open shape · /);
    // Drop-2 has no 9th chords; the shape it uses instead is named.
    expect(voiceChord({ root: 7, suffix: '9' }, 'drop2').note).toMatch(/^no drop-2 shape · (drop-3|extended)/);
    // A chord the library doesn't know is played as its triad, said so.
    const odd = voiceChord({ root: 2, suffix: '7♭5♯9' }, 'open');
    expect(odd.chord.suffix).toBe('');
    expect(odd.note).toMatch(/no 7♭5♯9 shapes · as a triad/);
    // A style's own shape has no note.
    expect(voiceChord({ root: 7, suffix: 'maj7' }, 'drop3').note).toBeUndefined();
    expect(voiceChord({ root: 4, suffix: 'm7' }, 'shell').note).toBeUndefined();
  });

  it('plays the open colour chords in open style', () => {
    const open = (name: string) => fretCode(voiceChord(parseChord(name)!, 'open').frets);
    expect(open('Cadd9')).toBe('x32030');
    expect(open('Dsus2')).toBe('xx0230');
    expect(open('Asus2')).toBe('x02200');
    expect(open('G6')).toBe('320000');
    expect(open('Fmaj7♯11')).toBe('xx3200');
    expect(open('A7sus4')).toBe('x02030');
    expect(open('Dadd9')).toBe('x54230');
    expect(['022030', '020000']).toContain(open('Em7'));
    expect(['020002', '022032']).toContain(open('Em9'));
  });

  it('has all five CAGED shapes for a major chord', () => {
    const forms = new Set(voicingOptions({ root: 0, suffix: '' }, 'caged').filter((v) => v.family === 'caged').map((v) => v.label[0]));
    expect([...forms].sort()).toEqual(['A', 'C', 'D', 'E', 'G']);
  });

  it('lists alternatives with the style’s own first, no repeats', () => {
    const options = voicingOptions({ root: 7, suffix: '7' }, 'drop2');
    expect(options.length).toBeGreaterThan(5);
    expect(options[0].family).toBe('drop2');
    expect(new Set(options.map((v) => v.frets.join())).size).toBe(options.length);
    // Triads come first in triad style, then the full chord.
    const t = voicingOptions({ root: 7, suffix: '7' }, 'triads');
    expect(t[0].family).toBe('triads');
    expect(t.some((v) => v.chord.suffix === '7')).toBe(true);
  });
});

describe('voice leading and picks', () => {
  it('keeps a progression in one area of the neck, voices moving little', () => {
    const chords = ['Dm7', 'G7', 'Cmaj7'].map((n) => parseChord(n)!);
    const voiced = voiceProgression(chords, 'drop2');
    const pos = chords.map((c) => voiced(c).frets.filter((f) => f > 0)).map((f) => f.reduce((a, b) => a + b, 0) / f.length);
    expect(Math.max(...pos) - Math.min(...pos)).toBeLessThanOrEqual(3);
  });

  it('uses a picked voicing, and later chords follow it', () => {
    const g = { root: 7, suffix: '' };
    const c = { root: 0, suffix: '' };
    // Without a pick, CAGED style starts low: open G, then the open C.
    const plain = voiceProgression([g, c], 'caged');
    expect([fretCode(plain(g).frets), fretCode(plain(c).frets)]).toEqual(['320003', 'x32010']);
    // Pick the E-shape barre G, and C follows it up the neck (the A-shape at the 3rd fret).
    const barre = voicingOptions(g, 'caged').find((v) => fretCode(v.frets) === '355433')!;
    const voiced = voiceProgression([g, c], 'caged', new Map([[chordKey(g), fretCode(barre.frets)]]));
    expect(voiced(g).frets).toEqual(barre.frets);
    expect(fretCode(voiced(c).frets)).toBe('x35553');
  });

  it('writes and reads picks, dropping anything malformed', () => {
    const picks = new Map([
      ['7:', '320003'],
      ['0:maj7/4', 'x7x9a8'.slice(0, 6)],
      ['2:6/9', 'xx0202'],
    ]);
    expect(parsePicks(writePicks(picks))).toEqual(picks);
    expect(parsePicks('7:=320003,junk,13:=320003,0:m=12').size).toBe(1);
    expect(writePicks(picks)).toBe(writePicks(new Map([...picks].reverse())));
  });

  it('ignores a pick that is no longer one of the chord’s voicings', () => {
    const g = { root: 7, suffix: '' };
    const voiced = voiceProgression([g], 'open', new Map([[chordKey(g), '999999']]));
    expect(fretCode(voiced(g).frets)).toBe('320003');
  });
});

describe('names and numerals of the richer chords', () => {
  const NEW = ['add9', 'm(add9)', '6/9', '9', 'm9', 'maj9', '7♭9', '7♯9', '11', 'm11', '13', 'maj7♯11', 'm6', '7sus4', 'm(maj7)'];
  const NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const ROMAN = { major: ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii'] };

  it.each(NEW)('%s: name → chord → name, and the recogniser names its notes', (suffix) => {
    for (let root = 0; root < 12; root++) {
      const name = NAMES[root] + suffix;
      expect(parseChord(name), name).toEqual({ root, suffix, bass: null });
      const pitches = Object.values(QUALITIES[suffix].tones).map((i) => 48 + root + i!);
      expect(nameChord(pitches), name).toBe(name.replace('D♭', 'C♯').replace('E♭', 'E♭').replace('A♭', 'A♭'));
    }
  });

  it.each(NEW)('%s: chord → numeral → chord, in major and minor keys', (suffix) => {
    for (const key of [
      { tonic: 0, mode: 'major' as const },
      { tonic: 9, mode: 'minor' as const },
    ])
      for (let root = 0; root < 12; root++) {
        const numeral = toNumeral({ root, suffix }, key);
        expect(fromNumeral(numeral, key), `${numeral}`).toEqual({ root, suffix });
      }
    expect(ROMAN.major).toHaveLength(7);
  });

  it('reads the usual spellings', () => {
    expect(parseChord('C69')).toMatchObject({ suffix: '6/9' });
    expect(parseChord('C6/9')).toMatchObject({ suffix: '6/9', bass: null });
    expect(parseChord('C6/9/E')).toMatchObject({ suffix: '6/9', bass: 4 });
    expect(parseChord('E7#9')).toMatchObject({ suffix: '7♯9' });
    expect(parseChord('E7(b9)')).toMatchObject({ suffix: '7♭9' });
    expect(parseChord('Fmaj7#11')).toMatchObject({ suffix: 'maj7♯11' });
    expect(parseChord('Amadd9')).toMatchObject({ suffix: 'm(add9)' });
    expect(parseChord('A7sus')).toMatchObject({ suffix: '7sus4' });
    expect(fromNumeral('I6/9', { tonic: 0, mode: 'major' })).toEqual({ root: 0, suffix: '6/9' });
    expect(fromNumeral('V7♯9/V', { tonic: 0, mode: 'major' })).toEqual({ root: 2, suffix: '7♯9' });
    expect(toNumeral({ root: 2, suffix: 'm9' }, { tonic: 0, mode: 'major' })).toBe('ii9');
    expect(toNumeral({ root: 7, suffix: '13' }, { tonic: 0, mode: 'major' })).toBe('V13');
  });
});

describe('richer chords in the exercises', () => {
  const C = { tonic: 0, mode: 'major' as const };
  const Am = { tonic: 9, mode: 'minor' as const };
  const names = (key: KeyRef, text: string, colour: Colour) =>
    progressionChords(text, key).map((c) => {
      const x = colourChord(c!, key, colour);
      return chordName(x, key);
    });

  it('colours a progression: plain, 7ths, rich', () => {
    expect(names(C, 'I–ii–iii–IV–V–vi–vii°', 'plain')).toEqual(['C', 'Dm', 'Em', 'F', 'G', 'Am', 'Bdim']);
    expect(names(C, 'I–ii–iii–IV–V–vi–vii°', 'sevenths')).toEqual(['Cmaj7', 'Dm7', 'Em7', 'Fmaj7', 'G7', 'Am7', 'Bm7♭5']);
    expect(names(C, 'I–ii–iii–IV–V–vi–vii°', 'rich')).toEqual(['Cmaj9', 'Dm9', 'Em7', 'Fmaj9', 'G13', 'Am9', 'Bm7♭5']);
    // Minor: the V from harmonic minor gets a ♭9; chords written with a quality keep it.
    expect(names(Am, 'i–iv–V–i', 'rich')).toEqual(['Am9', 'Dm9', 'E7♭9', 'Am9']);
    expect(names(C, 'I–V7–IVmaj7', 'rich')).toEqual(['Cmaj9', 'G7', 'Fmaj7']);
  });

  it('shows the key’s chords as triads, 7ths or 9ths', () => {
    const G = { tonic: 7, mode: 'major' as const };
    const show = (key: KeyRef, set: ChordSet) => diatonicChords(key, 'open', set).map((c) => `${c.numeral} ${c.name}`);
    expect(show(G, 'sevenths')).toEqual(['Imaj7 Gmaj7', 'ii7 Am7', 'iii7 Bm7', 'IVmaj7 Cmaj7', 'V7 D7', 'vi7 Em7', 'viiø7 F♯m7♭5']);
    expect(show(G, 'ninths')).toEqual(['Imaj9 Gmaj9', 'ii9 Am9', 'iii7 Bm7', 'IVmaj9 Cmaj9', 'V9 D9', 'vi9 Em9', 'viiø7 F♯m7♭5']);
    expect(show(Am, 'sevenths')).toEqual(['i7 Am7', 'iiø7 Bm7♭5', '♭IIImaj7 Cmaj7', 'iv7 Dm7', 'v7 Em7', '♭VImaj7 Fmaj7', '♭VII7 G7']);
    // Every numeral reads back as its chord.
    for (const key of [G, Am])
      for (const set of ['triads', 'sevenths', 'ninths'] as ChordSet[])
        for (const c of diatonicChords(key, 'drop3', set)) expect(numeralFor(c.name, key), c.name).toBe(c.numeral);
  });

  it('writes the new presets, rich, in every style: full bars, and each diagram is its chord', () => {
    for (const id of ['neosoul', 'jazzblues', 'minor251']) {
      const p = PRESETS.find((x) => x.id === id)!;
      for (const voicing of VOICINGS.map((v) => v.id)) {
        const ex = makeExercise(progressionType, { ...progressionExercise.defaults, progression: p.text, mode: p.mode, key: 2, voicing, colour: 'rich' });
        const score = exerciseScore(ex);
        const staff = score.tracks[1].staves[0];
        for (const c of staff.chords!.values()) {
          const pitches = c.strings.map((f, i) => (f >= 0 ? staff.tuning[i] + f : -1)).filter((x) => x >= 0);
          const want = parseChord(c.name)!;
          const heard = parseChord(nameChord(pitches))!;
          expect([heard.root, heard.suffix], `${id} ${voicing} ${c.name}`).toEqual([want.root, want.suffix]);
        }
      }
    }
  });

  it('remembers a picked voicing in the settings, and writes the part with it', () => {
    const s = { ...progressionExercise.defaults, progression: 'I–IV', key: 7, voicing: 'open' as const };
    const g = { root: 7, suffix: '' };
    const barre = voicingOptions(g, 'open').find((v) => fretCode(v.frets) === '355433')!;
    const picked = progressionExercise.pickVoicing!(s, g, barre.frets);
    expect(picked.shapes).toBe('7:=355433');
    const staff = exerciseScore(makeExercise(progressionType, picked)).tracks[1].staves[0];
    expect([...staff.chords!.values()].find((c) => c.name === 'G')!.strings).toEqual(barre.frets);
    // Picking the voicing the style would choose anyway forgets the pick.
    expect(progressionExercise.pickVoicing!(picked, g, voiceChord(g, 'open').frets).shapes).toBe('');
    // The pick is part of the exercise (and its link), not of its practice log.
    expect(exerciseId(progressionType, picked)).toContain('shapes=');
    expect(practiceId(progressionType, picked)).toBe(practiceId(progressionType, s));
    // Settings at their defaults leave the id as it always was.
    expect(exerciseId(progressionType, s)).not.toMatch(/colour|shapes/);
  });

  it('one-minute changes take slash and colour chords by name, and picks', () => {
    const s = changesExercise.normalize({ a: 'D/F#', b: 'Cadd9', key: 7 });
    expect(s).toMatchObject({ a: 'D/F♯', b: 'Cadd9' });
    const pair = changePair(s);
    expect(pair.chords.map((c) => `${c.name} ${fretCode(c.frets)}`)).toEqual(['D/F♯ 200232', 'Cadd9 x32030']);
    expect(pair.id).toBe('Cadd9 ↔ D/F♯');
    const song = exerciseScore(makeExercise(changesType, s));
    const lowest = song.tracks[0].staves[0].bars[0].voices[0].beats[0].notes.map((n) => n.realValue).sort((a, b) => a - b)[0];
    expect(lowest % 12).toBe(6);
    // A picked voicing changes the pair's shape but not its name (the log keys on the name).
    const c = { root: 0, suffix: 'add9' };
    const other = voicingOptions(c, 'open').find((v) => fretCode(v.frets) !== 'x32030')!;
    const picked = changePair(changesExercise.pickVoicing!(s, c, other.frets));
    expect(picked.chords[1].frets).toEqual(other.frets);
    expect(picked.id).toBe(pair.id);
  });
});
