// The microphone goes off when nothing uses it, even if the feature that asked for it was closed
// while the permission prompt was still up; and one feature closing doesn't deafen another (needs
// the dev server on :5180; `npm run test:e2e` starts one).
//   node tests/e2e/mic-release.mjs
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => {
  // A permission prompt that waits for the test's answer.
  const waiting = [];
  const streams = [];
  navigator.mediaDevices.getUserMedia = () =>
    new Promise((resolve) =>
      waiting.push(() => {
        const stream = new AudioContext().createMediaStreamDestination().stream;
        streams.push(stream);
        resolve(stream);
      }),
    );
  window.__allow = () => waiting.splice(0).forEach((f) => f());
  window.__asked = () => waiting.length;
  window.__live = () => streams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').length;
  const input = { state: 'connected', name: 'Test keys', onmidimessage: null };
  navigator.requestMIDIAccess = async () => ({ inputs: new Map([['a', input]]) });
  window.__midi = (note) => input.onmidimessage?.({ data: new Uint8Array([0x90, note, 90]) });
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
};
const press = async (...keys) => {
  for (const k of keys) await page.keyboard.press(k);
  await page.waitForTimeout(100);
};
const allow = async () => {
  await page.evaluate(() => window.__allow());
  await page.waitForTimeout(250);
};
const live = () => page.evaluate(() => window.__live());
const on = (id) => page.evaluate((id) => document.getElementById(id).classList.contains('on'), id);

await page.goto('http://127.0.0.1:5180/?file=Ode&fretboard=1');
await page.waitForFunction(() => window.api?.score && api.isReadyForPlayback && api.tickCache, null, { timeout: 60000 });
await page.click('#tipsClose').catch(() => {});

await press('u', 'Escape');
await allow();
check((await live()) === 0, 'tuner closed before the microphone was allowed: it is off');

await press('w', 'w');
await allow();
check((await live()) === 0 && !(await on('waitBtn')), 'wait mode pressed twice meanwhile: off, and so is the microphone');

await press('r', 'r');
await allow();
check((await live()) === 0 && !(await on('soloBtn')), 'the same for recording a solo');

await page.click('#drillBtn');
await page.click('#drillBtn');
await allow();
check((await live()) === 0, 'the same for find the note');

await press('w', 'w', 'w');
await allow();
check((await live()) === 1 && (await on('waitBtn')), 'on, off, on again: wait mode is on with one microphone');
await press('u', 'Escape');
check((await live()) === 1, 'closing the tuner leaves it to wait mode');
await press('w');
check((await live()) === 0, 'turning wait mode off lets it go');

await press('w', 'u', 'Escape');
await allow();
check((await live()) === 1 && (await on('waitBtn')), 'closing the tuner does not cancel a wait mode still starting');
await press('w');

await page.goto('http://127.0.0.1:5180/?practice=changes&fretboard=1');
await page.waitForFunction(() => window.api?.score && api.isReadyForPlayback && api.tickCache, null, { timeout: 60000 });
await page.click('#libraryBtn');
await page.locator('#libraryMenu button', { hasText: 'Exercises' }).first().click();
await page.click('#cmStart');
await press('Escape');
await allow();
check((await live()) === 0 && !(await page.evaluate(() => document.getElementById('pxChanges').classList.contains('running'))), 'one-minute changes closed before it could listen: no round, no microphone');

// Over MIDI, find the note turning off must not stop a solo hearing you.
await page.click('#displayBtn');
await page.click('#waitInput [data-value="midi"]');
await press('Escape', 'r');
await page.waitForFunction(() => api.playerState === 1, null, { timeout: 10000 });
await page.click('#drillBtn');
await page.click('#drillBtn');
await page.evaluate(() => window.__midi(60));
check(/1 note/.test(await page.textContent('#soloLabel')), 'a solo still hears MIDI after find the note was on and off');

check(!errors.length, `${errors.length} page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
await browser.close();
process.exit(failed ? 1 : 0);
