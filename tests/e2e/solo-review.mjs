// Review your solo (roadmap #14), end to end with a synthesised microphone (needs the dev server on
// :5180; `npm run test:e2e` starts one).
//   node tests/e2e/solo-review.mjs
// A I–IV backing track in C at 80 bpm with C major pentatonic on the fretboard. R starts recording;
// an oscillator "mic" plays a known line in time with the music, one quarter note a beat:
//   C D E F♯ | A E D C   over   C | F
// Strong beats (1 and 3) land on C (root of C), E (3rd of C), A (3rd of F) and D (not in F), F♯ is
// outside the scale and G is never played. So the review should say 8 notes, 88% in the scale, 75%
// chord tones on strong beats, G never played, and the take should be logged and listed in
// Progress. A second, two-note take is kept alongside the first.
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
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__play = async (midi, ms) => {
    osc.frequency.setValueAtTime(440 * 2 ** ((midi - 69) / 12), ac.currentTime);
    gain.gain.setTargetAtTime(0.4, ac.currentTime, 0.005);
    await sleep(ms);
    gain.gain.setTargetAtTime(0, ac.currentTime, 0.005);
    await sleep(60);
  };
  /** Play each note when the music reaches its tick. */
  window.__line = async (events, ms) => {
    for (const [tick, midi] of events) {
      while (!(api.playerState === 1 && api.tickPosition >= Math.max(tick - 30, 1))) await sleep(4);
      await window.__play(midi, ms);
    }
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
await page.addInitScript(() => localStorage.getItem('e2e-solo') || (localStorage.clear(), localStorage.setItem('e2e-solo', '1')));

const id = `progression:${new URLSearchParams({ key: '0', mode: 'major', progression: 'I–IV', barsPerChord: '1', backing: 'rock', tempo: '80' })}`;
await page.goto(`http://127.0.0.1:5180/?practice=${encodeURIComponent(id)}&fretboard=1`);
await page.waitForFunction(() => window.api?.score?.tracks.length === 4 && api.isReadyForPlayback && api.tickCache, null, { timeout: 60000 });
await page.click('#tipsClose').catch(() => {});

// C major pentatonic on the fretboard: the scale the solo is judged against.
await page.selectOption('#scaleRoot', '0');
await page.selectOption('#scaleType', 'majorPent');
check(await page.isVisible('#soloBtn'), 'the Solo button is on the transport');

// R starts recording and the music.
await page.locator('body').press('r');
await page.waitForSelector('#soloBtn.rec', { timeout: 5000 });
check((await page.getAttribute('#soloBtn', 'aria-pressed')) === 'true', 'the Solo button shows it is recording');
const Q = 960;
const LINE = [60, 62, 64, 66, 69, 64, 62, 60].map((midi, i) => [i * Q, midi]);
await page.evaluate((line) => window.__line(line, 480), LINE);
const label = await page.textContent('#soloLabel');
check(/Stop · 8 notes/.test(label), `the button counts the notes as they come (“${label}”)`);

// R again stops, pauses and shows the review.
await page.locator('body').press('r');
await page.waitForSelector('#soloModal:not([hidden])', { timeout: 5000 });
const stat = (k) => page.textContent(`#soloStats [data-stat="${k}"] b`);
const got = { notes: await stat('notes'), inScale: await stat('inScale'), strong: await stat('strong'), unused: await stat('unused') };
console.log(`review: ${JSON.stringify(got)}`);
check(got.notes === '8', 'review: 8 notes');
check(got.inScale === '88%', 'review: 88% in C major pentatonic (F♯ is outside)');
check(got.strong === '75%', 'review: 75% chord tones on strong beats (D on F’s beat 3 is not)');
check(got.unused === '5 (G)', 'review: G (the 5) never played');
check(!(await page.evaluate(() => api.playerState === 1)), 'stopping pauses the music');
const obs = await page.locator('#soloObs li').allTextContents();
console.log(`observations: ${obs.map((o) => `“${o}”`).join(' ')}`);
check(obs.length >= 1 && obs.length <= 2, 'one or two observations');
check(obs.some((o) => /^\d+% of your notes were in box \d/.test(o)), 'an observation says which box you played in');
check((await page.locator('.solo-svg .sh-dot').count()) >= 5, 'the heatmap marks where you played');
check(/Positions are estimated/.test(await page.textContent('.solo-heat figcaption')), 'the heatmap says positions are estimated');

await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
await page.waitForTimeout(400); // the dialog's fade-in
const axe = await page.evaluate(async () =>
  (await axe.run('#soloModal', { resultTypes: ['violations'] })).violations.map((v) => `${v.id} (${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')})`),
);
check(axe.length === 0, `axe-core: ${axe.length ? axe.join(', ') : 'no violations'} in the review`);
check(await page.evaluate(() => document.getElementById('soloModal').contains(document.activeElement)), 'focus moves into the review');

// The take is logged: per song (the last few) and per day.
const log = await page.evaluate(() => {
  const per = Object.keys(localStorage).find((k) => k.startsWith('woodshed.solos.'));
  return { day: Object.values(JSON.parse(localStorage['woodshed.solos'] ?? '{}'))[0], takes: per ? JSON.parse(localStorage[per]).length : 0 };
});
check(log.day?.takes === 1 && log.day.notes === 8 && log.day.inScale === 7 && log.day.strongTones === 3 && log.takes === 1, `practice log: ${JSON.stringify(log)}`);

// A second take from the dialog's button: two notes, kept alongside the first.
await page.keyboard.press('Escape');
check(await page.isHidden('#soloModal'), 'Escape closes the review');
await page.evaluate(() => (api.tickPosition = 0));
await page.locator('body').press('r');
await page.waitForSelector('#soloBtn.rec', { timeout: 5000 });
await page.evaluate(() => window.__line([[960, 69], [1920, 72]], 400));
await page.click('#soloBtn');
await page.waitForSelector('#soloModal:not([hidden])', { timeout: 5000 });
check((await page.locator('#soloTake option').count()) === 2, 'the review keeps both takes (a Take picker)');
check(/^Only 2 notes heard/.test((await page.locator('#soloObs li').first().textContent()) ?? ''), 'a short take says there was too little to judge');
await page.selectOption('#soloTake', '1');
check((await stat('notes')) === '8', 'picking the earlier take shows it again');
await page.keyboard.press('Escape');

// Progress lists the day's takes.
await page.locator('body').press('p');
await page.waitForSelector('#pgSolos');
const row = await page.locator('#pgSolos tbody tr').first().locator('td').allTextContents();
check(row[1] === '2' && row[2] === '10' && (await page.locator('#pgSolos tbody tr').count()) === 1, `Progress shows today's solo reviews (${row.join(' · ')})`);

console.log(`${errors.length} page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
