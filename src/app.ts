import { configureAiClient } from './ai/client.ts';
import { AudioEngine } from './audio/engine.ts';
import { COLORS, colorInfo, nearestColorId } from './core/colors.ts';
import { describeShape, describeShapeCompact, describeSpatialRelations, joinList, shortName, summarizeScene, typeName } from './core/describe.ts';
import {
  allGridCells,
  areaName,
  bboxCentre,
  distance,
  gridCellCentre,
  hitTest,
  isClosed,
  shapeContaining,
  simplifyRDP,
  type GridCol,
  type GridRow,
} from './core/geometry.ts';
import { recognize } from './core/recognizer.ts';
import { makeShape, Scene } from './core/scene.ts';
import { polylinePath, shapePath, widthFor } from './core/render.ts';
import { dragShapePoints, SIZE_EARCON, toolInfo, TOOLS, type ToolId } from './core/tools.ts';
import { BRUSH_SIZES, BRUSH_WIDTH, COLOR_IDS, type BrushSize, type ColorId, type Point, type Shape } from './core/types.ts';
import { ART_STYLES, type ArtStyle } from './core/artStyles.ts';
import { Haptics } from './feedback/haptics.ts';
import { KokoroVoice } from './feedback/kokoro.ts';
import type { EarconId } from './audio/earcons.ts';
import { Speaker, type SpeakOptions } from './feedback/speech.ts';
import { SettingsStore, type Settings } from './settings.ts';
import { Gallery } from './storage/gallery.ts';
import { ProgressStore } from './storage/progress.ts';
import { CanvasView, type Mode, type Preview } from './ui/canvasView.ts';
import { choose, promptText } from './ui/dialogs.ts';
import { byId, h, isTypingTarget } from './ui/dom.ts';
import { ShapeList, type ShapeAction } from './ui/shapeList.ts';

const AREA_SPEAK_INTERVAL_MS = 3000;

/** What a running drawing lesson plugs into the app. */
export interface LessonHooks {
  /** The current step's guide shape (drawn as a ghost and used for sound feedback). */
  guide(): Shape | null;
  onMove(p: Point): void;
  onStroke(raw: Point[]): void;
}
const SIMPLIFY_EPSILON = 1.5;
/** Shapes smaller than this (canvas units) from a line/rectangle/circle drag are treated as a slip. */
const MIN_DRAG = 15;
/** Each paste lands this far down and right of the last, so copies don't hide each other. */
const PASTE_OFFSET = 30;

/**
 * The application controller. Owns the state (scene, mode, colour, selection)
 * and turns user intent into scene changes plus audio, haptic, speech and
 * visual feedback. Views talk to it through small host interfaces.
 */
export class App {
  readonly scene = new Scene();
  readonly settings = new SettingsStore();
  readonly audio = new AudioEngine();
  readonly haptics = new Haptics();
  readonly gallery = new Gallery();
  readonly progress = new ProgressStore();
  readonly speaker: Speaker;
  readonly voice: KokoroVoice;
  /** Set while a drawing lesson runs: it takes over stroke handling and shows a guide. */
  lesson: LessonHooks | null = null;

  private mode: Mode = 'draw';
  private color: ColorId = 'black';
  private customHex = '';
  private tool: ToolId = 'pen';
  private size: BrushSize = 'medium';
  /** Shapes the eraser has touched during the current rub (removed together on lift). */
  private erasing = new Set<string>();
  /** Shape being dragged by the select tool. */
  private dragId: string | null = null;
  private clipboard: Shape | null = null;
  private pastes = 0;
  private selected: string | null = null;
  private lastAddedId: string | null = null;
  private lastAreaSpokenAt = 0;
  private lastArea = '';
  private currentDrawingId: string | undefined;
  private currentTitle = '';
  private autosaveTimer = 0;
  private stopScan: (() => void) | null = null;

  private canvas!: CanvasView;
  private list!: ShapeList;

  constructor() {
    this.voice = new KokoroVoice(this.audio);
    this.speaker = new Speaker(byId('live'), byId('status'), this.voice);
    configureAiClient(() => ({
      provider: this.settings.current.aiProvider,
      model: this.settings.current.aiModel,
    }));
  }

  // -------------------------------------------------------------------------
  // Setup
  // -------------------------------------------------------------------------

  mount(): void {
    const canvasEl = byId('canvas');
    canvasEl.dataset.color = this.color;
    this.canvas = new CanvasView(canvasEl, byId('canvas-svg') as unknown as SVGSVGElement, {
      mode: () => this.mode,
      shapes: () => this.scene.all,
      selectedId: () => this.selected,
      guide: () => this.lesson?.guide() ?? null,
      artStyle: () => this.artStyle,
      strokeStart: (p) => this.strokeStart(p),
      strokeMove: (p) => this.strokeMove(p),
      strokeEnd: (pts) => this.strokeEnd(pts),
      strokeCancel: () => this.audio.stopTone(true),
      cursorMove: (p) => this.cursorMove(p),
      exploreEnter: (s, p, info) => this.exploreEnter(s, p, info),
      edge: (p) => this.edge(p),
      toggleMode: () => this.toggleMode(),
      reportPosition: (p, s) => this.reportPosition(p, s),
      keyboardShortcut: (e) => this.shortcut(e),
      preview: (pts) => this.preview(pts),
      tapTool: () => this.activeTool === 'fill',
    });

    this.list = new ShapeList(
      byId<HTMLUListElement>('shape-list'),
      byId('list-empty'),
      byId('shape-count'),
      byId('shape-actions'),
      {
        shapes: () => this.scene.all,
        selectedId: () => this.selected,
        select: (id, opts) => this.select(id, opts),
        act: (a, id) => void this.shapeAction(a, id),
        keyboardShortcut: (e) => this.shortcut(e),
      },
    );

    this.buildSwatches();
    this.buildTools();
    this.bindToolbar();
    // Letter shortcuts also work from the toolbar and palette (still scoped, per WCAG 2.1.4).
    for (const zone of [document.querySelector<HTMLElement>('.toolbar')!, byId('swatches'), byId('tools'), byId('sizes')]) {
      zone.addEventListener('keydown', (e) => {
        if (e.key.length === 1 && e.key !== ' ' && this.shortcut(e)) e.preventDefault();
      });
    }
    this.applySettings(this.settings.current);
    this.settings.subscribe((s) => this.applySettings(s));

    this.scene.subscribe((shapes) => {
      if (this.selected && !shapes.some((s) => s.id === this.selected)) this.selected = null;
      this.canvas.render();
      this.list.render();
      this.updateToolbar();
      this.scheduleAutosave();
      this.prefetchSpeech();
    });

    // Global shortcuts that are safe everywhere (modifier-based, WCAG 2.1.4).
    document.addEventListener('keydown', (e) => {
      if (isTypingTarget(e) || document.querySelector('dialog[open]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) this.redo();
        else this.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        this.redo();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        // Copy, cut, paste, duplicate: only claimed when there is a shape to act on,
        // so ordinary text copying elsewhere on the page still works.
        const key = e.key.toLowerCase();
        if ((key === 'c' || key === 'x' || key === 'd') && this.selected) {
          e.preventDefault();
          if (key === 'd') this.duplicate(this.selected);
          else this.copySelected(key === 'x');
        } else if (key === 'v' && this.clipboard) {
          e.preventDefault();
          this.paste();
        }
      }
    });

    // Unlock audio on the first interaction anywhere.
    const unlock = () => this.audio.resume();
    document.addEventListener('pointerdown', unlock, { capture: true });
    document.addEventListener('keydown', unlock, { capture: true });

    const restored = this.gallery.loadCurrent();
    if (restored?.length) this.scene.load(restored);
    else {
      this.canvas.render();
      this.list.render();
      this.updateToolbar();
    }
  }

  private applySettings(s: Readonly<Settings>): void {
    const audioEnabled = s.profile === 'audio';
    document.documentElement.dataset.profile = s.profile;
    this.audio.configure({
      volume: s.volume,
      calm: s.calm,
      earcons: s.earcons,
      enabled: audioEnabled,
      speakerMode: s.audioOutput,
    });
    this.speaker.configure({
      rate: s.speechRate,
      output: s.profile === 'silent' ? 'off' : s.speechOutput,
      calm: s.calm,
      engine: s.voiceEngine,
      kokoroVoice: s.kokoroVoice,
      compactBraille: s.profile === 'braille',
    });
    this.customHex = s.profile === 'silent' ? s.customColor : '';
    const customWrap = document.getElementById('custom-color-wrap');
    if (customWrap) customWrap.hidden = s.profile !== 'silent';
    const zoomWrap = document.getElementById('zoom-controls');
    if (zoomWrap) zoomWrap.hidden = s.profile !== 'silent';

    const style = (ART_STYLES.find((a) => a.id === s.artStyle)?.id ?? 'plain') as ArtStyle;
    if (style !== this.artStyle) {
      this.artStyle = style;
      this.canvas?.render();
    }
    this.haptics.enabled = s.vibration;
    document.documentElement.classList.toggle('large-ui', s.largeUI);
    document.documentElement.classList.toggle('calm', s.calm);
    byId('list-panel').classList.toggle('visually-hidden', !s.showList);
    this.updateToolbar();
  }

  // -------------------------------------------------------------------------
  // Feedback helpers
  // -------------------------------------------------------------------------

  say(text: string, opts?: SpeakOptions): Promise<void> {
    return this.speaker.say(text, opts);
  }

  /** Instrument confirmation for an action (see audio/earcons.ts). */
  earcon(id: EarconId): void {
    this.audio.earcon(id);
  }

  artStyle: ArtStyle = 'plain';

  /** Ask the voice to pre-generate what is likely to be said next, so it plays instantly. */
  private prefetchSpeech(): void {
    const shapes = this.scene.all;
    this.speaker.prefetch([
      ...shapes.slice(-40).map((s) => describeShape(s)),
      'Draw mode.',
      `Explore mode. ${shapes.length === 0 ? 'Nothing drawn yet.' : `${shapes.length} ${shapes.length === 1 ? 'shape' : 'shapes'} to find.`}`,
    ]);
  }

  /** Phrases worth generating once at startup: the fixed vocabulary of the app. */
  prefetchVocabulary(extra: string[] = []): void {
    this.speaker.prefetch([
      ...extra,
      ...allGridCells().map((c) => c.name),
      ...COLOR_IDS.map((c) => colorInfo(c).name),
      ...TOOLS.map((t) => `${t.name}. ${t.hint}`),
      ...BRUSH_SIZES.map((s) => `${s} brush.`),
      'Undone.',
      'Redone.',
      'Snap off.',
      'Draw mode.',
    ]);
  }

  // -------------------------------------------------------------------------
  // Toolbar & palette
  // -------------------------------------------------------------------------

  private buildSwatches(): void {
    const box = byId('swatches');
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', 'Colour');
    const buttons = COLOR_IDS.map((id) => {
      const c = COLORS[id];
      const b = h(
        'button',
        { type: 'button', class: 'btn swatch', role: 'radio', 'data-color': id, 'aria-keyshortcuts': c.key },
        h('span', { class: 'swatch-dot', style: `background:${c.hex}`, 'aria-hidden': 'true' }),
        h('span', {}, c.name.charAt(0).toUpperCase() + c.name.slice(1)),
      );
      b.addEventListener('click', () => this.setColor(id));
      return b;
    });
    box.replaceChildren(...buttons);
    // Radio-group arrow-key behaviour.
    box.addEventListener('keydown', (e) => {
      const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      const i = COLOR_IDS.indexOf(this.color);
      const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
      const next = COLOR_IDS[(i + delta + COLOR_IDS.length) % COLOR_IDS.length];
      this.setColor(next);
      box.querySelector<HTMLElement>(`[data-color="${next}"]`)?.focus();
    });
    this.updateSwatches();
  }

  private updateSwatches(): void {
    for (const b of byId('swatches').querySelectorAll<HTMLElement>('.swatch')) {
      const on = b.dataset.color === this.color;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
  }

  setColor(id: ColorId, announce = true): void {
    this.color = id;
    this.customHex = '';
    if (this.settings.current.customColor) this.settings.set({ customColor: '' });
    byId('canvas').dataset.color = id;
    this.updateSwatches();
    this.audio.previewColor(id);
    if (announce) this.say(`${colorInfo(id).name}`, { importance: 'essential' });
  }

  setCustomHex(hex: string): void {
    this.color = nearestColorId(hex);
    this.customHex = hex;
    this.settings.set({ customColor: hex });
    byId('canvas').dataset.color = this.color;
    this.updateSwatches();
  }

  // -------------------------------------------------------------------------
  // Tools & brush size
  // -------------------------------------------------------------------------

  /** A lesson always draws with the pen, whatever tool is picked. */
  private get activeTool(): ToolId {
    return this.lesson ? 'pen' : this.tool;
  }

  get currentTool(): ToolId {
    return this.tool;
  }

  private buildTools(): void {
    radioGroup(
      byId('tools'),
      'Tool',
      TOOLS.map((t) => ({ value: t.id, key: t.key, content: [h('span', { class: 'tool-icon', 'aria-hidden': 'true' }, t.icon), h('span', {}, t.name)] })),
      (v) => this.setTool(v as ToolId),
    );
    radioGroup(
      byId('sizes'),
      'Brush size',
      BRUSH_SIZES.map((s) => ({
        value: s,
        key: s === 'thin' ? '[' : s === 'thick' ? ']' : '',
        content: [h('span', { class: 'size-dot', style: `height:${BRUSH_WIDTH[s] / 2 + 2}px`, 'aria-hidden': 'true' }), h('span', {}, s.charAt(0).toUpperCase() + s.slice(1))],
      })),
      (v) => this.setSize(v as BrushSize),
    );
    this.updateToolButtons();
  }

  private updateToolButtons(): void {
    checkRadio(byId('tools'), this.tool);
    checkRadio(byId('sizes'), this.size);
    byId('canvas').dataset.tool = this.tool;
  }

  setTool(id: ToolId, announce = true): void {
    this.tool = id;
    this.updateToolButtons();
    this.updateToolbar();
    if (!announce) return;
    const t = toolInfo(id);
    this.earcon(t.earcon);
    if (this.mode === 'explore') this.setMode('draw', false);
    const note = this.lesson && id !== 'pen' ? ' It works after the lesson; lessons use the pen.' : '';
    this.say(`${t.name}. ${t.hint}${note}`, { importance: 'essential' });
  }

  setSize(size: BrushSize, announce = true): void {
    this.size = size;
    this.updateToolButtons();
    if (!announce) return;
    this.earcon(SIZE_EARCON[size]);
    this.say(`${size} brush.`, { importance: 'essential' });
  }

  private stepSize(delta: number): void {
    const i = BRUSH_SIZES.indexOf(this.size) + delta;
    if (i < 0 || i >= BRUSH_SIZES.length) {
      this.earcon('blocked');
      this.say(delta < 0 ? 'Already the thinnest brush.' : 'Already the thickest brush.', { importance: 'essential' });
      return;
    }
    this.setSize(BRUSH_SIZES[i]);
  }

  private bindToolbar(): void {
    byId('btn-mode').addEventListener('click', () => this.toggleMode());
    byId('btn-snap').addEventListener('click', () => this.toggleSnap());
    byId('btn-undo').addEventListener('click', () => this.undo());
    byId('btn-redo').addEventListener('click', () => this.redo());
    byId('btn-name').addEventListener('click', () => void this.nameLast());
    byId('btn-new').addEventListener('click', () => void this.newDrawing());
    document.getElementById('btn-scan')?.addEventListener('click', () => this.scanAudio());
    const customInput = document.getElementById('custom-color') as HTMLInputElement | null;
    customInput?.addEventListener('input', () => this.setCustomHex(customInput.value));
    document.getElementById('btn-zoom-in')?.addEventListener('click', () => {
      const z = this.canvas.setZoom(this.canvas.zoom + 0.5, this.canvas.cursorPosition);
      this.say(`Zoom ${z}x`, { importance: 'info' });
    });
    document.getElementById('btn-zoom-out')?.addEventListener('click', () => {
      const z = this.canvas.setZoom(this.canvas.zoom - 0.5, this.canvas.cursorPosition);
      this.say(`Zoom ${z}x`, { importance: 'info' });
    });
    document.getElementById('btn-zoom-reset')?.addEventListener('click', () => {
      this.canvas.setZoom(1);
      this.say('Zoom reset', { importance: 'info' });
    });
  }

  private updateToolbar(): void {
    if (!this.canvas) return;
    const explore = this.mode === 'explore';
    const tool = toolInfo(this.tool);
    const modeBtn = byId('btn-mode');
    modeBtn.setAttribute('aria-pressed', String(explore));
    byId('mode-badge').textContent = explore ? 'Explore mode' : 'Draw mode';
    byId('canvas').setAttribute('aria-label', explore ? 'Drawing canvas, explore mode' : 'Drawing canvas, draw mode');
    byId('canvas-help-text').textContent = explore
      ? 'Explore mode. Slide over the canvas: each shape plays its tone and says its name. With VoiceOver or TalkBack, double-tap and hold, then drag. Tap with two fingers to go back to drawing. Keyboard: arrow keys move, Enter describes what is under the brush, E returns to draw mode.'
      : `Draw mode, ${tool.name} tool: ${tool.hint} With VoiceOver or TalkBack, double-tap and hold, then drag. Tap with two fingers to switch to explore mode. Keyboard: arrow keys move the brush, Space lowers and lifts it, E explores, W scans left to right, S snaps, N names, 1 to 6 pick a colour. Tools: P pen, L line, R rectangle, O circle, F fill, X eraser, V select. Square brackets change the brush size.`;
    byId('btn-snap').setAttribute('aria-pressed', String(this.settings.current.snap));
    (byId('btn-undo') as HTMLButtonElement).disabled = !this.scene.canUndo;
    (byId('btn-redo') as HTMLButtonElement).disabled = !this.scene.canRedo;
    (byId('btn-name') as HTMLButtonElement).disabled = this.scene.size === 0;
    const scanBtn = document.getElementById('btn-scan') as HTMLButtonElement | null;
    if (scanBtn) scanBtn.disabled = this.scene.size === 0;
  }

  // -------------------------------------------------------------------------
  // Modes
  // -------------------------------------------------------------------------

  setMode(mode: Mode, announce = true): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.audio.stopTone(true);
    this.canvas.setMode(mode);
    this.updateToolbar();
    if (announce) {
      const n = this.scene.size;
      this.say(
        mode === 'explore'
          ? `Explore mode. ${n === 0 ? 'Nothing drawn yet.' : `${n} ${n === 1 ? 'shape' : 'shapes'} to find.`}`
          : 'Draw mode.',
        { importance: 'essential' },
      );
    }
    this.haptics.pulse(mode === 'explore' ? [15, 60, 15] : 15);
    this.earcon(mode === 'explore' ? 'explore-on' : 'explore-off');
  }

  toggleMode(): void {
    this.setMode(this.mode === 'draw' ? 'explore' : 'draw');
  }

  get currentMode(): Mode {
    return this.mode;
  }

  toggleSnap(): void {
    const snap = !this.settings.current.snap;
    this.settings.set({ snap });
    this.earcon(snap ? 'snap-on' : 'snap-off');
    this.say(snap ? 'Snap on. Rough circles, lines and rectangles become clean shapes.' : 'Snap off.', { importance: 'essential' });
  }

  // -------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------

  private strokeStart(p: Point): void {
    this.lastAreaSpokenAt = performance.now();
    this.lastArea = areaName(p);
    switch (this.activeTool) {
      case 'fill':
        this.audio.pluck(p, this.color);
        return; // acts on lift
      case 'eraser':
        this.erasing.clear();
        this.lastErase = null;
        this.audio.startTone(p, this.color);
        this.audio.setGuideDistance(0.8); // a muted tone: you are rubbing, not drawing
        this.eraseAt(p);
        return;
      case 'select': {
        const s = hitTest(this.scene.all, p, 30) ?? shapeContaining(this.scene.all, p);
        this.dragId = s?.id ?? null;
        if (s) {
          this.select(s.id, { speak: true });
          this.audio.startTone(p, s.color);
        } else {
          if (this.selected) this.select(null);
          this.audio.pluck(p, this.color);
        }
        return;
      }
      default:
        this.audio.pluck(p, this.color);
        this.audio.startTone(p, this.color);
    }
  }

  private strokeMove(p: Point): void {
    const tool = this.activeTool;
    if (tool === 'fill') return;
    if (tool === 'select') {
      const s = this.dragId ? this.scene.get(this.dragId) : undefined;
      if (s) this.audio.moveTone(p, s.color);
      return;
    }
    this.audio.moveTone(p, this.color);
    if (tool === 'eraser') {
      this.eraseAt(p);
      return;
    }
    if (this.lesson) {
      this.lesson.onMove(p);
      return; // the lesson gives its own spoken hints
    }
    const now = performance.now();
    if (now - this.lastAreaSpokenAt > AREA_SPEAK_INTERVAL_MS) {
      const area = areaName(p);
      this.lastAreaSpokenAt = now;
      if (area !== this.lastArea) {
        this.lastArea = area;
        this.say(area, { importance: 'chatter' });
      }
    }
  }

  private cursorMove(p: Point): void {
    this.audio.shapeTone(p, this.color, 0.15);
  }

  private strokeEnd(raw: Point[]): void {
    this.audio.stopTone();
    const end = raw[raw.length - 1];
    const tool = this.activeTool;
    switch (tool) {
      case 'fill':
        this.fillAt(end);
        return;
      case 'eraser':
        this.finishErase();
        return;
      case 'select':
        this.finishDrag(raw);
        return;
      case 'line':
      case 'rect':
      case 'circle':
        this.audio.pluck(end, this.color, { up: true });
        this.finishDragShape(tool, raw);
        return;
    }
    this.audio.pluck(end, this.color, { up: true });

    if (this.lesson) {
      this.lesson.onStroke(raw);
      return;
    }
    let points = simplifyRDP(raw, SIMPLIFY_EPSILON);
    let type: Shape['type'] = 'stroke';
    let snapped = '';
    if (this.settings.current.snap) {
      const r = recognize(raw);
      if (r) {
        type = r.kind;
        points = r.points;
        snapped = r.kind === 'rect' ? 'rectangle' : r.kind === 'line' ? 'straight line' : 'circle';
      }
    }
    const shape = this.scene.add({
      type,
      points,
      color: this.color,
      size: this.size,
      ...(this.customHex && this.settings.current.profile === 'silent' ? { customHex: this.customHex } : {}),
    });
    this.lastAddedId = shape.id;

    const where = areaName(bboxCentre(shape.bbox));
    if (snapped) {
      this.audio.chime();
      this.haptics.success();
      this.say(`Snapped to ${snapped}, ${where}.`, { importance: 'essential' });
    } else {
      const hint = this.settings.current.askLabel ? '' : ' Press N or Name last shape to name it.';
      this.say(`${colorInfo(this.color).name} ${typeName(shape)} added, ${where}.${this.scene.size <= 2 ? hint : ''}`, { importance: 'info' });
    }
    if (this.settings.current.askLabel) void this.renameShape(shape.id);
  }

  /** Live preview of the gesture for the current tool. */
  private preview(points: Point[]): Preview | null {
    const hex = this.customHex && this.settings.current.profile === 'silent' ? this.customHex : colorInfo(this.color).hex;
    const width = BRUSH_WIDTH[this.size];
    const tool = this.activeTool;
    switch (tool) {
      case 'fill':
        return null;
      case 'eraser':
        return { d: polylinePath(points), stroke: '#6b6b6b', width: 8, dashed: true, hide: [...this.erasing] };
      case 'select': {
        const s = this.dragId ? this.scene.get(this.dragId) : undefined;
        if (!s || points.length < 2) return null;
        const dx = points[points.length - 1].x - points[0].x;
        const dy = points[points.length - 1].y - points[0].y;
        const moved = s.points.map((q) => ({ x: q.x + dx, y: q.y + dy }));
        return { d: shapePath({ type: s.type, points: moved }), stroke: s.customHex ?? colorInfo(s.color).hex, width: widthFor(s), hide: [s.id] };
      }
      case 'line':
      case 'rect':
      case 'circle':
        return { d: shapePath({ type: tool, points: dragShapePoints(tool, points) }), stroke: hex, width };
      default:
        return { d: polylinePath(points), stroke: hex, width };
    }
  }

  private finishDragShape(tool: 'line' | 'rect' | 'circle', raw: Point[]): void {
    if (distance(raw[0], raw[raw.length - 1]) < MIN_DRAG) {
      this.earcon('blocked');
      this.say(`Too small to draw. ${toolInfo(tool).hint}`, { importance: 'essential' });
      return;
    }
    const shape = this.scene.add({
      type: tool,
      points: dragShapePoints(tool, raw),
      color: this.color,
      size: this.size,
      ...(this.customHex && this.settings.current.profile === 'silent' ? { customHex: this.customHex } : {}),
    });
    this.lastAddedId = shape.id;
    this.say(`${colorInfo(this.color).name} ${typeName(shape)} added, ${areaName(bboxCentre(shape.bbox))}.`, { importance: 'info' });
    if (this.settings.current.askLabel) void this.renameShape(shape.id);
  }

  /** Eraser: mark the shape under p (it fades), and remove everything marked on lift as one undo step. */
  private lastErase: Point | null = null;
  private eraseAt(p: Point): void {
    const radius = 18 + BRUSH_WIDTH[this.size];
    // Check the whole path since the last sample, so a fast rub cannot skip a thin shape.
    const from = this.lastErase ?? p;
    this.lastErase = p;
    const steps = Math.max(1, Math.ceil(distance(from, p) / (radius / 2)));
    for (let i = 1; i <= steps; i++) {
      const q = { x: from.x + ((p.x - from.x) * i) / steps, y: from.y + ((p.y - from.y) * i) / steps };
      this.eraseOne(q, radius);
    }
  }

  private eraseOne(p: Point, radius: number): void {
    const s = hitTest(this.scene.all.filter((x) => !this.erasing.has(x.id)), p, radius);
    if (!s) return;
    this.erasing.add(s.id);
    this.audio.shapeTone(p, s.color, 0.2);
    this.haptics.cross();
    this.say(`erasing ${shortName(s)}`, { importance: 'info' });
  }

  private finishErase(): void {
    const ids = [...this.erasing];
    this.erasing.clear();
    if (ids.length === 0) {
      this.earcon('blocked');
      this.say('Nothing erased. Rub over a shape to erase it.', { importance: 'essential' });
      return;
    }
    const removed = this.scene.removeMany(ids);
    this.earcon('delete');
    this.haptics.pulse([10, 40, 10]);
    this.say(`Erased ${joinList(removed.map(shortName))}. Press Control Z to undo.`, { importance: 'essential' });
  }

  /** Paint bucket: fill the topmost closed shape under p; the same colour again removes the fill. */
  private fillAt(p: Point): void {
    const target = shapeContaining(this.scene.all, p);
    if (target) {
      if (target.fill === this.color) {
        this.scene.update(target.id, { fill: undefined });
        this.earcon('delete');
        this.say(`Fill removed from ${shortName(target)}.`, { importance: 'essential' });
        return;
      }
      this.scene.update(target.id, { fill: this.color });
      this.earcon('fill');
      this.haptics.success();
      this.say(`Filled ${shortName(target)} ${colorInfo(this.color).name}.`, { importance: 'essential' });
      return;
    }
    this.earcon('blocked');
    const near = hitTest(this.scene.all, p, 30);
    if (near && !isClosed(near)) {
      this.say(`The ${shortName(near)} is not closed, so it cannot be filled. Join its ends, or press Clean up my sketch.`, { importance: 'essential' });
    } else {
      this.say('Nothing to fill here. Tap inside a closed shape, such as a circle or rectangle.', { importance: 'essential' });
    }
  }

  private finishDrag(raw: Point[]): void {
    const id = this.dragId;
    this.dragId = null;
    if (!id) {
      this.say('Nothing here to select.', { importance: 'info' });
      return;
    }
    const dx = raw[raw.length - 1].x - raw[0].x;
    const dy = raw[raw.length - 1].y - raw[0].y;
    if (Math.hypot(dx, dy) < 6) return; // a tap: the shape is selected and was spoken
    const s = this.scene.move(id, dx, dy);
    if (!s) return;
    this.earcon('move');
    this.say(`Moved ${shortName(s)} to ${areaName(bboxCentre(s.bbox))}.`, { importance: 'essential' });
  }

  private edge(p: Point): void {
    this.audio.tick(Math.max(-1, Math.min(1, (p.x / 1000) * 2 - 1)));
    this.haptics.edge();
  }

  private reportPosition(p: Point, under: Shape | null): void {
    const where = areaName(p);
    if (under) {
      this.audio.shapeTone(bboxCentre(under.bbox), under.color);
      this.say(`${describeShape(under)}. Brush at ${where}.`, { importance: 'essential' });
    } else {
      this.say(`Brush at ${where}${this.mode === 'draw' ? `, colour ${colorInfo(this.color).name}` : ', nothing here'}.`, { importance: 'essential' });
    }
  }

  // -------------------------------------------------------------------------
  // Explore
  // -------------------------------------------------------------------------

  private exploreEnter(shape: Shape | null, p: Point, info?: { interior: boolean }): void {
    if (!shape) return;
    const isInterior = !!info?.interior;
    this.audio.shapeTone(p, shape.color, isInterior ? 0.25 : 0.35);
    if (isInterior) this.haptics.interior();
    else this.haptics.cross();
    if (this.settings.current.profile === 'braille') {
      const compact = describeShapeCompact(shape);
      this.say(isInterior ? `${compact} [in]` : compact, { importance: 'essential' });
      return;
    }
    const rel = describeSpatialRelations(shape, this.scene.all);
    const suffix = [isInterior ? 'inside' : '', rel ?? ''].filter(Boolean).join(', ');
    this.say(suffix ? `${describeShape(shape)}, ${suffix}` : describeShape(shape), { importance: 'essential' });
  }

  /** Sweep the canvas left-to-right playing spatial tones and highlighting shapes. */
  scanAudio(): void {
    if (this.stopScan) {
      this.stopScan();
      this.stopScan = null;
      this.select(null);
      this.say('Scan stopped.', { importance: 'essential' });
      return;
    }
    if (this.scene.size === 0) {
      this.earcon('blocked');
      this.say('Nothing on the canvas to scan yet.', { importance: 'essential' });
      return;
    }
    this.say(`Scanning ${this.scene.size} ${this.scene.size === 1 ? 'shape' : 'shapes'} left to right. ${summarizeScene(this.scene.all)}`, {
      importance: 'essential',
    });
    this.stopScan = this.audio.scanScene(
      this.scene.all,
      (s) => {
        this.selected = s.id;
        this.canvas.renderOverlay();
        this.list.render();
        this.haptics.scanTick();
      },
      () => {
        this.stopScan = null;
        this.selected = null;
        this.canvas.renderOverlay();
        this.list.render();
      },
    );
  }

  // -------------------------------------------------------------------------
  // Selection & shape actions
  // -------------------------------------------------------------------------

  redrawOverlay(): void {
    this.canvas.renderOverlay();
  }

  get selectedId(): string | null {
    return this.selected;
  }

  select(id: string | null, opts: { speak?: boolean; fromList?: boolean } = {}): void {
    this.selected = id;
    this.canvas.renderOverlay();
    this.list.render();
    const s = id ? this.scene.get(id) : undefined;
    if (!s) return;
    this.audio.shapeTone(bboxCentre(s.bbox), s.color);
    // Screen readers already read the focused list item; avoid double speech.
    const srReads = opts.fromList && this.settings.current.speechOutput === 'screenreader';
    if (opts.speak && !srReads) this.say(describeShape(s), { importance: 'essential' });
  }

  async shapeAction(action: ShapeAction, id: string): Promise<void> {
    const s = this.scene.get(id);
    if (!s) return;
    if (action === 'duplicate' || action === 'front' || action === 'back') {
      if (action === 'duplicate') this.duplicate(id);
      else this.reorder(id, action);
      return;
    }
    if (action !== 'delete') this.earcon(action);
    switch (action) {
      case 'play':
        this.selected = id;
        this.list.render();
        this.canvas.renderOverlay();
        this.audio.shapeTone(bboxCentre(s.bbox), s.color, 0.5);
        this.haptics.cross();
        this.say(describeShape(s), { importance: 'essential' });
        break;
      case 'rename':
        await this.renameShape(id);
        break;
      case 'recolor':
        await this.recolorShape(id);
        break;
      case 'move':
        await this.moveShape(id);
        break;
      case 'delete':
        this.deleteShape(id);
        break;
    }
  }

  async renameShape(id: string): Promise<void> {
    const s = this.scene.get(id);
    if (!s) return;
    const name = await promptText({
      title: s.label ? 'Rename shape' : 'Name this shape',
      label: `Name for the ${colorInfo(s.color).name} ${typeName(s)}, ${areaName(bboxCentre(s.bbox))}`,
      value: s.label,
    });
    if (name === null) {
      this.say('Name unchanged.', { importance: 'info' });
      return;
    }
    this.scene.update(id, { label: name });
    this.audio.chime();
    this.say(name ? `Named ${name}.` : 'Name removed.', { importance: 'essential' });
  }

  async recolorShape(id: string): Promise<void> {
    const s = this.scene.get(id);
    if (!s) return;
    const choice = await choose(
      `New colour for ${shortName(s)}`,
      COLOR_IDS.map((c) => ({
        value: c,
        label: colorInfo(c).name.charAt(0).toUpperCase() + colorInfo(c).name.slice(1),
        current: c === s.color,
        onFocus: () => this.audio.previewColor(c),
      })),
    );
    if (!choice || choice === s.color) return;
    this.scene.update(id, { color: choice });
    this.say(`${shortName(this.scene.get(id)!)} is now ${choice}.`, { importance: 'essential' });
  }

  async moveShape(id: string): Promise<void> {
    const s = this.scene.get(id);
    if (!s) return;
    const current = areaName(bboxCentre(s.bbox));
    const cells = allGridCells();
    const choice = await choose(
      `Move ${shortName(s)} to…`,
      cells.map((c) => ({ value: `${c.row}${c.col}`, label: c.name.charAt(0).toUpperCase() + c.name.slice(1), current: c.name === current })),
      'grid',
    );
    if (!choice) return;
    const row = Number(choice[0]) as GridRow;
    const col = Number(choice[1]) as GridCol;
    const target = gridCellCentre(row, col);
    const centre = bboxCentre(s.bbox);
    this.scene.move(id, target.x - centre.x, target.y - centre.y);
    this.audio.shapeTone(target, s.color);
    this.say(`Moved ${shortName(s)} to ${areaName(target)}.`, { importance: 'essential' });
  }

  deleteShape(id: string): void {
    const s = this.scene.remove(id);
    if (!s) return;
    this.earcon('delete');
    this.say(`Deleted ${shortName(s)}. Press Control Z to undo.`, { importance: 'essential' });
    if (this.list) queueMicrotask(() => this.list.focusSelected());
  }

  // -------------------------------------------------------------------------
  // Copy, paste, duplicate, order
  // -------------------------------------------------------------------------

  private needSelection(): Shape | null {
    const s = this.selected ? this.scene.get(this.selected) : undefined;
    if (s) return s;
    this.earcon('blocked');
    this.say('Select a shape first, with the Select tool or the shape list.', { importance: 'essential' });
    return null;
  }

  copySelected(cut = false): void {
    const s = this.needSelection();
    if (!s) return;
    this.clipboard = s;
    this.pastes = 0;
    if (cut) {
      this.scene.remove(s.id);
      this.earcon('cut');
      this.say(`Cut ${shortName(s)}. Press Control V to paste it.`, { importance: 'essential' });
    } else {
      this.earcon('copy');
      this.say(`Copied ${shortName(s)}.`, { importance: 'essential' });
    }
  }

  /** Add a copy of a shape, offset so it does not sit exactly on top. */
  private addCopy(s: Shape, offset: number): Shape {
    const copy = makeShape({
      type: s.type,
      points: s.points.map((p) => ({ x: p.x + offset, y: p.y + offset })),
      color: s.color,
      label: s.label,
      size: s.size,
      fill: s.fill,
    });
    this.scene.add(copy);
    this.lastAddedId = copy.id;
    this.select(copy.id);
    return copy;
  }

  paste(): void {
    if (!this.clipboard) {
      this.earcon('blocked');
      this.say('Nothing to paste. Copy a shape first.', { importance: 'essential' });
      return;
    }
    this.pastes++;
    const copy = this.addCopy(this.clipboard, PASTE_OFFSET * this.pastes);
    this.earcon('paste');
    this.say(`Pasted ${shortName(copy)}, ${areaName(bboxCentre(copy.bbox))}.`, { importance: 'essential' });
  }

  duplicate(id: string): void {
    const s = this.scene.get(id);
    if (!s) return;
    const copy = this.addCopy(s, PASTE_OFFSET);
    this.earcon('duplicate');
    this.say(`Duplicated ${shortName(copy)}, ${areaName(bboxCentre(copy.bbox))}. The copy is selected.`, { importance: 'essential' });
  }

  reorder(id: string, to: 'front' | 'back'): void {
    const s = this.scene.get(id);
    if (!s) return;
    if (!this.scene.reorder(id, to)) {
      this.earcon('blocked');
      this.say(`${shortName(s)} is already at the ${to}.`, { importance: 'essential' });
      return;
    }
    this.earcon(to);
    this.say(to === 'front' ? `${shortName(s)} brought to the front.` : `${shortName(s)} sent to the back.`, { importance: 'essential' });
  }

  async nameLast(): Promise<void> {
    const id = (this.lastAddedId && this.scene.get(this.lastAddedId)?.id) || this.scene.all[this.scene.size - 1]?.id;
    if (!id) {
      this.earcon('blocked');
      this.say('Nothing to name yet.', { importance: 'essential' });
      return;
    }
    this.earcon('name');
    await this.renameShape(id);
  }

  // -------------------------------------------------------------------------
  // History & document
  // -------------------------------------------------------------------------

  undo(): void {
    if (this.scene.undo()) {
      this.earcon('undo');
      this.say('Undone.', { importance: 'essential' });
    } else {
      this.earcon('blocked');
      this.say('Nothing to undo.', { importance: 'essential' });
    }
  }

  redo(): void {
    if (this.scene.redo()) {
      this.earcon('redo');
      this.say('Redone.', { importance: 'essential' });
    } else {
      this.earcon('blocked');
      this.say('Nothing to redo.', { importance: 'essential' });
    }
  }

  async newDrawing(): Promise<void> {
    if (this.scene.size > 0) {
      const ok = await choose('Start a new drawing? You can undo this.', [
        { value: 'yes', label: 'Yes, clear the canvas' },
        { value: 'no', label: 'No, keep drawing' },
      ]);
      if (ok !== 'yes') return;
    }
    this.scene.replaceAll([]);
    this.earcon('new');
    this.currentDrawingId = undefined;
    this.currentTitle = '';
    this.setMode('draw', false);
    this.say('New drawing. Canvas is empty.', { importance: 'essential' });
    byId('canvas').focus();
  }

  loadDrawing(shapes: readonly Shape[], title: string, id?: string, artStyle?: ArtStyle): void {
    this.scene.replaceAll(shapes);
    this.currentDrawingId = id;
    this.currentTitle = title;
    this.selected = null;
    if (artStyle) this.settings.set({ artStyle });
  }

  setTitle(title: string): void {
    this.currentTitle = title;
  }

  get drawingTitle(): string {
    return this.currentTitle;
  }

  get drawingId(): string | undefined {
    return this.currentDrawingId;
  }

  setSaved(id: string, title: string): void {
    this.currentDrawingId = id;
    this.currentTitle = title;
  }

  private scheduleAutosave(): void {
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = window.setTimeout(() => {
      try {
        this.gallery.saveCurrent(this.scene.all);
      } catch {
        this.say('Could not autosave: browser storage is full.', { importance: 'essential' });
      }
    }, 400);
  }

  // -------------------------------------------------------------------------
  // Letter shortcuts (only while the canvas or list has focus)
  // -------------------------------------------------------------------------

  shortcut(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const key = e.key.toLowerCase();
    if (key === 'e') {
      this.toggleMode();
      return true;
    }
    if (key === 'w') {
      this.scanAudio();
      return true;
    }
    if (key === 's') {
      this.toggleSnap();
      return true;
    }
    if (key === 'n') {
      void this.nameLast();
      return true;
    }
    const tool = TOOLS.find((t) => t.key === key);
    if (tool) {
      this.setTool(tool.id);
      return true;
    }
    if (key === '[' || key === ']') {
      this.stepSize(key === '[' ? -1 : 1);
      return true;
    }
    if ((key === 'delete' || key === 'backspace') && this.selected) {
      this.deleteShape(this.selected);
      return true;
    }
    if (key === 'escape' && this.selected) {
      this.select(null);
      this.say('Nothing selected.', { importance: 'info' });
      return true;
    }
    if (key === '?' || key === 'h') {
      byId('btn-help').click();
      return true;
    }
    const color = COLOR_IDS.find((c) => COLORS[c].key === key);
    if (color) {
      this.setColor(color);
      return true;
    }
    return false;
  }
}

/** Build a single-choice button group (ARIA radiogroup with roving tabindex and arrow keys). */
function radioGroup(
  box: HTMLElement,
  label: string,
  items: { value: string; key: string; content: Node[] }[],
  pick: (value: string) => void,
): void {
  box.setAttribute('role', 'radiogroup');
  box.setAttribute('aria-label', label);
  box.replaceChildren(
    ...items.map((it) => {
      const b = h('button', { type: 'button', class: 'btn chip-tool', role: 'radio', 'data-value': it.value, ...(it.key ? { 'aria-keyshortcuts': it.key.toUpperCase() } : {}) }, ...it.content);
      b.addEventListener('click', () => pick(it.value));
      return b;
    }),
  );
  box.addEventListener('keydown', (e) => {
    const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const buttons = [...box.querySelectorAll<HTMLElement>('[role="radio"]')];
    const i = buttons.findIndex((b) => b.getAttribute('aria-checked') === 'true');
    const next = buttons[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length];
    pick(next.dataset.value!);
    next.focus();
  });
}

function checkRadio(box: HTMLElement, value: string): void {
  for (const b of box.querySelectorAll<HTMLElement>('[role="radio"]')) {
    const on = b.dataset.value === value;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  }
}
