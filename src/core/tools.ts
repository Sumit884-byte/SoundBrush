import type { EarconId } from '../audio/earcons.ts';
import type { BrushSize, Point } from './types.ts';

export type ToolId = 'pen' | 'line' | 'rect' | 'circle' | 'fill' | 'eraser' | 'select';

export interface ToolInfo {
  id: ToolId;
  name: string;
  /** Single-key shortcut (scoped to the canvas, toolbar and palette, per WCAG 2.1.4). */
  key: string;
  icon: string;
  /** Spoken when the tool is picked: how to use it. */
  hint: string;
  earcon: EarconId;
}

/** In toolbar order; their marimba notes climb the scale in this order. */
export const TOOLS: readonly ToolInfo[] = [
  { id: 'pen', name: 'Pen', key: 'p', icon: '✎', hint: 'Draw freehand.', earcon: 'tool-pen' },
  { id: 'line', name: 'Line', key: 'l', icon: '╱', hint: 'Drag from one end of the line to the other.', earcon: 'tool-line' },
  { id: 'rect', name: 'Rectangle', key: 'r', icon: '▭', hint: 'Drag from one corner to the opposite corner.', earcon: 'tool-rect' },
  { id: 'circle', name: 'Circle', key: 'o', icon: '○', hint: 'Start at the centre and drag out to the edge.', earcon: 'tool-circle' },
  { id: 'fill', name: 'Fill', key: 'f', icon: '◐', hint: 'Tap inside a closed shape to fill it with the current colour. Tap again to remove the fill.', earcon: 'tool-fill' },
  { id: 'eraser', name: 'Eraser', key: 'x', icon: '⌫', hint: 'Rub over shapes to erase them. Control Z brings them back.', earcon: 'tool-eraser' },
  { id: 'select', name: 'Select', key: 'v', icon: '✋', hint: 'Tap a shape to select it, or drag it to move it.', earcon: 'tool-select' },
];

export function toolInfo(id: ToolId): ToolInfo {
  return TOOLS.find((t) => t.id === id)!;
}

export const SIZE_EARCON: Record<BrushSize, EarconId> = { thin: 'size-thin', medium: 'size-medium', thick: 'size-thick' };

/** Geometry for the line, rectangle and circle tools from a drag's first and last points. */
export function dragShapePoints(tool: 'line' | 'rect' | 'circle', points: Point[]): Point[] {
  const a = points[0];
  const b = points[points.length - 1];
  if (tool === 'rect') {
    return [
      { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
      { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) },
    ];
  }
  return [a, b]; // line: both ends; circle: centre and a point on the rim
}
