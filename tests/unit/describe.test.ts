import { describe, expect, it } from 'vitest';
import { demoDrawing } from '../../src/core/demo';
import { describeLocally, describeShape, listEntry, summarizeScene } from '../../src/core/describe';
import { makeShape } from '../../src/core/scene';
import { buildUserPrompt, cleanAnswer, describe as describeHandler, validate } from '../../server/describe';
import { tactileSvg } from '../../src/export/svg';

describe('descriptions', () => {
  const sun = makeShape({ type: 'circle', points: [{ x: 800, y: 150 }, { x: 860, y: 150 }], color: 'red', label: 'sun' });
  it('explore phrase', () => {
    expect(describeShape(sun)).toBe('red circle, sun, small, top right');
  });
  it('list entry', () => {
    expect(listEntry(sun, 0)).toBe('1. red circle "sun", top right, small');
  });
  it('summary', () => {
    expect(summarizeScene([])).toBe('Empty canvas.');
    expect(summarizeScene(demoDrawing())).toContain('7 shapes');
  });
  it('built-in describer answers attachment questions', () => {
    const body = makeShape({ type: 'circle', points: [{ x: 500, y: 500 }, { x: 600, y: 500 }], color: 'black', label: 'body' });
    const tail = makeShape({ type: 'line', points: [{ x: 620, y: 500 }, { x: 800, y: 450 }], color: 'black', label: 'tail' });
    const answer = describeLocally([body, tail], 'question', 'is the tail attached to the body?');
    expect(answer).toMatch(/^No, there is a small gap/);
    const attached = makeShape({ type: 'line', points: [{ x: 600, y: 500 }, { x: 800, y: 450 }], color: 'black', label: 'tail' });
    expect(describeLocally([body, attached], 'question', 'is the tail attached to the body?')).toMatch(/^Yes/);
  });
  it('built-in describer gives at most 4 sentences for each focus', () => {
    for (const f of ['shape', 'colour', 'mood'] as const) {
      const text = describeLocally(demoDrawing(), f);
      expect(text.length).toBeGreaterThan(20);
      expect(text.split(/[.!?](\s|$)/).filter((x) => x && x.trim()).length).toBeLessThanOrEqual(4);
    }
  });
});

describe('local AI handler', () => {
  const image = 'A'.repeat(200);
  it('validates input', () => {
    expect(validate(null).ok).toBe(false);
    expect(validate({ image: 'short' }).ok).toBe(false);
    expect(validate({ image, focus: 'question', question: '' }).ok).toBe(false);
    expect(validate({ image, focus: 'shape' }).ok).toBe(true);
  });
  it('builds prompt with labels and question', () => {
    const v = validate({ image, focus: 'question', question: 'is it a cat?', shapes: [{ n: 1, label: 'ear', color: 'red', type: 'circle', area: 'top right', size: 'small' }] });
    if (!v.ok) throw new Error();
    const p = buildUserPrompt(v.req);
    expect(p).toContain('"ear"');
    expect(p).toContain('is it a cat?');
  });
  it('cleans model output', () => {
    expect(cleanAnswer('<think>hmm</think> **A** red  sun.')).toBe('A red sun.');
  });
  it('returns model text and handles an unreachable model', async () => {
    const ok = (async () => new Response(JSON.stringify({ message: { content: 'A house.' } }))) as typeof fetch;
    const r = await describeHandler({ image, focus: 'shape' }, { host: 'http://x', model: 'm', timeoutMs: 1000 }, ok);
    expect(r).toEqual({ status: 200, body: { text: 'A house.', source: 'local-model', model: 'm' } });
    const down = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch;
    const r2 = await describeHandler({ image, focus: 'shape' }, { host: 'http://x', model: 'm', timeoutMs: 1000 }, down);
    expect(r2.status).toBe(503);
  });
});

describe('tactile export', () => {
  it('contains braille labels, textures and legend', () => {
    const svg = tactileSvg(demoDrawing(), 'Demo');
    expect(svg).toContain('⠎⠥⠝'); // "sun"
    expect(svg).toContain('url(#tex-grid)'); // yellow sun
    expect(svg).toContain('legend');
    expect(svg).toContain('stroke-dasharray'); // open strokes
    expect(svg).not.toMatch(/fill="#(?!000|fff)/i); // only black and white
  });
});
