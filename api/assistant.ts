import { assistant } from '../server/create.ts';
import { post } from './_shared.ts';

export const maxDuration = 120;
export const POST = post((body, cfg) => assistant(body, { ...cfg, timeoutMs: Math.max(cfg.timeoutMs, 110_000) }));
