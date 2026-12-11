/**
 * Zero Leak Lab — deterministic hydraulic / acoustic model and formula engine.
 * Shared by the live simulation (frontend) and the ML dataset generator (backend),
 * so the model is trained on exactly the physics it is compared against.
 */

/* ------------------------------------------------------------------ constants */

export const WAVE_SPEED = 1200; // m/s, acoustic wave speed along a ductile-iron main
export const BASE_VIBRATION = 18; // dB, quiet pipe
export const SMA_N = 5;
export const W_P = 0.35;
export const W_Q = 0.4;
export const W_V = 0.25;
export const T_P = 0.25; // critical pressure drop
export const T_Q = 0.2; // critical flow mismatch
export const T_V = 0.6; // critical vibration rise
export const TICK_SECONDS = 0.25; // one sensor sample every 250 ms

export const CLASSES = ['NORMAL', 'GRADUAL_LEAK', 'SUDDEN_BURST', 'SENSOR_FAULT'] as const;
export type MlClass = (typeof CLASSES)[number];
export type PhysicsClass = MlClass | 'CRITICAL_LEAK';

export const FEATURE_NAMES = ['pressureDropPct', 'flowMismatchPct', 'vibrationRisePct', 'scoreJump3', 'signalVariance', 'acousticDelayMs'] as const;

/* ------------------------------------------------------------------ inputs */

export interface PipeParams {
  /** Pipe length between sensor A (0 m) and sensor B (L m). */
  length: number;
  /** Pump discharge pressure, bar. */
  inletPressure: number;
  /** Breach position measured from sensor A, m. */
  breachPos: number;
  /** Breach opening, 0–1. */
  breachSize: number;
  /** Sensor noise multiplier σ (0 = ideal sensors). */
  noise: number;
  /** Pressure-transducer drift at station B, fraction (0 = healthy, 0.22 = reads 22 % low). */
  drift: number;
}

export const DEFAULT_PARAMS: PipeParams = { length: 500, inletPressure: 4.5, breachPos: 185, breachSize: 0, noise: 1, drift: 0 };

/** Healthy operating point for a given pump pressure. */
export function baseline(p: Pick<PipeParams, 'inletPressure'>) {
  return {
    pressureB: p.inletPressure * 0.94, // friction loss along the main
    flow: 120 * Math.sqrt(p.inletPressure / 4.5), // L/s
    vibration: BASE_VIBRATION,
  };
}

/** Noise-free physical state of the pipe (what the fluid is actually doing). */
export function trueState(p: PipeParams) {
  const b = baseline(p);
  const s = Math.max(0, Math.min(1, p.breachSize));
  const leak = 0.45 * Math.pow(s, 1.3) * b.flow; // L/s escaping through the breach (orifice-like)
  const x = Math.max(0, Math.min(p.length, p.breachPos));
  return {
    leakFlow: leak,
    flowIn: b.flow + 0.4 * leak, // pump delivers a little more when the line is breached
    flowOut: b.flow - 0.6 * leak,
    pressureA: p.inletPressure * 0.985 * (1 - 0.12 * Math.pow(s, 1.2)),
    pressureB: b.pressureB * (1 - 0.45 * Math.pow(s, 1.2)),
    vibration: b.vibration * (1 + 1.6 * Math.pow(s, 1.1)),
    /** Arrival-time difference t_B − t_A of the leak noise, ms (0 when there is no leak source). */
    delayMs: s > 0.02 ? ((p.length - 2 * x) / WAVE_SPEED) * 1000 : 0,
  };
}

/* ------------------------------------------------------------------ sensors */

export interface Reading {
  pressureA: number;
  pressureB: number;
  flowIn: number;
  flowOut: number;
  vibration: number;
  delayMs: number;
}

export type Rng = () => number;

/** Seeded PRNG (mulberry32) — deterministic datasets and reproducible demos. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussian(rng: Rng): number {
  const u = Math.max(1e-12, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** One noisy sample from the field instruments (station B's transducer may drift). */
export function sampleSensors(p: PipeParams, rng: Rng): Reading {
  const t = trueState(p);
  const n = p.noise;
  return {
    pressureA: t.pressureA + gaussian(rng) * 0.04 * n,
    pressureB: t.pressureB * (1 - p.drift) + gaussian(rng) * 0.04 * n,
    flowIn: t.flowIn + gaussian(rng) * 0.9 * n,
    flowOut: t.flowOut + gaussian(rng) * 0.9 * n,
    vibration: t.vibration + gaussian(rng) * 0.9 * n,
    delayMs: t.delayMs !== 0 ? t.delayMs + gaussian(rng) * 1.5 * n : 0,
  };
}

/* ------------------------------------------------------------------ formula engine */

export interface Evaluation {
  sma: Reading;
  pressureDropPct: number;
  flowMismatchPct: number;
  vibrationRisePct: number;
  score: number;
  scoreJump3: number;
  /** Largest 3-sample jump since the current alert episode began (score ≥ 35). */
  episodeJump: number;
  signalVariance: number;
  acousticDelayMs: number;
  /** Distance from sensor A computed from the measured Δt, m (null when no acoustic source). */
  pinpoint: number | null;
  label: PhysicsClass;
  features: number[];
  reasons: string[];
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Streaming engine: push one reading per tick, read back the full evaluation. */
export class FormulaEngine {
  private readings: Reading[] = [];
  private scores: number[] = [];
  private episodeJump = 0;
  constructor(private params: () => PipeParams) {}

  reset() {
    this.readings = [];
    this.scores = [];
    this.episodeJump = 0;
  }

  get history(): readonly Reading[] {
    return this.readings;
  }

  push(r: Reading): Evaluation {
    this.readings.push(r);
    if (this.readings.length > 400) this.readings.shift();
    const p = this.params();
    const b = baseline(p);
    const win = this.readings.slice(-SMA_N);

    const delays = win.map((x) => x.delayMs).filter((d) => d !== 0);
    const sma: Reading = {
      pressureA: mean(win.map((x) => x.pressureA)),
      pressureB: mean(win.map((x) => x.pressureB)),
      flowIn: mean(win.map((x) => x.flowIn)),
      flowOut: mean(win.map((x) => x.flowOut)),
      vibration: mean(win.map((x) => x.vibration)),
      delayMs: delays.length >= 3 ? mean(delays) : 0,
    };

    const dP = Math.max(0, (b.pressureB - sma.pressureB) / b.pressureB);
    const dQ = sma.flowIn > 0 ? Math.max(0, (sma.flowIn - sma.flowOut) / sma.flowIn) : 0;
    const dV = Math.max(0, (sma.vibration - b.vibration) / b.vibration);
    const score = Math.round(Math.min(100, 100 * (W_P * (dP / T_P) + W_Q * (dQ / T_Q) + W_V * (dV / T_V))));

    this.scores.push(score);
    if (this.scores.length > 400) this.scores.shift();
    const k = this.scores.length;
    const jump3 = k > 3 ? score - this.scores[k - 4] : 0;
    if (score < 35) this.episodeJump = 0;
    else this.episodeJump = Math.max(this.episodeJump, jump3);

    const ratios = win.map((x) => x.pressureB / b.pressureB);
    const m = mean(ratios);
    const variance = (ratios.reduce((a, x) => a + (x - m) ** 2, 0) / ratios.length) * 1e4;

    let label: PhysicsClass;
    if (dP > 0.15 && dQ < 0.03 && dV < 0.15) label = 'SENSOR_FAULT';
    else if (score >= 70 && this.episodeJump >= 40) label = 'SUDDEN_BURST';
    else if (score >= 70) label = 'CRITICAL_LEAK';
    else if (score >= 35) label = 'GRADUAL_LEAK';
    else label = 'NORMAL';

    const pinpoint = sma.delayMs !== 0 ? Math.max(0, Math.min(p.length, (p.length - WAVE_SPEED * (sma.delayMs / 1000)) / 2)) : null;
    const acousticDelayMs = Math.abs(sma.delayMs);

    const reasons: string[] = [];
    if (label === 'SENSOR_FAULT') reasons.push('Pressure fell with no flow loss and no acoustic signature: transducer drift, not a leak');
    if (dP >= 0.05) reasons.push(`Pressure drop −${(dP * 100).toFixed(1)}% below ${b.pressureB.toFixed(2)} bar baseline`);
    if (dQ >= 0.03) reasons.push(`Flow mismatch ${(sma.flowIn - sma.flowOut).toFixed(1)} L/s unaccounted (${(dQ * 100).toFixed(1)}%)`);
    if (dV >= 0.15) reasons.push(`Acoustic vibration +${(dV * 100).toFixed(0)}% above ${b.vibration} dB`);
    if (label === 'SUDDEN_BURST') reasons.push(`Score jumped +${this.episodeJump} within 3 samples (derivative burst trigger)`);
    if (!reasons.length) reasons.push('All hydraulic and acoustic signals within tolerance');

    const ev = {
      sma,
      pressureDropPct: dP,
      flowMismatchPct: dQ,
      vibrationRisePct: dV,
      score,
      scoreJump3: jump3,
      episodeJump: this.episodeJump,
      signalVariance: variance,
      acousticDelayMs,
      pinpoint,
      label,
      reasons,
      features: [] as number[],
    };
    ev.features = featureVector(ev);
    return ev;
  }
}

/** The 6 ML features, in FEATURE_NAMES order. scoreJump3 uses the episode peak so a burst stays recognisable. */
export function featureVector(e: Pick<Evaluation, 'pressureDropPct' | 'flowMismatchPct' | 'vibrationRisePct' | 'episodeJump' | 'signalVariance' | 'acousticDelayMs'>): number[] {
  return [e.pressureDropPct, e.flowMismatchPct, e.vibrationRisePct, e.episodeJump, e.signalVariance, e.acousticDelayMs];
}

/** Physics label → the ML label family it should agree with (the ML model has no CRITICAL class). */
export const agreesWith = (physics: PhysicsClass, ml: MlClass) => (physics === 'CRITICAL_LEAK' ? ml === 'GRADUAL_LEAK' || ml === 'SUDDEN_BURST' : physics === ml);
