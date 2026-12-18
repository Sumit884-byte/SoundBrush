/**
 * Earcons: a short instrument sound confirming every button.
 *
 * They follow one easy-to-learn grammar so users can tell what happened
 * without speech:
 *
 *   INSTRUMENT = what kind of button
 *     marimba       drawing tools (tools, brush size, explore, snap, name, new drawing)
 *     wood block    history (undo, redo)
 *     harp          files (save, gallery, open, export, download)
 *     glockenspiel  AI and magic (describe, guess, make it cool, lessons)
 *     kalimba       shape actions (play, rename, recolour, move, delete, fill,
 *                   copy, cut, paste, duplicate, bring to front, send to back)
 *     steel drum    app (help, settings, close)
 *     tom drum      blocked / nothing to do
 *     colours       each colour's own instrument (see colors.ts)
 *
 *   MELODY = what it did
 *     rising two notes   on, open, forward, create
 *     falling two notes  off, close, back, remove
 *     single note        play or inspect
 *     repeated note      edit in place (rename, recolour, guess)
 *     rising arpeggio    finished / success
 *
 * The seven tools are single marimba notes that climb the scale in toolbar
 * order (pen lowest, select highest), so the pitch alone says which tool.
 * Brush sizes are a repeated note: thin is high, thick is low.
 *
 * Every melody uses the C major pentatonic scale, like the canvas, so all
 * sounds fit together and nothing clashes.
 */
import type { StruckInstrument } from './instruments.ts';

export type Motif = 'up' | 'down' | 'single' | 'repeat' | 'arpeggio';

export interface Earcon {
  instrument: StruckInstrument;
  motif: Motif;
  /** MIDI note of the first note. */
  root: number;
}

/**
 * Each motif in steps along the pentatonic scale (not semitones), so every
 * earcon stays in key whatever its root. From C: up = C→G, arpeggio = C E G C.
 */
const MOTIF_STEPS: Record<Motif, number[]> = {
  up: [0, 3],
  down: [3, 0],
  single: [0],
  repeat: [0, 0],
  arpeggio: [0, 2, 3, 5],
};

const PENTATONIC = [0, 2, 4, 7, 9];

/** Move `steps` notes along the C major pentatonic scale from a root that is on the scale. */
export function scaleStep(root: number, steps: number): number {
  const octave = Math.floor(root / 12);
  const degree = PENTATONIC.indexOf(((root % 12) + 12) % 12);
  if (degree < 0) throw new Error(`Earcon root ${root} is not on the pentatonic scale`);
  const total = degree + steps;
  return (octave + Math.floor(total / 5)) * 12 + PENTATONIC[((total % 5) + 5) % 5];
}

const MOTIF_GAP: Record<Motif, number> = { up: 0.09, down: 0.09, single: 0, repeat: 0.11, arpeggio: 0.07 };

export const EARCONS = {
  // Drawing tools: marimba
  'explore-on': { instrument: 'marimba', motif: 'up', root: 67 },
  'explore-off': { instrument: 'marimba', motif: 'down', root: 67 },
  'snap-on': { instrument: 'marimba', motif: 'up', root: 60 },
  'snap-off': { instrument: 'marimba', motif: 'down', root: 60 },
  name: { instrument: 'marimba', motif: 'repeat', root: 64 },
  new: { instrument: 'marimba', motif: 'arpeggio', root: 60 },
  // Tools climb the scale in toolbar order.
  'tool-pen': { instrument: 'marimba', motif: 'single', root: 60 },
  'tool-line': { instrument: 'marimba', motif: 'single', root: 62 },
  'tool-rect': { instrument: 'marimba', motif: 'single', root: 64 },
  'tool-circle': { instrument: 'marimba', motif: 'single', root: 67 },
  'tool-fill': { instrument: 'marimba', motif: 'single', root: 69 },
  'tool-eraser': { instrument: 'marimba', motif: 'single', root: 72 },
  'tool-select': { instrument: 'marimba', motif: 'single', root: 74 },
  // Brush size: thin is high, thick is low.
  'size-thin': { instrument: 'marimba', motif: 'repeat', root: 79 },
  'size-medium': { instrument: 'marimba', motif: 'repeat', root: 69 },
  'size-thick': { instrument: 'marimba', motif: 'repeat', root: 55 },
  // History: wood block
  undo: { instrument: 'woodblock', motif: 'down', root: 72 },
  redo: { instrument: 'woodblock', motif: 'up', root: 72 },
  // Files: harp
  save: { instrument: 'harp', motif: 'arpeggio', root: 60 },
  open: { instrument: 'harp', motif: 'up', root: 55 },
  gallery: { instrument: 'harp', motif: 'up', root: 62 },
  export: { instrument: 'harp', motif: 'up', root: 67 },
  download: { instrument: 'harp', motif: 'arpeggio', root: 67 },
  // AI & magic: glockenspiel
  ask: { instrument: 'glockenspiel', motif: 'up', root: 72 },
  answer: { instrument: 'glockenspiel', motif: 'arpeggio', root: 72 },
  guess: { instrument: 'glockenspiel', motif: 'repeat', root: 76 },
  beautify: { instrument: 'glockenspiel', motif: 'arpeggio', root: 79 },
  lesson: { instrument: 'glockenspiel', motif: 'up', root: 67 },
  // Shape actions: kalimba
  play: { instrument: 'kalimba', motif: 'single', root: 67 },
  rename: { instrument: 'kalimba', motif: 'repeat', root: 64 },
  recolor: { instrument: 'kalimba', motif: 'repeat', root: 69 },
  move: { instrument: 'kalimba', motif: 'up', root: 62 },
  delete: { instrument: 'kalimba', motif: 'down', root: 62 },
  fill: { instrument: 'kalimba', motif: 'arpeggio', root: 60 },
  copy: { instrument: 'kalimba', motif: 'single', root: 74 },
  cut: { instrument: 'kalimba', motif: 'down', root: 69 },
  paste: { instrument: 'kalimba', motif: 'up', root: 67 },
  duplicate: { instrument: 'kalimba', motif: 'up', root: 72 },
  front: { instrument: 'kalimba', motif: 'up', root: 76 },
  back: { instrument: 'kalimba', motif: 'down', root: 76 },
  // App: steel drum
  'dialog-open': { instrument: 'steeldrum', motif: 'up', root: 62 },
  'dialog-close': { instrument: 'steeldrum', motif: 'down', root: 62 },
  // Feedback
  success: { instrument: 'marimba', motif: 'arpeggio', root: 67 },
  step: { instrument: 'glockenspiel', motif: 'single', root: 84 },
  blocked: { instrument: 'tom', motif: 'single', root: 45 },
} as const satisfies Record<string, Earcon>;

export type EarconId = keyof typeof EARCONS;

export interface ScheduledNote {
  midi: number;
  /** Seconds after the earcon starts. */
  at: number;
}

/** Turn an earcon into the notes to play. Pure, so the grammar is testable. */
export function earconNotes(e: Earcon): ScheduledNote[] {
  const gap = MOTIF_GAP[e.motif];
  return MOTIF_STEPS[e.motif].map((step, i) => ({ midi: scaleStep(e.root, step), at: i * gap }));
}

export function isEarconId(id: string): id is EarconId {
  return id in EARCONS;
}

/** One-line description of the grammar, used in Help. */
export const EARCON_FAMILIES: { instrument: string; meaning: string }[] = [
  { instrument: 'Marimba', meaning: 'drawing tools: each tool is one note, rising from pen to select' },
  { instrument: 'Wood block', meaning: 'undo and redo' },
  { instrument: 'Harp', meaning: 'save, open and export' },
  { instrument: 'Glockenspiel', meaning: 'AI and magic' },
  { instrument: 'Kalimba', meaning: 'shape actions: fill, copy, paste, move, delete' },
  { instrument: 'Steel drum', meaning: 'help, settings and closing' },
  { instrument: 'Tom drum', meaning: 'nothing to do' },
];
