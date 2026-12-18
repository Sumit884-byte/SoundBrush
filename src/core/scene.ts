import { shapeBBox } from './geometry.ts';
import type { BrushSize, ColorId, Point, Shape, ShapeType } from './types.ts';

export type SceneChange =
  | { kind: 'add'; shape: Shape }
  | { kind: 'remove'; shape: Shape }
  | { kind: 'update'; shape: Shape }
  | { kind: 'replace' }
  | { kind: 'undo' }
  | { kind: 'redo' };

type Listener = (shapes: readonly Shape[], change: SceneChange) => void;

let idCounter = 0;
export function newId(prefix = 's'): string {
  idCounter = (idCounter + 1) % 1e6;
  return `${prefix}${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export interface NewShape {
  type: ShapeType;
  points: Point[];
  color: ColorId;
  customHex?: string;
  label?: string;
  size?: BrushSize;
  fill?: ColorId;
  groupId?: string;
  lessonStep?: { lessonId: string; stepIndex: number };
}

export function makeShape(input: NewShape, now = Date.now()): Shape {
  return {
    id: newId(),
    type: input.type,
    points: input.points.map((p) => ({ x: p.x, y: p.y })),
    color: input.color,
    ...(input.customHex ? { customHex: input.customHex } : {}),
    label: input.label ?? '',
    ...(input.size && input.size !== 'medium' ? { size: input.size } : {}),
    ...(input.fill ? { fill: input.fill } : {}),
    ...(input.groupId ? { groupId: input.groupId } : {}),
    ...(input.lessonStep ? { lessonStep: input.lessonStep } : {}),
    bbox: shapeBBox(input.type, input.points),
    createdAt: now,
  };
}

/**
 * The scene graph: the single source of truth that rendering, sound, explore
 * mode, the screen-reader list, export and AI description all read from.
 *
 * Shapes are treated as immutable values, so undo/redo is a stack of snapshots
 * (cheap: arrays of shared references).
 */
export class Scene {
  private shapes: readonly Shape[] = [];
  private undoStack: (readonly Shape[])[] = [];
  private redoStack: (readonly Shape[])[] = [];
  private listeners = new Set<Listener>();

  constructor(private readonly historyLimit = 200) {}

  get all(): readonly Shape[] {
    return this.shapes;
  }

  get size(): number {
    return this.shapes.length;
  }

  get(id: string): Shape | undefined {
    return this.shapes.find((s) => s.id === id);
  }

  indexOf(id: string): number {
    return this.shapes.findIndex((s) => s.id === id);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  add(input: NewShape | Shape): Shape {
    const shape = 'id' in input ? input : makeShape(input);
    this.commit([...this.shapes, shape], { kind: 'add', shape });
    return shape;
  }

  remove(id: string): Shape | undefined {
    const shape = this.get(id);
    if (!shape) return undefined;
    this.commit(
      this.shapes.filter((s) => s.id !== id),
      { kind: 'remove', shape },
    );
    return shape;
  }

  /** Remove several shapes as one undo step. Returns the shapes removed. */
  removeMany(ids: Iterable<string>): Shape[] {
    const set = new Set(ids);
    const removed = this.shapes.filter((s) => set.has(s.id));
    if (removed.length === 0) return [];
    this.commit(this.shapes.filter((s) => !set.has(s.id)), { kind: 'replace' });
    return removed;
  }

  /** Move a shape to the top (drawn last) or the bottom (drawn first). Returns false if already there. */
  reorder(id: string, to: 'front' | 'back'): boolean {
    const i = this.indexOf(id);
    if (i < 0) return false;
    if ((to === 'front' && i === this.shapes.length - 1) || (to === 'back' && i === 0)) return false;
    const shape = this.shapes[i];
    const rest = this.shapes.filter((s) => s.id !== id);
    this.commit(to === 'front' ? [...rest, shape] : [shape, ...rest], { kind: 'update', shape });
    return true;
  }

  /** Update a shape's properties. Geometry changes recompute the bbox. `fill: undefined` removes a fill. */
  update(id: string, patch: Partial<Pick<Shape, 'label' | 'color' | 'customHex' | 'points' | 'type' | 'size' | 'fill' | 'groupId'>>): Shape | undefined {
    const current = this.get(id);
    if (!current) return undefined;
    const next: Shape = { ...current, ...patch };
    if ('fill' in patch && !patch.fill) delete next.fill;
    if ('customHex' in patch && !patch.customHex) delete next.customHex;
    if ('groupId' in patch && !patch.groupId) delete next.groupId;
    if ('size' in patch && (!patch.size || patch.size === 'medium')) delete next.size;
    if (patch.points || patch.type) next.bbox = shapeBBox(next.type, next.points);
    this.commit(
      this.shapes.map((s) => (s.id === id ? next : s)),
      { kind: 'update', shape: next },
    );
    return next;
  }

  /** Translate a shape by (dx, dy). */
  move(id: string, dx: number, dy: number): Shape | undefined {
    const current = this.get(id);
    if (!current) return undefined;
    return this.update(id, { points: current.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) });
  }

  /** Replace the whole scene (load a drawing, clear). Undoable. */
  replaceAll(shapes: readonly Shape[]): void {
    this.commit(shapes.slice(), { kind: 'replace' });
  }

  /** Load without creating an undo step (e.g. app start). */
  load(shapes: readonly Shape[]): void {
    this.shapes = shapes.slice();
    this.undoStack = [];
    this.redoStack = [];
    this.emit({ kind: 'replace' });
  }

  undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(this.shapes);
    this.shapes = prev;
    this.emit({ kind: 'undo' });
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(this.shapes);
    this.shapes = next;
    this.emit({ kind: 'redo' });
    return true;
  }

  private commit(next: readonly Shape[], change: SceneChange): void {
    this.undoStack.push(this.shapes);
    if (this.undoStack.length > this.historyLimit) this.undoStack.shift();
    this.redoStack = [];
    this.shapes = next;
    this.emit(change);
  }

  private emit(change: SceneChange): void {
    for (const fn of this.listeners) fn(this.shapes, change);
  }
}
