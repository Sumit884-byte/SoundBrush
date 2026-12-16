import { getLesson } from '../ai/client';
import type { App, LessonHooks } from '../app';
import { colorInfo } from '../core/colors';
import { pathLength, simplifyRDP } from '../core/geometry';
import { sampleOutline } from '../core/describe';
import type { Point, Shape } from '../core/types';
import { DIRECTION_WORDS, directionToGuide, ON_GUIDE, scoreStroke, stepShape, strokeAccuracy } from '../lessons/guide';
import { LESSON_NAMES } from '../lessons/library';
import type { Lesson } from '../lessons/types';
import { choose } from './dialogs';
import { byId, h } from './dom';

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
 * spoken direction hints). Every stroke is scored with specific feedback.
 */
export class LessonController implements LessonHooks {
  private lesson: Lesson | null = null;
  private index = 0;
  private guideShape: Shape | null = null;
  private onGuide = false;
  private lastHint = 0;
  private lastWord = '';
  private lastBeacon = 0;
  /** Pieces drawn so far for the current step (a step can take several strokes). */
  private pieces: { id: string; points: Point[] }[] = [];
  private tipGiven = false;
  private failures = 0;
  private busy: AbortController | null = null;

  private readonly form = byId<HTMLFormElement>('learn-form');
  private readonly input = byId<HTMLInputElement>('learn-subject');
  private readonly live = byId('lesson-live');
  private readonly progress = byId('lesson-progress');
  private readonly stepText = byId('lesson-step');
  private readonly startBtn = byId<HTMLButtonElement>('learn-start');

  constructor(private readonly app: App) {
    byId('learn-list').replaceChildren(...LESSON_NAMES.map((n) => h('option', { value: n })));
    byId('learn-hint').textContent = `Built in: ${LESSON_NAMES.join(', ')}. Anything else is written by the local AI.`;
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
      // The lesson is ready: reset the button now, not after the spoken intro.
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

  async start(lesson: Lesson, source: 'built-in' | 'local-model' = 'built-in'): Promise<void> {
    if (this.app.scene.size > 0) {
      const where = await choose(`Start the ${lesson.title} lesson`, [
        { value: 'fresh', label: 'On a blank canvas' },
        { value: 'over', label: 'On top of my drawing' },
      ]);
      if (!where) return;
      if (where === 'fresh') this.app.loadDrawing([], lesson.title);
    }
    this.lesson = lesson;
    this.index = 0;
    this.pieces = [];
    this.failures = 0;
    this.app.setMode('draw', false);
    this.app.lesson = this;
    this.live.hidden = false;
    this.tipGiven = false;
    this.app.speaker.prefetch([...DIRECTION_WORDS, ...lesson.steps.map((_, i) => this.stepSentence(i))]);
    this.showStep();
    const intro = `${lesson.title} lesson, ${lesson.steps.length} ${lesson.steps.length === 1 ? 'step' : 'steps'}${source === 'local-model' ? ', written by the local AI' : ''}. Hear each guide, then draw it in as many strokes as you like. If you drift, a bell rings from the guide.`;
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
    this.app.redrawOverlay();
  }

  private stepSentence(i: number): string {
    const step = this.lesson!.steps[i];
    return `Step ${i + 1} of ${this.lesson!.steps.length}: ${step.instruction} Colour: ${colorInfo(step.color).name}.`;
  }

  async announceStep(): Promise<void> {
    if (!this.lesson) return;
    const step = this.lesson.steps[this.index];
    this.showStep(); // keeps any pieces already drawn, so Repeat step loses nothing
    this.app.earcon('step');
    await this.app.say(this.stepSentence(this.index), { importance: 'essential' });
    if (this.lesson && this.lesson.steps[this.index] === step) await this.hearGuide();
  }

  /** Play the guide as a sound tracing (pitch = height, pan = left/right). */
  async hearGuide(): Promise<void> {
    if (!this.guideShape) return;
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

  /**
   * Guidance while drawing, fastest cue first: the tone muffles as you drift
   * (instant), a beacon rings from the nearest point of the guide (every
   * ~0.4 s, its pitch and pan say where the guide is), and a one or two word
   * direction is spoken as soon as it changes (prefetched, so no voice delay).
   */
  onMove(p: Point): void {
    if (!this.guideShape) return;
    const d = directionToGuide(p, this.guideShape);
    this.app.audio.setGuideDistance((d.distance - ON_GUIDE) / 150);
    const on = d.distance <= ON_GUIDE;
    const now = performance.now();
    if (on) {
      if (!this.onGuide) this.app.haptics.pulse(12);
      this.onGuide = true;
      this.lastWord = '';
      return;
    }
    const justLeft = this.onGuide;
    this.onGuide = false;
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
      // A tap: tell the artist where the guide is from here.
      const d = directionToGuide(raw[0], this.guideShape);
      void this.app.say(d.distance <= ON_GUIDE ? 'You are on the guide. Start drawing from here.' : `The guide is ${d.hint.replace('move ', '')} from here.`, {
        importance: 'essential',
      });
      return;
    }
    const step = this.lesson.steps[this.index];
    this.syncPieces();

    // A piece that is mostly off the guide is left out, and the artist hears where it went.
    if (strokeAccuracy(raw, this.guideShape) < PIECE_ACCURACY) {
      this.failures++;
      this.app.earcon('blocked');
      const why = scoreStroke(raw, this.guideShape).feedback.replace(/^[^.]*\.\s*/, '') || 'It wandered off the guide.';
      const offer = this.failures >= 2 ? ' You can also choose Use the guide shape.' : ' Try that part again.';
      void this.app.say(`That line was off the guide, so I left it out. ${why}${offer}`, { importance: 'essential' });
      return;
    }

    const shape = this.app.scene.add({ type: 'stroke', points: simplifyRDP(raw, 1.5), color: step.color, label: step.label });
    this.pieces.push({ id: shape.id, points: raw });
    const result = scoreStroke(this.pieces.map((p) => p.points), this.guideShape);
    if (result.coverage >= COMPLETE_COVERAGE && result.score >= PASS_SCORE) {
      this.completeStep(result.feedback);
      return;
    }
    // Good piece, step not finished yet: keep going.
    this.app.earcon('play');
    this.app.haptics.pulse(20);
    const next = result.missing || 'Keep going along the guide.';
    const tip = this.tipGiven ? '' : ' Lift your finger whenever you like and carry on, or choose Done with this step.';
    this.tipGiven = true;
    void this.app.say(`Good. ${next}${tip}`, { importance: 'essential' });
  }

  /** Forget pieces the artist has undone. */
  private syncPieces(): void {
    this.pieces = this.pieces.filter((p) => this.app.scene.get(p.id));
  }

  private completeStep(feedback: string): void {
    this.app.earcon('success');
    this.app.haptics.success();
    this.failures = 0;
    this.advance(feedback);
  }

  /** "Done with this step": accept what is drawn if it is good enough as a whole. */
  private finishStep(): void {
    if (!this.lesson || !this.guideShape) return;
    this.syncPieces();
    if (this.pieces.length === 0) {
      this.app.earcon('blocked');
      void this.app.say('Nothing drawn for this step yet. Draw along the guide first, or choose Skip step.', { importance: 'essential' });
      return;
    }
    const result = scoreStroke(this.pieces.map((p) => p.points), this.guideShape);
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
    // The guide replaces any pieces drawn for this step.
    this.syncPieces();
    if (this.pieces.length) this.app.scene.removeMany(this.pieces.map((p) => p.id));
    this.pieces = [];
    this.app.scene.add({ type: this.guideShape.type, points: this.guideShape.points, color: this.guideShape.color, label: this.guideShape.label });
    this.app.earcon('success');
    this.advance(`Added the guide ${this.guideShape.label}.`);
  }

  private advance(feedback: string): void {
    if (!this.lesson) return;
    this.index++;
    this.pieces = [];
    if (this.index >= this.lesson.steps.length) {
      const title = this.lesson.title;
      this.stop(false);
      this.app.earcon('answer');
      void this.app.say(`${feedback} Lesson complete: you drew a ${title}! Try Guess what it is, or Make it look cool.`, { importance: 'essential' });
      return;
    }
    void this.app.say(feedback, { importance: 'essential' }).then(() => this.announceStep());
  }

  stop(announce: boolean): void {
    if (!this.lesson) return;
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
