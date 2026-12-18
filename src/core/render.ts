import { distance, isClosed } from './geometry.ts';

export { isClosed };
import { BRUSH_WIDTH, type Point, type Shape } from './types.ts';

/** Scale a style's line width by the shape's brush size (medium = 1×). */
export function widthFor(shape: Pick<Shape, 'size'>, base = BRUSH_WIDTH.medium): number {
  return Math.round(((base * BRUSH_WIDTH[shape.size ?? 'medium']) / BRUSH_WIDTH.medium) * 10) / 10;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function fmt(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

export function polylinePath(points: Point[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0];
    // A dot: a zero-length segment with round caps renders as a circle.
    return `M${fmt(p.x)} ${fmt(p.y)}h0.01`;
  }
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${fmt(p.x)} ${fmt(p.y)}`).join('');
}

/** SVG path data for any shape. */
export function shapePath(shape: Pick<Shape, 'type' | 'points'>): string {
  const pts = shape.points;
  switch (shape.type) {
    case 'circle': {
      const [c, rim] = pts;
      const r = distance(c, rim);
      return `M${fmt(c.x - r)} ${fmt(c.y)}a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(2 * r)} 0a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(-2 * r)} 0Z`;
    }
    case 'rect': {
      const [a, b] = pts;
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      return `M${fmt(x)} ${fmt(y)}H${fmt(Math.max(a.x, b.x))}V${fmt(Math.max(a.y, b.y))}H${fmt(x)}Z`;
    }
    default:
      return polylinePath(pts);
  }
}

export function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);
}
