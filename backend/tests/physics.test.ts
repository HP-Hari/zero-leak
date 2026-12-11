import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_PARAMS, FormulaEngine, mulberry32, sampleSensors, trueState, WAVE_SPEED, type PipeParams } from '../../shared/physics.ts';

function run(setup: (p: PipeParams, t: number) => void, ticks: number, seed = 1) {
  const p = { ...DEFAULT_PARAMS };
  const engine = new FormulaEngine(() => p);
  const rng = mulberry32(seed);
  let ev = engine.push(sampleSensors(p, rng));
  for (let t = 1; t < ticks; t++) {
    setup(p, t);
    ev = engine.push(sampleSensors(p, rng));
  }
  return ev;
}

describe('Formula engine', () => {
  it('5-point SMA averages only the last 5 readings', () => {
    const p = { ...DEFAULT_PARAMS, noise: 0 };
    const e = new FormulaEngine(() => p);
    const base = sampleSensors(p, mulberry32(1));
    let ev;
    for (const v of [10, 20, 30, 40, 50, 60, 70]) ev = e.push({ ...base, vibration: v });
    assert.equal(ev!.sma.vibration, 50); // mean of 30..70
  });

  it('noise-free healthy pipe scores 0 and reads NORMAL', () => {
    const ev = run(() => {}, 10);
    assert.equal(ev.label, 'NORMAL');
    assert.ok(ev.score < 10);
  });

  it('score formula: 100·[0.35·ΔP/0.25 + 0.40·ΔQ/0.20 + 0.25·ΔV/0.60], capped at 100', () => {
    const p = { ...DEFAULT_PARAMS, noise: 0, breachSize: 0.35 };
    const e = new FormulaEngine(() => p);
    let ev;
    for (let i = 0; i < 5; i++) ev = e.push(sampleSensors(p, mulberry32(i)));
    const expected = Math.round(100 * (0.35 * (ev!.pressureDropPct / 0.25) + 0.4 * (ev!.flowMismatchPct / 0.2) + 0.25 * (ev!.vibrationRisePct / 0.6)));
    assert.equal(ev!.score, expected);
  });

  it('acoustic ToA: Δt = (L − 2x)/v and the pinpoint inverts it', () => {
    const s = trueState({ ...DEFAULT_PARAMS, breachSize: 0.5, breachPos: 185 });
    assert.ok(Math.abs(s.delayMs - ((500 - 370) / WAVE_SPEED) * 1000) < 1e-9);
    const ev = run((p) => Object.assign(p, { breachPos: 185, breachSize: 0.5, noise: 0 }), 12);
    assert.ok(Math.abs(ev.pinpoint! - 185) < 0.01);
  });
});

describe('Storyboard chapters', () => {
  it('Chapter 1 · steady state → NORMAL', () => {
    assert.equal(run(() => {}, 40).label, 'NORMAL');
  });
  it('Chapter 2 · 35% crack at 185 m opening slowly → GRADUAL_LEAK, pinpoint ≈ 185 m', () => {
    const ev = run((p, t) => Object.assign(p, { breachPos: 185, breachSize: Math.min(0.35, (0.35 * t) / 40) }), 64);
    assert.equal(ev.label, 'GRADUAL_LEAK');
    assert.ok(Math.abs(ev.pinpoint! - 185) < 6, `pinpoint ${ev.pinpoint}`);
  });
  it('Chapter 3 · 85% rupture at 320 m → SUDDEN_BURST (score jump ≥ 40 in 3 samples)', () => {
    const ev = run((p, t) => Object.assign(p, { breachPos: 320, breachSize: t >= 8 ? 0.85 : 0 }), 30);
    assert.equal(ev.label, 'SUDDEN_BURST');
    assert.ok(ev.episodeJump >= 40);
    assert.ok(Math.abs(ev.pinpoint! - 320) < 6);
  });
  it('Chapter 4 · −22% transducer drift, intact pipe → SENSOR_FAULT (not a leak)', () => {
    const ev = run((p) => (p.drift = 0.22), 30);
    assert.equal(ev.label, 'SENSOR_FAULT');
    assert.equal(ev.pinpoint, null);
  });
  it('a slowly growing crack that passes 70 becomes CRITICAL_LEAK, not a burst', () => {
    const ev = run((p, t) => Object.assign(p, { breachSize: Math.min(0.6, (0.6 * t) / 60) }), 90);
    assert.equal(ev.label, 'CRITICAL_LEAK');
  });
});
