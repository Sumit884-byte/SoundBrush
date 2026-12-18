import { colorInfo } from './colors.ts';
import { typeName } from './describe.ts';
import { escapeXml, isClosed, shapePath, widthFor } from './render.ts';
import type { ColorId, Shape } from './types.ts';

export type ArtStyle = 'plain' | 'watercolour' | 'neon' | 'crayon' | 'storybook';

export const ART_STYLES: { id: ArtStyle; name: string; description: string }[] = [
  { id: 'plain', name: 'Plain', description: 'Clean lines on white, best for working.' },
  { id: 'watercolour', name: 'Watercolour', description: 'Soft colour washes with bleeding edges on cream paper.' },
  { id: 'neon', name: 'Neon', description: 'Glowing bright lines on a dark night background.' },
  { id: 'crayon', name: 'Crayon', description: 'Waxy, textured strokes on rough paper, like a child’s crayon drawing.' },
  { id: 'storybook', name: 'Storybook', description: 'Bold outlines, flat bright colours and a soft shadow, with sky and ground added from your labels.' },
];

/** Brighter tints for fills and glows (on-canvas decoration only; meaning never depends on them). */
const BRIGHT: Record<ColorId, string> = {
  black: '#3a3a3a',
  red: '#ff4d4d',
  blue: '#4d8dff',
  green: '#3fd16b',
  yellow: '#ffd84d',
  purple: '#b26bff',
};
const NEON: Record<ColorId, string> = {
  black: '#e8e8ff',
  red: '#ff3b6b',
  blue: '#3bd6ff',
  green: '#5dff8a',
  yellow: '#fff04d',
  purple: '#d16bff',
};

/** Paint-bucket fills in plain style: lighter than the line colour so the outline stays visible. */
export const PLAIN_FILL: Record<ColorId, string> = {
  black: '#4a4a4a',
  red: '#f08a8a',
  blue: '#8fb3f0',
  green: '#86cf98',
  yellow: '#ffe066',
  purple: '#c39ae6',
};

const SKY_WORDS = /\b(sun|moon|star|cloud|sky|bird|plane|kite|rainbow)\b/i;
const GROUND_WORDS = /\b(ground|grass|tree|house|flower|car|dog|cat|road|hill|snowman|person)\b/i;
const WATER_WORDS = /\b(sea|water|wave|boat|fish|lake|river|ocean)\b/i;

/** Pick a background scene from the artist's own labels (storybook style). */
export function sceneBackground(shapes: readonly Shape[]): { sky: boolean; ground: boolean; water: boolean } {
  const labels = shapes.map((s) => s.label).join(' ');
  return { sky: SKY_WORDS.test(labels), ground: GROUND_WORDS.test(labels), water: WATER_WORDS.test(labels) };
}

function titleOf(s: Shape): string {
  return `<title>${escapeXml(s.label || `${colorInfo(s.color).name} ${typeName(s)}`)}</title>`;
}

/**
 * Inner SVG markup (defs, background and shapes) for a 1000×1000 viewBox.
 * Used both on the canvas and for PNG export, so what you share is what you see.
 */
export function styledMarkup(shapes: readonly Shape[], style: ArtStyle): { defs: string; background: string; body: string } {
  switch (style) {
    case 'watercolour':
      return {
        defs:
          '<filter id="wc-bleed" filterUnits="userSpaceOnUse" x="-50" y="-50" width="1100" height="1100"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="3" seed="4"/><feDisplacementMap in="SourceGraphic" scale="18"/><feGaussianBlur stdDeviation="3"/></filter>' +
          '<filter id="wc-line" filterUnits="userSpaceOnUse" x="-50" y="-50" width="1100" height="1100"><feTurbulence type="fractalNoise" baseFrequency="0.08" numOctaves="2" seed="9"/><feDisplacementMap in="SourceGraphic" scale="5"/></filter>' +
          '<filter id="paper" filterUnits="userSpaceOnUse" x="-50" y="-50" width="1100" height="1100"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="2"/><feColorMatrix values="0 0 0 0 0.45  0 0 0 0 0.38  0 0 0 0 0.25  0 0 0 0.07 0"/></filter>',
        background: '<rect width="1000" height="1000" fill="#fbf6ea"/><rect width="1000" height="1000" filter="url(#paper)"/>',
        body: shapes
          .map((s) => {
            const d = shapePath(s);
            const c = BRIGHT[s.color];
            const f = BRIGHT[s.fill ?? s.color];
            const wash = isClosed(s)
              ? `<path d="${d}" fill="${f}" fill-opacity="${s.fill ? 0.75 : 0.45}" stroke="${c}" stroke-opacity="0.35" stroke-width="${widthFor(s, 22)}" filter="url(#wc-bleed)" style="mix-blend-mode:multiply"/>`
              : `<path d="${d}" fill="none" stroke="${c}" stroke-opacity="0.4" stroke-width="${widthFor(s, 30)}" stroke-linecap="round" filter="url(#wc-bleed)" style="mix-blend-mode:multiply"/>`;
            return `${wash}<path d="${d}" fill="none" stroke="${colorInfo(s.color).hex}" stroke-opacity="0.85" stroke-width="${widthFor(s, 5)}" stroke-linecap="round" stroke-linejoin="round" filter="url(#wc-line)">${titleOf(s)}</path>`;
          })
          .join(''),
      };
    case 'neon':
      return {
        defs: '<filter id="glow" filterUnits="userSpaceOnUse" x="-50" y="-50" width="1100" height="1100"><feGaussianBlur stdDeviation="9" result="b1"/><feGaussianBlur in="SourceGraphic" stdDeviation="3" result="b2"/><feMerge><feMergeNode in="b1"/><feMergeNode in="b1"/><feMergeNode in="b2"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
          '<radialGradient id="night" cx="50%" cy="40%" r="75%"><stop offset="0" stop-color="#1b1640"/><stop offset="1" stop-color="#05040f"/></radialGradient>',
        background: '<rect width="1000" height="1000" fill="url(#night)"/>',
        body: shapes
          .map((s) => {
            const d = shapePath(s);
            const c = NEON[s.color];
            const fill = isClosed(s) ? `<path d="${d}" fill="${NEON[s.fill ?? s.color]}" fill-opacity="${s.fill ? 0.35 : 0.08}"/>` : '';
            return `${fill}<path d="${d}" fill="none" stroke="${c}" stroke-width="${widthFor(s, 9)}" stroke-linecap="round" stroke-linejoin="round" filter="url(#glow)">${titleOf(s)}</path><path d="${d}" fill="none" stroke="#ffffff" stroke-opacity="0.75" stroke-width="${widthFor(s, 2.5)}" stroke-linecap="round" stroke-linejoin="round"/>`;
          })
          .join(''),
      };
    case 'crayon':
      return {
        defs:
          '<filter id="wax" filterUnits="userSpaceOnUse" x="-50" y="-50" width="1100" height="1100"><feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="5" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="7" result="d"/><feComposite in="d" in2="n" operator="in"/></filter>' +
          '<filter id="rough-paper" filterUnits="userSpaceOnUse" x="-50" y="-50" width="1100" height="1100"><feTurbulence type="fractalNoise" baseFrequency="0.5" numOctaves="3" seed="7"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.09 0"/></filter>' +
          (Object.keys(BRIGHT) as ColorId[])
            .map((c) => `<pattern id="scribble-${c}" width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)"><rect width="22" height="9" fill="${BRIGHT[c]}"/></pattern>`)
            .join(''),
        background: '<rect width="1000" height="1000" fill="#fffdf6"/><rect width="1000" height="1000" filter="url(#rough-paper)"/>',
        body: shapes
          .map((s) => {
            const d = shapePath(s);
            const fill = isClosed(s) ? `<path d="${d}" fill="url(#scribble-${s.fill ?? s.color})" fill-opacity="${s.fill ? 0.95 : 0.7}" filter="url(#wax)"/>` : '';
            return `${fill}<path d="${d}" fill="none" stroke="${colorInfo(s.color).hex}" stroke-width="${widthFor(s, 13)}" stroke-linecap="round" stroke-linejoin="round" filter="url(#wax)">${titleOf(s)}</path>`;
          })
          .join(''),
      };
    case 'storybook': {
      const bg = sceneBackground(shapes);
      const sky = bg.sky || bg.ground || bg.water;
      return {
        defs:
          '<linearGradient id="sb-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd3ff"/><stop offset="1" stop-color="#e9f7ff"/></linearGradient>' +
          '<linearGradient id="sb-ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7ed35a"/><stop offset="1" stop-color="#3f9a35"/></linearGradient>' +
          '<linearGradient id="sb-water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4fa8e8"/><stop offset="1" stop-color="#1d5fa8"/></linearGradient>' +
          '<filter id="sb-shadow" filterUnits="userSpaceOnUse" x="-50" y="-50" width="1100" height="1100"><feDropShadow dx="6" dy="8" stdDeviation="5" flood-color="#000" flood-opacity="0.25"/></filter>',
        background:
          `<rect width="1000" height="1000" fill="${sky ? 'url(#sb-sky)' : '#fff8e7'}"/>` +
          (bg.water ? '<rect y="780" width="1000" height="220" fill="url(#sb-water)"/>' : '') +
          (bg.ground && !bg.water ? '<path d="M0 820 Q250 780 500 815 T1000 800 V1000 H0Z" fill="url(#sb-ground)"/>' : ''),
        body: shapes
          .map((s) => {
            const d = shapePath(s);
            const fill = isClosed(s) ? BRIGHT[s.fill ?? s.color] : 'none';
            return `<g filter="url(#sb-shadow)"><path d="${d}" fill="${fill}" stroke="#1a1a1a" stroke-width="${widthFor(s, 14)}" stroke-linecap="round" stroke-linejoin="round">${titleOf(s)}</path>${isClosed(s) ? '' : `<path d="${d}" fill="none" stroke="${BRIGHT[s.color]}" stroke-width="${widthFor(s, 6)}" stroke-linecap="round" stroke-linejoin="round"/>`}</g>`;
          })
          .join(''),
      };
    }
    default:
      return {
        defs: '',
        background: '<rect width="1000" height="1000" fill="#ffffff"/>',
        body: shapes
          .map((s) => {
            const d = shapePath(s);
            const strokeHex = s.customHex ?? colorInfo(s.color).hex;
            const outline = !s.customHex && s.color === 'yellow' ? `<path d="${d}" fill="none" stroke="#5c4a00" stroke-width="${widthFor(s, 16)}" stroke-linecap="round" stroke-linejoin="round"/>` : '';
            const fill = s.fill && isClosed(s) ? `<path d="${d}" fill="${PLAIN_FILL[s.fill]}" stroke="none"/>` : '';
            return `${fill}${outline}<path d="${d}" fill="none" stroke="${strokeHex}" stroke-width="${widthFor(s, 10)}" stroke-linecap="round" stroke-linejoin="round">${titleOf(s)}</path>`;
          })
          .join(''),
      };
  }
}

/** Heuristic style choice when no AI is available. */
export function suggestStyle(shapes: readonly Shape[]): ArtStyle {
  const bg = sceneBackground(shapes);
  if (bg.sky || bg.ground || bg.water) return 'storybook';
  if (shapes.length > 0 && shapes.every((s) => s.color === 'black')) return 'crayon';
  return 'watercolour';
}
