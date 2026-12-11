import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import request from 'supertest';
import { recommendedAction, signalChips } from '../../shared/insights.ts';
import { NetworkSim, rankQueue, SEGMENTS } from '../../shared/network.ts';
import { createApp } from '../src/app.ts';

const run = (sim: NetworkSim, ticks: number) => {
  for (let i = 0; i < ticks; i++) sim.step();
};
const queue = (sim: NetworkSim) => rankQueue(sim.segments.map((s) => ({ id: s.meta.id, score: s.ev!.score, label: s.ev!.label })));

describe('Six-segment network', () => {
  it('has 6 segments across 3 zones', () => {
    assert.equal(SEGMENTS.length, 6);
    assert.deepEqual([...new Set(SEGMENTS.map((s) => s.zone))], ['Zone A', 'Zone B', 'Zone C']);
  });

  it('normal day: every segment is NORMAL and the queue is sorted by score', () => {
    const sim = new NetworkSim(1);
    run(sim, 40);
    assert.ok(sim.segments.every((s) => s.ev!.label === 'NORMAL'));
    const q = queue(sim);
    for (let i = 1; i < q.length; i++) assert.ok(q[i - 1].score >= q[i].score);
  });

  it('gradual leak: S3 becomes GRADUAL_LEAK and tops the queue, with pressure / flow / vibration signals', () => {
    const sim = new NetworkSim(2);
    run(sim, 10);
    sim.apply('gradual');
    run(sim, 60);
    const s3 = sim.get('S3')!;
    assert.equal(s3.ev!.label, 'GRADUAL_LEAK');
    assert.equal(queue(sim)[0].id, 'S3');
    const chips = signalChips(s3.ev).map((c) => c.text).join(' | ');
    assert.match(chips, /Pressure ↓/);
    assert.match(chips, /Flow loss/);
    assert.match(chips, /Vibration ↑/);
    assert.match(recommendedAction('GRADUAL_LEAK', s3.ev), /dig ≈ 1[89]\d m from sensor A/);
  });

  it('sudden burst: S6 becomes SUDDEN_BURST and ranks above the developing S3 leak', () => {
    const sim = new NetworkSim(3);
    sim.apply('gradual');
    run(sim, 50);
    sim.apply('burst');
    run(sim, 16);
    assert.equal(sim.get('S6')!.ev!.label, 'SUDDEN_BURST');
    const ids = queue(sim).map((r) => r.id);
    assert.ok(ids.indexOf('S6') < ids.indexOf('S3'));
    assert.ok(signalChips(sim.get('S6')!.ev).some((c) => c.text === 'Sudden jump'));
  });

  it('sensor drift on S5 is a SENSOR_FAULT with a "no digging" action', () => {
    const sim = new NetworkSim(4);
    sim.apply('drift');
    run(sim, 20);
    const s5 = sim.get('S5')!;
    assert.equal(s5.ev!.label, 'SENSOR_FAULT');
    assert.match(recommendedAction('SENSOR_FAULT', s5.ev), /no digging/);
  });

  it('"normal" scenario restores the whole network', () => {
    const sim = new NetworkSim(5);
    sim.apply('burst');
    run(sim, 20);
    sim.apply('normal');
    run(sim, 20);
    assert.ok(sim.segments.every((s) => s.ev!.label === 'NORMAL'));
  });
});

describe('Segment inspection API', () => {
  it('toggles and persists inspection status; unknown segment → 404', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zl-net-'));
    try {
      let app = createApp(dir);
      assert.equal((await request(app).get('/api/segments').expect(200)).body.length, 6);
      assert.equal((await request(app).patch('/api/segments/S6/inspect').expect(200)).body.inspected, true);
      app = createApp(dir); // restart
      const s6 = (await request(app).get('/api/segments').expect(200)).body.find((s: { id: string }) => s.id === 'S6');
      assert.equal(s6.inspected, true);
      await request(app).patch('/api/segments/S9/inspect').expect(404);
      await request(app).patch('/api/segments/S1/inspect').send({ inspected: 'yes' }).expect(400);
      const saved = await request(app)
        .post('/api/runs')
        .send({
          chapter: null,
          segmentId: 'S6',
          params: { length: 600, inletPressure: 4.2, breachPos: 320, breachSize: 0.85, noise: 1, drift: 0 },
          physics: { label: 'SUDDEN_BURST', score: 100, pinpoint: 319.5 },
          ml: { label: 'SUDDEN_BURST', confidence: 1 },
          network: [{ id: 'S6', score: 100, label: 'SUDDEN_BURST' }, { id: 'S3', score: 58, label: 'GRADUAL_LEAK' }],
        })
        .expect(201);
      assert.equal(saved.body.network.length, 2);
      await request(app).post('/api/runs').send({ ...saved.body, network: [{ id: 'S9', score: 1, label: 'NORMAL' }] }).expect(400);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
