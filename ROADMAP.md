# Roadmap: guitar basics and improv

Ideas for learning scales, chords, progressions and improvisation without a tab loaded, while keeping the app simple.

## The approach: an exercise is a song

The demo songs are already written as alphaTex and turned into scores, so a generator can build a score in memory from a few settings (key, scale, progression, tempo) and load it like any `.gp` file. Looping, the speed trainer, wait mode, the fretboard, the chord sheet and the progress log then all work on it with no changes.

The only new thing on screen is a **Practice** entry in the Songs list that opens one small dialog, with defaults so a single click gives you something to play.

✅ **Built** (with #2, #3 and #8). The generator lives in `src/practice/`:

- **`song.ts`**: a `SongSpec` (title, tempo, key, parts → bars → beats) and `writeTex(song)`, which writes it as alphaTex. `gridBeats(row, ticksPerBar, make)` turns a one-bar rhythm row like `"D.DU.UDU"` (8 = eighths, 16 = sixteenths, 12 = triplets; `.` holds, `-` rests) into beats, so patterns stay data.
- **`types.ts`**: `ExerciseType<S>`: `fields` (what the dialog shows: select / text / number, each with `get`/`set`), `defaults`, `normalize(raw)` (fill in and clamp settings from storage or a link), `problem(s)` (why it can't be built, or ''), `build(s) → SongSpec`, and optional `keyChords(s)` for the "chords in this key" row. `keyField()` and `tempoField()` are shared fields.
- **`index.ts`**: `EXERCISE_TYPES` (the registry), `makeExercise(type, settings)` → `{ id, song, tex }`, `exerciseId` / `parseExerciseId`. The id is the type plus every normalized setting (`progression:backing=rock&key=7&…`), so the same settings are the same song: per-song state and the progress log key on it (`songKey(['practice', id])`), and `?practice=<id>` opens it.
- **`score.ts`**: `exerciseScore(ex)` reads the alphaTex into an alphaTab `Score`; `exerciseOf(score)` tells the app a score is an exercise and gives its key (the chord sheet's numerals and the scale overlay's Auto key use it), the parts to show at first, and its settings. The app loads it with `loadScore` (`src/app/library.ts`), the same path as a file, and starts it looping the whole exercise.
- **`progression.ts`**, **`voicings.ts`**, **`styles.ts`**: the chord progression exercise, chord voicings, and strums / backing styles as data.

**To add an exercise type** (scale workouts, licks, chord changes): write an `ExerciseType` in its own file under `src/practice/` whose `build` returns a `SongSpec` (reuse `gridBeats`, `STANDARD`, `keyField`, `tempoField`), add it to `EXERCISE_TYPES`, and add a case to `tests/practice.test.ts` (bars must be full). The Practice dialog (`src/app/exercise.ts`) shows an Exercise picker once there are two types and draws each type's fields itself.

## 1. Progressions in Roman numerals

1. **Numerals on the chord sheet.** ✅ Done: the numeral logic (chord ↔ numeral in a key, and progressions like `I–V–vi–IV` → chords) lives in `src/numerals.ts`, tested in `tests/numerals.test.ts`. `detectKey` (`src/scales.ts`) and `nameChord` (`src/chords.ts`) already exist, so each chord in a loaded tab can be labelled "vi (Em)" as well as "Em". This is the cheapest feature here, and it teaches numerals with songs you're already learning.
2. **Chords in a key.** ✅ Done: picking a key in the Practice dialog shows I ii iii IV V vi vii° (or i ii° ♭III iv v ♭VI ♭VII) as diagrams. Click one to hear it. Switch the voicing style: open chords, E-shape and A-shape barres, triads on the top strings, or power chords (`voiceChord` in `src/practice/voicings.ts`).
3. **Progression builder.** ✅ Done: type `I–V–vi–IV`, or pick a common one: I–IV–V, I–V–vi–IV, 12-bar blues, ii–V–I, i–♭VII–♭VI, the Andalusian cadence. Choose the key, bars per chord, voicing and a strum pattern, and you get a playable chord part with chord diagrams, so the chord sheet shows numerals. Moving it to another key is one control.
4. **One-minute changes.** Choose two chords and the app counts clean switches in 60 seconds, using the whole-chord check from wait mode (`matchChord` in `src/dsp.ts`). Changes per minute go into the progress charts.

## 2. Scales without a tab

5. **Fretboard on its own.** Open the fretboard panel with no song loaded, then pick a key and scale. Step through the five pentatonic boxes and the CAGED or three-notes-per-string positions. `scalePositions` already finds the hand windows for this.
6. **Scale workouts.** The app writes a scale exercise as tab: up and down, in groups of 3 or 4, in thirds, or moving from one position to the next. The speed trainer raises the tempo each pass, and wait mode checks that each note was really played.
7. **Find the note.** The app asks for something like "every G", "every ♭3 in position 2" or "the 5th from this root", and listens on the mic. This builds the fretboard knowledge that improvising depends on.

## 3. Improv

8. **Backing tracks.** ✅ Done: a progression (from #3) plus a style: rock, blues shuffle, funk or ballad. Drums, bass and rhythm guitar come from the existing synth, and the lead part (*Lead (you)*, with the chord names above it) is left empty. Styles are data (`BACKINGS` in `src/practice/styles.ts`): add an entry to add a style.
9. **Chord tones that follow the music.** ✅ Done: while a song plays, the fretboard dims the scale and lights the current chord's tones labelled R/3/5/7 (♭3, ♭7, ♭5, ♯5…), with the next chord's tones in dashed rings in the last two beats before the change (and round to a loop's start). A *Chord tones* toggle by the scale controls, on by default for exercises (`prefs.chordTones.practice` / `.songs`).
    - **`src/chordTones.ts`** (pure, tested in `tests/chordTones.test.ts`): `chordTones(chord)` / `chordTonesFor(name)` → `{ name, root, tones: Map<pc, role>, third, fifth }`; `chordIntervals(suffix)`. `chordTimeline(score, track, bars?)` → `ChordSpan[]` (`{ tick, end, bar, chord }`) in playback order: chord symbols on the track, else on any other track (a backing track's lead part), else chords read from the tab's notes (these end with their bar). Pass `api.tickCache.masterBars` as `bars` to expand repeats; `scoreTimings(score)` is the score-order fallback. `chordAt(spans, tick, { lookahead, loop })` → `{ current, next, untilNext }`.
    - App: `chordSpans()` in `src/app/fretboardAids.ts` is the cached timeline for the open song and the fretboard's track; `chordNow()` the chord under the playhead; `updateChordTones(tick)` runs on every position change. The fretboard draws it with `fretboard.setChord(current, next)` (`ChordOverlay` in `src/fretboard.ts`).
10. **Target-note game.** ✅ Done: a wait-mode variant (Display → Wait for: *Notes* / *Chord tones* / *3rds*; on a backing track `W` plays it anyway, since the lead part is empty). The music never pauses; on beat 1 of each chord you land on a chord tone, or only the 3rd (chords without one, like A5, take any tone). The wait pill shows what to land on, what it heard, hits, misses and the streak.
    - **`src/targetGame.ts`** (pure, tested in `tests/targetGame.test.ts`): `makeTargets(spans, mode)` → one `Target` per chord change, with a window from `EARLY` (an eighth) before beat 1 to `LATE` (a beat) after it, never overlapping the next. `TargetGame`: `start(targets, tick)`, `onPosition(tick, isSeek)` (windows that pass unplayed are misses; seeks and loop wraps skip without scoring), `onPitch(reading, shift)` (a clear note held two frames), `onMidiNote(midi, shift)`, `hear(pc)`, `tally` (`hits`, `misses`, `streak`, `best`), callbacks `onResult(result, tally)` and `onTarget(target, tally)`. `accuracy(tally)`, `targetPitchClasses(chord, mode)`.
    - App: `targetGame` in `src/app/parts.ts`; `setWait`, `waitOn()`, `refreshTargets()` and the pill in `src/app/mic.ts`. Each result is logged with `practiceLog.recordTarget(game, hit, streak)`; `PracticeLog.targets(songKey)` reads a song's results by day (`TargetLog`), and Progress shows them as a table.
    - The mic also hears the speakers, so headphones (or MIDI) give honest scores. e2e: `tests/e2e/target-game.mjs` (a looping synthesised mic plucking C over I–IV in C: hits with chord tones, misses with 3rds).
11. **Limits that help.** ✅ Done: one *Limits* menu on the fretboard: one string only (any string), strings 2–3 only, three notes only (typed like `A C E` or clicked on the neck; the key's 1–3–5 by default), or *start phrases on the 5th* (rings the current chord's 5th, or the key's). Greyed spots stay visible; nothing is enforced. Stored in `prefs.neckLimit` (`{ mode, string, notes }`).
    - API: `fretboard.setLimit({ strings, notes, mark, name })` (`NeckLimit` in `src/fretboard.ts`) greys everything outside `strings`/`notes` (scale and chord-tone dots get `fb-out`), marks `notes` and rings `mark`. `applyLimit()`, `threeNotes()` and `parseNotes(text)` are in `src/app/fretboardAids.ts`. Call and response (#12) could use a limit to keep phrases on a couple of strings.
12. **Call and response.** The app plays a one- or two-bar phrase in the scale and you echo it, and the mic checks you. A free mode leaves the gaps for you to answer in your own way.
13. **Licks by scale degree.** Short licks stored as degrees (for example 5–♭7–1), so the app can write each one in any key and position as tab to loop.
14. **Review your solo.** Record yourself over a backing track. Single-note pitch tracking (`yin` in `src/pitch.ts`) works well for lead lines. Afterwards, show:
    - a fretboard heatmap of where you played
    - the share of notes that were in the scale
    - the share that were chord tones on strong beats
    - the notes you never touched

    For example: "90% of your notes were in box 1."

## 4. Routine

15. **Daily routine.** A short list of exercises, such as 5 minutes of scales, 5 minutes of chord changes and 10 minutes of improv, with a key of the day that rotates. It fills the existing daily-goal ring, and its scores (changes per minute, top scale speed, note-finding accuracy) show up in the existing progress charts.

## Suggested order

1. **#1, numerals on the chord sheet.** Small, and works on existing tabs.
2. **The exercise-as-song foundation, with #3 and #8.** Progressions and backing tracks together.
3. **#9, chord tones that follow the music.** ✅ The biggest step toward improvising; #10 and #11 came with it.
4. **#6, scale workouts, then #14, review your solo.**

## Limitations

The mic's chord check is approximate, which is fine for chord changes (#4). The target-note game (#10) only needs single notes, which `yin` tracks reliably. Note-by-note checking (#7, #12, #14) depends on single-note tracking, which is reliable.
