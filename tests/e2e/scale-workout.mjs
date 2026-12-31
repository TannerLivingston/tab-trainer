// Scales without a tab (roadmap #5, #6): the fretboard on its own, then a scale workout written
// from the Practice dialog and played with the speed trainer and wait mode (needs the dev server
// on :5180; `npm run test:e2e` starts one). Runs axe-core on the empty screen with the fretboard.
//   node tests/e2e/scale-workout.mjs
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone'] });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
};

// #5: no song, and the fretboard shows a scale you can step through.
await page.goto('http://127.0.0.1:5180/');
await page.click('#tipsClose').catch(() => {});
await page.click('#emptySamples .scales-item');
await page.waitForSelector('.fb-sc');
const box = async () => ({ pos: await page.inputValue('#scalePos'), dots: await page.locator('.fb-sc').count() });
const b1 = await box();
await page.click('#scaleNext');
const b2 = await box();
check(b1.pos === 'box:0' && b2.pos === 'box:1' && b1.dots === 12 && b2.dots === 12, `steps from box 1 to box 2 (${b1.dots} and ${b2.dots} notes)`);
await page.selectOption('#scaleType', 'major');
const shapes = await page.evaluate(() => [...document.querySelectorAll('#scalePos optgroup')].map((g) => `${g.label}: ${g.children.length}`).join(', '));
check(shapes === 'CAGED shapes: 5, 3 notes per string: 7' && (await page.inputValue('#scalePos')) === 'caged:1', `a major scale has ${shapes}; box 2 became the D shape`);
await page.locator('.fb-cell').nth(5).click();
check((await page.locator('.fb-tap').count()) === 1, 'clicking a note plays it');
await page.reload();
await page.waitForSelector('.fb-sc');
check((await page.inputValue('#scaleType')) === 'major' && (await page.inputValue('#scalePos')) === 'caged:1', 'the scale and shape are remembered');

await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
const axe = await page.evaluate(async () => (await axe.run({ exclude: [['#alphaTab']] }, { resultTypes: ['violations'] })).violations.map((v) => `${v.id} (${v.nodes.length})`));
check(axe.length === 0, `axe-core: ${axe.length ? axe.join(', ') : 'no violations'} on the fretboard with no song`);

// #6: Practice → Scale workout: A major, D shape, groups of 4.
await page.click('#emptySamples .practice-item');
await page.waitForSelector('#practiceModal:not([hidden])');
await page.click('#pxTypes [data-type=scales]');
await page.selectOption('#px-scale', 'major');
check((await page.inputValue('#px-position')) === 'caged:1', 'positions follow the scale (box 1 → E shape)');
await page.selectOption('#px-position', 'caged:2');
await page.selectOption('#px-pattern', 'fours');
await page.fill('#px-tempo', '200');
await page.click('#pxCreate');
await page.waitForFunction(() => window.api?.score?.title.includes('groups of 4') && api.isReadyForPlayback, null, { timeout: 60000 });
const song = await page.evaluate(() => {
  const staff = api.score.tracks[0].staves[0];
  const notes = staff.bars.flatMap((b) => b.voices[0].beats.flatMap((x) => x.notes.map((n) => n.fret)));
  return { title: api.score.title, sub: api.score.subTitle, tracks: api.score.tracks.length, lo: Math.min(...notes), hi: Math.max(...notes), count: notes.length };
});
check(song.title === 'A major, groups of 4' && song.tracks === 1, `wrote “${song.title}” (${song.sub})`);
check(song.lo >= 6 && song.hi <= 10 && song.count > 40, `${song.count} notes, all in frets ${song.lo}–${song.hi} of the D shape`);
check((await page.inputValue('#scalePos')) === 'caged:1' && (await page.inputValue('#scaleRoot')) === '9', 'the fretboard shows the D shape of A major');

// The speed trainer raises the tempo on each pass of a one-bar loop.
await page.click('#trainerBtn');
await page.keyboard.press('Escape');
await page.keyboard.press('1');
await page.click('#playBtn');
await page.waitForTimeout(5500);
await page.click('#playBtn');
const label = await page.textContent('#trainerBtn span');
check(/^(6[5-9]|[7-9]\d)% → 100%$/.test(label), `the speed trainer speeds up each pass (${label})`);
await page.click('#trainerBtn');

// Wait mode waits for the first note of the workout.
await page.keyboard.press('Home');
await page.keyboard.press('w');
await page.waitForSelector('#waitPill.show', { timeout: 5000 });
await page.click('#playBtn');
await page.waitForFunction(() => document.getElementById('waitPill').classList.contains('waiting'), null, { timeout: 8000 }).catch(() => {});
check(/Your turn: .* string \d, fret \d+/.test(await page.textContent('#waitPill')), `wait mode asks for the notes: “${(await page.textContent('#waitPill')).slice(0, 60)}”`);
await page.keyboard.press('w');

console.log(`${errors.length} page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
