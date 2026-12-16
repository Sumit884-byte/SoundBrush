/**
 * Instrument synthesis, entirely in code (no sample files, so no licensing or
 * download): physically inspired models of real instruments.
 *
 *  - Plucked strings (harp) use Karplus–Strong.
 *  - Struck bars and tines (marimba, glockenspiel, kalimba, steel drum) use
 *    modal synthesis: a sum of exponentially decaying sines at the instrument's
 *    measured overtone ratios, plus a short strike transient.
 *  - Wood block and tom use filtered noise and pitch-swept sines.
 *  - Sustained colour voices (cello, trumpet, flute, clarinet, vibraphone,
 *    organ) are harmonic spectra for Web Audio PeriodicWaves, with vibrato or
 *    tremolo, so the drawing tone itself sounds like the instrument.
 *
 * One-shot renderers return mono Float32Array samples, so they are pure and
 * unit-testable outside the browser.
 */

export type StruckInstrument = 'marimba' | 'glockenspiel' | 'kalimba' | 'steeldrum' | 'harp' | 'woodblock' | 'tom';

interface Partial {
  ratio: number;
  amp: number;
  /** Time in seconds for this partial to fall by 60 dB. */
  t60: number;
}

/** Overtone ratios from published measurements of each instrument (rounded). */
const MODES: Record<'marimba' | 'glockenspiel' | 'kalimba' | 'steeldrum', { partials: Partial[]; strike: number; duration: number }> = {
  // Marimba bars are tuned so the 2nd mode is ~4× and the 3rd ~10× the fundamental.
  marimba: {
    partials: [
      { ratio: 1, amp: 1, t60: 0.9 },
      { ratio: 3.93, amp: 0.28, t60: 0.25 },
      { ratio: 9.2, amp: 0.08, t60: 0.08 },
    ],
    strike: 0.25,
    duration: 0.9,
  },
  // Free-free metal bar: inharmonic 2.76, 5.40, 8.93.
  glockenspiel: {
    partials: [
      { ratio: 1, amp: 1, t60: 2.2 },
      { ratio: 2.76, amp: 0.45, t60: 0.9 },
      { ratio: 5.4, amp: 0.25, t60: 0.45 },
      { ratio: 8.93, amp: 0.12, t60: 0.25 },
    ],
    strike: 0.08,
    duration: 1.6,
  },
  // Kalimba tines: strong fundamental, a bright upper mode near 5.9×, quick "tink".
  kalimba: {
    partials: [
      { ratio: 1, amp: 1, t60: 1.2 },
      { ratio: 5.9, amp: 0.3, t60: 0.12 },
      { ratio: 2, amp: 0.08, t60: 0.5 },
    ],
    strike: 0.15,
    duration: 1.1,
  },
  // Steel pan notes are tuned so octave and twelfth partials ring with the fundamental.
  steeldrum: {
    partials: [
      { ratio: 1, amp: 1, t60: 1.0 },
      { ratio: 2, amp: 0.6, t60: 0.8 },
      { ratio: 3, amp: 0.3, t60: 0.5 },
      { ratio: 4.02, amp: 0.12, t60: 0.3 },
    ],
    strike: 0.05,
    duration: 1.0,
  },
};

/** Deterministic noise so renders are reproducible (and testable). */
function noiseGen(seed = 1): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 0xffffffff) * 2 - 1;
  };
}

function normalize(buf: Float32Array, peak = 0.9): Float32Array {
  let max = 0;
  for (const v of buf) max = Math.max(max, Math.abs(v));
  if (max > 0) {
    const k = peak / max;
    for (let i = 0; i < buf.length; i++) buf[i] *= k;
  }
  return buf;
}

/** Short fade at the end so buffers never click. */
function fadeOut(buf: Float32Array, sr: number, seconds = 0.02): Float32Array {
  const n = Math.min(buf.length, Math.floor(sr * seconds));
  for (let i = 0; i < n; i++) buf[buf.length - 1 - i] *= i / n;
  return buf;
}

export function renderModal(kind: keyof typeof MODES, freq: number, sr: number): Float32Array {
  const spec = MODES[kind];
  const n = Math.floor(spec.duration * sr);
  const out = new Float32Array(n);
  const nyquist = sr / 2;
  for (const p of spec.partials) {
    const f = freq * p.ratio;
    if (f >= nyquist * 0.9) continue;
    const w = (2 * Math.PI * f) / sr;
    const decay = Math.log(1000) / (p.t60 * sr); // -60 dB over t60
    for (let i = 0; i < n; i++) out[i] += p.amp * Math.sin(w * i) * Math.exp(-decay * i);
  }
  // Mallet/thumb strike: a few milliseconds of decaying, lowpassed noise.
  const rnd = noiseGen(Math.round(freq));
  const strikeLen = Math.floor(0.006 * sr);
  let lp = 0;
  for (let i = 0; i < strikeLen; i++) {
    lp += 0.35 * (rnd() - lp);
    out[i] += spec.strike * lp * (1 - i / strikeLen);
  }
  // 2 ms attack ramp avoids a click on the very first sample.
  const att = Math.floor(0.002 * sr);
  for (let i = 0; i < att; i++) out[i] *= i / att;
  return fadeOut(normalize(out), sr);
}

/** Karplus–Strong plucked string (harp-like with a bright, slightly damped decay). */
export function renderPluck(freq: number, sr: number, duration = 1.4, brightness = 0.5): Float32Array {
  const n = Math.floor(duration * sr);
  const out = new Float32Array(n);
  const period = Math.max(2, Math.round(sr / freq));
  const ring = new Float32Array(period);
  const rnd = noiseGen(Math.round(freq * 7));
  // Excite with lowpassed noise: lower brightness = softer, rounder pluck.
  let lp = 0;
  for (let i = 0; i < period; i++) {
    lp += (0.2 + 0.8 * brightness) * (rnd() - lp);
    ring[i] = lp;
  }
  // Decay factor tuned so the note lasts about `duration` regardless of pitch.
  const loss = Math.pow(0.001, 1 / (duration * freq));
  let idx = 0;
  for (let i = 0; i < n; i++) {
    const next = (idx + 1) % period;
    const v = ring[idx];
    ring[idx] = loss * 0.5 * (v + ring[next]);
    out[i] = v;
    idx = next;
  }
  return fadeOut(normalize(out), sr);
}

/** Wood block: a damped resonant "tock". */
export function renderWoodblock(freq: number, sr: number): Float32Array {
  const n = Math.floor(0.18 * sr);
  const out = new Float32Array(n);
  const w = (2 * Math.PI * freq) / sr;
  const w2 = (2 * Math.PI * freq * 2.6) / sr;
  const rnd = noiseGen(Math.round(freq));
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    out[i] = Math.sin(w * i) * Math.exp(-t * 45) + 0.4 * Math.sin(w2 * i) * Math.exp(-t * 80) + (t < 0.004 ? rnd() * 0.5 * (1 - t / 0.004) : 0);
  }
  return fadeOut(normalize(out), sr, 0.01);
}

/** Low tom: pitch drops as the drum head settles. Used for "blocked / error". */
export function renderTom(freq: number, sr: number): Float32Array {
  const n = Math.floor(0.45 * sr);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const f = freq * (1 + 0.6 * Math.exp(-t * 25));
    phase += (2 * Math.PI * f) / sr;
    out[i] = Math.sin(phase) * Math.exp(-t * 9);
  }
  return fadeOut(normalize(out), sr);
}

export function renderStruck(kind: StruckInstrument, freq: number, sr: number): Float32Array {
  switch (kind) {
    case 'harp':
      return renderPluck(freq, sr);
    case 'woodblock':
      return renderWoodblock(freq, sr);
    case 'tom':
      return renderTom(freq, sr);
    default:
      return renderModal(kind, freq, sr);
  }
}

// ---------------------------------------------------------------------------
// Sustained voices for the six colours
// ---------------------------------------------------------------------------

export type SustainedInstrument = 'cello' | 'trumpet' | 'flute' | 'clarinet' | 'vibraphone' | 'organ';

export interface VoiceSpec {
  /** Amplitudes of harmonics 1..n (index 0 = fundamental). */
  harmonics: number[];
  attack: number; // seconds
  release: number; // seconds
  /** Pitch vibrato (depth as a fraction of frequency). */
  vibrato?: { rate: number; depth: number };
  /** Amplitude tremolo (vibraphone motor). */
  tremolo?: { rate: number; depth: number };
  filterHz: number;
  /** Relative loudness so instruments sound equally loud. */
  level: number;
}

export const VOICES: Record<SustainedInstrument, VoiceSpec> = {
  // Bowed string: rich, saw-like spectrum, slow bow attack, expressive vibrato.
  cello: { harmonics: [1, 0.75, 0.6, 0.45, 0.38, 0.3, 0.22, 0.16, 0.12, 0.08], attack: 0.09, release: 0.25, vibrato: { rate: 5.5, depth: 0.004 }, filterHz: 2400, level: 0.55 },
  // Brass: very bright, quick attack.
  trumpet: { harmonics: [1, 0.95, 0.85, 0.7, 0.55, 0.42, 0.3, 0.2, 0.14, 0.09, 0.06], attack: 0.04, release: 0.15, vibrato: { rate: 5, depth: 0.002 }, filterHz: 3200, level: 0.45 },
  // Flute: nearly pure, weak overtones, breathy vibrato.
  flute: { harmonics: [1, 0.22, 0.07, 0.03], attack: 0.07, release: 0.2, vibrato: { rate: 5, depth: 0.005 }, filterHz: 5000, level: 0.9 },
  // Clarinet: a closed pipe, so odd harmonics dominate (hollow sound).
  clarinet: { harmonics: [1, 0.05, 0.75, 0.04, 0.5, 0.03, 0.32, 0.02, 0.18], attack: 0.05, release: 0.18, filterHz: 3000, level: 0.6 },
  // Vibraphone: bar fundamental + 4th harmonic, with the motor's tremolo.
  vibraphone: { harmonics: [1, 0, 0, 0.18, 0, 0, 0, 0, 0, 0.04], attack: 0.01, release: 0.6, tremolo: { rate: 5.5, depth: 0.35 }, filterHz: 5000, level: 0.85 },
  // Pipe organ: drawbar-style registration, no vibrato.
  organ: { harmonics: [1, 0.7, 0.45, 0.5, 0, 0.3, 0, 0.25], attack: 0.03, release: 0.12, filterHz: 3500, level: 0.55 },
};

/** Real/imag arrays for AudioContext.createPeriodicWave. */
export function periodicWaveTables(spec: VoiceSpec): { real: Float32Array; imag: Float32Array } {
  const n = spec.harmonics.length + 1;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  spec.harmonics.forEach((a, i) => (imag[i + 1] = a));
  return { real, imag };
}
