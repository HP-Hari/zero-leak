/**
 * Physics-based synthetic dataset: every sample is produced by running the real
 * FormulaEngine over a short simulated sensor sequence with random pipes, breaches and noise.
 * The label is the ground-truth scenario that generated the sequence (not the rule output).
 */
import { CLASSES, FormulaEngine, mulberry32, sampleSensors, type MlClass, type PipeParams, type Rng } from './physics';

export interface Sample {
  x: number[];
  y: number; // index into CLASSES
}

const uni = (rng: Rng, a: number, b: number) => a + (b - a) * rng();

function randomPipe(rng: Rng): PipeParams {
  const length = Math.round(uni(rng, 200, 1000));
  return {
    length,
    inletPressure: uni(rng, 2, 8),
    breachPos: uni(rng, 0.05, 0.95) * length,
    breachSize: 0,
    noise: uni(rng, 0.3, 2.5),
    drift: 0,
  };
}

/** Simulate one scenario and return the engine's feature vector at the final tick. */
export function simulateScenario(cls: MlClass, rng: Rng): number[] {
  const p = randomPipe(rng);
  const engine = new FormulaEngine(() => p);
  let features: number[] = [];
  const run = (ticks: number, update?: (t: number) => void) => {
    for (let t = 0; t < ticks; t++) {
      update?.(t);
      features = engine.push(sampleSensors(p, rng)).features;
    }
  };
  run(6); // healthy lead-in
  switch (cls) {
    case 'NORMAL':
      p.breachSize = rng() < 0.3 ? uni(rng, 0, 0.03) : 0; // tiny weeps are still "normal"
      run(4 + Math.floor(rng() * 12));
      break;
    case 'GRADUAL_LEAK': {
      // Observed anywhere from the early, barely-detectable stage to well after the crack has opened.
      const target = uni(rng, 0.08, 0.6);
      const ramp = 10 + Math.floor(rng() * 40); // crack opens over 2.5–12.5 s
      const observeAt = Math.max(2, Math.floor(ramp * uni(rng, 0.35, 1)));
      run(observeAt, (t) => (p.breachSize = (target * (t + 1)) / ramp));
      if (observeAt >= ramp) run(Math.floor(rng() * 12));
      break;
    }
    case 'SUDDEN_BURST':
      // Includes the first 1–2 samples after rupture, when the 5-point SMA has barely moved.
      p.breachSize = uni(rng, 0.5, 1);
      run(1 + Math.floor(rng() * 20));
      break;
    case 'SENSOR_FAULT':
      // Includes milder drifts that sit close to normal pressure noise.
      p.drift = uni(rng, 0.1, 0.32);
      run(6 + Math.floor(rng() * 12));
      break;
  }
  return features;
}

/** n samples per class, shuffled deterministically. */
export function generateDataset(perClass: number, seed: number): Sample[] {
  const rng = mulberry32(seed);
  const out: Sample[] = [];
  CLASSES.forEach((cls, y) => {
    for (let i = 0; i < perClass; i++) out.push({ x: simulateScenario(cls, rng), y });
  });
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
