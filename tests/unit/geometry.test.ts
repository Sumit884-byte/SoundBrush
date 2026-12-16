import { describe, expect, it } from 'vitest';
import { areaName, distanceToPolyline, hitTest, simplifyRDP, sizeName } from '../../src/core/geometry';
import { makeShape } from '../../src/core/scene';

describe('hit testing', () => {
  const line = makeShape({ type: 'line', points: [{ x: 100, y: 100 }, { x: 400, y: 100 }], color: 'red', label: 'a' });
  const circle = makeShape({ type: 'circle', points: [{ x: 600, y: 600 }, { x: 700, y: 600 }], color: 'blue', label: 'b' });
  const rect = makeShape({ type: 'rect', points: [{ x: 100, y: 500 }, { x: 300, y: 700 }], color: 'green', label: 'c' });
  const shapes = [line, circle, rect];

  it('hits a polyline near its path', () => {
    expect(hitTest(shapes, { x: 250, y: 110 })?.label).toBe('a');
    expect(hitTest(shapes, { x: 250, y: 200 })).toBeNull();
  });

  it('hits circle outline but not its empty centre', () => {
    expect(hitTest(shapes, { x: 700, y: 605 })?.label).toBe('b');
    expect(hitTest(shapes, { x: 600, y: 600 })).toBeNull();
  });

  it('hits rect edges but not its inside', () => {
    expect(hitTest(shapes, { x: 105, y: 600 })?.label).toBe('c');
    expect(hitTest(shapes, { x: 200, y: 600 })).toBeNull();
  });

  it('prefers the closest shape', () => {
    const near = makeShape({ type: 'line', points: [{ x: 100, y: 120 }, { x: 400, y: 120 }], color: 'red', label: 'near' });
    expect(hitTest([line, near], { x: 200, y: 118 })?.label).toBe('near');
  });

  it('distance to polyline', () => {
    expect(distanceToPolyline({ x: 5, y: 5 }, [{ x: 0, y: 0 }, { x: 10, y: 0 }])).toBe(5);
    expect(distanceToPolyline({ x: 13, y: 4 }, [{ x: 0, y: 0 }, { x: 10, y: 0 }])).toBe(5);
  });
});

describe('RDP simplification', () => {
  it('collapses collinear points', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: i, y: i * 2 }));
    expect(simplifyRDP(pts, 1)).toHaveLength(2);
  });
  it('keeps corners', () => {
    const pts = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 100, y: 100 }];
    expect(simplifyRDP(pts, 1)).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]);
  });
});

describe('spoken vocabulary', () => {
  it('names grid cells', () => {
    expect(areaName({ x: 10, y: 10 })).toBe('top left');
    expect(areaName({ x: 500, y: 500 })).toBe('centre');
    expect(areaName({ x: 990, y: 990 })).toBe('bottom right');
    expect(areaName({ x: 500, y: 100 })).toBe('top centre');
    expect(areaName({ x: 900, y: 500 })).toBe('middle right');
    expect(areaName({ x: 1000, y: 1000 })).toBe('bottom right');
  });
  it('names sizes', () => {
    expect(sizeName({ minX: 0, minY: 0, maxX: 30, maxY: 30 })).toBe('tiny');
    expect(sizeName({ minX: 0, minY: 0, maxX: 600, maxY: 10 })).toBe('large');
  });
});
