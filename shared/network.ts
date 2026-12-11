/**
 * Six-segment distribution network: every segment is an independent simulated main with
 * its own sensors and FormulaEngine, sampled together at 4 Hz.
 */
import { FormulaEngine, mulberry32, sampleSensors, type Evaluation, type PhysicsClass, type PipeParams, type Reading, type Rng } from './physics';

export interface SegmentMeta {
  id: string;
  name: string;
  zone: 'Zone A' | 'Zone B' | 'Zone C';
  length: number;
  inletPressure: number;
}

export const SEGMENTS: SegmentMeta[] = [
  { id: 'S1', name: 'North Trunk Main', zone: 'Zone A', length: 650, inletPressure: 4.6 },
  { id: 'S2', name: 'East Feeder', zone: 'Zone A', length: 480, inletPressure: 4.4 },
  { id: 'S3', name: 'South Loop', zone: 'Zone B', length: 520, inletPressure: 4.5 },
  { id: 'S4', name: 'Central Sub-Main', zone: 'Zone B', length: 550, inletPressure: 4.3 },
  { id: 'S5', name: 'West Connector', zone: 'Zone C', length: 410, inletPressure: 4.0 },
  { id: 'S6', name: 'Old Town Line', zone: 'Zone C', length: 600, inletPressure: 4.2 },
];
export const SEGMENT_IDS = SEGMENTS.map((s) => s.id);

export type Scenario = 'normal' | 'gradual' | 'burst' | 'drift';
type ScriptKind = 'gradual' | 'burst' | 'drift';

/** Which segment each demo scenario acts on, and where. */
export const SCENARIO_TARGET: Record<Exclude<Scenario, 'normal'>, { id: string; breachPos?: number }> = {
  gradual: { id: 'S3', breachPos: 185 },
  burst: { id: 'S6', breachPos: 320 },
  drift: { id: 'S5' },
};

export interface HistoryPoint {
  i: number;
  t: number;
  pRaw: number;
  pSma: number;
  qRaw: number;
  qSma: number;
  vRaw: number;
  vSma: number;
  score: number;
  label: PhysicsClass;
}

export interface SegmentState {
  meta: SegmentMeta;
  params: PipeParams;
  engine: FormulaEngine;
  rng: Rng;
  script: { kind: ScriptKind; tick: number } | null;
  history: HistoryPoint[];
  reading: Reading | null;
  ev: Evaluation | null;
}

export const HISTORY_LEN = 1200; // 5 minutes at 4 samples/s

const healthy = (m: SegmentMeta, noise = 1): PipeParams => ({ length: m.length, inletPressure: m.inletPressure, breachPos: m.length / 2, breachSize: 0, noise, drift: 0 });

export class NetworkSim {
  segments: SegmentState[];
  samples = 0;

  constructor(seed = 20261211) {
    this.segments = SEGMENTS.map((meta, k) => {
      const st: SegmentState = { meta, params: healthy(meta), engine: null as unknown as FormulaEngine, rng: mulberry32(seed + k * 7919), script: null, history: [], reading: null, ev: null };
      st.engine = new FormulaEngine(() => st.params);
      return st;
    });
  }

  get(id: string) {
    return this.segments.find((s) => s.meta.id === id);
  }

  /** Advance every segment by one 250 ms sample. */
  step() {
    const i = this.samples++;
    for (const s of this.segments) {
      if (s.script) {
        const k = s.script.tick++;
        if (s.script.kind === 'gradual') s.params.breachSize = Math.min(0.35, (0.35 * k) / 40);
        if (s.script.kind === 'burst') s.params.breachSize = k >= 4 ? 0.85 : 0;
        if (s.script.kind === 'drift') s.params.drift = 0.22;
      }
      const r = sampleSensors(s.params, s.rng);
      const ev = s.engine.push(r);
      s.reading = r;
      s.ev = ev;
      s.history.push({
        i,
        t: i * 0.25,
        pRaw: r.pressureB,
        pSma: ev.sma.pressureB,
        qRaw: r.flowIn - r.flowOut,
        qSma: ev.sma.flowIn - ev.sma.flowOut,
        vRaw: r.vibration,
        vSma: ev.sma.vibration,
        score: ev.score,
        label: ev.label,
      });
      if (s.history.length > HISTORY_LEN) s.history.shift();
    }
  }

  /** Apply a demo scenario. "normal" restores the whole network; the others add an incident. */
  apply(sc: Scenario) {
    if (sc === 'normal') {
      for (const s of this.segments) {
        s.params = healthy(s.meta, s.params.noise);
        s.script = null;
        s.engine.reset();
        s.history = [];
      }
      return;
    }
    const target = SCENARIO_TARGET[sc];
    const s = this.get(target.id)!;
    s.params = { ...healthy(s.meta, s.params.noise), breachPos: target.breachPos ?? s.meta.length / 2 };
    s.script = { kind: sc, tick: 0 };
    s.engine.reset();
  }

  /** Field repair of one segment: breach sealed, sensor recalibrated, scripted incident stopped. */
  repair(id: string) {
    const s = this.get(id);
    if (!s) return;
    s.params = { ...s.params, breachSize: 0, drift: 0 };
    s.script = null;
  }

  /** Manual edit of one segment (sandbox) — stops its scripted scenario. */
  setParams(id: string, patch: Partial<PipeParams>) {
    const s = this.get(id);
    if (!s) return;
    const lengthOrPressure = patch.length !== undefined || patch.inletPressure !== undefined;
    s.params = { ...s.params, ...patch };
    if (s.params.breachPos > s.params.length) s.params.breachPos = s.params.length / 2;
    s.script = null;
    if (lengthOrPressure) s.engine.reset(); // new baseline invalidates the moving-average window
  }
}

/** Rank by ML risk (1 − P(normal)) when available, then by leak score. */
export function rankQueue<T extends { score: number; risk?: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (b.risk ?? b.score / 100) - (a.risk ?? a.score / 100) || b.score - a.score);
}
