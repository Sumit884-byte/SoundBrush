import { describe, expect, it } from 'vitest';
import { recognize, resample, straightness } from '../../src/core/recognizer';
import type { Point } from '../../src/core/types';

function wobble(i: number, amt: number): number {
  return Math.sin(i * 1.7) * amt;
}

function roughCircle(cx: number, cy: number, r: number, n = 60, start = 0, cw = true): Point[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = start + (cw ? 1 : -1) * (i / n) * Math.PI * 2;
    const rr = r + wobble(i, r * 0.06);
    return { x: cx + rr * Math.cos(a), y: cy + rr * Math.sin(a) };
  });
}

function roughRect(x: number, y: number, w: number, h: number): Point[] {
  const corners = [
    { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }, { x, y },
  ];
  const pts: Point[] = [];
  for (let c = 1; c < corners.length; c++) {
    for (let k = 0; k < 15; k++) {
      const t = k / 15;
      pts.push({
        x: corners[c - 1].x + (corners[c].x - corners[c - 1].x) * t + wobble(pts.length, 3),
        y: corners[c - 1].y + (corners[c].y - corners[c - 1].y) * t + wobble(pts.length + 3, 3),
      });
    }
  }
  pts.push({ x, y });
  return pts;
}

describe('$1 recognizer', () => {
  it('resamples to 64 points', () => {
    expect(resample([{ x: 0, y: 0 }, { x: 100, y: 0 }])).toHaveLength(64);
  });

  it('recognises rough circles in both directions', () => {
    expect(recognize(roughCircle(300, 300, 120))?.kind).toBe('circle');
    expect(recognize(roughCircle(500, 400, 80, 50, 1, false))?.kind).toBe('circle');
  });

  it('snaps circles to centre + radius', () => {
    const r = recognize(roughCircle(300, 300, 100))!;
    expect(r.points[0].x).toBeCloseTo(300, -1);
    expect(r.points[0].y).toBeCloseTo(300, -1);
    expect(r.points[1].x - r.points[0].x).toBeGreaterThan(85);
  });

  it('recognises rough rectangles and snaps to bbox', () => {
    const r = recognize(roughRect(100, 100, 300, 180));
    expect(r?.kind).toBe('rect');
    expect(r!.points[0].x).toBeCloseTo(100, -1);
    expect(r!.points[1].y).toBeCloseTo(280, -1);
  });

  it('recognises straight lines', () => {
    const pts = Array.from({ length: 20 }, (_, i) => ({ x: i * 20, y: 100 + wobble(i, 2) }));
    expect(straightness(pts)).toBeGreaterThan(0.95);
    const r = recognize(pts)!;
    expect(r.kind).toBe('line');
    expect(r.points).toHaveLength(2);
  });

  it('leaves open squiggles alone', () => {
    const pts = Array.from({ length: 40 }, (_, i) => ({ x: i * 10, y: 200 + Math.sin(i / 2) * 80 }));
    expect(recognize(pts)).toBeNull();
  });

  it('ignores tiny strokes', () => {
    expect(recognize([{ x: 0, y: 0 }, { x: 5, y: 5 }])).toBeNull();
  });
});
