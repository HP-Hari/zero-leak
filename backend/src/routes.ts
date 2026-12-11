import { Router, type Request, type Response } from 'express';
import { evaluateSegment, smoothedAt } from './algorithm.js';
import {
  advanceNetwork,
  getReadings,
  getSegment,
  getSegments,
  insertReadings,
  latestTimestamp,
  resetDatabase,
  setScenario,
  type DB,
} from './db.js';
import { STEP_MS } from './scenarios.js';
import { isolatedSet, junctionBalances, networkKpis, valveIsolation } from './topology.js';
import type { SegmentRow } from './types.js';

const SIMULATIONS = {
  'gradual-leak': { segment: 'S2', scenario: 'gradual', ticks: 5 },
  'sudden-burst': { segment: 'S3', scenario: 'burst', ticks: 3 },
  'sensor-fault': { segment: 'S5', scenario: 'sensor_fault', ticks: 5 },
  normal: { segment: null, scenario: null, ticks: 1 },
  tick: { segment: null, scenario: null, ticks: 1 },
} as const;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function evaluate(seg: SegmentRow, db: DB) {
  return { ...seg, inspected: seg.inspected === 1, ...evaluateSegment(seg, getReadings(db, seg.id)) };
}

/** All segments, evaluated and ranked by leak score (the inspection queue). */
export function rankedSegments(db: DB) {
  const segs = getSegments(db);
  const isolated = isolatedSet(segs);
  const evals = segs.map((s) => ({ ...evaluate(s, db), valveOpen: s.valve_open === 1, isolated: isolated.has(s.id) }));
  // Leaks first by score; sensor faults are maintenance items and rank below every leak of equal score.
  return evals.sort((a, b) => b.leakScore - a.leakScore || a.id.localeCompare(b.id));
}

export function createRouter(db: DB): Router {
  const r = Router();
  const notFound = (res: Response) => res.status(404).json({ error: 'Segment not found' });

  r.get('/health', (_req, res) => res.json({ ok: true }));

  r.get('/segments', (_req, res) => {
    res.json(rankedSegments(db));
  });

  r.get('/network', (_req, res) => {
    const evals = rankedSegments(db);
    res.json({ kpis: networkKpis(evals), junctions: junctionBalances(evals) });
  });

  r.get('/segments/:id/readings', (req, res) => {
    const seg = getSegment(db, req.params.id);
    if (!seg) return notFound(res);
    const rows = getReadings(db, seg.id);
    const ev = evaluateSegment(seg, rows);
    const readings = rows.map((row, i) => {
      const sm = smoothedAt(rows, i);
      return {
        ...row,
        flow_mismatch: round(row.flow_in - row.flow_out, 2),
        sma_pressure: round(sm.pressure, 3),
        sma_flow_in: round(sm.flow_in, 2),
        sma_flow_out: round(sm.flow_out, 2),
        sma_flow_mismatch: round(sm.flow_in - sm.flow_out, 2),
        sma_vibration: round(sm.vibration, 2),
        leak_score: ev.scoreHistory[i],
      };
    });
    res.json({ segment: { ...seg, inspected: seg.inspected === 1 }, readings });
  });

  r.get('/segments/:id/isolation', (req, res) => {
    const preview = valveIsolation(req.params.id, rankedSegments(db));
    if (!preview) return notFound(res);
    res.json(preview);
  });

  /** Open/close a segment's upstream valve (simulated shut-off). Body { open?: boolean }; omitted → toggle. */
  r.patch('/segments/:id/valve', (req, res) => {
    const seg = getSegment(db, req.params.id);
    if (!seg) return notFound(res);
    const want = req.body?.open;
    if (want !== undefined && typeof want !== 'boolean') return res.status(400).json({ error: 'open must be a boolean' });
    const open = want === undefined ? !seg.valve_open : want;
    db.prepare('UPDATE segments SET valve_open = ? WHERE id = ?').run(open ? 1 : 0, seg.id);
    const evals = rankedSegments(db);
    res.json({ segment: evals.find((e) => e.id === seg.id), kpis: networkKpis(evals) });
  });

  r.patch('/segments/:id/inspect', (req, res) => {
    const seg = getSegment(db, req.params.id);
    if (!seg) return notFound(res);
    db.prepare('UPDATE segments SET inspected = ? WHERE id = ?').run(seg.inspected ? 0 : 1, seg.id);
    res.json(rankedSegments(db).find((e) => e.id === seg.id));
  });

  r.post('/readings', (req: Request, res: Response) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object' });
    }
    const { segment_id, pressure, flow_in, flow_out, vibration } = body;
    const acoustic_delay_ms = body.acoustic_delay_ms ?? 0;

    if (typeof segment_id !== 'string' || segment_id.trim() === '') {
      return res.status(400).json({ error: 'segment_id is required' });
    }
    const missing = (['pressure', 'flow_in', 'flow_out', 'vibration'] as const).filter((k) => body[k] === undefined || body[k] === null);
    if (missing.length) return res.status(400).json({ error: `Missing required field(s): ${missing.join(', ')}` });
    for (const [k, v] of Object.entries({ pressure, flow_in, flow_out, vibration, acoustic_delay_ms })) {
      if (!isNum(v)) return res.status(400).json({ error: `${k} must be a finite number` });
    }
    const seg = getSegment(db, segment_id);
    if (!seg) return res.status(400).json({ error: `Unknown segment_id '${segment_id}'` });
    if (!(pressure > 0 && pressure <= 25)) {
      return res.status(400).json({ error: 'pressure must be greater than 0 and at most 25 bar' });
    }
    if (flow_in < 0 || flow_out < 0) return res.status(400).json({ error: 'flow_in and flow_out must be ≥ 0 L/s' });
    if (vibration < 0) return res.status(400).json({ error: 'vibration must be ≥ 0 dB' });
    if (acoustic_delay_ms < 0) return res.status(400).json({ error: 'acoustic_delay_ms must be ≥ 0' });

    const timestamp = new Date(latestTimestamp(db, seg.id) + STEP_MS).toISOString();
    insertReadings(db, [{ segment_id: seg.id, timestamp, pressure, flow_in, flow_out, vibration, acoustic_delay_ms }]);
    res.status(201).json(rankedSegments(db).find((e) => e.id === seg.id));
  });

  r.post('/simulate/:action', (req, res) => {
    const action = req.params.action;
    if (action === 'reset') {
      resetDatabase(db);
      return res.json({ action, segments: rankedSegments(db) });
    }
    const sim = SIMULATIONS[action as keyof typeof SIMULATIONS];
    if (!sim) {
      return res.status(400).json({
        error: `Unsupported simulation '${action}'. Use one of: ${[...Object.keys(SIMULATIONS), 'reset'].join(', ')}`,
      });
    }
    if (sim.segment && sim.scenario) setScenario(db, sim.segment, sim.scenario);
    advanceNetwork(db, sim.ticks);
    res.json({ action, target: sim.segment, ticks: sim.ticks, segments: rankedSegments(db) });
  });

  r.use((_req, res) => res.status(404).json({ error: 'Endpoint not found' }));
  return r;
}

const round = (x: number, d: number) => Number(x.toFixed(d));
