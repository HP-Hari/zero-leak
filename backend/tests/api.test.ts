import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.ts';

let dir: string;
let app: ReturnType<typeof createApp>;
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'zeroleaklab-'));
  app = createApp(dir);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const run = {
  chapter: 2,
  params: { length: 500, inletPressure: 4.5, breachPos: 185, breachSize: 0.35, noise: 1, drift: 0 },
  physics: { label: 'GRADUAL_LEAK', score: 61, pinpoint: 184.6 },
  ml: { label: 'GRADUAL_LEAK', confidence: 0.96 },
};

describe('Zero Leak Lab API', () => {
  it('serves a model trained on 4,000 samples with an 80/20 split and real test metrics', async () => {
    const { body } = await request(app).get('/api/ml/model').expect(200);
    assert.deepEqual(body.samples, { total: 4000, train: 3200, test: 800 });
    assert.equal(body.forest.trees.length, 25);
    assert.equal(body.metrics.confusion.length, 4);
    assert.ok(body.metrics.accuracy > 0.95);
    assert.equal(body.features.length, 6);
  });

  it('retrains with a new seed and records a benchmark', async () => {
    const { body } = await request(app).post('/api/ml/retrain').send({ seed: 7, nTrees: 10 }).expect(201);
    assert.equal(body.seed, 7);
    assert.equal(body.forest.trees.length, 10);
    const bench = (await request(app).get('/api/ml/benchmarks').expect(200)).body;
    assert.equal(bench.length, 2);
    await request(app).post('/api/ml/retrain').send({ nTrees: 500 }).expect(400);
    await request(app).post('/api/ml/retrain').send({ seed: -1 }).expect(400);
  });

  it('predicts from a 6-feature vector and rejects malformed input', async () => {
    const burst = (await request(app).post('/api/ml/predict').send({ features: [0.4, 0.32, 1.3, 100, 5, 30] }).expect(200)).body;
    assert.equal(burst.label, 'SUDDEN_BURST');
    const drift = (await request(app).post('/api/ml/predict').send({ features: [0.22, 0.004, 0.01, 0, 1, 0] }).expect(200)).body;
    assert.equal(drift.label, 'SENSOR_FAULT');
    await request(app).post('/api/ml/predict').send({ features: [1, 2, 3] }).expect(400);
    await request(app).post('/api/ml/predict').send({ features: [1, 2, 3, 4, 5, 'x'] }).expect(400);
    await request(app).post('/api/ml/predict').set('Content-Type', 'application/json').send('{"features":').expect(400);
  });

  it('saves simulation runs, persists them across a restart, and validates input', async () => {
    const saved = (await request(app).post('/api/runs').send(run).expect(201)).body;
    assert.equal(saved.id, 1);
    app = createApp(dir); // simulated restart: model and runs come back from disk
    const runs = (await request(app).get('/api/runs').expect(200)).body;
    assert.equal(runs.length, 1);
    assert.equal(runs[0].physics.label, 'GRADUAL_LEAK');
    assert.equal((await request(app).get('/api/ml/model').expect(200)).body.seed, 7);

    await request(app).post('/api/runs').send({ ...run, params: { ...run.params, inletPressure: -3 } }).expect(400);
    await request(app).post('/api/runs').send({ ...run, params: { ...run.params, breachPos: 900 } }).expect(400);
    await request(app).post('/api/runs').send({ ...run, physics: { label: 'FLOOD', score: 10 } }).expect(400);
    await request(app).post('/api/runs').send({ ...run, chapter: 9 }).expect(400);
    // averaged tree probabilities can exceed 1 by a rounding error; that must not be rejected
    await request(app).post('/api/runs').send({ ...run, ml: { label: 'NORMAL', confidence: 1.0000000000000002 } }).expect(201);
    await request(app).post('/api/runs').send({ ...run, ml: { label: 'NORMAL', confidence: 1.2 } }).expect(400);
    await request(app).get('/api/nope').expect(404);
  });
});
