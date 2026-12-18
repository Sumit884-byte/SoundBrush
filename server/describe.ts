/**
 * Local "What does this look like?" endpoint. Talks to an Ollama server on this
 * machine; nothing is sent to the internet. Framework-agnostic: it takes a
 * parsed body and returns a status + JSON, so it can be mounted in Vite (dev and
 * preview) or any Node server.
 */

import { FIREWORKS_DEFAULT_MODEL, FIREWORKS_HOST, fireworksChat, fireworksHealth } from './fireworks.ts';

export type Focus = 'shape' | 'colour' | 'mood' | 'question';
export type Purpose = 'describe' | 'alttext';

export interface ShapeSummary {
  n: number;
  label: string;
  color: string;
  type: string;
  area: string;
  size: string;
}

export interface DescribeRequest {
  image: string; // base64 PNG, no data: prefix
  shapes: ShapeSummary[];
  focus: Focus;
  question?: string;
  purpose?: Purpose;
}

export interface AiConfig {
  /** 'ollama' (default, local) or 'fireworks' (hosted, needs FIREWORKS_API_KEY). */
  provider?: 'ollama' | 'fireworks';
  host: string;
  model: string;
  timeoutMs: number;
  /** Provider key (Fireworks or Ollama Cloud). Only set on a server, never in the browser. */
  apiKey?: string;
  /** Turn thinking off for models that think by default (faster answers). */
  think?: boolean;
}

function authHeaders(cfg: AiConfig): Record<string, string> {
  return cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {};
}

export function configFromEnv(env: Record<string, string | undefined> = process.env): AiConfig {
  if (env.FIREWORKS_API_KEY) {
    return {
      provider: 'fireworks',
      host: FIREWORKS_HOST,
      model: env.FIREWORKS_MODEL || FIREWORKS_DEFAULT_MODEL,
      timeoutMs: Math.max(5, Number(env.FIREWORKS_TIMEOUT) || 60) * 1000,
      apiKey: env.FIREWORKS_API_KEY,
    };
  }
  return {
    host: (env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, ''),
    model: env.OLLAMA_MODEL || 'qwen3-vl:8b-instruct',
    timeoutMs: Math.max(5, Number(env.OLLAMA_TIMEOUT) || 90) * 1000,
    ...(env.OLLAMA_API_KEY ? { apiKey: env.OLLAMA_API_KEY } : {}),
    ...(env.OLLAMA_THINK === 'false' ? { think: false } : env.OLLAMA_THINK === 'true' ? { think: true } : {}),
  };
}

export const SYSTEM_PROMPT = `You describe drawings for blind and low-vision artists who made them using sound and touch.
Rules:
- Answer in 2 to 4 short, plain sentences. No lists, no markdown, no emoji.
- Use the artist's own shape names (labels) whenever they apply.
- Be honest and concrete. If something looks wrong, unfinished or ambiguous, say so kindly and specifically.
- Locate things using a 3 by 3 grid: top left, top centre, top right, middle left, centre, middle right, bottom left, bottom centre, bottom right. Example: "There is a gap between the ear and the head, top right."
- Never be patronising. Do not praise by default, do not mention that the artist is blind, and do not apologise.`;

const FOCUS_PROMPTS: Record<Focus, string> = {
  shape: 'Describe what the drawing looks like overall: the main shapes, how they relate, and anything that looks disconnected or misplaced.',
  colour: 'Focus on colour: which colours are used where, how they work together, and whether any colour choice stands out.',
  mood: 'Focus on mood: what feeling the drawing gives a sighted viewer and why (composition, colour, balance).',
  question: 'Answer the artist\'s question directly first, then add one useful detail.',
};

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_QUESTION = 500;

export function validate(body: unknown): { ok: true; req: DescribeRequest } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Request body must be JSON.' };
  const b = body as Record<string, unknown>;
  if (typeof b.image !== 'string' || b.image.length < 100) return { ok: false, error: 'Missing drawing image.' };
  if (b.image.length > (MAX_IMAGE_BYTES * 4) / 3) return { ok: false, error: 'Drawing image is too large.' };
  if (!/^[A-Za-z0-9+/=]+$/.test(b.image.slice(0, 200))) return { ok: false, error: 'Image must be base64.' };
  const focus = (['shape', 'colour', 'mood', 'question'] as const).find((f) => f === b.focus) ?? 'shape';
  const shapes = Array.isArray(b.shapes) ? b.shapes.slice(0, 200).filter(isShapeSummary) : [];
  const question = typeof b.question === 'string' ? b.question.slice(0, MAX_QUESTION) : '';
  if (focus === 'question' && !question.trim()) return { ok: false, error: 'Please type a question.' };
  const purpose: Purpose = b.purpose === 'alttext' ? 'alttext' : 'describe';
  return { ok: true, req: { image: b.image, shapes, focus, question, purpose } };
}

function isShapeSummary(s: unknown): s is ShapeSummary {
  if (!s || typeof s !== 'object') return false;
  const r = s as Record<string, unknown>;
  return typeof r.n === 'number' && ['label', 'color', 'type', 'area', 'size'].every((k) => typeof r[k] === 'string');
}

export function buildUserPrompt(req: DescribeRequest): string {
  const list = req.shapes.length
    ? req.shapes
        .map((s) => `${s.n}. ${s.label ? `"${s.label.slice(0, 60)}" — ` : ''}${s.color} ${s.type}, ${s.area}, ${s.size}`)
        .join('\n')
    : '(no shapes)';
  if (req.purpose === 'alttext') {
    return `Write alt text for this drawing so sighted and blind people can share it. One or two sentences, under 40 words, describing what it depicts using the artist's labels. Do not start with "Image of".\n\nShapes the artist drew, in order:\n${list}`;
  }
  const ask = req.focus === 'question' ? `\n\nThe artist asks: "${req.question}"` : '';
  return `${FOCUS_PROMPTS[req.focus]}\n\nShapes the artist drew, in order (their own labels in quotes):\n${list}${ask}`;
}

/** Remove reasoning blocks and markdown that some local models emit. */
export function cleanAnswer(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/[*_#`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

export interface ChatMessage {
  role: 'system' | 'user';
  content: string;
  images?: string[];
}

export type ChatResult = { ok: true; text: string } | { ok: false; result: HandlerResult };

/**
 * One non-streaming chat call to the local Ollama server. `format` may be a
 * JSON schema, which makes Ollama constrain the output to that shape.
 */
export async function ollamaChat(
  cfg: AiConfig,
  messages: ChatMessage[],
  opts: { format?: object; maxTokens?: number; temperature?: number } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<ChatResult> {
  if (cfg.provider === 'fireworks') return fireworksChat(cfg, messages, opts, fetchImpl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  try {
    const res = await fetchImpl(`${cfg.host}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(cfg) },
      signal: controller.signal,
      body: JSON.stringify({
        model: cfg.model,
        stream: false,
        ...(cfg.think !== undefined ? { think: cfg.think } : {}),
        keep_alive: '10m',
        ...(opts.format ? { format: opts.format } : {}),
        options: { temperature: opts.temperature ?? 0.3, num_predict: opts.maxTokens ?? 220 },
        messages,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const missing = res.status === 404 || /not found/i.test(detail);
      return {
        ok: false,
        result: {
          status: 502,
          body: {
            error: missing
              ? `The local model "${cfg.model}" is not installed. Run: ollama pull ${cfg.model}`
              : `The local model returned an error (${res.status}).`,
          },
        },
      };
    }
    const data = (await res.json()) as { message?: { content?: string } };
    return { ok: true, text: data.message?.content ?? '' };
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      result: {
        status: 503,
        body: {
          error: aborted ? 'The local model took too long to answer.' : 'No local AI model is running. Start Ollama to get richer answers.',
        },
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function describe(body: unknown, cfg: AiConfig, fetchImpl: typeof fetch = fetch): Promise<HandlerResult> {
  const v = validate(body);
  if (!v.ok) return { status: 400, body: { error: v.error } };
  const r = await ollamaChat(
    cfg,
    [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildUserPrompt(v.req), images: [v.req.image] },
    ],
    {},
    fetchImpl,
  );
  if (!r.ok) return r.result;
  const text = cleanAnswer(r.text);
  if (!text) return { status: 502, body: { error: 'The local model gave an empty answer.' } };
  return { status: 200, body: { text, source: 'local-model', model: cfg.model } };
}

/** Is Ollama reachable, and is the configured model installed with vision support? */
export async function health(cfg: AiConfig, fetchImpl: typeof fetch = fetch): Promise<HandlerResult> {
  if (cfg.provider === 'fireworks') return fireworksHealth(cfg, fetchImpl);
  try {
    const res = await fetchImpl(`${cfg.host}/api/tags`, { headers: authHeaders(cfg), signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { status: 200, body: { ai: false, model: cfg.model, reason: 'Ollama is not responding.' } };
    const data = (await res.json()) as { models?: { name: string; capabilities?: string[] }[] };
    const m = data.models?.find((x) => x.name === cfg.model || x.name === `${cfg.model}:latest`);
    if (!m) return { status: 200, body: { ai: false, model: cfg.model, reason: `Model not installed. Run: ollama pull ${cfg.model}` } };
    return { status: 200, body: { ai: true, model: cfg.model } };
  } catch {
    return { status: 200, body: { ai: false, model: cfg.model, reason: 'Ollama is not running.' } };
  }
}
