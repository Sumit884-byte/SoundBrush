/**
 * Local neural text-to-speech with Kokoro-82M (Apache-2.0), running in Node via
 * ONNX Runtime. The model (~88 MB) is downloaded once into ./models by
 * `npm run setup:voice` (or on first use) and then works offline.
 *
 * Generation is serialised (one at a time, so the CPU isn't oversubscribed),
 * urgent requests jump ahead of background prefetches, and results are kept in
 * an LRU cache because the same phrases ("top left", shape names) repeat a lot.
 */
import path from 'node:path';

export interface TtsConfig {
  modelDir: string;
  modelId: string;
  dtype: 'q8' | 'q4' | 'fp32';
  defaultVoice: string;
}

export function ttsConfigFromEnv(env: Record<string, string | undefined> = process.env): TtsConfig {
  return {
    modelDir: path.resolve(env.KOKORO_MODEL_DIR || 'models'),
    modelId: env.KOKORO_MODEL || 'onnx-community/Kokoro-82M-v1.0-ONNX',
    dtype: (env.KOKORO_DTYPE as TtsConfig['dtype']) || 'q8',
    defaultVoice: env.KOKORO_VOICE || 'af_heart',
  };
}

/** Voices offered in the UI: a small, clear, varied set. */
export const VOICE_CHOICES: { id: string; name: string }[] = [
  { id: 'af_heart', name: 'Heart (US, warm)' },
  { id: 'af_bella', name: 'Bella (US, bright)' },
  { id: 'am_michael', name: 'Michael (US, calm)' },
  { id: 'am_puck', name: 'Puck (US, lively)' },
  { id: 'bf_emma', name: 'Emma (UK)' },
  { id: 'bm_george', name: 'George (UK)' },
];
const VOICE_IDS = new Set(VOICE_CHOICES.map((v) => v.id));

interface KokoroLike {
  generate(text: string, opts: { voice: string; speed: number }): Promise<{ audio: Float32Array; sampling_rate: number }>;
}

/** Encode mono float samples as a 16-bit PCM WAV file. */
export function encodeWav(samples: Float32Array, sampleRate: number): Buffer {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), 44 + i * 2);
  }
  return buf;
}

/** Trim leading/trailing near-silence so speech starts immediately. */
export function trimSilence(samples: Float32Array, sampleRate: number, threshold = 0.01): Float32Array {
  let start = 0;
  let end = samples.length;
  while (start < end && Math.abs(samples[start]) < threshold) start++;
  while (end > start && Math.abs(samples[end - 1]) < threshold) end--;
  const pad = Math.floor(sampleRate * 0.02);
  return samples.subarray(Math.max(0, start - pad), Math.min(samples.length, end + pad));
}

export class LruCache<V> {
  private map = new Map<string, V>();
  constructor(private readonly max: number) {}
  get(key: string): V | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }
  set(key: string, v: V): void {
    this.map.delete(key);
    this.map.set(key, v);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
  get size(): number {
    return this.map.size;
  }
}

interface Job {
  key: string;
  text: string;
  voice: string;
  speed: number;
  urgent: boolean;
  waiters: { resolve: (b: Buffer) => void; reject: (e: unknown) => void }[];
}

export class KokoroService {
  private model: Promise<KokoroLike> | null = null;
  private loadError: string | null = null;
  private cache = new LruCache<Buffer>(600);
  private queue: Job[] = [];
  private busy = false;

  constructor(
    private readonly cfg: TtsConfig,
    private readonly loader: (cfg: TtsConfig) => Promise<KokoroLike> = loadKokoro,
  ) {}

  /** Start loading the model in the background (e.g. at server start). */
  warm(): void {
    void this.load().catch(() => {});
  }

  status(): { ready: boolean; loading: boolean; error: string | null; voices: typeof VOICE_CHOICES; defaultVoice: string } {
    return {
      ready: this.model !== null && this.loadError === null && this.loaded,
      loading: this.model !== null && !this.loaded && this.loadError === null,
      error: this.loadError,
      voices: VOICE_CHOICES,
      defaultVoice: this.cfg.defaultVoice,
    };
  }

  private loaded = false;

  private load(): Promise<KokoroLike> {
    if (!this.model) {
      this.model = this.loader(this.cfg).then(
        (m) => {
          this.loaded = true;
          return m;
        },
        (err: unknown) => {
          this.loadError = err instanceof Error ? err.message : String(err);
          this.model = null; // allow a retry later
          throw err;
        },
      );
    }
    return this.model;
  }

  /** Synthesize text to a WAV. Urgent requests are served before prefetches. */
  synthesize(text: string, voice?: string, speed = 1, urgent = true): Promise<Buffer> {
    const clean = text.replace(/\s+/g, ' ').trim().slice(0, 600);
    const v = voice && VOICE_IDS.has(voice) ? voice : this.cfg.defaultVoice;
    const sp = Math.min(2, Math.max(0.5, Number.isFinite(speed) ? speed : 1));
    const key = `${v}|${sp.toFixed(2)}|${clean}`;
    const hit = this.cache.get(key);
    if (hit) return Promise.resolve(hit);

    return new Promise((resolve, reject) => {
      const existing = this.queue.find((j) => j.key === key);
      if (existing) {
        existing.urgent ||= urgent;
        existing.waiters.push({ resolve, reject });
      } else {
        this.queue.push({ key, text: clean, voice: v, speed: sp, urgent, waiters: [{ resolve, reject }] });
      }
      // Bound the prefetch backlog so a big scene cannot starve the CPU.
      const prefetches = this.queue.filter((j) => !j.urgent);
      if (prefetches.length > 80) {
        const drop = prefetches[0];
        this.queue.splice(this.queue.indexOf(drop), 1);
        drop.waiters.forEach((w) => w.reject(new Error('dropped')));
      }
      void this.pump();
    });
  }

  private async pump(): Promise<void> {
    if (this.busy) return;
    const i = this.queue.findIndex((j) => j.urgent);
    const job = this.queue.splice(i >= 0 ? i : 0, 1)[0];
    if (!job) return;
    this.busy = true;
    try {
      const model = await this.load();
      const out = await model.generate(job.text, { voice: job.voice, speed: job.speed });
      const wav = encodeWav(trimSilence(out.audio, out.sampling_rate), out.sampling_rate);
      this.cache.set(job.key, wav);
      job.waiters.forEach((w) => w.resolve(wav));
    } catch (err) {
      job.waiters.forEach((w) => w.reject(err));
    } finally {
      this.busy = false;
      void this.pump();
    }
  }
}

async function loadKokoro(cfg: TtsConfig): Promise<KokoroLike> {
  const { env } = await import('@huggingface/transformers');
  env.cacheDir = cfg.modelDir;
  const { KokoroTTS } = await import('kokoro-js');
  const tts = await KokoroTTS.from_pretrained(cfg.modelId, { dtype: cfg.dtype, device: 'cpu' });
  return {
    async generate(text, opts) {
      const r = await tts.generate(text, { voice: opts.voice as 'af_heart', speed: opts.speed });
      return { audio: r.audio, sampling_rate: r.sampling_rate };
    },
  };
}
