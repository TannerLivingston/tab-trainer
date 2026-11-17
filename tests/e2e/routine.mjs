// Daily routine: start it from the Exercises dialog, let the first step's time run out (it moves on
// by itself), pick it up again after a reload, skip a step, move on from one-minute changes inside
// the Exercises dialog, swap the improv step and finish with the summary. Checks the time reaches
// the practice log and the goal ring, and runs axe-core on the panel and the dialogs, dark and light
// (needs the dev server on :5180; `npm run test:e2e` starts one).
//   node tests/e2e/routine.mjs
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone'], colorScheme: 'dark' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
};
const panel = () => page.evaluate(() => ({ ...document.getElementById('routinePanel').dataset, hidden: document.getElementById('routinePanel').hidden }));
const axe = async (sel) => {
  if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  return page.evaluate(async (sel) => (await axe.run(sel, { resultTypes: ['violations'] })).violations.map((v) => `${v.id} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`), sel);
};

await page.goto('http://127.0.0.1:5180/');
await page.click('#tipsClose').catch(() => {});

// The Practice dialog offers today's routine; it opens the panel with focus on Start.
await page.click('#libraryBtn');
await page.click('#libraryMenu .practice-item');
await page.waitForSelector('#practiceModal:not([hidden])');
const entry = await page.textContent('#pxRoutine');
check(/Today's routine in [A-G][♭♯]? (major|minor) · 4 steps, 20 min/.test(entry), `the Exercises dialog offers it: “${entry.trim()}”`);
await page.waitForTimeout(400); // the dialog's fade-in
const dv = await axe('#practiceModal');
check(dv.length === 0, `axe-core: ${dv.length ? dv.join(', ') : 'no violations'} in the Exercises dialog with the routine line`);
await page.click('#pxRoutine button');
await page.waitForSelector('#routinePanel:not([hidden])');
check(await page.waitForFunction(() => document.activeElement.id === 'rtStart', null, { timeout: 2000 }).then(() => true, () => false), 'the panel opens with focus on Start');
const steps = await page.$$eval('#rtSteps .rt-step b', (els) => els.map((e) => e.textContent));
check(steps.join() === 'Scale workout,Find the note,One-minute changes,Target-note game', `four steps with zero setup: ${steps.join(', ')}`);

// Adjust: the scale workout down to one minute.
await page.click('#rtSettings summary');
await page.fill('#rtRows input[data-slot="scales"][data-k="minutes"]', '1');
await page.dispatchEvent('#rtRows input[data-slot="scales"][data-k="minutes"]', 'change');
check((await page.textContent('#rtHint')).startsWith('16 minutes'), 'a step length can be changed before starting');
for (const scheme of ['dark', 'light']) {
  await page.emulateMedia({ colorScheme: scheme });
  const v = await axe('#routinePanel');
  check(v.length === 0, `axe-core (${scheme}): ${v.length ? v.join(', ') : 'no violations'} in the planned routine and its settings`);
}
await page.emulateMedia({ colorScheme: 'dark' });

// Start from the keyboard: the scale workout in the key of the day opens and its clock runs.
await page.focus('#rtStart');
await page.keyboard.press('Enter');
await page.waitForFunction(() => document.getElementById('routinePanel').dataset.state === 'running' && /pentatonic/.test(window.api?.score?.title ?? ''), null, { timeout: 30000 });
check(true, `step 1 opens the scale workout: “${await page.evaluate(() => api.score.title)}”`);
await page.waitForTimeout(2500);
check(/0:0[2-4] \/ 1:00/.test(await page.textContent('#rtSteps .rt-active .rt-time')), `its clock runs: ${await page.textContent('#rtSteps .rt-active .rt-time')}`);

// Time's up: it moves on to find the note by itself.
console.log('     waiting for the one-minute step to run out…');
await page.waitForFunction(() => document.getElementById('routinePanel').dataset.use === 'drill', null, { timeout: 75000 });
check(await page.isVisible('#fbDrill'), 'when its time is up it moves on by itself, to find the note');
check((await page.textContent('#rtSteps .rt-done .rt-mark')) === '✓', 'the first step is ticked off');
const logged = await page.evaluate(() => {
  const g = JSON.parse(localStorage.getItem('woodshed.log'));
  return Object.values(g.days).reduce((a, d) => a + (d['practice:routine'] ?? 0), 0);
});
check(logged >= 59000, `the step's minute is in the practice log (${Math.round(logged / 1000)} s)`);
check(/Today: 1 of 20 min/.test(await page.getAttribute('#goalRing', 'title')), `the goal ring counts it: “${await page.getAttribute('#goalRing', 'title')}”`);

// A reload keeps your place, paused; Resume carries on.
await page.waitForTimeout(1500);
await page.reload();
await page.waitForSelector('#routinePanel:not([hidden])');
let p = await panel();
check(p.use === 'drill' && p.state === 'paused', `after a reload it's back on step 2, paused (${p.use}, ${p.state})`);
await page.click('#rtStart');
await page.waitForSelector('#fbDrill:not([hidden])');
check((await panel()).state === 'running', 'Resume opens find the note again and the clock runs');
// What the step adds to the log is its result (as if three questions were answered on the neck).
await page.evaluate(() => {
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const log = JSON.parse(localStorage.getItem('woodshed.drills') ?? '{}');
  const r = (log[day] ??= { asked: 0, solved: 0, found: 0, wrong: 0 });
  Object.assign(r, { asked: r.asked + 3, solved: r.solved + 2, found: r.found + 6, wrong: r.wrong + 2 });
  localStorage.setItem('woodshed.drills', JSON.stringify(log));
});

// Skip to one-minute changes: it runs in the Exercises dialog, which can move on by itself.
await page.click('#rtSkip');
await page.waitForSelector('#practiceModal:not([hidden]) #pxChanges:not([hidden])');
check(/One minute: \S+ ↔ \S+/.test(await page.textContent('#cmTitle')), `skipping opens one-minute changes on the key's chords: “${await page.textContent('#cmTitle')}”`);
check((await page.textContent('#pxRoutine button')) === 'Next step', 'the Exercises dialog shows the step with a Next button');
check((await page.textContent('#rtSteps .rt-skipped .rt-mark')) === '–', 'the skipped step is marked');
const drillResult = await page.textContent('#rtSteps .rt-skipped .rt-detail');
check(drillResult === '2 of 3 answered, 75% accuracy', `its result comes from the practice log: “${drillResult}”`);
await page.click('#pxRoutine button');
await page.waitForFunction(() => document.getElementById('routinePanel').dataset.use === 'targets' && /–/.test(window.api?.score?.title ?? ''), null, { timeout: 30000 });
check(await page.isHidden('#practiceModal'), `on to the target-note game over a backing track: “${await page.evaluate(() => api.score.title)}”`);

// Swap the improv step for a solo review, then finish.
await page.click('#rtSwap');
await page.waitForFunction(() => document.getElementById('routinePanel').dataset.use === 'solo');
check((await page.textContent('#rtSteps .rt-active b')) === 'Solo review', 'Swap trades the target-note game for a solo review');
check((await page.textContent('#rtNext')) === 'Finish', 'the last step finishes the routine');
await page.click('#rtNext');
await page.waitForFunction(() => document.getElementById('routinePanel').dataset.state === 'done');
const summary = await page.$$eval('#rtSteps li', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
console.log(summary.map((s) => `     ${s}`).join('\n'));
check(summary.length === 5 && /^Total/.test(summary[4]), "today's routine ends with a summary of each step and the total");
check(await page.waitForFunction(() => document.activeElement.id === 'rtClose', null, { timeout: 2000 }).then(() => true, () => false), 'focus stays in the panel');
for (const scheme of ['dark', 'light']) {
  await page.emulateMedia({ colorScheme: scheme });
  const v = await axe('#routinePanel');
  check(v.length === 0, `axe-core (${scheme}): ${v.length ? v.join(', ') : 'no violations'} in the summary`);
}

// Progress (the goal ring) shows it done; the panel opens again from there.
await page.click('#rtClose');
await page.click('#goalRing');
await page.waitForSelector('#progressModal:not([hidden])');
await page.waitForTimeout(300);
check(/Today's routine: done/.test(await page.textContent('#pgRoutine')), `Progress shows it: “${(await page.textContent('#pgRoutine')).trim()}”`);
const pv = await axe('#progressModal');
check(pv.length === 0, `axe-core: ${pv.length ? pv.join(', ') : 'no violations'} in Progress`);
await page.click('#pgRoutine button');
check(await page.isVisible('#routinePanel'), 'the summary opens again from Progress');

check(errors.length === 0, `${errors.length} page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
process.exit(failed ? 1 : 0);
