// End-to-end check of wait mode with a synthesised microphone (needs the dev server on :5180;
// `npm run test:e2e` starts one).
//   node tests/e2e/wait-mode.mjs <scratchDir> [song]
// Writes a WAV that plucks every note of the song's first targets (whole chords where the tab has
// them), feeds it to Chromium as the mic, and checks that playback waits for each target and moves
// on once it's "played".
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
const out = process.argv[2] ?? '.';
const song = process.argv[3] ?? 'Ode';
const url = `http://127.0.0.1:5180/?file=${encodeURIComponent(song)}`;
let browser = await chromium.launch();
let page = await browser.newPage();
await page.goto(url);
await page.waitForFunction(() => window.api?.score && api.isReadyForPlayback && api.tickCache, null, { timeout: 60000 });
const targets = await page.evaluate(() => {
  const byTick = new Map();
  for (const bar of api.score.tracks[0].staves[0].bars.slice(0, 4))
    for (const v of bar.voices)
      for (const b of v.beats) {
        const ps = b.notes.filter((n) => n.fret >= 0 && !n.isDead && !n.isTieDestination).map((n) => n.realValue);
        if (!b.isRest && ps.length) byTick.set(api.tickCache.getBeatStart(b), [...(byTick.get(api.tickCache.getBeatStart(b)) || []), ...ps]);
      }
  return [...byTick.entries()].sort((a, b) => a[0] - b[0]).map(([tick, ps]) => ({ tick, ps }));
});
const tempo = await page.evaluate(() => api.score.tempo);
await browser.close();
const sr = 48000, notes = targets.slice(0, 8);
// Silence before the first pluck: long enough for playback to be waiting there, even on a slow machine.
const lead = 4;
// Slower than the music's longest step between targets, or the player would catch up with it and
// how often playback has to wait would depend on how fast this machine starts playing.
const longest = Math.max(...notes.slice(1).map((t, i) => ((t.tick - notes[i].tick) / 960) * (60 / tempo)));
const gap = Math.max(0.9, longest * 1.2);
const chords = notes.filter((t) => new Set(t.ps.map((p) => p % 12)).size > 1).length;
const len = Math.floor(sr * (lead + notes.length * gap + 2));
const pcm = new Float32Array(len);
// Karplus–Strong plucked strings: every note of the target, strummed 15 ms apart.
const pluck = (midi, start, vol) => {
  const f = 440 * 2 ** ((midi - 69) / 12), period = Math.round(sr / f);
  const ring = Float32Array.from({ length: period }, () => Math.random() * 2 - 1);
  for (let i = 0, p = 0; i < sr * 0.7 && start + i < len; i++, p = (p + 1) % period) {
    const v = ring[p];
    ring[p] = 0.996 * 0.5 * (ring[p] + ring[(p + 1) % period]);
    pcm[start + i] += v * vol * Math.min(1, (sr * 0.7 - i) / (sr * 0.05));
  }
};
notes.forEach((t, k) => {
  const start = Math.floor(sr * (lead + k * gap));
  [...new Set(t.ps)].sort((a, b) => a - b).forEach((m, j) => pluck(m, start + Math.round(j * sr * 0.015), 0.5 / Math.sqrt(new Set(t.ps).size)));
});
const buf = Buffer.alloc(44 + len * 2);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + len * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(len * 2, 40);
for (let i = 0; i < len; i++) buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(pcm[i] * 32767))), 44 + i * 2);
const wav = `${out}/wait-mode-mic-${song.replace(/\W/g, '')}.wav`;
writeFileSync(wav, buf);
browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone'] });
page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
await page.waitForFunction(() => window.api?.score && api.isReadyForPlayback && !document.getElementById('loading').classList.contains('show'), null, { timeout: 60000 });
await page.click('#tipsClose').catch(() => {});
await page.keyboard.press('w');
await page.waitForTimeout(500);
await page.keyboard.press('Space');
// The mic plays its targets more slowly than the music, so playback should keep stopping to wait
// for it and then carry on: count what wait mode accepted and how far playback got.
const lastTarget = notes[notes.length - 1].tick;
let passed = 0;
for (let t = 0; t < (lead + notes.length * gap + 3) * 1000 && passed <= lastTarget; t += 250) {
  await page.waitForTimeout(250);
  passed = Math.max(passed, await page.evaluate(() => api.tickPosition));
}
const [inTime, waited] = await page.evaluate(() => [...document.querySelectorAll('#waitPill .wp-stats b')].map((b) => Number(b.textContent)));
const reached = notes.filter((t) => passed > t.tick).length;
console.log(`wait mode (${song}, ${chords} chords): ${waited} waited for, ${inTime} in time, playback got past ${reached}/${notes.length} targets, ${errors.length} page errors`);
await browser.close();
// The first target or two can sound before playback reaches them (they count as in time).
process.exit(waited >= 4 && inTime + waited >= 6 && reached >= 7 && !errors.length ? 0 : 1);
