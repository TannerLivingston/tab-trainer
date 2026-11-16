// End-to-end check of one-minute changes (roadmap #4) in the Practice dialog, with a synthesised
// microphone (needs the dev server on :5180; `npm run test:e2e` starts one).
//   node tests/e2e/changes.mjs
// The page's microphone is replaced by sawtooth "strings" the test strums: G and C back and forth
// for a whole minute, with a held chord, a wrong chord (D) and repeats mixed in. The count must
// come close to the real number of switches without ever going over it, and the minute must be
// logged with a personal best and remembered as a recent pair. Runs a little over a minute.
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => {
  let ac, bus;
  navigator.mediaDevices.getUserMedia = async () => {
    ac = new AudioContext();
    bus = ac.createGain();
    const lp = ac.createBiquadFilter();
    lp.frequency.value = 2500;
    const dest = ac.createMediaStreamDestination();
    bus.connect(lp).connect(dest);
    return dest.stream;
  };
  // A strum: each string a decaying sawtooth, 12 ms after the one below it.
  window.__strum = (midis, ms) => {
    const t0 = ac.currentTime;
    midis.forEach((m, i) => {
      const o = ac.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 440 * 2 ** ((m - 69) / 12);
      const g = ac.createGain();
      const t = t0 + i * 0.012;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.01, t + ms / 1000);
      o.connect(g).connect(bus);
      o.start(t);
      o.stop(t + ms / 1000 + 0.02);
    });
  };
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
};
const panel = () =>
  page.evaluate(() => ({
    count: +document.getElementById('cmCount').textContent,
    time: document.getElementById('cmTime').textContent,
    status: document.getElementById('cmStatus').textContent,
    start: document.getElementById('cmStart').textContent,
  }));

await page.goto('http://127.0.0.1:5180/');
await page.click('#tipsClose').catch(() => {});
await page.click('#emptySamples .practice-item');
await page.waitForSelector('#practiceModal:not([hidden])');
await page.selectOption('#pxFields select[data-field="type"]', 'changes');
await page.waitForSelector('#pxChanges:not([hidden])');
check((await page.locator('#cmPair .cm-card').count()) === 2, 'the dialog shows both chords as diagrams');
check((await page.textContent('#cmTitle')).includes('G ↔ C'), `the default pair is I and IV in G: “${await page.textContent('#cmTitle')}”`);

// Pick by name instead: Am and E, then back to the numerals.
await page.selectOption('#pxFields select[data-field="a"]', 'Am');
await page.selectOption('#pxFields select[data-field="b"]', 'E');
check((await page.textContent('#cmTitle')).includes('Am ↔ E'), 'chords can be picked by name');
await page.selectOption('#pxFields select[data-field="a"]', 'I');
await page.selectOption('#pxFields select[data-field="b"]', 'IV');

// Stopping early logs nothing. Start and stop from the keyboard.
await page.focus('#cmStart');
await page.keyboard.press('Enter');
await page.waitForFunction(() => document.getElementById('cmStart').textContent === 'Stop');
check(await page.isDisabled('#pxFields select[data-field="a"]'), 'the settings are locked during a round');
await page.keyboard.press('Enter');
check((await panel()).status.startsWith('Stopped') && !(await page.evaluate(() => localStorage['woodshed.changes'])), 'Stop ends the round without logging it');

// A whole minute: count-in, then strums 0.9 s apart.
const G = [43, 47, 50, 55, 59, 67];
const C = [48, 52, 55, 60, 64];
const D = [50, 57, 62, 66];
await page.click('#cmStart');
await page.waitForFunction(() => document.getElementById('cmStatus').textContent.startsWith('Go'), null, { timeout: 6000 });
const seq = [G, C, G, C, G, G, G, D, G, C];
while (seq.length < 80) seq.push(seq.length % 2 ? G : C);
const played = [];
const t0 = Date.now();
let midway = null;
for (const chord of seq) {
  if (Date.now() - t0 > 58500) break;
  await page.evaluate((c) => window.__strum(c, 900), chord);
  played.push(chord === G ? 'G' : chord === C ? 'C' : 'x');
  if (played.length === 30) {
    midway = await panel();
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    const axe = await page.evaluate(async () => (await axe.run({ exclude: [['#alphaTab']] }, { resultTypes: ['violations'] })).violations.map((v) => `${v.id} (${v.nodes.length})`));
    check(axe.length === 0, `axe-core: ${axe.length ? axe.join(', ') : 'no violations'} during a round`);
  }
  await page.waitForTimeout(Math.max(0, t0 + played.length * 900 - Date.now()));
}
await page.waitForFunction(() => document.getElementById('cmStart').textContent !== 'Stop', null, { timeout: 8000 }).catch(() => {});
let expected = 0;
let last = null;
for (const p of played) {
  if (p === 'x') continue;
  if (last && p !== last) expected++;
  last = p;
}
const end = await panel();
check(!!midway && midway.count > 0 && /^0:[0-5]\d$/.test(midway.time), `the countdown and count run live (${midway?.time}, ${midway?.count} changes)`);
check(end.count <= expected && end.count >= expected * 0.8, `counted ${end.count} clean changes for ${expected} real switches in ${played.length} strums (held, repeated and wrong chords don't count)`);
check(end.time === '0:00' && end.start === 'Start the minute', 'the minute ends by itself');
check(end.status.includes(`${end.count} changes in a minute`), `the result is announced: “${end.status}”`);
const log = await page.evaluate(() => JSON.parse(localStorage['woodshed.changes'] ?? '{}'));
const day = Object.values(log['C ↔ G'] ?? {})[0];
check(!!day && day.rounds === 1 && day.best === end.count, `practice log: ${JSON.stringify(log)}`);
check((await page.textContent('#cmBest')).includes(String(end.count)), `personal best shown: “${await page.textContent('#cmBest')}”`);
check((await page.textContent('#cmRecent')).includes('G ↔ C'), 'the pair is remembered as a recent pair');
const axeAfter = await page.evaluate(async () => (await axe.run({ exclude: [['#alphaTab']] }, { resultTypes: ['violations'] })).violations.map((v) => `${v.id} (${v.nodes.length})`));
check(axeAfter.length === 0, `axe-core: ${axeAfter.length ? axeAfter.join(', ') : 'no violations'} with the result and recent pairs showing`);

// Escape closes the dialog; Progress shows the minute.
await page.keyboard.press('Escape');
check(await page.isHidden('#practiceModal'), 'Escape closes the dialog');
await page.click('#goalRing');
await page.waitForSelector('#pgChangesTable');
check((await page.locator('#pgChangesTable tbody tr').count()) === 1 && (await page.locator('#pgChanges circle').count()) === 1, 'Progress charts and lists changes per minute for the pair');

console.log(`${errors.length} page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
