// End-to-end check of find the note (roadmap #7) on the fretboard on its own, with a synthesised
// microphone (needs the dev server on :5180; `npm run test:e2e` starts one).
//   node tests/e2e/note-drill.mjs
// The page's microphone is replaced by an oscillator the test plays: it reads what the drill asks
// for (the bar's data-targets) and plays those pitches, plus a wrong note. Every question should
// be answered, found notes marked on the neck, the wrong note counted, and the results logged.
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
// A "guitar" on the mic: a filtered sawtooth at whatever pitch the test asks for.
await ctx.addInitScript(() => {
  let osc, gain, ac;
  navigator.mediaDevices.getUserMedia = async () => {
    ac = new AudioContext();
    osc = ac.createOscillator();
    osc.type = 'sawtooth';
    const lp = ac.createBiquadFilter();
    lp.frequency.value = 1800;
    gain = ac.createGain();
    gain.gain.value = 0;
    const dest = ac.createMediaStreamDestination();
    osc.connect(lp).connect(gain).connect(dest);
    osc.start();
    return dest.stream;
  };
  window.__play = async (midi, ms = 450) => {
    osc.frequency.setValueAtTime(440 * 2 ** ((midi - 69) / 12), ac.currentTime);
    gain.gain.setTargetAtTime(0.4, ac.currentTime, 0.005);
    await new Promise((r) => setTimeout(r, ms));
    gain.gain.setTargetAtTime(0, ac.currentTime, 0.005);
    await new Promise((r) => setTimeout(r, 200));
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
const bar = () =>
  page.evaluate(() => {
    const d = document.getElementById('fbDrill').dataset;
    return { targets: d.targets ? d.targets.split(',').map(Number) : [], need: d.need, asked: +d.asked, found: +d.found, wrong: +d.wrong, solved: +d.solved, ask: document.getElementById('drillAsk').textContent };
  });

// No song: the empty screen's "Fretboard and scales" shows a scale to explore.
await page.goto('http://127.0.0.1:5180/');
await page.click('#tipsClose').catch(() => {});
await page.click('#emptySamples .scales-item');
await page.waitForSelector('.fb-sc');
check((await page.inputValue('#scalePos')) === 'box:0', 'the fretboard on its own shows A minor pentatonic, box 1');

await page.click('#drillBtn');
await page.waitForSelector('#fbDrill:not([hidden])');
await page.waitForFunction(() => document.getElementById('fbDrill').dataset.targets);
check((await page.getAttribute('#drillBtn', 'aria-pressed')) === 'true', 'Find the note is on');
check(await page.evaluate(() => {
  const spots = [...document.querySelectorAll('.fb-scale .fb-sc')];
  return spots.length > 0 && spots.every((g) => getComputedStyle(g.querySelector('text')).display === 'none') && new Set(spots.map((g) => getComputedStyle(g.querySelector('circle')).fill)).size === 1;
}), 'the scale is plain rings, without names or roots, so it does not give the answers away');

// A wrong note first: a semitone above the first answer.
let q = await bar();
await page.evaluate((m) => window.__play(m), q.targets[0] + 1);
await page.waitForFunction(() => +document.getElementById('fbDrill').dataset.wrong > 0, null, { timeout: 4000 }).catch(() => {});
check((await bar()).wrong === 1, `a wrong note counts against you: “${(await bar()).ask}”`);

// Answer four questions by playing what they ask for.
let marked = 0;
for (let i = 0; i < 4; i++) {
  q = await bar();
  console.log(`     asked: ${q.ask} → playing ${q.need === 'one' ? q.targets[0] : q.targets.join(' ')}`);
  for (const m of q.need === 'one' ? q.targets.slice(0, 1) : q.targets) {
    await page.evaluate((m) => window.__play(m), m);
    marked = Math.max(marked, await page.locator('.fb-found').count());
  }
  await page.waitForFunction((n) => +document.getElementById('fbDrill').dataset.solved > n, i, { timeout: 4000 }).catch(() => {});
  await page.waitForFunction((n) => +document.getElementById('fbDrill').dataset.asked > n, q.asked, { timeout: 4000 }).catch(() => {});
}
const after = await bar();
check(after.solved === 4, `answered ${after.solved} of 4 questions from the mic (${after.found} notes found, ${after.wrong} wrong)`);
check(marked > 0, `found notes are marked on the neck (${marked} spots)`);

await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
const axe = await page.evaluate(async () => (await axe.run({ exclude: [['#alphaTab']] }, { resultTypes: ['violations'] })).violations.map((v) => `${v.id} (${v.nodes.length})`));
check(axe.length === 0, `axe-core: ${axe.length ? axe.join(', ') : 'no violations'} with the drill running`);

// Skip shows where the answers were.
await page.click('#drillSkip');
check((await page.locator('.fb-missed').count()) > 0, 'Skip shows where the answers are');

const log = await page.evaluate(() => Object.values(JSON.parse(localStorage['woodshed.drills'] ?? '{}'))[0] ?? null);
check(!!log && log.solved >= 4 && log.wrong >= 1 && log.asked >= 5, `practice log: ${JSON.stringify(log)}`);

// Stop: the bar goes and the scale comes back.
await page.click('#drillBtn');
check((await page.isHidden('#fbDrill')) && (await page.locator('.fb-found, .fb-missed').count()) === 0, 'stopping clears the drill');
await page.keyboard.press('p');
await page.waitForSelector('#pgDrills');
check((await page.locator('#pgDrills tbody tr').count()) === 1, 'Progress shows find-the-note accuracy');

console.log(`${errors.length} page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
