import type { AttemptRecord } from '../core/types.ts';
import { safeStorage } from '../settings.ts';
import { idbGet, idbSet } from './idb.ts';

const KEY = 'soundbrush.progress.v1';
const MAX_ATTEMPTS = 100;

type KV = Pick<Storage, 'getItem' | 'setItem'>;

export interface PracticeRecommendation {
  focus: string;
  suggestedLesson: string;
  reason: string;
}

/**
 * Tracks guided lesson attempts and qualitative growth areas locally.
 * Avoids numerical grading; surfaces helpful next-step practice ideas.
 */
export class ProgressStore {
  private cached: AttemptRecord[] | null = null;

  constructor(private readonly storage: KV | null = safeStorage()) {
    void this.hydrateFromIdb();
  }

  private async hydrateFromIdb(): Promise<void> {
    const idb = await idbGet<AttemptRecord[]>(KEY);
    if (Array.isArray(idb) && idb.length > (this.cached?.length ?? 0)) {
      this.cached = idb;
      try {
        this.storage?.setItem(KEY, JSON.stringify(idb));
      } catch {
        /* ignore quota errors */
      }
    }
  }

  list(): AttemptRecord[] {
    if (this.cached) return this.cached;
    try {
      const raw = this.storage?.getItem(KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      this.cached = Array.isArray(parsed) ? parsed.filter(isAttemptRecord) : [];
    } catch {
      this.cached = [];
    }
    return this.cached;
  }

  record(entry: Omit<AttemptRecord, 'id' | 'timestamp'>): AttemptRecord {
    const rec: AttemptRecord = {
      ...entry,
      id: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
    };
    const next = [rec, ...this.list()].slice(0, MAX_ATTEMPTS);
    this.cached = next;
    try {
      this.storage?.setItem(KEY, JSON.stringify(next));
    } catch {
      /* ignore quota */
    }
    void idbSet(KEY, next);
    return rec;
  }

  completedTitles(): string[] {
    return [...new Set(this.list().filter((a) => a.completed).map((a) => a.lessonTitle))];
  }

  /** Recommend a next practice activity from recent qualitative observations. */
  recommendNext(availableFundamentals: string[], availableSubjects: string[]): PracticeRecommendation {
    const attempts = this.list();
    if (attempts.length === 0) {
      return {
        focus: 'Getting started',
        suggestedLesson: availableFundamentals[0] ?? 'Line & Shape Control',
        reason: 'Start with basic lines and closed shapes to build confidence.',
      };
    }
    const recentObs = attempts.slice(0, 6).flatMap((a) => a.observations);
    const counts = new Map<string, number>();
    for (const o of recentObs) counts.set(o, (counts.get(o) ?? 0) + 1);

    if ((counts.get('open-shape') ?? 0) >= 2) {
      return {
        focus: 'Closing shapes',
        suggestedLesson: 'Closed Shapes & Loops',
        reason: 'Recent strokes left small openings; practising closed loops helps shapes hold fills.',
      };
    }
    if ((counts.get('drift') ?? 0) >= 2) {
      return {
        focus: 'Placement & alignment',
        suggestedLesson: 'Connecting Parts',
        reason: 'Practising how parts anchor together makes multi-part scenes easier to place.',
      };
    }
    const done = new Set(this.completedTitles().map((t) => t.toLowerCase()));
    const nextFund = availableFundamentals.find((t) => !done.has(t.toLowerCase()));
    if (nextFund) {
      return {
        focus: 'Drawing fundamentals',
        suggestedLesson: nextFund,
        reason: 'Builds core control for proportions, placement, or overlapping depth.',
      };
    }
    const nextSubj = availableSubjects.find((t) => !done.has(t.toLowerCase()));
    return {
      focus: 'New subject',
      suggestedLesson: nextSubj ?? availableSubjects[0] ?? 'House',
      reason: 'Apply your skills to a fresh multi-part drawing.',
    };
  }
}

function isAttemptRecord(x: unknown): x is AttemptRecord {
  if (!x || typeof x !== 'object') return false;
  const r = x as Record<string, unknown>;
  return typeof r.id === 'string' && typeof r.lessonTitle === 'string' && typeof r.timestamp === 'number';
}
