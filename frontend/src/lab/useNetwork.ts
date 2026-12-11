import { useCallback, useEffect, useRef, useState } from 'react';
import { argmax, predictProba } from '../../../shared/forest.ts';
import { NetworkSim, type Scenario, type SegmentState } from '../../../shared/network.ts';
import { CLASSES, TICK_SECONDS, type MlClass, type PipeParams } from '../../../shared/physics.ts';
import type { ModelInfo } from '../api';

export interface MlVerdict {
  label: MlClass;
  probabilities: number[];
  confidence: number;
  /** Probability that something is wrong (1 − P(normal)). */
  risk: number;
}

export interface Alert {
  key: number;
  id: string;
  name: string;
  label: MlClass;
  confidence: number;
}

export const SCENARIOS: { id: Scenario; title: string; caption: string }[] = [
  { id: 'normal', title: 'Normal day', caption: 'All six segments run normally. The model sees nothing to inspect.' },
  { id: 'gradual', title: 'Gradual leak', caption: 'A small crack opens on S3 South Loop and slowly grows. Watch it climb the inspection queue.' },
  { id: 'burst', title: 'Sudden burst', caption: 'The Old Town Line (S6) bursts. It jumps straight to the top of the queue as an urgent dispatch.' },
  { id: 'drift', title: 'Sensor drift', caption: 'The pressure gauge on S5 West Connector starts reading low. The model flags a faulty sensor, not a leak, so nobody digs.' },
];

function verdict(model: ModelInfo | null, s: SegmentState): MlVerdict | null {
  if (!model || !s.ev) return null;
  const probabilities = predictProba(model.forest, s.ev.features);
  const i = argmax(probabilities);
  return { label: CLASSES[i], probabilities, confidence: Math.min(1, probabilities[i]), risk: Math.min(1, 1 - probabilities[0]) };
}

export function useNetwork(model: ModelInfo | null) {
  const sim = useRef(new NetworkSim());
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

  const score = useCallback(() => {
    const out: Record<string, MlVerdict> = {};
    const fresh: Alert[] = [];
    for (const s of sim.current.segments) {
      const v = verdict(modelRef.current, s);
      if (!v) continue;
      out[s.meta.id] = v;
      const prev = prevLabels.current[s.meta.id];
      if (prev && prev !== v.label && v.label !== 'NORMAL' && v.confidence >= 0.6) {
        fresh.push({ key: ++alertKey.current, id: s.meta.id, name: s.meta.name, label: v.label, confidence: v.confidence });
      }
      if (v.confidence >= 0.6) prevLabels.current[s.meta.id] = v.label;
    }
    setVerdicts(out);
    if (fresh.length) {
      setAlerts((a) => [...fresh, ...a].slice(0, 3));
      const now = Date.now();
      setLastAlertAt((m) => ({ ...m, ...Object.fromEntries(fresh.map((f) => [f.id, now])) }));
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

  useEffect(() => {
    score();
  }, [model, score]);

  const runScenario = useCallback(
    (sc: Scenario) => {
      sim.current.apply(sc);
      setScenario(sc);
      if (sc === 'normal') {
        prevLabels.current = {};
        setAlerts([]);
      } else {
        const target = { gradual: 'S3', burst: 'S6', drift: 'S5' }[sc];
        setSelectedId(target);
      }
      setResetToken((t) => t + 1);
      setPlaying(true);
    },
    [],
  );

  const updateSelected = useCallback(
    (patch: Partial<PipeParams>) => {
      sim.current.setParams(selectedId, patch);
      setScenario(null);
      setFrame((f) => f + 1);
    },
    [selectedId],
  );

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
    placeBreach,
    step,
    resetToken,
  };
}
