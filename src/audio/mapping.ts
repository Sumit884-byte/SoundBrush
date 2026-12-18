import { CANVAS_SIZE, type Point } from '../core/types.ts';

/** Major pentatonic degrees in semitones above the root: C D E G A. */
const PENTATONIC = [0, 2, 4, 7, 9];
/** MIDI note numbers: C3 = 48, C6 = 84. */
export const LOW_MIDI = 48;
export const HIGH_MIDI = 84;

/** C3..C6 on the C major pentatonic scale (16 notes). */
export const SCALE: readonly number[] = (() => {
  const notes: number[] = [];
  for (let midi = LOW_MIDI; midi <= HIGH_MIDI; midi++) {
    if (PENTATONIC.includes((midi - LOW_MIDI) % 12)) notes.push(midi);
  }
  return notes;
})();

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Vertical position → note. The bottom of the canvas is C3, the top C6, snapped
 * to the pentatonic scale so any movement sounds consonant.
 */
export function yToMidi(y: number, height = CANVAS_SIZE): number {
  const t = 1 - Math.min(1, Math.max(0, y / height)); // 0 at bottom, 1 at top
  const index = Math.min(SCALE.length - 1, Math.floor(t * SCALE.length));
  return SCALE[index];
}

export function yToHz(y: number, height = CANVAS_SIZE): number {
  return midiToHz(yToMidi(y, height));
}

/** Horizontal position → stereo pan in [-1, 1] (left to right). */
export function xToPan(x: number, width = CANVAS_SIZE): number {
  const t = Math.min(1, Math.max(0, x / width));
  return t * 2 - 1;
}

export function pointToVoice(p: Point): { hz: number; pan: number } {
  return { hz: yToHz(p.y), pan: xToPan(p.x) };
}
