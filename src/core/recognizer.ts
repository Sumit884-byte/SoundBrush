/**
 * $1 Unistroke Recognizer (Wobbrock, Wilson & Li, UIST 2007), used to snap rough
 * strokes to clean circles and rectangles. Straight lines are detected with a
 * straightness test first, because $1 is known to be unreliable for 1-D gestures
 * (it scales strokes non-uniformly to a square).
 */
import { bboxCentre, bboxOf, distance, pathLength } from './geometry.ts';
import type { Point } from './types.ts';

const NUM_POINTS = 64;
const SQUARE_SIZE = 250;
const HALF_DIAGONAL = 0.5 * Math.sqrt(2 * SQUARE_SIZE * SQUARE_SIZE);
const ANGLE_RANGE = deg2rad(45);
const ANGLE_PRECISION = deg2rad(2);
const PHI = 0.5 * (-1 + Math.sqrt(5));

export type RecognizedKind = 'circle' | 'rect' | 'line';

export interface Recognition {
  kind: RecognizedKind;
  score: number;
  /** Clean geometry in the Shape point convention for that type. */
  points: Point[];
}

interface Template {
  name: 'circle' | 'rect';
  points: Point[];
}

function deg2rad(d: number): number {
  return (d * Math.PI) / 180;
}

export function resample(points: Point[], n = NUM_POINTS): Point[] {
  const pts = points.map((p) => ({ ...p }));
  const interval = pathLength(pts) / (n - 1);
  if (interval === 0) return Array.from({ length: n }, () => ({ ...pts[0] }));
  let D = 0;
  const out: Point[] = [{ ...pts[0] }];
  for (let i = 1; i < pts.length; i++) {
    const d = distance(pts[i - 1], pts[i]);
    if (D + d >= interval) {
      const t = (interval - D) / d;
      const q = { x: pts[i - 1].x + t * (pts[i].x - pts[i - 1].x), y: pts[i - 1].y + t * (pts[i].y - pts[i - 1].y) };
      out.push(q);
      pts.splice(i, 0, q);
      D = 0;
    } else {
      D += d;
    }
  }
  // Rounding errors can leave us one short.
  while (out.length < n) out.push({ ...pts[pts.length - 1] });
  return out.slice(0, n);
}

function centroid(points: Point[]): Point {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}

function rotateBy(points: Point[], radians: number): Point[] {
  const c = centroid(points);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return points.map((p) => ({
    x: (p.x - c.x) * cos - (p.y - c.y) * sin + c.x,
    y: (p.x - c.x) * sin + (p.y - c.y) * cos + c.y,
  }));
}

function indicativeAngle(points: Point[]): number {
  const c = centroid(points);
  return Math.atan2(c.y - points[0].y, c.x - points[0].x);
}

function scaleTo(points: Point[], size: number): Point[] {
  const b = bboxOf(points);
  const w = Math.max(b.maxX - b.minX, 1e-6);
  const h = Math.max(b.maxY - b.minY, 1e-6);
  return points.map((p) => ({ x: (p.x * size) / w, y: (p.y * size) / h }));
}

function translateToOrigin(points: Point[]): Point[] {
  const c = centroid(points);
  return points.map((p) => ({ x: p.x - c.x, y: p.y - c.y }));
}

function pathDistance(a: Point[], b: Point[]): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += distance(a[i], b[i]);
  return d / a.length;
}

function distanceAtAngle(points: Point[], t: Template, radians: number): number {
  return pathDistance(rotateBy(points, radians), t.points);
}

function distanceAtBestAngle(points: Point[], t: Template): number {
  let a = -ANGLE_RANGE;
  let b = ANGLE_RANGE;
  let x1 = PHI * a + (1 - PHI) * b;
  let f1 = distanceAtAngle(points, t, x1);
  let x2 = (1 - PHI) * a + PHI * b;
  let f2 = distanceAtAngle(points, t, x2);
  while (Math.abs(b - a) > ANGLE_PRECISION) {
    if (f1 < f2) {
      b = x2;
      x2 = x1;
      f2 = f1;
      x1 = PHI * a + (1 - PHI) * b;
      f1 = distanceAtAngle(points, t, x1);
    } else {
      a = x1;
      x1 = x2;
      f1 = f2;
      x2 = (1 - PHI) * a + PHI * b;
      f2 = distanceAtAngle(points, t, x2);
    }
  }
  return Math.min(f1, f2);
}

/** Normalise a raw stroke into $1's canonical form. */
export function normalize(points: Point[]): Point[] {
  let pts = resample(points);
  pts = rotateBy(pts, -indicativeAngle(pts));
  pts = scaleTo(pts, SQUARE_SIZE);
  return translateToOrigin(pts);
}

// ---------------------------------------------------------------------------
// Templates (generated, so there is no data file to keep in sync)
// ---------------------------------------------------------------------------

function circleTemplate(startAngle: number, clockwise: boolean): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= 48; i++) {
    const a = startAngle + (clockwise ? 1 : -1) * (i / 48) * Math.PI * 2;
    pts.push({ x: 100 + 100 * Math.cos(a), y: 100 + 100 * Math.sin(a) });
  }
  return pts;
}

function rectTemplate(startCorner: number, clockwise: boolean, aspect = 1): Point[] {
  const w = 200;
  const h = 200 * aspect;
  const cw: Point[] = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  const order = clockwise ? cw : [...cw].reverse();
  const pts: Point[] = [];
  for (let i = 0; i <= 4; i++) pts.push(order[(startCorner + i) % 4]);
  return pts;
}

const TEMPLATES: Template[] = (() => {
  const list: Template[] = [];
  for (const dir of [true, false]) {
    for (const start of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
      list.push({ name: 'circle', points: normalize(circleTemplate(start, dir)) });
    }
    for (let corner = 0; corner < 4; corner++) {
      list.push({ name: 'rect', points: normalize(rectTemplate(corner, dir)) });
      list.push({ name: 'rect', points: normalize(rectTemplate(corner, dir, 0.6)) });
    }
  }
  return list;
})();

/** Raw $1 match against the built-in templates. */
export function matchTemplate(points: Point[]): { name: 'circle' | 'rect'; score: number } {
  const candidate = normalize(points);
  let best = Infinity;
  let name: 'circle' | 'rect' = 'circle';
  for (const t of TEMPLATES) {
    const d = distanceAtBestAngle(candidate, t);
    if (d < best) {
      best = d;
      name = t.name;
    }
  }
  return { name, score: 1 - best / HALF_DIAGONAL };
}

/** Ratio of end-to-end distance to path length: 1 for a perfectly straight stroke. */
export function straightness(points: Point[]): number {
  const len = pathLength(points);
  if (len === 0) return 0;
  return distance(points[0], points[points.length - 1]) / len;
}

/**
 * Try to recognise a rough stroke as a circle, rectangle or straight line.
 * Returns null when nothing matches confidently, so the stroke stays freehand.
 */
export function recognize(points: Point[], minScore = 0.78): Recognition | null {
  if (points.length < 2) return null;
  const len = pathLength(points);
  if (len < 30) return null;

  if (straightness(points) > 0.94) {
    return { kind: 'line', score: straightness(points), points: [points[0], points[points.length - 1]] };
  }

  // Closed shapes must roughly return to their start.
  const gap = distance(points[0], points[points.length - 1]);
  if (gap > len * 0.2 || points.length < 8) return null;

  const { name, score } = matchTemplate(points);
  if (score < minScore) return null;

  const b = bboxOf(points);
  if (name === 'circle') {
    const c = bboxCentre(b);
    const r = ((b.maxX - b.minX) + (b.maxY - b.minY)) / 4;
    return { kind: 'circle', score, points: [c, { x: c.x + r, y: c.y }] };
  }
  return { kind: 'rect', score, points: [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.maxY }] };
}
