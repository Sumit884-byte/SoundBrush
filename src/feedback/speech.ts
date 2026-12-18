import type { SpeechOutput, VoiceEngine } from '../settings.ts';
import type { KokoroVoice } from './kokoro.ts';

/**
 * How important a message is. In calm mode only `essential` messages are
 * spoken; `info` and `chatter` still appear as text in the status line.
 */
export type Importance = 'essential' | 'info' | 'chatter';

export interface SpeakOptions {
  importance?: Importance;
  /** Cut off whatever is being spoken (default true: the newest thing matters most). */
  interrupt?: boolean;
}

export interface SpeakerConfig {
  rate: number;
  output: SpeechOutput;
  calm: boolean;
  engine: VoiceEngine;
  kokoroVoice: string;
  /** Compact status & aria-live output for 40-cell refreshable Braille displays. */
  compactBraille?: boolean;
}

/**
 * Speaks through the app's own voice (Kokoro neural voice from the local
 * server, falling back to the system's SpeechSynthesis) and/or the user's
 * screen reader (an aria-live region). Always mirrors the text into a visible
 * status line so nothing depends on hearing alone.
 */
export class Speaker {
  private cfg: SpeakerConfig = {
    rate: 1,
    output: 'app',
    calm: false,
    engine: 'kokoro',
    kokoroVoice: 'af_heart',
    compactBraille: false,
  };
  private voice: SpeechSynthesisVoice | null = null;
  private liveToggle = false;

  constructor(
    private readonly liveRegion: HTMLElement,
    private readonly statusLine: HTMLElement,
    private readonly neural: KokoroVoice | null = null,
    private readonly synth: SpeechSynthesis | null = typeof speechSynthesis === 'undefined' ? null : speechSynthesis,
  ) {
    if (this.synth) {
      this.pickVoice();
      this.synth.addEventListener?.('voiceschanged', () => this.pickVoice());
    }
  }

  configure(cfg: Partial<SpeakerConfig>): void {
    this.cfg = { ...this.cfg, ...cfg };
  }

  get config(): Readonly<SpeakerConfig> {
    return this.cfg;
  }

  private pickVoice(): void {
    const voices = this.synth?.getVoices() ?? [];
    const lang = navigator.language || 'en';
    // Prefer an on-device voice in the user's language (works offline).
    this.voice =
      voices.find((v) => v.localService && v.lang.startsWith(lang)) ??
      voices.find((v) => v.localService && v.lang.startsWith('en')) ??
      voices.find((v) => v.lang.startsWith(lang)) ??
      null;
  }

  private get useNeural(): boolean {
    return this.cfg.engine === 'kokoro' && !!this.neural?.ready;
  }

  /** Speak (and show) text. Resolves when speech has finished or was cut off. */
  say(text: string, opts: SpeakOptions = {}): Promise<void> {
    const importance = opts.importance ?? 'info';
    const shown = this.cfg.compactBraille ? compactForBraille(text) : text;
    this.statusLine.textContent = shown;
    if (this.cfg.output === 'off') return Promise.resolve();
    if (this.cfg.calm && importance !== 'essential') return Promise.resolve();

    const useApp = this.cfg.output !== 'screenreader' && (this.useNeural || this.synth);
    const useSR = this.cfg.output !== 'app' || !useApp;
    if (useSR) this.announce(shown);
    if (!useApp) return estimate(shown, this.cfg.rate);

    const interrupt = opts.interrupt !== false;
    if (this.useNeural && this.neural) {
      if (interrupt) this.synth?.cancel();
      return this.neural.speak(text, { voice: this.cfg.kokoroVoice, speed: this.cfg.rate, interrupt }).then((r) => {
        if (r === 'failed') return this.system(text, interrupt);
      });
    }
    return this.system(text, interrupt);
  }

  private system(text: string, interrupt: boolean): Promise<void> {
    if (!this.synth) return estimate(text, this.cfg.rate);
    if (interrupt) this.synth.cancel();
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.rate = this.cfg.rate;
      if (this.voice) u.voice = this.voice;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      this.synth!.speak(u);
      // Some engines never fire onend; never hang the caller.
      setTimeout(resolve, 1500 + text.length * 120);
    });
  }

  /** Warm the neural voice cache with phrases likely to be spoken soon. */
  prefetch(texts: string[]): void {
    if (this.cfg.engine !== 'kokoro' || this.cfg.output === 'screenreader' || !this.neural) return;
    this.neural.prefetch(texts, this.cfg.kokoroVoice, this.cfg.rate);
  }

  /** Update the aria-live region. Alternating a zero-width char forces a re-read of identical text. */
  private announce(text: string): void {
    this.liveToggle = !this.liveToggle;
    this.liveRegion.textContent = text + (this.liveToggle ? '​' : '');
  }

  stop(): void {
    this.synth?.cancel();
    this.neural?.stop();
  }

  get speaking(): boolean {
    return (this.synth?.speaking ?? false) || (this.neural?.speaking ?? false);
  }
}

/** Approximate time a screen reader takes to read text, so sequences (the tutorial) can pace themselves. */
function estimate(text: string, rate: number): Promise<void> {
  return new Promise((r) => setTimeout(r, Math.max(1200, (text.length * 65) / rate)));
}

/** Trim decorative phrasing and fit <= 40 characters for single-line refreshable Braille cells. */
export function compactForBraille(text: string, maxLen = 40): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}
