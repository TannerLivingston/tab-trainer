// Small signal-processing helpers: an FFT, magnitude spectra, a pitch-class profile for telling
// whether a strummed chord is the right one, and an onset envelope for lining up recordings.

/** In-place radix-2 FFT. `re` and `im` must have the same power-of-two length. */
export function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

const windows = new Map<number, Float32Array>();
/** Blackman window (what Web Audio's AnalyserNode uses), cached per size. */
function blackman(n: number) {
  let w = windows.get(n);
  if (!w) {
    w = Float32Array.from({ length: n }, (_, i) => 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / n) + 0.08 * Math.cos((4 * Math.PI * i) / n));
    windows.set(n, w);
  }
  return w;
}

/** Linear magnitude spectrum (n/2 bins) of `samples` (power-of-two length), Blackman-windowed. */
export function magnitudes(samples: Float32Array): Float32Array {
  const n = samples.length;
  const w = blackman(n);
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  for (let i = 0; i < n; i++) re[i] = samples[i] * w[i];
  fft(re, im);
  const out = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) out[i] = Math.hypot(re[i], im[i]) / n;
  return out;
}

/**
 * Pitch-class profile of a spectrum: each spectral peak between 70 Hz and `maxHz` adds its
 * magnitude to the nearest semitone's pitch class (less the further it is off-centre). Upper
 * harmonics are left out: above ~1.2 kHz they add more fifths and thirds than they clarify.
 * @param binHz frequency step between bins (sampleRate / fftSize)
 */
export function chroma(spec: Float32Array, binHz: number, maxHz = 1200): number[] {
  const out = new Array(12).fill(0);
  const lo = Math.max(1, Math.floor(70 / binHz));
  const hi = Math.min(spec.length - 2, Math.ceil(maxHz / binHz));
  let top = 0;
  for (let b = lo; b <= hi; b++) top = Math.max(top, spec[b]);
  for (let b = lo; b <= hi; b++) {
    const m = spec[b];
    if (m < top * 0.03 || m < spec[b - 1] || m < spec[b + 1]) continue;
    // Parabolic interpolation for the peak's true frequency.
    const a = spec[b - 1];
    const z = spec[b + 1];
    const d = a + z - 2 * m;
    const f = (b + (d ? (a - z) / (2 * d) : 0)) * binHz;
    const midi = 69 + 12 * Math.log2(f / 440);
    const near = Math.round(midi);
    out[((near % 12) + 12) % 12] += m * (1 - Math.abs(midi - near));
  }
  return out;
}

export interface ChordMatch {
  ok: boolean;
  /** Distinct pitch classes of the chord that were heard, and how many it has. */
  heard: number;
  of: number;
}

/**
 * Does this pitch-class profile sound like the chord made of `pitches`? Each of its pitch classes,
 * except `optional` ones (extensions), must be clearly there (one may be missing from chords of
 * four or more, which are often voiced thinly), and most of what's sounding must belong to it. "Clearly there" is judged per string:
 * an open E chord has three E strings but only one G♯, so the G♯ is naturally much quieter.
 */
export function matchChord(profile: number[], pitches: number[], optional: number[] = []): ChordMatch {
  const pcOf = (p: number) => ((p % 12) + 12) % 12;
  const pcs = [...new Set(pitches.map(pcOf))];
  // Extensions (`optional`, pitch classes) may be missing: a 13 chord passes on its shell.
  const required = pcs.filter((pc) => !optional.includes(pc));
  const need = required.length ? required : pcs;
  const strings = (pc: number) => pitches.filter((p) => pcOf(p) === pc).length;
  const sum = profile.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return { ok: false, heard: 0, of: need.length };
  const perString = pcs.map((pc) => profile[pc] / strings(pc));
  const loudest = Math.max(...perString, ...profile.filter((_, pc) => !pcs.includes(pc)));
  const heard = need.filter((pc) => perString[pcs.indexOf(pc)] >= 0.15 * loudest).length;
  // The fifth above each chord tone belongs to it too: every string's third harmonic puts it
  // there (which matters most for two-note chords, where harmonics are a big share of the sound).
  const explained = new Set(pcs.flatMap((pc) => [pc, (pc + 7) % 12]));
  const inChord = [...explained].reduce((a, pc) => a + profile[pc], 0) / sum;
  // A strong note outside that means it's another chord: playing A minor for A major leaves a loud
  // C (A's own harmonics only supply a faint C♯).
  const outside = Math.max(0, ...profile.filter((_, pc) => !explained.has(pc)));
  const ok = heard >= need.length - (need.length >= 4 ? 1 : 0) && inChord >= 0.65 && outside <= 0.8 * Math.max(...perString);
  return { ok, heard, of: need.length };
}

/**
 * Onset strength envelope (spectral flux of log magnitudes), one value per `hop` samples.
 * Used to line a recording up with the score.
 */
export function onsetEnvelope(samples: Float32Array, sampleRate: number, hop: number, size = 1024): Float32Array {
  const frames = Math.max(0, Math.floor((samples.length - size) / hop) + 1);
  const out = new Float32Array(frames);
  // Only up to ~6 kHz: above that it's mostly cymbal wash.
  const top = Math.min(size / 2, Math.ceil((6000 * size) / sampleRate));
  let prev = new Float32Array(top);
  const frame = new Float32Array(size);
  for (let f = 0; f < frames; f++) {
    frame.set(samples.subarray(f * hop, f * hop + size));
    const mag = magnitudes(frame);
    const cur = new Float32Array(top);
    let flux = 0;
    for (let b = 1; b < top; b++) {
      cur[b] = Math.log1p(1000 * mag[b]);
      const d = cur[b] - prev[b];
      if (d > 0) flux += d;
    }
    out[f] = flux;
    prev = cur;
  }
  return out;
}
