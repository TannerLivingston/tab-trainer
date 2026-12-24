// Restoring a backup asks first, saves a copy of what's here, and changes nothing if it can't
// finish (needs the dev server on :5180; `npm run test:e2e` starts one).
//   node tests/e2e/restore.mjs
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
};
await page.goto('http://127.0.0.1:5180/?file=Ode');
await page.waitForFunction(() => window.api?.score, null, { timeout: 60000 });
await page.waitForTimeout(1500);

const LOG = 'woodshed.log';
const log = () => page.evaluate((k) => localStorage.getItem(k), LOG);
const backup = (extra = {}) =>
  JSON.stringify({ app: 'woodshed', version: 1, exportedAt: '2026-11-03T12:00:00.000Z', data: { [LOG]: '{"days":{"2026-11-03":{"total":60}},"titles":{}}', 'woodshed.song.x': '{"speed":70}', ...extra } });
const choose = async (text) => {
  await page.setInputFiles('#restoreInput', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await page.waitForTimeout(300);
};
const mine = '{"days":{},"titles":{"mine":"Mine"}}';
await page.evaluate(([k, v]) => localStorage.setItem(k, v), [LOG, mine]);

await choose('not a backup');
check((await page.textContent('.toast-text')).includes("isn't a Tab Trainer backup file") && !(await page.isVisible('#restoreModal')), 'a file that is not a backup is refused in plain words');

await choose(backup());
check((await page.isVisible('#restoreModal')) && /November.*2026|2026.*November/.test(await page.textContent('#restoreWhat')) && /1 song\b/.test(await page.textContent('#restoreWhat')), 'a backup is described before anything happens');
check((await log()) === mine, 'and nothing has changed yet');
await page.keyboard.press('Escape');
check(!(await page.isVisible('#restoreModal')) && (await log()) === mine, 'Escape leaves everything as it was');

await choose(backup({ 'woodshed.song.huge': JSON.stringify({ sections: [{ bar: 0, name: 'x'.repeat(6_000_000) }] }) }));
await page.uncheck('#restoreCopy');
await page.click('#restoreGo');
await page.waitForTimeout(400);
check((await page.textContent('.toast-text')).includes('Nothing was changed') && (await log()) === mine && !(await page.evaluate(() => localStorage.getItem('woodshed.song.x'))), 'a backup too big for the browser changes nothing');
await page.keyboard.press(']');
await page.waitForTimeout(600);
check(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('woodshed.song.') && JSON.parse(localStorage[k]).speed === 105)), 'and the app goes on saving');

await choose(backup());
const [download] = await Promise.all([page.waitForEvent('download'), page.click('#restoreGo')]);
const copy = JSON.parse(readFileSync(await download.path(), 'utf8'));
check(copy.app === 'woodshed' && copy.data[LOG].includes('Mine'), 'restoring saves a copy of what was here first');
await page.waitForEvent('load', { timeout: 10000 });
check((await log()).includes('2026-11-03') && (await page.evaluate(() => localStorage.getItem('woodshed.song.x'))) === '{"speed":70}', 'then the backup is in place after the reload');

check(!errors.length, `${errors.length} page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
await browser.close();
process.exit(failed ? 1 : 0);
