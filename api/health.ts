import { health } from '../server/describe.ts';
import { hostedConfig, json } from './_shared.ts';

export async function GET(): Promise<Response> {
  const cfg = hostedConfig();
  if (!cfg.apiKey) return json({ status: 200, body: { ai: false, model: cfg.model, reason: 'The online AI is not configured.' } });
  return json(await health(cfg));
}
