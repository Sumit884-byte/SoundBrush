import type { App } from '../app.ts';
import { demoDrawing } from '../core/demo.ts';
import { byId } from './dom.ts';

interface Step {
  text: string;
  /** Sound demonstration played after the sentence; returns how long it lasts (ms). */
  demo?: (app: App) => number;
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const STEPS: Step[] = [
  { text: 'Welcome to SoundBrush. You draw with sound. Here is how it works.' },
  {
    text: 'Height is pitch. Low at the bottom, high at the top.',
    demo: (app) => {
      [950, 700, 450, 200, 50].forEach((y, i) => setTimeout(() => app.audio.shapeTone({ x: 500, y }, 'blue', 0.3), i * 260));
      return 1500;
    },
  },
  {
    text: 'Left and right is stereo.',
    demo: (app) => {
      [50, 500, 950].forEach((x, i) => setTimeout(() => app.audio.shapeTone({ x, y: 500 }, 'blue', 0.3), i * 350));
      return 1200;
    },
  },
  {
    text: 'Each colour is an instrument: black cello, red trumpet, blue flute, green clarinet.',
    demo: (app) => {
      (['black', 'red', 'blue', 'green'] as const).forEach((c, i) => setTimeout(() => app.audio.previewColor(c), i * 550));
      return 2300;
    },
  },
  {
    text: 'Every button answers with its own instrument. Rising means on, falling means off.',
    demo: (app) => {
      app.earcon('explore-on');
      setTimeout(() => app.earcon('explore-off'), 600);
      return 1200;
    },
  },
  { text: 'Explore mode lets you feel your drawing. Switch with the Explore button, a two finger tap, or the E key.' },
  { text: 'You can also learn to draw anything, step by step, and the AI can guess what you drew.' },
  { text: 'A demo drawing of a sun, a house and a tree is open in explore mode. Slide over it now. When you are ready, choose New drawing.' },
];

/** The tutorial's sentences, so the voice can pre-generate them. */
export const TUTORIAL_LINES = STEPS.map((s) => s.text);

/**
 * A short spoken tutorial. Each step waits for its sentence to finish, so it
 * paces itself to the voice. Shown as text too; skip with the button or Escape.
 */
export class Onboarding {
  private running = false;
  private readonly banner = byId('tutorial-banner');
  private readonly text = byId('tutorial-text');
  private readonly skipBtn = byId<HTMLButtonElement>('tutorial-skip');
  private readonly nextBtn = document.getElementById('tutorial-next') as HTMLButtonElement | null;
  private stepResolve: (() => void) | null = null;
  private readonly onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.running && !document.querySelector('dialog[open]')) this.finish(true);
  };

  constructor(private readonly app: App) {
    this.skipBtn.addEventListener('click', () => this.finish(true));
    this.nextBtn?.addEventListener('click', () => {
      const r = this.stepResolve;
      this.stepResolve = null;
      r?.();
    });
  }

  start(): void {
    this.running = true;
    this.app.loadDrawing(demoDrawing(), 'Demo: sun, house and tree');
    this.app.setMode('explore', false);
    this.banner.hidden = false;
    document.addEventListener('keydown', this.onKey);
    void this.run();
  }

  private waitNext(): Promise<void> {
    if (!this.nextBtn) return wait(250);
    this.nextBtn.hidden = false;
    return new Promise((resolve) => {
      this.stepResolve = resolve;
    });
  }

  private async run(): Promise<void> {
    const manual = this.app.settings.current.profile !== 'audio' && !!this.nextBtn;
    if (this.nextBtn) this.nextBtn.hidden = !manual;
    for (let i = 0; i < STEPS.length; i++) {
      const s = STEPS[i];
      if (!this.running) return;
      this.text.textContent = s.text;
      if (manual) {
        await this.app.say(s.text, { importance: 'essential', interrupt: false });
        if (!this.running) return;
        if (i < STEPS.length - 1) await this.waitNext();
        else await wait(900);
      } else {
        await this.app.say(s.text, { importance: 'essential', interrupt: false });
        if (!this.running) return;
        if (s.demo) await wait(s.demo(this.app));
        await wait(250);
      }
    }
    this.finish(false);
  }

  private finish(skipped: boolean): void {
    if (!this.running) return;
    this.running = false;
    if (this.stepResolve) {
      const r = this.stepResolve;
      this.stepResolve = null;
      r();
    }
    if (this.nextBtn) this.nextBtn.hidden = true;
    document.removeEventListener('keydown', this.onKey);
    this.banner.hidden = true;
    this.app.settings.set({ onboarded: true });
    if (skipped) {
      this.app.speaker.stop();
      this.app.say('Tutorial skipped. The demo drawing is open in explore mode. Press Help any time.', { importance: 'essential' });
    }
    byId('canvas').focus();
  }
}
