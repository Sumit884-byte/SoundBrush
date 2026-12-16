import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import { guess, lesson, stylize } from './create.ts';
import { configFromEnv, describe, health, type HandlerResult } from './describe.ts';
import { KokoroService, ttsConfigFromEnv } from './tts.ts';

const MAX_BODY = 10 * 1024 * 1024;

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(null);
      }
    });
    req.on('error', reject);
  });
}

function send(res: ServerResponse, r: HandlerResult): void {
  if (res.writableEnded) return;
  res.statusCode = r.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(r.body));
}

type JsonHandler = (body: unknown) => Promise<HandlerResult>;

/**
 * Mounts the local API on Vite's dev and preview servers:
 *   GET  /api/health      local AI status
 *   POST /api/describe    "What does this look like?"
 *   POST /api/guess       guess what the sketch is
 *   POST /api/stylize     pick an art style and title
 *   POST /api/lesson      write a drawing lesson for any subject
 *   GET  /api/tts         Kokoro speech (audio/wav)
 *   GET  /api/tts/status  Kokoro status and voices
 */
export function localAiPlugin(env: Record<string, string | undefined>): Plugin {
  const cfg = configFromEnv(env);
  const tts = new KokoroService(ttsConfigFromEnv(env));
  const warm = () => {
    if (env.KOKORO !== 'off') tts.warm();
  };

  const posts: Record<string, JsonHandler> = {
    '/api/describe': (b) => describe(b, cfg),
    '/api/guess': (b) => guess(b, cfg),
    '/api/stylize': (b) => stylize(b, cfg),
    '/api/lesson': (b) => lesson(b, { ...cfg, timeoutMs: Math.max(cfg.timeoutMs, 120_000) }),
  };

  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;

    if (path === '/api/health' && req.method === 'GET') {
      void health(cfg).then((r) => send(res, r));
      return;
    }
    if (path === '/api/tts/status' && req.method === 'GET') {
      send(res, { status: 200, body: env.KOKORO === 'off' ? { ready: false, loading: false, error: 'disabled', voices: [] } : tts.status() });
      return;
    }
    if (path === '/api/tts' && req.method === 'GET') {
      if (env.KOKORO === 'off') return send(res, { status: 503, body: { error: 'Kokoro is disabled.' } });
      const text = url.searchParams.get('text') ?? '';
      if (!text.trim()) return send(res, { status: 400, body: { error: 'Missing text.' } });
      const urgent = url.searchParams.get('p') !== 'low';
      tts
        .synthesize(text, url.searchParams.get('voice') ?? undefined, Number(url.searchParams.get('speed') ?? 1), urgent)
        .then((wav) => {
          if (res.writableEnded) return;
          res.statusCode = 200;
          res.setHeader('Content-Type', 'audio/wav');
          // Same text + voice + speed always gives the same audio.
          res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
          res.end(wav);
        })
        .catch((err: unknown) => send(res, { status: 503, body: { error: err instanceof Error ? err.message : 'Speech failed.' } }));
      return;
    }
    const handler = posts[path];
    if (handler) {
      if (req.method !== 'POST') return send(res, { status: 405, body: { error: 'Use POST.' } });
      readJson(req)
        .then(handler)
        .then((r) => send(res, r))
        .catch(() => send(res, { status: 413, body: { error: 'Request too large.' } }));
      return;
    }
    next();
  };
  return {
    name: 'soundbrush-local-ai',
    configureServer(server) {
      warm();
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      warm();
      server.middlewares.use(middleware);
    },
  };
}
