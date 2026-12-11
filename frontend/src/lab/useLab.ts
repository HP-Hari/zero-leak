import { useCallback, useEffect, useRef, useState } from 'react';
import { argmax, predictProba } from '../../../shared/forest.ts';
import {
  CLASSES,
  DEFAULT_PARAMS,
  FormulaEngine,
  mulberry32,
  sampleSensors,
  SMA_N,
  TICK_SECONDS,
  type Evaluation,
  type MlClass,
  type PipeParams,
  type Reading,
} from '../../../shared/physics.ts';
import type { ModelInfo } from '../api';

export type Chapter = 1 | 2 | 3 | 4;

export const CHAPTERS: { n: Chapter; title: string; blurb: string }[] = [
  { n: 1, title: 'Steady-State Hydraulics', blurb: 'Normal pressurised flow at 4.5 bar, 18 dB background vibration. Both engines report NORMAL.' },
  { n: 2, title: 'Subsurface Crack & Wave Propagation', blurb: 'A pinhole crack opens at 185 m and grows to 35 %. Soil saturates, pressure drifts down, the flow gap widens, and leak noise reaches sensor A before B.' },
  { n: 3, title: 'Acute Pipe Rupture', blurb: 'A sudden 85 % blow-out at 320 m. The water jet erupts, the score jumps more than 40 points in 3 samples, and both engines call SUDDEN_BURST.' },
  { n: 4, title: 'The Sensor Drift Trap', blurb: 'The pipe is intact, but station B’s pressure transducer reads 22 % low. Flow and acoustics stay calm, so both engines call SENSOR_FAULT, not a leak.' },
];

export interface SeriesPoint {
  i: number;
  t: number; // seconds
  pRaw: number;
  pSma: number;
  qRaw: number;
  qSma: number;
  vRaw: number;
  vSma: number;
  score: number;
}

export interface MlVerdict {
  label: MlClass;
  probabilities: number[];
}

const SERIES_LEN = 160; // 40 s of samples

/** Chapter scripts drive the pipe over time (tick = 250 ms). */
function scriptParams(ch: Chapter, tick: number, p: PipeParams): PipeParams {
  switch (ch) {
    case 1:
      return { ...p, breachSize: 0, drift: 0 };
    case 2:
      return { ...p, breachPos: Math.min(185, p.length), breachSize: Math.min(0.35, (0.35 * tick) / 40), drift: 0 };
    case 3:
      return { ...p, breachPos: Math.min(320, p.length), breachSize: tick >= 6 ? 0.85 : 0, drift: 0 };
    case 4:
      return { ...p, breachSize: 0, drift: 0.22 };
  }
}

export function useLab(model: ModelInfo | null) {
  const [params, setParamsState] = useState<PipeParams>(DEFAULT_PARAMS);
  const [playing, setPlaying] = useState(true);
  const [chapter, setChapter] = useState<Chapter | null>(1);
  const [ev, setEv] = useState<Evaluation | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [series, setSeries] = useState<SeriesPoint[]>([]);
  const [ml, setMl] = useState<MlVerdict | null>(null);
  const [window, setWindow] = useState<Reading[]>([]);
  const [resetToken, setResetToken] = useState(0);

  const paramsRef = useRef(params);
  const chapterRef = useRef<{ ch: Chapter | null; tick: number }>({ ch: 1, tick: 0 });
  const engine = useRef(new FormulaEngine(() => paramsRef.current));
  const rng = useRef(mulberry32(20261211));
  const sampleIdx = useRef(0);
  const modelRef = useRef(model);
  modelRef.current = model;

  const setParams = useCallback((p: PipeParams) => {
    paramsRef.current = p;
    setParamsState(p);
  }, []);

  const resetSignals = useCallback(() => {
    engine.current.reset();
    sampleIdx.current = 0;
    setSeries([]);
    setResetToken((t) => t + 1);
  }, []);

  const tick = useCallback(() => {
    const c = chapterRef.current;
    let p = paramsRef.current;
    if (c.ch) {
      const next = scriptParams(c.ch, c.tick, p);
      if (next.breachSize !== p.breachSize || next.drift !== p.drift || next.breachPos !== p.breachPos) setParams(next);
      p = next;
      c.tick += 1;
    }
    const r = sampleSensors(p, rng.current);
    const e = engine.current.push(r);
    const i = sampleIdx.current++;
    setReading(r);
    setEv(e);
    setWindow(engine.current.history.slice(-SMA_N));
    setSeries((s) => {
      const pt: SeriesPoint = {
        i,
        t: i * TICK_SECONDS,
        pRaw: r.pressureB,
        pSma: e.sma.pressureB,
        qRaw: r.flowIn - r.flowOut,
        qSma: e.sma.flowIn - e.sma.flowOut,
        vRaw: r.vibration,
        vSma: e.sma.vibration,
        score: e.score,
      };
      return [...s.slice(-(SERIES_LEN - 1)), pt];
    });
    const m = modelRef.current;
    if (m) {
      const probs = predictProba(m.forest, e.features);
      setMl({ label: CLASSES[argmax(probs)], probabilities: probs });
    }
  }, [setParams]);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(tick, TICK_SECONDS * 1000);
    return () => clearInterval(t);
  }, [playing, tick]);

  // Re-score immediately when a new model arrives (e.g. after retraining).
  useEffect(() => {
    if (model && ev) {
      const probs = predictProba(model.forest, ev.features);
      setMl({ label: CLASSES[argmax(probs)], probabilities: probs });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  const startChapter = useCallback(
    (ch: Chapter) => {
      chapterRef.current = { ch, tick: 0 };
      setChapter(ch);
      setParams({ ...DEFAULT_PARAMS, noise: paramsRef.current.noise });
      resetSignals();
      setPlaying(true);
    },
    [resetSignals, setParams],
  );

  /** Any manual change leaves the storyboard and enters free sandbox mode. */
  const updateParams = useCallback(
    (patch: Partial<PipeParams>) => {
      chapterRef.current = { ch: null, tick: 0 };
      setChapter(null);
      const prev = paramsRef.current;
      const next = { ...prev, ...patch };
      if (next.breachPos > next.length) next.breachPos = next.length * 0.5;
      setParams(next);
      // A new baseline (length / pump pressure) invalidates the moving average window.
      if (patch.length !== undefined || patch.inletPressure !== undefined) engine.current.reset();
      if (patch.breachSize === 0 && prev.breachSize > 0) setResetToken((t) => t + 1);
    },
    [setParams],
  );

  const placeBreach = useCallback(
    (meters: number) => {
      const p = paramsRef.current;
      updateParams({ breachPos: Math.round(meters), breachSize: p.breachSize > 0 ? p.breachSize : 0.35 });
    },
    [updateParams],
  );

  return { params, playing, setPlaying, chapter, startChapter, updateParams, placeBreach, ev, reading, series, window, ml, resetToken, step: tick };
}
