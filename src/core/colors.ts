import type { SustainedInstrument } from '../audio/instruments.ts';
import type { ColorId } from './types.ts';

export type Texture = 'solid' | 'dots' | 'stripes' | 'hatch' | 'grid' | 'waves';

export interface ColorInfo {
  id: ColorId;
  name: string;
  /** Stroke colour on the canvas. All pass ≥ 7:1 (AAA) against the white canvas except yellow, which gets a dark outline. */
  hex: string;
  /** The real instrument that is this colour's voice, while drawing and on its button. */
  instrument: SustainedInstrument;
  /** Octave shift for the colour's voice (black sits lower). */
  octave: number;
  /** Fill texture used in the tactile export so colours are distinguishable by touch. */
  texture: Texture;
  /** Keyboard shortcut (number key). */
  key: string;
}

export const COLORS: Record<ColorId, ColorInfo> = {
  black: { id: 'black', name: 'black', hex: '#111111', instrument: 'cello', octave: -1, texture: 'solid', key: '1' },
  red: { id: 'red', name: 'red', hex: '#a10f0f', instrument: 'trumpet', octave: 0, texture: 'stripes', key: '2' },
  blue: { id: 'blue', name: 'blue', hex: '#0b3d91', instrument: 'flute', octave: 0, texture: 'dots', key: '3' },
  green: { id: 'green', name: 'green', hex: '#0b5d1e', instrument: 'clarinet', octave: 0, texture: 'hatch', key: '4' },
  yellow: { id: 'yellow', name: 'yellow', hex: '#f2c200', instrument: 'vibraphone', octave: 0, texture: 'grid', key: '5' },
  purple: { id: 'purple', name: 'purple', hex: '#5b1f8a', instrument: 'organ', octave: 0, texture: 'waves', key: '6' },
};

export function colorInfo(id: ColorId): ColorInfo {
  return COLORS[id];
}
