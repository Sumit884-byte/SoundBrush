import { getLesson } from '../ai/client.ts';
import type { App, LessonHooks } from '../app.ts';
import { colorInfo } from '../core/colors.ts';
import { pathLength, simplifyRDP } from '../core/geometry.ts';
import { sampleOutline } from '../core/describe.ts';
import { toolInfo } from '../core/tools.ts';
import type { Point, Shape } from '../core/types.ts';
import {
  analyzeObservations,
  DIRECTION_WORDS,
  directionToGuide,
  ON_GUIDE,
  scoreStroke,
  stepShape,
  strokeAccuracy,
} from '../lessons/guide.ts';
import { FUNDAMENTAL_NAMES, LESSON_NAMES, LESSONS } from '../lessons/library.ts';
import type { Lesson } from '../lessons/types.ts';
import { choose } from './dialogs.ts';
import { byId, h } from './dom.ts';

/** While off the guide, a kalimba beacon pings from the nearest guide point this often. */
const BEACON_MS = 420;
/** A changed direction is spoken after this long; an unchanged one is repeated after REPEAT_MS. */
const HINT_CHANGE_MS = 550;
const HINT_REPEAT_MS = 1600;
const PASS_SCORE = 50;
/** A step finishes by itself once its pieces cover this much of the guide. */
const COMPLETE_COVERAGE = 0.8;
/** A piece counts towards the step if at least this share of it lies on the guide. */
const PIECE_ACCURACY = 0.5;

/**
 * "Learn to draw anything": a step-by-step lesson. Each step has a guide shape
 * you can hear (sound tracing), see (dashed ghost) and feel (the drawing tone
 * stays clear on the guide and muffles off it, with vibration on contact and
 * spoken/visual direction hints). Every stroke receives specific qualitative feedback.
 */
export class LessonController implements LessonHooks {
  private lesson: Lesson | null = null;
  private lessonSource: 'built-in' | 'local-model' | 'cloud-gemini' = 'built-in';
  private index = 0;
  private guideShape: Shape | null = null;
  private onGuide = false;
  private lastHint = 0;
  private lastWord = '';
  private lastBeacon = 0;
  /** Pieces drawn so far for the current step (a step can take several strokes). */
  private pieces: { id: string; points: Point[] }[] = [];
  private stepObservations = new Set<string>();
  private tipGiven = false;
  private failures = 0;
  private busy: AbortController | null = null;

  private readonly form = byId<HTMLFormElement>('learn-form');
  private readonly input = byId<HTMLInputElement>('learn-subject');
  private readonly live = byId('lesson-live');
  private readonly progress = byId('lesson-progress');
  private readonly stepText = byId('lesson-step');
  private readonly conceptEl = document.getElementById('lesson-concept');
  private readonly proximityEl = document.getElementById('lesson-proximity');
  private readonly recBox = document.getElementById('learn-recommendation');
  private readonly fundBox = document.getElementById('learn-fundamentals');
  private readonly startBtn = byId<HTMLButtonElement>('learn-start');

  constructor(private readonly app: App) {
    byId('learn-list').replaceChildren(...LESSON_NAMES.map((n) => h('option', { value: n })));
    const subjectNames = LESSONS.map((l) => l.title);
    byId('learn-hint').textContent = `Fundamentals + Subjects (${subjectNames.slice(0, 6).join(', ')}, …). Anything else can be planned by AI.`;

    if (this.fundBox) {
      this.fundBox.replaceChildren(
        ...FUNDAMENTAL_NAMES.map((name) => {
          const btn = h('button', { type: 'button', class: 'btn', 'data-earcon': 'lesson' }, name);
          btn.addEventListener('click', () => {
            this.input.value = name;
            void this.requestLesson(name);
          });
          return btn;
        }),
      );
    }

    this.renderRecommendation();
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.requestLesson(this.input.value);
    });
    byId('lesson-hear').addEventListener('click', () => void this.hearGuide());
    byId('lesson-repeat').addEventListener('click', () => void this.announceStep());
    byId('lesson-use').addEventListener('click', () => this.useGuide());
    byId('lesson-done').addEventListener('click', () => this.finishStep());
    byId('lesson-skip').addEventListener('click', () => this.advance('Skipped.'));
    byId('lesson-stop').addEventListener('click', () => this.stop(true));
  }

  get active(): boolean {
    return this.lesson !== null;
  }

  private renderRecommendation(): void {
    if (!this.recBox) return;
    const rec = this.app.progress.recommendNext(
      FUNDAMENTAL_NAMES,
      LESSONS.map((l) => l.title),
    );
    const completed = this.app.progress.completedTitles().length;
    const badge = completed > 0 ? ` (${completed} ${completed === 1 ? 'lesson' : 'lessons'} practised)` : '';
    const go = h('button', { type: 'button', class: 'btn' }, `Try: ${rec.suggestedLesson}`);
    go.addEventListener('click', () => {
      this.input.value = rec.suggestedLesson;
      void this.requestLesson(rec.suggestedLesson);
    });
    this.recBox.replaceChildren(
      h('p', { class: 'small' }, `${rec.focus}${badge}: ${rec.reason}`),
      go,
    );
  }

  // --------------------------------------------------------------------------
  // Starting
  // --------------------------------------------------------------------------

  async requestLesson(subject: string): Promise<void> {
    const s = subject.trim();
    if (!s) {
      this.app.earcon('blocked');
      this.app.say('Type what you would like to draw, for example a cat.', { importance: 'essential' });
      this.input.focus();
      return;
    }
    if (this.busy) {
      this.busy.abort();
      return;
    }
    this.busy = new AbortController();
    this.startBtn.textContent = 'Preparing… (press again to cancel)';
    void this.app.say(`Preparing a lesson for ${s}…`, { importance: 'essential' });
    try {
      const r = await getLesson(s, this.busy.signal);
      if ('error' in r) {
        this.app.earcon('blocked');
        void this.app.say(`${r.error} Try one of the built-in lessons: ${LESSON_NAMES.slice(0, 6).join(', ')}.`, { importance: 'essential' });
        return;
      }
      this.busy = null;
      this.startBtn.textContent = 'Start lesson';
      await this.start(r.lesson, r.source);
    } catch {
      void this.app.say('Cancelled.', { importance: 'essential' });
    } finally {
      this.busy = null;
      this.startBtn.textContent = 'Start lesson';
    }
  }

  async start(lesson: Lesson, source: 'built-in' | 'local-model' | 'cloud-gemini' = 'built-in'): Promise<void> {
    if (this.app.scene.size > 0) {
      const where = await choose(`Start the ${lesson.title} lesson`, [
        { value: 'fresh', label: 'On a blank canvas' },
        { value: 'over', label: 'On top of my drawing' },
      ]);
      if (!where) return;
      if (where === 'fresh') this.app.loadDrawing([], lesson.title);
    }
    this.lesson = lesson;
    this.lessonSource = source;
    this.index = 0;
    this.pieces = [];
    this.stepObservations.clear();
    this.failures = 0;
    this.app.setMode('draw', false);
    this.app.lesson = this;
    this.live.hidden = false;
    this.tipGiven = false;
    this.app.speaker.prefetch([...DIRECTION_WORDS, ...lesson.steps.map((_, i) => this.stepSentence(i))]);
    this.showStep();
    const audioEnabled = this.app.settings.current.profile === 'audio';
    const aiLabel = source === 'cloud-gemini' ? ', planned by Cloud Gemini' : source === 'local-model' ? ', written by the AI model' : '';
    const guidanceNote = audioEnabled
      ? 'Hear each guide, then draw it in as many strokes as you like. If you drift, a bell rings from the guide.'
      : 'Follow the dashed guide on the canvas in as many strokes as you like.';
    const intro = `${lesson.title} lesson, ${lesson.steps.length} ${lesson.steps.length === 1 ? 'step' : 'steps'}${aiLabel}. ${guidanceNote}`;
    await this.app.say(intro, { importance: 'essential' });
    byId('canvas').focus();
    await this.announceStep();
  }

  /** Show the current step (guide, colour, text) without speaking. */
  private showStep(): void {
    if (!this.lesson) return;
    const step = this.lesson.steps[this.index];
    this.guideShape = stepShape(step);
    this.onGuide = false;
    this.app.setColor(step.color, false);
    this.progress.textContent = `${this.lesson.title}: step ${this.index + 1} of ${this.lesson.steps.length} — ${step.label}`;
    this.stepText.textContent = step.instruction;
    if (this.conceptEl) {
      const toolHint = step.recommendedTool ? `Suggested tool: ${toolInfo(step.recommendedTool).name}. ` : '';
      const tip = step.conceptTip ?? '';
      this.conceptEl.textContent = `${toolHint}${tip}`.trim();
      this.conceptEl.hidden = !this.conceptEl.textContent;
    }
    if (this.proximityEl) this.proximityEl.textContent = 'Guide ready.';
    this.app.redrawOverlay();
  }

  private stepSentence(i: number): string {
    const step = this.lesson!.steps[i];
    const toolNote = step.recommendedTool ? ` Suggested tool: ${toolInfo(step.recommendedTool).name}.` : '';
    return `Step ${i + 1} of ${this.lesson!.steps.length}: ${step.instruction} Colour: ${colorInfo(step.color).name}.${toolNote}`;
  }

  async announceStep(): Promise<void> {
    if (!this.lesson) return;
    const step = this.lesson.steps[this.index];
    this.showStep();
    this.app.earcon('step');
    await this.app.say(this.stepSentence(this.index), { importance: 'essential' });
    if (this.lesson && this.lesson.steps[this.index] === step && this.app.settings.current.profile === 'audio') {
      await this.hearGuide();
    }
  }

  /** Play the guide as a sound tracing (pitch = height, pan = left/right). */
  async hearGuide(): Promise<void> {
    if (!this.guideShape) return;
    if (this.app.settings.current.profile !== 'audio') {
      this.app.say(`Visual guide shown for ${this.guideShape.label || 'step'}.`, { importance: 'info' });
      return;
    }
    const pts = sampleOutline(this.guideShape, 20);
    const secs = this.app.audio.trace(pts, this.guideShape.color, Math.min(3, 1.2 + pts.length * 0.02));
    await new Promise((r) => setTimeout(r, secs * 1000 + 300));
  }

  // --------------------------------------------------------------------------
  // LessonHooks: called by the app while a lesson runs
  // --------------------------------------------------------------------------

  guide(): Shape | null {
    return this.guideShape;
  }

  onMove(p: Point): void {
    if (!this.guideShape) return;
    const d = directionToGuide(p, this.guideShape);
    this.app.audio.setGuideDistance((d.distance - ON_GUIDE) / 150);
    const on = d.distance <= ON_GUIDE;
    const now = performance.now();
    if (this.proximityEl) {
      this.proximityEl.textContent = on ? 'On the guide' : `Off guide — ${d.hint}`;
    }
    if (on) {
      if (!this.onGuide) this.app.haptics.onGuide();
      this.onGuide = true;
      this.lastWord = '';
      return;
    }
    const justLeft = this.onGuide;
    this.onGuide = false;
    if (justLeft) this.app.haptics.offGuide();
    if (justLeft || now - this.lastBeacon > BEACON_MS) {
      this.lastBeacon = now;
      this.app.audio.beacon(d.nearest);
    }
    const changed = d.word !== this.lastWord;
    if ((changed && now - this.lastHint > HINT_CHANGE_MS) || now - this.lastHint > HINT_REPEAT_MS) {
      this.lastHint = now;
      this.lastWord = d.word;
      void this.app.say(d.word, { importance: 'info' });
    }
  }

  onStroke(raw: Point[]): void {
    if (!this.lesson || !this.guideShape) return;
    this.app.audio.stopTone();
    if (pathLength(raw) < 15) {
      const d = directionToGuide(raw[0], this.guideShape);
      void this.app.say(d.distance <= ON_GUIDE ? 'You are on the guide. Start drawing from here.' : `The guide is ${d.hint.replace('move ', '')} from here.`, {
        importance: 'essential',
      });
      return;
    }
    const step = this.lesson.steps[this.index];
    this.syncPieces();

    if (strokeAccuracy(raw, this.guideShape) < PIECE_ACCURACY) {
      this.failures++;
      this.stepObservations.add('drift');
      this.app.earcon('blocked');
      const why = scoreStroke(raw, this.guideShape).feedback.replace(/^[^.]*\.\s*/, '') || 'It wandered off the guide.';
      const offer = this.failures >= 2 ? ' You can also choose Use the guide shape.' : ' Try that part again.';
      void this.app.say(`That line was off the guide, so I left it out. ${why}${offer}`, { importance: 'essential' });
      return;
    }

    const shape = this.app.scene.add({ type: 'stroke', points: simplifyRDP(raw, 1.5), color: step.color, label: step.label });
    this.pieces.push({ id: shape.id, points: raw });
    const result = scoreStroke(this.pieces.map((p) => p.points), this.guideShape);
    for (const o of analyzeObservations(result.accuracy, result.coverage)) this.stepObservations.add(o);

    if (result.coverage >= COMPLETE_COVERAGE && result.score >= PASS_SCORE) {
      this.completeStep(result.feedback);
      return;
    }
    this.app.earcon('play');
    this.app.haptics.pulse(20);
    const next = result.missing || 'Keep going along the guide.';
    const tip = this.tipGiven ? '' : ' Lift whenever you like and carry on, or choose Done with this step.';
    this.tipGiven = true;
    void this.app.say(`Good. ${next}${tip}`, { importance: 'essential' });
  }

  private syncPieces(): void {
    this.pieces = this.pieces.filter((p) => this.app.scene.get(p.id));
  }

  private completeStep(feedback: string): void {
    this.app.earcon('success');
    this.app.haptics.success();
    this.failures = 0;
    this.advance(feedback);
  }

  private finishStep(): void {
    if (!this.lesson || !this.guideShape) return;
    this.syncPieces();
    if (this.pieces.length === 0) {
      this.app.earcon('blocked');
      void this.app.say('Nothing drawn for this step yet. Draw along the guide first, or choose Skip step.', { importance: 'essential' });
      return;
    }
    const result = scoreStroke(this.pieces.map((p) => p.points), this.guideShape);
    for (const o of analyzeObservations(result.accuracy, result.coverage)) this.stepObservations.add(o);
    if (result.score >= PASS_SCORE) {
      this.completeStep(result.feedback);
    } else {
      this.app.earcon('blocked');
      void this.app.say(`${result.feedback} Keep drawing, or choose Use the guide shape or Skip step.`, { importance: 'essential' });
    }
  }

  // --------------------------------------------------------------------------
  // Progress
  // --------------------------------------------------------------------------

  private useGuide(): void {
    if (!this.lesson || !this.guideShape) return;
    this.syncPieces();
    if (this.pieces.length) this.app.scene.removeMany(this.pieces.map((p) => p.id));
    this.pieces = [];
    this.app.scene.add({ type: this.guideShape.type, points: this.guideShape.points, color: this.guideShape.color, label: this.guideShape.label });
    this.app.earcon('success');
    this.advance(`Added the guide ${this.guideShape.label}.`);
  }

  private recordAttempt(completed: boolean): void {
    if (!this.lesson) return;
    this.app.progress.record({
      lessonTitle: this.lesson.title,
      category: this.lesson.category ?? (this.lessonSource === 'built-in' ? 'subject' : 'custom'),
      completedSteps: completed ? this.lesson.steps.length : Math.min(this.index, this.lesson.steps.length),
      totalSteps: this.lesson.steps.length,
      completed,
      observations: [...this.stepObservations],
    });
    this.renderRecommendation();
  }

  private advance(feedback: string): void {
    if (!this.lesson) return;
    this.index++;
    this.pieces = [];
    if (this.index >= this.lesson.steps.length) {
      const title = this.lesson.title;
      this.recordAttempt(true);
      this.stop(false);
      this.app.earcon('answer');
      void this.app.say(`${feedback} Lesson complete: you drew ${title}! Try Guess what it is, Ask for coaching, or Make it look cool.`, {
        importance: 'essential',
      });
      return;
    }
    void this.app.say(feedback, { importance: 'essential' }).then(() => this.announceStep());
  }

  stop(announce: boolean): void {
    if (!this.lesson) return;
    if (announce) this.recordAttempt(false);
    this.lesson = null;
    this.guideShape = null;
    this.app.lesson = null;
    this.live.hidden = true;
    this.app.redrawOverlay();
    if (announce) {
      this.app.earcon('dialog-close');
      void this.app.say('Lesson stopped. Your drawing is kept.', { importance: 'essential' });
    }
  }
}
