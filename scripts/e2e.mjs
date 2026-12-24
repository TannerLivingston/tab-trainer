// Browser tests: starts the dev server on :5180, runs each check in headless Chromium, then stops
// the server. Needs Chromium for Playwright once: npx playwright-core install chromium
//   npm run test:e2e
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const server = await createServer({ server: { port: 5180, host: '127.0.0.1', strictPort: true }, logLevel: 'warn' });
await server.listen();
const scratch = mkdtempSync(join(tmpdir(), 'tab-trainer-e2e-'));

const checks = [
  ['dialogs open, take focus and close', ['tests/e2e/dialogs.mjs']],
  ['the main window from the keyboard', ['tests/e2e/keyboard.mjs']],
  ['mute, solo and recordings leave the next song audible', ['tests/e2e/sound.mjs']],
  ['the microphone goes off when nothing uses it', ['tests/e2e/mic-release.mjs']],
  ['restoring a backup', ['tests/e2e/restore.mjs']],
  ['restoring a hostile backup runs nothing', ['tests/e2e/restore-hostile.mjs']],
  ['wait mode, single notes', ['tests/e2e/wait-mode.mjs', scratch, 'Ode']],
  ['wait mode, chords', ['tests/e2e/wait-mode.mjs', scratch, 'Greensleeves']],
  ['accessibility (axe-core)', ['scripts/a11y-check.mjs']],
  ['accessibility, chord sheet with numerals (axe-core)', ['scripts/a11y-check.mjs', 'http://127.0.0.1:5180/?file=Drop%20D&fretboard=1&chords=1']],
  ['practice: write a backing track and play it', ['tests/e2e/practice.mjs']],
  ['target-note game over a backing track, and the Target notes exercise', ['tests/e2e/target-game.mjs', scratch]],
  ['accessibility, practice exercise (axe-core)', ['scripts/a11y-check.mjs', 'http://127.0.0.1:5180/?practice=progression&fretboard=1&chords=1']],
  ['scales without a tab: the fretboard on its own and a scale workout', ['tests/e2e/scale-workout.mjs']],
  ['find the note with a synthesised mic', ['tests/e2e/note-drill.mjs']],
  ['one-minute changes with a synthesised mic', ['tests/e2e/changes.mjs']],
  ['richer chords: 7ths and 9ths, the voicing browser, picks in the exercise', ['tests/e2e/voicings.mjs']],
  ['licks, and call and response with a synthesised mic', ['tests/e2e/call-response.mjs']],
  ['review your solo with a synthesised mic', ['tests/e2e/solo-review.mjs']],
  ['daily routine: start, move on, reload, skip, swap, summary', ['tests/e2e/routine.mjs']],
];

const run = (args) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, args, { stdio: 'inherit' });
    child.on('exit', (code) => resolve(code ?? 1));
  });

let failed = 0;
for (const [name, args] of checks) {
  console.log(`\n▶ ${name}`);
  const code = await run(args);
  console.log(code ? `✗ ${name}` : `✓ ${name}`);
  if (code) failed++;
}
await server.close();
rmSync(scratch, { recursive: true, force: true });
console.log(`\n${checks.length - failed}/${checks.length} browser checks passed`);
process.exit(failed ? 1 : 0);
