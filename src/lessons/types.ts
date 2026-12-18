import type { ToolId } from '../core/tools.ts';
import { CANVAS_SIZE, COLOR_IDS, type ColorId, type Point, type ShapeType } from '../core/types.ts';

/**
 * A guide shape in a lesson. Flat and forgiving on purpose, because lessons can
 * come from a language model: each type reads only the fields it needs.
 */
export interface GuideSpec {
  type: 'circle' | 'rect' | 'line' | 'polyline';
  cx?: number;
  cy?: number;
  r?: number;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  points?: [number, number][];
}

export interface LessonStep {
  label: string;
  instruction: string;
  color: ColorId;
  guide: GuideSpec;
  recommendedTool?: ToolId;
  conceptTip?: string;
}

export interface Lesson {
  title: string;
  category?: 'fundamental' | 'subject';
  steps: LessonStep[];
}

const clamp = (n: number) => Math.min(CANVAS_SIZE, Math.max(0, n));
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Convert a guide to the scene graph's geometry convention, or null if it is degenerate. */
export function guideGeometry(g: GuideSpec): { type: ShapeType; points: Point[] } | null {
  switch (g.type) {
    case 'circle': {
      const cx = num(g.cx);
      const cy = num(g.cy);
      const r = num(g.r);
      if (cx === null || cy === null || r === null || r < 8) return null;
      const rr = Math.min(r, 480);
      return { type: 'circle', points: [{ x: clamp(cx), y: clamp(cy) }, { x: clamp(cx) + rr, y: clamp(cy) }] };
    }
    case 'rect': {
      const x = num(g.x);
      const y = num(g.y);
      const w = num(g.w);
      const h = num(g.h);
      if (x === null || y === null || w === null || h === null || Math.abs(w) < 8 || Math.abs(h) < 8) return null;
      return { type: 'rect', points: [{ x: clamp(Math.min(x, x + w)), y: clamp(Math.min(y, y + h)) }, { x: clamp(Math.max(x, x + w)), y: clamp(Math.max(y, y + h)) }] };
    }
    case 'line':
    case 'polyline': {
      const pts = (Array.isArray(g.points) ? g.points : [])
        .filter((p) => Array.isArray(p) && num(p[0]) !== null && num(p[1]) !== null)
        .slice(0, 40)
        .map(([x, y]) => ({ x: clamp(x), y: clamp(y) }));
      if (pts.length < 2) return null;
      return { type: pts.length === 2 ? 'line' : 'stroke', points: pts };
    }
    default:
      return null;
  }
}

/** Validate a lesson (possibly from an AI model). Drops bad steps; null if nothing usable is left. */
export function sanitizeLesson(raw: unknown): Lesson | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 60) : 'Drawing lesson';
  const steps: LessonStep[] = [];
  for (const s of Array.isArray(r.steps) ? r.steps.slice(0, 10) : []) {
    if (!s || typeof s !== 'object') continue;
    const st = s as Record<string, unknown>;
    const guide = st.guide as GuideSpec | undefined;
    if (!guide || typeof guide !== 'object' || !guideGeometry(guide)) continue;
    const color = COLOR_IDS.includes(st.color as ColorId) ? (st.color as ColorId) : 'black';
    const label = typeof st.label === 'string' && st.label.trim() ? st.label.trim().slice(0, 40) : `part ${steps.length + 1}`;
    const instruction = typeof st.instruction === 'string' && st.instruction.trim() ? st.instruction.trim().slice(0, 200) : `Draw the ${label}.`;
    steps.push({ label, instruction, color, guide });
  }
  return steps.length > 0 ? { title, steps } : null;
}

/** JSON schema handed to Ollama so the model's reply is always lesson-shaped. */
export const LESSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    steps: {
      type: 'array',
      minItems: 2,
      maxItems: 8,
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          instruction: { type: 'string' },
          color: { type: 'string', enum: [...COLOR_IDS] },
          guide: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['circle', 'rect', 'line', 'polyline'] },
              cx: { type: 'number' },
              cy: { type: 'number' },
              r: { type: 'number' },
              x: { type: 'number' },
              y: { type: 'number' },
              w: { type: 'number' },
              h: { type: 'number' },
              points: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } },
            },
            required: ['type'],
          },
        },
        required: ['label', 'instruction', 'color', 'guide'],
      },
    },
  },
  required: ['title', 'steps'],
} as const;
