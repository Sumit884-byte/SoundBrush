/**
 * Shared glue for the Vercel serverless functions in /api. They reuse the same
 * handlers as the local Vite server (server/*.ts) and talk to Fireworks AI with
 * FIREWORKS_API_KEY, which lives only in Vercel's environment, never in the page.
 */
import { configFromEnv, type AiConfig, type HandlerResult } from '../server/describe.ts';

export const MAX_BODY = 4 * 1024 * 1024; // Vercel's request limit is 4.5 MB

export function hostedConfig(): AiConfig {
  return configFromEnv(process.env);
}

export function json(r: HandlerResult): Response {
  return new Response(JSON.stringify(r.body), {
    status: r.status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** POST endpoint: parse a bounded JSON body and hand it to a handler. */
export function post(handler: (body: unknown, cfg: AiConfig) => Promise<HandlerResult>) {
  return async (request: Request): Promise<Response> => {
    const cfg = hostedConfig();
    if (!cfg.apiKey) return json({ status: 503, body: { error: 'The online AI is not configured.' } });
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ status: 413, body: { error: 'Request too large.' } });
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    return json(await handler(body, cfg));
  };
}
