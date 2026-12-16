import { describe, expect, it } from 'vitest';
import { splitSentences } from '../../src/feedback/kokoro';
import { encodeWav, KokoroService, LruCache, trimSilence } from '../../server/tts';
import { guess, lesson } from '../../server/create';

describe('kokoro server helpers', () => {
  it('encodes a valid 16-bit mono WAV', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 0.5]), 24000);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(wav.length).toBe(44 + 8);
    expect(wav.readInt16LE(46)).toBe(32767);
    expect(wav.readInt16LE(48)).toBe(-32768);
  });

  it('trims leading and trailing silence', () => {
    const s = new Float32Array(24000);
    s.fill(0.5, 10000, 12000);
    const t = trimSilence(s, 24000);
    expect(t.length).toBeLessThan(3500);
  });

  it('LRU evicts the least recently used entry', () => {
    const c = new LruCache<number>(2);
    c.set('a', 1);
    c.set('b', 2);
    c.get('a');
    c.set('c', 3);
    expect(c.get('b')).toBeUndefined();
    expect(c.get('a')).toBe(1);
  });

  it('serves urgent requests before prefetches, and caches results', async () => {
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const svc = new KokoroService({ modelDir: '', modelId: '', dtype: 'q8', defaultVoice: 'af_heart' }, async () => ({
      async generate(text) {
        await gate;
        order.push(text);
        return { audio: new Float32Array([0.5, 0.5]), sampling_rate: 24000 };
      },
    }));
    const first = svc.synthesize('first', undefined, 1, false);
    const low = svc.synthesize('later prefetch', undefined, 1, false);
    const urgent = svc.synthesize('urgent', undefined, 1, true);
    release();
    await Promise.all([first, low, urgent]);
    expect(order).toEqual(['first', 'urgent', 'later prefetch']);
    await svc.synthesize('urgent');
    expect(order).toHaveLength(3); // cached
  });
});

describe('client sentence splitting', () => {
  it('splits sentences and merges short fragments', () => {
    expect(splitSentences('Yes. The roof sits on the house. It is red!')).toEqual(['Yes. The roof sits on the house.', 'It is red!']);
    expect(splitSentences('no punctuation')).toEqual(['no punctuation']);
  });
});

describe('creative endpoints', () => {
  const cfg = { host: 'http://x', model: 'm', timeoutMs: 1000 };
  const reply = (content: unknown) => (async () => new Response(JSON.stringify({ message: { content: JSON.stringify(content) } }))) as typeof fetch;

  it('lesson: validates the model output', async () => {
    const ok = await lesson({ subject: 'rocket' }, cfg, reply({ title: 'Rocket', steps: [{ label: 'body', instruction: 'Tall rectangle.', color: 'red', guide: { type: 'rect', x: 400, y: 200, w: 200, h: 500 } }] }));
    expect(ok.status).toBe(200);
    expect((ok.body.lesson as { steps: unknown[] }).steps).toHaveLength(1);
    const bad = await lesson({ subject: 'rocket' }, cfg, reply({ title: 'x', steps: [] }));
    expect(bad.status).toBe(502);
    expect((await lesson({}, cfg, reply({}))).status).toBe(400);
  });

  it('guess: returns a cleaned guess', async () => {
    const r = await guess({ image: 'A'.repeat(200), shapes: [] }, cfg, reply({ guess: '**cat**', alternatives: ['fox'], reason: 'Pointy ears.' }));
    expect(r.body).toMatchObject({ guess: 'cat', alternatives: ['fox'], reason: 'Pointy ears.' });
  });
});
