import { joinList, sampleOutline, shortName } from './describe.ts';
import { areaName, distance, distanceToShape, pathLength, shapeBBox, simplifyRDP } from './geometry.ts';
import { recognize } from './recognizer.ts';
import type { Point, Shape } from './types.ts';

/** Chaikin corner cutting: smooths a polyline while keeping its endpoints. */
export function chaikin(points: Point[], iterations = 2, closed = false): Point[] {
  let pts = points;
  for (let it = 0; it < iterations && pts.length > 2; it++) {
    const out: Point[] = closed ? [] : [pts[0]];
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      out.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y });
      out.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
    }
    if (closed) out.push(out[0]);
    else out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

export interface CleanupReport {
  snapped: { name: string; to: string }[];
  smoothed: number;
  closed: string[];
  joined: { a: string; b: string; area: string }[];
}

/** Nearest point on another shape's outline. */
function nearestOn(shape: Shape, p: Point): Point {
  let best = p;
  let bestD = Infinity;
  for (const q of sampleOutline(shape, 4)) {
    const d = distance(p, q);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

const SNAP_NAMES = { circle: 'circle', rect: 'rectangle', line: 'straight line' } as const;

/**
 * Turn a rough sketch into a tidy one, without changing what it depicts:
 *  1. snap confident circles, rectangles and lines to clean shapes;
 *  2. smooth the remaining freehand strokes;
 *  3. close strokes that almost return to their start;
 *  4. join small gaps where a stroke ends just short of another shape —
 *     the most common unintended mistake when drawing without sight.
 * Labels, colours and order are kept. Returns a report for spoken feedback.
 */
export function cleanUp(shapes: readonly Shape[], opts: { joinGap?: number; snapScore?: number } = {}): { shapes: Shape[]; report: CleanupReport } {
  const joinGap = opts.joinGap ?? 35;
  const snapScore = opts.snapScore ?? 0.85;
  const report: CleanupReport = { snapped: [], smoothed: 0, closed: [], joined: [] };

  // Pass 1: snap, close and smooth each freehand stroke.
  let out: Shape[] = shapes.map((s) => {
    if (s.type !== 'stroke' || s.points.length < 3) return s;
    const r = recognize(s.points, snapScore);
    if (r && (r.kind !== 'line' || r.score > 0.97)) {
      report.snapped.push({ name: shortName(s), to: SNAP_NAMES[r.kind] });
      return { ...s, type: r.kind, points: r.points, bbox: shapeBBox(r.kind, r.points) };
    }
    let pts = s.points;
    const len = pathLength(pts);
    const gap = distance(pts[0], pts[pts.length - 1]);
    const nearlyClosed = len > 150 && gap > 2 && gap < Math.max(40, len * 0.08);
    if (nearlyClosed) {
      pts = [...pts.slice(0, -1), pts[0]];
      report.closed.push(shortName(s));
    }
    pts = simplifyRDP(pts, 3);
    // A few points means a deliberate polygon (roof, star): keep its corners sharp.
    if (pts.length > 6) {
      pts = chaikin(pts, 2, false);
      report.smoothed++;
    } else if (!nearlyClosed) {
      return s;
    }
    return { ...s, points: pts, bbox: shapeBBox('stroke', pts) };
  });

  // Pass 2: join loose stroke ends to a nearby shape.
  out = out.map((s, i) => {
    if ((s.type !== 'stroke' && s.type !== 'line') || s.points.length < 2) return s;
    const pts = s.points.slice();
    let changed = false;
    for (const end of [0, pts.length - 1]) {
      const p = pts[end];
      let target: Shape | null = null;
      let best = Infinity;
      out.forEach((o, j) => {
        if (j === i) return;
        const d = distanceToShape(p, o);
        if (d < best) {
          best = d;
          target = o;
        }
      });
      if (target && best > 3 && best <= joinGap) {
        const q = nearestOn(target, p);
        pts[end] = q;
        changed = true;
        report.joined.push({ a: shortName(s), b: shortName(target), area: areaName(q) });
      }
    }
    return changed ? { ...s, points: pts, bbox: shapeBBox(s.type, pts) } : s;
  });

  return { shapes: out, report };
}

export function describeCleanup(r: CleanupReport): string {
  const parts: string[] = [];
  if (r.snapped.length) parts.push(`snapped ${joinList(r.snapped.map((s) => `${s.name} to a ${s.to}`))}`);
  if (r.joined.length) {
    // Both ends of one stroke joined to the same shape read better as one phrase.
    const groups = new Map<string, { a: string; b: string; area: string; n: number }>();
    for (const j of r.joined) {
      const k = `${j.a}|${j.b}`;
      const g = groups.get(k);
      if (g) g.n++;
      else groups.set(k, { ...j, n: 1 });
    }
    parts.push(`joined ${joinList([...groups.values()].map((g) => `${g.n > 1 ? 'both ends of ' : ''}${g.a} to ${g.b}, ${g.area}`))}`);
  }
  if (r.closed.length) parts.push(`closed ${joinList(r.closed)}`);
  const smoothedOnly = r.smoothed;
  if (smoothedOnly > 0) parts.push(`smoothed ${smoothedOnly} ${smoothedOnly === 1 ? 'line' : 'lines'}`);
  if (!parts.length) return 'Your drawing is already tidy. Nothing to clean up.';
  const s = parts.join('; ');
  return `Cleaned up: ${s}. Undo brings back the original.`;
}
