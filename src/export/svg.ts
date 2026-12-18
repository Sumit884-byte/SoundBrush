import { styledMarkup, type ArtStyle } from '../core/artStyles.ts';
import { toBraille } from '../core/braille.ts';
import { COLORS, colorInfo, type Texture } from '../core/colors.ts';
import { typeName } from '../core/describe.ts';
import { areaName, bboxCentre } from '../core/geometry.ts';
import { escapeXml, isClosed, shapePath } from '../core/render.ts';
import { CANVAS_SIZE, type BBox, type Shape, type TactilePageSize } from '../core/types.ts';

/** Colour SVG of the drawing in an art style (basis for PNG export and AI vision input). */
export function colourSvg(shapes: readonly Shape[], title = 'SoundBrush drawing', desc = '', style: ArtStyle = 'plain'): string {
  const m = styledMarkup(shapes, style);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS_SIZE} ${CANVAS_SIZE}" width="${CANVAS_SIZE}" height="${CANVAS_SIZE}" role="img" aria-labelledby="t d"><title id="t">${escapeXml(title)}</title><desc id="d">${escapeXml(desc)}</desc><defs>${m.defs}</defs>${m.background}${m.body}</svg>`;
}

// ---------------------------------------------------------------------------
// Tactile export
// ---------------------------------------------------------------------------

/** Fill patterns that stay distinct under the fingers on swell paper or an embosser. */
function patternDef(texture: Texture): string {
  const id = `tex-${texture}`;
  switch (texture) {
    case 'solid':
      return `<pattern id="${id}" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="#000"/></pattern>`;
    case 'dots':
      return `<pattern id="${id}" width="36" height="36" patternUnits="userSpaceOnUse"><circle cx="18" cy="18" r="7" fill="#000"/></pattern>`;
    case 'stripes':
      return `<pattern id="${id}" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="12" fill="#000"/></pattern>`;
    case 'hatch':
      return `<pattern id="${id}" width="40" height="40" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="10" height="40" fill="#000"/></pattern>`;
    case 'grid':
      return `<pattern id="${id}" width="44" height="44" patternUnits="userSpaceOnUse"><path d="M0 0H44M0 0V44" stroke="#000" stroke-width="8"/></pattern>`;
    case 'waves':
      return `<pattern id="${id}" width="60" height="40" patternUnits="userSpaceOnUse"><path d="M0 20 Q15 0 30 20 T60 20" fill="none" stroke="#000" stroke-width="7"/></pattern>`;
  }
}

/** Dash patterns for open strokes, which cannot carry a fill texture. */
const DASHES: Record<Texture, string> = {
  solid: '',
  dots: '2 22',
  stripes: '40 20',
  hatch: '24 12 4 12',
  grid: '12 12',
  waves: '60 14 6 14',
};

const TACTILE_LINE = 9; // ~1.7 mm at A4 scale: easily raised on swell paper
const BRAILLE_SIZE = 44; // ≈ standard braille cell at the A4 scale used below

function boxesOverlap(a: BBox, b: BBox): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}

/** Pick a collision-free anchor box around a shape for its Braille number key. */
function placeBrailleAnchor(s: Shape, key: string, placed: BBox[], allShapes: readonly Shape[]): { x: number; y: number } {
  const labelW = Math.max(70, (key.length + 1) * 34);
  const candidates: { x: number; y: number }[] = [
    { x: s.bbox.maxX + 16, y: s.bbox.minY + BRAILLE_SIZE },
    { x: s.bbox.minX - labelW - 10, y: s.bbox.minY + BRAILLE_SIZE },
    { x: s.bbox.minX, y: s.bbox.minY - 14 },
    { x: s.bbox.minX, y: s.bbox.maxY + BRAILLE_SIZE + 10 },
    { x: s.bbox.maxX + 16, y: s.bbox.maxY },
    { x: s.bbox.minX - labelW - 10, y: s.bbox.maxY },
  ];

  let best = {
    x: Math.min(CANVAS_SIZE - labelW, Math.max(12, candidates[0].x)),
    y: Math.min(CANVAS_SIZE - 12, Math.max(BRAILLE_SIZE, candidates[0].y)),
  };
  let bestScore = Infinity;

  for (const c of candidates) {
    const x = Math.min(CANVAS_SIZE - labelW, Math.max(12, c.x));
    const y = Math.min(CANVAS_SIZE - 12, Math.max(BRAILLE_SIZE, c.y));
    const box: BBox = { minX: x - 6, minY: y - BRAILLE_SIZE, maxX: x + labelW, maxY: y + 8 };
    let score = 0;
    for (const p of placed) if (boxesOverlap(box, p)) score += 100;
    for (const other of allShapes) {
      if (other.id !== s.id && boxesOverlap(box, other.bbox)) score += 15;
    }
    if (score < bestScore) {
      bestScore = score;
      best = { x, y };
      if (score === 0) break;
    }
  }
  placed.push({ minX: best.x - 6, minY: best.y - BRAILLE_SIZE, maxX: best.x + labelW, maxY: best.y + 8 });
  return best;
}

/**
 * Tactile graphic for braille embossers and swell (microcapsule) paper:
 * thick black outlines, colours turned into textures (fills for closed shapes,
 * dash patterns for open strokes), collision-aware Grade 1 braille keys next
 * to shapes, and a legend in both braille and print beneath.
 */
export function tactileSvg(shapes: readonly Shape[], title = 'SoundBrush drawing', opts: { pageSize?: TactilePageSize } = {}): string {
  const textureColor = (s: Shape) => colorInfo(s.fill && isClosed(s) ? s.fill : s.color);
  const usedTextures = new Set(shapes.map((s) => textureColor(s).texture));
  const defs = [...usedTextures].map(patternDef).join('');

  const shapeEls: string[] = [];
  const labelEls: string[] = [];
  const legendRows: { braille: string; text: string }[] = [];
  const placedLabels: BBox[] = [];

  shapes.forEach((s, i) => {
    const c = textureColor(s);
    const line = colorInfo(s.color);
    const d = shapePath(s);
    if (isClosed(s)) {
      shapeEls.push(`<path d="${d}" fill="url(#tex-${c.texture})" fill-opacity="${c.texture === 'solid' ? 0.35 : 1}" stroke="#000" stroke-width="${TACTILE_LINE}" stroke-linejoin="round"/>`);
    } else {
      const dash = DASHES[c.texture];
      shapeEls.push(
        `<path d="${d}" fill="none" stroke="#000" stroke-width="${TACTILE_LINE + 3}" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`,
      );
    }

    const key = String(i + 1);
    const { x, y } = placeBrailleAnchor(s, key, placedLabels, shapes);
    labelEls.push(`<text x="${x.toFixed(0)}" y="${y.toFixed(0)}" font-size="${BRAILLE_SIZE}" class="br">${toBraille(key)}</text>`);

    const name = s.label || `${line.name} ${typeName(s)}`;
    const filled = s.fill && isClosed(s) ? `, filled ${c.name}` : '';
    legendRows.push({
      braille: `${toBraille(key)} ${toBraille(name)}`,
      text: `${key}. ${name}: ${line.name} ${typeName(s)}${filled}, ${areaName(bboxCentre(s.bbox))}, ${isClosed(s) ? `${c.texture} texture` : `${c.texture} line`}`,
    });
  });

  const legendTop = CANVAS_SIZE + 60;
  const rowH = 110;
  const legendEls = legendRows
    .map(
      (r, i) =>
        `<text x="20" y="${legendTop + 110 + i * rowH}" font-size="${BRAILLE_SIZE}" class="br">${escapeXml(r.braille)}</text>` +
        `<text x="20" y="${legendTop + 150 + i * rowH}" font-size="28" class="pr">${escapeXml(r.text)}</text>`,
    )
    .join('');

  const textureKey = (Object.values(COLORS) as (typeof COLORS)[keyof typeof COLORS][])
    .filter((c) => usedTextures.has(c.texture))
    .map((c) => `${c.name} = ${c.texture}`)
    .join(' · ');

  const height = legendTop + 140 + legendRows.length * rowH + 60;
  const pageMm = opts.pageSize === 'letter' ? 195 : 190; // A4 (210mm) vs US Letter (215.9mm) minus margins
  const mmPerUnit = pageMm / CANVAS_SIZE;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS_SIZE} ${height}" width="${pageMm}mm" height="${(height * mmPerUnit).toFixed(1)}mm" role="img" aria-label="${escapeXml(`Tactile version of ${title}`)}">`,
    `<title>${escapeXml(`Tactile graphic: ${title}`)}</title>`,
    `<style>.br{font-family:"Segoe UI Symbol","Apple Braille","DejaVu Sans",sans-serif;fill:#000}.pr{font-family:"Atkinson Hyperlegible",Arial,sans-serif;fill:#000}</style>`,
    `<defs>${defs}</defs>`,
    `<rect width="100%" height="100%" fill="#fff"/>`,
    `<rect x="4" y="4" width="${CANVAS_SIZE - 8}" height="${CANVAS_SIZE - 8}" fill="none" stroke="#000" stroke-width="4"/>`,
    shapeEls.join(''),
    labelEls.join(''),
    `<text x="20" y="${legendTop}" font-size="34" class="pr" font-weight="700">${escapeXml(title)} — legend</text>`,
    `<text x="20" y="${legendTop + 40}" font-size="24" class="pr">${escapeXml(textureKey)}</text>`,
    legendEls,
    `</svg>`,
  ].join('');
}

/** Generate a standalone Braille & plain-text companion legend for tactile embossers or Braille displays. */
export function tactileLegendText(shapes: readonly Shape[], title = 'SoundBrush drawing'): string {
  const lines = [
    `${title} — Tactile Legend`,
    toBraille(title),
    '',
  ];
  shapes.forEach((s, i) => {
    const key = String(i + 1);
    const c = colorInfo(s.fill && isClosed(s) ? s.fill : s.color);
    const line = colorInfo(s.color);
    const name = s.label || `${line.name} ${typeName(s)}`;
    const filled = s.fill && isClosed(s) ? `, filled ${c.name}` : '';
    const desc = `${key}. ${name}: ${line.name} ${typeName(s)}${filled}, ${areaName(bboxCentre(s.bbox))}, ${isClosed(s) ? `${c.texture} texture` : `${c.texture} line`}`;
    lines.push(desc);
    lines.push(toBraille(`${key} ${name}`));
  });
  return lines.join('\n') + '\n';
}
