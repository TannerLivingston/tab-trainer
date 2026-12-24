// A backup file from anyone is safe to restore: HTML hidden in every value and key it can hold never
// runs, and the good parts still come back (needs the dev server on :5180; `npm run test:e2e` starts one).
//   node tests/e2e/restore-hostile.mjs
import { chromium } from 'playwright-core';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
};
const url = 'http://127.0.0.1:5180/?file=Ode';
const ready = () => page.waitForFunction(() => window.api?.score && !document.getElementById('loading').classList.contains('show'), null, { timeout: 60000 });
await page.goto(url);
await ready();
await page.keyboard.press(']'); // saves the song, so its key is known
await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('woodshed.song.')));
const song = await page.evaluate(() => Object.keys(localStorage).find((k) => k.startsWith('woodshed.song.')));

const x = (n) => `<img src=x onerror="(window.ran??=[]).push('${n}')">`;
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const days = (n, good) => ({ [today]: Object.fromEntries(Object.keys(good).map((k) => [k, x(`${n}.${k}`)])), [`2099-01-01${x(`${n} day`)}`]: good });
const review = (over) => ({ at: 1, scale: x('scale'), notes: 9, inScale: 5, strong: 4, strongTones: 2, unused: [x('unused')], shape: '', observations: [x('obs')], heat: [{ string: 0, fret: 3, count: 2 }], exact: false, ...over });
const step = { slot: 'scales', use: 'scales', minutes: 5, status: 'todo', elapsed: 0, base: 0, since: 0, before: {}, result: '' };
const data = {
  [song]: {
    speed: 70,
    loops: [{ start: 0, end: x('loop'), name: 'Bad' }, { start: 0, end: 3, name: `Good${x('loop name')}` }],
    notes: [{ id: 'a', bar: [x('note bar')], text: 'Bad' }, { id: 'b', bar: 1, text: `Good${x('note text')}` }],
    sections: [{ bar: 2, name: `Good${x('section')}` }],
  },
  [`woodshed.passages.${song}`]: { '0-3': days('passage', { best: 80, passes: 2 }), [`0-1${x('range')}`]: { [today]: { best: 80, passes: 1 } }, '1-2': { [today]: { best: 75, passes: 4 } } },
  [`woodshed.targets.${song}`]: { [today]: { tones: { hits: x('hits'), misses: 1, best: x('best') } } },
  [`woodshed.solos.${song}`]: [review({}), review({ notes: x('solo notes') }), review({ heat: [{ string: 0, fret: 3, count: x('heat') }] })],
  'woodshed.log': { days: { [today]: { [song]: x('minutes'), other: 60000 } }, titles: { [song]: x('title') } },
  'woodshed.drills': days('drills', { asked: 1, solved: 1, found: 1, wrong: 0 }),
  'woodshed.echoes': days('echoes', { rounds: 1, echoed: 1, notes: 1, of: 1, wrong: 0 }),
  'woodshed.solos': days('solos', { takes: 1, notes: 1, inScale: 1, strong: 1, strongTones: 1 }),
  'woodshed.changes': { [`C ↔ G${x('pair')}`]: days('changes', { rounds: 1, best: 9, total: 9 }), 'C ↔ F': { [today]: { rounds: 1, best: 21, total: 21 } } },
  'woodshed.routine': { date: today, key: { tonic: 0, mode: 'major' }, steps: [{ ...step, status: `todo">${x('status')}` }], current: 0, running: false, tickAt: 0, auto: true },
};
const text = JSON.stringify({ app: 'woodshed', version: 1, exportedAt: x('date'), data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, JSON.stringify(v)])) });
await page.setInputFiles('#restoreInput', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });
if (await page.waitForSelector('#restoreModal:not([hidden])', { timeout: 3000 }).catch(() => null)) {
  check((await page.textContent('#restoreWhat')).includes('damaged'), 'the dialog says that parts of the file will be left out');
  await page.uncheck('#restoreCopy');
  await Promise.all([page.waitForEvent('load', { timeout: 10000 }), page.click('#restoreGo')]);
}
await page.goto(url);
await ready();
await page.waitForTimeout(800);

// Look at everything that shows saved data.
const shown = async (sel) => (await page.locator(sel).allTextContents()).join(' ');
const loops = await shown('#savedLoops .sl-name');
const notes = await shown('.bar-note .bn-text');
check(loops.startsWith('Good<img') && notes.startsWith('Good<img'), 'good loops and notes come back, their names shown as plain text');
await page.keyboard.press('p');
await page.waitForSelector('#progressModal:not([hidden])');
const tables = await shown('#progressModal table');
check(tables.includes('75%') && tables.includes('C ↔ F'), 'Progress still shows the passages and chord changes that were fine');
for (const hit of await page.locator('#progressModal .pg-hit').all()) await hit.dispatchEvent('pointerenter');
await page.keyboard.press('Escape');
await page.evaluate(async () => (await import('/src/app/solo.ts')).setSoloModal(true));
check((await page.locator('#soloStats').count()) === 1 && (await page.locator('#soloTake option').count()) !== 3, 'a good solo review opens, without the one whose numbers were not numbers');
await page.evaluate(async () => {
  (await import('/src/app/solo.ts')).setSoloModal(false);
  (await import('/src/app/routine.ts')).show(true);
});
await page.waitForTimeout(500);
const ran = await page.evaluate(() => window.ran ?? []);
check(!ran.length, `nothing hidden in the backup ran${ran.length ? `: ${[...new Set(ran)].join(', ')}` : ''}`);
check((await page.locator('img[src="x"]').count()) === 0, 'and none of it became part of the page');
check(!errors.length, `${errors.length} page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
await browser.close();
process.exit(failed ? 1 : 0);
