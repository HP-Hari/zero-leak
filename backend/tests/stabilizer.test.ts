import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NetworkSim } from '../../shared/network.ts';
import { alertOrder, BURST_HOLD, HOLD, VerdictStabilizer } from '../../shared/stabilizer.ts';

const N = [1, 0, 0, 0]; // NORMAL
const G = [0, 1, 0, 0]; // GRADUAL_LEAK
const B = [0, 0, 1, 0]; // SUDDEN_BURST

describe('Verdict stabiliser (no flicker)', () => {
  it('ignores a one-tick blip', () => {
    const s = new VerdictStabilizer();
    s.update(N, 0);
    assert.equal(s.update(G, 1).label, 'NORMAL');
    assert.equal(s.update(N, 2).label, 'NORMAL');
    assert.equal(s.update(N, 3).label, 'NORMAL');
  });

  it(`switches only after a new label wins for ${HOLD} ticks (1 s), and records when`, () => {
    const s = new VerdictStabilizer();
    s.update(N, 0);
    const labels = Array.from({ length: 10 }, (_, i) => s.update(G, i + 1));
    const first = labels.findIndex((v) => v.label === 'GRADUAL_LEAK');
    assert.ok(first >= HOLD - 1, `switched after ${first + 1} ticks`);
    assert.equal(labels.at(-1)!.since, labels[first].since);
  });

  it(`reacts to a burst faster (${BURST_HOLD} ticks)`, () => {
    const s = new VerdictStabilizer();
    s.update(N, 0);
    const labels = Array.from({ length: 6 }, (_, i) => s.update(B, i + 1).label);
    assert.ok(labels.indexOf('SUDDEN_BURST') < labels.length - 1 && labels.indexOf('SUDDEN_BURST') <= BURST_HOLD + 1);
  });

  it('alternating noise between two labels never changes what is shown', () => {
    const s = new VerdictStabilizer();
    s.update(N, 0);
    for (let i = 1; i < 40; i++) assert.equal(s.update(i % 2 ? [0.45, 0.55, 0, 0] : [0.6, 0.4, 0, 0], i).label, 'NORMAL');
  });
});

describe('Alert queue ordering', () => {
  it('lists only abnormal segments: bursts first, then by when the alert started', () => {
    const rows = [
      { id: 'S1', label: 'NORMAL' as const, since: 0 },
      { id: 'S3', label: 'GRADUAL_LEAK' as const, since: 10 },
      { id: 'S5', label: 'SENSOR_FAULT' as const, since: 5 },
      { id: 'S2', label: 'GRADUAL_LEAK' as const, since: 4 },
      { id: 'S6', label: 'SUDDEN_BURST' as const, since: 30 },
    ];
    assert.deepEqual(alertOrder(rows).map((r) => r.id), ['S6', 'S2', 'S3', 'S5']);
  });
});

describe('Segment repair', () => {
  it('repairing a burst segment returns it to NORMAL without touching the others', () => {
    const sim = new NetworkSim(9);
    sim.apply('gradual');
    sim.apply('burst');
    for (let i = 0; i < 50; i++) sim.step();
    assert.equal(sim.get('S6')!.ev!.label, 'SUDDEN_BURST');
    sim.repair('S6');
    for (let i = 0; i < 12; i++) sim.step();
    assert.equal(sim.get('S6')!.ev!.label, 'NORMAL');
    assert.notEqual(sim.get('S3')!.ev!.label, 'NORMAL');
  });
});
