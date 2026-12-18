import { joinList, relation, sampleOutline, shapeGap } from '../core/describe.ts';
import { areaName, bboxOf, distance, distanceToShape, sizeName } from '../core/geometry.ts';
import { makeShape } from '../core/scene.ts';
import type { Point, Shape } from '../core/types.ts';
import { guideGeometry, type Lesson, type LessonStep } from './types.ts';

/** How close (canvas units) counts as "on the guide". ~4% of the canvas: forgiving for finger drawing. */
export const ON_GUIDE = 45;

export function stepShape(step: LessonStep): Shape | null {
  const g = guideGeometry(step.guide);
  return g ? makeShape({ ...g, color: step.color, label: step.label }) : null;
}

export interface StrokeScore {
  /** 0–100 */
  score: number;
  /** Share of the stroke that stayed on the guide. */
  accuracy: number;
  /** Share of the guide the stroke covered. */
  coverage: number;
  feedback: string;
  /** Which part of the guide is still undrawn, if a clear part is ("The bottom part is still missing, …"). */
  missing: string;
}

function resampleBySpacing(points: Point[], spacing = 10): Point[] {
  if (points.length < 2) return points.slice();
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const n = Math.max(1, Math.floor(distance(a, b) / spacing));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

function nearestDistance(p: Point, pts: Point[]): number {
  let best = Infinity;
  for (const q of pts) {
    const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

function direction(dx: number, dy: number): string {
  const v = Math.abs(dy) > Math.abs(dx) * 0.5 ? (dy < 0 ? 'up' : 'down') : '';
  const h = Math.abs(dx) > Math.abs(dy) * 0.5 ? (dx < 0 ? 'left' : 'right') : '';
  return [v, h].filter(Boolean).join(' and ') || 'here';
}

/** Compare a drawn stroke with the step's guide and give specific, honest feedback. */
/**
 * Score one stroke, or all the strokes drawn so far for a step: a step can be
 * drawn in as many pieces as the artist likes, and is judged as a whole.
 */
export function scoreStroke(strokes: Point[] | Point[][], guide: Shape): StrokeScore {
  const list = (Array.isArray(strokes[0]) ? strokes : [strokes]) as Point[][];
  // Resample each piece separately, so no fake line joins the end of one to the start of the next.
  const drawn = list.flatMap((s) => resampleBySpacing(s));
  const target = sampleOutline(guide, 10);
  if (drawn.length === 0 || target.length === 0) return { score: 0, accuracy: 0, coverage: 0, feedback: 'I did not catch that stroke. Try again.', missing: '' };

  const onGuide = drawn.filter((p) => distanceToShape(p, guide) <= ON_GUIDE).length;
  const accuracy = onGuide / drawn.length;
  const covered = target.filter((p) => nearestDistance(p, drawn) <= ON_GUIDE);
  const coverage = covered.length / target.length;
  const score = Math.round(100 * (0.5 * accuracy + 0.5 * coverage));

  const parts: string[] = [];
  let missing = '';
  if (score >= 80) parts.push('Excellent, your line follows the guide closely.');
  else if (score >= 55) parts.push('Good progress, most of the shape aligns cleanly.');
  else parts.push("That missed parts of the guide. Let's adjust it step by step.");

  if (accuracy < 0.7) {
    // Where did the stroke drift? Compare centres.
    const sc = bboxOf(drawn);
    const gc = guide.bbox;
    const dx = (sc.minX + sc.maxX) / 2 - (gc.minX + gc.maxX) / 2;
    const dy = (sc.minY + sc.maxY) / 2 - (gc.minY + gc.maxY) / 2;
    if (Math.hypot(dx, dy) > ON_GUIDE) parts.push(`Your line sat a bit too far ${direction(dx, dy)}.`);
    else {
      const sizeRatio = Math.max(sc.maxX - sc.minX, sc.maxY - sc.minY) / Math.max(1, Math.max(gc.maxX - gc.minX, gc.maxY - gc.minY));
      if (sizeRatio < 0.75) parts.push('Try drawing it bigger.');
      else if (sizeRatio > 1.3) parts.push('Try drawing it smaller.');
      else parts.push('It wandered off the guide in places.');
    }
  }
  if (coverage < 0.7 && coverage > 0.1) {
    // Which part of the guide is missing, relative to the guide itself (more useful than a grid cell).
    const missed = target.filter((p) => nearestDistance(p, drawn) > ON_GUIDE);
    const mx = missed.reduce((s, p) => s + p.x, 0) / missed.length;
    const my = missed.reduce((s, p) => s + p.y, 0) / missed.length;
    const gc = guide.bbox;
    const dir = direction(mx - (gc.minX + gc.maxX) / 2, my - (gc.minY + gc.maxY) / 2);
    missing = dir === 'here' ? 'Parts of the guide are still missing.' : `The ${dir.replace('up', 'top').replace('down', 'bottom').replace(' and ', ' ')} part is still missing, ${areaName({ x: mx, y: my })}.`;
    parts.push(missing);
  }
  return { score, accuracy, coverage, feedback: parts.join(' '), missing };
}

/** Qualitative tags recorded in learning progress instead of numerical grades. */
export function analyzeObservations(accuracy: number, coverage: number): string[] {
  const obs: string[] = [];
  if (accuracy >= 0.78 && coverage >= 0.78) obs.push('steady');
  if (accuracy < 0.65) obs.push('drift');
  if (coverage < 0.7) obs.push('open-shape');
  return obs.length ? obs : ['steady'];
}

/** Live hint while drawing: which way to the nearest part of the guide. */
/** Share of a single stroke that lies on the guide (0..1): was this piece drawn in the right place? */
export function strokeAccuracy(stroke: Point[], guide: Shape): number {
  const drawn = resampleBySpacing(stroke);
  if (drawn.length === 0) return 0;
  return drawn.filter((p) => distanceToShape(p, guide) <= ON_GUIDE).length / drawn.length;
}

/** Every short spoken direction hint, so the voice can generate them before they are needed. */
export const DIRECTION_WORDS = ['up', 'down', 'left', 'right', 'up and left', 'up and right', 'down and left', 'down and right'];

/** Direction from p to the nearest point of the guide, plus that point (where a sound beacon can play). */
export function directionToGuide(p: Point, guide: Shape): { distance: number; hint: string; word: string; nearest: Point } {
  const target = sampleOutline(guide, 12);
  let best = target[0];
  let bestD = Infinity;
  for (const q of target) {
    const d = distance(p, q);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  const word = bestD <= ON_GUIDE ? '' : direction(best.x - p.x, best.y - p.y);
  return { distance: bestD, hint: word ? `move ${word}` : 'on the guide', word, nearest: best };
}

// ---------------------------------------------------------------------------
// Built-in guesser (used when no local vision model is running)
// ---------------------------------------------------------------------------

/** All outline points of a set of shapes, normalised into a unit box (position and scale invariant). */
function normalisedCloud(shapes: Shape[]): Point[] {
  const pts = shapes.flatMap((s) => sampleOutline(s, 14));
  const b = bboxOf(pts);
  const size = Math.max(b.maxX - b.minX, b.maxY - b.minY, 1);
  return pts.map((p) => ({ x: (p.x - b.minX) / size, y: (p.y - b.minY) / size }));
}

/** Symmetric mean nearest-neighbour (chamfer) distance between two point clouds. */
export function chamfer(a: Point[], b: Point[]): number {
  if (!a.length || !b.length) return Infinity;
  const ab = a.reduce((s, p) => s + nearestDistance(p, b), 0) / a.length;
  const ba = b.reduce((s, p) => s + nearestDistance(p, a), 0) / b.length;
  return (ab + ba) / 2;
}

export interface Guess {
  guess: string;
  alternatives: string[];
  reason: string;
}

/**
 * Guess what a drawing shows by comparing its shape cloud with every built-in
 * lesson. Honest about its limits: it only knows the lesson subjects.
 */
export function guessFromLessons(shapes: readonly Shape[], lessons: Lesson[]): Guess | null {
  if (shapes.length === 0) return null;
  const drawn = normalisedCloud([...shapes]);
  const scored = lessons
    .map((l) => {
      const parts = l.steps.map(stepShape).filter((s): s is Shape => s !== null);
      return { title: l.title.toLowerCase(), d: chamfer(drawn, normalisedCloud(parts)), parts: parts.length };
    })
    // Small penalty when the number of parts is very different.
    .map((x) => ({ ...x, d: x.d * (1 + 0.08 * Math.abs(x.parts - shapes.length)) }))
    .sort((a, b) => a.d - b.d);
  const [best, ...rest] = scored;
  const confident = best.d < 0.06;
  return {
    guess: best.title,
    alternatives: rest.slice(0, 2).map((r) => r.title),
    reason: confident
      ? `Its parts are arranged much like a ${best.title}.`
      : `It is only loosely like a ${best.title}; the built-in guesser knows just ${lessons.length} subjects.`,
  };
}

const GUIDE_WORDS: Record<string, string> = { circle: 'circle', rect: 'rectangle', line: 'straight line', stroke: 'line' };

/**
 * An instruction computed from the guide's real geometry: size, position and
 * what it touches. Used whenever an AI-written instruction contains raw
 * numbers, so instructions are accessible and always true.
 */
export function autoInstruction(step: LessonStep, earlier: Shape[]): string {
  const shape = stepShape(step);
  if (!shape) return step.instruction;
  const centre = { x: (shape.bbox.minX + shape.bbox.maxX) / 2, y: (shape.bbox.minY + shape.bbox.maxY) / 2 };
  const kind = GUIDE_WORDS[shape.type] ?? 'line';
  let text = `Draw the ${step.label}: a ${sizeName(shape.bbox)} ${kind}, ${areaName(centre)}.`;
  const touching = earlier.filter((e) => shapeGap(shape, e).gap <= 25).map((e) => e.label);
  if (touching.length) text += ` It touches the ${joinList(touching.slice(0, 2))}.`;
  else if (earlier.length) {
    const nearest = earlier.map((e) => ({ e, g: shapeGap(shape, e).gap })).sort((a, b) => a.g - b.g)[0];
    text += ` It goes ${relation(nearest.e, shape)} the ${nearest.e.label}.`;
  }
  return text;
}

/** Replace instructions that leak coordinates with computed, accessible ones. */
export function humanizeLesson(lesson: Lesson): Lesson {
  const done: Shape[] = [];
  const steps = lesson.steps.map((step) => {
    const instruction = /\d/.test(step.instruction) ? autoInstruction(step, done) : step.instruction;
    const s = stepShape(step);
    if (s) done.push(s);
    return { ...step, instruction };
  });
  return { ...lesson, steps };
}
