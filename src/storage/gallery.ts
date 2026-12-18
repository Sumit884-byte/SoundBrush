import { shapeBBox } from '../core/geometry.ts';
import { newId } from '../core/scene.ts';
import { BRUSH_SIZES, COLOR_IDS, type BrushSize, type ColorId, type Drawing, type Shape, type ShapeType } from '../core/types.ts';
import { safeStorage } from '../settings.ts';

import { idbGet, idbSet } from './idb.ts';

const INDEX_KEY = 'soundbrush.gallery.v1';
const CURRENT_KEY = 'soundbrush.current.v1';
const SHAPE_TYPES: ShapeType[] = ['stroke', 'circle', 'line', 'rect'];

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Drawings are persisted locally in localStorage (for fast synchronous startup)
 * and mirrored to IndexedDB so larger galleries do not overflow storage quotas.
 */
export class Gallery {
  constructor(private readonly storage: KV | null = safeStorage()) {
    void this.hydrateFromIdb();
  }

  private async hydrateFromIdb(): Promise<void> {
    if (!this.storage) return;
    const idbList = await idbGet<Drawing[]>(INDEX_KEY);
    if (Array.isArray(idbList) && idbList.length && !this.storage.getItem(INDEX_KEY)) {
      try {
        this.storage.setItem(INDEX_KEY, JSON.stringify(idbList));
      } catch {
        /* ignore quota */
      }
    }
  }

  list(): Drawing[] {
    return this.readArray(INDEX_KEY)
      .map(sanitizeDrawing)
      .filter((d): d is Drawing => d !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id: string): Drawing | undefined {
    return this.list().find((d) => d.id === id);
  }

  save(title: string, shapes: readonly Shape[], id?: string, artStyle?: string): Drawing {
    const now = Date.now();
    const all = this.list();
    const existing = id ? all.find((d) => d.id === id) : undefined;
    const drawing: Drawing = {
      version: 2,
      id: existing?.id ?? newId('d'),
      title: title.trim() || 'Untitled drawing',
      ...(artStyle ? { artStyle } : existing?.artStyle ? { artStyle: existing.artStyle } : {}),
      shapes: shapes.slice(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const next = [drawing, ...all.filter((d) => d.id !== drawing.id)];
    this.write(INDEX_KEY, next);
    void idbSet(INDEX_KEY, next);
    return drawing;
  }

  remove(id: string): void {
    const next = this.list().filter((d) => d.id !== id);
    this.write(INDEX_KEY, next);
    void idbSet(INDEX_KEY, next);
  }

  /** Autosave of the work in progress, restored on next launch. */
  saveCurrent(shapes: readonly Shape[]): void {
    this.write(CURRENT_KEY, shapes);
    void idbSet(CURRENT_KEY, shapes);
  }

  loadCurrent(): Shape[] | null {
    const raw = this.readArray(CURRENT_KEY);
    if (!raw.length) return null;
    return raw.map(sanitizeShape).filter((s): s is Shape => s !== null);
  }

  private readArray(key: string): unknown[] {
    try {
      const raw = this.storage?.getItem(key);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private write(key: string, value: unknown): void {
    try {
      this.storage?.setItem(key, JSON.stringify(value));
    } catch (err) {
      throw new Error('Could not save: browser storage is full or blocked.', { cause: err });
    }
  }
}

function isNum(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

export function sanitizeShape(raw: unknown): Shape | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!SHAPE_TYPES.includes(r.type as ShapeType)) return null;
  if (!COLOR_IDS.includes(r.color as ColorId)) return null;
  if (!Array.isArray(r.points)) return null;
  const points = r.points
    .filter((p): p is { x: number; y: number } => !!p && isNum((p as { x: unknown }).x) && isNum((p as { y: unknown }).y))
    .map((p) => ({ x: p.x, y: p.y }));
  if (points.length < (r.type === 'stroke' ? 1 : 2)) return null;
  const type = r.type as ShapeType;
  const customHex = typeof r.customHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.customHex) ? r.customHex : undefined;
  return {
    id: typeof r.id === 'string' ? r.id : newId(),
    type,
    points,
    color: r.color as ColorId,
    ...(customHex ? { customHex } : {}),
    label: typeof r.label === 'string' ? r.label.slice(0, 80) : '',
    ...(BRUSH_SIZES.includes(r.size as BrushSize) && r.size !== 'medium' ? { size: r.size as BrushSize } : {}),
    ...(COLOR_IDS.includes(r.fill as ColorId) ? { fill: r.fill as ColorId } : {}),
    ...(typeof r.groupId === 'string' ? { groupId: r.groupId.slice(0, 40) } : {}),
    bbox: shapeBBox(type, points),
    createdAt: isNum(r.createdAt) ? r.createdAt : Date.now(),
  };
}

export function sanitizeDrawing(raw: unknown): Drawing | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !Array.isArray(r.shapes)) return null;
  return {
    version: isNum(r.version) ? r.version : 1,
    id: r.id,
    title: typeof r.title === 'string' ? r.title : 'Untitled drawing',
    ...(typeof r.artStyle === 'string' ? { artStyle: r.artStyle } : {}),
    shapes: r.shapes.map(sanitizeShape).filter((s): s is Shape => s !== null),
    createdAt: isNum(r.createdAt) ? r.createdAt : 0,
    updatedAt: isNum(r.updatedAt) ? r.updatedAt : 0,
  };
}
