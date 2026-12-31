// Licks (roadmap #13) and call and response (#12), end to end with a synthesised microphone (needs
// the dev server on :5180; `npm run test:e2e` starts one).
//   node tests/e2e/call-response.mjs
// Writes a licks exercise from the Practice dialog, then a call-and-response exercise, turns on
// wait mode and plays. The page's microphone is replaced by an oscillator the test plays: in each
// gap it reads the call's notes from the wait pill (data-expect) and answers: round 1 right, round
// 2 with a wrong note, round 3 right but starting late and spread out, round 4 not at all. Two
// echoes should count, two shouldn't, and the results should reach Progress.
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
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
  window.__play = async (midi, ms = 170) => {
    osc.frequency.setValueAtTime(440 * 2 ** ((midi - 69) / 12), ac.currentTime);
    gain.gain.setTargetAtTime(0.4, ac.currentTime, 0.005);
    await new Promise((r) => setTimeout(r, ms));
    gain.gain.setTargetAtTime(0, ac.currentTime, 0.005);
    await new Promise((r) => setTimeout(r, 50));
  };
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => {
  errors.push(e.message);
  console.log(`     page error: ${e.stack}`);
});
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
};
await page.addInitScript(() => localStorage.clear());
await page.goto('http://127.0.0.1:5180/');
await page.click('#tipsClose').catch(() => {});
await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
const axeOn = (sel) => page.evaluate(async (sel) => (await axe.run(sel ? sel : { exclude: [['#alphaTab']] }, { resultTypes: ['violations'] })).violations.map((v) => `${v.id} (${v.nodes.length})`), sel);

async function openPractice(type) {
  await page.click('#libraryBtn');
  await page.click('#libraryMenu .practice-item');
  await page.waitForSelector('#practiceModal:not([hidden])');
  await page.click(`#pxTypes [data-type=${type}]`);
  await page.waitForTimeout(400);
}

// Licks: every minor pentatonic lick in E, box 2, over a 12-bar blues.
await openPractice('licks');
await page.selectOption('#px-root', '4');
await page.selectOption('#px-position', 'box:2');
check((await page.locator('#px-lick option').count()) >= 7, 'the lick picker lists the scale’s licks');
let axe = await axeOn('#practiceModal');
check(axe.length === 0, `axe-core: ${axe.length ? axe.join(', ') : 'no violations'} in the dialog with licks`);
await page.click('#pxCreate');
await page.waitForFunction(() => window.api?.score?.tracks.length === 4 && api.isReadyForPlayback, null, { timeout: 60000 });
const licks = await page.evaluate(() => ({
  title: api.score.title,
  tracks: api.score.tracks.map((t) => t.name).join(),
  bars: api.score.masterBars.length,
  frets: [...new Set(api.score.tracks[0].staves[0].bars.flatMap((b) => b.voices[0].beats.flatMap((x) => x.notes.map((n) => n.fret))))].sort((a, b) => a - b),
}));
check(licks.title === 'E minor pentatonic licks' && licks.tracks === 'Lead,Rhythm guitar,Bass,Drums' && licks.bars % 12 === 0, `wrote “${licks.title}”: ${licks.tracks}, ${licks.bars} bars`);
check(licks.frets[0] >= 2 && licks.frets[licks.frets.length - 1] <= 6, `the licks stay in box 2 (frets ${licks.frets.join(' ')})`);

// Call and response in A minor pentatonic, one-bar licks over a rock vamp at 80 bpm.
await openPractice('callResponse');
await page.fill('#px-tempo', '80');
await page.dispatchEvent('#px-tempo', 'change');
axe = await axeOn('#practiceModal');
check(axe.length === 0, `axe-core: ${axe.length ? axe.join(', ') : 'no violations'} in the dialog with call and response`);
await page.click('#pxCreate');
await page.waitForFunction(() => window.api?.score?.title.startsWith('Call and response') && api.isReadyForPlayback && api.tickCache, null, { timeout: 60000 });
const song = await page.evaluate(() => ({ title: api.score.title, tracks: api.score.tracks.map((t) => t.name).join(), bars: api.score.masterBars.length }));
check(song.tracks === 'Call,Rhythm guitar,Bass,Drums' && song.bars === 8, `wrote “${song.title}”: ${song.tracks}, ${song.bars} bars`);

await page.keyboard.press('w');
await page.waitForSelector('#waitPill.show', { timeout: 5000 });
check(/Listen/.test(await page.textContent('#waitPill')), `W starts call and response: “${await page.textContent('#waitPill')}”`);
await page.keyboard.press('Space');

const pill = () =>
  page.evaluate(() => {
    const d = document.getElementById('waitPill').dataset;
    return { phase: d.phase, round: d.round === '' ? -1 : Number(d.round), expect: d.expect ? d.expect.split(',').map(Number) : [], echoed: +d.echoed, missed: +d.missed, wrong: +d.wrong, text: document.getElementById('waitPill').textContent };
  });

const answered = new Set();
let axeDuring = null;
const deadline = Date.now() + 45000;
while (Date.now() < deadline) {
  const p = await pill();
  if (p.echoed + p.missed >= 4) break;
  if (p.phase === 'answer' && !answered.has(p.round)) {
    answered.add(p.round);
    const notes = p.expect;
    console.log(`     round ${p.round + 1}: call ${notes.join(' ')}`);
    if (p.round === 0) for (const m of notes) await page.evaluate((m) => window.__play(m), m);
    else if (p.round === 1) for (const [i, m] of notes.entries()) await page.evaluate((m) => window.__play(m), i === 1 ? m + 1 : m);
    else if (p.round === 2) {
      await page.waitForTimeout(500);
      for (const m of notes) await page.evaluate((m) => window.__play(m, 150), m);
    } else if (p.round === 3) axeDuring = await axeOn();
  }
  await page.waitForTimeout(40);
}
await page.keyboard.press('Space');
const end = await pill();
console.log(`     pill: “${end.text}”`);
check(end.echoed === 2 && end.missed === 2, `two echoes count, a wrong note and silence don't (${end.echoed} echoed, ${end.missed} missed)`);
check(end.wrong >= 1, `the wrong note is counted (${end.wrong})`);
check(axeDuring && axeDuring.length === 0, `axe-core: ${axeDuring?.length ? axeDuring.join(', ') : 'no violations'} with the call-and-response pill`);

const log = await page.evaluate(() => Object.values(JSON.parse(localStorage['woodshed.echoes'] ?? '{}'))[0] ?? null);
check(!!log && log.rounds >= 4 && log.echoed >= 2, `practice log: ${JSON.stringify(log)}`);
await page.keyboard.press('w');
check(!(await page.isVisible('#waitPill.show')), 'W again stops it');
await page.keyboard.press('p');
await page.waitForSelector('#pgEchoes');
check((await page.locator('#pgEchoes tbody tr').count()) === 1, 'Progress shows call and response results');

console.log(`${errors.length} page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
