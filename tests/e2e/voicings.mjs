// Richer chords (roadmap #16): the key's chords as 7ths, the voicing browser on a chord card (by
// keyboard), the pick carried into the written exercise and its chord sheet, browsing on the chord
// sheet rewrites the exercise, a fallback note, and one-minute changes with a colour chord. Runs
// axe-core on the dialog, dark and light. Needs the dev server on :5180.
//   node tests/e2e/voicings.mjs
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://127.0.0.1:5180/');
await page.click('#tipsClose').catch(() => {});
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
};
const cards = (host) =>
  page.evaluate(
    (host) =>
      [...document.querySelectorAll(`${host} .chord-card`)].map((c) => ({
        name: c.querySelector('.chord-name').textContent,
        count: c.querySelector('.cv-count')?.textContent ?? '',
        note: c.querySelector('.chord-note')?.textContent ?? '',
        dots: c.querySelectorAll('svg .cd-dot').length,
        svg: c.querySelector('svg').innerHTML.length,
      })),
    host,
  );
const axeOn = async (selector) => {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  return page.evaluate(async (sel) => (await axe.run(sel, { resultTypes: ['violations'] })).violations.map((v) => `${v.id} (${v.nodes.length})`), selector);
};

await page.click('#libraryBtn');
await page.click('#libraryMenu .practice-item');
await page.waitForSelector('#practiceModal:not([hidden])');
await page.fill('#px-progression', 'Imaj7–IVmaj7');

// Triads / 7ths / 9ths.
await page.click('#pxKeySet button[data-value="sevenths"]');
let key = await cards('#pxChords');
check(key.map((c) => c.name).join(' ') === 'Gmaj7 Am7 Bm7 Cmaj7 D7 Em7 F♯m7♭5', `7ths: ${key.map((c) => c.name).join(' ')}`);
check(key.every((c) => /^\d+\/\d+$/.test(c.count)), `each card has a voicing browser (${key[0].count})`);
await page.click('#pxKeySet button[data-value="ninths"]');
key = await cards('#pxChords');
check(key[0].name === 'Gmaj9' && key[4].name === 'D9', `9ths: ${key.map((c) => c.name).join(' ')}`);
await page.click('#pxKeySet button[data-value="sevenths"]');

// Step Gmaj7 to its next voicing with the keyboard; focus stays on the button.
const before = (await cards('#pxChords'))[0];
await page.focus('#pxChords .chord-card:first-child button[aria-label="Next voicing of Gmaj7"]');
await page.keyboard.press('Enter');
await page.waitForFunction((c) => document.querySelector('#pxChords .chord-card .cv-count').textContent !== c, before.count);
const after = (await cards('#pxChords'))[0];
check(after.count.startsWith('2/') && after.svg !== before.svg, `Next steps to another voicing: ${before.count} → ${after.count}`);
check(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Next voicing of Gmaj7'), 'focus stays on the Next button');
// Once more, then back with Previous (the button before it).
await page.keyboard.press('Enter');
await page.waitForFunction(() => document.querySelector('#pxChords .chord-card .cv-count').textContent.startsWith('3/'));
await page.keyboard.press('Shift+Tab');
await page.keyboard.press('Enter');
const back = (await cards('#pxChords'))[0];
check(back.count === after.count, `Previous goes back: ${back.count}`);

// axe-core on the dialog with the browser and notes, dark and light.
await page.selectOption('#px-voicing', 'drop2');
await page.click('#pxKeySet button[data-value="ninths"]');
key = await cards('#pxChords');
check(key.some((c) => /no drop-2 shape/.test(c.note)), `a style without the chord says so: “${key.find((c) => c.note)?.note}”`);
for (const scheme of ['dark', 'light']) {
  await page.emulateMedia({ colorScheme: scheme });
  await page.waitForTimeout(300);
  const v = await axeOn('#practiceModal');
  check(v.length === 0, `axe-core (${scheme}): ${v.length ? v.join(', ') : 'no violations'} in the dialog`);
}
await page.emulateMedia({ colorScheme: 'dark' });
await page.selectOption('#px-voicing', 'open');
await page.click('#pxKeySet button[data-value="sevenths"]');
const picked = (await cards('#pxChords'))[0];
check(picked.count === after.count, `the pick survives a change of style and back (${picked.count})`);

// Write it: the part uses the picked Gmaj7, and the chord sheet shows the same voicing.
await page.click('#pxCreate');
await page.waitForFunction(() => window.api?.score?.title?.startsWith('Imaj7') && api.isReadyForPlayback, null, { timeout: 60000 });
const id = await page.evaluate(() => JSON.parse(localStorage.getItem('woodshed.prefs')).practice);
check(/shapes=7%3Amaj7%3D/.test(id), `the exercise keeps the pick: ${decodeURIComponent(id)}`);
await page.keyboard.press('k');
await page.waitForSelector('#chordsStrip .chord-card .cv-count');
let sheet = await cards('#chordsStrip');
check(sheet[0].name === 'Gmaj7' && sheet[0].count === after.count, `chord sheet: ${sheet.map((c) => `${c.name} ${c.count}`).join(', ')}`);

// Stepping on the chord sheet writes the exercise again with the new voicing.
const score = await page.evaluate(() => api.score);
const songKeyBefore = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('woodshed.song.practice')).join());
await page.click('#chordsStrip .chord-card:nth-child(2) button[aria-label="Next voicing of Cmaj7"]');
await page.waitForFunction((n) => window.api?.score && api.score.title && api.isReadyForPlayback && document.querySelector('#chordsStrip .chord-card:nth-child(2) .cv-count')?.textContent !== n, sheet[1].count, { timeout: 60000 });
sheet = await cards('#chordsStrip');
const rewritten = await page.evaluate((old) => api.score !== old, score);
check(rewritten && sheet[1].count.startsWith('2/'), `the sheet's Next rewrites the exercise: Cmaj7 ${sheet[1].count}`);
const id2 = await page.evaluate(() => JSON.parse(localStorage.getItem('woodshed.prefs')).practice);
check(/shapes=0%3Amaj7%3D.*7%3Amaj7%3D|shapes=0%3Amaj7%3D[^&]*%2C7%3Amaj7/.test(id2), `both picks kept: ${decodeURIComponent(id2).match(/shapes=[^&]*/)?.[0]}`);
const songKeyAfter = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('woodshed.song.practice')).join());
check(songKeyAfter === songKeyBefore, 'its saved state stays under the same song (picks are not part of the log key)');

// One-minute changes with a colour chord: its browser steps too.
await page.click('#libraryBtn');
await page.click('#libraryMenu .practice-item');
await page.waitForSelector('#practiceModal:not([hidden])');
await page.click('#pxTypes [data-type=changes]');
await page.selectOption('#px-a', 'D/F♯');
await page.selectOption('#px-b', 'Cadd9');
let pair = await cards('#cmPair');
check(pair.map((c) => c.name).join(' ') === 'D/F♯ Cadd9', `changes pair: ${pair.map((c) => `${c.name} ${c.count}`).join(', ')}`);
await page.click('#cmPair .chord-card:nth-child(2) button[aria-label="Next voicing of Cadd9"]');
pair = await cards('#cmPair');
check(pair[1].count.startsWith('2/'), `changes: Cadd9 steps to ${pair[1].count}`);
check(await page.evaluate(() => document.getElementById('cmTitle').textContent === 'One minute: D/F♯ ↔ Cadd9'), 'the pair keeps its name');

console.log(`${errors.length} page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
