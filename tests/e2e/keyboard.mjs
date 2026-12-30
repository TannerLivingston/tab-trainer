// The main window works from the keyboard alone: Tab to a button, Enter or Space presses it; after
// a click, Space still plays (needs the dev server on :5180; `npm run test:e2e` starts one).
//   node tests/e2e/keyboard.mjs
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
};
/** Tab until the focused element matches, as a keyboard user would. */
const tabTo = async (selector) => {
  for (let i = 0; i < 90; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate((s) => document.activeElement?.matches(s), selector)) return true;
  }
  return false;
};
const menuOpen = (id) => page.evaluate((id) => document.getElementById(id).classList.contains('open'), id);
const playing = () => page.evaluate(() => api.playerState === 1);
const until = (fn, ms = 8000) => page.waitForFunction(fn, null, { timeout: ms }).then(() => true, () => false);

await page.goto('http://127.0.0.1:5180/');
await page.waitForSelector('#empty button, .no-score button');
await page.waitForTimeout(1500);

check(await tabTo('#moreBtn'), 'Tab reaches the ⋯ menu button');
await page.keyboard.press('Enter');
check(await menuOpen('moreMenu'), 'Enter opens the menu');
check((await tabTo('#helpBtn')) && (await page.keyboard.press('Space'), await page.isVisible('#helpModal')), 'Space picks an item in it');
await page.keyboard.press('Escape');

check(await tabTo('button[aria-label="Ode to Joy.gp"], button[title="Ode to Joy.gp"]'), 'Tab reaches a demo song');
await page.keyboard.press('Enter');
check(await until(() => /Ode to Joy/.test(window.api?.score?.title ?? ''), 30000), 'Enter opens it');
await page.waitForFunction(() => api.isReadyForPlayback, null, { timeout: 60000 });
await page.click('#tipsClose').catch(() => {});

check((await tabTo('#railTracks')) && (await page.keyboard.press('Enter'), await page.isVisible('.track .mute')), 'Enter on Tracks opens the panel');
check(await tabTo('.track .mute'), 'Tab reaches a track’s Mute');
await page.keyboard.press('Space');
check((await page.evaluate(() => api.score.tracks[0].playbackInfo.isMute)) && !(await playing()), 'Space mutes the track, and does not start the music');
await page.keyboard.press('Space');

// With the mouse, Space goes on being play / pause, even with a button focused.
await page.click('#metroBtn');
await page.keyboard.press('Space');
check(await until(() => api.playerState === 1), 'after clicking a button, Space plays');
await page.keyboard.press('Space');
check(await until(() => api.playerState === 0), 'and pauses');
await page.click('#goalRing');
await page.keyboard.press('Escape');
await page.keyboard.press('Space');
check((await until(() => api.playerState === 1)) && !(await page.isVisible('#progressModal')), 'closing a dialog opened with the mouse leaves Space as play');
await page.keyboard.press('Space');

await page.click('#moreBtn');
await page.click('#aboutBtn');
await tabTo('#aboutClose');
await page.keyboard.press('Enter');
check(!(await page.isVisible('#aboutModal')), 'Enter presses Close in About');

check(!errors.length, `${errors.length} page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
await browser.close();
process.exit(failed ? 1 : 0);
