/**
 * Debounces the per-tick ML verdict so the UI only changes when something has really changed.
 * - Probabilities are smoothed with an exponential moving average.
 * - A new label must win for HOLD consecutive ticks (1 s) before it is shown;
 *   a burst only needs BURST_HOLD ticks because it is urgent.
 */
import { CLASSES, type MlClass } from './physics';

export const HOLD = 4;
export const BURST_HOLD = 2;
const ALPHA = 0.35;

export interface StableVerdict {
  label: MlClass;
  probabilities: number[];
  confidence: number;
  /** Probability that something is wrong (1 − P(normal)). */
  risk: number;
  /** Tick at which the current label was first shown. */
  since: number;
}

export class VerdictStabilizer {
  private smooth: number[] | null = null;
  private shown: MlClass = 'NORMAL';
  private since = 0;
  private candidate: MlClass | null = null;
  private streak = 0;

  reset() {
    this.smooth = null;
    this.shown = 'NORMAL';
    this.candidate = null;
    this.streak = 0;
  }

  update(raw: number[], tick: number): StableVerdict {
    this.smooth = this.smooth ? this.smooth.map((p, i) => p + ALPHA * (raw[i] - p)) : [...raw];
    const s = this.smooth;
    const top = CLASSES[s.indexOf(Math.max(...s))];
    if (top === this.shown) {
      this.candidate = null;
      this.streak = 0;
    } else {
      this.streak = top === this.candidate ? this.streak + 1 : 1;
      this.candidate = top;
      if (this.streak >= (top === 'SUDDEN_BURST' ? BURST_HOLD : HOLD)) {
        this.shown = top;
        this.since = tick;
        this.candidate = null;
        this.streak = 0;
      }
    }
    const i = CLASSES.indexOf(this.shown);
    return {
      label: this.shown,
      probabilities: s,
      confidence: Math.min(1, s[i]),
      risk: Math.min(1, Math.max(0, 1 - s[0])),
      since: this.since,
    };
  }
}

/** Urgency tier for ordering the inspection queue. */
export const URGENCY: Record<MlClass, number> = { SUDDEN_BURST: 3, GRADUAL_LEAK: 2, SENSOR_FAULT: 1, NORMAL: 0 };

/**
 * Stable queue order for abnormal segments: most urgent tier first, then the alert that
 * started earliest. Scores are not used, so live noise never reshuffles the list.
 */
export function alertOrder<T extends { label: MlClass; since: number; id: string }>(rows: T[]): T[] {
  return rows.filter((r) => r.label !== 'NORMAL').sort((a, b) => URGENCY[b.label] - URGENCY[a.label] || a.since - b.since || a.id.localeCompare(b.id));
}
