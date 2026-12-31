# Tab Trainer

A practice-focused Guitar Pro reader for the browser. It opens `.gp` (GP7/8), `.gpx` (GP6) and older `.gp3/.gp4/.gp5` files, engraves them as standard notation and tab, and plays them back through a General MIDI synth.

Parsing, engraving and synthesis come from [alphaTab](https://www.alphatab.net) (MPL-2.0). Tab Trainer adds the practice UI around it.

## Run

```bash
npm install
npm run dev
```

Open the URL Vite prints. Drop a file on the window, use **Open file**, or pick from **Songs**: the bundled demo songs, plus (when running locally) anything you put in `samples/`. `?file=<name>` opens a song directly, and `&fretboard=1` starts with the fretboard showing.

## Features

- **Notation:** Score + Tab, Tab only (with rhythm stems) or Score only; page layout or single-line layout with smooth scrolling; zoom (also pinch on touch screens); a sheet that matches the light or dark interface, or Paper, Sepia and Night sheets. Each string has its own colour, the same on the tab, the fretboard, the chord diagrams and the bar map; *Display → String colours* turns that off. A light/dark/auto interface theme, and a follow-playback toggle so you can read ahead while it plays. Guitar techniques render and play: natural/artificial/pinch harmonics, slides, bends, hammer-ons/pull-offs, tapping, vibrato, palm mute, let ring, dead and ghost notes, whammy, tremolo picking, plus dynamics, tempo changes, chord diagrams and text.
- **Tone:** *Studio* uses the GeneralUser GS sound bank (sampled clean, overdriven and distorted guitars, bass, drums) with room reverb and gentle compression. *Basic MIDI* is the dry General MIDI sound for clean, analytic listening. Press `T` to switch.
- **Tracks:** each track has a light that flashes while it plays, and shows its tuning, each string's name in its colour (named presets, plus derived names like "F Standard", "Drop C♯" or "Nashville") and capo. Each track has view/stack, mute, solo and volume controls.
- **Arrangement overview:** a track × bar map along the bottom, with sections, notes, tempo changes, the playhead and the loop range. Click a bar to jump there, or drag across bars to loop them.
- **Sections:** the file's rehearsal marks plus your own (`X` marks a section at the current bar), shown as chips and on the overview. With Loop on, clicking a section loops it.
- **Playback:** a scrub bar, previous/next bar, and click-to-seek. While paused, clicking a note plays it. Speed runs from 25% to 200% (with presets), with count-in, metronome and master volume.
- **Chord sheet (`K`):** diagrams of every chord shape in the track, taken from the file or derived from the tab and named automatically, each with its Roman numeral (Em → vi in G major, F → ♭VII). Numerals follow the key picked in the fretboard's scale overlay, or the song's detected key. The current chord is highlighted as it plays; click one to hear it, see it on the fretboard and jump to it. ‹ › under a diagram steps through other ways to play the chord (in standard tuning): on an exercise the part is written again with the voicing you stop on; on a file it's a preview and the tab is unchanged.
- **Practice without a tab (*Exercises*, or the start screen):** the app writes an exercise as a song, so looping, the speed trainer, wait mode, the fretboard, the chord sheet and the progress log all work on it. Pick a key to see and hear its chords (I ii iii IV V vi vii°, or the minor-key set) as triads, 7ths (Imaj7 ii7 … viiø7) or 9ths, in your choice of voicing: open chords, E- or A-shape barres, all five CAGED shapes, shell voicings (root–3–7), drop-2, drop-3, triads on the top strings or power chords. Type a progression in Roman numerals (`I–V–vi–IV`, `ii7 V7 Imaj7`, `i ♭VII ♭VI`) or pick a common one (I–IV–V, 12-bar blues, ii–V–I, the Andalusian cadence, a neo-soul Imaj9–iii7–vi9–IVmaj7, a jazz blues, the minor ii–V–i…), then choose bars per chord, a *colour* (plain; 7ths; or rich, which makes I Imaj9, ii ii9, V V13, vi vi9), a strum (whole notes to sixteenth-note funk, shuffle or arpeggio) and a tempo. Exercises in a key have one *Key* field with its mode (G major, A minor); exercises on a scale have a *Root* instead, as the scale already says major or minor. Add a **backing track** (rock, blues shuffle, funk or ballad) for drums and bass plus an empty *Lead (you)* track to improvise on, with the chord names above it. A **scale workout** writes a scale as tab in one pentatonic box, CAGED shape or 3-notes-per-string position (or across the whole neck): up and down, in groups of 3 or 4, in thirds, or shifting from one shape to the next, with the fretboard showing the shape. Each exercise remembers its own speed, loops and notes; `?practice=progression` opens one directly.
- **Richer chords:** a voicing library of about 1,850 shapes across the twelve keys (plus slash chords): the usual open chords plus colour chords that ring against open strings (Cadd9, Dsus2, Asus2, Em7, Em9, G6, Fmaj7♯11, A7sus4, Dadd9…), the five CAGED shapes, shells, drop-2 and drop-3, and extended and altered chords (9, m9, maj9, 11, m11, 13, 7♯9, 7♭9, add9, 6/9, m6, 7sus4). Slash chords keep their bass (D/F♯, G/B, Cmaj7/E). Under every chord diagram in the Exercises dialog, ‹ › steps through the other voicings: each one plays and shows on the fretboard, and the one you stop on is kept in the exercise, so the part it writes uses it. Chords move to nearby voicings from one to the next. When a style has no shape for a chord, the diagram says what's played instead ("no drop-2 shape · extended"). The mic and MIDI chord checks treat extensions as optional, so a 13 chord counts on its root, 3rd and 7th.
- **Licks (Exercises → *Licks*):** a small library of short, original licks written as scale degrees (5–♭7–R, bends to the 5th, the ♭3–3 hammer-on…) for minor and major pentatonic, blues, major and Mixolydian. Pick one, or every lick for the scale one after another, in any key and in any box, CAGED shape or 3-notes-per-string position: the app writes it as tab with its bends, slides, hammer-ons and vibrato, fingered in that shape, alone or over a backing track (one chord, two chords or a 12-bar blues). Loop it, speed it up with the speed trainer, or check it note by note with wait mode.
- **Call and response (Exercises → *Call and response*):** over a backing track, a *Call* track plays a one- or two-bar phrase (a lick from the library, or one made up from the scale) and then leaves the same length of time empty for you to echo it. Press `W` and the microphone (or a MIDI instrument) checks each echo: the right notes in the right order count, anywhere in the gap, a touch early or late; a wrong note doesn't. The pill shows whose turn it is, your notes against the call and a running tally, and results go into Progress (`P`). In free mode the gaps are yours to answer however you like, unscored. *New phrases* picks other phrases with the same settings.
- **Review your solo (`R`, or *Solo* on the transport):** record an improvisation over a backing track or any song through the mic or a MIDI instrument; only the notes are kept, each lined up with the chord and beat it fell on. Stop and a review shows a heatmap of where you played (positions estimated from pitch; a MIDI guitar sending one channel per string gives exact ones), the share of notes in the scale (the one on the fretboard, else the key's), the share of strong beats (1 and 3) on chord tones, the scale notes you never played, and one or two plain observations like "88% of your notes were in box 1" or "you rarely landed on the 3rd". The last five takes are kept per song, and Progress lists solo reviews by day.
- **Looping and practice:** drag-to-loop, section loops and saved loops. `1`/`2`/`4`/`8` loop that many bars from here, `⇧←`/`⇧→` shrink or grow the loop, and `⇧↑`/`⇧↓` step to the previous or next passage. A speed trainer raises the tempo each pass. Pin **bar notes** (`N`), which pop up as reminders during playback.
- **One-minute changes (Exercises → *One-minute changes*):** pick two chords by numeral in a key (I and IV) or by name (Am and E, or colour and slash chords like Cadd9 and D/F♯), in any voicing (‹ › picks another), and see both diagrams. *Start the minute* counts you in, then shows a big countdown while you strum back and forth; the microphone (or a MIDI instrument) checks each chord as a whole, and a switch counts when the new chord is heard after the other one, never twice for a held chord and never for a wrong one. The mic's chord check is approximate, so strum every string cleanly. Each finished minute goes into Progress (`P`) as changes per minute for that pair, with a personal best; recent pairs are one click away. *Open as a song* writes the pair as a strummed exercise to loop or check slowly with wait mode.
- **Daily routine (the start screen, Exercises, or Progress from the daily-goal ring):** a short plan made of the exercises above, set up for you in a **key of the day** that goes round the circle of fifths, a major key and then its relative minor (C, A minor, G, E minor…). By default: 5 minutes of scale workout in the key's pentatonic box, 3 minutes of find the note, 4 minutes of one-minute changes (I ↔ IV, or i ↔ iv) and 8 minutes of improv over a backing track with the target-note game. A small panel over the sheet lists the steps with a clock for each; it moves on by itself when a step's time is up (or press Next), and any step can be skipped or swapped for the day (licks instead of the scale workout, a solo review or call and response instead of the target-note game). *Adjust the steps* turns steps on or off, changes their length and which exercise each uses. The time fills the daily-goal ring, each exercise's results go into Progress as usual, and the routine ends with a summary of each step (top speed, accuracy, changes in a minute, the solo review). A reload picks up where you were.
- **Practice progress (`P`):** minutes per day and per song, a practice streak, and each passage's best full-pass speed over time, as charts plus a table. A daily-goal ring at the top left fills as you practise.
- **Alternate tunings:** pitch-shift playback ±12 semitones, or **re-tab** a track for another tuning (Standard, Drop D, E♭/D Standard, DADGAD, open tunings, 7-string, bass). Re-tabbing keeps every pitch and only changes the frets; where the new tuning can't play a chord as written, as few notes as possible move by an octave, and the app says how many.
- **Re-fingering:** play the same notes in one hand position (1–12) or with the least hand movement, for the whole track or just the looped bars. Ties stay put, and slides and hammer-ons stay on their string.
- **Live fretboard:** shows the notes sounding now and dashed rings for what comes next. It can label notes by name, fret number or scale interval, flip for left-handed players, and plays any note you click on it (string names give open-string references).
- **Scales on the neck:** major, minor, pentatonics, blues, Dorian, Mixolydian and harmonic minor behind the live notes, across the whole neck or in one shape: the five pentatonic boxes, the five CAGED shapes or the seven 3-notes-per-string positions, stepped through with ‹ ›. *Auto* detects the key of the loop or the section you're in (falling back to the whole song). With no song open the fretboard works on its own (Songs or the empty screen → *Fretboard and scales*): a standard-tuned neck where you pick a key and scale, step through its shapes and click notes to hear them, remembered for next time.
- **Find the note:** the fretboard's *Find the note* asks for "every G", "every ♭3 in box 2" or "the 5th of A" and listens (microphone or MIDI, like wait mode; clicking the neck answers too). The neck takes the whole screen while it runs, zoomed to the frets in play. Each note you find is marked on the neck while the scale steps back so it doesn't give the answers away; *Skip* shows where they were. Notes found, wrong notes and accuracy go into Progress (`P`).
- **Chord tones that follow the music:** as a song plays, the fretboard dims the scale and lights up the current chord's notes labelled by role (R, 3, 5, ♭7, ♭3…), with the next chord's notes in dashed rings shortly before the change (round to the start of a loop, too). Chords come from the song's chord names, or from strummed chords in the tab. The *Chord tones* toggle in the fretboard's header is on by default for practice exercises and off for files, and each choice is remembered.
- **Limits that help:** one *Limits* menu on the fretboard greys out the rest of the neck: one string only, strings 2–3 only, or three notes only (type them, like `A C E`, or click notes on the neck; the key's 1–3–5 by default). *Start phrases on the 5th* rings every 5th of the chord (or key) as a reminder. A visual aid; nothing is enforced.
- **On a phone,** the fretboard's scale, *Limits* and *Find the note* fold behind one *Scale and more* button in its header, so the neck keeps the room.
- **Microphone:**
  - **Tuner (`U`):** shows the note, cents sharp or flat, and the nearest string.
  - **Wait mode (`W`):** mutes your part and pauses at each of your notes until it hears you play it, tallying notes played in time against notes it had to wait for. Chords are checked whole (every chord tone, one may be missing from big chords) or, if you prefer, any note counts. It can also listen to a **MIDI instrument** or MIDI guitar pickup (Chrome, Edge, Firefox).
  - **Target-note game:** open *Target notes* in Exercises (a backing track that starts with the game on; *Land on* picks any chord tone or only the 3rd), set wait mode to *Chord tones* or *3rds* (Display → Wait for), or press `W` on a backing track. The music keeps going; on beat 1 of each chord you land on one of its chord tones (or only its 3rd), and every chord change counts as a hit or a miss, with a running tally and streak. Results go into the practice log and show in Progress (`P`).
- **Play along with a recording:** load an MP3/M4A of the song and it's **synced automatically**: the app finds where bar 1 starts and follows the band if it speeds up or slows down. Or tap Space on beat 1 of each bar (with ±5 s skips for long intros), then nudge. Loops and speed changes then apply to the real recording. GP8 files with embedded audio work the same way.
- **Phones and tablets:** a responsive layout with touch-sized controls, plus **music-stand mode**: full screen, just the sheet and a floating transport. The screen stays awake while playing. The installed app respects the notch and home indicator. (On iPhone the ring/silent switch mutes playback, as for most web audio.)
- **Accessibility:** keyboard-operable throughout, labelled controls, proper dialogs, and 4.5:1 text contrast in both themes. It honours reduced-motion, and axe-core reports zero violations.
- **Foot pedals:** Bluetooth page turners default to PageUp = back to loop start and PageDown = play/pause; either pedal can be re-taught and re-assigned in Display options.
- **Installable and offline:** a web app manifest plus a service worker, so once installed it opens offline with your recent songs and the sound bank. It also accepts .gp files opened from the OS.
- **Remembers your practice:** per song, it keeps speed, pitch, tracks, mixer, loop, saved loops, notes, sections, re-tab, your recording and sync, and your last bar. Deletes can be undone. **Back up / restore** (⋯ menu) moves all of it between browsers or devices; recordings excluded. Restoring asks first, and saves a copy of what's there. The Songs list shows real titles, artists and minutes practised, with search.
- **Export:** print / save as PDF, and MIDI export.
- **Sound check (⋯ menu):** when there's no sound, tries the player's audio engine, a fresh one, a backup route through an audio element, and a plain sound file, then says what to do. If playback stalls and restarting the engine doesn't help, the app switches to the backup route by itself.

Press `?` in the app for all keyboard shortcuts.

## Tests

```bash
npm run check      # type-check and unit tests
npm run test:e2e   # browser tests: dialogs, keyboard use, sound after changing songs, microphone release, restoring a backup, wait mode, the target-note game and find the note and one-minute changes, call and response and solo review with a synthesised mic, a practice backing track, licks, a scale workout, the daily routine, axe-core audits
```

The browser tests start their own dev server and need Chromium for Playwright once: `npx playwright-core install chromium`.

## On a phone or iPad

- **Quick test on the same Wi-Fi:** run `npm run dev -- --host` and open the "Network" URL on the device. Everything works except installing and offline use, which iOS only allows on an HTTPS site.
- **Full app:** publish it (see [Publishing on GitHub Pages](#publishing-on-github-pages)) and open the https address. In Safari, use **Share → Add to Home Screen**, and open it once online.

## Songs: demos and your own files

- **`demos/`** holds the songs that ship with the app: *Greensleeves* (traditional) and *Ode to Joy* (Beethoven), both public-domain melodies, plus *Drop D Groove*, an original exercise. The arrangements were written for this project and are dedicated to the public domain (CC0). They are written as alphaTex text in `demos/src/`; `npm run demos` turns them into the `.gp` files (checking every bar's length and that the file reads back unchanged).
- **`samples/`** is for your own Guitar Pro files. They show up in the Songs list when you run the app locally, but the folder is ignored by git and a build never includes it, because tabs of published songs are usually copyrighted. `scripts/check-dist.mjs` double-checks a build contains no songs other than the demos; the deploy workflow runs it before publishing.

## Publishing on GitHub Pages

The repository includes a workflow (`.github/workflows/pages.yml`) that, on every push to `main`, type-checks, runs the unit tests and the browser tests (`npm run test:e2e`), builds, checks that only the demo songs are included, and publishes `dist/`.

1. **Create a public repository on GitHub**, e.g. `tab-trainer` (GitHub Pages is free for public repositories). Leave it empty.
2. **Push a clean copy.** This project's early commits contain personal sample tabs, so don't push the existing history. Start a fresh branch with a single commit instead (your local history stays as it is):
   ```bash
   git checkout --orphan release
   git add -A                      # samples/ is ignored, so it stays out
   git commit -m "Tab Trainer"
   git remote add origin https://github.com/<you>/tab-trainer.git
   git push -u origin release:main
   ```
   From then on, work on the `release` branch and `git push`.
3. **Turn Pages on:** in the repository, **Settings → Pages → Build and deployment → Source: GitHub Actions**. The push triggers the first deploy (see the **Actions** tab).
4. **Open it** at `https://<you>.github.io/tab-trainer/`. The app works from that sub-address: the workflow sets `BASE_PATH` to `/<repo>/` (or `/` for a `<you>.github.io` repository or a custom domain with `public/CNAME`).

To try a Pages-style build locally: `BASE_PATH=/tab-trainer/ npm run build && node scripts/check-dist.mjs`.

## Demo recordings

`scripts/record.mjs` drives the app in headless Chromium and writes an MP4 with the app's own audio. Frames come from the DevTools screencast, and audio is tapped from the page's AudioContext and media elements. Scenarios live in `scripts/scenarios.mjs`.

```bash
npx playwright-core install chromium   # once
npx vite --port 5180 --host 127.0.0.1 &
node scripts/record.mjs goose recordings/goose.mp4
```

Scenarios: `goose`, `letThereBeLight`, `nonsense`, `letThereBeLightGpx`, `practiceTools`, `altTuning`, `toneAB`, `featureTour`, `overnightTour`. Recordings use a dark colour scheme (`SCHEME=light` for light).

`scripts/compat.mjs <outDir> <files…>` checks files load, render and make sound, and saves a screenshot of each.

## Checks

```bash
npm run check                          # type-check + unit tests (vitest, run against demos/ and, if present, samples/)
node scripts/fuzz.mjs 60 1             # random-interaction fuzz test (PHONE=1 for a phone viewport)
node scripts/a11y-check.mjs            # axe-core accessibility audit
node tests/e2e/wait-mode.mjs /tmp      # wait mode with a synthesised microphone
node tests/e2e/dialogs.mjs             # dialogs take focus and close with Escape
```

## Known alphaTab 1.8.4 quirks worked around

- Subscribing to `api.midiLoaded` crashes the page (the worker synth's `loadedMidiInfo` getter recurses), so the song length is read from `playerPositionChanged` instead.
- A count-in while an embedded audio track plays locks up the player, so count-in is disabled in original-audio mode.
- `pause()` snaps the cursor back to the start of the bar, and calling it from inside a position event rewinds to the song start. Wait mode defers its pause and then moves the cursor onto the note.
- Tick-cache beat slices are relative to their bar's start.
- The audio output starts asynchronously; a pause or stop before it has started breaks the output. All transport requests go through one gate that waits for playback to start.
- Loading a sound bank by URL stalls silently on a network error, so banks are fetched by the app (with progress) and passed in as bytes, falling back to Basic MIDI.
