import { suggestStyle, type ArtStyle } from '../core/artStyles.ts';
import { colorInfo } from '../core/colors.ts';
import { computeGeometryMetrics, describeLocally, findNearMisses, joinList, shortName, typeName, type Focus } from '../core/describe.ts';
import { areaName, bboxCentre, sizeName } from '../core/geometry.ts';
import type { AiProviderId, Shape } from '../core/types.ts';
import { blobToBase64, svgToPng } from '../export/download.ts';
import { colourSvg } from '../export/svg.ts';
import { guessFromLessons, type Guess } from '../lessons/guide.ts';
import { findLesson, LESSONS } from '../lessons/library.ts';
import { sanitizeLesson, type Lesson } from '../lessons/types.ts';

export interface AiRequestPrefs {
  provider: AiProviderId;
  model: string;
}

let getPrefs: () => AiRequestPrefs = () => ({ provider: 'auto', model: '' });

export function configureAiClient(getter: () => AiRequestPrefs): void {
  getPrefs = getter;
}

export interface AiAnswer {
  text: string;
  /** 'local-model' = Ollama vision model; 'cloud-gemini' = Gemini API; 'built-in' = rule-based describer. */
  source: 'local-model' | 'cloud-gemini' | 'built-in';
  /** Why we fell back, if we did. */
  note?: string;
}

export interface AiStatus {
  ai: boolean;
  model: string;
  geminiConfigured?: boolean;
  reason?: string;
}

export interface AiModelsCatalog {
  defaultModel: string;
  ollama: { id: string; label: string; provider: 'ollama'; vision: boolean }[];
  geminiConfigured: boolean;
  gemini: { id: string; label: string }[];
}

export interface CritiqueAnswer {
  observation: string;
  strengths: string[];
  uncertainty: string;
  suggestions: string[];
  source: 'local-model' | 'cloud-gemini' | 'built-in';
  note?: string;
}

export interface AssistantTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantAnswer {
  reply: string;
  suggestionNote: string;
  lesson?: Lesson;
  source: 'local-model' | 'cloud-gemini' | 'built-in';
}

export async function aiStatus(): Promise<AiStatus> {
  try {
    const res = await fetch('/api/health', { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error();
    return (await res.json()) as AiStatus;
  } catch {
    return { ai: false, model: '', reason: 'The AI server is not available.' };
  }
}

export async function listAiModels(): Promise<AiModelsCatalog> {
  try {
    const res = await fetch('/api/ai/models', { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error();
    return (await res.json()) as AiModelsCatalog;
  } catch {
    return { defaultModel: '', ollama: [], geminiConfigured: false, gemini: [] };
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

function parseSource(raw: unknown): 'local-model' | 'cloud-gemini' {
  return raw === 'cloud-gemini' ? 'cloud-gemini' : 'local-model';
}

/**
 * Ask the configured vision model about the drawing. Falls back to the built-in,
 * scene-graph-based describer whenever offline or no model is running.
 */
export async function askAboutDrawing(
  shapes: readonly Shape[],
  focus: Focus,
  question = '',
  purpose: 'describe' | 'alttext' = 'describe',
  signal?: AbortSignal,
): Promise<AiAnswer> {
  const prefs = getPrefs();
  const fallback = (note: string): AiAnswer => ({
    text: purpose === 'alttext' ? builtInAltText(shapes) : describeLocally(shapes, focus, question),
    source: 'built-in',
    note,
  });

  if (shapes.length === 0) return { text: 'The canvas is empty. Draw something and ask again.', source: 'built-in' };
  if (prefs.provider === 'offline') return fallback('Offline mode is selected.');

  try {
    const png = await svgToPng(colourSvg(shapes), 768);
    const image = await blobToBase64(png);
    const res = await fetch('/api/describe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image, shapes: summaries(shapes), focus, question, purpose, ...prefs }),
      signal,
    });
    const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string; source?: string };
    if (res.ok && data.text) return { text: data.text, source: parseSource(data.source) };
    if (res.status === 400 && data.error) throw new UserError(data.error);
    return fallback(data.error ?? 'The AI model is unavailable.');
  } catch (err) {
    if (err instanceof UserError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return fallback('The AI model is unavailable.');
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

/** Deterministic, non-judgmental art coaching generated from the scene geometry when offline. */
export function builtInCritique(shapes: readonly Shape[], goal = ''): CritiqueAnswer {
  if (shapes.length === 0) {
    return {
      observation: 'The canvas does not have any shapes yet.',
      strengths: ['You have an open workspace ready for your first anchor shape.'],
      uncertainty: 'Without any strokes yet, there is no composition to interpret.',
      suggestions: ['Start with the largest or central shape first, then add smaller details around it.'],
      source: 'built-in',
    };
  }
  const m = computeGeometryMetrics(shapes);
  const misses = findNearMisses(shapes);
  const strengths: string[] = [];
  if (m.closedCount > 0) strengths.push(`${m.closedCount} enclosed ${m.closedCount === 1 ? 'shape gives' : 'shapes give'} your drawing a clear structure.`);
  if (m.largestName) strengths.push(`${m.largestName} anchors the drawing clearly.`);
  if (m.balance.vertical === 'balanced' && m.balance.horizontal === 'balanced') {
    strengths.push('Your shapes sit comfortably balanced near the middle of the page.');
  }

  const suggestions: string[] = [];
  if (misses.length > 0) {
    const first = misses[0];
    suggestions.push(`If you meant ${shortName(first.a)} and ${shortName(first.b)} to connect, closing the small gap at ${areaName(first.at)} will link them.`);
  }
  if (m.openCount > 0 && m.closedCount === 0) {
    suggestions.push('Try closing one outline back to its starting point if you want an enclosed form you can fill with colour.');
  }
  if (m.unlabeledCount > 0) {
    suggestions.push('Naming key parts in the Shape List helps AI descriptions and Braille legends stay specific to your intent.');
  }
  if (suggestions.length === 0) {
    suggestions.push('Consider adding one small contrasting detail or texture to support your main shape.');
  }

  const observation = goal
    ? `Working toward "${goal}", I count ${m.shapeCount} ${m.shapeCount === 1 ? 'shape' : 'shapes'} spanning about ${m.coveragePercent}% of the canvas.`
    : describeLocally(shapes, 'shape');

  return {
    observation,
    strengths: strengths.slice(0, 3),
    uncertainty: m.unlabeledCount > 0 ? 'Some unnamed shapes could represent multiple ideas depending on your intention.' : 'Visual proportions are inferred from geometry alone without an active vision model.',
    suggestions: suggestions.slice(0, 3),
    source: 'built-in',
  };
}

/** Constructive, non-judgmental AI drawing coach grounded in measured canvas geometry. */
export async function critiqueDrawing(shapes: readonly Shape[], goal = '', signal?: AbortSignal): Promise<CritiqueAnswer> {
  if (shapes.length === 0) return builtInCritique(shapes, goal);
  const prefs = getPrefs();
  if (prefs.provider === 'offline') return { ...builtInCritique(shapes, goal), note: 'Offline mode is selected.' };
  try {
    const png = await svgToPng(colourSvg(shapes), 768);
    const image = await blobToBase64(png);
    const metrics = computeGeometryMetrics(shapes);
    const res = await fetch('/api/critique', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image, shapes: summaries(shapes), goal, metrics, ...prefs }),
      signal,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok && typeof data.observation === 'string') {
      return {
        observation: data.observation,
        strengths: Array.isArray(data.strengths) ? (data.strengths as string[]) : [],
        uncertainty: typeof data.uncertainty === 'string' ? data.uncertainty : '',
        suggestions: Array.isArray(data.suggestions) ? (data.suggestions as string[]) : [],
        source: parseSource(data.source),
      };
    }
    return { ...builtInCritique(shapes, goal), note: typeof data.error === 'string' ? data.error : 'Using offline coach.' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return { ...builtInCritique(shapes, goal), note: 'Using offline geometry coach.' };
  }
}

/** Conversational drawing assistant: plans custom subjects or coaches next steps while user stays in control. */
export async function askAssistant(
  history: readonly AssistantTurn[],
  message: string,
  shapes: readonly Shape[],
  signal?: AbortSignal,
): Promise<AssistantAnswer> {
  const prefs = getPrefs();
  const offlineFallback = (): AssistantAnswer => {
    const matched = findLesson(message);
    if (matched) {
      return {
        reply: `We can build ${matched.title.toLowerCase()} in ${matched.steps.length} calm parts: ${matched.steps.map((s) => s.label).join(', ')}. You can load those optional guide steps whenever you want, or draw freehand.`,
        suggestionNote: 'Loaded from built-in drawing library.',
        lesson: matched,
        source: 'built-in',
      };
    }
    const coach = builtInCritique(shapes, message);
    return {
      reply: `${coach.observation} ${coach.suggestions[0] ?? ''}`.trim(),
      suggestionNote: coach.uncertainty,
      source: 'built-in',
    };
  };

  if (prefs.provider === 'offline') return offlineFallback();

  try {
    let image = '';
    if (shapes.length > 0) {
      const png = await svgToPng(colourSvg(shapes), 512);
      image = await blobToBase64(png);
    }
    const res = await fetch('/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ history, message, shapes: summaries(shapes), ...(image ? { image } : {}), ...prefs }),
      signal,
    });
    const data = (await res.json().catch(() => ({}))) as {
      reply?: string;
      suggestionNote?: string;
      lesson?: unknown;
      source?: string;
    };
    if (res.ok && data.reply) {
      const lesson = data.lesson ? sanitizeLesson(data.lesson) ?? undefined : undefined;
      return {
        reply: data.reply,
        suggestionNote: data.suggestionNote ?? '',
        ...(lesson ? { lesson } : {}),
        source: parseSource(data.source),
      };
    }
    return offlineFallback();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return offlineFallback();
  }
}

// ---------------------------------------------------------------------------
// Creative AI: guess, style, lessons
// ---------------------------------------------------------------------------

async function postDrawing(path: string, shapes: readonly Shape[], signal?: AbortSignal): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const prefs = getPrefs();
  if (prefs.provider === 'offline') return { ok: false, status: 503, data: { error: 'Offline mode.' } };
  const png = await svgToPng(colourSvg(shapes), 768);
  const image = await blobToBase64(png);
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image, shapes: summaries(shapes), ...prefs }),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, data };
}

export interface GuessAnswer extends Guess {
  source: 'local-model' | 'cloud-gemini' | 'built-in';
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
        source: parseSource(r.data.source),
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
export async function chooseStyle(shapes: readonly Shape[]): Promise<{ style: ArtStyle; title: string; reason: string; source: 'local-model' | 'cloud-gemini' | 'built-in' }> {
  try {
    const r = await postDrawing('/api/stylize', shapes);
    if (r.ok && typeof r.data.style === 'string') {
      return { style: r.data.style as ArtStyle, title: String(r.data.title ?? ''), reason: String(r.data.reason ?? ''), source: parseSource(r.data.source) };
    }
  } catch {
    /* fall through */
  }
  const style = suggestStyle(shapes);
  const named = shapes.filter((s) => s.label).map((s) => s.label);
  return { style, title: named.length ? named.slice(0, 2).join(' and ') : 'Untitled', reason: 'Chosen from your shape names.', source: 'built-in' };
}

/** A lesson for any subject: built-in if we have one, otherwise written by the AI model. */
export async function getLesson(subject: string, signal?: AbortSignal): Promise<{ lesson: Lesson; source: 'built-in' | 'local-model' | 'cloud-gemini' } | { error: string }> {
  const builtIn = findLesson(subject);
  if (builtIn) return { lesson: builtIn, source: 'built-in' };
  const prefs = getPrefs();
  if (prefs.provider === 'offline') return { error: 'Switch AI Provider away from Offline to invent custom lessons.' };
  try {
    const res = await fetch('/api/lesson', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject, ...prefs }),
      signal,
    });
    const data = (await res.json().catch(() => ({}))) as { lesson?: unknown; error?: string; source?: string };
    const lesson = sanitizeLesson(data.lesson);
    if (res.ok && lesson) return { lesson, source: parseSource(data.source) };
    return { error: data.error ?? 'Could not create that lesson.' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return { error: 'No AI model is running.' };
  }
}
