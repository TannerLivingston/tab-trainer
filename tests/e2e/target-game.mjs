// End-to-end check of the target-note game with a synthesised microphone (needs the dev server on
// :5180; `npm run test:e2e` starts one).
//   node tests/e2e/target-game.mjs <scratchDir>
// A I–IV backing track in C at 160 bpm, and a "mic" that keeps plucking C, which is a chord tone of
// both C and F but the 3rd of neither. So with chord tones as the target every change should be a
// hit, with 3rds only every change a miss, and the music should never stop. Also runs axe-core with
// the game's pill showing.
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const out = process.argv[2] ?? '.';

// Chromium loops the capture file, so a few seconds of plucks is a mic that never stops.
const sr = 48000;
const len = sr * 4;
const pcm = new Float32Array(len);
const pluck = (midi, start, vol) => {
  const f = 440 * 2 ** ((midi - 69) / 12), period = Math.round(sr / f);
  const ring = Float32Array.from({ length: period }, () => Math.random() * 2 - 1);
  for (let i = 0, p = 0; i < sr * 0.45 && start + i < len; i++, p = (p + 1) % period) {
    const v = ring[p];
    ring[p] = 0.996 * 0.5 * (ring[p] + ring[(p + 1) % period]);
    pcm[start + i] += v * vol * Math.min(1, (sr * 0.45 - i) / (sr * 0.05));
  }
};
for (let t = 0; t < 4; t += 0.25) pluck(60, Math.floor(sr * t), 0.5);
const buf = Buffer.alloc(44 + len * 2);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + len * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(len * 2, 40);
for (let i = 0; i < len; i++) buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(pcm[i] * 32767))), 44 + i * 2);
const wav = `${out}/target-game-mic.wav`;
writeFileSync(wav, buf);

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone'] });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
};

const id = `progression:${new URLSearchParams({ key: '0', mode: 'major', progression: 'I–IV', barsPerChord: '1', backing: 'rock', tempo: '160' })}`;
await page.goto(`http://127.0.0.1:5180/?practice=${encodeURIComponent(id)}&fretboard=1`);
await page.waitForFunction(() => window.api?.score?.tracks.length === 4 && api.isReadyForPlayback && api.tickCache, null, { timeout: 60000 });
await page.click('#tipsClose').catch(() => {});

// Chord tones are lit on a backing track without asking.
check((await page.getAttribute('#chordTonesBtn', 'aria-pressed')) === 'true' && (await page.locator('.fb-ct').count()) > 0, 'chord tones are lit on a backing track');

/** Play for a while and report the tally, and whether playback ever stood still. */
async function playFor(ms) {
  await page.keyboard.press('Space');
  let last = -1;
  let stalls = 0;
  for (let t = 0; t < ms; t += 250) {
    await page.waitForTimeout(250);
    const tick = await page.evaluate(() => api.tickPosition);
    // A loop wrap jumps back; standing still means it paused.
    if (t > 1000 && tick === last) stalls++;
    last = tick;
  }
  const tally = await page.evaluate(() => {
    const p = document.getElementById('waitPill');
    return { hits: Number(p.dataset.hits), misses: Number(p.dataset.misses), text: p.textContent };
  });
  await page.keyboard.press('Space');
  return { ...tally, stalls };
}

// W on a backing track (whose lead part is empty) plays the target-note game: any chord tone.
await page.keyboard.press('w');
await page.waitForSelector('#waitPill.show', { timeout: 5000 });
const tones = await playFor(8000);
console.log(`chord tones: ${tones.hits} hit, ${tones.misses} missed · “${tones.text}”`);
check(tones.hits >= 3 && tones.hits > tones.misses * 3, 'landing on C scores hits on C and F');
check(tones.stalls === 0, 'the backing keeps playing (no pauses)');

await page.screenshot({ path: `${out}/target-game.png` });
await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
const axe = await page.evaluate(async () => (await axe.run({ exclude: [['#alphaTab']] }, { resultTypes: ['violations'] })).violations.map((v) => `${v.id} (${v.nodes.length})`));
check(axe.length === 0, `axe-core: ${axe.length ? axe.join(', ') : 'no violations'} with the game running`);

// The harder setting, from the Display menu: only the 3rd counts, and C is the 3rd of neither.
await page.click('#displayBtn');
await page.click('#waitFor button[data-value="thirds"]');
await page.keyboard.press('Escape');
await page.waitForFunction(() => document.getElementById('waitPill').dataset.hits === '0', null, { timeout: 5000 });
const thirds = await playFor(6000);
console.log(`3rds only: ${thirds.hits} hit, ${thirds.misses} missed · “${thirds.text}”`);
check(thirds.misses >= 2 && thirds.hits === 0, 'with 3rds only, C misses');
check(/3rd of/.test(thirds.text), 'the pill names the 3rd to land on');

// Results go to the practice log, and the Progress view shows them.
const log = await page.evaluate(() => {
  const k = Object.keys(localStorage).find((x) => x.startsWith('woodshed.targets.'));
  return k ? Object.values(JSON.parse(localStorage[k]))[0] : null;
});
check(!!log && log.tones?.hits >= 3 && log.thirds?.misses >= 2, `practice log: ${JSON.stringify(log)}`);
await page.keyboard.press('w');
await page.keyboard.press('p');
await page.waitForSelector('#pgTargets');
check((await page.locator('#pgTargets tbody tr').count()) === 2, 'Progress shows a row per game played today');
await page.keyboard.press('Escape');

// The Target notes exercise, from the Exercises dialog: the same backing, opened with the game on.
// Its own "Land on" setting counts, not the Display menu's (still on 3rds from above), so C hits.
await page.click('#libraryBtn');
await page.evaluate(() => document.querySelector('#libraryMenu .practice-item').click());
await page.waitForSelector('#practiceModal:not([hidden])');
await page.click('#pxTypes [data-type=targets]');
check((await page.inputValue('#px-aim')) === 'tones', 'Target notes is listed, aiming at any chord tone');
await page.selectOption('#px-key', '0:major');
await page.fill('#px-progression', 'I–IV');
await page.selectOption('#px-barsPerChord', '1');
await page.fill('#px-tempo', '160');
await page.dispatchEvent('#px-tempo', 'change');
await page.click('#pxCreate');
await page.waitForFunction(() => /^Target notes: I–IV in C major/.test(api.score?.title ?? '') && api.isReadyForPlayback, null, { timeout: 60000 });
await page.waitForSelector('#waitPill.show', { timeout: 10000 });
check(await page.evaluate(() => document.getElementById('waitBtn').classList.contains('on')), 'the game is on as the exercise opens, without pressing W');
const exercise = await playFor(8000);
console.log(`Target notes exercise: ${exercise.hits} hit, ${exercise.misses} missed · “${exercise.text}”`);
check(exercise.hits >= 3 && exercise.hits > exercise.misses * 3, 'the exercise’s own aim (chord tones) counts: C hits on C and F');
check(exercise.stalls === 0, 'the band keeps playing');

console.log(`${errors.length} page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
