import { describe, expect, it } from 'vitest';
import { sampleOutline } from '../../src/core/describe';
import { makeShape } from '../../src/core/scene';
import { directionToGuide, guessFromLessons, scoreStroke, stepShape } from '../../src/lessons/guide';
import { findLesson, LESSONS } from '../../src/lessons/library';
import { guideGeometry, sanitizeLesson } from '../../src/lessons/types';

describe('lesson library', () => {
  it('every built-in lesson is valid and inside the canvas', () => {
    for (const l of LESSONS) {
      expect(sanitizeLesson(l)?.steps.length).toBe(l.steps.length);
      for (const s of l.steps) {
        const g = guideGeometry(s.guide)!;
        expect(g).not.toBeNull();
        const shape = stepShape(s)!;
        expect(shape.bbox.minX).toBeGreaterThanOrEqual(0);
        expect(shape.bbox.maxY).toBeLessThanOrEqual(1000);
      }
    }
  });

  it('finds lessons forgivingly', () => {
    expect(findLesson('A Cat')?.title).toBe('Cat');
    expect(findLesson('houses')?.title).toBe('House');
    expect(findLesson('the sun!')?.title).toBe('Sun');
    expect(findLesson('rocket')).toBeUndefined();
  });

  it('sanitises untrusted (AI) lessons', () => {
    expect(sanitizeLesson(null)).toBeNull();
    expect(sanitizeLesson({ steps: [{ guide: { type: 'circle', cx: 1, cy: 2 } }] })).toBeNull(); // no radius
    const l = sanitizeLesson({
      title: 'Rocket',
      steps: [
        { label: 'body', instruction: 'Draw a tall rectangle.', color: 'hotpink', guide: { type: 'rect', x: 400, y: 200, w: 200, h: 500 } },
        { label: 'flame', guide: { type: 'polyline', points: [[450, 700], [500, 900], [550, 700], ['x', 1]] } },
        { label: 'bad', guide: { type: 'spiral' } },
      ],
    })!;
    expect(l.steps).toHaveLength(2);
    expect(l.steps[0].color).toBe('black');
    expect(l.steps[1].instruction).toBe('Draw the flame.');
    expect(guideGeometry(l.steps[1].guide)!.points).toHaveLength(3);
  });
});

describe('guide scoring', () => {
  const guide = makeShape({ type: 'circle', points: [{ x: 500, y: 500 }, { x: 700, y: 500 }], color: 'black' });

  it('a faithful trace scores high', () => {
    const r = scoreStroke(sampleOutline(guide, 15), guide);
    expect(r.score).toBeGreaterThanOrEqual(95);
    expect(r.feedback).toMatch(/^Excellent/);
  });

  it('an offset trace scores low and says which way it drifted', () => {
    const shifted = sampleOutline(guide, 15).map((p) => ({ x: p.x + 150, y: p.y }));
    const r = scoreStroke(shifted, guide);
    expect(r.score).toBeLessThan(50);
    expect(r.feedback).toContain('too far right');
  });

  it('a half-finished trace mentions where the guide continues', () => {
    // Top half only: angles from 180° to 360° (y grows downwards).
    const half = Array.from({ length: 30 }, (_, i) => {
      const a = Math.PI + (i / 29) * Math.PI;
      return { x: 500 + 200 * Math.cos(a), y: 500 + 200 * Math.sin(a) };
    });
    const r = scoreStroke(half, guide);
    expect(r.coverage).toBeLessThan(0.7);
    expect(r.feedback).toContain('The bottom part is still missing');
  });

  it('points the way to the guide', () => {
    expect(directionToGuide({ x: 500, y: 50 }, guide).hint).toBe('move down');
    expect(directionToGuide({ x: 700, y: 500 }, guide).hint).toBe('on the guide');
  });
});

describe('built-in guesser', () => {
  it('recognises each lesson drawn exactly', () => {
    let right = 0;
    for (const l of LESSONS) {
      const shapes = l.steps.map(stepShape).filter((s) => s !== null);
      if (guessFromLessons(shapes, LESSONS)?.guess === l.title.toLowerCase()) right++;
    }
    expect(right).toBe(LESSONS.length);
  });

  it('is position and scale invariant', () => {
    const cat = findLesson('cat')!;
    const shapes = cat.steps.map(stepShape).map((s) => ({ ...s!, points: s!.points.map((p) => ({ x: p.x * 0.5 + 300, y: p.y * 0.5 + 100 })) }));
    expect(guessFromLessons(shapes, LESSONS)?.guess).toBe('cat');
  });
});
