import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { argmax, predictProba } from '../../shared/forest.ts';
import { CLASSES, FEATURE_NAMES } from '../../shared/physics.ts';
import { trainModel, type TrainedModel } from './ml.ts';
import { JsonStore } from './store.ts';

export interface Benchmark {
  seed: number;
  nTrees: number;
  accuracy: number;
  f1: number;
  trainMs: number;
  trainedAt: string;
}

export interface SimulationRun {
  id: number;
  savedAt: string;
  chapter: number | null;
  params: { length: number; inletPressure: number; breachPos: number; breachSize: number; noise: number; drift: number };
  physics: { label: string; score: number; pinpoint: number | null };
  ml: { label: string; confidence: number };
}

const PHYSICS_LABELS = [...CLASSES, 'CRITICAL_LEAK'];
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function createApp(dataDir: string) {
  const store = new JsonStore(dataDir);
  let model = store.read<TrainedModel | null>('model', null);
  if (!model) {
    model = trainModel(20261211);
    store.write('model', model);
    store.write('benchmarks', [toBenchmark(model)]);
  }

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '64kb' }));
  const api = express.Router();

  api.get('/health', (_req, res) => res.json({ ok: true }));

  /** The trained forest + test-set metrics; the browser runs live inference with it every tick. */
  api.get('/ml/model', (_req, res) => res.json(model));

  api.get('/ml/benchmarks', (_req, res) => res.json(store.read<Benchmark[]>('benchmarks', [])));

  /** Regenerate 4,000 physics samples and retrain. Body: { seed?: integer, nTrees?: 5–100 }. */
  api.post('/ml/retrain', (req, res) => {
    const body = req.body ?? {};
    const seed = body.seed ?? Math.floor(Math.random() * 2 ** 31);
    const nTrees = body.nTrees ?? 25;
    if (!Number.isInteger(seed) || seed < 0) return res.status(400).json({ error: 'seed must be a non-negative integer' });
    if (!Number.isInteger(nTrees) || nTrees < 5 || nTrees > 100) return res.status(400).json({ error: 'nTrees must be an integer between 5 and 100' });
    model = trainModel(seed, nTrees);
    store.write('model', model);
    const history = store.read<Benchmark[]>('benchmarks', []);
    history.push(toBenchmark(model));
    store.write('benchmarks', history.slice(-50));
    res.status(201).json(model);
  });

  /** Server-side inference for a single 6-feature vector. */
  api.post('/ml/predict', (req, res) => {
    const f = req.body?.features;
    if (!Array.isArray(f) || f.length !== FEATURE_NAMES.length || !f.every(isNum)) {
      return res.status(400).json({ error: `features must be an array of ${FEATURE_NAMES.length} finite numbers: ${FEATURE_NAMES.join(', ')}` });
    }
    const probabilities = predictProba(model!.forest, f);
    res.json({ label: CLASSES[argmax(probabilities)], probabilities: Object.fromEntries(CLASSES.map((c, i) => [c, probabilities[i]])) });
  });

  api.get('/runs', (_req, res) => res.json(store.read<SimulationRun[]>('runs', []).slice(-50).reverse()));

  /** Save a snapshot of the current simulation (persisted across restarts). */
  api.post('/runs', (req, res) => {
    const b = req.body ?? {};
    const p = b.params ?? {};
    const err = validateRun(b, p);
    if (err) return res.status(400).json({ error: err });
    const runs = store.read<SimulationRun[]>('runs', []);
    const run: SimulationRun = {
      id: (runs.at(-1)?.id ?? 0) + 1,
      savedAt: new Date().toISOString(),
      chapter: b.chapter ?? null,
      params: { length: p.length, inletPressure: p.inletPressure, breachPos: p.breachPos, breachSize: p.breachSize, noise: p.noise, drift: p.drift },
      physics: { label: b.physics.label, score: b.physics.score, pinpoint: b.physics.pinpoint ?? null },
      ml: { label: b.ml.label, confidence: b.ml.confidence },
    };
    runs.push(run);
    store.write('runs', runs.slice(-500));
    res.status(201).json(run);
  });

  app.use('/api', api);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found' }));
  app.use((err: Error & { type?: string; status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body' });
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });
  return app;
}

function toBenchmark(m: TrainedModel): Benchmark {
  return { seed: m.seed, nTrees: m.nTrees, accuracy: m.metrics.accuracy, f1: m.metrics.f1, trainMs: m.trainMs, trainedAt: m.trainedAt };
}

function validateRun(b: Record<string, any>, p: Record<string, any>): string | null {
  if (b.chapter !== undefined && b.chapter !== null && !(Number.isInteger(b.chapter) && b.chapter >= 1 && b.chapter <= 4)) return 'chapter must be 1–4 or null';
  const ranges: [string, number, number][] = [
    ['length', 200, 1000],
    ['inletPressure', 2, 8],
    ['breachSize', 0, 1],
    ['noise', 0, 3],
    ['drift', 0, 0.5],
  ];
  for (const [k, lo, hi] of ranges) if (!isNum(p[k]) || p[k] < lo || p[k] > hi) return `params.${k} must be a number between ${lo} and ${hi}`;
  if (!isNum(p.breachPos) || p.breachPos < 0 || p.breachPos > p.length) return 'params.breachPos must be between 0 and params.length';
  if (!b.physics || !PHYSICS_LABELS.includes(b.physics.label) || !isNum(b.physics.score) || b.physics.score < 0 || b.physics.score > 100) return 'physics must have a valid label and a score between 0 and 100';
  if (b.physics.pinpoint !== undefined && b.physics.pinpoint !== null && !isNum(b.physics.pinpoint)) return 'physics.pinpoint must be a number or null';
  if (!b.ml || !CLASSES.includes(b.ml.label) || !isNum(b.ml.confidence) || b.ml.confidence < 0 || b.ml.confidence > 1 + 1e-9) return 'ml must have a valid label and a confidence between 0 and 1';
  return null;
}
