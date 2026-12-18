import { describe, expect, it } from 'vitest';
import { colourSvg, tactileSvg } from '../../src/export/svg';
import { describeShape } from '../../src/core/describe';
import { containsPoint, shapeContaining } from '../../src/core/geometry';
import { widthFor } from '../../src/core/render';
import { makeShape, Scene } from '../../src/core/scene';
import { dragShapePoints, TOOLS } from '../../src/core/tools';
import { sampleOutline } from '../../src/core/describe';
import { directionToGuide, scoreStroke, strokeAccuracy } from '../../src/lessons/guide';
import { sanitizeShape } from '../../src/storage/gallery';
import { EARCONS } from '../../src/audio/earcons';

const circle = makeShape({ type: 'circle', points: [{ x: 500, y: 500 }, { x: 600, y: 500 }], color: 'red' });
const rect = makeShape({ type: 'rect', points: [{ x: 100, y: 100 }, { x: 300, y: 200 }], color: 'blue' });
const triangle = makeShape({
  type: 'stroke',
  points: [{ x: 700, y: 700 }, { x: 900, y: 700 }, { x: 800, y: 550 }, { x: 702, y: 698 }],
  color: 'green',
});
const line = makeShape({ type: 'line', points: [{ x: 0, y: 900 }, { x: 400, y: 900 }], color: 'black' });

describe('fill: point in shape', () => {
  it('finds points inside circles, rectangles and closed freehand outlines', () => {
    expect(containsPoint(circle, { x: 550, y: 520 })).toBe(true);
    expect(containsPoint(circle, { x: 690, y: 690 })).toBe(false);
    expect(containsPoint(rect, { x: 200, y: 150 })).toBe(true);
    expect(containsPoint(triangle, { x: 800, y: 660 })).toBe(true);
    expect(containsPoint(triangle, { x: 720, y: 560 })).toBe(false);
  });

  it('never fills an open line', () => {
    expect(containsPoint(line, { x: 200, y: 900 })).toBe(false);
  });

  it('picks the topmost shape when shapes overlap', () => {
    const small = makeShape({ type: 'circle', points: [{ x: 500, y: 500 }, { x: 530, y: 500 }], color: 'yellow' });
    expect(shapeContaining([circle, small], { x: 505, y: 505 })?.id).toBe(small.id);
    expect(shapeContaining([small, circle], { x: 505, y: 505 })?.id).toBe(circle.id);
  });
});

describe('scene edits', () => {
  it('erases several shapes as one undo step', () => {
    const s = new Scene();
    const a = s.add(circle);
    const b = s.add(rect);
    s.add(line);
    expect(s.removeMany([a.id, b.id]).map((x) => x.id)).toEqual([a.id, b.id]);
    expect(s.size).toBe(1);
    s.undo();
    expect(s.size).toBe(3);
  });

  it('brings shapes to the front and sends them to the back', () => {
    const s = new Scene();
    s.add(circle);
    s.add(rect);
    s.add(line);
    expect(s.reorder(circle.id, 'front')).toBe(true);
    expect(s.all.map((x) => x.id)).toEqual([rect.id, line.id, circle.id]);
    expect(s.reorder(circle.id, 'front')).toBe(false);
    expect(s.reorder(line.id, 'back')).toBe(true);
    expect(s.all[0].id).toBe(line.id);
  });

  it('sets and removes a fill, and stores brush sizes compactly', () => {
    const s = new Scene();
    s.add(circle);
    expect(s.update(circle.id, { fill: 'yellow' })?.fill).toBe('yellow');
    expect('fill' in s.update(circle.id, { fill: undefined })!).toBe(false);
    const thick = s.add({ ...line, size: 'thick' } as never);
    expect(thick.size).toBe('thick');
    expect(makeShape({ type: 'line', points: line.points, color: 'black', size: 'medium' }).size).toBeUndefined();
  });

  it('keeps size and fill through save and load, and drops bad values', () => {
    const saved = JSON.parse(JSON.stringify({ ...circle, size: 'thick', fill: 'blue' }));
    expect(sanitizeShape(saved)).toMatchObject({ size: 'thick', fill: 'blue' });
    const bad = sanitizeShape({ ...saved, size: 'huge', fill: 'pink' })!;
    expect(bad.size).toBeUndefined();
    expect(bad.fill).toBeUndefined();
  });
});

describe('drawing tools', () => {
  it('builds line, rectangle and circle geometry from a drag', () => {
    const drag = [{ x: 300, y: 400 }, { x: 250, y: 300 }, { x: 100, y: 200 }];
    expect(dragShapePoints('line', drag)).toEqual([{ x: 300, y: 400 }, { x: 100, y: 200 }]);
    expect(dragShapePoints('rect', drag)).toEqual([{ x: 100, y: 200 }, { x: 300, y: 400 }]);
    expect(dragShapePoints('circle', drag)[0]).toEqual({ x: 300, y: 400 }); // centre where the drag began
  });

  it('gives every tool its own key and its own note, climbing in toolbar order', () => {
    expect(new Set(TOOLS.map((t) => t.key)).size).toBe(TOOLS.length);
    const roots = TOOLS.map((t) => EARCONS[t.earcon].root);
    expect(roots).toEqual([...roots].sort((a, b) => a - b));
    expect(new Set(roots).size).toBe(roots.length);
  });

  it('scales line width by brush size', () => {
    expect(widthFor({ size: 'thin' })).toBe(5);
    expect(widthFor({})).toBe(10);
    expect(widthFor({ size: 'thick' }, 14)).toBe(28);
  });

  it('describes fills and non-default sizes, and exports them', () => {
    const filled = { ...circle, fill: 'yellow' as const, size: 'thick' as const };
    expect(describeShape(filled)).toMatch(/^thick red circle filled yellow/);
    expect(colourSvg([filled])).toContain('stroke-width="20"');
    expect(tactileSvg([filled])).toContain('filled yellow');
    expect(tactileSvg([filled])).toContain('tex-grid'); // yellow's tactile texture
  });
});

describe('lessons: several strokes per step', () => {
  const guide = makeShape({ type: 'circle', points: [{ x: 500, y: 500 }, { x: 700, y: 500 }], color: 'black' });
  const arc = (from: number, to: number) =>
    Array.from({ length: 30 }, (_, i) => {
      const a = from + ((to - from) * i) / 29;
      return { x: 500 + 200 * Math.cos(a), y: 500 + 200 * Math.sin(a) };
    });

  it('two halves drawn separately score as a complete circle', () => {
    const top = arc(Math.PI, 2 * Math.PI);
    const bottom = arc(0, Math.PI);
    expect(scoreStroke(top, guide).coverage).toBeLessThan(0.7);
    const both = scoreStroke([top, bottom], guide);
    expect(both.coverage).toBeGreaterThan(0.95);
    expect(both.score).toBeGreaterThanOrEqual(95);
  });

  it('does not invent a line between the end of one piece and the start of the next', () => {
    // Two short arcs on opposite sides: joining them would cross the middle, off the guide.
    const r = scoreStroke([arc(0, 0.5), arc(Math.PI, Math.PI + 0.5)], guide);
    expect(r.accuracy).toBe(1);
  });

  it('judges a single piece by how much of it is on the guide', () => {
    expect(strokeAccuracy(arc(0, 1), guide)).toBe(1);
    expect(strokeAccuracy(sampleOutline(guide, 15).map((p) => ({ x: p.x + 300, y: p.y })), guide)).toBeLessThan(0.5);
  });

  it('gives a short direction word and the nearest guide point for the beacon', () => {
    const d = directionToGuide({ x: 500, y: 100 }, guide);
    expect(d.word).toBe('down');
    expect(d.nearest.y).toBeCloseTo(300, 0);
    expect(directionToGuide({ x: 700, y: 500 }, guide).word).toBe('');
  });
});

describe('Fireworks provider', () => {
  it('is chosen when FIREWORKS_API_KEY is set, and sends images in OpenAI format', async () => {
    const { configFromEnv, runChat: ollamaChat } = await import('../../server/describe.ts');
    expect(configFromEnv({}).provider).toBeUndefined();
    const cfg = configFromEnv({ FIREWORKS_API_KEY: 'k', OLLAMA_API_KEY: 'o' });
    expect(cfg).toMatchObject({ provider: 'fireworks', model: 'auto', apiKey: 'k' });
    let sent: { url: string; auth: string; body: any } | null = null;
    const fake = (async (url: string, init: RequestInit) => {
      sent = { url, auth: (init.headers as Record<string, string>).Authorization, body: JSON.parse(init.body as string) };
      return new Response(JSON.stringify({ choices: [{ message: { content: 'A house.' } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await ollamaChat(cfg, [{ role: 'user', content: 'What is it?', images: ['AAAA'] }], { format: { type: 'object' } }, fake);
    expect(r).toMatchObject({ ok: true, text: 'A house.', usedModel: 'auto' });
    expect(sent!.url).toBe('https://api.fireworks.ai/inference/v1/chat/completions');
    expect(sent!.auth).toBe('Bearer k');
    expect(sent!.body.messages[0].content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } });
    expect(sent!.body.response_format.type).toBe('json_schema');
  });

  it('turns a refused or out-of-credit key into a friendly error', async () => {
    const { configFromEnv, runChat: ollamaChat } = await import('../../server/describe.ts');
    const cfg = configFromEnv({ FIREWORKS_API_KEY: 'k' });
    const status = (s: number) => (async () => new Response('{}', { status: s })) as unknown as typeof fetch;
    const r403 = await ollamaChat(cfg, [{ role: 'user', content: 'x' }], {}, status(403));
    const r402 = await ollamaChat(cfg, [{ role: 'user', content: 'x' }], {}, status(402));
    expect(r403.ok || r403.result.body.error).toMatch(/refused/);
    expect(r402.ok || r402.result.body.error).toMatch(/credits/);
  });
});
