/**
 * Zero Leak signal-processing pipeline.
 * Pure, deterministic functions: no I/O, no hidden labels. Everything a segment's
 * severity depends on is computed from its readings and calibrated baselines.
 */
import type { Features, ReadingRow, SegmentRow, Severity, Smoothed } from './types.js';

export const SMA_WINDOW = 5;

/** Critical thresholds and domain weights (spec §4, step 3). */
export const THRESHOLDS = { pressure: 0.25, flow: 0.2, vibration: 0.6 } as const;
export const WEIGHTS = { pressure: 0.35, flow: 0.4, vibration: 0.25 } as const;

/** Severity bands. */
export const GRADUAL_MIN = 35;
export const CRITICAL_MIN = 70;
/** A burst is a rise of at least this many score points … */
export const BURST_JUMP = 40;
/** … within this many consecutive readings. */
export const BURST_WINDOW = 3;

/** Flow gap tolerated as metering error before it counts as water loss. */
export const METER_TOLERANCE = 0.01;
/** Speed of sound in a water-filled pipe used by the acoustic correlator (m/s). */
export const WAVE_SPEED_MPS = 1200;
/** Readings are 5 minutes apart → 12 per hour. */
export const STEPS_PER_HOUR = 12;

/* ------------------------------------------------------------------ */
/* Step 1 — Simple moving average                                      */
/* ------------------------------------------------------------------ */

/** Trailing SMA of the readings ending at index `idx` (window = min(5, idx + 1)). */
export function smoothedAt(readings: ReadingRow[], idx: number): Smoothed {
  const start = Math.max(0, idx - SMA_WINDOW + 1);
  const win = readings.slice(start, idx + 1);
  const n = win.length;
  const mean = (k: keyof ReadingRow) => win.reduce((s, r) => s + (r[k] as number), 0) / n;
  const delays = win.map((r) => r.acoustic_delay_ms).filter((d) => d > 0);
  return {
    pressure: mean('pressure'),
    flow_in: mean('flow_in'),
    flow_out: mean('flow_out'),
    vibration: mean('vibration'),
    acoustic_delay_ms: delays.length ? delays.reduce((a, b) => a + b, 0) / delays.length : 0,
  };
}

/* ------------------------------------------------------------------ */
/* Step 2 — Normalised positive deviations                              */
/* ------------------------------------------------------------------ */

export function computeFeatures(seg: Pick<SegmentRow, 'baseline_pressure' | 'baseline_vibration'>, sm: Smoothed): Features {
  return {
    pressureDropPct: Math.max(0, (seg.baseline_pressure - sm.pressure) / seg.baseline_pressure),
    flowMismatchPct: sm.flow_in > 0 ? Math.max(0, (sm.flow_in - sm.flow_out) / sm.flow_in) : 0,
    vibrationRisePct: Math.max(0, (sm.vibration - seg.baseline_vibration) / seg.baseline_vibration),
  };
}

/* ------------------------------------------------------------------ */
/* Step 3 — Weighted leak-likelihood score                              */
/* ------------------------------------------------------------------ */

export function leakScore(f: Features): number {
  const raw =
    WEIGHTS.pressure * (f.pressureDropPct / THRESHOLDS.pressure) +
    WEIGHTS.flow * (f.flowMismatchPct / THRESHOLDS.flow) +
    WEIGHTS.vibration * (f.vibrationRisePct / THRESHOLDS.vibration);
  return Math.round(Math.min(100, 100 * raw));
}

/** Score at every index, using the rolling SMA (for charts, burst detection and trends). */
export function scoreHistory(seg: SegmentRow, readings: ReadingRow[]): number[] {
  return readings.map((_, i) => leakScore(computeFeatures(seg, smoothedAt(readings, i))));
}

/* ------------------------------------------------------------------ */
/* Step 4 — Classification                                              */
/* ------------------------------------------------------------------ */

/**
 * Hydraulic-acoustic cross-check: a large pressure drop with no flow loss and no
 * acoustic signature is physically inconsistent with a leak → suspect the transducer.
 */
export function isSensorFault(f: Features): boolean {
  return f.pressureDropPct > 0.15 && f.flowMismatchPct < 0.03 && f.vibrationRisePct < 0.15;
}

/**
 * Was the current alert episode (the trailing run of scores ≥ GRADUAL_MIN) started by a
 * sudden jump? True when, anywhere in the episode, the score rose ≥ BURST_JUMP points
 * over BURST_WINDOW readings.
 */
export function episodeHadSuddenOnset(history: number[]): boolean {
  if (history.length === 0) return false;
  let start = history.length - 1;
  while (start > 0 && history[start - 1] >= GRADUAL_MIN) start--;
  for (let i = start; i < history.length; i++) {
    const j = Math.max(0, i - BURST_WINDOW);
    if (history[i] - history[j] >= BURST_JUMP) return true;
  }
  return false;
}

export function classify(score: number, f: Features, history: number[]): Severity {
  if (isSensorFault(f)) return 'SENSOR_FAULT';
  if (score < GRADUAL_MIN) return 'NORMAL';
  if (score < CRITICAL_MIN) return 'GRADUAL_LEAK';
  return episodeHadSuddenOnset(history) ? 'SUDDEN_BURST' : 'CRITICAL_LEAK';
}

/** Root-cause signal explainer (exact strings from spec §4). */
export function explain(
  seg: Pick<SegmentRow, 'baseline_pressure' | 'baseline_vibration'>,
  sm: Smoothed,
  f: Features,
): string[] {
  const reasons: string[] = [];
  if (isSensorFault(f)) {
    reasons.push('Hydraulic-acoustic mismatch: Pressure sensor drift suspected (flow & vibration normal)');
  }
  if (f.pressureDropPct >= 0.05) {
    reasons.push(`Pressure drop: -${(f.pressureDropPct * 100).toFixed(1)}% below ${seg.baseline_pressure} bar baseline`);
  }
  if (f.flowMismatchPct >= 0.03) {
    reasons.push(
      `Flow mismatch: ${(sm.flow_in - sm.flow_out).toFixed(1)} L/s unaccounted loss (${(f.flowMismatchPct * 100).toFixed(1)}%)`,
    );
  }
  if (f.vibrationRisePct >= 0.15) {
    reasons.push(`Acoustic vibration spike: +${(f.vibrationRisePct * 100).toFixed(0)}% above ${seg.baseline_vibration} dB baseline`);
  }
  if (reasons.length === 0) reasons.push('All hydraulic and acoustic signals within normal operating tolerances');
  return reasons;
}

/** Water lost in L/hr: the flow gap beyond the metering tolerance. */
export function estimatedLossLph(sm: Smoothed): number {
  const excess = sm.flow_in - sm.flow_out - METER_TOLERANCE * sm.flow_in;
  return Math.max(0, Math.round(excess * 3600));
}

/**
 * Acoustic leak pinpointing (two-sensor cross-correlation).
 * Δt = arrival-time difference between the far and near sensor; the leak sits at
 * (L − v·Δt) / 2 from the upstream sensor.
 */
export function digDistanceMeters(lengthMeters: number, smaAcousticDelayMs: number): number {
  return Math.round(
    Math.max(0, Math.min(lengthMeters, (lengthMeters - WAVE_SPEED_MPS * (smaAcousticDelayMs / 1000)) / 2)),
  );
}

/** Least-squares slope of y over x = 0..n-1. */
export function linearSlope(ys: number[]): number {
  const n = ys.length;
  if (n < 2) return 0;
  const xMean = (n - 1) / 2;
  const yMean = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  ys.forEach((y, x) => {
    num += (x - xMean) * (y - yMean);
    den += (x - xMean) ** 2;
  });
  return num / den;
}

/** Hours until a gradual leak crosses the critical band, from the trend of the last 10 scores. */
export function hoursToCritical(history: number[], score: number): number | null {
  const slopePerHour = linearSlope(history.slice(-10)) * STEPS_PER_HOUR;
  return slopePerHour > 0.5 ? Math.max(0.5, Number(((CRITICAL_MIN - score) / slopePerHour).toFixed(1))) : null;
}

/* ------------------------------------------------------------------ */
/* Full evaluation of one segment                                        */
/* ------------------------------------------------------------------ */

export const LEAK_SEVERITIES: Severity[] = ['GRADUAL_LEAK', 'CRITICAL_LEAK', 'SUDDEN_BURST'];

export interface Evaluation {
  latestRaw: ReadingRow | null;
  smoothed: Smoothed | null;
  features: Features;
  leakScore: number;
  severity: Severity;
  reasons: string[];
  estimatedLossLph: number;
  digDistanceMeters: number | null;
  digHint: string | null;
  hoursToCritical: number | null;
  scoreHistory: number[];
}

export function evaluateSegment(seg: SegmentRow, readings: ReadingRow[]): Evaluation {
  if (readings.length === 0) {
    return {
      latestRaw: null,
      smoothed: null,
      features: { pressureDropPct: 0, flowMismatchPct: 0, vibrationRisePct: 0 },
      leakScore: 0,
      severity: 'NORMAL',
      reasons: ['No readings received yet'],
      estimatedLossLph: 0,
      digDistanceMeters: null,
      digHint: null,
      hoursToCritical: null,
      scoreHistory: [],
    };
  }
  const sm = smoothedAt(readings, readings.length - 1);
  const f = computeFeatures(seg, sm);
  const history = scoreHistory(seg, readings);
  const score = history[history.length - 1];
  const severity = classify(score, f, history);
  const isLeak = LEAK_SEVERITIES.includes(severity);
  const dig = isLeak && sm.acoustic_delay_ms > 0 ? digDistanceMeters(seg.length_meters, sm.acoustic_delay_ms) : null;

  return {
    latestRaw: readings[readings.length - 1],
    smoothed: {
      pressure: Number(sm.pressure.toFixed(3)),
      flow_in: Number(sm.flow_in.toFixed(2)),
      flow_out: Number(sm.flow_out.toFixed(2)),
      vibration: Number(sm.vibration.toFixed(2)),
      acoustic_delay_ms: Number(sm.acoustic_delay_ms.toFixed(1)),
    },
    features: {
      pressureDropPct: Number(f.pressureDropPct.toFixed(4)),
      flowMismatchPct: Number(f.flowMismatchPct.toFixed(4)),
      vibrationRisePct: Number(f.vibrationRisePct.toFixed(4)),
    },
    leakScore: score,
    severity,
    reasons: explain(seg, sm, f),
    estimatedLossLph: isLeak ? estimatedLossLph(sm) : 0,
    digDistanceMeters: dig,
    digHint: dig === null ? null : `Dig at ${dig}m from ${seg.upstream_valve}`,
    hoursToCritical: severity === 'GRADUAL_LEAK' ? hoursToCritical(history, score) : null,
    scoreHistory: history,
  };
}
