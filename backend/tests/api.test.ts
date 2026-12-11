import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { openDb, type DB } from '../src/db.js';

let dir: string;
let dbPath: string;
let db: DB;
let app: ReturnType<typeof createApp>;

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'zeroleak-test-'));
  dbPath = join(dir, 'test.db');
  db = openDb(dbPath);
  app = createApp(db);
});
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const segments = async () => (await request(app).get('/api/segments').expect(200)).body as any[];
const byId = (list: any[], id: string) => list.find((s) => s.id === id);

describe('Zero Leak API', () => {
  it('Test 1 — seeded classification: S6 burst, S4 gradual, S1 normal, ranked by score', async () => {
    const list = await segments();
    assert.equal(list.length, 6);
    const s6 = byId(list, 'S6');
    const s4 = byId(list, 'S4');
    const s1 = byId(list, 'S1');
    assert.equal(s6.severity, 'SUDDEN_BURST');
    assert.ok(s6.leakScore >= 70);
    assert.equal(s4.severity, 'GRADUAL_LEAK');
    assert.ok(s4.leakScore >= 35 && s4.leakScore <= 69);
    assert.equal(s1.severity, 'NORMAL');
    assert.ok(s1.leakScore < 35);
    assert.deepEqual(list.slice(0, 2).map((s) => s.id), ['S6', 'S4']);
    for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].leakScore >= list[i].leakScore);
    assert.match(s4.digHint, /^Dig at \d+m from V4$/);
    assert.ok(s4.reasons.some((r: string) => r.startsWith('Flow mismatch')));
  });

  it('Test 2 — live sudden burst elevates S3 to SUDDEN_BURST at the top of the queue', async () => {
    const res = await request(app).post('/api/simulate/sudden-burst').expect(200);
    const s3 = byId(res.body.segments, 'S3');
    assert.equal(s3.severity, 'SUDDEN_BURST');
    assert.ok(s3.leakScore >= 70);
    assert.ok(res.body.segments.slice(0, 2).some((s: any) => s.id === 'S3'));
  });

  it('Test 3 — inspection status persists in SQLite (including across a reconnect)', async () => {
    const res = await request(app).patch('/api/segments/S6/inspect').expect(200);
    assert.equal(res.body.inspected, true);
    assert.equal(byId(await segments(), 'S6').inspected, true);

    db.close();
    db = openDb(dbPath); // simulates a server restart
    app = createApp(db);
    assert.equal(byId(await segments(), 'S6').inspected, true);
    await request(app).patch('/api/segments/S6/inspect').expect(200);
    assert.equal(byId(await segments(), 'S6').inspected, false);
  });

  it('Test 4 — rejects negative pressure with 400 and stores nothing', async () => {
    const before = (await request(app).get('/api/segments/S1/readings').expect(200)).body.readings.length;
    const res = await request(app)
      .post('/api/readings')
      .send({ segment_id: 'S1', pressure: -5, flow_in: 100, flow_out: 95, vibration: 20 })
      .expect(400);
    assert.match(res.body.error, /pressure/);
    const afterCount = (await request(app).get('/api/segments/S1/readings').expect(200)).body.readings.length;
    assert.equal(afterCount, before);
  });

  it('accepts a valid manual reading with 201 and returns the re-evaluated segment', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ segment_id: 'S1', pressure: 4.19, flow_in: 300, flow_out: 298.3, vibration: 18.2 })
      .expect(201);
    assert.equal(res.body.id, 'S1');
    assert.equal(res.body.latestRaw.pressure, 4.19);
  });

  it('rejects other invalid inputs cleanly', async () => {
    const bad = [
      [{ pressure: 4, flow_in: 1, flow_out: 1, vibration: 1 }, /segment_id/],
      [{ segment_id: 'S9', pressure: 4, flow_in: 1, flow_out: 1, vibration: 1 }, /Unknown segment_id/],
      [{ segment_id: 'S1', pressure: 4, flow_in: 1, vibration: 1 }, /flow_out/],
      [{ segment_id: 'S1', pressure: '4', flow_in: 1, flow_out: 1, vibration: 1 }, /finite number/],
      [{ segment_id: 'S1', pressure: 0, flow_in: 1, flow_out: 1, vibration: 1 }, /pressure/],
      [{ segment_id: 'S1', pressure: 30, flow_in: 1, flow_out: 1, vibration: 1 }, /pressure/],
      [{ segment_id: 'S1', pressure: 4, flow_in: -1, flow_out: 1, vibration: 1 }, /flow/],
      [{ segment_id: 'S1', pressure: 4, flow_in: 1, flow_out: 1, vibration: -3 }, /vibration/],
    ] as const;
    for (const [body, msg] of bad) {
      const res = await request(app).post('/api/readings').send(body).expect(400);
      assert.match(res.body.error, msg);
    }
    const malformed = await request(app).post('/api/readings').set('Content-Type', 'application/json').send('{"segment_id":').expect(400);
    assert.equal(malformed.body.error, 'Malformed JSON body');
  });

  it('returns 404 for unknown segments and 400 for unknown simulations', async () => {
    assert.equal((await request(app).get('/api/segments/S99/readings').expect(404)).body.error, 'Segment not found');
    await request(app).patch('/api/segments/S99/inspect').expect(404);
    await request(app).get('/api/segments/S99/isolation').expect(404);
    await request(app).post('/api/simulate/meteor-strike').expect(400);
  });

  it('readings endpoint returns raw + SMA series and the score history', async () => {
    const { body } = await request(app).get('/api/segments/S4/readings').expect(200);
    assert.equal(body.segment.id, 'S4');
    const last = body.readings.at(-1);
    for (const k of ['pressure', 'flow_in', 'flow_out', 'flow_mismatch', 'vibration', 'sma_pressure', 'sma_flow_mismatch', 'sma_vibration', 'leak_score']) {
      assert.equal(typeof last[k], 'number', k);
    }
  });

  it('reset restores the seeded baseline', async () => {
    const res = await request(app).post('/api/simulate/reset').expect(200);
    assert.equal(byId(res.body.segments, 'S3').severity, 'NORMAL');
    assert.equal(byId(res.body.segments, 'S6').inspected, false);
    const { body } = await request(app).get('/api/segments/S1/readings').expect(200);
    assert.equal(body.readings.length, 30);
  });

  it('gradual-leak clicks escalate S2: NORMAL → GRADUAL_LEAK → … → CRITICAL_LEAK (never a burst)', async () => {
    assert.equal(byId(await segments(), 'S2').severity, 'NORMAL');
    const scores: number[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await request(app).post('/api/simulate/gradual-leak').expect(200);
      const s2 = byId(res.body.segments, 'S2');
      scores.push(s2.leakScore);
      if (i === 0) {
        assert.equal(s2.severity, 'GRADUAL_LEAK');
        assert.equal(typeof s2.hoursToCritical, 'number');
      }
      assert.notEqual(s2.severity, 'SUDDEN_BURST');
    }
    assert.ok(scores[0] < scores[1] && scores[1] < scores[2], `scores should rise: ${scores}`);
    assert.equal(byId(await segments(), 'S2').severity, 'CRITICAL_LEAK');
  });

  it('sensor-fault simulation flags S5 as SENSOR_FAULT, not a leak', async () => {
    const res = await request(app).post('/api/simulate/sensor-fault').expect(200);
    const s5 = byId(res.body.segments, 'S5');
    assert.equal(s5.severity, 'SENSOR_FAULT');
    assert.equal(s5.estimatedLossLph, 0);
    assert.match(s5.reasons[0], /Pressure sensor drift suspected/);
  });

  it('network endpoint balances junctions and prices NRW', async () => {
    const { body } = await request(app).get('/api/network').expect(200);
    assert.equal(body.junctions.length, 3);
    for (const j of body.junctions) assert.equal(j.balanced, true, `${j.id} residual ${j.residualLps}`);
    const k = body.kpis;
    assert.equal(k.nrwCostInrPerDay, Math.round(k.totalLossLph * 24 * 0.045));
    assert.ok(k.activeLeakAlerts >= 3);
  });

  it('valve isolation preview lists the blast radius', async () => {
    const { body } = await request(app).get('/api/segments/S4/isolation').expect(200);
    assert.equal(body.valveToClose, 'V4');
    assert.deepEqual(body.affectedSegments.map((s: any) => s.id).sort(), ['S3', 'S4', 'S6']);
    assert.deepEqual(body.stillActiveSegments.map((s: any) => s.id).sort(), ['S1', 'S2', 'S5']);
    assert.ok(body.waterSavedLitresPerDay > 0);
  });

  it('closing valve V6 isolates S6, moves its loss into "water saved", and persists across a restart', async () => {
    await request(app).post('/api/simulate/reset').expect(200);
    const before = (await request(app).get('/api/network').expect(200)).body.kpis;
    const s6Loss = byId(await segments(), 'S6').estimatedLossLph;
    assert.ok(s6Loss > 0);

    const res = await request(app).patch('/api/segments/S6/valve').send({ open: false }).expect(200);
    assert.equal(res.body.segment.valveOpen, false);
    assert.equal(res.body.segment.isolated, true);
    assert.equal(res.body.kpis.waterSavedLph, s6Loss);
    assert.equal(res.body.kpis.totalLossLph, before.totalLossLph - s6Loss);
    assert.deepEqual(res.body.kpis.closedValves, ['V6']);

    db.close();
    db = openDb(dbPath);
    app = createApp(db);
    assert.equal(byId(await segments(), 'S6').valveOpen, false);

    await request(app).patch('/api/segments/S6/valve').expect(200); // toggle back open
    assert.equal(byId(await segments(), 'S6').isolated, false);
  });

  it('closing an upstream valve isolates every downstream segment', async () => {
    await request(app).patch('/api/segments/S4/valve').send({ open: false }).expect(200);
    const list = await segments();
    assert.deepEqual(list.filter((s) => s.isolated).map((s) => s.id).sort(), ['S3', 'S4', 'S6']);
    await request(app).patch('/api/segments/S4/valve').send({ open: 'yes' }).expect(400);
    await request(app).patch('/api/segments/S99/valve').expect(404);
    await request(app).post('/api/simulate/reset').expect(200);
    assert.equal((await segments()).some((s) => s.isolated), false);
  });

  it('live clock: tick?steps advances every segment; scenario + repair endpoints drive incidents', async () => {
    await request(app).post('/api/simulate/reset').expect(200);
    const res = await request(app).post('/api/simulate/tick?steps=4').expect(200);
    assert.equal(res.body.ticks, 4);
    assert.ok(res.body.network.kpis);
    assert.equal((await request(app).get('/api/segments/S1/readings').expect(200)).body.readings.length, 34);
    assert.equal((await request(app).get('/api/segments/S1/readings?limit=10').expect(200)).body.readings.length, 10);
    await request(app).get('/api/segments/S1/readings?limit=0').expect(400);
    await request(app).post('/api/simulate/tick?steps=500').expect(400);

    await request(app).post('/api/segments/S5/scenario').send({ scenario: 'burst' }).expect(200);
    await request(app).post('/api/simulate/tick?steps=3').expect(200);
    assert.equal(byId(await segments(), 'S5').severity, 'SUDDEN_BURST');
    await request(app).post('/api/segments/S5/scenario').send({ scenario: 'flood' }).expect(400);
    await request(app).post('/api/segments/S99/scenario').send({ scenario: 'burst' }).expect(404);

    await request(app).patch('/api/segments/S5/inspect').expect(200);
    const fixed = (await request(app).post('/api/segments/S5/repair').expect(200)).body;
    assert.equal(fixed.scenario, 'normal');
    assert.equal(fixed.inspected, false);
    await request(app).post('/api/simulate/tick?steps=8').expect(200);
    assert.equal(byId(await segments(), 'S5').severity, 'NORMAL');
  });
});
