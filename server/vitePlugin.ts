import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import {
  addFeedback,
  appreciatePost,
  createPost,
  createShareSnapshot,
  deletePost,
  getPost,
  getProfile,
  getShareSnapshot,
  listPosts,
  listProfiles,
  reportPost,
  upsertProfile,
} from './community.ts';
import { assistant, guess, lesson, stylize } from './create.ts';
import { aiModels, configFromEnv, critique, describe, health, type HandlerResult } from './describe.ts';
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
 * Mounts the local AI, coaching, assistant, TTS, and community APIs on Vite's dev and preview servers.
 */
export function localAiPlugin(env: Record<string, string | undefined>): Plugin {
  const cfg = configFromEnv(env);
  const tts = new KokoroService(ttsConfigFromEnv(env));
  const warm = () => {
    if (env.KOKORO !== 'off') tts.warm();
  };

  const posts: Record<string, JsonHandler> = {
    '/api/describe': (b) => describe(b, cfg),
    '/api/critique': (b) => critique(b, cfg),
    '/api/guess': (b) => guess(b, cfg),
    '/api/stylize': (b) => stylize(b, cfg),
    '/api/lesson': (b) => lesson(b, { ...cfg, timeoutMs: Math.max(cfg.timeoutMs, 120_000) }),
    '/api/assistant': (b) => assistant(b, { ...cfg, timeoutMs: Math.max(cfg.timeoutMs, 120_000) }),
  };

  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;
    const viewerToken =
      typeof req.headers['x-author-tokens'] === 'string'
        ? req.headers['x-author-tokens']
        : typeof req.headers['x-author-token'] === 'string'
          ? req.headers['x-author-token']
          : undefined;

    if (path === '/api/health' && req.method === 'GET') {
      void health(cfg).then((r) => send(res, r));
      return;
    }
    if (path === '/api/ai/models' && req.method === 'GET') {
      void aiModels(cfg).then((r) => send(res, r));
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
          res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
          res.end(wav);
        })
        .catch((err: unknown) => send(res, { status: 503, body: { error: err instanceof Error ? err.message : 'Speech failed.' } }));
      return;
    }

    // Artist profile routes
    if (path === '/api/profiles') {
      if (req.method === 'GET') {
        send(res, listProfiles(viewerToken));
        return;
      }
      if (req.method === 'POST') {
        readJson(req)
          .then((b) => send(res, upsertProfile(b)))
          .catch(() => send(res, { status: 413, body: { error: 'Request too large.' } }));
        return;
      }
    }
    if (path.startsWith('/api/profiles/') && req.method === 'GET') {
      const handle = decodeURIComponent(path.slice('/api/profiles/'.length));
      send(res, getProfile(handle, viewerToken));
      return;
    }

    // Community & unlisted friend-share routes
    if (path === '/api/community/share') {
      if (req.method === 'POST') {
        readJson(req)
          .then((b) => send(res, createShareSnapshot(b)))
          .catch(() => send(res, { status: 413, body: { error: 'Request too large.' } }));
        return;
      }
    }
    if (path.startsWith('/api/community/share/') && req.method === 'GET') {
      const id = path.slice('/api/community/share/'.length);
      send(res, getShareSnapshot(id));
      return;
    }
    if (path === '/api/community') {
      if (req.method === 'GET') {
        send(res, listPosts(url.searchParams.get('space'), viewerToken, url.searchParams.get('author')));
        return;
      }
      if (req.method === 'POST') {
        readJson(req)
          .then((b) => send(res, createPost(b)))
          .catch(() => send(res, { status: 413, body: { error: 'Request too large.' } }));
        return;
      }
    }
    if (path.startsWith('/api/community/')) {
      const rest = path.slice('/api/community/'.length).split('/');
      const id = rest[0] ?? '';
      const sub = rest[1] ?? '';
      if (!sub && req.method === 'GET') {
        send(res, getPost(id, viewerToken));
        return;
      }
      if (!sub && req.method === 'DELETE') {
        send(res, deletePost(id, viewerToken));
        return;
      }
      if (sub === 'feedback' && req.method === 'POST') {
        readJson(req)
          .then((b) => send(res, addFeedback(id, b)))
          .catch(() => send(res, { status: 413, body: { error: 'Request too large.' } }));
        return;
      }
      if (sub === 'like' && req.method === 'POST') {
        send(res, appreciatePost(id));
        return;
      }
      if (sub === 'report' && req.method === 'POST') {
        send(res, reportPost(id));
        return;
      }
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
