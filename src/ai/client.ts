import { suggestStyle, type ArtStyle } from '../core/artStyles';
import { colorInfo } from '../core/colors';
import { describeLocally, joinList, typeName, type Focus } from '../core/describe';
import { areaName, bboxCentre, sizeName } from '../core/geometry';
import type { Shape } from '../core/types';
import { blobToBase64, svgToPng } from '../export/download';
import { colourSvg } from '../export/svg';
import { guessFromLessons, type Guess } from '../lessons/guide';
import { findLesson, LESSONS } from '../lessons/library';
import { sanitizeLesson, type Lesson } from '../lessons/types';

export interface AiAnswer {
  text: string;
  /** 'local-model' = Ollama vision model on this machine; 'built-in' = rule-based describer. */
  source: 'local-model' | 'built-in';
  /** Why we fell back, if we did. */
  note?: string;
}

export interface AiStatus {
  ai: boolean;
  model: string;
  reason?: string;
}

export async function aiStatus(): Promise<AiStatus> {
  try {
    const res = await fetch('/api/health', { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error();
    return (await res.json()) as AiStatus;
  } catch {
    return { ai: false, model: '', reason: 'The local AI server is not available.' };
  }
}

function summaries(shapes: readonly Shape[]) {
  return shapes.map((s, i) => ({
    n: i + 1,
    label: s.label,
    color: colorInfo(s.color).name,
    type: typeName(s),
    area: areaName(bboxCentre(s.bbox)),
    size: sizeName(s.bbox),
  }));
}

/**
 * Ask the local vision model about the drawing. Falls back to the built-in,
 * scene-graph-based describer whenever the model is not available, so the
 * feature always answers something useful, even fully offline.
 */
export async function askAboutDrawing(
  shapes: readonly Shape[],
  focus: Focus,
  question = '',
  purpose: 'describe' | 'alttext' = 'describe',
  signal?: AbortSignal,
): Promise<AiAnswer> {
  const fallback = (note: string): AiAnswer => ({
    text: purpose === 'alttext' ? builtInAltText(shapes) : describeLocally(shapes, focus, question),
    source: 'built-in',
    note,
  });

  if (shapes.length === 0) return { text: 'The canvas is empty. Draw something and ask again.', source: 'built-in' };

  try {
    const png = await svgToPng(colourSvg(shapes), 768);
    const image = await blobToBase64(png);
    const res = await fetch('/api/describe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image, shapes: summaries(shapes), focus, question, purpose }),
      signal,
    });
    const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
    if (res.ok && data.text) return { text: data.text, source: 'local-model' };
    if (res.status === 400 && data.error) throw new UserError(data.error);
    return fallback(data.error ?? 'The local model is unavailable.');
  } catch (err) {
    if (err instanceof UserError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return fallback('The local model is unavailable.');
  }
}

export class UserError extends Error {}

export function builtInAltText(shapes: readonly Shape[]): string {
  if (shapes.length === 0) return 'An empty canvas.';
  const named = shapes.filter((s) => s.label);
  if (named.length === 0) {
    const colours = [...new Set(shapes.map((s) => colorInfo(s.color).name))];
    return `An abstract drawing of ${shapes.length} ${shapes.length === 1 ? 'shape' : 'shapes'} in ${colours.join(', ')}.`;
  }
  const parts = named.slice(0, 6).map((s) => `a ${colorInfo(s.color).name} ${s.label} ${areaName(bboxCentre(s.bbox))}`);
  return `A simple drawing with ${parts.slice(0, -1).join(', ')}${parts.length > 1 ? ' and ' : ''}${parts[parts.length - 1]}.`;
}

// ---------------------------------------------------------------------------
// Creative AI: guess, style, lessons
// ---------------------------------------------------------------------------

async function postDrawing(path: string, shapes: readonly Shape[], signal?: AbortSignal): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const png = await svgToPng(colourSvg(shapes), 768);
  const image = await blobToBase64(png);
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image, shapes: summaries(shapes) }),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, data };
}

export interface GuessAnswer extends Guess {
  source: 'local-model' | 'built-in';
}

/** "What does the AI think this is?" Falls back to comparing with the built-in lessons. */
export async function guessDrawing(shapes: readonly Shape[], signal?: AbortSignal): Promise<GuessAnswer | null> {
  if (shapes.length === 0) return null;
  try {
    const r = await postDrawing('/api/guess', shapes, signal);
    if (r.ok && typeof r.data.guess === 'string') {
      return {
        guess: r.data.guess,
        alternatives: Array.isArray(r.data.alternatives) ? (r.data.alternatives as string[]) : [],
        reason: typeof r.data.reason === 'string' ? r.data.reason : '',
        source: 'local-model',
      };
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
  }
  const g = guessFromLessons(shapes, LESSONS);
  return g ? { ...g, source: 'built-in' } : null;
}

export function guessSentence(g: GuessAnswer): string {
  const alt = g.alternatives.length ? ` It could also be ${joinList(g.alternatives.map((a) => `a ${a}`)).replace(/ and /, ' or ')}.` : '';
  let reason = g.reason.trim();
  if (reason) reason = reason.charAt(0).toUpperCase() + reason.slice(1) + (/[.!?]$/.test(reason) ? '' : '.');
  return `I think it's ${/^[aeiou]/i.test(g.guess) ? 'an' : 'a'} ${g.guess}.${alt} ${reason}`.trim();
}

/** Let the AI pick an art style and a title; falls back to a label-based choice. */
export async function chooseStyle(shapes: readonly Shape[]): Promise<{ style: ArtStyle; title: string; reason: string; source: 'local-model' | 'built-in' }> {
  try {
    const r = await postDrawing('/api/stylize', shapes);
    if (r.ok && typeof r.data.style === 'string') {
      return { style: r.data.style as ArtStyle, title: String(r.data.title ?? ''), reason: String(r.data.reason ?? ''), source: 'local-model' };
    }
  } catch {
    /* fall through */
  }
  const style = suggestStyle(shapes);
  const named = shapes.filter((s) => s.label).map((s) => s.label);
  return { style, title: named.length ? named.slice(0, 2).join(' and ') : 'Untitled', reason: 'Chosen from your shape names.', source: 'built-in' };
}

/** A lesson for any subject: built-in if we have one, otherwise written by the local model. */
export async function getLesson(subject: string, signal?: AbortSignal): Promise<{ lesson: Lesson; source: 'built-in' | 'local-model' } | { error: string }> {
  const builtIn = findLesson(subject);
  if (builtIn) return { lesson: builtIn, source: 'built-in' };
  try {
    const res = await fetch('/api/lesson', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject }),
      signal,
    });
    const data = (await res.json().catch(() => ({}))) as { lesson?: unknown; error?: string };
    const lesson = sanitizeLesson(data.lesson);
    if (res.ok && lesson) return { lesson, source: 'local-model' };
    return { error: data.error ?? 'Could not create that lesson.' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return { error: 'No local AI model is running.' };
  }
}
