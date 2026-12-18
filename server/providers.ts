import { GoogleGenAI } from '@google/genai';
import type { AiProviderId } from '../src/core/types.ts';
import type { AiConfig, ChatMessage, ChatResult } from './describe.ts';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

export const GEMINI_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Fast & Multimodal)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite' },
] as const;

export interface DiscoveredModel {
  id: string;
  label: string;
  provider: 'ollama' | 'gemini';
  vision: boolean;
}

export function resolveProviderChoice(raw: unknown): AiProviderId {
  if (raw === 'ollama' || raw === 'gemini' || raw === 'offline') return raw;
  return 'auto';
}

export function hasGeminiKey(cfg: AiConfig): boolean {
  return Boolean((cfg.geminiApiKey ?? process.env.GEMINI_API_KEY)?.trim());
}

function isVisionName(name: string): boolean {
  return /vl|vision|llava|minicpm-v|moondream|qwen.*vl|gemma3|llama3\.2-vision|bakllava|granite.*vision/i.test(name);
}

/** Query Ollama /api/tags and inspect /api/show capabilities to discover installed vision models. */
export async function listOllamaModels(host: string, fetchImpl: typeof fetch = fetch): Promise<DiscoveredModel[]> {
  try {
    const res = await fetchImpl(`${host}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return [];
    const data = (await res.json()) as { models?: { name: string }[] };
    const raw = (data.models ?? []).slice(0, 12);
    const out: DiscoveredModel[] = [];

    await Promise.all(
      raw.map(async (m) => {
        let vision = isVisionName(m.name);
        try {
          const showRes = await fetchImpl(`${host}/api/show`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: m.name }),
            signal: AbortSignal.timeout(1500),
          });
          if (showRes.ok) {
            const show = (await showRes.json()) as {
              capabilities?: string[];
              details?: { family?: string; families?: string[] };
            };
            const caps = show.capabilities ?? [];
            const fams = show.details?.families ?? (show.details?.family ? [show.details.family] : []);
            if (caps.includes('vision') || fams.some((f) => /clip|vision|mllama|vl/i.test(f))) {
              vision = true;
            }
          }
        } catch {
          /* fall back to name heuristic */
        }
        out.push({ id: m.name, label: `${m.name} (Local Ollama)`, provider: 'ollama', vision });
      }),
    );

    return out.sort((a, b) => Number(b.vision) - Number(a.vision) || a.id.localeCompare(b.id));
  } catch {
    return [];
  }
}

/** Server-side Gemini Interactions API call using @google/genai. */
export async function geminiChat(
  cfg: AiConfig,
  messages: ChatMessage[],
  opts: { format?: object; model?: string } = {},
): Promise<ChatResult> {
  const apiKey = (cfg.geminiApiKey ?? process.env.GEMINI_API_KEY)?.trim();
  if (!apiKey) {
    return {
      ok: false,
      result: {
        status: 503,
        body: { error: 'Cloud Gemini is not configured. Add GEMINI_API_KEY in Settings > Secrets, or use local Ollama.' },
      },
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const systemParts = messages.filter((m) => m.role === 'system').map((m) => m.content);
    const userMessages = messages.filter((m) => m.role === 'user');
    const lastUser = userMessages[userMessages.length - 1];
    const priorContext = userMessages
      .slice(0, -1)
      .map((m) => m.content)
      .join('\n');

    const promptText = [priorContext, lastUser?.content ?? ''].filter(Boolean).join('\n\n');
    const image = lastUser?.images?.[0];

    const input = image
      ? [
          { type: 'image' as const, mime_type: 'image/png', data: image },
          { type: 'text' as const, text: promptText },
        ]
      : promptText;

    const model = opts.model && opts.model.startsWith('gemini-') ? opts.model : DEFAULT_GEMINI_MODEL;

    const interaction = await ai.interactions.create({
      model,
      system_instruction: systemParts.join('\n\n') || undefined,
      input,
      ...(opts.format
        ? {
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: opts.format,
            },
          }
        : {}),
      store: false,
    });

    const text = interaction.output_text ?? '';
    if (!text.trim()) {
      return {
        ok: false,
        result: { status: 502, body: { error: 'Cloud Gemini returned an empty response.' } },
      };
    }
    return { ok: true, text };
  } catch (err) {
    return {
      ok: false,
      result: {
        status: 502,
        body: { error: err instanceof Error ? `Cloud Gemini error: ${err.message}` : 'Cloud Gemini request failed.' },
      },
    };
  }
}

export interface ProviderRequestOpts {
  provider?: AiProviderId;
  model?: string;
}

export function extractProviderOpts(body: unknown): ProviderRequestOpts {
  if (!body || typeof body !== 'object') return {};
  const b = body as Record<string, unknown>;
  const provider = resolveProviderChoice(b.provider);
  const model = typeof b.model === 'string' ? b.model.trim().slice(0, 80) : '';
  return { provider, model };
}
