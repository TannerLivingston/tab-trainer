// Practice: open the dialog from the Songs list, pick a backing style, write the exercise and play
// it (needs the dev server on :5180; `npm run test:e2e` starts one). Also runs axe-core on the
// dialog.
//   node tests/e2e/practice.mjs
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://127.0.0.1:5180/');
await page.click('#tipsClose').catch(() => {});
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
};

// Songs → Exercises… opens the dialog with focus inside it.
await page.click('#libraryBtn');
await page.click('#libraryMenu .practice-item');
await page.waitForSelector('#practiceModal:not([hidden])');
check(await page.evaluate(() => document.getElementById('practiceModal').contains(document.activeElement)), 'dialog opens from the Songs list and takes focus');
check((await page.locator('#pxChords .chord-card').count()) === 7, 'shows the seven chords of the key');

// axe-core on the open dialog (once its fade-in has finished).
await page.waitForTimeout(400);
await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
const axe = await page.evaluate(async () => (await axe.run('#practiceModal', { resultTypes: ['violations'] })).violations.map((v) => `${v.id} (${v.nodes.length})`));
check(axe.length === 0, `axe-core: ${axe.length ? axe.join(', ') : 'no violations'} in the dialog`);

// An unreadable numeral is caught before anything is written.
await page.fill('#px-progression', 'I–Q–IV');
check(await page.isDisabled('#pxCreate'), `bad numerals are reported: “${await page.textContent('#pxProblem')}”`);

// A blues backing track in A.
await page.selectOption('#px-preset', 'blues');
await page.selectOption('#px-key', '9:major');
await page.selectOption('#px-backing', 'blues');
check((await page.inputValue('#px-strum')) === 'shuffle', 'a backing style sets its strum');
await page.click('#pxCreate');
await page.waitForFunction(() => window.api?.score?.tracks.length === 4 && api.isReadyForPlayback, null, { timeout: 60000 });
const song = await page.evaluate(() => ({
  title: api.score.title,
  tracks: api.score.tracks.map((t) => t.name),
  bars: api.score.masterBars.length,
  closed: document.getElementById('practiceModal').hidden,
  loop: !!api.playbackRange && document.getElementById('loopBtn').classList.contains('on'),
}));
check(song.closed && song.title === '12-bar blues in A major', `wrote "${song.title}"`);
check(song.tracks.join() === 'Lead (you),Rhythm guitar,Bass,Drums' && song.bars === 12, `tracks: ${song.tracks.join(', ')}; ${song.bars} bars`);
check(song.loop, 'loops the whole exercise');

// The chord sheet labels the chords with numerals in the exercise's key.
await page.keyboard.press('k');
await page.waitForSelector('#chordsStrip .chord-card');
const sheet = await page.evaluate(() => [...document.querySelectorAll('#chordsStrip .chord-card')].map((c) => `${c.querySelector('.chord-name').textContent}=${c.querySelector('.chord-numeral').textContent}`).join(' '));
check(sheet === 'A7=I7 D7=IV7 E7=V7', `chord sheet: ${sheet}`);

// It plays.
await page.click('#playBtn');
await page.waitForTimeout(2500);
const tick = await page.evaluate(() => api.tickPosition);
check(tick > 0, `playback moves (tick ${tick})`);
await page.keyboard.press(' ');

// Escape closes the dialog.
await page.click('#libraryBtn');
await page.click('#libraryMenu .practice-item');
await page.waitForSelector('#practiceModal:not([hidden])');
check((await page.inputValue('#px-backing')) === 'blues', 'reopens with the open exercise’s settings');
await page.keyboard.press('Escape');
check(await page.isHidden('#practiceModal'), 'Escape closes the dialog');

console.log(`${errors.length} page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
