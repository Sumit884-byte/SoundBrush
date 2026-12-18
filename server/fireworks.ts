/**
 * Fireworks AI provider (https://fireworks.ai), used by the hosted version on
 * Vercel. Fireworks speaks the OpenAI chat-completions format, so this turns the
 * app's Ollama-style messages into that shape. The key stays on the server.
 */
import type { AiConfig, ChatMessage, ChatResult, HandlerResult } from './describe.ts';

export const FIREWORKS_HOST = 'https://api.fireworks.ai/inference/v1';
/** Fireworks' router picks a fast model that fits the request (images included). */
export const FIREWORKS_DEFAULT_MODEL = 'auto';
/** Routed models often reason before answering; that counts against max_tokens. */
const REASONING_ROOM = 2048;

type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

export function toOpenAiMessages(messages: ChatMessage[]): { role: string; content: string | Part[] }[] {
  return messages.map((m) =>
    m.images?.length
      ? {
          role: m.role,
          content: [
            { type: 'text', text: m.content },
            ...m.images.map((b64): Part => ({ type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } })),
          ],
        }
      : { role: m.role, content: m.content },
  );
}

function fail(status: number, error: string): ChatResult {
  return { ok: false, result: { status, body: { error } } };
}

export async function fireworksChat(
  cfg: AiConfig,
  messages: ChatMessage[],
  opts: { format?: object; maxTokens?: number; temperature?: number },
  fetchImpl: typeof fetch,
): Promise<ChatResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  try {
    const res = await fetchImpl(`${cfg.host}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey ?? ''}` },
      signal: controller.signal,
      body: JSON.stringify({
        model: cfg.model,
        stream: false,
        temperature: opts.temperature ?? 0.3,
        max_tokens: (opts.maxTokens ?? 220) + REASONING_ROOM,
        reasoning_effort: 'low',
        ...(opts.format ? { response_format: { type: 'json_schema', json_schema: { name: 'result', schema: opts.format } } } : {}),
        messages: toOpenAiMessages(messages),
      }),
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) return fail(502, 'The online AI key was refused.');
      if (res.status === 402 || res.status === 429) return fail(503, 'The online AI is out of credits or busy. Try again later.');
      if (res.status === 404) return fail(502, `The online model "${cfg.model}" was not found.`);
      return fail(502, `The online AI returned an error (${res.status}).`);
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    return { ok: true, text: data.choices?.[0]?.message?.content ?? '' };
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    return fail(503, aborted ? 'The online AI took too long to answer.' : 'The online AI could not be reached.');
  } finally {
    clearTimeout(timer);
  }
}

export async function fireworksHealth(cfg: AiConfig, fetchImpl: typeof fetch): Promise<HandlerResult> {
  try {
    const res = await fetchImpl(`${cfg.host}/models`, {
      headers: { Authorization: `Bearer ${cfg.apiKey ?? ''}` },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return { status: 200, body: { ai: false, model: cfg.model, reason: 'The online AI key was refused.' } };
    return { status: 200, body: { ai: true, model: cfg.model } };
  } catch {
    return { status: 200, body: { ai: false, model: cfg.model, reason: 'The online AI could not be reached.' } };
  }
}
