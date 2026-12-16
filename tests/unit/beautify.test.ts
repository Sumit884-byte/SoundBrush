import { describe, expect, it } from 'vitest';
import { styledMarkup, ART_STYLES, sceneBackground, suggestStyle } from '../../src/core/artStyles';
import { chaikin, cleanUp, describeCleanup } from '../../src/core/beautify';
import { demoDrawing } from '../../src/core/demo';
import { makeShape } from '../../src/core/scene';

function roughCircle(cx: number, cy: number, r: number) {
  return Array.from({ length: 61 }, (_, i) => {
    const a = (i / 60) * Math.PI * 2;
    const rr = r + Math.sin(i * 1.7) * r * 0.05;
    return { x: cx + rr * Math.cos(a), y: cy + rr * Math.sin(a) };
  });
}

describe('chaikin', () => {
  it('keeps endpoints and adds points', () => {
    const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
    const out = chaikin(pts, 2);
    expect(out[0]).toEqual(pts[0]);
    expect(out[out.length - 1]).toEqual(pts[2]);
    expect(out.length).toBeGreaterThan(pts.length);
  });
});

describe('cleanUp', () => {
  it('snaps a rough circle and keeps its label and colour', () => {
    const s = makeShape({ type: 'stroke', points: roughCircle(400, 400, 150), color: 'red', label: 'face' });
    const { shapes, report } = cleanUp([s]);
    expect(shapes[0].type).toBe('circle');
    expect(shapes[0].label).toBe('face');
    expect(shapes[0].color).toBe('red');
    expect(report.snapped[0]).toEqual({ name: 'face', to: 'circle' });
  });

  it('joins a stroke that ends just short of another shape', () => {
    const head = makeShape({ type: 'circle', points: [{ x: 500, y: 300 }, { x: 600, y: 300 }], color: 'black', label: 'head' });
    // Neck: a wiggly line whose top end stops 20 units below the head.
    const neck = makeShape({
      type: 'stroke',
      points: [{ x: 500, y: 420 }, { x: 510, y: 480 }, { x: 495, y: 540 }, { x: 505, y: 600 }],
      color: 'black',
      label: 'neck',
    });
    const { shapes, report } = cleanUp([head, neck]);
    expect(report.joined.map((j) => `${j.a}>${j.b}`)).toContain('neck>head');
    const top = shapes[1].points[0];
    expect(Math.abs(Math.hypot(top.x - 500, top.y - 300) - 100)).toBeLessThan(5);
    expect(describeCleanup(report)).toContain('joined neck to head');
  });

  it('reports a tidy drawing honestly', () => {
    const { report } = cleanUp(demoDrawing().filter((s) => s.type !== 'stroke'));
    expect(describeCleanup(report)).toMatch(/already tidy|joined/);
  });
});

describe('art styles', () => {
  it('renders every style with escaped labels and no NaN', () => {
    const shapes = [...demoDrawing(), makeShape({ type: 'line', points: [{ x: 0, y: 0 }, { x: 9, y: 9 }], color: 'red', label: '<script>' })];
    for (const s of ART_STYLES) {
      const m = styledMarkup(shapes, s.id);
      const all = m.defs + m.background + m.body;
      expect(all).not.toContain('NaN');
      expect(all).not.toContain('<script>');
      expect(all).toContain('&lt;script&gt;');
    }
  });

  it('picks scenery and styles from labels', () => {
    expect(sceneBackground(demoDrawing())).toEqual({ sky: true, ground: true, water: false });
    expect(suggestStyle(demoDrawing())).toBe('storybook');
  });
});

describe('cleanup wording', () => {
  it('collapses both ends joined to the same shape', () => {
    const text = describeCleanup({ snapped: [], smoothed: 0, closed: [], joined: [{ a: 'roof', b: 'house', area: 'middle left' }, { a: 'roof', b: 'house', area: 'middle left' }] });
    expect(text).toBe('Cleaned up: joined both ends of roof to house, middle left. Undo brings back the original.');
  });
});
