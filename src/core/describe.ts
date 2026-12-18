import { colorInfo } from './colors.ts';
import {
  areaName,
  bboxCentre,
  distance,
  distanceToShape,
  rectOutline,
  sizeName,
} from './geometry.ts';
import type { Point, Shape } from './types.ts';

const TYPE_NAMES: Record<Shape['type'], string> = {
  stroke: 'line drawing',
  circle: 'circle',
  line: 'straight line',
  rect: 'rectangle',
};

export function typeName(shape: Shape): string {
  return TYPE_NAMES[shape.type];
}

/** "thick " or "thin " for non-default brush sizes, so the usual case stays short. */
function styleWords(shape: Shape): string {
  return shape.size && shape.size !== 'medium' ? `${shape.size} ` : '';
}

/** " filled blue" when the paint bucket was used. */
function fillWords(shape: Shape): string {
  return shape.fill ? ` filled ${colorInfo(shape.fill).name}` : '';
}

/** "red circle, sun, large, top right" — the phrase spoken in explore mode. */
export function describeShape(shape: Shape): string {
  const parts = [`${styleWords(shape)}${colorInfo(shape.color).name} ${typeName(shape)}${fillWords(shape)}`];
  if (shape.label) parts.push(shape.label);
  parts.push(sizeName(shape.bbox));
  parts.push(areaName(bboxCentre(shape.bbox)));
  return parts.join(', ');
}

/** "1. red circle 'sun', top right, large" — the screen-reader list entry. */
export function listEntry(shape: Shape, index: number): string {
  const label = shape.label ? ` "${shape.label}"` : '';
  return `${index + 1}. ${styleWords(shape)}${colorInfo(shape.color).name} ${typeName(shape)}${fillWords(shape)}${label}, ${areaName(bboxCentre(shape.bbox))}, ${sizeName(shape.bbox)}`;
}

/** The name an artist would use: their label if any, else colour + type. */
export function shortName(shape: Shape): string {
  return shape.label || `${colorInfo(shape.color).name} ${typeName(shape)}`;
}

/** A short overview of a whole drawing, used by the gallery and on load. */
export function summarizeScene(shapes: readonly Shape[]): string {
  if (shapes.length === 0) return 'Empty canvas.';
  const labelled = shapes.filter((s) => s.label).map((s) => s.label);
  const count = `${shapes.length} ${shapes.length === 1 ? 'shape' : 'shapes'}`;
  if (labelled.length === 0) return `${count}, none named yet.`;
  const names = labelled.length > 5 ? `${labelled.slice(0, 5).join(', ')} and ${labelled.length - 5} more` : joinList(labelled);
  return `${count}: ${names}.`;
}

export function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

// ---------------------------------------------------------------------------
// Spatial reasoning used by the built-in (offline) describer
// ---------------------------------------------------------------------------

/** Points along a shape's visible outline, for shape-to-shape distance. */
export function sampleOutline(shape: Shape, step = 8): Point[] {
  let poly: Point[];
  if (shape.type === 'circle') {
    const [c, rim] = shape.points;
    const r = distance(c, rim);
    const n = Math.max(12, Math.ceil((2 * Math.PI * r) / step));
    poly = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
    });
    return poly;
  }
  poly = shape.type === 'rect' ? rectOutline(shape.points) : shape.points;
  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    out.push(poly[i]);
    if (i === 0) continue;
    const a = poly[i - 1];
    const b = poly[i];
    const segs = Math.floor(distance(a, b) / step);
    for (let k = 1; k < segs; k++) {
      out.push({ x: a.x + ((b.x - a.x) * k) / segs, y: a.y + ((b.y - a.y) * k) / segs });
    }
  }
  return out;
}

/** Closest approach between two shapes' outlines, and where it happens. */
export function shapeGap(a: Shape, b: Shape): { gap: number; at: Point } {
  let best = Infinity;
  let at: Point = bboxCentre(a.bbox);
  for (const p of sampleOutline(a)) {
    const d = distanceToShape(p, b);
    if (d < best) {
      best = d;
      at = p;
    }
  }
  return { gap: best, at };
}

/** Relative placement of b with respect to a, e.g. "above", "to the left of". */
export function relation(a: Shape, b: Shape): string {
  const ca = bboxCentre(a.bbox);
  const cb = bboxCentre(b.bbox);
  const dx = cb.x - ca.x;
  const dy = cb.y - ca.y;
  if (Math.abs(dx) < 40 && Math.abs(dy) < 40) return 'on top of';
  if (Math.abs(dy) >= Math.abs(dx)) return dy < 0 ? 'above' : 'below';
  return dx < 0 ? 'to the left of' : 'to the right of';
}

export type Focus = 'shape' | 'colour' | 'mood' | 'question';

const WARM = new Set(['red', 'yellow']);
const COOL = new Set(['blue', 'green', 'purple']);

/** Shapes that nearly touch: small gaps the artist may not have intended. */
export function findNearMisses(shapes: readonly Shape[], maxGap = 35): { a: Shape; b: Shape; gap: number; at: Point }[] {
  const out: { a: Shape; b: Shape; gap: number; at: Point }[] = [];
  for (let i = 0; i < shapes.length; i++) {
    for (let j = i + 1; j < shapes.length; j++) {
      const { gap, at } = shapeGap(shapes[i], shapes[j]);
      if (gap > 4 && gap <= maxGap) out.push({ a: shapes[i], b: shapes[j], gap, at });
    }
  }
  return out.sort((x, y) => x.gap - y.gap);
}

/**
 * Deterministic, fully offline description built from the scene graph alone.
 * Used when no local vision model is running, and as a sanity baseline.
 */
export function describeLocally(shapes: readonly Shape[], focus: Focus, question = ''): string {
  if (shapes.length === 0) return 'The canvas is empty. Draw something and ask again.';

  const sentences: string[] = [];
  const byArea = new Map<string, Shape[]>();
  for (const s of shapes) {
    const area = areaName(bboxCentre(s.bbox));
    byArea.set(area, [...(byArea.get(area) ?? []), s]);
  }

  if (focus === 'question' && question.trim()) {
    const q = question.toLowerCase();
    const mentioned = shapes.filter((s) => s.label && q.includes(s.label.toLowerCase()));
    if (mentioned.length >= 2) {
      const [a, b] = mentioned;
      const { gap, at } = shapeGap(a, b);
      if (gap <= 4) sentences.push(`Yes, ${shortName(a)} and ${shortName(b)} touch, ${areaName(at)}.`);
      else
        sentences.push(
          `No, there is a ${gap < 40 ? 'small' : 'clear'} gap between ${shortName(a)} and ${shortName(b)}, ${areaName(at)}.`,
        );
      sentences.push(`${capitalize(shortName(b))} is ${relation(a, b)} ${shortName(a)}.`);
      return sentences.join(' ');
    }
    if (mentioned.length === 1) {
      const s = mentioned[0];
      sentences.push(`${capitalize(shortName(s))} is a ${sizeName(s.bbox)} ${colorInfo(s.color).name} ${typeName(s)}, ${areaName(bboxCentre(s.bbox))}.`);
      const others = shapes.filter((o) => o !== s);
      const nearest = others
        .map((o) => ({ o, g: shapeGap(s, o).gap }))
        .sort((x, y) => x.g - y.g)[0];
      if (nearest) sentences.push(`The nearest shape is ${shortName(nearest.o)}, ${relation(s, nearest.o)} it.`);
      sentences.push('A local vision model can answer more detailed questions; see Settings.');
      return sentences.join(' ');
    }
    sentences.push('I can only answer questions about named shapes without the local vision model.');
  }

  if (focus === 'colour') {
    const counts = new Map<string, number>();
    for (const s of shapes) counts.set(s.color, (counts.get(s.color) ?? 0) + 1);
    const list = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    sentences.push(`You used ${list.length === 1 ? 'one colour' : `${list.length} colours`}: ${joinList(list.map(([c, n]) => `${c} ${n === 1 ? 'once' : `${n} times`}`))}.`);
    const warm = shapes.filter((s) => WARM.has(s.color)).length;
    const cool = shapes.filter((s) => COOL.has(s.color)).length;
    if (warm > cool) sentences.push('The palette leans warm.');
    else if (cool > warm) sentences.push('The palette leans cool.');
    return sentences.join(' ');
  }

  if (focus === 'mood') {
    const warm = shapes.filter((s) => WARM.has(s.color)).length;
    const cool = shapes.filter((s) => COOL.has(s.color)).length;
    const busy = shapes.length > 8;
    const tone = warm > cool ? 'warm and bright' : cool > warm ? 'cool and calm' : 'balanced';
    sentences.push(`The drawing feels ${tone}${busy ? ' and lively, with lots going on' : ' and uncluttered'}.`);
    const top = shapes.filter((s) => bboxCentre(s.bbox).y < 333).length;
    if (top > shapes.length / 2) sentences.push('Most of the weight sits high on the page, which feels light and airy.');
    else if (shapes.filter((s) => bboxCentre(s.bbox).y > 666).length > shapes.length / 2)
      sentences.push('Most shapes sit low on the page, which feels grounded.');
    return sentences.join(' ');
  }

  // Shape focus (default)
  const named = shapes.filter((s) => s.label);
  const intro =
    named.length > 0
      ? `I can see ${shapes.length === 1 ? 'one shape' : `${shapes.length} shapes`}, including ${joinList(named.slice(0, 4).map((s) => `${s.label} ${areaName(bboxCentre(s.bbox))}`))}.`
      : `I can see ${shapes.length === 1 ? 'one shape' : `${shapes.length} shapes`}, none named yet.`;
  sentences.push(intro);

  const largest = [...shapes].sort(
    (a, b) => (b.bbox.maxX - b.bbox.minX) * (b.bbox.maxY - b.bbox.minY) - (a.bbox.maxX - a.bbox.minX) * (a.bbox.maxY - a.bbox.minY),
  )[0];
  sentences.push(`The largest is ${shortName(largest)}, ${areaName(bboxCentre(largest.bbox))}.`);

  const misses = findNearMisses(shapes);
  if (misses.length > 0) {
    const m = misses[0];
    sentences.push(`There is a small gap between ${shortName(m.a)} and ${shortName(m.b)}, ${areaName(m.at)}.`);
  }

  const empty = ['top left', 'top centre', 'top right', 'middle left', 'centre', 'middle right', 'bottom left', 'bottom centre', 'bottom right'].filter(
    (a) => !byArea.has(a),
  );
  if (empty.length >= 6) sentences.push(`Much of the page is empty, including the ${joinList(empty.slice(0, 2))}.`);

  return sentences.slice(0, 4).join(' ');
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
