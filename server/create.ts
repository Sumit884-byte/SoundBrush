/**
 * Creative AI endpoints, all served by the local Ollama model:
 *  - lesson:  write a step-by-step drawing lesson for any subject
 *  - guess:   guess what a sketch depicts (Pictionary-style)
 *  - stylize: pick an art style and a title for a sketch
 * Replies are constrained with JSON schemas and validated again here, because
 * a model's output is untrusted input.
 */
import { humanizeLesson } from '../src/lessons/guide.ts';
import { findLesson } from '../src/lessons/library.ts';
import { LESSON_SCHEMA, sanitizeLesson } from '../src/lessons/types.ts';
import { ollamaChat, validate, type AiConfig, type HandlerResult } from './describe.ts';

const LESSON_SYSTEM = `You are an art teacher for blind and low-vision people who draw by sound on a square canvas.
Break the subject into 2 to 7 simple parts, from largest to smallest. Each part is ONE guide shape:
- circle: cx, cy, r
- rect: x, y, w, h (top-left corner, width, height)
- line: points [[x1,y1],[x2,y2]]
- polyline: points [[x,y], ...] (up to 8 points; repeat the first point to close it)
Coordinates are 0 to 1000; x grows to the right, y grows DOWNWARDS (0 is the top). Keep parts large (no part smaller than 40 units), connected where they should touch, and inside 60..940.
instruction: one or two short sentences a blind person can follow, naming the position (top left, centre…), the size, and what it touches. No visual jargon.
label: 1 to 3 words naming the part. color: one of black, red, blue, green, yellow, purple.
Think about the real object's proportions and orientation first (a rocket is tall and points up; a car is wide; a person stands upright).`;

/** Two real lessons as worked examples: they teach the coordinate system better than words. */
const EXAMPLES = ['House', 'Cat']
  .map((t) => findLesson(t))
  .filter((l) => !!l)
  .map((l) => `Example lesson for "${l!.title.toLowerCase()}":\n${JSON.stringify(l)}`)
  .join('\n\n');

export async function lesson(body: unknown, cfg: AiConfig, fetchImpl: typeof fetch = fetch): Promise<HandlerResult> {
  const subject = body && typeof body === 'object' && typeof (body as { subject?: unknown }).subject === 'string' ? (body as { subject: string }).subject.trim().slice(0, 80) : '';
  if (!subject) return { status: 400, body: { error: 'Say what you would like to draw.' } };
  const r = await ollamaChat(
    cfg,
    [
      { role: 'system', content: `${LESSON_SYSTEM}\n\n${EXAMPLES}` },
      { role: 'user', content: `Write a drawing lesson for: ${subject}. Title it "${subject}".` },
    ],
    { format: LESSON_SCHEMA, maxTokens: 1400, temperature: 0.4 },
    fetchImpl,
  );
  if (!r.ok) return r.result;
  try {
    const sane = sanitizeLesson(JSON.parse(r.text));
    const parsed = sane ? humanizeLesson(sane) : null;
    if (!parsed) return { status: 502, body: { error: 'The model did not produce a usable lesson. Try a simpler subject.' } };
    return { status: 200, body: { lesson: parsed, source: 'local-model' } };
  } catch {
    return { status: 502, body: { error: 'The model did not produce a usable lesson. Try again.' } };
  }
}

const GUESS_SCHEMA = {
  type: 'object',
  properties: {
    guess: { type: 'string' },
    alternatives: { type: 'array', items: { type: 'string' }, maxItems: 2 },
    reason: { type: 'string' },
  },
  required: ['guess', 'alternatives', 'reason'],
} as const;

export async function guess(body: unknown, cfg: AiConfig, fetchImpl: typeof fetch = fetch): Promise<HandlerResult> {
  // Same body as /api/describe; ignore focus.
  const v = validate({ ...(body as object), focus: 'shape' });
  if (!v.ok) return { status: 400, body: { error: v.error } };
  const r = await ollamaChat(
    cfg,
    [
      {
        role: 'system',
        content:
          'You play a guessing game with an artist who drew by sound. Look at the sketch and guess what it depicts, like Pictionary. Do NOT use the artist\'s labels as the answer; judge the shapes themselves. guess: 1 to 4 words, lower case. alternatives: up to 2 other guesses. reason: one short sentence naming the parts that led to your guess. Be honest if it is ambiguous.',
      },
      { role: 'user', content: 'What is this a drawing of?', images: [v.req.image] },
    ],
    { format: GUESS_SCHEMA, maxTokens: 160, temperature: 0.5 },
    fetchImpl,
  );
  if (!r.ok) return r.result;
  try {
    const g = JSON.parse(r.text) as { guess?: unknown; alternatives?: unknown; reason?: unknown };
    const str = (x: unknown) => (typeof x === 'string' ? x.replace(/[*_#`<>]/g, '').trim().slice(0, 60) : '');
    const out = {
      guess: str(g.guess),
      alternatives: (Array.isArray(g.alternatives) ? g.alternatives : []).map(str).filter(Boolean).slice(0, 2),
      reason: typeof g.reason === 'string' ? g.reason.replace(/[*_#`<>]/g, '').trim().slice(0, 240) : '',
    };
    if (!out.guess) throw new Error('empty');
    return { status: 200, body: { ...out, source: 'local-model' } };
  } catch {
    return { status: 502, body: { error: 'The model could not make a guess.' } };
  }
}

const STYLES = ['watercolour', 'neon', 'crayon', 'storybook'] as const;
const STYLIZE_SCHEMA = {
  type: 'object',
  properties: { style: { type: 'string', enum: [...STYLES] }, title: { type: 'string' }, reason: { type: 'string' } },
  required: ['style', 'title', 'reason'],
} as const;

export async function stylize(body: unknown, cfg: AiConfig, fetchImpl: typeof fetch = fetch): Promise<HandlerResult> {
  const v = validate({ ...(body as object), focus: 'shape' });
  if (!v.ok) return { status: 400, body: { error: v.error } };
  const labels = v.req.shapes.map((s) => s.label).filter(Boolean).join(', ') || 'none';
  const r = await ollamaChat(
    cfg,
    [
      {
        role: 'system',
        content:
          'You are an art director. Choose the art style that would make this sketch look best: watercolour (soft, gentle subjects), neon (night, space, energetic or abstract), crayon (playful, simple, childlike), storybook (scenes with sky, ground or characters). Also give the artwork a short, evocative title (2 to 5 words). reason: one short sentence.',
      },
      { role: 'user', content: `The artist's labels: ${labels}.`, images: [v.req.image] },
    ],
    { format: STYLIZE_SCHEMA, maxTokens: 120, temperature: 0.6 },
    fetchImpl,
  );
  if (!r.ok) return r.result;
  try {
    const s = JSON.parse(r.text) as { style?: string; title?: string; reason?: string };
    const style = STYLES.find((x) => x === s.style) ?? 'watercolour';
    const clean = (x: unknown, n: number) => (typeof x === 'string' ? x.replace(/[*_#`<>"]/g, '').trim().slice(0, n) : '');
    return { status: 200, body: { style, title: clean(s.title, 60) || 'Untitled', reason: clean(s.reason, 200), source: 'local-model' } };
  } catch {
    return { status: 502, body: { error: 'The model could not choose a style.' } };
  }
}
