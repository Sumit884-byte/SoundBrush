/** Logical canvas size. All shape coordinates live in a 0..CANVAS_SIZE square. */
export const CANVAS_SIZE = 1000;

export interface Point {
  x: number;
  y: number;
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type ShapeType = 'stroke' | 'circle' | 'line' | 'rect';

export const COLOR_IDS = ['black', 'red', 'blue', 'green', 'yellow', 'purple'] as const;
export type ColorId = (typeof COLOR_IDS)[number];

export const BRUSH_SIZES = ['thin', 'medium', 'thick'] as const;
export type BrushSize = (typeof BRUSH_SIZES)[number];
/** Line width on the 1000-unit canvas for each brush size. */
export const BRUSH_WIDTH: Record<BrushSize, number> = { thin: 5, medium: 10, thick: 20 };

export type InteractionProfile = 'audio' | 'silent' | 'braille';
export type AiProviderId = 'auto' | 'ollama' | 'gemini' | 'offline';
export type TactilePageSize = 'a4' | 'letter';

export interface Shape {
  id: string;
  type: ShapeType;
  /**
   * Geometry. For `stroke` and `line` this is the polyline. For `circle` it is
   * [centre, pointOnRim]. For `rect` it is [topLeft, bottomRight].
   */
  points: Point[];
  color: ColorId;
  /** Optional custom CSS hex colour used in Visual/Silent mode; `color` still drives audio & tactile textures. */
  customHex?: string;
  label: string;
  /** Brush size; missing means medium (drawings saved before sizes existed). */
  size?: BrushSize;
  /** Paint-bucket fill colour for closed shapes. */
  fill?: ColorId;
  /** Optional logical group identifier (e.g. a multi-part object). */
  groupId?: string;
  /** Optional lesson provenance for attempt tracking. */
  lessonStep?: { lessonId: string; stepIndex: number };
  bbox: BBox;
  createdAt: number;
}

export interface Drawing {
  version?: number;
  id: string;
  title: string;
  artStyle?: string;
  shapes: Shape[];
  createdAt: number;
  updatedAt: number;
}

export interface AttemptRecord {
  id: string;
  lessonTitle: string;
  category: 'fundamental' | 'subject' | 'custom';
  completedSteps: number;
  totalSteps: number;
  completed: boolean;
  /** Deterministic qualitative observations (e.g. "open-shapes", "drift", "steady"). */
  observations: string[];
  timestamp: number;
}
