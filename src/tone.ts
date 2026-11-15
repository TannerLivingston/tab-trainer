// Playback tone: which sound bank the synth uses, and a light "studio" effects chain (room reverb
// + glue compression) between the synth and the speakers. "Basic" is the dry General MIDI sound
// for clean, analytic listening.
//
// alphaTab owns its AudioContext and connects straight to the destination, so we intercept
// connections to the destination and route them through our chain instead.
//
// The chain's output normally goes to the speakers directly. The "backup" route sends it through an
// <audio> element instead (via a media stream), a different path out of the browser that can keep
// working when Safari's Web Audio output has gone silent.

export type Tone = 'studio' | 'basic';

// Relative to where the app is served from (the site root, or e.g. /tab-trainer/ on GitHub Pages).
export const SOUND_BANKS = {
  studio: `${import.meta.env.BASE_URL}sounds/GeneralUser-GS.sf2`,
  basic: `${import.meta.env.BASE_URL}soundfont/sonivox.sf2`,
} as const;

export type OutputRoute = 'direct' | 'element';

interface Chain {
  input: GainNode;
  wet: GainNode;
  comp: DynamicsCompressorNode;
  makeup: GainNode;
  /** The backup route's stream and the element playing it, once used. */
  viaElement?: { dest: MediaStreamAudioDestinationNode; el: HTMLAudioElement };
}

const chains = new Map<AudioContext, Chain>();
let tone: Tone = 'studio';
let route: OutputRoute = 'direct';
const INTERNAL = Symbol('fx-internal');

function impulse(ctx: BaseAudioContext, seconds: number) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // Exponentially decaying noise, low-passed progressively so the tail gets darker.
      const k = 0.35 + 0.6 * t;
      lp = lp * k + (Math.random() * 2 - 1) * (1 - k);
      d[i] = lp * Math.pow(1 - t, 3.2) * (i < ctx.sampleRate * 0.012 ? 0 : 1);
    }
  }
  return buf;
}

function chainFor(ctx: AudioContext): Chain {
  let c = chains.get(ctx);
  if (c) return c;
  const input = ctx.createGain();
  const dry = ctx.createGain();
  const verb = ctx.createConvolver();
  verb.buffer = impulse(ctx, 1.6);
  const wet = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  const makeup = ctx.createGain();
  comp.attack.value = 0.008;
  comp.release.value = 0.2;
  comp.knee.value = 8;
  for (const n of [input, dry, verb, wet, comp, makeup]) (n as unknown as Record<symbol, boolean>)[INTERNAL] = true;
  input.connect(dry).connect(comp);
  input.connect(verb).connect(wet).connect(comp);
  comp.connect(makeup);
  c = { input, wet, comp, makeup };
  chains.set(ctx, c);
  apply(c);
  connectOutput(c);
  return c;
}

/** Send a chain to the speakers, directly or through an audio element. */
function connectOutput(c: Chain) {
  const ctx = c.makeup.context as AudioContext;
  c.makeup.disconnect();
  if (route === 'element') {
    if (!c.viaElement) {
      const dest = ctx.createMediaStreamDestination();
      (dest as unknown as Record<symbol, boolean>)[INTERNAL] = true;
      const el = new Audio();
      el.srcObject = dest.stream;
      c.viaElement = { dest, el };
    }
    c.makeup.connect(c.viaElement.dest);
    c.viaElement.el.play().catch(() => {});
  } else {
    c.viaElement?.el.pause();
    c.makeup.connect(ctx.destination);
  }
}

function apply(c: Chain) {
  const studio = tone === 'studio';
  const t = c.comp.context.currentTime;
  c.wet.gain.setTargetAtTime(studio ? 0.22 : 0, t, 0.05);
  // ratio 1 = no compression, so "basic" is the untouched synth output.
  c.comp.threshold.setTargetAtTime(studio ? -20 : 0, t, 0.05);
  c.comp.ratio.setTargetAtTime(studio ? 3 : 1, t, 0.05);
  c.makeup.gain.setTargetAtTime(studio ? 1.35 : 1, t, 0.05);
}

/** Route every connection to an AudioContext destination through the tone chain. */
export function installToneRouting() {
  // alphaTab 1.8.4 starts its output source asynchronously, so a very quick play→pause calls
  // stop() before start() and throws, aborting the rest of its pause (the source is left dangling).
  // Stopping a source that never started is a no-op in intent, so swallow exactly that error.
  const stop = AudioScheduledSourceNode.prototype.stop;
  AudioScheduledSourceNode.prototype.stop = function (this: AudioScheduledSourceNode, when?: number) {
    try {
      stop.call(this, when);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'InvalidStateError')) throw e;
    }
  };
  const orig = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => unknown;
  AudioNode.prototype.connect = function (this: AudioNode, dest: unknown, ...rest: unknown[]) {
    // Real-time output only: offline rendering (e.g. analysing a recording) stays untouched.
    if (dest instanceof AudioDestinationNode && dest.context instanceof AudioContext && !(this as unknown as Record<symbol, boolean>)[INTERNAL]) {
      orig.call(this, chainFor(dest.context).input, ...rest);
      return dest;
    }
    return orig.call(this, dest, ...rest);
  } as typeof AudioNode.prototype.connect;
}

export function setTone(t: Tone) {
  tone = t;
  chains.forEach(apply);
}

/** Switch every audio engine's output between the speakers directly and the backup route. */
export function setOutputRoute(r: OutputRoute) {
  route = r;
  chains.forEach(connectOutput);
}
export const outputRoute = () => route;

/**
 * Keep the backup route's audio elements playing. Call from a click or when playback starts: a
 * browser may refuse to start them otherwise.
 */
export function resumeOutput() {
  if (route === 'element') chains.forEach((c) => c.viaElement?.el.play().catch(() => {}));
}

/** True when the studio sound bank is present (it lives in public/sounds/; `npm run fetch-sounds` restores it). */
export async function studioBankAvailable(): Promise<boolean> {
  try {
    const r = await fetch(SOUND_BANKS.studio, { method: 'HEAD' });
    // Dev servers answer unknown paths with index.html, so check it is really a big binary.
    return r.ok && !(r.headers.get('content-type') ?? '').includes('html') && Number(r.headers.get('content-length') ?? 0) > 1_000_000;
  } catch {
    // Offline: the installed app may still have the bank in its cache.
    return 'caches' in window && !!(await caches.match(SOUND_BANKS.studio).catch(() => null));
  }
}
