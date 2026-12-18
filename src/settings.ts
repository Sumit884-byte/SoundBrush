import type { AiProviderId, InteractionProfile, TactilePageSize } from './core/types.ts';

export type SpeechOutput = 'app' | 'screenreader' | 'both' | 'off';
export type VoiceEngine = 'kokoro' | 'system';
export type AudioOutputMode = 'headphones' | 'speaker';

export interface Settings {
  volume: number; // 0..1
  speechRate: number; // 0.5..2
  calm: boolean;
  vibration: boolean;
  /** Where spoken feedback goes: the app's own voice, the user's screen reader (aria-live), both, or off. */
  speechOutput: SpeechOutput;
  largeUI: boolean;
  showList: boolean;
  /** Snap every stroke to a clean shape when recognised. */
  snap: boolean;
  /** Ask for a name after each stroke. */
  askLabel: boolean;
  onboarded: boolean;
  /** App voice: Kokoro neural voice from the local server, or the system voice. */
  voiceEngine: VoiceEngine;
  kokoroVoice: string;
  /** Instrument confirmation sounds on buttons. */
  earcons: boolean;
  /** Visual art style for the canvas and PNG export. */
  artStyle: string;
  /** Sensory interaction profile: audio (default), silent visual, or deaf-blind braille/haptic. */
  profile: InteractionProfile;
  /** Speaker vs headphone stereo pan calibration. */
  audioOutput: AudioOutputMode;
  /** Preferred AI provider and model id. */
  aiProvider: AiProviderId;
  aiModel: string;
  /** Embosser paper preset for tactile SVG export. */
  tactilePageSize: TactilePageSize;
  /** Optional custom hex colour in silent visual mode. */
  customColor: string;
}

export const DEFAULT_SETTINGS: Settings = {
  volume: 0.6,
  speechRate: 1,
  calm: false,
  vibration: true,
  speechOutput: 'app',
  largeUI: false,
  showList: true,
  snap: false,
  askLabel: false,
  onboarded: false,
  voiceEngine: 'kokoro',
  kokoroVoice: 'af_heart',
  earcons: true,
  artStyle: 'plain',
  profile: 'audio',
  audioOutput: 'headphones',
  aiProvider: 'auto',
  aiModel: '',
  tactilePageSize: 'a4',
  customColor: '',
};

const KEY = 'soundbrush.settings.v1';

type Listener = (s: Settings, changed: (keyof Settings)[]) => void;

export class SettingsStore {
  private value: Settings;
  private listeners = new Set<Listener>();

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()) {
    this.value = { ...DEFAULT_SETTINGS, ...this.read() };
  }

  get current(): Readonly<Settings> {
    return this.value;
  }

  set(patch: Partial<Settings>): void {
    const changed = (Object.keys(patch) as (keyof Settings)[]).filter((k) => patch[k] !== this.value[k]);
    if (changed.length === 0) return;
    this.value = { ...this.value, ...patch };
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.value));
    } catch {
      /* storage full or blocked: settings still apply for this session */
    }
    for (const fn of this.listeners) fn(this.value, changed);
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private read(): Partial<Settings> {
    try {
      const raw = this.storage?.getItem(KEY);
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return {};
      // Only keep known keys with the right type.
      const out: Partial<Record<keyof Settings, unknown>> = {};
      for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
        const v = (parsed as Record<string, unknown>)[k];
        if (typeof v === typeof DEFAULT_SETTINGS[k]) out[k] = v;
      }
      return out as Partial<Settings>;
    } catch {
      return {};
    }
  }
}

export function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
