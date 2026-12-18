import { CANVAS_SIZE, type BBox, type Point, type Shape } from './types.ts';

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function pathLength(points: Point[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) len += distance(points[i - 1], points[i]);
  return len;
}

export function bboxOf(points: Point[]): BBox {
  if (points.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/** Bounding box of a shape, taking its type into account (a circle's points are centre + rim). */
export function shapeBBox(type: Shape['type'], points: Point[]): BBox {
  if (type === 'circle' && points.length >= 2) {
    const [c, rim] = points;
    const r = distance(c, rim);
    return { minX: c.x - r, minY: c.y - r, maxX: c.x + r, maxY: c.y + r };
  }
  return bboxOf(points);
}

export function bboxCentre(b: BBox): Point {
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

export function expandBBox(b: BBox, by: number): BBox {
  return { minX: b.minX - by, minY: b.minY - by, maxX: b.maxX + by, maxY: b.maxY + by };
}

export function bboxContains(b: BBox, p: Point): boolean {
  return p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;
}

export function clampToCanvas(p: Point): Point {
  return {
    x: Math.min(CANVAS_SIZE, Math.max(0, p.x)),
    y: Math.min(CANVAS_SIZE, Math.max(0, p.y)),
  };
}

/** Shortest distance from point p to segment ab. */
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return distance(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}

export function distanceToPolyline(p: Point, points: Point[]): number {
  if (points.length === 0) return Infinity;
  if (points.length === 1) return distance(p, points[0]);
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const d = distanceToSegment(p, points[i - 1], points[i]);
    if (d < best) best = d;
  }
  return best;
}

/** Corners of a rect shape as a closed polyline. */
export function rectOutline(points: Point[]): Point[] {
  const [a, b] = points;
  return [
    { x: a.x, y: a.y },
    { x: b.x, y: a.y },
    { x: b.x, y: b.y },
    { x: a.x, y: b.y },
    { x: a.x, y: a.y },
  ];
}

/** Distance from p to the visible outline of any shape. */
export function distanceToShape(p: Point, shape: Shape): number {
  switch (shape.type) {
    case 'circle': {
      const [c, rim] = shape.points;
      return Math.abs(distance(p, c) - distance(c, rim));
    }
    case 'rect':
      return distanceToPolyline(p, rectOutline(shape.points));
    default:
      return distanceToPolyline(p, shape.points);
  }
}

/**
 * Find the shape under point p: cheap bbox rejection first, then exact distance
 * to the outline. Returns the closest shape within `tolerance`, preferring the
 * most recently drawn one when distances tie (it is drawn on top).
 */
export function hitTest(shapes: readonly Shape[], p: Point, tolerance = 24): Shape | null {
  let best: Shape | null = null;
  let bestDist = Infinity;
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i];
    if (!bboxContains(expandBBox(s.bbox, tolerance), p)) continue;
    const d = distanceToShape(p, s);
    if (d <= tolerance && d < bestDist) {
      best = s;
      bestDist = d;
    }
  }
  return best;
}

/** Whether a shape encloses an area (and can therefore be filled). */
export function isClosed(shape: Pick<Shape, 'type' | 'points'>): boolean {
  if (shape.type === 'circle' || shape.type === 'rect') return true;
  if (shape.type === 'line' || shape.points.length < 4) return false;
  return distance(shape.points[0], shape.points[shape.points.length - 1]) < 30;
}

/** Whether p lies inside a closed shape (even-odd rule for freehand outlines). */
export function containsPoint(shape: Shape, p: Point): boolean {
  if (!isClosed(shape) || !bboxContains(shape.bbox, p)) return false;
  if (shape.type === 'circle') return distance(p, shape.points[0]) <= distance(shape.points[0], shape.points[1]);
  if (shape.type === 'rect') return true; // the bbox is the rectangle
  const pts = shape.points;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** The topmost closed shape containing p (what a paint bucket would fill). */
export function shapeContaining(shapes: readonly Shape[], p: Point): Shape | null {
  for (let i = shapes.length - 1; i >= 0; i--) if (containsPoint(shapes[i], p)) return shapes[i];
  return null;
}

/** Ramer–Douglas–Peucker polyline simplification. */
export function simplifyRDP(points: Point[], epsilon: number): Point[] {
  if (points.length < 3) return points.slice();
  let maxDist = 0;
  let index = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = distanceToSegment(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > epsilon) {
    const left = simplifyRDP(points.slice(0, index + 1), epsilon);
    const right = simplifyRDP(points.slice(index), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

// ---------------------------------------------------------------------------
// Spoken location vocabulary
// ---------------------------------------------------------------------------

export type GridRow = 0 | 1 | 2;
export type GridCol = 0 | 1 | 2;

const ROW_NAMES = ['top', 'middle', 'bottom'] as const;
const COL_NAMES = ['left', 'centre', 'right'] as const;

export function gridCell(p: Point): { row: GridRow; col: GridCol } {
  const cell = CANVAS_SIZE / 3;
  const col = Math.min(2, Math.max(0, Math.floor(p.x / cell))) as GridCol;
  const row = Math.min(2, Math.max(0, Math.floor(p.y / cell))) as GridRow;
  return { row, col };
}

export function gridCellName(row: GridRow, col: GridCol): string {
  if (row === 1 && col === 1) return 'centre';
  if (row === 1) return `middle ${COL_NAMES[col]}`;
  if (col === 1) return `${ROW_NAMES[row]} centre`;
  return `${ROW_NAMES[row]} ${COL_NAMES[col]}`;
}

/** "top left", "centre", "bottom right" … for a point on the canvas. */
export function areaName(p: Point): string {
  const { row, col } = gridCell(p);
  return gridCellName(row, col);
}

/** All nine cells in reading order, for menus such as "move to …". */
export function allGridCells(): { row: GridRow; col: GridCol; name: string }[] {
  const cells: { row: GridRow; col: GridCol; name: string }[] = [];
  for (const row of [0, 1, 2] as GridRow[]) {
    for (const col of [0, 1, 2] as GridCol[]) cells.push({ row, col, name: gridCellName(row, col) });
  }
  return cells;
}

export function gridCellCentre(row: GridRow, col: GridCol): Point {
  const cell = CANVAS_SIZE / 3;
  return { x: col * cell + cell / 2, y: row * cell + cell / 2 };
}

export type SizeName = 'tiny' | 'small' | 'medium' | 'large';

export function sizeName(b: BBox): SizeName {
  const extent = Math.max(b.maxX - b.minX, b.maxY - b.minY);
  if (extent < 60) return 'tiny';
  if (extent < 200) return 'small';
  if (extent < 450) return 'medium';
  return 'large';
}

/** Distance from p to the nearest canvas edge, in canvas units. */
export function edgeDistance(p: Point): number {
  return Math.min(p.x, p.y, CANVAS_SIZE - p.x, CANVAS_SIZE - p.y);
}
