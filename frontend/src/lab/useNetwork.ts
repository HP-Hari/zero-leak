import { useCallback, useEffect, useRef, useState } from 'react';
import { predictProba } from '../../../shared/forest.ts';
import { NetworkSim, SEGMENT_IDS, type Scenario } from '../../../shared/network.ts';
import { TICK_SECONDS, type MlClass, type PipeParams } from '../../../shared/physics.ts';
import { VerdictStabilizer, type StableVerdict } from '../../../shared/stabilizer.ts';
import type { ModelInfo } from '../api';

export type MlVerdict = StableVerdict;

export interface Alert {
  key: number;
  id: string;
  name: string;
  label: MlClass;
  confidence: number;
}

export const SCENARIOS: { id: Scenario; title: string; caption: string }[] = [
  { id: 'normal', title: 'Normal day', caption: 'All six segments run normally. The inspection queue is empty: nothing to inspect.' },
  { id: 'gradual', title: 'Gradual leak', caption: 'A small crack opens on S3 South Loop and slowly grows. It pops into the inspection queue once the model is sure.' },
  { id: 'burst', title: 'Sudden burst', caption: 'The Old Town Line (S6) bursts. It pops straight to the top of the queue as an urgent dispatch.' },
  { id: 'drift', title: 'Sensor drift', caption: 'The pressure gauge on S5 West Connector starts reading low. The model flags a faulty sensor, not a leak, so nobody digs.' },
];

export function useNetwork(model: ModelInfo | null) {
  const sim = useRef(new NetworkSim());
  const stabilizers = useRef(Object.fromEntries(SEGMENT_IDS.map((id) => [id, new VerdictStabilizer()])));
  const [, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [scenario, setScenario] = useState<Scenario | null>('normal');
  const [selectedId, setSelectedId] = useState('S1');
  const [verdicts, setVerdicts] = useState<Record<string, MlVerdict>>({});
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [lastAlertAt, setLastAlertAt] = useState<Record<string, number>>({});
  const [resetToken, setResetToken] = useState(0);
  const modelRef = useRef(model);
  modelRef.current = model;
  const prevLabels = useRef<Record<string, MlClass>>({});
  const alertKey = useRef(0);

  /** Run the forest on every segment and feed the result through its stabiliser. */
  const score = useCallback(() => {
    const m = modelRef.current;
    if (!m) return;
    const out: Record<string, MlVerdict> = {};
    const fresh: Alert[] = [];
    const tick = sim.current.samples;
    for (const s of sim.current.segments) {
      if (!s.ev) continue;
      const v = stabilizers.current[s.meta.id].update(predictProba(m.forest, s.ev.features), tick);
      out[s.meta.id] = v;
      const prev = prevLabels.current[s.meta.id];
      if (prev !== undefined && prev !== v.label && v.label !== 'NORMAL') {
        fresh.push({ key: ++alertKey.current, id: s.meta.id, name: s.meta.name, label: v.label, confidence: v.confidence });
      }
      prevLabels.current[s.meta.id] = v.label;
    }
    setVerdicts(out);
    if (fresh.length) {
      setAlerts((a) => [...fresh, ...a].slice(0, 3));
      const now = Date.now();
      setLastAlertAt((map) => ({ ...map, ...Object.fromEntries(fresh.map((f) => [f.id, now])) }));
      for (const f of fresh) setTimeout(() => setAlerts((a) => a.filter((x) => x.key !== f.key)), 6000);
    }
  }, []);

  const step = useCallback(() => {
    sim.current.step();
    score();
    setFrame((f) => f + 1);
  }, [score]);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(step, TICK_SECONDS * 1000);
    return () => clearInterval(t);
  }, [playing, step]);

  // A new model starts every segment's verdict afresh.
  useEffect(() => {
    Object.values(stabilizers.current).forEach((s) => s.reset());
    score();
  }, [model, score]);

  const runScenario = useCallback((sc: Scenario) => {
    sim.current.apply(sc);
    setScenario(sc);
    if (sc === 'normal') {
      Object.values(stabilizers.current).forEach((s) => s.reset());
      prevLabels.current = {};
      setAlerts([]);
    } else {
      setSelectedId({ gradual: 'S3', burst: 'S6', drift: 'S5' }[sc]);
    }
    setResetToken((t) => t + 1);
    setPlaying(true);
  }, []);

  const updateSelected = useCallback(
    (patch: Partial<PipeParams>) => {
      sim.current.setParams(selectedId, patch);
      setScenario(null);
      setFrame((f) => f + 1);
    },
    [selectedId],
  );

  const repairSelected = useCallback(() => {
    sim.current.repair(selectedId);
    setScenario(null);
    setResetToken((t) => t + 1);
    setFrame((f) => f + 1);
  }, [selectedId]);

  const placeBreach = useCallback(
    (meters: number) => {
      const s = sim.current.get(selectedId)!;
      updateSelected({ breachPos: Math.round(meters), breachSize: s.params.breachSize > 0 ? s.params.breachSize : 0.35 });
    },
    [selectedId, updateSelected],
  );

  const select = useCallback((id: string) => {
    setSelectedId(id);
    setResetToken((t) => t + 1);
  }, []);

  return {
    segments: sim.current.segments,
    selected: sim.current.get(selectedId)!,
    selectedId,
    select,
    verdicts,
    alerts,
    lastAlertAt,
    playing,
    setPlaying,
    scenario,
    runScenario,
    updateSelected,
    repairSelected,
    placeBreach,
    step,
    resetToken,
  };
}
