import { colorInfo } from '../core/colors.ts';
import { bboxCentre } from '../core/geometry.ts';
import type { ColorId, Point, Shape } from '../core/types.ts';
import { EARCONS, earconNotes, type EarconId } from './earcons.ts';
import { periodicWaveTables, renderStruck, VOICES, type StruckInstrument, type SustainedInstrument, type VoiceSpec } from './instruments.ts';
import { midiToHz, pointToVoice, SCALE, xToPan, yToMidi } from './mapping.ts';

export interface AudioOptions {
  volume: number; // 0..1
  calm: boolean;
  /** Instrument confirmation sounds on buttons. */
  earcons: boolean;
  /** Master audio enable flag (disabled in silent/braille profiles). */
  enabled: boolean;
  /** 'speaker' softens extreme stereo panning for built-in laptop/phone speakers. */
  speakerMode: 'headphones' | 'speaker';
}

interface Voice {
  osc: OscillatorNode;
  gain: GainNode;
  pan: StereoPannerNode;
  lfo: OscillatorNode | null;
  spec: VoiceSpec | null;
}

const CALM_SPEC: VoiceSpec = { harmonics: [1], attack: 0.05, release: 0.2, filterHz: 1200, level: 0.8 };

/**
 * All sound in the app: the colour instruments that sing while you draw,
 * one-shot notes, and the instrument earcons that confirm each button.
 *
 * The AudioContext is created lazily on the first user gesture (browsers block
 * audio before that). Calm mode turns every sound into a quiet sine tone while
 * keeping the same melodies, so meaning is never lost.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private voice: Voice | null = null;
  private opts: AudioOptions = { volume: 0.6, calm: false, earcons: true, enabled: true, speakerMode: 'headphones' };
  private waves = new Map<SustainedInstrument, PeriodicWave>();
  private samples = new Map<string, AudioBuffer>();

  get supported(): boolean {
    return typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window);
  }

  configure(opts: Partial<AudioOptions>): void {
    const wasEnabled = this.opts.enabled;
    this.opts = { ...this.opts, ...opts };
    if (!this.opts.enabled && wasEnabled) this.stopTone(true);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.masterLevel(), this.ctx.currentTime, 0.05);
  }

  get options(): AudioOptions {
    return this.opts;
  }

  /** Call from a user gesture to unlock audio. Safe to call repeatedly. */
  resume(): void {
    if (!this.opts.enabled) return;
    const ctx = this.ensure();
    if (ctx && ctx.state === 'suspended') void ctx.resume();
  }

  /** The shared context, for other modules that play audio (the Kokoro voice). */
  context(): AudioContext | null {
    return this.ensure();
  }

  /** Destination for speech: bypasses the instrument master so volume settings stay separate. */
  speechOutput(): AudioNode | null {
    return this.ensure()?.destination ?? null;
  }

  private masterLevel(): number {
    if (!this.opts.enabled) return 0;
    return this.opts.volume * (this.opts.calm ? 0.45 : 1);
  }

  private panValue(raw: number): number {
    return this.opts.speakerMode === 'speaker' ? raw * 0.55 : raw;
  }

  private ensure(): AudioContext | null {
    if (!this.opts.enabled) return null;
    if (this.ctx) return this.ctx;
    if (!this.supported) return null;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctor({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.gain.value = this.masterLevel();
    // A gentle compressor keeps overlapping sounds from clipping.
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(this.ctx.destination);
    return this.ctx;
  }

  private spec(color: ColorId): VoiceSpec {
    return this.opts.calm ? CALM_SPEC : VOICES[colorInfo(color).instrument];
  }

  private wave(ctx: AudioContext, color: ColorId): PeriodicWave | null {
    if (this.opts.calm) return null;
    const inst = colorInfo(color).instrument;
    let w = this.waves.get(inst);
    if (!w) {
      const { real, imag } = periodicWaveTables(VOICES[inst]);
      w = ctx.createPeriodicWave(real, imag);
      this.waves.set(inst, w);
    }
    return w;
  }

  /** Build an oscillator for a colour's instrument, with vibrato/tremolo wired in. */
  private instrumentVoice(ctx: AudioContext, color: ColorId, hz: number, pan: number): Voice {
    const spec = this.spec(color);
    const osc = ctx.createOscillator();
    const w = this.wave(ctx, color);
    if (w) osc.setPeriodicWave(w);
    else osc.type = 'sine';
    osc.frequency.value = hz;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = spec.filterHz;
    filter.Q.value = 0.6;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const panner = ctx.createStereoPanner();
    panner.pan.value = this.panValue(pan);
    osc.connect(filter).connect(gain).connect(panner).connect(this.master!);

    let lfo: OscillatorNode | null = null;
    if (spec.vibrato || spec.tremolo) {
      lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      if (spec.vibrato) {
        lfo.frequency.value = spec.vibrato.rate;
        depth.gain.value = hz * spec.vibrato.depth;
        lfo.connect(depth).connect(osc.frequency);
      } else if (spec.tremolo) {
        // Tremolo modulates a second gain stage so the envelope stays independent.
        lfo.frequency.value = spec.tremolo.rate;
        const trem = ctx.createGain();
        trem.gain.value = 1 - spec.tremolo.depth / 2;
        depth.gain.value = spec.tremolo.depth / 2;
        lfo.connect(depth).connect(trem.gain);
        filter.disconnect();
        filter.connect(trem).connect(gain);
      }
      lfo.start();
    }
    osc.start();
    return { osc, gain, pan: panner, lfo, spec };
  }

  // -------------------------------------------------------------------------
  // Continuous drawing tone: the colour's instrument
  // -------------------------------------------------------------------------

  startTone(p: Point, color: ColorId): void {
    if (!this.opts.enabled || this.opts.calm) return; // calm mode: only start/end plucks
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    this.stopTone(true);
    const { hz, pan } = pointToVoice(p);
    const v = this.instrumentVoice(ctx, color, hz * Math.pow(2, colorInfo(color).octave), pan);
    const spec = v.spec!;
    v.gain.gain.setTargetAtTime(spec.level * 0.32, ctx.currentTime, spec.attack / 3);
    this.voice = v;
  }

  /** Bend the drawing tone towards a guide: 0 = on the guide (pure), 1 = far off (muffled). */
  setGuideDistance(amount: number): void {
    if (!this.voice || !this.ctx || !this.voice.spec) return;
    const level = this.voice.spec.level * 0.32 * (1 - 0.6 * Math.min(1, Math.max(0, amount)));
    this.voice.gain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.05);
  }

  moveTone(p: Point, color: ColorId): void {
    if (!this.opts.enabled || !this.voice || !this.ctx) return;
    const { hz, pan } = pointToVoice(p);
    const t = this.ctx.currentTime;
    // Short glide between scale notes: musical, not zipper-y.
    this.voice.osc.frequency.setTargetAtTime(hz * Math.pow(2, colorInfo(color).octave), t, 0.02);
    this.voice.pan.pan.setTargetAtTime(this.panValue(pan), t, 0.03);
  }

  stopTone(immediate = false): void {
    const v = this.voice;
    if (!v || !this.ctx) return;
    this.voice = null;
    const t = this.ctx.currentTime;
    const release = immediate ? 0.01 : (v.spec?.release ?? 0.2);
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setTargetAtTime(0, t, release / 4);
    v.osc.stop(t + release + 0.1);
    v.lfo?.stop(t + release + 0.1);
  }

  // -------------------------------------------------------------------------
  // One-shot notes on a colour's instrument
  // -------------------------------------------------------------------------

  /** A short note on the colour's instrument. */
  instrumentNote(color: ColorId, hz: number, pan: number, duration: number, level: number, delay = 0): void {
    if (!this.opts.enabled) return;
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const v = this.instrumentVoice(ctx, color, hz, pan);
    const spec = v.spec!;
    const t = ctx.currentTime + delay;
    v.gain.gain.setValueAtTime(0, t);
    v.gain.gain.linearRampToValueAtTime(spec.level * level, t + Math.min(spec.attack, duration / 2));
    v.gain.gain.setTargetAtTime(0, t + duration * 0.6, spec.release / 3);
    const end = t + duration + spec.release + 0.1;
    v.osc.stop(end);
    v.lfo?.stop(end);
  }

  /** Pen-down / pen-up: a short note; pen-up adds a lower second note so start and end differ. */
  pluck(p: Point, color: ColorId, opts: { up?: boolean } = {}): void {
    if (!this.opts.enabled) return;
    const { hz, pan } = pointToVoice(p);
    const f = hz * Math.pow(2, colorInfo(color).octave);
    this.instrumentNote(color, f, pan, 0.18, 0.5);
    if (opts.up) this.instrumentNote(color, f * 0.75, pan, 0.22, 0.3, 0.08);
  }

  /** The shape's own voice, used in explore mode and the shape list. */
  shapeTone(p: Point, color: ColorId, duration = 0.35): void {
    if (!this.opts.enabled) return;
    const { hz, pan } = pointToVoice(p);
    this.instrumentNote(color, hz * Math.pow(2, colorInfo(color).octave), pan, duration, 0.55);
  }

  /** A colour button's confirmation: two rising notes on its instrument. */
  previewColor(color: ColorId): void {
    if (!this.opts.enabled) return;
    const base = midiToHz(SCALE[7]) * Math.pow(2, colorInfo(color).octave);
    this.instrumentNote(color, base, 0, 0.22, 0.5);
    this.instrumentNote(color, base * 1.5, 0, 0.3, 0.45, 0.14);
  }

  /**
   * Left-to-right spatial audio scan across all shapes in the scene.
   * Each shape voices its colour instrument at its centre pitch and stereo pan,
   * while invoking `onHighlight` so visual/braille users see each scanned shape.
   */
  scanScene(
    shapes: readonly Shape[],
    onHighlight?: (shape: Shape, index: number) => void,
    onDone?: () => void,
  ): () => void {
    if (shapes.length === 0) {
      onDone?.();
      return () => {};
    }
    const sorted = [...shapes].sort((a, b) => bboxCentre(a.bbox).x - bboxCentre(b.bbox).x);
    const timers: ReturnType<typeof setTimeout>[] = [];
    const stepMs = 460;
    sorted.forEach((s, i) => {
      timers.push(
        setTimeout(() => {
          const centre = bboxCentre(s.bbox);
          this.shapeTone(centre, s.color, 0.38);
          onHighlight?.(s, i);
        }, i * stepMs),
      );
    });
    timers.push(setTimeout(() => onDone?.(), sorted.length * stepMs + 120));
    return () => timers.forEach(clearTimeout);
  }

  /**
   * Sound tracing: play a path as a continuous note that follows it (pitch =
   * height, pan = left/right), so a guide shape can be heard before drawing.
   * Returns the duration in seconds.
   */
  trace(points: Point[], color: ColorId, seconds = 2.2): number {
    if (!this.opts.enabled) return 0;
    const ctx = this.ensure();
    if (!ctx || !this.master || points.length < 2) return 0;
    const octave = Math.pow(2, colorInfo(color).octave);
    const first = pointToVoice(points[0]);
    const v = this.instrumentVoice(ctx, color, first.hz * octave, first.pan);
    const spec = v.spec!;
    const t0 = ctx.currentTime + 0.05;
    v.gain.gain.setValueAtTime(0, t0);
    v.gain.gain.linearRampToValueAtTime(spec.level * 0.4, t0 + 0.08);
    points.forEach((p, i) => {
      const t = t0 + (i / (points.length - 1)) * seconds;
      const { hz, pan } = pointToVoice(p);
      v.osc.frequency.setTargetAtTime(hz * octave, t, 0.015);
      v.pan.pan.setTargetAtTime(this.panValue(pan), t, 0.02);
    });
    v.gain.gain.setTargetAtTime(0, t0 + seconds, 0.06);
    v.osc.stop(t0 + seconds + 0.4);
    v.lfo?.stop(t0 + seconds + 0.4);
    return seconds;
  }

  // -------------------------------------------------------------------------
  // Earcons
  // -------------------------------------------------------------------------

  private sample(inst: StruckInstrument, midi: number): AudioBuffer | null {
    const ctx = this.ensure();
    if (!ctx) return null;
    const key = `${inst}:${midi}`;
    let buf = this.samples.get(key);
    if (!buf) {
      const data = renderStruck(inst, midiToHz(midi), ctx.sampleRate);
      buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
      buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      this.samples.set(key, buf);
    }
    return buf;
  }

  private playSample(buf: AudioBuffer, level: number, pan = 0, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = level;
    const panner = ctx.createStereoPanner();
    panner.pan.value = this.panValue(pan);
    src.connect(gain).connect(panner).connect(this.master);
    src.start(ctx.currentTime + delay);
  }

  /** Play a button's instrument confirmation (see earcons.ts for the grammar). */
  earcon(id: EarconId): void {
    if (!this.opts.enabled || !this.opts.earcons) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const e = EARCONS[id];
    for (const n of earconNotes(e)) {
      if (this.opts.calm) {
        this.note(midiToHz(n.midi), 0, 'sine', 1500, 0.3, 0.3, n.at);
        continue;
      }
      const buf = this.sample(e.instrument, n.midi);
      if (buf) this.playSample(buf, e.instrument === 'tom' ? 0.6 : 0.42, 0, n.at);
    }
  }

  /** Render the earcon samples ahead of time so the first press has no delay. */
  warmUp(): void {
    if (!this.opts.enabled || !this.ctx) return;
    const todo = Object.values(EARCONS).flatMap((e) => earconNotes(e).map((n) => [e.instrument, n.midi] as const));
    const step = () => {
      const next = todo.shift();
      if (!next) return;
      this.sample(next[0], next[1]);
      setTimeout(step, 0); // yield between renders to keep the UI responsive
    };
    step();
  }

  /**
   * Lesson beacon: a short kalimba ping at a point of the guide, on the same
   * pitch-for-height and pan-for-left/right map as the drawing tone. Higher than
   * your tone means the guide is above you; louder in one ear means that side.
   */
  beacon(p: Point): void {
    if (!this.opts.enabled) return;
    const buf = this.sample('kalimba', yToMidi(p.y));
    if (buf) this.playSample(buf, this.opts.calm ? 0.18 : 0.3, xToPan(p.x));
  }

  /** Short, quiet tick near canvas edges. */
  tick(pan = 0): void {
    if (!this.opts.enabled) return;
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const buf = this.sample('woodblock', 96);
    if (buf) this.playSample(buf, this.opts.calm ? 0.08 : 0.16, pan);
  }

  /** Success / snapped / saved. */
  chime(): void {
    this.earcon('success');
  }

  /** Error / nothing to do. */
  thud(): void {
    this.earcon('blocked');
  }

  private note(hz: number, pan: number, wave: OscillatorType, filterHz: number, duration: number, level: number, delay = 0): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.frequency.value = hz;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterHz;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    osc.connect(filter).connect(gain).connect(panner).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }
}
