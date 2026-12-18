import { hostedConfig, json } from '../_shared.ts';

// The hosted version has one model (Fireworks); the local Ollama picker has nothing to list.
export function GET(): Response {
  const cfg = hostedConfig();
  return json({ status: 200, body: { defaultModel: cfg.model, ollama: [], geminiConfigured: false, gemini: [] } });
}
