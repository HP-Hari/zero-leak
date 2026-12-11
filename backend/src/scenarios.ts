/**
 * Synthetic telemetry generator.
 * One "network tick" appends one reading per segment at the same timestamp. Each segment
 * follows its own scenario (normal / gradual / burst / sensor_fault), and leak flow is
 * propagated upstream so junction mass balance stays physically consistent.
 */
import { CHILDREN, NORMAL_GAP } from './topology.js';
import type { Scenario, SegmentRow } from './types.js';

export const STEP_MS = 5 * 60 * 1000;

/** Acoustic correlator delay (ms) observed when a segment leaks: fixes the leak location. */
export const LEAK_DELAY_MS: Record<string, number> = {
  S1: 120,
  S2: 100, // 480 m → dig ≈ 180 m from V2
  S3: 250, // 520 m → dig ≈ 110 m from V3
  S4: 150, // 550 m → dig ≈ 185 m from V4
  S5: 80,
  S6: 190, // 600 m → dig ≈ 186 m from V6
};

/* Deterministic PRNG (mulberry32) so seeded demo data is reproducible. */
let rngState = 20261211;
export function reseed(seed = 20261211) {
  rngState = seed >>> 0;
}
function rand(): number {
  rngState = (rngState + 0x6d2b79f5) >>> 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** Approx. Gaussian noise via sum of uniforms, clipped to ±2.5σ. */
function noise(sd: number): number {
  const z = (rand() + rand() + rand() + rand() - 2) * Math.sqrt(3);
  return Math.max(-2.5, Math.min(2.5, z)) * sd;
}

/** Gradual-leak intensity curve: fast at first, then slowing (≈ score 40 / 63 / 77 after 1/2/3 clicks). */
export const gradualIntensity = (step: number) => Math.min(1, 0.28 * Math.pow(Math.max(0, step), 0.4));
export const stepForIntensity = (g: number) => Math.round(Math.pow(g / 0.28, 2.5));

/** g = intensity where 1.0 ≈ a leak score of 100. */
export interface LeakProfile {
  pressureDrop: number;
  flowMismatch: number;
  vibrationRise: number;
  delayMs: number;
}

const NONE: LeakProfile = { pressureDrop: 0, flowMismatch: 0, vibrationRise: 0, delayMs: 0 };

export function gradualProfile(segId: string, g: number): LeakProfile {
  return { pressureDrop: 0.25 * g, flowMismatch: 0.2 * g, vibrationRise: 0.6 * g, delayMs: g > 0.15 ? LEAK_DELAY_MS[segId] : 0 };
}

export function profileFor(seg: SegmentRow, scenario: Scenario, step: number): LeakProfile {
  switch (scenario) {
    case 'gradual':
      return gradualProfile(seg.id, gradualIntensity(step));
    case 'burst':
      // Spec: pressure −28 %, ~42 L/s loss on a 130 L/s main (≈32 %), vibration to ~58 dB.
      return { pressureDrop: 0.28, flowMismatch: 0.32, vibrationRise: 2.2, delayMs: LEAK_DELAY_MS[seg.id] };
    case 'sensor_fault':
      // Transducer drift: pressure reads low, but hydraulics and acoustics are untouched.
      return { ...NONE, pressureDrop: Math.min(0.24, 0.06 * step) };
    default:
      return NONE;
  }
}

/** Leak flow (L/s) that yields the requested flow-mismatch ratio on top of the normal meter gap. */
function leakLps(baseFlow: number, mismatch: number): number {
  if (mismatch <= NORMAL_GAP) return 0;
  return (baseFlow * (mismatch - NORMAL_GAP)) / (1 - mismatch);
}

export interface NewReading {
  segment_id: string;
  timestamp: string;
  pressure: number;
  flow_in: number;
  flow_out: number;
  vibration: number;
  acoustic_delay_ms: number;
}

/** Build one reading per segment for a single timestamp, given each segment's leak profile. */
export function networkReadings(
  segments: SegmentRow[],
  profiles: Record<string, LeakProfile>,
  timestamp: Date,
): NewReading[] {
  const own: Record<string, number> = {};
  for (const s of segments) own[s.id] = leakLps(s.baseline_flow, profiles[s.id]?.flowMismatch ?? 0);
  const subtreeLeak = (id: string): number => (CHILDREN[id] ?? []).reduce((acc, c) => acc + own[c] + subtreeLeak(c), 0);

  // Gentle diurnal demand swing shared by the whole network (±2 %).
  const hour = timestamp.getUTCHours() + timestamp.getUTCMinutes() / 60;
  const diurnal = 1 + 0.02 * Math.sin(((hour - 6) / 24) * 2 * Math.PI);

  return segments.map((s) => {
    const p = profiles[s.id] ?? NONE;
    const downstream = subtreeLeak(s.id);
    const flowIn = s.baseline_flow * diurnal + own[s.id] + downstream + noise(0.5);
    const flowOut = s.baseline_flow * diurnal * (1 - NORMAL_GAP) + downstream + noise(0.5);
    return {
      segment_id: s.id,
      timestamp: timestamp.toISOString(),
      pressure: r3(s.baseline_pressure * (1 - p.pressureDrop) + noise(0.03)),
      flow_in: r2(Math.max(0, flowIn)),
      flow_out: r2(Math.max(0, flowOut)),
      vibration: r2(Math.max(0, s.baseline_vibration * (1 + p.vibrationRise) + noise(0.45))),
      acoustic_delay_ms: p.delayMs > 0 ? r2(p.delayMs + noise(2)) : 0,
    };
  });
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
