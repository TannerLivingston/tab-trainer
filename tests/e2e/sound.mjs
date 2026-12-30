// Songs are heard when they should be, measured at the audio output: a mute or solo stays with its
// song, and the synth has its sounds again after playing a recording (needs the dev server on
// :5180; `npm run test:e2e` starts one).
//   node tests/e2e/sound.mjs
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
};
/** Tap everything on its way to the speakers. */
const tap = () => {
  const taps = new Map();
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && this.context instanceof AudioContext) {
      if (!taps.has(this.context)) taps.set(this.context, new AnalyserNode(this.context, { fftSize: 2048 }));
      connect.call(this, taps.get(this.context));
    }
    return connect.call(this, to, ...rest);
  };
  window.__level = async (tick) => {
    const buf = new Float32Array(2048);
    let max = 0;
    for (const end = performance.now() + 20000; api.tickPosition < tick && performance.now() < end; await new Promise((r) => setTimeout(r, 30)))
      for (const a of taps.values()) {
        a.getFloatTimeDomainData(buf);
        max = Math.max(max, Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length));
      }
    return max;
  };
};
const ready = (page, title) =>
  page
    .waitForFunction((t) => window.api?.score?.title.includes(t) && api.isReadyForPlayback && api.tickCache, title, { timeout: 45000 })
    .then(() => page.waitForTimeout(800))
    .then(() => true, () => false);
const open = async (song) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(tap);
  await page.goto(`http://127.0.0.1:5180/?file=${song}`);
  await ready(page, song);
  await page.click('#tipsClose').catch(() => {});
  return page;
};
const pick = async (page, song) => {
  await page.click('#libraryBtn');
  await page.locator('#libraryMenu button', { hasText: song }).first().click();
  return ready(page, song);
};
/** The loudest moment of a song's first six beats. Counted in beats, not seconds, so a slow start
 * doesn't cut it short: Greensleeves opens with two seconds of silence. */
const loudness = async (page) => {
  await page.click('#playBtn');
  const level = await page.evaluate(() => window.__level(6 * 960));
  await page.click('#playBtn');
  await page.waitForTimeout(400);
  return level;
};

const [normal, muted, soloed, recorded] = await Promise.all([
  open('Greensleeves').then(loudness),
  open('Ode').then(async (page) => {
    await page.click('#railTracks');
    await page.locator('.track .mute').first().click();
    await pick(page, 'Greensleeves');
    return { level: await loudness(page), shown: await page.locator('.track .mute.on').count() };
  }),
  open('Ode').then(async (page) => {
    await page.click('#railTracks');
    await page.locator('.track .solo').last().click();
    await page.waitForTimeout(500); // saved a moment later
    await pick(page, 'Greensleeves');
    const level = await loudness(page);
    // Back in the first song, its own solo is still there.
    await pick(page, 'Ode');
    return { level, kept: await page.locator('.track .solo.on').count() };
  }),
  open('Ode').then(async (page) => {
    const before = await loudness(page);
    const rate = 22050;
    const wav = Buffer.alloc(44 + rate * 40);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write('WAVEfmt ', 8);
    [16, 0x00010001, rate, rate * 2, 0x00100002].forEach((v, i) => wav.writeUInt32LE(v, 16 + i * 4));
    wav.write('data', 36);
    wav.writeUInt32LE(wav.length - 44, 40);
    for (let i = 0; i < rate * 20; i++) wav.writeInt16LE(Math.sin((i * 440 * 2 * Math.PI) / rate) * (i % 11025 < 2000 ? 8000 : 800), 44 + i * 2);
    await page.setInputFiles('#recInput', { name: 'take.wav', mimeType: 'audio/wav', buffer: wav });
    await page.waitForFunction(() => !document.getElementById('sourceBtn').hidden && document.getElementById('sourceBtn').classList.contains('on'), null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    if (await page.isVisible('#syncModal')) await page.click('#syncClose');
    await page.click('#sourceBtn');
    const back = await ready(page, 'Ode');
    return { before, back, after: await loudness(page) };
  }),
]);
const f = (n) => n.toFixed(3);
check(normal > 0.02, `Greensleeves on its own is heard (${f(normal)})`);
check(muted.level > normal / 2 && muted.shown === 0, `and after muting a track in the song before (${f(muted.level)})`);
check(soloed.level > normal / 2, `and after soloing one (${f(soloed.level)})`);
check(soloed.kept === 1, 'the solo is still there when its song is opened again');
check(recorded.before > 0.02 && recorded.back && recorded.after > recorded.before / 2, `the synth is heard after switching back from a recording (${f(recorded.before)} before, ${f(recorded.after)} after)`);
check(!errors.length, `${errors.length} page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
await browser.close();
process.exit(failed ? 1 : 0);
