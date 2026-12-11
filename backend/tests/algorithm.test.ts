import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classify,
  computeFeatures,
  digDistanceMeters,
  episodeHadSuddenOnset,
  estimatedLossLph,
  explain,
  hoursToCritical,
  isSensorFault,
  leakScore,
  linearSlope,
  smoothedAt,
} from '../src/algorithm.js';
import type { ReadingRow } from '../src/types.js';

const S4 = { baseline_pressure: 4.2, baseline_vibration: 19 };
const sm = (pressure: number, flow_in: number, flow_out: number, vibration: number) => ({
  pressure, flow_in, flow_out, vibration, acoustic_delay_ms: 0,
});

describe('Leak score (spec §4)', () => {
  it('reproduces the S4 worked example: score 69 → GRADUAL_LEAK', () => {
    const f = computeFeatures(S4, sm(3.74, 100, 86, 30.5));
    assert.ok(Math.abs(f.pressureDropPct - 0.1095) < 1e-4);
    assert.ok(Math.abs(f.flowMismatchPct - 0.14) < 1e-9);
    assert.ok(Math.abs(f.vibrationRisePct - 0.6053) < 1e-4);
    const score = leakScore(f);
    assert.equal(score, 69);
    assert.equal(classify(score, f, [0, 10, 20, 30, 40, 50, 60, 69]), 'GRADUAL_LEAK');
  });

  it('is 0 at baseline and ignores improvements (no negative deviations)', () => {
    const f = computeFeatures(S4, sm(4.5, 100, 101, 15));
    assert.deepEqual(f, { pressureDropPct: 0, flowMismatchPct: 0, vibrationRisePct: 0 });
    assert.equal(leakScore(f), 0);
  });

  it('caps at 100', () => {
    assert.equal(leakScore({ pressureDropPct: 0.9, flowMismatchPct: 0.9, vibrationRisePct: 5 }), 100);
  });

  it('treats a zero inflow as no mismatch instead of dividing by zero', () => {
    assert.equal(computeFeatures(S4, sm(4.2, 0, 0, 19)).flowMismatchPct, 0);
  });
});

describe('Severity tiers and burst onset', () => {
  const f = { pressureDropPct: 0.1, flowMismatchPct: 0.1, vibrationRisePct: 0.3 };
  it('applies the 35 / 70 band edges', () => {
    assert.equal(classify(34, f, [34]), 'NORMAL');
    assert.equal(classify(35, f, [35]), 'GRADUAL_LEAK');
    assert.equal(classify(69, f, [69]), 'GRADUAL_LEAK');
  });
  it('labels a slow climb past 70 as CRITICAL_LEAK, not a burst', () => {
    const slow = [2, 10, 18, 26, 34, 42, 50, 58, 66, 74];
    assert.equal(episodeHadSuddenOnset(slow), false);
    assert.equal(classify(74, f, slow), 'CRITICAL_LEAK');
  });
  it('labels a jump of ≥40 points within 3 readings as SUDDEN_BURST, and keeps it latched', () => {
    const burst = [2, 2, 3, 44, 88, 100, 100, 100, 100, 100, 100];
    assert.equal(episodeHadSuddenOnset(burst), true);
    assert.equal(classify(100, f, burst), 'SUDDEN_BURST');
  });
  it('only looks at the current alert episode', () => {
    const oldBurstThenRecoveredThenSlow = [2, 100, 100, 5, 5, 20, 30, 40, 50, 60, 72];
    assert.equal(episodeHadSuddenOnset(oldBurstThenRecoveredThenSlow), false);
  });
});

describe('Sensor-fault cross-validation', () => {
  it('flags a big pressure drop with normal flow and vibration as SENSOR_FAULT', () => {
    const f = { pressureDropPct: 0.2, flowMismatchPct: 0.006, vibrationRisePct: 0.02 };
    assert.equal(isSensorFault(f), true);
    assert.equal(classify(leakScore(f), f, [28]), 'SENSOR_FAULT');
    assert.equal(
      explain({ baseline_pressure: 4.3, baseline_vibration: 16 }, sm(3.44, 85, 84.5, 16.3), f)[0],
      'Hydraulic-acoustic mismatch: Pressure sensor drift suspected (flow & vibration normal)',
    );
  });
  it('does not flag a real leak where flow or vibration corroborate', () => {
    assert.equal(isSensorFault({ pressureDropPct: 0.2, flowMismatchPct: 0.05, vibrationRisePct: 0.02 }), false);
    assert.equal(isSensorFault({ pressureDropPct: 0.2, flowMismatchPct: 0.0, vibrationRisePct: 0.2 }), false);
  });
});

describe('Root-cause explainer strings', () => {
  it('matches the spec wording', () => {
    const s = sm(3.74, 100, 86, 30.5);
    assert.deepEqual(explain(S4, s, computeFeatures(S4, s)), [
      'Pressure drop: -11.0% below 4.2 bar baseline',
      'Flow mismatch: 14.0 L/s unaccounted loss (14.0%)',
      'Acoustic vibration spike: +61% above 19 dB baseline',
    ]);
  });
  it('reports a healthy segment', () => {
    const s = sm(4.2, 100, 99.4, 19);
    assert.deepEqual(explain(S4, s, computeFeatures(S4, s)), ['All hydraulic and acoustic signals within normal operating tolerances']);
  });
});

describe('Water loss, acoustic pinpoint and time-to-critical', () => {
  it('counts only the gap beyond the 1 % metering tolerance', () => {
    assert.equal(estimatedLossLph(sm(4.2, 100, 99.4, 19)), 0);
    assert.equal(estimatedLossLph(sm(4.2, 100, 86, 19)), 46800); // (14 − 1) × 3600
  });
  it('locates the leak with (L − v·Δt)/2 and clamps to the pipe', () => {
    assert.equal(digDistanceMeters(550, 150), 185);
    assert.equal(digDistanceMeters(600, 190), 186);
    assert.equal(digDistanceMeters(550, 0), 275);
    assert.equal(digDistanceMeters(550, 5000), 0);
  });
  it('computes a least-squares slope', () => {
    assert.equal(linearSlope([0, 2, 4, 6]), 2);
    assert.equal(linearSlope([5]), 0);
  });
  it('projects hours until the score reaches 70', () => {
    // +2 points per 5-min reading = 24 points/hr; from 46 → 70 needs 1.0 hr
    assert.equal(hoursToCritical([28, 30, 32, 34, 36, 38, 40, 42, 44, 46], 46), 1);
    assert.equal(hoursToCritical([40, 40, 40, 40], 40), null); // flat → no countdown
    assert.equal(hoursToCritical([60, 64, 68], 68), 0.5); // floor of 0.5 hr
  });
});

describe('Moving average', () => {
  const r = (i: number, p: number, d = 0): ReadingRow => ({
    id: i, segment_id: 'S1', timestamp: `${i}`, pressure: p, flow_in: 10, flow_out: 9, vibration: 18, acoustic_delay_ms: d,
  });
  it('uses a trailing window of min(5, k)', () => {
    const rows = [1, 2, 3, 4, 5, 6, 7].map((p, i) => r(i, p));
    assert.equal(smoothedAt(rows, 0).pressure, 1);
    assert.equal(smoothedAt(rows, 2).pressure, 2);
    assert.equal(smoothedAt(rows, 6).pressure, 5);
  });
  it('averages only non-zero acoustic delays', () => {
    const rows = [r(0, 4, 0), r(1, 4, 0), r(2, 4, 150), r(3, 4, 152), r(4, 4, 148)];
    assert.equal(smoothedAt(rows, 4).acoustic_delay_ms, 150);
  });
});
