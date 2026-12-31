// Sound check (⋯ menu): when there's no sound, try each way the app can make it, ask whether you
// heard it, and say what to do. Also shows whether the player's audio engine is running.
import { outputRoute, resumeOutput } from '../tone';
import { restartAudio, synthContext, useBackupRoute } from './audio';
import { $, closePopups, ICONS, prefs, segmented, segmentedMark } from './ctx';

type Heard = boolean | undefined;

interface Test {
  title: string;
  detail: string;
  run: () => Promise<string | void>;
}

/** A short, soft beep into `dest` (by default the context's speakers, through the tone chain). */
function beep(ctx: AudioContext, freq: number, dest: AudioNode = ctx.destination) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.value = freq;
  const t = ctx.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
  o.connect(g).connect(dest);
  o.start();
  o.stop(t + 0.65);
}

/** A 0.6 s tone as a WAV file, for playing with no Web Audio at all. */
function toneWav(freq: number) {
  const sr = 44100;
  const n = Math.floor(sr * 0.6);
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin((2 * Math.PI * freq * i) / sr) * 9000 * Math.min(1, (n - i) / 2000, i / 400), true);
  return new Blob([v], { type: 'audio/wav' });
}

const resumeQuickly = (ctx: AudioContext) => Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 800))]);

let backup: { ctx: AudioContext; dest: MediaStreamAudioDestinationNode; el: HTMLAudioElement } | null = null;

const TESTS: Test[] = [
  {
    title: "The player's audio engine",
    detail: 'What songs play through',
    run: async () => {
      const ctx = synthContext();
      if (!ctx) return 'Open a song first (or switch from the recording to the MIDI synth).';
      await resumeQuickly(ctx);
      resumeOutput();
      beep(ctx, 440);
    },
  },
  {
    title: 'A fresh audio engine',
    detail: 'A brand-new one, started just now',
    run: async () => {
      const ctx = new AudioContext();
      await resumeQuickly(ctx);
      resumeOutput();
      beep(ctx, 523);
      setTimeout(() => ctx.close().catch(() => {}), 1500);
    },
  },
  {
    title: 'Through an audio element',
    detail: 'The backup route, which can work when the others are silent',
    run: async () => {
      if (!backup) {
        const ctx = new AudioContext();
        const dest = ctx.createMediaStreamDestination();
        const el = new Audio();
        el.srcObject = dest.stream;
        backup = { ctx, dest, el };
      }
      await resumeQuickly(backup.ctx);
      await backup.el.play().catch(() => {});
      beep(backup.ctx, 659, backup.dest);
    },
  },
  {
    title: 'A plain sound file',
    detail: 'Like a video’s sound, with no Web Audio at all',
    run: async () => {
      const url = URL.createObjectURL(toneWav(784));
      const a = new Audio(url);
      a.onended = () => URL.revokeObjectURL(url);
      await a.play();
    },
  },
];

const heard: Heard[] = TESTS.map(() => undefined);
let timer = 0;
let lastClock = { ctx: null as AudioContext | null, time: -1 };

function renderTests() {
  const host = $('scTests');
  host.replaceChildren();
  TESTS.forEach((t, i) => {
    const li = document.createElement('li');
    li.className = 'sc-test';
    li.innerHTML = `<div class="sc-text"><b></b><span></span><em class="sc-note" role="status"></em></div>
      <button class="btn sc-play">${ICONS.play}Play</button>
      <div class="segmented small sc-answer" role="group" aria-label="Did you hear it?">
        <button data-heard="yes">Heard it</button><button data-heard="no">Nothing</button>
      </div>`;
    li.querySelector('b')!.textContent = `${i + 1}. ${t.title}`;
    li.querySelector('span')!.textContent = t.detail;
    li.querySelector<HTMLButtonElement>('.sc-play')!.onclick = async () => {
      const note = li.querySelector('.sc-note')!;
      note.textContent = '';
      try {
        const problem = await t.run();
        if (problem) note.textContent = problem;
      } catch (e) {
        note.textContent = `Couldn't play: ${(e as Error).message || e}`;
      }
    };
    for (const b of li.querySelectorAll<HTMLButtonElement>('[data-heard]'))
      b.onclick = () => {
        heard[i] = b.dataset.heard === 'yes';
        for (const x of li.querySelectorAll('[data-heard]')) x.classList.toggle('active', x === b);
        renderAdvice();
      };
    host.append(li);
  });
}

/** What to do, from the answers so far (each test only matters if the ones before it were silent). */
function renderAdvice() {
  const host = $('scAdvice');
  const say = (text: string, action?: { label: string; run: () => void }) => {
    host.replaceChildren();
    const p = document.createElement('p');
    p.textContent = text;
    if (action) {
      const b = Object.assign(document.createElement('button'), { className: 'btn primary', textContent: action.label });
      b.onclick = action.run;
      p.append(b);
    }
    host.append(p);
    host.classList.toggle('found', heard.some((h) => h !== undefined));
  };
  const [player, fresh, element, file] = heard;
  if (player === true)
    return say(
      "Sound is working. If a song is still silent, check its tracks aren't muted, the volume slider, and on an iPhone the ring/silent switch.",
    );
  if (player === undefined) return say('Start with test 1.');
  if (fresh === undefined) return say('Now try test 2.');
  if (fresh)
    return say("The player's audio engine is stuck, but a new one works.", {
      label: 'Restart the audio engine',
      run: () => {
        restartAudio();
        say('Restarted. Try test 1 again.');
      },
    });
  if (element === undefined) return say('Now try test 3.');
  if (element)
    return outputRoute() === 'element'
      ? say('The backup route is on and working. Press play to carry on.')
      : say('Only the backup route gets through.', {
          label: 'Use the backup route',
          run: () => {
            useBackupRoute(true);
            segmentedMark('audioRoute', 'element');
            restartAudio();
            say('Switched. Press play to carry on.');
          },
        });
  if (file === undefined) return say('Last one: try test 4.');
  if (file) {
    const safari = /^((?!chrome|chromium|android).)*safari/i.test(navigator.userAgent);
    return say(
      `Web Audio isn't reaching your speakers, though ordinary sounds do. ${safari ? 'Quit Safari completely (⌘Q) and reopen it.' : 'Close the browser completely and reopen it.'}`,
    );
  }
  say("Nothing gets through: check your device's volume and which output it's using (headphones, Bluetooth, an audio interface), and on an iPhone the ring/silent switch.");
}

/** Live status of the player's engine: is its clock moving? */
function renderEngine() {
  const ctx = synthContext();
  const el = $('scEngine');
  if (!ctx) {
    el.textContent = 'Player audio engine: not started (open a song, or switch to the MIDI synth).';
    return;
  }
  const moving = lastClock.ctx === ctx && lastClock.time >= 0 ? ctx.currentTime > lastClock.time : null;
  lastClock = { ctx, time: ctx.currentTime };
  const latency = (ctx as AudioContext & { outputLatency?: number }).outputLatency;
  el.textContent = [
    `Player audio engine: ${ctx.state}`,
    moving === null ? 'checking…' : moving ? 'clock running' : 'clock stopped',
    `${(ctx.sampleRate / 1000).toFixed(1)} kHz`,
    latency ? `output latency ${Math.round(latency * 1000)} ms` : '',
    `route: ${outputRoute() === 'element' ? 'backup (audio element)' : 'direct'}`,
  ]
    .filter(Boolean)
    .join(', ');
}

export function setSoundCheck(open: boolean) {
  closePopups();
  $('soundModal').hidden = !open;
  clearInterval(timer);
  if (!open) return;
  heard.fill(undefined);
  renderTests();
  renderAdvice();
  segmentedMark('audioRoute', prefs.audioOutput);
  lastClock = { ctx: null, time: -1 };
  renderEngine();
  timer = window.setInterval(renderEngine, 500);
}

export function init() {
  $('soundCheckBtn').onclick = () => setSoundCheck(true);
  $('soundClose').onclick = () => setSoundCheck(false);
  $('soundModal').onclick = (e) => {
    if (e.target === $('soundModal')) setSoundCheck(false);
  };
  segmented('audioRoute', prefs.audioOutput, (v) => {
    useBackupRoute(v === 'element');
    resumeOutput();
    renderEngine();
  });
}
