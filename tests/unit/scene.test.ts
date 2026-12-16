import { describe, expect, it, vi } from 'vitest';
import { Scene } from '../../src/core/scene';

const stroke = { type: 'stroke' as const, points: [{ x: 0, y: 0 }, { x: 10, y: 20 }], color: 'red' as const };

describe('Scene', () => {
  it('adds shapes with computed bbox', () => {
    const s = new Scene();
    const shape = s.add(stroke);
    expect(s.size).toBe(1);
    expect(shape.bbox).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 20 });
  });

  it('undoes and redoes add, update and remove', () => {
    const s = new Scene();
    const a = s.add(stroke);
    s.update(a.id, { label: 'tail' });
    s.remove(a.id);
    expect(s.size).toBe(0);
    s.undo();
    expect(s.get(a.id)?.label).toBe('tail');
    s.undo();
    expect(s.get(a.id)?.label).toBe('');
    s.undo();
    expect(s.size).toBe(0);
    expect(s.canUndo).toBe(false);
    s.redo();
    s.redo();
    expect(s.get(a.id)?.label).toBe('tail');
  });

  it('clears redo stack on new change', () => {
    const s = new Scene();
    s.add(stroke);
    s.undo();
    s.add(stroke);
    expect(s.canRedo).toBe(false);
  });

  it('recomputes bbox on move and circle bbox uses radius', () => {
    const s = new Scene();
    const c = s.add({ type: 'circle', points: [{ x: 100, y: 100 }, { x: 150, y: 100 }], color: 'blue' });
    expect(c.bbox).toEqual({ minX: 50, minY: 50, maxX: 150, maxY: 150 });
    const moved = s.move(c.id, 10, -10)!;
    expect(moved.bbox).toEqual({ minX: 60, minY: 40, maxX: 160, maxY: 140 });
  });

  it('notifies subscribers; load does not create undo history', () => {
    const s = new Scene();
    const fn = vi.fn();
    s.subscribe(fn);
    s.load([]);
    expect(fn).toHaveBeenCalledWith([], { kind: 'replace' });
    expect(s.canUndo).toBe(false);
  });

  it('respects history limit', () => {
    const s = new Scene(3);
    for (let i = 0; i < 10; i++) s.add(stroke);
    let n = 0;
    while (s.undo()) n++;
    expect(n).toBe(3);
  });
});
