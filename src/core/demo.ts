import { makeShape } from './scene.ts';
import type { Point, Shape } from './types.ts';

/** A small labelled scene (sun, house, tree) that new users can explore straight away. */
export function demoDrawing(): Shape[] {
  const now = Date.now();
  const roof: Point[] = [
    { x: 180, y: 560 },
    { x: 330, y: 420 },
    { x: 480, y: 560 },
    { x: 180, y: 560 },
  ];
  const trunk: Point[] = [
    { x: 740, y: 900 },
    { x: 740, y: 690 },
  ];
  const ground: Point[] = [
    { x: 40, y: 900 },
    { x: 960, y: 900 },
  ];
  return [
    makeShape({ type: 'circle', points: [{ x: 790, y: 200 }, { x: 900, y: 200 }], color: 'yellow', label: 'sun' }, now),
    makeShape({ type: 'line', points: ground, color: 'green', label: 'ground' }, now + 1),
    makeShape({ type: 'rect', points: [{ x: 200, y: 560 }, { x: 460, y: 900 }], color: 'red', label: 'house' }, now + 2),
    makeShape({ type: 'stroke', points: roof, color: 'black', label: 'roof' }, now + 3),
    makeShape({ type: 'rect', points: [{ x: 300, y: 760 }, { x: 360, y: 900 }], color: 'blue', label: 'door' }, now + 4),
    makeShape({ type: 'line', points: trunk, color: 'black', label: 'tree trunk' }, now + 5),
    makeShape({ type: 'circle', points: [{ x: 740, y: 600 }, { x: 830, y: 600 }], color: 'green', label: 'tree leaves' }, now + 6),
  ];
}
